// SPDX-License-Identifier: Apache-2.0
// The browser half of the shader census. It loads the variants the collector enumerated (variants.json), compiles
// every WGSL module and realizes its render pipelines on a WebGPU device, then compiles, links and draws every GLSL
// program on a WebGL2 context, and publishes what each one reported as globalThis.__shaderCensus. It imports nothing
// of the engine: the sources are the engine's, made by its generators in Node.

const PIPELINES_AT_ONCE = 8,
  PROGRAMS_AT_ONCE = 12;

async function census() {
  const input = await (await fetch('/variants.json', { cache: 'no-store' })).json();
  const started = performance.now();
  const webgpu = await webgpuCensus(input);
  const webgl2 = await webgl2Census(input);
  return { userAgent: navigator.userAgent, webgpu, webgl2, milliseconds: Math.round(performance.now() - started) };
}

const messageOf = error => (error === null || error === undefined ? null : String(error.message ?? error));

/** Splits work into slices that run together, keeping the result order. */
async function inSlices(items, size, run) {
  const results = [];
  for (let i = 0; i < items.length; i += size)
    results.push(...(await Promise.all(items.slice(i, i + size).map((item, j) => run(item, i + j)))));
  return results;
}

async function webgpuCensus(input) {
  if (!navigator.gpu) return { available: false, reason: 'navigator.gpu is absent', results: [] };
  // The device World3D asks for: the adapter's block-compression features and the default limits.
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return { available: false, reason: 'no adapter', results: [] };
  const requiredFeatures = ['texture-compression-bc', 'texture-compression-etc2', 'texture-compression-astc'].filter(
    feature => adapter.features.has(feature)
  );
  const device = await adapter.requestDevice({ requiredFeatures });
  const uncaptured = [];
  device.addEventListener('uncapturederror', event => uncaptured.push(messageOf(event.error)));
  let lost = null;
  device.lost.then(info => {
    lost = { reason: info.reason, message: info.message };
  });
  const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  const layouts = {};
  for (const [name, groups] of Object.entries(input.layouts))
    layouts[name] = device.createPipelineLayout({
      bindGroupLayouts: groups.map(entries => device.createBindGroupLayout({ entries }))
    });
  const results = [];
  for (const variant of input.webgpu) {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code: variant.code, label: variant.id });
    const moduleError = await device.popErrorScope();
    const info = await module.getCompilationInfo();
    const messages = info.messages.map(m => ({
      type: m.type,
      line: m.lineNum,
      column: m.linePos,
      message: m.message
    }));
    const pipelines = await inSlices(variant.pipelines, PIPELINES_AT_ONCE, async spec => {
      const target = format => (format === 'canvas' ? canvasFormat : format);
      const descriptor = {
        label: variant.id,
        layout: spec.layout === 'auto' ? 'auto' : layouts[spec.layout],
        vertex: { module, ...spec.vertex },
        ...(spec.fragment
          ? {
              fragment: {
                module,
                ...spec.fragment,
                targets: spec.fragment.targets.map(t => t && { ...t, format: target(t.format) })
              }
            }
          : {}),
        primitive: spec.primitive,
        ...(spec.depthStencil ? { depthStencil: spec.depthStencil } : {}),
        ...(spec.multisample ? { multisample: spec.multisample } : {})
      };
      device.pushErrorScope('validation');
      device.pushErrorScope('internal');
      const made = device.createRenderPipelineAsync(descriptor);
      const internal = device.popErrorScope(),
        validation = device.popErrorScope();
      const [pipeline, internalError, validationError] = await Promise.allSettled([made, internal, validation]);
      const error =
        pipeline.status === 'rejected'
          ? messageOf(pipeline.reason) + (pipeline.reason?.reason ? ' (' + pipeline.reason.reason + ')' : '')
          : (messageOf(validationError.value) ?? messageOf(internalError.value));
      return {
        format: spec.fragment?.targets.map(t => t && target(t.format)) ?? [],
        samples: spec.multisample?.count ?? 1,
        error
      };
    });
    const failed =
      moduleError !== null || messages.some(m => m.type === 'error') || pipelines.some(p => p.error !== null);
    results.push({
      id: variant.id,
      status: failed ? 'fail' : 'pass',
      module: { error: messageOf(moduleError), messages },
      pipelines
    });
  }
  // Let late errors and a loss arrive before reading them.
  await device.queue.onSubmittedWorkDone();
  await new Promise(resolve => setTimeout(resolve, 50));
  const info = adapter.info ?? {};
  const limits = {};
  for (const name of ['maxVertexBuffers', 'maxVertexAttributes', 'maxBindGroups', 'maxSampledTexturesPerShaderStage'])
    limits[name] = device.limits[name];
  device.destroy();
  return {
    available: true,
    adapter: {
      vendor: info.vendor ?? '',
      architecture: info.architecture ?? '',
      device: info.device ?? '',
      description: info.description ?? '',
      isFallbackAdapter: info.isFallbackAdapter === true
    },
    requiredFeatures,
    canvasFormat,
    limits,
    uncaptured,
    lost,
    results
  };
}

