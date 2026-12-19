// SPDX-License-Identifier: Apache-2.0
// A labelled UNIT of the Basis Universal worker transcoder. Under the permission for built engine/dist/rendering
// helpers, it imports rendering/ktx2BasisWorker.js and rendering/ktx2Basis.js: it runs the worker script in a scope of
// its own, whose messages are structured clones delivered on a later task as between threads, and drives the pool
// with workers it starts itself. A structural stand-in follows the calling conventions of the official module. It
// replaces no global and starts no real worker; what a browser's worker does is checked in a real page.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  BASIS_WORKER_SOURCE,
  basisWorkerInit,
  basisWorkerJob,
  createBasisWorkerPool,
  readBasisWorkerReply
} from '../../packages/engine/dist/rendering/ktx2BasisWorker.js';
import {
  Ktx2TranscodeError,
  checkKtx2TranscodeRequest,
  createBasisTranscoder
} from '../../packages/engine/dist/rendering/ktx2Basis.js';

const TRANSCODER_URL = 'https://cdn.invalid/vendor/basis/basis_transcoder.js',
  WASM_URL = 'https://cdn.invalid/vendor/basis/basis_transcoder.wasm',
  WASM = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0]);

/** A KTX 2.0 header of a UASTC file with `levels` levels; the stand-in reads nothing else. */
function file(width, height, levels = 1) {
  const bytes = new Uint8Array(80 + 24 * levels + 16 * levels),
    view = new DataView(bytes.buffer);
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  [0, 1, width, height, 0, 0, 1, levels, 0].forEach((value, index) => view.setUint32(12 + index * 4, value, true));
  for (let level = 0; level < levels; level++) {
    view.setBigUint64(80 + level * 24, BigInt(80 + 24 * levels + 16 * level), true);
    view.setBigUint64(88 + level * 24, 16n, true);
  }
  return bytes;
}
const blockBytes = (width, height) => Math.ceil(width / 4) * Math.ceil(height / 4) * 16;

/** A structural stand-in of an initialized Basis Universal module; each level is filled with `format * 10 + level`. */
function basisStandIn(changes = {}) {
  const calls = [];
  const behaviour = { valid: true, alpha: true, start: true, transcoded: true, ...changes };
  class KTX2File {
    constructor(data) {
      if (behaviour.open !== undefined) throw behaviour.open;
      this.data = data;
      calls.push('open');
    }
    isValid() {
      return behaviour.valid;
    }
    getHasAlpha() {
      return behaviour.alpha;
    }
    startTranscoding() {
      return behaviour.start;
    }
    getImageTranscodedSizeInBytes(level, layer, face, format) {
      if (behaviour.size !== undefined) return behaviour.size;
      const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
      const width = Math.max(1, view.getUint32(20, true) >> level),
        height = Math.max(1, view.getUint32(24, true) >> level);
      return format === 13 ? width * height * 4 : blockBytes(width, height);
    }
    transcodeImage(pixels, level, layer, face, format) {
      pixels.fill(format * 10 + level);
      return behaviour.transcoded;
    }
    close() {
      calls.push('close');
    }
    delete() {
      calls.push('delete');
    }
  }
  return {
    calls,
    module: {
      initializeBasis() {
        calls.push('initializeBasis');
        if (behaviour.initialize !== undefined) throw behaviour.initialize;
      },
      KTX2File
    }
  };
}

const later = () => new Promise(resolve => setImmediate(resolve));
async function settle(times = 12) {
  for (let i = 0; i < times; i++) await later();
}
/** Whether a promise has settled by now, and how. */
function watch(promise) {
  const state = { settled: false, value: undefined, error: undefined };
  promise.then(
    value => Object.assign(state, { settled: true, value }),
    error => Object.assign(state, { settled: true, error })
  );
  return state;
}
const reason = (expected, message) => error => {
  assert.ok(error instanceof Ktx2TranscodeError, String(error));
  assert.equal(error.reason, expected);
  if (message !== undefined) assert.match(error.message, message);
  return true;
};

/**
 * Workers that run the script: what the page posts reaches the script's listener, and what the script posts reaches
 * the pool, each a structured clone with its transfers, on a later task. `environment` may change how the n-th worker
 * starts, what its importScripts does and what its fetch answers, and the module; replies may be held until
 * `release`. The script of the transcoder defines BASIS, which resolves to the stand-in module.
 */
