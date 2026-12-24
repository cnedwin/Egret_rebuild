---
name: shader-2d
description: 适用于白鹭 2D 游戏里图片、文字和界面的效果：受击闪白、武器流光、火焰、溶解、冰冻、动态描边、护盾、传送门、水面、热浪、法线光照、风动、UI 扫光，以及自定义 2D 着色器报错或不好看的时候。先判断该不该用着色器，再编写、检查、预览、修复和优化。
---

# 白鹭 2D 着色器

按这个顺序做：判断、编写、检查、预览、看图、修复、优化。命令需要 Node 和 7.5 或更新的 `@egret/engine`。预览还需要已安装的浏览器和 Playwright，它不下载任何东西。

下面的 `<tool>` 指这个目录的上一级：在引擎仓库里是 `tools/shader-2d`，在 `create-egret` 新建的游戏里是 `.egret/tools/shader-2d`。命令在项目根目录运行。

## 1. 判断

| 游戏想要 | 用什么 |
| --- | --- |
| 置灰、变暗、染色；一下子整片变色的闪光 | `renderEffect.colorMatrix`、tint、双色 `sharedMaterial` |
| 不动的描边、发光、投影 | `renderEffect` 的 `outline`、`glow` |
| 重叠处更亮 | `blendMode` 的 `'add'`、`'screen'` |
| 普通淡出 | 缓动 `alpha` |
| 火星、烟、落叶，一切会飞走的东西 | 粒子 |
| 换姿势、换表情 | 骨骼、网格或序列帧 |
| 渐渐褪去的闪白、流光、溶解、冰冻、护盾、传送门、法线光照、UI 扫光 | 着色器，当**材质** |
| 画在角色外面的：火苗、会流动的描边 | 着色器，当**滤镜** |
| 会折射、有倒影的水，热浪 | 读取 `screen` 的材质，数量要少 |
| 风里的草、树、挂灯 | **顶点**函数 |

不要用大图序列、给每种状态各存一份图、或每帧改写像素来做这些效果。

## 2. 从最接近的效果开始

`<tool>/../../examples/shader-effects` 里有十三个做好的效果。先读 `effects.json`：每个适合什么、什么时候别用、代价多大、参数从哪里调起。把最接近的文件复制成 `src/shaders/<名字>.ts` 或 `.mjs`，在它上面改。选哪一个见[效果库指引](references/effects.zh-CN.md)。

## 3. 编写

一个文件只写一个 `export const`，不带类型标注：

```js
import { createShader2D } from '@egret/engine/shader2d';

export const flash = createShader2D({
  name: 'flash',
  uniforms: {
    amount: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tone: { type: 'color', value: 0xffffff, label: 'Color / 颜色' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(mix(color.rgb, tone, amount), color.a);
}`
});
```

- 动笔前先读[语言说明](references/language.zh-CN.md)：它是 GLSL ES 3.00 的一部分，有自己的名字。
- 返回看到的颜色，`alpha` 单独给，两者不要相乘。材质里要保留 `color.a`。
- 三到七个参数，每个都有好看的默认值、范围、步长和中英文名。
- 时间只用 `time`。不要从 JavaScript 传随机数，这样每一帧都能重画出来。
- 角色由几个部件拼成时，花纹按 `localPosition` 算，材质设在容器上。

## 4. 检查

```text
node <tool>/check.mjs src/shaders/flash.ts --lang zh
```

它把着色器转成 WebGL2、WebGPU 和 Metal 三种。写错的地方按 `文件:行:列` 报出，带代码和改法。全部正确时退出码是 0。`--json` 给程序读。先修第一条，后面几条常常是它引起的。见[修复](references/repairs.zh-CN.md)。

## 5. 预览并看图

```text
node <tool>/check.mjs src/shaders/flash.ts --preview out/shaders --sweep amount --picture assets/hero.png
```

它画出 `flash-webgl2.png`：最左是不带着色器的样子，后面是三个时刻。**一定要打开图看。** 命令只会量，看不出难看。

- `--sweep amount` 让一个参数从 `min` 往上走：三分之一、三分之二、`max`。带进度的效果必须用它。
- `--set tone=0xff8800 --set width=4` 设其他参数。`--at 0.2,0.8,2` 选时刻。
- 滤镜用 `--as filter --padding 48`。画面全由自己画的着色器用 `--picture white`。
- `--texture normals=assets/hero-normal.png` 给额外贴图，不给就用柔和的噪声。
- `--backend both` 把 WebGPU 也画一遍。收工前至少做一次。

对着图问：

1. 玩家能不能在半秒内看懂它的意思？
2. 效果最强的时候，还认得出是谁吗？
3. 有没有生硬的截断线、黑边，空的地方有没有颜色？
4. 三个时刻是否不同？会重复的效果，结尾能不能接回开头？
5. 和美术合不合：颜色、笔触粗细？

一次只改一处，再画一遍对比。一般三轮就够。

## 6. 放进游戏

```js
const material = createShaderMaterial2D(scope, { shader: flash });
await prepareShaders2D(game, [material]);       // 加载时做；Host 不支持自定义着色器时会拒绝
enemies.material = material;                    // 大家共用一个材质
enemy.setShaderParameter('amount', 1);          // 只改其中一个
boss.filters = [createShaderFilter2D(scope, { shader: burning, padding: 56 })];
gate.material = createShaderMaterial2D(scope, { shader: portal, textures: { beyond: await game.loadTexture(url) } });
```

`game` 是 `createBrowserGame` 或 `play` 得到的游戏，`scope` 就是 `game.scope`；用 `play` 时写 `game.browser.loadTexture`。滤镜要开 `effects: true`，`play` 已经开好。着色器写错时，游戏的 `onWarning` 会收到一次。

到真实游戏里试这个效果出现的那一刻：第一次、第二次、重开以后。用完把材质设回 `null`。

## 7. 优化

效果用在很多对象上、盖住大半个屏幕，或游戏要上手机时，读[速度](references/speed.zh-CN.md)。简单说：能用材质就不用滤镜，共用一个材质，图放一张图集，少读 `screen`，取样次数够用就好。

## 完成

汇报文件在哪、设在什么对象上、游戏要动哪些参数、`check.mjs` 输出了什么、看过哪张图。没试过的设备要写明。
