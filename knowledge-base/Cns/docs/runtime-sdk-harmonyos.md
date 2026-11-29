# HarmonyOS 原生 Runtime SDK

[English](../../en/docs/runtime-sdk-harmonyos.md)

游戏通过共享 Rust GLES3 渲染器绘制支持骨骼变形的索引 World3D 场景和 2D 界面。Stage 宿主在系统 JSVM 中运行游戏，读取清单指定的包内资源，通过 `host.storage` 提供应用私有 UTF-8 存档。[跨平台原生游戏指南](native-portable-project.md)。

| 能力 | 当前证据 |
| --- | --- |
| 独立 2D 项目帧 | 华为 Pura 70 Ultra（HarmonyOS 7、API 26）运行商业签名 ARM64 HAP。系统触控注入切换五页，覆盖 EGR3–EGR6 及 EGR2；14 张截图的 79 个图像颜色点及 70 个选择指示点全部通过，显示三个实际网格姿态。进入后台四秒后恢复，以及循环返回图集页，两者的 1,190,700 个游戏像素全部一致。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-advanced-2d-20261130.json)。 |
| 便携 World3D 和界面 | 打包脚本读取 908 字节 GLB 和 256 字节贴图。E3D2 帧包含一份索引几何、两次绘制和透明 EGR2 界面。触点改变命令，暂停恢复后得到相同的触摸后帧和图页。 |
| 蒙皮 GLB | 打包后的旗帜游戏在同一帧内绘制一个蒙皮角色、一个刚体和透明 HUD。裸 JS 环境中，触点仅改变第二个骨骼的 Y 向位移。暂停恢复后，1,416 字节的弯曲姿态帧和颜色图页保持一致。后续 ARM64 动态库链接了便携渲染入口和 GLES 骨骼矩阵上传。[蒙皮构建记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-skin-link.json)。 |
| 包内资源 | 整文件 UTF-8 和二进制读取上限 256 KiB。262,147 字节资源分五块到达，已验证取消、晚到结果、失败和重试。 |
| 分块 GLB | 生成的城门游戏在读完两个 64 KiB 分块后取消，重新从头读取全部七块、共 413,028 字节。另一次启动在第二块读取期间关闭，晚到数据被丢弃，请求队列为空，未发布图页。两次均运行在裸 JS 环境。 |
| 应用私有存档 | Rust 测试实际写入文件，覆盖 UTF-8、并发写入、游戏隔离和留下未提交候选文件后进程退出重开。营灯示例在三个独立的裸 JS 会话中使用测试桥验证界面恢复。 |
| ARM64 原生链接 | 使用 OpenHarmony 公开 API 20，实际编译生成工程的四份 C++ 源码并链接 Rust 静态库，得到 6,233,344 字节的 ELF64 AArch64 Release 动态库。链接器启用 `--no-undefined`，导入函数已在 SDK 中解析。[构建记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-native-services-link.json)。 |
| ArkTS 宿主 | 公开 API 20 SDK 检查了生成工程的游戏页与 Ability，结果为零错误及一条原生库导入警告。两份 Ark 字节码分别为 20,804 和 5,652 字节。反汇编确认了游戏页的原生渲染模块导入以及 Ability 的页面加载调用。早期完整帧旗帜用例的 OpenHarmony Stage 构建生成了 3,270,373 字节的 Release 未签名 HAP，含原模型、脚本、资源索引、两份 ARM64 动态库和 17,864 字节的合并 ES 模块。目标为 API 20，最低 API 12。 |
| 商用鸿蒙真机 | 2026 年 11 月 30 日，商业 HarmonyOS 26.0.1.120 Beta1 SDK 基于引擎提交 74bb9f5f 构建了 14,988,222 字节的开发签名 arm64 HAP。搭载 HarmonyOS 7.0.0.111（API 26）的 Pura 70 Ultra 实际安装并运行。系统派发触点开始两场交战、选择招式、进入败局、重开并最终通关（林冲血量 104、敌方血量 0）。首次选招时切 Home 四秒后返回，同一进程仍在，893,340 个游戏区域像素完全一致。此轮未测手机 GPU 计时或原生分配计数。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json)。 |
| 待验收 | 真人触控、更全面的 Surface 及存档恢复、整机掉电、硬件性能及更多设备型号。 |

便携源码验证保留原有 40 卡片 EGR2 夹具、图集重新发布和触点取消结果。原生宿主可接收完整和增量 3D 帧，沿用 Android 的网格编号和骨骼矩阵。可选原生 HTTPS 和二进制 WSS 复用 Android 网络客户端。搭载 HarmonyOS 7 的 Pura 70 Ultra 已通过签名 HAP 的 HTTPS、三个字节精确回显、拒绝未许可源和派发前取消验证。联网导出要求 API 23 或以上；WSS 重定向隔离、进阶网络协议及更多传输验收仍待完成。[网络证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-network-20261130.json)。

