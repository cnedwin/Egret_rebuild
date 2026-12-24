# 自定义 2D 着色器

[English](README.md) | 简体中文

三十个格子，每格演示 `@egret/engine/shader2d` 的一种用法：染色、每个对象自己的参数、透明度、额外的图片、存数值的图片、位置、坐标、带留边的滤镜、读取旁边像素的滤镜、半透明父节点下的两个滤镜、白鹭 5 的 `CustomFilter`、时间、会移动的角，运行时更换源码、每一种混合方式、用预乘颜色加光、会重复的额外图片、画布边缘的滤镜、读取身后画面的着色器和滤镜；另有图集区域、九宫格、网格、文字和带遮罩的模糊，各画两遍，一遍不带着色器，一遍带。

## 运行

```text
node tools/build.mjs
node tools/serve-canvas.mjs
```

在服务器打印的地址上打开 `/examples/custom-shaders/index.html`。加上 `?backend=webgl2` 或 `?backend=webgpu` 可以选择后端；`&space=linear` 按光来混合颜色，`&sampling=hardware` 让 WebGL2 的纹理单元来做图片过滤。

## 核对

```text
node examples/custom-shaders/verify.mjs <Playwright index.mjs 的绝对路径> [webgl2|webgpu|both] [<截图目录>]
```

每个案例都在 `main.mjs` 里用算式写明某个像素应该是什么颜色，或者写明它等于不带着色器的同一个对象换过通道后的颜色。核对脚本在每格读 64 个点，逐点比较，允许相差 3（满值 255）。它还会换上一段有错的源码，画面必须不变；再换上正确的源码，画面必须更新。它画 1,000 个各有参数的字，数一数绘制次数。在 WebGL2 上，它还会让上下文丢失再恢复，之后每一格都必须重新正确。不支持自定义着色器的 Host 上，各格显示原图，脚本会指出哪些不对。

说明见[自定义着色器参考](../../knowledge-base/Cns/docs/custom-shaders-2d.md)。
