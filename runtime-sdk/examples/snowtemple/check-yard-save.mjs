// SPDX-License-Identifier: Apache-2.0
// Each mode opens the prepared game in a new Node process against one directory of saved strings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getEventListeners } from 'node:events';
import { pathToFileURL } from 'node:url';

const [mode, bundle, project, directory] = process.argv.slice(2);
const { openGame } = await import(pathToFileURL(bundle));
const key = 'snowtemple-yard-party';
const savedFile = path.join(directory, key);
const storage = {
  getItem(name) { const file = path.join(directory, name); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; },
  setItem(name, value) { fs.writeFileSync(path.join(directory, name), value); },
  removeItem(name) { fs.rmSync(path.join(directory, name), { force: true }); }
};
if (mode === 'damaged') storage.setItem(key, '{broken');
if (mode === 'future') storage.setItem(key, JSON.stringify({ version: 9, data: {} }));
if (mode === 'huge') storage.setItem(key, JSON.stringify({version:1,data:{
  party:1, round:1, tick:Number.MAX_SAFE_INTEGER, heroHp:104, lesson:'parryBreath', inputs:[[0,2]], marks:[]
}}));
if (mode === 'tampered') {
  const envelope = JSON.parse(storage.getItem(key));
  envelope.data.marks[0] = 'changed';
  storage.setItem(key, JSON.stringify(envelope));
}
const assets = {
  async readBytes(name) { return new Uint8Array(await fs.promises.readFile(path.join(project, name))); },
  async *readChunks(name, signal) {
    const bytes = await this.readBytes(name);
    for (let offset = 0; offset < bytes.length; offset += 65536) {
      signal?.throwIfAborted();
      yield bytes.subarray(offset, offset + 65536);
    }
  }
};
const lifetime = new AbortController();
const stop = new Error('Retiring this portable game');
let cancelled = 0;
const opening = openGame({
  assets, storage, signal:lifetime.signal, surface: {}, close: async () => {},
  setTimeout(fn, ms) {
    if (mode === 'abort' && ms === 0) {
      queueMicrotask(() => lifetime.abort(stop));
      return () => { cancelled++; };
    }
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  }
});
if (mode === 'abort') {
  let limit;
  try {
    await assert.rejects(Promise.race([opening, new Promise((_, reject) => {
      limit = setTimeout(() => reject(new Error('A frozen host timer blocked retirement')), 800);
    })]), error => error === stop);
  } finally { clearTimeout(limit); }
  assert.equal(cancelled, 1);
  assert.equal(getEventListeners(lifetime.signal, 'abort').length, 0);
  console.log('Yard save:', mode);
  process.exit(0);
}
const game = await opening;
assert.equal(getEventListeners(lifetime.signal, 'abort').length, 0);
let frame = 0;
function tap(x, y) { for (const type of ['down', 'up']) game.input({ type, x, y, id: 4 }); }
function until(predicate, budget = 3000) {
  for (let i = 0; i < budget && !predicate(game.checkpoint()); i++) game.capture(frame++);
  assert.ok(predicate(game.checkpoint()), JSON.stringify(game.checkpoint()));
}
async function choose() {
  tap(192, 398);
  while (game.checkpoint().loading) await new Promise(resolve => setTimeout(resolve, 1));
}
const summary = s => ({ tick: s.tick, party: s.encounter.party, phase: s.encounter.phase, hero: s.hero,
  roster: s.encounter.roster, boons: s.encounter.boons, arrivals: s.encounter.arrivals, damage: s.encounter.damage });
