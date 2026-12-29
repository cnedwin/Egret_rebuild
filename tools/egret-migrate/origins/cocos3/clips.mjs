// SPDX-License-Identifier: Apache-2.0
/**
 * Reads the animation clips of Cocos Creator 3.8, its `.anim` files, and writes each as a data file for `kit/clip.ts` to
 * play. The keys stay on the frames on which they were set in the editor, so that one can go on with them by hand. Only
 * the units change: y grows downwards, a turn goes clockwise, and what is not seen through has an alpha of 1.
 */
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { valueText, wordOf } from '../../rewrite/tables.mjs';
import { KEYWORDS } from '../../rewrite/views.mjs';
import { readJson } from './project.mjs';

/** What the numbers of a track are called, by its kind. Other kinds move one thing, or name what they move themselves. */
const NUMBERS = {
  'cc.animation.VectorTrack': ['x', 'y', 'z', 'w'],
  'cc.animation.SizeTrack': ['width', 'height'],
  'cc.animation.ColorTrack': ['r', 'g', 'b', 'a']
};

/** What a clip moves here, by what that is in Cocos: something of the node, or of a part of it. */
const PROPERTIES = {
  ...{ 'position.x': 'x', 'position.y': 'y', 'scale.x': 'scaleX', 'scale.y': 'scaleY' },
  ...{ 'eulerAngles.z': 'rotation', angle: 'rotation', active: 'visible', 'cc.UIOpacity.opacity': 'alpha' },
  ...{ 'cc.UITransform.contentSize.width': 'width', 'cc.UITransform.contentSize.height': 'height' },
  ...{ 'cc.UITransform.width': 'width', 'cc.UITransform.height': 'height' },
  ...{ 'cc.UITransform.anchorPoint.x': 'anchorX', 'cc.UITransform.anchorPoint.y': 'anchorY' },
  ...{ 'cc.UITransform.anchorX': 'anchorX', 'cc.UITransform.anchorY': 'anchorY' },
  ...{ 'cc.Sprite.color.r': 'red', 'cc.Sprite.color.g': 'green', 'cc.Sprite.color.b': 'blue' },
  ...{ 'cc.Label.color.r': 'red', 'cc.Label.color.g': 'green', 'cc.Label.color.b': 'blue' },
  ...{ 'cc.Sprite.color.a': 'alpha', 'cc.Label.color.a': 'alpha' },
  ...{ 'cc.Sprite.spriteFrame': 'picture', 'cc.Label.string': 'text' }
};

/** What a number of Cocos is multiplied by to be one of Egret, and what is added to it then. */
const UNITS = { y: [-1, 0], rotation: [-1, 0], alpha: [1 / 255, 0], anchorY: [-1, 1] };

/** How a value goes on to the next key, by the number that Cocos has for it: straight, not at all, or by a curve. */
const WAYS = [
  ...[undefined, 'hold'],
  ...['quad', 'cubic', 'quart', 'quint', 'sine', 'expo', 'circ', 'elastic', 'back', 'bounce'].flatMap(name =>
    ['In', 'Out', 'InOut', 'OutIn'].map(way => name + way)
  ),
  ...['smooth', 'fade']
];

/** How a clip goes on at its end, by the number that Cocos has for it. */
const MODES = {
  ...{ 2: { mode: 'loop' }, 22: { mode: 'pingPong' }, 36: { reverse: true } },
  ...{ 38: { mode: 'loop', reverse: true }, 54: { mode: 'pingPong', reverse: true } }
};

/** A number without the rest that single precision has left behind its seventh digit. */
const tidy = value => Math.round(Number(value.toPrecision(7)) * 1e5) / 1e5 + 0;

/**
 * The two points in the middle of a curve between two keys with tangents, `[x1, y1, x2, y2]`, as shares of the way from
 * the one key to the other. Between equal values there is no such way: y1 and y2 are what the curve adds to them.
 */
