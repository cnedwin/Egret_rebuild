# RSDK 原生内置 Water3D

[English](../../en/docs/rsdk-native-composable-water.md) | 简体中文

可选的 E3DB WAT1 配置传递引擎原有的 `Water3D` 材质，并非通用透射着色器接口。工程须要求 `world3d.composableWater`（合成器版本 19），同时启用可组合 3D；源配置必须通过原生宿主的实际能力协商。反射、灯光、雾、环境和后处理仍为独立配置。

```js
const water = new Water3D({width:32,depth:24,segments:64,
  color:0x3f9fb8,deepColor:0x1f5f7a,amplitude:.06,wavelength:7,clarity:.7,
  reflectionSize:512});
water.reflection.interval = 3;
scene.addChild(water);
const world = createPortableWorld3D(() => ({
  scene,camera,reflection:{mirror:water.reflection,plane:[0,1,0,0],hidden:[water]}
}), {composableWorld3D:true,residentGeometry:true,streamGeometry:true,
  composableReflection:true,composableWater:true});
```

WAT1 明确传递 160 字节的相机、反射继承色调映射和不透明绘制边界，以及最多八行、每行 104 字节的实际内置水面参数。材质准入核对 Egret 自有着色器的完整源码和 uniform 结构，而非只认着色器名称。各行仅支持刚性索引双面、透明度为一的标准水面，不支持蒙皮、实例组、投射阴影或任意材质贴图。通用场景采样自定义着色器、其他透射/软粒子材质、不能等价生成不透明深度的广告牌/自定义钩子、反射自采样均明确拒绝，不会悄悄改变效果。旧配置保持原报文与行为。

内置水面虽然输出不透明 alpha 并写入深度，但仍保留原来的透明队列排序。不透明物体绘制（包括已支持背景）后、完整后续绘制队列之前，GLES 在 GPU 上一次复制不透明颜色和深度，生成同格式的独立纹理。水面采样不可变副本，既不读取正在写入的目标，也不混入之前的普通透明绘制。着色器复用原波浪形变、法线、菲涅耳/高光、Beer-Lambert 衰减、基于深度的岸边泡沫及水下焦散公式；仅接受可等价生成不透明深度的绘制。后面的普通透明或 additive 绘制恢复对应混合状态，几何及绘制排序不跨越复制边界。

副本的逻辑颜色/深度开销为每场景像素 8 字节（sRGB8 + depth24），场景线性 RGBA16F HDR 则为 12 字节。它计入既有 64 MiB 渲染目标预算；不兼容尺寸、超额目标和不支持材质均拒绝，而非降低画质。采用 GPU blit，无需 CPU 像素读回。副本归同一宿主管理，随场景目标尺寸变化，在关闭或无水面时释放。恢复使用完整原始捕获场景。REF1 保持旧格式；WAT1 传递反射继承的 ACES/Reinhard 或显式不做色调映射及曝光，计入反射缓存键。色调变化触发更新，原间隔复用仍有效。

### 证据和边界

独立的 144×96 程序化夹具沿用固定 Rally 湖面的材质参数，使用自制几何，不公开任何原游戏素材。Windows RTX 5090 Laptop / ANGLE D3D11 GLES3 硬件完成 13 个状态和五次重新创建上下文后的逐像素精确恢复；稳定反射复用变化像素为零；波浪变化 13,824 像素中的 4,132；前置、被水面隐藏的普通透明色变化为零，不透明颜色替换变化 5,599。前景透明、反射色调、HDR 及清除也按预期改变画面。首次私人夹具发生恢复基线未提交、随后几何尺寸参数错误，均保留失败记录、修复夹具后重新验证，并非将失败作为通过。[证据记录](../../../verification/devices/rsdk-native-water-gles-20261130.json)。

该证据确认明确准入的 GLES 着色器、复制边界和恢复，不代表完整 Rally 游戏、网页与原生精确颜色一致、持续功耗或 Apple 真机通过。Metal 实现和实际平台运行另有对应的源码、宿主、构建和真机证据；源配置和未经签名的商业 HAP 不等于真机验收。
