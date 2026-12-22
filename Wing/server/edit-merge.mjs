// SPDX-License-Identifier: Apache-2.0
/**
 * What an agent's edit meets when it comes back to a game that went on changing. A milestone takes the better part of an
 * hour: a model ordered before it arrives, the creator moves a slider, puts their own picture in a slot or a number in a
 * table, and the whole milestone had been refused for it. Three sides of a document are known: `base`, as the agent's copy
 * began with it, `now`, as the game holds it, and `edited`, as the agent left it. What one side alone changed is as that
 * side has it. What both changed is as the game holds it: someone put it there while the agent worked, and sees it.
 */
import { isDeepStrictEqual } from 'node:util';

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** The entries of a list by the name each has alone; null when the list has an entry without one, or two of a name. */
function named(list, key) {
  if (!Array.isArray(list)) return null;
  const entries = new Map();
  for (const entry of list) {
    const name = plain(entry) ? entry[key] : undefined;
    if ((typeof name !== 'string' && typeof name !== 'number') || name === '' || entries.has(name)) return null;
    entries.set(name, entry);
  }
  return entries;
}

/**
 * `now` with what the agent made of `base`: objects by their fields, lists by the `key` of their entries. An entry the
 * agent took out stays out, since its code has no use for it; one taken out of the game meanwhile comes back only when
 * the agent changed it. `both(path, sides)` is told of each thing both changed, and may throw to refuse the document.
 */
export function mergeSince(base, now, edited, { key = 'id', both = () => {} } = {}, path = []) {
  if (isDeepStrictEqual(now, base) || isDeepStrictEqual(now, edited)) return edited;
  if (isDeepStrictEqual(edited, base)) return now;
  const lists = [base, now, edited].map(value => named(value, key));
  const inLists = lists.every(Boolean);
  if (!inLists && ![base, now, edited].every(plain)) {
    both(path, { base, now, edited });
    return now;
  }
  const [had, has, made] = inLists ? lists : [base, now, edited].map(value => new Map(Object.entries(value)));
  const merged = new Map();
  for (const [name, value] of made) {
    if (has.has(name)) {
      merged.set(name, mergeSince(had.get(name), has.get(name), value, { key, both }, [...path, name]));
    } else if (!had.has(name) || !isDeepStrictEqual(value, had.get(name))) merged.set(name, value);
  }
  for (const [name, value] of has) if (!had.has(name) && !made.has(name)) merged.set(name, value);
  return inLists ? [...merged.values()] : Object.fromEntries(merged);
}

/**
 * The sliders of three sides (`tuning.json`), a value the creator set meanwhile kept within the range its slider now
 * has. `yours(label)` is told of each slider both set.
 */
export function mergeTuning(base, now, edited, yours = () => {}) {
  const labels = new Map((now?.parameters || []).map(entry => [entry?.key, entry?.label || entry?.key]));
  const merged = mergeSince(base, now, edited, {
    key: 'key',
    both: ([, key, field]) => field === 'value' && yours(labels.get(key))
  });
  if (merged === edited || !Array.isArray(merged?.parameters)) return merged;
  const within = ({ value, min, max }) =>
    Math.min(Number.isFinite(max) ? max : value, Math.max(Number.isFinite(min) ? min : value, value));
  return {
    ...merged,
    parameters: merged.parameters.map(entry =>
      Number.isFinite(entry?.value) && within(entry) !== entry.value ? { ...entry, value: within(entry) } : entry
    )
  };
}

/**
 * The slots of three sides: a picture the creator put in one, or a model or a voice that arrived for one, stays in it.
 * `yours(label)` is told of each slot the agent drew a picture for as well: one whose picture is no longer that of
 * `began`, the addresses by slot id that its copy began with, which may show a smaller cut of the same picture.
 */
export function mergeSlots(base, now, edited, yours = () => {}, began = null) {
  const labels = new Map((now || []).map(slot => [slot?.id, slot?.label || slot?.id]));
  const file = url => String(url ?? '').split(/[?#]/)[0];
  return mergeSince(base, now, edited, {
    both: ([id, field], sides) => {
      const first = began?.has(id) ? began.get(id) : sides.base;
      if (field === 'url' && file(sides.edited) !== file(first)) yours(labels.get(id));
    }
  });
}

/**
 * The game's tables of three sides, told apart by the `id` of their rows. Null when both changed a table whose rows have
 * none: which row is which cannot be told then. `yours(label)` is told of each table both changed a value of.
 */
export function mergeTables(base, now, edited, yours = () => {}) {
  const unnamed = new Error('rows without an id');
  try {
    return mergeSince(base, now, edited, {
      both: ([table], sides) => {
        if (Object.values(sides).some(value => Array.isArray(value) && value.some(plain))) throw unnamed;
        yours(now?.[table]?.label || table);
      }
    });
  } catch (error) {
    if (error === unnamed) return null;
    throw error;
  }
}
