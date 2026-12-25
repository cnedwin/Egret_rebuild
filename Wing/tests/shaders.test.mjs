// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders in Wing: what is wrong is told at the author's line, values are saved without touching the source,
// a finished game carries translated shaders and no translator, and the stage swaps a source while the game runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { checkProjectEngineUse, describeEngineProblems } from '../server/engine-check.mjs';
import { asksForShader, SHADER_RULE, studioGuidance, writeEngineKnowledge } from '../server/engine-knowledge.mjs';
import { exportPlayableHtml, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { createWingServer } from '../server/index.mjs';
import { nativeProject } from '../server/native-project.mjs';
import { findBrowser } from '../server/playtest.mjs';
import {
  buildShaderModule,
  checkProjectShaders,
  renameShaderFiles,
  shaderEffects,
  stageShaderModule
} from '../server/shader-check.mjs';
import { previewShader } from '../server/shader-preview.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const sources = { vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };
const COMPILER = 'egret:shader2d-compiler{';

const NOISE = `export const NOISE: string = \`float random(vec2 p) {
  return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5);
}
\`;
`;
const glow = (
  body = 'return vec4(mix(color.rgb, tone, amount), color.a);'
) => `import { createShader2D } from '@egret/engine/shader2d';
import { NOISE } from './noise';

export const glow = createShader2D({
  name: 'glow',
  uniforms: {
    amount: { type: 'float', value: 1, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tone: { type: 'color', value: 0xffffff, label: 'Color / 颜色' }
  },
  fragment: \`\${NOISE}
vec4 customFragment(vec4 color, vec2 uv) {
  ${body}
}\`
});
`;
const MAIN = `import { wingPlay } from '@egret/wing/runtime';
import { createShaderMaterial2D } from '@egret/engine/shader2d';
import { glow } from './shaders/glow';
await wingPlay({
  width: 480,
  height: 320,
  backend: 'webgl2',
  setup(game) {
    game.rect(60, 160, 50, 80, 0x3388ff).material = createShaderMaterial2D(game.scope, { shader: glow });
  }
});
`;

function sample(t, { root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shaders-')), id = 'lights' } = {}) {
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, id);
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof text === 'string' ? text : JSON.stringify(text));
  };
  put('wing.project.json', { id, title: 'Lights', width: 480, height: 320, mode: '2d' });
  put('src/main.ts', MAIN);
  put('src/shaders/noise.ts', NOISE);
  put('src/shaders/glow.ts', glow());
  return { root, dir, put, options: { ...sources, projectDir: dir } };
}

test('a mistake in a shader is told at the line of the file it is written in, in both languages', async t => {
  const { dir, put } = sample(t);
  const [fine] = await checkProjectShaders(dir);
  assert.deepEqual([fine.path, fine.name, fine.problems], ['src/shaders/glow.ts', 'glow', []]);
  assert.deepEqual(
    fine.params.map(one => [one.name, one.type, one.value]),
    [
      ['amount', 'float', 1],
      ['tone', 'color', 0xffffff]
    ]
  );
  put('src/shaders/glow.ts', glow('return vec4(colour.rgb, color.a);'));
  const [broken] = await checkProjectShaders(dir);
  const [problem] = broken.problems;
  assert.deepEqual([problem.path, problem.line, problem.column], ['src/shaders/glow.ts', 12, 15]);
  assert.equal(problem.severity, 'error');
  assert.match(problem.message.en, /colour/);
  assert.match(problem.message.zh, /[一-龥]/);
  // The mistake of an imported piece belongs to the file of that piece.
  put('src/shaders/glow.ts', glow());
  put('src/shaders/noise.ts', NOISE.replace('fract(sin', 'fract(sine'));
  const [imported] = (await checkProjectShaders(dir))[0].problems;
  assert.deepEqual([imported.path, imported.line], ['src/shaders/noise.ts', 2]);
});

