// SPDX-License-Identifier: Apache-2.0
// Native region-skeleton playback with EventObject, Bezier/easing curves, fadeIn blending, RGB tinting, rotated regions, and slot/bone access.
import { createChunkedSpriteSheet } from './compat/legacy-textures.mjs';
const identity = [1, 0, 0, 1, 0, 0];
const neutral = [0, 0, 0, 0, 1, 1];
const neutralTint = [1, 1, 1, 0, 0, 0];
const radians = Math.PI / 180;

function refuse(message) {
  throw Object.assign(new Error(message), { code: 'LEGACY_BONES_UNSUPPORTED' });
}

export const EventObject = Object.freeze({
  START: 'start',
  LOOP_COMPLETE: 'loopComplete',
  COMPLETE: 'complete',
  FADE_IN: 'fadeIn',
  FADE_IN_COMPLETE: 'fadeInComplete',
  FADE_OUT: 'fadeOut',
  FADE_OUT_COMPLETE: 'fadeOutComplete',
  FRAME_EVENT: 'frameEvent',
  SOUND_EVENT: 'soundEvent'
});

function validateDescriptor(source) {
  if (source?.schema !== 'egret.migrate-bones/1' || source.schemaVersion !== 1)
    refuse('Supply a converted native bone descriptor, not raw DragonBones data.');
  let data;
  try {
    const text = JSON.stringify(source);
    if (text.length > 8388608) refuse('Bone descriptor exceeds its size limit.');
    data = JSON.parse(text);
  } catch (cause) {
    if (cause?.code === 'LEGACY_BONES_UNSUPPORTED') throw cause;
    refuse('Invalid native bone descriptor.');
  }
  const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const array = (value, max) => Array.isArray(value) && value.length <= max;
  const vector = (value, size) =>
    array(value, size) && value.length === size && value.every(n => finite(n, -2000000, 2000000));
  const named = value => typeof value?.name === 'string' && value.name.length > 0 && value.name.length <= 255;
  // An easing curve: four numbers for one cubic segment, and six more per further segment whose leading anchor
  // lies inside the key after the previous one (see sampleSegments).
  const curveValid = curve =>
    array(curve, 64) &&
    curve.length >= 4 &&
    (curve.length - 4) % 6 === 0 &&
    curve.every(n => finite(n, -10, 10)) &&
    curve.every((n, i) => i < 4 || (i - 4) % 6 !== 0 || (n > (i === 4 ? 0 : curve[i - 6]) && n < 1));
  const unique = values => values.every(named) && new Set(values.map(value => value.name)).size === values.length;
  const atlas = data.atlas;
  if (
    !named(data) ||
    !named(atlas) ||
    !whole(atlas.width, 1, 8192) ||
    !whole(atlas.height, 1, 8192) ||
    !array(atlas.regions, 8192) ||
    !unique(atlas.regions) ||
    !array(data.armatures, 32) ||
    data.armatures.length === 0 ||
    !unique(data.armatures)
  )
    refuse('Invalid native bone header.');
  const rectValid = (rect, rotated = false) =>
    rect &&
    whole(rect.x, 0, atlas.width - 1) &&
    whole(rect.y, 0, atlas.height - 1) &&
    whole(rect.width, 1, rotated ? atlas.height - rect.y : atlas.width - rect.x) &&
    whole(rect.height, 1, rotated ? atlas.width - rect.x : atlas.height - rect.y);
  const regionKeys = new Set(atlas.regions.map(region => JSON.stringify([region.rect, Boolean(region.rotated)])));
  if (atlas.regions.some(region => !rectValid(region.rect, region.rotated === true)))
    refuse('Invalid native atlas rectangle.');
  let budget = 0;
  function keysValid(keys, duration, width, checkValue) {
    if (!array(keys, 65536) || keys.length === 0 || keys[0]?.frame !== 0) return false;
    budget += keys.length;
    return (
      budget <= 65536 &&
      keys.every(
        (key, index) =>
          whole(key?.frame, 0, duration) &&
          (!index || keys[index - 1].frame < key.frame) &&
          ['linear', 'step', 'bezier', 'ease'].includes(key.mode) &&
          (key.mode !== 'bezier' || curveValid(key.curve)) &&
          (key.mode !== 'ease' || finite(key.ease, -1, 2)) &&
          vector(key.value, width) &&
          (!checkValue || checkValue(key))
      )
    );
  }
  for (const armature of data.armatures) {
    const { bones, slots, clips } = armature;
    if (
      !whole(armature.frameRate, 1, 240) ||
      !array(bones, 256) ||
      !bones.length ||
      !unique(bones) ||
      !array(slots, 256) ||
      !unique(slots) ||
      !array(clips, 128) ||
      !unique(clips)
    )
      refuse('Invalid native armature header.');
    for (const [index, bone] of bones.entries()) {
      if (
        !whole(bone.parent, -1, index - 1) ||
        !vector(bone.bind, 6) ||
        !finite(bone.alpha, 0, 1) ||
        (bone.inheritScale !== undefined && typeof bone.inheritScale !== 'boolean')
      )
        refuse('Invalid native bone hierarchy.');
    }
    for (const slot of slots) {
      if (
        !whole(slot.bone, 0, bones.length - 1) ||
        ![undefined, 'normal', 'add', 'multiply', 'screen', 'erase'].includes(slot.blendMode) ||
        !array(slot.attachments, 128) ||
        !whole(slot.displayIndex, -1, slot.attachments.length - 1) ||
        !finite(slot.alpha, 0, 1) ||
        !finite(slot.colorAlpha, 0, 1) ||
        (slot.colorTint !== undefined && (!vector(slot.colorTint, 6) || slot.colorTint.some(v => v < 0 || v > 1))) ||
        slot.attachments.some(
          attachment =>
            attachment !== null &&
            (!named(attachment) ||
              !rectValid(attachment.rect, attachment.rotated === true) ||
              !regionKeys.has(JSON.stringify([attachment.rect, Boolean(attachment.rotated)])) ||
              !vector(attachment.anchor, 2) ||
              !vector(attachment.bind, 6))
        )
      )
        refuse('Invalid native attachment.');
    }
    if (armature.defaultClip !== null && !clips.some(clip => clip.name === armature.defaultClip))
      refuse('Unknown default native clip.');
    for (const clip of clips) {
      if (
        !whole(clip.duration, 1, 36000) ||
        !whole(clip.playTimes, 0, 10000) ||
        (clip.fadeInTime !== undefined && !finite(clip.fadeInTime, 0, 60)) ||
        (clip.events !== undefined &&
          (!array(clip.events, 1024) || clip.events.some(ev => !named(ev) || !whole(ev.frame, 0, clip.duration)))) ||
        !array(clip.boneTracks, bones.length) ||
        !array(clip.slotTracks, slots.length) ||
        new Set(clip.boneTracks.map(track => track?.bone)).size !== clip.boneTracks.length ||
        new Set(clip.slotTracks.map(track => track?.slot)).size !== clip.slotTracks.length
      )
        refuse('Invalid native clip header.');
      for (const track of clip.boneTracks) {
        if (
          !whole(track?.bone, 0, bones.length - 1) ||
          !(track.all || track.translate || track.rotate || track.scale) ||
          (track.all && (track.translate || track.rotate || track.scale)) ||
          (track.all && !keysValid(track.all, clip.duration, 6)) ||
          (track.translate && !keysValid(track.translate, clip.duration, 2)) ||
          (track.rotate && !keysValid(track.rotate, clip.duration, 2)) ||
          (track.scale && !keysValid(track.scale, clip.duration, 2))
        )
          refuse('Invalid native bone track.');
      }
      for (const track of clip.slotTracks) {
        if (
          !whole(track?.slot, 0, slots.length - 1) ||
          !(track.display || track.alpha || track.color) ||
          (track.display &&
            !keysValid(
              track.display,
              clip.duration,
              1,
              key => key.mode === 'step' && whole(key.value[0], -1, slots[track.slot].attachments.length - 1)
            )) ||
          (track.alpha && !keysValid(track.alpha, clip.duration, 1, key => finite(key.value[0], 0, 1))) ||
          (track.color && !keysValid(track.color, clip.duration, 6, key => key.value.every(v => finite(v, 0, 1))))
        )
          refuse('Invalid native slot track.');
      }
    }
  }
  return data;
}

