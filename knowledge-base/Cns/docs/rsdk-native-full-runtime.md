# RSDK 完整原生运行时

[English](../../en/docs/rsdk-native-full-runtime.md)

原生游戏应保留同一白鹭 7 工程的玩法与画面品质。原生渲染器无需模拟任意浏览器全局 API。原生优势须以同一设备、同等画质和操作下的内存、帧节奏、功耗等数据证明。

## 交付顺序

| 工作包 | 交付内容 | 依赖 |
| --- | --- | --- |
| R1 | 可组合驻留帧、高频材质、普通蒙皮调色板和高级 HUD | E3DA 基线 |
| R2 | 同一场景组合贴图 PBR、动态灯光、雾、阴影和蒙皮 | R1 |
| R3 | 原生段落文字、复杂 UI、动画、裁剪、特效、平台编辑 | R1；与 R2 并行 |
| R4 | HDR、环境光照、粒子、后处理、反射及明确的跨平台着色器契约 | R2 与相关 R3 合成能力 |
| R5 | 共享生命周期、宿主服务、资源加载与发行打包 | R1；与 R2–R4 分期推进 |
| R6 | 驻留和复制优化、压缩资源、异步准备、帧节奏和实测画质档位 | 已验收的前序能力 |

此表是交付计划，不是当前可用性表。平台、设备证据均绑定具体版本；源码准入、构建、模拟器、宿主 GPU 与实体手机结果分别记录。


## R1–R6 整合交付范围

R1–R6 目标现已具备以下有界原生源码档位：可组合驻留材质／蒙皮／HUD 至 v20、光照／阴影／PBR、原生 UI 文字／遮罩／编辑、HDR／反射／深度后处理、分别手写的 GLES GLSL 和 Metal MSL 钩子，以及其所声明宿主上的原始几何分段、原生 ETC2、程序预准备、存档／网络／窗口服务、可选 PCM 动态处理、帧节奏与仅世界场景缩放。安装后的渲染器／宿主实际报告能力，不能只根据导出器推断；旧工程沿用原选择与资源预算。

