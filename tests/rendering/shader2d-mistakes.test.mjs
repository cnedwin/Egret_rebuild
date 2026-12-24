// SPDX-License-Identifier: Apache-2.0
// CPU UNIT cases of the 2D shader language, written while looking for faults in it: the slips of people who are new
// to shaders and what they are told, names and texts that try to break the reader, and the places where the three
// printed languages read the same words in different ways. `§` marks the place a finding must point at.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lintWgsl } from '../../tools/shader-variants/wgsl-lint.mjs';
import { randomShader2D } from '../fixtures/shader2d-random.mjs';
import { filterStyles2D, shaderStyles2D } from '../fixtures/shader2d-styles.mjs';
import { wgslTemplate } from '../fixtures/shader2d-templates.mjs';

const dist = new URL('../../packages/engine/dist/rendering/shader2d/', import.meta.url);
const load = name => import(new URL(name, dist));
const { describeShader2D } = await load('shaderDescription2D.js');
const { checkShader2D, checkLegacyShader2D } = await load('shaderCompiler2D.js');
const { printShaderGlsl2D } = await load('shaderGlsl2D.js');
const { printShaderWgsl2D } = await load('shaderWgsl2D.js');
const { printShaderMsl2D } = await load('shaderMsl2D.js');
const { describeShaderDiagnostic2D } = await load('shaderDiagnosticText2D.js');

const inside = body => `vec4 customFragment(vec4 color, vec2 uv) {\n${body}\n}`;
const check = (fragment, more = {}) => checkShader2D(describeShader2D({ name: 'case', fragment, ...more }));
const errors = checked => checked.findings.filter(one => one.severity === 'error');
/** The three printed texts of a source that must be accepted without a word. */
function print(source, more) {
  const checked = check(source, more);
  assert.deepEqual(checked.findings, [], source);
  const { fragment, layout } = checked;
  return {
    glsl: printShaderGlsl2D(fragment, layout).text,
    wgsl: printShaderWgsl2D(fragment, layout).text,
    msl: printShaderMsl2D(fragment, layout).text
  };
}
const depth = (text, count) => `${'('.repeat(count)}${text}${')'.repeat(count)}`;

