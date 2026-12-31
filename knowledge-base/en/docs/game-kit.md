# The game kit: actions, saves, random numbers, sound cues, asset bundles and touch controls

English | [简体中文](../../Cns/docs/game-kit.md)

Most games need the same small parts around their rules: input by action rather than by key, a save that survives a new build, random numbers that repeat, sound effects that do not sound mechanical, and controls for a touch screen. `@egret/engine/kit` has the parts that need no page; `@egret/engine/web/kit` feeds them from the page.

**What is checked and what is not.** Both halves are checked in Node, the browser half with stand-in event targets, gamepads and storage. In headless Chromium, keys pressed through the automation protocol drove a button and a diagonal of length 1 without scrolling the page; a click synthesised with `encodeWav` was decoded by Web Audio and played through a cue and the limiter in an offline output, peaking at 0.26; a bundle was read back by byte ranges; and a save was written to the page's storage. In a second run an 8 MB save went to IndexedDB and was read back after reopening, and a bundle entry read once was read again from the Cache API with the network refused. A phone, Safari and a physical gamepad were not run.

## Input by action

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
  page.poll();                       // reads the gamepads
  const { x, y } = input.vector('move');
  if (input.justPressed('jump')) hero.jump();
  input.endFrame();
}
```

A binding is a short string: `Key:` and a `KeyboardEvent.code`, `Mouse:` and a button number, `Pad:` and a standard button name or number, `Pad:leftStick` or `Pad:rightStick` for a whole stick, `Pad:leftStickX+` for half of an axis, and `Touch:` for an on-screen control.

| Kind | Read with | Bindings |
| --- | --- | --- |
| `button` (default) | `pressed`, `justPressed`, `justReleased` | `bindings` |
| `axis` | `value`, from -1 to 1 | `negative`, `positive` |
| `vector` | `vector`, of length at most 1, y down | `up`, `down`, `left`, `right`, `sticks` |

Keys for two directions held together give a vector of length 1, so a diagonal is no faster. A stick's dead zone (0.2 by default) is taken out and the rest stretched, so small pushes start from zero. An analog trigger presses a button past half way.

The page binding lets every control go when the window loses focus or the page is hidden. It keeps bound keys from scrolling the page and leaves keys alone while the player types in a field. `dispose()` takes its listeners off.

**Keys a focused control took.** The game's keyboard input gives keys to the control that has the focus — Space presses a focused button, the arrows move a focused slider — and marks such a key with `preventDefault` before it reaches the window. With `bindBrowserInputActions(input, { skipPrevented: true })` that key presses no action as well, so Space on a focused button does not also fire, and the arrows on a slider do not also steer. It is off by default.

Mouse buttons can be held together. For example, with `Mouse:2` held to aim, pressing and releasing `Mouse:0` fires and releases the shot while aim stays active. Start each press on the bound target. Releasing a button elsewhere in the same window still ends its action.

## Rebinding

`input.rebind(action, binding, { slot, index })` puts a control on an action and takes it off any other, so one key never does two things. `index` counts the slot as `bindingsOf` gives it when the call is made: the control at that place is replaced, the slot's length appends, and a control that was already in the slot leaves its old place. `input.lastPressed` gives the control pressed this frame, for a "press a key" screen, and `describeInputBinding(binding)` gives a readable name (`W`, `Shift`, `Right button`). `saveBindings()` returns what differs from the map as plain data. `loadBindings(data)` applies it and skips unknown actions and malformed entries. `resetBindings()` goes back to the map.

## Saves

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

A save is kept as `{ version, savedAt, data }`. An older save is brought up to date step by step and written back. A save that cannot be read, fails `validate`, is newer than the build, or is older than the oldest step starts again from `defaults`. When the rejected text is available, it must be preserved under `<key>.unread` before replacing the primary save. At quota a failed backup reports `write-failed` and blocks even a shorter replacement. A retry checks the original again. Reopen if another page changed it. If reading the key threw, stop automatic saves and reopen when access returns. If the initial read threw and you keep that store, even with the guard off it must confirm that the slot is empty before its first successful write. An existing entry reports `write-failed` with `SAVE_STORE_CONFLICT`. A write that the storage refuses, as when it is full, returns `false` and is reported to `onProblem`; it never throws. `export()` and `import(text)` move a save by hand.

**`update(change)`** either edits the data in place and returns nothing, or returns the new data. What it returns must pass `validate` (by default: be an object), and so must the data after an edit in place; otherwise nothing is written, the save is left as it was in memory, `false` is returned and `onProblem` hears `invalid`. Write the change as a block: an arrow such as `data => (data.tier = 2)` returns `2`, which is refused. `save(next)` checks `next` the same way. The change is made on a copy, which becomes the data only once it passes, so a refused change, or one that throws halfway, leaves the save in memory exactly as it was; `save.data` is a new object after an update, so read it again rather than keeping the old one.

Every write is checked as the next launch would read it. Before anything is stored, the text is parsed back and run through the same check as a load, and a text that would not load is refused: nothing is stored, `false` is returned and `onProblem` hears `invalid`, with a cause that names the first field JSON lost (`coins: NaN is stored as null`). This covers `save()` without an argument after an edit in place, `save(next)`, `update`, `reset()`, `import(text)` and the write-back of a migrated save. After a refused `save()` the edit stays in `save.data`; the stored save is the last good one. The bytes of a save that loads are unchanged. A check that looks at values in memory can accept what JSON stores as something else, such as `NaN` (stored as `null`) or a `Set` (stored as `{}`); the stored form is what is checked. `shapeOf` takes a `Set`, `Map` or `Date` for what it is, not as a table of fields.

**`guard: true`** (since 7.3.0, off by default) protects what the storage already holds, for pages that may be open twice and for saves that must survive a bad write. The save the store loaded is kept once, before the first write of the session, under `<key>.bak`, and the primary write stops if this backup fails and the same text is not already there. A backup can be loaded if parsing, validation or migration of the main text fails (`onProblem` still hears the problem, and `loadedVersion` is set). The key is read again before each write, and the store never writes over text it has not seen: when another page stored a save meanwhile, the write returns `false` and `onProblem` hears `write-failed` with the cause `SAVE_STORE_CONFLICT`, unless the optional `merge(theirs, mine)` is given, which returns the data to keep and must pass `validate`. A save of a newer version is never written over, and the backup is not used for it. With `guard`, data that JSON would store as something else, such as a `Date`, is refused as well. `remove()` clears the backup too, and a store that met a save of a newer version writes again once `remove()` has taken it out. It needs only `getItem` and `setItem`, normally adds one read per save and one write per session (recovery and conflict retries can require additional reads), and narrows the race to one read and one write of one task rather than closing it; over a storage that answers from this page's own memory it sees nothing. A refused write does not take the other page's save as seen: every later write of the store is refused the same way, or merged again when `merge` is given, until a merged save is stored. After a refused write, make the store again to read the other page's save.

**`shapeOf(defaults, rules)`** gives the check and the fill of a save from the shape of its defaults, which games otherwise wrote by hand a field at a time:

```js
import { createSaveStore, shapeOf } from '@egret/engine/kit';

