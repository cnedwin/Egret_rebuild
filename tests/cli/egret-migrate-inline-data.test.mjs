// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as sdk from '@egret/engine';
import { compileExml } from '../../tools/egret-migrate/exml.mjs';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';
import { convertProject } from '../../tools/egret-migrate/convert.mjs';
import { inspectLegacyProject } from '../../tools/egret-migrate/inspect.mjs';

const skin = (body, attributes = '') =>
  compileExml(
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="MenuSkin"><e:List id="rows" width="160" height="80" ' +
      attributes +
      '>' +
      '<e:itemRendererSkinName><e:Skin height="22"><e:Rect height="20" width="30"/></e:Skin></e:itemRendererSkinName>' +
      body +
      '</e:List></e:Skin>',
    { path: 'resource/MenuSkin.exml' }
  );
const source =
  '<e:ArrayCollection><e:Array><e:Object name="A &amp; B" count="007" enabled="false"/><e:Object name="三"/></e:Array></e:ArrayCollection>';

async function mountMenus(t, descriptor) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, setTimeout: () => () => {}, async close() {} }
  });
  t.after(() => engine.dispose());
  const game = {
    scope: engine.createScope(),
    engine,
    stage: engine.stage,
    pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } }
  };
  const theme = { themePath: 'resource/default.thm.json', skins: { Menu: 'MenuSkin' }, exmls: [descriptor] };
  const {
    api: { egret, eui, RES },
    mount
  } = createLegacyBindings(
    sdk,
    game,
    {
      theme,
      width: 480,
      height: 320,
      projectId: 'p_inline',
      resources: { root: 'resource/', configUrl: 'resource/default.res.json', resources: [], groups: [] }
    },
    { storage: () => ({}), now: () => 0 }
  );
  assert.equal(typeof egret.WebSocket, 'function');
  new eui.Theme(theme.themePath);
  class Menu extends eui.Component {}
  const one = new Menu(),
    two = new Menu(),
    root = new eui.Group();
  root.addChild(one);
  root.addChild(two);
  await mount(root);
  return { one, two, root, engine, eui, RES };
}

test('a local RES root accepts one optional final slash but preserves the entire admitted path', async t => {
  const { RES } = await mountMenus(t, skin(source));
  const url = 'resource/default.res.json';
  for (const root of [
    'Resource',
    'resource//',
    'resource/../resource',
    '/',
    '',
    'other/resource',
    'https://host/resource',
    null
  ]) {
    await assert.rejects(RES.loadConfig(url, root), { code: 'LEGACY_WEB_CONFIG_UNSUPPORTED' });
  }
  await assert.rejects(RES.loadConfig('other/default.res.json', 'resource'), { code: 'LEGACY_WEB_CONFIG_UNSUPPORTED' });
  await RES.loadConfig(url, 'resource');
  await RES.loadConfig(url, 'resource/');
});

test('replaceAll updates live lists in classic event order before adopting the new array', async t => {
  const { one, eui } = await mountMenus(t, skin(source));
  const rows = one.rows;
  const provider = rows.dataProvider;
  const previous = provider.source;
  const [first, second] = previous;
  const next = [{ name: 'A' }, second, { name: 'C' }];
  const events = [];
  provider.addEventListener(
    eui.CollectionEvent.COLLECTION_CHANGE,
    event => {
      events.push([event.kind, event.location, event.items[0], event.oldItems[0], provider.source, provider.length]);
    },
    null
  );
  assert.equal(provider.replaceAll(next), undefined);
  assert.deepEqual(events.splice(0), [
    ['replace', 0, next[0], first, previous, 2],
    ['replace', 1, second, second, previous, 2],
    ['add', 2, next[2], undefined, previous, 3]
  ]);
  assert.equal(provider.source, next);
  assert.equal(rows.numElements, 3);
  assert.equal(rows.getElementAt(2).data, next[2]);

  const shorter = [{ name: 'X' }];
  const [a, b, c] = next;
  provider.replaceAll(shorter);
  assert.ok(events.every(event => event[4] === next));
  assert.deepEqual(events.splice(0), [
    ['remove', 1, b, undefined, next, 2],
    ['remove', 1, c, undefined, next, 1],
    ['replace', 0, shorter[0], a, next, 1]
  ]);
  assert.equal(provider.source, shorter);
  assert.equal(rows.getElementAt(0).data, shorter[0]);
  provider.replaceAll(null);
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'remove');
  assert.equal(rows.numElements, 0);
  assert.deepEqual(provider.source, []);
});

