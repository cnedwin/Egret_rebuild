// SPDX-License-Identifier: Apache-2.0
// Browser acceptance for touch controls a game takes away, with a finger on them or not. A button, a fixed stick and
// a floating stick are removed in `update`, or ended or taken off the stage between two steps; each time the key or
// the stick is let go, the page gets no error, the loop goes on, and controls made afterwards work. Fingers are
// Chromium's injected touches.
//
//   node examples/play/verify-touch-removed.mjs <absolute Playwright index.mjs> <new absolute output directory>
//     <absolute Chromium executable> [webgl2|webgpu]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFloatingStickServer, route } from './verify-floating-stick.mjs';

const WIDTH = 320,
  HEIGHT = 180;
// Where the controls of the cases stand on the stage, and two places that belong to none of them.
const A = { x: 50, y: 50, radius: 24, key: 'space' },
  B = { x: 130, y: 50, radius: 24, key: 'z' },
  C = { x: 210, y: 50, radius: 24, key: 'x' },
  STICK = { x: 70, y: 125, radius: 40 },
  FLOATING = { radius: 40, area: { x: 170, y: 80, width: 140, height: 90 } },
  PUSHED = { x: 110, y: 125 },
  FIELD = { x: 230, y: 125 },
  ELSEWHERE = { x: 130, y: 160 };

