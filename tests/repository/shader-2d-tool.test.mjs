// SPDX-License-Identifier: Apache-2.0
// The 2D shader tool, and the effects of examples/shader-effects held to what their catalog says of them. What the
// effects look like is measured in a browser by examples/shader-effects/verify.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineImports } from '../../tools/shader-2d/preview.mjs';
import { readShaderFile } from '../../tools/shader-2d/read.mjs';
import { coverage, darkEdges, difference, leaked, strayed } from '../../tools/shader-2d/measure.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  library = path.join(root, 'examples/shader-effects'),
  { effects } = JSON.parse(fs.readFileSync(path.join(library, 'effects.json'), 'utf8')),
  tool = path.join(root, 'tools/shader-2d/check.mjs');

function folder(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-shader-2d-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}
/** A picture whose pixels are `paint(x, y)`: red, green, blue. */
function picture(width, height, paint) {
  const data = new Uint8Array(4 * width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], 4 * (y * width + x));
  return { width, height, data };
}

test('every effect of the catalog is one file that reads without a finding on all three targets', async () => {
  const files = fs.readdirSync(path.join(library, 'effects')).sort();
  assert.deepEqual(effects.map(effect => path.basename(effect.file)).sort(), files);
  assert.ok(effects.length >= 12);
  for (const effect of effects) {
    const [report, ...more] = await readShaderFile(path.join(library, effect.file));
    assert.equal(more.length, 0, effect.id);
    // Hints about missing ranges and labels count too: the library shows how parameters are declared.
    assert.deepEqual(report.problems, [], effect.id);
    assert.deepEqual([report.ok, report.export, report.name], [true, effect.export, effect.id]);
    assert.deepEqual(
      Object.values(report.targets).map(target => target.ok),
      [true, true, true]
    );
    assert.equal(report.usesTime, effect.cost.time, `${effect.id} time`);
    assert.equal(report.usesScreen, effect.cost.screen, `${effect.id} screen`);
    const { uniforms, textures = {}, fragment = '' } = report.options;
    assert.ok(Object.keys(uniforms).length >= 3, `${effect.id} has three parameters`);
    for (const [name, { label, type, min, max, step, value }] of Object.entries(uniforms)) {
      assert.match(label, /^[\x20-\x7e]+ \/ [^\x20-\x7e].*$/, `${effect.id}.${name} is named in both languages`);
      if (type !== 'color')
        for (const part of [value].flat()) assert.ok(min <= part && part <= max && step > 0, `${effect.id}.${name}`);
    }
    for (const [name, value] of Object.entries(effect.suggested))
      assert.ok(name in uniforms && uniforms[name].min <= value && value <= uniforms[name].max, `${effect.id}.${name}`);
    assert.deepEqual(Object.keys(effect.textures ?? {}), Object.keys(textures));
    // A read inside a loop counts once for every turn; the engine's own read of the picture is one more.
    const loop = /for \(int i = \d; i <=? (\d+); i\+\+\) \{([\s\S]*?)\n {2}\}/.exec(fragment),
      reads = text => text.split(/\btexture\(/).length - 1;
    const samples = 1 + (loop ? reads(fragment) + (Number(loop[1]) - 1) * reads(loop[2]) : reads(fragment));
    assert.equal(effect.cost.samples, samples, `${effect.id} samples`);
    for (const words of [effect.name, effect.about, effect.goodFor, effect.avoid, effect.advice])
      assert.ok(words.en && words.zh, effect.id);
    assert.equal(effect.use === 'filter', effect.padding !== undefined, effect.id);
    assert.ok(fs.statSync(path.join(library, effect.thumbnail)).size < 40_000, effect.id);
  }
});

test('the effect files are also TypeScript of a strict game project', t => {
  const project = folder(t),
    shaders = path.join(project, 'src/shaders'),
    declared = name => [path.join(root, 'packages', name)];
  fs.mkdirSync(shaders, { recursive: true });
  for (const { file, id } of effects) fs.copyFileSync(path.join(library, file), path.join(shaders, `${id}.ts`));
  fs.writeFileSync(
    path.join(project, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        exactOptionalPropertyTypes: true,
        noUncheckedIndexedAccess: true,
        target: 'esnext',
        module: 'esnext',
        moduleResolution: 'bundler',
        types: [],
        paths: {
          '@egret/engine/shader2d': declared('engine/dist/web/shader2d.d.ts'),
          '@egret/engine': declared('engine/dist/index.d.ts'),
          '@egret/runtime': declared('runtime/dist/index.d.ts'),
          '@egret/contracts': declared('contracts/dist/index.d.ts')
        }
      },
      include: ['src']
    })
  );
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', project], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stdout);
});

test('a finding is told at the line and column of the file, in both languages', async t => {
  const file = path.join(folder(t), 'bad.ts');
  fs.writeFileSync(
    file,
    `import { createShader2D } from '@egret/engine/shader2d';

const speed: number = 2;
export const bad = createShader2D({
  name: 'bad',
  uniforms: { amount: { type: 'float', value: speed } },
  fragment: \`
vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(colour.rgb * amount, 1.0);
}\`
});
export const worse = createShader2D({
  name: 'worse',
  uniforms: {
    glow: { type: 'flot' as 'float', value: 1 }
  },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color; }'
});
`
  );
  const [bad, worse] = await readShaderFile(file);
  assert.equal(bad.ok, false);
  assert.deepEqual(
    bad.problems.map(({ line, column, endColumn, severity, code }) => [line, column, endColumn, severity, code]),
    [[9, 15, 21, 'error', 'UNKNOWN_NAME']]
  );
  assert.match(bad.problems[0].message.en, /colour/);
  assert.match(bad.problems[0].message.zh, /没有/);
  assert.deepEqual([worse.problems[0].line, worse.problems[0].code], [15, 'SHADER2D_INPUT_INVALID']);
});

