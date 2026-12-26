// SPDX-License-Identifier: Apache-2.0
// One non-streaming synthetic atlas, 256 visible sprites and one texture. 26 move each frame.
// Performance.now() covers script + capture + submit. GPU timers run separately on the same
// warmed scene, without counting their query resolves or staging buffers as game work.
import {
  Bitmap,
  createAssetRef,
  createAssetType,
  createEngineForProfile,
  createImageData2D,
  createTexture,
  isTexture,
  SHARED_FRAME_PROFILE_2D
} from '@egret/engine';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { createSharedWebGPUHost } from '@egret/engine/webgpu';

const pending = [],
  gpuMs = [];
const stats = { draws: 0, readbacks: 0, passes: 0, uploadBytes: 0, textureWrites: 0 };
let counting = false,
  timing = false;
function watch(object, name, observe) {
  const fn = object[name].bind(object);
  object[name] = (...args) => {
    if (counting) observe(...args);
    return fn(...args);
  };
}
const tick = () => new Promise(requestAnimationFrame);

async function webgl(canvas, onDiagnostic) {
  const get = canvas.getContext.bind(canvas);
  let gl, info, ext;
  const queries = [];
  let active = false;
  canvas.getContext = (name, ...options) => {
    const context = get(name, ...options);
    if (name !== 'webgl2' || !context || gl) return context;
    gl = context;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    info = { renderer: gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER) };
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (ext && !gl.getQuery(ext.TIME_ELAPSED_EXT, ext.QUERY_COUNTER_BITS_EXT)) ext = null;
    const draw = gl.drawArrays.bind(gl);
    gl.drawArrays = (...args) => {
      if (counting) stats.draws++;
      if (timing && !active) {
        const query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        queries.push(query);
        active = true;
      }
      return draw(...args);
    };
    const fence = gl.fenceSync.bind(gl);
    gl.fenceSync = (...args) => {
      if (active) gl.endQuery(ext.TIME_ELAPSED_EXT);
      active = false;
      return fence(...args);
    };
    watch(gl, 'drawElements', () => stats.draws++);
    watch(gl, 'readPixels', () => stats.readbacks++);
    watch(gl, 'bindFramebuffer', (_, target) => {
      if (target) stats.passes++;
    });
    watch(gl, 'texSubImage2D', () => stats.textureWrites++);
    watch(gl, 'bufferSubData', (_, __, src, offset = 0, count = 0) => {
      const size = src.BYTES_PER_ELEMENT ?? 1;
      stats.uploadBytes += count ? count * size : src.byteLength - offset * size;
    });
    return context;
  };
  return {
    host: createSharedWebGL2Host({ canvas, pixelRatio: 1, onDiagnostic }),
    get device() {
      return info;
    },
    get timer() {
      return Boolean(ext);
    },
    start() {
      gl.getParameter(ext.GPU_DISJOINT_EXT);
    },
    async finish() {
      let complete = false;
      for (let i = 0; i < 120; i++) {
        await tick();
        if (queries.length && gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE)) {
          complete = !gl.getParameter(ext.GPU_DISJOINT_EXT);
          break;
        }
      }
      for (const query of queries) {
        if (complete) gpuMs.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(query);
      }
    },
    close() {}
  };
}

