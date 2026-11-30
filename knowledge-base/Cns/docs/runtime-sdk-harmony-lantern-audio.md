# 《灯影·闹天宫》便携游戏音频

[English](../../en/docs/runtime-sdk-harmony-lantern-audio.md)

原生《灯影·闹天宫》戏单与关卡可选接入已有 `host.audio` PCM 音轨服务。历史 Android 对照和默认便携导出仍静音，以保持已有画面、操作及计时证据可复跑。不模拟 WebAudio，也不新增公共音频 API。

授权参考为 [7b774670 固定提交的原游戏](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows)。预处理在生成音频前核对原 `src/sound.mjs`、`src/foley.mjs` 及 `tools/compose-score.py` 的精确内容，调用原来的确定性音效合成及三幕配乐作曲器，不换用无关音乐。

## 构建

完成标准仓库构建，并准备原游戏源和授权字体。只有此可选音频方案需要带 NumPy 的 Python；原作曲器可以直接输出立体声 PCM 母带，因此无需 FFmpeg。

```sh
node runtime-sdk/examples/lantern-shadows/prepare-portable.mjs /path/to/LanternShadows out/lantern-game \
  --font /path/to/NotoSansSC.ttf --font-license /path/to/OFL.txt --audio --python /path/to/python
node --test runtime-sdk/examples/lantern-shadows/portable-audio.test.mjs
node runtime-sdk/examples/lantern-shadows/check-portable-audio.mjs out/lantern-game
node runtime-sdk/harmonyos/prepare.mjs --project out/lantern-game --verify-delivery-inputs \
  --esbuild /path/to/esbuild --out out/lantern-harmony
```

生成工程含一份 32 kHz 单声道 PCM16 音效库，覆盖 19 组音效及 195 个采样范围，包括固定原作使用的各播放速率。由于便携 API 没有实时播放速率参数，运行时直接选取已生成的采样范围。三首立体声 PCM16 配乐沿用原作曲、音符、种子及循环时长，通过分数相位加窗低通算法转为 16 kHz。配乐与音效都是清单独立资源，包含切幕时两个最大配乐音轨在内，均满足单文件 16 MiB 和解码缓存 24 MiB 上限。

适配保留原音效、声道和防重复策略，独立音效/配乐开关沿用原 `lantern-effects`、`lantern-music` 存档键。启用音频方案时，原生浮层在标题、游戏、暂停和结算视图提供这两个开关。动态音乐音量跟随原 dim/court 状态并采用有界 0.9 秒交叉渐变；快速换幕时先停止更早的渐出音轨，再接纳新配乐。原生输出归宿主生命周期，游戏关闭时回收其剩余音轨。

### Android 原生包

同一预处理游戏提供独立的 Android 入口，通过既有原生播放器安装 `openGame`，与原来静音的 `prepare.mjs` 对照分开。没有加入第二套关卡逻辑或音频实现。HarmonyOS 使用的 `portableEntry` 保持不变。

```sh
node runtime-sdk/android/player/build-aar.mjs --project out/lantern-game --v8-profile trimmed --out out/player.aar
node runtime-sdk/android/player/create-app.mjs --project out/lantern-game --layout standalone --aar out/player.aar \
  --esbuild /path/to/esbuild --id org.example.lantern --name 'Lantern Shadows' --out out/lantern-android
# 在生成的 Android 工程中使用既有的本地 Release 签名流程。
gradle assembleRelease
```

Android 导出器将 `@egret/native-engine-project` 解析到与 HarmonyOS 相同的第一方捕获门面。外部打包回归在注册该别名前失败，修复后通过；已从此前固定的音频预处理工程成功导出 85 个声明资源。外部游戏文件和音频母带不加入引擎仓库。后续 [Android 真机验收](runtime-sdk-android-parity.md) 独立记录了原生绘制、三幕打开、操作、恢复和实际 PCM 静音往返，导出成功本身不作为实测结论。

## 实测与边界

四项本地单测覆盖便携音轨策略、速率转换、输出终止后重试及快速换幕。实际原作导出通过 Node 宿主替身打开：开始操作请求第一幕配乐和音效库开场锣声；独立原生浮层开关均可点按并保存偏好，关闭后所有音轨回收。生成的 PCM 资产已读回，验证了实际采样范围和缓存预算。

32 kHz 音效库为 4,685,952 字节；三首配乐分别为 7,876,968、8,013,956 和 8,777,188 字节。两个最大配乐与完整音效库同时解码为 21,476,964 字节。[素材及测量记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-lantern-audio.json)。

16 kHz 配乐转换相对于原浏览器 MP3 减少高频细节；原生饱和混音、声道和音量也与 WebAudio 压缩器有差异。原生异步准备音频未提供精确播放游标，渐变使用游戏时钟。此为功能音频方案，不主张波形或听感完全一致；真机听感、音频中断、性能及全幕通关还需分别验收。

## 实际游戏真机检查

带音频的签名 ARM64 Release HAP 在 Pura 70 Ultra 进入全部三幕。独立 v30 本地诊断在新准备的副本中将[仅供 QA 使用的包装入口](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/lantern-shadows/qa-audio-probe.mjs)作为 portable.mjs 使用后打包，Release 游戏不含诊断。四个可见标志均通过：开场实际非零 PCM、双开关关闭时回调继续但非零采样不增长、仅配乐及正常游戏操作触发的仅音效。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-release-games-20261130.json)。证据为 PCM 活动和静音控制，不能视作声学输出、延迟或完全浏览器听感等价验收。
