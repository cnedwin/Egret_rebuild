# 保存 2D 合图与复用静态面板

[English](../../en/docs/display-textures-76.md) | 简体中文

在 7.6 中，换装预览可以保存某一刻的外观。商店面板可以随原树更新。两种做法都通过 `@egret/engine/display` 启用，使用同一引擎的作用域和浏览器 WebGL2 或 WebGPU 宿主。旧宿主调用显式合图会收到 `RENDER_TARGET_UNSUPPORTED`，缓存控制器报告 `unsupported` 并继续直绘。

Android、iOS、鸿蒙和桌面端的 RSDK 打包器会为 `@egret/engine/display` 选择与宿主无关的引擎实现。`observeDisplay`、`setZIndex` 和 `enablePixelHit` 仍从同一入口导入。当前原生播放器没有合图所需的渲染目标，`createRenderTexture2D` 会在读回像素前报错，`cacheAsBitmap` 则保持直绘。移动端的严格打包检查仍会拒绝导入浏览器宿主。

构建浏览器单文件时，给 `node tools/pack-single-file.mjs` 加上 `--with display`。沿用 `studio` 预设的项目可以使用 `--with studio,display`。从同一份 `egret2d.mjs` 或 `egret3d.mjs` 导入这些函数，经典脚本使用 `Egret` 全局对象。默认包和单独的 `studio` 预设保持原有入口。

## 保存一张合图

假设 `game` 来自 `createBrowserGame`，角色 `actor` 已交给该游戏的作用域管理。

```ts
import { createRenderTexture2D, getDisplayTextureStats } from '@egret/engine/display'

const preview = createRenderTexture2D(game.engine, game.scope)
await preview.draw(actor, {
  rect: { x: -64, y: -96, width: 128, height: 160 },
  scale: 2
})
preview.display.scaleX = preview.display.scaleY = 0.5
game.stage.addChildAt(preview.display, 0)

const counters = getDisplayTextureStats(game.engine)
const rgba = await preview.readPixels()
```

预览窗口关闭时调用 `preview.dispose()`。如果还要展示合图，读取像素后保留目标。

- 指定矩形时也要传入有效的根节点。根节点缺失会报 `FRAME_STAGE_INVALID`，并保留上一次成功的快照版本。
- 借给 WebGPU 宿主的设备要等引擎成功关闭后再复用。关闭时会等待读回操作清理映射并解除纹理占用。清理失败时无法确认设备可安全归还。
- `rect` 以根节点的局部坐标为准。负原点有效，右边和下边不包含在内。根在父级中的位移、缩放和锚点不参与。根自身的透明度、裁剪、可见性和子节点变换参与。可以捕获在场或离场的同引擎节点。无需换父、推进游戏时钟或另建舞台。
- 普通内容省略矩形时使用本地内容范围。带分组效果、滤镜或外扩时请给足矩形空间。局部遮罩也要放在同一棵被捕获的子树内。等文字和局部着色器准备好再画。依赖屏幕或时间的着色器无法保存为这类快照。合图显示节点需保留默认材质。显式指定或从祖先继承共享材质、设置非默认混合模式或直接绑定自定义着色器，都会收到 `RENDER_TARGET_SHADER_UNSUPPORTED`。
- 宽高乘 `scale` 后向上取整，单边最多 2048 像素。屏幕像素比不会重复乘入。示例生成 256 × 320 像素，按一半尺寸展示。`display` 是借用的显示对象，可以变换、排序、参与另一张合图。普通展示没有 CPU 图像往返。需要可穿透的按钮时，参看[像素命中](display-picking-76.md)，更新后须重新绑定对应掩码。
- 同一目标只允许一次未结束的更新。可以传入 `signal` 取消。读写自身、另一次写入中使用未完成的输入、跨引擎引用、缺图、临时降采样和预算不足都会拒绝。成功后 `revision` 增加，失败时仍可用的上一张图保留。成功的快照独立于输入租约。保留输入直到所需更新完成。
- `readPixels()` 按从上到下、从左到右返回独立的直通 alpha、sRGB RGBA8 字节。透明黑为四个零。显式导出共用宿主的读回预算。读回中关闭目标会让请求失败。调用方持有的已导出字节不受影响。
- 空目标为 `empty`，写入时为 `updating`，成功后为 `ready`。设备丢失后是 `stale`，场景会跳过旧图。设备恢复后，用选定来源重新调用 `draw`。旧引用和旧捕获不能重放。`display.dispose()`、目标的 `dispose()` 或所属作用域关闭都会释放目标，此时状态为 `disposed`。

