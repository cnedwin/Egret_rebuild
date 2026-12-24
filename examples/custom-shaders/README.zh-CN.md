# 自定义 2D 着色器

[English](README.md) | 简体中文

二十九个格子，每格演示 `@egret/engine/shader2d` 的一种用法：染色、每个对象自己的参数、透明度、额外的图片、存数值的图片、位置、坐标、带留边的滤镜、读取旁边像素的滤镜、半透明父节点下的两个滤镜、白鹭 5 的 `CustomFilter`、时间、会移动的角、运行时更换源码、五种混合方式、额外图片在两个像素之间的取值、画布边上的滤镜、读取已画内容的着色器、弯曲的图片，以及写错的着色器。

其余的格子左右各画一份：左边照常画，右边用一个只把红变绿、绿变蓝、蓝变红的着色器画。内容有图集里旋转并裁过边的一块、九宫格、网格、文字、形状，以及在模糊之前、连成一串和互相嵌套的滤镜。

## 运行

```text
node tools/build.mjs
node tools/serve-canvas.mjs
```

在服务器打印的地址上打开 `/examples/custom-shaders/index.html`。加上 `?backend=webgl2` 或 `?backend=webgpu` 可以选择后端。

## 核对

```text
node examples/custom-shaders/verify.mjs <Playwright index.mjs 的绝对路径> [webgl2|webgpu|both] [<截图目录>]
```

每个案例都写明某个像素应该是什么颜色：用算式给出，或者由左半边的对应像素得出。案例在 `main.mjs` 和 `drawing-cases.mjs` 里。核对脚本在每格读 64 个点，逐点比较，允许相差 3（满值 255）。它还会换上一段有错的源码，画面必须不变；再换上正确的源码，画面必须更新。写错的着色器无论画了多少帧，都只能告知一次。不支持自定义着色器的 Host 上，各格显示原图，脚本会指出哪些不对。

说明见[自定义着色器参考](../../knowledge-base/Cns/docs/custom-shaders-2d.md)。
