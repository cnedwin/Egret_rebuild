// SPDX-License-Identifier: Apache-2.0
// The screen stack of @egret/engine/ui: pages that cover each other, popups and one modal at a time, the order screens
// are told things in, what a screen gives back, the back key, and what happens when a screen fails. It draws nothing,
// so these are the whole of its behaviour; screens that draw are checked with them in the screens' own tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createUiScreenStack } from '@egret/engine/ui';

/** A screen whose handle writes each call into `log` as "id:call". */
function screen(id, layer, extra = {}) {
  return {
    id,
    layer,
    ...extra,
    open(context) {
      const made = extra.make?.(context);
      const log = extra.log;
      const note = name => () => log?.push(id + ':' + name);
      return (
        made ?? {
          show: note('show'),
          hide: note('hide'),
          cover: note('cover'),
          reveal: note('reveal'),
          activate: note('activate'),
          deactivate: note('deactivate'),
          close: note('close')
        }
      );
    }
  };
}
const settled = () => new Promise(resolve => setTimeout(resolve, 0));
/** A handle that writes each call into `log` as "id:call". */
function noted(id, log) {
  const note = name => () => log.push(id + ':' + name);
  return {
    show: note('show'),
    hide: note('hide'),
    cover: note('cover'),
    reveal: note('reveal'),
    activate: note('activate'),
    deactivate: note('deactivate'),
    close: note('close')
  };
}
/** A screen whose `open` writes "id:open"; with `until`, its handle comes when that promise settles. */
function slow(id, layer, log, { until, ...extra } = {}) {
  return {
    id,
    layer,
    ...extra,
    open(context) {
      log.push(id + ':open');
      const handle = noted(id, log);
      return until === undefined ? handle : until(context).then(() => handle);
    }
  };
}
/** A promise and the functions that settle it. */
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
/** What a promise has done so far, read without waiting for it. */
function watch(promise) {
  const seen = { state: 'pending' };
  promise.then(
    value => Object.assign(seen, { state: 'fulfilled', value }),
    reason => Object.assign(seen, { state: 'rejected', reason })
  );
  return seen;
}
// The orders in which calls take effect. The cases below run in each; the default order is made without the option.
const orders = ['in-turn', 'at-once'];
const DEFAULT = 'at-once';
const stackIn = (calls, options = {}) => createUiScreenStack(calls === DEFAULT ? options : { ...options, calls });

// Break caught: a page left drawn under a full-screen page, the wrong screen taking input, or the back key closing
// the page a game starts from.
test('SS01 pages cover the pages under them, and the back key closes the top one but not the first', async () => {
  const log = [];
  const stack = createUiScreenStack();
  const home = screen('home', 'page', { log }),
    shop = screen('shop', 'page', { log }),
    hint = screen('hint', 'page', { log, fullScreen: false });
  void stack.open(home);
  void stack.open(shop);
  await settled();
  assert.deepEqual(log, ['home:show', 'home:activate', 'shop:show', 'home:cover', 'home:deactivate', 'shop:activate']);
  assert.deepEqual(stack.snapshot(), {
    state: 'open',
    pages: ['home', 'shop'],
    popups: [],
    modal: undefined,
    waiting: [],
    active: 'shop',
    covered: ['home']
  });
  // A page that is not full-screen leaves the one under it drawn.
  void stack.open(hint);
  await settled();
  assert.deepEqual(stack.snapshot().covered, ['home']);
  log.length = 0;
  assert.equal(await stack.back(), true);
  assert.equal(await stack.back(), true);
  assert.deepEqual(log, [
    'hint:deactivate',
    'hint:hide',
    'hint:close',
    'shop:activate',
    'shop:deactivate',
    'shop:hide',
    'shop:close',
    'home:reveal',
    'home:activate'
  ]);
  assert.equal(await stack.back(), false, 'the first page stays');
  assert.equal(stack.active, home);
});

// Break caught: a dialog that cannot say which choice was made, or a request it started going on after it closed.
test('SS02 a screen gives back what it closes with, and its signal ends when it closes', async () => {
  const stack = createUiScreenStack();
  let context;
  const pick = screen('pick', 'popup', {
    make(given) {
      context = given;
      return {};
    }
  });
  void stack.open(screen('home', 'page'));
  const chosen = stack.open(pick, { slot: 'weapon' });
  await settled();
  assert.deepEqual(context.params, { slot: 'weapon' });
  assert.equal(context.active, true);
  assert.equal(context.signal.aborted, false);
  context.close('sword');
  assert.equal(await chosen, 'sword');
  assert.equal(context.signal.aborted, true);
  assert.equal(stack.isOpen(pick), false);
  // Closed by the back key, it gives back nothing.
  const again = stack.open(pick, { slot: 'ring' });
  await settled();
  await stack.back();
  assert.equal(await again, undefined);
  // Closed by name with a result.
  const third = stack.open(pick);
  await stack.close(pick, 'shield');
  assert.equal(await third, 'shield');
});

// Break caught: two dialogs over each other, or a dialog asked for later lost.
test('SS03 one modal is shown at a time; the others wait their turn', async () => {
  const log = [];
  const stack = createUiScreenStack();
  const first = screen('first', 'modal', { log }),
    second = screen('second', 'modal', { log }),
    third = screen('third', 'modal', { log });
  void stack.open(screen('home', 'page'));
  const a = stack.open(first),
    b = stack.open(second),
    c = stack.open(third);
  await settled();
  assert.equal(stack.snapshot().modal, 'first');
  assert.deepEqual(stack.snapshot().waiting, ['second', 'third']);
  // A waiting modal closed by name is never made.
  await stack.close(third, 'skipped');
  assert.equal(await c, 'skipped');
  await stack.close(first, 1);
  assert.equal(await a, 1);
  await settled();
  assert.equal(stack.snapshot().modal, 'second');
  assert.equal(stack.active, second);
  await stack.close(second, 2);
  assert.equal(await b, 2);
  assert.deepEqual(
    log.filter(entry => entry.startsWith('third')),
    []
  );
});

// Break caught: the same reward shown twice from a double tap, or a second open with other parameters lost in silence.
test('SS04 opening an open screen gives the same promise; with other parameters it is refused', async () => {
  const stack = createUiScreenStack();
  const reward = screen('reward', 'popup');
  const once = stack.open(reward, { gold: 10, items: ['a', 'b'] });
  assert.equal(stack.open(reward, { items: ['a', 'b'], gold: 10 }), once, 'equal parameters, whatever their order');
  assert.throws(() => stack.open(reward, { gold: 20 }), { code: 'UI_SCREENS_ALREADY_OPEN' });
  // Another definition with the same id is another screen of that name, also refused.
  assert.throws(() => stack.open(screen('reward', 'popup'), { gold: 10, items: ['a', 'b'] }), {
    code: 'UI_SCREENS_ALREADY_OPEN'
  });
  await stack.close(reward);
  assert.equal(await once, undefined);
});

