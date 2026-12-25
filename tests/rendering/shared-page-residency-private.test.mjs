// SPDX-License-Identifier: Apache-2.0
// CPU UNIT of the private rules by which both shared Hosts keep page textures. Everything is metadata: the pages are
// bytes the test names, and the test plays the Host. It establishes the rules and the accounts, not native memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SharedPageResidency2D,
  sharedPageBudget2D
} from '../../packages/engine/dist/web/shared/sharedPageResidency2D.js';

const MiB = 1048576;
const images = new Map();
/** One image by name, with what it costs whole and at half its size. */
const need = (name, bytes = MiB, { halfBytes = bytes >= 4 ? bytes / 4 : 0, encoding = 'page', levels = 1 } = {}) => {
  if (!images.has(name)) images.set(name, { name });
  return { source: images.get(name), encoding, levels, bytes, halfBytes };
};
const indexed = needs => needs.map((value, index) => ({ index, ...value }));

/** A Host that makes, writes and deletes what the residence says, on a device that holds `capacity` bytes. */
class Device {
  live = new Map();
  uploads = 0;
  uploadedBytes = 0;
  constructor(options = {}, capacity = Infinity) {
    this.capacity = capacity;
    this.detached = [];
    this.pages = new SharedPageResidency2D({ ...options, detached: entry => this.detached.push(entry) });
  }
  get bytes() {
    let sum = 0;
    for (const bytes of this.live.values()) sum += bytes;
    return sum;
  }
  make(plan, entry) {
    if (this.bytes + entry.bytes > this.capacity) return false;
    this.live.set(entry, entry.bytes);
    this.pages.allocated(plan, entry, {});
    this.uploads++;
    this.uploadedBytes += entry.bytes;
    return true;
  }
  remove(entry) {
    assert.ok(this.live.delete(entry), 'a texture is deleted once');
    assert.equal(entry.pins, 0, 'nothing draws a texture that is deleted');
    assert.equal(entry.state, 'evicted');
    this.pages.deleted(entry);
  }
  /** Draws a frame as WebGL2 does, which knows of a refusal at once, and leaves it unfinished. */
  begin(needs, borrow = true) {
    const plan = this.pages.plan(indexed(needs), borrow);
    for (const victim of plan.victims) {
      assert.equal(victim.pins, 0, 'a page in use is no victim');
      assert.equal([...plan.hits.values()].includes(victim), false, 'nor is one this frame draws');
    }
    this.pages.begin(plan);
    for (const victim of plan.victims) this.remove(victim);
    for (const [index, entry] of [...plan.made]) {
      while (!this.make(plan, entry)) {
        const idle = this.pages.relieve();
        for (const page of idle) this.remove(page);
        if (idle.length === 0 && this.pages.refuse(plan, index) !== 'half') break;
      }
    }
    return plan;
  }
  end(plan, kept = true) {
    if (kept) this.pages.submitted(plan);
    for (const entry of this.pages.finish(plan, kept)) this.remove(entry);
  }
  draw(...needs) {
    const before = this.uploads,
      plan = this.begin(needs);
    this.end(plan);
    return { plan, uploads: this.uploads - before };
  }
  /** What the residence says against what there is. */
  check(open = []) {
    const status = this.pages.status(),
      ready = [...this.pages.ready()];
    let reserved = 0,
      releasing = 0;
    for (const plan of open) for (const entry of plan.made.values()) if (!entry.resource) reserved += entry.bytes;
    for (const [entry, bytes] of this.live) if (entry.state === 'evicted') releasing += bytes;
    const sum = list => list.reduce((total, entry) => total + entry.bytes, 0),
      pinned = ready.filter(entry => entry.pins > 0);
    assert.deepEqual(
      [status.allocatedBytes, status.reservedBytes, status.releasingBytes],
      [this.bytes, reserved, releasing]
    );
    assert.deepEqual([status.readyBytes, status.readyEntries], [sum(ready), ready.length]);
    assert.deepEqual([status.pinnedReadyBytes, status.pinnedReadyEntries], [sum(pinned), pinned.length]);
    assert.ok(ready.every(entry => entry.state === 'ready' && this.live.has(entry)));
    return status;
  }
}