/** Runs every case on a page that has the Play import map. `page` gives `evaluate` and `touch`, as a phone can. */
export async function verifyTouchRemoved(page, backend = 'webgl2') {
  await page.evaluate(
    async ([backend, width, height]) => {
      const { play } = await import('@egret/engine/play');
      document.body.style.cssText = 'margin:20px;overflow:hidden;touch-action:none;background:#24303a';
      const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
      // What the page itself is told of: an error no listener caught, as one thrown in a pointer listener is.
      const pageErrors = [];
      const told = event =>
        pageErrors.push(String(event.error?.code ?? event.reason?.code ?? event.message ?? event.reason));
      window.addEventListener('error', told);
      window.addEventListener('unhandledrejection', told);
      let current;
      globalThis.__egretTouchRemovedFixture = {
        /** Starts a game whose setup makes the controls of `spec`: a stick, a floating stick, or buttons by name. */
        async open(spec) {
          pageErrors.length = 0;
          const canvas = document.createElement('canvas');
          canvas.style.cssText = 'display:block;width:' + width + 'px;height:' + height + 'px';
          document.body.append(canvas);
          const faults = [],
            jobs = [],
            seen = [],
            made = {};
          let updates = 0,
            turns = 0,
            modal;
          const make = (g, name, options) => {
            made[name] =
              name === 'stick'
                ? g.touchStick({ ...options, always: true })
                : name === 'floating'
                  ? g.touchStick({ radius: options.radius, floating: { area: options.area } })
                  : g.touchButton(name, { ...options, always: true });
          };
          const game = await play({
            canvas,
            width,
            height,
            backend,
            audio: false,
            background: 0x10212d,
            onError: error => faults.push(String(error?.code ?? error?.message ?? error)),
            setup(g) {
              for (const [name, options] of Object.entries(spec)) make(g, name, options);
            },
            update(dt, g) {
              updates++;
              for (const job of jobs.splice(0)) job(g);
            },
            // A turn of the loop is over: its update, what it removed and its frame.
            afterFrame() {
              turns++;
            }
          });
          const keys = () => ({
            space: game.keys.down('space'),
            z: game.keys.down('z'),
            x: game.keys.down('x'),
            axis: { ...game.keys.axis() }
          });
          // Added after the game's own listeners, so each reads what the game left as it handled that event.
          const after = event => {
            if (event.pointerType === 'touch') seen.push({ type: event.type, ...keys() });
          };
          for (const type of types) window.addEventListener(type, after);
          current = { canvas, game, faults, jobs, seen, made, make, keys, after, counts: () => ({ updates, turns }) };
          current.modal = {
            open: () => {
              modal = game.show({ modal: true, root: { type: 'panel', width: 160, height: 60, anchor: 'center' } });
            },
            close: () => modal.close()
          };
        },
        bounds() {
          const box = current.canvas.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        },
        /** In the next update: `game.remove` of a control or of a stick's knob, or one more control. */
        inUpdate(action, name, options) {
          const { jobs, made, make } = current;
          jobs.push(g => {
            if (action === 'remove') g.remove(made[name]);
            else if (action === 'removeKnob') g.remove(made[name].getChildAt(0));
            else make(g, name, options);
          });
        },
        /** At the next pointer event of a kind, before the game hears of it: ends a control, or `game.remove`s it. */
        before(type, action, name) {
          const { game, made } = current;
          const act = event => {
            if (event.pointerType !== 'touch') return;
            window.removeEventListener(type, act, true);
            if (action === 'remove') game.remove(made[name]);
            else made[name].dispose();
          };
          window.addEventListener(type, act, true);
        },
        /** Takes a control off the stage without ending it, and puts it back where it was. */
        takeOff(name) {
          const node = current.made[name];
          current.home = node.parent;
          current.home.removeChild(node);
        },
        putBack(name) {
          current.home.addChild(current.made[name]);
        },
        /** Ends a control and starts the game again, with no step between the two. */
        async endAndRestart(name) {
          current.made[name].dispose();
          await current.game.restart();
        },
        openModal: () => current.modal.open(),
        closeModal: () => current.modal.close(),
        /** Waits for whole turns of the game's loop; a loop that has stopped is waited for two seconds of frames. */
        turns: count =>
          new Promise(resolve => {
            const { counts } = current,
              end = counts().turns + count;
            let frames = 0;
            const next = () => (counts().turns >= end || ++frames > 120 ? resolve() : requestAnimationFrame(next));
            requestAnimationFrame(next);
          }),
        state() {
          const { game, faults, seen, made, keys, counts } = current;
          const floating = made.floating;
          return {
            ...keys(),
            loop: game.browser.loop.state,
            ...counts(),
            faults: [...faults],
            pageErrors: [...pageErrors],
            visible: Object.fromEntries(
              Object.entries(made).map(([name, node]) => [name, !node.isDisposed && node.visible])
            ),
            ended: Object.fromEntries(Object.entries(made).map(([name, node]) => [name, node.isDisposed])),
            centre: floating === undefined || floating.isDisposed ? null : { x: floating.x, y: floating.y },
            last: seen.at(-1) ?? null
          };
        },
        async close() {
          const { canvas, game, after } = current;
          current = undefined;
          for (const type of types) window.removeEventListener(type, after);
          try {
            await game.dispose();
          } finally {
            canvas.remove();
          }
        }
      };
    },
    [backend, WIDTH, HEIGHT]
  );
  const call = (name, ...args) =>
    page.evaluate(([name, args]) => globalThis.__egretTouchRemovedFixture[name](...args), [name, args]);
  // What was asked of the next update is done, and what it removed has ended, when two more turns are over.
  const settle = () => call('turns', 2);
  const touch = async (type, ...touchPoints) => {
    await page.touch(type, touchPoints);
    await settle();
  };
  const near = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 0.07, actual + ' differs from ' + expected);
  const neutral = state => {
    near(state.axis.x, 0);
    near(state.axis.y, 0);
  };
  // No error reached `onError` or the page, and the loop runs.
  const quiet = state => {
    assert.deepEqual(state.faults, []);
    assert.deepEqual(state.pageErrors, []);
    assert.equal(state.loop, 'running');
  };
  const report = { backend, cases: [] };
  /** One case: a game with the controls of `spec`, and the checks of `body`, each kept with the state it read. */
  const scenario = async (name, spec, body) => {
    const row = { name, status: 'INCOMPLETE', checkpoints: {} };
    report.cases.push(row);
    try {
      await call('open', spec);
      await settle();
      const box = await call('bounds');
      const at = (place, id) => ({
        x: box.x + (place.x / WIDTH) * box.width,
        y: box.y + (place.y / HEIGHT) * box.height,
        id
      });
      const check = async (label, test) => {
        const state = await call('state');
        try {
          test(state);
        } catch (cause) {
          throw Error(label + ': ' + JSON.stringify(state), { cause });
        }
        row.checkpoints[label] = state;
      };
      const goesOn = async label => {
        const before = await call('state');
        await call('turns', 4);
        await check(label, state => {
          quiet(state);
          assert.ok(state.turns >= before.turns + 4 && state.updates > before.updates, 'no update ran');
        });
      };
      await body({ at, check, goesOn });
      row.status = 'PASS';
    } catch (error) {
      row.status = 'FAIL';
      row.failure = String(error.stack ?? error);
      if (error.cause) row.cause = String(error.cause.stack ?? error.cause);
    } finally {
      await page.touch('touchCancel', []).catch(() => {});
      await call('close').catch(error => {
        row.status = 'FAIL';
        row.failure ??= 'the game did not close: ' + String(error.stack ?? error);
      });
    }
  };

  await scenario(
    'a button removed in update while a finger holds it lets its key go, and another finger keeps its button',
    { A, B },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(A, 1));
      await touch('touchStart', at(A, 1), at(B, 2));
      await check('two fingers hold two keys', state => {
        quiet(state);
        assert.deepEqual([state.space, state.z], [true, true]);
      });
      await call('inUpdate', 'remove', 'A');
      await settle();
      await check('removing the held button lets its key go and leaves the other held', state => {
        quiet(state);
        assert.equal(state.ended.A, true);
        assert.deepEqual([state.space, state.z], [false, true]);
      });
      await touch('touchEnd', at(A, 1));
      await check('the finger of the removed button lifts without an error', state => {
        quiet(state);
        assert.deepEqual([state.space, state.z], [false, true]);
      });
      await touch('touchEnd');
      await check('the other finger lifts and lets its key go', state => {
        quiet(state);
        assert.deepEqual([state.space, state.z], [false, false]);
      });
      await call('inUpdate', 'make', 'C', C);
      await settle();
      await check('a button made in a later update is shown', state => {
        quiet(state);
        assert.equal(state.visible.C, true);
      });
      await touch('touchStart', at(C, 3));
      await check('the later button holds its key', state => assert.equal(state.x, true));
      await touch('touchEnd');
      await check('and lets it go', state => assert.equal(state.x, false));
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a fixed stick removed in update while a finger drags it comes back',
    { stick: STICK },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(STICK, 1));
      await touch('touchMove', at(PUSHED, 1));
      await check('the finger pushes the stick', state => {
        quiet(state);
        near(state.axis.x, 1);
        near(state.axis.y, 0);
      });
      await call('inUpdate', 'remove', 'stick');
      await settle();
      await check('removing the dragged stick puts it back', state => {
        quiet(state);
        assert.equal(state.ended.stick, true);
        neutral(state);
      });
      await touch('touchMove', at({ x: 120, y: 140 }, 1));
      await check('the finger moves on without an error', state => {
        quiet(state);
        neutral(state);
      });
      await touch('touchEnd');
      await check('and lifts without one', state => {
        quiet(state);
        neutral(state);
      });
      await call('inUpdate', 'make', 'stick', STICK);
      await settle();
      await touch('touchStart', at(STICK, 2));
      await touch('touchMove', at(PUSHED, 2));
      await check('a stick made in a later update is pushed', state => {
        quiet(state);
        near(state.axis.x, 1);
      });
      await touch('touchEnd');
      await check('and comes back', neutral);
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'the knob of a fixed stick removed in update while a finger drags it lets the stick go',
    { stick: STICK },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(STICK, 1));
      await touch('touchMove', at(PUSHED, 1));
      await check('the finger pushes the stick', state => near(state.axis.x, 1));
      await call('inUpdate', 'removeKnob', 'stick');
      await settle();
      await check('removing the knob puts the stick back', state => {
        quiet(state);
        neutral(state);
      });
      await touch('touchMove', at({ x: 120, y: 140 }, 1));
      await check('the finger moves on without an error', state => {
        quiet(state);
        neutral(state);
      });
      await touch('touchEnd');
      await touch('touchStart', at(STICK, 2));
      await touch('touchMove', at(PUSHED, 2));
      await check('a fresh finger on what is left of it pushes nothing', state => {
        quiet(state);
        neutral(state);
      });
      await touch('touchEnd');
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a floating stick removed in update while a finger drags it comes back',
    { floating: FLOATING },
    async ({ at, check, goesOn }) => {
      const start = at(FIELD, 1);
      await touch('touchStart', start);
      await touch('touchMove', { ...start, x: start.x + 30 });
      await check('the finger steers from where it landed', state => {
        quiet(state);
        assert.equal(state.visible.floating, true);
        assert.ok(state.axis.x > 0.1);
      });
      await call('inUpdate', 'remove', 'floating');
      await settle();
      await check('removing the steering stick puts it back', state => {
        quiet(state);
        assert.equal(state.ended.floating, true);
        neutral(state);
      });
      await touch('touchMove', { ...start, x: start.x + 44 });
      await check('the finger moves on without an error', state => {
        quiet(state);
        neutral(state);
      });
      await touch('touchEnd');
      await call('inUpdate', 'make', 'floating', FLOATING);
      await settle();
      const fresh = at(FIELD, 2);
      await touch('touchStart', fresh);
      await touch('touchMove', { ...fresh, x: fresh.x + 30 });
      await check('a floating stick made in a later update steers', state => {
        quiet(state);
        assert.ok(state.axis.x > 0.1);
      });
      await touch('touchEnd');
      await check('and comes back', neutral);
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a modal view opens and closes after a held button was removed',
    { A, B },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(A, 1));
      await touch('touchStart', at(A, 1), at(B, 2));
      await call('inUpdate', 'remove', 'A');
      await settle();
      await call('openModal');
      await settle();
      await check('the view opens without an error, hides the button left and lets both keys go', state => {
        quiet(state);
        assert.equal(state.visible.B, false);
        assert.deepEqual([state.space, state.z], [false, false]);
      });
      await call('closeModal');
      await settle();
      await check('the button left comes back when the view closes', state => {
        quiet(state);
        assert.equal(state.visible.B, true);
      });
      await touch('touchEnd');
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a button removed while no finger is on it, then another button',
    { A },
    async ({ at, check, goesOn }) => {
      await call('inUpdate', 'remove', 'A');
      await settle();
      await call('inUpdate', 'make', 'B', B);
      await settle();
      await check('the other button is made without an error', state => {
        quiet(state);
        assert.deepEqual([state.ended.A, state.visible.B], [true, true]);
      });
      await touch('touchStart', at(A, 1));
      await check('a finger where the removed button was holds no key', state => assert.equal(state.space, false));
      await touch('touchEnd');
      await touch('touchStart', at(B, 2));
      await check('the other button holds its key', state => assert.equal(state.z, true));
      await touch('touchEnd');
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a stick removed while no finger is on it, then a modal view',
    { stick: STICK, B },
    async ({ check, goesOn }) => {
      await call('inUpdate', 'remove', 'stick');
      await settle();
      await call('openModal');
      await settle();
      await check('the view opens without an error and hides the button', state => {
        quiet(state);
        assert.deepEqual([state.ended.stick, state.visible.B], [true, false]);
      });
      await call('closeModal');
      await settle();
      await check('the button comes back when the view closes', state => {
        quiet(state);
        assert.equal(state.visible.B, true);
      });
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a button ended between two steps: the lift of its finger lets its key go',
    { A },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(A, 1));
      await check('the finger holds the key', state => assert.equal(state.space, true));
      await call('before', 'pointerup', 'end', 'A');
      await touch('touchEnd');
      await check('the key was let go as the lift was handled, without an error', state => {
        quiet(state);
        assert.equal(state.ended.A, true);
        assert.deepEqual([state.last.type, state.last.space], ['pointerup', false]);
        assert.equal(state.space, false);
      });
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a fixed stick ended between two steps: the move of its finger puts it back',
    { stick: STICK },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(STICK, 1));
      await touch('touchMove', at(PUSHED, 1));
      await check('the finger pushes the stick', state => near(state.axis.x, 1));
      await call('before', 'pointermove', 'end', 'stick');
      await touch('touchMove', at({ x: 115, y: 130 }, 1));
      await check('the stick came back as the move was handled, without an error', state => {
        quiet(state);
        assert.equal(state.ended.stick, true);
        assert.equal(state.last.type, 'pointermove');
        neutral(state.last);
        neutral(state);
      });
      await touch('touchEnd');
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a button ended between two steps: a second finger landing elsewhere lets its key go',
    { A },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(A, 1));
      await check('the finger holds the key', state => assert.equal(state.space, true));
      await call('before', 'pointerdown', 'end', 'A');
      await touch('touchStart', at(A, 1), at(ELSEWHERE, 2));
      await check('the key was let go as the second finger landed, without an error', state => {
        quiet(state);
        assert.equal(state.ended.A, true);
        assert.deepEqual([state.last.type, state.last.space], ['pointerdown', false]);
        assert.equal(state.space, false);
      });
      await touch('touchEnd');
      await check('both fingers lift and the key stays up', state => {
        quiet(state);
        assert.equal(state.space, false);
      });
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a fixed stick ended between two steps: a second finger landing in the area of a floating stick steers',
    { stick: STICK, floating: FLOATING },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(STICK, 1));
      await touch('touchMove', at(PUSHED, 1));
      await check('the finger pushes the fixed stick', state => near(state.axis.x, 1));
      await call('before', 'pointerdown', 'end', 'stick');
      const start = at(FIELD, 2);
      await touch('touchStart', at(PUSHED, 1), start);
      await check('the fixed stick came back and the floating stick starts under the second finger', state => {
        quiet(state);
        assert.equal(state.ended.stick, true);
        assert.equal(state.last.type, 'pointerdown');
        neutral(state.last);
        assert.equal(state.visible.floating, true);
        near(state.centre.x, FIELD.x);
        near(state.centre.y, FIELD.y);
      });
      await touch('touchMove', at(PUSHED, 1), { ...start, x: start.x + 30 });
      await check('the second finger steers', state => {
        quiet(state);
        assert.ok(state.axis.x > 0.1 && state.axis.x < 0.9);
      });
      await touch('touchEnd');
      await check('both fingers lift and the stick comes back', state => {
        quiet(state);
        neutral(state);
      });
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a button removed between two steps takes no touch that lands before it ends',
    { A },
    async ({ at, check, goesOn }) => {
      await call('before', 'pointerdown', 'remove', 'A');
      await touch('touchStart', at(A, 1));
      await check('the finger landed where the button had been taken off the stage, and holds no key', state => {
        quiet(state);
        assert.deepEqual([state.last.type, state.last.space], ['pointerdown', false]);
        assert.deepEqual([state.ended.A, state.space], [true, false]);
      });
      await touch('touchEnd');
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a button the game takes off the stage without ending it takes no touch, and takes one again when put back',
    { A },
    async ({ at, check, goesOn }) => {
      await call('takeOff', 'A');
      await settle();
      await touch('touchStart', at(A, 1));
      await check('a finger where the button was holds no key', state => {
        quiet(state);
        assert.deepEqual([state.ended.A, state.space], [false, false]);
      });
      await touch('touchEnd');
      await call('putBack', 'A');
      await settle();
      await touch('touchStart', at(A, 2));
      await check('the button put back holds its key', state => {
        quiet(state);
        assert.equal(state.space, true);
      });
      await touch('touchEnd');
      await check('and lets it go', state => assert.equal(state.space, false));
      await goesOn('the loop goes on');
    }
  );

  await scenario(
    'a game started again after a held button ended lets its key go',
    { A },
    async ({ at, check, goesOn }) => {
      await touch('touchStart', at(A, 1));
      await check('the finger holds the key', state => assert.equal(state.space, true));
      await call('endAndRestart', 'A');
      await settle();
      await check('the new round starts with the key up', state => {
        quiet(state);
        assert.equal(state.space, false);
      });
      await touch('touchEnd');
      await touch('touchStart', at(A, 2));
      await check('the button of the new round holds its key', state => {
        quiet(state);
        assert.equal(state.space, true);
      });
      await touch('touchEnd');
      await check('and lets it go', state => assert.equal(state.space, false));
      await goesOn('the loop goes on');
    }
  );

  return report;
}

