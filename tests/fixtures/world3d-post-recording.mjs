// SPDX-License-Identifier: Apache-2.0
// Stand-in GPU and GL devices that name every pass and draw of a World3D frame in order. They record requests, not
// pixels. A shader that holds the word BROKEN does not compile on either.
import {
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';

/** What drew first in a pass, without the format of its target. */
export const labelOf = pass =>
  (pass.label ?? 'none').replace(/[/|](?:bgra8unorm|rgba16float|r8unorm|rgba8unorm)(?=[/|]|$).*$/, '');

const constants = (values, base) =>
  new Proxy(values, {
    get: (target, name) => (name in target ? target[name] : typeof name === 'string' ? base(name) : undefined)
  });

/** A device; `passes` holds `{ kind, label, width, height, descriptor }` in the order they began. */
export function gpuRecorder(t, { width = 32, height = 16 } = {}) {
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'bgra8unorm' }
  });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const passes = [],
    counts = { bindGroups: 0, textures: 0, pipelines: 0, live: 0 },
    writes = [];
  const texture = descriptor => {
    counts.textures++;
    counts.live++;
    let gone = false;
    const made = {
      descriptor,
      width: descriptor.size[0] ?? descriptor.size.width,
      height: descriptor.size[1] ?? descriptor.size.height ?? 1,
      format: descriptor.format,
      createView: () => ({ texture: made }),
      destroy() {
        if (!gone) counts.live--;
        gone = true;
      }
    };
    return made;
  };
  const beginRenderPass = descriptor => {
    const color = descriptor.colorAttachments[0]?.view.texture,
      depth = descriptor.depthStencilAttachment?.view.texture,
      { width, height } = color ?? depth;
    const record = { kind: 'render', width, height, color, depth, descriptor, label: undefined, draws: [], groups: [] };
    passes.push(record);
    let label;
    const draw = () => {
      record.label ??= label;
      record.draws.push(label);
    };
    return constants(
      {
        setPipeline: pipeline => {
          label = pipeline.label;
        },
        setBindGroup: (index, group) => {
          record.groups[index] = group;
        },
        draw,
        drawIndexed: draw
      },
      () => () => undefined
    );
  };
  const beginComputePass = descriptor => {
    passes.push({ kind: 'compute', label: 'compute', descriptor, draws: [], groups: [] });
    return constants({}, () => () => undefined);
  };
  const loss = Promise.withResolvers();
  const pipeline = descriptor => {
    counts.pipelines++;
    return { label: descriptor.label ?? '', descriptor };
  };
  const makeDevice = lost => constants(
    {
      lost,
      limits: constants({ maxTextureDimension2D: 4096 }, () => 65536),
      features: new Set(),
      queue: {
        writeBuffer(buffer, offset, data) {
          if (ArrayBuffer.isView(data)) writes.push([buffer, data.slice()]);
        },
        writeTexture() {},
        submit() {},
        copyExternalImageToTexture() {}
      },
      createTexture: texture,
      createShaderModule: ({ code, label }) => ({
        code,
        label,
        getCompilationInfo: async () => ({
          messages: code.includes('BROKEN') ? [{ type: 'error', message: 'broken' }] : []
        })
      }),
      createRenderPipeline: pipeline,
      createRenderPipelineAsync: async descriptor => pipeline(descriptor),
      createBindGroup: descriptor => {
        counts.bindGroups++;
        return { descriptor };
      },
      createBindGroupLayout: descriptor => ({ descriptor }),
      createBuffer: ({ size }) => ({
        size,
        destroy() {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(size),
        unmap() {}
      }),
      createCommandEncoder: () =>
        constants({ beginRenderPass, beginComputePass, finish: () => ({}) }, () => () => undefined),
      destroy() {}
    },
    name => (name === 'then' ? undefined : () => ({}))
  );
  const device = makeDevice(loss.promise);
  const output = texture({ size: [width, height], format: 'bgra8unorm' });
  const canvas = {
    width,
    height,
    getContext: () => ({ configure() {}, unconfigure() {}, getCurrentTexture: () => output })
  };
  /** Lose the device; gives another one, which draws into the same records. */
  const lose = async () => {
    loss.resolve({ message: 'lost' });
    await loss.promise;
    return makeDevice(new Promise(() => {}));
  };
  return { canvas, device, passes, counts, writes, output, lose };
}