function scriptWorkers(environment = {}) {
  const started = [],
    held = [];
  let holding = false;
  const env = { stand: basisStandIn(environment.module), log: [], ...environment };
  const defineBasis = self => {
    self.BASIS = async moduleArg => {
      env.log.push(['BASIS', [...moduleArg.wasmBinary]]);
      return env.stand.module;
    };
  };
  const start = events => {
    const index = started.length + 1;
    if (env.start !== undefined) env.start(index);
    const worker = { posted: [], terminated: false, listener: undefined };
    const deliver = data => {
      if (!worker.terminated) events.message(data);
    };
    const self = {
      addEventListener(type, listener) {
        if (type === 'message') worker.listener = listener;
      },
      postMessage(message, transfer = []) {
        const data = structuredClone(message, { transfer });
        if (holding && (data.type === 'result' || data.type === 'error')) held.push(deliver.bind(null, data));
        else setImmediate(deliver, data);
      }
    };
    const importScripts = url => {
      env.log.push(['importScripts', url]);
      if (env.script !== undefined) env.script(self, index, defineBasis);
      else defineBasis(self);
    };
    const fetch = async url => {
      env.log.push(['fetch', url]);
      return env.fetch !== undefined ? env.fetch(index) : new Response(WASM);
    };
    new Function('self', 'importScripts', 'fetch', BASIS_WORKER_SOURCE)(self, importScripts, fetch);
    const port = {
      post(message, transfer) {
        if (worker.terminated) throw new Error('the worker was terminated');
        worker.posted.push(message.type === 'transcode' ? message.id : message.type);
        const data = structuredClone(message, { transfer: [...transfer] });
        setImmediate(() => {
          if (!worker.terminated) worker.listener?.({ data });
        });
      },
      terminate() {
        worker.terminated = true;
      }
    };
    started.push(worker);
    return port;
  };
  return {
    env,
    started,
    start,
    hold() {
      holding = true;
    },
    release() {
      holding = false;
      for (const deliver of held.splice(0)) setImmediate(deliver);
    }
  };
}
/** Workers the test answers for itself: it reads what each was posted and calls its events. */
function manualWorkers() {
  const started = [];
  return {
    started,
    start(events) {
      const worker = {
        events,
        posted: [],
        terminated: false,
        post(message, transfer) {
          worker.posted.push({ message, transfer });
        },
        terminate() {
          worker.terminated = true;
        }
      };
      started.push(worker);
      return worker;
    }
  };
}
const pool = (workers, count = 1) =>
  createBasisWorkerPool({ start: workers.start, transcoderUrl: TRANSCODER_URL, wasmUrl: WASM_URL, workers: count });

test('KBW01 the worker script is a classic script that declares no global and loads the module from two addresses', async () => {
  assert.doesNotThrow(() => new vm.Script(BASIS_WORKER_SOURCE));
  // The boundary scan strips comments before it reads a file; the script holds nothing a comment would hide.
  assert.doesNotMatch(BASIS_WORKER_SOURCE, /\/\/|\/\*/);
  const context = vm.createContext({ self: { addEventListener() {} }, importScripts() {}, fetch() {} });
  vm.runInContext(BASIS_WORKER_SOURCE, context);
  assert.deepEqual(Object.keys(context), ['self', 'importScripts', 'fetch']);

  const workers = scriptWorkers();
  const transcoder = pool(workers);
  const result = await transcoder.transcode({ file: file(8, 8), target: 'bc7' });
  assert.equal(result.levels[0][0], 60);
  assert.deepEqual(workers.env.log, [
    ['importScripts', TRANSCODER_URL],
    ['fetch', WASM_URL],
    ['BASIS', [...WASM]]
  ]);
  assert.deepEqual(workers.env.stand.calls.slice(0, 2), ['initializeBasis', 'open']);
  assert.deepEqual(workers.started[0].posted, ['init', 1]);
});

