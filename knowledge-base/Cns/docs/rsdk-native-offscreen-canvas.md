# 原生离屏绘制与游戏音频传输

[English](../../en/docs/rsdk-native-offscreen-canvas.md)

部分原版浏览器游戏通过 Canvas2D 程序绘制地图、角色图集和界面美术。原生 GPU 呈现不等于每张纹理都必须由 GPU 生成。Android 提供可选的 `host.canvas2d` v1 资源准备服务：嵌入式脚本记录有界绘图命令，Android 软件位图栅格器生成不可变的 straight sRGB RGBA 图块，再由既有原生资源所有者发布成 GLES3 纹理。此服务不创建 WebView、DOM、第二呈现表面或 GPU 上下文。尽量预生成静态原版美术；仅在创作状态变化时重绘动态区域。

## 宿主契约

在工程清单中要求 `host.canvas2d`。运行的 Android AAR 必须报告精确版本及真实栅格操作。其他平台在具有独立实现之前拒绝此能力。

```js
const canvas = host.raster.canvas;
const id = canvas.create(64, 64);
try {
  canvas.append(id, [
    ['set', 'fillStyle', '#004488'],
    ['fillRect', 0, 0, 64, 64],
    ['createLinearGradient', 1, 0, 0, 64, 0],
    ['addColorStop', 1, 0, '#ff0000'],
    ['addColorStop', 1, 1, '#0000ff'],
    ['set', 'fillStyle', {gradient: 1}],
    ['fillRect', 0, 0, 64, 32]
  ]);
  const pixels = canvas.readTile(id, 0, 0, 64, 64);
  // 通过既有 ImageData2D／纹理资源所有者绑定像素。
} finally {
  canvas.release(id);
}
```

命令数组跨批次保留绘制状态和顺序。支持原作所需的保存／恢复、仿射变换、路径、圆弧／椭圆、三次和二次曲线、圆角矩形、填充／描边、矩形、文字、虚线、线性／同心径向渐变及已声明包内图片或自有离屏表面。首版覆盖 source-over、destination-in、lighter 及明确准入的模糊滤镜。未知操作、样式、畸形数据及未声明资源明确拒绝，不静默省略像素。这不是通用浏览器 Canvas API。追加失败会退役该表面；游戏须新建并完成下一表面，才可替换既有可见纹理。

单表面每边最多 4096 像素，总像素最多 8 Mi；原生所有者限制累计位图占用，脚本关闭时退役。单图块最多 1 Mi 像素；脚本适配器每批最多 4096 项命令、120,000 个 JSON 代码单元。这是资源准备路径，不是逐帧高频像素上传接口。

## 独立游戏音频暂停

可选 Android `audio.gamePause` 配置使核心混音器的游戏暂停理由与应用前后台生命周期相互独立。暂停的游戏不会因 Activity 回到前台而发声，在后台恢复游戏也不会导致声响。既有原生声部保留传输位置，不通过销毁并重播循环模拟暂停。旧宿主仍明确拒绝；使用原有的 `mixer.suspend('game')`／`mixer.resume('game')`。未引入动态播放速率或任意 PCM 上传；精确准备的源音效变体可使用各自准入的采样率。

## 验收边界

源码与宿主回归覆盖版本协商、有界有序批次、图块尺寸、已退役句柄以及相互独立的多理由游戏／宿主音频传输。Android 实际位图像素和播放传输须独立于 JavaScript 测试验证；完整游戏的画面忠实度与实际听感仍属于游戏级验收。

大型创作地图可显式设置 `createNativeUiHost({maxSemanticNodes:1024,...})`；默认仍为 256，并保留核心 1024 上限。此设置不等于已验收原生操作系统的无障碍能力。

限定范围的[实体 Android ART 栅格记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-offscreen-canvas-fold7-20261201.json)记录 Fold7 的实际变换和遮罩像素、渐变、图像、模糊与退役结果。不将该结果代替已安装游戏的 GPU 呈现或实际听感。

在同一 Fold7 安装采用裁剪 V8 15.8.62.52 和 GLES3 的独立签名 QA APK，并读回 APK 摘要。原生脚本验证程序化红蓝像素与绿黄渐变、待加载及播放中 PCM 暂停恢复，以及第 130 帧声部停止退役。正常切后台再返回，创建第 2 个上下文、重新发布单张驻留页，整张截图完全一致，且已实际查看画面。未代替实际听感、原版游戏玩法和 GPU 呈现计时验收。
