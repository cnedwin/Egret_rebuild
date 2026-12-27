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

const plain = text => String(text).replace(/\s+/g, ' ').trim();

/**
 * `what` is the words of a text, or `{ text, has, picture, name, class, near, nth }`. `has` is a piece of the words.
 * `name` is what a skin or the code calls an object. `near` takes the match closest to another thing, such as the button
 * in the row of an article. Otherwise the match that is drawn last counts, which lies on top.
 */
export function findOnStage(told, what) {
  const asked = typeof what === 'string' ? { text: what } : what,
    name = asked.name ?? asked.id;
  const found = drawn(told).filter(node => {
    if (asked.text !== undefined && plain(node.text ?? node.label ?? '') !== plain(asked.text)) return false;
    if (asked.has !== undefined && !plain(node.text ?? node.label ?? '').includes(plain(asked.has))) return false;
    for (const key of ['picture', 'class']) if (asked[key] !== undefined && node[key] !== asked[key]) return false;
    if (name !== undefined && node.id !== name && node.name !== name) return false;
    const [x, y] = middleOf(node),
      [width, height] = told.stage,
      [left, top, right, bottom] = overlap(boxOf(node), node.within);
    return x >= 0 && y >= 0 && x <= width && y <= height && left <= right && top <= bottom;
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

/** A place on the stage as a place in the page. */
export const inPage = (told, [x, y]) => [
  told.view[0] + (x * told.view[2]) / told.stage[0],
  told.view[1] + (y * told.view[3]) / told.stage[1]
];
