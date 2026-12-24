// SPDX-License-Identifier: Apache-2.0
// The public entry of custom 2D shaders: what it checks, when, and what of it a game loads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createEngine, createImageData2D, Sprite } from '@egret/engine';
import {
  compileShader2D,
  createShader2D,
  createShaderFilter2D,
  createShaderMaterial2D,
  CustomFilter,
  prepareShaders2D
} from '@egret/engine/shader2d';

const host = () => ({
  surface: { logicalWidth: 8, logicalHeight: 8, pixelRatio: 1 },
  async start() {},
  stop() {},
  async close() {},
  setTimeout() {
    return { dispose() {} };
  }
});
const engine = await createEngine({ host: host() }),
  scope = engine.createScope();
const tint = {
  name: 'tint',
  uniforms: { amount: { type: 'float', value: 0.5 }, tone: { type: 'color', value: 0xff0000 } },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(mix(color.rgb, tone, amount), color.a); }'
};
const code = expected => error => error.code === expected;

test('a shader checks its declarations at once and its source a moment later', async () => {
  assert.throws(
    () => createShader2D({ ...tint, uniforms: { amount: { type: 'number', value: 1 } } }),
    error => {
      assert.equal(error.code, 'SHADER2D_INPUT_INVALID');
      assert.equal(error.cause.field, 'uniforms.amount.type');
      return true;
    }
  );
  const vertex = 'vec2 customVertex(vec2 position, vec2 uv) { return position; }';
  assert.throws(() => createShader2D({ name: 'v', vertex }), code('SHADER2D_INPUT_INVALID'));
  assert.throws(() => createShader2D({ ...tint, grid: [2, 2] }), code('SHADER2D_INPUT_INVALID'));
  const shader = createShader2D(tint);
  assert.equal(shader.state, 'compiling');
  assert.deepEqual(await shader.ready, { name: 'tint', state: 'ready', messages: [] });
  assert.equal(shader.state, 'ready');
  const wrong = createShader2D({
    ...tint,
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) {\n  return colour;\n}'
  });
  const report = await wrong.ready;
  assert.equal(report.state, 'failed');
  assert.deepEqual(
    [report.messages[0].line, report.messages[0].column, report.messages[0].code],
    [2, 10, 'UNKNOWN_NAME']
  );
  assert.match(report.messages[0].text, /colour/);
});

test('values are checked when they are written', () => {
  const shader = createShader2D(tint),
    material = createShaderMaterial2D(scope, { shader, uniforms: { amount: 0.25 } }),
    node = new Sprite(),
    child = new Sprite();
  node.addChild(child);
  assert.equal(material.uniforms.amount, 0.25);
  assert.equal(material.uniforms.tone, 0xff0000);
  assert.throws(() => (material.uniforms.tone = 1.5), code('SHADER2D_PARAMETER_INVALID'));
  assert.throws(() => (node.material = {}), code('DISPLAY_VALUE_INVALID'));
  node.material = material;
  assert.equal(node.material, material);
  assert.throws(() => child.setShaderParameter('amount', [1, 2]), code('SHADER2D_PARAMETER_INVALID'));
  assert.throws(() => child.setShaderParameter('amonut', 1), code('SHADER2D_PARAMETER_INVALID'));
  child.setShaderParameter('amount', 1);
  assert.throws(() => (node.filters = [material]), code('DISPLAY_VALUE_INVALID'));
  const filter = createShaderFilter2D(scope, { shader, padding: 4 });
  assert.throws(() => (filter.padding = -1), code('SHADER2D_INPUT_INVALID'));
  node.filters = [filter, new CustomFilter('', 'void main() { gl_FragColor = vec4(1.0); }')];
  assert.equal(node.filters.length, 2);
  assert.throws(() => (node.filters = new Array(5).fill(filter)), code('DISPLAY_VALUE_INVALID'));
  node.filters = [];
  assert.equal(node.filters, null);
});

test('an extra picture must be declared, given and whole', () => {
  const pixels = createImageData2D({ width: 2, height: 2, pixels: new Uint8Array(16) });
  const shader = createShader2D({
    name: 'noise',
    textures: { noise: { kind: 'data' } },
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * texture(noise, uv).r; }'
  });
  assert.throws(() => createShaderMaterial2D(scope, { shader }), code('SHADER2D_INPUT_INVALID'));
  assert.throws(
    () => createShaderMaterial2D(scope, { shader, textures: { noise: pixels, other: pixels } }),
    code('SHADER2D_INPUT_INVALID')
  );
  const material = createShaderMaterial2D(scope, { shader, textures: { noise: pixels } });
  material.setTexture('noise', pixels);
});