test('UNIT PRS01 a page is found from its submission on, by image and by encoding, until it is let go', () => {
  const d = new Device(),
    first = d.begin([need('a'), need('b')]);
  assert.deepEqual([first.hits.size, first.made.size], [0, 2]);
  assert.ok([...first.made.values()].every(entry => entry.state === 'uploading' && entry.grade === 'whole'));
  // Not in the order of the device yet: another frame would draw a texture that is not written.
  assert.equal(d.pages.plan(indexed([need('a')])).hits.size, 0);
  d.pages.submitted(first);
  const borrowed = d.begin([need('a')]);
  assert.equal(borrowed.hits.get(0), first.made.get(0), 'before the frame that wrote it has finished');
  assert.equal(d.pages.plan(indexed([need('a')]), false).hits.size, 0, 'for a frame that may borrow');
  d.end(first);
  assert.equal(first.made.get(0).state, 'ready');
  assert.equal(d.check().pinnedReadyEntries, 1);
  d.end(borrowed);
  assert.equal(d.check().pinnedReadyEntries, 0);
  assert.equal(d.draw(need('a'), need('b')).uploads, 0);
  assert.equal(d.draw(need('a', MiB, { encoding: 'data' })).uploads, 1, 'the plain bytes are another texture');
  assert.equal(d.draw(need('a', MiB, { encoding: 'data' }), need('a')).uploads, 0);
  assert.equal(d.check().readyEntries, 3);
});

test('UNIT PRS02 a page with smaller copies takes the place of the plain one, and serves both', () => {
  const d = new Device();
  d.draw(need('m'));
  const plain = [...d.pages.ready()][0];
  assert.equal(d.draw(need('m', 1.25 * MiB, { levels: 11 })).uploads, 1);
  assert.equal(plain.state, 'evicted');
  assert.equal(d.live.has(plain), false);
  assert.equal(d.draw(need('m')).uploads, 0);
  assert.equal(d.check().readyBytes, 1.25 * MiB);
});

test('UNIT PRS03 the pages let go are those drawn longest ago, and never one in use', () => {
  const d = new Device(),
    page = name => need(name, 16 * MiB);
  for (const name of 'abcdefgh') d.draw(page(name));
  assert.equal(d.check().readyBytes, 128 * MiB);
  d.draw(page('a'));
  const { plan } = d.draw(page('i'));
  assert.equal(plan.victims.length, 2, 'to a little below the budget: b and c');
  assert.equal(d.draw(page('a')).uploads, 0);
  assert.equal(d.draw(page('i')).uploads, 0);
  assert.equal(d.draw(page('d')).uploads, 0);
  assert.equal(d.draw(page('b')).uploads, 1);
  // Every page of an unfinished frame stays, whatever the budget is.
  const big = 'nopqrstuvwxy'.split('').map(name => page('big-' + name)),
    held = d.begin(big);
  d.draw(page('z'));
  assert.ok([...held.made.values()].every(entry => d.live.has(entry)));
  assert.ok(d.check([held]).allocatedBytes > 192 * MiB);
  d.end(held);
  d.check();
});

test('UNIT PRS04 the budget is what a scene draws from and a quarter more, and falls back when the scene is over', () => {
  const d = new Device(),
    scene = Array.from({ length: 20 }, (_value, i) => need('scene-' + i, 16 * MiB));
  assert.equal(d.pages.status().budgetBytes, 128 * MiB);
  assert.equal(d.draw(...scene).uploads, 20);
  assert.equal(d.pages.status().budgetBytes, 400 * MiB);
  for (let i = 0; i < 5; i++) assert.equal(d.draw(...scene).uploads, 0);
  const small = need('small');
  for (let i = 0; i < 119; i++) d.draw(small);
  assert.equal(d.pages.status().budgetBytes, 400 * MiB, 'for 120 frames');
  d.draw(small);
  assert.equal(d.pages.status().budgetBytes, 128 * MiB);
  d.draw(need('another'));
  assert.ok(d.check().allocatedBytes <= 128 * MiB);
});

