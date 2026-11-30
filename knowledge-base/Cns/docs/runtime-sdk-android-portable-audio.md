# Android Runtime SDK：原生可移植音频与服务对齐

[English](../../en/docs/runtime-sdk-android-portable-audio.md)

Android 保留已有宿主与资源契约，不再建立第二套服务提供者。改造前，原生工程播放器已具有有界的包内 UTF-8、二进制、分块读取、工程独立存档、可选原生 HTTP/WebSocket 提供者、声明式应用动作及原生音频播放。V8 已暴露可移植音频音轨方法，而 WebView 缺少这五个方法。

## 共享原生 PCM 路径

Android 两类脚本宿主现通过同一工程生命周期暴露五个可移植音频方法。清单声明的 PCM16 RIFF/WAV 音效库复用 [HarmonyOS](runtime-sdk-harmony-audio.md) 的 Rust 48 kHz 双声道混音器、源采样帧选择、重采样、增益、声像及循环契约。Android NDK AAudio 输出流请求共享式低延迟 PCM16 播放，并核对格式、采样率与声道数。工程启动不创建输出流，首次兼容资源使用时才延迟打开单一输出流。不使用麦克风。

异步资源线程可预备音轨而不推进采样游标。工程仅在请求仍有效时才确认播放；确认前的取消或关闭不会输出该音轨的采样。原生回调接收不可复用的不透明令牌。终止型输出错误只影响对应输出；回收时先移除令牌，再关闭输出流，使对应音轨失效，后续请求可重新创建输出。前后台切换立即控制原生采样推进，并由资源线程执行平台暂停与启动切换。关闭同样先禁用混音，再等待在途原生预备操作释放所属句柄。

压缩格式的完整资源、不受支持的 PCM 格式及 AAudio 输出不可用时保留已有 MediaPlayer 路径。无需修改游戏脚本和原 sound/music API。对外音轨上限仍为 24，输入资源上限仍为 16 MiB。两条路径共享稳态 24 MiB 缓存字节预算：解码 PCM 缓存增长时驱逐原压缩资源缓存。原 MediaPlayer 音轨源数据 32 MiB 上限独立；临时解码及平台缓冲不计入该缓存数字。

播放器诊断中的 `portableAudio.pcm` 增加已混音帧、非静音帧、左右轨峰值、有效及准备完成的音轨数、解码缓存字节和输出存活状态。这些统计反映提交给原生回调的 PCM，不代表物理音量、实际输出路由或播放延迟。

## 验证与边界

共享混音器新增延迟启动回归：缓存或解码后、确认前保持静音；保留首个采样；已取消的预备音轨不能再次激活。原有精确帧范围、增益及声像、重采样、拒绝、有界缓存和过期及终止回调等测试继续执行。采用本机固定工具链，Windows Rust 原生测试 55/55 通过。使用 NDK r27c 和 JDK 17，Android arm64 Rust 编译、JNI/AAudio 链接、API 36/WebView AAR 构建完成。这是源码及构建证据，不是设备或实际听感验收结论。

复跑时参照 [Android 工程播放器](android-project-player.md)，使用 API 36、NDK r27c 和 JDK 17，选择 WebView 或固定 V8 配置，再构建本地 Release 消费工程，声明 PCM16 音效。共享 Rust 测试命令如下：

```sh
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
```

记录前后台、取消、增益及声像、重复音效和关闭时使用现有播放器诊断。物理扬声器输出、蓝牙、通话及音频焦点中断、路由断开、更多机型及音频延迟仍属独立验收范围。AAudio 使用根据已安装的 NDK 声明及 [Android NDK 音频生命周期文档](https://developer.android.com/ndk/guides/audio/aaudio/aaudio) 独立实现。

[11 月 30 日 Fold7 验收](runtime-sdk-android-parity.md)记录了灯影三幕开场、静音与恢复以及后台稳定期的 PCM 计数。一位测试者还在同一台手机上对第一幕做了整体听感评价。输出路线、声学延迟和闲置功耗尚未测量。
