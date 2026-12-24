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

## 共享混音器形态适配器（Android、iOS 和 HarmonyOS）

原生项目可通过源码模块 @egret/native-audio 选择接入引擎现有混音器，三个可移植项目导出器和 Android 构建工具包均支持该入口。浏览器项目继续使用原 BrowserAudio 后端；原生入口不引入 Web Audio。

调用 createNativeAudio 时传入可移植宿主，保留原总线名称与音量，并按需提供明确的 PCM 音效库范围（{path, first, count}），以及从保留的压缩原文件路径映射到独立预处理、已声明 PCM16 WAV 的别名表。向共享游戏音频逻辑注入读取接口时使用返回的 readBytes 和 readJson，由游戏生命周期负责 output.dispose。返回的 output.mixer 即引擎现有混音器，复用命名总线、增益渐变、音乐交叉淡变、循环、初始立体声声像、声部上限、结束 Promise 和资源释放。由宿主生命周期和帧时钟驱动传输，原底层 host.audio API 不变。

例如原生入口可调用：

    const output = createNativeAudio(host, {
      volume: 0.87,
      buses: [{name:'music',volume:0.42},{name:'effects',volume:0.83}],
      ranges: [{path:'audio/bank.wav',first:100,count:240}],
      aliases: {'dialogue/open.mp3':'dialogue/open.wav'}
    });
    const sound = await output.mixer.decode(await output.readBytes('dialogue/open.mp3'));
    output.mixer.play(sound,{bus:'effects',pan:-0.3});
    // 在游戏结束时调用 output.dispose()。

项目资源清单须同时声明别名的原文件和派生文件，构建时保留包含压缩输入、解码器版本、输出哈希和 PCM 采样格式的记录。别名是明确预处理的原资源表示，并非猜测式转码。原生后端检查完整整数 PCM16 单声道/双声道 WAV 信息，复用既有可取消资源分块读取服务，把运行时生成的音效样本与已声明范围逐字节核对；未知、被修改或来源记录已过期的文件字节会被拒绝。单次读取上限 16 MiB，索引的音效库总量 16 MiB，来源快照总量 32 MiB 且不超过 256 个，原生声部仍最多 24 个，不为每个音效重复上传解码后的音效库。

一次私有接入校验使用未修改的真实游戏音频源和声效映射，以及原版 11 个 WAV、8 个 MP3、66 个运行时生成的音效范围和哈希核对一致的对白 PCM 派生文件。通过确定性的原生宿主合同替身检查了音乐切换、UI 与带位置战斗音效、全部 8 条对白、静音、游戏暂停、宿主生命周期和释放。共请求 23 个声部，无宿主拒绝，关闭时无声部保留。公开回归采用独立自制合成音源，不在本仓库分发真实游戏的源码和音频资产。

原生服务通过帧观察的宿主调用实现音量渐变，而非 Web Audio 的采样精度自动化。下文的可选 PCM 动态处理能力独立协商。任意运行时合成 PCM、任意编解码器、动态声像/速率和独立混音器传输暂停不在此次合同内；支持完整 PCM 资产和可证明的已声明精确范围。PCM 循环可以从范围中间的位置开始，暂停后恢复时也从原位置继续：先播完剩余部分，从下一帧起循环整个范围。宿主无法从压缩文件的中间开始播放，因此压缩格式的声部总是从头开始，恢复时也一样。`mixer.stream(path)` 把包内文件作为流打开。一个流同一时间只在一处播放，它的采样不计入 `maxDecodedBytes`。异步原生播放拒绝会表现为声部结束，元数据接纳并不意味着平台解码器一定已开始播放。实体设备的音质、原版听感对照、中断和时序需要单独的设备验收证据。

最终本地验证通过 35 项原生适配器、可移植场景和共享游戏 Node 回归。三个源码导出器均生成了私有音频专项夹具；Android Release APK 亦复用不变的裁剪 V8 AAR（本适配器无新原生 ABI）完成构建并通过签名校验。iOS 与 HarmonyOS 此处仅完成源码及脚本包准备。未安装至手机，也非完整原生游戏，故构建结果不等于实体设备听感或端到端游戏一致性通过。

## 可选原生 PCM 动态处理

Android 与鸿蒙的原生宿主可独立声明 `audio.nativeDynamics`。在播放前使用 `createNativeAudio(host, { limiter: {threshold:-12,knee:18,ratio:4.2,attack:0.008,release:0.22}, requireLimiter:true })`；共享 Rust 混音器在 PCM16 饱和裁切前执行立体声联动的峰值软拐点压缩，不在实时处理中分配资源或引入前视延迟。活跃播放中拒绝更改配置。释放适配器会退休声部并重置其动态处理配置。Android 此模式要求 PCM 或明确预处理的 PCM 别名；独立压缩音频 MediaPlayer 通道不进入该混音器。默认播放语义保持不变。iOS 不声明该能力，严格要求时明确拒绝，不静默更改效果。它并非 Web Audio 压缩器的字节或波形等价实现。

实体 Fold7 裁剪 V8 Release 夹具每个状态实际采集 5 次原生回调：PCM16 峰值原始 16,384、开启处理 9,928、停止后零声部且峰值为零，关闭处理再播放恢复 16,384。左右声道峰值一致，播放期间原生回调持续运行。验收结束退出测试应用并恢复原前台。[真机证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-pcm-dynamics-20261130.json)。这是原生输出遥测，不等同真人听感或整游戏音频一致性。
