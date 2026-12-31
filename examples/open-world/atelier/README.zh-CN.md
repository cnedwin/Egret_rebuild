# 角色工坊

[English](README.md) | 简体中文

从程序生成的身体、下颌与脖子连续的头部、衣装和持具组装一个可操作的成年角色。工坊复用 [World3D 公开接口](../../../knowledge-base/Cns/docs/world3d-assembly.md)。下文的相对导入均以本示例目录为起点。工坊模块随示例源码提供，没有新增 npm 入口。

## 运行离线播放器

准备好白鹭开发环境，在仓库根目录执行以下命令。将 `./node_modules/esbuild` 换成本地已有的 esbuild 包目录，并指定尚未存在的输出文件。

```sh
node tools/build.mjs
node examples/open-world/atelier/pack.mjs ./node_modules/esbuild ./atelier.html
```

在启用图形加速的浏览器中打开生成的 HTML。播放器优先使用 WebGPU，无法启动时回退到 WebGL2。可在地址末尾加 `?gl2` 指定 WebGL2。[index.html](index.html) 是页面模板。[pack.mjs](pack.mjs) 打包 [app.mjs](app.mjs)，把 [worker.mjs](worker.mjs) 编译为经典工作线程并嵌入单页。页面通过 Blob 地址启动它。若宿主限制工作线程，接入方可提供自己的工作线程工厂，或省略工厂，在调用线程上准备数据。

1. 选择原型，在**五官选配与微调**中锁定一个部位，输入种子后点**同系生成**。用**按住看改前**对比前后，也可**撤销**和**重做**。调整身材后用**保存配方**和**读取**核对外观。
2. 切换全身、半身和面部。拖动环视，滚轮缩放，暂停后单步看动作。在柔光和逆光下分别打开和关闭配饰，观察左右两个四分之三视角。
3. 尝试走路、奔跑、行礼、挥剑、挥锤和持枪。走路时穿脱织锦外袍。查看口型时可播放示例台词的嘴部动作，或导入口型轨道。

## 保存角色外观

```js
import { castIdentity, castKey, makeIdentity, readIdentity, writeIdentity } from './identity.mjs';

const key = castKey('柳岸', 42);
const original = castIdentity('柳岸', 42);
const edited = makeIdentity({
  ...original,
  face: { ...original.face, jaw: -0.18 },
  shape: { ...original.shape, height: 1.74 }
});
const save = new Map([[key, writeIdentity(edited, { pinRevision: true })]]);
const recipe = readIdentity(save.get(key));
```

种子和非负序号共同标识一名角色，生成顺序不影响结果。整数种子和文本种子分别处理。游戏侧的角色键独立于基准脸 `id`（0–3）。外观配方与装备、动作、剧情状态分开保存。`writeIdentity` 省略默认值，只改旧字段时仍写版本 1。新增五官参数或 `shape.lumbar` 非零，或显式指定 `pinRevision: true` 时，写入版本 2 和 `revision: "atelier-2"`。统一用 `readIdentity` 读取，也可导入版本 0 的纯面部配方。它校验版本、字段和范围，返回只读的内存配方。若字段仍兼容旧版，再次保存时需重新指定版本锁定。

| 部分 | 字段和范围 |
| --- | --- |
| 五官与轮廓 | `faceControls` 中所有参数均为 −1 到 1。零保留原型。 |
| 腰窝 | `shape.lumbar` 为 −1 到 1，零时省略 |
| 身高 | `shape.height` 为 1.48–2.08 米，不含头发、鞋和配饰 |
| 身体倍率 | `shoulders` 肩宽 0.82–1.22、`chest` 胸围 0.80–1.28、`waist` 腰围 0.76–1.30、`hips` 髋宽 0.82–1.22、`legs` 腿长 0.90–1.10、`build` 体量 0.80–1.25 |

## 保留指定的头身原型

具名角色先选整套成年原型。调用 `identity.mjs` 中的 `castFromStudy(seed, index, 3, { height: 1.84 })`，保留原型 3 的头型、肩宽、胸围、腰围与髋宽，只按种子和序号改变五官参数。需要手调的身体尺寸放在最后一个参数里。远近模型、换装和后台加载都使用同一份配方。如果只替换 `castIdentity` 随机结果的编号，就会留下原来的随机身材。