test('a shader translated ahead is ready at once, and only for its own source', async () => {
  const compiled = JSON.parse(JSON.stringify(await compileShader2D(tint)));
  assert.equal(compiled.rowVectors, 1);
  assert.deepEqual(Object.keys(compiled.texts), ['glsl', 'wgsl', 'msl']);
  assert.equal(createShader2D({ ...tint, compiled }).state, 'ready');
  const other = tint.fragment.replace('color.a', '1.0');
  assert.equal(createShader2D({ ...tint, fragment: other, compiled }).state, 'compiling');
});

test('a Host is asked to compile, and a Host without custom shaders is refused', async () => {
  const shader = createShader2D(tint),
    material = createShaderMaterial2D(scope, { shader }),
    filter = createShaderFilter2D(scope, { shader });
  await assert.rejects(prepareShaders2D({}, [material]), code('SHADER2D_UNSUPPORTED'));
  const asked = [];
  const reports = await prepareShaders2D({ host: { prepareShaders2D: async list => void asked.push(...list) } }, [
    material,
    filter
  ]);
  assert.deepEqual(
    reports.map(one => one.state),
    ['ready', 'ready']
  );
  assert.deepEqual(asked.map(one => one.drawing).sort(), ['direct', 'offscreen']);
  let played = 0;
  await prepareShaders2D({ browser: { host: { prepareShaders2D: async list => void (played = list.length) } } }, [
    material
  ]);
  assert.equal(played, 1, 'a game of play() has its Host in browser');
  assert.match(asked[0].text('glsl').text, /s2d_fragment/);
  assert.match(asked[0].text('wgsl').text, /s2d_fragment/);
  assert.equal(asked[0].text('msl') === undefined, false, 'compileShader2D loaded the Metal printer before');
  assert.equal(asked[0].text('glsl', 'vertex'), undefined);
});

test('of replacements in a row the newest that is right is used, and a report of ready is true', async () => {
  const shader = createShader2D(tint),
    material = createShaderMaterial2D(scope, { shader }),
    asked = [],
    source = value => ({ fragment: `vec4 customFragment(vec4 color, vec2 uv) { return vec4(${value}); }` });
  const latest = async () => {
    asked.length = 0;
    await prepareShaders2D({ prepareShaders2D: async list => void asked.push(...list) }, [material]);
    return asked[0].text('glsl').text;
  };
  const before = await latest(),
    old = asked[0].id;
  // The one with a mistake was asked for last, and says nothing of the right one before it.
  let reports = await Promise.all([shader.replaceSource(source('0.25')), shader.replaceSource(source('nothing'))]);
  assert.deepEqual(
    reports.map(one => one.state),
    ['ready', 'failed']
  );
  assert.notEqual(await latest(), before);
  assert.match(await latest(), /0\.25/);
  assert.equal(asked[0].replaces, old);
  reports = await Promise.all(['0.5', '0.75'].map(value => shader.replaceSource(source(value))));
  assert.match(await latest(), /0\.75/);
  assert.equal(shader.state, 'ready');
});

/** The files a module loads at once, through its static imports in the engine. */
function loadedWith(entry) {
  const seen = new Set(),
    pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, target] of readFileSync(file, 'utf8').matchAll(
      /^(?:import|export)\b[^;]*?from\s*["'](\.[^"']+)["']/gm
    ))
      pending.push(path.resolve(path.dirname(file), target));
  }
  return [...seen].map(file => path.relative(engineRoot, file).split(path.sep).join('/'));
}
const engineRoot = fileURLToPath(new URL('../../packages/engine', import.meta.url));
test('a game without custom shaders loads nothing of them, and one with loads the translator only for a source', () => {
  const { exports } = JSON.parse(readFileSync(path.join(engineRoot, 'package.json'), 'utf8'));
  let entries = 0;
  for (const [name, { import: file }] of Object.entries(exports)) {
    if (typeof file !== 'string' || name === './shader2d') continue;
    entries++;
    assert.deepEqual(
      loadedWith(path.join(engineRoot, file)).filter(one => one.includes('shader2d')),
      [],
      name
    );
  }
  assert.ok(entries > 40);
  const loaded = loadedWith(path.join(engineRoot, exports['./shader2d'].import));
  assert.ok(loaded.includes('dist/web/shader2d/shaderMaterial2D.js'));
  for (const lazy of [
    'shaderCompiler',
    'shaderCompiler2D',
    'shaderGlsl2D',
    'shaderWgsl2D',
    'shaderMsl2D',
    'shaderDiagnosticText2D'
  ])
    assert.equal(
      loaded.some(file => file.endsWith(`/${lazy}.js`)),
      false,
      lazy
    );
});
