# 反射、自动曝光、调色表和运动模糊

[English](../../en/docs/world3d-post-effects.md) | 简体中文

`renderer.postProcess` 有四项给大型写实世界用的设置，和 [World3D](world3d.md) 的内置效果、[自己写的处理](world3d-post-passes.md)放在同一条链里。四项默认都不开，不开时画面和耗时都不变。这一页也说明自己写的处理怎样读一整块数。

```js
import {
  bakeColorLut3D, createAutoExposure3D, createColorGrade3D, createMotionBlur3D, createScreenReflections3D
} from '@egret/engine/webgpu/world3d';

const post = renderer.postProcess;
post.enabled = true;
post.reflections = createScreenReflections3D({ maxRoughness: 0.5 });
post.autoExposure = createAutoExposure3D({ min: 0.4, max: 3 });
post.lut = createColorGrade3D({ lut: bakeColorLut3D((out, r, g, b) => { out[0] = r * 1.05; out[1] = g; out[2] = b * 0.95; }) });
post.motionBlur = createMotionBlur3D();

post.motionBlur.enabled = false; // 先跳过，改回 true 再画
```

| 设置 | WebGPU | WebGL2 | 要读什么 |
| --- | --- | --- | --- |
| `reflections` | 有 | 没有 | 深度、法线 |
| `autoExposure` | 有 | 能画浮点画面时有 | 画面 |
| `lut` | 有 | 有 | 画面 |
| `motionBlur` | 有 | 没有 | 深度、移动 |

`@egret/engine/webgl2/world3d` 里有同样的名字，游戏只写一遍。`renderer.info.features` 会说明上一帧有没有画上每一项：`active` 或 `unavailable`。没有的那一项会被略过，画面照常画出。

设置在任何一帧都能改。开关不会重建渲染器。在 WebGPU 上，开着时调用一次 `await renderer.preparePipelines(scene, camera)`，关掉再调用一次，两种状态要用的着色器就都提前编译好了。在 WebGL2 上，同样的调用提前备好场景的程序，效果自己的程序在它的第一帧备好。

## 从画面里取反射

`createScreenReflections3D` 用一半的宽高，让每处光滑表面的反射光线沿着画面的深度往前走，取碰到的颜色。这个颜色替换掉那里的环境反射；找不到时保留环境反射。场景用了[间接光](world3d-indirect-light.md)时，替换或保留的是探针给出的反射。

| 选项 | 默认 | 含义 |
| --- | --- | --- |
| `intensity` | 1 | 找到的反射替换环境反射的比例 |
| `maxRoughness` | 0.6 | 粗糙到这个程度就只反射环境，之前逐渐淡出 |
| `maxDistance` | 60 | 光线最远找多远，世界单位 |
| `thickness` | 0.4 | 物体在可见的那一面后面算多厚 |

只有画面里有的东西才能被反射：相机背后、画面边缘以外、被挡住的都没有。反射靠近这些地方时会淡出。它需要透视相机和受场景光照的材质；用正交相机时 `features.reflections` 写 `unavailable`，画面和没开时一样。[水面](world3d.md)自己画倒影，不经过这里，写深度的玻璃也不经过。带光照贴图的表面不用间接光的探针，那里可能略暗。

烟、软粒子这类不写深度的透明物，这项效果看不见：它们后面光滑地面的倒影会画到它们上面，和没有它们时一样强。浓烟不要挡在湿地面和镜子前面，或者挡住时调低 `intensity`。

`environmentIntensity` 较低或者 `occlusionMap` 较暗的材质，只退回自己画过的那部分环境反射，精度是 1/15；画面里找到的反射照样整份显示。这个份额和 `sceneRoughness` 存在同一个数里，所以粗糙度的误差在 1/64 以内。

## 自动曝光

`createAutoExposure3D` 用对数刻度测画面的平均亮度，再乘一个倍数，让中灰显示成中灰。泛光和色调映射都用乘过的画面，`postProcess.brightness` 仍然再乘一次。`renderer.exposure` 只在 `postProcess` 关着时起作用。

| 选项 | 默认 | 含义 |
| --- | --- | --- |
| `min`、`max` | 0.25、4 | 倍数的下限和上限 |
| `compensation` | 0 | 另加几档：1 是亮一倍 |
| `brightTime`、`darkTime` | 0.35、1.2 | 走到亮处、走到暗处时，完成大部分变化要几秒 |
| `centerWeight` | 0.5 | 画面中间比四角多算多少 |
| `fixed` | 无 | 只乘这个数，不测量 |

