// SPDX-License-Identifier: Apache-2.0
// CPU UNIT cases of the 2D shader language: what is accepted, what is refused and where, and the text of the three
// printed languages. They run no driver; tests/fixtures/shader2d-browser.mjs does. Findings are checked at the place
// a source marks with the character `§`, which is taken out before the source is read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lintWgsl } from '../../tools/shader-variants/wgsl-lint.mjs';
import { shaderCorpus2D } from '../fixtures/shader2d-corpus.mjs';
import { shaderEffects2D } from '../fixtures/shader2d-effects.mjs';
import { shaderFilters2D } from '../fixtures/shader2d-filters.mjs';
import { wgslTemplate } from '../fixtures/shader2d-templates.mjs';

const dist = new URL('../../packages/engine/dist/rendering/shader2d/', import.meta.url);
const load = name => import(new URL(name, dist));
const { describeShader2D } = await load('shaderDescription2D.js');
const { checkShader2D, checkLegacyShader2D } = await load('shaderCompiler2D.js');
const { printShaderGlsl2D } = await load('shaderGlsl2D.js');
const { printShaderWgsl2D } = await load('shaderWgsl2D.js');
const { printShaderMsl2D } = await load('shaderMsl2D.js');
const { shaderSourceLine2D } = await load('shaderPrinter2D.js');
const { describeShaderDiagnostic2D } = await load('shaderDiagnosticText2D.js');
const { SHADER_LIMITS_2D } = await load('shaderDiagnostics2D.js');

const input = {
  name: 'case',
  uniforms: { progress: { type: 'float', value: 0 }, edge: { type: 'color', value: 0xff8800 } },
  textures: { noise: { wrap: 'repeat' } }
};
const inside = body => `vec4 customFragment(vec4 color, vec2 uv) {\n${body}\n}`;
const check = (fragment, more = {}) => checkShader2D(describeShader2D({ ...input, fragment, ...more }));
/** The three texts of the only stage, without the author's function heads and the closing bracket. */
function print(source, more) {
  const checked = check(source, more);
  assert.deepEqual(checked.findings, []);
  const module = checked.fragment ?? checked.vertex;
  return Object.fromEntries(
    [
      ['glsl', printShaderGlsl2D],
      ['wgsl', printShaderWgsl2D],
      ['msl', printShaderMsl2D]
    ].map(([name, printer]) => [name, printer(module, checked.layout)])
  );
}
/** The printed lines of the entry function's body, joined. */
function body(printed) {
  const lines = printed.text.trimEnd().split('\n');
  const start = lines.findIndex(line => line.includes('s2d_fragment(') && line.endsWith('{'));
  return lines
    .slice(start + 1, -1)
    .map(line => line.trim())
    .join(' ');
}

