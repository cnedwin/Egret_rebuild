# 一页讲完这门语言

着色器是一个或两个函数，用 GLSL ES 3.00 的一部分来写。没有 `main`，不写版本行，也不写 `uniform` 行。

```glsl
vec4 customFragment(vec4 color, vec2 uv) { return color; }
vec2 customVertex(vec2 position, vec2 uv) { return position; }   // 要写 reach；要弯曲图片还要写 grid
```

| 名字 | 含义 |
| --- | --- |
| `color` | 引擎本来要画的颜色，已算上染色，没有乘 alpha |
| `uv` | 在对象自己的图上从 0 到 1，左上角起，图在图集里也一样；滤镜里是连同 padding 的整张画面 |
| `texture(source, uv)` | 对象自己的图，0 到 1 之外是透明的 |
| `texture(screen, screenUv)` | 对象后面已经画好的画面 |
| `time` | 游戏时钟的秒数 |
| `pixelSize` | `source` 一个像素在 `uv` 里的大小；图的尺寸是 `1.0 / pixelSize` |
| `localPosition` | 离设材质那个节点原点多远，用它的单位 |
| 自己的 | 参数和额外贴图，直接用声明的名字。`color` 类型读到的是 `vec3` |

`customVertex` 只能用 `time`、`pixelSize` 和参数。

在滤镜里，对象自己的一个单位换成 `uv` 是：

```glsl
vec2 unit = pixelSize / max(length(dFdx(localPosition)), 0.0001);
```

不用贴图、在每台设备上都一样的噪声：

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

换个写法：

| 不要写 | 改写成 |
| --- | --- |
| 给 `float` 写 `2` | `2.0` |
| `texture2D(source, uv)` | `texture(source, uv)` |
| `iTime`、`iResolution`、`gl_FragCoord` | `time`、`1.0 / pixelSize`、`screenUv` |
| `gl_FragColor = c;` | `return c;` |
| `struct`、`switch`、`do`、递归 | 变量、`if`、`while`、循环 |
| `x` 可能是负数时的 `pow(x, 2.0)` | `x * x` |
| `x = y = 1.0` | 分成两行 |

上限：参数 16 格（一个 `float` 和一个 `color` 共用一格），额外贴图 4 张，一个循环 256 次，一个像素合计 4,096 次。额外贴图和 `uniforms` 并排声明：`textures: { noise: { kind: 'data', wrap: 'repeat' } }`，用这个名字读：`texture(noise, uv)`。噪声、法线、遮罩贴图写 `kind: 'data'`，要重复的写 `wrap: 'repeat'`。额外贴图必须是整张图，不能是图集里的一块。
