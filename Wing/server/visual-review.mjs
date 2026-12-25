// SPDX-License-Identifier: Apache-2.0
/**
 * Read the same PNG that goes to the reviewer. The runtime supplies anchor points in CSS pixels, not masks:
 * neither a loaded model nor a point inside the camera proves that a surface can be seen in the final picture.
 */
import { createHash } from 'node:crypto';
import { decodePngToRgba } from './atlas-baker.mjs';

/** Serialized into the stage. Keep optional editor instrumentation out of the model-readiness decision. */
export function readFrame({ targets = [], followActors = false } = {}) {
  const controller = window.__wingController;
  const runtime = controller?.runtime;
  const game = runtime?.rawGame;
  const app = game?.app;
  const { ready = [], pending = [] } = controller?.getModelStatus?.() || {};
  const sample = {
    mode: runtime?.mode,
    quality: app?.quality,
    drawn: app?.renderer?.info?.triangles > 0,
    state: {},
    tick: runtime?.frameCount,
    seed: runtime?.seed,
    ready,
    pending,
    error: runtime?.errors?.[0] && String(runtime.errors[0])
  };
  // Only small change indicators cross the browser boundary. Ignore sub-pixel numerical noise,
  // skip custom or skinned trees and discard a whole sample on overflow.
  function rigidPose(root) {
    let shape = 17,
      local = 17,
      nodes = 0,
      meshes = 0;
    const mix = (h, v) => Math.imul(h ^ v, 16777619);
    function visit(node, kit = false) {
      if (++nodes > 256) return false;
      if (node.visible === false) return true;
      if (!Array.isArray(node.children) || node.children.length > 256) return false;
      shape = mix(shape, node.children.length);
      if (node !== root) {
        if (node.matrix?.length !== 16) return false;
        for (const v of node.matrix) {
          if (!Number.isFinite(v)) return false;
          local = mix(local, Math.round(v * 10000));
        }
      }
      const name = typeof node.name === 'string' ? node.name : '';
      const kind = name.startsWith('model3d:');
      if (kind) for (const c of name.slice(0, 96)) shape = mix(shape, c.codePointAt(0));
      if (node.geometry) {
        if (!kit || node.skeleton || node.isSkinnedMesh || node.geometry.morphTargets?.length) return false;
        meshes++;
        shape = mix(shape, node.geometry.drawCount);
      }
      return node.children.every(child => visit(child, kind));
    }
    return visit(root) && meshes ? { shape, local } : null;
  }
  // Avoid copying arbitrary game state, including references back into a scene graph, over the browser channel.
  const state = runtime?.latestState || {};
  for (const key of [
    'scene',
    'phase',
    'level',
    'bossId',
    'bossPhase',
    'trackId',
    'frame',
    'outcome',
    'gameOver',
    'winner'
  ]) {
    const value = state[key];
    if (['number', 'boolean'].includes(typeof value) || (typeof value === 'string' && value.length <= 100))
      sample.state[key] = value;
    else if (value != null) sample.unknownScene = true;
  }
  try {
    // The SDK can switch scenes before the game reports its new state, in 2D as well as 3D.
    const active = controller?.wing?.scenes?.current;
    if (typeof active === 'string' && active.length <= 100) sample.activeScene = active;
    else if (active != null) sample.unknownScene = true;
    const rect = game.canvas.getBoundingClientRect();
    const { innerWidth: width, innerHeight: height } = window;
    const left = Math.max(0, rect.left),
      top = Math.max(0, rect.top);
    const right = Math.min(width, rect.left + rect.width),
      bottom = Math.min(height, rect.top + rect.height);
    if (!(right > left && bottom > top)) return sample;
    const camera = runtime.mode === '3d' ? game.camera?.node?.viewProjectionMatrix : [game.view?.x, game.view?.y];
    const view = (sample.view = {
      width,
      height,
      left,
      top,
      right,
      bottom,
      canvas: [rect.left, rect.top, rect.width, rect.height],
      camera:
        camera?.length === (runtime.mode === '3d' ? 16 : 2) && Array.from(camera).every(Number.isFinite)
          ? Array.from(camera)
          : null,
      anchors: []
    });
    const clean = value => (typeof value === 'string' && /^[\p{L}\p{N}._-]{1,52}$/u.test(value) ? value : '');
    // A large crowd of scenery copies must not displace a playable actor or the requested replacement.
    const actor = /^(?:player|hero|boss)$/i;
    const wanted = new Set(targets);
    const requested = [],
      scenery = [];
    for (const box of controller.getEntityScreenBoxes?.() || []) {
      const { cx, cy } = box;
      const id = clean(box.id),
        role = clean(box.role),
        slot = clean(box.slotId),
        source = clean(box.replacementSlotId);
      if (!id || !Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      const anchors =
        actor.test(role) || actor.test(id)
          ? view.anchors
          : wanted.has(slot) || wanted.has(source) || (followActors && /^enemy$/i.test(role))
            ? requested
            : source && !followActors
              ? scenery
              : null;
      if (!anchors || anchors.length >= 48) continue;
      anchors.push({
        id,
        slot,
        source,
        role,
        x: (cx + rect.left - left) / (right - left),
        y: (cy + rect.top - top) / (bottom - top)
      });
    }
    view.anchors = view.anchors.concat(requested, scenery).slice(0, 48);
    if (followActors && runtime.mode === '3d') {
      // A moving camera, a sliding root and a running character all change pixels. Inspect only
      // descendant transforms of an unambiguous, visible kit model. Never force a world update.
      const holders = controller.getStandIns?.() ?? [];
      for (const anchor of view.anchors.slice(0, 2)) {
        if (!anchor.slot || anchor.source) continue;
        const holder = holders.find(h => h.slotId === anchor.slot);
        if (holder?.count !== 1) continue;
        const root = holder.thing?.node;
        if (!root || root.visible === false) continue;
        const pose = rigidPose(root);
        if (pose) anchor.pose = pose;
      }
    }
  } catch {
    // Older or booting stages still supply the ordinary composition record.
  }
  return sample;
}

/** A fixed grid on the visible canvas, excluding bars around it. Quantiles resist a few highlights and HUD glyphs. */
function toneOf(png, view) {
  try {
    // A screenshot, not a picture of the game: this keeps the decoding short, whatever the engine takes.
    if (png.readUInt32BE(16) * png.readUInt32BE(20) > 4194304) return null;
    const { width, height, rgba } = decodePngToRgba(png);
    const luma = [];
    let white = 0,
      black = 0;
    for (let row = 0; row < 36; row++) {
      const y = Math.floor(((view.top + ((row + 0.5) * (view.bottom - view.top)) / 36) * height) / view.height);
      for (let col = 0; col < 64; col++) {
        const x = Math.floor(((view.left + ((col + 0.5) * (view.right - view.left)) / 64) * width) / view.width);
        const at = (y * width + x) * 4;
        const r = rgba[at],
          g = rgba[at + 1],
          b = rgba[at + 2];
        if (Math.min(r, g, b) >= 248) white++;
        if (Math.max(r, g, b) <= 8) black++;
        luma.push(Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b));
      }
    }
    luma.sort((a, b) => a - b);
    return {
      low: luma[Math.floor(luma.length * 0.05)],
      high: luma[Math.floor(luma.length * 0.95)],
      black: Math.round((100 * black) / luma.length),
      white: Math.round((100 * white) / luma.length)
    };
  } catch {
    return null;
  }
}