test('UNIT PRS05 pages that keep coming back raise the budget until they stay', () => {
  const d = new Device(),
    pages = Array.from({ length: 24 }, (_value, i) => need('turn-' + i, 16 * MiB));
  // One image after another, 384 MiB in all: the oldest is always the next one needed.
  let last = 0;
  for (let round = 0; round < 40; round++) {
    last = 0;
    for (const page of pages) last += d.draw(page).uploads;
    d.check();
  }
  assert.equal(last, 0, 'nothing is uploaded over and over');
  assert.ok(d.pages.status().budgetBytes >= 384 * MiB && d.pages.status().budgetBytes <= 512 * MiB);
  assert.ok(d.pages.status().returns > 0);
  // Images that are let go and never drawn again say nothing of the budget.
  const other = new Device();
  for (let i = 0; i < 200; i++) other.draw(need('once-' + i, 16 * MiB));
  assert.equal(other.pages.status().budgetBytes, 128 * MiB);
  assert.equal(other.pages.status().returns, 0);
});

test('UNIT PRS06 a limit that is given is kept to exactly, below and above what a Host starts with', () => {
  for (const limit of [32 * MiB, 300 * MiB]) {
    const d = new Device({ readyBytes: limit }),
      count = limit / MiB;
    for (let i = 0; i < count; i++) d.draw(need('limit-' + i));
    assert.equal(d.check().readyBytes, limit, 'filled to the byte');
    assert.equal(d.draw(need('limit-more')).plan.victims.length, 1);
    for (let round = 0; round < 3; round++)
      for (let i = 0; i < count + 8; i++) {
        d.draw(need('limit-' + i));
        assert.ok(d.check().readyBytes <= limit);
      }
    assert.equal(d.pages.status().budgetBytes, limit, 'and never raised');
    // A frame of more than the limit is drawn; what passes it is not kept.
    const over = Array.from({ length: count + 4 }, (_value, i) => need('over-' + limit + i));
    assert.equal(d.draw(...over).uploads, count + 4);
    assert.ok(d.check().readyBytes <= limit);
  }
});

test('UNIT PRS07 a refused page goes to half its size, then is left out, and comes back whole when there is room', () => {
  const d = new Device({}, 8 * MiB),
    a = need('ra', 16 * MiB),
    b = need('rb', 16 * MiB),
    c = need('rc', 16 * MiB);
  const { plan } = d.draw(a, b, c);
  assert.equal(plan.made.get(0).grade, 'half');
  assert.equal(plan.made.get(1).grade, 'half');
  assert.deepEqual([...plan.missing], [2]);
  let status = d.check();
  assert.deepEqual([status.halved, status.missing, status.allocatedBytes], [2, 1, 8 * MiB]);
  assert.equal(status.ceilingBytes, 32 * MiB);
  const again = d.draw(a, b, c);
  assert.equal(again.uploads, 0, 'what the device refused is not asked for in every frame');
  assert.deepEqual([...again.plan.missing], [2]);
  // Asked for again while there is no room: the half stays what is drawn.
  let tries = 0;
  for (let i = 0; i < 400; i++) {
    const frame = d.draw(a, b, c);
    if (frame.plan.hits.size + frame.plan.made.size + frame.plan.missing.size !== 3) assert.fail('a page is lost');
    tries += frame.uploads;
    d.check();
  }
  assert.ok(tries <= 3, 'rarely, ' + tries);
  d.capacity = Infinity;
  for (let i = 0; i < 2000 && d.pages.status().halved + d.pages.status().missing > 0; i++) d.draw(a, b, c);
  status = d.check();
  assert.deepEqual([status.halved, status.missing, status.readyBytes], [0, 0, 48 * MiB]);
  // An image that has no half goes from whole to nothing.
  const none = new Device({}, 0);
  assert.deepEqual([...none.draw(need('tiny', 4, { halfBytes: 0 })).plan.missing], [0]);
});

