// SPDX-License-Identifier: Apache-2.0
// Ports a small game written for this test and compares it with the original in a real browser. The repository holds no
// Egret 5 file, so this runs where EGRET_LEGACY_MODULES names a folder of Egret 5.1 to 5.4 modules. It also needs the
// Egret 7 bundle, TypeScript 5, esbuild, Playwright and a Chromium browser with a graphics device. The macOS job of
// migrate-release.yml has all of them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { comparePort } from '../../tools/egret-migrate/compare.mjs';
import { portProject } from '../../tools/egret-migrate/port.mjs';

const needed = [
  'EGRET_LEGACY_MODULES',
  'EGRET_MIGRATE_ENGINE',
  'EGRET_MIGRATE_TYPESCRIPT',
  'EGRET_MIGRATE_ESBUILD',
  'EGRET_MIGRATE_PLAYWRIGHT'
].filter(name => !process.env[name]);
const skip = needed.length > 0 && `Set ${needed.join(', ')}.`;

const game = `
class Main extends egret.DisplayObjectContainer {
  public taps: number = 0;
  public button: egret.Sprite = new egret.Sprite();
  private wheel: egret.Shape = new egret.Shape();

  public constructor() {
    super();
    this.addEventListener(egret.Event.ADDED_TO_STAGE, this.build, this);
  }

  private box(color: number, width: number, height: number, round: number = 0): egret.Shape {
    const shape = new egret.Shape();
    shape.graphics.lineStyle(3, 0x20364a);
    shape.graphics.beginFill(color, 0.9);
    shape.graphics.drawRoundRect(2, 2, width - 4, height - 4, round, round);
    shape.graphics.endFill();
    return shape;
  }

  private build(): void {
    (window as any).game = this;
    const { stageWidth, stageHeight } = this.stage;
    const sky = new egret.Shape(), slope = new egret.Matrix();
    slope.createGradientBox(stageWidth, 900, Math.PI / 2, 0, 0);
    sky.graphics.beginGradientFill(egret.GradientType.LINEAR, [0x9fd8f2, 0xfdf3d8], [1, 1], [0, 255], slope);
    sky.graphics.drawRect(0, 0, stageWidth, stageHeight);
    this.addChild(sky);

    // One tile, drawn once into a texture: as it is, stretched by nine parts, repeated, and turned.
    const stamp = new egret.Sprite();
    stamp.addChild(this.box(0xf2b544, 48, 48, 16));
    const tile = new egret.RenderTexture();
    tile.drawToTexture(stamp, new egret.Rectangle(0, 0, 48, 48));
    const panel = new egret.Bitmap(tile);
    panel.scale9Grid = new egret.Rectangle(16, 16, 16, 16);
    panel.x = 30.5; panel.y = 40; panel.width = 300; panel.height = 130;
    const floor = new egret.Bitmap(tile);
    floor.fillMode = egret.BitmapFillMode.REPEAT;
    floor.x = 350; floor.y = 40; floor.width = 250; floor.height = 130;
    this.addChild(panel); this.addChild(floor);

    const { graphics } = this.wheel;
    for (let i = 0; i < 6; i++) {
      graphics.beginFill([0xe4572e, 0x2e86ab, 0x3bb273][i % 3]);
      graphics.moveTo(0, 0);
      graphics.drawArc(0, 0, 70, i * Math.PI / 3, (i + 1) * Math.PI / 3);
      graphics.endFill();
    }
    this.wheel.x = 130; this.wheel.y = 280;
    this.addChild(this.wheel);

    const cut = new egret.Sprite(), hole = new egret.Shape();
    for (let i = 0; i < 5; i++) { const bar = this.box(0x7b5ea7, 130, 22); bar.y = i * 28; bar.skewX = 12; cut.addChild(bar); }
    hole.graphics.beginFill(0); hole.graphics.drawCircle(60, 66, 58); hole.graphics.endFill();
    cut.addChild(hole); cut.mask = hole; cut.x = 250; cut.y = 214;
    this.addChild(cut);

    const window_ = new egret.Sprite();
    for (let i = 0; i < 8; i++) { const dot = this.box(0xffffff, 40, 40, 40); dot.x = i * 26; dot.y = (i % 2) * 18; dot.blendMode = i % 2 ? egret.BlendMode.ADD : egret.BlendMode.NORMAL; dot.alpha = 0.7; window_.addChild(dot); }
    window_.scrollRect = new egret.Rectangle(10, 4, 150, 46); window_.x = 420; window_.y = 230;
    this.addChild(window_);

    const badge = this.box(0xe4572e, 90, 60, 20);
    badge.x = 440; badge.y = 310;
    badge.filters = [new egret.DropShadowFilter(6, 45, 0x000000, 0.5, 6, 6, 1)];
    this.addChild(badge);

    // Kept as a bitmap that only the graphics device holds.
    const sign = new egret.Sprite();
    sign.addChild(this.box(0x2e86ab, 74, 60, 14));
    sign.x = 546; sign.y = 310; sign.cacheAsBitmap = true;
    this.addChild(sign);

    // From Egret 5.3 on what is shown may have a tint. Shades in the middle tell how the two are multiplied.
    const greys = new egret.RenderTexture(), ramp = new egret.Shape();
    slope.createGradientBox(96, 60, 0, 0, 0);
    ramp.graphics.beginGradientFill(egret.GradientType.LINEAR, [0x282828, 0x808080], [1, 1], [0, 255], slope);
    ramp.graphics.drawRect(0, 0, 96, 60);
    greys.drawToTexture(ramp, new egret.Rectangle(0, 0, 96, 60));
    [0x505050, 0x604050, 0x405060].forEach((tint, i) => {
      const shade = new egret.Bitmap(greys), label = new egret.TextField(), both = new egret.Sprite();
      label.text = 'tint ' + i; label.size = 24; label.textColor = 0xb0c8e0; label.x = 14; label.y = 16;
      (shade as any).tint = (label as any).tint = tint;
      both.addChild(shade); both.addChild(label);
      both.x = 320 + 100 * i; both.y = 550; both.alpha = 1 - 0.1 * i;
      this.addChild(both);
    });

    const words = new egret.TextField();
    words.x = 30; words.y = 390; words.width = 560; words.size = 26; words.lineSpacing = 8; words.textColor = 0x20364a;
    words.textFlow = [{ text: 'Same tile, ' }, { text: 'three ways', style: { textColor: 0xe4572e, bold: true } }, { text: ' - and a line that is long enough to wrap at the edge of its box.' }];
    this.addChild(words);
    const title = new egret.TextField();
    title.text = 'KITE No. 7'; title.size = 44; title.bold = true; title.stroke = 4; title.strokeColor = 0x20364a; title.x = 330; title.y = 470;
    this.addChild(title);

    this.button.addChild(this.box(0x3bb273, 200, 80, 24));
    const count = new egret.TextField();
    count.width = 200; count.height = 80; count.size = 30; count.text = 'tap';
    count.textAlign = egret.HorizontalAlign.CENTER; count.verticalAlign = egret.VerticalAlign.MIDDLE;
    this.button.addChild(count);
    this.button.x = 60; this.button.y = 500; this.button.touchEnabled = true;
    this.button.addEventListener(egret.TouchEvent.TOUCH_TAP, () => {
      this.taps++;
      count.text = 'taps: ' + this.taps;
      egret.Tween.removeTweens(this.wheel);
      egret.Tween.get(this.wheel).to({ rotation: this.wheel.rotation + 97 }, 600, egret.Ease.backOut);
    }, this);
    this.addChild(this.button);
    this.addEventListener(egret.Event.ENTER_FRAME, () => { floor.rotation = Math.sin(this.wheel.rotation / 40) * 4; }, this);
  }
}
`;