/** A context; `draws` holds `{ source, framebuffer, width, height, uniforms }` in the order they were made. */
export function glRecorder({ width = 32, height = 16 } = {}) {
  const numbers = new Map(),
    draws = [],
    counts = { textures: 0 };
  const canvas = Object.assign(new EventTarget(), { width, height });
  let program,
    framebuffer = null,
    viewport = [0, 0, 0, 0];
  const draw = () =>
    draws.push({
      source: program.shaders.map(shader => shader.source).join('\n'),
      framebuffer,
      width: viewport[2],
      height: viewport[3],
      viewport,
      uniforms: { ...program.values }
    });
  const uniformsOf = made =>
    made.shaders.flatMap(({ source }) =>
      [...source.matchAll(/^uniform (?:highp |lowp |mediump )?\w+ (\w+)(?:\[(\d+)\])?;/gm)].map(match => match[1])
    );
  const gl = constants(
    {
      canvas,
      drawingBufferWidth: width,
      drawingBufferHeight: height,
      getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
      getParameter: name => (name === gl.MAX_TEXTURE_SIZE ? 4096 : name === gl.MAX_SAMPLES ? 4 : null),
      isContextLost: () => false,
      checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
      createShader: () => ({ source: '' }),
      shaderSource: (shader, source) => {
        shader.source = source;
      },
      getShaderParameter: shader => !shader.source.includes('BROKEN'),
      getShaderInfoLog: () => 'broken',
      getProgramInfoLog: () => 'broken',
      createProgram: () => ({ shaders: [], values: {} }),
      attachShader: (made, shader) => made.shaders.push(shader),
      getProgramParameter: (made, name) =>
        name === gl.ACTIVE_UNIFORMS
          ? uniformsOf(made).length
          : name === gl.LINK_STATUS
            ? made.shaders.every(shader => gl.getShaderParameter(shader))
            : true,
      getActiveUniform: (made, index) => ({ name: uniformsOf(made)[index], size: 1, type: 0 }),
      getUniformLocation: (made, name) => ({ made, name: name.replace('[0]', '') }),
      getUniformBlockIndex: () => gl.INVALID_INDEX,
      getError: () => 0,
      getInternalformatParameter: () => Int32Array.from([4]),
      createTexture: () => ({ id: ++counts.textures }),
      createFramebuffer: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      createRenderbuffer: () => ({}),
      useProgram: made => {
        program = made;
      },
      bindFramebuffer: (target, made) => {
        if (target !== gl.READ_FRAMEBUFFER) framebuffer = made;
      },
      viewport: (...next) => {
        viewport = next;
      },
      drawArrays: draw,
      drawElements: draw,
      drawArraysInstanced: draw,
      drawElementsInstanced: draw
    },
    name => {
      if (!/^[A-Z][A-Z0-9_]*$/.test(name))
        return (location, ...values) => {
          if (/^uniform(?:Matrix)?\d/.test(name) && location?.made)
            location.made.values[location.name] = values.length === 1 && values[0]?.length ? [...values[0]] : values;
        };
      if (!numbers.has(name)) numbers.set(name, 0x10000 + numbers.size);
      return numbers.get(name);
    }
  );
  canvas.getContext = () => gl;
  return { canvas, gl, draws, counts };
}

/** A lit box before the camera and, unless told not to, a sign that is drawn over the finished picture. */
export function boxScene({ sign = false } = {}) {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  scene.addChild(camera);
  scene.addChild(new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ color: [1, 1, 1] })));
  if (sign) {
    const mesh = new Mesh3D(createPlaneGeometry3D({}), createUnlitMaterial3D({ alphaMode: 'blend', toneMapped: false }));
    mesh.setPosition(0, 0, 1);
    scene.addChild(mesh);
  }
  return { scene, camera };
}