test('an agent that hands in a broken shader is told so by the check that asks for repairs', async t => {
  const { dir, put } = sample(t);
  put('src/shaders/glow.ts', glow('return vec4(colour.rgb, color.a);'));
  const { problems } = await checkProjectEngineUse(dir);
  const found = problems.find(one => one.file === 'src/shaders/glow.ts');
  assert.ok(found, JSON.stringify(problems));
  assert.equal(found.line, 12);
  assert.match(describeEngineProblems([found]), /Shader glow .*colour/s);
});

test('the server lists, checks and tunes shaders, and never rewrites their source', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shaders-http-'));
  const { dir } = sample(t, { root });
  const app = await createWingServer({ gamesRoot: root, port: 0 });
  t.after(() => app.close());
  const ask = async (at, method = 'GET', body) => {
    const reply = await fetch(new URL(at, app.url), {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: reply.status, body: await reply.json() };
  };
  const at = '/api/projects/lights/shaders';
  const effects = await ask('/api/shader-effects');
  assert.ok(effects.body.effects.length >= 13);
  assert.ok(effects.body.effects.every(one => one.source && one.thumbnail && one.name && one.goodFor && one.avoid));

  const draft = await ask(at + '/check', 'POST', { path: 'src/shaders/glow.ts', source: glow('return nothing;') });
  assert.equal(draft.status, 200);
  assert.equal(draft.body.problems[0].line, 12);
  assert.equal(fs.readFileSync(path.join(dir, 'src/shaders/glow.ts'), 'utf8'), glow());
  const good = await ask(at + '/check', 'POST', { path: 'src/shaders/glow.ts', source: glow() });
  assert.match(good.body.targets.webgl2.text, /vec4/);
  assert.match(good.body.targets.webgpu.text, /fn /);
  assert.match(good.body.targets.metal.text, /float4/);
  for (const path of ['../secret.ts', 'src/../../x.ts', 'assets/x.png'])
    assert.equal((await ask(at + '/check', 'POST', { path, source: glow() })).status, 400, path);

  const saved = await ask(at + '/params', 'PUT', { path: 'src/shaders/glow.ts', values: { tone: 0xffcc00 } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await ask(at + '/params', 'PUT', { path: 'src/shaders/glow.ts', values: { none: 1 } })).status, 400);
  const listed = await ask(at);
  assert.equal(listed.body.shaders[0].params.find(one => one.name === 'tone').value, 0xffcc00);
  assert.equal(fs.readFileSync(path.join(dir, 'src/shaders/glow.ts'), 'utf8'), glow());
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'src/shaders/params.json'))), {
    version: 1,
    shaders: { 'src/shaders/glow.ts': { tone: 0xffcc00 } }
  });
});

test('a page carries its shaders translated, with the tuned values, and no translator', async t => {
  const { put, options } = sample(t);
  put('src/shaders/params.json', { version: 1, shaders: { 'src/shaders/glow.ts': { tone: 0xffcc00 } } });
  const page = await exportPlayableHtml(options);
  assert.match(page, /egret\.shader2d\/1/);
  assert.match(page, /value: ?(?:16763904|0xffcc00)/);
  assert.match(page, /uniform/);
  assert.match(page, /vec4f/);
  assert.ok(!page.includes(COMPILER));
  // One that only the running game can put together keeps the translator.
  put('src/shaders/glow.ts', glow().replace("name: 'glow'", "name: String('glow')"));
  assert.ok((await exportPlayableHtml(options)).includes(COMPILER));
  // A game without shaders does not pay for them.
  put('src/main.ts', "import { wingPlay } from '@egret/wing/runtime';\nawait wingPlay({ width: 480, height: 320 });\n");
  assert.ok(!(await exportPlayableHtml(options)).includes(COMPILER));
});

