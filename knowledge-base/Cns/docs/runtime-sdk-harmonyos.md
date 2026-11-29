# HarmonyOS 原生 Runtime SDK：首个 EGR2 源码方案

[English](../../en/docs/runtime-sdk-harmonyos.md)

首个 Stage 宿主源码使用系统 JSVM 执行游戏逻辑、ArkTS 管理应用和 Surface 边界、NativeWindow 与 EGL/GLES3 完成呈现，复用现有 Rust EGR2 执行器校验和渲染。不依赖 WebView，不移植 Android JVM，也不另做渲染器。首阶段沿用可移植 2D 游戏入口与不可变图集契约，可选客户触控回调。准备后的发行工程自包含，厂商签名在工程外配置。

| 证据 | 结果 |
| --- | --- |
| Node 场景契约 | 3/3 用例通过，命令字节一致、图集重新发布、触点取消及异步打开中的关闭。 |
| 已打包客户入口，裸 Node VM | 320 × 192 触控方块，输入改变帧、取消后忽略旧触点、场景关闭。 |
| 未改动的公共 portable-square 入口，裸 Node VM | 160 × 120；固定逻辑 tick 的帧命令在输入后改变；暂停取消旧触点，关闭完成。 |
| 打包器配置 | 自定义包名、中文应用名、版号读回正确；非法包名/版号和已存在目录被拒绝。 |
| 已打包 40 卡片示例，裸 Node VM | 1,024 字节图集；第 0/7/59/60 帧 EGR2 字节等同原始捕获，验证重新发布与关闭。 |
| Windows Rust 原生测试 | 32/32 通过。 |
| Rust ARM64 交叉构建 | Rust 1.100.0，目标 aarch64-unknown-linux-ohos；release 静态库 25,069,314 字节（SHA-256 33d82ea9627fbc11fcb48612f88c1599efeb624130ec00f1d0d83bf111884cd7）。 |
| 原生 C++ 声明语法 | 三份编译单元通过 ARM64 Clang 检查，使用 API 12 [OpenHarmony 官方公开头文件](https://github.com/openharmony/interface_sdk_c/tree/6db85c5d773fb2fb23758fb086a093db0b701522)，Android 与 Unix EGL window 类型分支；Android NDK C++ sysroot，非厂商链接。 |
| 华为工具链、C++/ArkTS 构建、安装和设备 | 未验收：当前开发电脑没有可用 DevEco SDK/CLI 和签名设备通路。 |

以上打包 bundle 在 Node 中执行，非系统 JSVM；未测量真机帧率、HAP 大小、电池、温控、驱动行为、画面像素或真实触控。真机验收继续开放。存档、资源/网络/音频服务对等、文字输入、3D 和更高 2D 命令版本是独立后续工作。

构建说明、入口 API、上限、来源和确切验证命令见 [HarmonyOS 宿主指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)。华为官方工具链下载需要账号访问，不应以非官方归档 SDK 替代，也不能据此声称厂商验收。
