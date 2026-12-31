# 游戏工具包：动作、存档、随机数、音效提示、资源包和触屏控件

[English](../../en/docs/game-kit.md) | 简体中文

大多数游戏在规则之外都需要同样几样小东西：按动作而不是按键读取输入、新版本也能读的存档、可以复现的随机数、听起来不机械的音效，以及触屏上的控件。`@egret/engine/kit` 提供不需要页面的部分，`@egret/engine/web/kit` 从页面为它们提供输入。

**验证了什么、没验证什么。** 两部分都在 Node 中验证，浏览器部分用替身事件目标、手柄和存储。在无头 Chromium 中：通过自动化协议按下的按键驱动了一个按钮和长度为 1 的斜向向量，页面没有滚动；用 `encodeWav` 合成的一声点击由 Web Audio 解码，经音效提示和限幅器在离线输出中播放，峰值 0.26；资源包按字节范围读回；存档写入了页面存储。另一次运行中，8 MB 的存档写入 IndexedDB，重新打开后读回；读过一次的资源包条目在网络被拒绝时从 Cache API 再次读出。没有在手机、Safari 和实体手柄上运行。

## 按动作读取输入

```js
import { createInputActions } from '@egret/engine/kit';
import { bindBrowserInputActions, createTouchButton, createTouchStick } from '@egret/engine/web/kit';

const input = createInputActions({
  jump: { bindings: ['Key:Space', 'Pad:a', 'Touch:jump'] },
  fire: { bindings: ['Mouse:0', 'Pad:rightTrigger'] },
  move: { kind: 'vector', up: ['Key:KeyW'], down: ['Key:KeyS'], left: ['Key:KeyA'], right: ['Key:KeyD'], sticks: ['Pad:leftStick', 'Touch:stick'] },
});
const page = bindBrowserInputActions(input, { pointerTarget: canvas });
createTouchStick(touchLayer, input);
createTouchButton(jumpButton, input, 'Touch:jump');

function frame(seconds) {
  page.poll();                       // 读取手柄
  const { x, y } = input.vector('move');
  if (input.justPressed('jump')) hero.jump();
  input.endFrame();
}
```

绑定是一段短字符串：`Key:` 加 `KeyboardEvent.code`，`Mouse:` 加按钮编号，`Pad:` 加标准按钮名或编号，`Pad:leftStick`、`Pad:rightStick` 表示整个摇杆，`Pad:leftStickX+` 表示一个轴的一半，`Touch:` 表示屏幕上的控件。

| 类型 | 读取方式 | 绑定 |
| --- | --- | --- |
| `button`（默认） | `pressed`、`justPressed`、`justReleased` | `bindings` |
| `axis` | `value`，从 -1 到 1 | `negative`、`positive` |
| `vector` | `vector`，长度不超过 1，y 向下 | `up`、`down`、`left`、`right`、`sticks` |

同时按住两个方向键得到长度为 1 的向量，所以斜着走不会更快。摇杆的死区（默认 0.2）被去掉，其余部分拉伸，所以轻推从零开始。模拟扳机超过一半算按下。

页面绑定在窗口失去焦点或页面隐藏时松开所有控件；阻止已绑定的按键滚动页面；玩家在输入框里打字时不处理按键。`dispose()` 移除所有监听。

**焦点控件已经用掉的键。** 游戏的键盘输入把按键交给拥有焦点的控件——空格按下焦点按钮，方向键调节焦点滑条——并在按键到达窗口之前用 `preventDefault` 标记它。给 `bindBrowserInputActions(input, { skipPrevented: true })` 后，这样的键不会再触发动作：焦点在按钮上时空格不会同时"发射"，焦点在滑条上时方向键不会同时"转向"。默认关闭。

鼠标可以同时按住多个键。例如，按住右键（`Mouse:2`）瞄准时，可以单独按下和松开左键（`Mouse:0`）射击，瞄准会一直保持。每个键从绑定区域内按下，在同一窗口内移出该区域再松开，也能结束对应动作。

## 改键

`input.rebind(action, binding, { slot, index })` 把一个控件放到某个动作上，并从其他动作上移除，所以一个键不会同时做两件事。`index` 按调用时 `bindingsOf` 给出的槽位顺序计数：该位置上的控件被替换，等于槽位长度时追加在末尾；控件原本就在这个槽位里时，它原来的位置被移除。`input.lastPressed` 给出这一帧按下的控件，供“请按一个键”的界面使用；`describeInputBinding(binding)` 给出可读的名字（`W`、`Shift`、`Right button`）。`saveBindings()` 以普通数据返回与默认映射不同的部分；`loadBindings(data)` 应用它，跳过未知动作和格式不对的条目；`resetBindings()` 恢复默认映射。