test('mini-game packages carry GLSL alone, start, and say so on a phone without WebGL 2', async t => {
  const { options } = sample(t);
  for (const platform of ['wechat', 'douyin']) {
    const bytes = exportWechatMiniGameZip({ ...options, platform });
    const files = unzipSync(new Uint8Array(bytes));
    const game = Buffer.from(files['wing-bundle.js']).toString();
    assert.match(game, /egret\.shader2d\/1/);
    assert.doesNotMatch(game, /vec4f/);
    assert.ok(!Buffer.from(files['vendor/egret.js']).toString().includes(COMPILER));
    const report = await verifyWeappBundleInJsvmSandbox(bytes, platform);
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    assert.deepEqual(report.dialogs, []);
    const old = await verifyWeappBundleInJsvmSandbox(bytes, platform, { hasWebGL2: false });
    assert.equal(old.dialogs.length, 1);
    assert.match(old.dialogs[0], /WebGL 2/);
  }
});

test('each native player gets its own language, and iOS the plan its libraries are built from', async t => {
  const { options } = sample(t);
  const native = { ...options, rsdkRoot: path.dirname(wing) };
  const made = {};
  for (const target of ['ios', 'android', 'harmonyos', 'pc']) {
    const { entries } = await nativeProject(native, target);
    const manifest = JSON.parse(entries['project.json']);
    made[target] = { manifest, code: entries[manifest.portableEntry].toString() };
  }
  // A material draws on the screen or into the layer of an effect.
  const plans = made.ios.manifest.nativeMetal.shaders2D;
  assert.deepEqual(
    plans.map(one => one.drawing),
    ['direct', 'offscreen']
  );
  const [plan] = plans;
  assert.equal(plan.name, 'glow');
  assert.match(plan.fragment, /float4/);
  assert.match(made.ios.code, /float4/);
  assert.match(made.pc.code, /vec4f/);
  assert.doesNotMatch(made.android.code, /vec4f|float4/);
  for (const target of ['android', 'harmonyos', 'pc']) assert.equal(made[target].manifest.nativeMetal, undefined);
});

test('the stage swaps a source while the game runs, keeps the old picture on a mistake and never calls it an error of the game', async t => {
  const posted = [];
  const answers = [];
  const replaced = [];
  const before = globalThis.__WING_SHADERS__;
  t.after(() => {
    if (before === undefined) delete globalThis.__WING_SHADERS__;
    else globalThis.__WING_SHADERS__ = before;
  });
  const { installWingShaders } = await import('../public/runtime/wing-shaders.mjs');
  const studio = installWingShaders({
    projectId: 'lights',
    post: (type, body) => posted.push({ type, ...body }),
    controller: () => null,
    fetch: async (at, { body }) => {
      assert.equal(at, '/games-live/lights/shader-check');
      assert.equal(JSON.parse(body).path, 'src/shaders/glow.ts');
      return { ok: true, json: async () => answers.shift() };
    }
  });
  const shader = {
    uniforms: { amount: { type: 'float', value: 1 } },
    async replaceSource(source) {
      replaced.push(source);
      return source.fragment === 'refused'
        ? { state: 'failed', messages: [{ part: 'fragment', line: 1, column: 1, text: 'No.', code: 'DRIVER' }] }
        : { state: 'ready', messages: [] };
    }
  };
  studio.made(shader, 'src/shaders/glow.ts', 'glow', 'one');
  const material = studio.made({ shader, uniforms: { amount: 1 } }, 'src/main.ts', 'createShaderMaterial2D');
  const file = 'src/shaders/glow.ts';
  const swap = async (answer, requestId) => {
    answers.push(answer);
    await studio.handle({ type: 'shader-source', path: file, source: 'text', requestId });
    return posted.filter(one => one.requestId === requestId);
  };
  const item = (fragment, shape = 'one') => ({
    key: file,
    problems: [],
    params: [{ name: 'amount', value: 1 }],
    shape,
    stage: { fragment, lines: { fragment: [[12, 3]] } }
  });

  const [compiling, ready] = await swap(item('better'), 'a');
  assert.deepEqual([compiling.state, ready.state], ['compiling', 'ready']);
  assert.deepEqual(replaced, [{ fragment: 'better' }]);

  const problem = { path: file, line: 12, column: 15, severity: 'error', code: 'UNKNOWN_NAME', message: {} };
  const [, broken] = await swap({ problems: [problem], params: [] }, 'b');
  assert.deepEqual([broken.state, broken.kept, broken.problems], ['failed', true, [problem]]);
  assert.equal(replaced.length, 1);

  // The words of a graphics driver are told at the author's line too.
  const [, refused] = await swap(item('refused'), 'c');
  assert.deepEqual([refused.state, refused.problems[0].line, refused.problems[0].code], ['failed', 12, 'DRIVER']);

  // Declarations are not a source: the stage starts again for them.
  const [, declared] = await swap(item('better', 'two'), 'd');
  assert.deepEqual([declared.state, declared.reload], ['ready', true]);

  await studio.handle({ type: 'shader-params', path: file, values: { amount: 0.25 } });
  assert.equal(material.uniforms.amount, 0.25);

  // A file with two shaders swaps both.
  studio.made(shader, file, 'rim', 'one');
  replaced.length = 0;
  const both = [item('first'), { ...item('second'), key: file + '#rim' }];
  const [, two] = await swap({ ...both[0], items: both }, 'e');
  assert.deepEqual([two.state, replaced], ['ready', [{ fragment: 'first' }, { fragment: 'second' }]]);
  assert.deepEqual([...new Set(posted.map(one => one.type))], ['shader-state']);
});

