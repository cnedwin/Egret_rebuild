# 挂载角色

[English](playback.md) · [独立播放](../README.zh-CN.md)

新项目可执行 `npm install @egret/engine@7.4.0 @egret/bones@7.1.2`。适配器支持白鹭引擎 7.2.6 及后续 7.x 版本。每组骨架和图集编译一次。用 Map 把允许的图页名映射到图片地址。每次调用挂载函数都会异步返回一个角色，分别计时。

使用 GitHub 镜像时，先[配置包的作用域](../README.zh-CN.md)，再运行 `npm install @egret/engine@7.4.0 @cnedwin/egret-bones@7.1.2`。从 `@cnedwin/egret-bones/egret` 导入适配器，引擎仍从 `@egret/engine` 导入。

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

## 按待机姿态缩放角色

攻击特效的范围可能远大于角色身体。为了让角色在切换动作时保持大小和位置稳定，在 `const actor = await mount(host)` 之后调用一次 `fitIdle(mount, actor, width, height)`。这里的 `mount` 是同一个 `prepareBones` 返回的挂载函数。示例把未旋转的角色居中放入父容器中起点为 (0, 0)、宽高均为正数的矩形。

```js
function fitIdle(mount, actor, width, height) {
  const box = mount.idleBounds();
  if (!box) return;
  const scale = Math.min(width / box.width, height / box.height);
  actor.node.scaleX = actor.node.scaleY = scale;
  actor.node.x = width / 2 - (box.x + box.width / 2) * scale;
  actor.node.y = height / 2 + (box.y + box.height / 2) * scale;
}
```

首次调用 `mount.idleBounds()` 时，挂载函数按骨架中的动作顺序，选取第一个名称以 `idle`、`stand`、`wait` 或 `rest` 开头的动作，忽略大小写。它根据初始皮肤在第 0 秒的绘制顶点计算边界。返回的 `{ x, y, width, height }` 已冻结，`(x, y)` 是骨架坐标系中的左下角，Y 轴向上。适配器将 Y 轴翻转到舞台坐标系，因此最后一行使用加号。

没有匹配动作（如纸鸢示例），或该姿态无法形成宽高均为正数的有限矩形时，返回 `null`。示例此时保留节点原有的大小和位置，也可以改用导出文件中的骨架尺寸。每个挂载函数独立缓存结果，包括 `null`。播放进度、换肤和角色的附件覆盖不会改变缓存。加载纹理前即可查询。现有的 `prepareBones(skeleton, atlasText)(host)` 和 `mountBones(options)` 调用无需修改。

## 在自定义渲染器中复用相同姿势

每个编译后的骨架和几何构建函数共用一个缓存。构建函数只依赖传入的姿势。示例中的纸鸢只有一个未染色的皮片。每个角色分别管理纹理、节点变换和事件。

```js
import { createBonesPlayer, createBonesPoseCache, createBonesRig } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';
import { createSharedGeometry2D } from '@egret/engine';

const rig = createBonesRig(skeleton, atlasText);
const cache = createBonesPoseCache(rig, pose => {
  const draw = pose.draws[0];
  const positions = draw.positions.slice();
  for (let i = 1; i < positions.length; i += 2) positions[i] *= -1;
  return createSharedGeometry2D({
    positions, uvs: draw.uvs, indices: draw.triangles,
    lightColors: new Float32Array(draw.vertexCount * 4).fill(1),
    darkColors: new Float32Array(draw.vertexCount * 3)
  });
}, { capacity: 8 });

const players = [createBonesPlayer(rig), createBonesPlayer(rig)];
for (const player of players) {
  player.play('rise');
  const events = player.update(0.5);
  const mesh = cache.sample(player);
  console.log(events, mesh.vertexCount);
}
console.log(cache.stats().hits);
for (const player of players) player.dispose();
cache.clear();
```

两只纸鸢都会触发顶点事件 `crest`，第二只复用第一只的网格。即使命中缓存，也要推进每个角色的时钟。请返回冻结且不可变的几何数据。默认最多缓存 32 项，容量可设为 1 到 32 的整数，每项逻辑数据最多 128 KiB。混合过渡、手动切换附件、表情、叠加层和约束都会跳过复用。`clear()` 清空历史记录和计数器。

## 请求单骨绑定

自定义蒙皮渲染器可向同一个骨架请求绑定。按原有绘制顺序逐项检查绑定是否可用。

```js
const pose = rig.renderPose({ animation: 'rise', time: 0.5 }, { regionBindings: true });
const draw = pose.draws[0];
if (draw.binding) {
  const { influences, uvs, triangles } = draw.binding.buffers();
  console.log(influences.length, uvs.length, triangles.length);
} else {
  console.log(draw.positions);
}
```

以绑定对象为标识复用静态缓冲区。`buffers()` 每次返回独立副本，每个顶点含四组影响数据，每组依次为局部 X、局部 Y、权重、骨骼索引。单骨皮片只有一组权重为 1。另行提供当前帧的 `pose.bones` 矩阵。缺少绑定时使用 CPU 数组，例如骨架超过 60 根骨骼时。读取已绑定皮片的 `positions` 会按需计算 CPU 顶点。这个选项不改变挂载适配器的行为。
