// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('./v8/project-bootstrap.js', import.meta.url), 'utf8');

test('native text disposal reports AbortError and preserves existing implementations', () => {
  const vm = {};
  runInNewContext(source, vm);
  const reason = new vm.DOMException('disposed', 'AbortError');
  assert.equal(reason.message, 'disposed');
  assert.equal(reason.name, 'AbortError');
  assert.equal(new vm.DOMException().name, 'Error');
  const provided = {DOMException};
  runInNewContext(source, provided);
  assert.equal(provided.DOMException, DOMException);
});

test('a pending project factory can finish on a native timer or abort before it fires', async () => {
  const timers = new Map();
  const failures = [];
  const vm = {
    EgretNativePlayer: {
      now: () => 12.5,
      schedule: (id, ms) => timers.set(id, ms),
      cancel: id => timers.delete(id),
      failure: message => failures.push(message)
    }
  };
  runInNewContext(source, vm);
  assert.equal(vm.performance.now(), 12.5);
  const opening = awaitableGame(vm);
  assert.equal(timers.get(opening.timer), 20);
  vm.EgretRuntimeTasks.fire(opening.timer);
  assert.equal(await opening.result, 'ready');
  // A late native callback after clearTimeout must leave the project closed.
  const cancelled = awaitableGame(vm);
  cancelled.controller.abort('closed');
  cancelled.controller.abort('again');
  assert.equal(timers.has(cancelled.timer), false);
  vm.EgretRuntimeTasks.fire(cancelled.timer);
  assert.equal(await cancelled.result, 'closed');
  assert.equal(cancelled.controller.signal.reason, 'closed');
  assert.throws(() => cancelled.controller.signal.throwIfAborted(), e => e === 'closed');
  assert.deepEqual(failures, []);
  assert.equal(vm.document, undefined);
});

function awaitableGame(vm) {
  const controller = new vm.AbortController();
  let timer;
  const result = new Promise(resolve => {
    timer = vm.setTimeout(resolve, 20, 'ready');
    controller.signal.addEventListener('abort', () => {
      vm.clearTimeout(timer);
      resolve(controller.signal.reason);
    }, { once: true });
  });
  return { controller, timer, result };
}

test('abort reaches remaining listeners after cancellation and listener removal', () => {
  const failures = [];
  const vm = { EgretNativePlayer: { failure: message => failures.push(message) } };
  runInNewContext(source, vm);
  const controller = new vm.AbortController();
  const seen = [];
  const skip = () => seen.push('removed');
  controller.signal.addEventListener('abort', () => {
    controller.signal.removeEventListener('abort', skip);
    throw Error('listener failed');
  });
  controller.signal.addEventListener('abort', skip);
  const observer = { handleEvent: event => seen.push(event.target.reason.name) };
  controller.signal.addEventListener('abort', observer);
  controller.signal.onabort = () => seen.push('onabort');
  controller.abort();
  assert.deepEqual(seen, ['AbortError', 'onabort']);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /^Error: listener failed\n    at /);
});

test('an error tells where it is and what led to it, whatever a game throws', () => {
  const vm = {};
  runInNewContext(source, vm);
  const { text, watch, take } = vm.EgretRuntimeErrors;
  const told = runInNewContext(`text(new AggregateError([new Error('one'), 'two'], 'Both failed', {cause: new TypeError('no such name')}))`,
    { text }, { filename: 'game.js' });
  assert.deepEqual(told.split('\n').filter(line => !line.startsWith('    at ')),
    ['AggregateError: Both failed', 'Caused by: TypeError: no such name', 'Caused by: Error: one', 'Caused by: two']);
  assert.match(told, /\n    at game\.js:1:/);

  // What a game throws need not be an error, nor have a text.
  assert.equal(text('plain'), 'plain');
  assert.equal(text(undefined), 'undefined');
  assert.equal(text(Object.create(null)), 'An error that has no text');
  assert.equal(text({ get stack() { throw Error('no'); }, toString: () => 'odd' }), 'odd');
  const ring = new Error('round');
  ring.cause = ring;
  assert.equal(text(ring).match(/Error: round/g).length, 5);
  assert.equal(text(new Error('x'.repeat(20000))).length, 16384);

  const project = { drawn: 0, frame(ms) { this.drawn++; if (ms > 1) throw Error('late'); return ms; } };
  const watched = watch(project, ['frame']);
  assert.equal(watched.frame(1), 1);
  assert.throws(() => watched.frame(2), /late/);
  assert.equal(project.drawn, 2);
  assert.match(take(), /^Error: late\n    at /);
  assert.equal(take(), undefined);
});

test('the console of a debug build writes to the log of the app', () => {
  const said = [], quiet = [];
  const vm = { EgretNativePlayer: { log: (...line) => said.push(line) }, console: { log: () => quiet.push('log'), table: () => quiet.push('table') } };
  runInNewContext(source, vm);
  vm.console.log('unheard');
  vm.EgretRuntimeErrors.openConsole();
  runInNewContext(`
    class Hero {}
    const ring = {};
    ring.ring = ring;
    console.log('gold', 3, undefined, null, {a: [1, 2]}, [true], ring, new Hero(), Symbol('s'));
    console.error(new RangeError('too far'));
    console.warn('x'.repeat(20000));
    console.table([]);
  `, vm, { filename: 'game.js' });
  assert.deepEqual(quiet, ['log', 'table']);
  assert.deepEqual(said[0], ['log', 'gold 3 undefined null {"a":[1,2]} [true] [object Object] [object Object] Symbol(s)']);
  assert.equal(said[1][0], 'error');
  assert.match(said[1][1], /^RangeError: too far\n    at game\.js:/);
  assert.deepEqual([said[2][0], said[2][1].length], ['warn', 16384]);
});

test('deferred V8 scripts share one request, fail once per isolate, and reject pending work on close', async () => {
  const calls = [];
  const context = { EgretNativePlayer: {
    requestScriptGroup(name) {
      calls.push(name);
      return ['battle', 'broken', 'pending'].includes(name);
    }
  }};
  runInNewContext(source, context);
  const service = context.EgretRuntimeScripts;
  const tasks = context.EgretRuntimeTasks;
  const first = service.loadGroup('battle');
  assert.equal(service.loadGroup('battle'), first);
  tasks.scriptGroupResult('battle', null);
  await first;
  await service.loadGroup('battle');
  const failed = service.loadGroup('broken');
  tasks.scriptGroupResult('broken', 'broken.js: invalid syntax');
  await assert.rejects(failed, /broken\.js/);
  await assert.rejects(service.loadGroup('broken'), /broken\.js/);
  await assert.rejects(service.loadGroup('unknown'), /Unknown script group/);
  const pending = service.loadGroup('pending');
  tasks.closeScripts();
  await assert.rejects(pending, {name: 'AbortError'});
  tasks.scriptGroupResult('pending', null);
  await assert.rejects(service.loadGroup('battle'), {name: 'AbortError'});
  assert.deepEqual(calls, ['battle', 'broken', 'unknown', 'pending']);
});
