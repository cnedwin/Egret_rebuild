# 为 HarmonyOS 原生音频宿主准备《风雪山神庙》对白

[English](../../en/docs/harmonyos-snowtemple-audio.md)

便携版《风雪山神庙》沿用原作配乐、环境声音、拟音采样区间和八段中文对白。HarmonyOS PCM16 混音器可直接播放游戏原有的 22,050 Hz 单声道 PCM WAV 音库，但不能解码 MP3。可选的本地准备步骤仅将八段已经来源校验的 24 kHz 单声道 MP3 对白转为同采样率的单声道 PCM16 RIFF WAV。共享游戏在目录声明派生对白路径时使用它，否则保留原有 MP3 路径。Android、iOS 的原有打包步骤无需改动。

安装工程固定的 Node 版本及《风雪山神庙》原有准备、构建依赖。提供[原作源码](https://github.com/cnedwin/PortedGamesEgret/tree/main/SnowTemple)、本地 Playwright 和支持原 MP3 解码的 Chromium 可执行文件。来源锁记录输入工程的身份，原游戏素材条款和署名继续有效。Chromium 用离线音频上下文解码，不访问网页，也不传送素材给外部服务。交付的 RSDK 不额外内置 Chromium、Playwright 或新的运行时编解码器。

在引擎仓库执行，输出到新的独立本地目录：

```sh
node runtime-sdk/examples/snowtemple/lock-full-source.mjs /path/to/SnowTemple > work/snowtemple-source-lock.json
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs /path/to/SnowTemple work/snowtemple-full --full --source-lock work/snowtemple-source-lock.json
node runtime-sdk/examples/snowtemple/prepare-harmony-audio.mjs work/snowtemple-full work/snowtemple-harmony-audio \
  --playwright /path/to/node_modules/playwright --browser /path/to/chrome
node runtime-sdk/harmonyos/prepare.mjs --project work/snowtemple-harmony-audio \
  --esbuild /path/to/esbuild --out work/snowtemple-harmony
```

按[HarmonyOS 宿主构建指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)构建输出的 Stage 应用。转换会拒绝与来源锁不一致或缺失的原始文件、旧版已准备驱动、已存在的输出目录，以及位于输入之内的输出。应先用同一引擎仓库重新生成完整项目，再做转换。转换保留输入的生产或诊断入口、全部原始 MP3、既有 WAV 音库和拟音采样区间。新增 WAV 及派生目录，并在 `dialogue/pcm-provenance.json` 保留原件、派生件 SHA-256 校验值。交付游戏时继续附原有许可文件。派生媒体不进入引擎源码仓库。

最小回归命令：

```sh
node --test runtime-sdk/examples/snowtemple/prepare-harmony-audio.test.mjs
```

2026-11-30 使用 Chromium 157.0.8103.6 解码来源锁中的八段实际对白，均得到有声音采样的 24 kHz 单声道 PCM16 WAV，总计 945,536 字节。生产与诊断入口的派生指纹一致。Node 实际调用准备后的音频入口验证八段对白选择 WAV，原有目录仍选择 MP3。此证据覆盖本地资源准备和路径选择，不代表实体扬声器播放、音频延迟、整款游戏真机通关或通用原生 MP3 解码验收。[转换记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-snowtemple-dialogue-preparation.json)