const refused = [
  // Text and macros
  ['CHARACTER', '// @ in a comment is fine\n§@'],
  ['CHARACTER', inside('  return color * §"a";')],
  ['NUMBER', inside('float x = §1.5q; return color;')],
  ['NUMBER', inside('float x = §1f; return color;')],
  ['NUMBER', inside('int x = §4294967296; return color;')],
  ['PREPROCESSOR', `#§if 1\n${inside('return color;')}`],
  ['PREPROCESSOR', `#§endif\n${inside('return color;')}`],
  ['PREPROCESSOR', `#§if 1 / 0\n#endif\n${inside('return color;')}`],
  ['PREPROCESSOR', `#§error no\n${inside('return color;')}`],
  ['PREPROCESSOR', `#if 1\n#else\n#§elif 1\n#endif\n${inside('return color;')}`],
  ['PREPROCESSOR', `#§define 3 4\n${inside('return color;')}`],
  ['MACRO', `#define F(a, b) (a + b)\n${inside('return color * §F(1.0);')}`],
  ['UNSUPPORTED', `#define F(a) a §## b\n${inside('return color;')}`],
  ['UNSUPPORTED', `#extension §GL_EXT_frag_depth : enable\n${inside('return color;')}`],
  [
    'TOO_COMPLEX',
    `#define A x x x x x x x x x x\n#define B A A A A A A A A A A\n#define C B B B B B B B B B B\n#define D C C C C C C C C C C\n${inside('return D §D D D D D D D;')}`
  ],
  ['SOURCE_TOO_LONG', `§${' '.repeat(SHADER_LIMITS_2D.source)}x`],
  // Grammar
  ['UNEXPECTED', 'vec4 customFragment(vec4 color, vec2 uv) {\n  return color * §}'],
  ['UNEXPECTED', inside('return color * §;')],
  ['UNEXPECTED', inside('float §while = 1.0; return color;')],
  ['UNEXPECTED', inside('§break; return color;')],
  ['UNEXPECTED', inside('vec4 c = §{ 1.0 }; return color;')],
  ['UNEXPECTED', `${inside('return color;')}\n§}`],
  ['UNEXPECTED', 'vec4 customFragment(vec4 color, vec2 uv) { return color; §'],
  ['UNSUPPORTED', `§struct A { float x; };\n${inside('return color;')}`],
  ['UNSUPPORTED', `§in vec2 place;\n${inside('return color;')}`],
  ['UNSUPPORTED', `§layout(location = 0) out vec4 result;\n${inside('return color;')}`],
  ['UNSUPPORTED', inside('§switch (1) { case 1: break; }\nreturn color;')],
  ['UNSUPPORTED', inside('§do { } while (false);\nreturn color;')],
  ['UNSUPPORTED', inside('§mat2x3 m;\nreturn color;')],
  ['UNSUPPORTED', inside('float a[2]§[2];\nreturn color;')],
  ['UNSUPPORTED', inside('§gl_FragColor = color;\nreturn color;')],
  ['UNSUPPORTED', inside('§gl_FragDepth = 1.0;\nreturn color;')],
  ['UNSUPPORTED', inside('return §texture2D(source, uv);')],
  ['UNSUPPORTED', inside('return §textureLod(source, uv, 0.0);')],
  ['UNSUPPORTED', inside('return §texelFetch(source, ivec2(uv), 0);')],
  ['UNSUPPORTED', inside('return vec4(§textureSize(source, 0), 0, 0);')],
  ['UNSUPPORTED', inside('return §isnan(uv.x) ? color : color;')],
  ['UNSUPPORTED', inside('return §inverse(mat4(uv.x)) * color;')],
  // Names
  ['UNKNOWN_NAME', inside('return color * §strength;')],
  ['UNKNOWN_NAME', inside('return vec4(§iTime);')],
  ['UNKNOWN_NAME', `float f() { return §uv.x; }\n${inside('return color * f();')}`],
  ['UNKNOWN_NAME', inside('{ float x = 1.0; }\nreturn color * §x;')],
  ['UNKNOWN_FUNCTION', inside('return §blur(uv);')],
  ['REDEFINED', inside('float x = 1.0;\nfloat §x = 2.0;\nreturn color;')],
  ['REDEFINED', `float f(float x) { return x; }\nfloat §f(float y) { return y; }\n${inside('return color;')}`],
  ['REDEFINED', `const float §time = 1.0;\n${inside('return color;')}`],
  ['DECLARE_PARAMETER', `uniform float §speed;\n${inside('return color;')}`],
  ['DECLARE_PARAMETER', `uniform vec2 §progress;\n${inside('return color;')}`],
  // Types
  ['TYPE_MISMATCH', inside('if (§uv.x) return color;\nreturn color;')],
  ['TYPE_MISMATCH', inside('return §uv;')],
  ['TYPE_MISMATCH', inside('vec3 §c = color; return color;')],
  ['TYPE_MISMATCH', inside('return uv.x > 0.0 ? color §: uv;')],
  ['TYPE_MISMATCH', inside('return color * float(uv.x §&& true);')],
  ['TYPE_MISMATCH', inside('return §texture(source, 1.0);')],
  ['INT_FOR_FLOAT', inside('float §x = 1; return color;')],
  ['INT_FOR_FLOAT', inside('return color §* 2;')],
  ['INT_FOR_FLOAT', inside('return §max(color, 0);')],
  ['INT_FOR_FLOAT', `float f(float x) { return x; }\n${inside('return color * §f(1);')}`],
  ['OPERATOR', inside('return color §+ uv;')],
  ['OPERATOR', inside('return color * (uv.x §% 2.0);')],
  ['OPERATOR', inside('return uv §< uv ? color : color;')],
  ['OPERATOR', inside('return color * (mat4(1.0) §+ 1.0);')],
  ['OPERATOR', inside('return color * uv.x§[0];')],
  ['ARGUMENTS', inside('return §pow(color, 2.0);')],
  ['ARGUMENTS', inside('return §clamp(color, 1.0, 0.0);')],
  ['ARGUMENTS', `float f(float x) { return x; }\n${inside('return color * §f(uv);')}`],
  ['CONSTRUCTOR', inside('return §vec4(uv, 1.0);')],
  ['CONSTRUCTOR', inside('return §vec4(uv, uv, uv);')],
  ['CONSTRUCTOR', inside('float a[2] = §float[2](1.0);\nreturn color;')],
  ['SWIZZLE', inside('return vec4(uv.§xyz, 1.0);')],
  ['SWIZZLE', inside('return color.§xgba;')],
  ['INDEX', inside('float a[3];\nreturn vec4(a§[3]);')],
  ['INDEX', inside('float a[3];\nfor (int i = 0; i < 4; i++) a§[i] = 1.0;\nreturn color;')],
  ['INDEX', inside('return color * float(int(uv.x) §<< 40);')],
  ['ARRAY_LENGTH', inside('float a§[0]; return color;')],
  ['ARRAY_LENGTH', inside('float a§[257]; return color;')],
  ['NOT_CONSTANT', inside('int n = int(uv.x);\nfloat a[§n];\nreturn color;')],
  ['NOT_FINITE', inside('return color * (1.0 §/ 0.0);')],
  ['NOT_FINITE', inside('return color * float(int(uv.x) §/ 0);')],
  ['SAMPLER_USE', inside('return §sin(source);')],
  ['SAMPLER_USE', inside('return §texture(uv, uv);')],
  // Writing
  ['NOT_ASSIGNABLE', inside('progress §= 1.0;\nreturn color;')],
  ['NOT_ASSIGNABLE', inside('const float a[2] = float[2](1.0, 2.0);\na[0] §= 1.0;\nreturn color;')],
  ['NOT_ASSIGNABLE', inside('color.xx §= uv;\nreturn color;')],
  ['NOT_ASSIGNABLE', `void f(out float x) { x = 1.0; }\n${inside('§f(1.0);\nreturn color;')}`],
  ['ASSIGN_IN_EXPRESSION', inside('float x = (uv.x §= 1.0);\nreturn color;')],
  ['ASSIGN_IN_EXPRESSION', inside('return color * uv.x§++;')],
  ['CALL_POSITION', `float s;\nfloat f() { s += 1.0; return s; }\n${inside('return color §* f();')}`],
  ['CALL_POSITION', `float f() { discard; }\n${inside('return §vec4(f());')}`],
  // Functions and loops
  ['MISSING_RETURN', `float §f(float x) { if (x > 0.0) return x; }\n${inside('return color * f(uv.x);')}`],
  [
    'RECURSION',
    `float f(float x);\nfloat g(float x) { return §f(x); }\nfloat f(float x) { return g(x); }\n${inside('return color * f(uv.x);')}`
  ],
  ['LOOP_FOREVER', inside('§while (true) { }\nreturn color;')],
  ['LOOP_FOREVER', inside('§for (;;) { for (int i = 0; i < 2; i++) { break; } }\nreturn color;')],
  ['LOOP_LIMIT', inside('§for (int i = 0; i < 257; i++) { }\nreturn color;')],
  ['LOOP_LIMIT', inside('§for (int i = 0; i < 9; i--) { }\nreturn color;')],
  [
    'LOOP_TOTAL',
    inside('for (int i = 0; i < 100; i++)\n  §for (int j = 0; j < 100; j++) color.r += 0.1;\nreturn color;')
  ],
  [
    'LOOP_TOTAL',
    `float f() { float x = 0.0; for (int i = 0; i < 200; i++) x += 1.0; return x; }\n${inside('for (int i = 0; i < 30; i++) color.r += §f();\nreturn color;')}`
  ],
  ['LOOP_VARIABLE', inside('for (int i = 0; i < 9; i++) { i §+= 2; }\nreturn color;')],
  ['ENTRY', '§float helper(float x) { return x; }'],
  ['ENTRY', 'void §main() { }'],
  ['ENTRY', 'vec4 §customFragment(vec4 color) { return color; }']
];

