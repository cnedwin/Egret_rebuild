// SPDX-License-Identifier: Apache-2.0
// Recording WebGL2 and WebGPU stand-ins for comparing the two World3D renderers. Each answers what a renderer asks,
// follows enough state to describe a material draw in terms both backends share, and notes what a real device would
// refuse: an instance range past the bound instance buffer, an index range past the index buffer, a WebGPU viewport
// outside its attachment, a write past a buffer or past its source, a block-compressed allocation the format rules
// forbid, and a WebGPU copy into a block format that names partial blocks, leaves the level's whole blocks or reads
// past its data. They record requests, not results: pixels, drivers and timing need a real browser.
//
// A draw is described as { pass, depth, topology, indexed, count, first, instances, instanceCapacity, cull, frontFace,
// depthTest, depthWrite, blend, offset, rect }. `pass` is 'canvas', 'texture' or 'depth-only'; `depthTest` and
// `depthWrite` are what the device does, not what was asked: on WebGL2 a disabled depth test also stops depth writes,
// and nothing is tested or written without a depth attachment. `rect` is [x, y, width, height] from the top left of
// the attachment. Only draws of the material shaders are described; copies, skies and post effects are not.

const GL_TOPOLOGY = { TRIANGLES: 'triangle-list', LINES: 'line-list', LINE_STRIP: 'line-strip', POINTS: 'point-list' };
const GL_FACTOR = {
  ZERO: 'zero',
  ONE: 'one',
  SRC_ALPHA: 'src-alpha',
  ONE_MINUS_SRC_ALPHA: 'one-minus-src-alpha',
  DST_ALPHA: 'dst-alpha',
  ONE_MINUS_DST_ALPHA: 'one-minus-dst-alpha',
  SRC_COLOR: 'src',
  ONE_MINUS_SRC_COLOR: 'one-minus-src',
  DST_COLOR: 'dst',
  ONE_MINUS_DST_COLOR: 'one-minus-dst'
};
const GL_TYPE_BYTES = {
  FLOAT: 4,
  INT: 4,
  UNSIGNED_INT: 4,
  HALF_FLOAT: 2,
  SHORT: 2,
  UNSIGNED_SHORT: 2,
  BYTE: 1,
  UNSIGNED_BYTE: 1
};
/** S3TC, S3TC sRGB and BPTC internal formats: their extensions require level 0 in whole 4x4 blocks. */
const GL_BLOCK_EDGE_FORMATS = new Set([
  0x83f0, 0x83f1, 0x83f2, 0x83f3, 0x8c4c, 0x8c4d, 0x8c4e, 0x8c4f, 0x8e8c, 0x8e8d, 0x8e8e, 0x8e8f
]);
const GL_EXTENSIONS = new Set([
  'EXT_color_buffer_float',
  'WEBGL_compressed_texture_s3tc',
  'WEBGL_compressed_texture_s3tc_srgb',
  'EXT_texture_compression_bptc',
  'WEBGL_compressed_texture_etc',
  'WEBGL_compressed_texture_astc'
]);
/** Marks the World3D material shaders in either language. */
const GL_MATERIAL = 'in mat4 aInstanceMatrix;';
const WGSL_MATERIAL = 'fn vertexMain(input: VertexInput)';

function copyOf(view, start, count) {
  return view.slice(start, start + count);
}

/**
 * A WebGL2 context on a test-owned canvas. `draws`, `uploads`, `textures` and `refusals` grow until `take()` returns
 * and clears them.
 */