function matrix(value) {
  const [x, y, rotation, skew, sx, sy] = value;
  const r = rotation * radians;
  const q = (rotation + skew) * radians;
  return [Math.cos(r) * sx, Math.sin(r) * sx, -Math.sin(q) * sy, Math.cos(q) * sy, x, y];
}

function multiply(outer, inner) {
  const [a, b, c, d, x, y] = outer;
  const [e, f, g, h, u, v] = inner;
  const result = [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * u + c * v + x, b * u + d * v + y];
  if (!result.every(Number.isFinite)) refuse('Native bone transform overflow.');
  return result;
}

function decompose(value) {
  const [a, b, c, d, x, y] = value;
  const rotation = Math.atan2(b, a) / radians;
  const skew = Math.atan2(-c, d) / radians - rotation;
  const result = [x, y, rotation, skew, Math.hypot(a, b), Math.hypot(c, d)];
  if (!result.every(Number.isFinite)) refuse('Native bone transform overflow.');
  return result;
}

function shortestAngle(change) {
  return (((change % 360) + 540) % 360) - 180;
}

// Solve x(t) = 3(1-t)^2 t cx1 + 3(1-t) t^2 cx2 + t^3 for t in [0, 1] via bisection + Newton polish.
function solveBezierX(cx1, cx2, x) {
  let lo = 0,
    hi = 1,
    t = x;
  for (let i = 0; i < 12; i++) {
    const u = 1 - t;
    const xt = 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t;
    const dx = 3 * u * u * cx1 + 6 * u * t * (cx2 - cx1) + 3 * t * t * (1 - cx2);
    const err = xt - x;
    if (Math.abs(err) < 1e-6) break;
    if (err > 0) hi = t;
    else lo = t;
    const next = dx > 1e-5 ? t - err / dx : (lo + hi) * 0.5;
    t = next > lo && next < hi ? next : (lo + hi) * 0.5;
  }
  return t;
}

function sampleBezier(curve, x) {
  const [cx1, cy1, cx2, cy2] = curve;
  const t = solveBezierX(cx1, cx2, x);
  const u = 1 - t;
  return 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t;
}

// A curve of several cubic segments. Segment s has its control points at 6s to 6s + 3, and runs from the anchor
// at 6s - 2, or (0, 0) for the first, to the anchor at 6s + 4, or (1, 1) for the last. A time fraction belongs
// to the first segment that ends at or after it; rescaling the segment's time span to [0, 1] lets the one-segment
// solver find the point at that time.
function sampleSegments(curve, x) {
  let at = 0;
  while (at + 4 < curve.length && curve[at + 4] < x) at += 6;
  const x0 = at ? curve[at - 2] : 0,
    y0 = at ? curve[at - 1] : 0;
  const last = at + 4 >= curve.length;
  const x3 = last ? 1 : curve[at + 4],
    y3 = last ? 1 : curve[at + 5];
  const span = x3 - x0;
  const t = solveBezierX((curve[at] - x0) / span, (curve[at + 2] - x0) / span, (x - x0) / span);
  const u = 1 - t;
  return u * u * u * y0 + 3 * u * u * t * curve[at + 1] + 3 * u * t * t * curve[at + 3] + t * t * t * y3;
}

function sampleTweenEase(ease, t) {
  if (ease > 1) {
    const k = ease - 1;
    const curved = t < 0.5 ? 0.5 * (t * 2) ** 2 : -0.5 * ((t * 2 - 2) * (t * 2 - 2) - 2);
    return t + (curved - t) * k;
  }
  if (ease < 0) return t + (t * t - t) * -ease;
  return t + (1 - (1 - t) * (1 - t) - t) * ease;
}

