// SPDX-License-Identifier: Apache-2.0
/**
 * Finds things on a described stage by what a player sees: words or a picture. The same steps then play the original and
 * the game written anew, which share no classes.
 */

/** What two boxes on the stage share, each as left, top, right, bottom. */
export const overlap = (one, other) => [
  Math.max(one[0], other[0]),
  Math.max(one[1], other[1]),
  Math.min(one[2], other[2]),
  Math.min(one[3], other[3])
];

/** What was worked out of a described stage. A name for one thing asks for it again and again. */
const known = new WeakMap();

/**
 * Every object of a described stage in the order it is drawn, with the alpha that its parents leave it and the part of
 * the stage that the windows around it leave it, as those of a list do. `path` says what it is by what holds it, and is
 * the same in every row of a list. Words in a text that a player can press stand on their own as well.
 */
export function drawn(told) {
  if (known.has(told)) return known.get(told);
  const all = [];
  known.set(told, all);
  (function walk(node, alpha, window, holder, nth) {
    const own = alpha * (node.alpha ?? 1);
    if (own <= 0.02) return;
    const within = node.clip
        ? overlap(window, [node.clip[0], node.clip[1], node.clip[0] + node.clip[2], node.clip[1] + node.clip[3]])
        : window,
      path = `${holder}/${node.id ?? node.class}`,
      alone = {
        ...node,
        children: undefined,
        links: undefined,
        shown: own,
        within,
        path: node.id ? path : `${path} ${nth}`
      },
      count = {};
    all.push(
      alone,
      ...(node.links ?? []).map(link => ({
        ...alone,
        ink: undefined,
        scale: undefined,
        turned: undefined,
        leans: undefined,
        ...link
      }))
    );
    node.children?.forEach(child => {
      count[child.class] = (count[child.class] ?? 0) + 1;
      walk(child, own, within, path, count[child.class]);
    });
  })(told.tree, 1, [0, 0, ...told.stage], '', 1);
  return all;
}