const fresh = () => ({ best: { normal: 0, hard: 0 }, plays: 0, finished: [], settings: { language: 'zh', sound: true } });
const shape = shapeOf(fresh, { 'best.*': { int: true, min: 0, max: 3 }, 'settings.language': ['zh', 'en'] });
const save = createSaveStore({ key: 'canal', version: 1, defaults: fresh, storage, validate: shape.validate });
```

`shape.validate` fills the data first: a save from an older build gets every field the defaults have that it lacks, at any depth, without losing its own. It then holds the data to the defaults' shape: a number stays a finite number, words stay words, true or false stays true or false, a list stays a list and a table stays a table with at least the defaults' fields. A default of `null` takes anything. The rules are keyed by the path of a field, its names joined by dots, with `*` for every element of a list or every field of a table. A rule is a list of the values allowed, a range (`{ int, min, max }`), or a check of one's own. `shape.problems(data)` lists where data breaks the shape, as `path: what it should be`, for a test. `shape.fill(data)` only fills.

Open `browserSaveStorage()` even when the site has run out of space. It checks read access without writing a probe. Readable saves still load and migrate. With access denied, each adapter has its own temporary memory. `persistent` identifies the backing store. Check it **and** the result of `save()` or `update()` before confirming a durable save. On quota failure the old text remains readable, `onProblem` receives `write-failed`, and the new data can be retried with `save()` after space is freed. Repeating the reward in `update()` could grant it twice. Raw `setItem` errors propagate to the caller. Use `createMemorySaveStorage()` for tests.

### Importing and exporting a player's text file

```js
import { pickBrowserTextFile, downloadBrowserTextFile } from '@egret/engine/web/kit';

