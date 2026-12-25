// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/verify-display76.mjs <playwright index.mjs> <fresh report directory> [pixels|edge|loop|dense|soak|loss|stress|quick]
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { PNG } from 'pngjs';
import { createExampleServer } from './serve-example.mjs';
const [playwright, output, suite = 'pixels'] = process.argv.slice(2);
assert.ok(['pixels', 'edge', 'loop', 'dense', 'soak', 'loss', 'stress', 'quick'].includes(suite), 'Unknown suite');
const { chromium } = await import(pathToFileURL(path.resolve(playwright)).href);
const out = path.resolve(output);
await mkdir(out);
const server = createExampleServer(fileURLToPath(new URL('..', import.meta.url)));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
const report = { suite, rows: [] };
async function verify(backend, blendSpace, ratio) {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: ratio });
  const row = { backend, blendSpace, ratio, failures: [] };
  report.rows.push(row);
  page.on('pageerror', err => row.failures.push(err.message));
  page.on('console', message => {
    if (message.type() === 'log') console.log(backend, message.text());
    if (message.type() === 'error') row.failures.push(message.text());
  });
  try {
    await page.route('**/large-pictures/textures.html', async route => {
      const initial = await readFile(new URL('../examples/large-pictures/textures.html', import.meta.url), 'utf8');
      const body = initial
        .replace('<script type="module" src="./textures.mjs"></script>', '')
        .replace('512px;height:64px', '512px;height:512px');
      await route.fulfill({ contentType: 'text/html', body });
    });
    await page.goto(origin + '/examples/large-pictures/textures.html');
    const result = await page.evaluate(
      async ({ backend, blendSpace, ratio, suite }) => {
        const E = await import('@egret/engine'),
          D = await import('@egret/engine/display');
        const { createBrowserGame } = await import('@egret/engine/web/game');
        const canvas = document.querySelector('canvas'),
          errors = [],
          warnings = [];
        const native =
          suite === 'loss' ? (await import('../spine-reset/recovery-native.mjs')).install(backend) : undefined;
        const draws = [];
        const game = await createBrowserGame({
          ...(suite === 'loop' ? { renderMode: 'on-demand', onFrameTiming: value => draws.push(value.outcome) } : {}),
          canvas,
          width: 512,
          height: 512,
          pixelRatio: ratio,
          backend,
          blendSpace,
          effects: true,
          autoStart: false,
          onWarning: w => warnings.push(w.code),
          onError: e => errors.push(String(e))
        });
        const { engine, scope, stage, host } = game;
        const target = () => D.createRenderTexture2D(engine, scope);
        const sprite = (color, x = 0, y = 0, width = 64, height = 64, alpha = 1) => {
          const node = scope.use(new E.Sprite());
          if (color != null) node.graphics.beginFill(color, alpha).drawRect(0, 0, width, height).endFill();
          node.x = x;
          node.y = y;
          return node;
        };
        const check = (ok, message) => {
          if (!ok) throw Error(message);
        };
        const at = (bytes, w, x, y) => [...bytes.slice((w * y + x) * 4, (w * y + x) * 4 + 4)];
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        const frame = async () => {
          game.drawFrame(game.frame);
          await sleep(0);
          await host.whenIdle();
        };
        const status = () => host.getSharedLayerStatus();
        const evidence = { errors, warnings, images: {} };
        const reject = async (request, code) => {
          try {
            await request;
          } catch (cause) {
            if (!code || cause.code === code || cause.cause?.code === code) return;
            throw cause;
          }
          throw Error('Expected refusal ' + code);
        };
        try {
          if (suite === 'soak' || suite === 'quick') {
            const start = performance.now(),
              duration = suite === 'soak' ? 1800000 : 0;
            const rounds = [];
            do {
              const root = sprite(null),
                red = sprite(0xff0000),
                blue = sprite(0x0000ff);
              root.addChild(red);
              root.addChild(blue);
              D.setSortableChildren(root, true);
              D.setZIndex(red, 1);
              let entered = 0,
                left = 0;
              const stop = D.observeDisplay(root, {
                addedToStage() {
                  entered++;
                },
                removedFromStage() {
                  left++;
                }
              });
              const image = target(),
                cache = D.cacheAsBitmap(engine, scope, root);
              stage.addChild(root);
              await image.draw(root);
              image.display.x = 80;
              image.display.touchEnabled = true;
              stage.addChild(image.display);
              const mask = D.createPixelHitMask({ width: 64, height: 64, bits: new Uint8Array(512).fill(255) });
              const hit = D.enablePixelHit(image.display, { mask });
              check(stage.hitTest(85, 5) === image.display, 'pixel mask');
              for (let i = 0; i < 6; i++) await frame();
              check(cache.hits > 0, 'cache: ' + cache.reason);
              D.setZIndex(red, -1);
              await image.draw(root);
              check(hit.reason === 'stale-mask', 'stale mask');
              hit.dispose();
              const rebound = D.enablePixelHit(image.display, { mask });
              check(stage.hitTest(85, 5) === image.display, 'fresh mask');
              await frame();
              const peak = status();
              image.dispose();
              root.dispose();
              red.dispose();
              blue.dispose();
              stop();
              rebound.dispose();
              cache.dispose();
              await host.whenIdle();
              check(entered === 1 && left === 1 && hit.state === 'disposed' && cache.state === 'disposed', 'lifecycle');
              check(status().residentBytes === 0 && host.getStatus().pendingFrames === 0, 'tail leak');
              const elapsed = performance.now() - start;
              rounds.push({
                elapsed,
                peak,
                hits: cache.hits,
                heap: performance.memory?.usedJSHeapSize,
                tail: status()
              });
              if (rounds.length % 20 === 0) console.log(JSON.stringify(rounds.at(-1)));
              if (duration && elapsed < duration) await sleep(8000);
            } while (performance.now() - start < duration || rounds.length < (duration ? 100 : 2));
            evidence.rounds = rounds;
            evidence.elapsed = performance.now() - start;
          }
          if (suite === 'stress') {
            const root = sprite(0xff0000);
            root.addChild(sprite(0x0000ff, 0, 32, 64, 32));
            stage.addChild(root);
            const t = target(),
              times = [];
            for (let i = 0; i < 300; i++) {
              root.alpha = i % 2 ? 1 : 0.25;
              const begin = performance.now();
              await t.draw(root, { rect: { x: 0, y: 0, width: 1024, height: 1024 } });
              times.push(performance.now() - begin);
              check(status().residentBytes === (i === 0 ? 4194304 : 8388608), 'two buffers');
            }
            check(at(await t.readPixels(), 1024, 1, 1).join() === '255,0,0,255', 'final result');
            evidence.times = times;
            evidence.peak = status();
            t.dispose();
            const big = target(),
              extra = target();
            const options = { rect: { x: 0, y: 0, width: 2048, height: 2048 } };
            await big.draw(root, options);
            check(status().residentBytes === 16777216, '16 MiB');
            await big.draw(root, options);
            check(status().residentBytes === 33554432, '32 MiB');
            await big.draw(root, options);
            await extra.draw(root, options);
            check(status().residentBytes === 33554432 && big.state === 'ready', 'spare not reclaimed');
            const committed = extra.revision;
            await reject(extra.draw(root));
            check(
              extra.state === 'ready' && extra.revision === committed,
              'failed update destroyed its previous result'
            );
            const automatic = D.cacheAsBitmap(engine, scope, root);
            for (let i = 0; i < 7; i++) await frame();
            check(!automatic.hits && status().residentBytes === 33554432, 'over-budget cache');
            big.dispose();
            for (let i = 0; i < 8; i++) await frame();
            check(automatic.hits > 0, 'cache did not resume ' + automatic.reason);
            const urgent = target();
            await urgent.draw(root, options);
            check(
              automatic.reason === 'pressure' && extra.state === 'ready' && urgent.state === 'ready',
              'cache eviction'
            );
            urgent.dispose();
            extra.dispose();
            const before = automatic.rebuilds;
            const moving = root.getChildAt(0);
            for (let i = 0; i < 600; i++) {
              moving.x = i % 2;
              await frame();
            }
            check(automatic.rebuilds === before, 'animated subtree kept rebuilding');
            for (let i = 0; i < 8; i++) await frame();
            check(automatic.rebuilds === before + 1, 'no return to stable cache');
            evidence.dynamic = { frames: 600, rebuilds: automatic.rebuilds - before, hits: automatic.hits };
            automatic.dispose();
          }
          if (suite === 'loss') {
            const root = sprite(0xff0040),
              live = sprite(0x00ff00, 78);
            let enters = 0;
            D.observeDisplay(root, {
              addedToStage() {
                enters++;
              }
            });
            const image = target(),
              cache = D.cacheAsBitmap(engine, scope, root);
            stage.addChild(root);
            stage.addChild(live);
            await image.draw(root);
            image.display.x = 160;
            image.display.touchEnabled = true;
            stage.addChild(image.display);
            for (let n = 0; n < 6; n++) await frame();
            const losses = [];
            for (let generation = 1; generation <= 10; generation++) {
              const pending = image.draw(root).then(
                () => 'published',
                cause => cause.code || cause.message
              );
              await native.lose(generation);
              const write = await pending;
              check(image.state === 'stale', 'loss failed ' + image.state);
              check(stage.hitTest(165, 5) !== image.display, 'stale picture took input');
              await reject(image.readPixels(), 'RENDER_TARGET_STALE');
              await native.restore();
              await Promise.race([
                host.whenReady(),
                sleep(18000).then(() => {
                  throw Error('restore timeout');
                })
              ]);
              await frame();
              check(image.state === 'stale' && enters === 1, 'old generation published');
              await image.draw(root);
              const rgba = at(await image.readPixels(), 64, 1, 1);
              check(rgba.join() === '255,0,64,255', 'restore pixel ' + rgba);
              for (let f = 0; f < 5; f++) await frame();
              check(cache.state === 'ready', 'cache restore ' + cache.reason);
              losses.push({ generation, write, rgba, state: image.state, hits: cache.hits, rebuilds: cache.rebuilds });
            }
            evidence.losses = losses;
            evidence.native = native.snapshot();
            image.dispose();
            cache.dispose();
          }
          if (suite === 'pixels') {
            const rect = (x, y, width, height) => ({ x, y, width, height });
            const eq = (actual, expected, where) => check(actual.join() === expected.join(), where + ': ' + actual);
            const save = (name, value, bytes) => {
              evidence.images[name] = { width: value.width, height: value.height, bytes: [...bytes] };
            };
            const root = sprite(0xff0000, 16, 12, 64, 32),
              second = sprite(0x0000ff, 0, 32, 64, 32);
            root.addChild(second);
            let entered = 0,
              left = 0;
            D.observeDisplay(root, {
              addedToStage() {
                entered++;
              },
              removedFromStage() {
                left++;
              }
            });
            const image = target();
            const mask = D.createPixelHitMask({ width: 64, height: 64, bits: new Uint8Array(512).fill(255) });
            await reject(
              Promise.resolve().then(() => D.enablePixelHit(image.display, { mask })),
              'HIT_TEST_PIXEL_UNAVAILABLE'
            );
            const previous = status().residentBytes;
            for (const width of [NaN, Infinity, 0, -1, 2049])
              await reject(image.draw(root, { rect: rect(0, 0, width, 10) }));
            check(status().residentBytes === previous, 'invalid request allocated');
            for (const scale of [0.5, 1, 2]) {
              await image.draw(root, { rect: rect(-8, -4, 80, 72), scale });
              const bytes = await image.readPixels(),
                w = image.width;
              check(w === 80 * scale && image.height === 72 * scale, 'scaled dimensions');
              eq(at(bytes, w, 0, 0), [0, 0, 0, 0], 'clear edge');
              eq(at(bytes, w, 8 * scale, 4 * scale), [255, 0, 0, 255], 'top');
              eq(at(bytes, w, 32 * scale, 48 * scale), [0, 0, 255, 255], 'bottom');
              eq(at(bytes, w, 72 * scale, 68 * scale), [0, 0, 0, 0], 'right edge');
              save('bands-' + scale, image, bytes);
            }
            await image.draw(root, { rect: rect(0, 0, 3.25, 3.25) });
            check(image.width === 4 && image.height === 4, 'backing extent');
            eq(at(await image.readPixels(), 4, 3, 3), [0, 0, 0, 0], 'fractional crop');
            stage.addChild(root);
            const before = [entered, left, engine.clock.elapsedSeconds];
            await image.draw(root);
            eq([entered, left, engine.clock.elapsedSeconds], before, 'clock or event changed');
            const hit = D.enablePixelHit(image.display, { mask });
            const stack = sprite(0xffffff, 100, 0, 128, 128);
            stack.addChild(image.display);
            const top = sprite(0x00ff00, 32, 0, 32, 64);
            stack.addChild(top);
            stage.addChild(stack);
            const captured = engine.captureSharedFrame(game.frame);
            check(captured.targetProfile === 'egret.target2d/1', 'missing target profile');
            const combined = target();
            await combined.draw(stack);
            const result = await combined.readPixels();
            eq(at(result, 128, 8, 8), [255, 0, 0, 255], 'second pass top');
            eq(at(result, 128, 8, 48), [0, 0, 255, 255], 'second pass bottom');
            eq(at(result, 128, 48, 48), [0, 255, 0, 255], 'front');
            eq(at(result, 128, 96, 96), [255, 255, 255, 255], 'background');
            save('stack', combined, result);
            await reject(image.draw(stack), 'RENDER_TARGET_FEEDBACK');
            await reject(image.draw(image.display), 'RENDER_TARGET_FEEDBACK');
            image.display.sharedMaterial = E.createSharedMaterial2D({ light: [0, 1, 0, 1] });
            await reject(combined.draw(stack), 'RENDER_TARGET_SHADER_UNSUPPORTED');
            image.display.sharedMaterial = null;
            const old = image.revision;
            const same = {
              aborted: false,
              addEventListener() {},
              removeEventListener() {
                throw Error('host signal cleanup');
              }
            };
            const guard = target();
            await guard.draw(root, { signal: same });
            check(guard.state === 'ready', 'cleanup discarded publication');
            guard.dispose();
            const foreign = await E.createEngine({
              host: {
                surface: {},
                start() {},
                stop() {},
                async close() {},
                setTimeout() {
                  return () => {};
                }
              }
            });
            try {
              const foreignRoot = foreign.createScope().use(new E.Sprite());
              await reject(image.draw(foreignRoot, { rect: rect(0, 0, 1, 1) }), 'ENGINE_MISMATCH');
            } finally {
              await foreign.dispose();
            }
            const aborted = new AbortController();
            aborted.abort();
            await reject(image.draw(root, { signal: aborted.signal }), 'RENDER_TARGET_CANCELLED');
            const cancelled = new AbortController();
            const update = image.draw(root, { signal: cancelled.signal });
            cancelled.abort();
            await reject(update);
            check(image.revision === old && image.state === 'ready', 'rejected write replaced picture');
            const cancelledSource = await game.textureFromPixels(1, 1, new Uint8Array(4).fill(255));
            const retired = scope.use(new E.Bitmap(cancelledSource));
            const release = {
              aborted: false,
              addEventListener() {
                cancelledSource.release();
              },
              removeEventListener() {}
            };
            await reject(image.draw(retired, { signal: release }));
            check(image.revision === old, 'published expired lease');
            retired.dispose();
            const lease = await game.textureFromPixels(2, 2, new Uint8Array(16).fill(255));
            const filled = sprite(null);
            filled.graphics.beginBitmapFill(lease).drawRect(0, 0, 18, 18).endFill();
            const expire = {
              aborted: false,
              addEventListener() {
                lease.release();
              },
              removeEventListener() {}
            };
            await reject(image.draw(filled, { signal: expire }), 'ASSET_LEASE_RELEASED');
            check(image.revision === old, 'published expired fill');
            filled.dispose();
            const separateMask = await game.textureFromPixels(1, 1, new Uint8Array(4).fill(255));
            const isolated = sprite(0xabcabc),
              outside = scope.use(new E.Bitmap(separateMask));
            isolated.renderEffect = { alphaMask: outside, maskRect: rect(0, 0, 64, 64) };
            await reject(image.draw(isolated, { rect: rect(0, 0, 64, 64) }), 'RENDER_TARGET_DEPENDENCY');
            isolated.dispose();
            outside.dispose();
            separateMask.release();
            const first = image.draw(root);
            await reject(image.draw(root), 'RENDER_TARGET_PENDING');
            await first;
            check(hit.reason === 'stale-mask', 'mask retained old revision');
            await reject(Promise.resolve().then(() => host.renderSharedFrame(captured)));
            await reject(
              Promise.resolve().then(() => host.renderSharedFrame({ ...captured, targetProfile: 'egret.target2d/99' }))
            );
            await frame();
            check(host.getStatus().state === 'active', 'stale reference poisoned the Host');
            const transparent = sprite(0xff0000, 0, 0, 64, 64, 0.5);
            await image.draw(transparent);
            const one = at(await image.readPixels(), 64, 8, 8);
            check(one[0] >= 254 && one[1] === 0 && Math.abs(one[3] - 128) <= 1, 'straight ' + one);
            const nested = target();
            await nested.draw(image.display);
            eq(at(await nested.readPixels(), 64, 8, 8), one, 'double premultiply');
            const v = sprite(0xff0000, 0, 0, 64, 64);
            v.addChild(sprite(0xff0000, 0, 0, 64, 64));
            v.alpha = 0.5;
            await nested.draw(v);
            const overlap = at(await nested.readPixels(), 64, 8, 8);
            check(Math.abs(overlap[3] - 191) <= 1, 'group opacity ' + overlap);
            evidence.alpha = { one, overlap };
            const shirt = await game.textureFromPixels(
              2,
              2,
              new Uint8Array(new Uint32Array([0xff0000ff, 0xffff0000, 0xff0000ff, 0xffff0000]).buffer)
            );
            const doll = sprite(null, 300, 20),
              group = sprite(0x00ff00),
              stencil = sprite(null);
            stencil.graphics.beginFill(0xffffff).drawCircle(32, 32, 27).endFill();
            group.renderEffect = { shapeMask: stencil };
            doll.addChild(group);
            doll.addChild(stencil);
            const part = scope.use(new E.Bitmap(shirt));
            part.sourceRect = rect(1, 0, 1, 2);
            part.scaleX = 6;
            part.scaleY = 4;
            part.x = 5;
            part.y = 12;
            doll.addChild(part);
            const mesh = scope.use(
              new E.Mesh2D(
                shirt,
                E.createTexturedGeometry2D({
                  positions: new Float64Array([12, 12, 22, 12, 12, 22]),
                  uvs: new Float64Array([0, 0, 1, 0, 0, 1]),
                  lightColors: new Float64Array(12).fill(1),
                  indices: new Uint32Array([0, 1, 2])
                })
              )
            );
            doll.addChild(mesh);
            const label = await game.createLabel({ size: 16, color: 0xffffff });
            label.text = '76';
            await label.ready;
            label.display.x = 21;
            label.display.y = 31;
            doll.addChild(label.display);
            const capture = { rect: rect(0, 0, 64, 64) };
            await nested.draw(doll, capture);
            const detached = await nested.readPixels();
            eq(at(detached, 64, 1, 1), [0, 0, 0, 0], 'mask outside');
            eq(at(detached, 64, 32, 30), [0, 255, 0, 255], 'mask inside');
            stage.addChild(doll);
            doll.scaleX = 0;
            doll.anchorOffsetX = 9;
            await nested.draw(doll, capture);
            const live = await nested.readPixels();
            check(
              detached.every((v, i) => v === live[i]),
              'attached and detached differ'
            );
            save('outfit', nested, live);
            group.renderEffect = { shapeMask: sprite(0xffffff) };
            await reject(nested.draw(doll, capture), 'RENDER_TARGET_DEPENDENCY');
            group.renderEffect = undefined;
            const filter = sprite(0xff0000, 0, 0, 24, 24);
            filter.renderEffect = { blurRadius: 2 };
            await reject(nested.draw(filter), 'RENDER_TARGET_BOUNDS');
            await nested.draw(filter, { rect: rect(-4, -4, 32, 32) });
            check(at(await nested.readPixels(), 32, 16, 16)[0] === 255, 'blur center');
            const S = await import('/packages/engine/dist/web/shader2d.js');
            const shader = S.createShader2D({
              name: 'turn',
              fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color.brga; }'
            });
            const custom = sprite(0xff0000);
            custom.material = S.createShaderMaterial2D(scope, { shader });
            await reject(nested.draw(custom, capture), 'RENDER_TARGET_DEPENDENCY');
            await shader.ready;
            await nested.draw(custom, capture);
            eq(at(await nested.readPixels(), 64, 8, 8), [0, 255, 0, 255], 'shader');
            const art = await game.textureFromPixels(1, 1, new Uint8Array(4).fill(255));
            const painted = S.createShader2D({
              name: 'art',
              textures: { art: { filter: 'nearest' } },
              fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(art, uv); }'
            });
            custom.material = S.createShaderMaterial2D(scope, { shader: painted, textures: { art } });
            await painted.ready;
            await nested.draw(custom, capture);
            const prior = nested.revision;
            const forget = {
              aborted: false,
              addEventListener() {
                art.release();
              },
              removeEventListener() {}
            };
            await reject(nested.draw(custom, { ...capture, signal: forget }), 'RENDER_TARGET_DEPENDENCY');
            await reject(nested.draw(custom, capture), 'RENDER_TARGET_DEPENDENCY');
            check(nested.revision === prior, 'missing shader image was published');
            const doomed = target();
            await doomed.draw(root);
            const pending = doomed.readPixels();
            doomed.display.dispose();
            await reject(pending);
            check(doomed.state === 'disposed', 'borrowed node kept resources');
            const closing = target(),
              late = closing.draw(root);
            closing.dispose();
            await reject(late);
            check(closing.state === 'disposed', 'late close');
            root.dispose();
            stack.dispose();
            doll.dispose();
            image.dispose();
            combined.dispose();
            nested.dispose();
            await host.whenIdle();
            const backing = canvas.width;
            const mirror = new OffscreenCanvas(backing, canvas.height).getContext('2d', { willReadFrequently: true });
            async function snap() {
              const f = game.drawFrame(game.frame);
              check(f, 'frame dropped');
              mirror.clearRect(0, 0, backing, canvas.height);
              mirror.drawImage(canvas, 0, 0);
              const data = mirror.getImageData(0, 0, backing, canvas.height).data;
              await sleep(0);
              await host.whenIdle();
              return data;
            }
            const panel = sprite(null, 2, 4),
              partA = sprite(0x00ff00),
              partB = sprite(0xff0000);
            partA.touchEnabled = true;
            partB.touchEnabled = true;
            panel.addChild(partA);
            panel.addChild(partB);
            stage.addChild(panel);
            const page = await game.createWritableTexture(8, 8);
            page.value.write(rect(0, 0, 8, 8), new Uint8Array(256).fill(255));
            const bitmap = scope.use(new E.Bitmap(page));
            bitmap.x = 72;
            bitmap.scaleX = bitmap.scaleY = 4;
            panel.addChild(bitmap);
            const other = sprite(0xff00ff, 256, 4);
            stage.addChild(other);
            const neighbor = scope.use(new E.Bitmap(page));
            neighbor.sourceRect = rect(4, 4, 4, 4);
            other.addChild(neighbor);
            D.setSortableChildren(panel, true);
            D.setZIndex(partA, 1);
            const baseline = await snap();
            const cached = D.cacheAsBitmap(engine, scope, panel);
            const independent = D.cacheAsBitmap(engine, scope, other);
            for (let i = 0; i < 8; i++) engine.captureSharedFrame(game.frame);
            await sleep(0);
            await host.whenIdle();
            check(!cached.rebuilds && !independent.rebuilds && !cached.hits, 'capture submitted cache work');
            for (let i = 0; i < 8; i++) await frame();
            const stable = await snap();
            check(!engine.captureSharedFrame(game.frame).targetProfile, 'captured transient cache reference');
            check(cached.hits && independent.hits, 'cold cache ' + cached.reason + '/' + independent.reason);
            let unequal = 0;
            for (let i = 0; i < stable.length; i++) if (stable[i] !== baseline[i]) unequal++;
            check(unequal === 0, 'cache differs ' + unequal);
            check(stage.hitTest(5, 8) === partA, 'cache broke hit testing');
            const counts = [cached.rebuilds, independent.rebuilds];
            const pixel = bytes => at(bytes, backing, 5 * ratio, 8 * ratio);
            eq(pixel(stable), [0, 255, 0, 255], 'initial cache');
            D.setZIndex(partA, -1);
            check(stage.hitTest(5, 8) === partB, 'z before drawing');
            partA.y = 1;
            const words = await game.createLabel({ size: 14, color: 0xffffff });
            words.text = 'shop';
            await words.ready;
            words.display.y = 70;
            panel.addChild(words.display);
            eq(pixel(await snap()), [255, 0, 0, 255], 'stale z');
            for (let i = 0; i < 6; i++) await frame();
            check(cached.rebuilds === counts[0] + 1 && independent.rebuilds === counts[1], 'coalescing');
            page.value.write(rect(0, 0, 2, 2), new Uint8Array(new Uint32Array(4).fill(0xffff0000).buffer));
            const changed = await snap();
            eq(at(changed, backing, 76 * ratio, 6 * ratio), [0, 0, 255, 255], 'stale atlas');
            check(independent.rebuilds === counts[1] && independent.reason === 'hit', 'unrelated cache missed');
            for (let i = 0; i < 5; i++) await frame();
            const beforeMove = cached.rebuilds;
            panel.x += 2;
            await frame();
            check(cached.reason === 'hit' && beforeMove === cached.rebuilds, 'integer movement');
            panel.alpha = 0.5;
            const faded = await snap();
            check(cached.reason === 'transform', 'alpha not bypassed');
            cached.dispose();
            const direct = await snap();
            check(
              faded.every((v, i) => direct[i] === v),
              'faded differs'
            );
            panel.alpha = 1;
            const again = D.cacheAsBitmap(engine, scope, panel);
            const inner = D.cacheAsBitmap(engine, scope, partA);
            for (let i = 0; i < 6; i++) await frame();
            check(again.reason === 'nested' && inner.hits > 0, 'nested cache');
            inner.dispose();
            panel.x += 0.25;
            await frame();
            check(again.reason === 'subpixel', 'subpixel');
            panel.x -= 0.25;
            panel.rotation = 8;
            await frame();
            check(again.reason === 'transform', 'rotation');
            panel.rotation = 0;
            for (let i = 0; i < 6; i++) await frame();
            check(again.hits > 0, 'stability');
            const stats = { hits: again.hits, rebuilds: again.rebuilds, independent: independent.rebuilds, unequal };
            again.refresh();
            await frame();
            check(again.rebuilds === stats.rebuilds + 1, 'manual refresh');
            page.release();
            await reject(
              Promise.resolve().then(() => engine.renderSharedFrame(game.frame)),
              'ASSET_LEASE_RELEASED'
            );
            await reject(
              Promise.resolve().then(() => engine.captureSharedFrame(game.frame)),
              'ASSET_LEASE_RELEASED'
            );
            evidence.cache = stats;
            panel.dispose();
            other.dispose();
            again.dispose();
            independent.dispose();
          }
          if (suite === 'edge' || suite === 'loop') {
            const panel = sprite(0xff3300, 0, 0, 33, 8);
            stage.addChild(panel);
            const mirror = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', {
              willReadFrequently: true
            });
            const snap = async () => {
              game.drawFrame(game.frame);
              mirror.clearRect(0, 0, canvas.width, canvas.height);
              mirror.drawImage(canvas, 0, 0);
              const bytes = mirror.getImageData(0, 0, canvas.width, canvas.height).data;
              await sleep(0);
              await host.whenIdle();
              return bytes;
            };
            const base = await snap();
            const cache = D.cacheAsBitmap(engine, scope, panel);
            for (let n = 0; n < 7; n++) await frame();
            const picture = await snap();
            const diff = picture.reduce((n, value, i) => n + Number(base[i] !== value), 0);
            evidence.fractional = { diff, hits: cache.hits, backing: canvas.width };
            check(!diff && cache.hits, 'fractional DPR cache differences: ' + diff + ' ' + cache.reason);
            if (suite === 'loop') {
              const wait = async test => {
                for (let n = 0; n < 200; n++) {
                  if (test()) return;
                  await sleep(15);
                }
                throw Error('game loop timeout ' + JSON.stringify(draws.slice(-5)));
              };
              const count = () => draws.filter(v => v === 'submitted').length;
              const start = cache.hits;
              game.invalidate();
              game.loop.start();
              await wait(() => cache.hits > start && count() > 0);
              await sleep(200);
              const paused = count();
              await sleep(180);
              check(paused === count(), 'idle panel did not sleep');
              panel.x = 2;
              await wait(() => count() > paused);
              const first = count();
              const pic = target();
              await pic.draw(panel);
              stage.addChild(pic.display);
              await wait(() => count() > first);
              const visible = count();
              await pic.draw(panel);
              await wait(() => count() > visible);
              game.loop.stop();
              evidence.loop = { paused, first, visible, final: count(), hits: cache.hits };
              pic.dispose();
            }
            cache.dispose();
          }
          if (suite === 'dense') {
            const panel = sprite(0x00ccaa);
            stage.addChild(panel);
            const cache = D.cacheAsBitmap(engine, scope, panel);
            for (let i = 0; i < 7; i++) await frame();
            const start = cache.hits;
            check(start > 0, 'no cache');
            const bulk = sprite(null);
            bulk.graphics.beginFill(0x888888);
            for (let i = 0; i < 65535; i++) bulk.graphics.drawRect(i % 512, Math.floor(i / 512), 1, 1);
            bulk.graphics.endFill();
            stage.addChildAt(bulk, 0);
            const full = engine.renderSharedFrame(game.frame);
            await host.whenIdle();
            check(full.commands.length === 65536 && !full.targetProfile && cache.hits === start, 'command boundary');
            stage.setChildIndex(panel, 0);
            const reverse = engine.renderSharedFrame(game.frame);
            await host.whenIdle();
            check(
              reverse.commands.length === 65536 && !reverse.targetProfile && cache.hits === start,
              'early cache admission'
            );
            bulk.dispose();
            cache.dispose();
            panel.dispose();
            const lease = await game.createWritableTexture(128, 64);
            const add = i => {
              const b = scope.use(new E.Bitmap(lease));
              b.sourceRect = { x: i % 128, y: Math.floor(i / 128), width: 1, height: 1 };
              stage.addChild(b);
              return b;
            };
            const first = add(0),
              hint = D.cacheAsBitmap(engine, scope, first);
            for (let i = 0; i < 7; i++) await frame();
            const before = hint.hits;
            check(before > 0, 'no image cache');
            for (let i = 1; i < 4096; i++) add(i);
            const allowed = engine.renderSharedFrame(game.frame);
            await host.whenIdle();
            check(allowed.regions.length === 4096 && hint.hits === before, 'atlas region limit');
            const extra = add(4096);
            await reject(
              Promise.resolve().then(() => engine.renderSharedFrame(game.frame)),
              'FRAME_IMAGE_BUDGET'
            );
            extra.dispose();
            hint.dispose();
            await frame();
            evidence.dense = {
              commands: full.commands.length,
              reversed: reverse.commands.length,
              regions: allowed.regions.length
            };
          }
          await host.whenIdle();
          evidence.final = status();
          evidence.counters = D.getDisplayTextureStats(engine);
          check(!evidence.counters.pendingWrites && !evidence.counters.residentBytes, 'ledger not empty');
          check(!evidence.final.residentBytes && !evidence.final.pendingLayers, 'target leak');
          check(!errors.length, JSON.stringify(errors));
          return evidence;
        } finally {
          native?.closing();
          await game.dispose();
          if (native) evidence.closed = await native.close();
        }
      },
      { backend, blendSpace, ratio, suite }
    );
    for (const [name, { width, height, bytes }] of Object.entries(result.images)) {
      const png = new PNG({ width, height });
      png.data = Buffer.from(bytes);
      await writeFile(path.join(out, [backend, blendSpace, ratio, name].join('-') + '.png'), PNG.sync.write(png));
    }
    delete result.images;
    Object.assign(row, result);
    assert.deepEqual(row.failures, []);
    console.log(backend, blendSpace, ratio, suite, 'PASS');
  } catch (cause) {
    row.failures.push(cause.stack);
    console.error(cause.message);
    process.exitCode = 1;
  } finally {
    await page.close();
  }
}
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-webgpu'] });
  report.browser = browser.version();
  const session = await browser.newBrowserCDPSession();
  report.gpus = (await session.send('SystemInfo.getInfo')).gpu.devices.map(d => d.deviceString);
  await session.detach();
  if (suite === 'soak') await Promise.all(['webgl2', 'webgpu'].map(b => verify(b, 'linear', 1)));
  else
    for (const backend of ['webgl2', 'webgpu']) {
      for (const space of suite === 'pixels' ? ['linear', 'srgb'] : ['linear'])
        for (const ratio of suite === 'pixels' ? [1, 2] : suite === 'edge' ? [1.75, 1.2] : [1])
          await verify(backend, space, ratio);
    }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