test('the sample only reads pictures from slots of the current project', { timeout: 5000 }, async t => {
  const before = globalThis.__WING_SHADERS__;
  t.after(() => {
    if (before === undefined) delete globalThis.__WING_SHADERS__;
    else globalThis.__WING_SHADERS__ = before;
  });
  const { installWingShaders } = await import('../public/runtime/wing-shaders.mjs');
  const slots = {
    lantern: '/games-live/lights/assets/lantern.png?v=1',
    other: '/games-live/other/assets/moon.png',
    sound: '/games-live/lights/assets/bell.ogg',
    remote: 'https://example.invalid/assets/lantern.png'
  };
  const fetched = [];
  const studio = installWingShaders({
    projectId: 'lights',
    controller: () => ({ wing: { slots } }),
    fetch: async (url, options) => {
      fetched.push([url, options.mode, options.redirect]);
      return { ok: false };
    }
  });
  assert.ok(studio.handles('shader-picture'));
  for (const url of [...Object.values(slots), '/games-live/lights/assets/unlisted.png', slots.lantern + '2']) {
    const { port1, port2 } = new MessageChannel();
    try {
      const response = new Promise(resolve => {
        port1.onmessage = e => resolve(e.data);
      });
      await studio.handle({ type: 'shader-picture', url, requestId: 'sample', port: port2 });
      assert.deepEqual(await response, { requestId: 'sample' });
    } finally {
      port1.close();
      port2.close();
    }
  }
  assert.deepEqual(fetched, [['/games-live/lights/assets/lantern.png', 'same-origin', 'error']]);
});

