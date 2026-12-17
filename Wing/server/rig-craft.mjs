// SPDX-License-Identifier: Apache-2.0
// A fan describes the attachment seam and the envelope of the tips. Expand it before
// compiling so every plume is a real editable layer, including its hidden underlap.
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const snap = (v, max) => Math.min(max - 1, Math.max(0, Math.round(v)));
const xy = ([x, y]) => [snap(x, 800), snap(y, 600)];

// Track generated layers by identity. An authored joint named e.g. mask_f0
// must keep its own keys and must not acquire a feather motion channel.
const plumeOrder = new WeakMap();
function quill(parent, fan, i) {
  const t = i / (fan.count - 1);
  const [a, b, c] = fan.tips;
  const [x, y] = xy(lerp(...fan.base, t));
  const [u, v] = xy(lerp(lerp(a, b, t), lerp(b, c, t), t));
  const dx = u - x,
    dy = v - y,
    len = Math.hypot(dx, dy);
  if (len < 24) throw Error('Short plume');
  const r = Math.min(fan.width / 2, len * 0.235) * (1 - 0.22 * t);
  const point = (p, w = 0) => {
    const h = r * (w + fan.curve * 4 * p * (1 - p));
    return xy([x + dx * p - (dy * h) / len, y + dy * p + (dx * h) / len]);
  };
  const q = (...params) => point(...params).join(' ');
  const tone = fan.colors[i % fan.colors.length];
  const rim = fan.colors[(i + 1) % fan.colors.length];
  const paths = [
    {
      d:
        'M' +
        q(-0.04) +
        ' C' +
        q(0.12, -1.62) +
        ' ' +
        q(0.75, -1.02) +
        ' ' +
        q(1) +
        ' Q' +
        q(0.64, 1.04) +
        ' ' +
        q(0.48, 0.84) +
        ' L' +
        q(0.55, 0.51) +
        ' Q' +
        q(0.09, 1.56) +
        ' ' +
        q(-0.04) +
        ' Z',
      fill: fan.shade,
      gradient: [x, y, u, v, tone, fan.light],
      stroke: fan.shade,
      lineWidth: 1.1
    },
    {
      d:
        'M' +
        q(0) +
        ' Q' +
        q(0.51, fan.curve) +
        ' ' +
        q(1) +
        ' Q' +
        q(0.62, 0.92) +
        ' ' +
        q(0.51, 0.76) +
        ' L' +
        q(0.56, 0.45) +
        ' Q' +
        q(0.1, 1.15) +
        ' ' +
        q(0) +
        ' Z',
      fill: fan.shade,
      opacity: 0.46
    },
    {
      d:
        'M' +
        q(0.19, -0.39) +
        ' Q' +
        q(0.41, -1.12) +
        ' ' +
        q(0.87, -0.24) +
        ' Q' +
        q(0.57, -0.41) +
        ' ' +
        q(0.19, -0.39) +
        ' Z',
      fill: rim,
      opacity: 0.72
    },
    {
      d:
        'M' +
        q(0.06, -0.07) +
        ' Q' +
        q(0.5, fan.curve - 0.06) +
        ' ' +
        q(0.97) +
        ' Q' +
        q(0.5, fan.curve + 0.06) +
        ' ' +
        q(0.06, -0.07) +
        ' Z',
      fill: fan.light,
      opacity: 0.8
    }
  ];
  for (let k = 0; k < 4; k++) {
    const p = 0.29 + 0.08 * k;
    paths.push({
      d: 'M' + q(p) + ' L' + q(p + 0.147, -0.66 + 0.07 * k) + ' L' + q(p + 0.042) + ' Z',
      fill: fan.light,
      opacity: 0.23
    });
  }
  if (fan.eye) {
    paths.push({
      d: 'M' + q(0.46) + ' Q' + q(0.65, -0.91) + ' ' + q(0.85) + ' Q' + q(0.68, 0.75) + ' ' + q(0.46) + ' Z',
      fill: fan.shade,
      stroke: fan.light,
      lineWidth: 1.5
    });
    paths.push({
      d: 'M' + q(0.51) + ' Q' + q(0.67, -0.62) + ' ' + q(0.76) + ' Q' + q(0.66, 0.43) + ' ' + q(0.51) + ' Z',
      fill: tone,
      gradient: [...point(0.49), ...point(0.78), fan.light]
    });
  }
  const layer = {
    name: parent + '_f' + i,
    parent,
    pivot: [x, y],
    paths,
    ...(i % 3 === 0 && len > 110 ? { bend: [...point(0.6), u, v] } : {})
  };
  plumeOrder.set(layer, i);
  return layer;
}