if (mode === 'qa-route') {
  assert.deepEqual([game.checkpoint().tick, game.currentPages().length], [0, 10]);
  tap(576, 398);
  until(s => s.phase === 'choice');
  tap(192, 398); tap(192, 398);
  while (game.checkpoint().loading) await new Promise(resolve => setTimeout(resolve, 1));
  until(s => s.tick === 1272);
  assert.deepEqual([game.checkpoint().heroHp, game.checkpoint().party, game.currentPages().length], [92, 1, 13]);
  tap(384, 26);
  assert.deepEqual([game.checkpoint().round, game.checkpoint().tick, game.checkpoint().heroHp, game.currentPages().length],
    [2, 0, 120, 10]);
  assert.equal(storage.getItem(key), null);
  const {encounterReceipt} = await game.close();
  assert.equal(encounterReceipt.released, true);
  assert.equal(encounterReceipt.lastRound.encounter.arrivals[0].tick, 1124);
} else if (mode === 'long-write') {
  tap(384, 398);
  until(s => s.tick >= 35000, 35005);
  tap(576, 398);
  until(s => s.phase === 'choice');
  tap(384, 398);
  while (game.checkpoint().loading) await new Promise(resolve => setTimeout(resolve, 1));
  until(s => s.party === 1);
  assert.ok(game.checkpoint().tick > 36000);
  assert.ok(fs.existsSync(savedFile), 'An extended first party must retain its real checkpoint.');
  const done = await game.close();
  fs.writeFileSync(path.join(directory, 'long-baseline.json'), JSON.stringify(summary(done.encounterReceipt.state)));
} else if (mode === 'long-resume') {
  assert.ok(game.checkpoint().tick > 36000 && game.checkpoint().party === 1);
  const done = await game.close();
  assert.deepEqual(summary(done.encounterReceipt.state), JSON.parse(fs.readFileSync(path.join(directory, 'long-baseline.json'))));
} else if (mode === 'write') {
  tap(576, 398);
  until(s => s.phase === 'choice');
  assert.equal(game.checkpoint().tick, 1060);
  assert.equal(storage.getItem(key), null);
  await choose();
  until(s => s.party === 1);
  const checkpoint = game.checkpoint();
  assert.equal(checkpoint.tick, 1124);
  assert.ok(fs.existsSync(savedFile), 'Entering party two must persist the chosen lesson and character state.');
  const result = await game.close();
  fs.writeFileSync(path.join(directory, 'baseline.json'), JSON.stringify(summary(result.encounterReceipt.state)));
} else if (mode === 'compare') {
  assert.equal(game.checkpoint().tick, 1124);
  assert.equal(game.checkpoint().message, 'Party 2');
  assert.equal(game.currentPages().length, 13);
  const result = await game.close();
  assert.deepEqual(summary(result.encounterReceipt.state), JSON.parse(fs.readFileSync(path.join(directory, 'baseline.json'))));
} else if (mode === 'continue') {
  const restored = game.checkpoint();
  assert.deepEqual([restored.party, restored.tick, restored.heroHp, restored.lesson], [1,1124,104,'parryBreath']);
  for (let i=0; i<450; i++) game.capture(frame++);
  tap(12, 12);
  game.pause(); game.resume();
  for (let i=0; i<180; i++) game.capture(frame++);
  assert.deepEqual(game.checkpoint(), restored, 'A cold second party must wait while the player reads the HUD.');
  assert.equal(restored.awaitingCommand, true);
  tap(576, 398);
  assert.equal(game.checkpoint().awaitingCommand, false);
  until(s => s.phase === 'choice');
  assert.equal(game.checkpoint().tick, 2110);
  await choose();
  until(s => s.phase === 'victory');
  assert.equal(game.checkpoint().message, 'Yard cleared');
  const result = await game.close();
  assert.equal(result.encounterReceipt.state.encounter.result.winner, 'lin');
  assert.ok(result.encounterReceipt.state.encounter.damage.some(hit => hit.party === 1 && hit.after < hit.before));
} else if (mode === 'single' || mode === 'stand') {
  const previous = game.checkpoint().tick;
  assert.equal(game.checkpoint().awaitingCommand, true);
  tap(mode === 'single' ? 192 : 384, 398);
  assert.equal(game.checkpoint().awaitingCommand, false);
  until(s => s.tick > previous);
  game.pause(); game.resume();
  assert.equal(game.checkpoint().awaitingCommand, false);
  await game.close();
} else if (mode === 'restart') {
  assert.equal(game.checkpoint().party, 1);
  tap(384, 26);
  assert.equal(game.checkpoint().tick, 0);
  assert.equal(storage.getItem(key), null);
  await game.close();
} else {
  assert.equal(game.checkpoint().phase, 'ready');
  assert.equal(game.checkpoint().heroHp, 120);
  if (['damaged', 'future', 'huge', 'tampered'].includes(mode)) assert.equal(storage.getItem(key + '.unread'), storage.getItem(key));
  await game.close();
}
console.log('Yard save:', mode);
