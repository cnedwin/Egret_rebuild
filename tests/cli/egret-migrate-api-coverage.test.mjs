// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runGapReport } from '../../tools/egret-migrate/gap-report.mjs';
import { collectLegacyUses } from '../../tools/egret-migrate/api-usage.mjs';
import { checkLegacyBindings } from '../../tools/egret-migrate/compat/coverage.mjs';

test('a host surface report identifies missing bindings without invoking getters', () => {
  const egret = { ByteArray: class ByteArray {} };
  Object.defineProperty(egret, 'network', {
    get() {
      throw new Error('Getter must remain idle');
    }
  });
  const input = [
    { namespace: 'egret', members: ['ByteArray'], dynamic: false },
    { namespace: 'egret', members: ['Timer'], dynamic: false },
    { namespace: 'egret', members: ['network', 'open'], dynamic: false },
    { namespace: 'egret', members: [], dynamic: true }
  ];
  assert.deepEqual(
    checkLegacyBindings({ egret }, input).map(item => item.status),
    ['present', 'requires-binding', 'runtime-value', 'runtime-value']
  );
});

test('classic output collects dotted names, literal indexes and dynamic lookups with JS positions', {
  skip: !process.env.EGRET_LEGACY_TYPESCRIPT_PLUS && 'Requires the original Egret compiler'
}, () => {
  const ts = createRequire(import.meta.url)(process.env.EGRET_LEGACY_TYPESCRIPT_PLUS);
  const rows = new Map();
  collectLegacyUses(
    ts,
    rows,
    'new egret.ByteArray();\nnew egret["ByteArray"]();\nRES[name](); eui.State.key;',
    'classic/0001.js'
  );
  assert.deepEqual(
    [...rows.values()].map(e => [e.namespace, e.members, e.dynamic, e.uses]),
    [
      ['egret', ['ByteArray'], false, 2],
      ['RES', [], true, 1],
      ['eui', ['State', 'key'], false, 1]
    ]
  );
  assert.equal([...rows.values()][0].examples[1].line, 2);
});

function inspectSource(t, source) {
  const folder = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret-migrate-gaps-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, 'src'));
  fs.writeFileSync(path.join(folder, 'egretProperties.json'), '{"engineVersion":"5.2.7","modules":[{"name":"egret"}]}');
  fs.writeFileSync(path.join(folder, 'src/Main.ts'), source);
  return runGapReport({ source: folder });
}

test('gap-report resolves direct and indexed namespace accesses through comments, parentheses and template expressions', t => {
  const lines = [
    'const geo = (egret /* type */) . Geolocation;',
    'const shader = ((egret))?.["DeviceOrientation"];',
    'const msg = `egret.Motion ${{ key: `video: ${egret?.Video}` }.key}`;',
    "const login = wx /* bridge */ ['login'];",
    "const text = eui[`Label`]; RES?.getRes('font');",
    'const shape = egret',
    '  . /* display */ Shape;'
  ];
  const report = inspectSource(t, lines.join('\r\n'));
  assert.equal(report.status, 'action-required');
  assert.deepEqual(report.supportedApisUsed, ['RES.getRes', 'egret.Shape', 'eui.Label']);
  assert.deepEqual(
    report.issues.api.map(({ symbol, line, column }) => [symbol, line, column]),
    ['egret.Geolocation', 'egret.DeviceOrientation', 'egret.Video', 'wx.login'].map((name, i) => [
      name,
      i + 1,
      lines[i].lastIndexOf(name.split('.')[0]) + 1
    ])
  );
  assert.equal(report.summary.unsupportedApiCount, 3);
  assert.equal(report.summary.adapterNoticeCount, 1);
  assert.ok(
    report.issues.api.every(issue => issue.file === 'src/Main.ts' && issue.suggestedAction && issue.egret7Equivalent)
  );
});

test('gap-report skips inert text, regex literals and unrelated properties while retaining division and UTF-16 columns', t => {
  const rows = [
    'const str = "🚀 egret.Video"; /* 🧪 */ egret.Motion;',
    'const pattern = /[a/]egret.Video\\/wx.login/i; const n = points / egret.Video / size;',
    'const tpl = `egret.DeviceOrientation \\${egret.Video}`; // egret.Video',
    'state.egret.Video; state?.wx.login(); 项目egret.Video; $egret.Video; read(egret).Video;',
    '/* egret.Geolocation */ egret.DeviceOrientation;'
  ];
  const report = inspectSource(t, rows.join('\r'));
  assert.deepEqual(
    report.issues.api.map(issue => [issue.symbol, issue.line, issue.column]),
    [
      [0, 'egret.Motion'],
      [1, 'egret.Video'],
      [4, 'egret.DeviceOrientation']
    ].map(([i, name]) => [name, i + 1, rows[i].lastIndexOf(name) + 1])
  );
});