const slips = [
  // The end of the line is where the ; is missing, not the start of the next one.
  ['UNEXPECTED', inside('float a = §1.0\nfloat b = 2.0;\nreturn color;'), /末尾加上英文分号/],
  ['UNEXPECTED', inside('return §color'), /末尾加上英文分号/],
  ['CHARACTER', inside('float a = 1.0§；\nreturn color;'), /半角/],
  ['CHARACTER', inside('return color * §😀;'), /半角/],
  ['NUMBER', inside('int a = §09;\nreturn color;'), /^$/],
  ['ASSIGN_IN_EXPRESSION', inside('if (uv.x §= 1.0) return color;\nreturn color;'), /==/],
  ['OPERATOR', inside('if (uv.x > 0.5 §& uv.y > 0.5) return color;\nreturn color;'), /&&/],
  ['OPERATOR', inside('if (0.0 < uv.x §< 1.0) return color;\nreturn color;'), /a < b && b < c/],
  ['UNKNOWN_NAME', inside('§Vec3 a = vec3(1.0);\nreturn color;'), /改用 vec3/],
  ['UNKNOWN_NAME', inside('§float3 a = vec3(1.0);\nreturn color;'), /改用 vec3/],
  ['UNKNOWN_NAME', inside('§half a = 1.0;\nreturn color;'), /改用 float/],
  ['UNKNOWN_FUNCTION', inside('return §lerp(color, color, 0.5);'), /改用 mix/],
  ['UNKNOWN_FUNCTION', inside('return color * §saturate(uv.x);'), /clamp\(x, 0\.0, 1\.0\)/],
  ['UNEXPECTED', inside('§retrun color;'), /检查拼写/],
  ['UNEXPECTED', inside('§var a = 1.0;\nreturn color;'), /检查拼写/],
  ['TYPE_MISMATCH', inside('vec3 §a = 0.5;\nreturn color;'), /vec3\(值\)/],
  ['TYPE_MISMATCH', inside('float §a = uv;\nreturn color;'), /\.x/],
  ['TYPE_MISMATCH', inside('vec4 §a = color.rgb;\nreturn color;'), /vec4\(rgb, 1\.0\)/],
  ['SAMPLER_USE', inside('return §source;'), /^$/],
  ['UNEXPECTED', `float f(§void x) { return 1.0; }\n${inside('return color;')}`, /^$/],
  ['PREPROCESSOR', `#§ifdef GL_ES\n${inside('return color;')}`, /#endif/],
  ['NOT_FINITE', inside('return vec4(§normalize(vec3(0.0)), 1.0);'), /./],
  ['NOT_FINITE', inside('return vec4(§acosh(0.5));'), /./],
  ['NOT_FINITE', inside('return vec4(§intBitsToFloat(0x7f800000));'), /./]
];
test('a slip is named where it was made, with what to write instead', () => {
  for (const [code, marked, fix] of slips) {
    const before = marked.slice(0, marked.indexOf('§')).split('\n');
    const [first] = check(marked.replace('§', '')).findings;
    assert.deepEqual(
      [first?.code, first?.line, first?.column],
      [code, before.length, before.at(-1).length + 1],
      marked
    );
    for (const language of ['en', 'zh']) {
      const text = describeShaderDiagnostic2D(first, language);
      assert.doesNotMatch(text.message + text.fix, /\{\d\}|undefined|native code/, marked);
      if (language === 'zh') assert.match(text.fix, fix, marked);
    }
  }
});

test('words every JavaScript object knows are plain names', () => {
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
    print(inside(`float ${name} = uv.x;\nreturn vec4(${name});`));
    for (const [code, source] of [
      ['UNKNOWN_FUNCTION', inside(`return vec4(${name}(1.0));`)],
      ['UNKNOWN_NAME', inside(`return vec4(${name});`)],
      ['SWIZZLE', inside(`return vec4(uv.${name});`)]
    ]) {
      const [first] = check(source).findings;
      assert.equal(first.code, code, source);
      assert.ok(describeShaderDiagnostic2D(first, 'zh').message.includes(`“${name}”`));
    }
  }
});

test('texts made to exhaust the reader end in a finding', () => {
  // Each function is within the limit of brackets; read inside one another they would not fit the stack.
  const calls = Array.from(
    { length: 120 },
    (_, i) => `float f${i}(float x) { return ${depth(i === 119 ? 'x' : `f${i + 1}(x)`, 40)}; }`
  );
  let sum = 'x';
  for (let i = 0; i < 44; i++) sum = `(${sum}${'+x'.repeat(95)})`;
  const hostile = {
    calls: `${calls.join('\n')}\n${inside('return vec4(f0(uv.x));')}`.replace('{ return', '{return'),
    sum: inside(`float x = uv.x;\nreturn vec4(${sum});`),
    'brackets of #if': `#if ${depth('1', 7000)}\n#endif\n${inside('return color;')}`,
    'signs of #if': `#if ${'!'.repeat(9000)}1\n#endif\n${inside('return color;')}`,
    'macro calls': `#define F(x) x\n${inside(`return vec4(${'F('.repeat(9000)}1.0${')'.repeat(9000)});`)}`,
    'copied arguments': `#define F(x) ${'x '.repeat(6000)}\n${inside(`return vec4(F(${'1 '.repeat(8000)}));`)}`,
    'macros of macros': `${Array.from({ length: 1500 }, (_, i) => `#define a${i + 1} a${i}`).join('\n')}\n${inside('return vec4(a1500);')}`
  };
  // Prototypes let the first function call the ones after it.
  hostile.calls = `${calls.map((_, i) => `float f${i}(float x);`).join('\n')}\n${hostile.calls}`;
  for (const [name, source] of Object.entries(hostile)) {
    const started = performance.now();
    assert.ok(source.length < 32768, `${name}: ${source.length}`);
    assert.equal(errors(check(source))[0]?.code, 'TOO_COMPLEX', name);
    assert.ok(performance.now() - started < 1000, `${name} took too long`);
  }
  // What people write stays far below: ninety terms, and functions that call one another forty deep.
  print(inside(`return vec4(uv.x${' + uv.x'.repeat(90)});`));
  print(
    `float f0(float x) { return x; }\n${Array.from({ length: 40 }, (_, i) => `float f${i + 1}(float x) { if (x > 0.5) { return f${i}(x) + 1.0; } return x; }`).join('\n')}\n${inside('return vec4(f40(uv.x));')}`
  );
});

