# The language in one page

A shader is one or two functions in a part of GLSL ES 3.00. There is no `main`, no version line and no `uniform` line.

```glsl
vec4 customFragment(vec4 color, vec2 uv) { return color; }
vec2 customVertex(vec2 position, vec2 uv) { return position; }   // needs reach, and grid to bend a picture
```

| Name | Meaning |
| --- | --- |
| `color` | What the engine would draw, tint included, not multiplied by alpha |
| `uv` | 0 to 1 over the object's own picture, from the top left, also inside an atlas; of a filter, over the whole picture with its padding |
| `texture(source, uv)` | The object's own picture; transparent outside 0 to 1 |
| `texture(screen, screenUv)` | What is drawn behind the object |
| `time` | Seconds of the game's clock |
| `pixelSize` | One pixel of `source` in `uv`; the picture is `1.0 / pixelSize` large |
| `localPosition` | Units of the node that has the material, from its origin |
| your own | Parameters and extra pictures by the names you gave them. A `color` is a `vec3` |

`customVertex` can use `time`, `pixelSize` and parameters only.

One of the object's own units as a step in `uv`, in a filter:

```glsl
vec2 unit = pixelSize / max(length(dFdx(localPosition)), 0.0001);
```

Noise that is the same on every device, without a picture:

```glsl
float random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float top = mix(random(cell), random(cell + vec2(1.0, 0.0)), f.x);
  float bottom = mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), f.x);
  return mix(top, bottom, f.y);
}
```

Write differently:

| Not | But |
| --- | --- |
| `2` for a `float` | `2.0` |
| `texture2D(source, uv)` | `texture(source, uv)` |
| `iTime`, `iResolution`, `gl_FragCoord` | `time`, `1.0 / pixelSize`, `screenUv` |
| `gl_FragColor = c;` | `return c;` |
| `struct`, `switch`, `do`, recursion | Variables, `if`, `while`, a loop |
| `pow(x, 2.0)` where `x` may be negative | `x * x` |
| `x = y = 1.0` | Two lines |

Limits: 16 vectors of parameters (a `float` and a `color` share one), 4 extra pictures, 256 turns of a loop and 4,096 for a pixel. Extra pictures are declared beside `uniforms`, `textures: { noise: { kind: 'data', wrap: 'repeat' } }`, and read by that name: `texture(noise, uv)`. A picture of noise, normals or masks is `kind: 'data'`; one that repeats is `wrap: 'repeat'`. Extra pictures are whole pictures, never a part of an atlas.
