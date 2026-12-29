# 检查触控目标和镜头空间

[English](README.md) | 简体中文

构建后运行 `pnpm example:browser`，在命令输出的本地地址下打开 `/examples/screen-check/index.html?inspect=1`。追加 `&fixed=1` 再点 Pause。调试画布允许操作穿过，下一次回执会显示弹窗按钮。追加 `&minimum=48` 可试用其他项目目标，默认值为 44 CSS 像素。

金线表示安全区。项目预留空间后，蓝色虚线标出缩小的镜头范围。绿框表示本地检查通过，红框提示复核。窄标签向下取整。在 `globalThis.__egretAgent.snapshot` 中可读原始精度。每个目标保留上报边界、可选的裁切前边界 `authored`、可见矩形、裁切标记、安全区与尺寸标记、重叠对象 ID，以及已有的 `blockedBy` 输入遮挡或 `coveredBy` 绘制遮挡证据。ID 仅在单次回执内有效。包围盒重叠本身不能证明触控被拦截。

## 在开发构建中使用

在创建 World3D 叠加层之前安装 [showHitMap](hit-map.mjs)。传入底层场景画布和从各安全边缘往内计算的 HUD 厚度，单位为 CSS 像素。此例只在竖屏为顶部旗栏和底部仪表预留空间。

```js
import { showHitMap } from './hit-map.mjs';

const map = showHitMap({
  minimum: 44,
  scene: sceneCanvas,
  reserve: ({ safe }) => safe.height > safe.width ? { top: 172, bottom: 227 } : {}
});
// 下一次回执后检查 map.snapshot.frame 和 map.lastScenePress。
// 场景关闭或初始化失败时调用 map.dispose()。
```

实际项目请从当前 HUD 布局计算边距。411 × 757 的安全区扣除示例边距后剩下 411 × 358。空间耗尽时 `frame` 返回 `null`。用同一 CSS 坐标系对照主体投影与可用区域，游戏自行决定是否移动镜头或调整控件。先点空白再点按钮，对照最近一次场景按下记录和按钮响应检查分流。直接按下和透传给场景的事件都会记录。

同一页面只安装一个回执接收器。如果验收工具已经占用 `__egretAgent`，可把已有回执传给 `measureHitMap(controls, screen, { minimum, viewport, reserve })`。示例用可见区域的原始宽高检查尺寸，含部分露出的列表项。原有 `egret verify --screens` 规则保持不变。运行 `node --test tests/web/screen-hit-map.test.mjs` 检查示例。