function stageKey({ view, mode, quality, state = {}, seed, activeScene }) {
  const { width, height, left, top, right, bottom, canvas } = view;
  return JSON.stringify([
    mode,
    quality,
    seed,
    width,
    height,
    left,
    top,
    right,
    bottom,
    canvas,
    activeScene,
    state.scene,
    state.phase,
    state.level,
    state.bossId,
    state.bossPhase,
    state.trackId,
    state.outcome,
    state.gameOver,
    state.winner
  ]);
}

function tickOf(frame) {
  const tick = frame.tick ?? frame.state?.frame;
  return Number.isSafeInteger(tick) && tick >= 0 ? tick : null;
}

/** Require a stable sampled view, not merely a file with the same name, for a before/after comparison. */
function matchKey(before, after) {
  const tick = tickOf(before);
  const camera = before.view.camera;
  if (
    tick === null ||
    tick !== tickOf(after) ||
    before.state?.frame !== after.state?.frame ||
    !camera ||
    JSON.stringify(camera) !== JSON.stringify(after.view.camera)
  )
    return null;
  return createHash('sha256')
    .update(JSON.stringify([stageKey(before), tick, before.state?.frame, camera]))
    .digest('hex');
}

function near({ x, y }, margin) {
  if (x < margin) return 'left';
  if (x >= 1 - margin) return 'right';
  if (y < margin) return 'top';
  if (y >= 1 - margin) return 'bottom';
  return '';
}

