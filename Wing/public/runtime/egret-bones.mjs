// SPDX-License-Identifier: Apache-2.0
// The clock is per actor. A compiled immutable rig may be shared by many characters.
export { createBonesRig } from './motionforge/pose.mjs';

export function createBonesPlayer(rig) {
  const durations = new Map(rig.animations.map(a => [a.name, a.duration]));
  let clip = null,
    loop = true,
    elapsed = 0,
    duration = 0,
    first = true;
  let previous,
    fade = 0,
    skin = 'default',
    disposed = false;
  // A skin may lack a previously selected item. Keep the choice so switching
  // back restores it. Rebuild the active set only when the wardrobe changes.
  const choices = new Map();
  let expression,
    remaining = 0;
  let attachments;
  let dirty = false;
  // Keys are float32. Keep accumulated time in doubles, rounding only the local
  // sample and event endpoints. At an exact end, start a new local clock.
  let local = 0;
  const position = () => Math.fround(local);
  function sample(expression) {
    if (dirty) {
      attachments = choices.size ? Object.create(null) : undefined;
      for (const [slot, key] of choices) {
        if (rig.canSetAttachment(slot, key, skin)) attachments[slot] = key;
      }
      dirty = false;
    }
    const mix = previous && elapsed < fade ? { ...previous, alpha: 1 - elapsed / fade } : undefined;
    return rig.pose({ animation: clip ?? undefined, time: position(), skin, mix, attachments, expression });
  }
  return {
    clips: [...durations.keys()],
    get clip() {
      return clip;
    },
    get time() {
      return elapsed;
    },
    get complete() {
      return !loop && elapsed >= duration;
    },
    play(name, { loop: repeat = true, mix = 0.12, restart = false } = {}) {
      if (disposed || !durations.has(name)) throw new Error('Unavailable animation: ' + name);
      if (!restart && name === clip && loop === repeat) return;
      if (!Number.isFinite(mix) || mix < 0) throw new RangeError('Invalid blend duration');
      previous = mix && clip ? { animation: clip, time: position() } : undefined;
      fade = mix;
      clip = name;
      loop = repeat;
      duration = durations.get(name);
      first = true;
      elapsed = local = 0;
    },
    setSkin(name) {
      if (disposed || !rig.skins.includes(name)) throw new Error('Unknown skin: ' + name);
      if (skin !== name && choices.size) dirty = true;
      skin = name;
    },
    setExpression(name, seconds) {
      if (
        disposed ||
        (name != null && !rig.expressions.includes(name)) ||
        (seconds !== undefined && (!Number.isFinite(seconds) || seconds <= 0))
      )
        return false;
      if (name != null && name !== expression) {
        // Validate a change before replacing a timed expression.
        try {
          sample(name);
        } catch (error) {
          if (error?.code === 'EXPRESSION_OVERFLOW') return false;
          throw error;
        }
      }
      expression = name ?? undefined;
      remaining = seconds ?? Infinity;
      return true;
    },
    setAttachment(slot, key) {
      if (disposed || !rig.canSetAttachment(slot, key, skin)) return false;
      if (choices.get(slot) === key) return true;
      if (key === undefined) choices.delete(slot);
      else choices.set(slot, key);
      dirty = true;
      return true;
    },
    pose() {
      if (!expression) return sample();
      try {
        return sample(expression);
      } catch (error) {
        if (error?.code !== 'EXPRESSION_OVERFLOW') throw error;
        // The clip has advanced since activation. Drop only the overflowing
        // overlay and redraw this same frame with its current wardrobe.
        expression = undefined;
        remaining = 0;
        return sample();
      }
    },
    update(seconds) {
      if (disposed || !Number.isFinite(seconds) || seconds < 0) return [];
      // Timed gestures use game time, including while a held clip is complete.
      if (expression && (remaining -= seconds) <= 1e-9) expression = undefined;
      if (!clip) return [];
      const next = local + seconds;
      let end = loop && duration > 0 ? next : Math.min(next, duration);
      let cycles = 0;
      if (loop && duration > 0) {
        // A long step can span several float32 durations. Snap before taking the
        // remainder so that 0.6 s and two 0.3 s steps cross the same two loops.
        const nearest = Math.round(end / duration);
        const boundary = nearest * duration;
        if (nearest > 0 && Math.abs(end - boundary) <= Math.min(end * 2 ** -23, duration / 10000)) {
          cycles = nearest;
          end = boundary;
        } else cycles = Math.floor(end / duration);
      }
      if (!Number.isSafeInteger(cycles)) throw new RangeError('Animation step is too large');
      let sample = end - cycles * duration;
      const endpoint = cycles * duration + Math.fround(sample);
      const events = rig.events({ animation: clip, from: first ? -1 : position(), to: endpoint, loop });
      if (Math.fround(sample) >= duration) sample = loop ? 0 : duration;
      local = sample;
      elapsed = loop ? elapsed + seconds : local;
      first = false;
      if (elapsed >= fade) previous = undefined;
      return events.map(event => ({ ...event, clip }));
    },
    dispose() {
      disposed = true;
      choices.clear();
      expression = undefined;
      attachments = undefined;
    }
  };
}
