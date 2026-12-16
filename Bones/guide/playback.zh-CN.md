# 挂载角色

[English](playback.md) · [独立播放](../README.zh-CN.md)

安装引擎和播放器。每组骨架和图集编译一次。用 Map 把允许的图页名映射到图片地址。每次调用挂载函数都会异步返回一个角色，分别计时。

```js
import * as egret from '@egret/engine';
import { prepareBones } from '@egret/bones/egret';

export function createCast(skeleton, atlasText, pageUrls) {
  const mount = prepareBones(skeleton, atlasText);
  return (engine, parent, clip) => mount({
    egret, engine, parent,
    pageUrl(name) {
      const url = pageUrls.get(name);
      if (!url) throw new Error('Unknown page: ' + name);
      return url;
    },
    initialize(player) { player.play(clip); }
  });
}
```

1. 从 `createBonesRig(skeleton, atlasText).animations` 或导出工程读取动作名。调用 `const actor = await createCast(skeleton, atlasText, pageUrls)(engine, engine.stage, clip)`。若只挂载一个角色，使用 `mountBones({ ...host, skeleton, atlasText })` 即可。
2. 设置 `actor.node` 在舞台上的位置。骨架坐标 Y 轴向上，适配器生成网格时会翻转 Y。图页尺寸必须与图集声明一致。浏览器需支持请求、图片解码和可读取的画布。
3. 游戏循环绘制前调用一次 `actor.update(dtSeconds)`，时间单位为秒。逐一处理返回的事件，包括慢帧跨过的标记。单次播放用 `actor.play(clip, { loop: false, restart: true })`，通过 `actor.complete` 判断结束。暂停时可用 `update(0)` 刷新状态。
4. 加载失败时，挂载函数释放已取得的纹理引用。修正图页映射或尺寸后重试。退出场景时在释放引擎之前调用 `actor.dispose()`。若场景在加载期间已关闭，仍要释放随后返回的角色。

自定义渲染时保持 `player.pose().draws` 的顺序。每项包含页号、位置、UV、三角形索引、颜色和混合模式。独立采样示例未附 PNG，显示纸鸢可自行提供名为 `paper.png` 的 16 × 16 图页。