可选高级 World3D 与原生 PCM 音频已有各自的真机探针验证。[音频指南](runtime-sdk-harmony-audio.md)。API 12 是最初的离线源码接口下限，原生动态库已链接到公开版 6.0.0.47 API 20。机型与系统版本兼容性需要逐项记录实测。[鸿蒙构建指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)。

## 2D 原生图片及文字输入

鸿蒙 JSVM 宿主提供与 Android 共用的可选便携栅格服务子集：包内 PNG 读取、直接编码字节解码、单行带样式文字度量与绘制以及共享字形图集辅助函数。图片是普通不可变引擎 CPU 图片；图页修订和设备恢复继续使用既有持有关系。原生接口限制字节数、像素数和文字段数，不接收外部路径或 URL。Huawei Pura 70 Ultra（HarmonyOS 7）的 v7 签名调试 HAP 已解码自制透明 PNG、绘制中英文文字并响应系统触控。切后台四秒前后的 893,340 个舞台像素完全相同，移动的色块回到初始位置后也与开局画面完全一致。首次真实启动失败通过改用 PixelMap 实际透明度方式读取接口（非旧接口默认值）得到修复。[真机验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-native-raster-20261130.json)。不同系统原生字体、解码器一致性及多设备真机验收仍为单独工作。详见[栅格接口、边界与自制示例](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md#原生图片与带样式文字)。

## 可选通用 GLES World3D

鸿蒙 SDK 可通过工程 `--advanced-world3d` 和游戏 `advancedWorld3D: true` 显式启用来自 Android 的通用 GLES World3D 帧档位，默认可移植档位及 iOS 档位不变。同一个有界渲染器处理索引 Standard 材质、颜色及数据图页、既有骨骼矩阵、扩展光照/雾、一个方向阴影贴图以及 EGR3–EGR6 透明高级 HUD 合成。显式分批几何共享 2 MiB E3G1/E3D7 档位及恢复协议。Huawei Pura 70 Ultra / HarmonyOS 7 实机已呈现颜色贴图、阴影和有效果的 HUD，并响应系统触控；切后台恢复时和镜头返回时各自的 1,058,400 个舞台像素完全一致。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-native-advanced-world3d-20261130.json) · [接口和能力边界](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md#可选高级-world3dgles3)。这只是有界原生档位，不代表浏览器 World3D 全部能力、物理 EGL 丢失、GPU 耗时和其他机型验收通过。

## 原生文字编辑

鸿蒙宿主通过真实 ArkUI TextInput/TextArea 提供 Android 兼容的 `editText()` 及本地 `egret.editText` 调用。确认和取消结果、编辑态焦点及修改、AbortSignal、替换、后台和关闭共用同一生命周期；弹窗打开时取消游戏触点，并防止编辑操作穿透游戏。离线网络隔离保持不变。Pura 70 Ultra / HarmonyOS 7 实测系统输入的单行和中英多行编辑、修改及焦点指示、显式取消、后台取消和重试均通过。初次按钮命中失败及修正版分别保留。[真机证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-native-text-20261130.json) · [接口与能力边界](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md#原生文字编辑)。真人输入法组字及更广泛机型验收仍待完成。

## 实际游戏交付

商用 Stage 导出器也能承载完整的便携《风雪山神庙》和三幕《灯影·闹天宫》工程。[山神庙正常游戏真机记录](harmonyos-snowtemple-device.md)涵盖系统触控、暂停、同进程返回以及保存关卡的冷启动；[独立完整诊断](harmonyos-snowtemple-diagnostic.md)通过原游戏控制完成两重通关、无评级再战和守场第 10 拨。[灯影准备指南](runtime-sdk-harmony-lantern-audio.md)提供可选有界 PCM 配乐及音效适配。上述属于实际游戏的原生适配，不等同于所有浏览器 API 或广泛机型通过。

同一台 Pura 70 Ultra 实际安装并运行两个开发签名 ARM64 Release HAP（包元数据 debug=false）：山神庙 34,692,887 字节，灯影 64,681,837 字节（包含可选准备的音频）。两款游戏初始均显示加载提示后进入原创标题；前者续档进入原波次并切后台四秒，2,418,284 个游戏像素完全相同；后者进入全部三幕、切换两类音频开关，暂停后后台恢复通道差最大 3/255。[Release 真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-release-games-20261130.json)。不代表应用市场上架、实体扬声器听测、灯影完整通关或广泛设备的性能验收。