export function recordingGL({ width = 64, height = 32 } = {}) {
  const constants = new Map(),
    names = new Map();
  // Cube faces are named by adding 0 to 5 to the first, so they get six consecutive values.
  ['POSITIVE_X', 'NEGATIVE_X', 'POSITIVE_Y', 'NEGATIVE_Y', 'POSITIVE_Z', 'NEGATIVE_Z'].forEach((face, i) => {
    constants.set('TEXTURE_CUBE_MAP_' + face, 0x8515 + i);
    names.set(0x8515 + i, 'TEXTURE_CUBE_MAP_' + face);
  });
  let serial = 0;
  const caps = new Set();
  const defaultVao = { kind: 'vao', element: null, attributes: new Map() };
  const s = {
    framebuffer: null,
    read: null,
    array: null,
    vao: defaultVao,
    program: null,
    bound: new Map(),
    textures: new Map(),
    viewport: [0, 0, width, height],
    depthMask: true,
    depthFunc: 'LESS',
    cullFace: 'BACK',
    frontFace: 'CCW',
    blend: ['one', 'zero', 'one', 'zero'],
    polygonOffset: [0, 0],
    attributes: undefined
  };
  const log = { draws: [], uploads: [], textures: [], refusals: [] };
  const canvas = new EventTarget();
  canvas.width = width;
  canvas.height = height;
  const name = value => names.get(value);
  const refuse = (kind, detail) => log.refusals.push({ kind, detail });
  const bufferAt = target => {
    const which = name(target);
    if (which === 'ELEMENT_ARRAY_BUFFER') return s.vao.element;
    if (which === 'ARRAY_BUFFER') return s.array;
    return s.bound.get(which);
  };
  const framebufferAt = target => (name(target) === 'READ_FRAMEBUFFER' ? s.read : s.framebuffer);
  const attribute = location => {
    let record = s.vao.attributes.get(location);
    if (!record)
      s.vao.attributes.set(
        location,
        (record = { buffer: null, size: 4, type: 'FLOAT', stride: 0, offset: 0, divisor: 0, enabled: false })
      );
    return record;
  };
  const attach = (target, attachment, object) => {
    const framebuffer = framebufferAt(target);
    if (!framebuffer) return;
    const which = name(attachment);
    if (which === 'COLOR_ATTACHMENT0') framebuffer.color = object;
    else if (which === 'DEPTH_ATTACHMENT' || which === 'DEPTH_STENCIL_ATTACHMENT') framebuffer.depth = object;
  };
  const upload = (target, offset, data, start, count) => {
    const buffer = bufferAt(target);
    if (!buffer) return;
    const element = data.BYTES_PER_ELEMENT ?? 1;
    if (start + count > data.length) {
      refuse('source-range', name(target) + ' upload of ' + count + ' elements from ' + data.length);
      return;
    }
    if (offset + count * element > buffer.bytes) {
      refuse('buffer-range', name(target) + ' write past ' + buffer.bytes + ' bytes');
      return;
    }
    log.uploads.push({ target: name(target), buffer, offset, source: data, data: copyOf(data, start, count) });
  };
  const draw = (mode, first, count, indexType, instances, instanced) => {
    const vertex = s.program?.shaders.find(shader => name(shader.type) === 'VERTEX_SHADER')?.source ?? '';
    if (!vertex.includes(GL_MATERIAL)) return;
    const framebuffer = s.framebuffer,
      depth = framebuffer === null ? s.attributes?.depth !== false : Boolean(framebuffer.depth);
    const pass = framebuffer === null ? 'canvas' : framebuffer.color ? 'texture' : 'depth-only';
    let capacity;
    if (instanced)
      for (const record of s.vao.attributes.values()) {
        if (!record.enabled || record.divisor === 0) continue;
        const element = record.size * GL_TYPE_BYTES[record.type],
          stride = record.stride || element;
        const fit = record.buffer ? Math.floor((record.buffer.bytes - record.offset - element) / stride) + 1 : 0;
        capacity = Math.min(capacity ?? Infinity, Math.max(fit, 0) * record.divisor);
      }
    if (instanced && instances > (capacity ?? Infinity))
      refuse('instance-range', instances + ' instances from a buffer holding ' + capacity);
    const indexBytes = indexType === undefined ? 0 : GL_TYPE_BYTES[name(indexType)];
    if (indexType !== undefined && (!s.vao.element || first + count * indexBytes > s.vao.element.bytes))
      refuse('index-range', count + ' indices past the element buffer');
    const tested = caps.has('DEPTH_TEST') && depth;
    const top = (framebuffer === null ? height : (framebuffer.color ?? framebuffer.depth)?.height ?? height) - s.viewport[1];
    log.draws.push({
      pass,
      depth: depth ? 'attached' : 'none',
      topology: GL_TOPOLOGY[name(mode)],
      indexed: indexType !== undefined,
      count,
      first: indexType === undefined ? first : first / indexBytes,
      instances: instanced ? instances : 1,
      instanceCapacity: capacity,
      cull: caps.has('CULL_FACE') ? s.cullFace.toLowerCase() : 'none',
      frontFace: s.frontFace.toLowerCase(),
      depthTest: tested && s.depthFunc !== 'ALWAYS',
      depthWrite: tested && s.depthMask,
      blend: caps.has('BLEND') ? s.blend.join(',') : 'off',
      offset: caps.has('POLYGON_OFFSET_FILL') ? [...s.polygonOffset] : undefined,
      rect: pass === 'depth-only' ? undefined : [s.viewport[0], top - s.viewport[3], s.viewport[2], s.viewport[3]],
      source: vertex
    });
  };
  const uniformsOf = program =>
    (program.uniforms ??= [
      ...new Set(
        program.shaders.flatMap(shader =>
          Array.from(
            shader.source.matchAll(/^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+(\w+)\s*(\[[^\]]*\])?\s*;/gm),
            match => match[1] + (match[2] ? '[0]' : '')
          )
        )
      )
    ]);
  const known = {
    canvas,
    drawingBufferWidth: width,
    drawingBufferHeight: height,
    getContextAttributes: () => s.attributes,
    getExtension: extension => (GL_EXTENSIONS.has(extension) ? {} : null),
    getParameter: parameter =>
      parameter === gl.MAX_TEXTURE_SIZE
        ? 4096
        : parameter === gl.MAX_SAMPLES
          ? 8
          : parameter === gl.DRAW_FRAMEBUFFER_BINDING
            ? s.framebuffer
            : parameter === gl.READ_FRAMEBUFFER_BINDING
              ? s.read
              : parameter === gl.CURRENT_PROGRAM
                ? s.program
                : null,
    isContextLost: () => false,
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    // Every uniform the sources declare counts as active, so materials bind and upload their textures.
    getProgramParameter: (program, parameter) => (parameter === gl.ACTIVE_UNIFORMS ? uniformsOf(program).length : true),
    getShaderParameter: () => true,
    getUniformBlockIndex: () => gl.INVALID_INDEX,
    getUniformLocation: () => ({}),
    getActiveUniform: (program, index) => {
      const name = uniformsOf(program)[index];
      return name === undefined ? null : { name, size: 1, type: 0 };
    },
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getInternalformatParameter: () => Int32Array.from([4, 2]),
    createShader: type => ({ kind: 'shader', id: ++serial, type, source: '' }),
    shaderSource: (shader, source) => {
      shader.source = source;
    },
    createProgram: () => ({ kind: 'program', id: ++serial, shaders: [] }),
    attachShader: (program, shader) => program.shaders.push(shader),
    useProgram: program => {
      s.program = program;
    },
    createBuffer: () => ({ kind: 'buffer', id: ++serial, bytes: 0 }),
    bindBuffer: (target, buffer) => {
      const which = name(target);
      if (which === 'ELEMENT_ARRAY_BUFFER') s.vao.element = buffer;
      else if (which === 'ARRAY_BUFFER') s.array = buffer;
      else s.bound.set(which, buffer);
    },
    bindBufferBase: (target, _index, buffer) => s.bound.set(name(target), buffer),
    bindBufferRange: (target, _index, buffer) => s.bound.set(name(target), buffer),
    bufferData: (target, data, _usage, start = 0, length) => {
      const buffer = bufferAt(target);
      if (!buffer) return;
      if (typeof data === 'number') {
        buffer.bytes = data;
        return;
      }
      const count = length ?? data.length - start;
      buffer.bytes = count * (data.BYTES_PER_ELEMENT ?? 1);
      upload(target, 0, data, start, count);
    },
    bufferSubData: (target, offset, data, start = 0, length) =>
      upload(target, offset, data, start, length ?? data.length - start),
    createVertexArray: () => ({ kind: 'vao', id: ++serial, element: null, attributes: new Map() }),
    bindVertexArray: vao => {
      s.vao = vao ?? defaultVao;
    },
    vertexAttribPointer: (location, size, type, _normalized, stride, offset) =>
      Object.assign(attribute(location), { buffer: s.array, size, type: name(type), stride, offset }),
    vertexAttribIPointer: (location, size, type, stride, offset) =>
      Object.assign(attribute(location), { buffer: s.array, size, type: name(type), stride, offset }),
    vertexAttribDivisor: (location, divisor) => {
      attribute(location).divisor = divisor;
    },
    enableVertexAttribArray: location => {
      attribute(location).enabled = true;
    },
    disableVertexAttribArray: location => {
      attribute(location).enabled = false;
    },
    createFramebuffer: () => ({ kind: 'framebuffer', id: ++serial, color: null, depth: null }),
    bindFramebuffer: (target, framebuffer) => {
      const which = name(target);
      if (which !== 'READ_FRAMEBUFFER') s.framebuffer = framebuffer;
      if (which !== 'DRAW_FRAMEBUFFER') s.read = framebuffer;
    },
    framebufferTexture2D: (target, attachment, _textarget, texture) => attach(target, attachment, texture),
    framebufferTextureLayer: (target, attachment, texture) => attach(target, attachment, texture),
    framebufferRenderbuffer: (target, attachment, _renderbufferTarget, renderbuffer) =>
      attach(target, attachment, renderbuffer),
    createRenderbuffer: () => ({ kind: 'renderbuffer', id: ++serial, width: 0, height: 0 }),
    bindRenderbuffer: (_target, renderbuffer) => {
      s.renderbuffer = renderbuffer;
    },
    renderbufferStorage: (_target, _format, w, h) => Object.assign(s.renderbuffer ?? {}, { width: w, height: h }),
    renderbufferStorageMultisample: (_target, _samples, _format, w, h) =>
      Object.assign(s.renderbuffer ?? {}, { width: w, height: h }),
    createTexture: () => ({ kind: 'texture', id: ++serial, width: 0, height: 0 }),
    bindTexture: (target, texture) => s.textures.set(name(target), texture),
    texStorage2D: (target, _levels, _format, w, h) => Object.assign(s.textures.get(name(target)) ?? {}, { width: w, height: h }),
    texImage2D: (target, level, _format, w, h) => {
      const texture = s.textures.get(name(target));
      if (texture && level === 0 && typeof w === 'number') Object.assign(texture, { width: w, height: h });
    },
    compressedTexImage2D: (target, level, format, w, h, _border, data) => {
      const which = name(target),
        texture = s.textures.get(which.startsWith('TEXTURE_CUBE_MAP') ? 'TEXTURE_CUBE_MAP' : which);
      if (texture && level === 0) Object.assign(texture, { width: w, height: h });
      log.textures.push({ texture, target: which, level, format, width: w, height: h, bytes: data.byteLength });
      if (level === 0 && GL_BLOCK_EDGE_FORMATS.has(format) && (w % 4 !== 0 || h % 4 !== 0))
        refuse('compressed-extent', w + 'x' + h + ' block-compressed base');
    },
    enable: cap => caps.add(name(cap)),
    disable: cap => caps.delete(name(cap)),
    depthMask: flag => {
      s.depthMask = Boolean(flag);
    },
    depthFunc: func => {
      s.depthFunc = name(func);
    },
    cullFace: mode => {
      s.cullFace = name(mode);
    },
    frontFace: mode => {
      s.frontFace = name(mode);
    },
    blendFunc: (source, destination) => {
      s.blend = [GL_FACTOR[name(source)], GL_FACTOR[name(destination)], GL_FACTOR[name(source)], GL_FACTOR[name(destination)]];
    },
    blendFuncSeparate: (sourceColor, destinationColor, sourceAlpha, destinationAlpha) => {
      s.blend = [sourceColor, destinationColor, sourceAlpha, destinationAlpha].map(factor => GL_FACTOR[name(factor)]);
    },
    polygonOffset: (factor, units) => {
      s.polygonOffset = [factor, units];
    },
    viewport: (x, y, w, h) => {
      s.viewport = [x, y, w, h];
    },
    drawArrays: (mode, first, count) => draw(mode, first, count, undefined, 1, false),
    drawArraysInstanced: (mode, first, count, instances) => draw(mode, first, count, undefined, instances, true),
    drawElements: (mode, count, type, offset) => draw(mode, offset, count, type, 1, false),
    drawElementsInstanced: (mode, count, type, offset, instances) => draw(mode, offset, count, type, instances, true)
  };
  const gl = new Proxy(known, {
    get(target, property) {
      if (property in target) return target[property];
      if (typeof property !== 'string') return undefined;
      if (/^[A-Z][A-Z0-9_]*$/.test(property)) {
        if (!constants.has(property)) {
          constants.set(property, 0x10000 + constants.size);
          names.set(constants.get(property), property);
        }
        return constants.get(property);
      }
      return (...args) => (property.startsWith('create') ? { kind: property, id: ++serial } : undefined);
    }
  });
  canvas.getContext = (_kind, attributes) => {
    s.attributes = { ...attributes };
    return gl;
  };
  return {
    canvas,
    gl,
    ...log,
    take() {
      const taken = { draws: [...log.draws], uploads: [...log.uploads], textures: [...log.textures], refusals: [...log.refusals] };
      for (const list of Object.values(log)) list.length = 0;
      return taken;
    }
  };
}

