// SPDX-License-Identifier: Apache-2.0
// Authoring only. Schedule poses on the same float32 clock as the player.
// Never infer a foot plant, a hit or a loop from a name or an event.
const round = x => Math.round(x * 1e6) / 1e6;
const limit = 181;
const before = t => Math.fround(t - 1 / 60);
const ordered = values => [...values].sort((a, b) => a - b);
function spread(list, n) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / Math.max(1, n - 1))]);
}

export function reviewClock(duration, fps, clip, focus) {
  const end = Math.fround(duration);
  const n = Math.max(1, Math.min(180, Math.ceil(round(duration) * fps)));
  const grid = new Set([0, end]);
  for (let i = 1; i < n; i++) grid.add(Math.fround(n === 180 ? (duration * i) / n : Math.min(duration, i / fps)));
  const anchors = new Set();
  const events = new Set();
  const bends = new Set();
  let remaining = 8192;
  function read(track, event = false) {
    if (!Array.isArray(track)) return;
    for (const [i, key] of track.entries()) {
      if (--remaining < 0) break;
      const t = Math.fround(key.time ?? 0);
      // Probe early and late on curved segments as spare budget allows.
      // An ease-out can move much faster than its endpoint average.
      if (Array.isArray(key.curve) && i + 1 < track.length) {
        const to = Math.fround(track[i + 1].time ?? 0);
        if (t >= 0 && to <= end && to > t) {
          bends.add(Math.fround(t + (to - t) * 0.1));
          bends.add(Math.fround(to - (to - t) * 0.1));
        }
      }
      if (!(t > 0 && t <= end)) continue;
      anchors.add(t);
      if (event) events.add(t);
    }
  }
  read(clip?.events, true);
  const tracks = clip?.bones ?? {};
  if (focus && Object.hasOwn(tracks, focus)) for (const track of Object.values(tracks[focus])) read(track);
  for (const bone in tracks) {
    if (remaining < 0) break;
    if (bone !== focus && Object.hasOwn(tracks, bone)) for (const track of Object.values(tracks[bone])) read(track);
  }
  // Only visit validated timeline locations. Never traverse a key's payload.
  function timelines(group, depth) {
    for (const name in group) {
      if (--remaining < 0) return;
      if (!Object.hasOwn(group, name)) continue;
      if (depth === 1) read(group[name]);
      else timelines(group[name], depth - 1);
    }
  }
  timelines(clip?.attachments, 4);
  timelines(clip?.slots, 2);
  read(clip?.drawOrder);
  const cues = spread(ordered(events), 2);
  const pinned = new Set([0, end]);
  for (const time of cues) {
    pinned.add(time);
    if (focus && before(time) > 0) pinned.add(before(time));
  }
  const all = new Set([...grid, ...anchors, ...pinned]);
  if (all.size <= limit) {
    const extra = ordered(bends).filter(t => !all.has(t));
    const room = limit - all.size;
    return { times: ordered([...all, ...spread(extra, room)]), cues, truncated: remaining < 0 || extra.length > room };
  }
  // Reserve a regular backbone for long clips. Spread dense keys across
  // the entire action instead of exhausting the budget in the first second.
  for (const t of spread(ordered(grid), 91)) pinned.add(t);
  const fill = values => {
    const unused = ordered(values).filter(t => !pinned.has(t));
    for (const t of spread(unused, limit - pinned.size)) pinned.add(t);
  };
  fill(anchors);
  fill(grid);
  return { times: ordered(pinned), cues, truncated: true };
}

// Eight cells share the original clock, even when a correction changes the peak.
// Coalesce near-coincident labels only here. The mesh checks still visit exact keys.
function storyboard(end, cues, counter, peak, follow, warning) {
  const marks = [
    { kind: 'start', time: 0 },
    { kind: 'end', time: end }
  ];
  function add(kind, time) {
    if (
      time === undefined ||
      marks.length >= 8 ||
      marks.some(m => Math.abs(m.time - time) < Math.min(0.001, end / 100))
    )
      return;
    marks.push({ kind, time });
  }
  for (const time of cues) add('event', time);
  add('warning', warning);
  add('peak', peak);
  for (const time of cues) if (before(time) > 0) add('before', before(time));
  add('counter', counter);
  add('follow', follow);
  // Fill the widest gaps first. This also works for a static pose with no events.
  while (marks.length < 8) {
    marks.sort((a, b) => a.time - b.time);
    let gap = 0,
      next;
    for (let i = 1; i < marks.length; i++) {
      const span = marks[i].time - marks[i - 1].time;
      if (span > gap) {
        gap = span;
        next = marks[i - 1].time + span / 2;
      }
    }
    marks.push({ kind: 'sample', time: next });
  }
  // Rounding a float32 time for display here could sample the other side of a step.
  return marks.sort((a, b) => a.time - b.time);
}

// Track the farthest direct child in setup pose as a reproducible point
// on the limb. For a leaf only the pivot is measurable. It can stay still
// even as the image rotates. All turns are local, all distances in rig space.
export function traceDirection(rig, rest, focus, clock) {
  const index = rig.bones.findIndex(b => b.name === focus);
  if (index < 0) return;
  let point = index,
    longest = -1;
  for (const [i, b] of rig.bones.entries()) {
    if (b.parent !== focus) continue;
    const distance = Math.hypot(rest[i].worldX - rest[index].worldX, rest[i].worldY - rest[index].worldY);
    if (distance > longest) {
      longest = distance;
      point = i;
    }
  }
  const trace = [];
  let length = 0;
  return {
    record(time, bones) {
      const { worldX: x, worldY: y, rotation: child } = bones[point];
      const last = trace.at(-1);
      if (last) length += Math.hypot(x - last.x, y - last.y);
      trace.push({ time, x, y, child, angle: bones[index].rotation });
    },
    finish(warning) {
      const start = trace[0],
        end = trace.at(-1);
      if (end.time < 0.0001) return;
      const strongest = (channel, filter = () => true) =>
        trace.reduce(
          (best, p) =>
            filter(p) && Math.abs(p[channel] - start[channel]) > Math.abs(best[channel] - start[channel]) ? p : best,
          start
        );
      const peak = strongest('angle');
      const counter = strongest(
        'angle',
        p => p.time < peak.time && (p.angle - start.angle) * (peak.angle - start.angle) < 0
      );
      const follow = strongest('child');
      const moving = peak !== start;
      const paired = moving && point !== index && follow !== start;
      const percent = d =>
        rig.skeleton.height > 0 && Number.isFinite((d / rig.skeleton.height) * 1e8)
          ? round((d / rig.skeleton.height) * 100)
          : null;
      return {
        bone: focus,
        point: rig.bones[point].name,
        marks: storyboard(
          end.time,
          clock.cues,
          counter.time,
          moving ? peak.time : undefined,
          paired ? follow.time : undefined,
          warning
        ),
        peakTime: round(peak.time),
        excursionDegrees: round(Math.abs(peak.angle - start.angle)),
        returnDegrees: round(Math.abs(end.angle - start.angle)),
        pathPercent: percent(length),
        gapPercent: percent(Math.hypot(end.x - start.x, end.y - start.y)),
        followMs: paired ? Math.round((follow.time - peak.time) * 1000) : null,
        truncated: clock.truncated
      };
    }
  };
}
