// SPDX-License-Identifier: Apache-2.0
// The sentences of the 2D shader language in English and Simplified Chinese: what is wrong and what to write instead.
// `{0}` is the first word of a finding. Codes and places come from shaderDiagnostics2D.

import type { ShaderDiagnostic2D, ShaderDiagnosticCode2D } from './shaderDiagnostics2D.js';

type Pair = readonly [en: string, zh: string];

const MESSAGES: Readonly<Record<ShaderDiagnosticCode2D, Pair>> = {
  SOURCE_TOO_LONG: ['The source is longer than {0} characters.', '源码超过 {0} 个字符。'],
  TOO_COMPLEX: ['The shader is over the limit of {0} here.', '这里超出了上限 {0}。'],
  CHARACTER: ['"{0}" is not a character of GLSL.', 'GLSL 里没有字符“{0}”。'],
  NUMBER: ['"{0}" is not a number of GLSL.', '“{0}”不是 GLSL 的数字写法。'],
  PREPROCESSOR: ['The #{0} line cannot be read.', '#{0} 这一行读不懂。'],
  MACRO: ['The macro {0} is called with the wrong number of arguments.', '宏 {0} 的参数个数不对。'],
  UNEXPECTED: ['Expected {0} but found "{1}".', '这里应当是 {0}，却是“{1}”。'],
  UNSUPPORTED: ['{0} is not part of this shader language.', '这套着色器语言不支持 {0}。'],
  UNKNOWN_NAME: ['Nothing is named "{0}" here.', '这里没有叫“{0}”的东西。'],
  UNKNOWN_FUNCTION: ['There is no function "{0}".', '没有函数“{0}”。'],
  REDEFINED: ['"{0}" is already defined.', '“{0}”已经定义过。'],
  TYPE_MISMATCH: ['Expected {0} but this is {1}.', '这里要 {0}，给的是 {1}。'],
  INT_FOR_FLOAT: ['A whole number stands where a float is needed.', '需要小数的地方写成了整数。'],
  OPERATOR: ['"{0}" does not work between {1} and {2}.', '“{0}”不能用在 {1} 和 {2} 之间。'],
  ARGUMENTS: ['{0} does not take ({1}).', '{0} 不接受 ({1})。'],
  CONSTRUCTOR: ['{0} cannot be made from ({1}).', '{0} 不能由 ({1}) 组成。'],
  SWIZZLE: ['"{0}" does not name components of {1}.', '“{0}”不是 {1} 的分量。'],
  INDEX: ['Index {0} is outside {1}.', '下标 {0} 超出了 {1}。'],
  NOT_ASSIGNABLE: ['"{0}" cannot be assigned.', '“{0}”不能赋值。'],
  ASSIGN_IN_EXPRESSION: ['"{0}" stands inside another expression.', '“{0}”写在了别的表达式里面。'],
  CALL_POSITION: [
    '{0} changes a variable or discards, so its call cannot be part of a larger expression.',
    '{0} 会改变量或丢弃像素，不能放在更大的表达式里调用。'
  ],
  NOT_CONSTANT: ['This must be a constant whole number.', '这里必须是整数常量。'],
  NOT_FINITE: ['This constant is infinite or not a number.', '这个常量是无穷大或不是数。'],
  MISSING_RETURN: ['{0} can end without returning a value.', '{0} 有一条路没有返回值。'],
  RECURSION: ['{0} calls itself.', '{0} 调用了自己。'],
  SAMPLER_USE: [
    'A picture can only be read with {0}(name, uv) or passed to a function.',
    '贴图只能用 {0}(名字, uv) 读取，或传给函数。'
  ],
  ARRAY_LENGTH: ['An array holds 1 to {0} elements.', '数组长度只能是 1 到 {0}。'],
  LOOP_FOREVER: ['This loop never ends.', '这个循环不会结束。'],
  LOOP_LIMIT: ['This loop runs more than {0} times.', '这个循环超过 {0} 次。'],
  LOOP_TOTAL: ['One pixel may run more than {0} loop rounds.', '一个像素可能要循环超过 {0} 次。'],
  LOOP_VARIABLE: ['"{0}" counts this loop and cannot change inside it.', '“{0}”是循环的计数变量，不能在循环里改。'],
  ENTRY: ['The source does not define {0}.', '源码里没有定义 {0}。'],
  DECLARE_PARAMETER: [
    '"{0}" is not declared in {1}, or has another type there.',
    '“{0}”没有在 {1} 里声明，或类型不同。'
  ],
  STAGE: ['{0} is not available in the vertex function.', '顶点函数里不能用 {0}。'],
  LEGACY_VERTEX: [
    'This vertex shader is not the default one of Egret 5: {0}.',
    '这段顶点着色器不是白鹭 5 的默认写法：{0}。'
  ],
  LEGACY_VARYING: ['The vertex shader does not write the varying "{0}".', '顶点着色器没有给 varying“{0}”赋值。'],
  LEGACY_SAMPLER: [
    'Egret 5 binds no picture to "{0}"; only uSampler has one.',
    '白鹭 5 没有给“{0}”绑定贴图，只有 uSampler 有。'
  ],
  LEGACY_UNIFORM: ['The uniform "{0}" has type {1}, which cannot be set.', 'uniform“{0}”的类型是 {1}，无法赋值。'],
  DERIVATIVE_BRANCH: [
    '{0} stands in a branch, where its value may be wrong at the edge of the branch.',
    '{0} 写在分支里，分支边缘的值可能不对。'
  ],
  MANY_SAMPLES: [
    'One pixel may read pictures {0} times, which is slow on phones.',
    '一个像素可能读贴图 {0} 次，手机上会慢。'
  ],
  LOW_PRECISION: [
    '{0} is read as highp, so phones that used less may look different.',
    '{0} 按 highp 计算，原来用低精度的手机画面可能不同。'
  ]
};

