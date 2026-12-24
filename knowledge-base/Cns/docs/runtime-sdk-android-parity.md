# Android Runtime SDK：共享原生能力与真实游戏验收

[English](../../en/docs/runtime-sdk-android-parity.md) | 简体中文

## 共享原生能力

Android 保留已有 ARM64 工程播放器、Rust GLES3 渲染器、原生服务及白鹭 5 兼容层。白鹭 7 的便携入口现可使用与 HarmonyOS 相同的有界高级 2D 和 World3D 配置，而不是另建渲染器。原生工程帧能力版本 6 启用 EGR3–6（旋转／裁边图集、索引网格、混合以及隔离效果）；扩展 World3D 光照和透明高级 HUD 单独要求便携世界能力版本 7。旧 AAR 即使支持 EGR6，也不能被静默视为支持此高级 3D 配置。

Android 适配器提供原生栅格、文字、图像页与系统编辑器及服务回调。已有工程资源读取、存档、取消及所有权保持不变。图像解码成自有的直通 sRGB CPU 像素；不可变页版本复用原生纹理生命周期。高级几何沿用已确认前驱、驻留批次和恢复协议，不需要第二套贴图或几何管理器。

可选的原生网络通过共同的 `@egret/native-player-network` 别名使用，并支持类型导入。仍需显式来源配置及锁定的渠道库；离线导出保持离线。共同的 `@egret/native-engine-project` 入口使同一游戏定义可用于两个平台。完整范围及限制见[便携游戏指南](native-portable-project.md)。

内置 V8 与系统 WebView 均提供便携音频方法。兼容 PCM16 WAV 资源复用共享 Rust 立体声混音器，并由 Android AAudio 输出。首次兼容请求才创建混音器；已取消或退役的音轨不会迟到播放。非支持音频或可选混音器不可用时，保留 MediaPlayer 回退。详见 [Android 音频契约](runtime-sdk-android-portable-audio.md)。独立游戏增加首个原生成功绘制前的加载提示，启动失败仍有可见反馈；生成的 Activity 保持原有系统边距、游戏布局和输入行为。

## 构建与安装