同一原型下需要不同身材时，使用 [profile.mjs](profile.mjs) 的 `choose(seed, index, 3, "male").recipe`，在该原型范围内变化比例。0–1 对应 `female`，2–3 对应 `male`。用 [features.mjs](features.mjs) 的 `withFeature(recipe, "jaw", 2)` 单独换下颌，序号 0 只还原当前部位。五个部位键为 `nose`、`lips`、`brows`、`ears`、`jaw`。

生成后调用 [history.mjs](history.mjs) 的 `retainParts(current, generated, new Set(["jaw"]))`，可连同隐藏参数一起保留原下颌。`createRecipeHistory(initial, present)` 只记录已生效的外观编辑，最多撤销 50 步。部位锁、机位、画质和衣装均不进入外观存档与编辑历史。

## 选择贴图尺寸

离线播放器地址末尾加 `?pot` 可选二次幂尺寸，指定 WebGL2 时用 `?gl2&pot`。示例加载器的三个开关可独立使用。

```js
const worker = () => new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
const loader = createActorLoader(W, { worker, powerOfTwo: true, prepareBody: true, prepareOutfit: true });
```

三项默认关闭，均不用于 `far` 替身。`powerOfTwo` 在像素生成前选定采样尺寸。`prepareBody` 让传入的工作线程生成身体网格。`prepareOutfit` 在准备头像时生成织锦图集，即使最终不穿外袍也会有这笔开销。同时打开身体与织锦预制并传入工作线程，还会在后台生成绑定姿势下的外袍网格，需要额外内存。省略工作线程时，织锦在调用线程生成。穿衣仍需调用 `outfit(true)`。表中为方图边长，单位为像素。

| 贴图 | play 默认 | play 可选 | hero 默认 | hero 可选 |
| --- | ---: | ---: | ---: | ---: |
| 厚度 / 面部阴影 | 48 / 72 | 64 / 64 | 128 / 192 | 128 / 256 |
| 金属度与粗糙度 / 织纹 | 192 | 128 | 512 | 512 |
| 丝线 / 发丝 | 288 / 192 | 256 / 256 | 768 / 512 | 512 / 512 |
| 闪点 / 眼睛 | 96 / 192 | 128 / 256 | 256 / 512 | 256 / 512 |
| 肤色 / 织锦外袍 | 384 / 768 | 512 / 512 | 1024 / 768 | 1024 / 1024 |
| 皮肤法线 | 无 | 无 | 1024 | 1024 |
| 衣料平铺图 | 128 | 128 | 256 | 256 |

上例需要支持模块工作线程的环境，每次请求新建线程。离线单页用内嵌脚本，有工作线程时主动启用身体预制，织锦按需生成。自定义回包有身体和织锦但缺少 `garment` 时，穿衣仍需在场景线程缝制。

自定义工作线程应调用 `preparePortrait(recipe, quality, { powerOfTwo, prepareBody, prepareOutfit })`，再用 `self.postMessage({ job, atelierRevision }, buffers(job))` 一次转移全部缓冲区。`atelierRevision` 从工作线程自己的 [identity.mjs](identity.mjs) 导入。启用 `strictWorker: true` 后，版本标记缺失、不匹配或缺少要求的身体数据或图集都会拒绝该回包。单人加载器默认兼容旧工作线程。原尺寸已支持多级纹理。请在目标设备上核对内存，尤其要留意较大的 hero 图集。

## 核对体型和动作

用 `studyIdentity(0)` 至 `studyIdentity(3)` 取得工坊的四套成年基准身材。通过 `makeIdentity({ id })` 创建时，身高取该角色的默认值，其他身体倍率均为 1。基准女性为 7.5–7.75 头身，男性为 7.75–8 头身。测量从颅顶到下巴，排除发髻和发饰。头骨、眼睛、耳朵、表情和发型共用等比变换，颈部下端接入衣领。头部比例缩放限于 0.95–1.09，身高滑块的极值可能超出基准头身范围。