test('UNIT PRS13 every page of a frame is made smaller before one is left out, with frames in flight too', () => {
  for (const flight of [1, 2, 3]) {
    const d = new Device({}, 38 * MiB),
      needs = ['sa', 'sb', 'sc', 'sd'].map(key => need(key, 16 * MiB)),
      open = [];
    let status;
    for (let i = 0; i < 12; i++) {
      open.push(d.begin(needs));
      if (open.length > flight) d.end(open.shift());
      status = d.check(open);
    }
    assert.equal(status.missing, 0);
    assert.ok(status.halved >= 3, 'at most one of four fits whole');
    const { uploads } = d;
    for (const plan of open) d.end(plan);
    assert.equal(d.draw(...needs).uploads, 0);
    assert.equal(d.uploads, uploads);
  }
});

test('UNIT PRS08 a Host that is told after the frame keeps what stands for a page until the page is known to fit', () => {
  const d = new Device({ answersLater: true }),
    page = need('later', 16 * MiB);
  const refused = d.begin([page]);
  assert.equal(d.pages.refuseLargest(refused), true);
  d.end(refused, false);
  assert.equal(d.check().allocatedBytes, 0);
  assert.equal(d.draw(page).plan.made.get(0).grade, 'half');
  let frames = 0;
  const next = () => {
    for (; frames < 1000; frames++) {
      const plan = d.pages.plan(indexed([page]));
      if (plan.trial) return plan;
      d.draw(page);
    }
    assert.fail('the page is never tried again');
  };
  // Refused again: the frame draws the half all the same, and the next try is further off.
  let plan = next();
  assert.equal(plan.hits.get(0).grade, 'half');
  d.pages.begin(plan);
  assert.ok(d.make(plan, plan.trial.entry));
  d.live.delete(plan.trial.entry);
  d.pages.withdrawn(plan, plan.trial.entry);
  d.pages.refuseTrial(plan);
  d.end(plan);
  assert.equal(d.check().readyBytes, 4 * MiB);
  const first = frames;
  plan = next();
  assert.ok(frames - first >= 200, 'further off than ' + (frames - first));
  d.pages.begin(plan);
  assert.ok(d.make(plan, plan.trial.entry));
  d.end(plan);
  const { plan: whole, uploads } = d.draw(page);
  assert.deepEqual([whole.hits.get(0).grade, uploads], ['whole', 0]);
  assert.equal(d.check().readyBytes, 16 * MiB);
  assert.equal(d.pages.plan(indexed([page])).trial, undefined, 'there is nothing left to try');
});

test('UNIT PRS09 what the device held when it refused is the most the budget asks of it, also after a loss', () => {
  const d = new Device();
  for (let i = 0; i < 8; i++) d.draw(need('full-' + i, 16 * MiB));
  const held = d.begin([need('full-7', 16 * MiB)]);
  for (const entry of d.pages.relieve()) d.remove(entry);
  let status = d.check([held]);
  assert.deepEqual([status.ceilingBytes, status.budgetBytes, status.allocatedBytes], [96 * MiB, 96 * MiB, 16 * MiB]);
  d.end(held);
  for (let i = 0; i < 8; i++) d.draw(need('full-' + i, 16 * MiB));
  assert.ok(d.check().allocatedBytes <= 96 * MiB);
  // A scene of more than that is held whole all the same: a page in use is never let go.
  const scene = Array.from({ length: 10 }, (_value, i) => need('full-' + i, 16 * MiB));
  d.draw(...scene);
  assert.equal(d.draw(...scene).uploads, 0);
  // Lost soon after, while it held much: it is taken to have run out.
  d.pages.noteLoss();
  d.pages.clear();
  d.live.clear();
  status = d.check();
  assert.equal(status.ceilingBytes, 96 * MiB);
  assert.equal(status.allocatedBytes, 0);
  assert.equal(d.draw(need('full-1', 16 * MiB)).uploads, 1, 'nothing of the old context is found');
  const light = new Device();
  light.draw(need('light'));
  light.pages.noteLoss();
  assert.equal(light.pages.status().ceilingBytes, undefined, 'a loss while it holds little says nothing of memory');
});

