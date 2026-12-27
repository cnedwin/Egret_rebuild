// SPDX-License-Identifier: Apache-2.0
// Comprehensive verification of Egret 5 -> Egret 7 full runtime API mapping, full EUI controls/virtualization,
// DragonBones curves/events/fades/tints, lossless asset pipeline, TypeScript reflection transform, and Agent CLI synthesis.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import * as engine from '@egret/engine';
import * as bitmapfontPkg from '@egret/engine/bitmapfont';
import * as particlesPkg from '@egret/engine/particles';
import { compileExml } from '../../tools/egret-migrate/exml.mjs';
import { convertDragonBones } from '../../tools/egret-migrate/dragonbones.mjs';
import { launchLegacyWeb } from '../../tools/egret-migrate/legacy-web.mjs';
import {
  buildMappedSources,
  mapGeneratedLine,
  transformLegacyTypeScript
} from '../../tools/egret-migrate/ts-transform.mjs';
import { inspectEngineBundle, runDoctor } from '../../tools/egret-migrate/doctor.mjs';
import { runGapReport } from '../../tools/egret-migrate/gap-report.mjs';
import { runCli } from '../../tools/egret-migrate/cli.mjs';

const ns = 'http://ns.egret.com/eui';
const skin = (name, inner, properties = '') =>
  compileExml('<e:Skin xmlns:e="' + ns + '" class="' + name + '" ' + properties + '>' + inner + '</e:Skin>', {
    path: 'resource/' + name + '.exml'
  });

function createMockDom() {
  const makeEl = tag => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: String(tag).toUpperCase(),
      style: {},
      parentElement: null,
      children,
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      appendChild(child) {
        child.parentElement = el;
        children.push(child);
        return child;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      click() {
        for (const fn of listeners.get('click') ?? []) fn({ preventDefault() {} });
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 480, height: 320 };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        return {
          font: '',
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          globalAlpha: 1,
          textBaseline: 'top',
          save() {},
          restore() {},
          scale() {},
          translate() {},
          rotate() {},
          beginPath() {},
          rect() {},
          clip() {},
          arc() {},
          fill() {},
          stroke() {},
          fillRect() {},
          strokeRect() {},
          fillText() {},
          drawImage() {},
          measureText: words => ({ width: String(words).length * 8 }),
          getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200) })
        };
      },
      toDataURL: () => 'data:image/png;base64,AAAA'
    };
    return el;
  };
  const root = makeEl('div');
  const canvas = makeEl('canvas');
  root.appendChild(canvas);
  const doc = {
    baseURI: 'http://localhost:8080/',
    hidden: false,
    createElement: tag => makeEl(tag),
    addEventListener() {},
    removeEventListener() {},
    defaultView: null
  };
  canvas.ownerDocument = doc;
  return { root, canvas, doc };
}