function curveFraction(start, rawFraction) {
  if (start.mode === 'bezier' && start.curve)
    return start.curve.length === 4 ? sampleBezier(start.curve, rawFraction) : sampleSegments(start.curve, rawFraction);
  if (start.mode === 'ease' && start.ease !== undefined) return sampleTweenEase(start.ease, rawFraction);
  return rawFraction;
}

function sample(keys, at, duration, wrap, angle = -1) {
  let low = 0;
  let high = keys.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (keys[mid].frame <= at) low = mid;
    else high = mid;
  }
  const start = keys[low];
  if (start.mode === 'step' || at === start.frame) return start.value;
  const next = keys[low + 1] ?? (wrap && start.frame < duration ? { frame: duration, value: keys[0].value } : null);
  if (!next) return start.value;
  const fraction = curveFraction(start, (at - start.frame) / (next.frame - start.frame));
  return start.value.map((value, index) => {
    const difference = next.value[index] - value;
    return value + fraction * (index === angle ? shortestAngle(difference) : difference);
  });
}

function sampleLocalOffsets(armature, clip, frame, wrap, sampleBones = true) {
  const offsets = sampleBones ? Array.from({ length: armature.bones.length }, () => neutral) : undefined;
  const selected = armature.slots.map(slot => slot.displayIndex);
  const colors = armature.slots.map(slot => slot.colorAlpha);
  const tints = armature.slots.map(slot => slot.colorTint ?? neutralTint);
  if (clip) {
    const { duration } = clip;
    if (sampleBones)
      for (const track of clip.boneTracks) {
        if (track.all) offsets[track.bone] = sample(track.all, frame, duration, wrap, 2);
        else
          offsets[track.bone] = [
            ...(track.translate ? sample(track.translate, frame, duration, wrap) : [0, 0]),
            ...(track.rotate ? sample(track.rotate, frame, duration, wrap, 0) : [0, 0]),
            ...(track.scale ? sample(track.scale, frame, duration, wrap) : [1, 1])
          ];
      }
    for (const track of clip.slotTracks) {
      if (track.display) selected[track.slot] = sample(track.display, frame, duration, wrap)[0];
      if (track.alpha) colors[track.slot] = sample(track.alpha, frame, duration, wrap)[0];
      if (track.color) tints[track.slot] = sample(track.color, frame, duration, wrap);
    }
  }
  return { offsets, selected, colors, tints };
}

function blendLocalStates(fromState, toState, weight) {
  const w = Math.max(0, Math.min(1, weight));
  const offsets = toState.offsets.map((target, idx) => {
    const src = fromState.offsets[idx] ?? neutral;
    return target.map((val, k) => {
      const diff = val - src[k];
      return src[k] + w * (k === 2 || k === 3 ? shortestAngle(diff) : diff);
    });
  });
  const colors = toState.colors.map((val, idx) => {
    const src = fromState.colors[idx] ?? 1;
    return src + (val - src) * w;
  });
  const tints = toState.tints.map((val, idx) => {
    const src = fromState.tints[idx] ?? neutralTint;
    return val.map((v, k) => src[k] + (v - src[k]) * w);
  });
  return { offsets, selected: toState.selected, colors, tints };
}

// Egret Bones uses Y-up row matrices. Legacy display objects use Y-down column tuples.
export function bonesWorld(armature, rig, clip, frame) {
  const pose = rig.pose({ animation: clip.name, time: Math.fround(frame / armature.frameRate) });
  if (pose.bones.length !== armature.bones.length) refuse('Bones rig size changed.');
  return pose.bones.map(({ name, a, b, c, d, worldX, worldY }, i) => {
    if (name !== armature.bones[i].name) refuse('Bones hierarchy changed.');
    return [a, -c, -b, d, worldX, -worldY];
  });
}

// Conversion uses the same legacy math as fades, overrides and old projects.
export function legacyWorld(armature, clip, frame, wrap) {
  return evaluateWorldPose(armature, sampleLocalOffsets(armature, clip, frame, wrap), new Map(), new Map()).world;
}

function evaluateWorldPose(armature, localState, boneOverrides, slotOverrides, sampled) {
  const world = sampled ?? [];
  const opacity = [];
  for (const [index, bone] of armature.bones.entries()) {
    opacity.push(bone.alpha * (bone.parent < 0 ? 1 : opacity[bone.parent]));
    if (sampled) continue;
    const extra = boneOverrides.get(index);
    const value = bone.bind.map((bind, i) => {
      const anim = localState.offsets[index][i];
      const mod = extra ? extra[i] : i < 4 ? 0 : 1;
      return i < 4 ? bind + anim + mod : bind * anim * mod;
    });
    const parent = bone.parent < 0 ? identity : world[bone.parent];
    if (bone.parent >= 0 && bone.inheritScale === false) {
      const [a, b, c, d, px, py] = parent;
      const [x, y, rotation, skew, sx, sy] = value;
      const mirrored = a * d - b * c < 0;
      const heading = Math.atan2(b, a) / radians;
      world.push(
        matrix([
          a * x + c * y + px,
          b * x + d * y + py,
          heading + (mirrored ? -rotation : rotation),
          skew + (mirrored ? 180 : 0),
          sx,
          sy
        ])
      );
    } else world.push(multiply(parent, matrix(value)));
  }
  const slotPoses = armature.slots.map((slot, index) => {
    const override = slotOverrides.get(index);
    if (override?.visible === false) return null;
    const dispIdx = override?.displayIndex !== undefined ? override.displayIndex : localState.selected[index];
    if (override?.customDisplay !== undefined) {
      return {
        customDisplay: override.customDisplay,
        transform: decompose(world[slot.bone]),
        alpha: opacity[slot.bone] * slot.alpha * localState.colors[index],
        tint: localState.tints[index]
      };
    }
    const attachment = slot.attachments[dispIdx];
    if (!attachment) return null;
    return {
      attachment,
      transform: decompose(multiply(world[slot.bone], matrix(attachment.bind))),
      alpha: opacity[slot.bone] * slot.alpha * localState.colors[index],
      tint: localState.tints[index]
    };
  });
  return { world, slotPoses };
}

