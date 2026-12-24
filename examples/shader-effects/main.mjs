// SPDX-License-Identifier: Apache-2.0
// All effects side by side with their parameters to try: index.html?backend=webgpu&lang=zh. With ?effect=<id> one of
// them fills the canvas, and with ?effect=crowd a thousand figures flash at different moments. verify.mjs drives the
// same page through `__effects`, on a clock that it moves itself (?clock=manual).
import { Bitmap, createSharedMaterial2D, Sprite } from '@egret/engine';
import { createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { createBrowserGame } from '@egret/engine/web/game';
import { hitFlash } from './effects/hit-flash.mjs';
import { createKit, HEIGHT, SCENES, WIDTH } from './scenes.mjs';

const query = new URLSearchParams(location.search),
  zh = (query.get('lang') ?? navigator.language).startsWith('zh'),
  backend = query.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  one = query.get('effect'),
  manual = query.get('clock') === 'manual',
  say = (en, cn) => (zh ? cn : en);
const { effects } = await (await fetch('./effects.json')).json();
if (one !== null && one !== 'crowd' && !(one in SCENES)) throw new Error(`There is no effect "${one}"`);
const shown = one === 'crowd' ? [] : one === null ? effects.map(effect => effect.id) : [one],
  columns = one === null ? 5 : 1,
  rows = Math.ceil(shown.length / columns) || 1;
const canvas = document.querySelector('canvas'),
  status = document.querySelector('#status'),
  problems = [];
const tell = text => {
  problems.push(text);
  status.textContent = problems.slice(-3).join('\n');
};
const game = await createBrowserGame({
  canvas,
  width: WIDTH * columns,
  height: HEIGHT * rows,
  backend,
  blendSpace: 'srgb',
  effects: true,
  pixelRatio: one === null ? 1 : 2,
  autoStart: false,
  update: () => manual || pose(game.engine.clock.elapsedSeconds),
  onWarning: warning => tell(`${warning.code} ${warning.cause?.cause?.message ?? ''}`.trim()),
  onError: error => tell(String(error))
});
const { scope } = game,
  kit = createKit(game, new URL('../../Wing/games/', import.meta.url).href),
  scenes = new Map();

/** The flat black and white grounds verify.mjs uses to tell how much of a pixel is covered. */
const grounds = new Map();
for (const [name, value] of [
  ['black', 0],
  ['white', 255]
]) {
  const pixels = new Uint8Array(64).fill(value);
  for (let index = 3; index < 64; index += 4) pixels[index] = 255;
  const node = scope.use(new Bitmap(await game.textureFromPixels(4, 4, pixels)));
  Object.assign(node, { scaleX: WIDTH / 4, scaleY: HEIGHT / 4, visible: false });
  grounds.set(name, node);
}

// The pictures are drawn much smaller than they were painted: read them blended, from smaller copies.
const smooth = createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' });
await Promise.all(
  shown.map(async (id, index) => {
    const cell = scope.use(new Sprite());
    cell.x = WIDTH * (index % columns);
    cell.y = HEIGHT * Math.floor(index / columns);
    cell.clipRect = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
    cell.sharedMaterial = smooth;
    game.stage.addChild(cell);
    const scene = await SCENES[id].build(kit, cell);
    scene.on(true);
    scenes.set(id, { ...scene, cell });
  })
);

/** A thousand figures of one picture under one material, each at its own moment of the flash. */
async function crowd() {
  const parent = Object.assign(scope.use(new Sprite()), { sharedMaterial: smooth }),
    figure = await kit.load('sailor'),
    use = createShaderMaterial2D(scope, { shader: hitFlash }),
    nodes = [];
  for (let index = 0; index < 1000; index++) {
    const node = scope.use(new Bitmap(figure));
    Object.assign(node, { x: (index % 40) * 7.7, y: Math.floor(index / 40) * 8.6 });
    node.scaleX = node.scaleY = 0.24;
    parent.addChild(node);
    nodes.push(node);
  }
  game.stage.addChild(parent);
  return {
    use,
    cell: parent,
    subject: parent,
    on(yes) {
      parent.material = yes ? use : null;
    },
    at(time) {
      for (const [index, node] of nodes.entries())
        node.setShaderParameter('amount', Math.round(100 * Math.max(0, Math.sin(time * 5 + index * 0.37))) / 100);
    }
  };
}
if (one === 'crowd') {
  const scene = await crowd();
  scene.on(true);
  scenes.set('crowd', scene);
}

const pointer = { id: undefined, place: undefined };
canvas.addEventListener('pointermove', event => {
  const box = canvas.getBoundingClientRect(),
    x = ((event.clientX - box.left) / box.width) * WIDTH * columns,
    y = ((event.clientY - box.top) / box.height) * HEIGHT * rows;
  pointer.id = shown[Math.floor(y / HEIGHT) * columns + Math.floor(x / WIDTH)];
  pointer.place = { x: x % WIDTH, y: y % HEIGHT };
});
canvas.addEventListener('pointerleave', () => (pointer.id = undefined));
const pose = time => {
  for (const [id, scene] of scenes) scene.at?.(time, pointer.id === id ? pointer.place : undefined);
};
const uses = [...scenes.values()].flatMap(scene => [scene.use, ...(scene.more ?? [])]),
  reports = await prepareShaders2D(game, uses).catch(error => {
    tell(`${error.code ?? error}`);
    return [];
  });

// The controls.
document.documentElement.lang = zh ? 'zh-CN' : 'en';
document.querySelector('h1').textContent = say('2D shader effects', '2D 着色器效果');
document.querySelector('#onWords').textContent = say('Shaders on', '打开着色器');
const link = (text, change) => {
  const to = new URLSearchParams(query);
  for (const [name, value] of Object.entries(change)) value === null ? to.delete(name) : to.set(name, value);
  const node = document.createElement('a');
  node.href = '?' + to;
  node.textContent = text;
  document.querySelector('#links').append(node, ' ');
};
link(backend === 'webgpu' ? 'WebGL2' : 'WebGPU', { backend: backend === 'webgpu' ? 'webgl2' : 'webgpu' });
link(zh ? 'English' : '中文', { lang: zh ? 'en' : 'zh' });
if (one !== null) link(say('All effects', '全部效果'), { effect: null });
document.querySelector('#on').addEventListener('change', event => {
  for (const scene of scenes.values()) scene.on(event.target.checked);
});
const hex = value => '#' + value.toString(16).padStart(6, '0');
function choose(id) {
  const effect = effects.find(item => item.id === id),
    scene = scenes.get(id),
    panel = document.querySelector('#panel');
  if (!effect || !scene) return;
  const title = document.createElement('h2'),
    words = document.createElement('p');
  title.textContent = effect.name[zh ? 'zh' : 'en'];
  words.textContent = effect.about[zh ? 'zh' : 'en'];
  panel.replaceChildren(title, words);
  const all = [scene.use, ...(scene.more ?? [])],
    set = (name, value) => all.forEach(use => (use.uniforms[name] = value));
  for (const [name, input] of Object.entries(scene.use.shader.uniforms)) {
    const value = scene.use.uniforms[name],
      parts = typeof value === 'number' ? [value] : [...value],
      row = document.createElement('label'),
      text = document.createElement('span');
    text.textContent = (input.label ?? name).split(' / ')[zh ? 1 : 0] ?? name;
    row.append(text);
    parts.forEach((part, index) => {
      if (index > 0) row.append(document.createElement('span'));
      const control = document.createElement('input'),
        out = document.createElement('output');
      if (input.type === 'color') Object.assign(control, { type: 'color', value: hex(part) });
      else Object.assign(control, { type: 'range', min: input.min, max: input.max, step: input.step, value: part });
      out.textContent = control.value;
      control.addEventListener('input', () => {
        out.textContent = control.value;
        parts[index] = input.type === 'color' ? parseInt(control.value.slice(1), 16) : Number(control.value);
        set(name, parts.length === 1 ? parts[0] : [...parts]);
      });
      row.append(control, out);
    });
    panel.append(row);
  }
}
canvas.addEventListener('click', () => pointer.id && choose(pointer.id));
choose(shown[0]);

let source = 0;
const hidden = new Map(),
  settle = () => game.host.whenIdle().catch(() => {});
globalThis.__effects = {
  reports,
  problems,
  area: one in SCENES ? SCENES[one].area : null,
  around: SCENES[one]?.around,
  corners: SCENES[one]?.corners ?? false,
  moments: one in SCENES ? SCENES[one].moments : [0.5],
  /**
   * Moves the clock to `time`, draws, and gives the pixels as base64 with the draw calls of the frame. `posed` is the
   * moment that the game's own tweens stand at: with an earlier one only the shader's clock moves on.
   */
  async draw(time, { on = true, ground, posed = time } = {}) {
    for (let left; (left = time - game.engine.clock.elapsedSeconds) > 1e-6; )
      game.engine.advanceTime((source += Math.min(left, 0.05)));
    for (const scene of scenes.values()) {
      scene.on(on);
      for (const [name, value] of Object.entries(SCENES[one]?.bare ?? {}))
        scene.use.uniforms[name] = ground === undefined ? scene.use.shader.uniforms[name].value : value;
      // On a flat ground only the figure with the effect is left.
      if (one !== 'crowd') {
        for (const [name, node] of grounds) {
          node.visible = name === ground;
          if (node.parent !== scene.cell) scene.cell.addChildAt(node, 0);
        }
        for (const [node, visible] of hidden) node.visible = visible;
        hidden.clear();
        if (ground !== undefined)
          for (let index = 0; index < scene.cell.numChildren; index++) {
            const node = scene.cell.getChildAt(index);
            if (node === scene.subject || [...grounds.values()].includes(node)) continue;
            hidden.set(node, node.visible);
            node.visible = false;
          }
      }
    }
    pose(posed);
    const drawn = game.drawFrame(game.frame) !== undefined;
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true });
    copy.drawImage(canvas, 0, 0);
    const { data, width, height } = copy.getImageData(0, 0, canvas.width, canvas.height);
    await settle();
    let text = '';
    for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000));
    return { drawn, width, height, pixels: btoa(text), draws: game.host.getFrameDrawCalls?.() };
  }
};
if (!manual) game.loop.start();
globalThis.__effectsReady = true;