## 存档

```js
import { createSaveStore } from '@egret/engine/kit';
import { browserSaveStorage } from '@egret/engine/web/kit';

const save = createSaveStore({
  key: 'snow-temple',
  version: 3,
  defaults: () => ({ tier: 1, best: {}, settings: { quality: 'auto' } }),
  migrations: {
    1: old => ({ tier: old.level, best: {} }),
    2: old => ({ ...old, settings: { quality: 'auto' } }),
  },
  storage: browserSaveStorage(),
  guard: true,
  onProblem: problem => console.warn(problem.kind),
});
save.update(data => { data.tier = 2; });
```

存档保存为 `{ version, savedAt, data }`。旧存档逐步升级并写回。读不出、没通过 `validate`、比当前版本新，或比最早的升级步骤还旧的存档，从 `defaults` 重新开始。若取得原文，须先把无法载入的原文保存到 `<key>.unread` 才能替换主档。空间不足时报告 `write-failed`，即使较短的新档能写入也暂停替换。重试前复查原文，若其他页面已修改主档，请重新读档。若读取存档键时抛出异常，应暂停自动保存，等权限恢复后重新打开存档。初次读取抛错后若继续使用该实例，即使未开启保护，也会在首次写入成功前反复确认该位置为空。若已有存档，会报告 `write-failed`，原因为 `SAVE_STORE_CONFLICT`。存储拒绝写入（例如已满）时返回 `false` 并报告给 `onProblem`，不会抛出异常。`export()` 和 `import(text)` 用于手动导出导入。

**`update(change)`** 要么原地修改数据、不返回值，要么返回新数据。返回的值必须通过 `validate`（默认要求是对象），原地修改后的数据也一样；不通过时什么也不写入，内存里的存档保持原样，返回 `false`，并以 `invalid` 报告给 `onProblem`。请把修改写成块体：`data => (data.tier = 2)` 这样的箭头函数会返回 `2`，会被拒绝。`save(next)` 对 `next` 做同样的检查。修改是在副本上做的，副本通过检查后才成为存档数据，所以被拒绝的修改、或中途抛错的修改，都不会改动内存里的存档；每次 update 之后 `save.data` 是一个新对象，请重新读取，不要留着旧的引用。

每次写入都按下次启动读取的方式检查：存入之前，先把文本解析回来，再用与读取存档相同的检查，读不回来的文本会被拒绝：什么也不存入，返回 `false`，`onProblem` 听到 `invalid`，原因里指出 JSON 丢掉的第一个字段（`coins: NaN is stored as null`）。这包括原地修改后不带参数的 `save()`、`save(next)`、`update`、`reset()`、`import(text)`，以及升级后的写回。`save()` 被拒绝后，修改仍留在 `save.data` 里，存储里仍是上一份好的存档。能正常读取的存档，写出的字节不变。只看内存中数值的检查，可能放过 JSON 会存成别的东西的值，例如 `NaN`（存为 `null`）或 `Set`（存为 `{}`）；被检查的是存储后的形式。`shapeOf` 不再把 `Set`、`Map`、`Date` 当作字段表。

**`guard: true`**（自 7.3.0 起，默认关闭）保护存储里已有的内容，适用于可能被打开两次的页面，以及必须经得起一次坏写入的存档。存档读入的文本会在本次会话第一次写入之前，保存一份到 `<key>.bak`，备份写入失败且其中没有相同原文时暂停写主档。主档原文解析、校验或迁移失败时可尝试从此备份恢复（`onProblem` 仍会收到问题，`loadedVersion` 也会设置）。每次写入前会再读一次键，存档从不覆盖它没见过的文本：另一个页面在此期间存入了存档时，写入返回 `false`，`onProblem` 收到 `write-failed`，原因为 `SAVE_STORE_CONFLICT`；如果给了可选的 `merge(theirs, mine)`，则由它返回要保留的数据，且必须通过 `validate`。更新版本的存档永远不会被覆盖，也不会用备份去代替它。开启 `guard` 后，JSON 会存成别的东西的数据（例如 `Date`）也会被拒绝。`remove()` 同时清除备份；遇到过更新版本存档的存档，在 `remove()` 把那个存档移除之后可以再次写入。它只需要 `getItem` 和 `setItem`，正常保存时每次多读一次，每个会话多写一次，恢复和冲突重试可能需要额外读取；它把竞争缩小到一次任务内的一次读和一次写，并不能彻底消除；如果存储只从本页面自己的内存中应答，它什么也看不到。被拒绝的写入不算见过另一个页面的存档：之后这个存档的每次写入都会同样被拒绝；给了 `merge` 时则每次都重新合并，直到合并后的存档写入成功。写入被拒绝后，请重新创建存档来读取另一个页面的存档。

