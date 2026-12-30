# 间接光：屋里会暗，也会染上墙的颜色

[English](../../en/docs/world3d-indirect-light.md) | 简体中文

[World3D 场景](world3d.md)给每个受光表面同样的环境光，所以屋里和院子一样亮。`scene.indirectLight` 换成与位置有关的光：探针记下每个角落能看到多少天空、周围表面反射回来什么光；房间的照片则用在光滑表面的反射里。没有设置它的场景，用的着色器和以前一样。

```js
import { IndirectLight3D, LightProbeVolume3D, ReflectionProbe3D, startLightProbeBake3D } from '@egret/engine/world3d';
import { bakeInBackground3D } from '@egret/engine/webgpu/world3d';

const house = new LightProbeVolume3D({ min: [-5, 0, -3], max: [5, 3, 3], spacing: 0.5 });
const light = new IndirectLight3D();
light.volumes.push(house);
light.reflectionProbes.push(new ReflectionProbe3D({ min: [-5, 0, -3], max: [-0.1, 3, 3] }));
scene.indirectLight = light;
await bakeInBackground3D(startLightProbeBake3D(house, scene, { suns: sunPath }));
```

烘好的光在 20 帧内渐渐出现。[示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/indirect-light.mjs)是一座小房子，每一部分都有开关。

## 光照探针

`LightProbeVolume3D` 是一个装着探针网格的盒子，要把墙和地面包进去。室内 `spacing` 取门宽的一半左右，室外取 1.5 到 3 米。几个盒子重叠时用 `light.volumes` 里靠前的，所以细的放前面。`yaw` 让网格和房子对齐：房子斜放在网格里时，墙要厚四倍才不漏光。

`startLightProbeBake3D` 从每个探针射出光线，返回一个 `BakeTask3D`：`finish()` 一次做完，`step(milliseconds, now)` 做一段，`bakeInBackground3D` 每帧做 1.6 毫秒。做完之前画面不变。

| 选项 | 用途 |
| --- | --- |
| `suns` | 要烘的太阳方向。沿太阳真正走的路线给几个；默认的 15 个方向覆盖整个天空，在相距很远的两个之间过渡时，可能在照不到太阳的地方留下淡淡的光斑 |
| `rays` | 默认 128，最多 1,024，时间随它增长。只靠一小块阳光照亮的暗屋子，光线少时墙上会有柔和的斑块，这种屋子用 1,024 |
| `filter`、`layerMask` | 不参加烘焙的东西：门、会动的物体、薄叶子，以及比探针间距小的摆设。落进小摆设里的探针只在它的一侧可信，会在上面显出一条边。带骨骼的和透明的网格总是不参加。`Lod3D` 和地形按最细的一级烘焙，与相机在哪里无关；`MassInstances3D` 用最粗的模型，每一份都算 |
| `albedo` | 材质反射光的颜色。引擎自己持有的像素能直接读；浏览器解码的图片用 `pictureAlbedo3D` 读 |

`house.toBytes()` 给出文件内容，`LightProbeVolume3D.fromBytes(bytes)` 得到不用再烘的盒子。文件里每个探针 136 字节，每个太阳方向再加 24 字节。

## 白天和夜晚

烘焙把天空和每个太阳方向分开保存，它们变化时不用重烘。探针从场景的环境图、环境光和半球光取天空，从平行光取太阳。这些变化后，每帧重新照亮 `light.probesPerFrame` 个探针，默认 4,096 个。太阳落到地平线以下时，它的光也从探针里退出去，除非烘过那下面的方向。点光和聚光不进探针，仍然直接照亮表面。

天空必须读得出来。环境图只在浏览器手里时，`light.skyKnown` 是 `false`，探针里就没有它的光。按下一节制作环境图，或者设置 `light.skyLight`，它是一个 `SkyLight3D`。

## 比白色更亮的天空

