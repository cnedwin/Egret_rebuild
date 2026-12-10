// SPDX-License-Identifier: Apache-2.0
// Keeping the screen awake, through the built browser kit, against a document and a navigator the test owns and
// passes in. Nothing of the global page is replaced. It shows what is asked of the wake lock, when, and what is read
// back; whether a phone's screen then stays on is checked on the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as kit from '@egret/engine/web/kit';

const { createBrowserWakeLock } = kit;
const coded = code => error => error?.code === code;
const settled = () => new Promise(resolve => setImmediate(resolve));

/**
 * A page whose wake lock answers as the test says: `grant` gives a lock, `deny` refuses with a NotAllowedError,
 * `throw` throws at once, and `later` keeps the answer until the test gives it. Hiding the page lets every lock go,
 * as a browser does, in the order the test asks.
 */
function page({ wakeLock = true, hidden = false } = {}) {
  const world = { asked: [], answer: 'grant', held: [], later: [], listeners: new Set(), added: 0, removed: 0 };
  let visibility = hidden ? 'hidden' : 'visible';
  class Sentinel extends EventTarget {
    released = false;
    type = 'screen';
    releases = 0;
    release() {
      this.releases++;
      if (!this.released) {
        this.released = true;
        this.dispatchEvent(new Event('release'));
      }
      return Promise.resolve();
    }
  }
  const document = {
    get visibilityState() {
      return visibility;
    },
    addEventListener(type, listener) {
      assert.equal(type, 'visibilitychange');
      world.added++;
      world.listeners.add(listener);
    },
    removeEventListener(type, listener) {
      assert.equal(type, 'visibilitychange');
      world.removed++;
      world.listeners.delete(listener);
    }
  };
  const grant = () => {
    const sentinel = new Sentinel();
    world.held.push(sentinel);
    return sentinel;
  };
  const navigator = wakeLock
    ? {
        wakeLock: {
          request(type) {
            world.asked.push(type);
            if (world.answer === 'throw') throw new TypeError('the stand-in throws');
            if (world.answer === 'deny') return Promise.reject(new DOMException('refused', 'NotAllowedError'));
            if (world.answer === 'later')
              return new Promise((resolve, reject) =>
                world.later.push({
                  grant: () => resolve(grant()),
                  deny: () => reject(new DOMException('no', 'NotAllowedError'))
                })
              );
            return Promise.resolve(grant());
          }
        }
      }
    : {};
  const tell = () => {
    for (const listener of [...world.listeners]) listener();
  };
  return {
    world,
    document,
    navigator,
    live: () => world.held.filter(sentinel => !sentinel.released),
    /** Hides the page. `releaseFirst` lets the locks go before the event, as a page whose release is told first. */
    hide(releaseFirst = false) {
      visibility = 'hidden';
      if (releaseFirst) for (const sentinel of world.held) sentinel.release();
      tell();
      if (!releaseFirst) for (const sentinel of world.held) sentinel.release();
    },
    show() {
      visibility = 'visible';
      tell();
    }
  };
}

// Break caught: a name missing from the kit, or a wrong argument taken as a wish instead of refused.
test('BW01 the browser kit gives the factory, and what is not true or false, or not a page, is refused', () => {
  assert.equal(typeof createBrowserWakeLock, 'function');
  for (const options of [null, 7, 'page', { document: 5 }, { document: {} }, { navigator: 3 }])
    assert.throws(() => createBrowserWakeLock(options), coded('OPTIONS_INVALID'), JSON.stringify(options));
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  for (const on of [undefined, 1, 'yes', null, {}])
    assert.throws(() => lock.keepAwake(on), coded('OPTIONS_INVALID'), String(on));
  assert.equal(lock.status, 'off');
  assert.deepEqual(p.world.asked, []);
  assert.equal(p.world.added, 0, 'nothing is followed before it is asked for');
});

// Break caught: a page without the lock (plain HTTP, an old browser) throwing into the game, or followed for nothing.
test('BW02 a page without a wake lock reads unavailable and is not followed', async () => {
  const p = page({ wakeLock: false }),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  assert.equal(await lock.keepAwake(true), 'unavailable');
  assert.equal(lock.status, 'unavailable');
  assert.equal(p.world.added, 0);
  assert.equal(await lock.keepAwake(false), 'off');
  assert.equal(lock.status, 'off');
  const none = createBrowserWakeLock({ document: p.document, navigator: { wakeLock: { request: 'no' } } });
  assert.equal(await none.keepAwake(true), 'unavailable');
});

// Break caught: a request for every call of an update, or one asked after a promise turn and so outside the tap that
// called it.
test('BW03 asking keeps the screen awake with one request, made in the call, however often it is asked', async () => {
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  const first = lock.keepAwake(true);
  assert.deepEqual(p.world.asked, ['screen'], 'asked within the call');
  assert.equal(lock.status, 'pending');
  const second = lock.keepAwake(true);
  assert.equal(await first, 'held');
  assert.equal(await second, 'held');
  assert.equal(await lock.keepAwake(true), 'held');
  assert.equal(lock.status, 'held');
  assert.equal(p.world.asked.length, 1);
  assert.equal(p.live().length, 1);
  assert.equal(p.world.listeners.size, 1);
});

// Break caught: a lock kept after the game said it no longer wants it, or the page still followed.
test('BW04 letting go releases the lock and stops following the page; letting go again changes nothing', async () => {
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  await lock.keepAwake(true);
  assert.equal(await lock.keepAwake(false), 'off');
  assert.equal(lock.status, 'off');
  assert.equal(p.live().length, 0);
  assert.equal(p.world.listeners.size, 0);
  assert.equal(await lock.keepAwake(false), 'off');
  assert.equal(p.world.held[0].releases, 1);
  p.hide();
  p.show();
  await settled();
  assert.equal(p.world.asked.length, 1, 'a page shown again asks nothing that is not wanted');
});

