# 2D 着色器效果

[English](README.md) | 简体中文

十三个 2D 游戏效果，每个是 [`effects`](effects) 里的一个文件、一个 `createShader2D`：受击闪白、武器流光、火焰燃烧、溶解、水面、冰冻、动态描边、能量护盾、传送门、法线光照、植被风动、UI 扫光和热浪扭曲。[`effects.json`](effects.json) 写着它们的中英文名、适合什么、什么时候别用、代价多大、参数从哪里调起。怎么选、怎么用、怎么修见[教程](../../knowledge-base/Cns/docs/shader-effects-2d.md)。

## 运行

```text
node tools/build.mjs
node tools/serve-canvas.mjs
```

在服务器打印的地址上打开 `/examples/shader-effects/index.html`。点一个画面就能调它的参数。`?backend=webgpu` 换成 WebGPU，`?lang=zh` 显示中文，`?effect=water` 只看一个效果。顶部的开关可以拿掉着色器，法线光照里的灯会跟着鼠标走。

## 检查

```text
node tools/shader-2d/check.mjs examples/shader-effects/effects/water.mjs
node examples/shader-effects/verify.mjs <Playwright 的 index.mjs> --output <目录>
```

第一条检查一个着色器。第二条用无头 Edge，在两种后端上给全部效果各画三个时刻，量出画面的差别，把 `result.json` 和拼图写进目录。查了哪些写在 [`verify.mjs`](verify.mjs) 开头。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `effects/*.mjs` | 效果。同样的内容也能直接当游戏的 `src/shaders/<名字>.ts` |
| `effects.json` | 清单，格式 `egret.shader-effects/1` |
| `thumbs/*.webp` | 每个效果一张小图，由 `verify.mjs --thumbs` 写出 |
| `scenes.mjs`、`main.mjs` | 各个画面，以及外面的页面 |
| `pictures.mjs` | 由图片算出的法线贴图，和用代码画的芦苇 |

画面借用了 `Wing/games` 里几款游戏的图：《五行照夜》《灯湾夜市》《一响千门》《一灯缀夜》《灯痕诗社》《冰下还声》《雾港借火人》和《云灯守望》。它们是本仓库自己的素材，由 AI 生图为这些游戏制作，许可是 Apache-2.0，每个文件都列在 `scenes.mjs`。法线贴图、芦苇和所有噪声都由代码生成。