test('KBW02 the messages carry a transferred copy of the file and replies are read from their own fields', () => {
  assert.deepEqual(basisWorkerInit(TRANSCODER_URL, WASM_URL).message, {
    type: 'init',
    transcoderUrl: TRANSCODER_URL,
    wasmUrl: WASM_URL
  });
  const bytes = file(13, 7, 2);
  const kept = bytes.slice();
  const job = basisWorkerJob(7, checkKtx2TranscodeRequest({ file: bytes, target: 'etc2-rgba8', firstLevel: 1 }));
  assert.deepEqual(
    { ...job.message, file: [...new Uint8Array(job.message.file)] },
    { type: 'transcode', id: 7, file: [...kept], format: 1, firstLevel: 1, levelCount: 1 }
  );
  assert.deepEqual(job.transfer, [job.message.file]);
  structuredClone(job.message, { transfer: job.transfer });
  assert.equal(job.message.file.detached, true);
  assert.deepEqual(bytes, kept);

  const level = new ArrayBuffer(16);
  for (const reply of [
    { type: 'ready' },
    { type: 'failed', stage: 'wasm', message: 'HTTP status 404' },
    { type: 'result', id: 3, hasAlpha: false, levels: [level] },
    { type: 'error', id: 3, reason: 'level', message: 'level 0 could not be transcoded' }
  ])
    assert.deepEqual(readBasisWorkerReply(reply), reply);
  for (const data of [
    null,
    'ready',
    {},
    { type: 'done' },
    { type: 'failed', stage: 'disk', message: '' },
    { type: 'failed', stage: 'wasm' },
    { type: 'result', hasAlpha: true, levels: [] },
    { type: 'result', id: 1.5, hasAlpha: true, levels: [] },
    { type: 'result', id: 1, hasAlpha: 1, levels: [] },
    { type: 'result', id: 1, hasAlpha: true, levels: [new Uint8Array(16)] },
    { type: 'error', id: 1, reason: 'closed', message: '' },
    Object.create({ type: 'ready' }),
    {
      get type() {
        return 'ready';
      }
    }
  ])
    assert.throws(() => readBasisWorkerReply(data), reason('worker', /^the worker answered /));
});

test('KBW03 a worker gives what the same-thread transcoder gives, and the caller keeps its file', async () => {
  const workers = scriptWorkers();
  const transcoder = pool(workers);
  const same = createBasisTranscoder(basisStandIn().module);
  const bytes = file(13, 7, 3),
    kept = bytes.slice();
  for (const target of ['astc-4x4', 'bc7', 'etc2-rgba8', 'etc2-rgb8', 'bc3', 'bc1', 'rgba8']) {
    for (const request of [
      { file: bytes, target },
      { file: bytes, target, firstLevel: 1, levelCount: 2 }
    ]) {
      const [worker, local] = await Promise.all([transcoder.transcode(request), same.transcode(request)]);
      assert.ok(Object.isFrozen(worker) && Object.isFrozen(worker.levels));
      assert.ok(worker.levels.every(level => level instanceof Uint8Array));
      assert.deepEqual(
        { ...worker, levels: worker.levels.map(level => [...level]) },
        { ...local, levels: local.levels.map(level => [...level]) }
      );
    }
  }
  assert.deepEqual(bytes, kept);
  assert.equal(workers.started.length, 1);
  // Every file the worker opened was closed and deleted.
  const calls = workers.env.stand.calls;
  assert.equal(calls.filter(call => call === 'open').length, 14);
  assert.equal(calls.filter(call => call === 'close').length, 14);
  assert.equal(calls.filter(call => call === 'delete').length, 14);
});

test('KBW04 requests wait in order for a worker; two workers take two at once and no more start', async () => {
  const one = scriptWorkers();
  const single = pool(one);
  const order = [];
  await Promise.all(
    [1, 2, 3].map(n =>
      single.transcode({ file: file(4, 4 * n), target: 'bc7' }).then(result => order.push(result.height))
    )
  );
  assert.deepEqual(order, [4, 8, 12]);
  assert.deepEqual(one.started.length, 1);
  assert.deepEqual(one.started[0].posted, ['init', 1, 2, 3]);

  const two = scriptWorkers();
  two.hold();
  const parallel = pool(two, 2);
  const requests = [1, 2, 3].map(n => watch(parallel.transcode({ file: file(4, 4 * n), target: 'bc7' })));
  await settle();
  assert.equal(two.started.length, 2);
  assert.deepEqual(
    two.started.map(worker => worker.posted),
    [
      ['init', 1],
      ['init', 2]
    ]
  );
  assert.ok(requests.every(request => !request.settled));
  two.release();
  await settle();
  assert.deepEqual(
    requests.map(request => request.value?.height),
    [4, 8, 12]
  );
  // The third waited for the first worker to be free; no third worker was started.
  assert.deepEqual(
    two.started.map(worker => worker.posted),
    [
      ['init', 1, 3],
      ['init', 2]
    ]
  );
});