1. 固定正面、四分之三、侧面和背面的机位，关闭织锦与配饰检查肩袖、腰身和手腕。穿回衣装，观察肩线、腰封和额饰有无跳动。
2. 播放行礼、奔跑和持枪，暂停后单步检查肘膝、裙片和握柄。衣袖和裤腿按整圈分配关节权重，前开衩两边的裙片独立跟随，避免错跟另一条腿。
3. 从仓库根目录执行 `node --test "tests/world3d/atelier-*.test.mjs"`。检查涵盖形体横截面、换装锚点、局部形变、握持、表情、口型、分级装入及释放。抽样通过后仍需检查极端组合、实际镜头和衣装接触。

## 放进游戏场景

每帧渲染前调用一次 `tick`，等待 `ready` 时也继续调用。两个参数都以秒为单位。创建后立即为 `ready` 注册错误处理，离场时调用 `dispose`。[studio.mjs](studio.mjs) 演示了按需导入与相机设置。

```js
import * as W from '@egret/engine/world3d';
import { createActorLoader } from './actor.mjs';
import { createSpeech, sampleLine } from './speech.mjs';

export function spawn(scene, recipe, worker) {
  const loader = createActorLoader(W, { worker });
  const speak = createSpeech(sampleLine);
  const ready = loader.load(recipe, 'hero');
  let attached;
  return {
    ready,
    tick(dt, seconds) {
      const a = loader.current;
      if (!a) return;
      if (a !== attached) {
        scene.addChild(a.object);
        attached = a;
        a.actions?.set('spear');
      }
      if (a.options) a.options.speech = speak(seconds);
      a.update(dt);
    },
    dispose() {
      loader.dispose();
      attached = undefined;
    }
  };
}
```

- [stream.mjs](stream.mjs) 首次装入时显示 64 根骨骼的 `far` 远景替身。替身有独立的简化头部和步态。后续装入精模时保留当前可见角色，由 [prepare.mjs](prepare.mjs) 生成头部网格、五组表情形变和图像数据。每次请求的工作线程移交缓冲区后结束。场景线程负责组装骨架和创建渲染资源。`hero` 与 `play` 均使用 160 根身体骨骼，`play` 减少曲面网格采样并降低头部贴图分辨率。
- `load` 生效返回真，被取消或替换返回假，当前请求失败则抛错。切换画质后需要给新对象恢复变换、动作和装备。预制身体约增加 2 MiB 移交量。请分别测量从请求到可见的总耗时和场景线程开销。

## 换装、握持和接地

精模上用 `await a.outfit(true)` 在原骨架上同时装入织锦和成衣，确认返回真后再继续。`a.ornaments(false)` 隐藏配饰并显示较简单的织锦，`await a.outfit(false)` 卸下两件。用 `a.head.style(0.35)` 调整风格化程度。

用 `a.actions.set(name)` 在 [app.mjs](app.mjs) 列出的 19 种姿态与动作间过渡，包括 `guard`、`crawl` 和 `climb`。位移和碰撞由游戏控制，步速可读 `a.actions.speed`。只有 `idle`、`walk`、`run` 采样地面。按角色局部 X/Z 返回局部高度偏移，单位为米，范围 ±0.18。空值按零处理。用 `a.actions.setGround(null)` 取消。

```js
a.actions.setGround((x, z, side) => side === 'L' ? 0.06 : -0.04);
a.actions.set('walk');
const mount = a.actions.hold(model, {
  position: [0, 1.12, 0.27],
  primary: { position: [-0.13, 0, 0], rotation: [-1.1, 0.23, -0.29] },
  secondary: { position: [0.13, 0, 0], rotation: [-1.02, -0.19, 0.25], radius: 0.02 }
});
```

传入没有父节点的模型。顶层 `position` 将挂点置于角色局部空间，两腕跟随挂点。省略它时由主手带动物件。握点相对于挂点，默认右手为主手。更新后读 `a.actions.handGap` 查看逆向运动学求解后的最大偏差。`a.actions.hold(null)` 会卸下模型，复用或销毁由调用方负责。