**`shapeOf(defaults, rules)`** 按默认值的形状给出存档的检查和补全。游戏以前都是逐个字段手写这两样：

```js
import { createSaveStore, shapeOf } from '@egret/engine/kit';

const fresh = () => ({ best: { normal: 0, hard: 0 }, plays: 0, finished: [], settings: { language: 'zh', sound: true } });
const shape = shapeOf(fresh, { 'best.*': { int: true, min: 0, max: 3 }, 'settings.language': ['zh', 'en'] });
const save = createSaveStore({ key: 'canal', version: 1, defaults: fresh, storage, validate: shape.validate });
```

`shape.validate` 先补全：旧版本的存档会在任意层级补上默认值里有、它缺少的字段，自己已有的值不会丢失。然后按默认值的形状检查：数字仍须是有限的数字，文字仍是文字，真假值仍是真假值，列表仍是列表，表仍是表，并且至少有默认值的那些字段。默认值是 `null` 的字段可以是任何值。规则以字段路径为键，用点连接各级名字，`*` 代表列表的每个元素或表的每个字段。规则可以是允许的值的列表、一个范围（`{ int, min, max }`），也可以是自己写的检查函数。`shape.problems(data)` 以 `路径: 应当是什么` 的形式列出数据不合形状之处，供测试使用。`shape.fill(data)` 只做补全。

即使站点空间已满，也应打开 `browserSaveStorage()`。它只检查读取权限，不写探测键。旧档仍能读取、迁移。读权限被拒绝时，每个适配器各用自己的临时内存。`persistent` 表示是否使用本地存储。提示玩家已持久保存前，还要确认 `save()` 或 `update()` 返回成功。配额用尽时，原文仍可读取，`onProblem` 会收到 `write-failed`。腾出空间后用 `save()` 重试当前进度，重复执行 `update()` 可能重复发奖。直接调用 `setItem` 时，调用方要处理异常。测试可使用 `createMemorySaveStorage()`。

### 玩家文件的导入和导出

```js
import { pickBrowserTextFile, downloadBrowserTextFile } from '@egret/engine/web/kit';

// 直接在玩家可信的导入或导出按键回调中调用。
void pickBrowserTextFile({ accept: '.json,application/json', maxBytes: 4 * 1024 * 1024 })
  .then(file => { if (file) restoreCheckedSave(file.text); }, showImportError);
downloadBrowserTextFile('saved-game.json', serializeSave(), { mimeType: 'application/json' });
```

选择器由玩家决定共享哪一个文件，不接受路径。 `accept` 仅提示文件类型，应用内容前仍须校验。结果包含 `name`、 `text`、 `size`（字节）和 `type`。默认最大 16 MiB，读取前检查大小。取消返回 `undefined`（浏览器的取消事件或可选的 AbortSignal），完成、失败、中止都会移除临时文件控件。无效参数、超限、没有可用页面或没有当前用户激活时拒绝。不要先等待其他异步操作才调用选择器或下载：浏览器要求当前用户激活。缺少取消事件的旧浏览器可用中止信号结束请求，不根据不可靠的焦点事件猜测原生对话框是否关闭。

下载把文本交给浏览器管理的本地下载，移除临时链接并释放对象 URL。参数是文件名而不是路径。返回只表示发起请求，不能证明文件已经写入或确定目录。这两个接口都不修改游戏的持久存储及存档格式。

## 可以复现的随机数

```js
import { createRandom } from '@egret/engine/kit';

const dice = createRandom(seed);       // 数字或字符串
const loot = dice.fork();              // 独立的序列，不受 dice 之后的抽取影响
dice.int(1, 6); dice.range(0, 1); dice.chance(0.25); dice.pick(items); dice.weighted(items, weights); dice.shuffle(items); dice.normal(10, 2);
const saved = dice.state();            // createRandom(saved) 从这里继续
```

同一个种子在任何引擎和设备上都给出同样的数。生成器是 sfc32：速度快，适合游戏，不能用于加密。

`state()` 是四个整数，是存档可以直接保存的普通数据。`createRandom(saved)` 给出的数，就是取出这份状态的生成器接下来要给出的数，不论之前抽取过什么，正态值也一样：`normal()` 每次调用都现抽它需要的数，不为下一次调用留下任何东西。

