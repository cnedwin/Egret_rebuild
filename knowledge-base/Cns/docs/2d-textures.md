# 2D 纹理怎么管

[English](../../en/docs/2d-textures.md) | 简体中文

一张图片占两份空间：内存里的像素，和图形设备上的纹理。设备上留哪些纹理由引擎决定，WebGL2 和 WebGPU 用同一套规则。本页说明图片什么时候占显存、怎么在画之前就准备好、怎么看诊断，以及有哪些可以调。准确规则见[共享渲染契约](shared-render-profile-contract.md#页纹理)。

## 图片什么时候占显存

| 时刻 | 发生什么 |
| --- | --- |
| 游戏加载或创建纹理 | 64 KiB 及以上的图片，在有空余时于两帧之间提前送到设备。更小的等到第一次被画 |
| 某一帧第一次画它 | 没有提前送完的部分随这一帧上传 |
| 之后的帧再画它 | 不上传 |
| 不再有内容画它 | 预算有空就留着；放不下时，最久没画的先删 |
| 租约结束 | 纹理按同样的规则删除；没有任何对象持有时，像素随之释放 |
| 页面切到后台 | 最近画过的留下，总共至少可留 32 MiB；其余删除 |

RGBA8 纹理每像素四字节，带 `mipmaps` 时再多三分之一：1024×1024 占 4 MiB，2048×2048 占 16 MiB，4096×4096 占 64 MiB，这也是单张图片的上限。[KTX2 图片](compressed-textures-2d.md)只占四分之一。

正在画的图片无论多少都不会被删。设备放不下时，先把最大的几张改成宽高各一半，仍不够才略过几张；游戏照常进行。

## 在画之前准备好

本页的 `game` 来自 `play`；用 `createBrowserGame` 创建的游戏，把 `game.browser` 写成 `game`。

```js
const board = await game.browser.loadTexture('board.png');
const pieces = await game.browser.loadTexture('pieces.png');
// 放在加载画面后面：两张都到设备上时完成。
const all = await game.browser.prepareTextures([board, pieces]);
```

`prepareTextures(textures, { mipmaps })` 接受纹理或租约。它在两帧之间分小段工作：每帧之后 4 毫秒；游戏已经低于约 45 帧每秒时 2 毫秒；没有画面在画时 12 毫秒。全部到了设备上，结果是 `true`；如果有一张要删掉正在用的内容才放得下，或游戏关闭了，结果是 `false`。要用缩小副本来画的图片，请传 `mipmaps: true`。准备好的图片在被画之前大约保留一分钟。还没轮到就被画的图片不会重复上传，那一帧只送缺的部分。[自定义着色器](custom-shaders-2d.md)按 `kind: 'data'` 读取的额外贴图是另一张纹理，这个调用不会准备它：由第一个读取它的帧上传。

没有调用它时，加载的图片也会提前送，但只用空余的空间，并且在系统要求释放内存之后的十秒内暂停。

**一次换整个场景。**一帧要新上传的图片超过 64 MiB 时，游戏让上一帧留在屏幕上，分几帧送完再画，最多等 250 毫秒。等待的那一帧，`game.browser.drawFrame()` 返回 `undefined`，帧循环会自己再试。先把场景的图片准备好，就不会等。自己创建的 Host 默认每帧立即画，要等待请调用 `host.holdLargeFrames(250)`。

## 只改图片的一部分

```js
const lease = await game.browser.createWritableTexture(256, 256); // 初始透明
minimap.texture = lease.value;
lease.value.write({ x: 32, y: 0, width: 16, height: 16 }, pixels); // 16 * 16 * 4 字节，未预乘 RGBA
```

小地图、画板这类经常变的内容，用一张可写纹理，不要每次新建纹理。下一帧只上传写过的矩形。靠得近的几次写入合成一次；分散超过八处时，把离得最近的合并，最多上传八个矩形。带缩小副本来画的纹理，以及正以一半大小保存的纹理，会整张重传。引擎保留像素，所以上下文丢失后画面仍然正确。只画一次就保留下来的层（例如静态层）不会跟随写入，请把这张纹理画在层外面。不用游戏封装时，`@egret/engine` 的 `createWritableTexture(width, height)` 给出同样的纹理，由创建者释放。

## 看诊断

`game.browser.host.getTextureStatus?.()` 里，每个字节只记在一处：

| 字段 | 说明 |
| --- | --- |
| `bytes.sources` | 这个游戏画过或准备过、而且仍被持有的图片在内存里的像素 |
| `bytes.drawn` | 上一帧画到的纹理 |
| `bytes.uploaded` | 上一帧不得不上传的量 |
| `bytes.waiting`、`waiting` | 排队等着提前送的图片 |
| `bytes.resident` | 设备上可以直接画的纹理，包括 `drawn` |
| `bytes.releasing` | 只等先前的帧完成就删除的纹理 |
| `bytes.targets`、`bytes.idle` | 正在用的离屏目标；留给下一帧用的缓冲和目标 |
| `budgetBytes`、`deviceLimitBytes` | 引擎现在允许纹理占多少；实测设备最多放得下多少 |
| `hits`、`misses`、`hitRate` | 要画的图片已经在设备上的次数和比例 |
| `evictions`、`returns` | 删掉的图片，以及其中 300 帧内又被画到的 |
| `allocationFailures`、`halved`、`missing` | 设备拒绝的次数；上一帧以一半大小画的和略过的图片 |

| 看到什么 | 怎么办 |
| --- | --- |
| 某一帧 `uploaded` 大于 0，同时卡了一下 | 提前准备这个场景的图片 |
| 每一帧 `uploaded` 都大于 0 | 有纹理每帧新建：改用可写纹理，或者留着它 |
| `returns` 一直增加 | 相邻几个界面的图片放不到一起：改小，或用 KTX2 |
| `halved` 或 `missing` 大于 0，或收到警告 `TEXTURE_MEMORY_SHORT` | 一帧用到的图片超过设备容量：减少、改小，或用 KTX2 |
| `bytes.sources` 远大于 `bytes.resident` | 有图片没人画却一直被持有：结束它们的租约 |

给了 `onWarning` 时，设备放不下会收到一次 `TEXTURE_MEMORY_SHORT`；隔了至少一分钟没再发生，才会再报。

这些是引擎申请的字节数。浏览器不提供驱动额外占用多少，也不提供还剩多少显存。

## 可以调什么

通常什么都不用调。预算按设备报告的内存从 64、128 或 256 MiB 起步，随场景用量增长，设备拒绝时收缩。

- `@egret/engine/web/game` 的 `reportMemoryPressure(level)` 给会收到低内存通知的外壳用，例如小游戏的内存警告。`'moderate'` 删除最近没画的纹理；`'critical'` 还清掉空闲的缓冲和目标，并在十秒内不提前上传。正在画的内容不动。
- 自己创建的 Host 可以用 `maxReadyPageBytes` 和 `maxFramePageBytes` 定死上限。给了就严格执行，自动预算随之关闭。

## 核对范围

公开测试让两个 Host 在替身设备上运行，设备会拒绝、会丢失上下文，并逐字节计数。`examples/large-pictures/verify-textures.mjs` 在 macOS 的无头 Edge 里、两种后端上核对了提前准备的图片（含一张 4096×4096）、局部写入、WebGL2 上下文丢失、192 MiB 的场景和大小变化的滤镜。没有用手机，也没有真的把设备内存用尽。

这次改动在哪些场景、游戏和平台上核对过，见[2D 升级验收](2d-upgrade-acceptance.md)。
