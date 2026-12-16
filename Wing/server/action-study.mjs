// SPDX-License-Identifier: Apache-2.0
// The four ordinary play frames already exist. A moving crop helps inspect a joint against a moving
// background. It is deliberately not an actor mask, an animation score or a visibility guarantee.
import { encodeRgbaToPng } from './atlas-baker.mjs';

const role = /^(?:player|hero|boss|enemy)$/i;
const same = (a, b) => a.id === b.id && a.slot === b.slot && a.source === b.source && a.role === b.role;
const inside = a => a && a.x >= 0 && a.y >= 0 && a.x < 1 && a.y < 1;
const usable = f => f?.mode === '3d' && f.drawn && !f.error && !f.unknownScene && f.view;
const layout = f => {
  const { width, height, canvas, left, top, right, bottom } = f.view;
  return JSON.stringify([
    width,
    height,
    canvas,
    left,
    top,
    right,
    bottom,
    f.quality,
    f.seed,
    f.activeScene,
    f.state?.scene,
    f.state?.level,
    f.state?.trackId,
    f.state?.bossId,
    f.state?.gameOver,
    f.state?.outcome,
    f.state?.winner
  ]);
};

function track(subject, pairs) {
  const points = [];
  const poses = [];
  for (const { before, after } of pairs) {
    // A fallback becoming a selected model is a cut, even if its slot and projection stay put.
    if (
      subject.source &&
      [before, after].some(f => !f.ready?.includes(subject.source) || f.pending?.includes(subject.source))
    )
      return null;
    const matches = [before, after].map(frame => frame.view.anchors.filter(a => same(a, subject)));
    if (matches.some(group => group.length !== 1 || !inside(group[0]))) return null;
    const [[a], [b]] = matches;
    poses.push(a.pose, b.pose);
    // A jump across the captured frame could be a teleport or a cut. Never center on a guessed midpoint.
    if (Math.hypot(a.x - b.x, a.y - b.y) > 0.12) return null;
    points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  const joints = !poses.every(pose => pose && pose.shape === poses[0].shape)
    ? 'unknown'
    : poses.some(pose => pose.local !== poses[0].local)
      ? 'changed'
      : 'no sampled change';
  return { id: subject.id, points, joints };
}

export function actionStudy(frames, pairs) {
  if (frames.length !== 4 || pairs?.length !== 4) return null;
  const samples = pairs.flatMap(pair => [pair?.before, pair?.after]);
  if (!samples.every(usable)) return null;
  const start = samples[0];
  if (samples.some(sample => layout(sample) !== layout(start))) return null;
  const { width, height } = frames[0];
  const view = start.view;
  if (
    !(view.width > 0 && view.height > 0 && width > 0 && height > 0) ||
    frames.some(f => f.width !== width || f.height !== height || f.rgba.length !== width * height * 4)
  )
    return null;
  const tracks = [];
  for (const anchor of view.anchors) {
    if (!role.test(anchor.role) && !role.test(anchor.id) && !anchor.slot) continue;
    const match = track(anchor, pairs);
    if (match) tracks.push(match);
    if (tracks.length === 2) break;
  }
  if (!tracks.length) return null;
  const sx = width / view.width,
    sy = height / view.height;
  const left = Math.max(0, Math.ceil(view.left * sx)),
    right = Math.min(width, Math.floor(view.right * sx));
  const top = Math.max(0, Math.ceil(view.top * sy)),
    bottom = Math.min(height, Math.floor(view.bottom * sy));
  // Leave room for an outstretched limb and the ground under it. Use one scale across all poses.
  const size = Math.round(Math.min(right - left, bottom - top) * 0.68);
  if (!(size > 0)) return null;
  const tile = Math.min(size, 240);
  const span = Math.min(right - left, Math.round(size * 1.28));
  const columns = Math.round((tile * span) / size);
  const out = Buffer.alloc(columns * 4 * tile * tracks.length * 4);
  for (const [row, { points }] of tracks.entries()) {
    for (const [col, point] of points.entries()) {
      const x0 = Math.max(left, Math.min(right - span, Math.round(left + point.x * (right - left) - span / 2)));
      const y0 = Math.max(top, Math.min(bottom - size, Math.round(top + point.y * (bottom - top) - size / 2)));
      for (let y = 0; y < tile; y++) {
        const sampleY = y0 + Math.floor((y * size) / tile);
        for (let x = 0; x < columns; x++) {
          const src = (sampleY * width + x0 + Math.floor((x * span) / columns)) * 4;
          const dst = ((row * tile + y) * columns * 4 + col * columns + x) * 4;
          for (let i = 0; i < 4; i++) out[dst + i] = frames[col].rgba[src + i];
        }
      }
    }
  }
  const camera = samples.some(f => !f.view.camera)
    ? 'unknown'
    : samples.some(f => f.view.camera.some((value, i) => Math.abs(value - view.camera[i]) > 1e-5))
      ? 'changed'
      : 'stable';
  const ticks = samples.map(f => f.tick);
  const time = !ticks.every(Number.isFinite)
    ? 'unknown'
    : pairs.every(
          ({ before, after }, index) =>
            after.tick >= before.tick && (!index || before.tick > pairs[index - 1].after.tick)
        )
      ? 'advanced'
      : 'unconfirmed';
  const ids = tracks.map(t => t.id);
  const joints = tracks.map(t => t.joints);
  const tickRanges = ticks.every(Number.isFinite)
    ? pairs
        .map(({ before, after }) => (before.tick === after.tick ? before.tick : before.tick + '–' + after.tick))
        .join(', ')
    : 'unknown';
  return {
    ids,
    joints,
    camera,
    time,
    png: encodeRgbaToPng(columns * 4, tile * tracks.length, out),
    says: `Ordinary play crops from the same four frames as 8-motion.png. Rows: ${ids.join(', ')}. Read left to right. Camera matrix: ${camera}. Frame counter: ${time} (${tickRanges}). Kit child transforms by row (excluding root): ${joints.join(', ')}. A change could be an accessory alone. Crops follow projected anchors and may cut off large forms. They include the background. Check the full frames for ground contact and direction. Report missing poses and occlusion explicitly.`
  };
}