test('KBW05 a waiting request is withdrawn at once; a started one is refused with its reason when the worker answers', async () => {
  const workers = scriptWorkers();
  workers.hold();
  const transcoder = pool(workers);
  const first = new AbortController(),
    second = new AbortController();
  const running = watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' }, first.signal));
  const waiting = watch(transcoder.transcode({ file: file(8, 8), target: 'bc7' }, second.signal));
  await settle();
  assert.deepEqual(workers.started[0].posted, ['init', 1]);
  const withdrawn = new Error('withdrawn'),
    dropped = new Error('dropped');
  second.abort(withdrawn);
  await later();
  assert.equal(waiting.error, withdrawn);
  first.abort(dropped);
  await settle();
  assert.equal(running.settled, false);
  workers.release();
  await settle();
  assert.equal(running.error, dropped);
  // The withdrawn request never reached the worker, which takes the next one.
  const next = await transcoder.transcode({ file: file(12, 4), target: 'rgba8' });
  assert.deepEqual([next.width, next.levels[0].byteLength], [12, 12 * 4 * 4]);
  assert.deepEqual(workers.started[0].posted, ['init', 1, 3]);
  // A signal aborted before the request is made refuses it at once.
  const before = new AbortController(),
    early = new Error('early');
  before.abort(early);
  await assert.rejects(
    transcoder.transcode({ file: file(4, 4), target: 'bc7' }, before.signal),
    error => error === early
  );
  assert.deepEqual(workers.started[0].posted, ['init', 1, 3]);
});

test('KBW06 closing refuses what is unfinished and every later request, and ends every worker', async () => {
  const workers = scriptWorkers();
  workers.hold();
  const transcoder = pool(workers, 2);
  const abort = new AbortController(),
    left = new Error('left');
  const requests = [
    watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' }, abort.signal)),
    watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' })),
    watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' }))
  ];
  await settle();
  abort.abort(left);
  transcoder.close();
  transcoder.close();
  await later();
  assert.equal(requests[0].error, left);
  for (const request of requests.slice(1)) assert.ok(reason('closed', /closed/)(request.error));
  assert.ok(workers.started.every(worker => worker.terminated));
  workers.release();
  await settle();
  await assert.rejects(transcoder.transcode({ file: file(4, 4), target: 'bc7' }), reason('closed'));
  assert.equal(workers.started.length, 2);
});

test('KBW07 a worker that cannot load refuses what waits, and the next request starts another', async () => {
  // Only the first worker fails; the ones after it load the stand-in.
  for (const [environment, stage] of [
    [
      {
        script(self, index, defineBasis) {
          if (index === 1) throw new Error('blocked by policy');
          defineBasis(self);
        }
      },
      /script: Error: blocked by policy/
    ],
    [
      {
        script(self, index, defineBasis) {
          if (index > 1) defineBasis(self);
        }
      },
      /script: the script defines no BASIS function/
    ],
    [{ fetch: index => (index === 1 ? new Response(null, { status: 404 }) : new Response(WASM)) }, /wasm: .*404/],
    [
      {
        fetch(index) {
          if (index === 1) throw new TypeError('network');
          return new Response(WASM);
        }
      },
      /wasm: TypeError: network/
    ]
  ]) {
    const workers = scriptWorkers(environment);
    const transcoder = pool(workers);
    const failed = [1, 2].map(() => transcoder.transcode({ file: file(4, 4), target: 'bc7' }));
    for (const request of failed) await assert.rejects(request, reason('load', stage));
    assert.equal(workers.started[0].terminated, true);
    assert.equal((await transcoder.transcode({ file: file(4, 4), target: 'bc7' })).levels[0][0], 60);
    assert.equal(workers.started.length, 2);
  }
  // A module that does not start: initializeBasis or the factory throws.
  await assert.rejects(
    pool(scriptWorkers({ module: { initialize: new Error('no memory') } })).transcode({
      file: file(4, 4),
      target: 'bc7'
    }),
    reason('load', /module: Error: no memory/)
  );
  const rejecting = scriptWorkers({
    script: self => {
      self.BASIS = async () => {
        throw new Error('instantiate failed');
      };
    }
  });
  await assert.rejects(
    pool(rejecting).transcode({ file: file(4, 4), target: 'bc7' }),
    reason('load', /module: Error: instantiate failed/)
  );
  // A page that cannot start a worker at all.
  const cause = new Error('no workers here');
  const refused = scriptWorkers({
    start() {
      throw cause;
    }
  });
  await assert.rejects(pool(refused).transcode({ file: file(4, 4), target: 'bc7' }), error => {
    assert.ok(reason('load', /could not be started/)(error));
    assert.equal(error.cause, cause);
    return true;
  });
});