至 [PR #655](https://github.com/cnedwin/Egret_rebuild/pull/655) 的保护式整合已新增有界直通立方体[图像环境光照](rsdk-native-composable-ibl.md)、定向级联和点光源[阴影图集](rsdk-native-shadow-atlas-contract.md)，以及独立协商的[UV0 与广告牌](rsdk-native-uv-billboard-contract.md)，均有 GLES 和 Metal 实现。R3 新增[驻留静态图层及 World3D HUD](rsdk-native-static-layers.md)、独立编码 sRGB UI 和[原生声明式视图](rsdk-native-declarative-views.md)。固定原源码的哪吒闹海集市（确认、出售、缓存拖影复用和法宝合成）及桃溪县令空地详情，使用同一来源模块，在 Windows 实体 GPU 双后端和 Fold7 裁剪 V8 实测；取消、资源退休和重开独立记录。这是真实代表性界面，不等于全部玩法或真人输入法验收。此前缺失的 Unicode 属性正则字面量经[有界构建期转换](rsdk-trimmed-unicode.md)解决，不代表完整 Intl 或浏览器模拟。

R6 已记录[同输出受控性能与生命周期](rsdk-native-performance-baseline.md)：Fold7 四段 45 秒 A/B/B/A 对照、九个固定色彩探针（最大通道差 3），以及先前 direct 路径各 600 秒的持续运行及恢复。浏览器回调、原生 CPU 提交、实体屏幕呈现、GPU 时间和能耗为不同指标；后三项本轮未能测得，不据此宣称普遍性能优势。完整原版《风雪山神庙》APK 另行验收。鸿蒙源码／构建和 iOS Metal／模拟器结果依具体能力而定，不能替代签名实体设备及 Top20 机型验收。任意 GLSL 到 Metal 的自动翻译、尚未支持的浏览器 API、独立次级 UV 布局及更广泛场景／特效配置仍明确拒绝，而非静默降级。

## R1：可组合驻留帧

E3DB 复用 E3DA 有界的流式几何、实例数据段、独立蒙皮调色板、有序绘制表以及透明 HUD。不为每一种材质组合新建一个协议。E3D1–E3DA 保留原准入规则与原生 ABI。

显式选择：

```js
createPortableWorld3D(currentView, {
  composableWorld3D: true,
  residentGeometry: true,
  streamGeometry: true,
  skinning: true
});
```

可组合配置允许实例与普通透明数据段。普通蒙皮仍显式启用；R1 不允许蒙皮实例组与透明实例。R4 通过独立协商扩展[叠加粒子组](rsdk-native-composable-particles.md)，不允许普通透明实例。共享游戏声明 `world3d.composable`，其他能力按实际使用声明。原生二进制独立公布可组合版本 1 或更高；旧二进制拒绝该格式。能力报告仅表示源码导出器，而非证明已安装 GPU 的表现。

本阶段支持 Standard、基础颜色 Unlit、不透明、剪裁透明（opacity 为 1）、普通透明与叠加透明（禁用深度写入与投射阴影）、刚性自动实例化，以及现有 EGR2–EGR6 HUD。保留已有的材质与纹理限制、几何单包 2 MiB、几何驻留 16 MiB、64 组及原活跃行上限。R1 本身不支持高级灯光与 Alpha 遮罩 HUD 效果。[R2 可组合原生光照](rsdk-native-composable-lighting.md) 与 [R3 原生 UI Alpha 遮罩](rsdk-native-alpha-mask.md) 分别通过独立能力准入扩展对应数据段。其他高级灯光、FX 段、任意浏览器 API 与三端完整视觉等价留待后续。

绘制记录仍为 132 字节。偏移 92 的低位标记为双面（1）、顶点颜色（2）、透明（4）、剪裁透明（8）、Unlit（16）、叠加（32）。高 24 位无符号数描述剪裁阈值或透明度，两者互斥；保留位及冲突组合拒绝。先绘制不透明与剪裁项，再绘制排序后的透明项。剪裁按基础色纹理和顶点 Alpha 丢弃像素；普通透明继续深度测试但不写深度。叠加使用源 Alpha 与目标颜色相加，保留目标 Alpha。

同游戏时刻重试、设备恢复重新构建不可变几何、调色板、材质和实例快照。仅同设备代际中已确认的前驱帧可引用几何或增量。三端使用各自已声明的设备能力及资源所有权，不静默降低被拒绝的能力。

## 复跑与状态

程序测试覆盖协议准入、旧协议拒绝、实例增量、自动分组和精确恢复。组合 FPS 样例使用相同指纹固定的原模型与放置准备流程，并加入原创程序化剪裁与叠加效果：

```sh
node --test runtime-sdk/project/world3d-composable.test.mjs runtime-sdk/project/world3d-mixed-materials.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <固定-FPS-目录> <新工程> --composable
```

使用现有原生导出器及共享浏览器参考构建。实机结果及待验证项在计划之外独立记录。

### 限定硬件实测（2026-11-30）

[设备记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-full-runtime-r1-20261130.json)。RTX 5090 Laptop ANGLE D3D11 GLES3 实际绘制三个 E3DB 材质／HUD 状态：九个分析像素探针最大通道误差为 1；EGR6 与 EGR2 恢复均逐像素一致。原始双骨骼旗帜带实例组合，在两种姿态下均与普通参照逐像素一致；仅更新骨骼时零几何批及实例行上传。七个 E3DA 兼容状态也通过。

准备好的 FPS 样例保持 189,652 个三角形与六次世界绘制。Fold7（Android 17，裁剪 V8 GLES3 Release APK）剪裁交互改变 1,616,240 个比较像素中的 33,607 个；自动与显式实例分组、后台恢复与重开均无像素差异。仅镜头及剪裁变化不重传几何或实例行。各采样状态的短时提交间隔 p95 为 8.590–9.792 ms（30 预热后 180 样本），不代表受控浏览器／原生性能对照。桌面硬件 WebGL2 和 WebGPU 均通过相同剪裁、分组与重开路线。

本记录未验收实体 iPhone 或实体 HarmonyOS 上的 R1 帧；不宣称完整原生等价或持续功耗优势。

商用 DevEco 已成功构建 ARM64 Release HAP（9,374,810 字节，未签名）。已连接 Pura 70 Ultra，HarmonyOS 7／API 26；现有签名配置不覆盖独立测试包，未覆盖或安装任何应用。

最终 [Apple CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46379492609/job/141714892735) 在 Apple Paravirtual Metal 通过三个 E3DB 材质／HUD 状态及恢复，iOS 模拟器门禁成功。[PR #647](https://github.com/cnedwin/Egret_rebuild/pull/647) 已合入，实体 iPhone 仍未验收。

## R4 场景线性后处理阶段（第 7 版）

启用 `composablePost: true` 并声明 `world3d.composablePost`。现有 view 回调返回 `post` 参数，例如 `{post:{bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},fxaa:true,vignette:.35,contrast:1.13,saturation:.94}}`。PST1 是有界后处理数据，而非任意浏览器接口。采用不透明 World3D 背景，先在 RGBA16F 目标完成绘制与混合，再执行 ACES；复用白鹭 3D 的双滤波降采样／升采样泛光及显示空间 FXAA，最后合成 EGR2–EGR6 UI。泛光层数受请求值和实际尺寸约束，强度为零无需泛光目标。HDR、深度、金字塔、可选 RGBA8 FXAA 与最终颜色／HUD 纳入共用 64 MiB 目标预算；设备不能创建附件时明确拒绝，不静默降低品质。同刻恢复保留编码参数，关闭或尺寸改变释放旧目标。

[RTX 范围验收](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-post-20261130.json)：九个共同原生夹具状态、五个解析 RGB 探针精确一致；九个 EGR6 HUD 标记精确一致。泛光改变 3,992 像素，稳态重复、关闭和重新开启逐像素一致。真实 EGL pbuffer 从 144×96 变至 96×64，几何保持驻留，完整恢复逐像素一致。不作浏览器／原生帧时优势声明；Apple Metal 和移动端单独验收。SSAO、深度感知自定义后处理、任意浏览器 GL Hook、更宽 HDR 实例颜色和完整游戏品质仍待完成。

## 有界光栅能力及宿主服务累计整合

E3DB v8 将[平面反射](rsdk-native-composable-reflection.md)、场景线性后处理、[逐用途采样器](rsdk-native-composable-samplers.md) 和 R2 光照及贴图、v5 粒子、R3 HUD 独立协商后组合。WFX1 按 LIT1、REF1、MAT1、PST1、SMP1 排列。先向独立 LDR sRGB 颜色及深度目标绘制镜像，随后仅主 HDR 通道使用半浮点场景线性混合；HDR 与 FXAA 在 HUD 前统一解析一次。所有附件纳入已校验的共享预算，布局改变时先清除过时所有者。综合源码夹具复用几何并改变实例 Alpha、复用镜像内容，并恢复当前捕获时刻。此前各独立实体设备记录不代表累计源码验收。iOS 可选 HTTPS/WSS 遵循[原生网络契约](native-network-production.md)，托管测试不能代替实际 TLS 与已签名 iPhone 验收。

### 组合原生 GPU 验收

在 RTX 5090 Laptop（ANGLE D3D11 GLES3）上，v8 组合夹具在同一帧完成方向光阴影、平面反射、不同采样器的 PBR 贴图、实例加法粒子、HDR Bloom/FXAA 与 EGR6 色彩矩阵 UI。未变化的反射复用像素精确一致；粒子变更产生 1,175 个不同像素，HUD 蓝色探针精确。首次驻留几何批传输 2,428 字节，后续归零；实例更新为 288、0 和 16 字节，反射更新／复用时为 6／4 次世界绘制。新上下文完整回放精确，退出后几何与实例资源归零。

独立裁剪 V8 GLES3 Release 验收 APK 在实体 Fold7（Android 17）执行组合场景。共对照 1,503,502 个画面像素：复用、切后台重建（两个上下文）和清除粒子变更均精确一致；实际输入改变 28,796 个像素。短时帧提交间隔 p95 为 9.05–9.84 ms（30 帧预热后 180 样本），不属于完整游戏或同机成对性能结论。稳态几何传输未增加；测试退出独立 Activity 并恢复原前台。[组合真机回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composed-pipeline-20261130.json)。更广原生能力一致性、实体 iOS／鸿蒙、完整原作仍待验收。

## 可移植游戏的自动画质

Android 与 iOS 上的 `createPortableWorld3D` 会自动调整已有可组合场景的细节，无需新增配置。内置模型和地形 LOD 使用[浏览器的细节倍率](world3d-app.md)。场景没有后处理或阴影也能生效。Android 使用前台累计毫秒数，iOS 使用宿主单调时钟，仅统计连续确认的运行帧。采用[移动端计时规则](world3d-app.md)，宿主未提供目标时，接近 30 Hz 的稳定帧节奏按主动限帧处理。暂停、切换场景、调整视口或帧确认中断后重新统计。恢复同一帧时沿用原始参数。有单调时钟时，适配器分开统计游戏采集和帧包编码。大多数帧仅采集就超过预算时，不因慢帧而降低细节。压力来源不确定时，可试降一档两个窗口，平均帧耗时至少改善 5% 才保留，试调失败后冷却 30 个窗口。两个阶段均不能测出 GPU 完成时间。

从高到低，已启用的泛光金字塔默认使用 4、3、2 层。Wing 在高画质下保留原有的 5 层，中低档也使用 3、2 层。游戏显式写入层数后固定采用该值，即便写入的是初始值。普通单方向光阴影图的目标依次为原始尺寸、1024、512 纹素，不放大小图。滤波半径超过图块宽度的一半时，编码器保留能够容纳滤波范围的较大尺寸。使用默认光源图块的级联与点光源阴影图集采用相同的上限。编码器根据选定尺寸重新计算各投影和投影物掩码。原生图块边长必须一致，因此有受保护的可见投影物时，整张方向光阴影图或共享图集保留原始尺寸。显式指定光源图块时，高级图集保持原尺寸。提供反射描述符时，普通阴影和高级图集都保持原尺寸。

[小面积静止镜面](rsdk-native-composable-reflection.md)可每隔 1、2、4 次调用刷新一次，显式设置的间隔优先。自动模式下，相机变化或检测到镜中物体运动时立即刷新。原生反射仍不能与依赖相机的 `Lod3D` 组合使用。支持[采样器扩展](rsdk-native-composable-samplers.md)的播放器可调整常驻的大尺寸普通 World3D 图页，任一视图中受保护的材质均沿用原采样。旧播放器和原生压缩图页保留原采样。

自定义后处理或显式指定场景比例时沿用原有配置。缺少时钟或帧确认、iOS 诊断采集时也保留原配置。宿主不会新增渲染步骤或强制游戏声明新能力，自动画质保留界面分辨率和游戏时钟。温控限帧会减少每秒采集次数。实际性能仍需真机测量。

渲染目标另有 64 MiB 的安全上限。Rust 在分配前核算场景颜色与深度、阴影、镜面、后处理、环境光遮蔽和水面回读所需的空间。带后处理的可组合场景超出上限时，Android 和 HarmonyOS 可缩小 3D 渲染目标，保持界面原有的物理分辨率。显式指定的场景尺寸保持不变。iOS 对没有放置保留图层的可组合帧，可缩小包含界面的 Metal 绘制表面并重试一次。重试复用已捕获的帧，不重复读取输入或推进模拟。两条路径均以 1/64 为步长按比例调整，宽高最低为原来的四分之一，仍无法容纳的帧会被拒绝。逻辑坐标和触摸视口保持不变。

### 帧率目标与温控限制

兼容的播放器可提供 `worldFrameStatusV1()`。编码器在首个确认的帧间隔读取一次，连续自动调节期间约每秒再读一次。低字节为有效目标帧率 30、60、90 或 120 FPS，0 代表未指定。高字节表示热状态，0 为未知、1 为正常、2 为升温、3 为严重。JavaScript 桥缺失、抛出异常或返回无效值时，编码器清除旧样本并沿用原计时策略，原生宿主的限帧仍然生效。游戏无需增加帧包扩展或配置。

这四档对应的帧预算约为 33.3、16.7、11.1 和 8.3 毫秒。屏幕上限可以限制已有请求，高刷新率本身不会提高目标。帧率目标或温控限制变化后重新统计。低于目标的 90% 视为有压力，常规恢复门槛为目标的 95%。因此，明确要求 30 FPS 的游戏稳定达到 30 FPS 后即可恢复细节，无需追赶 60 FPS。

[Android 播放器](rsdk-native-adaptive-rendering.md)从 API 29 起监听 [PowerManager](https://developer.android.com/reference/android/os/PowerManager)。MetalKit 宿主使用 [ProcessInfo 热状态通知](https://developer.apple.com/documentation/foundation/processinfo/thermalstatedidchangenotification)。系统报告的是热压力档位。播放器只调节自身帧率，无需游戏配置或机型名单。

| 系统报告 | 游戏请求帧率 | 自动画质上限 |
| --- | --- | --- |
| Android NONE 或 Apple nominal | 恢复后使用原目标 | 原有上限 |
| Android LIGHT、MODERATE 或 Apple fair | 90/120 降至 60，60 降至 30，30 保持不变 | 中 |
| Android SEVERE 及以上或 Apple serious、critical | 30 帧/秒 | 低 |

热压力上升后立即限制后续采集。Android 未指定帧率也未请求自适应高刷时，按屏幕在当前分辨率下的最高刷新率决定上限，因此 120 Hz 的屏幕自动降到 60 Hz 时，上限仍是 60 帧/秒。若刷新率未知，有热压力就限制在 30 帧/秒。启动时没有热状态信息则沿用正常节奏。限帧期间若丢失读数，保持当前限制，等重新取得有效的降温读数。前台热状态持续稳定在较低档位，每满 15 秒放宽一级。档位变化、时钟倒退或切到后台会重新计时，回到前台重新读取系统状态。恢复过程中，画质桥报告当前生效的限制。

编码器每个完整采样窗口最多降低一档细节。热限制生效期间暂停升档，解除后先冷却 10 个窗口，每次升档需连续 10 个健康窗口，减少反复切换。只有 CPU 压力或存在未声明的稳定 30 Hz 上限时，只恢复因热压力降低的细节。纯 2D 游戏保留像素、文字和输入坐标。按采集次数推进的游戏在限帧时可能变慢，按实际经过时间推进可让模拟速度独立于显示节奏。

受控测试 `runtime-sdk/project/world3d-post.test.mjs` 和 `runtime-sdk/project/wing-particles.test.mjs` 核对编码后的细节、显式设置、重试和恢复。Android 的 `PlayerFramePacerTest` 与 iOS 的 `test-thermal-pacing.c` 在无需加热手机的条件下检查时钟和档位变化。持续温度、帧节奏与功耗仍需另行真机测量。

## R6 原生帧节奏目标

便携工程清单可填写 `"nativeFrameRate": 30`（也支持 60、90、120）。该值是温控生效前的常规目标，未填写时使用宿主默认值。Android 使用实际 Choreographer 时间戳和单帧在途，跳过过早的显示回调而不额外推进游戏逻辑；暂停或上下文变更后不爆发式补交帧。录像／回放基准继续使用独立校准节奏。iOS 将目标传给 MetalKit；鸿蒙配置现有 Stage 定时器。这里是请求目标，不保证显示刷新率，也不能替代实测帧时。

实体 Fold7 以同一组合场景、相同脚本哈希以及裁剪 V8 GLES3 AAR 做 30、60 目标的 ABBA 对照。30 帧预热后 180 样本的帧提交间隔 p95：30 目标为 35.779–36.080 ms，60 目标为 18.871–19.220 ms。四轮均通过静态复用、输入粒子变更、切后台恢复、清除，跨目标各状态的画面哈希一致。这证明可选帧节奏控制不改变渲染品质，并非固定负载性能、温控或功耗收益。三套导出器和 Java 截止时间回归通过，iOS 已生成目标配置，鸿蒙商用 SDK 未签名 HAP 构建通过；实体 iOS／鸿蒙节奏仍待测。[证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-frame-rate-20261130.json)。

### v6–v8 已接纳的 Apple 执行证据

已合并 [PR #651 的 Apple 门禁](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) 在对应提交上验证 5 个可组合反射状态（8,552 个变化像素）、9 个场景线性 HDR 后处理状态（普通／加法 HDR、调色、泛光、HUD 隔离、目标复用、尺寸切换和恢复）、3 个采样器状态／9 个探针、以及 3 个同时携带 LIT1 REF1 MAT1 PST1 SMP1、两个实例组和不变 EGR6 HUD 的 Metal 组合状态。iOS 26.2 iPhone 16 模拟器完成 JavaScriptCore、Rust 解码、Metal 像素、释放和重建。以上为托管原生与模拟器结果，不代表实体 iPhone 性能或验收，后续 v9–v12 契约另行验证。

## R6 原生材质程序预准备

独立协商 `world3d.nativeProgramPrewarm` 的 Android 与鸿蒙 GLES 宿主支持从 `@egret/native-world3d` 调用 `await prepareNativeWorldPrograms(host, declarations, {signal})`。组合世界编码器须使用同一不可变着色程序声明。不传声明时准备八个原生材质／实例和阴影程序。借用既有可取消宿主具名动作，接纳最长 49,120 字节的有界 Base64 目录，在真实当前 GLES 所有者上编译，包括游戏打开期间。只有已经准备但尚未持有场景数据的程序所有者可以跨 Loading UI 帧保留；一旦真实绘制世界，退出世界即按既有语义释放。上下文丢失后失效。返回数量是已驻留的材质／阴影程序，不涵盖全部 GPU 管线，准备不提交或确认可见帧。Metal 不声明任意 GLSL 预准备。GLES 对脚本调用者异步，但不保证 GPU 驱动并行链接。

Windows RTX 5090 Laptop/ANGLE 自制 hook 夹具独立上下文冷／热／热／冷提交分别为 840.42／65.38／66.66／820.15 ms。准备本身分别需 1,011.60 和 1,018.27 ms；四轮画面一致，已准备的 22 个材质／阴影程序在首次绘制期间不增加。首轮暴露 Loading HUD 会提前释放目录的缺陷，修正后世界退出复验程序、几何和实例均归零。私有原版《风雪山神庙》目录（16,776 字节，七组声明）在不含几何时编译 38 个程序耗时 2,715.90 ms；不分发原作源码。以上为局部 CPU 调用时长；提前准备更多变体增加总工作量，不宣称点击到首帧或整游戏性能提升。

实体 Fold7 独立裁剪 V8 GLES3 夹具通过异步动作报告 12 个已准备程序、234 ms 准备请求。输入、复用、后台恢复和清除通过：1,503,502 个像素中变更 28,769，其他对照精确一致。前两次在绘制前失败，裁剪 V8 缺少浏览器 `btoa`；改用便携编码并补回归后通过。鸿蒙邮箱回归覆盖布局就绪前准备、取消及重试，商用 SDK Release 未签名 HAP 构建通过；实体鸿蒙时长及 iOS 原生管线准备度分别验收。[证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-program-prewarm-20261130.json)。

## 原生仅 3D 场景分辨率

独立协商的 GLES 能力 `world3d.composableSceneScale` 是现有可组合场景线性后处理方案的可选能力。游戏通过 `nativeWorldSceneScale(viewport, ratio)` 根据测量得到的实际原生表面及每 DP 像素倍率计算有界的整数目标，将其作为当前 World3D 视图的 `sceneScale` 并在 `createPortableWorld3D` 中开启 `composableSceneScale: true`。倍率不能超过测量密度。RSL1 保留实际物理 HUD 尺寸，不一致的表面尺寸会被拒绝；未使用此选项的旧帧包不变。

世界绘制、深度、分块光照、Bloom、SSAO 和自定义后处理在明确的场景目标中运行，FXAA 也在其中完成，然后以正确的 sRGB 插值写入物理分辨率的合成器。阴影图与反射目标保留各自声明的尺寸。SharedFrame2D 随后按物理分辨率绘制，包括裁剪和特效目标。预算同时计算场景局部的 RGBA16F、深度、Bloom、FXAA、AO 和 sRGB 解析目标以及全分辨率 HUD。仅调整场景分辨率不要求重传几何。同一帧的恢复采用已捕获的倍率，不再读取可变视口。不使用场景线性后处理的原生方案或 Metal 不声明这项能力。

Windows RTX 5090 Laptop GPU 上的原生 GLES（ANGLE）使用自制夹具，在 144×96 物理输出上分别绘制 144×96 和 72×48 场景。后处理像素网格中相邻红色通道从 59、214、59、214 变为 124、124、190、190，物理分辨率一像素蓝色 HUD 边缘保持准确。半分辨率重复输出及三个重建上下文恢复输出均与原帧像素指纹一致，关闭缩放与原全尺寸输出一致。首次 640 字节几何批次之后，仅修改倍率的几何上传为零；实际物理尺寸不一致时拒绝该帧。同时验证了缩放后的 Bloom、FXAA、SSAO 与自定义调色组合，并在回到仅 HUD 后退休几何。Android／鸿蒙 GLES 源码目标交叉检查通过，Android SDK36 Java 及 JNI 分别完成编译和语法检查。这是受控原生 GLES 像素证据，并非手机真机、iOS Metal 或性能验收。公开夹具未引用原游戏素材。

### 原始《风雪山神庙》源码的受控原生绘制

本地装配采用 PortedGamesEgret 中 `8b7db2a36a58499020aa93fe11bbedb29f96dffe` 的原始《风雪山神庙》快照，50 个源码模块中 46 个字节不变，另四个只做机械式宿主接点适配。57 个原始素材文件均保留，另由原始对白文件生成八个 PCM 别名。未使用替代场景、精简游戏或 WebView 渲染器。

在 Windows RTX 5090 Laptop GPU 上，采用 Rust GLES3、ANGLE D3D11 及原生渲染器版本 `a915a22565608deae7dfc88168cd6a80d5cace71`，由真实原游戏源码提供加载、标题、原开场剧情、雪路、草料场首战（通过原摇杆走到场景）及行囊帧。受控 1440×810 物理输出上，低、中、高画质场景分辨率分别为 960×540、1200×675、1440×810。24 个采样帧包均成功绘制，12 次新建图形上下文恢复与同一采样帧逐像素一致。高画质标题驻留 54,127,252 字节几何，91 次 World3D 实际绘制共 6,524,274 个三角形；草料场首战驻留 32,935,180 字节，61 次绘制共 4,122,951 个三角形。所有几何传输包不超过 2 MiB；三个画质的相邻稳态采样均无需重传几何。原生渲染器为低、中、高画质分别预准备 34／38／38 个材质程序。回到仅 HUD 时驻留几何退休。

帧包采集采用受控的确定性整段文字栅格器，并非系统原生字体。原 UI 布局／美术／规则、原图像素材、GLSL 与 GLB 数据均保留，但本次不视为原生文字观感、音频、无障碍、真人实体输入、设备后台恢复或全游戏通关验收。仅公开来源身份、数值结果及像素指纹，原始素材及截图仍保留在私有验证环境。程序预热及 CPU 帧耗时为单次观测，不等于 GPU 耗时、p95 或移动端性能验收；首个标题帧仍有待测量的较大流水线成本。没有由此产生最终游戏包或真机安装的结论。

[受控 Windows 源码驱动证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-snowtemple-windows-20261130.json).

## Android 独立宿主的窗口及键盘所有权

Android 独立工程可显式填写 `nativeWindowControls: true`，声明 `host.windowControls` 和／或 `input.keyboard`。嵌入布局拒绝该选项，宿主必须在 API 30 或以上实际拥有 Activity 窗口。从 `@egret/android-player-portable` 调用 `await createAndroidNativeWindow(host)` 获取真实系统栏可见状态；`toggleFullscreen`、`refresh`、`focus` 和 `reload` 使用原生可取消宿主动作，并可订阅已确认的窗口可见性变化。重开响应只表示受理，且 VM 需先实际取回应答：独立 Activity 等待旧播放器、GPU 及待提交存档关闭后才重新创建。不更改全系统手机设置。显式启用的画布将有界常用按键样本交给游戏可选 `dispatchKey(type,sample)`；失焦或生命周期暂停释放按键，不吞系统导航／音量行为。原触控及固定视口默认行为不变。

实体 Fold7（Android 17、裁剪 V8）通过原生全屏／窗态切换、实际布局版本变化、焦点和 Android 系统注入 W 按下／松开，再重开并核对持久化计数 4→5。窗态画布为 2,292×1,001 像素，全屏为 2,418×1,080，恢复后原尺寸精确一致。新 Activity 使用全新视口且无旧按键，退出恢复原前台。首次短测已通过全屏，因采集文件重名中止；相同 APK 修正采集后完整通过。独立复审进一步发现应答／关闭竞态及待布局期间按键释放的问题；修正后新 AAR 和最终验收 APK 再次通过实机路线。可见性回调由确认的状态、切换或刷新触发，并非未刷新时任意系统手势。这里是实体设备真实 UI 行为和系统注入键事件，不是实体键盘、读屏或 iOS／鸿蒙窗口验收。[证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-window-controls-20261130.json)。

### Android 实体设备组合几何、特效与恢复

实体 Galaxy Z Fold7（Android 17，裁剪 V8 GLES3 Release APK）执行 `1a8fb83e86930ad85393323cee248a0756d94a8e` 的原创组合夹具，实际几何定义 54,230,172 字节，通过 29 个几何包传输（总 54,231,016 字节；每个 ≤2 MiB），含 15,100 个不透明 HDR 实例、ETC2 颜色／AO、原生程序预准备、场景缩放及 HUD。首帧绘制包 1,209,944 字节。设备预准备 12 个程序（宿主请求 191 ms）。五个状态均为 7 次 World3D 绘制、1,506,686 个三角形；稳态帧不再上传几何或实例行。基线开启 SSAO 后 2,294,292 个画面像素中 2,290,023 个变化；开启自定义深度效果后相对前态 2,280,686 个变化。切后台新上下文恢复及还原基线时全部 2,294,292 个像素精确一致。短段每态 180 样本的 CPU 提交间隔 p95 为 9.092–10.027 ms；进程 PSS 快照 496,026–593,424 KiB（不是 GPU 内存或持续峰值）。测试关闭并恢复原前台和设备测试状态。[Android 真机证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-combined-large-fold7-20261130.json)。本结果为真实组合原创夹具真机测量，不代表原游戏、GPU 呈现帧时、功耗或温控资格；Android 注入触控并非真人，也不代表实体 iOS／鸿蒙。

### 原始章节完成及后段反射恢复

另一轮高画质受控运行使用原游戏作者提供的自动测试角色及随机种子 7，没有直接修改游戏状态。第 4,990 步到达真实结果界面，经历雪路、草料场两队、湿石板反射进入／退出、选课、关门及陆谦暴怒；五个原始角色模型均加载成功。40 个原源码采样帧包全部编码成功，最大绘制包 1,597,760 字节，几何传输包均不超过 2 MiB。这验证原源码及帧包准入，不等于真人／设备完整通关。

在同一 Windows RTX 原生 GLES3 路径上，湿石板反射进入／退出、第二队、枪雨、门口、暴怒及结果画面等 13 个后段帧包（含相邻帧）均绘制成功。七次新建图形上下文恢复中两次逐像素一致；另五次原前一上下文刻意沿用较旧的反射纹理，恢复时由已捕获的当前逻辑帧重绘反射，不保留过期 GPU 像素。首次严格像素对照失败记录予以保留。五次差异分别为 1,166,400 个像素中的 521、553、79、139 和 7,201 个，最大通道差分别为 7、6、2、3、36。HUD 包字节、保留页描述、主绘制记录、相机及非反射材质／光照／后处理通道数据一致。四次差异区域完整落入刚性反射接收面裁剪后的投影边界。暴怒场景开启 Bloom 时差异扩展到接收面外；独立诊断在帧包副本中仅把 Bloom 强度设为零，差异定位在接收面投影边界内。实际生产帧包与原源码未被改变。恢复后的第 697 帧刷新反射标识，第 698 帧原游戏的后续绘制实际复用此标识，几何与贴图传输均为零。因此上下文丢失后的反射恢复以当前逻辑场景状态及正确后续复用节奏为准，不保证旧反射纹理像素严格一致。

沿用受控文字栅格、原源码／私有素材及硬件性能证据边界。这是后段选定帧的真实原生 GPU 及源码驱动玩法准入证据，不等同于实体设备完整游戏认证。

[原源码后段绘制证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-late-snowtemple-windows-20261130.json).

### 原生曲面与 UI 能力对齐

独立协商的原生曲面数据扩展现覆盖 E3DB v16：v15 UV 变换、v16 世界空间广告牌。有界共享编码、解码将拒绝不支持的流、采样器及广告牌组合，而不是丢掉作者的材质信息。[原生 UV 与广告牌契约](rsdk-native-uv-billboard-contract.md)。

项目帧独立配置现包含精确仿射矩形裁剪（v7、`ui.affineClip`）、双色材质加 Screen 混合（v8、`ui.spineTintScreen`），以及从效果组里擦除（v8、`ui.groupErase`）。均以公开显示树捕获为准；含非空裁剪表的 EGR8 必须同时通过两种能力探针。原生 GLES3 与 Metal 保留旧帧格式和绘制次序，不建立另一套资源页所有者。[仿射裁剪](rsdk-native-affine-clip.md) · [双色及 Screen](rsdk-native-spine-tint.md)。这些是明确边界的渲染能力，不等于完整商业 Spine、任意路径、静态图层或实体 iOS／鸿蒙验收。

### 原生线性雾与共享立方体背景

v17／v18 独立协商的环境通道保留浏览器原距离曲线与单个 IBL／背景立方体所有者。实际 Windows GLES3 透明、反射复用、HDR 与恢复证据独立于完整游戏和手机资格。[原生环境契约](rsdk-native-fog-sky.md)。

### 薄层 Standard 透射与手写着色器契约

v20 有界薄层电介质通道复用 WAT 主视图不透明及天空快照，按需持有独立反射快照。Fold7 实体雾／天空／水面及薄层透射、Windows 原生 GPU 及真实 Rally 高画质 Windows 浏览器路线分别记录范围。[水面](rsdk-native-composable-water.md)、[薄层透射及代表性证据](rsdk-native-thin-transmission.md)、[手写 Metal 钩子](rsdk-native-metal-hooks.md)。Metal 主视图可见水面或玻璃需显式 HDR／post，独立反射薄层可用直出镜面目标；这是明确创作约束而非静默减画质。仅含 GLSL 的游戏钩子须有作者提供等价 MSL 后才准入 Metal。

## R6 受控画质与性能

[原生受控基线](rsdk-native-performance-baseline.md)记录同源 Fold7 真机、分别定义的宿主计时、保留的画质不一致反例，以及不可测的实际呈现/GPU/能耗指标。该记录不认证完整原游戏或全部平台。