test('every refusal has its code and its place in the source', () => {
  for (const [code, marked] of refused) {
    const at = marked.indexOf('§');
    const before = marked.slice(0, at).split('\n');
    const { findings, fragment } = check(marked.replace('§', ''));
    const label = `${code}: ${marked.slice(0, 160)}`;
    assert.equal(fragment, undefined, label);
    const [first] = findings;
    assert.deepEqual(
      [first.code, first.line, first.column, first.severity, first.stage],
      [code, before.length, before.at(-1).length + 1, 'error', 'fragment'],
      label
    );
  }
});

test('every code has a message and all words in both languages', () => {
  const seen = new Map();
  const keep = findings => findings.forEach(one => seen.set(`${one.code} ${one.hint}`, one));
  for (const [, marked] of refused) keep(check(marked.replace('§', '')).findings);
  const vertex = source => keep(checkShader2D(describeShader2D({ ...input, vertex: source })).findings);
  vertex('vec2 customVertex(vec2 position, vec2 uv) { return position + screenUv; }');
  vertex('vec2 customVertex(vec2 position, vec2 uv) { return position + fwidth(uv); }');
  vertex('vec2 customVertex(vec2 position, vec2 uv) { return position + texture(noise, uv).xy; }');
  vertex('vec2 customVertex(vec2 position, vec2 uv) { discard; }');
  keep(check(inside('if (uv.x > 0.5) color.r = fwidth(uv.x);\nreturn color;')).findings);
  keep(check(inside('for (int i = 0; i < 65; i++) color += texture(source, uv);\nreturn color;')).findings);
  const legacy = (fragment, vertex) => keep(checkLegacyShader2D({ fragment, vertex, drawing: 'direct' }).findings);
  const plain =
    'precision lowp float;\nvarying vec2 vTextureCoord;\nvoid main() { gl_FragColor = vec4(vTextureCoord, 0.0, 1.0); }';
  legacy(plain);
  legacy(plain.replaceAll('vTextureCoord', 'vPlace'));
  legacy(`uniform sampler2D uMask;\n${plain.replace('vec4(', 'texture2D(uMask, vTextureCoord) + vec4(')}`);
  legacy(`uniform float weights[4];\n${plain.replace('vec4(', 'weights[0] + vec4(')}`);
  legacy(plain, 'void main() { gl_Position = vec4(0.0); }');
  const declared = /ShaderDiagnosticCode2D = ([^;]+);/.exec(
    readFileSync(new URL('shaderDiagnostics2D.d.ts', dist), 'utf8')
  )[1];
  const codes = new Set([...declared.matchAll(/'(\w+)'/g)].map(match => match[1]));
  assert.deepEqual([...new Set([...seen.values()].map(one => one.code))].sort(), [...codes].sort());
  for (const one of seen.values()) {
    const en = describeShaderDiagnostic2D(one, 'en'),
      zh = describeShaderDiagnostic2D(one, 'zh');
    for (const text of [en, zh]) {
      assert.ok(text.message.length > 5, one.code);
      assert.doesNotMatch(text.message + text.fix, /\{\d\}|undefined/, one.code);
    }
    assert.equal(en.fix === '', zh.fix === '', one.code);
    assert.match(zh.message, /[\u4e00-\u9fff]/, one.code);
    assert.doesNotMatch(en.message + en.fix, /[\u4e00-\u9fff]/, one.code);
  }
});

test('one source reports several mistakes once each, and a wrong value does not hide its name', () => {
  const { findings } = check(
    `float f(sampler2D t) { return missing; }\n${inside('float x = 1;\nfloat y = x + nothing;\ny = f(source) + f(noise);\nreturn color + x;')}`
  );
  assert.deepEqual(
    findings.map(one => [one.code, one.line]),
    [
      ['INT_FOR_FLOAT', 3],
      ['UNKNOWN_NAME', 4],
      ['UNKNOWN_NAME', 1]
    ]
  );
  const many = check(inside(Array.from({ length: 60 }, (_, i) => `float a${i} = b${i};`).join('\n')));
  assert.equal(many.findings.length, SHADER_LIMITS_2D.diagnostics);
});

