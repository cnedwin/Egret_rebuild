// SPDX-License-Identifier: Apache-2.0
// The host's gamepads, in the shape of the browser Gamepad API: Play looks
// for `navigator.getGamepads` once, as a game starts, and polls it each step.

const MOST = 8;

function bounded(value, low) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(low, value)) : 0;
}

function pad(entry) {
  if (entry === null || typeof entry !== 'object') return undefined;
  const {index, id, mapping, buttons, axes} = entry;
  if (!Number.isSafeInteger(index) || index < 0 || index > 31 || typeof id !== 'string' || id.length > 256 ||
      (mapping !== 'standard' && mapping !== '') || !Array.isArray(buttons) || buttons.length > 64 ||
      !Array.isArray(axes) || axes.length > 16) return undefined;
  return Object.freeze({
    index, id, mapping, connected:true, timestamp:globalThis.performance?.now() ?? 0,
    buttons:Object.freeze(buttons.map(button => {
      const pressed = Array.isArray(button) && button[0] === 1;
      return Object.freeze({pressed, touched:pressed, value:Array.isArray(button) ? bounded(button[1], 0) : 0});
    })),
    axes:Object.freeze(axes.map(axis => bounded(axis, -1))),
    vibrationActuator:null
  });
}

/**
 * Gives the scene's global a `navigator.getGamepads` that returns the pads
 * the host last sent, unless it already has one. Returns the update the host
 * calls: a JSON array, or its value, of pads with an index, an id, a mapping,
 * buttons as `[pressed, value]` and axes, y down. It returns how many it kept.
 */
export function installDesktopGamepads(target = globalThis) {
  let pads = Object.freeze([]);
  const navigator = target.navigator ?? (target.navigator = {});
  if (typeof navigator.getGamepads !== 'function') navigator.getGamepads = () => pads;
  return function update(value) {
    const list = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(list)) throw TypeError('Expected the host gamepads as an array');
    const seen = new Set(), kept = [];
    for (const entry of list.slice(0, MOST)) {
      const made = pad(entry);
      if (made && !seen.has(made.index)) {
        seen.add(made.index);
        kept.push(made);
      }
    }
    pads = Object.freeze(kept);
    return kept.length;
  };
}