async function main() {
  const [playwright, output, chrome, backend = 'webgl2'] = process.argv.slice(2);
  assert(
    [playwright, output, chrome].every(value => value && path.isAbsolute(value)),
    'Usage: node examples/play/verify-touch-removed.mjs <absolute Playwright index.mjs> <new absolute output dir> <absolute Chromium> [webgl2|webgpu]'
  );
  assert(['webgl2', 'webgpu'].includes(backend));
  await mkdir(output);
  const { server, origin } = await createFloatingStickServer();
  const receipt = { input: 'Chromium CDP-injected touch on ' + process.platform, backend, passing: false };
  let browser, context;
  try {
    const { chromium } = await import(pathToFileURL(playwright).href);
    browser = await chromium.launch({
      executablePath: chrome,
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-proxy-server',
        ...(backend === 'webgpu'
          ? [
              '--enable-unsafe-webgpu',
              '--use-webgpu-adapter=swiftshader',
              '--enable-features=Vulkan',
              '--use-vulkan=swiftshader'
            ]
          : [])
      ]
    });
    receipt.browser = browser.version();
    context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      faults = [];
    page.on('pageerror', error => faults.push(error.message));
    await page.goto(origin + route);
    const cdp = await context.newCDPSession(page);
    receipt.observations = await verifyTouchRemoved(
      {
        evaluate: (fn, arg) => page.evaluate(fn, arg),
        touch: (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
      },
      backend
    );
    receipt.pageErrors = faults;
    const failed = receipt.observations.cases.filter(row => row.status !== 'PASS');
    assert.equal(failed.length, 0, failed.length + ' of ' + receipt.observations.cases.length + ' cases failed');
    assert.deepEqual(faults, []);
    receipt.passing = true;
  } catch (error) {
    receipt.failure = String(error.stack ?? error);
    if (error.cause) receipt.cause = String(error.cause.stack ?? error.cause);
    process.exitCode = 1;
  } finally {
    await context?.close();
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    await writeFile(path.join(output, 'touch-removed.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    console.log(
      JSON.stringify({
        backend,
        passing: receipt.passing,
        browser: receipt.browser,
        failure: receipt.failure?.split('\n')[0],
        cases: (receipt.observations?.cases ?? []).map(
          row => row.status + ' ' + row.name + (row.failure ? ': ' + row.failure.split('\n')[0].slice(0, 400) : '')
        )
      })
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
