# 原生 World3D 页表与共享 UI 宿主基础

简体中文 | [English](../../en/docs/rsdk-native-ui-host.md)

这些按需使用的 RSDK 源码模块用于复用真实的场景、显示和 UI 代码，不模拟浏览器 Canvas，不引入 BrowserGame，不替换游戏场景，也不创建第二套 GPU 渲染器。

## 场景资源所有权

从 @egret/native-world-pages 引入 createNativeWorldPageRegistry，在既定的不可变帧边界调用 capture(scene)。页表遍历真实 Mesh3D（含实例化）所绑定的材质，收集基础色／自发光及法线／金属粗糙度／环境遮蔽 Texture3D 来源，并按活跃 CPU 像素对象身份分配稳定槽位。同一个 RGBA 来源可以同时需要颜色和数据两种 GPU 视图，但仍只有一个 CPU 页。贴图版本变化会重新检查并保存像素；未变化的页表复用完全相同的冻结数组。旧快照的像素在页表所有者结束之前保持不变，可用于重试。

默认预留 1–191 号槽位、48 MiB，必要时配置不重叠的槽位范围。单边不超过 4,096 像素、单页不超过 16 MiB；完整候选超预算或包含不合规的非 CPU 像素来源时，在更新页表前明确拒绝。实际原生上传、设备恢复和绘制准入仍由既有可移植场景负责；页表也为[可选图像环境光照](rsdk-native-composable-ibl.md)发布有界直通立方体面，实际立方体准入仍由渲染器负责。不支持的采样器、自定义着色器、反射目标、地形等特性不会因为页公开而自动获得支持。在同一游戏帧统一捕获世界和 HUD，并保留该帧与页表直到失败重试结束。

## 原生 Overlay 基础

从 @egret/native-ui-host 引入 createNativeUiHost，传入既有真实 Engine、拥有整段文字栅格、包内读取和图像解码的可移植宿主，以及应用宿主给出的逻辑屏幕布局。

    const ui = createNativeUiHost({engine, host, screen});
    const {game} = ui;
    const label = await game.createAtlasLabel({text:'开始 Start',
      fontFamily:'sans-serif',fontSize:20,fontWeight:600,color:0xffcc88});
    await label.ready;
    game.stage.addChild(label.display);
    const icon = await game.loadTexture('assets/icon.png');

原 UI 组件可使用 game.engine、scope、stage、frame、screen、onScreenChange、pointer、keyboard、semantics、createAtlasLabel 和 loadTexture。逻辑触点由 ui.input 显式派发；视口变化时先取消旧触点再重新布局。dispatchKey 在物理宿主确实提供键盘输入时接入既有核心键盘路径。仅触屏的宿主不宣称鼠标、悬停、实体键盘或操作系统无障碍能力已经提供。语义树使用真实引擎语义，并不代表平台辅助技术已完成投影或朗读。应用继续负责焦点、平台安全区、视口协商、全屏、启动与重开以及渲染循环。ui.capture 输出普通的共享透明 HUD 帧，不构成完整 World3D 宿主。

原生图像使用资源清单相对路径；复用可取消的分块读取和相应上限。图像默认占用 192–223 槽位，总量 24 MiB；租约共享来源身份，在最后一个租约释放后回收页。文字图集默认使用 224–255 槽，最多 16 个活跃图集页，剩余槽位用于原子紧缩；默认最多 512 个标签、16 MiB 标签像素及 24 MiB 图集像素。比图集页更宽的长行合用同一批页，页宽取其中最长的一行。一批标签放不下时，会依次尝试其中的一半，因此只拒绝确实放不下的标签。外层可移植场景仍执行原有总页量和总字节限制，不能将各局部限制简单相加当成额外预算。

需单独构建 Overlay 时可从 @egret/native-atlas-labels 直接引入 createNativeAtlasLabels。通过真实引擎 TextRasterCache 的显式行计划接入平台整段测量和绘制，支持字体样式／字重、填充、描边、逻辑边界和密度。准备后的标签合并进共享不可变图集，使用真实裁剪 Bitmap 和引擎纹理租约；替换就绪前保留旧标签与页。Scope 关闭或隐藏时回收相应标签，异步旧版本不会回挂，紧缩时先准备新页再切换。原生显式行适配器目前不接纳显式非 LTR 基础方向；完整段落、输入法和辅助技术另有验收契约。

## 验收边界

本地 Node 回归使用真实引擎资源生命周期、输入控制、语义树、Texture3D 和绘制捕获，并使用自制图像及确定性的整段文字栅格服务。64 个同时可见的多语言描边标签共享图集，覆盖更新、紧缩、隐藏、过期版本和释放。这些测试验证图集打包及引擎行为，不代替真实字体表现和原生 GPU 耗时。

另有一次私有只读 CPU 检查，在同一当前引擎 API 上执行原游戏场景及贴图构建，使用真实原素材。低／中／高档各得到三个稳定图集页（一个颜色、两个数据），字节量分别 1,179,648／4,718,592／4,718,592。这里只核对真实场景道具图集及原基础模型回退的 CPU 构建，并非完整 GLB、GPU、UI 和玩法验收。仓库不重新分发原游戏素材或源码。未使用手机，也未生成最终游戏 APK。

最终本地通过 24 项相关 Node 回归及新增源码工具包的 TypeScript 声明校验。三个可移植源码导出器均使用新模块入口生成了自制 UI 夹具。这是源码准备结果，不等同于签名包构建或真机验收。

可选[原生声明式视图](rsdk-native-declarative-views.md)复用以上基础，通过同一资源所有者绘制 Play 视图描述；实体设备与浏览器结果分别记录。
