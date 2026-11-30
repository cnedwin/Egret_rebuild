# 原生 ETC2 压缩世界纹理

[English](../../en/docs/rsdk-native-compressed-etc2.md)

独立协商能力 `world3d.compressedEtc2` v1 接收**已经制作好的 ETC2 RGBA8/EAC mip 链**，不改变现有 RGBA 图像 API 及 World3D 帧版本。Android 和 HarmonyOS 需要原生 GLES3 渲染器及版本化的上传接口；iOS 还需要实际 Metal 设备报告支持 Apple GPU 家族 2 或更新家族。静态导出报告只代表选定的源码配置，游戏宿主能力才代表实际设备协商。旧宿主和不支持的 Metal 设备明确拒绝，不静默解压或改变画质。浏览器参考适配器不宣称支持这个原生专用上传操作。

共享游戏须在需求中声明 `world3d.compressedEtc2`；开发者可以为不支持的宿主准备独立的非压缩资源路径。

```js
import {Texture3D} from '@egret/engine/world3d';
import {loadPortableKtx2Page} from '@egret/native-world3d';

const {page, source} = await loadPortableKtx2Page(host.assets, 'rock.ktx2', {
  slot: 7, worldColor: true, signal: host.signal
});
const map = new Texture3D(source, {colorSpace: 'srgb', flipY: false});
// 将 page 加入游戏不可变 World3D 纹理页集合，并将 map 绑定到材质。
```

加载器使用有界包内流（8 MiB），支持取消，校验精确不重叠的 mip 和元数据区间，复用现有 World3D KTX2 解析器。接收显式 Vulkan ETC2 RGBA8 UNORM/SRGB 格式（151/152）、二维单面、无超压缩、完整至 1×1 的自带 mip 链。不进行 Basis/UASTC/ETC1S 转码，不处理任意 KTX 元数据变换，不导入压缩 GLB 纹理，也不自动转换原有 PNG/JPEG/WebP 素材。返回的 colorSpace 指示文件声明的传递函数，须根据素材通道的含义显式选择颜色或线性数据用途。若已有符合要求的 World3D 压缩源，可直接使用 `createPortableCompressedPage(slot, source, {worldColor:true, worldData:true})`；该操作一次性捕获 mip 字节副本。

ECP1 数据包含五个小端 u32 字段：标识、宽高、层数和用途位（1 为 sRGB 颜色，2 为线性数据），随后按从大到 1×1 的完整 mip 顺序存放 16 字节块。每边 1–4096、单页逻辑 RGBA 容量不超过 16 MiB，集合逻辑容量仍为 64 MiB，单包上限 6 MiB。渲染器仍按 64 MiB 驻留上限核算纹理载荷，替换时计入新旧代际并存。压缩页可在同一槽中保存颜色和线性用途，但不创建 HUD 纹理或自动生成 RGBA mip 链。World3D 和 HUD 共享槽所有权，2D 不得绘制专用世界页。原生压缩替换先完成必要用途校验与资源创建，之后才释放原代际；释放槽时清除两种视图。设备恢复重新发布不可变字节和完整驻留帧。Android 录像仍明确拒绝这种压缩页，原 RGBA 录像格式保持不变。

## 证据与边界

Windows RTX 5090 Laptop、ANGLE D3D11 GLES3、144×96 实际渲染七种状态：ETC2/RGBA 颜色、线性 AO、剪裁画面全屏比较完全一致（最大通道差为零），同槽替换与还原正常，三次新上下文恢复画面字节完全一致。仅颜色或仅数据的页缺少另一用途时拒绝；截断替换、伪造 HUD 和释放后的 HUD 均拒绝，释放后纹理载荷为零。稳态未重复几何分批上传。256×256 纹理 ETC2 完整 mip 单次传输为 87,428 字节，原 RGBA 基础层为 262,144 字节；两用途原生纹理载荷核算为 174,816 与 961,192 字节（RGBA 基础层加两份生成 mip）。这些数值是 API 载荷和渲染器账目，**不是驱动物理内存、功耗、手机吞吐或帧时增益实测值**。[设备记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-compressed-etc2-20261130.json)。

托管 Metal 验收使用同一自制夹具，并在家族不支持时验证明确拒绝；它不代表实体 iPhone 验收。Android/HarmonyOS 手机 GPU 和实际游戏压缩资源仍需要独立测试。本次不覆盖其他压缩格式、新录像格式、浏览器与原生格式自动选择。

格式依据：[Khronos KTX2 规范](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html)、[Khronos OpenGL ES ETC2/EAC 纹理格式](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf)、[Apple Metal 能力表](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf)。实现及测试数据均为原创。
