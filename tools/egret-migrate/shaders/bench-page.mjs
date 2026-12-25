// SPDX-License-Identifier: Apache-2.0
/**
 * Runs inside two pages of the review. Each draws the picture that a shader was given in the original, over a grey
 * ground, with the numbers it had at each moment: one with the Egret 5 of the game, one with the Egret 7 of the new game
 * and the file of its project. Nothing of either game runs there, so only the shader can make a difference.
 */

/** What the graphics card of the page calls itself. */
export function cardName() {
  const gl = document.createElement('canvas').getContext('webgl'),
    told = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(told ? told.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** In a page that has the scripts of the engine and no game. Gives data addresses of PNG pictures. */
export async function drawOldShader({ vertex, fragment, padding, way, picture, width, height, ground, moments }) {
  const { egret } = window;
  if (!egret?.CustomFilter) return { trouble: 'the pages of the original hold no Egret 5 with CustomFilter' };
  const errors = [],
    { error } = console;
  // Egret 5 only logs that a shader does not compile, and draws on with another one.
  console.error = console.log = (...words) => void errors.push(words.join(' '));
  const image = Object.assign(new Image(), { src: picture });
  await image.decode();
  const stage = await new Promise((resolve, reject) => {
    window.Main = class extends egret.DisplayObjectContainer {
      constructor() {
        super();
        this.once(egret.Event.ADDED_TO_STAGE, () => resolve(this.stage), this);
      }
    };
    document.body.innerHTML = `<div class="egret-player" style="width:${width}px;height:${height}px" data-entry-class="Main" data-scale-mode="noScale" data-frame-rate="60" data-content-width="${width}" data-content-height="${height}"></div>`;
    egret.runEgret({ renderMode: 'webgl', audioType: 0, calculateCanvasScaleFactor: () => 1 });
    setTimeout(() => reject(new Error('Egret 5 did not start within 10 seconds')), 10000);
  });
  if (egret.Capabilities.renderMode !== 'webgl') return { trouble: 'Egret 5 got no WebGL here' };
  const texture = new egret.Texture(),
    data = new egret.BitmapData(image);
  if (texture._setBitmapData) texture._setBitmapData(data);
  else texture.bitmapData = data;
  const wear = new egret.DisplayObjectContainer(),
    bitmap = new egret.Bitmap(texture),
    grey = new egret.Shape(),
    whole = new egret.DisplayObjectContainer();
  grey.graphics.beginFill(ground, 1);
  grey.graphics.drawRect(0, 0, width, height);
  grey.graphics.endFill();
  whole.addChild(grey);
  whole.addChild(wear);
  wear.addChild(bitmap);
  // One thing alone is drawn straight, and two are painted as one picture first. The second one shows nothing.
  if (way === 'offscreen') {
    const clear = new egret.Bitmap(texture);
    clear.scaleX = clear.scaleY = 0.0001;
    wear.addChild(clear);
  }
  [wear.x, wear.y] = [padding, padding];
  stage.addChild(whole);
  const shoot = () => {
    const paper = new egret.RenderTexture();
    paper.drawToTexture(whole, new egret.Rectangle(0, 0, width, height));
    const png = paper.toDataURL('image/png');
    paper.dispose();
    return png;
  };
  const plain = shoot(),
    frames = [];
  for (const uniforms of moments) {
    const filter = new egret.CustomFilter(vertex, fragment, structuredClone(uniforms));
    if (padding) filter.padding = padding;
    wear.filters = [filter];
    frames.push(shoot());
  }
  console.error = error;
  const trouble = errors.find(one => /shader|compile|program/i.test(one));
  return { plain, frames, ...(trouble && { trouble: trouble.slice(0, 400) }) };
}

/** In a page of the new game: `engine` and `module` are addresses, `create` the name of what the file exports. */
export async function openNewShader({
  engine,
  module,
  create,
  padding,
  way,
  picture,
  width,
  height,
  ground,
  backend,
  clearPadding
}) {
  const [sdk, file] = await Promise.all([import(engine), import(module)]),
    make =
      file[create] ?? Object.values(file).find(one => typeof one === 'function' && /^create\w*Filter$/.test(one.name));
  if (!make) return { trouble: `the file exports no ${create}` };
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px`;
  document.body.append(canvas);
  const game = await new Promise((resolve, reject) => {
    sdk
      .play({ canvas, width, height, backend, background: ground, pixelRatio: 1, pauseButton: false, setup: resolve })
      ?.catch?.(reject);
    setTimeout(() => reject(new Error('Egret 7 did not start within 20 seconds')), 20000);
  });
  const lease = await game.browser.loadTexture(picture),
    wear = new sdk.Sprite();
  // As on the old side: one thing alone is drawn straight, and two become one picture first.
  wear.addChild(new sdk.Bitmap(lease));
  if (way === 'offscreen') {
    const clear = new sdk.Bitmap(await game.browser.loadTexture(picture));
    clear.scaleX = clear.scaleY = 0.0001;
    wear.addChild(clear);
  }
  [wear.x, wear.y] = [padding, padding];
  game.world.addChild(wear);
  window.__shaderBench = { game, wear, make, clearPadding, prepare: sdk.prepareShaders2D, filter: undefined };
  return { backend: game.browser.backend };
}

/** Puts the numbers of a moment on it, or takes the shader away, and waits until that is on the screen. */
export async function showNewShader(uniforms) {
  const bench = window.__shaderBench,
    { wear, make } = bench;
  if (uniforms === null) wear.filters = [];
  else {
    if (!bench.filter) {
      bench.filter = make(uniforms);
      // A generated CustomFilter may carry the padding of another, offscreen use of this same source.
      if (bench.clearPadding && bench.filter.padding > 0) bench.filter.padding = 0;
      wear.filters = [bench.filter];
      // Translated and compiled when it is first used. Until then the object is drawn without it.
      const reports = await Promise.race([
        bench.prepare?.(bench.game.browser, [bench.filter]),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('the shader was not ready within 20 seconds')), 20000)
        )
      ]);
      const failed = reports?.find(one => one.state === 'failed');
      if (failed)
        throw new Error(
          failed.messages
            .filter(one => one.severity !== 'warning')
            .map(one => `${one.code} (${one.part} ${one.line}): ${one.text}`)
            .join(' ')
        );
    }
    for (const [name, value] of Object.entries(uniforms)) bench.filter.uniforms[name] = value;
  }
  for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
}

/** The numbers of every shader that something on the stage of the new game wears now, by the object that wears it. */
export function wornShaders() {
  let stage = window.__wingController?.runtime?.rawGame?.ui;
  if (!stage) return [];
  while (stage.parent) stage = stage.parent;
  const ids = (window.__shaderIds ??= new WeakMap()),
    found = [],
    nodes = [stage];
  const idOf = one => {
    if (!ids.has(one)) ids.set(one, (window.__shaderCount = (window.__shaderCount ?? 0) + 1));
    return ids.get(one);
  };
  const plain = given =>
    Object.fromEntries(
      Object.entries(given ?? {}).map(([name, value]) => [
        name,
        value !== null && typeof value === 'object' ? { ...value } : value
      ])
    );
  for (let i = 0; i < nodes.length && i < 65536; i++) {
    const node = nodes[i];
    if (node.visible === false) continue;
    for (const one of [...(node.filters ?? []), ...(node.material?.uniforms ? [node.material] : [])])
      if (one?.uniforms) found.push({ id: idOf(one), names: Object.keys(one.uniforms), uniforms: plain(one.uniforms) });
    for (let k = 0; k < (node.numChildren ?? 0); k++) nodes.push(node.getChildAt(k));
  }
  return found;
}
