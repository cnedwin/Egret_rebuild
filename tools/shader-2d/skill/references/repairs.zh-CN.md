# 修复

## check.mjs 的提示

| 代码 | 怎么做 |
| --- | --- |
| `UNKNOWN_NAME`、`DECLARE_PARAMETER` | 把名字写进 `uniforms` 或 `textures`，或改正拼写 |
| `UNKNOWN_FUNCTION`、`UNSUPPORTED` | 提示里写了该怎么写。这门语言没有 `textureLod`、`texelFetch`、`isnan` |
| `INT_FOR_FLOAT`、`TYPE_MISMATCH`、`CONSTRUCTOR` | `2` 写成 `2.0`；用 `vec3(value)` 变宽；用 `.rgb` 变窄 |
| `MISSING_RETURN`、`ENTRY` | 函数的每条路都要返回；函数名是 `customFragment` 或 `customVertex` |
| `STAGE` | 顶点函数不能读贴图、`localPosition`、`screenUv` |
| `LOOP_TOTAL`、`LOOP_FOREVER` | 用常量上限，减少次数，不要在循环里再套没有上限的循环 |
| `MANY_SAMPLES` | 警告。取样超过 64 次，少取几个方向 |
| `DERIVATIVE_BRANCH` | 警告。在 `if` 之前算好 `dFdx`、`fwidth`，里面只用结果 |
| `SHADER2D_INPUT_INVALID` | 提示写明了字段。写了 `vertex` 就要写 `reach` |
| `PARAMETER_HINTS` | 建议。补上 `min`、`max`、`step` 和两种语言的 `label` |
| `FILE_NOT_READ` | 文件运行时出错。着色器文件只导入 `@egret/engine/shader2d`，不做别的事 |
| `NO_SHADER` | 文件里没有调用 `createShader2D` |

## 画面不对

| 看到什么 | 怎么做 |
| --- | --- |
| 没有变化 | 对表示进度的参数用 `--sweep`。在游戏里看 `node.material` 有没有设、`shader.state` 是不是 `ready` |
| 火苗或光晕被直线切断 | 加大滤镜的 `padding` |
| 角色外圈有黑边 | 返回没有乘 alpha 的颜色；混合时用了乘过的，最后要除回去 |
| 图是空的地方有颜色 | 自己的 alpha 要乘 `color.a`，或直接返回 `color.a` |
| 光晕里有一圈圈台阶 | 用噪声把每一步错开，或多取几步 |
| 整片发白 | 用 `c + (1.0 - c) * light` 往亮处靠，不要直接相加 |
| 噪声像沙子 | 格子比像素还小：除以更大的数 |
| 花纹在关节处断开 | 用 `localPosition` 代替 `uv`，材质设在容器上 |
| 角色的每个部件各自溶解或结冰 | `uv.y` 在每张图里都从头开始：高度改用 `localPosition.y` 算，或把 `upward` 设为 0 |
| 读 `screen` 的地方发黑，或是较早的画面 | 一帧里复制屏幕超过 16 次：把读屏的对象挨着画 |
| 花纹大得离谱 | 设材质的节点缩放过：设到没有缩放的容器上 |
| 热浪或水面露出矩形的边 | 让偏移在 `uv` 的边缘减到零 |
| WebGPU 的边缘不一样 | 用 `fwidth(uv)`，不要对算出来的值取 `fwidth` |
| `check.mjs` 通过，驱动却拒绝 | `shader.messages` 里有一行 `DRIVER`。把那里的长表达式拆开，并把源码报给引擎 |

游戏运行时，`shader.state` 和 `shader.messages` 说明着色器的状态，被拒绝的会向游戏的 `onWarning`（Engine 是 `onDiagnostic`）报告一次。被拒绝的着色器不会让游戏停下，对象按没有它的样子画。