test('inline EXML collections populate lists once per instance, preserving string properties and row isolation', async t => {
  const descriptor = JSON.parse(JSON.stringify(skin(source)));
  const { one, two, root, eui } = await mountMenus(t, descriptor);
  assert.ok(one.rows.dataProvider instanceof eui.ArrayCollection);
  assert.equal(one.rows.numElements, 2);
  assert.deepEqual(one.rows.getElementAt(0).data, { name: 'A & B', count: '007', enabled: 'false' });
  one.rows.dataProvider.getItemAt(0).count = '3';
  one.rows.dataProvider.removeItemAt(1);
  root.removeChild(one);
  root.addChild(one);
  assert.equal(one.rows.numElements, 1);
  assert.equal(two.rows.numElements, 2);
  assert.equal(two.rows.dataProvider.getItemAt(0).count, '007');
  assert.equal(two.rows.dataProvider.getItemAt(1).name, '三');
  assert.deepEqual(skin('<e:dataProvider>' + source + '</e:dataProvider>'), descriptor);
});

test('inline EXML records do not evaluate expressions, declare skin parts or overwrite a provider', () => {
  const reject = (body, props) => assert.throws(() => skin(body, props), { code: 'MIGRATE_EXML_UNSUPPORTED' });
  reject(source + source);
  reject(source, 'dataProvider="{items}"');
  for (const row of [
    '<e:Object __proto__="a"/>',
    '<e:Object constructor="a"/>',
    '<e:Object id="a"/>',
    '<e:Object tag="{item}"/>',
    '<e:Object><e:Object/></e:Object>',
    '<e:Button/>'
  ]) {
    reject('<e:ArrayCollection><e:Array>' + row + '</e:Array></e:ArrayCollection>');
  }
  reject('<e:ArrayCollection><e:Array/><e:Array/></e:ArrayCollection>');
  assert.equal(Object.hasOwn({}, 'tag'), false);
});

