// SPDX-License-Identifier: Apache-2.0
// The clock is per actor. A compiled immutable rig may be shared by many characters.
export { createBonesRig } from './motionforge/pose.mjs';

// Advance a damped oscillator exactly for a linearly moving driver over this tick.
// Error and velocity live on the actor, including when it shares the compiled rig.
function springStep(state, frame, seconds) {
  const [a, b, c, d] = frame;
  const turn = Math.atan2(c, a);
  const det = a * d - b * c;
  const sign = det < 0 ? -1 : 1;
  if (!Number.isFinite(turn + det) || Math.abs(det) < 1e-12 || seconds > 1 || seconds === 0 || state.sign !== sign) {
    state.sign = Number.isFinite(turn + det) && Math.abs(det) >= 1e-12 ? sign : 0;
    state.last = turn;
    state.error = state.velocity = state.output.rotate = 0;
    return;
  }
  const delta = turn - state.last;
  state.last = turn;
  const rate = (Math.atan2(Math.sin(delta), Math.cos(delta)) * sign * 180) / Math.PI / seconds;
  const w = state.frequency * 2 * Math.PI,
    z = state.damping * w;
  const p = Math.sqrt(Math.abs(z * z - w * w));
  let C, S;
  if (p * seconds < 1e-6) {
    C = Math.exp(-z * seconds);
    S = C * seconds;
  } else if (z < w) {
    const decay = Math.exp(-z * seconds);
    C = decay * Math.cos(p * seconds);
    S = (decay * Math.sin(p * seconds)) / p;
  } else {
    const slow = Math.exp((-z + p) * seconds),
      fast = Math.exp((-z - p) * seconds);
    C = (slow + fast) / 2;
    S = (slow - fast) / (2 * p);
  }
  const steady = (-2 * z * rate) / (w * w),
    x = state.error - steady,
    v = state.velocity - rate;
  state.error = (C + z * S) * x + S * v + steady;
  state.velocity = -w * w * S * x + (C - z * S) * v + rate;
  state.output.rotate = Math.min(state.limit, Math.max(-state.limit, state.error * state.strength));
}

function makeSpring(rig, row) {
  const parent = rig.bones.find(b => b.name === row.bone)?.parent;
  if (
    !parent ||
    Object.keys(row).some(k => !['type', 'bone', 'weight', 'frequency', 'damping', 'strength', 'limit'].includes(k))
  )
    throw Error('Invalid spring');
  const { frequency = 3, damping = 0.65, strength = 0.75, limit = 30 } = row;
  if (
    ![frequency, damping, strength, limit].every(Number.isFinite) ||
    frequency < 0.5 ||
    frequency > 8 ||
    damping < 0.1 ||
    damping > 2 ||
    strength < 0 ||
    strength > 2 ||
    limit < 1 ||
    limit > 90
  )
    throw Error('Invalid spring parameters');
  return {
    parent,
    frequency,
    damping,
    strength,
    limit,
    output: { type: 'offset', bone: row.bone, weight: row.weight, rotate: 0 }
  };
}

// Only the player can decide whether it has a plain sample. Keep mutable controls
// private, and leave ordinary update() and pose() calls off the cache path.
const samplePlayers = new WeakMap();

/**
 * Share the render result of an exact pose across players of the same compiled rig.
 * Build once per rig with createBonesPoseCache(rig, mesh). After actor.update(dt),
 * cache.sample(actor) returns mesh(actor.pose()) or an identical retained result.
 * The builder must be a pure function of the pose returning immutable SharedGeometry2D.
 * Keep textures, bindings and transforms on each actor. Its public pose stays independent.
 *
 * Fades, attachments, expressions, layers, constraints and custom samplers still run
 * the builder on each sample. No pose arrays are cached. Retain up to 32 geometries,
 * each at most 128 KiB of logical payload. clear() drops the history and counters.
 */