test('UNIT PRS10 a plan is good only while nothing has changed, and a frame of a lost context changes nothing', () => {
  const d = new Device(),
    a = d.pages.plan(indexed([need('pa')])),
    b = d.pages.plan(indexed([need('pb')]));
  assert.equal(d.pages.isCurrent(a), true);
  d.pages.begin(a);
  assert.equal(d.pages.isCurrent(a), false);
  assert.equal(d.pages.isCurrent(b), false);
  assert.throws(() => d.pages.begin(b), TypeError);
  assert.throws(() => d.pages.begin(a), TypeError);
  assert.ok(d.make(a, a.made.get(0)));
  d.pages.clear();
  d.live.clear();
  d.pages.submitted(a);
  assert.deepEqual(d.pages.finish(a, true), []);
  assert.deepEqual(d.pages.finish(a, true), []);
  assert.equal(d.check().readyEntries, 0);
  // Closing gives every page, those in use too, once.
  d.draw(need('pa'), need('pb'));
  const open = d.begin([need('pa')]),
    gone = d.pages.release();
  assert.equal(gone.length, 2);
  assert.equal(new Set(gone).size, 2);
  assert.deepEqual(d.pages.release(), []);
  assert.equal(open.hits.get(0).pins, 1);
});

// A seeded sequence, so that a failure is the same one every time.
function generator(seed) {
  let state = seed >>> 0;
  return limit => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * limit);
  };
}

// Breaks caught: a byte counted twice or never given back, a page in use let go, a texture deleted twice or never.
test('UNIT PRS11 over any sequence of frames the accounts agree with the device and no page in use is let go', () => {
  for (const [seed, options, capacity] of [
    [1, {}, Infinity],
    [2, {}, 150 * MiB],
    [3, { readyBytes: 40 * MiB }, Infinity],
    [4, { readyBytes: 40 * MiB }, 30 * MiB],
    [5, { budgetBytes: 8 * MiB }, 90 * MiB],
    [6, {}, 0]
  ]) {
    const random = generator(seed),
      d = new Device(options, capacity),
      open = [],
      sizes = Array.from({ length: 60 }, () => [4096, 65536, MiB, 4 * MiB, 16 * MiB][random(5)]);
    for (let step = 0; step < 4000; step++) {
      const choice = random(100);
      if (choice < 55 && open.length < 3) {
        const start = random(60),
          needs = Array.from({ length: 1 + random(8) }, () => {
            const i = (start + random(12)) % 60,
              levels = random(12) === 0 ? 2 : 1;
            return need('r' + seed + '-' + i, levels === 2 ? sizes[i] * 1.25 : sizes[i], {
              levels,
              encoding: random(9) === 0 ? 'data' : 'page'
            });
          });
        // A frame names each image once.
        const names = new Map(needs.map(value => [value.source.name + value.encoding, value]));
        open.push(d.begin([...names.values()], random(4) !== 0));
        if (random(3) !== 0) d.pages.submitted(open.at(-1));
      } else if (choice < 94 && open.length) {
        d.end(open.splice(random(open.length), 1)[0], random(12) !== 0);
      } else if (choice < 97) {
        for (const entry of d.pages.relieve()) d.remove(entry);
      } else if (choice === 97) {
        d.pages.noteLoss();
        d.pages.clear();
        d.live.clear();
        for (const plan of open.splice(0)) assert.deepEqual(d.pages.finish(plan, true), []);
      } else if (choice === 98 && capacity !== Infinity && capacity > 0) {
        d.capacity = Math.floor(capacity * (0.5 + random(100) / 100));
      }
      for (const plan of open)
        for (const entry of plan.hits.values()) assert.ok(d.live.has(entry), 'a page a frame draws is there');
      const status = d.check(open);
      if (options.readyBytes !== undefined) assert.ok(status.readyBytes <= options.readyBytes);
    }
    for (const plan of open.splice(0)) d.end(plan);
    const last = d.check();
    assert.deepEqual([last.reservedBytes, last.pinnedReadyBytes], [0, 0]);
    // What another texture took the place of is given with the next frame.
    d.draw();
    assert.equal(d.check().releasingBytes, 0);
    assert.equal(d.live.size, d.pages.status().readyEntries, 'nothing is held that is not found');
    for (const entry of d.pages.release()) d.remove(entry);
    assert.equal(d.check().allocatedBytes, 0);
  }
});

