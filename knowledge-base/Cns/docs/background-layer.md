# 在浏览器后台绘制可保留的图层

[English](../../en/docs/background-layer.md) | 简体中文

`@egret/engine/web/background` 适合绘制能在下一张图准备好之前继续显示旧画面的独立 Canvas 2D 图层。例如地图只在建筑移动或换季时更新。角色、输入、碰撞、时钟和存档继续在主线程运行。这一入口不改变引擎默认入口和游戏分辨率。

所选引擎导出此入口时，Wing 会将它打入 Studio 包。未提供该入口的旧引擎仍可用于其他工程。使用后台绘制前，请选择支持此入口的引擎。

## 先移动标记，再预绘黄昏

准备专用的 `<canvas id="terrain" width="800" height="450"></canvas>` 与 `<button id="dusk">黄昏</button>`。请让打包器为**页面与 Worker 两个模块**解析包名，并将 Worker 输出到配置的 URL。页面的 import map 无法替 Worker 解析裸包名。也可以把两处导入都换成指向同一已构建入口的相对 URL，并保留它的相对依赖。通过 HTTP 提供正确的模块 MIME 类型，允许策略加载 Worker。单文件构建可用 `--with background` 引入这两个导出，Worker 脚本仍由游戏提供。

```js
// terrain.mjs
export const terrain = {
  capture(_, world) {
    return { sky: world.sky, x: world.markerX };
  },
  create() {
    let previous;
    return {
      draw(g, state) {
        const { width: w, height: h } = g.canvas;
        const full = { x: 0, y: 0, w, h };
        const mark = x => ({ x, y: 0, w: 12, h: 12 });
        if (previous?.sky === state.sky && previous.x === state.x) return null;
        const dirty = previous?.sky === state.sky ? [mark(previous.x), mark(state.x)] : full;

        g.fillStyle = state.sky;
        if (Array.isArray(dirty)) g.fillRect(previous.x, 0, 12, 12);
        else g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff';
        g.fillRect(state.x, 0, 12, 12);
        previous = state;
        return dirty;
      }
    };
  }
};
```

```js
// terrain-worker.mjs
import { mountBackgroundPainter } from '@egret/engine/web/background';
import { terrain } from './terrain.mjs';

mountBackgroundPainter(terrain);
```

```js
// page.mjs
import { createBackgroundLayer } from '@egret/engine/web/background';
import { terrain } from './terrain.mjs';

const ctx = document.querySelector('#terrain').getContext('2d');
const layer = createBackgroundLayer(ctx, terrain, {
  workerURL: new URL('./terrain-worker.mjs', import.meta.url)
});
await layer.paint({ sky: '#407ab2', markerX: 2 });
await layer.paint({ sky: '#407ab2', markerX: 48 });
const dusk = { sky: '#884255', markerX: 48 };
void layer.prepare(dusk);

const button = document.querySelector('#dusk');
button.onclick = async () => {
  const shown = await layer.paint(dusk);
  if (shown) console.log(layer.status().last);
};

export function leave() {
  button.onclick = null;
  layer.dispose();
}
```

示例使用不透明的天空颜色和画布内的整数标记坐标。首次绘制覆盖整个图层。标记移动时替换新旧两个区域。预绘的黄昏在玩家确认前保持隐藏。正常使用时在内容变化后提交任务，不必在帧循环里等待。离场时调用 `leave()`。

## 绘制约定