export function createBonesPoseCache(rig, build, { capacity = 32 } = {}) {
  if (!rig || typeof rig.pose !== 'function' || typeof build !== 'function')
    throw new TypeError('Expected a compiled rig and a geometry builder');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 32) throw new RangeError('Expected 1–32 frames');
  const frames = [];
  let cursor = 0;
  let hits = 0,
    misses = 0,
    bypasses = 0;
  function bypass(pose) {
    bypasses++;
    return build(pose());
  }
  function sample(animation, time, skin, gpu, pose) {
    // Most followers want the newest frame. Other phases can match an earlier
    // tick exactly, without a string key or rounding the player's local sample.
    let i = cursor;
    for (let n = frames.length; n; n--) {
      if (!i) i = frames.length;
      const entry = frames[--i];
      if (entry.time === time && entry.animation === animation && entry.skin === skin && entry.gpu === gpu) {
        hits++;
        return entry.data;
      }
    }
    const data = build(pose());
    // Avoid reading positions or indices here. Their frozen arrays are lazy.
    const bytes = data?.logicalByteLength;
    if (Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 131072 && Object.isFrozen(data)) {
      frames[cursor] = { animation, time, skin, gpu, data };
      if (++cursor === capacity) cursor = 0;
      misses++;
    } else bypasses++;
    return data;
  }
  return Object.freeze({
    sample(actor) {
      const read = samplePlayers.get(actor);
      if (!read) throw new TypeError('Expected a live Bones player');
      return read(rig, sample, bypass);
    },
    clear() {
      frames.length = cursor = 0;
      hits = misses = bypasses = 0;
    },
    stats() {
      return { hits, misses, bypasses, size: frames.length };
    }
  });
}