test('a row of warnings does not hide an error', () => {
  const rows = Array.from({ length: 40 }, () => 'color.r += fwidth(uv.x);').join('\n');
  const checked = check(inside(`if (uv.x > 0.5) {\n${rows}\n}\ncolor = 1.0;\nreturn color;`));
  assert.equal(checked.fragment, undefined);
  assert.deepEqual(
    errors(checked).map(one => one.code),
    ['TYPE_MISMATCH']
  );
});

test('a macro may end with the name of another one', () => {
  const macros = '#define TWICE(x) (x * 2.0)\n#define ALSO TWICE\n#define APPLY(f, x) f(x)\n';
  const { glsl } = print(`${macros}${inside('return vec4(ALSO(uv.x), APPLY(TWICE, uv.y), APPLY(sin, uv.x), 1.0);')}`);
  assert.match(glsl, /vec4\(x2_uv\.x \* 2\.0, x2_uv\.y \* 2\.0, sin\(x2_uv\.x\), 1\.0\)/);
});

test('inputs of the engine may be declared as in other tools', () => {
  print(
    `uniform float time;\nuniform vec2 pixelSize;\nuniform sampler2D source;\n${inside('return texture(source, uv + pixelSize * time);')}`
  );
  assert.equal(check(`uniform vec2 time;\n${inside('return color;')}`).findings[0].code, 'DECLARE_PARAMETER');
});

test('an array may take its length from its value', () => {
  const { wgsl } = print(
    `const float weights[] = float[](0.25, 0.5, 0.25);\n${inside('vec2[] places = vec2[](uv, uv.yx);\nint i = int(uv.x * 3.0);\nreturn vec4(places[1], weights[i], float(weights.length()));')}`
  );
  assert.match(wgsl, /array<f32, 3>[^]*array<vec2f, 2>[^]*3\.0f\)/);
  assert.equal(check(inside('float a[];\nreturn color;')).findings[0].code, 'UNEXPECTED');
  assert.equal(check(inside('float a[] = 1.0;\nreturn color;')).findings[0].code, 'TYPE_MISMATCH');
});

test('a loop with a second condition counts by its first', () => {
  const nested =
    'float s = 0.0;\nfor (int i = 0; i < 40 && s < uv.x; i++)\n  for (int j = 0; s < 9.0 && j < 30; j++) s += 0.1;\nreturn vec4(s);';
  assert.doesNotMatch(print(inside(nested)).glsl, /rounds/);
  // Nothing known ends this one, so it keeps its second end.
  assert.match(
    print(inside('float s = 0.0;\nfor (int i = 0; s < uv.x; i++) s += 0.1;\nreturn vec4(s);')).glsl,
    /rounds/
  );
});