7.2 及之前，`normal()` 一次抽出两个值，把第二个留给下一次调用，而它不在状态里，所以在两次调用之间保存的状态无法接着原来的序列继续。从 7.3.0 起它不再保留任何值。对同一个种子，`normal()` 的第一个值与 7.2 相同；从第二次调用起它的值，以及在那之后抽取的每一个数，都与 7.2 不同。从不调用 `normal()` 的游戏，得到的数与以前相同。

## 按名字播放音效

```js
import { createAudioCues, encodeWav } from '@egret/engine/kit';
import { createBrowserAudio } from '@egret/engine/web/audio';

const audio = createBrowserAudio({ limiter: true });
const steps = await Promise.all(stepTakes.map(bytes => audio.mixer.decode(bytes)));
const cues = createAudioCues(audio.mixer, {
  step: { sounds: steps, rate: [0.92, 1.08], volume: [0.6, 0.8], cooldown: 0.06, maxVoices: 3 },
  hit: { sounds: hits, rate: [0.95, 1.05], maxVoices: 4 },
});
cues.play('step', { volume: 1 - distance / 30, pan: side });
```

一个音效提示每次从几段录音中选一段，不会连续两次选同一段，并在给定范围内选取音量和速率。在 `cooldown` 之内的播放会被跳过。超过 `maxVoices` 时，这个提示最早的声音淡出让位。`createBrowserAudio({ limiter: true })` 在总音量和扬声器之间加一个温和的限幅器，许多声音同时响时不会削波；传对象可自行设置 `threshold`、`knee`、`ratio`、`attack` 和 `release`。

用代码合成声音的游戏，为每个声道填一个 `Float32Array`，再调用 `encodeWav(channels, sampleRate)`。得到的 16 位 WAV 字节像普通文件一样交给 `mixer.decode`，所以合成的声音和录制的声音共用同样的总线、音效提示和限幅器。

## 资源包

一个关卡的模型、图片和声音可以合成一个文件传输。服务器支持字节范围请求时只取需要的部分；不支持时，整个文件只取一次。

```js
// 构建脚本中（Node）
import { writeAssetBundle } from '@egret/engine/kit';
const file = writeAssetBundle([
  { name: 'models/hero-high.glb', bytes: heroHigh, type: 'model/gltf-binary', tags: ['hero', 'high'] },
  { name: 'models/hero-low.glb', bytes: heroLow, type: 'model/gltf-binary', tags: ['hero', 'low'] },
]);

// 游戏中
import { openBrowserAssetBundle } from '@egret/engine/web/kit';
const bundle = await openBrowserAssetBundle('assets/level1.pack');
const wanted = bundle.entries('hero', quality).map(entry => entry.name);
const files = await bundle.read(wanted);
```

文件由 12 字节的文件头、记录名称、偏移、大小、类型、标签和校验值的 JSON 索引，以及依次排列的各条目组成，每个条目从 4 字节的整数倍处开始。打开时先请求前 64 KB，索引更长时再请求一次，范围恰为文件头和索引。较小的包会使这次回答提前结束；只要回答已包含完整索引就接受，即使响应没有可读的 `Content-Range`（例如不暴露该头的跨源服务器）。空条目直接给出空字节，不发请求。`read` 取回指定条目，相距不到 64 KB 的条目合并为一次请求，并逐个按索引校验。`bundle.ranged` 说明服务器是否响应了范围请求，`bundle.transferred` 给出已传输的字节数。游戏手头已有字节时，可用 `readAssetBundleIndex`、`sliceAssetBundle` 和 `planAssetBundleRanges` 做同样的处理。

## 按画质选择模型

```js
import { pickQualityFiles, pickQualityVariant } from '@egret/engine/kit';

const hero = pickQualityVariant({ low: 'hero-low.glb', high: 'hero-high.glb' }, app.quality);  // medium 取 low
const wanted = pickQualityFiles(bundle.index.entries.map(e => e.name), app.quality);
```

`pickQualityVariant` 取所要的档位；没有时取下面最近的一档，再没有时取上面最近的一档。`pickQualityFiles` 把形如 `<名称>-<档位>.<扩展名>` 的名称分组，每组按画质只保留一个，没有档位的名称原样保留；所以带有 `hero-high.glb`、`hero-medium.glb` 和 `hero-low.glb` 的资源包或目录只会加载一个主角。`createWorld3DApp` 的 `app.quality` 就是档位名。

## 提前准备下一屏

通过 `@egret/engine/preparation` 单独导入这些功能。只使用 Play 或基础游戏工具的项目无需加载它们。

先准备首屏必需的资源。加载期间持续绘制，每帧让队列启动少量工作。进入游戏后，根据玩家的操作预测接下来会用到的资源。新地块还没准备好时，示例回到首屏的 0 号地块。

### 加载画面和每帧预算

