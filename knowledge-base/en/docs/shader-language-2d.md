# The 2D shader language

English | [简体中文](../../Cns/docs/shader-language-2d.md)

An effect for a 2D object is one function in a subset of GLSL ES 3.00. The engine reads it once into a checked tree and prints it as GLSL ES 3.00 for WebGL2 and OpenGL ES, as WGSL for WebGPU and as Metal for iOS and macOS. A mistake is found while reading, with its line, its column and what to write instead, and not by the driver of one player's phone.

This page describes the language. The reader and the printers are internal modules under `packages/engine/rendering/shader2d/`; [custom 2D shaders](custom-shaders-2d.md) describes `@egret/engine/shader2d`, the entry that takes a source and gives materials and filters.

## One function

```glsl
vec4 customFragment(vec4 color, vec2 uv) {
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  return vec4(mix(color.rgb, vec3(light), 0.8), color.a);
}
```

- `color` is what the engine would draw here: the picture with its tint. Return it to change nothing. The alpha of the object, and of what it is in, is multiplied after the function.
- `uv` runs from 0 to 1 over the object's own picture, from the top left, also in an atlas.
- Colours are the values on screen, 0 to 1, with straight alpha unless the shader says `alpha: 'premultiplied'`.

A second, optional function moves the corners of the object, in its own logical pixels:

```glsl
vec2 customVertex(vec2 position, vec2 uv) {
  float bend = (1.0 - uv.y) * sin(time * 2.0 + position.x * 0.02);
  return position + vec2(bend * 12.0, 0.0);
}
```

A corner is all it moves: a picture has four, a mesh has its vertices.

## What a function can read

| Name | Type | Meaning |
| --- | --- | --- |
| `source` | picture | The object's own picture: `texture(source, uv)`. Transparent outside 0 to 1. |
| `screen` | picture | What is already drawn behind the object: `texture(screen, screenUv)`. |
| `time` | `float` | Seconds of the game clock. |
| `pixelSize` | `vec2` | One pixel of `source` in `uv`. The size of the picture is `1.0 / pixelSize`. |
| `localPosition` | `vec2` | Logical pixels from the origin of the node with the material. Where `customVertex` moved a corner, the place it moved to. |
| `screenUv` | `vec2` | Place on the canvas, 0 to 1 from the top left. |

`customVertex` reads `time`, `pixelSize` and parameters only.

Parameters and extra pictures are declared beside the source and used by name, without a `uniform` line:

```js
const input = {
  name: 'Dissolve',
  uniforms: {
    progress: { type: 'float', value: 0, min: 0, max: 1 },
    edge: { type: 'color', value: 0xffaa33 }
  },
  textures: { noise: { wrap: 'repeat' } },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float n = texture(noise, uv * 2.0).r;
  if (n < progress) discard;
  float near = 1.0 - smoothstep(0.0, 0.08, n - progress);
  return vec4(mix(color.rgb, edge, near * step(0.001, progress)), color.a);
}`
};
```

Types are `float`, `vec2`, `vec3`, `vec4` and `color`. A `color` is given as `0xRRGGBB` and read as a `vec3`. Parameters fill 16 slots of four numbers, and there are up to four extra pictures, each with `wrap: 'clamp' | 'repeat'` and `filter: 'linear' | 'nearest'`.

## The syntax

- Types `float`, `int`, `uint`, `bool`, their vectors, `mat2`, `mat3`, `mat4`, and arrays with a constant length.
- `const` and changing globals, functions with `in`, `out` and `inout` parameters, functions of the same name with other types, and pictures as parameters.
- `if`, `for`, `while`, `break`, `continue`, `return`, `discard`, `? :`, all operators of GLSL, `color.rgb *= 2.0`, `v.xy = v.yx`.
- `#define` with and without parameters, `#if`, `#ifdef`, `#elif`, `#else`, `#undef`.
- The functions of GLSL ES 3.00 for angles, powers, rounding, `mod`, `mix`, `step`, `smoothstep`, vectors, comparisons and matrices, `inverse` of `mat2` and `mat3`, and `dFdx`, `dFdy`, `fwidth`.

`dFdx` grows to the right and `dFdy` downwards, as `uv` does. A local without a value is zero. A variable array index stays inside the array.

GLSL does not turn whole numbers into floats: write `2.0`, not `2`.

### Not part of the language

| Instead of | Write |
| --- | --- |
| `struct` | Separate variables. |
| `switch`, `do` | `if`, `while`. |
| Recursion | A loop. |
| `x = y = 1.0` inside an expression, `a[i++]` | The assignment on its own line. |
| `f() + 1.0` where `f` changes a global or discards | `float value = f();` first. |
| `texture2D(source, uv)` | `texture(source, uv)`. |
| `texelFetch`, `textureLod`, `textureSize` | `texture(source, (vec2(pixel) + 0.5) * pixelSize)`; every picture is read at full size. |
| `gl_FragCoord`, `iTime`, `iResolution` | `screenUv`, `time`, `1.0 / pixelSize`. |
| `gl_FragColor = …`, `void main()` | `return …` in `customFragment`. |
| `isnan`, `isinf` | Keep the value in range before the division or the root. |

## Loops and limits