// Break caught: the screen let dim for good after the player switched apps and came back, in either order of the
// release and the visibility event.
test('BW05 a hidden page holds no lock; shown again it asks once more', async () => {
  for (const releaseFirst of [false, true]) {
    const p = page(),
      lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
    await lock.keepAwake(true);
    p.hide(releaseFirst);
    assert.equal(lock.status, 'hidden');
    assert.equal(p.live().length, 0);
    await settled();
    assert.equal(p.world.asked.length, 1, 'nothing is asked of a hidden page');
    p.show();
    assert.equal(p.world.asked.length, 2);
    assert.equal(lock.status, 'pending');
    await settled();
    assert.equal(lock.status, 'held');
    assert.equal(p.live().length, 1);
    p.show();
    await settled();
    assert.equal(p.world.asked.length, 2, 'a page already holding asks nothing more');
    lock.dispose();
  }
  // Asked for while hidden, it waits for the page to be shown.
  const p = page({ hidden: true }),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  assert.equal(await lock.keepAwake(true), 'hidden');
  assert.deepEqual(p.world.asked, []);
  p.show();
  await settled();
  assert.equal(lock.status, 'held');
  assert.deepEqual(p.world.asked, ['screen']);
  // A listener of the page added before the lock's own runs first: shown again, the page is about to be asked for
  // the lock, which is not a refusal (Chrome 158 on Android and ArkWeb 7.0 both run listeners in this order).
  for (const releaseFirst of [false, true]) {
    const q = page(),
      seen = [];
    q.document.addEventListener('visibilitychange', () => seen.push(early.status));
    const early = createBrowserWakeLock({ document: q.document, navigator: q.navigator });
    await early.keepAwake(true);
    q.hide(releaseFirst);
    q.show();
    assert.deepEqual(seen, ['hidden', 'pending']);
    await settled();
    assert.equal(early.status, 'held');
    early.dispose();
  }
});

// Break caught: a refusal thrown into the game loop, or never asked again.
test('BW06 a refusal is read, not thrown, and is asked again when the page is shown or the game asks', async () => {
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  p.world.answer = 'deny';
  assert.equal(await lock.keepAwake(true), 'denied');
  assert.equal(lock.status, 'denied');
  p.world.answer = 'throw';
  assert.equal(await lock.keepAwake(true), 'denied', 'a request that throws is a refusal');
  assert.equal(p.world.asked.length, 2);
  p.world.answer = 'grant';
  p.hide();
  p.show();
  await settled();
  assert.equal(lock.status, 'held');
  assert.equal(p.world.asked.length, 3);
  // Taken back by the platform while the page is shown: read as a refusal, and asked for again by the game.
  p.world.held[0].release();
  assert.equal(lock.status, 'denied');
  assert.equal(await lock.keepAwake(true), 'held');
  assert.equal(p.world.asked.length, 4);
});

// Break caught: a lock that arrives after the game let go held for ever, or two requests in flight at once.
test('BW07 a lock that arrives after letting go is released; asked again meanwhile, the one request is kept', async () => {
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  p.world.answer = 'later';
  const asked = lock.keepAwake(true);
  assert.equal(await lock.keepAwake(false), 'off');
  p.world.later.shift().grant();
  assert.equal(await asked, 'off');
  assert.equal(p.live().length, 0);
  assert.equal(p.world.held[0].releases, 1);
  const again = lock.keepAwake(true);
  lock.keepAwake(false);
  const kept = lock.keepAwake(true);
  assert.equal(p.world.asked.length, 2, 'one request in flight');
  p.world.later.shift().grant();
  assert.equal(await again, 'held');
  assert.equal(await kept, 'held');
  assert.equal(p.live().length, 1);
  // A request that is still out when the page is hidden: what it brings is let go, and the page asks when shown.
  lock.keepAwake(false);
  const hiddenAsk = lock.keepAwake(true);
  assert.equal(p.world.asked.length, 3);
  p.hide();
  p.world.later.shift().grant();
  assert.equal(await hiddenAsk, 'hidden');
  assert.equal(p.live().length, 0);
  p.world.answer = 'grant';
  p.show();
  await settled();
  assert.equal(lock.status, 'held');
});

// Break caught: a lock kept by a game that ended, or a factory that asks again after it was disposed.
test('BW08 dispose lets the lock go and ends it; later calls read off and ask nothing', async () => {
  const p = page(),
    lock = createBrowserWakeLock({ document: p.document, navigator: p.navigator });
  await lock.keepAwake(true);
  lock.dispose();
  lock.dispose();
  assert.equal(lock.status, 'off');
  assert.equal(p.live().length, 0);
  assert.equal(p.world.listeners.size, 0);
  assert.equal(await lock.keepAwake(true), 'off');
  assert.equal(p.world.asked.length, 1);
  assert.throws(() => lock.keepAwake('on'), coded('OPTIONS_INVALID'));
  // Disposed while a request is out: what it brings is let go.
  const q = page(),
    late = createBrowserWakeLock({ document: q.document, navigator: q.navigator });
  q.world.answer = 'later';
  const asked = late.keepAwake(true);
  late.dispose();
  q.world.later.shift().grant();
  assert.equal(await asked, 'off');
  assert.equal(q.live().length, 0);
});

// Break caught: a public type that a page's own document and navigator do not fit, or a misuse that compiles.
test('BW09 a strict consumer compiles against the kit and play with the page itself, and six misuses are refused', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/wake-lock.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