下面的浏览器示例为每个 WebGPU 设备建立一个队列。每块带编号的地图用一张 256 × 256 的单通道贴图。把下面的专用 Worker 保存为页面同目录的 `map-worker.js`。它填入测试图案，再将同一个缓冲区传回。

```js
self.onmessage = ({ data: { id, buffer } }) => {
  const pixels = new Uint8Array(buffer);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = ((i & 255) ^ (i >>> 8) ^ id) & 255;
  }
  self.postMessage(buffer, [buffer]);
};
```

先调用一次 `const maps = prepareMaps(device)`，再在每次动画帧回调开始时调用 `maps.frame(draw)`。由游戏提供同步函数 `draw(texture, failed)`，在 `texture` 为 `undefined` 时画加载界面，失败时提供备用画面。等待 `boot.ready` 期间也要继续执行帧回调。队列只在调用 `advance` 时启动任务。

```js
import { createPreparationQueue, createPreparationWorkers, createFrameStallMonitor } from '@egret/engine/preparation';

export function prepareMaps(device) {
  const now = () => performance.now();
  const stalls = createFrameStallMonitor({ now, warnMs: 1000 / 30, blockMs: 50 });
  const queue = createPreparationQueue({
    now, maxBytes: 8 * 1024 * 1024, maxActive: 2, keepFrames: 120,
    frameMs: 1000 / 60, reserveMs: 2, budgetMs: 1, loadingMs: 6,
    uploadBytesPerFrame: 32 * 1024
  });
  const workers = createPreparationWorkers({
    createWorker: () => new Worker('./map-worker.js'),
    concurrency: 2, maxQueued: 4, timeoutMs: 3000,
    schedule(fn, ms) {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    }
  });
  const maps = new Map();
  function tile(id) {
    const key = 'map-v1/' + id;
    const side = 256, rows = 64, size = side * side;
    let data, texture, y = 0;
    return {
      key, bytes: 2 * size, uploadBytes: rows * side,
      run(signal) {
        if (!data) {
          const buffer = new ArrayBuffer(size);
          return workers.run({ id, buffer }, { signal, transfer: [buffer] }).then(reply => {
            if (signal.aborted || !(reply instanceof ArrayBuffer) || reply.byteLength !== size) return false;
            data = new Uint8Array(reply);
            return 'more';
          });
        }
        texture ??= device.createTexture({
          size: [side, side], format: 'r8unorm',
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING
        });
        device.queue.writeTexture({ texture, origin: [0, y] }, data,
          { offset: y * side, bytesPerRow: side }, [side, rows]);
        y += rows;
        if (y < side) return 'more';
        maps.set(key, texture);
        return true;
      },
      dispose() {
        if (maps.get(key) === texture) maps.delete(key);
        texture?.destroy();
        data = undefined;
      }
    };
  }

  const boot = queue.warmup([tile(0)]);
  let selected, failed = false;
  boot.ready.then(ok => { failed = !ok; });
  return {
    frame(draw) {
      const start = now();
      const loading = !boot.complete && !failed;
      stalls.frame(loading ? 'Loading' : 'play');
      const visible = selected?.state === 'ready' ? selected : boot.tickets[0];
      stalls.measure('draw', () => draw(boot.complete ? maps.get(visible.key) : undefined,
        failed || selected?.state === 'failed'));
      stalls.measure('prepare', () => queue.advance(now() - start, loading));
    },
    approach(id, etaMs) {
      return queue.forecast([{ task: tile(id), etaMs, leadMs: 800, likelihood: 0.8 }]);
    },
    open(id) {
      const previous = selected;
      selected = queue.request(tile(id), 10);
      previous?.release();
      queue.forecast([]);
      return selected.ready;
    },
    leave() {
      queue.forecast([]);
      selected?.release();
      selected = undefined;
    },
    report: () => ({ queue: queue.status(), frames: stalls.report() }),
    dispose() {
      selected?.release();
      boot.release();
      queue.dispose();
      workers.close();
    }
  };
}
```

`warmup` 一次请求一批必需任务。只要有任务失败，就释放整批请求，`ready` 的结果为 `false`。绘制时再次检查 `complete`。首块地图在这里还用作其他视图的备用画面，保留整批请求直到最后一次使用。

加载期间，`advance(spentMs, true)` 按 `loadingMs` 控制启动工作的时间。普通帧取 `budgetMs` 与 `frameMs - reserveMs - spentMs` 中较小的值。剩余时间小于或等于零时不启动工作。多个系统共用队列时，每帧也只调用一次 `advance`。同步调用一旦开始，可能超出预算。把大任务拆小，返回 `'more'` 留到后续帧继续，成功返回 `true`，失败返回 `false`。