// Break caught: a back key that closes a screen that asked to stay, popTo closing the screen it names, or replace
// leaving the old page under the new one.
test('SS05 back, popTo, replace and closeAll do what they say', async () => {
  const stack = createUiScreenStack();
  let asked = 0;
  const home = screen('home', 'page'),
    map = screen('map', 'page'),
    battle = screen('battle', 'page', { back: 'none' }),
    menu = screen('menu', 'popup', { back: () => asked++ }),
    tip = screen('tip', 'popup');
  void stack.open(home);
  void stack.open(map);
  void stack.open(battle);
  void stack.open(menu);
  await settled();
  assert.equal(await stack.back(), true);
  assert.equal(asked, 1, 'the popup asked to be told');
  assert.equal(stack.isOpen(menu), true);
  await stack.close(menu);
  assert.equal(await stack.back(), false, 'the battle asked to stay');
  await stack.popTo(map);
  assert.deepEqual(stack.snapshot().pages, ['home', 'map']);
  const shop = screen('shop', 'page');
  void stack.replace(shop);
  await settled();
  assert.deepEqual(stack.snapshot().pages, ['home', 'shop']);
  void stack.open(menu);
  void stack.open(tip);
  await settled();
  await stack.closeAll('popup');
  assert.deepEqual(stack.snapshot().popups, []);
  assert.equal(stack.active, shop);
  await stack.closeAll();
  assert.deepEqual(stack.snapshot().pages, []);
  assert.equal(stack.active, undefined);
});

// Break caught: a screen that failed to be made left half open, or a handle that threw leaving the stack stuck.
test('SS06 a screen that fails to be made is not kept; a handle that throws does not stop the stack', async () => {
  const told = [];
  const stack = createUiScreenStack({ onError: cause => told.push(cause.message) });
  const broken = screen('broken', 'popup', {
    make() {
      throw new Error('no art');
    }
  });
  void stack.open(screen('home', 'page'));
  await assert.rejects(stack.open(broken), /no art/);
  assert.equal(stack.isOpen(broken), false);
  assert.equal(stack.active?.id, 'home');
  const clumsy = screen('clumsy', 'popup', {
    make: () => ({
      hide() {
        throw new Error('hide failed');
      },
      close() {
        throw new Error('close failed');
      }
    })
  });
  const result = stack.open(clumsy);
  await settled();
  // The first failure goes to the caller, the rest to onError, and the screen is closed all the same.
  await assert.rejects(stack.close(clumsy, 'done'), /hide failed/);
  assert.deepEqual(told, ['close failed']);
  assert.equal(await result, 'done');
  assert.equal(stack.isOpen(clumsy), false);
  assert.equal(stack.active?.id, 'home');
});

// Break caught: with the order of 7.2, a screen closed while it is still loading appearing afterwards, or two calls
// interleaving.
test('SS07 in-turn: calls wait for the ones before; a screen closed while made closes once it is made', async () => {
  const log = [];
  const stack = createUiScreenStack({ calls: 'in-turn' });
  let finish;
  const slow = screen('slow', 'page', {
    make: () =>
      new Promise(resolve => {
        finish = () => resolve({ show: () => log.push('slow:show'), close: () => log.push('slow:close') });
      })
  });
  const result = stack.open(slow);
  await settled();
  const closing = stack.close(slow, 'early');
  const next = stack.open(screen('next', 'page', { log }));
  await settled();
  assert.deepEqual(log, [], 'nothing runs before the slow screen is made');
  finish();
  await closing;
  assert.equal(await result, 'early');
  await settled();
  assert.deepEqual(log.slice(0, 3), ['slow:show', 'slow:close', 'next:show']);
  void next;
});

// Break caught: by default, a later page waiting for a slow one, or a screen closed while it is made shown after all.
test('SS07b calls do not wait for a screen being made; one closed while it is made is never shown', async () => {
  const log = [];
  const stack = createUiScreenStack();
  let finish;
  const slow = screen('slow', 'page', {
    make: () =>
      new Promise(resolve => {
        finish = () => resolve({ show: () => log.push('slow:show'), close: () => log.push('slow:close') });
      })
  });
  const result = stack.open(slow);
  await settled();
  const closing = stack.close(slow, 'early');
  void stack.open(screen('next', 'page', { log }));
  await settled();
  assert.deepEqual(log, ['next:show', 'next:activate'], 'the next page does not wait for the slow one');
  await closing;
  assert.equal(await result, 'early');
  finish();
  await settled();
  assert.deepEqual(log, ['next:show', 'next:activate', 'slow:close'], 'its handle is only told to close');
});

// Break caught: a definition without a layer or open accepted, a stack that grows without bound, or calls after
// dispose doing anything.
test('SS08 what is not a screen is refused, a full stack refuses more, and a disposed stack refuses all', async () => {
  const stack = createUiScreenStack({ maxScreens: 2 });
  for (const bad of [
    null,
    { id: 'x', layer: 'page' },
    { id: '', layer: 'page', open() {} },
    { id: 'x', layer: 'hud', open() {} },
    { id: 'x', layer: 'page', back: 'maybe', open() {} }
  ])
    assert.throws(() => stack.open(bad), { code: 'UI_SCREENS_DEFINITION_INVALID' });
  assert.throws(() => createUiScreenStack({ maxScreens: 0 }), { code: 'UI_SCREENS_OPTIONS_INVALID' });
  void stack.open(screen('a', 'page'));
  void stack.open(screen('b', 'page'));
  assert.throws(() => stack.open(screen('c', 'page')), { code: 'UI_SCREENS_FULL' });
  const changes = [];
  stack.onChange(snapshot => changes.push(snapshot.pages.length));
  await stack.dispose();
  assert.equal(stack.snapshot().state, 'closed');
  assert.deepEqual(stack.snapshot().pages, []);
  assert.throws(() => stack.open(screen('d', 'page')), { code: 'UI_SCREENS_CLOSED' });
  assert.ok(changes.length > 0);
});