function pointsOf(from, to, factor) {
  const length = to.time - from.time,
    rise = to.worth - from.worth,
    // A tangent that has no length of its own reaches over a third of the time.
    out = from.tangentWeightMode & 2 ? from.rightTangentWeight / Math.hypot(1, from.rightTangent) : length / 3,
    into = to.tangentWeightMode & 1 ? to.leftTangentWeight / Math.hypot(1, to.leftTangent) : length / 3,
    y1 = out * from.rightTangent * factor,
    y2 = rise - into * to.leftTangent * factor;
  return rise || y1 || y2 ? [out / length, y1 / (rise || 1), 1 - into / length, y2 / (rise || 1)].map(tidy) : undefined;
}

/** The keys of a curve, `[frame, value, how]`. What stays the same all the time has one. */
function keysOf({ __type__: kind, _times: times, _values: values }, rate, [factor, more] = [1, 0]) {
  const all = values.map((one, i) => {
    // Words and pictures change at once, and so do the numbers of a track of things.
    const key = kind === 'cc.RealCurve' ? one : { value: one, interpolationMode: 1 },
      worth = typeof key.value === 'number' ? tidy(key.value * factor + more) : key.value;
    return { ...key, time: times[i], worth };
  });
  const keys = all.map((one, i) => {
    const next = all[i + 1],
      { time, worth, interpolationMode: mode, easingMethod: easing } = one,
      how = next && typeof worth === 'number' && (mode === 2 ? pointsOf(one, next, factor) : WAYS[mode || easing]);
    return [tidy(time * rate), worth, ...(how ? [how] : [])];
  });
  const isStill = keys.every(([, worth, how]) => worth === keys[0][1] && !Array.isArray(how));
  return isStill ? [[0, keys[0][1]]] : keys;
}

/** The red, the green and the blue of a colour as one, if they were keyed together. */
function tintOf(colours) {
  const lead = colours.find(keys => keys?.length > 1) ?? colours[0],
    waysOf = keys => keys?.map(([at, , how]) => [at, how]),
    isAlike = keys => keys?.length === 1 || isDeepStrictEqual(waysOf(keys), waysOf(lead)),
    hex = value => Math.round(value).toString(16).padStart(2, '0');
  return colours.every(isAlike)
    ? lead.map(([at, , ...how], i) => [at, `#${colours.map(keys => hex((keys[i] ?? keys[0])[1])).join('')}`, ...how])
    : undefined;
}

/**
 * `file` is an `.anim` file on the disk, and `assets` is what `readAssets` gives. What a clip does that `kit/clip.ts`
 * cannot do is left out, and told in `problems`.
 */
