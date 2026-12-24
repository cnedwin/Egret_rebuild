// SPDX-License-Identifier: Apache-2.0
// CPU UNIT cases of the data part of createShader2D: the checked description, the place of every parameter in a row
// and the values written there.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const load = name => import(new URL(`../../packages/engine/dist/rendering/shader2d/${name}`, import.meta.url));
const { describeShader2D, defaultShaderRow2D, declaredShaderLayout2D, requireShaderParameter2D, Shader2DInputError } =
  await load('shaderDescription2D.js');
const { layoutShaderParameters2D, writeShaderParameter2D, acceptsShaderValue2D } = await load('shaderParameters2D.js');
const { checkShader2D } = await load('shaderCompiler2D.js');

const fragment = 'vec4 customFragment(vec4 color, vec2 uv) { return color; }';
const full = () => ({
  name: 'Dissolve',
  fragment,
  uniforms: {
    progress: { type: 'float', value: 0.25, min: 0, max: 1, step: 0.05, label: 'Progress' },
    edge: { type: 'color', value: 0xff8000 },
    push: { type: 'vec2', value: [3, -4] }
  },
  textures: { noise: {}, mask: { wrap: 'repeat', filter: 'nearest' } }
});

test('a description is a frozen copy with every default filled in', () => {
  const input = full();
  const shader = describeShader2D(input);
  input.uniforms.push.value[0] = 99;
  input.uniforms.progress.value = 99;
  assert.deepEqual(shader.uniforms.get('push').value, [3, -4]);
  assert.deepEqual(shader.uniforms.get('progress'), {
    type: 'float',
    value: 0.25,
    min: 0,
    max: 1,
    step: 0.05,
    label: 'Progress'
  });
  assert.deepEqual(
    [...shader.textures],
    [
      ['noise', { wrap: 'clamp', filter: 'linear', kind: 'color' }],
      ['mask', { wrap: 'repeat', filter: 'nearest', kind: 'color' }]
    ]
  );
  assert.equal(shader.alpha, 'straight');
  assert.deepEqual([shader.reach, shader.grid], [0, [1, 1]]);
  assert.ok(Object.isFrozen(shader) && Object.isFrozen(shader.uniforms.get('push').value));
  assert.equal('vertex' in shader, false);
});

test('every wrong field is refused with its path', () => {
  const uniform = (one, name = 'amount') => ({ ...full(), uniforms: { [name]: one } });
  const float = { type: 'float', value: 0 };
  let ran = 0;
  const cases = [
    ['shader', null],
    ['shader', []],
    ['shader.unifroms', { ...full(), unifroms: {} }],
    ['name', { ...full(), name: ' ' }],
    ['name', { ...full(), name: 'a\nb' }],
    ['name', { ...full(), name: 'x'.repeat(65) }],
    ['fragment', { name: 'none' }],
    ['fragment', { ...full(), fragment: '' }],
    ['vertex', { ...full(), vertex: 3 }],
    ['alpha', { ...full(), alpha: 'none' }],
    ['reach', { ...full(), reach: 4 }],
    ['reach', { ...full(), vertex: 'x', reach: 4097 }],
    ['grid', { ...full(), grid: [2, 2] }],
    ['grid', { ...full(), vertex: 'x', grid: [0, 2] }],
    ['textures.noise.kind', { ...full(), textures: { noise: { kind: 'normal' } } }],
    ['uniforms', { ...full(), uniforms: [] }],
    ['uniforms.amount', uniform(1)],
    [
      'uniforms.amount',
      uniform({
        type: 'float',
        get value() {
          return ++ran;
        }
      })
    ],
    ['uniforms.amount', uniform({ ...float, [Symbol('x')]: 1 })],
    ['uniforms.amount.default', uniform({ ...float, default: 1 })],
    ['uniforms.amount.type', uniform({ type: 'int', value: 0 })],
    ['uniforms.amount.type', uniform({ type: 'mat4', value: 0 })],
    ['uniforms.amount.value', uniform({ type: 'float' })],
    ['uniforms.amount.value', uniform({ type: 'float', value: Number.NaN })],
    ['uniforms.amount.value', uniform({ type: 'float', value: 1e39 })],
    ['uniforms.amount.value', uniform({ type: 'float', value: true })],
    ['uniforms.amount.value', uniform({ type: 'vec3', value: [1, 2] })],
    ['uniforms.amount.value', uniform({ type: 'vec2', value: { x: 1, y: 2 } })],
    ['uniforms.amount.value', uniform({ type: 'color', value: 0x1000000 })],
    ['uniforms.amount.value', uniform({ type: 'color', value: '#ff0000' })],
    ['uniforms.amount.min', uniform({ type: 'color', value: 0, min: 0 })],
    ['uniforms.amount.max', uniform({ ...float, min: 1, max: 1 })],
    ['uniforms.amount.step', uniform({ ...float, step: 0 })],
    ['uniforms.amount.label', uniform({ ...float, label: '' })],
    ...[
      '1st',
      '_x',
      'a-b',
      'gl_x',
      'color',
      'uv',
      'time',
      'uTime',
      'float',
      'mix',
      'while',
      'main',
      'x'.repeat(49)
    ].map(name => [`uniforms.${name}`, uniform(float, name)]),
    [
      'uniforms',
      {
        ...full(),
        uniforms: Object.fromEntries(
          Array.from({ length: 17 }, (_, i) => [`v${i}`, { type: 'vec4', value: [0, 0, 0, 0] }])
        )
      }
    ],
    ['textures.progress', { ...full(), textures: { progress: {} } }],
    ['textures.source', { ...full(), textures: { source: {} } }],
    ['textures.noise.wrap', { ...full(), textures: { noise: { wrap: 'mirror' } } }],
    ['textures.noise.filter', { ...full(), textures: { noise: { filter: 'cubic' } } }],
    ['textures', { ...full(), textures: { a: {}, b: {}, c: {}, d: {}, e: {} } }]
  ];
  for (const [field, input] of cases)
    assert.throws(
      () => describeShader2D(input),
      error =>
        error instanceof Shader2DInputError &&
        error.code === 'SHADER2D_INPUT_INVALID' &&
        error.field === field &&
        error.message.startsWith(`${field}: `),
      field
    );
  assert.equal(ran, 0);
});

