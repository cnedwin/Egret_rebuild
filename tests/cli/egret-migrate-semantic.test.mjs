// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { collectSemanticUses } from '../../tools/egret-migrate/semantic-usage.mjs';
import { discoverLegacySkins } from '../../tools/egret-migrate/exml.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const ts = compiler && createRequire(import.meta.url)(path.resolve(compiler));
const optional = { skip: !ts && 'Set EGRET_MIGRATE_TYPESCRIPT to the trusted TypeScript 5.9.3 compiler.' };
function scan(text, ...other) {
  const result = collectSemanticUses(ts, [{ path: 'src/Main.ts', text }, ...other]);
  assert.deepEqual(result.diagnostics, []);
  return result.uses;
}
function names(text, ...other) {
  return scan(text, ...other).map(({ ns, member }) => ns + '.' + (member ?? '*'));
}

function literalTheme(text, settings = {}) {
  const read = key => ({ bytes: Buffer.from(key === 'src/Main.ts' ? text : '{"skins":{},"exmls":[]}') });
  return discoverLegacySkins(read, 'resource/default.thm.json', {
    typescript: compiler,
    scripts: [{ path: 'src/Main.ts' }],
    ...settings
  });
}

test('inspect precompiles only script skins in the selected TypeScript order', optional, t => {
  const cli = fileURLToPath(new URL('../../tools/egret-migrate/bin.mjs', import.meta.url));
  const run = (args, status = 0) => {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, status, result.error?.message ?? result.stderr);
    return JSON.parse(status ? result.stderr : result.stdout);
  };
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-script-skins-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const write = (key, data) => {
    const file = path.join(folder, key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  write('egretProperties.json', {
    engineVersion: '5.2.18',
    compilerVersion: '5.2.18',
    modules: [{ name: 'egret' }, { name: 'eui' }, { name: 'assetsmanager' }]
  });
  write(
    'index.html',
    '<div class="egret-player" data-entry-class="Main" data-content-width="320" data-content-height="480" data-scale-mode="showAll"></div>'
  );
  write('resource/default.thm.json', { skins: {}, exmls: [] });
  write('resource/default.res.json', {
    groups: [{ name: 'preload', keys: 'levels' }],
    resources: [{ name: 'levels', type: 'json', url: 'levels.json' }]
  });
  write('resource/levels.json', [1]);
  const xml = '<e:Skin xmlns:e="http://ns.egret.com/eui"><e:Label id="total" text="12"/></e:Skin>';
  const game = 'class Main extends eui.Component { constructor(){super();this.skinName=' + JSON.stringify(xml) + ';} }';
  write('src/Main.ts', game);
  write('src/Excluded.ts', game.replace('class Main', 'class Excluded').replace('e:Label', 'e:Unsupported'));
  const order = path.join(folder, 'order.json');
  const inspect = ['inspect', '--source', folder, '--source-order', order];
  const semantic = [...inspect, '--typescript', compiler];
  write('order.json', ['src/Main.ts']);
  assert.deepEqual(run(inspect).theme.exmls, []);
  const result = run(semantic);
  assert.equal(result.routes.web.apiReview.analysis.mode, 'semantic');
  assert.deepEqual(
    result.theme.exmls.map(row => [row.sourcePath, row.literal]),
    [['src/Main.ts', xml]]
  );
  assert.equal(result.theme.exmls[0].root.children[0].properties.id, 'total');
  write('order.json', ['src/Excluded.ts', 'src/Main.ts']);
  const { code, details } = run(semantic, 1).diagnostic;
  assert.equal(code, 'MIGRATE_EXML_UNSUPPORTED');
  assert.equal(details.path, 'src/Excluded.ts');
  assert.equal(details.line, 1);
  assert.equal(fs.readFileSync(path.join(folder, 'src/Main.ts'), 'utf8'), game);
  if (process.env.EGRET_MIGRATE_ESBUILD) {
    const target = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-field-skin-')));
    t.after(() => fs.rmSync(target, { recursive: true, force: true }));
    write('order.json', ['src/Main.ts']);
    write('engine.mjs', 'export function createBrowserGame(){}');
    for (const mode of ['plain', 'namespace']) {
      const out = path.join(target, mode);
      write(
        'src/Main.ts',
        (mode === 'namespace' ? 'namespace Extra { export const count = 1; }\n' : '') +
          'class Main extends eui.Component { total:eui.Label; skinName=' +
          JSON.stringify(xml) +
          '; }'
      );
      const record = run([
        'convert',
        ...semantic.slice(1),
        '--strict-api',
        '--engine',
        path.join(folder, 'engine.mjs'),
        '--engine-version',
        '7.2.4',
        '--out',
        out,
        '--esbuild',
        process.env.EGRET_MIGRATE_ESBUILD
      ]);
      assert.equal(record.original.theme.exmls[0].literal, xml);
      const code = fs.readFileSync(path.join(out, 'web/game.mjs'), 'utf8');
      assert.match(code, /this\.skinName\s*=/);
      assert.doesNotMatch(code, /^\s*total;$/m);
    }
  }
});

test('semantic skin discovery admits exact anonymous XML only from selected EUI assignments', optional, () => {
  const xml = '<e:Skin xmlns:e="http://ns.egret.com/eui"><e:Label text="title"/></e:Skin>';
  const other = xml.replace('title', 'badge');
  const source = [
    'namespace menu {',
    ' const Page = `' + xml + '`;',
    ' function build(){',
    '  let button=new eui.RadioButton();',
    '  button.skinName=Page;',
    '  button.skinName=Page;',
    '  const other = new eui.Component();',
    '  other.skinName=' + JSON.stringify(other) + ';',
    ' }',
    '}'
  ].join('\r\n');
  const result = literalTheme(source);
  assert.deepEqual(
    result.exmls.map(skin => [skin.sourcePath, skin.literal, skin.root.children[0].properties.text]),
    [
      ['src/Main.ts', xml, 'title'],
      ['src/Main.ts', other, 'badge']
    ]
  );
  assert.deepEqual(literalTheme(source, { typescript: undefined }).exmls, []);
  assert.throws(() => literalTheme(source, { maxSkins: 1 }), { code: 'MIGRATE_THEME_UNSUPPORTED' });
  const unsafe = source.replace('text="title"', 'text="{hostComponent.run()}"');
  assert.throws(
    () => literalTheme(unsafe),
    err => err.code === 'MIGRATE_EXML_UNSUPPORTED' && err.details.path === 'src/Main.ts' && err.details.line === 2
  );
});

test('literal skins on an EUI subclass are resolved for instance assignments only', optional, () => {
  const xml = '<e:Skin xmlns:e="http://ns.egret.com/eui"><e:Label text="class"/></e:Skin>';
  const source = [
    'const markup=' + JSON.stringify(xml) + ';',
    'class View extends eui.Component {',
    ' constructor(){super(); this.skinName=markup;}',
    '}'
  ].join('\n');
  assert.equal(literalTheme(source).exmls[0].literal, xml);
  assert.deepEqual(literalTheme(source.replace('eui.Component', 'Game')).exmls, []);
  assert.deepEqual(literalTheme(source.replace('constructor(){super();', 'static setSkin(){')).exmls, []);
  const field = source.replace('constructor(){super(); this.skinName=markup;}', 'skinName=markup;');
  assert.equal(literalTheme(field).exmls[0]?.literal, xml);
  assert.deepEqual(literalTheme(field.replace('skinName=', 'static skinName=')).exmls, []);
  assert.deepEqual(literalTheme(field.replace('eui.Component', 'CustomView')).exmls, []);
  const member = source.replace(
    'constructor(){super(); this.skinName',
    'b = new eui.Button(); constructor(){super(); this.b.skinName'
  );
  assert.equal(literalTheme(member).exmls[0]?.literal, xml);
  assert.deepEqual(literalTheme(member.replace('this.b.skinName', 'this.b=other;this.b.skinName')).exmls, []);
  const named = source.replace('<e:Skin ', "<e:Skin class='app.Skin' ");
  assert.throws(() => literalTheme(named), { code: 'MIGRATE_EXML_UNSUPPORTED' });
});

test('skin discovery skips dynamic values, unrelated objects, mutable aliases and shadowed bindings', optional, () => {
  const xml = '<e:Skin xmlns:e="http://ns.egret.com/eui"><e:Unknown/></e:Skin>';
  const text = [
    'const bad = `' + xml + '`;',
    'const arbitrary = {}; arbitrary.skinName=bad;',
    'const button = new eui.Button();',
    'function shadow(eui:any){ const item=new eui.Button();item.skinName=bad; }',
    'function inner(button:any){button.skinName=bad;}',
    'let mutable = bad; button.skinName=mutable;',
    'let replaced = new eui.Button();replaced={};replaced.skinName=bad;',
    'button.skinName=read();',
    'button.skinName=`<e:Skin xmlns:e="http://ns.egret.com/eui">${bad}</e:Skin>`;',
    'const lookup={bad}; button.skinName=lookup.bad;',
    '// button.skinName=bad;'
  ].join('\n');
  assert.deepEqual(literalTheme(text).exmls, []);
});

test('semantic inventory rejects compilers without the required API', () => {
  for (const old of [null, { version: '2.4.2' }, { version: '7.0.0' }, { version: '5.9.3' }]) {
    assert.throws(() => collectSemanticUses(old, []), /TypeScript 5\.9\.3/);
  }
});

test(
  'semantic inventory follows script aliases across files, preserving the supplied order and UTF-16 positions',
  optional,
  () => {
    assert.deepEqual(
      scan('const api = (Engine as any)!;\r\n"🌙"; api?.Video.play();\r\nui.Button;', {
        path: 'src/Aliases.ts',
        text: 'const Engine = egret; import ui = eui; RES.getRes("ui");'
      }),
      [
        { file: 'src/Main.ts', ns: 'egret', member: 'Video', suffix: ['play'], line: 2, column: 7 },
        { file: 'src/Main.ts', ns: 'eui', member: 'Button', line: 3, column: 1 },
        { file: 'src/Aliases.ts', ns: 'RES', member: 'getRes', line: 1, column: 40 }
      ]
    );
  }
);

test('runtime reads survive generics and assertions, type references and ambient bodies disappear', optional, () => {
  assert.deepEqual(
    names(`
    declare namespace egret { class Video{} }
    declare class Phantom extends egret.Hidden {}
    type List<T extends egret.Type> = Array<typeof eui.Missing>;
    interface Contract extends eui.Absent { k: egret.Never }
    class Game<T extends eui.Fake> extends egret.Sprite<egret.Phantom> implements eui.Marker {
      video!: egret.Video;
      run<T>(a: eui.Key): egret.Result {
        return make<egret.Never, typeof eui.Ignore>(new (egret as any).Video<T>()) satisfies eui.Type;
      }
    }
    typeof egret.Event;
  `),
    ['egret.Sprite', 'egret.Video', 'egret.Event']
  );
});

test('lexical shadows, unrelated receivers, call results and cycles do not become game APIs', optional, () => {
  assert.deepEqual(
    names(`
    function local(egret:any, window:any) {const g=egret; g.Fake; window.egret.NotGlobal;}
    { const eui={Panel:0}; eui.Panel; }
    { const RES=wx; RES.request(); }
    try {} catch (wx) { wx.request(); }
    const a=b,b=a; a.Fake;
    project.egret.Fake; this.egret.Fake; call(egret).Fake;
    globalThis.egret.Video; window["eui"].Button;
    egret.Sprite.prototype.run(); dragonBones.EgretFactory.factory.build();
  `),
    ['wx.request', 'egret.Video', 'eui.Button', 'egret.Sprite', 'dragonBones.EgretFactory']
  );
});

test('only constant keys are resolved, nested lookups and destructuring retain their own reads', optional, () => {
  assert.deepEqual(
    names(`
    const key = "Vi" + "deo";
    const api = window["eg" + "ret"];
    api?.[key]?.start(); (api!)["Spri\\u0074e"]; api[\`Te\${"xt"}Field\`];
    const {Label: L, Button, [keyFromServer()]: unknown} = eui;
    let mutable = "Sprite"; api[mutable]; api[RES.getRes("mode")];
    particle.GravityParticleSystem; egret3d.Scene3D;
  `),
    [
      'egret.Video',
      'egret.Sprite',
      'egret.TextField',
      'eui.Label',
      'eui.Button',
      'eui.*',
      'egret.*',
      'egret.*',
      'RES.getRes',
      'particle.GravityParticleSystem',
      'egret3d.Scene3D'
    ]
  );
});

test('only supplied modules bind, including renamed imports, with no execution or basename fallback', optional, () => {
  assert.deepEqual(
    names(
      `
    import {api as game} from "./lib";
    import {api as other} from "./external/lib";
    import * as egret from "./lib";
    import type {api as unused} from "./lib";
    throw new Error("never executed");
    game.Sprite; other.Video; egret.NotEngine;
  `,
      { path: 'src/lib.ts', text: 'export const api = egret;' }
    ),
    ['egret.Sprite']
  );
});

test('syntax diagnostics retain file and location alongside valid findings', optional, () => {
  const { uses, diagnostics } = collectSemanticUses(ts, [{ path: 'src/Bad.ts', text: 'egret.Sprite;\nconst bad = ;' }]);
  assert.deepEqual(uses, [{ file: 'src/Bad.ts', ns: 'egret', member: 'Sprite', line: 1, column: 1 }]);
  assert.equal(diagnostics.length, 1);
  const { message, ...point } = diagnostics[0];
  assert.deepEqual(point, { file: 'src/Bad.ts', line: 2, column: 13, code: 'TS1109' });
  assert.match(message, /expression expected/i);
});

test('only consecutive static members form a suffix, without duplicate API hits', optional, () => {
  const uses = scan(`
    const api=egret;
    api.Event.ADDED; (api.Event as any)?.["ENTER_FRAME"]; api.Net.connect().close();
    api.Sound[key].afterDynamic; api[unknown].afterDynamic;
  `);
  assert.deepEqual(
    uses.map(item => item.dynamicSuffix),
    [undefined, undefined, undefined, true, undefined]
  );
  assert.deepEqual(
    uses.map(({ member, suffix }) => [member, suffix]),
    [
      ['Event', ['ADDED']],
      ['Event', ['ENTER_FRAME']],
      ['Net', ['connect']],
      ['Sound', undefined],
      [undefined, undefined]
    ]
  );
});

test('member aliases retain deep reads and unused type imports add no runtime access', optional, () => {
  const uses = scan(`
    const EventClass=egret.Event;
    EventClass.ADDED;
    const {TouchEvent:Touch}=egret;
    Touch.TOUCH_TAP;
    import Base=egret.DisplayObject;
    import Unused=egret.Phantom;
    type T=Unused;
    class Button extends Base {}
  `);
  assert.deepEqual(
    uses.map(({ member, suffix }) => [member, suffix]),
    [
      ['Event', undefined],
      ['Event', ['ADDED']],
      ['TouchEvent', undefined],
      ['TouchEvent', ['TOUCH_TAP']],
      ['DisplayObject', undefined]
    ]
  );
});

test(
  'destructuring reports the accessed key once, across direct, renamed, nested and aliased members',
  optional,
  () => {
    const event = { file: 'src/Main.ts', ns: 'egret', member: 'Event' };
    for (const [text, column] of [
      ['const { ADDED } = egret.Event;', 9],
      ['const { Event: { ADDED } } = egret;', 18],
      ['const { ADDED: add } = egret.Event;', 9],
      ['const { ADDED } = ((window.egret["Event"] as any)!);', 9]
    ]) {
      assert.deepEqual(scan(text), [{ ...event, suffix: ['ADDED'], line: 1, column }]);
    }
    assert.deepEqual(scan('const E=egret.Event;\nconst { ADDED } = E;'), [
      { ...event, line: 1, column: 9 },
      { ...event, suffix: ['ADDED'], line: 2, column: 9 }
    ]);
    assert.deepEqual(scan('import E=egret.Event;\nconst { ADDED } = E;'), [
      { ...event, suffix: ['ADDED'], line: 2, column: 9 }
    ]);
  }
);

test('destructured computed keys preserve unknowns and ignore secondary labels', optional, () => {
  const event = { file: 'src/Main.ts', ns: 'egret', member: 'Event' };
  assert.deepEqual(
    scan(
      [
        'const key = "AD" + "DED";',
        'const { [key]: alias, [dynamic()]: other } = egret.Event;',
        'const { ["Event"]: { [key]: renamed } } = egret;',
        'const { [dynamic()]: { ADDED } } = egret;',
        'const { ADDED: ignored } = egret[external()];',
        'const { ADDED: unrelated } = project.Event;'
      ].join('\n')
    ),
    [
      { ...event, suffix: ['ADDED'], line: 2, column: 9 },
      { ...event, dynamicSuffix: true, line: 2, column: 23 },
      { ...event, suffix: ['ADDED'], line: 3, column: 22 },
      { ...event, member: undefined, line: 4, column: 9 },
      { ...event, member: undefined, line: 5, column: 28 }
    ]
  );
});

test('reassigned namespace aliases become review items, without changing unrelated scopes', optional, () => {
  assert.deepEqual(
    names(`
    let api = egret;
    api = getAdapter(); api.Sprite();
    function safe(){ const api = eui; api.Button; }
  `),
    ['egret.*', 'eui.Button']
  );
});

test('long script alias chains resolve without consuming the call stack', optional, () => {
  const chain = Array.from(
    { length: 6000 },
    (_, i) => 'const api' + i + '=' + (i ? 'api' + (i - 1) : 'egret') + ';'
  ).join('\n');
  assert.deepEqual(names(chain + '\napi5999.Sprite;'), ['egret.Sprite']);
});

test('virtual files require unique complete logical names', optional, () => {
  const input = { path: 'src/Main.ts', text: 'egret.Sprite' };
  assert.throws(() => collectSemanticUses(ts, [input, input]), /duplicate/i);
  assert.throws(() => collectSemanticUses(ts, [{ ...input, path: '../other/Main.ts' }]), /owner-relative/);
});