示例为每块地图的像素和贴图预留 128 KiB，每次调用按声明预扣 16 KiB 上传额度。每帧上限 32 KiB，因此最多启动两次这样的调用，即使其中一次只发起了 Worker 请求。队列按声明值记账。实际设备分配量和驱动额外开销要单独测量。这里的 `true` 表示游戏已提交四次写入。GPU 完成和画面送显各有独立的确认信号。

### 预测、打开和离开

- 玩家接近 7 号地块时调用 `maps.approach(7, 500)`。用一次 `forecast` 传入当前所有预测，替换上一批。队列忽略可能性为零或预计到达时间超过 `leadMs` 的任务，按 `likelihood / (1 + etaMs / leadMs)` 排序，返回接纳的键数。在 `prepareMaps` 内也可以用 `queue.predict(tile(7), 0.5)` 单独预测，`forecast([])` 会保留这项预测。
- 玩家打开地图时调用 `maps.open(7)`。获准的 `request` 会保留该条目，请求优先于预测。容量不足时注意检查返回的 `false`。同一个键沿用首个获准任务的回调，`bytes` 和 `uploadBytes` 要与首次声明一致。内容或画质改变时换键。即使 `ticket.ready` 曾返回 `true`，使用前仍要核对 `ticket.state`。
- 同一个键有多份请求时，按仍在持有的请求中最高的优先级调度。此时 `predict` 和 `forecast` 仍可分别更新预测分数。释放最后一份请求后，队列恢复仍有效的预测分数，两种预测都在时取较高值。例如，7 号地块的预测分数为 0.8，即使以优先级 0 请求后再释放它，它仍排在预测分数为 0.5 的地块前面。
- 离开时调用 `maps.leave()`。取消预测并释放最后一份请求后，若没有单独预测，队列就取消尚未完成的工作。无人持有的结果在容量不足时可被淘汰，超过 `keepFrames` 后也可过期。`queue.invalidate(key)` 可使仍被持有的条目失效。绘制函数只借用贴图，销毁由队列负责。退出场景或设备丢失时，先停止帧回调，再调用 `maps.dispose()`。设备恢复后重新创建实例。已取消的任务在本次调用结束前仍占用并发名额和预留字节，之后队列调用一次任务的 `dispose`。

### 后台任务与帧报告

每个 Worker 同时只处理一项请求。每项只回一条消息，省去启动通知和进度消息。游戏要校验回包，工作池会原样返回应用层的错误数据。缓冲区在派发时才转移，排队期间请保持内容完整。超时也从派发起算。取消执行中的任务、超时或 Worker 报错，都会终止对应的 Worker。工作池不会自动重试已转移的输入。在不支持 Worker 的宿主上，改用每次处理几行数据的分帧任务。

在帧循环外读取 `maps.report()`。

```js
const { queue, frames } = maps.report();
console.log(queue.bytes, queue.refused, queue.overruns, frames.peakFrame, frames.peakMs);
console.table(frames.recent.map(({ frame, label, intervalMs, unattributedMs }) =>
  ({ frame, label, intervalMs, unattributedMs })));
```

`queue.refused` 统计因容量不足而未能接纳的请求和预测，`queue.overruns` 统计执行了工作且超出预算的 `advance` 调用次数。`frames.peakFrame` 从 1 开始，指向首次出现最长间隔的位置。一次 `frame(label)` 开始计时，下一次回调才结束该间隔。间隔严格超过 `warnMs` 计一次警告，严格超过 `blockMs` 还计一次阻塞。`recent` 默认保留最近 60 次警告。累计值覆盖上次 `reset()` 以来的全部完整间隔。

`measure` 只计同步耗时，扣除嵌套测量的部分。函数返回 Promise 时只计到返回为止。`unattributedMs` 是该回调间隔内其余的时间。全程使用读数非负且单调的毫秒时钟。要判断实际送显时刻或 GPU 瓶颈，请另采呈现反馈或 GPU 时间戳。

## 不开页面跑整局规则

```js
import { runHeadless } from '@egret/engine/kit';

const runs = runHeadless({
  createGame: seed => createGame({ seed }),
  createPlayer: (game, seed) => createBot(game, { seed }).think,
  done: game => game.state === 'won' || game.state === 'dead',
  seeds: 8,
  summary: game => ({ state: game.state, time: Math.round(game.t), kills: game.stats.kills }),
});
console.table(runs.map(run => ({ seed: run.seed, ...run.summary, ms: run.averageMs.toFixed(3) })));
```

