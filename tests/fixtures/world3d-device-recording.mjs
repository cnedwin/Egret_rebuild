// SPDX-License-Identifier: Apache-2.0
// Stand-ins that keep what a World3D renderer asks of its device in a form a test can walk: on WebGPU each pass with
// its attachments, and each draw with the pipeline, the layouts and the resources it was given; on WebGL2 the list of
// calls. They answer and remember. Pixels, compilation and what a driver refuses need a real browser.

const BYTES = { rgba16float: 8, rg16float: 4, r8unorm: 1 };

/** Calls `then` in the place of a method nobody asked about, and gives other unknown names an empty function. */
const quiet = target => new Proxy(target, { get: (own, key) => (key in own || key === 'then' ? own[key] : () => {}) });

/**
 * A WebGPU device and canvas. `passes`, `draws`, `writes`, `textures`, `buffers`, `bindGroups` and `pipelines` grow
 * until `take()` returns and empties them; `live` holds the textures and buffers not destroyed.
 */
export function recordingDevice(t, { width = 64, height = 32, features = [], limits = {} } = {}) {
  const had = Object.getOwnPropertyDescriptor(globalThis.navigator, 'gpu');
  Object.defineProperty(globalThis.navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'bgra8unorm' }
  });
  t.after(() => {
    if (had) Object.defineProperty(globalThis.navigator, 'gpu', had);
    else delete globalThis.navigator.gpu;
  });
  const lists = { passes: [], draws: [], writes: [], textures: [], buffers: [], bindGroups: [], pipelines: [] },
    live = new Set();
  const texture = descriptor => {
    const { size } = descriptor;
    const made = {
      kind: 'texture',
      descriptor,
      width: size[0],
      height: size[1] ?? 1,
      depthOrArrayLayers: size[2] ?? 1,
      format: descriptor.format,
      mipLevelCount: descriptor.mipLevelCount ?? 1,
      createView: (view = {}) => ({ kind: 'view', texture: made, ...view }),
      destroy: () => live.delete(made)
    };
    live.add(made);
    lists.textures.push(made);
    return made;
  };
  const current = texture({ size: [width, height], format: 'bgra8unorm' });
  live.delete(current);
  const beginRenderPass = descriptor => {
    const pass = { descriptor, colors: (descriptor.colorAttachments ?? []).map(at => at && { ...at }), label: descriptor.label, draws: [] },
      groups = [],
      vertex = [];
    let pipeline, viewport;
    lists.passes.push(pass);
    const draw = (count, instances = 1, _first, _base, firstInstance = 0) => {
      const record = { pass, pipeline, groups: groups.slice(), vertex: vertex.slice(), count, instances, firstInstance, viewport };
      pass.draws.push(record);
      lists.draws.push(record);
    };
    return quiet({
      setPipeline: next => {
        pipeline = next;
      },
      setViewport: (...next) => {
        viewport = next.slice(0, 4);
      },
      setBindGroup: (index, group, offsets = []) => {
        groups[index] = { ...group, offsets: [...offsets] };
      },
      setVertexBuffer: (slot, buffer) => {
        vertex[slot] = buffer;
      },
      draw: (count, instances, first, firstInstance) => draw(count, instances, first, 0, firstInstance),
      drawIndexed: draw
    });
  };
  const pipelineOf = descriptor => {
    const pipeline = { descriptor, code: descriptor.vertex.module.code, getBindGroupLayout: () => ({ entries: [] }) };
    lists.pipelines.push(pipeline);
    return pipeline;
  };
  let lose;
  const device = quiet({
    lost: new Promise(resolve => {
      lose = () => resolve({ reason: 'unknown', message: 'lost by the test' });
    }),
    limits: { maxTextureDimension2D: 4096, maxVertexBuffers: 8, maxVertexAttributes: 16, maxVertexBufferArrayStride: 2048, maxStorageBufferBindingSize: 1 << 27, ...limits },
    features: new Set(features),
    queue: quiet({
      writeBuffer: (buffer, offset, data, from = 0, count) => {
        const size = ArrayBuffer.isView(data) ? data.BYTES_PER_ELEMENT : 1,
          start = (data.byteOffset ?? 0) + from * size,
          bytes = count === undefined ? data.byteLength - from * size : count * size;
        const copy = (ArrayBuffer.isView(data) ? data.buffer : data).slice(start, start + bytes);
        new Uint8Array(buffer.data).set(new Uint8Array(copy), offset);
        lists.writes.push({ buffer, offset, data: copy });
      },
      writeTexture: (to, data, layout, size) =>
        lists.writes.push({
          texture: to.texture,
          mipLevel: to.mipLevel ?? 0,
          layer: to.origin?.[2] ?? 0,
          size: [...size],
          bytes: new Uint8Array(ArrayBuffer.isView(data) ? data.buffer : data, layout.offset ?? 0, (data.byteLength ?? 0) - (ArrayBuffer.isView(data) ? 0 : (layout.offset ?? 0))).slice(0, layout.bytesPerRow)
        }),
      onSubmittedWorkDone: async () => undefined
    }),
    createTexture: texture,
    createBuffer: ({ size, usage, label }) => {
      const buffer = { kind: 'buffer', size, usage, label, data: new ArrayBuffer(size), destroy: () => live.delete(buffer) };
      live.add(buffer);
      lists.buffers.push(buffer);
      return buffer;
    },
    createSampler: descriptor => ({ kind: 'sampler', descriptor }),
    createShaderModule: ({ code, label }) => ({ code, label, getCompilationInfo: async () => ({ messages: [] }) }),
    createBindGroupLayout: descriptor => ({ ...descriptor }),
    createPipelineLayout: descriptor => ({ ...descriptor }),
    createBindGroup: descriptor => {
      const group = { ...descriptor };
      lists.bindGroups.push(group);
      return group;
    },
    createRenderPipeline: pipelineOf,
    createRenderPipelineAsync: async descriptor => pipelineOf(descriptor),
    createCommandEncoder: () => quiet({ beginRenderPass, finish: () => ({}) }),
    popErrorScope: async () => null
  });
  return {
    device,
    current,
    live,
    lose,
    canvas: { width, height, getContext: () => quiet({ getCurrentTexture: () => current }) },
    ...lists,
    take() {
      const taken = Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, list.splice(0)]));
      return taken;
    },
    /** What is bound at a binding of a group of a draw: a buffer, a view or a sampler. */
    bound(draw, group, binding) {
      const entry = draw.groups[group]?.entries.find(item => item.binding === binding);
      return entry?.resource?.buffer ?? entry?.resource;
    },
    /** The binding numbers a draw's pipeline has in a group. */
    bindings: (draw, group) =>
      draw.pipeline.descriptor.layout.bindGroupLayouts[group].entries.map(entry => entry.binding),
    bytesOf: ({ width: w, height: h, format, depthOrArrayLayers: d }) => w * h * d * (BYTES[format] ?? 4)
  };
}

/** Every call made on the WebGL2 context of a stand-in from world3d-recording.mjs, as [name, ...arguments]. */
export function recordCalls(recording) {
  const calls = [],
    { gl } = recording,
    seen = new Proxy(gl, {
      get(target, key) {
        const value = target[key];
        return typeof value !== 'function'
          ? value
          : (...given) => {
              const result = value(...given);
              calls.push(Object.assign([key, ...given], { result }));
              return result;
            };
      }
    });
  const { getContext } = recording.canvas;
  recording.canvas.getContext = (...given) => (getContext(...given), seen);
  return { calls, gl: seen, take: () => calls.splice(0) };
}