for (const calls of orders) {
  // Break caught: a page whose hooks throw stranding the page meant to replace it, half-told.
  test(`SS15 [${calls}] replace opens the new page when the old page's hooks throw, and tells each one`, async () => {
    const told = [];
    const stack = stackIn(calls, { onError: cause => told.push(cause.message) });
    const shaky = screen('shaky', 'page', {
      make: () => ({
        hide() {
          throw new Error('hide failed');
        },
        close() {
          throw new Error('close failed');
        }
      })
    });
    const next = screen('next', 'page');
    void stack.open(screen('home', 'page'));
    const old = stack.open(shaky);
    await settled();
    const replaced = watch(stack.replace(next));
    await settled();
    assert.deepEqual(stack.snapshot().pages, ['home', 'next']);
    assert.equal(stack.active, next);
    assert.equal(await old, undefined);
    assert.deepEqual(told, ['hide failed', 'close failed'], 'in the order the hooks ran');
    assert.equal(replaced.state, 'pending', "the promise is the new page's result");
  });

  // Break caught: a close of a screen that is not open closing the one opened just after it, or taking a waiting
  // modal out of the queue so that it is never shown.
  test(`SS16 [${calls}] a close of a screen that is not open leaves it, and the waiting modals, alone`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const first = screen('first', 'modal', { log }),
      second = screen('second', 'modal', { log }),
      third = screen('third', 'modal', { log }),
      tip = screen('tip', 'popup', { log });
    void stack.open(screen('home', 'page'));
    const answers = [stack.open(first), stack.open(second), stack.open(third)];
    await settled();
    const closing = stack.close(tip, 'too early');
    const shown = watch(stack.open(tip));
    await closing;
    await settled();
    assert.deepEqual(stack.snapshot().popups, ['tip']);
    assert.equal(stack.isOpen(tip), true);
    assert.equal(shown.state, 'pending');
    assert.equal(stack.snapshot().modal, 'first');
    assert.deepEqual(stack.snapshot().waiting, ['second', 'third']);
    await stack.close(first, 1);
    assert.equal(stack.snapshot().modal, 'second');
    await stack.close(second, 2);
    assert.equal(stack.snapshot().modal, 'third');
    await stack.close(third, 3);
    assert.deepEqual(await Promise.all(answers), [1, 2, 3]);
    assert.deepEqual(
      log.filter(entry => entry.endsWith(':show')),
      ['first:show', 'tip:show', 'second:show', 'third:show']
    );
  });

  // Break caught: replace taking the page that was on top when it was called, closing the wrong page and stranding
  // another under the new one.
  test(`SS20 [${calls}] replace takes the page on top when it takes effect`, async () => {
    const stack = stackIn(calls);
    const one = stack.open(screen('level1', 'page'));
    await settled();
    const two = watch(stack.replace(screen('level2', 'page'))),
      three = watch(stack.replace(screen('level3', 'page')));
    await settled();
    assert.deepEqual(stack.snapshot().pages, ['level3']);
    assert.equal(await one, undefined);
    assert.equal(two.state, 'fulfilled');
    assert.equal(two.value, undefined);
    assert.equal(three.state, 'pending');
    // An open and a replace in one turn: the replace takes the page opened just before it.
    const other = stackIn(calls);
    void other.open(screen('home', 'page'));
    await settled();
    const loading = watch(other.open(screen('loading', 'page')));
    void other.replace(screen('game', 'page'));
    await settled();
    assert.deepEqual(other.snapshot().pages, ['home', 'game']);
    assert.equal(loading.state, 'fulfilled');
  });

  // Break caught: a screen made after the stack was disposed and never told to close, or a second dispose closing
  // the stack a second time.
  test(`SS21 [${calls}] a stack refuses calls from the moment dispose is called, and disposes once`, async () => {
    const log = [];
    const stack = stackIn(calls);
    void stack.open(screen('board', 'page', { log }));
    const disposing = stack.dispose();
    assert.equal(stack.dispose(), disposing, 'a second call gives the same promise');
    assert.throws(() => stack.open(screen('late', 'page', { log })), { code: 'UI_SCREENS_CLOSED' });
    assert.throws(() => stack.back(), { code: 'UI_SCREENS_CLOSED' });
    await disposing;
    await settled();
    assert.deepEqual(log, ['board:show', 'board:activate', 'board:deactivate', 'board:hide', 'board:close']);
    assert.equal(stack.snapshot().state, 'closed');
    assert.deepEqual(stack.snapshot().pages, []);
    // A close hook that opens a screen while the stack is disposed is refused; the hook's failure rejects dispose.
    const other = stackIn(calls);
    let refusal;
    void other.open(
      screen('keeper', 'page', {
        make: () => ({
          close() {
            try {
              void other.open(screen('again', 'page'));
            } catch (cause) {
              refusal = cause;
              throw cause;
            }
          }
        })
      })
    );
    await settled();
    await assert.rejects(other.dispose(), { code: 'UI_SCREENS_CLOSED' });
    assert.equal(refusal?.code, 'UI_SCREENS_CLOSED');
    await settled();
    assert.deepEqual(other.snapshot().pages, []);
    assert.equal(other.snapshot().state, 'closed');
  });

  // Break caught: a failure while a screen opens told to nobody, or an onError that throws stopping the stack midway.
  test(`SS22 [${calls}] failures while a screen opens reach onError; one that throws stops nothing`, async () => {
    const told = [];
    const stack = stackIn(calls, { onError: cause => told.push(cause.message) });
    const shop = screen('shop', 'page', {
      make: () => ({
        show() {
          throw new Error('show failed');
        },
        activate() {
          throw new Error('activate failed');
        }
      })
    });
    const result = watch(stack.open(shop));
    await settled();
    assert.deepEqual(told, ['show failed', 'activate failed']);
    assert.equal(result.state, 'pending', 'the screen is open all the same');
    assert.deepEqual(stack.snapshot().pages, ['shop']);
    // Without a page to tell, an onError that throws would be lost: the test gives the stack one for this case.
    const page = [];
    const before = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
    Object.defineProperty(globalThis, 'reportError', {
      configurable: true,
      writable: true,
      value: cause => page.push(cause.message)
    });
    try {
      const unlucky = stackIn(calls, {
        onError() {
          throw new Error('onError failed');
        }
      });
      unlucky.onChange(() => {
        throw new Error('listener failed');
      });
      const first = screen('first', 'modal'),
        second = screen('second', 'modal');
      void unlucky.open(screen('home', 'page'));
      const answer = unlucky.open(first);
      void unlucky.open(second);
      await settled();
      await unlucky.close(first, 'done');
      assert.equal(await answer, 'done');
      assert.equal(unlucky.snapshot().modal, 'second', 'the next modal is shown');
      assert.deepEqual(unlucky.snapshot().waiting, []);
      assert.deepEqual(page.slice(0, 2), ['listener failed', 'onError failed']);
      assert.deepEqual([...new Set(page)], ['listener failed', 'onError failed']);
    } finally {
      if (before === undefined) delete globalThis.reportError;
      else Object.defineProperty(globalThis, 'reportError', before);
    }
  });

  // Break caught: calls of one turn applied together, so code that awaited a close runs after a later call, or a
  // screen opened again from its own close hook getting the closing screen's promise.
  test(`SS24 [${calls}] each call takes effect in its own turn; a close hook may open its screen again`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const a = screen('a', 'popup', { log }),
      b = screen('b', 'popup', { log });
    void stack.open(screen('home', 'page', { log }));
    void stack.open(a);
    await settled();
    log.length = 0;
    const closing = stack.close(a);
    void stack.open(b);
    await closing;
    assert.deepEqual(log, ['a:deactivate', 'a:hide', 'a:close', 'home:activate'], 'b is not open yet');
    await settled();
    assert.deepEqual(stack.snapshot().popups, ['b']);
    let opened = 0,
      again;
    const level = screen('level', 'page', {
      make() {
        const mine = ++opened;
        return {
          close() {
            if (mine === 1) again = stack.open(level);
          }
        };
      }
    });
    const first = stack.open(level);
    await settled();
    await stack.close(level, 'retry');
    assert.equal(await first, 'retry');
    await settled();
    assert.notEqual(again, first, 'a new screen, not the one closing');
    assert.equal(opened, 2);
    assert.equal(stack.isOpen(level), true);
  });
}