每个视图各自适应，一个视图就是一台相机加上它画进的目标。切镜头或瞬移之后调用 `cut()`，下一帧就直接用新的曝光。需要每次画面都一样时用 `fixed`。

## 调色表

`parseCubeLut3D(text, { name })` 读 `.cube` 文件，每边 2 到 65 格；`bakeColorLut3D` 用一个函数做表；`createColorLut3D({ size, data })` 接收一串数，红色变化最快。`createColorGrade3D({ lut, next, blend, intensity })` 决定画面经过哪张表；`blend` 从 `lut` 过渡到 `next`，例如从白天到黄昏。

表处理的是成品颜色：色调映射和 sRGB 编码之后，0 到 1。给对数素材做的表不适用。改了 `lut.data` 之后调用 `lut.touch()`，不用时调用 `lut.dispose()`；已释放的表不再影响画面。

## 运动模糊

`createMotionBlur3D` 按上一帧以来走过的路把移动的东西抹开，物体移动和相机移动都算。它适合过场和高速移动，游戏不要求就不开。`shutter` 默认 0.5，是一帧里快门打开的比例；`maxLength` 默认 0.02，用画面高度的比例限制抹开的长度。切镜头或瞬移之后调用 `cut()`，每个视图的下一帧就不抹开。

## 给自己写的处理一整块数

`createPostPass3D` 的 `uniforms` 有 64 个数。`data` 最多 1,024 个，是一个 `Float32Array`，长度在创建时定下来。随时可以往里写，下一帧就按新的画。两个后端的着色器都用 `postData(i)` 一次读四个，超出末尾得到零：

```js
const tints = new Float32Array(16 * 4);
const lines = createPostPass3D({
  key: 'tint', stage: 'scene', data: tints,
  wgsl: `fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let far = clamp(sceneDepth(uv) / 8.0, 0.0, 15.0);
    return color * mix(vec3f(1.0), postData(i32(far)).rgb, postData(i32(far)).w);
  }`
});
```

这里的数保持原样，贴图则会舍入到 8 位。着色器用了 `postData` 却没给 `data`、给了空的或别的数组，报 `WORLD3D_INPUT_INVALID`；超过 1,024 个数，报 `WORLD3D_BUDGET`。

[轮廓线例子](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/outline.mjs)用深度和法线画线，各个距离的线条颜色放在 `data` 里。这类处理请放在 `scene` 阶段：时间抗锯齿和放大会把线条和画面一起变平滑。放在 `display` 阶段，线条和输出一样细，但相机每移动不到一个像素，线条也会跟着跳。

## 一并要注意的

反射、运动模糊，以及自己写的处理里用到 `sceneNormal` 或 `sceneVelocity`，都要读法线或移动，这时多重采样会关掉，`features.msaa` 写 `unavailable`。请配合 FXAA 或时间抗锯齿使用。从项目打包的原生游戏不画这四项，其余设置照常。

效果关掉 60 帧后归还它的画面；一个视图 240 帧没有画，归还为它保存的内容。设备丢失以后全部重新建立。

## 开销

下表是 `examples/open-world/reflections.mjs` 整帧耗时的中位数，单位毫秒。场景和输出尺寸相同，泛光和 FXAA 都开着，2026-12-30 在 Apple M4 Pro 的无头 Edge 上测得：

| 打开什么 | WebGPU 1920×1080 | WebGPU 2560×1440 | WebGL2 1920×1080 | WebGL2 2560×1440 |
| --- | --- | --- | --- | --- |
| 四项都不开 | 1.0 | 1.5 | 2.6 | 4.9 |
| 反射 | 2.0 | 2.9 | 没有 | 没有 |
| 自动曝光 | 1.0 | 1.5 | 2.7 | 5.1 |
| 调色表 | 1.0 | 1.6 | 2.6 | 5.0 |
| 以上三项 | 2.2 | 3.2 | 2.7 | 5.1 |
| 只开运动模糊 | 1.4 | 2.7 | 没有 | 没有 |

机器上同时有别的任务，每种设置 WebGPU 轮流测六遍、WebGL2 三遍，取中间值，各遍之间最多差 1.3。独立显卡、Windows、手机和其他浏览器没有测过。`examples/open-world` 里的 `reflections`、`exposure`、`motion-blur`、`outline` 分别演示这些效果，都带开关。
