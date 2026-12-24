# 原生显示编码 UI 合成（CBR1）

原生默认仍采用线性光、预乘透明度合成。声明 `blendSpace: 'srgb'` 的游戏可选择显示编码域的普通 source-over 合成。半透明红色叠在蓝色上时，显示编码值约为 `[128, 0, 127]`，而线性光结果约为 `[188, 0, 188]`。《风雪山神庙》原浏览器叠层明确指定这种合成空间。私有原版 40 帧采集包含 39 个 EGR5 和 1 个 EGR2，共 1,875 条普通 source-over 绘制命令，其中 1,454 条为带逐顶点光色的索引绘制。这并不证明原作所有画素与原生一致。

## API 与所有权

原生工程声明 `ui.srgbBlend`，在 `defineSharedGame` 定义或 portable game 返回结果中设置 `blendSpace: 'srgb'`。打开时固定选择；实际原生二进制须提供独立的 `projectSrgbBlendVersion() >= 1`。E3DB 混合场景还需在 `createPortableWorld3D` 选择 `composableSrgbHud: true` 并声明 `world3d.composable`。独立加载界面与后续透明的世界 HUD 可使用相同配置。旧二进制明确拒绝必需能力，不悄悄退回线性合成；现有浏览器设置保持不变。

Wing 游戏的会话仍用线性光合成，因为这类游戏随时可能用到其他混合方式、效果和旋转裁剪。只盖住一部分底色的内容和叠加发光的内容会先换算，画面与网页一致。见[原生播放器里的 2D 游戏和皮肤界面](wing-mobile-builds.md#原生播放器里的-2d-游戏和皮肤界面)。

CBR1 在普通 EGR2～EGR5 外加 24 字节小端报头（magic、帧身份、总大小、内部大小、两个零保留字段）。内部舞台、帧身份、透明度及原有顶点和纹理页约束继续有效。独立界面要求不透明输出，E3DB 的 HUD 要求透明清屏。当前支持普通 source-over、纹理几何、逐顶点光色以及原有映射和轴对齐裁剪；明确拒绝非普通混合、高级效果及仿射裁剪遍和缓存图层封套的组合。本配置不是通用显示编码效果合成器。

GLES 将已编码的预乘 UI 绘至独立物理 RGBA8 目标。混合场景读取世界后处理及可用场景缩放完成后的颜色，在显示编码域完成 source-over 后写入最终目标。Metal 同样使用 BGRA8Unorm 编码目标；与世界混合时增加可读 BGRA8Unorm_sRGB 世界目标，再合成至最终 sRGB drawable。生产路径没有 CPU 读回或同纹理反馈。64 MiB 原生附件工作集验收计算新增的物理颜色平面（Metal 混合世界为两个），HUD 保持物理分辨率；配置或尺寸变化释放过时目标，设备恢复从原始捕获帧重建。拒绝帧不会确认新的驻留世界前驱。

## 证据及剩余限制

* Windows NVIDIA RTX 5090 GLES 硬件夹具：18 项操作、13 次接受呈现、20 个独立测点（通道最大绝对误差 1/255）、两次畸形或非普通混合拒绝及四次全图一致。世界新建恢复和退回线性合成逐字节一致。实际 4096×4096 双平面超预算时明确拒绝且不影响上一画面。已有独立和混合缓存图层硬件夹具也通过；它们是独立配置，不表示支持与 CBR1 叠加。
* 原生 Metal 已实现，并接入 Apple `check-metal-project.mjs` 同一自制数据夹具；两项仅 GLES 支持的场景缩放状态明确排除在 Metal 结果外。此源码检查点仍缺 Apple 实际构建/GPU 与手机验收。Android/Harmony 接入依赖实际的独立二进制版本探针，设备验收证据单独记录。
* 此像素验证不代表性能、完整游戏一致、完整设备覆盖、高级显示编码效果、任意混合模式或浏览器全局接口兼容。完整原版游戏打包和玩法另行验收。

### Fold7 Android 真机验收（2026-11-30）

真实裁剪 V8 + GLES3 签名 Release 夹具（源码 `ac40df95`，APK SHA-256 `36d2c2e8342b683b81f839efef69ca31dbcc841390a3c45bd21bcd68309a0ff2`）在 Galaxy Z Fold7 SM-F966U1 Android 17 通过。九次采集包含七种状态：默认独立线性、独立编码合成、EGR5 逐顶点光色、编码混合世界 HUD、后处理世界对照、后处理编码 HUD、重新进入线性世界；以及两次新上下文恢复。16 个独立 RGB 断言全部准确（最大通道误差为零）；两个原本未知的后处理世界对照像素只记录采样，不当作独立断言。两次 GPU 上下文恢复的画面哈希均逐字节一致，四次亮屏解锁健康检查通过。手机配置切换使用新游戏会话，同一原生所有者的重复切换由另一次 RTX 夹具支持。完整逐点数据见[脱敏真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-coded-ui-fold7-20261130.json)。注入操作和有限自制夹具不代表真人输入、完整游戏视觉/听感一致、持续帧时或 iPhone/鸿蒙手机实测。

#655 基线集成后，同一 RTX 渲染器保留独立 EGR8 Spine 色彩及 LFR1/LFR2 路径，并重新通过原编码配置夹具、两次拒绝、切回线性及 4096 方形附件预算拒绝。CBR1 继续拒绝 EGR8 和缓存层封套；另行验证的 EGR8 动态前景与图层叠加并非 CBR1 组合。[集成 RTX 记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-layer-coded-integrated-20261130.json)。