for (const calls of orders) {
  const atOnce = calls === 'at-once';

  // Break caught: a screen whose open awaits a question on the same stack never shown, with dispose() stuck behind
  // it. With 'in-turn' this is the documented limit, pinned so that a change to it is deliberate.
  test(`SS09 [${calls}] a screen's open awaits a modal of the same stack`, async () => {
    const log = [];
    const stack = stackIn(calls);
    let question, answer;
    const confirm = screen('confirm', 'modal', { make: context => ((question = context), noted('confirm', log)) });
    const game = screen('game', 'page', {
      async make() {
        log.push('game:open');
        answer = await stack.open(confirm);
        return noted('game', log);
      }
    });
    const result = watch(stack.open(game));
    await settled();
    if (!atOnce) {
      await settled();
      assert.equal(question, undefined, 'the modal waits for the page, which waits for the modal');
      assert.deepEqual(log, ['game:open']);
      assert.deepEqual(stack.snapshot().pages, []);
      const disposing = watch(stack.dispose());
      await settled();
      await settled();
      assert.equal(result.state, 'pending');
      assert.equal(disposing.state, 'pending', 'dispose waits too');
      return;
    }
    assert.deepEqual(log, ['game:open', 'confirm:show', 'confirm:activate']);
    question.close(true);
    await settled();
    assert.equal(answer, true);
    assert.deepEqual(log.slice(3), [
      'confirm:deactivate',
      'confirm:hide',
      'confirm:close',
      'game:show',
      'game:activate'
    ]);
    assert.equal(stack.active, game);
    await stack.dispose();
    assert.equal(result.state, 'fulfilled');
  });

  // Break caught: a page whose open awaits the close of the page before it never shown.
  test(`SS10 [${calls}] a screen's open awaits the close of another screen`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const splash = screen('splash', 'page', { log });
    const menu = screen('menu', 'page', {
      async make() {
        log.push('menu:open');
        await stack.close(splash);
        log.push('menu:splash closed');
        return noted('menu', log);
      }
    });
    void stack.open(splash);
    await settled();
    void stack.open(menu);
    await settled();
    const later = watch(stack.close(menu));
    await settled();
    if (!atOnce) {
      assert.deepEqual(log, ['splash:show', 'splash:activate', 'menu:open']);
      assert.deepEqual(stack.snapshot().pages, ['splash']);
      assert.equal(later.state, 'pending', 'every later call waits');
      return;
    }
    assert.deepEqual(log, [
      'splash:show',
      'splash:activate',
      'menu:open',
      'splash:deactivate',
      'splash:hide',
      'splash:close',
      'menu:splash closed',
      'menu:show',
      'menu:activate',
      'menu:deactivate',
      'menu:hide',
      'menu:close'
    ]);
    assert.equal(later.state, 'fulfilled');
    assert.deepEqual(stack.snapshot().pages, []);
  });

  // Break caught: a stalled request freezing the back key for good, with the request never told to stop.
  test(`SS11 [${calls}] the back key and a screen whose open has not settled`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const gate = deferred();
    let signal;
    const home = slow('home', 'page', log);
    const shop = slow('shop', 'page', log, { until: context => ((signal = context.signal), gate.promise) });
    void stack.open(home);
    await settled();
    const result = watch(stack.open(shop));
    await settled();
    const backed = watch(stack.back());
    await settled();
    if (atOnce) {
      assert.equal(backed.state, 'fulfilled');
      assert.equal(backed.value, true);
      assert.equal(result.state, 'fulfilled');
      assert.equal(result.value, undefined);
      assert.equal(signal.aborted, true, 'the request it started is told to stop');
      assert.equal(stack.isOpen(shop), false);
      assert.equal(stack.active, home);
    } else {
      assert.equal(backed.state, 'pending');
      assert.equal(result.state, 'pending');
      assert.equal(signal.aborted, false);
      assert.equal(stack.isOpen(shop), true);
    }
    gate.resolve();
    await settled();
    assert.equal(backed.value, true);
    assert.equal(signal.aborted, true);
    assert.equal(stack.active, home);
    assert.deepEqual(
      log,
      atOnce
        ? ['home:open', 'home:show', 'home:activate', 'shop:open', 'shop:close']
        : [
            'home:open',
            'home:show',
            'home:activate',
            'shop:open',
            'shop:show',
            'home:cover',
            'home:deactivate',
            'shop:activate',
            'shop:deactivate',
            'shop:hide',
            'shop:close',
            'home:reveal',
            'home:activate'
          ]
    );
  });

  // Break caught: a screen that cannot be made holding a close by name, and every screen asked for after it.
  test(`SS12 [${calls}] a close by name and a later open while a screen is being made`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const gate = deferred();
    const shop = slow('shop', 'page', log, { until: () => gate.promise });
    void stack.open(slow('home', 'page', log));
    await settled();
    const result = watch(stack.open(shop));
    await settled();
    const closing = watch(stack.close(shop, 'gave up'));
    const tip = watch(stack.open(slow('tip', 'popup', log)));
    await settled();
    assert.equal(closing.state, atOnce ? 'fulfilled' : 'pending');
    assert.equal(result.state, atOnce ? 'fulfilled' : 'pending');
    assert.deepEqual(stack.snapshot().popups, atOnce ? ['tip'] : []);
    gate.resolve();
    await settled();
    assert.equal(closing.state, 'fulfilled');
    assert.equal(result.value, 'gave up');
    assert.equal(tip.state, 'pending');
    assert.deepEqual(stack.snapshot().pages, ['home']);
    assert.deepEqual(stack.snapshot().popups, ['tip']);
    assert.equal(log.includes('shop:show'), !atOnce, 'shown only when the close waited for it');
  });

  // Break caught: dispose() never settling behind a stalled screen, or a late failure of that screen told to someone.
  test(`SS13 [${calls}] dispose while a screen is being made`, async () => {
    const log = [],
      told = [];
    const stack = stackIn(calls, { onError: cause => told.push(cause) });
    const gate = deferred();
    let signal;
    void stack.open(slow('home', 'page', log));
    await settled();
    const shop = slow('shop', 'page', log, { until: context => ((signal = context.signal), gate.promise) });
    const result = watch(stack.open(shop));
    await settled();
    const disposing = watch(stack.dispose());
    await settled();
    if (atOnce) {
      assert.equal(disposing.state, 'fulfilled');
      assert.equal(result.state, 'fulfilled');
      assert.equal(result.value, undefined);
      assert.equal(signal.aborted, true);
      assert.equal(stack.snapshot().state, 'closed');
    } else {
      assert.equal(disposing.state, 'pending');
      assert.equal(result.state, 'pending');
      assert.equal(signal.aborted, false);
      assert.equal(stack.snapshot().state, 'open');
    }
    gate.reject(new Error('request aborted'));
    await settled();
    assert.equal(disposing.state, 'fulfilled');
    if (atOnce) assert.equal(result.state, 'fulfilled', 'closed first, its failure concerns nobody');
    else assert.equal(result.reason?.message, 'request aborted');
    assert.deepEqual(told, []);
    assert.equal(stack.snapshot().state, 'closed');
    assert.deepEqual(log, [
      'home:open',
      'home:show',
      'home:activate',
      'shop:open',
      'home:deactivate',
      'home:hide',
      'home:close'
    ]);
  });

  // Break caught: a double tap while a reward is made showing it twice, or a reward closed while it is made shown.
  test(`SS14 [${calls}] the same screen asked for, closed and asked for again while it is made`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const gates = [deferred(), deferred()];
    let made = 0;
    const reward = slow('reward', 'popup', log, { until: () => gates[made++].promise });
    void stack.open(screen('home', 'page', { log }));
    await settled();
    const first = stack.open(reward, { gold: 10 });
    await settled();
    assert.equal(stack.open(reward, { gold: 10 }), first, 'a double tap');
    assert.throws(() => stack.open(reward, { gold: 20 }), { code: 'UI_SCREENS_ALREADY_OPEN' });
    const seen = watch(first),
      closing = watch(stack.close(reward, 'skip'));
    await settled();
    const second = stack.open(reward, { gold: 10 });
    await settled();
    if (atOnce) {
      assert.equal(closing.state, 'fulfilled');
      assert.equal(seen.value, 'skip');
      assert.notEqual(second, first, 'a new screen');
      assert.equal(made, 2, 'made while the first making is still pending');
    } else {
      assert.equal(closing.state, 'pending');
      assert.equal(second, first, 'still the same screen');
      assert.equal(made, 1);
    }
    gates[0].resolve();
    await settled();
    assert.deepEqual(stack.snapshot().popups, []);
    gates[1].resolve();
    await settled();
    assert.equal(await first, 'skip');
    assert.deepEqual(stack.snapshot().popups, atOnce ? ['reward'] : []);
    assert.deepEqual(
      log,
      atOnce
        ? [
            'home:show',
            'home:activate',
            'reward:open',
            'reward:open',
            'reward:close',
            'reward:show',
            'home:deactivate',
            'reward:activate'
          ]
        : [
            'home:show',
            'home:activate',
            'reward:open',
            'reward:show',
            'home:deactivate',
            'reward:activate',
            'reward:deactivate',
            'reward:hide',
            'reward:close',
            'home:activate'
          ]
    );
  });

  // Break caught: at once, closing a modal while it is made waiting for the next modal to be made, or the closed one
  // shown; in turn, the close settling before the next modal is made, which 7.2 did not do.
  test(`SS17 [${calls}] a modal closed while it is made`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const firstGate = deferred(),
      secondGate = deferred();
    const first = slow('first', 'modal', log, { until: () => firstGate.promise }),
      second = slow('second', 'modal', log, { until: () => secondGate.promise });
    void stack.open(screen('home', 'page', { log }));
    const answer = watch(stack.open(first)),
      next = watch(stack.open(second));
    await settled();
    const closing = watch(stack.close(first, 'never mind'));
    await settled();
    if (atOnce) {
      assert.equal(closing.state, 'fulfilled', 'without waiting for the next modal');
      assert.equal(answer.value, 'never mind');
      assert.deepEqual(log.slice(2), ['first:open', 'second:open']);
      secondGate.resolve();
      await settled();
      assert.equal(stack.snapshot().modal, 'second');
      firstGate.resolve();
      await settled();
      assert.deepEqual(log.slice(2), [
        'first:open',
        'second:open',
        'second:show',
        'home:deactivate',
        'second:activate',
        'first:close'
      ]);
    } else {
      assert.equal(closing.state, 'pending', 'it waits for the modal to be made');
      assert.deepEqual(log.slice(2), ['first:open']);
      firstGate.resolve();
      await settled();
      assert.equal(closing.state, 'pending', 'then for the next modal to be made, as in 7.2');
      assert.equal(answer.value, 'never mind');
      assert.equal(stack.snapshot().modal, undefined);
      secondGate.resolve();
      await settled();
      assert.equal(closing.state, 'fulfilled');
      assert.equal(stack.snapshot().modal, 'second');
      assert.deepEqual(log.slice(2), [
        'first:open',
        'first:show',
        'home:deactivate',
        'first:activate',
        'first:deactivate',
        'first:hide',
        'first:close',
        'home:activate',
        'second:open',
        'second:show',
        'home:deactivate',
        'second:activate'
      ]);
    }
    assert.equal(next.state, 'pending');
  });

  // Break caught: a page asked for after a slow one shown before it, or under it, against the order said.
  test(`SS18 [${calls}] two pages in one turn, the first made slowly`, async () => {
    const log = [];
    const stack = stackIn(calls);
    const gate = deferred();
    const a = slow('A', 'page', log, { until: () => gate.promise }),
      b = slow('B', 'page', log);
    void stack.open(a);
    void stack.open(b);
    await settled();
    assert.deepEqual(log, atOnce ? ['A:open', 'B:open', 'B:show', 'B:activate'] : ['A:open']);
    assert.deepEqual(stack.snapshot().pages, atOnce ? ['B'] : []);
    assert.equal(stack.isOpen(a), true);
    gate.resolve();
    await settled();
    assert.deepEqual(
      log,
      atOnce
        ? ['A:open', 'B:open', 'B:show', 'B:activate', 'A:show', 'A:cover']
        : ['A:open', 'A:show', 'A:activate', 'B:open', 'B:show', 'A:cover', 'A:deactivate', 'B:activate']
    );
    assert.deepEqual(stack.snapshot().pages, ['A', 'B']);
    assert.equal(stack.active, b);
    assert.deepEqual(stack.snapshot().covered, ['A']);
  });

  // Break caught: a loading screen gone before the game it stands for is shown, without the game saying so.
  test(`SS19 [${calls}] a loading popup closed after a slow page is asked for, or from that page's show`, async () => {
    const stack = stackIn(calls);
    const gate = deferred();
    const loading = screen('loading', 'popup');
    const game = screen('game', 'page', { make: () => gate.promise.then(() => ({})) });
    void stack.open(screen('home', 'page'));
    void stack.open(loading);
    await settled();
    void stack.open(game);
    void stack.close(loading);
    await settled();
    assert.deepEqual(stack.snapshot().popups, atOnce ? [] : ['loading'], 'at once, or after the game is made');
    gate.resolve();
    await settled();
    assert.deepEqual(stack.snapshot().pages, ['home', 'game']);
    assert.deepEqual(stack.snapshot().popups, []);
    // Closed from the game's show hook, the loading popup stays until the game is shown, in either order.
    const other = stackIn(calls);
    const ready = deferred();
    const shown = screen('game', 'page', {
      make: () => ready.promise.then(() => ({ show: () => void other.close(loading) }))
    });
    void other.open(screen('home', 'page'));
    void other.open(loading);
    void other.open(shown);
    await settled();
    assert.deepEqual(other.snapshot().popups, ['loading']);
    assert.equal(other.active, loading);
    ready.resolve();
    await settled();
    assert.deepEqual(other.snapshot().popups, []);
    assert.equal(other.active, shown);
  });

  // Break caught: control calls on screens still being made that close the first page, leave screens over a popTo
  // target, show what was closed, run a back function before its screen is there, or count closed screens.
  test(`SS23 [${calls}] back, popTo, closeAll and the limit on screens being made`, async () => {
    // The back key while the only page is being made.
    let stack = stackIn(calls),
      gate = deferred();
    const first = slow('first', 'page', [], { until: () => gate.promise });
    const result = watch(stack.open(first));
    await settled();
    let backed = watch(stack.back());
    await settled();
    assert.equal(backed.state, atOnce ? 'fulfilled' : 'pending');
    gate.resolve();
    await settled();
    assert.equal(backed.value, false, 'the only page is not closed');
    assert.equal(result.state, 'pending');
    assert.deepEqual(stack.snapshot().pages, ['first']);

    // popTo a page that is being made closes what was asked above it.
    const log = [];
    stack = stackIn(calls);
    gate = deferred();
    const map = slow('map', 'page', log, { until: () => gate.promise }),
      tip = slow('tip', 'popup', log);
    void stack.open(slow('home', 'page', log));
    await settled();
    void stack.open(map);
    const tipped = watch(stack.open(tip));
    const popped = watch(stack.popTo(map));
    await settled();
    assert.equal(popped.state, atOnce ? 'fulfilled' : 'pending');
    assert.equal(tipped.state, atOnce ? 'fulfilled' : 'pending');
    gate.resolve();
    await settled();
    assert.equal(popped.state, 'fulfilled');
    assert.equal(tipped.state, 'fulfilled');
    assert.deepEqual(stack.snapshot().pages, ['home', 'map']);
    assert.deepEqual(stack.snapshot().popups, []);

    // closeAll with a page being made and modals waiting: what is being made or waiting is never shown.
    log.length = 0;
    stack = stackIn(calls);
    gate = deferred();
    void stack.open(slow('home', 'page', log));
    await settled();
    const all = [
      stack.open(slow('shop', 'page', log, { until: () => gate.promise })),
      stack.open(slow('ask', 'modal', log)),
      stack.open(slow('later', 'modal', log))
    ];
    await settled();
    const closing = watch(stack.closeAll());
    await settled();
    assert.equal(closing.state, atOnce ? 'fulfilled' : 'pending');
    gate.resolve();
    await settled();
    assert.deepEqual(await Promise.all(all), [undefined, undefined, undefined]);
    assert.equal(log.includes('later:open'), false, 'a waiting modal is never made');
    assert.equal(log.includes('shop:show'), !atOnce);
    assert.deepEqual(stack.snapshot().pages, []);

    // A back function waits until its screen is shown; 'none' keeps a screen being made.
    let asked = 0;
    stack = stackIn(calls);
    gate = deferred();
    void stack.open(slow('home', 'page', []));
    await settled();
    const menu = slow('menu', 'popup', [], { back: () => asked++, until: () => gate.promise });
    void stack.open(menu);
    await settled();
    backed = watch(stack.back());
    await settled();
    assert.equal(backed.state, atOnce ? 'fulfilled' : 'pending');
    assert.equal(asked, 0);
    gate.resolve();
    await settled();
    assert.equal(backed.value, !atOnce, 'at once it was not there to ask');
    assert.equal(await stack.back(), true);
    assert.equal(asked, atOnce ? 1 : 2);
    assert.deepEqual(stack.snapshot().popups, ['menu']);
    const held = slow('held', 'popup', [], { back: 'none', until: () => new Promise(() => {}) });
    void stack.open(held);
    await settled();
    if (atOnce) {
      assert.equal(await stack.back(), false);
      assert.equal(stack.isOpen(held), true);
    }

    // A full stack counts screens being made; one closed while it is made stops counting at once.
    stack = stackIn(calls, { maxScreens: 2 });
    const never = () => new Promise(() => {});
    void stack.open(slow('a', 'page', [], { until: never }));
    void stack.open(slow('b', 'page', [], { until: never }));
    await settled();
    assert.throws(() => stack.open(screen('c', 'page')), { code: 'UI_SCREENS_FULL' });
    backed = watch(stack.back());
    await settled();
    if (atOnce) {
      assert.equal(backed.value, true);
      assert.doesNotThrow(() => void stack.open(screen('d', 'page')));
    } else {
      assert.equal(backed.state, 'pending', 'held behind a screen that is never made');
      assert.throws(() => stack.open(screen('d', 'page')), { code: 'UI_SCREENS_FULL' });
    }

    // A page made under a full-screen page asked for after it is told show, then cover, and is never in front.
    log.length = 0;
    stack = stackIn(calls);
    gate = deferred();
    void stack.open(slow('home', 'page', log));
    await settled();
    log.length = 0;
    void stack.open(slow('A', 'page', log, { until: () => gate.promise }));
    void stack.open(slow('B', 'page', log));
    await settled();
    gate.resolve();
    await settled();
    assert.deepEqual(
      log,
      atOnce
        ? ['A:open', 'B:open', 'B:show', 'home:cover', 'home:deactivate', 'B:activate', 'A:show', 'A:cover']
        : [
            'A:open',
            'A:show',
            'home:cover',
            'home:deactivate',
            'A:activate',
            'B:open',
            'B:show',
            'A:cover',
            'A:deactivate',
            'B:activate'
          ]
    );
    log.length = 0;
    await stack.back();
    assert.deepEqual(log, ['B:deactivate', 'B:hide', 'B:close', 'A:reveal', 'A:activate']);
    assert.deepEqual(stack.snapshot().covered, ['home']);
  });
}