/** The box around an object on the stage: left, top, right, bottom. */
export function boxOf({ at: [x, y, width, height], scale = [1, 1], turned = 0, leans = turned }) {
  const across = (turned * Math.PI) / 180,
    down = (leans * Math.PI) / 180,
    w = [Math.cos(across) * width * scale[0], Math.sin(across) * width * scale[0]],
    h = [-Math.sin(down) * height * scale[1], Math.cos(down) * height * scale[1]],
    xs = [x, x + w[0], x + h[0], x + w[0] + h[0]],
    ys = [y, y + w[1], y + h[1], y + w[1] + h[1]];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The middle of an object on the stage. */
export function middleOf({ at: [x, y, width, height], scale = [1, 1], turned = 0, leans = turned }) {
  const across = (turned * Math.PI) / 180,
    down = (leans * Math.PI) / 180,
    halfWidth = (width * scale[0]) / 2,
    halfHeight = (height * scale[1]) / 2;
  return [
    x + Math.cos(across) * halfWidth - Math.sin(down) * halfHeight,
    y + Math.sin(across) * halfWidth + Math.cos(down) * halfHeight
  ];
}

const plain = text => String(text).replace(/\s+/g, ' ').trim(),
  wordsOf = node => plain(node.text ?? node.label ?? '');

/** Whether a finger could reach the middle of it, or at least some of it is in its window. */
function isOnScreen(told, node) {
  const [x, y] = middleOf(node),
    [width, height] = told.stage,
    [left, top, right, bottom] = overlap(boxOf(node), node.within);
  return x >= 0 && y >= 0 && x <= width && y <= height && left <= right && top <= bottom;
}

/**
 * `what` is the words of a text, or `{ text, has, picture, name, class, near, nth }`. `has` is a piece of the words.
 * `picture` is its slot, or what the original called it. `name` is what a skin or the code calls an object. `near` takes
 * the match closest to another thing, such as the button in the row of an article. Otherwise the match that is drawn last
 * counts, which lies on top.
 */
export function findOnStage(told, what) {
  const asked = typeof what === 'string' ? { text: what } : what,
    name = asked.name ?? asked.id;
  const found = drawn(told).filter(node => {
    if (asked.text !== undefined && wordsOf(node) !== plain(asked.text)) return false;
    if (asked.has !== undefined && !wordsOf(node).includes(plain(asked.has))) return false;
    if (asked.picture !== undefined && ![node.picture, node.called].includes(asked.picture)) return false;
    if (asked.class !== undefined && node.class !== asked.class) return false;
    if (name !== undefined && node.id !== name && node.name !== name) return false;
    return isOnScreen(told, node);
  });
  if (!found.length) return null;
  if (asked.near !== undefined) {
    const other = findOnStage(told, asked.near);
    if (!other) return null;
    const [x, y] = middleOf(other),
      far = node => Math.hypot(middleOf(node)[0] - x, middleOf(node)[1] - y);
    return found.reduce((best, node) => (far(node) < far(best) ? node : best));
  }
  return found.at(asked.nth ?? -1) ?? null;
}

/** Whether a player sees words in it, a picture, or something else. */
const kindOf = node => (wordsOf(node) ? 'text' : node.picture !== undefined ? 'picture' : 'other'),
  /** The words or the picture that a player sees in it. */
  lookOf = node => (kindOf(node) === 'text' ? wordsOf(node) : (node.picture ?? node.class));

/** How far apart two objects stand. Words of another length may still begin, end or have their middle at one place. */
function gapOf(one, other) {
  const [a, b] = [one, other].map(node => {
    const [left, top, right, bottom] = boxOf(node);
    return { across: [left, (left + right) / 2, right], down: [top, (top + bottom) / 2, bottom] };
  });
  return Math.max(...['across', 'down'].map(way => Math.min(...a[way].map((place, n) => Math.abs(place - b[way][n])))));
}
/** Two objects of one size stand at the same place when they are no further apart than this. */
function reachOf(node) {
  const [left, top, right, bottom] = boxOf(node);
  return Math.max(6, Math.min(24, 0.4 * Math.min(right - left, bottom - top)));
}
function lengthOf(node) {
  const [left, top, right, bottom] = boxOf(node);
  return Math.max(right - left, bottom - top);
}
const seenOn = told => drawn(told).filter(node => kindOf(node) !== 'other' && isOnScreen(told, node));

/**
 * What stands now where `node` stood on the stage `earlier`, before a change gave it other words or another picture.
 * Both have to show the same screen otherwise. What an earlier version showed there as well is something else.
 */
export function standIn(told, { told: earlier, node }) {
  if (kindOf(node) === 'other') return null;
  const [before, now] = [earlier, told].map(seenOn),
    isAt = (one, place) => gapOf(one, place) <= reachOf(place),
    kept = before.filter(one => now.some(other => kindOf(other) === kindOf(one) && isAt(other, one)));
  if (kept.length < 0.6 * before.length) return null;
  const stays = other => now.some(one => lookOf(one) === lookOf(other) && isAt(one, other)),
    // What stood elsewhere and is gone from there has moved here. It is no new name.
    isNew = one => !before.some(other => lookOf(other) === lookOf(one) && (isAt(other, one) || !stays(other))),
    there = now.filter(one => kindOf(one) === kindOf(node) && isAt(one, node)),
    // Where the same thing is still there, the steps asked for it by something else, such as what stands beside it.
    those = there.some(one => lookOf(one) === lookOf(node))
      ? there.filter(one => lookOf(one) === lookOf(node))
      : there.filter(isNew),
    // It may have moved a little as well. Then the same thing still holds it.
    moved = one => kindOf(one) === kindOf(node) && one.path === node.path && gapOf(one, node) <= lengthOf(node);
  return (those.length ? those : now.filter(one => moved(one) && isNew(one))).reduce(
    (best, one) => (best && gapOf(best, node) < gapOf(one, node) ? best : one),
    null
  );
}

/** Notes in `known` what words and pictures a stage shows, and where. */
export function noteSeen(known, told) {
  for (const node of seenOn(told)) {
    const look = lookOf(node),
      places = known.get(look) ?? known.set(look, []).get(look);
    if (!places.some(one => gapOf(one, node) <= 1))
      places.push({ at: node.at, scale: node.scale, turned: node.turned, leans: node.leans });
  }
}
/** Whether two objects show the same words or picture. */
export const isAlike = (one, other) => lookOf(one) === lookOf(other);
/** Whether the same words or picture were there before: at the place of `node`, or anywhere if that has moved from `next`. */
export function wasSeen(known, node, next) {
  const places = known.get(lookOf(node)) ?? [];
  return places.some(one => gapOf(one, node) <= reachOf(node) || gapOf(node, next) > reachOf(next));
}

/**
 * How steps have to ask for a thing from now on: `what`, with the words or the picture that stand there now, and `names`,
 * those that changed, each as it was and as it is. `before` and `now` are the stage and the object on it, in the earlier
 * version and in this one.
 */
export function askedAnew(what, before, now) {
  const asked = typeof what === 'string' ? { text: what } : { ...what },
    names = [];
  if (asked.near !== undefined && !findOnStage(now.told, asked.near)) {
    const node = findOnStage(before.told, asked.near),
      other = node && standIn(now.told, { told: before.told, node });
    if (other) {
      const beside = askedAnew(asked.near, { ...before, node }, { ...now, node: other });
      asked.near = beside.what;
      names.push(...beside.names);
    }
  }
  const [was, is] = [before.node, now.node].map(lookOf);
  if (was !== is) names.push([was, is]);
  if (asked.text !== undefined) asked.text = is;
  if (asked.picture !== undefined) asked.picture = now.node.picture;
  if (asked.has !== undefined && !is.includes(plain(asked.has))) {
    // The rest of the words, such as a number, may change from time to time.
    const from = was.indexOf(plain(asked.has)),
      [ahead, rest] = [was.slice(0, from), was.slice(from + plain(asked.has).length)],
      fits = is.length > ahead.length + rest.length && is.startsWith(ahead) && is.endsWith(rest);
    asked.has = fits ? is.slice(ahead.length, is.length - rest.length) : is;
  }
  for (const key of ['name', 'id'])
    if (asked[key] !== undefined && ![now.node.id, now.node.name].includes(asked[key])) {
      delete asked[key];
      Object.assign(asked, now.node.id ? { name: now.node.id } : { [kindOf(now.node)]: is });
    }
  return { what: Object.keys(asked).join() === 'text' ? asked.text : asked, names };
}

/** A place on the stage as a place in the page. */
export const inPage = (told, [x, y]) => [
  told.view[0] + (x * told.view[2]) / told.stage[0],
  told.view[1] + (y * told.view[3]) / told.stage[1]
];
