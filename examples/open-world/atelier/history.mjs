// SPDX-License-Identifier: Apache-2.0
import { makeIdentity, writeIdentity } from './identity.mjs';
import { featureSets } from './features.mjs';

// Store immutable appearance controls only. Keep the camera, quality, action,
// costume, locks and the prepared meshes out of both the stack and the save.
export function createRecipeHistory(initial, present) {
  const entries = [makeIdentity(initial)];
  let index = 0,
    ticket = 0,
    pending;

  async function change(input, level, step = 0) {
    const wanted = step ? entries[index + step] : makeIdentity(input);
    if (!wanted || (step && pending)) return false;
    const request = ++ticket;
    pending = wanted;
    try {
      if (!(await present(wanted, level)) || request !== ticket) return false;
      if (step) index += step;
      else if (writeIdentity(wanted) !== writeIdentity(entries[index])) {
        entries.splice(index + 1, Infinity, wanted);
        if (entries.length > 51) entries.shift();
        else index++;
      }
      return true;
    } catch (error) {
      if (request !== ticket) return false;
      throw error;
    } finally {
      if (request === ticket) pending = undefined;
    }
  }
  return {
    change,
    get current() {
      return entries[index];
    },
    get source() {
      return pending ?? entries[index];
    },
    get busy() {
      return !!pending;
    },
    get previous() {
      return entries[index - 1];
    },
    get next() {
      return entries[index + 1];
    }
  };
}

// A preset can have more coordinates than the visible sliders (e.g. jaw angle).
export function retainParts(current, generated, locked) {
  const face = { ...generated.face };
  for (const group of featureSets(current.id)) {
    if (!locked.has(group.key)) continue;
    for (const key of Object.keys(group.presets[0].values)) face[key] = current.face[key];
  }
  return makeIdentity({ ...generated, face });
}