test('built-in arithmetic does not use functions an author defines under the same names', () => {
  const own =
    'float floor(float x) { return 0.0; }\nfloat clamp(float x, float a, float b) { return smoothstep(a, b, x); }\n';
  const { glsl } = print(`${own}${inside('return vec4(mod(uv.x, uv.y), clamp(uv.x, uv.y, 1.0), floor(uv.x), 1.0);')}`);
  assert.match(glsl, /- x\d+_y \* floor\(/);
  assert.match(glsl, /= clamp\(/);
});

test('WGSL gets the brackets, types and copies it needs', () => {
  const text = source => print(inside(source)).wgsl;
  // `select(a, b < c, d > e)` would be a list of types.
  assert.match(
    text('bool near = color.r > 0.5 ? uv.x < uv.y : false;\nreturn vec4(float(near));'),
    /select\(false, \(x2_uv\.x < x2_uv\.y\), \(x1_color\.x > 0\.5f\)\)/
  );
  assert.match(
    text('bool a = uv.x > 0.1, b = uv.y > 0.2;\nreturn vec4(float(a ^^ b ^^ uv.x > 0.7));'),
    /\(x3_a != x4_b\) != \(x2_uv\.x > 0\.7f\)/
  );
  assert.match(text('uint a = uint(uv.x * 9.0);\nreturn vec4(float(-a & 7u));'), /0u - x3_a/);
  // The element is the one `i` named before the call changed it.
  const swap = 'void take(inout int i, out float x) { i++; x = 1.0; }\n';
  for (const [language, kept] of [
    ['wgsl', /x3_a\[(x0_\d+)\] = [^]*x3_a\[\1\]|(x0_\d+): i32 = clamp\(x4_i, 0i, 2i\);[^]*x3_a\[\2\] = /],
    ['msl', /int (x0_\d+) = clamp\(x4_i, 0, 2\);[^]*x3_a\[\1\] = /]
  ])
    assert.match(
      print(`${swap}${inside('float a[3];\nint i = 0;\ntake(i, a[i]);\nreturn vec4(a[0]);')}`)[language],
      kept
    );
});

test('inputs that would be lost or would end a comment are refused', () => {
  const fragment = inside('return color;');
  for (const [more, field] of [
    [{ uniforms: new Map([['speed', { type: 'float', value: 1 }]]) }, 'uniforms'],
    [{ textures: new Set(['noise']) }, 'textures'],
    [{ name: 'a\u2028b' }, 'name'],
    [{ name: 'a\u0085b' }, 'name']
  ])
    assert.throws(
      () => describeShader2D({ name: 'case', fragment, ...more }),
      error => error.code === 'SHADER2D_INPUT_INVALID' && error.field === field
    );
  // An object without a prototype is as plain as one with it.
  const uniforms = Object.assign(Object.create(null), { speed: { type: 'float', value: 1 } });
  assert.equal(describeShader2D({ name: '溶解', fragment, uniforms }).uniforms.size, 1);
});

test('a varying nobody reads may stand without a value, as in GL', () => {
  const filter = body =>
    `precision highp float;\nvarying vec2 vTextureCoord;\nvarying vec2 vLeft;\nuniform sampler2D uSampler;\nvoid main() { gl_FragColor = ${body}; }`;
  const read = body => checkLegacyShader2D({ fragment: filter(body), drawing: 'direct' });
  assert.deepEqual(read('texture2D(uSampler, vTextureCoord)').findings, []);
  const [first] = read('texture2D(uSampler, vLeft)').findings;
  assert.deepEqual([first.code, first.line, first.column], ['LEGACY_VARYING', 3, 14]);
});

test('sources in many styles and random programs are accepted, and their WGSL has no known mistake', () => {
  const all = [...shaderStyles2D, ...Array.from({ length: 200 }, (_, i) => randomShader2D(1000 + i))];
  const modules = all.map(({ name, fragment, uniforms = {}, textures = {} }) => [
    name,
    check(fragment, { uniforms, textures })
  ]);
  for (const filter of filterStyles2D)
    for (const drawing of ['direct', 'offscreen'])
      modules.push([`${filter.name} ${drawing}`, checkLegacyShader2D({ ...filter, drawing })]);
  for (const [name, checked] of modules) {
    assert.deepEqual(errors(checked), [], name);
    const { fragment, layout } = checked;
    printShaderGlsl2D(fragment, layout);
    printShaderMsl2D(fragment, layout);
    assert.deepEqual(lintWgsl(wgslTemplate(printShaderWgsl2D(fragment, layout))), [], name);
  }
});