- `capture(ctx, input)` 在页面中同步执行。返回小型且确定的 JSON 数据，覆盖所有影响像素的输入，包括变换、语言和相关资源版本。使用有限数值、字符串、布尔值、null、数组与普通数据对象。自行转换集合、映射、日期与函数。无效输入可能同步抛错。图层对比画布尺寸和序列化后的完整值，因此需保持字段顺序稳定。它会保留一份快照用于恢复，请勿传入敏感状态或随时变化的引用。
- `create(inWorker)` 加载绘制器所需的原始品质资源，可返回 Promise。两种环境共用绘制逻辑。资源应与快照的版本绑定，或在换资源时重建图层。`draw(g, record)` 同步执行，先在工作面上改完所有变化的像素，再返回多个变化矩形、单个矩形或表示无变化的 `null`。首帧和尺寸变化后必须画完整。范围要覆盖新旧位置、滤镜、阴影、描边和受影响的相邻格。没有把握时全绘。只扩大传输区域无法修复绘制器遗漏的像素。
- 矩形采用物理像素。图层向外取整、裁边并合并重叠区域。提示无效、输入超过 24 块、合并后超过 8 块或面积超过 65% 时传输整面。基线不一致也会整面拷贝。已同步且内容不变时不传像素。裁切范围内的覆盖拷贝也会替换透明像素。目标上下文应由这一图层独占，不保留额外的裁剪和路径。原游戏画布继续由引擎渲染器持有。
- `paint` 在画布提交后返回 true。被覆盖、取消或失败时返回 false。`ready()` 跟随后续请求，等到最新一项可见请求结束。截图前请检查返回值是否为 true。即使上次绘制成功，前台上下文丢失或画布尺寸不再匹配时也会返回 false。它不等待屏幕实际显示。场景替换交互热区前还需核对自己的版本。
- 同时执行一项任务，只保留最后一个待处理请求。Worker 在步骤间协作取消，无法打断耗时的同步绘制。可用 `prepare` 预绘一份未来画面。隐藏、忙碌、超预算或本地绘制时可能拒绝。正在进行的相同预测可以转为正式任务。已完成的预测命中时直接显示，未命中时丢弃并处理真实输入。预绘把计算前移，误判会浪费时间，仅对可预测的变化启用。
- `status()` 给出请求和提交编号、合并数、命中数、转正数、丢弃的缓存帧数、预留字节、传输像素、降级原因与 CPU 时间。请结合 `last.readyMs`、`lastWarm.elapsedMs`、误判和帧间隔判断收益。单看预绘命中的速度不能得出总开销或能耗结论。

## 预算、降级和回收

单面逻辑字节数为 `宽 × 高 × 4`。`budgetBytes` 默认 80 MiB。Worker 预留一张保留面、最多一份快照和 `adapter.extraSurfaces` 张 Worker 专用附加面。本地绘制预留一张暂存面。前台画布、游戏素材、解码缓存、浏览器拷贝和 GPU 分配需另计。在场景内为所有图层分配预算。此估算不限制进程实际占用。

Worker 启动失败、传输错误或超时会让当前实例切至本地绘制。缺少接口、未提供 Worker URL 或超出 Worker 预算也会使用本地路径。本地绘制可能阻塞页面。`deadlineMs` 默认 15000，分别约束 Worker 响应和本地初始化，无法抢占 JavaScript 或取消游戏自有加载器。原尺寸资源缺失或连一张工作面都放不下时，应让请求失败，避免用低清素材替代。前台上下文丢失时取消工作，同尺寸恢复时重新提交最近快照。工作画布丢失上下文后，下次使用前会重建画布与绘制器，首帧全绘。改变尺寸后请用新变换重新提交。

预测完成后保留 `warmTTL` 毫秒，默认 5000。切到后台会取消空闲预绘。内存紧张时或外部清空画布前调用 `trim()`，之后重新绘制。`dispose()` 释放图层、移除监听、关闭缓存位图并终止 Worker。被终止的 Worker 不保证执行绘制器的清理代码，外部资源的所有权仍由游戏管理。每个图层单独拥有一个 Worker，没有全局线程池。

设计参考白鹭案例库的[保留式县城地图](https://github.com/cnedwin/PortedGamesEgret/blob/50a4b025d04e9f0ad19aa23ce3593e26b109dd43/PeachCreek/src/map-worker.mjs)，无需案例游戏素材和状态模型。构建后运行 `node --test tests/web/background-layer.test.mjs` 做受控测试。在每个目标浏览器先按原始分辨率比较图像，再测性能。分别验证 Worker 失败、预测错误、快速变化、透明区域、缩放和恢复。原生宿主需要单独适配。