## 缓存可以重画的局部内容

```ts
import { cacheAsBitmap } from '@egret/engine/display'

const cache = cacheAsBitmap(game.engine, game.scope, shopPanel, { stableFrames: 3 })
```

让面板正常绘制几帧，再检查 `cache.hits`、`cache.rebuilds` 和 `cache.reason`。需要主动重建时调用 `cache.refresh()`。关闭面板时调用 `cache.dispose()`。

`stableFrames` 必须是正的安全整数。若 `cacheAsBitmap()` 抛出 `RENDER_TARGET_BOUNDS`，请检查该值，或省略它以使用默认值 3。

单独调用 `captureSharedFrame` 保留原树的绘制命令，不安排缓存更新。原树负责布局、命中、事件和资源所有权。连续三个稳定的绘制帧后才尝试建图，等待期间以及本帧有变化时直绘。`refresh()` 丢弃旧结果，在下一次符合条件的绘制时尝试更新。停止缓存不会释放原树。只有真正绘制的帧参与计数，按需绘制模式不会为了凑足三帧主动唤醒。

缓存适合普通矩形、位图与已提交文字。整设备像素的平移可以复用。子节点变换、换图、文字提交、顺序和结构变化会让结果失效。可写图按照实际引用的源矩形检查更新。缓存命中仍要验证租约和逻辑预算。将持续变化的计数器放到面板以外。

例如图标每帧移动时，面板会直接绘制。先观察 `cache.rebuilds` 是否反复增长。图标停止后，让面板稳定绘制到设定帧数，等合图完成，再看后续绘制是否增加 `cache.hits`。不要每帧调用 `cache.refresh()`。

| 最近一次判断 | 含义 |
| --- | --- |
| `hit`、`ready` | 已使用合图，或新图已就绪 |
| `changed`、`updating` | 依赖发生变化，或正在等待新结果 |
| `transform`、`subpixel` | 缩放、旋转、非整数定位、透明度或祖先效果可能改变混合结果 |
| `budget` | 当前帧内容密集、子树超过 4095 个绘制单元，或计入缓存绘制和隔离命令后整帧将超过宿主命令上限时，使用直绘，不增加命中数 |
| `dependency`、`nested` | 裁剪、遮罩、复杂路径、网格、自定义着色器、其他合图等情况保留直绘。内层已选择缓存时，外层让出 |
| `pressure`、`session`、宿主错误码 | 回收、设备变化或分配失败。可用时从当前树重建 |

## 诊断和边界

`getDisplayTextureStats(engine)` 返回冻结的统计快照。显式成功更新、写入失败、正在提交和导出请求分别见 `updates`、`failures`、`pendingWrites`、`readbacks`。缓存使用次数、成功重建和直绘次数见 `cacheHits`、`cacheRebuilds`、`cacheBypasses`。`residentBytes` 和 `peakResidentBytes` 是共享保留图层账本的当前字节和采样峰值。它们不代表整个进程或驱动的物理显存。

保留图层合计上限为 32 MiB，受更严的设备限制约束。两张 1024² RGBA8 存储合计 8 MiB。同尺寸连续更新复用后台存储。为显式请求让出空间时，先回收自动缓存和闲置的后台存储，仍在使用的旧代等在途绘制完成后释放。效果中间图与读回另按原宿主预算计费。

只有双方具备能力时，含目标采样的帧才携带 `targetProfile` 为 `egret.target2d/1` 的扩展。禁止复制、序列化或伪造其中的引用。普通共享帧继续采用原有合同。原生和小游戏宿主需要分别验证支持范围。

可复跑 `tools/verify-display76.mjs` 中的画面、压力、设备恢复和长稳用例。浏览器直接使用导入映射时，参考 `examples/large-pictures/textures.html` 的公开入口及配套内部映射。另见[显示树生命周期](display-lifecycle-76.md)。