// Call directly inside the trusted press of an import/export control.
void pickBrowserTextFile({ accept: '.json,application/json', maxBytes: 4 * 1024 * 1024 })
  .then(file => { if (file) restoreCheckedSave(file.text); }, showImportError);
downloadBrowserTextFile('saved-game.json', serializeSave(), { mimeType: 'application/json' });
```

The chooser determines which single file the player shares; it never takes a path. Its `accept` filter is only a hint; validate the contents before applying them. The result includes `name`, `text`, `size` (bytes) and `type`. The byte limit defaults to 16 MiB and is checked before text is read. Cancellation returns `undefined` (the browser's cancel event or the optional AbortSignal); the temporary chooser is removed on completion, error or abort. Invalid options, excessive size, an unavailable page or absent transient user activation are refused. Do not await another operation before requesting a chooser or download: browsers require the player's current activation. Older browsers without a cancel event can use an abort signal; their native dialog's cancellation is not inferred from unreliable focus events.

Download offers the text through a browser-managed local download, removes its temporary link and revokes the object URL. It accepts a filename rather than a path. Returning means the request was made, not that a particular directory or successful file write was confirmed. Neither function changes a game's persistent storage or save format.

## Random numbers that repeat

```js
import { createRandom } from '@egret/engine/kit';

const dice = createRandom(seed);       // a number or a string
const loot = dice.fork();              // its own sequence, unaffected by later rolls of `dice`
dice.int(1, 6); dice.range(0, 1); dice.chance(0.25); dice.pick(items); dice.weighted(items, weights); dice.shuffle(items); dice.normal(10, 2);
const saved = dice.state();            // createRandom(saved) continues from here
```

The same seed gives the same numbers on every engine and device. The generator is sfc32: quick and good for games, and not for secrets.

`state()` is four whole numbers, plain data that a save can keep. `createRandom(saved)` gives the numbers the generator it was read from gives next, whatever was drawn before, normal values included: `normal()` draws the numbers it needs on every call and keeps nothing for the next one.

Up to 7.2 `normal()` drew two values at a time and kept the second for its next call, outside the state, so a state saved between the two did not continue the run. Since 7.3.0 it keeps nothing. For a given seed the first value of `normal()` is the one 7.2 gave; its values from the second call on, and every number drawn after them, differ from 7.2. A game that never calls `normal()` gets the numbers it got before.

## Sound effects by name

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

A cue chooses one of its takes, never the same one twice in a row, and picks its volume and rate within the ranges given. A play inside the `cooldown` is skipped. Past `maxVoices` the oldest voice of the cue fades out to make room. `createBrowserAudio({ limiter: true })` puts a gentle limiter between the master volume and the speakers so a crowd of sounds does not clip; an object sets `threshold`, `knee`, `ratio`, `attack` and `release` itself.

Games that make their sounds in code fill a `Float32Array` per channel and call `encodeWav(channels, sampleRate)`. The 16-bit WAV bytes go to `mixer.decode` like any file, so synthesised sounds use the same buses, cues and limiter as recorded ones.

## Asset bundles

A level's models, pictures and sounds can travel as one file. Where the host serves byte ranges only the parts asked for are fetched; where it does not, the file is fetched once.

```js
// In a build script (Node)
import { writeAssetBundle } from '@egret/engine/kit';
const file = writeAssetBundle([
  { name: 'models/hero-high.glb', bytes: heroHigh, type: 'model/gltf-binary', tags: ['hero', 'high'] },
  { name: 'models/hero-low.glb', bytes: heroLow, type: 'model/gltf-binary', tags: ['hero', 'low'] },
]);