function onStage(node, stage) {
  for (let parent = node.parent; parent != null; parent = parent.parent) if (parent === stage) return true;
  return false;
}

// The standard sRGB decode that the engine applies to texture codes, kept here because this module is copied
// into converted games and imports nothing of the engine.
function decodeSrgb(code) {
  return code <= 0.04045 ? code / 12.92 : ((code + 0.055) / 1.055) ** 2.4;
}

// A DragonBones slot colour is the classic transform: per channel, on the straight sRGB code c of a texel,
// c' = clamp(c * M + O, 0, 1), where the tint holds the multipliers M and then the offsets O as fractions. The
// shared material's light and dark terms are linear-light coefficients, so a texel shows
// E(D(c) * light + (1 - D(c)) * dark). Light D(min(1, M + O)) and dark D(O) reproduce the classic result on
// black and white texels while M + O <= 1, and on every texel when M is 0, the usual flash; between those
// texels a multiplier-only tint stays within 7.5 of 255 codes and a mixed one within 27. Past full scale the
// light term clamps, and the converter reports that slot.
function tintLight(tint, channel) {
  return decodeSrgb(Math.min(1, tint[channel] + tint[3 + channel]));
}

const materialBlendMap = {
  normal: 'normal',
  add: 'add-accumulate',
  multiply: 'multiply-factor',
  screen: 'screen',
  erase: 'erase'
};