const GL_ERRORS = {
  1280: 'INVALID_ENUM',
  1281: 'INVALID_VALUE',
  1282: 'INVALID_OPERATION',
  1285: 'OUT_OF_MEMORY',
  1286: 'INVALID_FRAMEBUFFER_OPERATION',
  37442: 'CONTEXT_LOST_WEBGL'
};

async function webgl2Census(input) {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  const gl = canvas.getContext('webgl2');
  if (!gl) return { available: false, reason: 'no WebGL2 context', results: [] };
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const SAMPLER_CUBE = 0x8b60,
    SAMPLER_2D_SHADOW = 0x8b62,
    SAMPLER_2D_ARRAY = 0x8dc1,
    SAMPLER_3D = 0x8b5f,
    INTEGER_TYPES = new Set([0x1404, 0x8b53, 0x8b54, 0x8b55]),
    UNSIGNED_TYPES = new Set([0x1405, 0x8dc6, 0x8dc7, 0x8dc8]);
  // One small target, and one texture of each kind the programs sample.
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const color = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, color);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 4, 4);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 4, 4);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.viewport(0, 0, 4, 4);
  const texture2D = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const cube = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, 1, 1);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const shadow = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadow);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const array = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, array);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1, 1, 2);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const volume = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, volume);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, 1, 1, 1);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const buffers = [];
  const results = await inSlices(input.webgl2, PROGRAMS_AT_ONCE, async variant => {
    // Compile and link as gpuResources3D and webgl2Native do, and let parallel compilation finish first.
    const shaders = [
      [gl.VERTEX_SHADER, variant.vertex],
      [gl.FRAGMENT_SHADER, variant.fragment]
    ].map(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    });
    const program = gl.createProgram();
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (parallel)
      while (!gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) && !gl.isContextLost())
        await new Promise(resolve => setTimeout(resolve, 4));
    return { variant, shaders, program };
  }).then(linked =>
    linked.map(({ variant, shaders, program }) => {
      const [vertex, fragment] = shaders.map(shader => ({
        ok: gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true,
        log: gl.getShaderInfoLog(shader) ?? ''
      }));
      const link = {
        ok: gl.getProgramParameter(program, gl.LINK_STATUS) === true,
        log: gl.getProgramInfoLog(program) ?? ''
      };
      // Draw one triangle: a renderer that compiles shader variants at draw time, as ANGLE's Direct3D 11 backend does
      // for pixel shaders, compiles them here. Every block gets a zeroed buffer, every sampler a texture of its kind.
      let draw = null;
      if (link.ok) {
        // Clear errors left by earlier calls, so the draw reports its own.
        let pending = gl.getError();
        while (pending !== gl.NO_ERROR && pending !== gl.CONTEXT_LOST_WEBGL) pending = gl.getError();
        gl.useProgram(program);
        const blocks = gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS);
        for (let i = 0; i < blocks; i++) {
          const size = gl.getActiveUniformBlockParameter(program, i, gl.UNIFORM_BLOCK_DATA_SIZE);
          const buffer = (buffers[i] ??= { buffer: gl.createBuffer(), size: 0 });
          gl.bindBuffer(gl.UNIFORM_BUFFER, buffer.buffer);
          if (buffer.size < size) {
            gl.bufferData(gl.UNIFORM_BUFFER, size, gl.STATIC_DRAW);
            buffer.size = size;
          }
          gl.uniformBlockBinding(program, i, i);
          gl.bindBufferBase(gl.UNIFORM_BUFFER, i, buffer.buffer);
        }
        const uniforms = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        let unit = 0;
        for (let i = 0; i < uniforms; i++) {
          const active = gl.getActiveUniform(program, i);
          const kind =
            active.type === SAMPLER_CUBE
              ? 'cube'
              : active.type === SAMPLER_2D_SHADOW
                ? 'shadow'
                : active.type === SAMPLER_2D_ARRAY
                  ? 'array'
                  : active.type === SAMPLER_3D
                    ? 'volume'
                    : [0x8b5e, 0x8dca, 0x8dd2].includes(active.type)
                      ? '2d'
                      : undefined;
          if (!kind) continue;
          for (let element = 0; element < active.size; element++) {
            const name = active.size > 1 ? active.name.replace(/\[0\]$/, '') + '[' + element + ']' : active.name;
            gl.activeTexture(gl.TEXTURE0 + unit);
            if (kind === 'cube') gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
            else if (kind === 'array') gl.bindTexture(gl.TEXTURE_2D_ARRAY, array);
            else if (kind === 'volume') gl.bindTexture(gl.TEXTURE_3D, volume);
            else gl.bindTexture(gl.TEXTURE_2D, kind === 'shadow' ? shadow : texture2D);
            gl.uniform1i(gl.getUniformLocation(program, name), unit++);
          }
        }
        const attributes = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
        for (let i = 0; i < attributes; i++) {
          const active = gl.getActiveAttrib(program, i),
            location = gl.getAttribLocation(program, active.name);
          if (location < 0) continue;
          if (UNSIGNED_TYPES.has(active.type)) gl.vertexAttribI4ui(location, 0, 0, 0, 0);
          else if (INTEGER_TYPES.has(active.type)) gl.vertexAttribI4i(location, 0, 0, 0, 0);
          else gl.vertexAttrib4f(location, 0, 0, 0, 1);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const code = gl.getError();
        draw = { error: code === gl.NO_ERROR ? null : (GL_ERRORS[code] ?? String(code)) };
        // Back to float defaults for the next program.
        for (let i = 0; i < attributes; i++) {
          const location = gl.getAttribLocation(program, gl.getActiveAttrib(program, i).name);
          if (location >= 0) gl.vertexAttrib4f(location, 0, 0, 0, 1);
        }
        gl.useProgram(null);
      }
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteProgram(program);
      const failed = !vertex.ok || !fragment.ok || !link.ok || (draw !== null && draw.error !== null);
      return { id: variant.id, status: failed ? 'fail' : 'pass', vertex, fragment, link, draw };
    })
  );
  return {
    available: true,
    contextLost: gl.isContextLost(),
    parallelCompile: parallel !== null,
    vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    version: gl.getParameter(gl.VERSION),
    shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
    limits: {
      maxTextureImageUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxCombinedTextureImageUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      maxVertexAttribs: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
      maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)
    },
    results
  };
}

census().then(
  result => {
    globalThis.__shaderCensus = result;
  },
  error => {
    globalThis.__shaderCensus = { failure: String(error?.stack ?? error) };
  }
);