## 混合表情和口型

[口型模块](speech.mjs) 接受 `node tools/lip-sync.mjs line.json --face actor --out mouth.json` 输出的一条面部轨道。按包含轨道偏移的过场绝对秒数采样。更新前可设 `a.options.expression = { smile: 0.8, blink: 0 }` 和 `a.options.gaze = [1, -0.2]`。同一对象的 `speechWeight` 从 0 到 1 调节口型权重，默认 1。台词影响张口、圆唇，并保留部分笑意。设 `a.options.speech = null` 停止。2.4 秒样例无声，音频和时钟由游戏提供。

## 调度多个角色

```js
import { createActorRoster } from './roster.mjs';

const roster = createActorRoster(W, {
  worker, prepareBody: true, prepareOutfit: true,
  maxActive: 2, perFrame: 1, splitAssembly: true,
  async stage(key, next, cancelled) {
    if (next.quality !== 'far' && !cancelled()) return next.outfit(true);
  },
  commit(key, next, previous) {
    scene.addChild(next.object);
  }
});
roster.set(key, recipe, { quality: 'auto', distance: 12 });
roster.view(key, { distance: 3, focus: true, visible: true });
roster.update(dt);
```

等待期间也要每帧调用一次 `update(dt)`。[多人调度器](roster.mjs) 默认使用 `play` 并严格检查工作线程回包。选 `auto` 时，靠近至 16 米进入 `play`，4 米进入 `hero`。远离至 5 米退出 `hero`，20 米回到 `far`。游戏提供可见性和距离。调度依次优先可见、焦点和距离更近的角色。可见时焦点角色或 hero 通常每帧更新，play 每两帧、far 每四帧更新一次。

`maxActive` 限制并发请求数，`perFrame` 限制每帧组装、发布等操作次数，无法保证耗时。异步 `stage` 中准备装备，等待后检查是否已取消。在同步 `commit` 中读取游戏当前状态并恢复到新角色，之后旧角色才释放。失败时查看 `roster.error(key)`，修复后用 `roster.retry(key)` 重试。离场调用 `roster.remove(key)` 或 `roster.dispose()`。

想减少角色首次出现时的停顿，可打开 `splitAssembly`。默认关闭，开启后装配骨架、脸、头发、装饰、基础服装和动作会分次占用每帧名额，详细角色的 `stage` 另占一次。只有确认所有步骤成功才切换，旧角色在此期间仍可见。取消会释放半成品。操作次数上限无法限制单次上传或驱动编译耗时。分步会增加准备帧数，应在走近或进入对白前申请。

单人 `createActorLoader` 也可开启 `splitAssembly: true`。开启后每帧调用一次 `loader.advance()`，同时让当前角色正常更新。返回 true 表示刚刚放行一个等待中的步骤，空闲时返回 false，不攒次数。自定义 `createActorStream` 用 `assemble: (job, schedule) => assembleActor(W, job, { schedule })` 传递调度。不要在开始帧循环前等待 `load` 完成。多人调度器由 `roster.update(dt)` 推进，无需另调 `advance`。

首次进入近景前，可创建独立的准备场景，匹配实际灯光、阴影和材质。在 `stage` 中按后端支持情况等待 `renderer.preparePipelines(scene, camera)`，完成后移出角色再交给游戏。每次等待后检查取消状态。预编译仍可能遗漏首次绘制和上传成本。自定义工作线程应自设超时，超时后移除对应角色键以取消请求。

需要分摊首次贴图上传时，可从 `roster.mjs` 导入 `prepareActorTextures`，在多人调度器的 `stage(key, next, cancelled, grant)` 中返回 `prepareActorTextures(W, renderer, next, cancelled, grant)`。必须打开 `splitAssembly`。每次放行最多准备三张工坊贴图，第六个参数可改批量。每张图都需要用同一个渲染器向私有的 8 × 8 目标额外绘制一次，还可能生成多级纹理。它不替代真实场景的几何、灯光和材质准备。暂存材质与目标由助手释放，原贴图由角色持有。

