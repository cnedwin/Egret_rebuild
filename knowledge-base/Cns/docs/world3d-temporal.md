# 时间抗锯齿，以及按三分之二大小画场景

[English](../../en/docs/world3d-temporal.md) | 简体中文

[World3D 渲染器](world3d.md)的 `renderer.postProcess.temporal` 把一个视图的多帧画面累积成一幅稳定的画面。头发、草、铁丝网和远处的栏杆不再闪，场景可以只按输出宽高的 50% 到 67% 绘制，最后的画面仍是输出的大小。它在 WebGPU 上工作。不设置就是关着的，没有它的渲染器画出来的和以前完全一样。

## 打开它

```js
import { createTemporalAA3D } from '@egret/engine/webgpu/world3d'; // also in webgl2/world3d

const temporal = createTemporalAA3D({ sharpness: 0.5 });
renderer.postProcess.enabled = true;
renderer.postProcess.temporal = temporal;
renderer.postProcess.renderScale = 0.67;
```

`renderScale` 为 1 时画面最稳，0.67 只着色 45% 的像素，0.5 只着色四分之一。随时可以改，已经累积的画面会留着。`temporal.enabled = false` 或 `postProcess.temporal = undefined` 让它停下，再设上就重新开始累积。它代替 `msaa` 和 `fxaa`：这两项在它工作时自动停下，不用另外关。`renderer.info.features.temporal` 说明这一项有没有生效，`renderer.info.internalWidth` 是实际绘制的宽度。

用 `preparePipelines` 之后，切换后的第一帧不用新建管线。每种状态都用它自己的设置预备：

```js
await renderer.preparePipelines(scene, camera);
await renderer.preparePipelines(scene, camera, undefined, { ...renderer.postProcess, temporal: undefined, renderScale: 1 });
```

## 镜头跳变时

```js
camera.setPosition(12, 1.7, -40);
temporal.reset(); // the next frame starts a new picture
```

每次切镜头都调用 `reset()`：换分镜、传送、进门到了另一个地方。不调用的话，前一个镜头会透出来好几帧。换另一台相机不用调用，因为每一对“相机加输出”都有自己的历史。同样的道理，一个视图要一直用同一个相机对象；每帧新建相机，就什么也累积不起来。停了很多帧、画布换了大小、设备丢失之后，画面会自己重新开始。

## 要多锐利

`sharpness` 从 0 到 1，是最后画面的锐化程度，开始时是 0.5，随时可以改。0.67 的静止画面接近全尺寸加 4 倍多重采样。镜头移动时会软一些，因为每帧给的样本比画面的像素少。看得出来时，就提高 `sharpness`，最高到 1。锐化后的像素不会超出周围颜色的范围，所以不会出现亮边，但它也只能补回一部分；提高 `renderScale` 补回得更多。

下面是例子在 1920 × 1080 时的数字，对照画面每个像素取 16 个样本。误差、闪烁和拖影的单位是 0 到 255 的亮度级，越小越好。细节是对照画面里细微明暗保留下来的比例，1 是全部保留。

| 量什么 | 4 倍多重采样 | 全部像素 | 67% | 50% | 67%，不用 `temporal` |
| --- | --- | --- | --- | --- | --- |
| 静止：误差 | 7.8 | 5.2 | 6.5 | 7.5 | 17.9 |
| 静止：细节 | 0.97 | 0.83 | 0.77 | 0.71 | 0.55 |
| 静止：闪烁 | 0 | 0.25 | 0.23 | 0.26 | 0 |
| 镜头慢慢移动：误差 | 7.8 | 9.0 | 12.1 | 14.0 | 17.8 |
| 镜头慢慢移动：细节 | 0.97 | 0.67 | 0.48 | 0.36 | 0.55 |
| 镜头慢慢移动：闪烁 | 3.0 | 3.7 | 4.4 | 4.9 | 8.0 |
| 全都在动：误差 | 7.9 | 10.2 | 12.8 | 14.4 | 18.4 |
| 全都在动：细节 | 0.97 | 0.61 | 0.49 | 0.41 | 0.55 |
| 全都在动：闪烁 | 1.6 | 1.3 | 1.4 | 1.6 | 2.5 |
| 跑过的人身后的拖影 | 4.5 | 4.8 | 7.3 | 10.0 | 11.9 |

镜头移动时，67% 保留的细节是 4 倍多重采样的一半，闪烁是不用 `temporal` 的 67% 的一半多一点。这时 `sharpness` 取 0、0.5、0.8、1，细节分别是 0.46、0.48、0.50、0.50。静止画面里的闪烁来自比一个像素还细的草叶。