/**
 * Both sides do this. The page turns from upright to wide in between, and the button must still answer. In the end
 * nothing moves any more, so the picture is drawn a few times and then only once in 60 frames.
 */
const steps = `export default async player => {
  await player.step(30);
  await player.shot('start');
  await player.press(() => window.game.button);
  for (const frame of [4, 9, 16]) {
    await player.step(frame);
    await player.shot('turning ' + frame);
  }
  await player.step(60);
  await player.resize(800, 720);
  await player.step(30);
  await player.shot('wide');
  await player.press(() => window.game.button);
  await player.step(50);
  await player.shot('after the second tap');
  await player.state('taps', () => window.game.taps);
  const drawn = () => player.evaluate(() => (window.egret7 ? window.egret7.status.frames : 0));
  const before = await drawn();
  await player.step(100);
  const more = (await drawn()) - before;
  if (more > 5) throw new Error('A stage on which nothing moved was drawn ' + more + ' times.');
  // Both requests arrive while the stage is still. The next refresh must keep every page already on screen.
  const frame = await player.evaluate(async () => {
    if (!window.egret7) return;
    const { reportMemoryPressure } = await import('./js/egret7-engine.js');
    const { status } = window.egret7;
    if (!status.game?.host.getTextureStatus) return;
    if (!status.diagnostics.textureSamples) throw new Error('The port took no texture samples.');
    if (!reportMemoryPressure) throw new Error('The texture Host did not expose reportMemoryPressure.');
    await status.game.host.whenIdle();
    reportMemoryPressure('moderate');
    reportMemoryPressure('critical');
    return status.frames;
  });
  await player.step(65);
  if (frame !== undefined) {
    const { frames, uploaded, missing, halved } = await player.evaluate(() => {
      const { frames, game } = window.egret7.status;
      const { bytes, missing, halved } = game.host.getTextureStatus();
      return { frames, uploaded: bytes.uploaded, missing, halved };
    });
    if (frames <= frame || uploaded || missing || halved) throw new Error('The stage failed to reuse its pages after pressure.');
  }
  await player.shot('still');
};
`;