export function unfold(parts) {
  return parts.flatMap(({ fan, ...part }) =>
    fan ? [...Array.from({ length: fan.count }, (_, i) => quill(part.name, fan, i)), part] : [part]
  );
}

// Primary movement belongs to the author. Fill missing gameplay actions only;
// relative channels below inherit the parent's motion exactly once.
function action(name, root, parts) {
  const flight = parts.some(p => /wing|fin/.test(p.name));
  const profiles = {
    idle: [3.2, [0.22, 0.48, 0.74], [0.6, -0.16, -0.68]],
    move: [flight ? 0.92 : 0.7, [0.16, 0.43, 0.63, 0.86], [-0.6, 1, 0.4, -0.38]],
    attack: [1.15, [0.24, 0.37, 0.48, 0.69, 0.85], [-0.45, -0.58, 1, 0.4, -0.13]],
    hit: [0.54, [0.15, 0.36, 0.62, 0.82], [1, 0.53, -0.23, 0.09]]
  };
  const [duration, times, beats] = profiles[name];
  const keys = times.map((at, i) => {
    const f = beats[i],
      pose = {
        [root]:
          name === 'idle'
            ? { y: 5 * f, rotate: 1.2 * f }
            : name === 'move'
              ? { y: (flight ? 18 : 6) * f, rotate: 3 * f }
              : name === 'attack'
                ? { x: 43 * f, y: 8 * f, rotate: -8 * f }
                : { x: -27 * f, y: 14 * f, rotate: 11 * f }
      };
    for (const part of parts) {
      const bone = part.name;
      if (bone === root || plumeOrder.has(part)) continue;
      const side = /^(?:left|far)|_(?:left|far|l)$/.test(bone) ? -1 : 1;
      let rotation = 0;
      if (/wing|fin/.test(bone)) rotation = (name === 'move' ? 18 : 6) * side * f;
      else if (/head|neck/.test(bone)) rotation = (name === 'attack' ? -9 : 3) * f;
      else if (/jaw/.test(bone)) rotation = (name === 'attack' ? -14 : 2) * f;
      else if (/arm|paw|leg|foot/.test(bone)) rotation = (name === 'move' ? 16 : 5) * side * f;
      else if (/tail|mane|cape|crest|tendril/.test(bone)) rotation = 4 * (beats[i - 1] ?? 0) - 3 * f;
      if (rotation) pose[bone] = { rotate: rotation };
    }
    return { at, pose };
  });
  return { name, loop: name === 'idle' || name === 'move', duration, keys };
}

export const tipName = name => name + '_bend';
export function animate(parts, clips) {
  const root = parts.find(p => p.parent === null).name;
  for (const name of ['idle', 'move', 'attack', 'hit'])
    if (!clips.some(c => c.name === name)) clips.push(action(name, root, parts));
  for (const clip of clips) {
    // Separate, phase-shifted keys give the tip a delayed follow-through. Keep
    // authored joint keys intact and stay within the editor's per-clip limit.
    const wave = [0.14, 0.32, 0.53, 0.74, 0.9];
    for (const [i, part] of parts.entries()) {
      const plume = plumeOrder.get(part);
      if (!part.bend && plume === undefined) continue;
      const keys = clip.keys;
      if (keys.length <= 27)
        for (const at of wave) if (!keys.some(k => Math.abs(k.at - at) < 0.0001)) keys.push({ at, pose: {} });
      keys.sort((a, b) => a.at - b.at);
      const shift = plume !== undefined ? plume * 0.19 : i * 0.27;
      for (const { at, pose } of keys) {
        if (at < 0.00001 || at > 0.99999) continue;
        const beat = phase => Math.sin(Math.PI * at) * Math.sin(2 * Math.PI * at - shift - phase);
        const gain = clip.name === 'move' ? 1.45 : clip.name === 'hit' ? 0.7 : 1;
        if (plume !== undefined) pose[part.name] = { rotate: 3.6 * gain * beat(0.38) };
        if (part.bend) pose[tipName(part.name)] = { rotate: 4.5 * gain * beat(0.92) };
      }
    }
  }
  return clips;
}