test('parameters fill slots of four without crossing one', () => {
  const types = new Map([
    ['a', 'float'],
    ['b', 'vec3'],
    ['c', 'vec2'],
    ['d', 'vec4'],
    ['e', 'color'],
    ['f', 'vec2'],
    ['g', 'float']
  ]);
  const layout = layoutShaderParameters2D(types, new Set(types.keys()));
  const at = Object.fromEntries([...layout.places].map(([name, place]) => [name, place.offset]));
  assert.deepEqual(at, { d: 0, b: 4, a: 7, e: 8, g: 11, c: 12, f: 14 });
  assert.equal(layout.slots, 4);
  const part = layoutShaderParameters2D(types, new Set(['c', 'g']));
  assert.equal(part.slots, 1);
  assert.equal(part.places.get('d').offset, -1);
  assert.equal(layoutShaderParameters2D(types, new Set()).slots, 0);
});

test('values are written by name, and the neighbours stay', () => {
  const shader = describeShader2D(full());
  const layout = declaredShaderLayout2D(shader);
  const row = defaultShaderRow2D(shader, layout);
  const f = Math.fround;
  assert.deepEqual([...row], [1, f(128 / 255), 0, 0.25, 3, -4, 0, 0]);
  const table = new Float32Array(24).fill(7);
  const write = (name, value) =>
    writeShaderParameter2D(requireShaderParameter2D(shader, layout, name, value), value, table, 8);
  write('edge', 0x0000ff);
  write('push', { x: 1, y: 2 });
  write('progress', 5);
  assert.deepEqual([...table.slice(8, 16)], [0, 0, 1, 5, 1, 2, 7, 7]);
  assert.ok([...table.slice(0, 8), ...table.slice(16)].every(value => value === 7));
  for (const [name, value] of [
    ['missing', 1],
    ['progress', Number.POSITIVE_INFINITY],
    ['progress', '1'],
    ['push', [1]],
    ['push', { x: 1 }],
    ['edge', -1],
    ['edge', [1, 0, 0]]
  ])
    assert.throws(() => requireShaderParameter2D(shader, layout, name, value), {
      code: 'SHADER2D_PARAMETER_INVALID',
      field: name
    });
});

test('a parameter the shader does not read takes no room and may still be written', () => {
  const shader = describeShader2D({ ...full(), fragment: fragment.replace('color;', 'color * progress;') });
  const { layout, findings } = checkShader2D(shader);
  assert.deepEqual(findings, []);
  assert.equal(layout.slots, 1);
  const row = defaultShaderRow2D(shader, layout);
  writeShaderParameter2D(requireShaderParameter2D(shader, layout, 'edge', 0xffffff), 0xffffff, row, 0);
  assert.deepEqual([...row], [0.25, 0, 0, 0]);
});

test('matrices are written by columns, as Egret 5 holds them', () => {
  const types = new Map([
    ['small', 'mat2'],
    ['turn', 'mat3'],
    ['on', 'bool']
  ]);
  const { places, slots } = layoutShaderParameters2D(types, new Set(types.keys()));
  assert.equal(slots, 5);
  const row = new Float32Array(slots * 4);
  assert.ok(acceptsShaderValue2D('mat3', Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9)));
  assert.equal(acceptsShaderValue2D('mat3', { x: 1, y: 2 }), false);
  writeShaderParameter2D(places.get('small'), [1, 2, 3, 4], row, 0);
  writeShaderParameter2D(places.get('turn'), [1, 2, 3, 4, 5, 6, 7, 8, 9], row, 0);
  writeShaderParameter2D(places.get('on'), true, row, 0);
  const at = name => places.get(name).offset;
  assert.deepEqual([...row.slice(at('small'), at('small') + 4)], [1, 2, 3, 4]);
  assert.deepEqual([...row.slice(at('turn'), at('turn') + 11)], [1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9]);
  assert.equal(row[at('on')], 1);
});

test('writing many values makes no objects', () => {
  const shader = describeShader2D(full());
  const layout = declaredShaderLayout2D(shader);
  const table = new Float32Array(layout.slots * 4 * 1000);
  const value = [1, 2];
  const push = layout.places.get('push'),
    edge = layout.places.get('edge');
  const run = () => {
    for (let i = 0; i < 1000; i++) {
      if (!acceptsShaderValue2D('vec2', value) || !acceptsShaderValue2D('color', i)) throw new Error('refused');
      writeShaderParameter2D(push, value, table, i * 8);
      writeShaderParameter2D(edge, i, table, i * 8);
    }
  };
  for (let i = 0; i < 200; i++) run();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 100; i++) run();
  // 200 000 writes: one object each would be several megabytes; the reading itself costs a few kilobytes.
  assert.ok(process.memoryUsage().heapUsed - before < 1_000_000);
});
