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

独立的 144×96 程序化夹具沿用固定 Rally 湖面的材质参数，使用自制几何，不公开任何原游戏素材。Windows RTX 5090 Laptop / ANGLE D3D11 GLES3 硬件完成 13 个状态和五次重新创建上下文后的逐像素精确恢复；稳定反射复用变化像素为零；波浪变化 13,824 像素中的 4,132；前置、被水面隐藏的普通透明色变化为零，不透明颜色替换变化 5,599。前景透明、反射色调、HDR 及清除也按预期改变画面。首次私人夹具发生恢复基线未提交、随后几何尺寸参数错误，均保留失败记录、修复夹具后重新验证，并非将失败作为通过。[证据记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-water-gles-20261130.json)。

该证据确认明确准入的 GLES 着色器、复制边界和恢复，不代表完整 Rally 游戏、网页与原生精确颜色一致、持续功耗或 Apple 真机通过。Metal 实现和实际平台运行另有对应的源码、宿主、构建和真机证据；源配置和未经签名的商业 HAP 不等于真机验收。

组合原生 Android Release 夹具 `d470403be978bce7e975d271bd9ee0afaca9dfdb` 在实体 Galaxy Z Fold7 的裁剪 V8/GLES3 上通过：23 个创作状态、八次新上下文恢复与对应 1502×1001 完整画面逐像素一致、34 个独立雾／天空探针最大单通道误差 1，以及 12 个水面／环境画面对照。稳定反射与被遮挡普通透明变体逐像素不变；波浪及继承的反射色调映射分别有 392,234 与 8,378 个像素通道差大于 2。稳态波浪在主动恢复前的累计几何桥接字节保持 106,480。六张天空源页在纯水面阶段前全部退休，最终活动组合场景重新发布；退出恢复原前台与亮屏解锁。这里为注入输入及程序化原生 GPU 正确性，不是完整 Rally 游戏、性能或功耗认证。[实体组合记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-water-fog-sky-fold7-20261130.json)。

### Metal HDR 配置（iOS）

实际 Metal 源码对接使用相同 WAT1 材质和原始创作公式，但**非空 Water3D 绘制行**需要显式协商的 PST1 场景线性配置。选择的 view 提供真实 `post:{...}`（空的明确 post 对象选择原有 HDR 默认），同时配置 `composablePost:true` 并声明 `world3d.composablePost` 与 `world3d.composableWater`。iOS 宿主数据包预检和 Metal 解码器均拒绝直接 LDR 水面行。仅镜面色调的 WAT1 描述符不需要副本或 HDR。导出器通过 `profile.waterRequiresPost` 描述限制；实际嵌入原生渲染器独立报告第 19 版。

Metal 在现有 HDR 颜色／深度上绘制不透明前缀及可用的立方体天空，实际保存两个附件，并各将一份 RGBA16Float 与 Depth32Float 内容复制为不可变纹理，然后以 Load 保留的渲染通道按原序完成全部后续绘制。附加物理预算恰为每像素 12 字节；禁用、尺寸变更、关闭时释放所有者内目标。原生 MSL 直接实现原有波浪、折射、衰减、岸边泡沫和水下焦散公式，而非 GLSL 翻译。不可变快照不读取活动输出，先前普通透明绘制不进入快照。镜面 ACES／Reinhard、曝光及复用、线性雾、现有材质和手写 MSL 路径分别保留。仍严格拒绝改变深度来源或无法准确组合的情况。

受保护 Apple 夹具复用相同 Water3D 场景并选择真实 HDR 目标：13 个正常状态、独立直接 LDR 拒绝后同一所有者正确重置、五次新上下文精确恢复、两个独立仅天空立方体折射颜色用例、隐藏透明色不变、可见波浪／不透明／镜面变化，以及实际每像素 12 字节的目标计算。生成数据包与原生源码、宿主检查不等于实际 Apple GPU 测试通过；iPhone 真机单独验收。精确组合 GLES 共同源码为 `d470403be978bce7e975d271bd9ee0afaca9dfdb`（原 RTX 水面实测另有自身确切夹具与结果）。