沿用 [Android 工程播放器指南](android-project-player.md)，使用 Node 26.7.0、JDK 17、Android API 36、Build Tools 35.0.0 和 NDK r27c。准备工程保留原游戏规则及兼容的美术资源。使用固定的[《风雪山神庙》源码](https://github.com/cnedwin/PortedGamesEgret/tree/8b7db2a36a58499020aa93fe11bbedb29f96dffe/SnowTemple)及[《灯影·闹天宫》源码](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows)。按[风雪山神庙音频准备](harmonyos-snowtemple-audio.md)和[灯影便携准备](runtime-sdk-harmony-lantern-audio.md)生成新游戏目录，保留素材及许可说明。

```sh
node tools/build.mjs
node runtime-sdk/android/player/build-aar.mjs --v8-profile trimmed --out out/player.aar
node runtime-sdk/android/player/create-app.mjs --project out/prepared-game --aar out/player.aar --esbuild /path/to/esbuild --id org.example.game --layout standalone --out out/android
gradle -p out/android assembleRelease bundleRelease
```

使用既有外部签名配置，签名密钥不进入工程。以下两个游戏均生成了本地签名的 ARM64 Release APK 及 AAB。诊断包有独立 ID，不进入正常游戏。原生桥接及游戏脚本以 `51e70926910273bedb963311f8c9397d4b735a5b` 构建（基线 main `10351981`）；之后的文档及贡献记录调整不改变实测可执行输入。

## 2026-11-30 Fold7 真机验收

最终运行均基于一台三星 Galaxy Z Fold7，Android 17/API 37，Javet 6.0.4 裁剪 V8 15.8.62.52 与 GLES3。短项 UI 测试使用实体设备上的 Android Shell 触摸注入，不等同真人手指。采集时手机保持点亮解锁。本地 APK v2 签名与 AAB 签名、结构均已核对，未提交 Google Play。

| 能力 | 实测结果 |
| --- | --- |
| 共享渲染／UI | 高级 2D 模式与图集替换，真实 PNG／栅格透明度和中英文文字、字形断言；系统单行编辑聚焦、变化、确认以及多行取消标记。 |
| 高级 World3D | 材质贴图、光照、阴影、透明高级 HUD。移动相机未增加几何批次（保持 1 批）；前后台恢复创建第二个 EGL 上下文及恢复批次。恢复前后 1,603,602 个舞台像素逐个完全一致。返回 2D 后驻留页由 3 减至 1。 |
| 网络 | 与鸿蒙使用同一自制夹具；HTTPS 200、WSS 原样回传 [0, 255, 42]、未列入来源拒绝、发起后立即取消并取得 AbortError（未测服务器是否收到请求）。四个结果块和三个 WSS 阶段标记均为绿色。公网回显服务不等同客户后台。 |
| 音频 | 灯影的三幕均观察到原生非零 PCM。两项音频控件静音后，稳定非零帧计数保持 383,188，恢复开启后增长至 470,522。暂停切后台稳定区间的回调帧计数保持 272,448；恢复的 1,781,780 个舞台像素最大 RGB 通道差为 3/255。 |

### 真实游戏包

| 游戏 | 签名 Release APK | 签名 AAB | 真机结果 |
| --- | ---: | ---: | --- |
| 风雪山神庙（67 项声明资源另加一个 HTML 入口） | 85,704,205 字节 | 37,708,780 字节 | 打开原章节，原生触控移动／出枪，恢复 EGL 和 17 个驻留页；经原暂停菜单存档，强停重开后从标题「继续上回」回到雪夜山路。 |
| 灯影·闹天宫（85 项声明资源另加一个 HTML 入口） | 95,769,827 字节 | 43,106,239 字节 | 实际打开三幕，原生触控攻击，通过 PCM 计数验证原配乐与音效；前后台恢复 39 个驻留页。 |

分别取得一次冷进程首绘样本：风雪山神庙 657.44 ms，灯影 565.54 ms。这是原生绘制回调的记录，不是显示呈现时间、同机成对性能测量或 p95。

独立风雪山神庙诊断完整跑了两重剧情、陆谦再战及守场路线。首轮跑完全程，但录得 21 条非路线原生输入；未修改的严格检查器如实拒绝该回执。随后使用同一个 APK，在无外部输入情况下复跑。原检查器通过：**28,073 个玩法步、30,298 次场景捕获、28 个检查点、零非路线触点、乙／甲评价、守场第 10 拨**；存档进度与鸿蒙诊断相符。最大分批几何数据 2,064,444 字节，最大分批绘制数据 29,616 字节，均低于 2 MiB 包上限。诊断独立于正常游戏，不把模拟器结果当作实体渲染验收。

[按版本记录的真机及包体证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-parity-20261130.json)保留包哈希、未通过严格检查的首轮、原始回执哈希、实体设备截图指纹及实际计数。构建验证包括 Node 143 项通过（已有条件跳过 1 项）、Rust 55 项通过、可选 PCM 链接回归、严格 TypeScript 声明及源码包清单。相关夹具复用已有 Android 与共享渲染测试，不重写历史结果。

## Fold7 真人中文输入与听音

2026 年 11 月 30 日，测试者在 Android 系统键盘上分别完成原生单行和多行编辑。两次确认都返回了夹具要求的完整文字，多行结果保留了指定换行。第三次输入文字后取消。应用在三项操作中各收到一次焦点事件，并分别记录到 17、3、1 次内容变化，三项的中间文本均出现了汉字。另一次未输入即取消返回了预期状态，单独记录。自动化负责启动和读取结果，记录中没有用户输入的原文。这次未采集输入法候选选择或组合区间。

《灯影·闹天宫》第一幕的听音清单包括配乐、攻击音效、分别静音、暂停与恢复，以及有无可闻中断或爆音。测试者的整体反馈为“一切正常，我认为是合格的”。测试者未逐项评分，也未说明声音从哪种设备输出。

原生混音器另有独立记录。最后一次采样时，输出回调累计 10,955,424 帧，其中 10,727,876 帧含非零采样；累计启动 36 个声音、释放 35 个。这些计数描述送往输出流的 PCM 信号。本次没有麦克风录音或声学延迟测量。两个签名 APK 均采用 `51e70926` 的裁剪 V8 15.8.62.52 播放器。[设备、构建哈希和结果](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-human-ime-audio-20261130.json)

## 尚未覆盖的范围

实测覆盖一台手机、两个真实游戏入口，以及本次真人编辑和听音。更广泛的编辑器与输入法验收仍在 [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) 跟进。其他机型、三幕全部通关、声学延迟及输出路线、蓝牙与通话中断、闲置音频功耗、长时性能和客户特定网络／渠道 SDK 仍需单独验证。

## 可选的原生动态视口与首帧确认

Android 播放器工程清单和 portable 定义都设置 `dynamicViewport: true` 即可开启。默认仍是固定舞台及留边。开启后占满实际原生绘制表面，等待测量，再通过带版本、不可变的 `host.viewport.current` 提供逻辑 DP 长宽、物理像素长宽、密度及相对于实际表面的可见安全区边距。

工程通过 `resize(viewport)` 负责布局（返回舞台每轴不超过 4096 单位）。触摸仍沿用共享输入会话，等待测量或已被替换的视口不能投递旧接触。工程可以同时实现 `confirmFrame(frameId)` 与 `retireFrame(frameId)` 回调。前者仅在同一图形代际成功绘制发出的帧之后调用；被中断的帧退休，不视为已显示。工程可等待真实加载画面提交后再发布体积较大的后台资源。

使用 [`@egret/native-game`](rsdk-shared-game-entry.md) 的游戏用 `create` 收到的服务 `resizeStage` 更换舞台，可以在打开之前调用，也可以在自己的 `resize(viewport)` 里调用。Wing 游戏两者都不用写：选项里有 `fit: 'expand'`、`'fixedWidth'`、`'fixedHeight'`、`'fixedNarrow'` 或 `'fixedWide'` 时，Wing 会替它开启，像网页按窗口计算那样按测得的表面计算舞台，并通过 `game.browser.onScreenChange` 告知新的舞台。见[原生播放器里的 2D 游戏和皮肤界面](wing-mobile-builds.md#原生播放器里的-2d-游戏和皮肤界面)。

Java 和 portable 会话回归涵盖安全区测量、尺寸或图形代际变化、接触退休、真实绘制确认和旧帧拒绝。SDK36 Java 编译及 JVM 夹具不等同于物理屏幕呈现、实际挖孔几何、旋转／折叠行为或延迟的验收。此可选能力未增加单独的逐帧 GPU 渲染分辨率缩放、原生键盘映射或新的绘图后端；Android 真机验收仍独立进行。