function classicGame(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-bin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const game = path.join(root, 'game');
  function put(key, value) {
    const dest = path.join(game, key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }
  const declarations = {
    engineVersion: '5.2.33',
    compilerVersion: '5.2.33',
    modules: [{ name: 'egret' }, { name: 'assetsmanager' }, { name: 'socket' }]
  };
  put('egretProperties.json', declarations);
  put('manifest.json', { game: ['bin-debug/Main.js'] });
  put(
    'index.html',
    '<div class="egret-player" data-entry-class="Main" data-content-width="320" data-content-height="480"></div>'
  );
  put('src/Main.ts', 'class Main extends egret.Sprite { channel = new egret.WebSocket(); }');
  const bytes = Buffer.from([80, 75, 3, 4, 0, 255]);
  put('resource/data/body.pack', bytes);
  put('resource/default.res.json', {
    resources: [{ name: 'body', type: 'bin', url: 'data/body.pack' }],
    groups: [{ name: 'preload', keys: 'body' }]
  });
  put('engine.mjs', '/*! Egret engine 7.2.4 */\nexport {};');
  const out = path.join(root, 'out');
  return {
    put,
    game,
    declarations,
    bytes,
    args: { source: game, engine: path.join(game, 'engine.mjs'), engineVersion: '7.2.4', out, strictApi: true }
  };
}

test('standard socket modules and opaque .pack bin assets migrate without executing or unpacking them', async t => {
  const { put, game, declarations, bytes, args } = classicGame(t);
  const { out } = args;
  const result = await convertProject({ ...args, esbuild: { transform: async code => ({ code }) } });
  assert.equal(result.status, 'converted');
  assert.deepEqual(fs.readFileSync(path.join(out, 'web/resource/data/body.pack')), bytes);
  declarations.modules[2].path = './custom';
  put('egretProperties.json', declarations);
  assert.throws(() => inspectLegacyProject(game), { code: 'MIGRATE_MODULE_UNSUPPORTED' });
});

const esbuildPath =
  process.env.EGRET_MIGRATE_ESBUILD ??
  path.resolve(import.meta.dirname, '../../integrations/node_modules/esbuild/lib/main.js');
test('a merged namespace, nested module and qualified class registrations survive the createMain wrapper', {
  skip: !fs.existsSync(esbuildPath) && 'Requires esbuild.'
}, async t => {
  const { args, put } = classicGame(t);
  const esbuild = (await import(pathToFileURL(esbuildPath).href)).default;
  put('manifest.json', { game: ['bin-debug/Types.js', 'bin-debug/Logic.js', 'bin-debug/Main.js'] });
  put(
    'src/Types.ts',
    'namespace battle { export module settings { export const speed = 7; } export class Actor extends egret.Sprite {} }'
  );
  put('src/Logic.ts', 'namespace battle {\n export class Player extends Actor { speed = settings.speed; }\n}');
  put('src/Main.ts', 'class Main extends battle.Player {}');
  await convertProject({ ...args, esbuild });
  const code = fs.readFileSync(path.join(args.out, 'web/game.mjs'), 'utf8');
  assert.match(code, /createMain[\s\S]*?class Actor extends egret\.Sprite/);
  assert.match(code, /registerClass\(Actor, "battle\.Actor"\)/);
  assert.match(code, /class Player extends battle\d*\.Actor/);
  assert.match(code, /registerClass\(Player, "battle\.Player"\)/);
  assert.match(code, /class Main extends battle\.Player/);
  assert.equal(code.match(/registerClass\(Main, "Main"\)/g).length, 1);
  put('src/Logic.ts', 'namespace battle {\n export const bad = ;\n}');
  await assert.rejects(convertProject({ ...args, esbuild, out: args.out + '-bad' }), error => {
    assert.equal(error.code, 'MIGRATE_COMPILE');
    assert.equal(error.details[0].file, 'src/Logic.ts');
    assert.equal(error.details[0].line, 2);
    return true;
  });
  assert.equal(fs.existsSync(args.out + '-bad'), false);
});

const typescriptPath =
  process.env.EGRET_MIGRATE_TYPESCRIPT ??
  path.resolve(import.meta.dirname, '../../node_modules/typescript/lib/typescript.js');
test('the pinned compiler keeps this in namespace method defaults and reports authored file lines', {
  skip: (!fs.existsSync(esbuildPath) || !fs.existsSync(typescriptPath)) && 'Requires esbuild and TypeScript.'
}, async t => {
  const { args, put } = classicGame(t);
  const esbuild = (await import(pathToFileURL(esbuildPath).href)).default;
  put('manifest.json', { game: ['bin-debug/Types.js', 'bin-debug/Logic.js', 'bin-debug/Main.js'] });
  put('src/Types.ts', 'namespace battle { export class Actor extends egret.Sprite { level=7; } }');
  put(
    'src/Logic.ts',
    'namespace battle {\n export class Player extends Actor { next(n:number=this.level){return n+1;} }\n}'
  );
  put('src/Main.ts', 'class Main extends battle.Player {}');
  const options = { ...args, esbuild, typescript: typescriptPath };
  await convertProject(options);
  const code = fs.readFileSync(path.join(args.out, 'web/game.mjs'), 'utf8');
  assert.match(code, /next\(n = this\.level\)/);
  assert.match(code, /class Player extends battle\d*\.Actor/);
  assert.match(code, /registerClass\(Player, "battle\.Player"\)/);
  put('src/Logic.ts', 'namespace battle {\n export const fail = ;\n}');
  await assert.rejects(convertProject({ ...options, strictApi: false, out: args.out + '-bad' }), error => {
    assert.equal(error.code, 'MIGRATE_COMPILE');
    assert.equal(error.details[0].file, 'src/Logic.ts');
    assert.equal(error.details[0].line, 2);
    return true;
  });
});

test('namespace sources reject external modules at the original line and retain local aliases', {
  skip: !fs.existsSync(esbuildPath) && 'Requires esbuild.'
}, async t => {
  const { args, put } = classicGame(t);
  const esbuild = (await import(pathToFileURL(esbuildPath).href)).default;
  put('manifest.json', { game: ['bin-debug/Types.js', 'bin-debug/Main.js'] });
  put('src/Types.ts', 'namespace battle { export class Actor extends egret.Sprite {} }');
  const main =
    'import Actor = battle.Actor; const pattern=/import|export/; const local={import(){return 3}}; class Main extends Actor { label = "import(foo)"; } // import("a")';
  put('src/Main.ts', main);
  await convertProject({ ...args, esbuild });
  const options = [undefined];
  if (fs.existsSync(typescriptPath)) options.push(typescriptPath);
  for (const typescript of options) {
    for (const statement of [
      'import("./dependency");',
      'const example = `hello ${import("./dependency")}`;',
      'import "./dependency";',
      'export {x} from "./dependency";',
      'import dep = require("./dependency");'
    ]) {
      put('src/Main.ts', '// import("ignored")\n' + statement + '\n' + main);
      await assert.rejects(convertProject({ ...args, esbuild, typescript, out: args.out + '-external' }), error => {
        assert.equal(error.code, 'MIGRATE_COMPILE');
        assert.equal(error.details[0].file, 'src/Main.ts');
        assert.equal(error.details[0].line, 2);
        return true;
      });
      assert.equal(fs.existsSync(args.out + '-external'), false);
    }
    put('src/Main.ts', 'namespace user { export const bad = egret.UnknownFeature; }\n' + main);
    await assert.rejects(convertProject({ ...args, esbuild, typescript, out: args.out + '-strict' }), {
      code: 'MIGRATE_API_REVIEW'
    });
  }
});

test('the authored skin state wins over declaration order and touchThrough keeps child hits', async t => {
  const doc =
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="MenuSkin" width="160" height="90" states="closed,opened" currentState="opened">' +
    '<e:Rect id="under" width="90" height="50" touchEnabled="true"/>' +
    '<e:Group id="panel" includeIn="opened" width="80" height="40" touchEnabled="true" touchThrough="true">' +
    '<e:Rect id="button" width="20" height="20" touchEnabled="true"/>' +
    '<e:Image id="icon" pixelHitTest="false"/></e:Group></e:Skin>';
  const parse = text => compileExml(text, { path: 'resource/MenuSkin.exml' });
  const { one, two, root, engine, eui } = await mountMenus(t, parse(doc));
  root.removeChild(two);
  assert.equal(one.currentState, 'opened');
  assert.equal(one.icon.pixelHitTest, false);
  assert.equal(one.panel.touchThrough, true);
  assert.equal(engine.stage.hitTest(10, 10), one.button);
  assert.equal(engine.stage.hitTest(40, 25), one.under);
  const overlay = new eui.UILayer();
  root.addChild(overlay);
  assert.equal(engine.stage.hitTest(10, 10), overlay);
  overlay.touchThrough = true;
  assert.equal(engine.stage.hitTest(10, 10), one.button);
  one.panel.touchThrough = false;
  assert.equal(engine.stage.hitTest(40, 25), one.panel);
  one.currentState = 'closed';
  assert.equal(engine.stage.hitTest(40, 25), one.under);
  assert.throws(() => parse(doc.replace('currentState="opened"', 'currentState="missing"')), {
    code: 'MIGRATE_EXML_UNSUPPORTED'
  });
  const hit = parse(
    doc
      .replace('pixelHitTest="false"', 'pixelHitTest="true" cacheAsBitmap="true" zIndex="-2"')
      .replace('id="panel"', 'id="panel" sortableChildren="true"')
  );
  assert.equal(hit.root.children[1].properties.sortableChildren, true);
  const icon = hit.root.children[1].children[1].properties;
  assert.equal(icon.pixelHitTest, true);
  assert.equal(icon.cacheAsBitmap, true);
  assert.equal(icon.zIndex, -2);
  assert.throws(() => parse(doc.replace('pixelHitTest="false"', 'pixelHitTest="maybe"')), {
    code: 'MIGRATE_EXML_UNSUPPORTED'
  });
});