// In the game
import { openBrowserAssetBundle } from '@egret/engine/web/kit';
const bundle = await openBrowserAssetBundle('assets/level1.pack');
const wanted = bundle.entries('hero', quality).map(entry => entry.name);
const files = await bundle.read(wanted);
```

The file is a 12-byte header, a JSON index of names, offsets, sizes, types, tags and checksums, and the entries one after another, each starting at a multiple of four bytes. Opening asks for the first 64 KB, and once more, for exactly the header and index, when the index is longer. A smaller bundle ends that answer early, which is accepted when it holds the whole index, even where the response shows no readable `Content-Range` (as on another origin that does not expose it). An empty entry is given as no bytes without a request. `read` fetches the named entries, joining neighbours less than 64 KB apart into one request, and checks each against the index. `bundle.ranged` says whether the host answered ranges, and `bundle.transferred` gives the bytes fetched. `readAssetBundleIndex`, `sliceAssetBundle` and `planAssetBundleRanges` do the same work on bytes a game already has.

## Models by picture quality

```js
import { pickQualityFiles, pickQualityVariant } from '@egret/engine/kit';

const hero = pickQualityVariant({ low: 'hero-low.glb', high: 'hero-high.glb' }, app.quality);  // medium gets low
const wanted = pickQualityFiles(bundle.index.entries.map(e => e.name), app.quality);
```

`pickQualityVariant` takes the tier asked for, or else the nearest tier below it, or else the nearest above. `pickQualityFiles` groups names of the form `<base>-<tier>.<ext>` and keeps one of each group for the quality, with names that have no tier passed through, so a bundle or a folder with `hero-high.glb`, `hero-medium.glb` and `hero-low.glb` loads only one hero. `app.quality` from `createWorld3DApp` names the tier.

## Preparing the next screen

Import these tools from `@egret/engine/preparation`. Games using only Play or the basic kit need no extra modules.

Start with the resources needed to show the first screen. While it loads, keep drawing and let the queue start a little work each frame. During play, predict the next screen and keep tile 0 available as a fallback while the next tile loads.

### A loading screen and a frame budget

This browser example uses one queue per WebGPU device. Each numbered tile is a 256 × 256 single-channel texture. Save this dedicated worker as `map-worker.js` beside the page. It fills the tile with a test pattern and sends back the same buffer.

```js
self.onmessage = ({ data: { id, buffer } }) => {
  const pixels = new Uint8Array(buffer);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = ((i & 255) ^ (i >>> 8) ^ id) & 255;
  }
  self.postMessage(buffer, [buffer]);
};
```

Call `const maps = prepareMaps(device)` once and `maps.frame(draw)` at the start of each animation callback. Supply a synchronous `draw(texture, failed)` that shows a loading screen while `texture` is `undefined`, and offers a fallback on failure. Keep the callback running while `boot.ready` is pending. The queue starts tasks only when you call `advance`.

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

`warmup` requests a batch of required tasks. A failure releases the batch and resolves `ready` to `false`. Check `complete` again when drawing. Keep the batch until the last use of the first tile, here the fallback for all other views.

During loading, `advance(spentMs, true)` allows up to `loadingMs` for starting work. During play the allowance is the smaller of `budgetMs` and `frameMs - reserveMs - spentMs`. A nonpositive allowance starts nothing. Call `advance` once per frame, even if several systems share the queue. A synchronous call can overrun the allowance. Split large jobs and return `'more'` for another invocation on a later frame. Return `true` on success or `false` on failure.

The example reserves 128 KiB per tile for the pixels and the texture. Each invocation reserves 16 KiB of the upload budget, so the 32 KiB frame limit admits at most two such slices, even if a slice only starts a worker. The queue accounts for declared bytes. Device allocations and driver overhead need separate measurement. Here `true` means the game has submitted all four writes. GPU completion and presentation require separate signals.

### Predicting, opening and leaving

- As a player approaches tile 7, call `maps.approach(7, 500)`. Pass all current hints in one `forecast` call. It replaces the previous forecast, ignores zero likelihood and arrivals beyond `leadMs`, and ranks eligible keys by `likelihood / (1 + etaMs / leadMs)`. The return value counts admitted keys. For an independent prediction, use `queue.predict(tile(7), 0.5)` inside `prepareMaps`. It survives `forecast([])`.
- When the player opens the tile, call `maps.open(7)`. An admitted `request` pins the entry and outranks predictions. Check for a false result if the queue is full. The first task admitted for a key supplies its callbacks. Use matching `bytes` and `uploadBytes` for that key and change it when the content or quality changes. Recheck `ticket.state` before use, even if `ticket.ready` resolved to `true` earlier.
- While a key has tickets, the highest live ticket priority wins. `predict` and `forecast` can update their scores independently during that time. Releasing the last ticket restores the higher of the remaining scores. For example, if tile 7 has a prediction of 0.8, requesting it at priority 0 and then releasing it leaves it ahead of a tile predicted at 0.5.
- Call `maps.leave()` on exit. Withdrawing a forecast and releasing the last ticket cancels pending work unless an independent prediction remains. Unpinned results can be evicted under pressure or expire after `keepFrames`. `queue.invalidate(key)` retires even a pinned entry. The draw function borrows the texture. Only the queue destroys it. When leaving the scene or losing the device, stop the frame callback and call `maps.dispose()`. Recreate the instance after recovery. A cancelled task keeps its active slot and byte reservation until its current invocation settles. The queue then calls its `dispose` once.

### Workers and frame reports

A worker handles one request at a time. Send exactly one reply, without greeting or progress messages. Validate replies in the game. The pool passes application errors through as data. A transfer happens at dispatch, so keep queued buffers intact. The timeout starts at dispatch. Cancellation of a running job, a timeout or a worker error retires that worker. The pool never retries transferred input. On hosts without workers supply another task that processes a few rows per invocation.

Read `maps.report()` outside the frame loop.

```js
const { queue, frames } = maps.report();
console.log(queue.bytes, queue.refused, queue.overruns, frames.peakFrame, frames.peakMs);
console.table(frames.recent.map(({ frame, label, intervalMs, unattributedMs }) =>
  ({ frame, label, intervalMs, unattributedMs })));
