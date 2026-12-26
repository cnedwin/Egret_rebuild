// SPDX-License-Identifier: Apache-2.0
// Runs in the same bundle as the shared timer helpers. A direct draw includes the normal
// presentation pass. A render texture update does not. Time its later composition separately.
import { Sprite } from '@egret/engine';
import { createRenderTexture2D } from '@egret/engine/display';

export async function* target(backend, warm, n, canvas, scenario, arm) {
  const side = 1024,
    counterFrames = 300;
  const diagnostics = [];
  const onDiagnostic = d => {
    if (diagnostics.length < 20) diagnostics.push(d.code);
  };
  canvas.width = canvas.height = side;
  const frame = { width: side, height: side, clearColor: 0, clearAlpha: 0 };
  const spec = await (backend === 'webgpu' ? webgpu : webgl)(canvas, onDiagnostic);
  const { host } = spec;
  const sdk = await createEngineForProfile({ host, onDiagnostic, shutdownTimeoutMs: 20000 }, SHARED_FRAME_PROFILE_2D);
  const scope = sdk.createScope();
  const { device, timer } = spec;
  let visible = document.visibilityState === 'visible';
  document.addEventListener('visibilitychange', () => {
    visible &&= document.visibilityState === 'visible';
  });
  try {
    const pixels = new Uint8Array(256 * 256 * 4);
    for (let i = 0; i < 256 * 256; i++) pixels.set([i & 255, i >> 8, (31 * i) & 255, 224], 4 * i);
    const type = createAssetType('offscreen-atlas', isTexture);
    sdk.assets.register(type, {
      async load() {
        return createTexture(createImageData2D({ width: 256, height: 256, pixels }));
      },
      dispose(texture) {
        texture.dispose();
      }
    });
    const lease = scope.use(await sdk.assets.acquire(createAssetRef(type, 'a'), { signal: scope.signal }));
    const panel = sdk.stage.addChild(scope.use(new Sprite()));
    for (let i = 0; i < 256; i++) {
      const image = panel.addChild(new Bitmap(lease));
      image.x = (i % 16) * 64;
      image.y = (i >> 4) * 64;
      image.scaleX = image.scaleY = 4;
      image.sourceRect = { x: (i % 16) * 16, y: (i >> 4) * 16, width: 16, height: 16 };
    }
    const snapshot = arm === 'c' ? createRenderTexture2D(sdk, scope) : undefined;
    const options = { rect: { x: 0, y: 0, width: side, height: side } };
    function direct() {
      host.renderSharedFrame(sdk.captureSharedFrame(frame));
      return host.whenIdle();
    }
    const draw = snapshot ? () => snapshot.draw(panel, options) : direct;
    const first = performance.now();
    await draw();
    const firstMs = performance.now() - first;
    for (let i = 1; i < warm; i++) await draw();
    yield 'ready';
    const startRevision = snapshot?.revision;
    const samples = [];
    const before = host.getSharedStatus().resources;
    counting = true;
    for (let i = 0; i < counterFrames; i++) {
      const start = performance.now();
      const finished = draw();
      const issued = performance.now();
      await finished;
      samples.push({ issuedMs: issued - start, elapsedMs: performance.now() - start, revision: snapshot?.revision });
    }
    counting = false;
    const after = host.getSharedStatus().resources;
    yield 'counters';
    if (timer) {
      spec.start();
      timing = true;
      for (let i = 0; i < n; i++) {
        await draw();
        if ((i + 1) % 60 === 0) yield 'gpu';
      }
      if (snapshot) {
        sdk.stage.removeChild(panel);
        sdk.stage.addChild(snapshot.display);
        for (let i = 0; i < counterFrames; i++) await direct();
      }
      await spec.finish();
      timing = false;
    }
    return {
      backend,
      arm,
      scenario,
      timer,
      device,
      visible,
      diagnostics,
      firstMs,
      startRevision,
      userAgent: navigator.userAgent,
      crossOriginIsolated: globalThis.crossOriginIsolated,
      width: canvas.width,
      height: canvas.height,
      dpr: window.devicePixelRatio,
      state: snapshot?.state,
      revision: snapshot?.revision,
      counterFrames,
      samples,
      counters: {
        ...stats,
        pageUpload: after.totals.pageWriteBytes - before.totals.pageWriteBytes,
        readbackPeak: after.highWater.pending.readbackCreditBytes,
        readyBytes: after.current.images.readyBytes
      },
      failure: host.getStatus().firstFailure?.code,
      gpuMs: gpuMs.slice(0, n),
      composeMs: gpuMs.slice(n)
    };
  } finally {
    scope.dispose();
    await sdk.dispose();
    spec.close();
  }
}
