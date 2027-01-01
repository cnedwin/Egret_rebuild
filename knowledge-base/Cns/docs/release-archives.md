# 白鹭引擎发行说明与安装

[English](../../en/docs/release-archives.md) | 简体中文

白鹭引擎 [7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) 新增[分块导航](world3d-navigation-tiles.md)、[角色装配](world3d-assembly.md)和[过场演出](world3d-cutscene.md)，也可以提前准备下一次交互。

下表固定到 7.7.0 的可编辑示例、浏览器文件与模块归档。对应的标签和附件发布后即可下载。Wing 等工具独立发行，请分别核对[发行记录](https://github.com/cnedwin/Egret_rebuild/releases)。[RSDK 构建工具包](rsdk-developer-preview.md) · [Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.zh-CN.md) · [Egret Wing](https://github.com/cnedwin/Egret_rebuild/blob/main/Wing/README.zh-CN.md) · [龙骨](https://github.com/cnedwin/Egret_rebuild/blob/bones-v7.1.2/Bones/README.zh-CN.md) · [Egret Game Server](https://github.com/cnedwin/Egret_rebuild/blob/main/GameServer/release/README.zh-CN.md)

使用龙骨的 GitHub 镜像时，仅为 `@cnedwin` 配置 `@cnedwin:registry=https://npm.pkg.github.com`。让 `@egret/engine` 继续使用公共 npm 源。仅需独立播放器时，可直接从公共 npm 安装 `@egret/bones`。

| 开发方式 | 下载 |
| --- | --- |
| 从可编辑的 2D 游戏开始 | [入门示例](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-first-game.zip) |
| 给已有网页加入引擎 | [浏览器文件与许可证](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-browser.zip)。2D 可选 [`egret2d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret2d.js) 或 [`egret2d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret2d.mjs)，包含 World3D 的版本可选 [`egret3d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret3d.js) 或 [`egret3d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret3d.mjs)。 |
| 在现有 npm 工程中导入模块 | 按发行版使用归档：[`@egret/engine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-engine-7.7.0.tgz)、[`@egret/contracts`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-contracts-7.7.0.tgz)、[`@egret/runtime`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-runtime-7.7.0.tgz)、[`@egret/project`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-project-7.7.0.tgz)、[`@egret/spine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-spine-7.7.0.tgz) |
| 创建游戏或离线查询指南 | [`create-egret`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/npm-create-egret-7.7.0.tgz) · [`@egret/guide`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/npm-egret-guide-7.7.0.tgz) |

[发行清单](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/release.json)记录源提交、文件大小及 SHA-256。下载浏览器单文件后，请放在游戏自己的站点或目录中提供给页面；分发游戏时一并保留浏览器归档里的许可声明。

此前的稳定版 [7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0)、[7.5.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.5.0)、[7.4.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0)、[7.3.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2)、[7.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.1)、[7.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.0)、[7.2.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.7)、[7.2.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.6)、[7.2.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.5)、[7.2.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.4)、[7.2.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.3)、[7.2.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.2)、[7.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.1)、[7.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.0)、[7.0.8](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.8)、[7.0.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.7)、[7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6)、[7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5)、[7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4)、[7.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.3) 和更早的 [7.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.2) 保留下载。此前的候选版 [7.0.1-rc.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.1-rc.3) 仍可下载，也可以用准确版本号从 npm 安装。

GitHub 在 2026 年 11 月 22 日核对时对两个更早版本的标签和发行下载返回 404。研究历史版本请使用 [7.0.1-rc.2 的源码](https://github.com/cnedwin/Egret_rebuild/tree/859bd0eecdc039ffc34e89c55d5de0986bafb67c)、[0.1.0-preview.1 的源码](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) 和 [7.0.1-rc.1 浏览器构建记录](https://github.com/cnedwin/Egret_rebuild/pull/367)。

**原生项目升级前**，请在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)确认配套工具已发布。使用 Wing 1.7.0 和 RSDK 1.2.1 打包时请保留引擎 7.4.0。使用 Wing 1.8.1 和 RSDK 1.3.0 打包时请保留引擎 7.5.0。

[Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) 的 12 款模板使用引擎 7.6.0 的标准 Studio 版本，默认不含可选的 `display` 模块。已有工程保留锁定版本。用 7.6.0 打包原生移动应用时，请选用 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)，并核对目标平台的 `kit.json` 中 `engineVersion` 为 `7.6.0`。

## 7.7.0 更新内容

[Wing 1.10.0 源码](wing-mobile-builds.md)中的 12 款离线模板使用引擎 7.7.0 的标准 Studio 版本。升级前，请先确认所用渠道已发布对应版本的 Wing。Windows 完整安装包内置 EGS 0.8.5，应用内更新保留原有的离线服务端。打包未签名的 PC 原型时，请使用桌面播放器 0.3.0。

用引擎 7.7.0 打包原生移动项目，请选用 [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1)，同时核对目标平台 `kit.json` 中的 `version`（`1.4.1`）和 `engineVersion`（`7.7.0`）。若已使用官方 1.4.0 原版套件导出，请保留原件，改用 1.4.1 从 Wing 源工程重新导出到新目录。旧导出目录中仍有原适配器副本。

Migrate 1.7.1 的新工程默认使用引擎 7.7.0。`rebuild` 沿用原工程锁定的引擎。升级已有工程时，用 `upgrade` 输出到新目录，再在同一来源下核对存档。

在已有工程中，先核对工具和引擎的配套版本。以下 3D 接口从 `@egret/engine/world3d` 导入。

- **大地图**　用 `createTiledNavMesh3D` 在玩家附近生成导航区块。移动障碍物时只重建受影响的区块。小型固定关卡仍可使用 `createNavMesh3D`。用 [河道和航迹](world3d-water.md) 模拟水流与船尾泡沫，河岸单独建模。
- **角色与过场**　用 `createCharacterAssembly3D` 在角色行走时替换服装和道具，保留动作进度。用 `parseCutscene3D` 检查演出文件，再用 `createCutscenePlayer3D` 播放镜头、表情、声音和字幕。
- **贴图与光照**　按目标显卡选择[流式贴图](world3d-desktop-textures.md)和[间接光烘焙](world3d-baking.md)。[桌面 WebGPU](world3d-pc-webgpu.md) 仍是需要匹配播放器并显式开启的原型。
- **KTX2 读取**　RGBA8 和原有六种块压缩格式可继续用 `parseKtx23D` 和 `parseKtx2Cube3D`。读取 BC5、BC6H 或 RGBA16F 文件时，改用 `parseKtx2Desktop3D` 或 `parseKtx2DesktopCube3D`。原表 `COMPRESSED_BLOCK_BYTES_3D` 的键仍与 `CompressedFormat3D` 一致。需要全部八种时使用 `BLOCK_BYTES_3D`。
- **旧项目升级**　释放[分层地形](world3d-terrain-layers.md)时，用 `disposeSubtreeWithArrays3D` 查看 `textureArrays`。原有的 `disposeSubtree3D` 仍返回原先的四份列表。[WebGPU 计时报告](world3d-webgpu-timing.md)里的 `frame.passes` 仍可配合旧阶段表使用。要把计算步骤也算进去，读取 `frame.allPasses ?? frame.passes`。`MESH3D_LIMITS` 沿用原来的三个键。请从 `MAX_MORPH_INFLUENCES_3D` 读取[变形目标混合上限](world3d-morph-influences.md)。
- **交互准备**　从 `@egret/engine/preparation` 导入 `createPreparationQueue`，在使用前安排任务。可通过 `createPreparationWorkers` 处理适合并行的计算，用 `createFrameStallMonitor` 分别观察首次操作和再次操作的卡顿。

## 7.6.0 更新内容

Migrate 1.7.0 的新工程默认使用引擎 7.6.0。用 `doctor` 检查所选引擎包是否包含可选的 `display` 模块。`rebuild` 保留工程锁定的引擎版本。升级时请用 `upgrade` 输出到新目录，并在同一来源下核对存档。

从 `@egret/engine/display` 按需导入。旧项目默认沿用原有的显示顺序和几何命中规则。自行构建单文件时，给 `tools/pack-single-file.mjs` 传入 `--with display` 或 `--with studio,display`，所有模块都从同一份引擎导入。

- [快照与缓存](display-textures-76.md) · 用 `createRenderTexture2D` 截取子树的当前画面。对静态面板使用 `cacheAsBitmap`，输入仍由原来的对象处理。无法缓存时，面板继续直接绘制。
- [命中与排序](display-picking-76.md) · 给不规则按钮启用 `enablePixelHit`，让点击穿过透明部分。在父级启用 `setSortableChildren` 后，用 `setZIndex` 调整同级绘制和命中顺序，逻辑索引保持不变。
- [对象生命周期](display-lifecycle-76.md) · 用 `observeDisplay` 区分换父级、进出舞台和最终释放。对象暂时离开舞台后仍可再次加入。