const FIXES: Readonly<Record<string, Pair>> = {
  INT_FOR_FLOAT: ['Write 1.0 for 1, or float(name) for a variable.', '1 写成 1.0，变量写成 float(名字)。'],
  MACRO: ['Pass as many arguments as the #define names.', '按 #define 里的参数个数传。'],
  UNKNOWN_FUNCTION: ['Check the spelling, or define it in this source.', '检查拼写，或在这段源码里定义它。'],
  UNKNOWN_NAME: ['Declare it, or add it to uniforms or textures.', '先声明它，或把它写进 uniforms、textures。'],
  ASSIGN_IN_EXPRESSION: ['Put the assignment on a line of its own before this one.', '把赋值单独写成一行，放在前面。'],
  CALL_POSITION: ['Store the result first: float value = {0}(...);', '先存下来：float value = {0}(...);'],
  NOT_FINITE: ['Use a large finite number such as 1e10.', '改用很大的有限数，例如 1e10。'],
  MISSING_RETURN: ['End the function with a return.', '在函数最后写 return。'],
  RECURSION: ['Write a loop with a fixed count.', '改成固定次数的循环。'],
  LOOP_FOREVER: ['Give it an end: for (int i = 0; i < 32; i++).', '给出结束条件：for (int i = 0; i < 32; i++)。'],
  LOOP_TOTAL: ['Use constant loop ends, or fewer rounds.', '循环上限写成常量，或减少次数。'],
  LOOP_VARIABLE: ['Use another variable, or a while loop.', '另用一个变量，或改用 while。'],
  DERIVATIVE_BRANCH: ['Compute it before the branch.', '放到分支前面算好。'],
  LEGACY_VERTEX: [
    'Move changes of texture coordinates into the fragment shader; write changes of positions as customVertex.',
    '改纹理坐标的部分写进片元着色器；改顶点位置的部分写成 customVertex。'
  ],
  LEGACY_SAMPLER: [
    'Use createShader2D with textures for more pictures.',
    '需要更多贴图时改用 createShader2D 的 textures。'
  ],
  LEGACY_UNIFORM: ['Use single float or vec uniforms.', '拆成单个的 float 或 vec。'],
  CHARACTER: [
    'Outside comments a source holds plain ASCII letters, digits and punctuation.',
    '注释以外只能用英文半角的字母、数字和标点，全角的逗号、分号、括号要改成半角。'
  ],
  line: ['End this line with ;', '在这一行末尾加上英文分号 ;'],
  spread: ['Write {0}(value) to fill every component.', '写成 {0}(值)，每个分量都用这个数。'],
  part: ['Take the components you need, such as .x or .xy.', '只取需要的分量，例如 .x 或 .xy。'],
  fill: ['Add the missing components, as in vec4(rgb, 1.0).', '补上缺的分量，例如 vec4(rgb, 1.0)。'],
  equal: ['Compare with ==.', '比较要写 ==，一个 = 是赋值。'],
  logic: ['Use && and || between conditions.', '条件之间用 && 和 ||。'],
  chain: ['Write both comparisons: a < b && b < c.', '拆成两个比较：a < b && b < c。'],
  types: [
    'Check the spelling. Types are float, int, bool, vec2, vec3, vec4 and mat2 to mat4.',
    '检查拼写和大小写。类型有 float、int、bool、vec2、vec3、vec4 和 mat2 到 mat4。'
  ],
  mod: ['Use mod(a, b).', '用 mod(a, b)。'],
  compare: [
    'Use lessThan(a, b) with any or all, or compare one component.',
    '用 lessThan(a, b) 加 any 或 all，或只比较一个分量。'
  ],
  matrix: ['Work on the columns: m[0] + 1.0.', '按列计算：m[0] + 1.0。'],
  alias: ['Use {1}.', '改用 {1}。'],
  uv: ['Pass it to this function as a parameter.', '把它作为参数传进这个函数。'],
  struct: ['Use separate variables.', '改成几个单独的变量。'],
  switch: ['Use if and else.', '用 if 和 else。'],
  do: ['Use while or for.', '用 while 或 for。'],
  sampler: ['Use sampler2D.', '用 sampler2D。'],
  type: ['Use mat2, mat3 or mat4.', '用 mat2、mat3 或 mat4。'],
  arrays: ['Use one array and compute the index.', '用一个数组，自己算下标。'],
  declaration: [
    'Declare parameters in uniforms and pictures in textures; the function receives color and uv.',
    '参数写进 uniforms，贴图写进 textures；函数会收到 color 和 uv。'
  ],
  output: ['Return the colour from customFragment.', '在 customFragment 里返回颜色。'],
  depth: ['Remove it; 2D drawing has no depth.', '去掉它，2D 绘制没有深度。'],
  coordinate: ['Use vTextureCoord * uTextureSize.', '改用 vTextureCoord * uTextureSize。'],
  texture: ['Write texture(name, uv).', '写成 texture(名字, uv)。'],
  fetch: [
    'Write texture(name, (vec2(pixel) + 0.5) * pixelSize).',
    '写成 texture(名字, (vec2(像素) + 0.5) * pixelSize)。'
  ],
  size: [
    'Use 1.0 / pixelSize, or a vec2 uniform for another picture.',
    '用 1.0 / pixelSize；其他贴图用一个 vec2 参数。'
  ],
  finite: ['Keep the value in range before the division or root.', '在除法或开方之前先把数值限制住。'],
  modf: ['Use trunc(x) and x - trunc(x).', '用 trunc(x) 和 x - trunc(x)。'],
  inverse: ['Use mat2 or mat3.', '用 mat2 或 mat3。'],
  paste: ['Write the names out.', '把名字直接写出来。'],
  extension: ['Remove the line; derivatives work without it.', '删掉这一行；导数不需要扩展。'],
  main: [
    'Write vec4 customFragment(vec4 color, vec2 uv) { return color; }',
    '写成 vec4 customFragment(vec4 color, vec2 uv) { return color; }'
  ],
  vertex: [
    'Write vec2 customVertex(vec2 position, vec2 uv) { return position; }',
    '写成 vec2 customVertex(vec2 position, vec2 uv) { return position; }'
  ],
  legacy: ['Write void main() and set gl_FragColor.', '写 void main()，并给 gl_FragColor 赋值。'],
  widen: ['Make the number a {2}: {0}(color, {2}(2.0)).', '把单个数写成 {2}：{0}(color, {2}(2.0))。'],
  endif: ['Close it with #endif.', '用 #endif 收尾。'],
  order: ['Give the smaller limit first.', '小的界限写在前面。'],
  tokens: ['Shorten the macros or split the effect into two shaders.', '缩短宏，或把效果拆成两个着色器。'],
  nesting: ['Move the inner part into a function or a variable.', '把里面的部分移到函数或变量里。']
};

/** Words of findings that are no source text. */
const WORDS: Readonly<Record<string, string>> = {
  'a name': '一个名字',
  'a type': '一个类型',
  'a value': '一个值',
  '"a value"': '一个值',
  'a statement': '一条语句',
  'a declaration': '一个声明',
  'a loop': '循环里的语句',
  end: '源码结尾',
  'it branches or calls a function': '里面有分支或函数调用'
};

export interface ShaderDiagnosticText2D {
  readonly message: string;
  /** What to write instead; empty when the message says it. */
  readonly fix: string;
}

/** The words of a finding in one language. */
export function describeShaderDiagnostic2D(
  finding: Pick<ShaderDiagnostic2D, 'code' | 'words' | 'hint'>,
  language: 'en' | 'zh'
): ShaderDiagnosticText2D {
  const column = language === 'zh' ? 1 : 0;
  const fill = (pair: Pair | undefined): string =>
    (pair?.[column] ?? '').replace(/\{(\d)\}/g, (_, index: string) => {
      const word = finding.words[Number(index)] ?? '';
      return column && Object.hasOwn(WORDS, word) ? WORDS[word]! : word;
    });
  return { message: fill(MESSAGES[finding.code]), fix: fill(FIXES[finding.hint ?? finding.code]) };
}