/** Keep a single actionable concern. An actor crossing a boundary or a cut between scenes is inconclusive. */
function framing(before, after) {
  const projected = new Set();
  let priority;
  for (const a of before.view.anchors) {
    const b = after.view.anchors.find(
      p => p.id === a.id && p.slot === a.slot && p.source === a.source && p.role === a.role
    );
    if (!b) continue;
    if (a.source && before.ready.includes(a.source) && after.ready.includes(a.source) && !near(a, 0) && !near(b, 0)) {
      projected.add(a.source);
    }
    if (!/^(?:hero|player|boss)$/i.test(a.role) && !/^(?:hero|player)$/i.test(a.id)) continue;
    if (near(a, 0) !== near(b, 0)) continue;
    const side = near(a, 0.05);
    if (!side || side !== near(b, 0.05)) continue;
    const outside = near(a, 0) === side && near(b, 0) === side;
    if (!priority || outside) priority = { id: a.id, side, kind: outside ? 'outside' : 'edge' };
  }
  return { projected: [...projected], priority };
}

function guidance({ priority, tone }) {
  if (priority) {
    const { id, side, kind } = priority;
    return `${id} anchor ${kind === 'outside' ? 'outside' : 'within 5% of'} the ${side} edge in both samples. Check the silhouette and action space and adjust framing if clipped`;
  }
  if (!tone) return '';
  if (tone.white >= 85) return `${tone.white}% near-white. Check whether highlights hide play cues`;
  if (tone.black >= 85) return `${tone.black}% near-black. Check whether shadows hide play cues`;
  if (tone.high - tone.low < 12) return 'Low luminance contrast. Check figure/background separation';
  return '';
}

export function reviewShot(shot, png, before, after) {
  const visual = { tone: null, projected: [], digest: createHash('sha256').update(png).digest('hex') };
  if (
    !before?.view ||
    !after?.view ||
    before.unknownScene ||
    after.unknownScene ||
    stageKey(before) !== stageKey(after)
  )
    return { ...shot, visual };
  Object.assign(visual, framing(before, after), { tone: toneOf(png, before.view), key: matchKey(before, after) });
  // A scene match permits a reference picture. Only matchKey also identifies the sampled camera and tick.
  if (
    visual.tone &&
    !before.error &&
    !after.error &&
    (before.activeScene || before.state?.scene || before.state?.phase)
  ) {
    visual.stage = createHash('sha256').update(stageKey(before)).digest('hex');
  } else {
    visual.key = null;
  }
  const { tone, projected } = visual;
  const hint = guidance(visual);
  const tick = tickOf(before);
  const says = [
    shot.says,
    tick !== null && tick === tickOf(after) ? `Frame ${tick}` : '',
    tone ? `Canvas luma p5–95 ${tone.low}–${tone.high}/255` : '',
    projected.length
      ? `Replacement anchors in frame for ${projected.slice(0, 6).join(', ')}. Verify occlusion in the picture`
      : '',
    hint ? hint + '. Recheck the same moment and camera after one targeted change' : ''
  ]
    .filter(Boolean)
    .join('. ');
  return { ...shot, says, visual };
}

/** Attach the nearest prior result to the current picture. Leave old, skipped and unrelated records untouched. */
export function linkVisualRetest(current, previous) {
  for (const shot of current?.shots || []) {
    const visual = shot.visual;
    const prior = previous?.shots?.find(p => p.name === shot.name)?.visual;
    if (!visual?.tone || !prior?.tone || visual.comparison) continue;
    const matched = Boolean(visual.stage && visual.stage === prior.stage && visual.key && visual.key === prior.key);
    visual.comparison = matched ? 'matched' : 'unmatched';
    shot.says += matched
      ? `. Same sampled view and frame, previous p5–95 ${prior.tone.low}–${prior.tone.high}/255`
      : '. Assess independently because the view or frame may differ';
  }
  return current;
}
