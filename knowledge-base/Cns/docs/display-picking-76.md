# 控制 2D 绘制顺序和透明区域的点击

[English](../../en/docs/display-picking-76.md) | 简体中文

7.6 的 `@egret/engine/display` 提供按需开启的排序和像素命中。假设舞台上的容器 `panel` 有一组深度为零的子节点，按钮 `button` 是其中一个已绑定常驻 RGBA 纹理的 `Bitmap`。下面的代码将按钮提到前景，只在源图 alpha 至少为 128 时响应点击。

```ts
import {
  setSortableChildren, setZIndex, getDrawOrder, getDrawOrderStatus,
  enablePixelHit, createPixelHitMask
} from '@egret/engine/display'

setSortableChildren(panel, true)
setZIndex(button, 1)
button.touchEnabled = true
const picking = enablePixelHit(button, { threshold: 128 })

const order = getDrawOrder(panel)
const stats = getDrawOrderStatus(panel)
```

## 让绘制和点击使用同一顺序

- 容器默认关闭排序。启用后，直属子节点按深度从小到大绘制。深度相同时，按当前逻辑索引从小到大绘制。命中查询从最前面往后找，改完深度就能查询，无需等下一帧。已经捕获的指针继续按原路径派发。
- `getZIndex(node)` 默认返回 0。`setZIndex` 接受有限数值，包括负数。写入 NaN 或无穷大会抛出 `DISPLAY_VALUE_INVALID`，旧值仍然有效。深度只作用于自己的父容器。改变逻辑索引只能调整同深度的先后。
- `getChildAt`、`getChildIndex`、布局和释放仍按逻辑顺序工作。调用 `setSortableChildren(panel, false)` 立即恢复逻辑绘制顺序，子节点的深度值保留。调整深度不触发[进出台通知](display-lifecycle-76.md)。没有给显示对象原型增加同名属性。
- 渲染、[离屏与缓存](display-textures-76.md)、子树预览和命中共用排序结果。改变相关深度会使旧的预览票据失效。连续写入后，首次需要顺序时才更新对应容器的索引，重复写入相同值不触发更新。
- `getDrawOrder` 返回由后到前的只读快照。每次调用都会复制列表，适合调试。`getDrawOrderStatus` 返回本轮开启期间实际执行的排序次数 `sorts` 和累计参与排序的节点数 `sortedChildren`。原本有序时跳过排序。单读计数不会触发排序。

## 选择命中来源

没有启用时沿用矩形和几何规则。显式 `hitArea` 始终优先，即使区域为空。舞台归属、可见性、`touchEnabled`、`touchChildren`、裁剪和全树预算照常生效。子节点比父节点先接受检测。若整组控件应使用父节点的一张本地命中图，请同时设置父节点的 `touchChildren = false`。

- 常驻 RGBA 图片直接读取一个源像素。阈值是 1 到 255 的整数，默认 1，等于阈值算命中。可写纹理更新后同帧生效。采样使用源图 alpha，不叠加父节点透明度、线性插值或滤镜光晕。
- 引擎先逆变换到局部坐标，再按裁边、图集旋转和 `sourceRect` 映射到源像素。左边和上边包含，右边和下边排除，坐标向下取整。裁掉的空白和透明处会继续找后方候选对象。
- 压缩页、按需重解码页和仅存于 GPU 的结果需要预制命中图。图集用整页的实际像素尺寸，可以在同页多个帧之间共享。离屏结果的 `display` 要等首次绘制成功后再绑定，尺寸为结果的像素宽高。普通容器按局部原点 (0, 0) 起算，每单位对应一位。
- 输入查询不调用解码器，不复制整页，也不回读 GPU。缓存只更换绘制路径，点击仍查原树。应用应在加载阶段准备好命中图，避免在输入回调内生成。

## 制作和更新命中图

一位表示一个像素是否达到固定阈值。从左上角逐行排列，低位在前，行尾不补齐。下面的 3 × 3 图只允许 (0, 1) 和 (2, 2) 两点命中。这里的 `icon` 是可交互的普通容器或同尺寸图页的位图。

```ts
const mask = createPixelHitMask({
  width: 3, height: 3, threshold: 128,
  bits: Uint8Array.of(0b00001000, 0b00000001)
})
const binding = enablePixelHit(icon, { mask })
```

`createPixelHitMask` 复制输入并返回不可变的 `PixelHitMask`。宽高为 1 到 4096 的整数，字节数必须恰为 `Math.ceil(width * height / 8)`。1024 × 1024 的图占 128 KiB，可读 `mask.byteLength`。未指定阈值时沿用图中的阈值，改变阈值需要相应的新图。

| 诊断 | 处理 |
| --- | --- |
| `HIT_TEST_THRESHOLD_INVALID` 或 `HIT_TEST_MASK_INVALID` | 检查阈值、图的尺寸与字节数，使用工厂创建的图，确保绑定阈值与图一致 |
| 绑定时报 `HIT_TEST_PIXEL_UNAVAILABLE` | 先准备好有效的数据源、可用的离屏结果和与之匹配的图。失败的替换保留原绑定 |
| 绑定后 `binding.state` 为 `unavailable` | 读取 `binding.reason`。`missing-source` 和 `invalid-lease` 表示内容缺失或租约失效，`mask-required` 表示需要图，`mask-size` 表示尺寸不匹配，`stale-mask` 表示源页或版本已变 |
| `disposed` | 节点已释放、绑定已替换或调用了 `binding.dispose()`。重复释放旧绑定不影响新绑定 |

同一图集换帧仍可使用原图。换页、修改可写页或更新离屏结果后，请重新绑定匹配的图。运行中不可用的候选会被跳过，准备期间请锁定不允许穿透的交互层。节点仍存活时，释放当前绑定恢复原有的命中规则。

## 核对命中图占用

从 `@egret/engine/display` 导入 `getPixelHitStats`，调用 `getPixelHitStats(engine.stage)` 获取只读的 `PixelHitStats` 快照。请在绑定前调用 `scope.use(node)`。未交给作用域的节点可能在未发出释放通知的情况下被回收，因此绑定时没有作用域的节点不计入统计。后来交给作用域的节点可通过重新绑定纳入。

- `active` 统计受管理的绑定，包括已离场和暂时不可用的节点。换绑、显式解除和节点终止都会立即扣除对应的旧绑定。
- `bytes` 在同一引擎内按掩码对象去重。内容一样但分别创建的两张图计两份，直接读取常驻 alpha 不占命中图字节。
- `invalidations` 累计点击或查询绑定状态时观察到的从可用到不可用的次数。连续失败只计一次，观察到恢复后才会再次计数。读取统计不探查来源，也不遍历场景。

在已构建的仓库中运行 `node --test tests/display/display-picking-76.test.mjs` 可复查顺序、图集坐标、透明穿透和输入捕获。