export function createLegacyBones({
  sdk,
  game,
  getTexture,
  LegacyEvent,
  Container = sdk.DisplayObjectContainer,
  rigs,
  pixelArt = false,
  codeFilter = false,
  matchesPage
}) {
  // A released 7.2.x SDK can smooth a slot even when it has no code-space filter.
  // Shared SDK support alone cannot establish that a native frame encoder accepts it.
  let smoothFilter = codeFilter ? undefined : 'linear';
  const neutralMaterials = new Map();
  function material(slot, tint, domain, smoothing) {
    if (smoothing && !smoothFilter) {
      try {
        smoothFilter =
          sdk.createSharedMaterial2D({ filter: 'linear-srgb' }).filter === 'linear-srgb' ? 'linear-srgb' : 'linear';
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        smoothFilter = 'linear';
      }
    }
    const filter = smoothing ? smoothFilter : 'nearest';
    const blend = materialBlendMap[slot.blendMode ?? 'normal'];
    const samplingDomain = smoothing ? domain : 'region';
    if (tint)
      return sdk.createSharedMaterial2D({
        light: [tintLight(tint, 0), tintLight(tint, 1), tintLight(tint, 2), 1],
        dark: [decodeSrgb(tint[3]), decodeSrgb(tint[4]), decodeSrgb(tint[5])],
        blend,
        samplingDomain,
        filter
      });
    const key = blend + '/' + samplingDomain + '/' + filter;
    if (!neutralMaterials.has(key))
      neutralMaterials.set(key, sdk.createSharedMaterial2D({ blend, samplingDomain, filter }));
    return neutralMaterials.get(key);
  }

  function applyMaterial(state, slot, node, tint, inherited) {
    if (!sdk.createSharedMaterial2D) return;
    const inherit = inherited && !tint && (!slot.blendMode || slot.blendMode === 'normal');
    if (
      state.inherit !== inherit ||
      state.active !== node ||
      (state.tint !== tint && (!state.tint || !tint || tint.some((v, i) => v !== state.tint[i])))
    ) {
      node.sharedMaterial = inherit ? null : material(slot, tint, state.domain, state.smoothing);
      state.inherit = inherit;
      state.tint = tint;
    }
  }

  function bindSmoothing(node, state, slot) {
    Object.defineProperty(node, 'smoothing', {
      configurable: true,
      get: () => state.smoothing,
      set(value) {
        const next = Boolean(value);
        if (state.smoothing === next) return;
        state.smoothing = next;
        const active = state.active;
        if (active && !active.isDisposed && !state.inherit)
          active.sharedMaterial = material(slot, state.tint, state.domain, next);
      }
    });
  }

  const playback = new WeakMap();
  const leaseFor = getTexture;
  const activeArmatures = new Set();
  let sharedClockSub;

  function ensureSharedClock() {
    if (sharedClockSub || activeArmatures.size === 0 || game.scope?.signal?.aborted) return;
    sharedClockSub = game.engine.clock.onTick(game.scope, tick => {
      for (const instance of [...activeArmatures]) {
        if (instance.isDisposed) {
          activeArmatures.delete(instance);
          continue;
        }
        instance._advanceBoneTick(tick);
      }
      if (activeArmatures.size === 0 && sharedClockSub) {
        sharedClockSub.dispose();
        sharedClockSub = undefined;
      }
    });
  }
  game.scope?.signal?.addEventListener?.(
    'abort',
    () => {
      activeArmatures.clear();
      sharedClockSub?.dispose();
      sharedClockSub = undefined;
    },
    { once: true }
  );

  class ArmatureDisplay extends Container {
    #armature;
    #bitmaps = [];
    #rotatedSheet;
    #clip;
    #elapsed = 0;
    #plays = 1;
    #playing = false;
    #completed = false;
    #speed = 1;
    #fadeFrom = null;
    #fadeTotal = 0;
    #fadeElapsed = 0;
    #lastLocalState;
    #lastSample;
    #boneWorlds = [];
    #boneOverrides = new Map();
    #slotOverrides = new Map();
    #slotHandles = new Map();
    #boneHandles = new Map();
    #autoHitArea;
    #emitBoneEvent;
    #fireFrameEventsBetween;

    constructor(armature, lease, atlas, domain) {
      super();
      this.#armature = armature;
      this.name = armature.name;
      this.touchChildren = false;
      try {
        const rotatedRegions = (atlas?.regions ?? []).filter(r => r.rotated);
        if (rotatedRegions.length && sdk.createSpriteSheet) {
          this.#rotatedSheet = createChunkedSpriteSheet(
            sdk,
            lease,
            rotatedRegions.map(r => ({
              name: r.name,
              x: r.rect.x,
              y: r.rect.y,
              width: r.rect.height,
              height: r.rect.width,
              layout: {
                sourceWidth: r.rect.width,
                sourceHeight: r.rect.height,
                trimX: 0,
                trimY: 0,
                packedRotation: 90
              }
            })),
            'trim-rotation-v1'
          );
        }
        for (const [idx, slot] of armature.slots.entries()) {
          const bitmap = new sdk.Bitmap(lease);
          bitmap.name = slot.name;
          if (slot.blendMode) bitmap.blendMode = slot.blendMode;
          bitmap.touchEnabled = false;
          const state = { bitmap, domain, smoothing: !pixelArt };
          if (sdk.createSharedMaterial2D) bindSmoothing(bitmap, state, slot);
          this.#bitmaps.push(state);
          this.addChild(bitmap);
          const self = this;
          this.#slotHandles.set(
            slot.name,
            Object.freeze({
              name: slot.name,
              get displayIndex() {
                return self.#slotOverrides.get(idx)?.displayIndex ?? slot.displayIndex;
              },
              set displayIndex(v) {
                const entry = self.#slotOverrides.get(idx) ?? {};
                entry.displayIndex = Math.trunc(Number(v));
                delete entry.customDisplay;
                self.#slotOverrides.set(idx, entry);
                self.#publish(armature);
              },
              get display() {
                return self.#slotOverrides.get(idx)?.customDisplay ?? state.active ?? bitmap;
              },
              set display(node) {
                const entry = self.#slotOverrides.get(idx) ?? {};
                if (node == null) {
                  entry.displayIndex = -1;
                  delete entry.customDisplay;
                } else entry.customDisplay = node;
                self.#slotOverrides.set(idx, entry);
                self.#publish(armature);
              },
              get visible() {
                return self.#slotOverrides.get(idx)?.visible !== false;
              },
              set visible(v) {
                const entry = self.#slotOverrides.get(idx) ?? {};
                entry.visible = Boolean(v);
                self.#slotOverrides.set(idx, entry);
                self.#publish(armature);
              },
              get global() {
                const w = self.#boneWorlds[slot.bone] ?? identity;
                const [x, y, rotation, skew, scaleX, scaleY] = decompose(w);
                return { x, y, rotation: rotation * radians, skew: skew * radians, scaleX, scaleY };
              }
            })
          );
        }
        for (const [idx, bone] of armature.bones.entries()) {
          const self = this;
          const offsetObj = {
            get x() {
              return self.#boneOverrides.get(idx)?.[0] ?? 0;
            },
            set x(v) {
              const arr = self.#boneOverrides.get(idx) ?? [0, 0, 0, 0, 1, 1];
              arr[0] = Number(v) || 0;
              self.#boneOverrides.set(idx, arr);
              self.#publish(armature);
            },
            get y() {
              return self.#boneOverrides.get(idx)?.[1] ?? 0;
            },
            set y(v) {
              const arr = self.#boneOverrides.get(idx) ?? [0, 0, 0, 0, 1, 1];
              arr[1] = Number(v) || 0;
              self.#boneOverrides.set(idx, arr);
              self.#publish(armature);
            },
            get rotation() {
              return ((self.#boneOverrides.get(idx)?.[2] ?? 0) * Math.PI) / 180;
            },
            set rotation(v) {
              const arr = self.#boneOverrides.get(idx) ?? [0, 0, 0, 0, 1, 1];
              arr[2] = ((Number(v) || 0) * 180) / Math.PI;
              self.#boneOverrides.set(idx, arr);
              self.#publish(armature);
            }
          };
          this.#boneHandles.set(
            bone.name,
            Object.freeze({
              name: bone.name,
              offset: offsetObj,
              invalidUpdate: () => self.#publish(armature),
              get global() {
                const w = self.#boneWorlds[idx] ?? identity;
                const [x, y, rotation, skew, scaleX, scaleY] = decompose(w);
                return { x, y, rotation: rotation * radians, skew: skew * radians, scaleX, scaleY };
              }
            })
          );
        }

        const display = this;
        const clockFrameRate = armature.frameRate;
        const emitBoneEvent = (type, clipName, extra = {}) => {
          if (display.isDisposed || typeof display.hasEventListener !== 'function' || !display.hasEventListener(type))
            return;
          const payload = LegacyEvent ? new LegacyEvent(type, false, false) : { type };
          payload.animationState = Object.freeze({ name: clipName });
          payload.armature = display.armature;
          Object.assign(payload, extra);
          display.dispatchEvent(payload);
        };
        const fireFrameEventsBetween = (clip, fromFrame, toFrame, inclusiveStart = false) => {
          if (!clip?.events?.length) return;
          for (const ev of clip.events) {
            const hit = inclusiveStart
              ? ev.frame >= fromFrame && ev.frame <= toFrame
              : ev.frame > fromFrame && ev.frame <= toFrame;
            if (hit) {
              emitBoneEvent(ev.sound ? EventObject.SOUND_EVENT : EventObject.FRAME_EVENT, clip.name, {
                name: ev.name,
                frameLabel: ev.name,
                data: { ints: ev.ints ?? [], floats: ev.floats ?? [], strings: ev.strings ?? [] }
              });
            }
          }
        };

        const startClip = (clipName, playTimes = -1, startFrame = 0, fadeTime = 0, playing = true) => {
          if (display.isDisposed) refuse('Armature display is disposed.');
          const chosen = clipName || display.#clip?.name || armature.defaultClip || armature.clips[0]?.name;
          const clip = armature.clips.find(item => item.name === chosen);
          if (!clip) refuse('Unknown native animation: ' + String(chosen));
          if (!Number.isInteger(playTimes) || playTimes < -1 || playTimes > 10000) refuse('Invalid native play count.');
          const effectiveFade = fadeTime < 0 ? (clip.fadeInTime ?? 0) : fadeTime;
          if (effectiveFade > 0 && display.#lastSample) display.#lastLocalState = display.#lastSample();
          if (effectiveFade > 0 && display.#lastLocalState) {
            display.#fadeFrom = display.#lastLocalState;
            display.#fadeTotal = effectiveFade;
            display.#fadeElapsed = 0;
          } else {
            display.#fadeFrom = null;
            display.#fadeTotal = 0;
            display.#fadeElapsed = 0;
          }
          display.#clip = clip;
          display.#elapsed = Math.max(0, Math.min(clip.duration, startFrame));
          display.#plays = playTimes < 0 ? clip.playTimes : playTimes;
          display.#playing = playing;
          // A stopped seek at 100% holds the last key without dispatching events.
          display.#completed = !playing && display.#elapsed === clip.duration;
          if (playing) {
            activeArmatures.add(display);
            ensureSharedClock();
          } else {
            activeArmatures.delete(display);
          }
          display.#publish(armature);
          if (playing) {
            if (effectiveFade > 0) emitBoneEvent(EventObject.FADE_IN, clip.name);
            emitBoneEvent(EventObject.START, clip.name);
            if (effectiveFade === 0) emitBoneEvent(EventObject.FADE_IN_COMPLETE, clip.name);
          }
          return animation;
        };

        const animation = Object.freeze({
          play(clipName, playTimes = -1) {
            return startClip(clipName, playTimes, 0, 0, true);
          },
          fadeIn(clipName, fadeInTime = -1, playTimes = -1) {
            return startClip(clipName, playTimes, 0, fadeInTime, true);
          },
          gotoAndPlayByTime(clipName, time = 0, playTimes = -1) {
            return startClip(clipName, playTimes, Math.max(0, Number(time) || 0) * clockFrameRate, 0, true);
          },
          gotoAndPlayByFrame(clipName, frame = 0, playTimes = -1) {
            return startClip(clipName, playTimes, Math.max(0, Number(frame) || 0), 0, true);
          },
          gotoAndPlayByProgress(clipName, progress = 0, playTimes = -1) {
            const clip = armature.clips.find(item => item.name === clipName);
            const dur = clip?.duration ?? 0;
            return startClip(clipName, playTimes, Math.max(0, Math.min(1, Number(progress) || 0)) * dur, 0, true);
          },
          gotoAndStopByTime(clipName, time = 0) {
            return startClip(clipName, 1, Math.max(0, Number(time) || 0) * clockFrameRate, 0, false);
          },
          gotoAndStopByFrame(clipName, frame = 0) {
            return startClip(clipName, 1, Math.max(0, Number(frame) || 0), 0, false);
          },
          gotoAndStopByProgress(clipName, progress = 0) {
            const clip = armature.clips.find(item => item.name === clipName);
            const dur = clip?.duration ?? 0;
            return startClip(clipName, 1, Math.max(0, Math.min(1, Number(progress) || 0)) * dur, 0, false);
          },
          stop(clipName) {
            if (!clipName || clipName === display.#clip?.name) {
              display.#playing = false;
              activeArmatures.delete(display);
            }
          },
          reset() {
            if (display.isDisposed) refuse('Armature display is disposed.');
            display.#clip = undefined;
            display.#elapsed = 0;
            display.#fadeFrom = null;
            display.#playing = display.#completed = false;
            activeArmatures.delete(display);
            display.#publish(armature);
          },
          hasAnimation: name => armature.clips.some(clip => clip.name === name),
          get animationNames() {
            return armature.clips.map(clip => clip.name);
          },
          get lastAnimationName() {
            return display.#clip?.name ?? '';
          },
          get name() {
            return display.#clip?.name ?? '';
          },
          get isPlaying() {
            return display.#playing;
          },
          get isCompleted() {
            return display.#completed;
          },
          get totalTime() {
            return (display.#clip?.duration ?? 0) / clockFrameRate;
          },
          get currentTime() {
            const duration = display.#clip?.duration;
            return duration ? (display.#completed ? duration : display.#elapsed % duration) / clockFrameRate : 0;
          },
          get timeScale() {
            return display.#speed;
          },
          set timeScale(value) {
            if (!Number.isFinite(value) || value < 0 || value > 16) refuse('Invalid native animation rate.');
            display.#speed = value;
          }
        });
        const armatureFacade = Object.freeze({
          name: armature.name,
          animation,
          display: this,
          getSlot: slotName => this.#slotHandles.get(slotName) ?? null,
          getSlots: () => [...this.#slotHandles.values()],
          getBone: boneName => this.#boneHandles.get(boneName) ?? null,
          getBones: () => [...this.#boneHandles.values()],
          invalidUpdate: () => this.#publish(armature)
        });
        this.#emitBoneEvent = emitBoneEvent;
        this.#fireFrameEventsBetween = fireFrameEventsBetween;
        Object.defineProperty(this, 'animation', { value: animation, enumerable: true });
        Object.defineProperty(this, 'armature', { value: armatureFacade });
        this.#publish(armature);
        if (armature.defaultClip) animation.play(armature.defaultClip);
      } catch (cause) {
        this.dispose();
        throw cause;
      }
    }

    #hasMaterial() {
      for (let node = this; node; node = node.parent) if (node.sharedMaterial) return true;
      return false;
    }

    // A paused display has no clock tick to refresh plain slots. Only update the
    // material, leaving its sampled transforms, custom displays and events alone.
    #refreshMaterials() {
      const inherited = this.#hasMaterial();
      for (const [index, state] of this.#bitmaps.entries()) {
        if (state.active && !state.active.isDisposed)
          applyMaterial(state, this.#armature.slots[index], state.active, state.tint, inherited);
      }
    }

    get sharedMaterial() {
      return super.sharedMaterial;
    }

    set sharedMaterial(value) {
      super.sharedMaterial = value;
      this.#refreshMaterials();
    }

    get blendMode() {
      return super.blendMode;
    }

    set blendMode(value) {
      super.blendMode = value;
      this.#refreshMaterials();
    }

    _advanceBoneTick(tick) {
      if (!this.#playing) {
        activeArmatures.delete(this);
        return;
      }
      if (!onStage(this, game.stage) || this.#speed === 0 || tick.deltaSeconds === 0) return;
      const armature = this.#armature;
      const activeClip = this.#clip;
      if (!activeClip) return;
      const clockFrameRate = armature.frameRate;
      const prevElapsed = this.#elapsed;
      const dtSeconds = tick.deltaSeconds * this.#speed;
      let fadeJustCompleted = false;
      if (this.#fadeFrom) {
        this.#fadeElapsed += dtSeconds;
        if (this.#fadeElapsed >= this.#fadeTotal) {
          this.#fadeFrom = null;
          fadeJustCompleted = true;
        }
      }
      const next = prevElapsed + dtSeconds * clockFrameRate;
      const duration = activeClip.duration;
      const prevLoops = Math.floor(prevElapsed / duration);
      let completedNow = false;
      if (this.#plays > 0 && next >= duration * this.#plays - 1e-9) {
        this.#completed = true;
        this.#playing = false;
        activeArmatures.delete(this);
        this.#elapsed = duration * this.#plays;
        completedNow = true;
      } else {
        this.#elapsed = next;
      }
      this.#publish(armature);
      if (fadeJustCompleted) this.#emitBoneEvent(EventObject.FADE_IN_COMPLETE, activeClip.name);
      const endLoops = completedNow ? this.#plays : Math.floor(this.#elapsed / duration);
      if (endLoops === prevLoops) {
        this.#fireFrameEventsBetween(activeClip, prevElapsed % duration, this.#elapsed % duration, prevElapsed === 0);
      } else {
        this.#fireFrameEventsBetween(activeClip, prevElapsed % duration, duration, prevElapsed === 0);
        for (let loop = prevLoops + 1; loop <= endLoops; loop++) {
          this.#emitBoneEvent(EventObject.LOOP_COMPLETE, activeClip.name);
          if (loop < endLoops) this.#fireFrameEventsBetween(activeClip, 0, duration, true);
          else if (!completedNow) this.#fireFrameEventsBetween(activeClip, 0, this.#elapsed % duration, true);
        }
      }
      if (completedNow) this.#emitBoneEvent(EventObject.COMPLETE, activeClip.name);
    }

    #publish(armature) {
      const duration = this.#clip?.duration ?? 1;
      const frame = this.#completed ? duration : this.#elapsed % duration;
      const wrap = !this.#completed && (this.#plays === 0 || this.#elapsed < duration * (this.#plays - 1));
      // One clock owns play counts and events. A final held cycle, a fade or an
      // override may need different interpolation from the exported clip.
      const clip = this.#clip;
      const rig = playback.get(armature);
      const sampled =
        rig && clip && !this.#fadeFrom && !this.#boneOverrides.size && wrap === (clip.playTimes === 0)
          ? bonesWorld(armature, rig, clip, frame)
          : undefined;
      // Only reconstruct the outgoing local pose if the next play actually fades.
      this.#lastSample = sampled ? () => sampleLocalOffsets(armature, clip, frame, wrap) : undefined;
      let localState = sampleLocalOffsets(armature, clip, frame, wrap, !sampled);
      if (this.#fadeFrom && this.#fadeTotal > 0) {
        localState = blendLocalStates(this.#fadeFrom, localState, this.#fadeElapsed / this.#fadeTotal);
      }
      this.#lastLocalState = localState;
      const { world, slotPoses } = evaluateWorldPose(
        armature,
        localState,
        this.#boneOverrides,
        this.#slotOverrides,
        sampled
      );
      this.#boneWorlds = world;
      // A plain slot must still inherit a material authored on the armature or its parent.
      const inherited = this.#hasMaterial();
      for (const [index, value] of slotPoses.entries()) {
        const state = this.#bitmaps[index];
        const slot = armature.slots[index];
        const baseBitmap = state.bitmap;
        if (!value) {
          baseBitmap.visible = false;
          if (state.rotatedNode) state.rotatedNode.visible = false;
          if (state.customNode) state.customNode.visible = false;
          continue;
        }
        if (value.customDisplay) {
          baseBitmap.visible = false;
          if (state.rotatedNode) state.rotatedNode.visible = false;
          if (state.customNode !== value.customDisplay) {
            if (state.customNode?.parent === this) this.removeChild(state.customNode);
            state.customNode = value.customDisplay;
            this.addChildAt(state.customNode, this.getChildIndex(baseBitmap) + 1);
          }
          [
            state.customNode.x,
            state.customNode.y,
            state.customNode.rotation,
            state.customNode.skewX,
            state.customNode.scaleX,
            state.customNode.scaleY
          ] = value.transform;
          state.customNode.alpha = value.alpha;
          state.customNode.visible = true;
          continue;
        }
        if (state.customNode) {
          if (state.customNode.parent === this) this.removeChild(state.customNode);
          state.customNode = undefined;
        }
        let targetNode = baseBitmap;
        if (value.attachment.rotated && this.#rotatedSheet) {
          baseBitmap.visible = false;
          if (!state.rotatedNode || state.attachment !== value.attachment) {
            state.rotatedNode?.dispose();
            state.rotatedNode = this.#rotatedSheet.createBitmap(value.attachment.name);
            state.rotatedNode.touchEnabled = false;
            if (sdk.createSharedMaterial2D) bindSmoothing(state.rotatedNode, state, slot);
            if (slot.blendMode) state.rotatedNode.blendMode = slot.blendMode;
            this.addChildAt(state.rotatedNode, this.getChildIndex(baseBitmap) + 1);
          }
          targetNode = state.rotatedNode;
          [targetNode.anchorOffsetX, targetNode.anchorOffsetY] = value.attachment.anchor;
          state.attachment = value.attachment;
        } else {
          if (state.rotatedNode) state.rotatedNode.visible = false;
          if (state.attachment !== value.attachment) {
            baseBitmap.sourceRect = value.attachment.rect;
            [baseBitmap.anchorOffsetX, baseBitmap.anchorOffsetY] = value.attachment.anchor;
            state.attachment = value.attachment;
          }
        }
        [targetNode.x, targetNode.y, targetNode.rotation, targetNode.skewX, targetNode.scaleX, targetNode.scaleY] =
          value.transform;
        targetNode.alpha = value.alpha;
        const [rM, gM, bM, rO, gO, bO] = value.tint;
        const isNeutralTint = rM === 1 && gM === 1 && bM === 1 && rO === 0 && gO === 0 && bO === 0;
        // A rotated frame can replace the bitmap without changing any colour channel.
        const tint = isNeutralTint ? undefined : value.tint;
        applyMaterial(state, slot, targetNode, tint, inherited);
        state.active = targetNode;
        targetNode.visible = true;
      }
      if (!this.isDisposed && (this.hitArea === undefined || this.hitArea === this.#autoHitArea)) {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (const value of slotPoses) {
          if (!value) continue;
          let w = 0,
            h = 0,
            ax = 0,
            ay = 0;
          if (value.attachment) {
            w = value.attachment.rect.width;
            h = value.attachment.rect.height;
            [ax, ay] = value.attachment.anchor;
          } else if (value.customDisplay) {
            w = value.customDisplay.width ?? 0;
            h = value.customDisplay.height ?? 0;
            ax = value.customDisplay.anchorOffsetX ?? 0;
            ay = value.customDisplay.anchorOffsetY ?? 0;
          }
          if (!(w > 0 && h > 0)) continue;
          const [tx, ty, rot, skX, sx, sy] = value.transform;
          const r = rot * radians;
          const q = (rot + skX) * radians;
          const a = Math.cos(r) * sx;
          const b = Math.sin(r) * sx;
          const c = -Math.sin(q) * sy;
          const d = Math.cos(q) * sy;
          const ox = tx - a * ax - c * ay;
          const oy = ty - b * ax - d * ay;
          for (const [cx, cy] of [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h]
          ]) {
            const px = a * cx + c * cy + ox;
            const py = b * cx + d * cy + oy;
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
        }
        const bw = maxX - minX;
        const bh = maxY - minY;
        this.hitArea =
          Number.isFinite(bw) && Number.isFinite(bh) && bw > 0 && bh > 0
            ? { x: minX, y: minY, width: bw, height: bh }
            : undefined;
        this.#autoHitArea = this.hitArea;
      }
    }

    getArmature() {
      return this.armature;
    }

    dispose() {
      if (this.isDisposed) return;
      this.#playing = false;
      activeArmatures.delete(this);
      if (activeArmatures.size === 0 && sharedClockSub) {
        sharedClockSub.dispose();
        sharedClockSub = undefined;
      }
      this.#rotatedSheet?.dispose();
      this.#rotatedSheet = undefined;
      super.dispose();
    }
  }

  class EgretFactory {
    #data = new Map();
    #atlases = new Map();

    static get factory() {
      return sharedFactory;
    }

    parseDragonBonesData(source, name) {
      const data = validateDescriptor(source);
      const key = name ?? data.name;
      if (typeof key !== 'string' || !key) refuse('Invalid skeleton alias.');
      const old = this.#data.get(key);
      if (old && JSON.stringify(old) !== JSON.stringify(data))
        refuse('Skeleton alias already refers to different content.');
      if (!old) {
        const entry = rigs?.get(source);
        // Developers can edit RES data before registration. A precompiled
        // pose must never override those edits during playback or a fade.
        if (entry && data.armatures.length === 1 && entry.snapshot === JSON.stringify(source))
          playback.set(data.armatures[0], entry.rig);
        this.#data.set(key, data);
      }
      return Object.freeze({ name: key, armatureNames: Object.freeze(data.armatures.map(armature => armature.name)) });
    }

    parseTextureAtlasData(source, texture, name) {
      const { atlas } = validateDescriptor(source);
      const key = name ?? atlas.name;
      const lease = leaseFor(texture);
      if (
        typeof key !== 'string' ||
        !key ||
        !lease ||
        lease.value.width !== atlas.width ||
        lease.value.height !== atlas.height
      )
        refuse('Native atlas requires the matching admitted page texture.');
      const prior = this.#atlases.get(key);
      if (prior && (prior.lease !== lease || JSON.stringify(prior.atlas) !== JSON.stringify(atlas)))
        refuse('Atlas alias already refers to different content.');
      if (!prior) {
        const pad = atlas.paddedPage;
        const page =
          typeof pad?.texture === 'string' &&
          matchesPage?.(texture, pad.texture) &&
          Array.isArray(pad.bounds) &&
          pad.bounds.length === atlas.regions.length &&
          atlas.regions.every(({ rotated, rect }, i) => {
            const b = pad.bounds[i];
            return (
              !rotated &&
              Array.isArray(b) &&
              b[0] === rect.x &&
              b[1] === rect.y &&
              b[2] === rect.width &&
              b[3] === rect.height
            );
          });
        this.#atlases.set(key, { atlas, lease, domain: page ? 'page' : 'region' });
      }
      return Object.freeze({ name: key });
    }

    buildArmatureDisplay(armatureName, dataName, skinName, atlasName) {
      if (skinName && skinName !== 'default') refuse('Only the converted default skin is supported.');
      const data = dataName ? [this.#data.get(dataName)] : [...this.#data.values()];
      const found = data.filter(value => value?.armatures.some(armature => armature.name === armatureName));
      if (found.length !== 1) refuse('Unknown or ambiguous migrated armature: ' + String(armatureName));
      const selected = found[0];
      const atlas = this.#atlases.get(
        atlasName || (dataName && this.#atlases.has(dataName) ? dataName : selected.atlas.name)
      );
      if (!atlas || JSON.stringify(atlas.atlas) !== JSON.stringify(selected.atlas))
        refuse("Register this armature's matching native atlas before building a display.");
      return new ArmatureDisplay(
        selected.armatures.find(armature => armature.name === armatureName),
        atlas.lease,
        selected.atlas,
        atlas.domain
      );
    }
  }

  const sharedFactory = new EgretFactory();
  return Object.freeze({ EgretFactory, EventObject });
}