test('a mistake in a function nobody calls is reported, and such a function is not printed', () => {
  assert.equal(check(`float f() { return 1; }\n${inside('return color;')}`).findings[0].code, 'INT_FOR_FLOAT');
  const { glsl } = print(`float unused(float x) { return x + time; }\n${inside('return color;')}`);
  assert.equal(glsl.text, 'vec4 s2d_fragment(vec4 x1_color, vec2 x2_uv) {\n  return x1_color;\n}\n');
  assert.deepEqual(glsl.bridge, []);
});

test('hostile nesting and length end in a finding, not in a crash', () => {
  const deep = [
    inside(`return ${'('.repeat(5000)}color${')'.repeat(5000)};`),
    inside(`return color * -${'!'.repeat(5000)}true;`),
    inside(`${'{'.repeat(5000)}${'}'.repeat(5000)} return color;`),
    inside(`${'if (true) '.repeat(3000)}return color;`),
    inside(`return color${' + color'.repeat(3000)};`),
    inside(`return ${'uv.x > 0.0 ? color : '.repeat(1000)}color;`)
  ];
  for (const source of deep) assert.equal(check(source).findings[0].code, 'TOO_COMPLEX');
  const copies = `${Array.from({ length: 129 }, (_, i) => `float f${i}() { return 1.0; }`).join('\n')}\n${inside('return color;')}`;
  assert.equal(check(copies).findings[0].code, 'TOO_COMPLEX');
});

