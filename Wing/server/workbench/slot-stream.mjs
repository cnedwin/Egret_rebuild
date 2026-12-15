// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

// Sequence numbers serve one live stream. Durable commit receipts retain their own numbering.
export class SlotStream {
  #streams = new Map();

  channel(key) {
    let state = this.#streams.get(key);
    if (!state) {
      state = { epoch: randomUUID(), seq: 0, latest: new Map() };
      if (this.#streams.size >= 64) this.#streams.delete(this.#streams.keys().next().value);
      this.#streams.set(key, state);
    }
    return state;
  }

  publish(key, change) {
    const state = this.channel(key);
    const prior = state.latest.get(change.slotId);
    if (prior && change.operationId && change.operationId === prior.operationId) return prior;
    const item = {
      ...change,
      operationId: change.operationId || randomUUID(),
      epoch: state.epoch,
      seq: ++state.seq,
      stageUrl: change.stageUrl ?? change.url ?? null
    };
    state.latest.set(change.slotId, item);
    return item;
  }

  snapshot(key, projectId, rows) {
    const state = this.channel(key);
    const slots = [];
    const missing = new Set(state.latest.keys());
    for (const row of rows) {
      const prior = state.latest.get(row.slotId);
      missing.delete(row.slotId);
      const url = row.stageUrl ?? row.url ?? null;
      if (prior && prior.stageUrl === url && (!row.operationId || row.operationId === prior.operationId))
        slots.push(prior);
      else slots.push(this.publish(key, { ...row, projectId, stageUrl: url }));
    }
    for (const slotId of missing) {
      const prior = state.latest.get(slotId);
      slots.push(prior.stageUrl === null ? prior : this.publish(key, { projectId, slotId, url: null }));
    }
    return { projectId, epoch: state.epoch, seq: state.seq, slots };
  }
}

// Back pressure is local to one subscriber. A reconnect retrieves state, never commands.
const throttled = new WeakSet();
export function sendBounded(client, message, replaceable = false) {
  if (client.readyState !== 1) return false;
  if (client.bufferedAmount + Buffer.byteLength(message) > 4 * 1024 * 1024) {
    client.terminate();
    return false;
  }
  if (client.bufferedAmount < 64 * 1024) throttled.delete(client);
  if (client.bufferedAmount > 512 * 1024) throttled.add(client);
  if (replaceable && throttled.has(client)) return false;
  try {
    client.send(message);
    return true;
  } catch {
    client.terminate();
    return false;
  }
}

// The phone consumes only the effective stage address. No disk paths, prompts or operation receipts.
export function publicSlot(item) {
  const { slotId, stageUrl, epoch, seq, operationId } = item;
  return { slotId, url: stageUrl, stageUrl, epoch, seq, operationId };
}
