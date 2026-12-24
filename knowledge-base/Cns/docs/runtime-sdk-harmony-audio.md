# 鸿蒙 Runtime SDK：便携音频

[English](../../en/docs/runtime-sdk-harmony-audio.md)

鸿蒙宿主为统一音频 API 实现一套仅输出的 PCM 音频片段方案。复用现有游戏生命周期和资源清单命名，不新增 JavaScript 资源管理器。一个原生工作线程负责读取同样的 64 KiB 包内分块并解码；Rust 负责有界音轨、解码样本缓存和立体声混音；OHAudio 提供实际的原生输出回调。

| 契约 | 行为 |
| --- | --- |
| 播放范围和循环 | PCM16 WAV 源采样帧范围，count 为零表示剩余部分。单次播放在指定范围结束，循环限制在指定范围内。 |
| 音轨及音量 | 32 条活跃音轨，gain/master 范围 [0,1]，pan 范围 [-1,1]；失效或不存在的 ID 会被拒绝，同一会话不复用 ID。 |
| 资源 | 每个输入最高 16 MiB，单声道或立体声、8–192 kHz；不能任意访问文件。解码缓存限 24 MiB、32 项，活跃音轨引用的数据不会被淘汰。 |
| 实时输出 | 48 kHz 立体声，线性采样率转换及饱和 PCM16 混音。回调不阻塞等待混音锁；发生竞争时输出静音并保持采样位置。 |
| 生命周期 | 后台暂停且不推进采样位置；输出启停和文件 IO 不在界面线程执行。关闭时拒绝新任务、在分块边界取消旧读取、等待工作线程退出并释放原生输出和数据。 |

当前仍保留 API 12 源码最低契约，采用兼容的 OHAudio 成组渲染器回调；新版独立错误和中断回调要求更高系统 API。SDK 在 API 20 将旧回调标记为弃用，尚未移除。不启用录音权限或音频输入。电话、蓝牙及各种设备组合中的音频焦点与输出切换，仍需要各自验收。

渲染器 STOP 和终止性错误不作为可恢复暂停处理，而是退役该输出。它的音轨留在原位置，播放下一个声音或应用回到前台时会创建新输出器，这些音轨在其中继续播放。每个输出器拥有独立整数回调 token；退役与混音通过同一有界注册表锁完成同步。迟到的错误、恢复或写入回调既不能访问已关闭宿主，也不能修改替代输出器的状态。实时写回使用非阻塞锁，竞争时输出静音。原生输出器释放依然由工作线程调用厂商 API，而非界面或渲染回调。

## 复跑独立探针

完成标准仓库构建，并安装 esbuild 0.28.2 后：

```sh
node runtime-sdk/harmonyos/examples/prepare-audio-probe.mjs ./work/audio-cues
node runtime-sdk/harmonyos/prepare.mjs --project ./work/audio-cues --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-audio
node --test tests/runtime-sdk-harmony-session.test.mjs
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
cd ./work/harmony-audio
node build.mjs --native
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

生成工程包含一份原创的 240,044 字节 WAV，指定片段的前后均为静音；四个纯色面板分别核对原生音频回调输出（声道及音量）、动态 gain/master、右声道单次播放结束、取消及非法范围。它观察的是实际交给原生输出器的 PCM，而不是扬声器听感或麦克风采集。

## 验收边界

- Windows Node 26.7.0：鸿蒙会话测试 6/6 通过，包括逻辑资源名、参数转发、能力公布及生命周期。Rust 1.100.0：原生测试 53/53 通过，含精确范围、循环、声道、增益、采样率转换、拒绝、取消及缓存清理。
- 最终商业 DevEco SDK/Hvigor arm64 Debug 构建完成 34/34 项任务。未签名探针 HAP 为 3,495,121 字节，SHA-256 `663cff2e628d623c7c0648b9640fbe3d87cb2df5c13cfa3923464762943c798a`。
- Pura 70 Ultra、HarmonyOS 7：首轮音频方案代码用 versionCode 9 重建、开发签名，安装及启动成功（PID 50055）。四个探针面板全绿，覆盖回调 PCM 峰值、动态 gain/master、单次播放完成、取消及非法请求。调整空闲工作线程和 WAV 解析器前的 versionCode 8 对照包也通过四项。versionCode 9 签名 HAP 为 3,571,259 字节，SHA-256 `06c0994477f607da47659bbde7c091efd56697b0c91cdc72f5407779670d9a8c`。[观察记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-audio-20261130.json)。
- 输出器终止回收进一步补齐 STOP、迟到恢复、过期 token 和新音轨回归，Rust 总测试 54/54 通过。对应全新商业未签名 HAP 完成 34/34 项任务，3,499,877 字节，SHA-256 `a4278c085fa8959895a139cace3efdff05ac074967cda04a3dc3d1e95575b7e6`。保留上述 versionCode 9 真机历史证据，不将其当作此后续修复的音频焦点真机测试。
- 同一后续修复单独用公开 OpenHarmony API 20 SDK、Hvigor 5.8.9 生成离线 Release HAP，实际链接成功（出现一条既有 ArkTS 原生导入提示）。未签名 HAP 为 3,388,002 字节，SHA-256 `1a33b58aeadb239c24cecaa83515f66719435e4daf6cea5ce6de248bca9ac9f8`；包清单读回为 API 20、最低 API 12、设备类型 `default`。不据此主张安装或真机验收。
- 扬声器实际听感、真实前后台音频焦点事件、设备性能及更广的音频格式覆盖应分别记录。压缩文件解码、流式音频和音频输入均不在本次 PCM 方案内。

实现为独立原创；API 声明及生命周期参考了已安装的官方 SDK 和[华为 OHAudio 播放指南](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/using-ohaudio-for-playback/)、[渲染器说明](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-native-audiorenderer-h/)。