test('the command prints JSON, advises on parameters and answers with its exit code', t => {
  const made = folder(t),
    good = path.join(made, 'good.mjs'),
    empty = path.join(made, 'empty.mjs');
  fs.writeFileSync(
    good,
    `import { createShader2D } from '@egret/engine/shader2d';
export const good = createShader2D({
  name: 'good',
  uniforms: { amount: { type: 'float', value: 1 } },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * amount; }'
});
`
  );
  fs.writeFileSync(empty, 'export const nothing = 1;\n');
  const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });
  const said = run(good, '--json');
  assert.equal(said.status, 0, said.stderr);
  const { format, ok, shaders } = JSON.parse(said.stdout);
  assert.deepEqual([format, ok, shaders[0].objectsInADraw], ['egret.shader2d-check/1', true, 1023]);
  assert.deepEqual(
    shaders[0].problems.map(({ line, severity, code }) => [line, severity, code]),
    [
      [4, 'advice', 'PARAMETER_HINTS'],
      [4, 'advice', 'PARAMETER_HINTS']
    ]
  );
  const none = run(empty, '--lang', 'zh');
  assert.equal(none.status, 1);
  assert.match(none.stdout, /NO_SHADER/);
  assert.equal(run().status, 2);
  assert.match(run(path.join(made, 'absent.mjs')).stderr, /absent\.mjs/);
});

test('the preview page can load the engine and everything it imports', () => {
  const { imports, folders } = engineImports(path.join(root, 'packages/engine'));
  assert.deepEqual([...folders.keys()].sort(), [
    '@egret/contracts',
    '@egret/engine',
    '@egret/runtime',
    'robust-predicates'
  ]);
  assert.equal(imports['@egret/engine/shader2d'], '/pkg/@egret/engine/dist/web/shader2d.js');
  assert.ok(imports['#egret-pointer-input'] && imports['robust-predicates']);
});

test('the measures tell a leak, a dark edge and a difference from a picture without them', () => {
  // A red disc with a soft edge: `cover(x, y)` from 0 to 1, on black and on white.
  const size = 40,
    cover = (x, y) => Math.min(Math.max(14 - Math.hypot(x - 20, y - 20), 0) / 3, 1),
    on = (ground, color) =>
      picture(size, size, (x, y) => color(cover(x, y)).map(value => value + ground * (1 - cover(x, y)))),
    right = alpha => [220 * alpha, 60 * alpha, 60 * alpha],
    twice = alpha => right(alpha).map(value => value * alpha),
    black = on(0, right),
    alpha = coverage(black, on(255, right));
  assert.ok(Math.abs(alpha[20 * size + 20] - 255) < 1 && alpha[0] === 0);
  assert.equal(darkEdges(black, alpha).share, 0);
  assert.ok(darkEdges(black, alpha).edges > 20);
  // Multiplied by its alpha twice, the edge is too dark for how much it covers.
  assert.ok(darkEdges(on(0, twice), alpha).share > 0.5);
  assert.equal(leaked(alpha, alpha), 0);
  assert.ok(
    leaked(
      alpha,
      alpha.map(value => Math.max(value, 20))
    ) === 1
  );
  assert.equal(difference(black, black).worst, 0);
  const moved = difference(
    black,
    picture(size, size, () => [0, 0, 0])
  );
  assert.ok(moved.worst === 220 && moved.apart > 0.2 && moved.apart < 0.5);
  assert.equal(
    difference(
      black,
      picture(size, size, () => [0, 0, 0]),
      { inside: x => x < 2 }
    ).worst,
    0
  );
});

test('the measure of a filter tells a flame above its object from a speck beside or below it', () => {
  // An object from 20 to 29 in both directions on a ground of 60 by 50 pixels.
  const cover = paint =>
      Float32Array.from({ length: 60 * 50 }, (_, index) => (paint(index % 60, Math.floor(index / 60)) ? 255 : 0)),
    object = (x, y) => x >= 20 && x < 30 && y >= 20 && y < 30,
    before = cover(object),
    around = { up: 12, side: 3, down: 1 },
    stray = extra =>
      strayed(
        before,
        cover((x, y) => object(x, y) || extra(x, y)),
        60,
        around
      ) *
      (60 * 50 - 100);
  const spot = (atX, atY) => (x, y) => x === atX && y === atY;
  assert.equal(
    stray(() => false),
    0
  );
  assert.equal(stray(spot(25, 8)), 0, 'twelve above');
  assert.equal(Math.round(stray(spot(25, 7))), 1, 'thirteen above');
  assert.equal(stray(spot(17, 25)), 0, 'three to the left');
  assert.equal(Math.round(stray(spot(16, 25))), 1, 'four to the left');
  assert.equal(Math.round(stray(spot(33, 25))), 1, 'four to the right');
  assert.equal(stray(spot(25, 30)), 0, 'one below');
  assert.equal(Math.round(stray(spot(25, 31))), 1, 'two below');
  assert.equal(Math.round(stray(() => true)), 60 * 50 - (10 + 6) * (10 + 13), 'a tint of the whole rectangle');
});