桌面播放器的 `--fixed-step` 为保证时间步可复现，会等候异步管线。测试时同时保留固定步和正常时钟的结果，分别记录角色申请到可见的等待与帧间隔。

衣摆由骨骼驱动，头发带有跟随摆动。需逐套检查各动作中的接触和穿插。对称口型只能近似表现下唇内卷和左右不对称的嘴角拉伸。请在目标设备上分开测量包体、首个精模画面、替换开销和常驻内存。

## 按需启用新角色、换装和移动

`castIdentity(seed, index, { faceVersion: 2 })` 或 `castFromStudy(seed, index, id, shape, { faceVersion: 2 })` 按原型从六组搭配中选择鼻、唇、眉、耳和下颚，再小幅调整五官和颧骨。身体和已有角色沿用原配方。默认仍为版本 1。用 `?faces=2` 试抽新角色。把展开的数值配方存入档案，读档时直接恢复，不再重新抽取。角色制作时用 `materialUse` 标出皮肤、发丝、眼睛和丝料等材质用途，换色时保留此字段。旧作业缺少标记时仍按旧规则识别。

```js
import { createPortraitPool } from './stream.mjs';
import { createActorRoster, prepareActorTextures } from './roster.mjs';

const pool = createPortraitPool({ worker, maxWorkers: 1, maxQueued: 32, cacheBytes: 64 * 1024 * 1024 });
const roster = createActorRoster(W, {
  worker: pool.worker, prepareBody: true, prepareOutfit: true, splitAssembly: true,
  async stage(key, next, cancelled, grant) {
    if (next.quality === 'far') return true;
    if (!(await next.outfit(true)) || cancelled()) return false;
    if (!(await prepareActorTextures(W, renderer, next, cancelled, grant, 3, 'visible'))) return false;
    if (cancelled()) return false;
    if (!renderer.preparePipelines) return true;
    const preview = makePreviewScene(key);
    preview.addChild(next.object);
    try {
      await renderer.preparePipelines(preview, camera);
      return !cancelled();
    } finally {
      next.object.removeFromParent();
      W.disposeSubtree3D(preview);
    }
  },
  commit(key, next) { scene.addChild(next.object); }
});
```

`worker` 每次创建一个使用同版本 `worker.mjs` 的新线程。工坊用 `?pool` 试用。线程池默认只保留一个线程，缓存默认关闭。缓存记录准备好的 CPU 数据，命中时复制独立缓冲。容量只统计缓存的缓冲字节，另计临时副本、对象和显存。用 `pool.stats` 检查命中、淘汰及字节数。每帧调用 `roster.update(dt)`，退出时先 `roster.dispose()` 再 `pool.dispose()`。

由游戏提供 `makePreviewScene(key)`，每次返回一个独立临时场景，含实际灯光、阴影和所需的环境，避免持有共享资源。贴图分批提交后仍要等待完整角色材质的管线准备。可在 Loading 或仍显示上一版角色时执行。分开记录准备时长和首次显示后的帧间隔。

先选衣再预热。默认只准备当前可见衣层。提前准备指定衣层可选 `'atelierRobe'` 或 `'overcoat'`，需要两套时用 `'both'`。先装好所需衣层。按顺序等待每次放行。准备中途取消或目标贴图改变时舍弃这次结果。

`locomotion.mjs` 的 `createActorLocomotion(W, actor, { sample, toe: true })` 适用于直立、等比缩放的精模。先把根节点放到足底参考高度。每帧调用一次 `driver.update(dt, { speed, grounded, verticalSpeed })`，由它更新角色。传入相对支撑面沿角色前方的实际速度，单位为米每秒。用 `sample(x, z, side)` 返回世界高度和可选向上法线 `{ height, normal }`，无命中返回 `null`。左右脚独立采样，`toe` 追加前掌，空中不查询。局部高度校正限 18 厘米，坡面法线与竖直夹角不超过 60 度。碰撞、倒退和侧移由游戏另行处理。停用时先 `driver.restore()` 再交回原动作。可用 [400 步对照](locomotion-study.mjs) 检查台差、斜坡和落地前按跳。

本示例和文档由项目在 AI 辅助下编写，采用 Apache-2.0 许可。
