// SPDX-License-Identifier: Apache-2.0
// For runtime-sdk/desktop/webgpu/prepare.mjs. Render the same logical frames after any loading slices.
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { detailScene } from './detail-scenes.mjs';

export async function start(canvas) {
  const query = new URLSearchParams(location.search);
  const name = query.get('case') || 'T4',
    mode = query.get('mode') || 'new';
  const length = Number(query.get('length') || 120);
  if (!Number.isInteger(length) || length < 1 || length > 600) throw Error('length must be 1 to 600');
  const renderer = await createWebGPURenderer3D({
    canvas,
    antialias: true,
    shadowAtlasSize: 1024,
    powerPreference: 'high-performance'
  });
  renderer.setSize(1280, 720, 1);
  const start = performance.now();
  const sample = await detailScene(name, mode);
  const { scene, camera } = sample;
  const built = performance.now();
  const frames = [],
    slices = [];
  let token,
    disposed = false;
  const next = () =>
    new Promise(resolve => {
      token = requestAnimationFrame(resolve);
    });
  async function run() {
    await next();
    const ready = performance.now();
    if (name === 'T1' || name === 'T2') {
      // Compile both representations before the first step, without advancing the crowd clock.
      sample.update(0, 0);
      await renderer.preparePipelines(scene, camera);
      await next();
    }
    const compiled = performance.now();
    let since = compiled;
    if (name === 'T1' && mode === 'new') {
      await renderer.prepareSceneTextures(scene, camera, {
        budgetMs: 2,
        maxBytesPerSlice: 2 * 1024 * 1024,
        yieldFrame: async () => {
          slices.push(performance.now() - since);
          await next();
          since = performance.now();
        }
      });
      slices.push(performance.now() - since);
      await next();
    }
    const prepared = performance.now();
    for (let i = 0; i < length; i++) {
      const begin = performance.now();
      sample.update(i);
      const pose = performance.now();
      const metrics = renderer.measureFrame(() => renderer.render(scene, camera), { gpuTiming: i % 4 === 0 });
      const end = performance.now();
      const stream = renderer.info.textureStreaming;
      frames.push({
        i,
        begin,
        poseMs: pose - begin,
        cpuMs: end - begin,
        metrics,
        streamBytes: stream?.frameUploadBytes,
        resident: stream?.residentBytes,
        waiting: stream?.waiting,
        ...sample.stats?.()
      });
      await next();
    }
    for (let i = 0; i < 6; i++) {
      renderer.pollFrameTimings();
      await next();
    }
    const summary = {
      name,
      mode,
      length,
      buildMs: built - start,
      compileMs: compiled - ready,
      prepareMs: prepared - compiled,
      slices,
      streaming: renderer.info.textureStreaming
    };
    console.log('DETAIL_SUMMARY ' + JSON.stringify(summary));
    for (const row of frames) {
      const { metrics: m, ...fields } = row;
      console.log(
        'DETAIL_FRAME ' +
          JSON.stringify({
            ...fields,
            draws: m.drawCalls,
            triangles: m.triangles,
            submitMs: m.cpuSubmissionMs,
            gpu: m.gpuTime,
            passes: (m.allPasses || m.passes).length
          })
      );
    }
    // Leave the last logical picture on screen for a single final offscreen capture.
    const hold = () => {
      if (disposed) return;
      renderer.render(scene, camera);
      token = requestAnimationFrame(hold);
    };
    hold();
  }
  run().catch(error => {
    console.error('DETAIL_FAILED ' + (error.stack || error));
    globalThis.EgretDesktop?.fail(String(error));
  });
  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(token);
      renderer.dispose();
    }
  };
}