2D 浏览器游戏使用默认的 `auto` 后端时，如果 WebGPU 设备上限不足以绘制 2D 画面，引擎会在同一张画布上尝试 WebGL2。可从 `BACKEND_FALLBACK` 查看原因。显式指定 `webgpu` 时仍会报告失败。详见[浏览器启动](browser-game.md)。

## 7.5.0 更新内容

- **[按设计稿搭建界面](skin-ui.md)**。`createSkinUi` 按美术画好的样子搭建游戏界面。一份皮肤就是一个函数，带有命名部件和状态，部件按边距、居中、百分比、行、列和网格摆放。按钮、开关、滑条、进度条、列表、页签、弹窗、提示和输入框都可以直接使用，列表只创建看得见的行。按下、拖动、甩出和回弹的手感与白鹭 5 一致。
- **[自定义 2D 着色器](custom-shaders-2d.md)**。从 `@egret/engine/shader2d` 导入所需接口，给单个对象设置材质，或对合成后的画面应用滤镜。可以从[溶解、水波纹等 13 个效果](shader-effects-2d.md)开始。
- **[大图与纹理诊断](2d-textures.md)**。WebGL2 和 WebGPU 都会在显存紧张时先缩小大图，仍放不下才跳过部分图片。用 `game.browser.host.getTextureStatus?.()` 查看上一帧受影响的图片数量。
- **文字和图片**。`game.text` 支持 `stroke`、`strokeColor` 和 `shadow`。`game.image` 能显示各种格式的 PNG，包括带调色板、每通道 16 位和带色彩配置的图片。白鹭 5 位图字体的每个字符会说明自己的高度。
- **渐变、特效和图形**。渐变在形状里的任何位置都画得正确，用的三角形也少得多。一帧最多可以有 32 个特效和形状遮罩，裁剪框里能放的三角形是以前的四倍。超出时不画这一帧并给出警告，游戏继续运行。带柔边的曲线分得更细。
- **屏幕方向和帧率**。`orientation: 'portrait'` 或 `'landscape'` 会在手机拿反方向时把画面转 90 度。`frameRate` 限制每秒的帧数，游戏运行时可以用 `game.frameRate` 调整。
- **手机和窗口**。使用 WebGL2 的 2D 游戏可以在搭载 Maleoon 910 的手机上启动，以前浏览器会拒绝其中的着色器。玩家切到别的应用几分钟再回来，游戏接着运行。舞台铺满窗口时，边上不再露出页面的底色，网页缩放时也一样。
- **修正**。时长正好是整数帧的定时器按时响起，不再晚一帧。触摸和悬停的监听函数出错时，会交给页面的错误处理。大标题一个接一个地换，也会一直显示；过去画满 16 MiB 之后就不再出现。输入框会保留自己的监听函数写进去的字。不再画的图形会放掉图片，为图形保留的数据也有了上限。
- **升级已有游戏**。如果过去给转了角度的渐变框写反了宽和高，请改回来。损坏的 PNG 现在以 `WEB_PNG_STRUCTURE_INVALID` 拒绝。一帧超出上限不再让游戏停住，测试时请接上 `onWarning`，需要像以前那样停下时可以在那里停。