test('a slow shader cannot overwrite a later choice on the same object or block other objects', async t => {
  const before = globalThis.__WING_SHADERS__;
  t.after(() => {
    if (before === undefined) delete globalThis.__WING_SHADERS__;
    else globalThis.__WING_SHADERS__ = before;
  });
  const { installWingShaders } = await import('../public/runtime/wing-shaders.mjs');
  const events = [];
  const slow = Promise.withResolvers();
  const studio = installWingShaders({
    projectId: 'lights',
    post: (type, body) => events.push({ type, ...body }),
    controller: () => ({
      pickEntity: () => ({ id: 'lamp' }),
      async setEntityShader(object, path) {
        if (path === 'slow') await slow.promise;
        if (path === 'broken') throw Error('shader failed');
        return { layout: { object, path } };
      }
    })
  });
  const drop = (path, requestId) => studio.handle({ type: 'shader-apply', at: { x: 3, y: 2 }, path, requestId });
  const first = drop('slow', 1);
  const broken = drop('broken', 2);
  const latest = drop('glow', 3);
  await studio.handle({ type: 'shader-apply', object: 'moon', path: 'light', requestId: 4 });
  const select = type => events.filter(event => event.type === type);
  // Each is answered at once, also while an earlier one of its object is still compiled.
  assert.deepEqual(
    select('shader-applying').map(event => event.requestId),
    [1, 2, 3, 4]
  );
  assert.deepEqual(
    select('layout-updated').map(event => event.layout.path),
    ['light']
  );
  slow.resolve();
  await Promise.all([first, broken, latest]);
  assert.deepEqual(
    select('shader-applied').map(event => [event.requestId, event.ok]),
    [
      [4, true],
      [1, true],
      [2, false],
      [3, true]
    ]
  );
  assert.deepEqual(
    select('layout-updated').map(event => event.layout.path),
    ['light', 'slow', 'glow']
  );
});

test('a declaration the engine refuses does not stop the game on the stage, and does not leave Wing', async t => {
  const { dir, put } = sample(t);
  const wrong = `import { createShader2D } from '@egret/2d';
export const glow = createShader2D({
  name: 'glow',
  uniforms: { amount: { type: 'flaot', value: 1 }, rim: { type: 'color', value: 0xff0000 } },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color; }'
}, );
export const after = 6;
`;
  put('src/shaders/glow.ts', wrong);
  const code = stageShaderModule({ dir, file: 'src/shaders/glow.ts', code: wrong });
  assert.equal(
    code.split('\n').findIndex(line => line.includes('after = 6')),
    6,
    'no line moves'
  );

  const before = globalThis.__WING_SHADERS__;
  t.after(() => {
    if (before === undefined) delete globalThis.__WING_SHADERS__;
    else globalThis.__WING_SHADERS__ = before;
  });
  const { installWingShaders } = await import('../public/runtime/wing-shaders.mjs');
  const posted = [];
  const [listed] = await checkProjectShaders(dir);
  installWingShaders({
    projectId: 'lights',
    post: (type, body) => posted.push({ type, ...body }),
    controller: () => null,
    fetch: async () => ({ ok: true, json: async () => listed })
  });
  const createShader2D = options => {
    for (const one of Object.values(options.uniforms ?? {})) if (one.type === 'flaot') throw Error('refused');
    return options;
  };
  const run = new Function(
    'createShader2D',
    code.replace(/^import .*$/m, '').replaceAll('export ', '') + 'return glow;'
  );
  assert.deepEqual(Object.keys(run(createShader2D).uniforms), ['rim']);
  await new Promise(done => setTimeout(done));
  assert.equal(posted[0].type, 'shader-state');
  assert.deepEqual([posted[0].state, posted[0].problems[0].line], ['failed', 4]);
  assert.equal(run.length, 1);

  await assert.rejects(buildShaderModule({ dir, file: 'src/shaders/glow.ts', source: wrong }), /glow\.ts:4:\d+/);
});

test('what objects wear and the tuned values follow a shader file to its new name', () => {
  const moves = new Map([['src/shaders/glow.ts', 'src/shaders/rim.ts']]);
  const params = { version: 1, shaders: { 'src/shaders/glow.ts': { a: 1 }, 'src/shaders/glow.ts#b': {}, other: {} } };
  assert.deepEqual(
    Object.keys(JSON.parse(renameShaderFiles('src/shaders/params.json', JSON.stringify(params), moves)).shaders),
    ['other', 'src/shaders/rim.ts', 'src/shaders/rim.ts#b']
  );
  const layout = { overrides: { a: { x: 1, shader: 'src/shaders/glow.ts' }, b: { x: 2 }, c: null } };
  assert.equal(
    JSON.parse(renameShaderFiles('layout.json', JSON.stringify(layout), moves)).overrides.a.shader,
    'src/shaders/rim.ts'
  );
  assert.equal(renameShaderFiles('layout.json', '{"overrides":{"b":{"x":2}}}', moves), null);
  assert.equal(renameShaderFiles('layout.json', 'not JSON', moves), null);
});