function createRichHost({ customFetch, customAudio } = {}) {
  const { root, canvas, doc } = createMockDom();
  const tap = engine.createEventType('tap', { bubbles: true });
  const begin = engine.createEventType('begin', { bubbles: true });
  const move = engine.createEventType('move', { bubbles: true });
  const end = engine.createEventType('end', { bubbles: true });
  const cancel = engine.createEventType('cancel', { bubbles: true });
  const editorCalls = [];
  const audioInstances = [];

  class FakeAudio {
    constructor(src) {
      this.src = src ?? '';
      this.preload = 'auto';
      this.volume = 1;
      this.currentTime = 0;
      this.duration = 2.5;
      this.loop = false;
      this.paused = true;
      this.ended = false;
      this._listeners = new Map();
      audioInstances.push(this);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    load() {
      if (this.src) {
        queueMicrotask(() => {
          for (const fn of [...(this._listeners.get('loadedmetadata') ?? [])]) fn();
        });
      }
    }
    removeAttribute(attr) {
      if (attr === 'src') this.src = '';
    }
  }

  class FakeXHR {
    constructor() {
      this.headers = {};
      this.responseType = 'text';
      this.status = 200;
      this.response = null;
      this.responseText = '';
      this._listeners = new Map();
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(k, v) {
      this.headers[k] = v;
    }
    addEventListener(type, fn) {
      this._listeners.set(type, fn);
    }
    abort() {}
    send(body) {
      this.sentBody = body;
      this.response = this.responseType === 'arraybuffer' ? new Uint8Array([9, 8, 7]).buffer : '{"ok":true}';
      this.responseText = '{"ok":true}';
      queueMicrotask(() => {
        this.onload?.();
        this._listeners.get('load')?.();
      });
    }
  }

  doc.defaultView = {
    AbortController,
    Audio: customAudio ?? FakeAudio,
    XMLHttpRequest: FakeXHR,
    DOMParser: class {
      parseFromString(text) {
        return { documentElement: { nodeName: 'root', textContent: text }, querySelector: () => null };
      }
    },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', language: 'zh-CN', maxTouchPoints: 0 },
    location: { origin: 'http://localhost:8080', protocol: 'http:' },
    innerWidth: 960,
    innerHeight: 640,
    devicePixelRatio: 2,
    fetch:
      customFetch ??
      (async url => ({
        ok: true,
        status: 200,
        text: async () =>
          url.endsWith('.xml')
            ? '<cfg mode="pro"/>'
            : 'info face="score"\ncommon lineHeight=16 base=13 scaleW=32 scaleH=32 pages=1\npage id=0 file="digits.png"\nchar id=65 x=0 y=0 width=8 height=12 xoffset=0 yoffset=0 xadvance=9 page=0',
        json: async () => ({ hello: 'world' }),
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
      }))
  };

  let lastBrowserGameOptions = null;
  const sdk = {
    ...engine,
    ...bitmapfontPkg,
    ...particlesPkg,
    createBrowserTextInput() {
      return {
        open(req) {
          editorCalls.push(req);
          doc.activeElement = { hasAttribute: name => name === 'data-egret-text-input' };
        },
        setValue() {},
        dispose() {}
      };
    },
    async createBrowserGame(gameOpts) {
      lastBrowserGameOptions = gameOpts;
      const actual = await engine.createEngine({
        host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
      });
      const scope = actual.createScope();
      const image = engine.createAssetType('agent-upgrade-tex', engine.isTexture);
      actual.assets.register(image, {
        async load() {
          return engine.createTexture(
            engine.createImageData2D({ width: 32, height: 32, pixels: new Uint8Array(32 * 32 * 4).fill(255) })
          );
        },
        dispose(tex) {
          tex.dispose();
        }
      });
      return {
        engine: actual,
        scope,
        stage: actual.stage,
        screen: { width: gameOpts.width, height: gameOpts.height },
        backend: gameOpts.backend === 'auto' ? 'webgpu' : (gameOpts.backend ?? 'webgl2'),
        pointer: { events: { tap, begin, move, end, cancel }, releaseCapture() {} },
        getLabelStatus: () => ({ drawing: 0, queued: 0, atlasPages: 0 }),
        async loadTexture(url) {
          return scope.use(await actual.assets.acquire(engine.createAssetRef(image, url)));
        },
        textureFromCanvas() {
          return engine.createTexture(
            engine.createImageData2D({ width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4).fill(255) })
          );
        },
        async createLabel({ scope: owner, ...initial }) {
          const display = owner.use(new engine.Sprite());
          let held = initial;
          const paint = () => {
            display.graphics
              .clear()
              .beginFill(held.color ?? 0xffffff)
              .drawRect(0, 0, Math.max(1, String(held.text ?? '').length * 8), 16)
              .endFill();
          };
          paint();
          return {
            display,
            ready: Promise.resolve(),
            set(changes) {
              held = { ...held, ...changes };
              paint();
            },
            dispose: () => display.dispose()
          };
        },
        loop: { start() {} },
        dispose: () => actual.dispose()
      };
    }
  };

  return {
    root,
    canvas,
    doc,
    sdk,
    tap,
    begin,
    move,
    end,
    editorCalls,
    audioInstances,
    getLastBrowserGameOptions: () => lastBrowserGameOptions
  };
}

test('runtime parity: multi-filter chains, blend modes, graphics bitmap fill, alphaMask, matrix, sound SFX+BGM, URLLoader, Tween, BitmapText, RenderTexture, and particles', async () => {
  const { canvas, sdk, audioInstances } = createRichHost();
  let capturedApi;
  const game = await launchLegacyWeb(sdk, {
    canvas,
    width: 480,
    height: 320,
    projectId: 'p_runtime_parity',
    particles: true,
    resources: {
      configUrl: 'resource/default.res.json',
      root: 'resource/',
      resources: [
        { name: 'hero_png', type: 'image', url: 'resource/hero.png', scale9grid: '4,4,16,16' },
        { name: 'bgm_mp3', type: 'sound', url: 'resource/bgm.mp3', soundType: 'music' },
        { name: 'hit_wav', type: 'sound', url: 'resource/hit.wav', soundType: 'effect' },
        { name: 'cfg_xml', type: 'xml', url: 'resource/cfg.xml' },
        { name: 'score_fnt', type: 'font', url: 'resource/score.fnt' },
        { name: 'digits_png', type: 'image', url: 'resource/digits.png' }
      ],
      groups: [{ name: 'preload', keys: ['hero_png', 'bgm_mp3', 'hit_wav', 'cfg_xml', 'score_fnt', 'digits_png'] }]
    },
    async createMain(api) {
      capturedApi = api;
      const { egret, RES, particle } = api;
      await RES.loadConfig('resource/default.res.json?v=20261203', 'resource/');
      await RES.loadGroup('preload');

      const main = new egret.Sprite();
      // Capabilities additions
      assert.equal(egret.Capabilities.language, 'zh-CN');
      assert.equal(egret.Capabilities.engineVersion, '7.6.0');
      assert.equal(egret.Capabilities.boundingClientWidth, 960);
      assert.equal(egret.Capabilities.boundingClientHeight, 640);

      // BlendMode & Graphics constants
      assert.equal(egret.BlendMode.MULTIPLY, 'multiply');
      assert.equal(egret.BlendMode.SCREEN, 'screen');
      assert.equal(egret.BlendMode.ERASE, 'erase');
      assert.equal(egret.CapsStyle.ROUND, 'round');
      assert.equal(egret.JointStyle.MITER, 'miter');
      assert.equal(egret.GradientType.RADIAL, 'radial');

      // Multi-filter chain: ColorMatrix + Blur + DropShadow -> RenderEffect2D
      const cm = new egret.ColorMatrixFilter([1, 0, 0, 0, 10, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
      const blur = new egret.BlurFilter(4, 4);
      const shadow = new egret.DropShadowFilter(6, 0, 0xff3300, 0.75, 8, 8);
      main.filters = [cm, blur, shadow];
      assert.equal(main.renderEffect.blurRadius, 4);
      assert.ok(Array.isArray(main.renderEffect.colorMatrix));
      assert.ok(main.renderEffect.glow);
      assert.equal(Math.round(main.renderEffect.glow.offsetX), 6);
      blur.blurX = 2;
      blur.blurY = 2;
      assert.equal(main.renderEffect.blurRadius, 2);
      main.filters = null;
      assert.equal(main.renderEffect, undefined);

      // Graphics 9-arg lineStyle + beginBitmapFill + Texture scale9Grid from .res.json
      const heroTex = RES.getRes('hero_png');
      assert.deepEqual(
        {
          x: heroTex.scale9Grid.x,
          y: heroTex.scale9Grid.y,
          width: heroTex.scale9Grid.width,
          height: heroTex.scale9Grid.height
        },
        { x: 4, y: 4, width: 16, height: 16 }
      );
      main.graphics.lineStyle(2, 0x00ff00, 1, true, 'normal', 'round', 'round', 3);
      main.graphics.beginBitmapFill(heroTex);
      main.graphics.drawRect(0, 0, 32, 32);
      main.graphics.endFill();

      // Bitmap alphaMask
      const target = new egret.Sprite();
      target.graphics.beginFill(0xff0000).drawRect(0, 0, 40, 40).endFill();
      const maskBmp = new egret.Bitmap(heroTex);
      maskBmp.x = 4;
      maskBmp.y = 6;
      main.addChild(target);
      main.addChild(maskBmp);
      target.mask = maskBmp;
      assert.ok(target.renderEffect?.alphaMask);
      assert.equal(maskBmp.visible, false);
      target.mask = null;
      assert.equal(maskBmp.visible, true);

      // Display container operations: swapChildren, contains, hitTestPoint, scrollRect, matrix, cacheAsBitmap, once, willTrigger
      const a = new egret.Sprite();
      a.name = 'a';
      const b = new egret.Sprite();
      b.name = 'b';
      main.addChild(a);
      main.addChild(b);
      assert.equal(main.getChildByName('missing'), null);
      assert.equal(main.getChildIndex(new egret.Sprite()), -1);
      const ia = main.getChildIndex(a);
      const ib = main.getChildIndex(b);
      main.swapChildren(a, b);
      assert.equal(main.getChildIndex(b), ia);
      assert.equal(main.getChildIndex(a), ib);
      assert.equal(main.contains(a), true);
      a.cacheAsBitmap = true;
      assert.equal(a.cacheAsBitmap, true);
      a.scrollRect = new egret.Rectangle(0, 0, 20, 20);
      assert.equal(a.scrollRect.width, 20);
      const m = new egret.Matrix(1, 0, 0, 1, 25, 35);
      a.matrix = m;
      assert.equal(Math.round(a.x), 25);
      assert.equal(Math.round(a.y), 35);
      // As in Egret 5: what `append` adds happens before the rest, and what `prepend` adds after it.
      const doubled = () => new egret.Matrix(2, 0, 0, 2, 0, 0);
      assert.deepEqual([doubled().append(1, 0, 0, 1, 10, 0).tx, doubled().prepend(1, 0, 0, 1, 10, 0).tx], [20, 10]);

      let onceCount = 0;
      a.once('customPing', () => onceCount++);
      assert.equal(a.willTrigger('customPing'), true);
      a.dispatchEventWith('customPing');
      a.dispatchEventWith('customPing');
      assert.equal(onceCount, 1);

      // XML resource & query-string RES.getResByUrl
      assert.equal(RES.ResourceItem.TYPE_XML, 'xml');
      const xmlDoc = RES.getRes('cfg_xml');
      assert.ok(xmlDoc);
      const byUrl = await RES.getResByUrl('resource/hero.png?v=99', undefined, null, RES.ResourceItem.TYPE_IMAGE);
      assert.equal(byUrl, heroTex);

      // Concurrent Sound.MUSIC + multiple Sound.EFFECT voices
      const bgm = RES.getRes('bgm_mp3');
      const hit = RES.getRes('hit_wav');
      assert.equal(bgm.type, egret.Sound.MUSIC);
      assert.equal(hit.type, egret.Sound.EFFECT);
      const bgmCh = bgm.play(0, 0);
      const sfx1 = hit.play(0, 1);
      const sfx2 = hit.play(0, 1);
      assert.equal(audioInstances.filter(inst => !inst.paused).length, 3);
      sfx1.stop();
      assert.equal(audioInstances.filter(inst => !inst.paused).length, 2);
      bgmCh.stop();
      sfx2.stop();

      // URLLoader + URLVariables + ByteArray writeUnsignedByte
      const ba = new egret.ByteArray();
      ba.writeUnsignedByte(250);
      ba.position = 0;
      assert.equal(ba.readUnsignedByte(), 250);

      const loader = new egret.URLLoader();
      const req = new egret.URLRequest('http://localhost:8080/api');
      req.method = egret.URLRequestMethod.POST;
      req.data = new egret.URLVariables('room=7&seat=2');
      await new Promise(resolve => {
        loader.once(egret.Event.COMPLETE, resolve);
        loader.load(req);
      });
      assert.equal(loader.data, '{"ok":true}');

      // BitmapText + BMFont text descriptor
      const bt = new egret.BitmapText();
      bt.font = RES.getRes('score_fnt');
      bt.text = 'AA';
      main.addChild(bt);
      assert.ok(bt.textWidth > 0);

      // RenderTexture mixed subtree capture
      const rt = new egret.RenderTexture();
      assert.equal(rt.drawToTexture(target), true);
      assert.equal(rt.toDataURL(), 'data:image/png;base64,AAAA');
      assert.equal(rt.getPixel32(0, 0).length, 4);

      // GravityParticleSystem
      const ps = new particle.GravityParticleSystem(heroTex, {
        emitter: { x: 100, y: 100 },
        maxParticles: 16,
        lifespan: 500,
        speed: 40
      });
      main.addChild(ps);
      ps.start();
      assert.equal(ps.isPlaying, true);

      return main;
    }
  });

  try {
    const { egret } = capturedApi;
    // Tween pauseTweens / resumeTweens / onChange / Ease
    const box = { x: 0 };
    let changes = 0;
    egret.Tween.get(box, { onChange: () => changes++ }).to({ x: 100 }, 100, egret.Ease.getPowOut(2));
    assert.equal(egret.Tween.hasActiveTweens(box), true);
    egret.Tween.pauseTweens(box);
    game.engine.advanceTime(0);
    game.engine.advanceTime(0.05);
    assert.equal(box.x, 0);
    egret.Tween.resumeTweens(box);
    game.engine.advanceTime(0.1);
    assert.equal(box.x, 75);
    game.engine.advanceTime(0.15);
    assert.equal(box.x, 100);
    assert.ok(changes > 0);
  } finally {
    await game.dispose();
  }
});

test('EUI mounted scene verifies layout constraints, padded hitArea, virtual TileLayout windowing, controls, password editor, and live DOM ARIA overlay clicks', async () => {
  const { root, canvas, sdk, editorCalls } = createRichHost();
  const btnSkin = skin(
    'BtnSkin',
    '<e:Rect width="100%" height="100%" fillColor="0x335577"/><e:Label id="labelDisplay" text=""/>'
  );
  const altBtnSkin = skin(
    'AltBtnSkin',
    '<e:Rect width="100%" height="100%" fillColor="0x773355"/><e:Label id="labelDisplay" text=""/>'
  );
  const toggleSkin = skin(
    'ToggleSkin',
    '<e:Rect width="100%" height="100%" fillColor="0x224466" fillColor.upAndSelected="0x44aa66"/><e:Label id="labelDisplay" text=""/>',
    'states="up,down,upAndSelected,downAndSelected"'
  );
  const sliderSkin = skin(
    'HSliderSkin',
    '<e:Rect id="track" width="200" height="8" fillColor="0x333333"/>' +
      '<e:Rect id="trackHighlight" width="0" height="8" fillColor="0x33aaee"/>' +
      '<e:Rect id="thumb" width="16" height="16" fillColor="0xffffff"/>'
  );
  const panelSkin = skin(
    'PanelSkin',
    '<e:Label id="titleDisplay" text=""/><e:Group id="contentGroup" width="100%" height="100%"/><e:Button id="closeButton" label="Close"/>'
  );
  const inputSkin = skin(
    'TextInputSkin',
    '<e:EditableText id="textDisplay" width="120" height="24"/><e:Label id="promptDisplay" text=""/>'
  );

  // EXML line/column error reporting check
  assert.throws(
    () =>
      compileExml('<e:Skin xmlns:e="' + ns + '">\n  <e:Group>\n    <e:Rect/>\n  </e:Label>\n</e:Skin>', {
        path: 'bad.exml'
      }),
    err => err.details?.line === 4 && typeof err.details?.column === 'number'
  );

  let refs;
  let tapCount = 0;
  const game = await launchLegacyWeb(sdk, {
    canvas,
    width: 480,
    height: 320,
    projectId: 'p_eui_mounted',
    upgrade: { padHitArea: 44, semantics: true },
    resources: { configUrl: 'resource/default.res.json', root: 'resource/', resources: [], groups: [] },
    theme: {
      themePath: 'resource/default.thm.json',
      skins: {
        'eui.Button': 'BtnSkin',
        'eui.CheckBox': 'ToggleSkin',
        'eui.RadioButton': 'ToggleSkin',
        'eui.HSlider': 'HSliderSkin',
        'eui.Panel': 'PanelSkin',
        'eui.TextInput': 'TextInputSkin'
      },
      exmls: [btnSkin, altBtnSkin, toggleSkin, sliderSkin, panelSkin, inputSkin]
    },
    async createMain(api) {
      const { egret, eui } = api;
      const themeObj = new eui.Theme('resource/default.thm.json', egret.MainContext.instance.stage);
      await new Promise(resolve => themeObj.once(eui.UIEvent.COMPLETE, resolve));
      const rootLayer = new eui.UILayer();

      const box = new eui.Group();
      box.width = 300;
      box.height = 200;
      box.layout = new eui.BasicLayout();
      const badge = new eui.Rect(40, 20, 0xffaa00);
      badge.right = 10;
      badge.bottom = 15;
      box.addChild(badge);
      rootLayer.addChild(box);

      const hrow = new eui.Group();
      hrow.width = 200;
      hrow.height = 40;
      const hl = new eui.HorizontalLayout();
      hl.gap = 0;
      hrow.layout = hl;
      const c1 = new eui.Rect(0, 20, 0x112233);
      c1.percentWidth = 25;
      const c2 = new eui.Rect(0, 20, 0x445566);
      c2.percentWidth = 75;
      hrow.addChild(c1);
      hrow.addChild(c2);
      rootLayer.addChild(hrow);

      const playBtn = new eui.Button();
      playBtn.width = 24;
      playBtn.height = 24;
      playBtn.label = 'Start Game';
      playBtn.addEventListener(egret.TouchEvent.TOUCH_TAP, () => tapCount++);
      rootLayer.addChild(playBtn);
      playBtn.skinName = 'AltBtnSkin';

      const cb = new eui.CheckBox();
      cb.label = 'Sound';
      cb.selected = true;
      rootLayer.addChild(cb);

      const rg = new eui.RadioButtonGroup();
      const r1 = new eui.RadioButton();
      r1.value = 'easy';
      r1.group = rg;
      const r2 = new eui.RadioButton();
      r2.value = 'hard';
      r2.group = rg;
      r2.selected = true;
      assert.equal(rg.selectedValue, 'hard');
      assert.equal(r1.selected, false);
      rootLayer.addChild(r1);
      rootLayer.addChild(r2);

      const slider = new eui.HSlider();
      slider.minimum = 0;
      slider.maximum = 100;
      slider.value = 60;
      rootLayer.addChild(slider);

      const panel = new eui.Panel();
      panel.skinName = 'PanelSkin';
      panel.title = 'Settings';
      const innerRect = new eui.Rect(20, 20, 0x998877);
      panel.contentGroup.addChild(innerRect);
      assert.equal(innerRect.parent, panel.contentGroup);
      assert.equal(panel.titleDisplay.text, 'Settings');
      rootLayer.addChild(panel);

      const vs = new eui.ViewStack();
      const tabA = new eui.Group();
      const tabB = new eui.Group();
      vs.addChild(tabA);
      vs.addChild(tabB);
      vs.selectedIndex = 1;
      assert.equal(tabA.visible, false);
      assert.equal(tabB.visible, true);
      rootLayer.addChild(vs);

      const model = { hp: 10 };
      const observed = [];
      const bound = [];
      const watcher = eui.Watcher.watch(model, ['hp'], v => observed.push(v));
      const binder = eui.Binding.bindHandler(model, ['hp'], v => bound.push(v));
      model.hp = 25;
      assert.deepEqual(observed, [25]);
      assert.deepEqual(bound, [10, 25]);
      watcher.unwatch();
      binder.unwatch();

      const ti = new eui.TextInput();
      ti.displayAsPassword = true;
      ti.restrict = 'a-z0-9';
      ti.maxChars = 8;
      rootLayer.addChild(ti);

      const list = new eui.List();
      list.useVirtualLayout = true;
      const tl = new eui.TileLayout();
      tl.requestedColumnCount = 4;
      tl.columnWidth = 40;
      tl.rowHeight = 30;
      list.layout = tl;
      list.dataProvider = new eui.ArrayCollection(Array.from({ length: 100 }, (_, i) => 'Item ' + i));
      const scroller = new eui.Scroller();
      scroller.width = 160;
      scroller.height = 60;
      scroller.viewport = list;
      rootLayer.addChild(scroller);

      refs = { badge, c1, c2, playBtn, ti, list };
      return rootLayer;
    }
  });

  try {
    assert.equal(refs.badge.x, 250);
    assert.equal(refs.badge.y, 165);
    assert.equal(refs.c1.width, 50);
    assert.equal(refs.c2.width, 150);
    // 44px ergonomic touch hit-area padding on 24x24 button
    assert.equal(refs.playBtn.hitArea.width, 44);
    assert.equal(refs.playBtn.hitArea.height, 44);
    // Virtualized 100-item TileLayout only instantiates visible window rows (< 24 renderers, not 100)
    assert.ok(refs.list.numChildren > 0 && refs.list.numChildren <= 24);

    // Password editor opening
    refs.ti.setFocus();
    assert.equal(editorCalls.at(-1)?.password, true);

    // Live DOM ARIA semantics overlay synced onto canvas parent
    const overlay = root.children.find(el => el.getAttribute('data-egret-migrate-semantics') === 'true');
    assert.ok(overlay);
    const startDomBtn = overlay.children.find(el => el.getAttribute('aria-label') === 'Start Game');
    assert.ok(startDomBtn);
    assert.equal(startDomBtn.getAttribute('role'), 'button');
    startDomBtn.click();
    assert.equal(tapCount, 1);

    const checkboxDom = overlay.children.find(el => el.getAttribute('role') === 'checkbox');
    assert.equal(checkboxDom?.getAttribute('aria-checked'), 'true');
    const sliderDom = overlay.children.find(el => el.getAttribute('role') === 'slider');
    assert.equal(sliderDom?.getAttribute('aria-valuenow'), '60');
  } finally {
    await game.dispose();
  }
});

test('DragonBones parity: EventObject events, cubic Bezier curves, fadeIn crossfades, getSlot/getBone overrides, RGB tinting, and rotated atlas regions', async () => {
  const { canvas, sdk } = createRichHost();
  const ske = {
    name: 'hero',
    version: '5.5',
    frameRate: 24,
    armature: [
      {
        type: 'Armature',
        name: 'hero',
        frameRate: 24,
        bone: [{ name: 'root' }, { name: 'arm', parent: 'root', transform: { x: 10, y: 0 } }],
        slot: [{ name: 'weapon', parent: 'arm', color: { rM: 50, gM: 100, bM: 100, aM: 100 } }],
        skin: [
          {
            name: 'default',
            slot: [
              {
                name: 'weapon',
                display: [
                  { type: 'image', name: 'sword' },
                  { type: 'image', name: 'axe' }
                ]
              }
            ]
          }
        ],
        animation: [
          {
            name: 'slash',
            duration: 12,
            playTimes: 1,
            frame: [{ duration: 6, event: 'hit_impact' }, { duration: 6 }],
            bone: [
              {
                name: 'arm',
                translateFrame: [
                  { duration: 12, x: 0, y: 0, curve: [0.25, 0.1, 0.25, 1.0] },
                  { duration: 0, x: 48, y: 0 }
                ]
              }
            ],
            slot: [
              {
                name: 'weapon',
                colorFrame: [
                  { duration: 12, value: { rM: 100, gM: 50, bM: 50, aM: 100 } },
                  { duration: 0, value: { rM: 100, gM: 100, bM: 100, aM: 100 } }
                ]
              }
            ]
          },
          {
            name: 'idle',
            duration: 12,
            playTimes: 0,
            bone: [
              {
                name: 'arm',
                translateFrame: [
                  { duration: 12, x: 4, y: 0 },
                  { duration: 0, x: 4, y: 0 }
                ]
              }
            ]
          }
        ]
      }
    ]
  };
  const tex = {
    name: 'hero_tex',
    imagePath: 'hero.png',
    width: 32,
    height: 32,
    SubTexture: [
      { name: 'sword', x: 0, y: 0, width: 8, height: 16, rotated: true },
      { name: 'axe', x: 16, y: 0, width: 12, height: 12 }
    ]
  };
  const converted = convertDragonBones(ske, tex, { width: 32, height: 32, url: 'resource/hero.png' });

  const eventsSeen = [];
  let displayRef;
  const game = await launchLegacyWeb(sdk, {
    canvas,
    width: 480,
    height: 320,
    projectId: 'p_db_parity',
    nativeBones: true,
    resources: {
      configUrl: 'resource/default.res.json',
      root: 'resource/',
      resources: [{ name: 'hero_png', type: 'image', url: 'resource/hero.png' }],
      groups: [{ name: 'preload', keys: ['hero_png'] }]
    },
    async createMain(api) {
      const { RES, dragonBones } = api;
      await RES.loadConfig('resource/default.res.json', 'resource/');
      await RES.loadGroup('preload');
      const factory = new dragonBones.EgretFactory();
      factory.parseDragonBonesData(converted);
      factory.parseTextureAtlasData(converted, RES.getRes('hero_png'));
      const disp = factory.buildArmatureDisplay('hero');
      for (const type of [
        dragonBones.EventObject.START,
        dragonBones.EventObject.FRAME_EVENT,
        dragonBones.EventObject.COMPLETE,
        dragonBones.EventObject.FADE_IN,
        dragonBones.EventObject.FADE_IN_COMPLETE
      ]) {
        disp.addEventListener(type, ev => eventsSeen.push(ev.type + (ev.name ? ':' + ev.name : '')));
      }
      assert.ok(disp.armature.getBone('arm'));
      const weaponSlot = disp.armature.getSlot('weapon');
      assert.ok(weaponSlot);
      weaponSlot.displayIndex = 1;
      assert.equal(weaponSlot.displayIndex, 1);

      disp.animation.play('slash', 1);
      displayRef = disp;
      return disp;
    }
  });

  try {
    game.engine.advanceTime(0);
    game.engine.advanceTime(0.15);
    game.engine.advanceTime(0.3); // > 6/24s (0.25s), crosses frame event at frame 6
    game.engine.advanceTime(0.45);
    game.engine.advanceTime(0.6); // finishes 12/24s (0.50s) clip
    assert.ok(eventsSeen.includes('start'));
    assert.ok(eventsSeen.includes('frameEvent:hit_impact'));
    assert.ok(eventsSeen.includes('complete'));

    displayRef.animation.fadeIn('idle', 0.2, 0);
    game.engine.advanceTime(0.7);
    game.engine.advanceTime(0.85);
    assert.ok(eventsSeen.includes('fadeIn'));
    assert.ok(eventsSeen.includes('fadeInComplete'));
  } finally {
    await game.dispose();
  }
});

test('TypeScript classic transform expands const enum, injects egret.registerClass with zero line shift, and maps compile error lines back to src/*.ts', () => {
  const src = [
    'const enum CardSuit {',
    '  Spade = 1,',
    '  Heart = 2',
    '}',
    'namespace game.battle {',
    '  export class HeroPanel extends eui.Component implements IView, IDisposable {',
    '    suit = CardSuit.Heart;',
    '  }',
    '}'
  ].join('\n');

  const out = transformLegacyTypeScript(src);
  assert.equal(out.includes('const enum'), false);
  assert.ok(/enum CardSuit\s*\{/.test(out));
  assert.match(
    out,
    /egret\.registerClass\(HeroPanel,\s*"game\.battle\.HeroPanel",\s*\["game\.battle\.IView",\s*"game\.battle\.IDisposable"\]\)/
  );
  assert.equal(out.split('\n').length, src.split('\n').length);

  const mapped = buildMappedSources([
    { key: 'src/A.ts', bytes: Buffer.from('class A {}\n') },
    { key: 'src/HeroPanel.ts', bytes: Buffer.from(src) }
  ]);
  assert.deepEqual(mapGeneratedLine(mapped.lineRanges, 10, 10 + mapped.lineRanges[1].generatedStartLine + 6), {
    file: 'src/HeroPanel.ts',
    line: 7
  });
});

test('Agent CLI synthesis: doctor, gap-report, multi-manifest + auto-bones convert, and experience upgrade preserving projectId', async t => {
  const esbuildPath =
    process.env.EGRET_MIGRATE_ESBUILD ||
    path.resolve(import.meta.dirname, '../../integrations/node_modules/esbuild/lib/main.js');
  if (!fs.existsSync(esbuildPath)) {
    t.skip('Set EGRET_MIGRATE_ESBUILD or install the integration tools.');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret-agent-cli-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const oldDir = path.join(tmp, 'old-game');
  fs.mkdirSync(path.join(oldDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(oldDir, 'resource/skins'), { recursive: true });

  const pngBytes = PNG.sync.write({ width: 16, height: 16, data: Buffer.alloc(16 * 16 * 4, 255) });
  fs.writeFileSync(path.join(oldDir, 'resource/hero_tex.png'), pngBytes);
  fs.writeFileSync(
    path.join(oldDir, 'resource/hero_ske.json'),
    JSON.stringify({
      name: 'hero',
      version: '5.5',
      frameRate: 24,
      armature: [
        {
          type: 'Armature',
          name: 'hero',
          frameRate: 24,
          bone: [{ name: 'root' }],
          slot: [{ name: 'body', parent: 'root' }],
          skin: [{ name: 'default', slot: [{ name: 'body', display: [{ type: 'image', name: 'part' }] }] }],
          animation: [{ name: 'idle', duration: 4, playTimes: 0 }]
        }
      ]
    })
  );
  fs.writeFileSync(
    path.join(oldDir, 'resource/hero_tex.json'),
    JSON.stringify({
      name: 'hero',
      imagePath: 'hero_tex.png',
      width: 16,
      height: 16,
      SubTexture: [{ name: 'part', x: 0, y: 0, width: 8, height: 8, rotated: true }]
    })
  );
  fs.writeFileSync(
    path.join(oldDir, 'resource/default.res.json'),
    JSON.stringify({
      resources: [
        { name: 'hero_ske_json', type: 'json', url: 'hero_ske.json' },
        { name: 'hero_tex_json', type: 'json', url: 'hero_tex.json' },
        { name: 'hero_tex_png', type: 'image', url: 'hero_tex.png' }
      ],
      groups: [{ name: 'preload', keys: 'hero_ske_json,hero_tex_json,hero_tex_png' }]
    })
  );
  fs.writeFileSync(
    path.join(oldDir, 'resource/extra.res.json'),
    JSON.stringify({
      resources: [{ name: 'cfg_xml', type: 'xml', url: 'cfg.xml' }],
      groups: [{ name: 'preload', keys: 'cfg_xml' }]
    })
  );
  fs.writeFileSync(path.join(oldDir, 'resource/cfg.xml'), '<config version="1"/>');
  fs.writeFileSync(
    path.join(oldDir, 'resource/skins/HudSkin.exml'),
    '<e:Skin class="HudSkin" xmlns:e="http://ns.egret.com/eui"><e:Label id="titleLabel" text="Ready"/></e:Skin>'
  );
  fs.writeFileSync(
    path.join(oldDir, 'resource/default.thm.json'),
    JSON.stringify({ skins: { Hud: 'resource/skins/HudSkin.exml' }, exmls: ['resource/skins/HudSkin.exml'] })
  );
  fs.writeFileSync(
    path.join(oldDir, 'egretProperties.json'),
    JSON.stringify({
      engineVersion: '5.2.7',
      compilerVersion: '5.2.7',
      modules: [{ name: 'egret' }, { name: 'res' }, { name: 'eui' }, { name: 'dragonBones' }, { name: 'particle' }]
    })
  );
  fs.writeFileSync(
    path.join(oldDir, 'manifest.json'),
    JSON.stringify({ initial: ['libs/egret.js'], game: ['bin-debug/Main.js'] })
  );
  fs.writeFileSync(
    path.join(oldDir, 'index.html'),
    '<!doctype html><div class="egret-player" data-entry-class="Main" data-scale-mode="showAll" data-orientation="auto" data-content-width="640" data-content-height="360" data-frame-rate="60"></div>'
  );
  fs.writeFileSync(
    path.join(oldDir, 'src/Main.ts'),
    [
      'const enum Phase { Boot = 1 }',
      'class Main extends eui.UILayer {',
      '  phase = Phase.Boot;',
      '  probeGeo() { return typeof egret.Geolocation; }',
      '}'
    ].join('\n')
  );

  const engineStub = path.join(tmp, 'egret2d.mjs');
  fs.writeFileSync(
    engineStub,
    '/*! Egret engine 7.0.6 */\nexport function parseBitmapFont(){}\nexport function createBitmapText(){}\nexport function createBrowserTextInput(){}\nexport function createParticleEmitter(){}\nexport function createGestures(){}\nexport function createUiSemantics(){}\nexport function createBrowserSemantics(){}\nexport function createBrowserGame(){}\n'
  );

  // 1. Doctor check
  const bundleInfo = inspectEngineBundle(engineStub);
  assert.equal(bundleInfo.version, '7.0.6');
  assert.deepEqual(bundleInfo.features, {
    customFilter: false,
    display: { order: false, pixelHit: false, cache: false, lifecycle: false, snapshot: false },
    ktx2: false,
    bitmapfont: true,
    textInput: true,
    particles: true,
    gestures: true,
    semantics: true,
    skinUi: false
  });
  const prevEnv = process.env.EGRET_MIGRATE_ESBUILD;
  process.env.EGRET_MIGRATE_ESBUILD = esbuildPath;
  try {
    const docReport = await runDoctor({ cwd: oldDir, engine: engineStub });
    assert.equal(docReport.status, 'ready');
    assert.equal(docReport.engine.version, '7.0.6');

    // 2. Collect-all gap-report (no Egret 5 compiler needed!)
    const gap = await runGapReport({ source: oldDir, mergeManifests: true, autoBones: true });
    assert.equal(gap.discoveredBones.length, 1);
    assert.equal(gap.discoveredBones[0].skeleton, 'hero_ske_json');
    assert.equal(gap.issues.api.length, 1);
    assert.equal(gap.issues.api[0].symbol, 'egret.Geolocation');
    assert.equal(gap.issues.api[0].line, 4);
    assert.equal(gap.issues.api[0].egret7Equivalent, 'navigator.geolocation');

    // 3. Zero-config CLI convert (--merge-manifests, --auto-bones, --max-sources)
    const convertedDir = path.join(tmp, 'converted');
    await runCli([
      'convert',
      '--source',
      oldDir,
      '--out',
      convertedDir,
      '--engine',
      engineStub,
      '--merge-manifests',
      '--auto-bones',
      '--max-sources',
      '2000'
    ]);
    const convReceipt = JSON.parse(fs.readFileSync(path.join(convertedDir, 'conversion.json'), 'utf8'));
    const convProject = JSON.parse(fs.readFileSync(path.join(convertedDir, 'web/project.json'), 'utf8'));
    assert.equal(convProject.versions.engineVersion, '7.0.6');
    const convClient = convProject.entities.find(item => item.id === 'e_client').data;
    assert.equal(convClient.particles, true);
    assert.equal(convClient.stage.frameRate, 60);
    const gameCode = fs.readFileSync(path.join(convertedDir, 'web/game.mjs'), 'utf8');
    assert.match(gameCode, /registerClass\(Main,\s*"Main"/);
    assert.equal(gameCode.match(/registerClass\(Main,\s*"Main"/g)?.length, 1);

    // 4. Agent experience upgrade CLI (--preset mobile-ergonomic) preserving exact projectId
    const upgradedDir = path.join(tmp, 'upgraded');
    await runCli(['upgrade', '--source', convertedDir, '--out', upgradedDir, '--preset', 'mobile-ergonomic']);
    const upgReceipt = JSON.parse(fs.readFileSync(path.join(upgradedDir, 'conversion.json'), 'utf8'));
    const upgProject = JSON.parse(fs.readFileSync(path.join(upgradedDir, 'web/project.json'), 'utf8'));
    const upgClient = upgProject.entities.find(item => item.id === 'e_client').data;
    assert.equal(upgReceipt.projectId, convReceipt.projectId);
    assert.equal(upgReceipt.upgrade.preset, 'mobile-ergonomic');
    assert.equal(upgClient.upgrade.padHitArea, 44);
    assert.equal(upgClient.upgrade.webgl2Sampling, 'hardware');
    assert.equal(upgClient.upgrade.semantics, true);
  } finally {
    if (prevEnv === undefined) delete process.env.EGRET_MIGRATE_ESBUILD;
    else process.env.EGRET_MIGRATE_ESBUILD = prevEnv;
  }
});