// Break caught: a scene that moves, and fits, uploading again and again what it has just let go.
test('UNIT PRS12 a camera over a map uploads each part once while it stays near, whatever its order', () => {
  for (const seed of [11, 12, 13]) {
    const random = generator(seed),
      d = new Device();
    let at = 20,
      late = 0;
    for (let frame = 0; frame < 6000; frame++) {
      at = Math.min(39, Math.max(0, at + random(3) - 1));
      const plan = d.draw(...Array.from({ length: 9 }, (_value, i) => need('map' + seed + '-' + (at + i), 8 * MiB)));
      if (frame >= 3000) late += plan.uploads;
    }
    d.check();
    // 48 parts of 8 MiB are 384 MiB, less than the budget may grow to.
    assert.ok(late <= 48, 'uploads of the later half: ' + late);
  }
});

test('UNIT PRS14 a ceiling too low for the pages that come back is raised after a wait, longer each time it proves right', () => {
  const run = capacity => {
    const d = new Device({}, capacity),
      pages = Array.from({ length: 6 }, (_, i) => need('c' + i, 16 * MiB));
    const lost = () => {
      d.pages.noteLoss();
      d.pages.clear();
      d.live.clear();
    };
    return { d, pages, lost };
  };
  // Lost for another reason: the device holds all six, and they come to stay.
  const free = run(Infinity);
  free.d.draw(...free.pages);
  free.lost();
  assert.equal(free.d.pages.status().ceilingBytes, 72 * MiB);
  for (let i = 0; i < 500; i++) free.d.draw(free.pages[i % 6]);
  assert.equal(free.d.pages.status().ceilingBytes, 72 * MiB, 'not before the wait is over');
  for (let i = 0; i < 200; i++) free.d.draw(free.pages[i % 6]);
  const { uploads } = free.d;
  for (let i = 0; i < 100; i++) free.d.draw(free.pages[i % 6]);
  assert.equal(free.d.uploads, uploads);
  free.d.check();
  // The device does hold no more than five: it is asked ever more rarely, 600 frames, then 1,200, up to 15,360.
  const short = run(80 * MiB),
    asked = [];
  let refused = 0;
  for (let i = 0; i < 12000; i++) {
    const before = short.d.pages.status().ceilingBytes ?? Infinity;
    short.d.draw(short.pages[i % 6]);
    const now = short.d.pages.status().ceilingBytes ?? Infinity;
    if (now < before) {
      refused++;
      asked.push(i);
    }
  }
  assert.ok(refused >= 3 && refused <= 6, refused + ' refusals');
  for (let i = 3; i < asked.length; i++)
    assert.ok(asked[i] - asked[i - 1] > 1.8 * (asked[i - 1] - asked[i - 2]), asked.join());
  short.d.check();
});

test('UNIT PRS15 when nothing a frame draws can be smaller, the largest are left out, those held already too', () => {
  const d = new Device(),
    // Compressed blocks have no half.
    blocks = Array.from({ length: 4 }, (_, i) => need('blocks' + i, 4 * MiB, { halfBytes: 0 }));
  d.draw(...blocks);
  // Another frame draws them too, and keeps them until it ends.
  const other = d.begin(blocks),
    failed = d.begin(blocks);
  assert.deepEqual([failed.hits.size, failed.made.size], [4, 0]);
  assert.equal(d.pages.refuseLargest(failed), true);
  d.end(failed, false);
  assert.equal(d.live.size, 4);
  assert.equal(d.check().releasingBytes, 4 * MiB);
  d.end(other);
  assert.equal(d.live.size, 3);
  const { plan } = d.draw(...blocks);
  assert.deepEqual([plan.hits.size, plan.made.size, plan.missing.size], [3, 0, 1]);
  d.check();
});