/** `[source of a body, GLSL, WGSL, Metal]`; one text stands for all three languages when they agree. */
const printed = [
  // Constants are folded to the same digits everywhere.
  [
    'return color * (0.1 + 0.2) * float(3 / 2);',
    'return x1_color * 0.3 * 1.0;',
    'return x1_color * 0.3f * 1.0f;',
    'return x1_color * 0.3f * 1.0f;'
  ],
  [
    'return vec4(1.0, 2.0, 1e10, -.5);',
    'return vec4(1.0, 2.0, 10000000000.0, -0.5);',
    'return vec4f(1.0f, 2.0f, 10000000000.0f, -0.5f);',
    'return float4(1.0f, 2.0f, 10000000000.0f, -0.5f);'
  ],
  // Operators keep their order with as few brackets as three grammars allow.
  [
    'return color - (color - color) * uv.x / 2.0;',
    'return x1_color - (x1_color - x1_color) * x2_uv.x / 2.0;',
    'return x1_color - (x1_color - x1_color) * x2_uv.x / 2.0f;',
    'return x1_color - (x1_color - x1_color) * x2_uv.x / 2.0f;'
  ],
  ['return color / (uv.x * uv.y);', 'return x1_color / (x2_uv.x * x2_uv.y);'],
  // Parameters are read from their slots.
  [
    'return vec4(edge, progress);',
    'return vec4(s2d_param(0).xyz, s2d_param(0).w);',
    'return vec4f(s2d_param(0).xyz, s2d_param(0).w);',
    'return float4(s2d_param(0).xyz, s2d_param(0).w);'
  ],
  // A number beside a vector is widened, which WGSL does not do by itself.
  [
    'return clamp(color, 0.0, uv.x);',
    'return clamp(x1_color, vec4(0.0), vec4(x2_uv.x));',
    'return clamp(x1_color, vec4f(0.0f), vec4f(x2_uv.x));',
    'return clamp(x1_color, float4(0.0f), float4(x2_uv.x));'
  ],
  // Names and directions of single functions.
  [
    'return vec4(atan(uv.y, uv.x), inversesqrt(uv.x), round(uv.x), radians(uv.x));',
    'return vec4(atan(x2_uv.y, x2_uv.x), inversesqrt(x2_uv.x), roundEven(x2_uv.x), radians(x2_uv.x));',
    'return vec4f(atan2(x2_uv.y, x2_uv.x), inverseSqrt(x2_uv.x), round(x2_uv.x), radians(x2_uv.x));',
    'return float4(atan2(x2_uv.y, x2_uv.x), rsqrt(x2_uv.x), rint(x2_uv.x), (0.017453292519943295f * (x2_uv.x)));'
  ],
  [
    'return vec4(dFdx(uv), dFdy(uv));',
    'return vec4(dFdx(x2_uv), (-dFdy(x2_uv)));',
    'return vec4f(dpdx(x2_uv), dpdy(x2_uv));',
    'return float4(dfdx(x2_uv), dfdy(x2_uv));'
  ],
  // Comparing vectors.
  [
    'return uv == uv.yx ^^ all(lessThan(uv, uv)) ? color : -color;',
    'return ((x2_uv == x2_uv.yx) ^^ all(lessThan(x2_uv, x2_uv))) ? x1_color : (-x1_color);',
    'return select(-x1_color, x1_color, (all(x2_uv == x2_uv.yx)) != all((x2_uv < x2_uv)));',
    'return ((all(x2_uv == x2_uv.yx)) != all((x2_uv < x2_uv))) ? x1_color : (-x1_color);'
  ],
  // Several components at once, and compound assignment.
  [
    'color.zx *= uv;\nreturn color;',
    'x1_color.zx = x1_color.zx * x2_uv; return x1_color;',
    'var x1_color: vec4f = x1_color_; let x0_1 = x1_color.zx * x2_uv; x1_color.z = x0_1.x; x1_color.x = x0_1.y; return x1_color;',
    'x1_color.zx = x1_color.zx * x2_uv; return x1_color;'
  ],
  [
    'uv.x = uv.y = 1.0;\nreturn vec4(uv, uv);',
    'x2_uv.y = 1.0; x2_uv.x = x2_uv.y; return vec4(x2_uv, x2_uv);',
    'var x2_uv: vec2f = x2_uv_; x2_uv.y = 1.0f; x2_uv.x = x2_uv.y; return vec4f(x2_uv, x2_uv);',
    'x2_uv.y = 1.0f; x2_uv.x = x2_uv.y; return float4(x2_uv, x2_uv);'
  ],
  // Only the chosen side of ?: reads a picture.
  [
    'return uv.x > 0.5 ? texture(noise, uv) : color;',
    'return (x2_uv.x > 0.5) ? s2d_texture0(x2_uv) : x1_color;',
    'var x0_1: vec4f; if (x2_uv.x > 0.5f) { x0_1 = s2d_texture0(x2_uv); } else { x0_1 = x1_color; } return x0_1;',
    'return (x2_uv.x > 0.5f) ? s2d_texture0(x2_uv) : x1_color;'
  ],
  // A local without a value is zero, a variable index stays inside.
  [
    'float a[2];\nreturn vec4(a[int(uv.x)]);',
    'float[2] x3_a = float[2](0.0, 0.0); return vec4(x3_a[clamp(int(x2_uv.x), 0, 1)]);',
    'var x3_a: array<f32, 2> = array<f32, 2>(0.0f, 0.0f); return vec4f(x3_a[clamp(i32(x2_uv.x), 0i, 1i)]);',
    'array<float, 2> x3_a = array<float, 2>{{0.0f, 0.0f}}; return float4(x3_a[clamp(int(x2_uv.x), 0, 1)]);'
  ],
  // Discarding ends the function in every language.
  [
    'if (uv.x > 0.5) discard;\nreturn color;',
    'if (x2_uv.x > 0.5) { discard; } return x1_color;',
    'if (x2_uv.x > 0.5f) { discard; return vec4f(0.0f); } return x1_color;',
    'if (x2_uv.x > 0.5f) { discard_fragment(); return float4(0.0f); } return x1_color;'
  ],
  // A counted loop stays as it is, any other gets a second end.
  [
    'for (int i = 0; i < 4; i++) color[i] += 1.0;\nreturn color;',
    'for (int x3_i = 0; x3_i < 4; x3_i = x3_i + 1) { x1_color[x3_i] = x1_color[x3_i] + 1.0; } return x1_color;',
    'var x1_color: vec4f = x1_color_; for (var x3_i: i32 = 0i; x3_i < 4i; x3_i = x3_i + 1i) { x1_color[x3_i] = x1_color[x3_i] + 1.0f; } return x1_color;',
    'for (int x3_i = 0; x3_i < 4; x3_i = x3_i + 1) { x1_color[x3_i] = x1_color[x3_i] + 1.0f; } return x1_color;'
  ],
  [
    'float x = uv.x;\nwhile (x < 1.0) x += 0.1;\nreturn vec4(x);',
    'float x3_x = x2_uv.x; int x4_rounds = 0; for (; x3_x < 1.0; ) { if (x4_rounds >= 256) { break; } x4_rounds = x4_rounds + 1; x3_x = x3_x + 0.1; } return vec4(x3_x);',
    'var x3_x: f32 = x2_uv.x; var x4_rounds: i32 = 0i; for (; x3_x < 1.0f; ) { if (x4_rounds >= 256i) { break; } x4_rounds = x4_rounds + 1i; x3_x = x3_x + 0.1f; } return vec4f(x3_x);',
    'float x3_x = x2_uv.x; int x4_rounds = 0; for (; x3_x < 1.0f; ) { if (x4_rounds >= 256) { break; } x4_rounds = x4_rounds + 1; x3_x = x3_x + 0.1f; } return float4(x3_x);'
  ],
  // Code after a return is checked and left out: Naga refuses it.
  ['return color;\nuv.x = 1.0;', 'return x1_color;', 'var x2_uv: vec2f = x2_uv_; return x1_color;', 'return x1_color;'],
  // The least int has no literal.
  [
    'return vec4(float(int(uv.x) + (-2147483647 - 1)));',
    'return vec4(float(int(x2_uv.x) + (-2147483647 - 1)));',
    'return vec4f(f32(i32(x2_uv.x) + (-2147483647i - 1i)));',
    'return float4(float(int(x2_uv.x) + (-2147483647 - 1)));'
  ],
  // Matrices are made by columns and a minus in front of one is a product.
  [
    'return vec4(-mat2(uv.x, uv.y, 1.0, 2.0) * uv, vec2(mat2(2.0)[1]));',
    'return vec4(mat2(vec2(x2_uv.x, x2_uv.y), vec2(1.0, 2.0)) * (-1.0) * x2_uv, vec2(0.0, 2.0));'
  ]
];
test('constructs print as expected in the three languages', () => {
  for (const [source, glsl, wgsl, msl] of printed) {
    const all = print(inside(source));
    assert.equal(body(all.glsl), glsl, source);
    if (wgsl) assert.equal(body(all.wgsl), wgsl, source);
    if (msl) assert.equal(body(all.msl), msl, source);
  }
});