每个种子一局新游戏和一个代打玩家，按 `step` 秒一步（默认 1/60）一直跑到 `done` 或 `maxSeconds`（默认 1,200）。每局报告是否结束、游戏秒数、步数、每步的平均与最慢毫秒数，以及游戏的 `summary`。规则与画面分开，再配合 `vendor/node-register.mjs`，整局游戏就可以在 Node 里测试和调数值。

## 大存档与离线游玩

`openIndexedDBSaveStorage({ database })` 是基于 IndexedDB 的存档存储，用于本地存储放不下的大存档。打开时把所有存档字符串读入内存，所以 `createSaveStore` 用它和用本地存储一样；每次写入立即进内存，随后写入数据库。`flush()` 等待写入完成；数据库拒绝的写入会告诉 `onError`，并在下一次写入时报错。

`openBrowserBundleCache(name)` 用 Cache API 保存资源包的索引和读过的每个条目，传给 `openBrowserAssetBundle(url, { cache })` 即可。条目按资源包地址和校验值保存，所以重新构建的资源包不会读到旧字节。资源包取不到时，已保存的索引仍能打开它，`bundle.offline` 为 true，已保存的条目照常读取。`cache.prune(keep)` 清除其他地址的条目。

## 各语言的文字

`createTextTable({ languages, language, fallback, onMissing })` 保存游戏在各语言下的文字。`table.text(key, values)` 返回当前语言的文字并替换其中的 `{name}`，缺失时取回退语言，再缺就返回键名本身；`table.setLanguage(language)` 切换语言并通知每个 `onChange` 监听者重绘。`table.missing()` 按语言列出别的语言有而它缺的键：写一个"每种语言都为空"的测试，英文界面就不会残留中文。`pickLanguage(languages, browserLanguages())`（`browserLanguages()` 来自 `@egret/engine/web/kit`）按玩家浏览器要求的语言开始。

```js
const words = createTextTable({ languages: { zh: { start: '开始', coins: '{n} 枚铜钱' }, en: { start: 'Start', coins: '{n} coins' } } });
words.setLanguage(pickLanguage(words.languages, browserLanguages()));
label.text = words.text('coins', { n: 12 });
words.onChange(() => (label.text = words.text('coins', { n: coins })));
```

浏览器工具包的 `prefersReducedMotion()` 和 `watchReducedMotion(listener)` 告诉你玩家是否在系统里要求减少动态效果：这时请去掉只为好看的震屏、闪光和大幅移动。