/** Only the port loses its graphics devices here. The original would stay blank from then on. */
const losing = `export default async player => {
  await player.step(30);
  await player.evaluate(async () => {
    const devices = window.egret7
      ? [document.querySelector('canvas').getContext('webgl2'), egret.web.WebGLRenderContext.getInstance().context]
      : [];
    window.devices = devices.map(gl => ({ canvas: gl.canvas, way: gl.getExtension('WEBGL_lose_context') }));
    window.hear = name =>
      Promise.all(window.devices.map(({ canvas }) => new Promise(done => canvas.addEventListener(name, done, { once: true }))));
    const lost = window.hear('webglcontextlost');
    for (const { way } of window.devices) way.loseContext();
    await lost;
  });
  // The game goes on meanwhile. A browser gives nothing back before everybody has heard that it is lost.
  await player.step(8);
  await player.evaluate(async () => {
    const restored = window.hear('webglcontextrestored');
    for (const { way } of window.devices) way.restoreContext();
    await restored;
  });
  await player.step(2);
  await player.shot('drawn by the classic renderer');
  await player.step(150);
  await player.shot('drawn by Egret 7');
};
`;

/**
 * In Safari Egret 7 keeps the size of its first frame. It goes by the name of the browser, so that name is enough to see
 * that the port draws at the new size after the page turned.
 */
const turning = `export default async player => {
  const name = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  await player.page.addInitScript(name => Object.defineProperty(navigator, 'userAgent', { get: () => name }), name);
  await player.reload();
  await player.step(30);
  await player.shot('upright');
  await player.resize(800, 720);
  await player.step(60);
  await player.shot('wide');
};
`;

/**
 * The graphics device is busy for a second of real time while the clock of the page goes on at once. The engine gives a
 * device two frames at a time, so it has to be waited for.
 */
const busy = `export default async player => {
  await player.page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    window.busyUntil = 0;
    HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
      const gl = getContext.call(this, kind, ...more);
      if (kind !== 'webgl2' || !gl || Object.hasOwn(gl, 'clientWaitSync')) return gl;
      const wait = gl.clientWaitSync.bind(gl);
      gl.clientWaitSync = (...args) =>
        window.__compare.real.performance.now() < window.busyUntil ? gl.TIMEOUT_EXPIRED : wait(...args);
      return gl;
    };
  });
  await player.reload();
  await player.step(30);
  await player.press(() => window.game.button);
  await player.step(4);
  await player.evaluate(() => void (window.busyUntil = window.__compare.real.performance.now() + 1000));
  await player.step(60);
  await player.shot('after the device was busy');
};
`;

// Exercise the warning path independently of the graphics card's capacity. A real port receives two simulated late
// device warnings after a motionless frame. A screenshot after a reload must not erase the first page's warnings.
const short = `export default async player => {
  await player.page.route('**/js/egret7-engine.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: [
      "export * from './egret7-engine.js?original';",
      "import { createBrowserGame as open } from './egret7-engine.js?original';",
      "export function createBrowserGame(options) { window.warnGame = options.onWarning; return open(options); }"
    ].join(' ')
  }));
  await player.reload();
  await player.step(30);
  const frame = await player.evaluate(() => {
    if (!window.egret7) return;
    for (const code of ['TEXTURE_MEMORY_SHORT', 'TEXTURE_MEMORY_SHORT', 'FRAME_SHADER_BUDGET'])
      window.warnGame({ code, message: 'test warning' });
    return window.egret7.status.frames;
  });
  await player.step(2);
  if (frame !== undefined && await player.evaluate(() => window.egret7.status.frames) <= frame)
    throw new Error('A still stage was not drawn again after a memory warning.');
  await player.reload();
  await player.step(30);
  await player.shot('after a reload');
};`;

