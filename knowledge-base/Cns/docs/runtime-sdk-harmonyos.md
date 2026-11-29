# HarmonyOS 原生 Runtime SDK

[English](../../en/docs/runtime-sdk-harmonyos.md)

游戏通过共享 Rust GLES3 渲染器绘制索引 World3D 场景和 2D 界面。Stage 宿主在系统 JSVM 中运行游戏，读取清单指定的包内资源，通过 `host.storage` 提供应用私有 UTF-8 存档。[跨平台原生游戏指南](native-portable-project.md)。

| 能力 | 当前证据 |
| --- | --- |
| 便携 World3D 和界面 | 打包脚本读取 908 字节 GLB 和 256 字节贴图。E3D2 帧包含一份索引几何、两次绘制和透明 EGR2 界面。触点改变命令，暂停恢复后得到相同的触摸后帧和图页。 |
| 包内资源 | 整文件 UTF-8 和二进制读取上限 256 KiB。262,147 字节资源分五块到达，已验证取消、晚到结果、失败和重试。 |
| 应用私有存档 | Rust 测试实际写入文件，覆盖 UTF-8、并发写入、游戏隔离和留下未提交候选文件后进程退出重开。营灯示例在三个独立的裸 JS 会话中使用测试桥验证界面恢复。 |
| ARM64 原生链接 | 使用 OpenHarmony 公开 API 20，实际编译生成工程的四份 C++ 源码并链接 Rust 静态库，得到 6,231,536 字节的 ELF64 AArch64 Release 动态库。链接器启用 `--no-undefined`，导入函数已在 SDK 中解析。[构建记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-native-services-link.json)。 |
| 待验收 | 商业 DevEco/Hvigor 的 HAP 构建与签名、安装、系统 JSVM 运行、GPU 像素、真实触控和 Surface 重建、强停重开存档、整机掉电及硬件性能。 |

便携源码验证保留原有 40 卡片 EGR2 夹具、图集重新发布和触点取消结果。蒙皮、几何驻留、音频、网络和输入法仍需移植。API 12 是最初的源码接口下限，本次将实际原生动态库链接到了公开版 6.0.0.47 API 20。机型与系统版本兼容性需要逐项记录实测。[鸿蒙构建指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)。