export function createBonesPlayer(rig, { samplePose, gpu = false } = {}) {
  const durations = new Map(rig.animations.map(a => [a.name, a.duration]));
  let clip = null,
    loop = true,
    elapsed = 0,
    duration = 0,
    first = true;
  let previous,
    fade = 0,
    fadeTime = 0,
    skin = rig.initialSkin ?? 'default',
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
  let layers, constraints, springs;
  const currentMix = () => (previous ? { ...previous, alpha: 1 - fadeTime / fade } : undefined);
  function sample(expression, validate = false, overlay = layers, rules = constraints, drivers) {
    if (dirty) {
      attachments = choices.size ? Object.create(null) : undefined;
      for (const [slot, key] of choices) {
        if (rig.canSetAttachment(slot, key, skin)) attachments[slot] = key;
      }
      dirty = false;
    }
    const mix = currentMix();
    const options = { animation: clip ?? undefined, time: position(), skin, mix, attachments, expression };
    if (overlay) options.layers = overlay;
    if (rules) options.constraints = rules;
    if (drivers) return rig.driverFrames(options, drivers);
    if (!validate && !overlay && !rules && samplePose) return samplePose(rig, options);
    return !validate && gpu && rig.renderPose ? rig.renderPose(options) : rig.pose(options);
  }
  function updateSprings(seconds) {
    if (!seconds || seconds > 1) for (const state of springs) state.output.rotate = 0;
    const frames = sample(
      expression,
      true,
      layers,
      constraints,
      springs.map(s => s.parent)
    );
    for (let i = 0; i < springs.length; i++) springStep(springs[i], frames[i], seconds);
  }
  // Snapshots are per actor. Only scalar records, short name masks and
  // pairs of numbers cross this boundary, including on hosts without structuredClone.
  function replaceControls(kind, list) {
    if (disposed) return false;
    const isLayer = kind === 'layers';
    let copy;
    const pending = [];
    if (list !== null) {
      if (!Array.isArray(list) || list.length > (isLayer ? 8 : 32)) return false;
      if (list.length) {
        copy = [];
        try {
          for (const raw of list) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
            const row = { ...raw };
            if (isLayer && row.mask !== undefined) {
              if (!Array.isArray(row.mask) || row.mask.length > 128) return false;
              row.mask = [...row.mask];
            }
            if (!isLayer && row.points !== undefined) {
              if (!Array.isArray(row.points) || row.points.length > 128) return false;
              row.points = row.points.map(p => {
                if (!Array.isArray(p) || p.length !== 2) throw new TypeError('Invalid control point');
                return [p[0], p[1]];
              });
            }
            if (isLayer && row.time === undefined) row.time = 0;
            if (!isLayer && row.type === 'spring') {
              let state = makeSpring(rig, row);
              // A game may replace its IK goal every tick. Keep an unchanged
              // spring at the same position in the stack until explicitly cleared.
              const old = springs?.[pending.length];
              if (
                old &&
                old.output.bone === state.output.bone &&
                old.output.weight === state.output.weight &&
                old.frequency === state.frequency &&
                old.limit === state.limit &&
                old.strength === state.strength &&
                old.damping === state.damping
              )
                state = old;
              pending.push(state);
              copy.push(state.output);
            } else copy.push(row);
          }
          // Check the whole proposed stack without touching shared frame caches.
          sample(expression, true, isLayer ? copy : layers, isLayer ? constraints : copy);
          if (pending.some(s => s.last === undefined)) {
            const frames = sample(
              expression,
              true,
              layers,
              copy,
              pending.map(s => s.parent)
            );
            for (let i = 0; i < pending.length; i++)
              if (pending[i].last === undefined) springStep(pending[i], frames[i], 0);
          }
        } catch {
          return false;
        }
      }
    }
    if (isLayer) layers = copy;
    else {
      constraints = copy;
      springs = pending.length ? pending : undefined;
    }
    return true;
  }

  function stepLayers(seconds) {
    for (const layer of layers) {
      const span = durations.get(layer.animation);
      if (!span) continue;
      const step = seconds * (layer.speed ?? 1);
      if (!Number.isFinite(step)) continue;
      const next = layer.time + step;
      if (layer.loop === false) {
        layer.time = Math.min(span, next);
      } else {
        const boundary = Math.round(next / span) * span;
        layer.time =
          boundary > 0 && Math.abs(next - boundary) <= Math.min(next * 2 ** -23, span / 10000) ? 0 : next % span;
      }
    }
  }
  const actor = {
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
      const resetSprings = !clip || !mix || (restart && name === clip);
      // Only an interruption needs a snapshot. Fading normally still stores
      // just a name and a frozen time, regardless of how long the clip is.
      if (!mix || !clip) previous = undefined;
      else if (previous && rig.captureMix)
        previous = { snapshot: rig.captureMix(clip, position(), currentMix(), constraints) };
      else previous = { animation: clip, time: position() };
      fadeTime = 0;
      fade = mix;
      clip = name;
      loop = repeat;
      duration = durations.get(name);
      first = true;
      elapsed = local = 0;
      if (springs && resetSprings) updateSprings(0);
    },
    setLayers(list) {
      return replaceControls('layers', list);
    },
    setConstraints(list) {
      return replaceControls('constraints', list);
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
          sample(name, true);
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
      if (!expression && !layers && !constraints) return sample();
      try {
        return sample(expression);
      } catch (error) {
        // A later key may enlarge a previously valid overlay. Keep clocks
        // and the wardrobe, retry this frame without unrepresentable transforms.
        if (error?.code === 'EXPRESSION_OVERFLOW') {
          expression = undefined;
          remaining = 0;
          try {
            return sample();
          } catch (retry) {
            if (retry?.code !== 'CONTROL_OVERFLOW') throw retry;
          }
        } else if (error?.code !== 'CONTROL_OVERFLOW') throw error;
        return sample(undefined, true, null, null);
      }
    },
    update(seconds) {
      if (disposed || !Number.isFinite(seconds) || seconds < 0) return [];
      // Timed gestures use game time, including while a held clip is complete.
      if (expression && (remaining -= seconds) <= 1e-9) expression = undefined;
      if (layers) stepLayers(seconds);
      if (!clip) {
        if (springs && seconds > 1e-9) updateSprings(seconds);
        return [];
      }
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
      // A held pose can reach its last key before the transition finishes.
      // Keep marker windows tied to clip time and finish the fade on game time.
      if (previous && (fadeTime += seconds) >= fade) previous = undefined;
      if (springs && seconds > 1e-9) updateSprings(seconds);
      return events.map(event => ({ ...event, clip }));
    },
    dispose() {
      disposed = true;
      samplePlayers.delete(actor);
      previous = undefined;
      choices.clear();
      layers = constraints = springs = undefined;
      expression = undefined;
      attachments = undefined;
    }
  };
  const pose = actor.pose;
  samplePlayers.set(actor, (owner, read, bypass) => {
    if (owner !== rig) throw new TypeError('Bones player belongs to another rig');
    if (previous || expression || choices.size || layers || constraints || samplePose) return bypass(pose);
    return read(clip, position(), skin, !!gpu, pose);
  });
  return actor;
}
