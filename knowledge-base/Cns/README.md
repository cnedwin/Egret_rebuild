# 白鹭引擎知识库

[English](../en/README.md) | 简体中文

从这里查阅白鹭社区重建的产品与工程文档。[当前能力](docs/core-progress.md)记录最近一次源码复盘的基线及实际验收范围。 GitHub 已发布 [7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5)（历史 [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) 仍可获取）及独立的 [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2)（历史 [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) 仍可获取）；实现状态仍对应明确源码基线。[发行安装](docs/release-archives.md)严格按版本，[原生平台范围](docs/runtime-sdk.md)说明当前源码。

## 写一个游戏

这里汇总做游戏时使用的 API 指南，后续章节提供引擎契约、规划和验证证据。

| 目的 | 阅读入口 |
| --- | --- |
| 起步 | [**Play：一次调用做出一个完整的小游戏**](docs/play.md) · [单文件的引擎](docs/single-file.md) · [Play3D：一次调用的 3D 游戏](docs/play3d.md) · [上手指南](docs/getting-started.md) · [浏览器游戏入口](docs/browser-game.md) · [公共导入入口](docs/entry-points.md) · [从白鹭 5 迁移](docs/egret-api-migration.md) · [发行下载与安装](docs/release-archives.md) |
| 绘制与运动 | [绘图](docs/graphics.md) · [帧循环](docs/frame-loop.md) · [图片变纹理](docs/browser-images.md) · [相机](docs/camera-2d.md) · [瓦片地图](docs/tilemap.md) · [粒子](docs/particles.md) · [位图字体](docs/bitmap-font.md) · [混合模式](docs/blend-modes.md) · [滤镜](docs/filters.md) |
| 碰撞、声音与操控 | [动作、存档与触屏控件](docs/game-kit.md) · [碰撞与物理](docs/physics-2d.md) · [2D 游戏的声音](docs/audio.md) · [视频](docs/video.md) · [手柄](docs/gamepad.md) |
| 制作 3D 游戏 | [World3D](docs/world3d.md) · [一次调用启动 3D 游戏](docs/world3d-app.md) |
| 发布到平台 | [Runtime SDK：Android／iOS／HarmonyOS 原生](docs/runtime-sdk.md) · [统一游戏入口与能力诊断](docs/rsdk-shared-game-entry.md) · [原生 World3D 实例化](docs/rsdk-native-instancing.md) · [原生混合材质](docs/rsdk-native-mixed-materials.md) · [完整原生运行时](docs/rsdk-native-full-runtime.md) · [可组合原生光照](docs/rsdk-native-composable-lighting.md) · [可组合原生粒子](docs/rsdk-native-composable-particles.md) · [原生图像环境光照](docs/rsdk-native-composable-ibl.md) · [原生高级阴影图集](docs/rsdk-native-shadow-atlas-contract.md) · [原生 UV 与广告牌](docs/rsdk-native-uv-billboard-contract.md) · [可组合平面反射](docs/rsdk-native-composable-reflection.md) · [可组合原生纹理采样器](docs/rsdk-native-composable-samplers.md) · [高级原生透明材质](docs/rsdk-native-advanced-transparency.md) · [原生 GLSL 钩子](docs/rsdk-native-glsl-hooks.md) · [可组合分块点光源](docs/rsdk-native-composable-tiled-lights.md) · [原生共享深度后处理](docs/rsdk-native-depth-post.md) · [原生大规模实例组](docs/rsdk-native-large-instances.md) · [原生 ETC2 压缩纹理](docs/rsdk-native-compressed-etc2.md) · [原生分段几何](docs/rsdk-native-segmented-geometry.md) · [原生 UI Alpha 遮罩](docs/rsdk-native-alpha-mask.md) · [原生仿射裁剪](docs/rsdk-native-affine-clip.md) · [原生 Spine 双色材质](docs/rsdk-native-spine-tint.md) · [原生声明式视图](docs/rsdk-native-declarative-views.md) · [原生缓存图层](docs/rsdk-native-static-layers.md) · [原生编码色彩 UI](docs/rsdk-native-coded-ui.md) · [原生离屏绘制与音频暂停](docs/rsdk-native-offscreen-canvas.md) · [原生性能基线](docs/rsdk-native-performance-baseline.md) · [跨平台原生游戏](docs/native-portable-project.md) · [Android 裁剪 V8 Unicode 预处理](docs/rsdk-trimmed-unicode.md) · [把浏览器游戏做成微信小游戏](docs/wechat-minigame.md) · [把舞台适配到屏幕](docs/screen-fit.md) |
| 看懂报错、查一个名字 | [错误码](docs/error-codes.md) · [API 参考](docs/api-reference.md) · [版本与弃用](docs/version-and-deprecation-policy.md) |

## 从当前项目开始