test('UNIT PRS16 a page left out by a Host that is told after the frame comes back at half its size when only that fits', () => {
  const d = new Device({ answersLater: true }),
    page = need('n', 16 * MiB);
  /** A frame as WebGPU draws it: `fits` says what the device has room for. */
  const frame = fits => {
    const plan = d.pages.plan(indexed([page]));
    d.pages.begin(plan);
    for (const entry of plan.made.values()) d.make(plan, entry);
    if (plan.trial) d.make(plan, plan.trial.entry);
    const failed = [...plan.made.values()].some(entry => entry.bytes > fits);
    if (failed) d.pages.refuseLargest(plan);
    else if (plan.trial && plan.trial.entry.bytes > fits) {
      const { entry } = plan.trial;
      d.live.delete(entry);
      d.pages.withdrawn(plan, entry);
      d.pages.refuseTrial(plan);
    }
    if (!failed) d.pages.submitted(plan);
    for (const entry of d.pages.finish(plan, !failed)) d.remove(entry);
    d.check();
    return failed;
  };
  assert.equal(frame(MiB), true);
  assert.equal(frame(MiB), true);
  assert.equal(frame(MiB), false, 'left out');
  assert.equal(d.pages.status().missing, 1);
  let frames = 0;
  while (d.pages.status().missing === 1 && ++frames < 2000)
    assert.equal(frame(4 * MiB), false, 'no frame is lost to asking');
  assert.equal(d.pages.status().halved, 1);
  frames = 0;
  while (d.pages.status().halved === 1 && ++frames < 2000) assert.equal(frame(16 * MiB), false);
  assert.deepEqual([d.pages.status().halved, d.pages.status().missing], [0, 0]);
});

test('UNIT PRS17 an image that could not be read is left out, and asked again after a wait that doubles', () => {
  const d = new Device(),
    asked = [];
  let readable = false;
  const draw = (...needs) => {
    const plan = d.pages.plan(indexed(needs));
    for (const [index, entry] of [...plan.made]) {
      asked.push(d.pages.status().misses + d.pages.status().hits);
      if (!readable && index === 1) d.pages.unread(plan, index);
      else assert.equal(entry.state, 'converting');
    }
    assert.equal(d.pages.isCurrent(plan), true);
    d.pages.begin(plan);
    for (const entry of plan.made.values()) assert.equal(d.make(plan, entry), true);
    d.end(plan);
    return plan;
  };
  const needs = [need('kept'), need('gone')],
    retries = [];
  for (let frame = 0; frame < 200; frame++) {
    const before = asked.length,
      plan = draw(...needs);
    assert.deepEqual([...plan.missing], [1]);
    if (asked.length > before) retries.push(frame);
    d.check();
  }
  assert.deepEqual(retries, [0, 31, 92]);
  readable = true;
  for (let frame = 0; frame < 20 && draw(...needs).missing.size; frame++);
  assert.equal(draw(...needs).hits.size, 2);
  assert.equal(d.check().missing, 0);
});

test('UNIT PRS18 what a budget starts at follows the memory of the device where that is told', () => {
  const start = memory => sharedPageBudget2D(memory) / MiB;
  assert.deepEqual([undefined, 0.5, 2, 4, 8, 32].map(start), [128, 64, 64, 128, 256, 256]);
  const d = new Device({ budgetBytes: 4 * MiB });
  for (let i = 0; i < 6; i++) d.draw(need('budget ' + i));
  assert.ok(d.check().allocatedBytes <= 4 * MiB);
});