test('an agent learns of shaders where a request names an effect, and finds the finished ones in its workspace', t => {
  for (const request of [
    '敌人受击闪白',
    '给武器加一道流光',
    '死亡时溶解',
    '水波荡漾',
    '主角加护盾',
    '画面扭曲',
    '选中的角色描边',
    'dissolve the enemy',
    'Outline the hero',
    'a water ripple',
    'hit flash'
  ])
    assert.ok(asksForShader(request), request);
  for (const request of ['加快移动速度', '把标题改成红色', 'make the hero faster', '调整第二关的难度'])
    assert.ok(!asksForShader(request), request);
  for (const mode of ['2d', '3d']) {
    const { content } = studioGuidance({ request: '敌人受击时闪白', mode });
    assert.ok(content.text.includes(SHADER_RULE), mode);
  }
  assert.ok(!studioGuidance({ request: '加快移动速度' }).content.text.includes(SHADER_RULE));
  // An effect is no reason to model something again.
  assert.doesNotMatch(studioGuidance({ request: '溶解再精细一点', mode: '3d' }).content.text, /id="model-in-code"/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shader-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { written } = writeEngineKnowledge(dir);
  for (const file of [
    'docs/custom-shaders-2d.md',
    'docs/shader-effects-2d.md',
    'tools/shader-2d/skill/SKILL.md',
    'tools/shader-2d/skill/references/repairs.md',
    'examples/shader-effects/effects.json',
    'examples/shader-effects/effects/dissolve.mjs'
  ])
    assert.ok(written.includes(file), file);
  const index = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.ok(index.includes(SHADER_RULE));
});

test('the effects Wing offers are those of the engine repository, and all of them translate', async t => {
  const check = spawnSync(process.execPath, [path.join(wing, 'scripts/sync-shader-effects.mjs'), '--check'], {
    encoding: 'utf8'
  });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const { dir, put } = sample(t);
  for (const effect of shaderEffects().effects) put(effect.path, effect.source);
  for (const item of await checkProjectShaders(dir)) assert.deepEqual(item.problems, [], item.path);
});

test('a preview draws the moments that were asked for, and a broken shader gives its mistakes instead', async t => {
  const { dir } = sample(t);
  const bad = await previewShader(
    dir,
    { path: 'src/shaders/glow.ts', source: glow('return nothing;') },
    { browserPath: null }
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.picture, undefined);
  assert.equal(bad.problems[0].line, 12);
  await assert.rejects(previewShader(dir, { path: 'src/shaders/glow.ts', at: [2, 1] }), /从小到大/);
  await assert.rejects(previewShader(dir, { path: 'src/shaders/glow.ts', picture: '../a.png' }), /assets/);
  await assert.rejects(previewShader(dir, { path: 'src/shaders/glow.ts' }, { browserPath: null }), /Edge/);
  const browserPath = findBrowser();
  if (!browserPath || spawnSync(browserPath, ['--version']).status !== 0)
    return t.diagnostic('no browser to draw with');
  const shown = await previewShader(dir, { path: 'src/shaders/glow.ts', sweep: 'amount', at: [0, 1] }, { browserPath });
  assert.equal(shown.ok, true, JSON.stringify(shown.problems) + shown.warnings);
  assert.deepEqual(
    shown.moments.map(one => one.amount),
    [0, 1]
  );
  assert.equal(shown.moments[0].changed, 0);
  assert.ok(shown.moments[1].changed > 0.05);
  assert.deepEqual([...shown.picture.subarray(1, 4)], [...Buffer.from('PNG')]);
});