// Break caught: a misspelt order taken for the default in silence.
test('SS25 calls is in-turn or at-once; anything else is refused', () => {
  for (const calls of ['in-turn', 'at-once', undefined])
    assert.equal(createUiScreenStack(calls === undefined ? {} : { calls }).snapshot().state, 'open');
  for (const calls of ['wait', 'At-once', '', null, 1, true])
    assert.throws(() => createUiScreenStack({ calls }), { code: 'UI_SCREENS_OPTIONS_INVALID' });
});

/** What a promise gave, with the modal shown and what was told by then, read without waiting for it. */
function whenSettled(stack, promise, log) {
  const seen = { state: 'pending' };
  const now = () => ({ modal: stack.snapshot().modal, log: [...log] });
  promise.then(
    value => Object.assign(seen, { state: 'fulfilled', value }, now()),
    reason => Object.assign(seen, { state: 'rejected', reason }, now())
  );
  return seen;
}

// The calls that close the modal shown while another waits its turn. In 7.2 they settled once that next modal was
// shown or had failed to be made; with 'in-turn' they still do, and with 'at-once' they settle in their own step.
for (const calls of orders) {
  const atOnce = calls === 'at-once';
  /**
   * The page home, the modal first shown and the modal second waiting, whose `open` settles when `gate` does; with
   * `third`, the modal third waits after second and is made at once. The log starts empty.
   */
  async function queued(log, gate, third = false) {
    const stack = stackIn(calls);
    const first = slow('first', 'modal', log);
    void stack.open(slow('home', 'page', log));
    const answers = [stack.open(first), stack.open(slow('second', 'modal', log, { until: () => gate.promise }))];
    if (third) answers.push(stack.open(slow('third', 'modal', log)));
    await settled();
    assert.equal(stack.snapshot().modal, 'first');
    log.length = 0;
    return { stack, first, answers: answers.map(watch) };
  }
  const closed = ['first:deactivate', 'first:hide', 'first:close', 'home:activate', 'second:open'],
    shown = ['second:show', 'home:deactivate', 'second:activate'];

  // Break caught: with the order of 7.2, code that awaited the close of a modal going on before the modal waiting
  // after it is shown, or has failed to be made and the one after it is shown.
  test(`SS26 [${calls}] close of the modal shown while the next one is made`, async () => {
    const log = [],
      gate = deferred();
    const { stack, first, answers } = await queued(log, gate);
    const closing = whenSettled(stack, stack.close(first, 'done'), log);
    await settled();
    assert.equal(answers[0].value, 'done', 'the closed modal gives its result when it closes');
    assert.deepEqual(log, closed);
    if (atOnce) assert.deepEqual(closing, { state: 'fulfilled', value: undefined, modal: undefined, log: closed });
    else assert.equal(closing.state, 'pending', 'the close waits for the next modal, as in 7.2');
    gate.resolve();
    await settled();
    assert.deepEqual(closing, {
      state: 'fulfilled',
      value: undefined,
      modal: atOnce ? undefined : 'second',
      log: atOnce ? closed : [...closed, ...shown]
    });
    assert.equal(stack.snapshot().modal, 'second');
    assert.equal(answers[1].state, 'pending');

    // The next modal fails to be made: the close waits for the modal after it, as in 7.2.
    const more = [],
      broken = deferred();
    const other = await queued(more, broken, true);
    const failing = whenSettled(other.stack, other.stack.close(other.first), more);
    await settled();
    assert.equal(failing.state, atOnce ? 'fulfilled' : 'pending');
    broken.reject(new Error('no art'));
    await settled();
    assert.equal(other.answers[1].reason?.message, 'no art');
    const after = [...closed, 'third:open', 'third:show', 'home:deactivate', 'third:activate'];
    assert.deepEqual(more, after);
    assert.deepEqual(failing, {
      state: 'fulfilled',
      value: undefined,
      modal: atOnce ? undefined : 'third',
      log: atOnce ? closed : after
    });

    // A hook of the closed modal that throws rejects the close when it settles, as in 7.2.
    const told = [],
      late = deferred();
    const shaky = stackIn(calls, { onError: cause => told.push(cause.message) });
    const clumsy = screen('clumsy', 'modal', {
      make: () => ({
        hide() {
          throw new Error('hide failed');
        }
      })
    });
    void shaky.open(screen('home', 'page'));
    void shaky.open(clumsy);
    void shaky.open(slow('next', 'modal', [], { until: () => late.promise }));
    await settled();
    const refused = whenSettled(shaky, shaky.close(clumsy), []);
    await settled();
    assert.equal(refused.state, atOnce ? 'rejected' : 'pending');
    late.resolve();
    await settled();
    assert.equal(refused.state, 'rejected');
    assert.equal(refused.reason.message, 'hide failed');
    assert.equal(refused.modal, atOnce ? undefined : 'next');
    assert.deepEqual(told, []);
  });

  // Break caught: with the order of 7.2, the back key's promise settling before the modal waiting after the one it
  // closed is shown.
  test(`SS27 [${calls}] the back key on the modal shown while the next one is made`, async () => {
    const log = [],
      gate = deferred();
    const { stack, answers } = await queued(log, gate);
    const backed = whenSettled(stack, stack.back(), log);
    await settled();
    assert.equal(answers[0].state, 'fulfilled');
    assert.deepEqual(log, closed);
    if (atOnce) assert.deepEqual(backed, { state: 'fulfilled', value: true, modal: undefined, log: closed });
    else assert.equal(backed.state, 'pending', 'the back key waits for the next modal, as in 7.2');
    gate.resolve();
    await settled();
    assert.deepEqual(backed, {
      state: 'fulfilled',
      value: true,
      modal: atOnce ? undefined : 'second',
      log: atOnce ? closed : [...closed, ...shown]
    });
    assert.equal(stack.active?.id, 'second');
  });

  // Break caught: closeAll making, or waiting for, a modal it closes with the others, or touching the modals when it
  // is asked for the popups. It closes the waiting modals with the one shown, so no modal is made after it.
  test(`SS28 [${calls}] closeAll with modals waiting settles in its own step`, async () => {
    const log = [],
      gate = deferred();
    const { stack, answers } = await queued(log, gate);
    void stack.open(slow('tip', 'popup', log));
    await settled();
    log.length = 0;
    const popups = whenSettled(stack, stack.closeAll('popup'), log);
    await settled();
    assert.deepEqual(popups, { state: 'fulfilled', value: undefined, modal: 'first', log: ['tip:hide', 'tip:close'] });
    assert.deepEqual(stack.snapshot().waiting, ['second']);
    log.length = 0;
    const modals = whenSettled(stack, stack.closeAll('modal'), log);
    await settled();
    const shut = ['first:deactivate', 'first:hide', 'first:close', 'home:activate'];
    assert.deepEqual(modals, { state: 'fulfilled', value: undefined, modal: undefined, log: shut });
    assert.deepEqual(
      answers.map(answer => answer.state),
      ['fulfilled', 'fulfilled']
    );
    gate.resolve();
    await settled();
    assert.deepEqual(log, shut, 'the waiting modal is never made');
    assert.deepEqual(stack.snapshot().waiting, []);
    assert.equal(stack.active?.id, 'home');
  });
}