export function readClip(file, assets) {
  // One that was made and never opened is a single object, and not a list of them.
  const list = [readJson(file)].flat(),
    at = one => list[one?.__id__] ?? one,
    { sample: rate, speed, _tracks: moves = [], _events: events = [], ...clip } = list[0],
    name = path.basename(file, '.anim'),
    tracks = {},
    /** The nodes that it makes come and go by their colours, and not by a `UIOpacity`. */
    shaded = new Set(),
    problems = [];
  const tell = (en, zh) => problems.push([`${name}.anim: ${en}.`, `${name}.anim：${zh}。`]),
    /** What is told of a node, before its name or after it. The one that plays the clip has no path. */
    of = (node, en, zh) =>
      tell(`${node ? `\`${node}\`` : 'the node itself'} ${en}`, `${node ? `\`${node}\`` : '节点自己'}${zh}`);

  /** One number of what a track moves, or the only one. `what` is its name in Cocos. */
  function readCurve(curve, node, what) {
    const property = PROPERTIES[what],
      isReal = curve.__type__ === 'cc.RealCurve',
      { _times: times, preExtrapolation: before, postExtrapolation: behind } = curve;
    if (!property) {
      const isDepth = /^(?:position|scale)\.z$/.test(what),
        isNothing = /^eulerAngles\./.test(what) && curve._values.every(one => one.value === 0);
      if (!isDepth && !isNothing) {
        const keys = JSON.stringify(keysOf(curve, rate));
        of(
          node,
          `moves \`${what}\`, which no clip does here. Its keys: ${keys}`,
          `会动 \`${what}\`，这里的剪辑做不到。它的关键帧：${keys}`
        );
      }
      return;
    }
    const things = {
        visible: Boolean,
        text: value => String(value ?? ''),
        picture(value) {
          const found = value && assets.at(value.__uuid__);
          if (value && !found)
            of(
              node,
              `shows a picture that is not in the project: ${value.__uuid__}`,
              `要换成的图不在工程里：${value.__uuid__}`
            );
          return found?.name ?? '';
        }
      },
      values = !isReal && things[property] ? curve._values.map(things[property]) : curve._values,
      keys = keysOf({ ...curve, _values: values }, rate, UNITS[property]),
      part = (tracks[node] ??= {});
    // A colour that is never seen through leaves the opacity of its node as it is.
    if (what.endsWith('.color.a') && keys.every(([, worth]) => worth === 1)) return;
    if (part[property])
      of(
        node,
        `has two tracks for its \`${property}\`, and the second is left out`,
        `的 \`${property}\` 有两条轨道，第二条没有带来`
      );
    else {
      part[property] = keys;
      if (what.endsWith('.color.a')) shaded.add(node);
    }
    // 1 is to stand still.
    if (isReal && ((times[0] > 0 && before !== 1) || (times.at(-1) < clip._duration && behind !== 1)))
      of(
        node,
        `also moves \`${what}\` before its first key or behind its last one, and does not here`,
        `的 \`${what}\` 在第一个关键帧之前或最后一个之后也会动，这里不会`
      );
  }

  for (const track of moves.map(at)) {
    const { path: way, proxy } = at(track._binding),
      steps = at(way)._paths.map(at),
      node = steps.flatMap(one => one.path ?? []).join('/'),
      thing = steps.filter(one => one.path === undefined).map(one => one.component ?? one.__type__ ?? one),
      names = NUMBERS[track.__type__] ?? [];
    [track._channels ?? track._channel]
      .flat()
      .map(at)
      .forEach((channel, i) => {
        const curve = at(channel._curve),
          what = [...thing, proxy && at(proxy).__type__, channel.property ?? names[i]].filter(Boolean).join('.');
        if (curve._times.length) readCurve(curve, node, what);
      });
  }
  for (const [node, { red, green, blue, ...part }] of Object.entries(tracks)) {
    if (!red && !green && !blue) continue;
    const tint = tintOf([red, green, blue]);
    if (!tint)
      of(
        node,
        'has a colour whose red, green and blue are not keyed together, and keeps the one it has',
        '的颜色，红、绿、蓝不是在同一帧上设的，所以颜色保持不变'
      );
    tracks[node] = { ...part, ...(tint && { tint }) };
  }
  if (clip._curves?.length)
    tell(
      'it has keys of an older version. Open it in Cocos Creator 3.8 and save it',
      '它是旧版本的格式。用 Cocos Creator 3.8 打开并保存一次'
    );
  if (clip._exoticAnimation) tell('it moves a model, which no clip does here', '它会动模型，这里的剪辑做不到');
  if (clip._embeddedPlayers?.length)
    tell(
      'it starts other clips or particles on its way, which no clip does here',
      '它半路会启动别的剪辑或粒子，这里的剪辑做不到'
    );
  const marks = events
    .filter(one => one.func)
    .map(({ frame, func, params = [] }) => [tidy(frame * rate), func, ...params])
    .sort(([one], [other]) => one - other);
  return {
    ...{ name, rate, frames: tidy(clip._duration * rate) },
    ...(speed !== 1 && { speed }),
    ...MODES[clip.wrapMode],
    ...(clip.enableTrsBlending && { blend: true }),
    tracks,
    ...(marks.length > 0 && { marks }),
    ...(shaded.size > 0 && { shaded }),
    problems
  };
}

/** A clip as a file of `src/data/clips/`. `from` is where it stands in the project of Cocos. */
export function clipText(name, { rate, frames, speed, mode, reverse, blend, tracks, marks }, { from }) {
  const word = wordOf(name),
    given = Object.entries({ rate, frames, speed, mode, reverse, blend, tracks, marks }).filter(
      ([, value]) => value !== undefined
    );
  return `// Made from ${from} of the original.
// A key is \`[frame, value]\`, and how it goes on from there unless that is straight.
import type { ClipData } from '../../kit/clip.ts';

export const ${KEYWORDS.includes(word) ? `${word}_` : word} = ${valueText(Object.fromEntries(given))} satisfies ClipData;
`;
}