[7.5 指南](https://github.com/cnedwin/Egret_rebuild/blob/v7.5.0/guide/cards/changes/changed-in-7-5.txt)列出了新增 API。锁定旧版本的项目仍可[下载 7.4.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0)。[RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0) 和[白鹭桌面播放器 0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) 能在手机和电脑的安装包里显示 `createSkinUi` 的界面。Wing 1.8.0 和 1.8.1 均配套引擎 7.5.0 与 RSDK 1.3.0。[Wing 1.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.7.0) 内置引擎 7.4.0，配套 RSDK 1.2.1。Wing 1.7.0 可以切换到引擎 7.5.0，但它的原生导出工具会漏掉新版所需的模块。升级原生工程时，请同时更新 Wing 和对应的移动或桌面工具。

Migrate 1.5.0 为新工程选择引擎 7.5.0。重建沿用已记录的引擎。换版请用 `upgrade` 输出到新目录，并在同一来源下检查存档。

## 7.4.0 更新内容

- **[制作角色](world3d-character-shapes.md)**。用 `sdfSweep` 沿曲线生成尾巴或角，用 `sdfField` 编写自己的距离函数。运行 `checkSdfGeometry3D`，找出网格分辨率不足以呈现的细节。表面图案默认固定在世界坐标中。在 WebGL2 和 WebGPU 上，设置 `space: 'object'` 就能让图案跟着模型走。
- **[保存模型](world3d.md)**。通过 `animations` 向 `exportGlb3D` 传入动画片段。文件还可以保留蒙皮、变形目标、纹理和灯光。需要复用原图时，加载模型时开启 `keepImageBytes`。通过 `onLoss` 查看未能保存的内容，如自定义着色器和粒子。
- **升级已有场景**。如果过去为 glTF 纹理反向旋转、为镜像实例开启双面渲染，或手动翻转 WebGPU 渲染目标，请撤掉这些补偿。旧场景中没有切线的网格若仍显示凹凸颠倒，请重新加载原始 glTF，新版加载器会在读取时修正法线贴图的方向。

[7.4 指南](https://github.com/cnedwin/Egret_rebuild/blob/v7.4.0/guide/cards/changes/changed-in-7-4.txt)列出了新增 API。锁定旧版本的项目仍可[下载 7.3.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2)。

## 7.3.2 更新内容

**本次版本例外。** [版本策略](version-and-deprecation-policy.md)通常把新增公开 API 留到次版本。7.3.2 作为一次例外，在修订版中新增了 `@egret/engine/web/ktx2` 入口、压缩图片相关类型和函数，以及可选的 `ktx2` 配置。未移除或弃用 7.3.1 的公开名称。后续版本仍按原策略发布。

- **[2D 压缩纹理](compressed-textures-2d.md)**。游戏需自行提供 Basis Universal 2.50 的 `basis_transcoder.js` 和 `basis_transcoder.wasm`，并保留 LICENSE 和 NOTICE。向 `play` 或 `createBrowserGame` 传入转码器地址即可加载 UASTC 4×4 图片。支持的设备使用 ASTC 4×4、BC7 或 ETC2 RGBA8，否则回退到 RGBA8。使用 PNG 的游戏无需配置转码器。Spine 和原生项目帧的图页仍使用 RGBA。
- **自定义宿主和加载器。** 先检查 `SharedPage2D.compressedSource`。读取压缩页的 `source` 或 `sourceRepresentation` 会抛出 `TEXTURE_IMAGE_COMPRESSED`。旧加载器仍可只返回 `source` 和 `provider`。内置加载器额外提供 `getStatus().ktx2` 计数。
- **桌面操作提示。** 原生宿主报告精细指针时，Play 首次显示键盘操作提示。普通网页沿用原来的设备判断方式。

Migrate 1.4.0 的新 Web 工程默认使用 7.3.2，原样保留 RES 中声明的、符合要求的独立 KTX2 图片。重建时沿用原工程记录的引擎。迁移步骤请参阅 Migrate 1.4.0 随附的技能指南。引擎 7.3.2 发布时的指南介绍的是 Migrate 1.3.1。

## 7.3.1 更新内容

本版基于 [bf18c6c9b](https://github.com/cnedwin/Egret_rebuild/commit/bf18c6c9b9b22cc5eebf40cf86c96a97e4b4b9d8) 构建。移动、旋转和缩放控件的 19 个手柄均不投射或接收阴影，选中物体时地面不会再出现控件的影子。[发布安装检查](https://github.com/cnedwin/Egret_rebuild/pull/897)会等 npm 的每个归档都可以下载，再验证空工程安装。

Wing 1.5.1、RSDK 1.1.1 和 EGS 0.8.0 示例客户端配套 7.3.1。Migrate 1.3.1 的新转换默认使用 7.3.1，重建旧工程时沿用原转换记录中的引擎。引擎 7.3.1 发布时的指南介绍的是 Migrate 1.3.0。

## 7.3.0 更新内容

7.3.0 是次版本。按照[版本策略](version-and-deprecation-policy.md)，次版本只在文档写明的行为可能让游戏卡住时才改变它，并用选项保留原来的行为。下面列出 7.2 游戏可能注意到的变化，有这样的选项时一并写明。在带有指南的项目里询问 `what changed`，可以查到变更的默认值和新增名称，每项都附有要读的卡片。

### 7.2 游戏可能注意到的变化

- **界面栈。** `createUiScreenStack` 的调用立即按发出的顺序生效，都不等待界面自己的 `open`。`open(Game)` 之后紧接着 `close(Loading)`，加载界面不再保留到游戏界面就绪；同一轮里要求的多个界面并行创建。`createUiScreenStack({ calls: 'in-turn' })` 保留 7.2 的顺序。要让加载界面保留到下一个页面显示，在那个页面的 `show` 里关闭它，两种顺序下都适用。[界面栈](ui-screen-stack.md)
- **存档。** 每次写入都按下次启动读取的方式检查，包括不带参数的 `save()`、`reset()`、`import(text)` 和升级后存档的写回。读不回来的存档，例如含有 `NaN` 或 `Set` 的数据（JSON 把它们存成 `null` 和 `{}`），不会存入，并以 `invalid` 报告，原因如 `coins: NaN is stored as null`。`shapeOf` 不再把 `Set`、`Map` 或 `Date` 当作字段表。能正常读取的存档，写出的字节不变。[存档](game-kit.md#存档)
- **随机数。** 对同一个种子，`normal()` 第一次调用给出 7.2 的值，从第二次调用起给出不同的值，此后抽取的每个数也不同，Play 的 `game.random` 也是如此。从不调用 `normal()` 的游戏得到的数与以前相同。在 7.2 上录制的回放，或固定了第二次 `normal()` 之后所抽数值的测试，需要重新录制；没有选项能给出 7.2 的数。在 `normal()` 之后用 `random.state()` 保存的状态，现在能接着原来的序列继续。
- **指针与悬停输入。** 不传 `maxNodes` 时，一次拾取最多访问 65,536 个显示节点，即一帧最多能绘制的数量，而不再是 4,096 个。传入 `maxNodes: 4096`，或给浏览器游戏、`play` 或 `play3d` 传入 `inputMaxNodes: 4096`，可保留 7.2 的预算。超出预算的拾取只拒绝一个采样，输入保持 `active`，而 7.2 会关闭输入。画布没有布局框、被移出页面或处于无法映射的 CSS 中时，输入改为等待而不再关闭：触点以 `viewport` 取消，下一次按下、移动、尺寸变化或滚动会恢复输入。已释放的触点不再因为途经的节点离开场景而被取消。相关指南给出了拾取的实测耗时。[多点指针输入](multi-pointer-input.md) · [悬停与滚轮](pointer-hover.md)
- **GPU 上下文丢失。** WebGL2 上下文或 WebGPU 设备恢复后，浏览器游戏继续运行；以前使用保留图层的游戏会停在恢复后的第一帧，WebGL2 上的每次点击和悬停也一直失效。游戏在恢复后的 WebGL2 上下文上画出第一帧后，指针和悬停输入随即恢复。失效的保留图层在下一帧被移除，`staticLayers.revision` 随之改变：请重新烘焙并放置它，例如在新增的 `game.onContextChange(listener)` 告知 `'restored'` 时；它也会告知 `'lost'`。悬停适配器在丢失时不再暂停输入，因此用 `setInteractive(false)` 暂停的输入保持暂停。按需绘制的 Play 游戏在 WebGPU 设备重建后绘制一帧。[浏览器游戏](browser-game.md#上下文或设备丢失)
- **尺寸与引擎自身的拾取。** 读取或设置 `width`、`height` 时最多测量 65,536 个节点和 262,144 个图元，不再在后代超过 4,095 个时抛 `BOUNDS_TREE_LIMIT`，或在三角形超过约 65,000 个时抛 `BOUNDS_CONTENT_LIMIT`。每次读取都会遍历对象下的整棵树，大容器请保存读到的值，不要每帧读取。引擎自身的拾取和测量，例如 World3D 标记、`semanticBoundsOf`、`game.padHitArea`、拖放目标和 Play 的命中区域，使用同样的预算，在更大的舞台上不再抛错。游戏自己调用的 `hitTest` 和 `getBounds` 仍使用文档写明的默认值。
- **World3D。** `depthTest: false` 的材质在 WebGPU 上既不做深度测试也不写入深度，与 WebGL2 一致，之后的绘制不再被它遮住；在 WebGL2 上它现在能投射阴影，与 WebGPU 一致。非均匀缩放的实例化网格，光照与这些网格逐个绘制时相同，渲染器把八个或更多网格合并成一次实例化绘制时也是如此。`count` 大于 `capacity` 的 `InstancedMesh3D` 在所有后端都绘制 `capacity` 个实例，以前 WebGPU 会丢掉整帧。[World3D](world3d.md)
- **Spine 与视频。** 二进制 Spine 骨架按对应 JSON 的规则接纳：一个附件最多 32,768 个顶点，非有限的浮点数或插槽不递增的绘制顺序键会被拒绝，错误码仍是 `SPINE_BINARY_LIMIT_FAILED`；向前移动的插槽与从 JSON 读取时一样加载。所有文件都失败的视频进入失败状态，`play()` 以 `VIDEO_PLAY_REFUSED` 拒绝，不再一直等待。
- **输入动作与序列。** 控件已在同一槽中时，`rebind(action, binding, { index })` 替换 `index` 处的控件：对 `['Key:Space', 'Key:KeyW', 'Key:ArrowUp']`，`rebind('jump', 'Key:Space', { index: 1 })` 得到 `['Key:Space', 'Key:ArrowUp']`，而 7.2 得到 `['Key:KeyW', 'Key:Space']`。正在运行的前一个控制器持有下一拍的命令时，RESET 票据的 `capture()` 以 `SEQUENCE_RESET_CONTROLLER_PENDING` 拒绝，票据保持 `ready`。[序列 RESET](序列动画RESET替换.md)
- **Play。** 在 `game.sfx.define` 做好音效之前用 `game.sfx.loop` 要求的循环，会在音效做好时开始。手指按住时被移除的触屏按钮或摇杆会松开它的键。图片在持有它的精灵结束时释放纹理，不论精灵以何种方式结束。[Play](play.md)
- **引擎副本与微信导出。** `tools/vendor-game.mjs` 把写入的文件记录在 `vendor/egret-copy.json` 中，只替换或删除这些文件，因此刷新副本会保留游戏自己放在 `vendor/` 下的文件。要写入的路径上有工具从未写过的文件，或记录无法读取时，运行在写入任何内容之前就被拒绝；`--dry-run` 打印计划。请把记录与 `vendor/` 一起提交。微信导出在 `left` 和 `leftCounts` 中列出未放入包的内容及原因；两个文件会落到包内同一路径时（包括名字只有大小写不同），导出在写入之前停止。使用 `--playwright` 时，转写为 JPEG 或 PNG 的 WebP 图片保留完整文件名，如 `hero.webp.jpg`。[引擎副本](game-kit.md#把引擎拷贝进游戏) · [微信小游戏](wechat-minigame.md)
- **`egret` 命令。** `egret check --json` 只打印一个结果对象，遇到意外错误时给出 `EGRET_CLI_FAILED`。`egret dev` 只隐去看起来像主机路径、URL 或百分号转义的文本，因此 `inspect` 能显示 `Uncaught TypeError` 之类的错误和 `Score: 120` 之类的状态。

### 新增

- `createUiScreenStack` 的 `calls`，见上文。
- `createSaveStore` 的 `guard` 和 `merge`，都是可选项，默认关闭。设置 `guard: true` 时，存档会备份读取到的存档，并且从不覆盖其他页面在此期间存入的存档：这次写入返回 `false`，以 `write-failed` 报告，原因为 `SAVE_STORE_CONFLICT`，除非 `merge(theirs, mine)` 给出要保留的数据。[存档](game-kit.md#存档)
- `scope.size` 和 `scope.forget(value)`。显示对象被销毁、资源租约被释放或撤销、时钟订阅或补间终结时，Scope 不再持有它们，因此贯穿整个游戏的一个作用域不再保留本次运行创建过的所有内容。[Scope](Scope私有所有权.md)
- `engine.assets.unregister(type)` 和错误码 `ASSET_TYPE_UNREGISTERED`。内容、字体和 Spine 加载器以及视频在销毁时注销各自的类型；绘制的纹理、视频画面和图集标签复用已结束纹理的资源 ID。因此每个关卡新建一个加载器或显示大量图片时，不会在 Engine 关闭前一直留下每一个的记录。
- `createBrowserGame`、`play` 和 `play3d` 的 `inputMaxNodes`，以及 `game.onContextChange(listener)`。[浏览器游戏](browser-game.md)

### 修复

- 第二次双指缩放从两根手指的当前位置开始计算。资源包可以通过字节范围从其他源打开，空条目不再需要请求。
- 序列控制器能从启动前排入的命令中恢复，时钟在监听函数中推进时事件保持顺序，`'infinite'` 控制器在播放 1,000,000 次之后继续播放。被连续快速打断两次的有限 Spine 动画不再以 `SPINE_INSTANCE_PLAYBACK_STEP_LIMIT` 出错。
- World3D 的包围盒跟随之后设置的变形目标；监听函数移除刚体时，接触事件仍成对出现；原地编辑索引并调用 `touch()` 后，线框随之更新。
- 从引擎副本运行的 `egret new` 可以在副本以外的任何目录创建游戏；Windows 上的 `egret verify` 从页面自己的目录提供另一个驱动器上的页面；拷贝工具能拷贝 `@egret/project`。

### 面向编码智能体

指南新增一张说明 7.3 变化的卡片，先列变更的默认值，再列新增名称；`llms.txt` 开头有一份 Changed in 7.3 列表。`create-egret` 和 `guide init` 写出的说明写明游戏使用的引擎，`egret new` 的 `AGENTS.md` 写明它的引擎副本，二者都要求智能体先在指南中检索 API，再使用记忆中的写法。[智能体指南](agent-guide.md)

用 Egret Migrate 1.3.0 进行的新转换以 7.3.0 为目标。DragonBones 插槽的闪白和着色按白鹭 5 的变换换算，缓动曲线播放每一段；此前转换的游戏保留原来的颜色和曲线，重新转换后才会更新。[Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.3.0/tools/egret-migrate/README.zh-CN.md)

## 7.2.7 更新内容

[7.2.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.7) 从提交 [`f670961f`](https://github.com/cnedwin/Egret_rebuild/commit/f670961f39832a38852c8fa17fc77df96bc6492a) 构建。

- **背景预绘**。通过 `@egret/engine/web/background` 创建[独立背景层](background-layer.md)。Worker 可预绘下一帧，丢弃过期结果。无法使用 Worker 时由主线程绘制。自打包单文件时用 `--with background`。
- **重复绘制**。World3D 减少已收敛的独立接触求解，在兼容的 WebGL2 场景中复用深度。共享 2D 渲染在原有预算内复用几何数据和三角形顶点。
- **迁移兼容**。浏览器 WebGL2 和 WebGPU 新增可选的 `linear-srgb`，可按预乘后的 sRGB 码值插值。默认滤波不变。原生项目需按宿主能力选择滤波方式。

## 7.2.6 更新内容

[7.2.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.6) 从提交 [`ae9cdef4`](https://github.com/cnedwin/Egret_rebuild/commit/ae9cdef4c91847a6694d1d07277a66910f3e0c0b) 构建，共有 19 个发行附件。参见 [npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) 安装检查和 [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355922173) 浏览器合集检查。

- **离线指南。** 运行 `npm create egret@7.2.6 my-game` 创建弹板游戏，或运行 `npm create egret@7.2.6 my-game -- --3d` 创建滚球游戏。已有项目可运行 `npm install --save-dev --save-exact --ignore-scripts @egret/guide@7.2.6`。本地检索与可选初始化步骤见[项目指南](agent-guide.md#不使用-wing-的离线项目)。
- **浏览器纹理。** 对于其他条件均符合要求的 PNG，若首个 `IDAT` 前有一个非空 `caBX` 块，`game.loadTexture(url)` 和 `game.image(url)` 也能加载。加载器核对每个块的 CRC，仅从显示副本移除凭证块。原文件和资源清单的严格解码规则保持不变。加载器不会验证凭证真伪。

`release.json` 的 `agentTools` 字段列出新增的两份 npm 归档。使用本地归档前请核对 SHA-256。npm 将 [`@egret/guide`](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) 和 [`create-egret`](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) 的 7.2.6 版发布来源标记为 GitHub Actions 受信任发布者。两个注册表归档的 SHA-256 均与 `release.json` 一致。

## 7.2.5 更新内容

[7.2.5 正式版](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.5)从提交 [`621de691`](https://github.com/cnedwin/Egret_rebuild/commit/621de6912fe15ab8b1f11d34c89b8bc71210e73e) 构建。17 个附件的 SHA-256 均已核对。[npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114332142) 已发布七个包，[GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114340098) 已发布浏览器归档。

白鹭引擎 7.2.5 根据设备的实际负载调节 World3D 画面细节。已使用自动画质的游戏无需增加设置。

- [自动画质](world3d-app.md)选择初始档位时不依赖画布尺寸。运行中区分游戏逻辑耗时与绘制压力，撤回无效的试调。开发者明确指定的设置仍然优先。
- 近处物体、可点击目标和相机跟随对象保留细节。较小的镜面可以复用画面，相关场景变化时重新绘制。后处理持续超时时可以单独降低效果。
- [WebGL2 和 WebGPU](world3d-residency.md) 可以共享兼容的静态顶点数据，并为附近分区预留加载空间。内存紧张时，满足条件的压缩纹理可以缩小分配，在需要时恢复。
- 独立发行的 RSDK 1.0.8 [便携模型构建工具](world3d-offline-lod.md)可为静态 GLB 模型准备较小的远景索引缓冲。模型不符合要求或对比检查未通过时，游戏保留原网格。

## 7.2.4 更新内容

白鹭引擎 7.2.4 改进了触控、资源调度、角色表现和自动验收。[7.2.4 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.4) · [标签对应源码](https://github.com/cnedwin/Egret_rebuild/commit/cd18d281cc5167af27f341c060a6b001edb7a5da)

发行版包含 17 件附件。GitHub Packages 浏览器合集已在空工程通过安装检查。七个公共 npm 包的发布和安装情况见下方运行记录。[发行构建](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016387706) · [GitHub Packages 安装验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016540011) · [公共 npm 安装验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016543068)

- Play 允许换手和缩放后继续拖动。加载期间可保留摇杆方向，录制触点后可逐帧重放。
- World3D 沿移动方向预取资源，延迟重试，可选本地备用模型。帧时间记录能关联 HUD 重建量、渲染批次和可用的 GPU 计时。
- 接触阴影支持实例绘制。材质预设覆盖皮肤、发片、衣料和湿地面。动画支持分层、关键时刻计数、骨骼挂点和足底 IK。
- 验收脚本能检查资源失败后的重试、截图差异、真实帧间隔和同一页面的 JavaScript 堆增长。

## 7.2.3 更新内容

白鹭引擎 7.2.3 修复了滚动条滑块拖动、相机多点触控和粒子计时。[7.2.3 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.3) · [标签对应源码](https://github.com/cnedwin/Egret_rebuild/commit/93a54abf3f71eff4d2aaa33be1959139d93105f6)

发行版包含 17 件附件。GitHub Packages 浏览器合集已在空工程通过安装检查。七个公共 npm 包的发布和安装情况见下方运行记录。[发行构建](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007663400) · [GitHub Packages 安装验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007882645) · [公共 npm 安装验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007887171)

- 滚动条滑块按轨道的局部坐标移动，适用于缩放或旋转后的轨道。
- 轨道控制在超过两个触点时忽略移动，销毁时恢复原有触摸设置。
- World3D 视图自动推进可见 GPU 粒子。Play 的雨雪跟随游戏时钟，暂停时静止。游戏自行推进全部发射器时，可设置 `updateParticles` 为 `false`。

## 7.2.2 更新内容

白鹭引擎 7.2.2 修复了 Canvas 两端对齐段落的选区间隙，以及蒙皮实例网格的动画纹理回收。[7.2.2 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.2) · [代码变更](https://github.com/cnedwin/Egret_rebuild/pull/788) · [标签对应源码](https://github.com/cnedwin/Egret_rebuild/commit/a435f715473fed83d0d019b8b3e79f7bc1b3fb33)

GitHub Release 包含 17 件附件。GitHub Packages 工作流已在空工程安装 `@cnedwin/egret-browser@7.2.2`。[发行构建](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884057518) · [GitHub Packages 安装验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884376092) · [公共 npm 发布记录](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884422531)

- **Canvas 段落。** 设置 `textAlign: 'justify'` 后，选区会覆盖拉伸的英文词间空格和中日韩文字的字间距。同一行里跨词或跨字的链接可以得到连续的选区矩形。
- **World3D。** `disposeSubtree3D` 会回收仅由子树内 `SkinnedInstancedMesh3D` 节点使用的动画表。可通过 `result.animations` 查看已释放的 `AnimationTexture3D` 对象。需要在别处保留动画表时，可将其列入 `keep`。同一棵树中仍有其他节点使用的动画表会保留。

## 7.2.1 更新内容

7.2.1 的 GitHub Release 包含 17 件附件，该版 GitHub Packages 浏览器合集已通过空工程安装。[7.2.1 源码](https://github.com/cnedwin/Egret_rebuild/commit/34e9fa8378aec88e5e8ca83a875cad48564562c9) · [发行验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/48608902146) · [GitHub Packages 验证](https://github.com/cnedwin/Egret_rebuild/actions/runs/48609345757) · [npm 发布](https://github.com/cnedwin/Egret_rebuild/actions/runs/48609350529)

RSDK 1.0.5、Egret Migrate 1.0.4 和 Egret Wing 0.9 也由 7.2.1 的同一源提交发行。

- [共享 2D 特效](shared-ui-effects.md)按可见范围和滤镜影响区域分配中间目标，单次提交与待完成颜色额度分别保持 64 和 128 MiB。[结构化错误](shared-render-profile-contract.md)提供实际申请量和限制。WebGL2 生命周期检查覆盖状态、深度、丢失、恢复和关闭。
- [World3D](world3d.md) 在 WebGPU 下分开更新变化的顶点流和实例字段。可在交互前[预热场景管线](world3d-webgpu-pipeline-warmup.md)，按设备能力读取[分阶段时间戳](world3d-webgpu-timing.md)，并查询[逻辑分配估算](world3d-webgpu-memory.md)。相同时间戳不足以判断耗时，估算不含驱动开销。
- 在引擎仓库内，[CLI 与 Wing MCP](engine-command-line.md) 共用导出路径描述。可从当前构建或游戏安装包查询[公开签名](egret-api.md)，启动[本地浏览器会话](egret-dev.md)并按需推进脚本时钟。工具在游戏外运行，播放器无需附带编译器和浏览器驱动。

## 7.2.0 更新内容

- **2D 与时钟。** `engine.clock.setTimeScale(scale)` 让缓动、运动、计时器和序列一起变慢、暂停或加速。序列控制器可以只播放一段，看不见时可以停下。粒子可以朝运动方向，长帧内的发射会均匀分布，并支持径向、切向加速度和涡旋。2D 物理会报告物体接触的位置，并结束它开始的每一次接触。
- **文字与界面。** 段落中的链接点按即可触发，段落和标签可以投射阴影，一张栅格放不下的文字改用较低密度绘制，不再显示为空白。滚动视图和托管列表可以用手指拖动，松手后继续滑行。
- **渲染。** 每个 2D 帧的顶点行和数据块各只写一次；图集区域可以平铺填充，且不拖慢冷启动。图集页可以使用 WebP。
- **World3D。** 每盏灯有自己的阴影图块，后处理支持多重采样，丢失的 WebGPU 设备会被替换，镂空材质边缘平滑，金属在没有环境贴图时仍有光泽，LOD 可以按屏幕上的大小切换。
- **手机上的游戏与工具。** `game.keepAwake(true)` 让屏幕保持常亮，已在安卓 Chrome 和鸿蒙浏览器上验证。一个 `egret` 命令即可运行、构建、导出和检查游戏。删除公共 API 前必须先弃用（[规则](version-and-deprecation-policy.md)）。
- **验证。** 每项渲染改动都在 Edge 158 上通过了共享 WebGPU 浏览器检查套件。资源恢复套件 7 个用例中 4 个通过，另外 3 个超出 5,000 毫秒的首次交互冷启动目标，最多超出 531 毫秒；在同一台机器上测量的 7.0.8 也同样超出。

## 7.0.8 更新内容

- **2D 遮罩与计时器。** 销毁被遮罩的节点时会归还它的遮罩；销毁仍在使用中的遮罩时，会把它从引用它的效果里移除，不再让整帧失败。Play 的重复计时器到期几次就触发几次，在任何时间倍速下和长帧之后都是如此。
- **瓦片地图与标签。** `camera.snapshot().visible` 是镜头实际看得见的范围，包括旋转和震动，`tiles.cull(rect, { space })` 按它裁剪。放得下的标签不再加裁剪，因此可以合批。
- **浏览器启动。** 使用 `backend: 'auto'` 时，如果浏览器有 WebGPU 但用不了，游戏会退回 WebGL2，并给出 `BACKEND_FALLBACK` 警告。WebGPU 游戏能从设备丢失中恢复，WebGL2 上下文丢失时主循环也不会停，容器隐藏时画布不再缩成 0×0。
- **World3D。** 克隆出的蒙皮角色由自己的骨骼驱动，单独使用的角色控制器在可行走的坡面上能站稳，sRGB 压缩纹理会选用 WebGL2 设备支持的格式。共享 WebGPU 浏览器检查套件在 Edge 158 上通过；本次发布没有运行资源恢复套件。[发行说明](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.8)

## 7.0.7 更新内容

- **浏览器文字与输入。** 文字支持 CSS 字体族列表，并在创建时测量尺寸。隐藏文字可在共享预算内复用栅格图像。模态界面会释放并暂停虚拟触控。浏览器音频在最后一路播放结束后释放停用的采样。
- **WebGL2 与 World3D。** 共享 WebGL2 减少冷启动时的着色器准备工作。World3D 校验雾的浓度和光照强度。
- **资源恢复验证。** Windows 套件可选用无头模式并检查硬件 GPU。已有无头记录完成了七项中的六项，一项 WebGL2 冷启动耗时 5.395 秒，超过 5 秒目标。[发行说明](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.7) · [资源恢复记录](resource-recovery-contract.md#无头启动)

## 7.0.6 更新内容

白鹭引擎 7.0.6、RSDK 1.0.3 和 Migrate 1.0.2 于 2026 年 12 月 2 日（UTC）发布，分别核验了 17、10 和 5 项发行附件。含便携技能包的 Migrate 1.0.2 继 1.0.1 发布。相关的四个 GitHub Packages 均通过空工程安装验证。[引擎与 RSDK 源码](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12) · [Migrate 源码](https://github.com/cnedwin/Egret_rebuild/commit/9379ddcfbb54a6c8b7335bb48af120e3ff6fe2ae) · [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) · [Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.2) · [Migrate 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.1)

- **2D、Spine 与 WebGL2 热路径性能及可选硬件纹理采样。** `SharedFrame2D` 捕获、Spine 网格提交与 `WebGL2Host` 消除每帧对象分配、休眠子树序号级联失效及动静混排合批打断（[#667](https://github.com/cnedwin/Egret_rebuild/pull/667)）；`SharedGeometry2D` 升级为单态化 TypedArray 存储与惰性冻结普通数组物化，支持内部模块免装箱直通读取，并在保持默认 `'exact'` 软件级采样一致性的同时为 WebGL2 新增可选 `'hardware'` 采样策略（`SRGB8_ALPHA8` 页纹理与 GPU 纹理单元过滤／寻址，[#670](https://github.com/cnedwin/Egret_rebuild/pull/670)）；换装动画预览补齐图形上下文丢失后的自动恢复（[#664](https://github.com/cnedwin/Egret_rebuild/pull/664)）。
- **完整浏览器单文件包 TypeScript 声明与归档卫生。** `@egret/2d`、`@egret/3d`、`egret-browser.zip` 与 `@cnedwin/egret-browser` 现随包分发完备的 `.d.ts` 与 `.ambient.d.ts` 类型声明（`egret2d.d.ts`、`egret3d.d.ts`），且模块包归档自动清理悬空的 `sourceMappingURL` 尾注（[#666](https://github.com/cnedwin/Egret_rebuild/pull/666)）。
- **小游戏导出修复、社区贡献体验与独立工具套件。** 修复微信小游戏导出模板路径、触控适配与旧版迁移音频／WebSocket／Tween 边界缺陷（[#665](https://github.com/cnedwin/Egret_rebuild/pull/665)）；将知识库结构校验迁为纯 Node 脚本，并在本地开发态放宽 `Node 26.x` 与 `pnpm 11.x` 小版本兼容、CI 保持精确版本锁（[#671](https://github.com/cnedwin/Egret_rebuild/pull/671)）。独立版本的 [RSDK 1.0.3](rsdk-developer-preview.md)（`rsdk-v1.0.3`）与面向 Codex、Claude Code、WorkBuddy 的一体化迁移与体验合成工具 [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.zh-CN.md)（`migrate-v1.0.2`，继 `migrate-v1.0.1` 之后升级发布）同步推出。

## 7.0.5 更新内容

白鹭引擎 7.0.5 于 2026 年 12 月 1 日（UTC）完成 17 项发行附件、七个公共 npm 包和 GitHub Packages 浏览器合集的验证。RSDK 1.0.2 也在 GitHub Releases、公共 npm 和 GitHub Packages 完成验证。[7.0.5 源码](https://github.com/cnedwin/Egret_rebuild/commit/539382742202f4dabbf30e9400e1a7e5d63469eb) · [RSDK 1.0.2 源码](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) · [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) · [RSDK 1.0.1](https://www.npmjs.com/package/@egret/rsdk/v/1.0.1)

- **共享 UI 与输入。** 浏览器 Play 与明确支持的便携原生宿主共用声明式视图会话、绘制器、裁剪及激活／焦点逻辑。保留现有浏览器入口，新增公共核心视图／会话入口和共享拖放运行时。确认、取消、滚动、重开及复用拖放辅助对象遵循同一所有权规则。[Play 指南](play.md) · [原生声明式视图](rsdk-native-declarative-views.md)
- **World3D。** 方向光级联与点光源阴影规划使用共享的无 DOM 规划器；自定义着色器及后处理描述可明确提供原生 Metal 源码，并不在浏览器中启用 Metal 钩子，也不会隐式转换 GLSL／WGSL。内置水材质提供源码身份校验供有类型的原生渲染路径使用；浏览器 WebGPU 和 WebGL2 仍采用各自原渲染路径。[World3D 指南](world3d.md) · [阴影图集](rsdk-native-shadow-atlas-contract.md) · [显式 Metal 钩子](rsdk-native-metal-hooks.md)
- **原生平台分发仍独立版本化。** RSDK 1.0.2 源码工具包包括已合入的原生运行时配置、有界宿主服务与 Android 自适应渲染；仅安装浏览器归档并不能打包原生应用，请使用 [RSDK 构建指南](rsdk-developer-preview.md) 及各宿主能力报告。设备结果、画面／性能边界与源码套件准入仍分别核对。

**Windows 限定硬件验收：** RTX 5090 Laptop 上已安装的 Edge 158 完成三条共享／原作界面路线（每后端集市 8、确认框 9、缓存拖放取消／合成 8 项状态）；WebGL2 与 WebGPU 的六项已有 World3D 阴影／材质图像对照满足原像素阈值，方向光 1–4 级联接收、自动实例化及斜投影后处理深度检查通过。保留 World3D 验证器首次 import map 失败，修复其明确 Play 依赖映射及六文件谓词库白名单，不改变引擎行为。该结果不代表物理输入或帧时验收。[限定验证记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/engine-705-browser-smoke-20261201.json)

## 7.0.4 更新内容

- **浏览器 UI 与渲染。** Play 和 World3D 共享更多原生显示对象控件、变换裁剪与焦点验证、驻留标记定位、段落及计数文字，以及可选的帧诊断。WebGPU 支持驻留共享图层；移动端 Apple WebKit 可在场景自适应调整尺寸时保持 WebGL2 显示画布稳定。[浏览器功能与硬件记录](november-29-claude-hardware.md) · [Play 指南](play.md)
- **跨平台原生游戏。** RSDK 源码包含 Android、iOS Metal 和鸿蒙 GLES3 播放器，复用便携游戏接口、蒙皮 GLB、驻留网格及原生输入、存档和有界音频。真机覆盖 iPhone 与 Pura 70 Ultra 上的《风雪山神庙》，以及 Fold7 与 Pura 70 Ultra 上的《风雪山神庙》《灯影·闹天宫》。这些结果对应经过适配的游戏和工程入口，不代表任意浏览器游戏可直接打包，也不是全平台全机型验收。[便携工程接口](native-portable-project.md) · [RSDK 状态](runtime-sdk.md) · [Android 验收](runtime-sdk-android-parity.md)
- **Android 高级 World3D。** 可选 v8 Standard 透明混合、v9 声明式自定义片元着色钩子和 v10 单平面反射复用现有原生流式几何路径，分别有针对性的 Fold7 真机证据。它们并未覆盖任意浏览器着色器、完整 Water3D、通用实例化或完整后处理；iOS 和鸿蒙尚未验收 v8–10 可选能力。[便携 World3D](native-portable-project.md) · [片元着色配置](runtime-sdk-native-custom-fragment.md) · [平面反射](runtime-sdk-native-planar-reflection.md)
- **原生平台服务。** Android 的有界网络配置扩展 HTTP 方法并提供明确的严格 WSS 重定向策略，已有本地 TLS 与 Fold7 真机证据。鸿蒙拒绝严格 WSS 而非静默接受重定向。真人在 Fold7 核对了原生中文文字输入和游戏听感，但这不代表完整键盘或音频设备矩阵通过。[网络接口](native-network-production.md) · [真机与真人检查](runtime-sdk-android-parity.md)

独立版本的 [RSDK 1.0.1 构建工具包](https://github.com/cnedwin/Egret_rebuild/blob/d8de6278bc4409427182c6eb4474c6d8e738221c/knowledge-base/Cns/docs/rsdk-developer-preview.md) 可从 npm 获取 [SDK](https://www.npmjs.com/package/@egret/rsdk/v/1.0.1) 和[构建工具](https://www.npmjs.com/package/@egret/rsdk-build-tools/v/1.0.1)。仅安装下列浏览器包，不能直接制作 Android、iOS 或鸿蒙原生应用。[原生打包指南](rsdk-developer-preview.md)

## 7.0.3 更新内容

- **游戏界面。** 声明式视图支持滚动和键盘焦点。命中测试和控件语义区域会随父级变换及裁剪更新。静止界面可以按需重绘。[Play 指南](play.md)
- **World3D。** WebGL2 场景可在首次交互绘制前准备标准材质、自定义材质和自动实例化使用的程序变体。长时间停止后，游戏可以重新启动显示循环。[World3D 指南](world3d.md)
- **白鹭 5 移植。** 《橡皮三国杀》移植流程保留原 EUI 业务代码、EXML 和 Socket.IO。两个桌面客户端连接原服务端，验证了五个回合、结算及下一轮发牌。移植指南列出了适用范围和原服务端的限制。[移植指南](旧工程迁移.md)
- **Android Runtime SDK。** 白鹭 7 工程播放器和旧引擎兼容模式各有启动配置。Fold7 上的白鹭 5.3.10 示例重开后恢复了中文、图片和已保存的计数。其他版本的覆盖范围按原模块版本及场景分别记录。原生播放器可从同版源码构建。[Runtime SDK](runtime-sdk.md) · [真机验证范围](original5-atlas-verification.md)

## 7.0.2 更新内容

- **浏览器 2D 与 Play。** WebGPU 相邻帧可以复用已提交的不可变图集。两个共享渲染后端都能报告实际绘制次数。使用自有混音器的游戏可以给 `play` 或 `play3d` 传入 `audio: false`，省去内置音频上下文和预设加载。
- **Spine 内容构建。** 资源构建工具可以将 Spine 4.3 JSON 或二进制骨架、图集和命名 PNG 页组合成运行时直接读取的清单。模型导出和分发仍适用各自的许可条件。[Spine 输入格式与验收](spine-content-ingress.md)
- **World3D。** 可以用距离场生成模型，为模型设置表面材质并制作骨骼动画。仓库示例画廊预生成 22 个静态网格，保留两套实时骨骼。在同一台 Fold7 上，使用低画质并经 USB 访问本地服务时，WebGL2 与 WebGPU 到首个可交互画面的中位数都降到 1.68 秒。[硬件记录](november-browser-hardware.md)
- **原生与小游戏。** 仓库中的 Android Runtime SDK 可在本地生成签名 APK/AAB。裁剪 V8 和 GLES3 播放器已有带贴图车辆关卡、210 帧驾驶回放和设备恢复的 Fold7 记录。微信小游戏导出器已通过模拟 `wx` 环境检查，微信开发者工具、微信真机及上传仍待单独验证。Android 和微信工具随仓库源码提供。[Android SDK](https://github.com/cnedwin/Egret_rebuild/tree/v7.0.2/runtime-sdk) · [微信导出说明](wechat-minigame.md)

## 运行与修改入门示例

1. 把[入门示例](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.3.1/egret-first-game.zip)解压到新目录。它的 `package.json` 已固定同版引擎归档和 esbuild 0.28.2。
2. 使用 Node.js 26.7.0 和 npm，运行 `npm install`，再运行 `npm start`。打开 `http://127.0.0.1:8000`，点击橙色方块或按空格，每次移动 32 个舞台单位。
3. 将 `main.mjs` 中的 `STEP` 从 `32` 改为 `64`，保存并刷新页面。方块每次移动的距离会翻倍。在终端按 Ctrl+C 停止本地服务器。

## 使用 npm 安装

npm 的 `latest` 指向稳定版，`next` 可以指向更高版本的预览版。复现构建时请固定确切版本。

```sh
npm view @egret/engine dist-tags.latest
npm install --save-exact @egret/engine@7.3.1
```

`@egret/engine` 会一并安装同一版本的 `@egret/contracts` 和 `@egret/runtime`。需要工程格式时加装 `@egret/project`，需要 Spine 时加装 `@egret/spine`。`npm install @egret/engine@next` 安装最新的版本；候选版比稳定版新时，装到的是候选版。要固定公共 npm 已收录的版本，可在安装命令中使用 `--save-exact` 并指定版本号。

同样的包也可以按归档地址从 GitHub Releases 安装，白鹭自己的包不经过注册表：

```sh
npm install https://github.com/cnedwin/Egret_rebuild/releases/download/v7.3.1/egret-engine-7.3.1.tgz
```

npm 会从同一发行版取得 `@egret/contracts` 和 `@egret/runtime`。需要工程格式或 Spine 时，用上表相应的 `.tgz` 地址运行 `npm install`。

## 通过 npm 使用已构建的浏览器脚本

五个模块包按功能提供导入入口。另外两个 npm 包分发与各自版本对应的 GitHub 浏览器脚本，适合单文件部署。可使用 `@egret/2d@7.3.1` 或 `@egret/3d@7.3.1` 固定本版。

| 游戏需要 | 安装 | 模块入口 | 可直接部署的脚本 |
| --- | --- | --- | --- |
| 2D 游戏 | `npm install @egret/2d` | `import { play } from '@egret/2d'` | `egret2d.js` |
| World3D 场景与 2D 界面 | `npm install @egret/3d` | `import { play3d } from '@egret/3d'` | `egret3d.js` |

3D 包已包含 2D 游戏入口，每个游戏使用一个包。引擎对象及其资源在同一入口内创建和释放。[HTML 与 ES 模块用法](single-file.md)

## 通过 GitHub Packages 安装浏览器合集

使用 GitHub Packages 的项目可以通过 `@cnedwin/egret-browser` 管理同一版的四个浏览器脚本。在项目的 `.npmrc` 中添加 `@cnedwin:registry=https://npm.pkg.github.com`。这项配置只将 `@cnedwin` 指向 GitHub，`@egret` 模块包和两个独立浏览器包继续使用原有 npm 配置。

```sh
npm login --scope=@cnedwin --registry=https://npm.pkg.github.com --auth-type=legacy
npm install --save-exact @cnedwin/egret-browser@7.3.1
```

从 GitHub 下载公开 npm 包也需要登录。请在密码提示处输入具有 `read:packages` 权限的个人访问令牌（classic），账号须有该包的访问权限。从 `@cnedwin/egret-browser` 或其 `/2d` 入口导入 `play`，从 `@cnedwin/egret-browser/3d` 导入 `play3d`。直接编写 HTML 时，从包中复制一个传统脚本即可。[GitHub Packages 安装与浏览器示例](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/github-browser-distribution/README.zh-CN.md)

## 归档里有什么

五个模块包的 npm 归档包含构建后的 `dist`、包的两份 README、`LICENSE` 和 `NOTICE`。仓库内的工作区包使用私有占位版本 `0.0.0`。归档的 `package.json` 写入发行版本号、可分发的文件列表和许可证；源码清单没有写许可证的包使用 Apache-2.0。公共入口和第三方依赖沿用源码中的声明。

每个模块包打包两次。`egret-<名称>-<版本>.tgz` 将白鹭包之间的依赖固定为同一发行版的地址；发布到注册表的 `npm-egret-<名称>-<版本>.tgz` 则按同一版本号互相依赖。两者包含的文件相同，只有 `package.json` 不同。`release.json` 记录两者的大小和 SHA-256，以及归档首次发布到注册表时使用的标签。

## 制作一个发行版

引擎打标签前，取回完整历史和标签，运行 `pnpm build`，再将计划发布的标签代入 `node tools/check-agent-names.mjs --release vX.Y.Z`。工作流会在打包前重跑[指南检查](version-and-deprecation-policy.md#智能体能学到的名称)，发布前还会核对安装后的指南、`llms.txt` 中固定到源码提交的链接以及新建 2D 和 3D 项目中的卡片。

发布引擎时，在已合入 `main` 的提交上创建并推送 `v<版本>` 标签，发行工作流拒绝其他提交上的标签。`wing-vX.Y.Z` 标签使用 [Wing 正式版的 npm 发布流程](#将-wing-正式版发布到-npm)。发行工作流从该标签取号，编译这一提交，用同一编号生成浏览器单文件、npm 归档和入门工程，再把全部文件附到同一份 GitHub Release。带预发行标识的版本在 GitHub 上标为候选版；正式版只有在版本号是引擎最高的正式版时，才标为最新发行版（Latest）。

GitHub Release 发布后，把 `release.json` 和发行清单中 `registry` 列出的五个模块归档下载到一个新目录，用有权向 `@egret` 发布的 npm 账号运行 `node tools/publish-registry.mjs --release <目录>`。它逐个核对归档与 `release.json` 的记录，按依赖顺序发布：候选版用 `next` 标签，不带预发行标识的版本用 `latest`。发布后再从注册表读回每个包的完整性校验值并比对。工具会跳过注册表中已有且字节相同的包。如果 npm 已接受上传，随后流程中断或报 `REGISTRY_READBACK`，请等待 `npm view <包名>@<版本> dist.integrity` 和公开压缩包均可读取。对每个已接受的包，核对其完整性校验值与原始归档的 SHA-512 一致后再继续。若读取时返回 404，请继续查询，暂勿再次发布。校验值不一致时应停止。加 `--dry-run` 只显示 npm 将要上传的内容。`7.0.1-rc.3` 发布后，维护者单独将 `latest` 标签移到了该版本。

[npm 工作流](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/npm-publish.yml)使用 npm Trusted Publisher。为每个包选择 GitHub Actions，指定仓库 `cnedwin/Egret_rebuild`、工作流 `npm-publish.yml` 和环境 `npm`。从 `main` 启动工作流，填入发行标签 `tag`、对应的 40 位 `source_commit` 以及 GitHub 附件记录中 `release.json` 的 64 位 `manifest_sha256`。

引擎工作流先核对发行标签、源码和清单，再准备五个模块包和两个浏览器包。当 `EGRET_AGENT_PACKAGES=true` 且清单包含 `agentTools` 时，工作流调用 `tools/publish-registry.mjs` 并传入 `--agent-tools`，将 `@egret/guide` 和 `create-egret` 一并纳入发布。没有 OIDC 权限的独立作业按包名安装、检查两个命令行工具的版本并创建 3D 示例。

RSDK 和 Egret Migrate 的发行版也用同样的方式发到 npm，而且只用这种方式。`@egret/rsdk`、`@egret/rsdk-build-tools` 和 `@egret/migrate` 各自把同一个仓库、工作流文件和环境设为受信任的发布者。运行 npm 工作流时，填入 `rsdk-v<版本>` 或 `migrate-v<版本>` 标签、其 `source_commit`，以及 GitHub 资源记录中 `rsdk-release.json` 或 `migrate-release.json` 的 `manifest_sha256`。正式版标签必须是该产品（而不是整个仓库）最新的正式发行版。工作流只取发行记录中列给 npm 的归档，运行 `node tools/publish-registry.mjs --trusted --product rsdk|migrate --release <目录>`，逐个核对记录、发布并读回比对，最后按包名安装并核对版本。

EGS 使用 `egs-v<version>` 和 `egs-release.json`。工作流校验 `@egret/egs`、`@egret/egs-client`，在空目录安装后运行两局。启用可信更新前，先按[首次发布和恢复步骤](https://github.com/cnedwin/Egret_rebuild/blob/main/GameServer/release/README.zh-CN.md)操作。Wing 使用独立工作流。

发布[龙骨](https://github.com/cnedwin/Egret_rebuild/blob/main/Bones/README.zh-CN.md)时，在已合入 `main` 的提交上推送与 `Bones/manifest.json` 一致的正式标签 `bones-vX.Y.Z`。`bones-release.yml` 校验 GitHub 附件后，将标签、源提交和 `bones-release.json` 的 SHA-256 交给 `main` 上的 `npm-publish.yml`，并等待本次运行结束。工作流将已核验的归档发布到 `latest`，在空工程里不指定版本安装并运行风筝示例，再补齐缺失或落后的 `next` 并读回两个标签。若 `next` 已指向更高版本的预览版，则保留该版本。

流程中断时，先从发行摘要打开对应的 npm 运行记录。可以重跑失败作业，也可以用原来的三项参数重新启动 npm 工作流。已发布且内容相同的归档会跳过，同版本内容不一致时停止发布。只有归档已上线且 `latest` 正确时，才使用 `tags_only`。

此工作流涵盖十五个包（引擎九个、RSDK 两个、Migrate 一个、EGS 两个、龙骨一个），都要在 npm 已有的[受信任发布者](https://docs.npmjs.com/trusted-publishers/#managing-dist-tags-with-trusted-publishing)配置中同时开启 **Allow npm dist-tag** 和 **Allow npm publish**。仓库为 `cnedwin/Egret_rebuild`，工作流为 `npm-publish.yml`，环境为 `npm`。标签同步作业校验并使用 npm CLI 11.21.0，通过 OIDC 写入标签，无需保存 npm 令牌或改动工程的 Node 版本。

工作流在发布前检查标签。正式版发布到 `latest`，完整性和安装检查通过后，补齐缺失或落后的 `next`，保留更高版本的预览。例如发布 7.3.0 时，已指向 7.4.0-rc.1 的 `next` 保持不变。预发行版只发布到 `next`，版本必须高于 `latest`，且不能低于已有的预览版。五个产品独立比较版本。发行版本过旧、标签无法读取或读回校验失败时，作业会报错。

只读检查可运行 `EGRET_AGENT_PACKAGES=true node tools/check-npm-next.mjs --plan v7.3.1`，也可传入以 `rsdk-v`、`egs-v`、`bones-v` 或 `migrate-v` 开头的标签。仅需修复标签时，在 `main` 运行同一工作流，填写与发布时相同的三项参数并勾选 `tags_only`。此模式要求全部归档已在 npm 上且完整性与记录一致，正式版还要求 `latest` 已指向该版本。它不会发布包或修改 `latest`。标签逐包写入，可能只有一部分成功。失败时查看摘要，按需修正权限后重跑。作业在每次重试前重新核对，跳过已同步的标签，最后从公共注册表读回该产品的全部标签。请统一通过这个工作流写标签。工作流会串行执行，但 npm 不支持带条件的标签更新，无法阻止其他工具在读写之间抢先改标。

使用 npm 暂存发布时，默认只按顺序选取 `registry` 数组中的归档，不使用文件名通配符。仅在核实两个工具包的归属且明确批准发布后，才追加 `agentTools`。通过脚本发布时需显式传入 `--agent-tools`。逐一核验所选归档后运行 `npm stage publish <归档> --tag latest --access public`。在 npm 批准暂存条目后，从公共注册表逐包读回 `dist.integrity` 和 `dist-tags`，再在空工程用包名安装。候选版在暂存时用 `--tag next`。

本地演练五个模块和两个工具的打包与安装时，请使用未发布的版本号。解压的源码目录没有 Git 元数据时，给打包和验证命令都追加 `--source-commit <完整提交号>`，填写原始源码的 40 位提交号。在 Git 工作区中，它必须与 HEAD 一致。

```sh
node tools/build.mjs
node tools/pack-release.mjs --version 0.0.0-check.1 --out ../release
node tools/verify-release.mjs --version 0.0.0-check.1 --archives ../release
node tools/publish-registry.mjs --release ../release --dry-run
```

安装检查另打一套使用本地文件地址的归档，以便在发布前运行。第二个工程同时安装五个注册表模块和两个工具，核对依赖版本，验证离线指南和两种建项示例。npm 会下载第三方依赖，检查脚本会将安装包内容与发行归档逐一比较。

## 将 Wing 正式版发布到 npm

此流程适用于已包含公共 npm 发布作业和安装检查作业的 `wing.yml`。

**一次性配置。** 在 npmjs.com 的 `@egret/wing` 包设置中，为这个包添加 GitHub Actions 受信任发布者。仓库填 `cnedwin/Egret_rebuild`，工作流文件名填 `wing.yml`，环境填 `npm`。启用 **Allow npm publish** 以允许直接发布，让 **Allow npm dist-tag** 保持关闭。发布命令上传归档时就会设置 `latest`。[npm 受信任发布者设置](https://docs.npmjs.com/trusted-publishers/)

1. 正式版标签 `wing-vX.Y.Z` 直接触发 `wing.yml`。等 GitHub Release 上有了 Windows 安装包和 `SHA256SUMS.txt`，工作流便将标签及其对应的源码提交传给可复用工作流 `wing-packages.yml`。
2. 可复用工作流从该提交构建两个注册表各自的归档，在 Linux、Windows 和 macOS 上分别测试两份归档，然后向 GitHub Packages 发布并验证 `@cnedwin/egret-wing`。`wing.yml` 中的公共 npm 发布作业从同一次运行的不可变制品中取出已测试的 `@egret/wing` 归档，按打包记录核对完整性。
3. 发布作业在 `npm` 环境中通过 OIDC 将这份归档原样发布到公共 npm，参数为 `--tag latest`。随后，独立作业不使用注册表凭据，也没有发布权限。它在空工程中运行 `npm install @egret/wing`，启动刚安装的 `egret-wing --no-open --port=0`，确认 `/api/health` 返回 HTTP 200，且 `appVersion` 与标签中的版本号一致。

**失败恢复。** 如果公共 npm 上缺少该版本，重跑原正式版标签工作流中失败的作业，或手动运行 `wing.yml`，选择该发行版的确切标签作为运行来源，并将两个输入框都留空。只有在发行标签上运行的工作流才能上传新的 npm 版本，这样 npm 来源证明记录的就是该标签指向的提交 SHA。

如需从 `main` 恢复，可手动运行 `wing.yml`，将已有正式版的标签填入 `tag`，将该标签指向的完整 40 位提交 SHA 填入 `source_commit`。如果 GitHub Packages 上缺少该版本，这次运行可以继续发布。在公共 npm 上，此项验收适用于已发布且仍为 `latest` 的版本。作业先核对注册表中的归档与测试过的归档是否一致，再在空工程中匿名运行 `npm install @egret/wing`，启动已安装的 CLI 并检查 `/api/health`。

Wing 的发布和恢复流程须串行执行，直到最后的 CLI 健康检查结束，以免后续运行在验证期间改动 `latest`。[Wing 工作流运行记录](https://github.com/cnedwin/Egret_rebuild/actions/workflows/wing.yml)

## 从发行资产打包浏览器 npm 包

维护者从对应 GitHub Release 下载发行资产到一个目录，并从 GitHub 资产记录取得 `release.json` 的 SHA-256。下面的命令核对已发行的脚本与许可文件后写出两个 npm 归档。输出目录应为新目录。

    node tools/pack-browser-npm.mjs --release <已下载的发行目录> --manifest-sha256 <GitHub记录的SHA-256> --out <新目录>

维护者从 `main` 手动运行 [GitHub Packages 工作流](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/publish-github-browser.yml)。输入稳定发行的 `tag`、该标签的 40 位 `source_commit`，以及 GitHub 上 `release.json` 资产记录里的 64 位 `manifest_sha256`。工作流核对标签、提交和清单，为关联本仓库的包添加缺少的版本，重跑时核对已有版本的完整性。从 7.0.3 起，打包工具与包内说明也取自已验证标签。它用 `--target github` 制作合集，再在空工程里安装已发布的包。运行摘要会列出实际可见性。如果结果为 `private`，需要在包设置中调整访问权限，社区开发者才能安装。[包的访问权限与可见性](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

## 早期工程预览的验证记录

- `tests/repository/pack-release.test.mjs`：版本与地址、清单、拒绝的情况，以及模块与工具归档的内容。
- 在 Linux 上用 Node 26.7.0 和 npm，把 `0.1.0-preview.1` 的归档装进仓库外的干净工程，并在那里导入了 `@egret/engine`、`@egret/engine/web/game`、`@egret/project` 和 `@egret/spine`。

发布前演练在 Windows 干净目录从本地归档安装引擎。无头 Edge 157 绘制了方块，点击后移动 32 个舞台单位，修改并刷新后按空格移动 64 个单位。归档安装演练使用 npm。独立新人、呈现时延和其他包管理器另行验收。[交付进度](https://github.com/cnedwin/Egret_rebuild/issues/93)

[Preview.1](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) 当时对应主干提交 `51b12255`。七个公开下载文件均通过 GitHub SHA-256 核对。全新的 npm 工程从发行地址安装了示例使用的引擎、运行时和契约包。另一个工程导入了工程和 Spine 入口，五个白鹭包的安装文件均与公开归档一致。Windows Edge 与 Galaxy Z Fold7 Chrome 用相同的游戏包分别通过 WebGPU 和 WebGL2 渲染。将 `STEP` 从 32 改为 64 后，两台设备上观察到的移动距离均翻倍。[交付记录](https://github.com/cnedwin/Egret_rebuild/issues/93#issuecomment-6967204747) 列出了包体大小，以及从页面导航到观察到画面移动的耗时，其中包含自动输入和像素采集。独立新人走查和网络启动预算仍待验收。

## 限制

- 标签一经使用，对应的发行版就不能再改：请另出一个版本。
- 地址比包名长，也不能写版本范围；从注册表安装可以同时解决这两点。`7.0.1-rc.3` 是首个发布到 npm 的版本。
- `@egret/spine` 需要 `@esotericsoftware/spine-core` 4.3.13，它有自己的许可证，见该包的 README。