/** The snapshots a listener of `stack` is told: the screen in front, the modal shown, those waiting and the state. */
function listen(stack) {
  const told = [];
  stack.onChange(now => told.push(snap(now.active, now.modal, [...now.waiting], now.state)));
  return told;
}
/** A snapshot as `listen` records it. */
const snap = (active, modal = undefined, waiting = [], state = 'open') => ({ active, modal, waiting, state });

// What listeners are told. In 7.2 a close that found its screen closed told them nothing; a screen's own close that
// found it closed, and a popTo or closeAll that closed nothing, told them all the same; and a modal that failed to be
// made was told of once the modal after it was made. With 'in-turn' that stays so; with 'at-once' a call that changes
// nothing tells them nothing.
for (const calls of orders) {
  const atOnce = calls === 'at-once';

  // Break caught: listeners told of a close that found its screen closed by the call before it, which changes nothing.
  test(`SS29 [${calls}] a close of a screen that has closed tells no listener`, async () => {
    const stack = stackIn(calls);
    const home = screen('home', 'page'),
      shop = screen('shop', 'page'),
      tip = screen('tip', 'popup');
    void stack.open(home);
    void stack.open(shop);
    const answer = stack.open(tip);
    await settled();
    const told = listen(stack);
    // Asked twice in one turn: the second close finds the popup closed by the first.
    await Promise.all([stack.close(tip, 'first'), stack.close(tip, 'second')]);
    await settled();
    assert.equal(await answer, 'first');
    assert.deepEqual(told, [snap('shop')]);
    // A popTo of a page closed by the call before it does nothing either.
    await Promise.all([stack.close(shop), stack.popTo(shop)]);
    await settled();
    assert.deepEqual(told, [snap('shop'), snap('home')]);
  });

  // Break caught: with 'at-once', listeners told after a call that closed nothing; with 'in-turn', told otherwise
  // than in 7.2.
  test(`SS30 [${calls}] a call that closes nothing tells listeners ${atOnce ? 'nothing' : 'as in 7.2'}`, async () => {
    const stack = stackIn(calls);
    let context;
    const home = screen('home', 'page'),
      tip = screen('tip', 'popup', {
        make(given) {
          context = given;
          return {};
        }
      });
    void stack.open(home);
    void stack.open(tip);
    await settled();
    const told = listen(stack);
    // The popup's own close, asked in the turn of a close of it.
    void stack.close(tip);
    context.close();
    await settled();
    // A layer with nothing in it, and the screen in front with nothing over it.
    await stack.closeAll('modal');
    await stack.popTo(home);
    await settled();
    assert.deepEqual(told, atOnce ? [snap('home')] : [snap('home'), snap('home'), snap('home'), snap('home')]);
    // Disposed with nothing open: closing nothing, then the stack.
    await stack.close(home);
    told.length = 0;
    await stack.dispose();
    const gone = snap(undefined, undefined, [], 'closed');
    assert.deepEqual(told, atOnce ? [gone] : [snap(undefined), gone]);
  });

  // Break caught: with the order of 7.2, listeners told of a modal that failed to be made before the modal after it
  // is made, or the close that began its making settling before they are told.
  test(`SS31 [${calls}] listeners told of a modal that fails while the next is made`, async () => {
    // The modal second fails when its making ends, or at once, in the step of the close.
    for (const atFirst of [false, true]) {
      const log = [],
        broken = deferred(),
        late = deferred();
      const stack = stackIn(calls);
      const first = slow('first', 'modal', log);
      const second = atFirst
        ? screen('second', 'modal', {
            make() {
              throw new Error('no art');
            }
          })
        : slow('second', 'modal', log, { until: () => broken.promise });
      void stack.open(slow('home', 'page', log));
      void stack.open(first);
      const failing = watch(stack.open(second));
      void stack.open(slow('third', 'modal', log, { until: () => late.promise }));
      await settled();
      const told = listen(stack);
      let toldWhenClosed;
      void stack.close(first).then(() => {
        toldWhenClosed = told.length;
      });
      await settled();
      const queue = snap('home', undefined, ['second', 'third']),
        left = snap('home');
      // With 'at-once' listeners are also told of second leaving the queue, when its making outlasts the close.
      const begun = atOnce && !atFirst ? [queue, snap('home', undefined, ['third'])] : [queue];
      if (!atFirst) {
        assert.deepEqual(told, begun);
        broken.reject(new Error('no art'));
        await settled();
      }
      assert.equal(failing.reason?.message, 'no art');
      assert.deepEqual(told, atOnce ? [...begun, left] : [queue], 'in turn, nothing until the next modal is made');
      late.resolve();
      await settled();
      const shown = snap('third', 'third');
      assert.deepEqual(told, atOnce ? [...begun, left, shown] : [queue, shown, shown]);
      // At once the close settles in its step, after what that step told; in turn after the last of them.
      assert.equal(toldWhenClosed, atOnce ? 2 : 3);
    }
  });
}

