// SPDX-License-Identifier: Apache-2.0
import { createSaveStore } from '@egret/engine/kit';
import { createEncounters } from './encounters.mjs';

const key = 'snowtemple-yard-party';
const interval = 600;

// Each ten seconds of simulation contributes an independently checked witness. The work requested
// by a damaged tick cannot grow beyond its stored evidence, however long a player waits before combat.
function witness(run) {
  const { time, hero, party, serial } = run.game;
  return [time, hero.hp, hero.x, hero.z, party, serial].join('/');
}

function shaped(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (data.party === 0) return Object.keys(data).length === 1;
  if (data.party !== 1 || !Number.isSafeInteger(data.tick) || data.tick < 1 ||
      !Number.isSafeInteger(data.round) || data.round < 1 || !Array.isArray(data.inputs) ||
      !data.inputs.length || data.inputs.length > data.tick || !Number.isFinite(data.heroHp) ||
      typeof data.lesson !== 'string' || !Array.isArray(data.marks) ||
      data.marks.length !== Math.floor(data.tick / interval) ||
      !data.marks.every(mark => typeof mark === 'string' && mark.length > 0 && mark.length <= 128)) return false;
  let previous = -1;
  for (const input of data.inputs) {
    if (!Array.isArray(input) || input.length !== 2) return false;
    const [at, button] = input;
    if (!Number.isSafeInteger(at) || at <= previous || at >= data.tick ||
        !Number.isInteger(button) || button < 0 || button > 2) return false;
    previous = at;
  }
  return true;
}

async function verify(data, yieldTurn) {
  const run = createEncounters();
  let index = 0;
  while (run.tick < data.tick) {
    const at = run.tick;
    const input = data.inputs[index];
    if (input?.[0] === at) {
      index++;
      if (run.phase === 'choice') {
        if (!run.game.choice?.options[input[1]]) return false;
        run.advance(input[1]);
      } else if (run.phase === 'ready' || run.phase === 'fighting') {
        run.command(input[1]);
      } else return false;
    }
    if (run.tick === at) {
      if (run.phase !== 'fighting' || run.game.party === 1) return false;
      run.advance();
    }
    if (run.tick % interval === 0) {
      if (data.marks[run.tick / interval - 1] !== witness(run)) return false;
      await yieldTurn();
    }
  }
  return index === data.inputs.length && run.game.party === 1 && run.game.hero.hp === data.heroHp &&
    run.game.boons.length === 1 && run.game.boons[0] === data.lesson;
}

export async function openYardSave(host) {
  const { storage } = host;
  if (typeof storage?.getItem !== 'function' || typeof storage.setItem !== 'function' ||
      typeof storage.removeItem !== 'function') return undefined;
  const yieldTurn = () => new Promise((resolve, reject) => {
    const signal = host.signal;
    let cancel;
    function abort() {
      signal.removeEventListener('abort', abort);
      try { cancel?.(); } finally { reject(signal.reason); }
    }
    function finish() {
      signal?.removeEventListener('abort', abort);
      resolve();
    }
    if (signal?.aborted) { reject(signal.reason); return; }
    signal?.addEventListener('abort', abort);
    try {
      cancel = host.setTimeout(finish, 0);
      // A host may retire reentrantly while scheduling the first deferred callback.
      if (signal?.aborted) cancel();
    } catch (error) {
      signal?.removeEventListener('abort', abort);
      reject(error);
    }
  });
  const store = createSaveStore({key, version:1, defaults:() => ({party:0}), validate:shaped, storage});
  let saved = store.data.party === 1 ? store.data : undefined;
  if (saved && !await verify(saved, yieldTurn)) {
    // Preserve a structurally valid envelope whose timeline does not reproduce its party boundary.
    try {
      const source = storage.getItem(key);
      if (source && JSON.stringify(JSON.parse(source).data) === JSON.stringify(saved)) storage.setItem(key+'.unread', source);
    } catch { /* Storage can be unavailable while an application is closing. */ }
    saved = undefined;
  }
  let inputs = saved ? undefined : [], marks = [];
  return {
    saved, yieldTurn,
    control(tick, button) {
      if (!inputs) return;
      if (inputs.at(-1)?.[0] === tick) inputs[inputs.length - 1][1] = button;
      else inputs.push([tick, button]);
    },
    step(run, events) {
      if (!inputs) return;
      if (run.tick % interval === 0) marks.push(witness(run));
      if (run.game.party === 1 && events.some(event => event.type === 'party')) {
        store.save({party:1, round:run.round, tick:run.tick, heroHp:run.game.hero.hp, lesson:run.game.boons[0], inputs, marks});
        inputs = undefined;
        marks = [];
      }
    },
    restart() { inputs = []; marks = []; store.remove(); }
  };
}
