# 原生精确仿射矩形裁剪

[English](../../en/docs/rsdk-native-affine-clip.md) | 简体中文

RSDK 在原生 GLES3 和 Metal 中支持白鹭已有的显示树矩形裁剪。工程可声明 `ui.affineClip`，实际链接的渲染器须提供帧版本 7 及裁剪能力版本 1。普通轴对齐裁剪、原 EGR2–6 帧字节和 scissor 热路径不变。

继续使用 Sprite 的 clipRect、父子变换和特效，无需新游戏侧形状语言。EGR7 捕获仿射逆矩阵与精确半开局部矩形，每帧至多128组、每组至多8个矩形。片元用逻辑舞台坐标逐项判断旋转、镜像、斜切矩形的交集，不以轴对齐包围盒替代。图集映射保持原投影；特效的最终合成才执行外层精确裁剪，而非模糊或调色临时表面。裁剪本身不新增离屏目标。

只有协商对应能力时才接收 EGR7 单独帧或 E3DB 透明 HUD，直接传入已序列化包亦经过门禁。Android 工程与录像在发布页和绘制资源之前校验有界表、有限数值和关联。已有流式 World3D 录像限制不变；解码器版本不是旧渲染器实际支持的证明。

原创显示树夹具覆盖旋转与斜切镜像嵌套、图集映射、使微小输入外产生常量 Alpha 的颜色矩阵与模糊、物理 X/Y 比例不同以及合成 World3D 的黄色背景。Windows RTX 5090 Laptop ANGLE/GLES3 上8个状态、583个独立解析探针 RGBA 差为0，8次新上下文恢复、6次同上下文转换精确，6个非法表拒绝之后可正确重试。Galaxy Z Fold7 上独立签名的裁剪 V8/GLES3 夹具完成7次表面采集、510个探针，最大 RGB 差为0，包括特效恢复及 EGR2→EGR7 后画面精确一致。图集页首次上传一次，退出时释放一次。首次手机运行因私有夹具在同一 surface 上创建5个 Engine 被独立复现 SURFACE_IN_USE；改为每个捕获树使用自己独立的捕获宿主后，同一原生 AAR 通过，未修改生产渲染器或删除测试。

商用 HarmonyOS arm64 Release HAP 已无签名构建（3,388,770 字节）；未执行安装或实体渲染。Apple Metal 采用相同硬件语料，物理 iPhone 单独记录。[机器可审计硬件记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-affine-clip-20261130.json)。

本次只覆盖已有仿射矩形裁剪栈；任意路径遮罩、GPU 静态图层缓存、完整商业 Spine 验收（独立的[双色及 Screen 配置](rsdk-native-spine-tint.md)另有证据）、读屏语音和长时性能应分别验收。