| 问题 | 阅读入口 |
| --- | --- |
| 现在能运行什么？ | [核心能力与剩余工作](docs/core-progress.md) · [可玩游戏展示](https://cnedwin.github.io/PortedGamesEgret/) |
| 怎样使用 AI 编码智能体或迁移游戏？ | [智能体指南](docs/agent-guide.md) · [机器可读 API 索引](https://github.com/cnedwin/Egret_rebuild/blob/main/llms.txt) · [旧工程迁移](docs/旧工程迁移.md) |
| 怎样参与贡献？ | [贡献指南](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.zh-CN.md) · [项目看板](https://github.com/users/cnedwin/projects/2) |
| 接下来开发什么？ | [工程计划](docs/工程规划.md) · [M2–M4 路线图](docs/m2-m4-delivery-plan.md) |
| 完整产品是什么？ | [产品需求](docs/产品需求说明书.md) · [产品组成](docs/产品组成.md) · [定位](docs/设计理念与定位.md) |
| 技术如何组织？ | [白皮书](docs/技术白皮书.md) · [架构计划](docs/architecture-and-engineering-plan.md) · [实际／未来包结构](docs/工程技术架构与项目结构.md) |
| 什么算完成交付？ | [交付计划](docs/交付计划.md) · [更新日志](CHANGELOG.md) |

## 按子系统阅读

| 领域 | 契约与活动计划 |
| --- | --- |
| 渲染／资源 | [M1](docs/m1-rendering-resource-plan.md) · [共享渲染](docs/shared-render-profile-contract.md) · [WebGL2](docs/webgl2-executor-contract.md) · [恢复](docs/resource-recovery-contract.md) · [着色器变体普查](docs/shader-variant-census.md) |
| 内容／动画 | [M2](docs/m2-spine-content-plan.md) · [构建／运行时](docs/content-build-pipeline.md) · [Spine](docs/spine-content-ingress.md) · [Spine 跳转](docs/spine-seek.md) · [序列 RESET](docs/序列动画RESET替换.md) |
| UI／文字／输入 | [M3](docs/m3-ui-text-input-plan.md) · [托管 UI](docs/ui-data-panel.md) · [段落](docs/readonly-paragraph-sdk.md) · [字体](docs/font-resource-generations.md) · [特效](docs/shared-ui-effects.md) · [悬停与滚轮](docs/pointer-hover.md) · [控件状态](docs/ui-controls.md) · [语义](docs/ui-semantics.md) · [界面示例索引](docs/ui-examples.md) · [界面栈](docs/ui-screen-stack.md) · [按名字测试 UI](docs/ui-testing.md) · [手势与拖放](docs/gestures.md) · [用数据描述界面](docs/ui-views.md) |
| 声音与视频 | [2D 游戏的声音](docs/audio.md) · [视频](docs/video.md) |
| 手柄 | [手柄](docs/gamepad.md) |
| 2D 世界 | [绘图](docs/graphics.md) · [相机](docs/camera-2d.md) · [瓦片地图](docs/tilemap.md) · [粒子](docs/particles.md) · [碰撞与物理](docs/physics-2d.md) · [位图字体](docs/bitmap-font.md) · [混合模式](docs/blend-modes.md) · [滤镜](docs/filters.md) |
| Runtime SDK | [平台架构与交付](docs/runtime-sdk.md) · [跨平台原生游戏](docs/native-portable-project.md) · [Android 裁剪 V8 Unicode 预处理](docs/rsdk-trimmed-unicode.md) · [Android 发行验收](docs/android-native-release-20261129.md) · [鸿蒙宿主](docs/runtime-sdk-harmonyos.md) · [Android V8 配置](docs/runtime-sdk-v8-fold7.md) |
| 混合整合 | [M4](docs/m4-core-acceptance-plan.md) · [Android 范围](docs/android-device-validation.md) · [干净消费者](docs/clean-consumer.md) |
| 3D | [有界 3D 与 2D 合成](docs/authored-scene3d.md) · [独立 World3D](docs/world3d.md) |
| 后续工具／兼容 | [工程事务](docs/工程事务核心合同.md) · [AI／工程接口](docs/AI创作与工程接口.md) · [完整迁移](docs/旧工程迁移.md) |

[完整文档目录](https://github.com/cnedwin/Egret_rebuild/blob/main/DOCUMENTATION.zh-CN.md)继续链接底层契约，各子系统保留准确运行时入口、来源／许可和验证。

- [共享二维真机结果](docs/shared-2d-hardware-results.md)记录原生像素、压力与 SharedFrame2D 成对计时。
- [11 月桌面与 Android 显卡验收](docs/november-browser-hardware.md)
- [11 月 27 日近期合并内容真机验收](docs/november-27-claude-hardware.md)
- [11 月 29 日 Windows、Fold7 与 iPhone 真机验收](docs/november-29-claude-hardware.md)

## 阅读状态与证据

当前为工程预览。[#55](https://github.com/cnedwin/Egret_rebuild/issues/55) 的固定桌面 CPU 与准备目标已达到，稀疏和全脏帧节奏及 GPU 时间仍待验收。[Issues](https://github.com/cnedwin/Egret_rebuild/issues)、[里程碑](https://github.com/cnedwin/Egret_rebuild/milestones)和[社区看板](https://github.com/users/cnedwin/projects/2)跟踪工作包。

已确认需求与原证据／决策／交付登记保留身份，英文登记视图是中文权威记录的只读翻译。历史待定截止按原日期阅读，不升级为当前项目结论。

## 历史记录与署名

[更新日志](CHANGELOG.md)、有日期的研究归档和子系统证据保留原始测量、失败、修复和来源。[旧知识库首页](https://github.com/cnedwin/Egret_rebuild/blob/f869b3733366d1fea0c71adba2cdc3ea03fe7ba1/knowledge-base/Cns/README.md)保留早期预览叙述及计数；当前索引不重跑或扩张其范围。

第一方代码／文档仍采用 Apache-2.0，第三方依赖、字体和动画内容保留各自告知与条件。[鸣谢](https://github.com/cnedwin/Egret_rebuild/blob/main/ACKNOWLEDGEMENTS.md)和[来源账本](https://github.com/cnedwin/Egret_rebuild/blob/main/source-origin.json)区分独立实现、依赖整合、参考及 AI 协助。

- [Android Runtime 自适应渲染、资源与画质契约](docs/rsdk-native-adaptive-rendering.md)