async function webgpu(canvas, onDiagnostic) {
  const adapter = await navigator.gpu.requestAdapter();
  const timer = adapter.features.has('timestamp-query');
  const d = await adapter.requestDevice({ requiredFeatures: timer ? ['timestamp-query'] : [] });
  const { vendor, architecture, description, isFallbackAdapter } = adapter.info;
  const encode = d.createCommandEncoder.bind(d);
  const submit = d.queue.submit.bind(d.queue);
  const work = new WeakMap(),
    available = [];
  const limit = 16,
    bytes = 16 * limit;
  let set, resolve;
  watch(d.queue, 'writeTexture', () => stats.textureWrites++);
  watch(d.queue, 'writeBuffer', (_, __, src, offset = 0, count) => {
    const size = src.BYTES_PER_ELEMENT ?? 1;
    stats.uploadBytes += count === undefined ? src.byteLength - offset * size : count * size;
  });
  d.createCommandEncoder = descriptor => {
    const encoder = encode(descriptor);
    if (!timing && !counting) return encoder;
    let index = 0;
    const begin = encoder.beginRenderPass.bind(encoder);
    watch(encoder, 'copyTextureToBuffer', () => stats.readbacks++);
    encoder.beginRenderPass = pass => {
      if (timing && index >= limit) throw Error('Too many timed render passes');
      const result = timing
        ? begin({
            ...pass,
            timestampWrites: {
              querySet: set,
              beginningOfPassWriteIndex: index * 2,
              endOfPassWriteIndex: index * 2 + 1
            }
          })
        : begin(pass);
      index++;
      if (counting) {
        stats.passes++;
        watch(result, 'draw', () => stats.draws++);
        watch(result, 'drawIndexed', () => stats.draws++);
      }
      return result;
    };
    if (timing) {
      const finish = encoder.finish.bind(encoder);
      encoder.finish = options => {
        if (index === 0) return finish(options);
        const target =
          available.pop() ??
          d.createBuffer({
            size: bytes,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
          });
        encoder.resolveQuerySet(set, 0, index * 2, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, target, 0, index * 16);
        const commands = finish(options);
        work.set(commands, { target, index });
        return commands;
      };
    }
    return encoder;
  };
  d.queue.submit = commands => {
    if (!timing) return submit(commands);
    const all = [...commands];
    submit(all);
    for (const item of all) {
      const record = work.get(item);
      if (!record) continue;
      const { target, index } = record;
      const i = pending.length;
      pending.push(
        target.mapAsync(GPUMapMode.READ, 0, 16 * index).then(() => {
          const rows = new BigUint64Array(target.getMappedRange(0, 16 * index));
          let ns = 0n;
          for (let j = 0; j < rows.length; j += 2) ns += rows[j + 1] - rows[j];
          gpuMs[i] = Number(ns) / 1e6;
          target.unmap();
          available.push(target);
        })
      );
    }
  };
  return {
    host: createSharedWebGPUHost({ canvas, pixelRatio: 1, device: { kind: 'borrow', device: d }, onDiagnostic }),
    device: { vendor, architecture, description, fallback: isFallbackAdapter ?? adapter.isFallbackAdapter },
    timer,
    start() {
      set = d.createQuerySet({ type: 'timestamp', count: 2 * limit });
      resolve = d.createBuffer({ size: bytes, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    },
    async finish() {
      await Promise.all(pending);
      for (const b of available) b.destroy();
      resolve.destroy();
      set.destroy();
    },
    close() {
      d.destroy();
    }
  };
}

export default async function* measure(backend, warm, n, canvas, scenario, arm, setup) {
  const diagnostics = [];
  const frame = { width: canvas.width, height: canvas.height, clearColor: 0x272d36, clearAlpha: 1 };
  const onDiagnostic = d => {
    if (diagnostics.length < 20) diagnostics.push(d.code);
  };
  const startBoot = performance.now();
  const hostSpec = await (backend === 'webgpu' ? webgpu : webgl)(canvas, onDiagnostic);
  const { host } = hostSpec;
  const sdk = await createEngineForProfile({ host, onDiagnostic, shutdownTimeoutMs: 20000 }, SHARED_FRAME_PROFILE_2D);
  const scope = sdk.createScope();
  const { device, timer } = hostSpec;
  const startupMs = performance.now() - startBoot;
  let visible = document.visibilityState === 'visible';
  document.addEventListener('visibilitychange', () => {
    visible &&= document.visibilityState === 'visible';
  });
  try {
    const pixels = new Uint8Array(256 * 256 * 4);
    for (let j = 0; j < 256 * 256; j++) pixels.set([j & 255, j >> 8, (j * 31) & 255, 224], j * 4);
    const type = createAssetType('bench-atlas', isTexture);
    sdk.assets.register(type, {
      async load() {
        return createTexture(createImageData2D({ width: 256, height: 256, pixels }));
      },
      dispose(texture) {
        texture.dispose();
      }
    });
    const lease = scope.use(await sdk.assets.acquire(createAssetRef(type, 'a'), { signal: scope.signal }));
    const fixture = setup?.(sdk, scope, lease, scenario, arm);
    const all = fixture
      ? []
      : Array.from({ length: 256 }, (_, i) => {
          const item = scope.use(new Bitmap(lease));
          item.x = (i * 37) % 1080;
          item.y = (i * 53) % 520;
          item.scaleX = item.scaleY = 12;
          item.sourceRect = { x: (i % 16) * 16, y: (i >> 4) * 16, width: 16, height: 16 };
          sdk.stage.addChild(item);
          return item;
        });
    function step(k) {
      if (fixture) return fixture.step(k);
      const dx = k % 2 === 0 ? 1 : -1;
      for (let i = 0; i < all.length; i += 10) all[i].x += dx;
    }
    function draw(k) {
      step(k);
      if (fixture) sdk.renderSharedFrame(frame);
      else host.renderSharedFrame(sdk.captureSharedFrame(frame));
    }
    const t0 = performance.now();
    draw(0);
    await host.whenIdle();
    const firstMs = performance.now() - t0;
    const firstCache = fixture && (await fixture.initialize(draw, host));
    for (let i = 1; i < warm; i++) {
      draw(i);
      await host.whenIdle();
    }
    const counterFrames = fixture ? 300 : 16;
    const initial = fixture?.status();
    counting = true;
    const before = host.getSharedStatus().resources;
    for (let k = 0; k < counterFrames; k++) {
      draw(k);
      await host.whenIdle();
    }
    counting = false;
    const after = host.getSharedStatus().resources;
    const warmed = fixture?.status();
    yield 'ready';
    const samples = [];
    const blockSize = Math.min(60, n);
    for (let k = 0; k < n; k++) {
      let stamp = await tick();
      let skipped = 0;
      // Same two-frame capacity as BrowserFrameLoop; keep the wait in the frame interval.
      while (host.getStatus().pendingFrames >= 2) {
        if (++skipped > 240) throw Error('Host failed to retire frames');
        stamp = await tick();
      }
      if (k % blockSize) samples[k - 1].interval = stamp - samples[k - 1].stamp;
      const start = performance.now();
      step(k);
      const changed = performance.now();
      let accepted = true;
      let prepared;
      try {
        if (fixture) {
          // Both arms must use the public render transaction. A preview cannot fill the cache.
          sdk.renderSharedFrame(frame);
        } else {
          const captured = sdk.captureSharedFrame(frame);
          prepared = performance.now();
          host.renderSharedFrame(captured);
        }
      } catch (e) {
        if ([e?.code, e?.cause?.code].some(code => /_BACKPRESSURE$/.test(code))) accepted = false;
        else throw e;
      }
      const sent = performance.now();
      samples.push({
        stamp,
        skipped,
        step: changed - start,
        total: sent - start,
        accepted,
        ...(fixture
          ? { render: sent - changed }
          : { capture: (prepared ?? sent) - changed, submit: sent - (prepared ?? sent) })
      });
      if ((k + 1) % blockSize === 0) {
        samples[k].interval = (await tick()) - stamp;
        await host.whenIdle();
        yield 'cpu';
      }
    }
    if (timer) {
      hostSpec.start();
      timing = true;
      for (let k = 0; k < n; k++) {
        draw(k);
        await host.whenIdle();
        if ((k + 1) % blockSize === 0) yield 'gpu';
      }
      await hostSpec.finish();
      timing = false;
    }
    const status = host.getSharedStatus();
    return {
      backend,
      arm,
      scenario,
      startupMs,
      firstMs,
      timer,
      device,
      visible,
      diagnostics,
      firstCache,
      initial,
      warmed,
      final: fixture?.status(),
      userAgent: navigator.userAgent,
      crossOriginIsolated: globalThis.crossOriginIsolated,
      width: canvas.width,
      height: canvas.height,
      dpr: window.devicePixelRatio,
      counterFrames,
      counters: {
        ...stats,
        pageUpload: after.totals.pageWriteBytes - before.totals.pageWriteBytes,
        readbackPeak: status.resources.highWater.pending.readbackCreditBytes,
        readyBytes: status.resources.current.images.readyBytes
      },
      failure: host.getStatus().firstFailure?.code,
      samples,
      gpuMs
    };
  } finally {
    scope.dispose();
    await sdk.dispose();
    hostSpec.close();
  }
}
