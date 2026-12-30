// SPDX-License-Identifier: Apache-2.0
// Independent browser experiment. Use a dedicated WebGPU canvas and device,
// or lend a device only. This does not attach to the World3D renderer.
// const probe = await createWaterFftProbe({ canvas, size: 64 });
// if (probe.status === 'ready') probe.draw(2, 'fft'); // or 'analytic', same camera
// probe.dispose();
// Numeric check only: await (an 8 or 16 wide probe).verify(2), once before disposal.
import { spectrum, directInverse, evolved, errors } from './water-fft-math.mjs';
import { inverseSource, fourWaveSource, viewSource } from './water-fft-kernels.mjs';

// Numeric WebGPU usage constants keep the recorder and capability check usable without browser globals.
const COPY_SRC = 4, COPY_DST = 8, UNIFORM = 64, STORAGE = 128, MAP_READ = 1;
const unavailable = reason => ({ status: 'unavailable', reason, fallback: 'retain-existing-water', dispose() {} });

function seconds(time) {
  if (!Number.isFinite(time) || Math.abs(time) > 3600) throw new RangeError('probe time exceeds one hour');
  return Math.fround(time);
}

async function pipeline(device, label, code, entryPoint) {
  const module = device.createShaderModule({ label, code });
  return device.createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint } });
}

function group(device, program, buffers) {
  return device.createBindGroup({
    layout: program.getBindGroupLayout(0),
    entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })).filter(e => e.resource.buffer)
  });
}

async function makeView(device, canvas, size, surface, params, format) {
  const { width, height } = canvas;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > device.limits.maxTextureDimension2D || height > device.limits.maxTextureDimension2D)
    throw new RangeError('probe canvas dimensions');
  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('a dedicated WebGPU canvas is required');
  const module = device.createShaderModule({ label: 'water-fft-view', code: viewSource(size) });
  const render = (name, water) => device.createRenderPipelineAsync({
    label: 'water-fft-' + name, layout: 'auto',
    vertex: { module, entryPoint: name + 'Vertex' },
    fragment: { module, entryPoint: name + 'Fragment', targets: [{ format }] },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: water, depthCompare: water ? 'less' : 'always' }
  });
  const sky = await render('sky', false), sea = await render('water', true);
  const skyGroup = group(device, sky, [undefined, params]);
  const seaGroup = group(device, sea, [surface, params]);
  const depth = device.createTexture({
    label: 'water-fft-depth', format: 'depth24plus', size: [width, height], usage: 16
  });
  try {
    context.configure({ device, format, alphaMode: 'opaque' });
  } catch (error) {
    depth.destroy();
    throw error;
  }
  return {
    aspect: width / height,
    estimatedDepthBytes: width * height * 4,
    render(encoder) {
      if (width !== canvas.width || height !== canvas.height) throw new Error('resize requires a new probe');
      const pass = encoder.beginRenderPass({
        label: 'water-fft-view',
        colorAttachments: [{
          view: context.getCurrentTexture().createView(),
          clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store'
        }],
        depthStencilAttachment: {
          view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard'
        }
      });
      pass.setPipeline(sky);
      pass.setBindGroup(0, skyGroup);
      pass.draw(3);
      pass.setPipeline(sea);
      pass.setBindGroup(0, seaGroup);
      pass.draw(6 * size * size, 9);
      pass.end();
    },
    dispose() {
      depth.destroy();
      context.unconfigure();
    }
  };
}

/**
 * Run the two-dimensional inverse in two workgroup passes. The second pass
 * writes the same storage buffer that the vertex stage reads. No image
 * copies, mapping or per-frame CPU spectrum evaluation in draw().
 * If the device is lost, dispose and make a new probe with the same seed
 * and absolute time. The caller retains a supplied device.
 */