test('gap-report distinguishes exported bindings, type-only references and runtime lookups', t => {
  const report = inspectSource(
    t,
    [
      'let display: dragonBones.EgretArmatureDisplay; let channel: egret.SoundChannel;',
      'egret.MovieClipEvent.FRAME_LABEL; RES.getResourceInfo("icon");',
      'egret.tween.TweenGroup; egret.Tween.get(player);',
      'new dragonBones.EgretArmatureDisplay(); new egret.Graphics();',
      'const runtime = egret[name]; const lookup = RES["get" + key];'
    ].join('\n')
  );
  assert.equal(
    report.issues.api.find(issue => issue.symbol === 'egret.Graphics')?.egret7Equivalent,
    'egret.Sprite.graphics'
  );
  assert.deepEqual(report.supportedApisUsed, ['RES.getResourceInfo', 'egret.MovieClipEvent', 'egret.Tween']);
  assert.deepEqual(
    report.issues.api.map(({ symbol, severity }) => [symbol, severity]),
    [
      ['egret.tween', 'unsupported'],
      ['dragonBones.EgretArmatureDisplay', 'unsupported'],
      ['egret.Graphics', 'unsupported'],
      ['egret[*]', 'adapter-needed'],
      ['RES[*]', 'adapter-needed']
    ]
  );
});

test('gap-report handles classic adapter interfaces, runtime constructors and nested computed names separately', t => {
  const report = inspectSource(
    t,
    [
      'class Assets implements eui.IAssetAdapter {}',
      'class Theme implements eui.IThemeAdapter {}',
      'function load(reporter: RES.PromiseTaskReporter, target: egret.IEventDispatcher) {}',
      'if (ready) /egret.Video/.test(value);',
      'const nested = egret[RES.getRes("name")];',
      'const wxapi = globalThis.wx.request; new eui.IAssetAdapter();',
      'const fallback = window.egret?.["Motion"];'
    ].join('\n')
  );
  assert.deepEqual(report.supportedApisUsed, ['RES.getRes']);
  assert.deepEqual(
    report.issues.api.map(issue => [issue.line, issue.symbol]),
    [
      [5, 'egret[*]'],
      [6, 'wx.request'],
      [6, 'eui.IAssetAdapter'],
      [7, 'egret.Motion']
    ]
  );
});

test('gap-report distinguishes object and conditional values from nested type annotations', t => {
  const report = inspectSource(
    t,
    [
      'const types = {Stage: egret.Stage, Sound: egret.SoundChannel};',
      'const ctor = ok ? egret.Sprite : egret.Graphics;',
      'let a: Array<egret.SoundChannel> = [];',
      'let b: egret.Graphics | egret.MovieClipData;',
      'class Holder { stage!: egret.Stage; play(x: Map<string, egret.SoundChannel>): egret.Graphics { return this.graphics; } }',
      'let c: egret.Stage = egret.Stage;',
      'const d = ok ? current() : egret.MovieClipData;'
    ].join('\n')
  );
  assert.deepEqual(
    report.issues.api.map(issue => [issue.line, issue.symbol]),
    [
      [1, 'egret.Stage'],
      [1, 'egret.SoundChannel'],
      [2, 'egret.Graphics'],
      [6, 'egret.Stage'],
      [7, 'egret.MovieClipData']
    ]
  );
});

test('gap-report follows a wrapped namespace cast and literal global keys without attributing local properties', t => {
  const report = inspectSource(
    t,
    [
      '(egret as any).Video; read(egret as any).Video;',
      'globalThis["egret"].Video; state["egret"].Video;',
      "window?.['egret']?.['DeviceOrientation']; state.globalThis['egret'].Video;"
    ].join('\n')
  );
  assert.deepEqual(
    report.issues.api.map(issue => [issue.line, issue.symbol]),
    [
      [1, 'egret.Video'],
      [2, 'egret.Video'],
      [3, 'egret.DeviceOrientation']
    ]
  );
});
