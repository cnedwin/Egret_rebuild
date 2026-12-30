// SPDX-License-Identifier: Apache-2.0
// A static world and successive Play games must coexist on one GPUDevice.
// At the end the picture is either the world alone or the latest UI over it.
import {play} from '@egret/engine/play';
import {createSkinUi} from '@egret/engine/web/skin';

export async function start(canvas) {
  const fail = reason => { throw reason; };
  const require = (ok, what) => { if (!ok) throw Error(what); };
  const device = await (await navigator.gpu.requestAdapter()).requestDevice();
  canvas.width = 400;
  canvas.height = 240;
  const context = canvas.getContext('webgpu');
  context.configure({device, format: navigator.gpu.getPreferredCanvasFormat()});
  const draw = () => {
    const command = device.createCommandEncoder();
    command.beginRenderPass({colorAttachments: [{view: context.getCurrentTexture().createView(), loadOp: 'clear',
      storeOp: 'store', clearValue: [0.04, 0.1, 0.16, 1]}]}).end();
    device.queue.submit([command.finish()]);
  };
  draw();
  let world = 0, taps = 0, input, step = 0, submissions = 0, keyLeaks = 0;
  canvas.addEventListener('click', () => world++);
  window.addEventListener('keydown', () => keyLeaks++);
  const open = () => play({width: 400, height: 240, transparent: true, fit: 'expand', backend: 'webgpu',
    audio: false, renderMode: 'on-demand', onError: fail,
    onFrameTiming: sample => { if (sample.outcome === 'submitted') submissions++; },
    setup(game) {
      const ui = createSkinUi(game, {onError: fail});
      const root = ui.screen();
      ui.button({in:root, width:180, height:60, centerX:0, centerY:0, text:'继续 / Go', onTap() { taps++; }});
      input = ui.input({in:root, width:200, height:52, centerX:0, centerY:78, maxLength:8});
    }
  });

  // The 400 x 240 logical viewport needs density two at 100% and three at 150%.
  // The explicit multiplier must stay at one regardless of display scaling.
  const scale = Math.ceil(2 * devicePixelRatio - 1e-6);
  for (const [options, width, height] of [[{}, 200 * scale, 120 * scale], [{pixelRatio: 1}, 200, 120]]) {
    const first = await play({width: 200, height: 120, transparent: true, fit: 'expand', backend: 'webgpu',
      audio: false, ...options, setup() {}});
    try {
      first.browser.drawFrame(first.browser.frame);
      require(first.canvas.width === width && first.canvas.height === height,
        `Expected UI width ${width}, got ${first.canvas.width} x ${first.canvas.height}`);
    } finally {
      await first.dispose();
    }
  }
  const first = await open();
  await first.dispose();
  require(context.getConfiguration()?.device === device, 'Closing UI took the world device');
  // Leave the main picture untouched while the second UI updates.
  const game = await open();
  const detach = location.search === '?detach';
  function frame() {
    if (++step === 34) {
      const result = {taps, world, submissions, text: input.text, editing:input.editing, keyLeaks};
      console.info('skin-results ' + JSON.stringify(result));
      require(submissions > 0 && taps === 1 && world === 1, 'UI hit or empty space was routed incorrectly');
      require(input.text === '你好' && !input.editing && !keyLeaks, 'Input committed incorrectly or a key reached the world');
      if (detach) void game.dispose().then(() => {
        require(context.getConfiguration()?.device === device, 'Lost world after UI');
        console.info('skin-detached');
      });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {async dispose() { await game.dispose(); console.info('skin-closed'); }};
}