export async function createWaterFftProbe(options = {}) {
  const initial = spectrum(options), n = initial.size;
  const gpu = globalThis.navigator?.gpu;
  let device = options.device;
  const owned = device === undefined;
  if (owned) {
    const adapter = await gpu?.requestAdapter();
    if (!adapter) return unavailable('no WebGPU adapter');
    device = await adapter.requestDevice();
  }
  const buffers = [];
  let view, disposed = false, verified = false;
  const life = { lost: false };
  // Keep only a small token on the device's lifetime promise.
  device.lost?.then(() => { life.lost = true; });
  function dispose() {
    if (disposed) return;
    disposed = true;
    view?.dispose();
    for (const buffer of buffers) buffer.destroy();
    if (owned) device.destroy();
  }
  function requireLive() {
    if (disposed) throw new Error('FFT probe disposed');
    if (life.lost) throw new Error('FFT device lost, recreate the probe');
  }
  const unsupported = message => {
    dispose();
    return unavailable(message);
  };
  try {
    if (typeof device.createComputePipelineAsync !== 'function' ||
        typeof device.createCommandEncoder !== 'function') return unsupported('compute API unavailable');
    const limits = device.limits;
    if (limits && (limits.maxComputeWorkgroupSizeX < n || limits.maxComputeInvocationsPerWorkgroup < n ||
        limits.maxComputeWorkgroupStorageSize < n * 8 || limits.maxComputeWorkgroupsPerDimension < n ||
        limits.maxStorageBufferBindingSize < n * n * 16 || limits.maxStorageBuffersPerShaderStage < 2))
      return unsupported('compute limits are below the requested grid');
    // The desktop bridge currently exposes throwing stubs. Presence alone
    // does not prove compute support. Real shader and validation errors propagate.
    const rows = await pipeline(device, 'water-fft-rows', inverseSource(n, false), 'inverse');
    const columns = await pipeline(device, 'water-fft-columns', inverseSource(n, true), 'inverse');
    const four = await pipeline(device, 'water-fft-four', fourWaveSource(n), 'four');
    const encoder = device.createCommandEncoder();
    if (typeof encoder.beginComputePass !== 'function') return unsupported('compute pass unavailable');
    encoder.beginComputePass({ label: 'water-fft-capability' }).end();
    encoder.finish();
    requireLive();
    const make = (label, size, usage) => {
      const buffer = device.createBuffer({ label: 'water-fft-' + label, size, usage });
      buffers.push(buffer);
      return buffer;
    };
    const count = n * n;
    const modes = make('spectrum', 16 * count, STORAGE | COPY_DST);
    const horizontal = make('intermediate', 8 * count, STORAGE);
    const surface = make('height', 8 * count, STORAGE | (n <= 16 ? COPY_SRC : 0));
    const params = make('params', 16, UNIFORM | COPY_DST);
    const clock = new Float32Array(4);
    const rowGroup = group(device, rows, [modes, horizontal, params]);
    const columnGroup = group(device, columns, [horizontal, surface]);
    const fourGroup = group(device, four, [surface, params]);
    device.queue.writeBuffer(modes, 0, initial.data);
    if (options.canvas) {
      const format = options.format ?? gpu?.getPreferredCanvasFormat() ?? 'bgra8unorm';
      view = await makeView(device, options.canvas, n, surface, params, format);
    }
    requireLive();
    clock[1] = view?.aspect ?? 1;
    const encode = (time, mode, readback) => {
      requireLive();
      if (mode !== 'fft' && mode !== 'analytic') throw new RangeError('mode');
      clock[0] = seconds(time);
      device.queue.writeBuffer(params, 0, clock);
      const command = device.createCommandEncoder();
      const dispatch = (label, program, bindings) => {
        const pass = command.beginComputePass({ label });
        pass.setPipeline(program);
        pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(n);
        pass.end();
      };
      if (mode === 'fft') {
        dispatch('spectrum and rows', rows, rowGroup);
        dispatch('columns', columns, columnGroup);
      } else {
        dispatch('four periodic waves', four, fourGroup);
      }
      if (readback) command.copyBufferToBuffer(surface, 0, readback, 0, count * 8);
      else view?.render(command);
      device.queue.submit([command.finish()]);
    };
    return {
      get status() { return disposed ? 'disposed' : life.lost ? 'lost' : 'ready'; },
      size: n,
      seed: initial.seed,
      // Logical allocations only. Excludes swap chain, compiler, driver and staging overhead.
      memory: { buffers: count * 32 + 16, estimatedDepth: view?.estimatedDepthBytes ?? 0,
        verificationTemporary: n <= 16 ? 8 * count : 0 },
      draw(time, mode = 'fft') { encode(time, mode); },
      async verify(time = 2) {
        requireLive();
        if (n > 16) throw new RangeError('readback is restricted to grids of 8 or 16');
        if (verified) throw new Error('one verification per probe');
        const t = seconds(time);
        verified = true;
        const buffer = device.createBuffer({ label: 'water-fft-reference', size: count * 8, usage: MAP_READ | COPY_DST });
        try {
          encode(t, 'fft', buffer);
          await buffer.mapAsync(1);
          requireLive();
          const observed = new Float32Array(buffer.getMappedRange());
          const result = errors(observed, directInverse(evolved(initial, t), n));
          buffer.unmap();
          const tolerance = 0.0001;
          return { ...result, size: n, time: t, tolerance,
            pass: result.maxHeightError <= tolerance && result.maxImaginary <= tolerance };
        } finally {
          buffer.destroy();
        }
      },
      dispose
    };
  } catch (error) {
    dispose();
    if (error?.name === 'NotSupportedError') return unavailable(error.message);
    throw error;
  }
}