test('UNIT PRS19 pressure keeps what the last frames drew and lowers what is kept, a page out of view keeps a little more', () => {
  const names = Array.from({ length: 80 }, (_, i) => need('scene ' + i)),
    fill = d => {
      for (const one of names) d.draw(one);
      for (let i = 0; i < 130; i++) d.draw(names[78], names[79]);
      assert.equal(d.check().readyBytes, 80 * MiB);
    },
    drop = (d, pressed) => {
      for (const entry of d.pages.shrink(pressed)) d.remove(entry);
      return d.check();
    };
  const pressed = new Device();
  fill(pressed);
  const open = pressed.begin([names[79]]);
  assert.equal(drop(pressed, true).readyBytes, 2 * MiB);
  pressed.end(open);
  assert.equal(pressed.draw(names[78], names[79]).uploads, 0, 'what is drawn stays');
  assert.equal(pressed.check().ceilingBytes, 60 * MiB);
  // Told again of the same shortage, with nothing left to give.
  assert.equal(drop(pressed, true).readyBytes, 2 * MiB);
  const hidden = new Device();
  fill(hidden);
  assert.deepEqual([drop(hidden, false).readyBytes, hidden.check().ceilingBytes], [32 * MiB, undefined]);
  assert.equal(hidden.draw(names[78], names[79]).uploads, 0);
  const empty = new Device();
  assert.equal(drop(empty, true).ceilingBytes, undefined, 'nothing is learned from a Host that holds nothing');
});

test('UNIT PRS20 a ceiling that gives no trouble is raised slowly, waits longer when it was too soon, and goes', () => {
  const d = new Device(),
    small = need('small'),
    raises = [];
  for (let i = 0; i < 100; i++) d.draw(need('many ' + i));
  for (const entry of d.pages.shrink(true)) d.remove(entry);
  let ceiling = d.check().ceilingBytes;
  assert.equal(ceiling, 75 * MiB);
  const until = (frames, stop) => {
    for (let i = 0; i < frames; i++) {
      d.draw(small);
      const now = d.pages.status().ceilingBytes;
      if (now === ceiling) continue;
      raises.push([i + 1, now === undefined ? undefined : Math.round(now / MiB)]);
      ceiling = now;
      if (stop) return;
    }
  };
  until(4000, true);
  assert.deepEqual(raises.splice(0), [[3600, 94]]);
  // The device refuses soon after: the next raise waits twice as long.
  for (const entry of d.pages.relieve()) d.remove(entry);
  ceiling = d.check().ceilingBytes;
  assert.equal(ceiling, 32 * MiB);
  until(8000, true);
  assert.deepEqual(raises.splice(0), [[7200, 40]]);
  until(7200 * 15);
  assert.equal(raises.at(-1)[1], undefined, 'past anything the budget asks for there is no ceiling');
});

test('UNIT PRS21 pages made ahead take idle room only, and those a caller waits for stay until they are drawn', () => {
  const d = new Device({ budgetBytes: 8 * MiB }),
    ahead = (value, awaited) => {
      const room = d.pages.prepare({ index: 0, ...value }, awaited);
      if (typeof room === 'string') return room;
      for (const victim of room.victims) d.remove(victim);
      d.live.set(room.entry, room.entry.bytes);
      d.pages.prepared(room.entry, {});
      assert.equal(d.pages.finishPreparation(room.entry, awaited), true);
      return room.victims.length;
    };
  for (let i = 0; i < 6; i++) d.draw(need('shown ' + i));
  assert.deepEqual([ahead(need('a'), false), ahead(need('b'), false), ahead(need('c'), false)], [0, 0, 'full']);
  assert.equal(ahead(need('a'), false), 'held');
  assert.equal(ahead(need('d'), true), 1, 'asked for, it takes the place of a page nothing draws');
  d.check();
  // Twelve awaited pages are more than the budget: none makes another go before it is drawn.
  const scene = Array.from({ length: 12 }, (_, i) => need('scene ' + i));
  for (const value of scene) assert.notEqual(ahead(value, true), 'full');
  for (let i = 0; i < 20; i++) d.draw(need('other ' + i));
  const before = d.uploads;
  d.draw(...scene);
  assert.equal(d.uploads, before, 'all of them were there');
  d.check();
  for (let i = 0; i < 3700; i++) d.draw(need('a'));
  d.draw(...Array.from({ length: 8 }, (_, i) => need('next ' + i)));
  assert.ok(d.bytes <= 12 * 1.25 * MiB);
  const room = d.pages.prepare({ index: 0, ...need('dropped') }, true);
  assert.equal(d.pages.abandonPreparation(room.entry), false, 'there was no texture yet');
  d.check();
});