浏览器工具包的 `createBrowserWakeLock()` 在玩家只看不点时让屏幕不变暗。`lock.keepAwake(true)` 在调用之内请求页面的屏幕唤醒锁，`lock.keepAwake(false)` 释放它，`lock.dispose()` 结束它。`keepAwake` 返回的 promise 在平台答复后给出 `lock.status`，且不会被拒绝：`'off'`、`'pending'`、`'held'`、`'hidden'`、`'denied'` 或 `'unavailable'`。页面隐藏时锁被释放，页面重新显示时再次请求。对另一个框架中的页面，传入 `{ document, navigator }`。[Play](play.md#保持屏幕常亮) 的 `game.keepAwake` 就建立在它之上。

## 把引擎拷贝进游戏

不用包管理器发布的游戏目录，需要带上它加载的那部分引擎。在已构建的引擎仓库中运行：

```
node tools/vendor-game.mjs ../MyGame @egret/engine @egret/engine/webgl2/world3d @egret/engine/kit @egret/engine/web/kit
```

只有这些入口直接或间接导入的 JavaScript 文件会被拷贝到 `../MyGame/vendor`，同时带上引擎的许可证和每个第三方包自己的许可证。源码映射注释被去掉，代码本身不变。一同生成的文件：

| 文件 | 用途 |
| --- | --- |
| `vendor/importmap.json` | 页面的 import map，粘贴进去即可 |
| `vendor/importmap.js` | 一个普通的 `<script src>`，加入同样的映射，适合不想粘贴的页面 |
| `vendor/node-register.mjs` | `node --import ./vendor/node-register.mjs rules.test.mjs`：游戏的规则和测试在 Node 中用与页面相同的名字运行 |
| `vendor/SOURCE.md` | 记录生成时的提交和入口 |
| `vendor/egret-copy.json` | 工具写入的每个文件的记录，附带其字节的 SHA-256 和长度 |

再运行一次会刷新拷贝，并移除已不被任何入口需要的文件。只有 `vendor/egret-copy.json` 列出的文件才会被替换或移除：游戏自己放在拷贝旁边的文件，例如 `vendor/howler.min.js` 或 `vendor/libs/`，保持不动。记录中的文件若被手动改过，会在输出中点名：仍有入口需要时被替换，否则被保留并移出记录。记录与拷贝放在一起，提交 `vendor/` 时一并提交。

有两种情况，工具会在写入任何内容之前拒绝运行：它将要写入的路径上已有一个并非由它写入的文件，例如在一个不是由它创建的 `vendor/` 文件夹里，游戏自己的 `importmap.json`；或者 `vendor/egret-copy.json` 无法读取，因为损坏的记录绝不会被当作不存在。`--dry-run` 列出一次运行将要新建、替换、移除和保留的文件，不写入任何内容。在有记录之前生成的拷贝，通过其 `SOURCE.md` 的第一行识别，并且只认领早期版本工具写过的路径；对于 `SOURCE.md` 已被删除的这类拷贝，`--claim-legacy` 做同样的认领。`node vendor/egret.mjs new` 只复制记录中列出的文件，因此新游戏不会带上第一个游戏自己的文件。

### 用同一份引擎做类型检查

在上面的复制命令后加 `--types`，即可生成 `vendor/types/` 下的声明和 `vendor/tsconfig.egret.json`。默认不复制这两项。在游戏的 `tsconfig.json` 中设置 `"extends": "./vendor/tsconfig.egret.json"`，使用 NodeNext 或 Bundler 模块解析。浏览器运行时仍使用导入映射。用游戏自己的 TypeScript 编译器运行 `tsc --noEmit`。

子配置的 `compilerOptions.paths` 会整表覆盖继承的映射。已有别名时，请把生成的条目合入自己的映射，按配置文件所在目录调整相对路径。若设置了 `baseUrl`，以它为准。工具会保留游戏的 `tsconfig.json`。每次刷新时都要写上 `--types` 和所需的全部入口。省略该选项会移除生成的声明和配置，游戏中也要移除相应引用。

## 错误

| 错误码 | 含义 |
| --- | --- |
| `INPUT_ACTIONS_INVALID` | 映射、绑定、槽位或数值格式不对，或动作不存在 |
| `SAVE_STORE_OPTIONS_INVALID` | 缺少 key、version、defaults 或 storage |
| `RANDOM_SEED_INVALID` | 种子不是有限数字、字符串或四个字 |
| `RANDOM_RANGE_INVALID` | 空列表、颠倒的范围或无效的权重 |
| `AUDIO_CUES_INVALID` | 提示没有声音、范围越界，或提示不存在 |
| `ASSET_BUNDLE_INVALID` | 名称不对、重复，或字节不是 `Uint8Array` |
| `ASSET_BUNDLE_FORMAT_INVALID` | 不是资源包，或索引损坏 |
| `ASSET_BUNDLE_ENTRY_MISSING` | 没有这个名称的条目 |
| `ASSET_BUNDLE_CHECK_FAILED` | 条目字节与校验值不符 |
| `ASSET_BUNDLE_RANGE_INVALID` | 服务器返回的范围与请求不同 |
| `ASSET_BUNDLE_FETCH_FAILED` | 服务器返回错误；`cause` 中有状态码 |
| `QUALITY_VARIANT_INVALID`、`QUALITY_VARIANT_MISSING` | 档位不是 low、medium 或 high；一个变体也没有 |
| `PREPARATION_INVALID`、`PREPARATION_CLOSED` | 任务、选项、时钟或推进调用无效，或在队列销毁后申请新任务 |
| `PREPARATION_CAPACITY`、`PREPARATION_INCOMPLETE` | 容量不足以接纳请求，或任务未能确认就绪 |
| `PREPARATION_WORKER_INVALID`、`PREPARATION_WORKER_FULL` | Worker 设置或请求选项无效，或没有空位派发或排队 |
| `PREPARATION_WORKER_FAILED`、`PREPARATION_WORKER_TIMEOUT`、`PREPARATION_WORKER_CLOSED` | Worker 创建、派发或执行失败，超时，或工作池已关闭 |
| `FRAME_STALL_INVALID`、`FRAME_STALL_CLOCK_INVALID` | 监测选项、标签或回调无效，或时钟读数非有限、为负或倒退 |
| `FRAME_STALL_NOT_STARTED`、`FRAME_STALL_BUSY` | 首帧开始前就请求测量，或在读取时钟或测量期间发起冲突调用 |
| `HEADLESS_RUN_INVALID` | 缺少函数，或步长、上限、种子列表不对 |
| `BROWSER_STORAGE_UNAVAILABLE`、`BROWSER_STORAGE_WRITE_FAILED`、`BROWSER_STORAGE_CLOSED` | 没有 IndexedDB；数据库拒绝了写入；`close` 之后还在写 |
| `AUDIO_WAV_INVALID` | 声道长度不一、没有采样，或采样率超出范围 |