// When listeners are told of the queue of modals and of screens never shown. By default they are told after each
// change to the snapshot, and only then; with 'in-turn' where 7.2 told them, which left the queue out.
for (const calls of orders) {
  const atOnce = calls === 'at-once';

  // Break caught: with 'at-once', a modal joining the queue, or leaving it to be made, changing the snapshot without
  // a word to listeners; with 'in-turn', listeners told of the queue, which 7.2 did not do.
  test(`SS32 [${calls}] listeners told of modals that join and leave the queue`, async () => {
    const log = [],
      gate = deferred();
    const stack = stackIn(calls);
    const first = slow('first', 'modal', log),
      last = slow('last', 'modal', log);
    void stack.open(slow('home', 'page', log));
    void stack.open(first);
    await settled();
    const told = listen(stack);
    void stack.open(slow('second', 'modal', log, { until: () => gate.promise }));
    void stack.open(last);
    await settled();
    const joined = [snap('first', 'first', ['second']), snap('first', 'first', ['second', 'last'])];
    assert.deepEqual(told, atOnce ? joined : []);
    told.length = 0;
    // The close, then second leaving the queue to be made.
    void stack.close(first);
    await settled();
    const closed = snap('home', undefined, ['second', 'last']);
    assert.deepEqual(told, atOnce ? [closed, snap('home', undefined, ['last'])] : [closed]);
    told.length = 0;
    gate.resolve();
    await settled();
    assert.deepEqual(told, [snap('second', 'second', ['last'])]);
    // A modal that leaves the queue closed is told of in both orders.
    told.length = 0;
    await stack.close(last);
    assert.deepEqual(told, [snap('second', 'second')]);
  });

  // Break caught: with 'at-once', listeners told of a page that was never shown, whose failure or close leaves the
  // snapshot as it was; with 'in-turn', told otherwise than in 7.2.
  test(`SS33 [${calls}] listeners and pages that are never shown`, async () => {
    const log = [],
      broken = deferred(),
      late = deferred();
    const stack = stackIn(calls);
    void stack.open(slow('home', 'page', log));
    await settled();
    const told = listen(stack);
    const failing = watch(stack.open(slow('shop', 'page', log, { until: () => broken.promise })));
    await settled();
    broken.reject(new Error('no art'));
    await settled();
    assert.equal(failing.reason?.message, 'no art');
    // 7.2 told listeners of the failure, with the snapshot as it was.
    assert.deepEqual(told, atOnce ? [] : [snap('home')]);
    told.length = 0;
    // A page closed while it is made; with 'in-turn' the close waits until the page is shown.
    const bag = slow('bag', 'page', log, { until: () => late.promise });
    void stack.open(bag);
    void stack.close(bag);
    await settled();
    late.resolve();
    await settled();
    assert.deepEqual(told, atOnce ? [] : [snap('bag'), snap('home')]);
    assert.equal(stack.active?.id, 'home');
  });
}