test('functions that write their arguments go through variables where a language needs it', () => {
  const all = print(
    `void turn(inout vec2 p, out float far) { far = length(p); p = p.yx; }\n${inside('float far;\nturn(color.xy, far);\nreturn color * far;')}`
  );
  assert.match(all.glsl.text, /void x\d+_turn\(inout vec2 x\d+_p, out float x\d+_far\)/);
  assert.match(all.glsl.text, /x\d+_turn\(x1_color\.xy, x\d+_far\);/);
  assert.match(all.wgsl.text, /fn x\d+_turn\(x\d+_p: ptr<function, vec2f>, x\d+_far: ptr<function, f32>\)/);
  assert.match(all.wgsl.text, /x\d+_turn\(&x0_1, &x0_2\);\n\s+let x0_3 = x0_1;\n\s+x1_color\.x = x0_3\.x;/);
  assert.match(all.msl.text, /void x\d+_turn\(thread float2& x\d+_p, thread float& x\d+_far\)/);
  assert.match(all.msl.text, /x\d+_turn\(x0_1, x0_2\);\n\s+x1_color\.xy = x0_1;/);
});

test('a function with a picture parameter is printed once for each picture', () => {
  const { glsl } = print(
    `vec4 pick(sampler2D from, vec2 at) { return texture(from, at); }\n${inside('return pick(source, uv) + pick(noise, uv) + pick(noise, uv.yx);')}`
  );
  assert.equal(glsl.text.match(/^vec4 x\d+_pick\(/gm).length, 2);
  assert.deepEqual(glsl.bridge, ['s2d_source', 's2d_texture0']);
});

test('globals get their values before the author function runs', () => {
  const all = print(
    `float seed = 0.5;\nconst float W[2] = float[2](1.0, 2.0);\nvec2 texel = pixelSize * 2.0;\n${inside('seed += texel.x;\nreturn vec4(seed * W[int(uv.x)]);')}`
  );
  assert.match(all.wgsl.text, /var<private> x\d+_seed: f32;/);
  assert.match(all.wgsl.text, /const x\d+_W: array<f32, 2> = /);
  assert.match(
    body(all.glsl),
    /^x\d+_seed = 0\.5; x\d+_texel = s2d_pixelSize\(\) \* 2\.0; return x\d+_customFragment\(x\d+_color, x\d+_uv\);$/
  );
});

test('author names cannot meet names of a template, a keyword or each other', () => {
  const hostile = `float main_(float texture) { return texture; }
float fragment_(float s2d_param) { return s2d_param * 2.0; }
${inside('float fn = main_(uv.x), var = 1.0, kernel = 2.0, half = 3.0, S2D = 4.0, a__b = 5.0, a_b = 6.0, _x_ = 7.0;\nreturn vec4(fn + var + kernel + half, S2D + a__b, a_b, _x_) * fragment_(1.0 + uv.y);')}`;
  const all = print(hostile);
  for (const { text } of Object.values(all)) {
    for (const [name] of text.matchAll(/\b[A-Za-z_]\w*\b/g))
      assert.doesNotMatch(name, /__|^(main_|fragment_|kernel|half|S2D|a_b|_x_)$/, name);
    const names = [...text.matchAll(/\bx\d+_\w*/g)].map(match => match[0]);
    assert.ok(names.every(name => /^x\d+(_[A-Za-z0-9]+)*_?$/.test(name)));
  }
  // Nothing but tokens passes: comments and directives stay behind.
  assert.doesNotMatch(
    print(`// }; float secret;\n/* */ #pragma x\n${inside('return color; // secret')}`).glsl.text,
    /secret|pragma|\/\//
  );
});

test('macros, conditions and continued lines', () => {
  const { glsl } = print(`#version 300 es
precision mediump float;
#define TWICE(x) ((x) + \\
  (x))
#define ONE 1.0
#if __VERSION__ >= 300 && defined(TWICE) && !defined(NONE) && (3 & 2) == 2
#define SCALE TWICE(ONE)
#elif 1
#define SCALE broken broken
#else
#error never
#endif
#undef ONE
#ifndef ONE
#define ONE 4.0
#endif
${inside('return color * TWICE(uv.x) * SCALE * ONE;')}`);
  assert.equal(body(glsl), 'return x1_color * (x2_uv.x + x2_uv.x) * 8.0 * 4.0;');
});

test('printed lines lead back to the author', () => {
  const all = print(`\n\nfloat f(float x) {\n  return x * 2.0;\n}\n${inside('\n  return color\n    * f(uv.x);')}`);
  for (const one of Object.values(all)) {
    const lines = one.text.split('\n');
    const line = lines.findIndex(text => text.includes('* 2.0')) + 1;
    assert.equal(shaderSourceLine2D(one, line), 4);
    assert.equal(shaderSourceLine2D(one, lines.findIndex(text => /_f\(.*\{$/.test(text)) + 1), 3);
    assert.equal(one.lines.length, lines.length - 1);
  }
});

test('warnings leave the shader usable', () => {
  const branch = check(inside('if (uv.x > progress) { color.r = fwidth(uv.x); }\nreturn color;'));
  assert.deepEqual(
    branch.findings.map(one => [one.code, one.severity, one.line]),
    [['DERIVATIVE_BRANCH', 'warning', 2]]
  );
  assert.match(
    printShaderWgsl2D(branch.fragment, branch.layout).text,
    /^@diagnostic\(off, derivative_uniformity\) fn /
  );
  const many = check(
    `vec4 f(vec2 at) { vec4 s = vec4(0.0); for (int i = 0; i < 10; i++) s += texture(source, at); return s; }\n${inside('for (int i = 0; i < 7; i++) color += f(uv);\nreturn color;')}`
  );
  assert.deepEqual(
    many.findings.map(one => [one.code, one.words[0]]),
    [['MANY_SAMPLES', '70']]
  );
  assert.equal(many.fragment.samples, 70);
  assert.equal(many.fragment.rounds, 77);
});

test('a stage says what it reads', () => {
  const { fragment } = check(inside('return texture(screen, screenUv) * progress * time;'));
  assert.deepEqual([...fragment.inputs].sort(), ['$screen', '$screenUv', '$time', 'progress']);
  assert.equal(fragment.readsColor, false);
  assert.equal(check(inside('return color;')).fragment.readsColor, true);
  assert.equal(check(`float g = time;\n${inside('return color * g;')}`).fragment.readsColor, true);
});

test('both stages of a shader share one row and may share one WGSL module', () => {
  const checked = check(inside('return color * progress;'), {
    vertex:
      'float bend(float x) { return sin(x + time); }\nvec2 customVertex(vec2 position, vec2 uv) { return position + bend(uv.x) * edge.xy; }'
  });
  assert.deepEqual(checked.findings, []);
  assert.equal(checked.layout.slots, 1);
  const wgsl =
    printShaderWgsl2D(checked.fragment, checked.layout).text + printShaderWgsl2D(checked.vertex, checked.layout).text;
  assert.deepEqual(
    lintWgsl(wgsl).filter(one => one.rule !== 'reserved-word'),
    []
  );
  assert.match(wgsl, /fn s2d_vertex\(y1_position: vec2f, y2_uv: vec2f\) -> vec2f/);
});

test('the corpus prints in three languages without a finding, and its WGSL passes the lint', () => {
  for (const one of [...shaderEffects2D, ...shaderCorpus2D]) {
    const checked = checkShader2D(describeShader2D(one));
    assert.deepEqual(checked.findings, [], one.name);
    const module = checked.fragment ?? checked.vertex;
    for (const printer of [printShaderGlsl2D, printShaderWgsl2D, printShaderMsl2D]) {
      const { text } = printer(module, checked.layout);
      for (const [open, close] of ['()', '[]', '{}'])
        assert.equal(text.split(open).length, text.split(close).length, one.name);
      assert.equal(printer(module, checked.layout).text, text, one.name);
    }
    assert.deepEqual(lintWgsl(wgslTemplate(printShaderWgsl2D(module, checked.layout), module.stage)), [], one.name);
  }
});

const standard = shaderFilters2D[0].vertex;
const legacy = (fragment, vertex, drawing = 'direct') => checkLegacyShader2D({ fragment, vertex, drawing });
const picture = `precision highp float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform vec2 uTextureSize;
uniform float amount;
void main() {
  gl_FragColor = texture2D(uSampler, vTextureCoord + amount / uTextureSize) * vColor;
}`;

test('Egret 5: the default vertex shader is recognised in its spellings', () => {
  const spellings = [
    undefined,
    '',
    standard,
    shaderFilters2D[1].vertex,
    standard.replace(
      '(aVertexPosition / projectionVector) + center',
      'aVertexPosition / projectionVector + vec2(-1.0, 1.0)'
    ),
    standard.replace(
      'gl_Position = vec4((aVertexPosition / projectionVector) + center, 0.0, 1.0);',
      'vec2 at = aVertexPosition;\nat.x = at.x / projectionVector.x - 1.0;\nat.y = 1.0 + at.y / projectionVector.y;\ngl_Position.xy = at;\ngl_Position.zw = vec2(0.0, 1.0);'
    )
  ];
  for (const vertex of spellings) {
    const checked = legacy(picture, vertex);
    assert.deepEqual(checked.findings, [], vertex);
    const { text, bridge } = printShaderGlsl2D(checked.fragment, checked.layout);
    assert.deepEqual(bridge, ['s2d_param', 's2d_pixelSize', 's2d_source', 's2d_tint']);
    assert.match(
      text,
      vertex === shaderFilters2D[1].vertex ? /_vColor = s2d_tint\(\)\.xxxx;/ : /_vColor = s2d_tint\(\);/
    );
    assert.match(text, /s2d_source\(x\d+_vTextureCoord \+ s2d_param\(0\)\.x \/ \(1\.0 \/ s2d_pixelSize\(\)\)\)/);
  }
});

test('Egret 5: other vertex shaders are refused with the reason', () => {
  const change = (from, to) => standard.replace(from, to);
  for (const [vertex, reason] of [
    [change('+ center', '+ center * 0.5'), 'gl_Position'],
    [change('0.0, 1.0);\n', '0.0, 2.0);\n'), 'gl_Position'],
    [change('vTextureCoord = aTextureCoord;', 'vTextureCoord = sin(aTextureCoord);'), 'vTextureCoord'],
    [change('vTextureCoord = aTextureCoord;', 'vTextureCoord = aVertexPosition;'), 'vTextureCoord'],
    [
      change('vColor = aColor;', 'vColor = aColor; if (aColor.x > 0.0) vColor.x = 1.0;'),
      'it branches or calls a function'
    ],
    [change('attribute vec4 aColor;', 'attribute vec4 aColor;\nattribute float aSpeed;'), 'aSpeed']
  ]) {
    const { findings, fragment } = legacy(picture, vertex);
    assert.equal(fragment, undefined);
    assert.deepEqual(
      findings.map(one => [one.code, one.stage, one.words[0]]),
      [['LEGACY_VERTEX', 'vertex', reason]],
      reason
    );
  }
});

test('Egret 5: changed coordinates are kept, with the uniforms they use', () => {
  const vertex = standard
    .replace('void main', 'uniform float shift;\nvoid main')
    .replace('vTextureCoord = aTextureCoord;', 'vTextureCoord = aTextureCoord * 0.5 + vec2(shift, 0.0);');
  const checked = legacy(picture, vertex);
  assert.deepEqual(checked.findings, []);
  assert.deepEqual([...checked.parameters.keys()].sort(), ['amount', 'shift']);
  assert.match(
    printShaderGlsl2D(checked.fragment, checked.layout).text,
    /y\d+_aTextureCoord \* 0\.5 \+ vec2\(s2d_param\(0\)\.[xy], 0\.0\)/
  );
});

test('Egret 5: an offscreen picture is read upside down', () => {
  const { fragment, layout } = legacy(picture, standard, 'offscreen');
  const { text } = printShaderWgsl2D(fragment, layout);
  assert.match(text, /_vTextureCoord = x\d+_flip\(x\d+_uv\);/);
  assert.match(text, /s2d_source\(x\d+_flip\(/);
  const direction = drawing => {
    const checked = legacy(`${picture.replace('* vColor', '+ dFdy(vTextureCoord.x)')}`, standard, drawing);
    return printShaderWgsl2D(checked.fragment, checked.layout).text;
  };
  assert.match(direction('direct'), /-dpdy\(/);
});

test('Egret 5: uniforms of every type have a place, and refusals name the uniform', () => {
  const { layout, findings, parameters, fragment } = legacy(`precision highp float;
uniform mat3 turn; uniform mat2 small; uniform mat4 whole; uniform int count; uniform bool on; uniform ivec2 cell; uniform float unused;
void main() {
  vec4 c = vec4(turn * vec3(1.0), 1.0) + whole * vec4(1.0) + vec4(small * vec2(cell), float(count), 0.0);
  gl_FragColor = on ? c : -c;
}`);
  assert.deepEqual(findings, []);
  assert.equal(parameters.get('unused'), 'float');
  assert.equal(layout.places.get('unused').offset, -1);
  assert.equal(layout.slots, 9);
  assert.match(
    printShaderMsl2D(fragment, layout).text,
    /float3x3\(s2d_param\(\d\)\.xyz, s2d_param\(\d\)\.xyz, s2d_param\(\d\)\.xyz\)/
  );
  // Egret 5 drew with declarations left over from another filter, so only the use of one is refused, at its place.
  for (const [line, code, use] of [
    ['uniform sampler2D uSamplerAlphaMask;', 'LEGACY_SAMPLER', 'texture2D(uSamplerAlphaMask, vec2(0.0)).r'],
    ['uniform float weights[9];', 'LEGACY_UNIFORM', 'weights[2]'],
    ['varying vec3 vNormal;', 'LEGACY_VARYING', 'vNormal.x']
  ]) {
    assert.deepEqual(legacy(`${line}\n${picture}`).findings, [], line);
    const used = picture.replace('void main() {', `void main() { float used = ${use};`);
    assert.notEqual(used, picture);
    const [first] = legacy(`${line}\n${used}`).findings;
    assert.deepEqual([first.code, first.line], [code, 1], line);
  }
  assert.equal(legacy(`attribute vec2 place;\n${picture}`).findings[0].code, 'UNSUPPORTED');
  assert.equal(legacy(picture.replace('vTextureCoord +', 'gl_FragCoord.xy +')).findings[0].code, 'UNSUPPORTED');
  assert.equal(legacy(picture.replace('texture2D(', 'texture2DProj(')).findings[0].code, 'UNSUPPORTED');
});

test('Egret 5: words that became keywords later are still names', () => {
  const checked = legacy(`precision highp float;
float smooth(float layout) { return layout; }
void main() {
  float texture = 1.0, uint = 2.0, centroid = 3.0, sample = smooth(4.0);
  gl_FragColor = vec4(texture, uint, centroid, sample);
}`);
  assert.deepEqual(checked.findings, []);
});

test('Egret 5: the sample filters print for both ways of drawing', () => {
  for (const filter of shaderFilters2D)
    for (const drawing of ['direct', 'offscreen']) {
      const checked = checkLegacyShader2D({ ...filter, drawing });
      assert.ok(checked.fragment, filter.name);
      assert.ok(checked.findings.every(one => one.code === 'LOW_PRECISION'));
      assert.deepEqual(lintWgsl(wgslTemplate(printShaderWgsl2D(checked.fragment, checked.layout))), []);
    }
});

test('the examples of the documents are accepted', () => {
  for (const language of ['en', 'Cns']) {
    const page = readFileSync(
      new URL(`../../knowledge-base/${language}/docs/shader-language-2d.md`, import.meta.url),
      'utf8'
    );
    const blocks = [...page.matchAll(/```glsl\n([^]*?)```/g)].map(match => match[1]);
    assert.equal(blocks.length, 3);
    const [, example] = /const input = (\{[^]*?\n\});/.exec(page);
    const dissolve = new Function(`return ${example}`)();
    assert.deepEqual(check(blocks[0]).findings, []);
    assert.deepEqual(checkShader2D(describeShader2D({ ...input, vertex: blocks[1] })).findings, []);
    assert.deepEqual(checkShader2D(describeShader2D(dissolve)).findings, []);
    assert.deepEqual(
      legacy(blocks[2]).findings.map(one => one.code),
      ['LOW_PRECISION']
    );
    // Every limit of the table is the one in use.
    const numbers = page.replace(/(\d) (\d{3})/g, '$1$2');
    for (const value of Object.values(SHADER_LIMITS_2D)) assert.match(numbers, new RegExp(`\\b${value}\\b`));
  }
});