const GPU_COMPRESSED = /^(bc\d|etc2|eac|astc-(\d+)x(\d+))/;
function gpuFormatBytes(format) {
  const match = /^(?:u|s)?(?:int|norm|float)(8|16|32)(?:x(\d))?$/.exec(format);
  return match ? (Number(match[1]) / 8) * Number(match[2] ?? 1) : 4;
}

/**
 * A WebGPU device and canvas. `navigator.gpu` answers the preferred canvas format until the test ends. `draws`,
 * `uploads`, `textures` and `refusals` grow until `take()` returns and clears them.
 */
export function recordingGPU(t, { width = 64, height = 32, format = 'bgra8unorm' } = {}) {
  const property = Object.getOwnPropertyDescriptor(globalThis.navigator, 'gpu');
  Object.defineProperty(globalThis.navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => format }
  });
  t.after(() => {
    if (property) Object.defineProperty(globalThis.navigator, 'gpu', property);
    else delete globalThis.navigator.gpu;
  });
  const log = { draws: [], uploads: [], textures: [], refusals: [] };
  const refuse = (kind, detail) => log.refusals.push({ kind, detail });
  const anything = () =>
    new Proxy(function () {}, {
      get: (_target, key) => (key === 'then' ? undefined : anything()),
      apply: () => anything()
    });
  const texture = descriptor => {
    const size = descriptor.size;
    const made = {
      descriptor,
      width: size[0] ?? size.width,
      height: size[1] ?? size.height ?? 1,
      format: descriptor.format,
      mipLevelCount: descriptor.mipLevelCount ?? 1,
      createView: view => ({ texture: made, descriptor: view }),
      destroy() {}
    };
    const compressed = GPU_COMPRESSED.exec(descriptor.format);
    if (compressed) {
      const blockWidth = Number(compressed[2] ?? 4),
        blockHeight = Number(compressed[3] ?? 4);
      log.textures.push({ texture: made, format: descriptor.format, width: made.width, height: made.height, levels: made.mipLevelCount });
      if (made.width % blockWidth !== 0 || made.height % blockHeight !== 0)
        refuse('compressed-extent', made.width + 'x' + made.height + ' ' + descriptor.format);
    }
    return made;
  };
  const current = texture({ size: [width, height], format });
  const pass = descriptor => {
    const color = descriptor.colorAttachments?.[0]?.view?.texture,
      depth = descriptor.depthStencilAttachment?.view?.texture,
      sized = color ?? depth;
    const passWidth = sized?.width ?? width,
      passHeight = sized?.height ?? height;
    const state = { pipeline: undefined, vertex: [], index: undefined, viewport: [0, 0, passWidth, passHeight] };
    const record = (indexed, count, instances, first, firstInstance) => {
      const d = state.pipeline?.descriptor;
      if (!d || !(d.vertex?.module?.code ?? '').includes(WGSL_MATERIAL)) return;
      let capacity;
      (d.vertex.buffers ?? []).forEach((layout, slot) => {
        if (!layout || layout.stepMode !== 'instance') return;
        const last = Math.max(...layout.attributes.map(item => item.offset + gpuFormatBytes(item.format)));
        const bound = state.vertex[slot];
        const fit = bound ? Math.floor((bound.size - last) / layout.arrayStride) + 1 : 0;
        capacity = Math.min(capacity ?? Infinity, Math.max(fit, 0));
      });
      if (capacity !== undefined && firstInstance + instances > capacity)
        refuse('instance-range', instances + ' instances from a buffer holding ' + capacity);
      if (indexed) {
        const bytes = state.index?.format === 'uint32' ? 4 : 2;
        if (!state.index || (first + count) * bytes > state.index.size)
          refuse('index-range', count + ' indices past the index buffer');
      }
      const ds = d.depthStencil,
        blend = d.fragment?.targets?.[0]?.blend;
      const bias = ds && (ds.depthBias || ds.depthBiasSlopeScale) ? [ds.depthBiasSlopeScale ?? 0, ds.depthBias ?? 0] : undefined;
      log.draws.push({
        pass: !color ? 'depth-only' : color === current ? 'canvas' : 'texture',
        depth: depth ? 'attached' : 'none',
        topology: d.primitive?.topology ?? 'triangle-list',
        indexed,
        count,
        first,
        instances,
        instanceCapacity: capacity,
        cull: d.primitive?.cullMode ?? 'none',
        frontFace: d.primitive?.frontFace ?? 'ccw',
        depthTest: Boolean(depth && ds && (ds.depthCompare ?? 'always') !== 'always'),
        depthWrite: Boolean(depth && ds?.depthWriteEnabled),
        blend: blend
          ? [blend.color.srcFactor, blend.color.dstFactor, blend.alpha.srcFactor, blend.alpha.dstFactor].join(',')
          : 'off',
        offset: bias,
        rect: color ? [...state.viewport] : undefined,
        source: d.vertex.module.code
      });
    };
    return new Proxy(
      {
        setPipeline: pipeline => {
          state.pipeline = pipeline;
        },
        setVertexBuffer: (slot, buffer, offset = 0, size) => {
          state.vertex[slot] = buffer ? { buffer, offset, size: size ?? buffer.size - offset } : undefined;
        },
        setIndexBuffer: (buffer, indexFormat, offset = 0, size) => {
          state.index = { buffer, format: indexFormat, offset, size: size ?? buffer.size - offset };
        },
        setViewport: (x, y, w, h) => {
          if (!(x >= 0 && y >= 0 && w >= 0 && h >= 0 && x + w <= passWidth && y + h <= passHeight))
            refuse('viewport', [x, y, w, h].join(',') + ' outside ' + passWidth + 'x' + passHeight);
          state.viewport = [x, y, w, h];
        },
        draw: (vertexCount, instanceCount = 1, firstVertex = 0, firstInstance = 0) =>
          record(false, vertexCount, instanceCount, firstVertex, firstInstance),
        drawIndexed: (indexCount, instanceCount = 1, firstIndex = 0, _baseVertex = 0, firstInstance = 0) =>
          record(true, indexCount, instanceCount, firstIndex, firstInstance)
      },
      { get: (target, key) => target[key] ?? (() => undefined) }
    );
  };
  const writeBuffer = (buffer, offset, data, dataOffset = 0, size) => {
    const element = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT : 1;
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset + dataOffset * element, (size ?? data.length - dataOffset) * element)
      : new Uint8Array(data, dataOffset, size ?? data.byteLength - dataOffset);
    if (offset + bytes.byteLength > buffer.size) {
      refuse('buffer-range', 'write past ' + buffer.size + ' bytes');
      return;
    }
    log.uploads.push({ buffer, offset, source: ArrayBuffer.isView(data) ? data.buffer : data, data: bytes.slice() });
  };
  const device = new Proxy(
    {
      lost: new Promise(() => {}),
      limits: new Proxy({ maxTextureDimension2D: 4096 }, { get: (target, key) => target[key] ?? 65536 }),
      features: new Set(['texture-compression-bc', 'texture-compression-etc2', 'texture-compression-astc']),
      queue: {
        writeBuffer,
        writeTexture: (destination, data, layout, size) => {
          const texture = destination.texture,
            mipLevel = destination.mipLevel ?? 0,
            extent = [...size];
          const upload = { texture, mipLevel, layer: destination.origin?.[2] ?? 0, size: extent };
          log.uploads.push(upload);
          const compressed = GPU_COMPRESSED.exec(texture?.format ?? '');
          if (!compressed) return;
          // A copy into a block format names whole blocks and stays inside the level's size rounded up to them.
          const blockWidth = Number(compressed[2] ?? 4),
            blockHeight = Number(compressed[3] ?? 4),
            blockBytes = /^(bc1|bc4|etc2-rgb8unorm|etc2-rgb8a1|eac-r11)/.test(texture.format) ? 8 : 16;
          const levelWidth = Math.ceil(Math.max(1, texture.width >> mipLevel) / blockWidth) * blockWidth,
            levelHeight = Math.ceil(Math.max(1, texture.height >> mipLevel) / blockHeight) * blockHeight;
          const columns = extent[0] / blockWidth,
            rows = extent[1] / blockHeight;
          upload.bytes = layout.bytesPerRow * rows;
          const available = (ArrayBuffer.isView(data) ? data.byteLength : data.byteLength) - (layout.offset ?? 0);
          if (
            !Number.isInteger(columns) ||
            !Number.isInteger(rows) ||
            extent[0] > levelWidth ||
            extent[1] > levelHeight ||
            layout.bytesPerRow < columns * blockBytes ||
            upload.bytes > available
          )
            refuse('texture-copy', extent.join('x') + ' into level ' + mipLevel + ' of ' + texture.format);
        },
        submit() {},
        onSubmittedWorkDone: () => Promise.resolve(),
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule: ({ code, label }) => ({ code, label, getCompilationInfo: async () => ({ messages: [] }) }),
      createRenderPipeline: descriptor => ({ descriptor, getBindGroupLayout: () => ({}) }),
      createRenderPipelineAsync: async descriptor => ({ descriptor, getBindGroupLayout: () => ({}) }),
      createBuffer: ({ size, usage }) => ({
        size,
        usage,
        destroy() {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(size),
        unmap() {}
      }),
      createCommandEncoder: () =>
        new Proxy({ beginRenderPass: pass, finish: () => ({}) }, { get: (target, key) => target[key] ?? (() => {}) }),
      pushErrorScope() {},
      popErrorScope: async () => null,
      destroy() {}
    },
    { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => anything()) }
  );
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => current };
  return {
    canvas: { width, height, getContext: () => context },
    device,
    current,
    ...log,
    take() {
      const taken = { draws: [...log.draws], uploads: [...log.uploads], textures: [...log.textures], refusals: [...log.refusals] };
      for (const list of Object.values(log)) list.length = 0;
      return taken;
    }
  };
}

/** A draw without the fields named, for comparing what both backends share. */
export function withoutFields(draw, fields) {
  const copy = { ...draw };
  for (const field of fields) delete copy[field];
  return copy;
}
