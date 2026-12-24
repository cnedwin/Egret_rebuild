// SPDX-License-Identifier: Apache-2.0
// Expressions and constructs of the 2D shader language for the checks that compare what different compilers compute.
// Inputs differ at every pixel: `a` and `b` are vec4 around zero, `p` is positive, `f` a float, `n` an int.

const HEAD = `  vec4 a = vec4(uv * 6.0 - 3.0, uv.yx * 4.0 - 2.5);
  vec4 b = vec4(uv.y * 3.0 - 1.0, 0.75, uv.x + 0.5, -1.25 - uv.y);
  vec4 p = abs(a) + 0.1;
  float f = uv.x * 5.0 - 2.0;
  int n = int(uv.x * 14.0) - 5;
`;
const values = {
  arithmetic: 'a * b + a / p - b * 0.5',
  modulus: 'mod(a, vec4(1.3)) + mod(b, 0.7) * 0.1',
  rounding: 'vec4(floor(f), ceil(f), trunc(f), fract(f)) + sign(a) * 0.25',
  halves: 'round(vec4(0.5, 1.5, 2.5, -0.5) + floor(a)) + roundEven(b * 2.0)',
  trigonometry: 'vec4(sin(f), cos(f), tan(f * 0.4), atan(a.y, a.x)) + asin(clamp(a, -1.0, 1.0)) * 0.1',
  hyperbolic: 'vec4(sinh(f), cosh(f), tanh(f), atan(f)) + vec4(asinh(f), acosh(p.x + 1.0), atanh(uv.x * 0.9), acos(uv.y))',
  exponents: 'vec4(exp(f), log(p.x), exp2(f), log2(p.y)) + vec4(pow(p.x, 1.7), sqrt(p.y), inversesqrt(p.z), 0.0)',
  mixing: 'mix(a, b, uv.x) + mix(a, b, p * 0.1) + mix(a, b, lessThan(a, b))',
  steps: 'step(0.2, a) + step(b, a) + smoothstep(-1.0, 1.0, a) + smoothstep(2.0, -2.0, b)',
  smoothVector: 'smoothstep(vec4(-2.0, -1.0, 0.0, 1.0), vec4(2.0), a)',
  limits: 'min(a, b) + max(a, 0.1) + clamp(a, -0.5, 0.5) + clamp(a, b - 1.0, b + 1.0)',
  geometry:
    'vec4(dot(a, b), length(a.xyz), distance(a.xy, b.zw), 0.0) + vec4(cross(a.xyz, b.xyz), 0.0) + vec4(normalize(p.xyz), 0.0)',
  bounce:
    'vec4(reflect(a.xy, normalize(p.zw)), refract(normalize(p.xy), normalize(p.zw), 0.7)) + vec4(faceforward(a.xyz, b.xyz, p.xyz), 1.0)',
  scalars: 'vec4(length(f), distance(f, 0.3), normalize(f), dot(f, 2.0))',
  angles: 'radians(a * 57.0) + degrees(b)',
  swizzles: 'a.wzyx + vec4(b.xy, a.rg) * vec4(a.sst, 1.0)',
  constructors: 'vec4(vec3(a), 1.0) + vec4(a.xy, b.xyz) + vec4(vec2(f), vec2(n)) + vec4(ivec4(a))',
  relational:
    'vec2(equal(ivec2(n), ivec2(3, n))).xyxy + vec4(greaterThan(a, b)) * 2.0 + vec4(notEqual(a.xy, a.xx), 0.0, 0.0)',
  logic: 'vec4(float(f > 0.0 && n < 3), float(f > 0.0 ^^ n > 1), float(any(lessThan(a, b)) || !all(greaterThan(a, b))), float(a.xy == a.xy))',
  integers: 'vec4(float(n * 3 - 7), float((n + 20) / 3), float((n + 20) % 4), float(abs(n) + sign(n) + max(n, 2)))',
  bits: 'vec4(float((n + 9) & 6), float(n | 8), float((n + 9) ^ 5), float(((n + 9) << 2) >> 1))',
  unsigned:
    'vec4(float((uint(n + 9) * 2654435769u) >> 24), vec2(uvec2(7u, 9u) / uint(n + 9)), float(~uint(n + 9) & 255u))',
  bitcasts: 'vec4(intBitsToFloat(floatBitsToInt(f)), uintBitsToFloat(floatBitsToUint(a.xy)), float(floatBitsToInt(f) >> 23))',
  choice: 'f > 0.0 ? a : f < -1.0 ? b : a.wzyx',
  derivatives: 'vec4(dFdx(uv.x), dFdy(uv.y), dFdy(a.y), fwidth(f)) * 16.0',
  matrixProducts: 'vec4(mat2(a.x, a.y, b.x, b.y) * p.xy, (p.xyz * mat3(a.xyz, b.xyz, p.xyz)).zx)',
  matrixArithmetic: '(mat4(a, b, p, a.wzyx) * 0.5 + mat4(1.0) - mat4(mat2(f))) * b',
  matrixFunctions:
    'vec4(inverse(mat2(p.x + 3.0, a.y, a.z, p.w + 3.0)) * a.xy, determinant(mat3(p.xyz, a.xyz, b.xyz)), (transpose(mat2(a.xy, b.xy)) * p.xy).y)',
  matrixInverse3: 'vec4(inverse(mat3(p.x + 5.0, a.x, a.y, a.z, p.y + 5.0, b.x, b.z, a.w, p.z + 5.0)) * b.xyz, 1.0)',
  matrixParts: 'vec4(outerProduct(a.xy, b.xy)[1], matrixCompMult(mat2(a), mat2(b))[0]) + mat3(mat4(p, a, b, p))[1].xyzz',
  matrixDivision: 'vec4((mat2(a) / p.x) * b.xy, (-mat2(b)) * a.zw)'
};
const bodies = {
  loops: `  vec4 sum = vec4(0.0);
  for (int i = 0; i < 5; i++) { if (i == 3) continue; sum += a * float(i); if (sum.x > 9.0) break; }
  float left = p.x * 4.0;
  while (left > 1.0) { left -= 0.75; sum.y += 0.5; }
  for (float r = 1.0; r > 0.2; r *= 0.6) sum.z += r;
  for (int i = 0, j = 4; i < j; i++, j--) sum.w += float(i * j);
  return sum;`,
  arrays: `  const float weights[4] = float[4](0.1, 0.2, 0.3, 0.4);
  float own[4];
  for (int i = 0; i < 4; i++) own[i] = weights[3 - i] * a[i];
  vec2[2] pair = vec2[](a.xy, b.xy);
  pair[1].y += 2.0;
  return vec4(own[0] + own[1], own[clamp(n, 0, 3)], pair[n > 0 ? 1 : 0]);`,
  partialWrites: `  vec4 c = a;
  c.xz = c.zx;
  c.wy *= vec2(2.0, 0.5);
  c.rgb += c.gbr;
  mat2 m = mat2(1.0);
  m[1] = c.xy;
  m[0][1] = c.z;
  m[0].yx = m[0].xy + 0.5;
  return vec4(m[0], m[1]) + c;`,
  nestedChoice: `  mat2 m = f > 0.0 ? mat2(a) : mat2(b);
  float late = f > 1.0 ? (n > 3 ? texture(source, uv).r : 0.5) : 1.0 / p.x;
  return vec4(m * p.xy, late, f > 0.0 && n > 1 ? 1.0 : 0.0);`,
  branches: `  if (n < 0) return a;
  else if (n < 3) { vec4 a = b; return a * 2.0; }
  else if (n < 6) return p;
  return vec4(float(n));`
};
const functions = {
  references: `float seed;
const vec2 WAVES[3] = vec2[3](vec2(1.0, 0.5), vec2(2.0, 0.25), vec2(4.0, 0.125));
float next() { seed = fract(seed * 7.31 + 0.17); return seed; }
void spin(inout vec2 v, in float angle, out float grown) {
  float c = cos(angle), s = sin(angle);
  v = mat2(c, s, -s, c) * v;
  grown = v.x + v.y;
}
float waves(float x) { float y = 0.0; for (int i = 0; i < WAVES.length(); i++) y += sin(x * WAVES[i].x) * WAVES[i].y; return y; }
float twice(float x) { x *= 2.0; return x; }
vec2 twice(vec2 x) { return x + x; }
vec4 customFragment(vec4 color, vec2 uv) {
  seed = uv.x;
  float first = next();
  float second = next();
  vec4 v = vec4(uv, first, second);
  float grown;
  spin(v.zy, 0.7, grown);
  return v + vec4(grown, waves(uv.x * 9.0), twice(uv));
}`,
  macros: `#define PI 3.14159265
#define ROT(a) mat2(cos(a), sin(a), \\
  -sin(a), cos(a))
#define SQR(x) ((x) * (x))
#if defined(PI) && SQR(3) > 8
#define SCALE 2.0
#else
#error unreachable
#endif
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 v = ROT(uv.x * PI) * (uv - 0.5);
  return vec4(v, SQR(uv.y) * SCALE, 1.0);
}`,
  hash: `uint mixBits(uint x) { x ^= x >> 16u; x *= 0x45d9f3bu; x ^= x >> 16; return x; }
float hash(ivec2 at) { return float(mixBits(uint(at.x) + 7919u * uint(at.y)) & 0xffffu) / 65535.0; }
vec4 customFragment(vec4 color, vec2 uv) {
  ivec2 cell = ivec2(uv * 16.0);
  return vec4(hash(cell), hash(cell + 1), hash(cell * 3), 1.0);
}`,
  pictures: `vec4 cross5(sampler2D from, vec2 uv, float far) {
  vec4 sum = texture(from, uv);
  sum += texture(from, uv + vec2(far, 0.0)) + texture(from, uv - vec2(far, 0.0));
  return (sum + texture(from, uv + vec2(0.0, far)) + texture(from, uv - vec2(0.0, far))) / 5.0;
}
vec4 customFragment(vec4 color, vec2 uv) {
  return cross5(source, uv, pixelSize.x * 2.0) + cross5(noise, uv, 0.01) * 0.25 + vec4(localPosition * 0.001, screenUv * 0.01);
}`
};

/** Shader inputs whose result covers one part of the language each. */
export const shaderCorpus2D = [
  ...Object.entries(values).map(([name, value]) => [name, `${HEAD}  return ${value};`]),
  ...Object.entries(bodies).map(([name, body]) => [name, HEAD + body])
]
  .map(([name, body]) => ({ name, fragment: `vec4 customFragment(vec4 color, vec2 uv) {\n${body}\n}` }))
  .concat(Object.entries(functions).map(([name, fragment]) => ({ name, fragment, textures: { noise: { wrap: 'repeat' } } })));
