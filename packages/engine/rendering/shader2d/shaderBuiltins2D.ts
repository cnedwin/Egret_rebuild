// SPDX-License-Identifier: Apache-2.0
// The built-in functions of the 2D shader language and the few that are written in the language itself because one of
// the printed languages has no such function or gives it another meaning.

/**
 * Signatures as `result arguments`: g float or float vector, n any number type of that size, m and s the same or one
 * number that is widened, v float vector, 3 vec3, f float, e vector of numbers, b vector of bool, B bool, M square
 * matrix, i and u whole numbers of the size of g, G float of the size of i or u.
 */
const SIGNATURES: Readonly<Record<string, string>> = {
  gg: 'radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh exp log exp2 log2 sqrt inversesqrt floor ceil trunc round roundEven fract normalize dFdx dFdy fwidth',
  nn: 'abs sign',
  ggg: 'pow atan',
  ggs: 'mod',
  nnm: 'min max',
  gsg: 'step',
  nnmm: 'clamp',
  gggs: 'mix',
  gggb: 'mix',
  gssg: 'smoothstep',
  fgg: 'dot distance',
  fg: 'length',
  '333': 'cross',
  vvv: 'reflect',
  vvvf: 'refract',
  vvvv: 'faceforward',
  bee: 'lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual',
  bbb: 'equal notEqual',
  Bb: 'any all',
  bb: 'not',
  MM: 'transpose inverse',
  fM: 'determinant',
  MMM: 'matrixCompMult',
  Mvv: 'outerProduct',
  ig: 'floatBitsToInt',
  ug: 'floatBitsToUint',
  Gi: 'intBitsToFloat',
  Gu: 'uintBitsToFloat'
};

/** The signatures of each built-in function. */
export const SHADER_BUILTINS_2D: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const [signature, names] of Object.entries(SIGNATURES))
    for (const name of names.split(' ')) map.set(name, [...(map.get(name) ?? []), signature]);
  return map;
})();

/** Names other tools and GLSL itself use, and what stands for them here. */
export const SHADER_ALIASES_2D: Readonly<Record<string, string>> = {
  iTime: 'time',
  u_time: 'time',
  uTime: 'time',
  iResolution: '1.0 / pixelSize',
  u_resolution: '1.0 / pixelSize',
  uResolution: '1.0 / pixelSize',
  resolution: '1.0 / pixelSize',
  uTextureSize: '1.0 / pixelSize',
  gl_FragCoord: 'screenUv',
  fragCoord: 'screenUv',
  vUv: 'uv',
  vTextureCoord: 'uv',
  uSampler: 'source'
};

/** Words of HLSL, Metal, C and node editors and what stands for them here. */
export const SHADER_OTHER_WORDS_2D: Readonly<Record<string, string>> = {
  lerp: 'mix',
  frac: 'fract',
  saturate: 'clamp(x, 0.0, 1.0)',
  fmod: 'mod',
  atan2: 'atan',
  rsqrt: 'inversesqrt',
  tex2D: 'texture',
  ddx: 'dFdx',
  ddy: 'dFdy',
  half: 'float',
  double: 'float',
  float2: 'vec2',
  float3: 'vec3',
  float4: 'vec4'
};

/** Functions of GLSL that have no counterpart here, with the entry of the fix table that says what to write. */
export const SHADER_REFUSED_FUNCTIONS_2D: Readonly<Record<string, string>> = {
  texture2D: 'texture',
  texture2DLod: 'texture',
  texture2DLodEXT: 'texture',
  textureLod: 'texture',
  textureGrad: 'texture',
  textureOffset: 'texture',
  textureProj: 'texture',
  texture2DProj: 'texture',
  texelFetch: 'fetch',
  textureSize: 'size',
  isnan: 'finite',
  isinf: 'finite',
  modf: 'modf'
};

const MINOR = (i: number, j: number): string => {
  const at = (c: number, r: number): string => `m[${(i + c) % 3}][${(j + r) % 3}]`;
  return `${at(1, 1)}*${at(2, 2)}-${at(2, 1)}*${at(1, 2)}`;
};

/** The source of a function the printed languages do not share, for one type `T`. */
export const SHADER_LIBRARY_2D: Readonly<Record<string, string>> = {
  mod: 'T mod(T x,T y){return x-y*floor(x/y);}',
  // Edges in falling order are undefined in GLSL and refused by WGSL; here they mirror the ramp.
  smoothstep: 'T smoothstep(T a,T b,T x){T t=clamp((x-a)/(b-a),0.0,1.0);return t*t*(3.0-2.0*t);}',
  flip: 'vec2 flip(vec2 uv){return vec2(uv.x,1.0-uv.y);}',
  matrixCompMult: 'T matrixCompMult(T a,T b){for(int i=0;i<N;i++)a[i]=a[i]*b[i];return a;}',
  outerProduct: 'T outerProduct(vecN a,vecN b){T m;for(int i=0;i<N;i++)m[i]=a*b[i];return m;}',
  inverse2: 'mat2 inverse(mat2 m){return mat2(m[1][1],-m[0][1],-m[1][0],m[0][0])/(m[0][0]*m[1][1]-m[1][0]*m[0][1]);}',
  inverse3: `mat3 inverse(mat3 m){return mat3(${[0, 1, 2].flatMap(j => [0, 1, 2].map(i => MINOR(i, j))).join()})/determinant(m);}`
};