```

`queue.refused` counts requests or predictions that could not fit. `queue.overruns` counts calls to `advance` that did work and exceeded the budget. `frames.peakFrame` identifies the first interval at the peak, counting from 1. `frame(label)` opens an interval that the next callback closes. An interval strictly over `warnMs` counts as a warning, and one strictly over `blockMs` also counts as a block. `recent` keeps the last 60 warnings by default. Totals cover all completed intervals since `reset()`.

`measure` counts synchronous time, excluding nested measurements. A returned promise contributes only the time until it is returned. `unattributedMs` covers the rest of the callback interval. Use a nonnegative monotonic millisecond clock throughout. To diagnose display timing or a GPU bottleneck, collect presentation feedback or GPU timestamps separately.

## Playing the rules without a page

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

Each seed gets a new game and a stand-in player, and steps of `step` seconds (1/60 by default) run until `done` or `maxSeconds` (1,200 by default). Every run reports whether it finished, its game seconds, its steps, the average and slowest milliseconds of a step, and the game's `summary`. With the rules kept apart from the picture and `vendor/node-register.mjs`, a whole game can be tested and balanced from Node.

## Large saves and playing offline

`openIndexedDBSaveStorage({ database })` is a save storage over IndexedDB, for saves larger than local storage holds. Opening reads every saved string into memory, so `createSaveStore` uses it as it does local storage; each write goes to memory at once and to the database after. `flush()` waits for the writes, and a write the database refuses is told to `onError` and refused at the next write.

`openBrowserBundleCache(name)` keeps the index of an asset bundle and every entry read, in the Cache API. Give it to `openBrowserAssetBundle(url, { cache })`. Entries are kept by the bundle's address and checksum, so a rebuilt bundle never serves old bytes. When the bundle cannot be fetched, a kept index still opens it, `bundle.offline` is true, and kept entries read as before. `cache.prune(keep)` forgets entries of other addresses.

## Words in each language

`createTextTable({ languages, language, fallback, onMissing })` holds a game's words in each of its languages. `table.text(key, values)` gives the word in the current language with each `{name}` replaced, else the fallback's, else the key; `table.setLanguage(language)` changes it and tells each `onChange` listener, which redraws what it shows. `table.missing()` lists, per language, the keys another language has and it lacks: a test that it is empty for every language keeps an English screen free of Chinese. `pickLanguage(languages, browserLanguages())`, with `browserLanguages()` of `@egret/engine/web/kit`, starts in the language the player's browser asks for.

```js
const words = createTextTable({ languages: { zh: { start: '开始', coins: '{n} 枚铜钱' }, en: { start: 'Start', coins: '{n} coins' } } });
words.setLanguage(pickLanguage(words.languages, browserLanguages()));
label.text = words.text('coins', { n: 12 });
words.onChange(() => (label.text = words.text('coins', { n: coins })));
```

`prefersReducedMotion()` and `watchReducedMotion(listener)` of the browser kit say whether the player asked the system for less motion: leave out shakes, flashes and large moves that are only for show.

`createBrowserWakeLock()` of the browser kit keeps the screen from dimming while the player watches without touching. `lock.keepAwake(true)` asks for the page's screen wake lock within the call, `lock.keepAwake(false)` lets it go and `lock.dispose()` ends it. The promise `keepAwake` returns gives `lock.status` once the platform has answered and is never rejected: `'off'`, `'pending'`, `'held'`, `'hidden'`, `'denied'` or `'unavailable'`. The lock is let go while the page is hidden and asked for again when the page is shown. Pass `{ document, navigator }` for the page of another frame. `game.keepAwake` of [Play](play.md#keeping-the-screen-awake) is built on it.

## Copying the engine into a game

A game folder that ships without a package manager carries the part of the engine it loads. From a built checkout:

```
node tools/vendor-game.mjs ../MyGame @egret/engine @egret/engine/webgl2/world3d @egret/engine/kit @egret/engine/web/kit
```

Only the JavaScript files the named entries import, directly or through other files, are copied into `../MyGame/vendor`, with the engine's licence and each third-party package's own. The source-map comments are dropped; the code is otherwise unchanged. Alongside the files:

| File | For |
| --- | --- |
| `vendor/importmap.json` | the page's import map, to paste in |
| `vendor/importmap.js` | a plain `<script src>` that adds the same map, for pages that would rather not paste it |
| `vendor/node-register.mjs` | `node --import ./vendor/node-register.mjs rules.test.mjs`: the game's rules and tests run in Node under the names the page uses |
| `vendor/SOURCE.md` | the commit and entries it was made from |
| `vendor/egret-copy.json` | the record of every file the tool wrote, with the SHA-256 and length of its bytes |

Running it again refreshes the copy and takes away files no entry needs any more. Only the files that `vendor/egret-copy.json` lists are replaced or removed: a game's own files beside the copy, such as `vendor/howler.min.js` or `vendor/libs/`, are left alone. A listed file that was changed by hand is named in the output: replaced when an entry still needs it, otherwise kept and taken out of the record. The record belongs with the copy; commit it with `vendor/`.

The tool refuses before it writes anything in two cases: a path it would write holds a file it never wrote, such as an `importmap.json` of the game's own in a `vendor/` folder the tool did not make; or `vendor/egret-copy.json` cannot be read, since a damaged record is never taken for a missing one. `--dry-run` prints what a run would create, replace, remove and keep, and writes nothing. A copy made before the record is recognised by the first line of its `SOURCE.md`, and only the paths that earlier versions of the tool wrote are claimed; `--claim-legacy` makes the same claim for such a copy whose `SOURCE.md` was removed. `node vendor/egret.mjs new` copies only the files the record lists, so a new game starts without the first game's own files.

### Use the same build for type checking

Add `--types` to the copy command to include declarations under `vendor/types/` and write `vendor/tsconfig.egret.json`. The default copy omits both. In the game, set `"extends": "./vendor/tsconfig.egret.json"` in `tsconfig.json`. Use NodeNext or Bundler module resolution. Keep the browser import map for runtime loading. Run `tsc --noEmit` with the game's TypeScript compiler.

A local `compilerOptions.paths` replaces the inherited table. If you already use aliases, merge the generated entries into your own table and adjust the paths relative to your configuration or its `baseUrl` if set. The tool leaves your `tsconfig.json` alone. Repeat `--types` and all required entries on refresh. Omitting the flag removes generated types, so remove any reference to that configuration too.

## Errors

| Code | Meaning |
| --- | --- |
| `INPUT_ACTIONS_INVALID` | A malformed map, binding, slot or value, or an unknown action |
| `SAVE_STORE_OPTIONS_INVALID` | A missing key, version, defaults or storage |
| `RANDOM_SEED_INVALID` | A seed that is not a finite number, a string or four words |
| `RANDOM_RANGE_INVALID` | An empty list, a reversed range or a bad weight |
| `AUDIO_CUES_INVALID` | A cue without sounds, a range out of bounds, or an unknown cue |
| `ASSET_BUNDLE_INVALID` | A bad name, duplicate, or bytes that are not a `Uint8Array` |
| `ASSET_BUNDLE_FORMAT_INVALID` | Bytes that are not a bundle, or a damaged index |
| `ASSET_BUNDLE_ENTRY_MISSING` | No entry of that name |
| `ASSET_BUNDLE_CHECK_FAILED` | An entry's bytes differ from its checksum |
| `ASSET_BUNDLE_RANGE_INVALID` | The host answered a different range than asked |
| `ASSET_BUNDLE_FETCH_FAILED` | The host answered with an error; `cause` has its status |
| `QUALITY_VARIANT_INVALID`, `QUALITY_VARIANT_MISSING` | A tier that is not low, medium or high; no variant at all |
| `PREPARATION_INVALID`, `PREPARATION_CLOSED` | Invalid task, options, clock or advance, or admission after disposal |
| `PREPARATION_CAPACITY`, `PREPARATION_INCOMPLETE` | A request could not fit, or a task failed to confirm readiness |
| `PREPARATION_WORKER_INVALID`, `PREPARATION_WORKER_FULL` | Invalid worker settings or request options, or no room to dispatch or queue a job |
| `PREPARATION_WORKER_FAILED`, `PREPARATION_WORKER_TIMEOUT`, `PREPARATION_WORKER_CLOSED` | Worker creation, dispatch or execution failed, a deadline elapsed, or the pool closed |
| `FRAME_STALL_INVALID`, `FRAME_STALL_CLOCK_INVALID` | Invalid monitor options, label or callback, or a nonfinite, negative or decreasing clock reading |
| `FRAME_STALL_NOT_STARTED`, `FRAME_STALL_BUSY` | Measurement before the first frame, or a conflicting call during a clock read or measurement |
| `HEADLESS_RUN_INVALID` | Missing functions, or a bad step, limit or seed list |
| `BROWSER_STORAGE_UNAVAILABLE`, `BROWSER_STORAGE_WRITE_FAILED`, `BROWSER_STORAGE_CLOSED` | No IndexedDB; a write the database refused; a write after `close` |
| `AUDIO_WAV_INVALID` | Channels of different lengths, no samples, or a sample rate out of range |