A loop that counts with a constant start, end and step may run 256 rounds. Any other loop is stopped after 256 rounds, so a loop that never ends cannot hang a phone; one that visibly never ends is refused. A second condition, as in `i < 8 && s < 1.0`, does not change the count. Loops inside one another multiply, functions included, and one pixel may run 4096 rounds, so a `while` inside a `while` is refused: give one of them a constant end.

| Limit | Value |
| --- | --- |
| Source | 32 768 characters, 16 384 tokens after macros |
| Brackets and blocks inside one another | 48 |
| Operations inside one another in one expression | 192 |
| Functions | 128 |
| Elements of an array | 256 |
| Rounds of a loop, of all loops for one pixel | 256, 4096 |
| Reads of a picture for one pixel before a warning | 64 |
| Parameters | 16 slots of four numbers |
| Extra pictures | 4 |
| Findings reported for one source | 32 |

## Findings

A finding has `code`, `severity`, `stage`, `line`, `column`, `length` and `words`; `describeShaderDiagnostic2D(finding, 'en' | 'zh')` gives the sentence and the fix. An error stops the shader, a warning does not. Lines and columns count from 1 in the author's own text, before macros.

| Codes | Meaning |
| --- | --- |
| `SOURCE_TOO_LONG`, `TOO_COMPLEX`, `ARRAY_LENGTH` | Over a limit of the table above. |
| `CHARACTER`, `NUMBER`, `PREPROCESSOR`, `MACRO`, `UNEXPECTED` | The text cannot be read here. |
| `UNSUPPORTED` | GLSL, but not part of this language. |
| `UNKNOWN_NAME`, `UNKNOWN_FUNCTION`, `REDEFINED`, `DECLARE_PARAMETER`, `ENTRY` | A name is missing, taken, not in `uniforms` or `textures`, or the entry function is not there. |
| `INT_FOR_FLOAT`, `TYPE_MISMATCH`, `OPERATOR`, `ARGUMENTS`, `CONSTRUCTOR`, `SWIZZLE`, `SAMPLER_USE` | The types do not fit. |
| `INDEX`, `NOT_CONSTANT`, `NOT_FINITE` | A constant is out of range, missing, or a division by zero. |
| `NOT_ASSIGNABLE`, `ASSIGN_IN_EXPRESSION`, `CALL_POSITION` | Something is written where it cannot be. |
| `MISSING_RETURN`, `RECURSION`, `STAGE` | A function does not return, calls itself, or uses what its stage does not have. |
| `LOOP_FOREVER`, `LOOP_LIMIT`, `LOOP_TOTAL`, `LOOP_VARIABLE` | See the loops above. |
| `LEGACY_VERTEX`, `LEGACY_VARYING`, `LEGACY_SAMPLER`, `LEGACY_UNIFORM` | An Egret 5 filter that cannot be read; see below. |
| `DERIVATIVE_BRANCH`, `MANY_SAMPLES`, `LOW_PRECISION` | Warnings. |

## Filters of Egret 5

The sources of an Egret 5 `CustomFilter` are read as they are: a whole GLSL ES 1.00 fragment shader with `void main()`, `vTextureCoord`, `vColor`, `uSampler`, `uTextureSize` and its own uniforms.

```glsl
precision mediump float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform float amount;
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord) * vColor;
  gl_FragColor = vec4(mix(c.rgb, vec3(c.r + c.g + c.b) / 3.0, amount), c.a);
}
```

- The vertex shader may be left out, be the default one in any spelling, or scale and move the texture coordinates. One that moves the corners is refused with `LEGACY_VERTEX`; write that part as `customVertex`.
- Only `uSampler` has a picture. Uniforms may be `float`, `int`, `bool`, vectors and matrices, but not arrays. A declaration that nothing uses is ignored.
- Colours are premultiplied, as in Egret 5. Where `vTextureCoord` starts and ends depends on how the object is drawn: [the rules](custom-shaders-2d.md#egret-5-filters).
- Everything is computed in `highp`. A shader that asked for less gets the warning `LOW_PRECISION`.

## The same picture everywhere

Constants are computed while reading and printed with the same digits, `round` goes to the even neighbour, `mod` and a falling `smoothstep` are written out, and derivatives have one direction. Some differences between graphics chips remain:

- `fract(sin(x) * 43758.5453)` magnifies the last digit of `sin`. Use a noise picture where the pattern matters.
- `pow` of a negative number and `sqrt` of one have no value. Write `pow(abs(x), 2.0)` or `x * x`.
- Values far above 1 lose digits after some hours of `time`. Keep them small with `fract(time * speed)`.

## Checks

`tests/rendering/shader2d-language.test.mjs` and `shader2d-parameters.test.mjs` state the accepted syntax, the place of every finding and the printed texts. `tests/fixtures/shader2d-browser.mjs` is run by hand: it compiles 12 effects, 4 filters and 40 small shaders in a real browser, draws them with WebGL2 and WebGPU into float pictures and compares every pixel, also with the author's own text compiled by the browser. On 2026-12-24, in headless Edge on an Apple M4 Pro, the author's text and the printed GLSL gave the same 8-bit colours except where `round` met an exact half. WebGL2 and WebGPU differed by one step in one channel of one pixel. Phones, other graphics chips and other browsers were not run.