`createHdrCubeTexture3D(parseRgbe3D(bytes), { size: 256 })` 把全景图（这里是 `.hdr` 文件）变成半浮点环境图，每一级粗糙度都已经模糊好。反射因此保留太阳和灯的亮度，而 8 位图到白色就停了。已经用平行光当太阳时，传 `maxValue: 8`，否则图里的太阳会把场景再照一遍。`startHdrCubeTexture3D` 分段做同样的事。两个后端都能用，也不需要 `indirectLight`。

## 反射探针

`ReflectionProbe3D` 从盒子中央或 `position` 给房间拍照，再按墙的位置校正，窗户就倒映在它真正的地方。`min` 和 `max` 放在墙的内侧。列表里最多 16 个。盒子重叠时先用 `priority` 高的，再用小的；`fade` 是一个让位给下一个的距离。

渲染器每帧画一张照片的一面，或者 `light.facesPerFrame` 面，画完就停。一张照片有六面。它会跟着探针周围的光变亮变暗，但内容不变：家具挪动后，或者太阳走得够远时，调用 `probe.touch()`。每个光照探针都跟上太阳以后才开始拍，拍完之前显示旧的；不要每帧都调，隔的时间要比拍一张长。只有点光或聚光照得到的房间，照片保持拍下时的亮度。白天的光也照得进来的房间，照片里灯的光会随天色一起变暗，所以天黑时和开关灯之后也要调用 `touch()`。`light.picturesLeft` 是还缺几张。`layerMask` 决定照片里不出现什么。

`light.pictureSize` 是一面的边长，默认 128，这时一张占 1 MB；每翻一倍，占用变成四倍。

## 关掉和打开

`light.enabled = false` 画场景原来的环境光，烘好的和拍好的都留着。着色器不变，所以来回切换都不编译。加载场景时设置 `scene.indirectLight`，游戏中用 `enabled`。把它从场景里拿掉，会换回没有它时的管线，显卡上的内存在再画 1,800 个视图之后释放。

`renderer.info.features.indirectLight` 在它起作用时是 `active`；WebGL2 里是 `unavailable`，画原来的环境光。打包的原生游戏也这样画，并报告 `light-probes-as-ambient`。烘焙要在打包时做，不要放在游戏里：那里没有 `bakeInBackground3D`。

## 开销

探针在每个受光表面的片元着色器里读取，所以开销跟着像素数走。在 Apple M4 Pro 上，示例的红屋在 1920 × 1080 用原来的环境光约 0.5 毫秒显卡时间，加探针 1.0 毫秒，再加反射探针 1.1 毫秒；2560 × 1440 时是 0.95、1.8 和 2.0 毫秒。笔记本上的 RTX 5090 限在 55 瓦（最高 175 瓦）时，这个分辨率下不用探针 0.5 毫秒，两种探针都用 2.5 毫秒。最省的办法是调小 `postProcess.renderScale`。`probesPerFrame` 和 `facesPerFrame` 把变化带来的工作分到更多帧里，两者都不改变静止的画面。

上面那个盒子有 3,105 个探针，在 Apple M4 Pro 上烘焙要 0.75 秒的计算，用 1,024 条光线是 4.0 秒。重新照亮 4,096 个探针要 0.4 毫秒。第一帧最多一次照亮 32,768 个探针。

## 限制

- 一个场景最多 8 个盒子、262,144 个探针。每个探针在显卡上占 64 字节；烘焙时不传 `suns`，按 15 个太阳算，内存里约占 550 字节，具体看 `volume.byteLength`。
- 墙比间距的十分之一还薄会漏光；墙斜着穿过网格时，薄于间距的 0.4 倍就会漏，最先出现在房间的墙角。用 `yaw` 把盒子转正，烘焙时用加厚的替身模型，或者把探针放密。
- 探针只记住大致的光。小块阳光反射出来的光不会落在精确的位置；紧挨着被照亮的箱子的墙，会在一个间距的范围里偏亮，那里要把探针放密。接触阴影要用环境光遮蔽。
- 带光照贴图或不受光的表面保留自己的光。`material.environmentIntensity` 仍然缩放天空的部分和全部反射。
- `serializeScene3D` 不保存它，并在 `skipped` 里说明。盒子用 `toBytes()` 保存。
