// SPDX-License-Identifier: Apache-2.0
// The native host advances a bounded clock; no wall-clock timers or V8 embedding are copied.
let now = 0;
const pending = new Map();
export function advanceClock(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp < now) throw Error('Invalid Harmony clock');
  now = timestamp;
  // Snapshot eligible timers. A timer rescheduled from its callback waits for the next host tick.
  const due = Array.from(pending).filter(([, deadline]) => deadline <= now).sort((a, b) => a[1] - b[1]);
  for (const [id, deadline] of due.slice(0, 128)) {
    if (pending.get(id) !== deadline) continue;
    pending.delete(id);
    globalThis.EgretRuntimeTasks.fire(id);
  }
}
export function clearClock() { pending.clear(); }
globalThis.EgretNativePlayer = Object.freeze({
  now: () => now,
  schedule(id, delay) {
    if (pending.size >= 1024 && !pending.has(id)) throw Error('Harmony timer budget exceeded');
    pending.set(id, now + delay);
  },
  cancel(id) { pending.delete(id); },
  requestScriptGroup() { return false; },
  failure(message) { globalThis.EgretHarmonyStatus = { state: 'error', message: String(message) }; },
  // The log of the system, which a package for tests has.
  log(level, text) { globalThis.EgretHarmonyLog?.(level, text); }
});