## 它知道哪些移动

要找到一个像素上一帧在哪里，场景绘制时会写出每个表面移动了多少。

| 靠什么移动 | 能不能跟上 |
| --- | --- |
| 相机、节点、节点动画 | 能 |
| 骨骼、任意多个变形目标 | 能 |
| `InstancedMesh3D`，包括带骨骼、变形目标，以及用烘焙动画的人群 | 能，从实例第二次改动开始 |
| `createCustomShader3D` 的顶点钩子，时间从 `uniforms` 读 | 能 |
| 顶点钩子，时间从贴图读 | 知道它上一帧的数字，不知道贴图上一帧的内容 |
| 由程序每帧自己改写的顶点，如布料和绳子 | 只跟节点 |
| 广告牌和 GPU 粒子 | 只跟相机 |
| 玻璃、烟和其他能看穿的表面 | 跟它后面的东西 |

钩子不用改源码就能拿到上一帧的数字：渲染器会用上一帧的 `uniforms` 把它再跑一遍。材质自己的贴图按输出的精细程度读取，再细半级。钩子里自己采样的贴图不会这样；在那里用 `textureSampleBias` 加上 `log2(renderScale) - 0.5`，细节就一样了。

## 和其他设置一起用

- 累积画面时，场景不做多重采样。两样都要求时，`info.features.msaa` 是 `unavailable`。
- `toneMapped = false` 的材质在整条后期之后绘制，所以牌子和标记既不参与累积，也不会变软。有东西挡在前面时，遮挡的边是场景像素的粗细。
- 又小又快的火星会拖成短短的一抹。给它的材质设上 `toneMapped = false`，就能保持清楚；颜色会照原样显示，不再经过曝光和色调映射。
- 景深先把每一帧虚化，再参与累积，所以虚化的远景前面的细东西不会闪。
- 没有背景的场景保留透明，画到渲染目标或用 `alpha: true` 创建的画布都一样。
- 用 `autoClear = false` 叠在上面的第二个场景（比如拿着工具的手）会一起累积。它的 `background` 要留空，相机可以是同一个，也可以另用一个。
- `createScreenLayer3D` 放在场景后面的图片，在镜头移动时停在原处，按场景的大小绘制；放在场景上面的不受影响。
- 自己写的后期通道还在原来的位置运行：`scene` 在累积之前，`hdr` 和 `display` 在累积之后。
- `renderer.viewport` 可以用：分屏的每个视图各自累积。
- 后期开着时，渲染目标和画布一样会累积。只画一次的目标，在那次调用前后把 `temporal.enabled` 设成 `false`，因为单独一帧偏移过的画面没有平滑的边。
- `createWorld3DApp` 在 `quality: 'auto'` 时会自己打开后期。帧太慢时，它降低场景的大小，画布不变。
- `captureCubeTexture3D` 运行期间会关掉后期。这时画布画出来的帧没有后期，之后画面重新开始累积。
- WebGL2 不累积。场景仍按 `renderScale` 绘制再放大，和没有 `temporal` 时一样，`info.features.temporal` 是 `unavailable`，多重采样和 `fxaa` 在那里照常可用。原生播放器逐帧单独显示，并报告一次 `temporal-as-single-frames`。

## 耗时与范围

2560 × 1440 时两遍一共要 1.0 毫秒（画面静止）到 1.2 毫秒（全都在动），1920 × 1080 时是 0.6 到 0.7 毫秒。场景画多大几乎不影响这个数字，因为两遍处理的都是输出的像素。场景画小以后自己省下的时间用来抵这一项，每个像素越费时间，就越划算。

| 例子的整帧，每帧都等它做完 | 4 倍多重采样 | 全部像素 | 67% | 50% | 都不用 |
| --- | --- | --- | --- | --- | --- |
| 2560 × 1440 | 4.1 毫秒 | 4.3 毫秒 | 3.7 毫秒 | 3.7 毫秒 | 3.0 毫秒 |
| 1920 × 1080 | 3.3 毫秒 | 3.3 毫秒 | 3.0 毫秒 | 2.8 毫秒 | 2.5 毫秒 |

这些是中位数，量的时候机器还在做别的事。选大小之前，先量一量自己的场景。

例子 [`examples/open-world/temporal.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/temporal.mjs) 在同一个画面里切换 4 倍多重采样、全部像素、三分之二和一半。这里的数字都是 2026-12-30 在 Apple M4 Pro 的无头 Edge 159 里量的。其他浏览器、Windows 和其他显卡没有测试过。