test('KBW08 a worker that fails, or answers out of turn, refuses the request it has and is ended', async () => {
  const workers = manualWorkers();
  const transcoder = pool(workers);
  // Failing while it loads.
  const loading = watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' }));
  await later();
  const crash = new Error('script error');
  workers.started[0].events.error(crash);
  await later();
  assert.ok(reason('load', /the worker failed/)(loading.error));
  assert.equal(loading.error.cause, crash);
  assert.equal(workers.started[0].terminated, true);

  const ready = async worker => {
    assert.deepEqual(worker.posted[0].message, { type: 'init', transcoderUrl: TRANSCODER_URL, wasmUrl: WASM_URL });
    worker.events.message({ type: 'ready' });
    await later();
    return worker.posted.at(-1).message;
  };
  for (const [answer, expected] of [
    [(worker, job) => worker.events.error(new Error('out of memory')), reason('worker', /the worker failed/)],
    [(worker, job) => worker.events.message({ type: 'ready' }), reason('worker', /out of turn/)],
    [
      (worker, job) => worker.events.message({ type: 'result', id: job.id + 1, hasAlpha: true, levels: [] }),
      reason('worker', /another request/)
    ],
    [(worker, job) => worker.events.message({ type: 'progress', id: job.id }), reason('worker', /does not have/)],
    [
      (worker, job) => worker.events.message({ type: 'result', id: job.id, hasAlpha: true, levels: 'none' }),
      reason('worker', /without its levels/)
    ],
    [
      (worker, job) =>
        worker.events.message({
          type: 'result',
          id: job.id,
          hasAlpha: true,
          levels: [new ArrayBuffer(16), new ArrayBuffer(16)]
        }),
      reason('output', /another number of levels/)
    ],
    [
      (worker, job) => worker.events.message({ type: 'error', id: job.id, reason: 'rejected', message: 'not UASTC' }),
      reason('rejected', /not UASTC/)
    ]
  ]) {
    const count = workers.started.length;
    const request = watch(transcoder.transcode({ file: file(4, 4), target: 'bc7' }));
    await later();
    // A worker still running takes the request at once; otherwise a new one starts and must be ready first.
    const worker = workers.started.length > count ? workers.started[count] : workers.started.at(-1);
    const job = workers.started.length > count ? await ready(worker) : worker.posted.at(-1).message;
    assert.equal(job.type, 'transcode');
    answer(worker, job);
    await later();
    assert.ok(expected(request.error));
  }
  // A worker that answered its request in the protocol, even with a refusal or the wrong levels, is kept; the
  // others were ended.
  assert.deepEqual(
    workers.started.map(worker => worker.terminated),
    [true, true, true, true, true, true, false]
  );
});

test('KBW09 the module refusals a worker reports keep their reasons, and each file it opened is released', async () => {
  for (const [module, expected] of [
    [{ valid: false }, reason('rejected', /rejected the file/)],
    [{ start: false }, reason('start', /could not start/)],
    [{ transcoded: false }, reason('level', /level 0 could not be transcoded/)],
    [{ size: 1.5 }, reason('output', /no transcoded size/)],
    [{ open: new Error('bad file') }, reason('module', /Error: bad file/)]
  ]) {
    const workers = scriptWorkers({ module });
    const transcoder = pool(workers);
    // A refusal of the module is an answer, not a failure of the worker: it takes the next request.
    for (let i = 0; i < 2; i++)
      await assert.rejects(transcoder.transcode({ file: file(4, 4), target: 'bc7' }), expected);
    assert.deepEqual(
      workers.started.map(worker => [worker.terminated, worker.posted]),
      [[false, ['init', 1, 2]]]
    );
    const calls = workers.env.stand.calls;
    assert.equal(calls.filter(call => call === 'close').length, calls.filter(call => call === 'open').length);
    assert.equal(calls.filter(call => call === 'delete').length, calls.filter(call => call === 'open').length);
  }
});