function project(dir) {
  const write = (key, data) => {
    const file = path.join(dir, 'kite', key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  write('egretProperties.json', { engineVersion: '5.3.10', modules: [{ name: 'egret' }, { name: 'tween' }] });
  write('tsconfig.json', { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src', 'libs'] });
  write(
    'index.html',
    `<!DOCTYPE html>
<html><head><style>html, body { margin: 0; height: 100%; background: #333; overflow: hidden; }</style></head><body>
<div style="width: 100%; height: 100%" class="egret-player" data-entry-class="Main" data-orientation="auto"
  data-scale-mode="fixedWidth" data-frame-rate="60" data-content-width="640" data-content-height="640"></div>
<script>
  var loadScript = function (list, done) {
    if (list.length === 0) return done();
    var s = document.createElement('script');
    s.src = list.shift(); s.async = false;
    s.addEventListener('load', function () { s.parentNode.removeChild(s); loadScript(list, done); });
    document.body.appendChild(s);
  };
  var xhr = new XMLHttpRequest();
  xhr.open('GET', './manifest.json?v=' + Math.random(), true);
  xhr.addEventListener('load', function () {
    var manifest = JSON.parse(xhr.response);
    loadScript(manifest.initial.concat(manifest.game), function () { egret.runEgret({ renderMode: 'webgl', audioType: 0 }); });
  });
  xhr.send(null);
</script></body></html>
`
  );
  write('manifest.json', {
    initial: ['egret/egret', 'egret/egret.web', 'tween/tween'].map(key => `libs/modules/${key}.js`),
    game: ['bin-debug/Main.js']
  });
  write('src/Main.ts', game);
  return path.join(dir, 'kite');
}

test('a ported game looks and answers as the original, also where the classic renderer shows it', { skip }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-kite-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ported = path.join(dir, 'ported');
  await portProject({ source: project(dir), out: ported, classicModules: process.env.EGRET_LEGACY_MODULES });
  fs.writeFileSync(path.join(dir, 'steps.mjs'), steps);
  const compare = (name, more) =>
    comparePort({
      ported,
      out: path.join(dir, name),
      steps: path.join(dir, 'steps.mjs'),
      view: '400x800',
      density: 2,
      ...more
    });
  for (const raster of ['gpu', 'cpu']) {
    const found = await compare(raster, { raster });
    t.diagnostic(`${raster}: ${found.status}, largest difference ${found.pictures.largest}, on ${found.device}`);
    assert.ok(['same', 'close'].includes(found.status), JSON.stringify({ ...found, sounds: undefined }, null, 1));
    assert.equal(found.pictures.same + found.pictures.close, 7);
    assert.equal(found.renderer.covered, 0);
    const { textureSamples, peakMissing, peakHalved, returns } = found.renderer.diagnostics;
    if (textureSamples) {
      assert.equal(textureSamples, found.renderer.frames);
      assert.deepEqual([peakMissing, peakHalved, returns], [0, 0, 0]);
      t.diagnostic(`${raster}: ${textureSamples} texture samples including redraw after two memory warnings`);
    }
    assert.equal(found.states.compared, 1);
  }
  // After its graphics device was lost and given back, both renderers draw what they drew before.
  fs.writeFileSync(path.join(dir, 'losing.mjs'), losing);
  const { pictures, renderer } = await compare('lost', { steps: path.join(dir, 'losing.mjs') });
  assert.ok(renderer.covered > 0);
  assert.equal(pictures.covered, 1);
  assert.equal(pictures.same + pictures.close, 1, JSON.stringify(pictures, null, 1));
  fs.writeFileSync(path.join(dir, 'turning.mjs'), turning);
  const turned = await compare('turned', { steps: path.join(dir, 'turning.mjs') });
  assert.ok(turned.renderer.covered > 0, 'The page took the name of Safari.');
  assert.equal(turned.pictures.same + turned.pictures.close, 2, JSON.stringify(turned, null, 1));
  assert.deepEqual(turned.errors.new, []);
  fs.writeFileSync(path.join(dir, 'busy.mjs'), busy);
  const waited = await compare('busy', { steps: path.join(dir, 'busy.mjs') });
  assert.equal(waited.renderer.covered, 0, JSON.stringify(waited.renderer));
  assert.equal(waited.pictures.same + waited.pictures.close, 1, JSON.stringify(waited.pictures, null, 1));
  fs.writeFileSync(path.join(dir, 'short.mjs'), short);
  const warned = await compare('short', { steps: path.join(dir, 'short.mjs') });
  assert.deepEqual(warned.failures, { old: [], new: [] });
  assert.deepEqual(warned.errors.new, []);
  assert.equal(warned.pictures.same + warned.pictures.close, 1);
  assert.equal(warned.status, 'incomplete');
  assert.deepEqual(warned.renderer.diagnostics.warnings, { TEXTURE_MEMORY_SHORT: 2, FRAME_SHADER_BUDGET: 1 });
  assert.match(fs.readFileSync(warned.report, 'utf8'), /FRAME_SHADER_BUDGET/);
  // Without WebGL 2 the classic renderer goes on. The canvas below it still takes the input at any size.
  fs.writeFileSync(path.join(ported, 'web/js/egret7-engine.js'), 'export {};\n');
  const covered = await compare('covered');
  assert.equal(covered.renderer.frames, 0);
  assert.equal(covered.pictures.covered, 7, JSON.stringify(covered.pictures));
  assert.deepEqual(covered.states.different, []);
});
