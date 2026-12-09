// SPDX-License-Identifier: Apache-2.0
// Runs in the browser: plays a MotionForge rig through Egret's shared WebGL2 or WebGPU host with Wing's player, which
// poses and draws it with the official Spine runtime, and reads the pixels back. verify-browser.mjs decides what they
// must be.
import * as egret from '@egret/engine';
import { createSharedWebGPUHost } from '@egret/engine/webgpu';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { mountSpine } from '/Wing/public/runtime/spine-player.mjs';

export async function run(backend, { width, height, stem, clip, until }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  document.body.append(canvas);
  const diagnostics = [];
  const options = {
    canvas,
    pixelRatio: 1,
    outputAlpha: 'premultiplied',
    enableReadback: true,
    onDiagnostic: d => diagnostics.push(d.code)
  };
  let device, host, engine, player;
  const report = { backend };
  try {
    if (backend === 'webgpu') {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error('WebGPU adapter unavailable');
      report.adapter = adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null;
      device = await adapter.requestDevice();
      host = createSharedWebGPUHost({ ...options, device: { kind: 'borrow', device } });
    } else host = createSharedWebGL2Host(options);
    engine = await egret.createEngineForProfile(
      { host, onDiagnostic: d => diagnostics.push(d.code) },
      'egret.shared-frame2d/1'
    );
    const skeleton = await (await fetch('/rig/' + stem + '.json')).json();
    const atlas = await (await fetch('/rig/' + stem + '.atlas')).text();
    const holder = new egret.DisplayObjectContainer();
    // The skeleton's origin is the bottom centre of the illustration.
    holder.x = width / 2;
    holder.y = height;
    engine.stage.addChild(holder);
    player = await mountSpine({
      egret,
      engine,
      parent: holder,
      skeleton,
      atlasText: atlas,
      pageUrl: name => '/rig/' + name
    });
    const frame = { width, height, outputAlpha: 'premultiplied', clearColor: 0, clearAlpha: 0 };
    const read = async () => {
      const ticket = host.requestReadback();
      engine.renderSharedFrame(frame);
      const pixels = await ticket;
      await host.whenIdle();
      return Array.from(pixels.bytes);
    };
    report.rest = await read();
    player.play(clip, { loop: false, mix: 0 });
    const events = [];
    // Sixtieths of a second, as a game's frames would come, then the remainder to land exactly on the sampled time.
    let time = 0;
    while (time + 1 / 60 < until) {
      events.push(...player.update(1 / 60).map(event => event.name));
      time += 1 / 60;
    }
    events.push(...player.update(until - time).map(event => event.name));
    report.posed = await read();
    // Past the end: the event is not delivered again.
    events.push(...player.update(2).map(event => event.name));
    report.events = events;
    report.clips = player.clips;
    player.dispose();
    player = undefined;
    report.diagnostics = diagnostics;
    report.closed = true;
  } finally {
    player?.dispose();
    if (engine) await engine.dispose();
    else if (host) await host.close();
    device?.destroy();
    canvas.remove();
  }
  return report;
}
