// SPDX-License-Identifier: Apache-2.0
/**
 * Judges a screen of a game written anew against the same screen of its original, as a player sees them. The two share no
 * code: edges may be drawn another way, and what moves by itself is in another place each time. `same` holds nothing that
 * a player could point at, `close` names what takes a second look, and `different` what anyone sees.
 *
 * Sizes are in units of a stage 720 wide. On a phone 70 mm wide one unit is a tenth of a millimetre, and one minute of arc
 * for an eye 30 cm away: the finest that sharp sight tells apart.
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { boxOf, drawn, overlap } from './find.mjs';

/** Colour values of 255 that a dot may be off, after it has looked for its like one unit around it. */
const VISIBLE = 24;
/** Pictures are looked at in squares of so many units. As many dots as one row of a square holds make it differ. */
const CELL = 8;
/** What stands so many units away from its place still takes two looks. */
const NEAR = 3;
/**
 * What differs on fewer square units than a dot of 1.6 mm has, and on less than so much of all, is `close`: a red dot at a
 * button is larger. Less than half a millimetre by half a millimetre is nothing.
 */
const SMALL = { units: 200, share: 0.002, speck: 25 };
/**
 * Shades of large places, as distances in Oklab. CSS Color 4 takes 0.02 for what one can only just tell apart. On a single
 * block of 32 by 32 units that is nothing, and even a plain one takes a second look.
 */
const SHADE = { seen: 0.02, plain: 0.05 };
/** Two runs of a game that differ on so much of the screen show something else altogether. */
const APART = 0.3;
/** One picture has this much another colour, as a whole and in Oklab, when it is painted wrong and not only lit. */
const UNLIKE = 0.15;
/** A dot that changes by more than this between two pictures of one side moves by itself. */
const MOVES = 10;
/**
 * How much moves is counted in square units that go from black to white. Less than `faint` is nothing, nor is less than
 * `edge` around something that moves on both sides, since three pictures do not catch the ends of a swing. As much as
 * `plain`, a square of 32 units, nobody misses. What moves on a smaller share of the screen than `spark` may be one of
 * many, such as a spark or a leaf.
 */
const GLOW = { faint: SMALL.speck, edge: 100, plain: 1000, spark: 0.02 };

const readPicture = file => PNG.sync.read(fs.readFileSync(file));
/**
 * What some pictures of a side show at every dot: the lowest and the highest value of each colour. `soft` gives the same
 * with every dot spread over those around it.
 */
function rangeOf([{ width, height, data }, ...others]) {
  let low = data,
    high = data,
    soft;
  if (others.length) {
    [low, high] = [new Uint8Array(data), new Uint8Array(data)];
    for (const other of others)
      for (let i = 0; i < low.length; i++) {
        const value = other.data[i];
        if (value < low[i]) low[i] = value;
        else if (value > high[i]) high[i] = value;
      }
  }
  return {
    low,
    high,
    soft(reach) {
      if (!soft) {
        const softer = spread(width, height, low, reach);
        soft = { low: softer, high: low === high ? softer : spread(width, height, high, reach) };
      }
      return soft;
    }
  };
}
function spread(width, height, data, reach) {
  const across = new Float32Array(width * height * 4),
    all = new Float32Array(width * height * 4);
  const pass = (from, to, length, lines, step, line) => {
    for (let n = 0; n < lines; n++)
      for (let c = 0; c < 3; c++) {
        const start = n * line + c;
        let sum = 0,
          count = 0;
        for (let i = -reach; i < length; i++) {
          if (i + reach < length) (sum += from[start + (i + reach) * step]), count++;
          if (i - reach - 1 >= 0) (sum -= from[start + (i - reach - 1) * step]), count--;
          if (i >= 0) to[start + i * step] = sum / count;
        }
      }
  };
  pass(data, across, width, height, 4, width * 4);
  pass(across, all, height, width, width * 4, 4);
  return all;
}

/** Two pictures of one size, looked at in squares. */
function createLens({ width, height }) {
  const unit = Math.min(width, height) / 720,
    cell = Math.max(4, Math.round(CELL * unit)),
    reach = Math.max(1, Math.round(unit)),
    across = Math.ceil(width / cell),
    down = Math.ceil(height / cell),
    enough = cell;
  /** How far what one side shows at a dot stays away from everything that the other shows around a place. */
  const outside = (from, i, to, x, y) => {
    let r = 255,
      g = 255,
      b = 255,
      R = 0,
      G = 0,
      B = 0;
    for (let row = Math.max(0, y - reach); row <= y + reach && row < height; row++)
      for (let column = Math.max(0, x - reach); column <= x + reach && column < width; column++) {
        const j = (row * width + column) * 4;
        if (to.low[j] < r) r = to.low[j];
        if (to.high[j] > R) R = to.high[j];
        if (to.low[j + 1] < g) g = to.low[j + 1];
        if (to.high[j + 1] > G) G = to.high[j + 1];
        if (to.low[j + 2] < b) b = to.low[j + 2];
        if (to.high[j + 2] > B) B = to.high[j + 2];
      }
    return Math.max(
      r - from.high[i],
      from.low[i] - R,
      g - from.high[i + 1],
      from.low[i + 1] - G,
      b - from.high[i + 2],
      from.low[i + 2] - B
    );
  };
  /** How far two sides stay apart at a dot of the one and a dot of the other, by the colour that is furthest off. */
  const gapAt = (one, i, other, j) => {
    let far = 0;
    for (let c = 0; c < 3; c++)
      far = Math.max(far, one.low[i + c] - other.high[j + c], other.low[j + c] - one.high[i + c]);
    return far;
  };
  /** Whether two sides are never alike at a dot, or at the one `dx` and `dy` further on in the other. */
  const differs = (one, other, x, y, dx = 0, dy = 0) => {
    const toX = x + dx,
      toY = y + dy;
    if (toX < 0 || toY < 0 || toX >= width || toY >= height) return true;
    const i = (y * width + x) * 4,
      j = (toY * width + toX) * 4;
    if (gapAt(one, i, other, j) <= VISIBLE) return false;
    if (outside(one, i, other, toX, toY) <= VISIBLE && outside(other, j, one, x, y) <= VISIBLE) return false;
    // A fine line that lies between two rows of dots is spread over both, and as bright as before with its neighbours.
    const before = one.soft(reach),
      after = other.soft(reach);
    return outside(before, i, after, toX, toY) > VISIBLE / 2 || outside(after, j, before, x, y) > VISIBLE / 2;
  };
  /** Calls `visit` with every dot of a square. */
  const eachDot = (at, visit) => {
    const left = (at % across) * cell,
      top = Math.floor(at / across) * cell;
    for (let y = top; y < Math.min(height, top + cell); y++)
      for (let x = left; x < Math.min(width, left + cell); x++) visit(x, y);
  };
  return { width, height, unit, cell, reach, across, down, enough, gapAt, differs, eachDot };
}

/**
 * How many dots of each square differ, and which ones. `only` names the squares to look at. The outermost dots of a
 * screen are left out: a stage may end within them, and what fills it covers them in part or not at all.
 */
function compareDots(lens, one, other, only) {
  const { width, height, cell, across, down, differs } = lens,
    counts = new Uint16Array(across * down),
    dots = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const at = Math.floor(y / cell) * across + Math.floor(x / cell);
      if ((only && !only[at]) || !differs(one, other, x, y)) continue;
      dots[y * width + x] = 1;
      counts[at]++;
    }
  return { counts, dots };
}

/** The squares that change by themselves from one picture of a side to some others, with how many dots do. */
function changingCells({ width, height, cell, across, down }, first, later) {
  const counts = new Uint16Array(across * down),
    seen = new Uint8Array(width * height);
  for (const { data } of later)
    for (let i = 0, p = 0; p < seen.length; p++, i += 4) {
      if (seen[p]) continue;
      if (
        Math.abs(first.data[i] - data[i]) <= MOVES &&
        Math.abs(first.data[i + 1] - data[i + 1]) <= MOVES &&
        Math.abs(first.data[i + 2] - data[i + 2]) <= MOVES
      )
        continue;
      seen[p] = 1;
      counts[Math.floor(Math.floor(p / width) / cell) * across + Math.floor((p % width) / cell)]++;
    }
  return counts.map(count => (count >= 3 ? count : 0));
}

/** Squares and those around them. */
function widened({ across, down }, cells) {
  const all = new Uint8Array(cells.length);
  for (let at = 0; at < cells.length; at++) {
    if (!cells[at]) continue;
    const column = at % across,
      row = (at - column) / across;
    for (let y = Math.max(0, row - 1); y <= Math.min(down - 1, row + 1); y++)
      for (let x = Math.max(0, column - 1); x <= Math.min(across - 1, column + 1); x++) all[y * across + x] = 1;
  }
  return all;
}

/** Squares that lie together, also with one between them, as lists. */
function groupsOf(across, holds, length) {
  const taken = new Uint8Array(length),
    groups = [];
  for (let start = 0; start < length; start++) {
    if (taken[start] || !holds(start)) continue;
    const group = [start];
    taken[start] = 1;
    for (let next = 0; next < group.length; next++) {
      const at = group[next],
        column = at % across;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const to = at + dy * across + dx;
          if (to < 0 || to >= length || column + dx < 0 || column + dx >= across || taken[to] || !holds(to)) continue;
          taken[to] = 1;
          group.push(to);
        }
    }
    groups.push(group);
  }
  return groups;
}

const LIGHT = Float64Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));

/** A mean of light as a colour in Oklab, where equal distances look equally far apart. */
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}
const shadeGap = (one, other) => Math.hypot(...oklab(one).map((value, i) => value - oklab(other)[i]));
const hex = light =>
  '#' +
  light
    .map(value =>
      Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055))
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

/** The mean light of some squares of a picture. */
function lightOf({ width, eachDot }, { data }, cells) {
  const sum = [0, 0, 0];
  let count = 0;
  for (const at of cells)
    eachDot(at, (x, y) => {
      const i = (y * width + x) * 4;
      sum[0] += LIGHT[data[i]];
      sum[1] += LIGHT[data[i + 1]];
      sum[2] += LIGHT[data[i + 2]];
      count++;
    });
  return sum.map(value => value / Math.max(1, count));
}

/**
 * How much lighter, darker or more colourful some squares are as a whole: the middle one of all differences, which edges
 * that stand a little aside do not move. Gives the mean colour of the old ones and that colour changed as much.
 */
function shadesOf({ width, eachDot }, one, other, cells) {
  const counts = [0, 1, 2].map(() => new Uint32Array(511)),
    sums = [0, 0, 0];
  let count = 0;
  for (const at of cells)
    eachDot(at, (x, y) => {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        counts[c][other.data[i + c] - one.data[i + c] + 255]++;
        sums[c] += one.data[i + c];
      }
      count++;
    });
  const off = counts.map(list => {
    let at = 0;
    for (let passed = list[0]; passed * 2 < count; passed += list[at]) at++;
    return at - 255;
  });
  const before = sums.map(sum => sum / count);
  return [before, before.map((value, c) => Math.max(0, Math.min(255, value + off[c])))].map(colour =>
    colour.map(value => LIGHT[Math.round(value)])
  );
}

/** Blocks of four by four squares, by what `take` keeps of each. */
function blocksOf({ across, down }, take) {
  const blocks = [];
  for (let row = 0; row < down; row += 4)
    for (let column = 0; column < across; column += 4) {
      const cells = [];
      for (let y = row; y < Math.min(down, row + 4); y++)
        for (let x = column; x < Math.min(across, column + 4); x++)
          if (take(y * across + x)) cells.push(y * across + x);
      blocks.push(cells);
    }
  return blocks;
}

/** Every way to go up to `NEAR` units, the shortest first. */
function waysNear(unit) {
  const far = Math.max(1, Math.round(NEAR * unit)),
    ways = [];
  for (let dy = -far; dy <= far; dy++)
    for (let dx = -far; dx <= far; dx++) if ((dx || dy) && Math.hypot(dx, dy) <= far + 0.5) ways.push([dx, dy]);
  return ways.sort((one, other) => Math.hypot(...one) - Math.hypot(...other));
}

/** How far the parts of a region went, if each stands no more than `NEAR` units from its place. */
function movedBy(lens, one, other, cells, dots) {
  const { width, height, cell, reach, across, unit, gapAt, differs } = lens,
    ways = waysNear(unit),
    found = [];
  // Of a large region some squares tell enough.
  const step = Math.max(1, Math.floor(cells.length / 400));
  let lost = 0;
  for (let n = 0; n < cells.length; n += step) {
    const left = (cells[n] % across) * cell - cell / 2,
      top = Math.floor(cells[n] / across) * cell - cell / 2,
      marked = [];
    for (let y = Math.max(0, Math.ceil(top)); y < Math.min(height, top + 2 * cell); y++)
      for (let x = Math.max(0, Math.ceil(left)); x < Math.min(width, left + 2 * cell); x++)
        if (dots[y * width + x]) marked.push([x, y]);
    const way = ways.find(([dx, dy]) => {
      let bad = 0;
      // Both ways: what only one picture shows went nowhere.
      return marked.every(
        ([x, y]) =>
          (!differs(one, other, x, y, dx, dy) && !differs(other, one, x, y, -dx, -dy)) || ++bad <= marked.length * 0.1
      );
    });
    if (!way) {
      lost++;
      continue;
    }
    // Dots look for their like around them, so that way may be a little short.
    const offBy = ([dx, dy]) =>
      marked.reduce(
        (sum, [x, y]) =>
          x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height
            ? sum
            : sum + gapAt(one, (y * width + x) * 4, other, ((y + dy) * width + x + dx) * 4),
        0
      );
    const [best] = ways
      .filter(([dx, dy]) => Math.abs(dx - way[0]) <= reach && Math.abs(dy - way[1]) <= reach)
      .map(one => [offBy(one), one])
      .sort(([some], [others]) => some - others);
    found.push(best[1]);
  }
  if (lost > (found.length + lost) * 0.1) return undefined;
  const middle = values => values.sort((a, b) => a - b)[values.length >> 1] / unit;
  return [middle(found.map(way => way[0])), middle(found.map(way => way[1]))].map(value => Math.round(value * 10) / 10);
}

/** The box around what an object draws, as far as the windows around it let it be seen. */
const inkBox = node =>
  overlap(
    node.ink ? [node.ink[0], node.ink[1], node.ink[0] + node.ink[2], node.ink[1] + node.ink[3]] : boxOf(node),
    node.within
  );
const area = ([left, top, right, bottom]) => Math.max(0, right - left) * Math.max(0, bottom - top);
const shared = (one, other) => area(overlap(one, other));
/** A box without its edges, where what lies around it shows through. */
const middleOf = ([left, top, right, bottom]) => [
  ...[left + (right - left) / 6, top + (bottom - top) / 6],
  ...[right - (right - left) / 6, bottom - (bottom - top) / 6]
];

/** Says what an object is in a few words. */
export function nameOf(node) {
  const parts = [node.id ? `#${node.id}` : node.class];
  if (node.text !== undefined)
    parts.push(JSON.stringify(node.text.length > 24 ? node.text.slice(0, 24) + '…' : node.text));
  else if (node.picture) parts.push(node.picture);
  else if (node.bones) parts.push(['bones', node.bones.skeleton, node.bones.clip].filter(Boolean).join(' '));
  else if (node.rect) parts.push(`rect ${node.rect.color}`);
  return parts.join(' ');
}

const paints = node =>
  node.text !== undefined ||
  node.picture ||
  node.rect ||
  node.drawn ||
  node.bones ||
  node.frames ||
  node.bitmapFont ||
  node.particles ||
  node.slot;

/** What stands in a place of the stage: the objects that fill much of it or lie mostly in it, the one on top first. */
function standsIn(told, place) {
  if (!told) return [];
  return drawn(told)
    .filter(paints)
    .map(node => ({ node, box: inkBox(node) }))
    .filter(
      ({ box }) => area(box) > 0 && (shared(box, place) > 0.5 * area(box) || shared(box, place) > 0.35 * area(place))
    )
    .reverse()
    .slice(0, 4)
    .map(({ node }) => nameOf(node));
}

/** The pictures that a stage shows, by the names of the original, each with its box and with what holds it. */
const picturesOn = told =>
  drawn(told)
    .filter(node => node.picture !== undefined && node.text === undefined)
    .map(node => ({ kind: node.path.replace(/ \d+$/, ''), picture: node.called ?? node.picture, box: inkBox(node) }))
    .filter(({ box }) => area(box) > 0);

/** Whether two spans meet at an end or in the middle, by how far apart their ends are. */
const meets = (first, last) => Math.min(Math.abs(first), Math.abs(last), Math.abs(first + last)) <= 2;
/** Whether two boxes stand in one place: by an edge or by their middle, as one may be larger. */
const isAtOnePlace = (one, other) =>
  meets(one[0] - other[0], one[2] - other[2]) && meets(one[1] - other[1], one[3] - other[3]);
const sizeOf = ([left, top, right, bottom]) => Math.max(right - left, bottom - top);
/** Whether two things of one kind are about as large. One cake may be cut out a little closer than another. */
const isAsLarge = (one, other) => timesOf(sizeOf(one), sizeOf(other)) <= 1.3;
/** Whether one of two things lies on the other, as a cake does on its tile. The board below all of them is too large. */
const isPiled = (one, other) => isAtOnePlace(one.box, other.box) && timesOf(sizeOf(one.box), sizeOf(other.box)) <= 2;
/**
 * The piles of a list: what lies in one place, the thing on top last. A thing by itself is a pile of one. A frame may be too
 * large for the cake below it, and belongs to it by the ice or the tile between them.
 */
function pilesOf(list) {
  let piles = [];
  for (const one of list) {
    const its = piles.filter(pile => pile.some(other => isPiled(other, one)));
    if (its.length === 1 && its[0] === piles.at(-1)) its[0].push(one);
    else piles = [...piles.filter(pile => !its.includes(pile)), [...its.flat(), one]];
  }
  return piles;
}

/**
 * What chance deals: for each kind of thing the places in which one run of the original shows other pictures than the other
 * run, `had` with the pile of each, and in `rest` the piles of all places in which both show the same. `names` are the
 * pictures that were dealt. What both runs have in a place has not been, such as the tile below a cake or a button beside
 * the board. `piles` are all of that kind in each run, `isNew` tells of a picture that neither run shows anywhere, and
 * `isOnce` of one that only one of them does.
 */
function dealtBy(old, again) {
  const both = [old, again].map(picturesOn),
    known = both.map(list => new Set(list.map(one => one.picture))),
    [before, twin] = both.map(list => Map.groupBy(list, one => one.kind)),
    dealt = new Map();
  for (const [kind, some] of before) {
    const piles = [some, twin.get(kind) ?? []].map(pilesOf),
      pairs = piles[0]
        .map(pile => [pile, piles[1].find(other => other.some(one => isPiled(one, pile.at(-1))))])
        .filter(([, other]) => other),
      names = new Set(
        pairs
          .map(([one, other]) => [lacksOf(one, other), lacksOf(other, one)])
          .filter(lacks => lacks.every(list => list.length))
          .flat(2)
          .map(one => one.picture)
      ),
      [places, rest] = [false, true].map(isSame =>
        pairs.filter(([one, other]) => (keyOf(one, names) === keyOf(other, names)) === isSame)
      );
    if (names.size)
      dealt.set(kind, {
        places: places.map(had => ({
          box: dealtIn(
            had.find(pile => keyOf(pile, names)),
            names
          ).box,
          had
        })),
        rest: rest.map(([one]) => one),
        ...{ names, piles, isNew: picture => !known.some(one => one.has(picture)) },
        isOnce: picture => known.some(one => one.has(picture)) && !known.every(one => one.has(picture))
      });
  }
  return dealt;
}
/** The things of a pile whose pictures another pile does not show. */
const lacksOf = (pile, other) => pile.filter(({ picture }) => !other.some(one => one.picture === picture));
/** The things of a pile, from below. A thing and the part that draws it may both tell of one picture. */
const layersOf = pile => pile.filter(({ picture }, i) => picture !== pile[i - 1]?.picture);
/** What a pile shows of some pictures. */
const keyOf = (pile, names) =>
  layersOf(pile.filter(one => names.has(one.picture)))
    .map(one => one.picture)
    .join('\n');
/** What was dealt to a pile, or the thing on top. A frame around a cake may be much larger, and nobody dealt it. */
const dealtIn = (pile, names) => pile.findLast(one => names.has(one.picture)) ?? pile.at(-1);

/**
 * Where the new game shows another picture than the first run does, and that may be chance. It is wherever both runs differ,
 * also below a dark veil that leaves next to no difference to see. Of the cakes on a board two runs have some in common as
 * well, the more so the fewer kinds of cake there are. So there it holds for things of the kind that chance deals, and about
 * as large, in as many places as chance explains: of three hearts it may have broken only the last one, and says nothing
 * about the others. It moves pictures about, and takes none away from all places.
 *
 * In a pile it holds only for what went and what came. The tile below a cake is held to what it was, whatever lies on it.
 *
 * A right game with other luck passes what `most` allows less than once in two thousand boards. Where all places show what
 * the first run shows there, and chance would do that less than once in a thousand boards, the new game had the same luck,
 * and chance explains nothing.
 */
function luckyPictures(dealt, next) {
  const now = picturesOn(next);
  return [...dealt.values()].flatMap(({ places, rest, names, isNew, isOnce }) => {
    const isDealt = one => names.has(one.picture),
      boxOf = pile => dealtIn(pile, names).box,
      pileAt = box => now.filter(one => isPiled(one, { box })),
      alike = rest.filter(pile => places.some(one => isAsLarge(one.box, boxOf(pile)))),
      // A tile that stays below what is dealt is none of it.
      stays = new Set(
        places
          .flatMap(({ had: [one, other] }) => one.filter(it => !isDealt(it) && !lacksOf([it], other).length))
          .map(one => one.picture)
      ),
      // Two runs do not show all that chance can deal, if either shows what the other one does not.
      others = [...names].some(isOnce) ? now.map(one => one.picture).filter(isNew) : [],
      any = new Set([
        ...names,
        ...alike
          .flat()
          .map(one => one.picture)
          .filter(picture => !stays.has(picture)),
        ...others
      ]),
      /** The piles in which the new game shows other pictures that chance may have put there: what went, and all boxes. */
      changedOf = piles =>
        piles.flatMap(pile => {
          const its = pileAt(boxOf(pile)),
            mayBe = keyOf(pile, names) ? any : names,
            key = keyOf(its, mayBe),
            went = keyOf(pile, names) ? pile.filter(isDealt) : lacksOf(pile, its),
            came = its.some(isDealt) ? its.filter(isDealt) : lacksOf(its, pile).filter(one => mayBe.has(one.picture));
          return key && key !== keyOf(pile, mayBe)
            ? [{ pile, went, boxes: [...went, ...came].map(one => one.box) }]
            : [];
        }),
      moved = changedOf(alike).filter(({ pile, went }) => {
        const box = keyOf(pile, names) ? boxOf(pile) : (went.at(-1) ?? pile.at(-1)).box,
          isLarge = other => isAsLarge(other, box),
          count = places.filter(one => isLarge(one.box)).length;
        return (
          (count >= 3 || (count === 2 && alike.filter(other => isLarge(boxOf(other))).length <= 2)) &&
          (keyOf(pile, names) ||
            went.every(({ picture }) => now.some(one => one.picture === picture && isLarge(one.box))))
        );
      }),
      // How often each pile was dealt, also to the places in which both runs show the same.
      first = places.map(({ had }) => keyOf(had[0], names)),
      other = places.map(({ had }) => keyOf(had[1], names)),
      agreed = alike.map(pile => keyOf(pile, names)).filter(Boolean),
      all = [...first, ...other, ...agreed, ...agreed],
      counts = Map.groupBy(all, key => key),
      shareOf = key => counts.get(key).length / all.length,
      hasSameLuck =
        first.reduce((product, key) => product * shareOf(key), 1) <= 0.001 &&
        places.every(({ box }, i) => keyOf(pileAt(box), names) === first[i]),
      likely = [...first, ...other].reduce((sum, key) => sum + shareOf(key) / 2, 0),
      most = hasSameLuck ? 0 : likely + 3 + 5 * Math.sqrt(likely),
      free = changedOf(places.map(({ had }) => had[0]));
    return [...free, ...(moved.length <= most ? moved : [])].flatMap(one => one.boxes);
  });
}

/**
 * How likely it is that `found` or more of `count` things are odd ones, where `odd` of `all` were so before. The fewer have
 * been seen, the less is known of how many there are.
 */
function oddsOf(found, count, odd, all) {
  let log = 0,
    sum = 0;
  for (let i = 0; i < count; i++) log += Math.log((all - odd + 1 + i) / (all + 2 + i));
  for (let i = 0; i <= count; i++) {
    if (i >= found) sum += Math.exp(log);
    log += Math.log(((count - i) * (odd + 1 + i)) / ((i + 1) * (all - odd + count - i)));
  }
  return sum;
}

/**
 * Where the new game shows what chance never deals to such a place: what looks like nothing that the original has shown,
 * or the right picture where it looks like nothing that the original shows under that name. A right game has some of these
 * too, as nobody has seen all that chance can deal, and as a game may give each balloon a colour of its own. So it is told
 * only of more of them than the original leaves to expect, by how much of what it was dealt itself is like nothing else.
 * Of a pile only the thing on top is seen. `lookOf` gives the look of a thing, whose `side` is 2 in the new game.
 */
function strangePlaces(dealt, next, lookOf) {
  const now = picturesOn(next);
  return [...dealt.values()].flatMap(({ places, rest, names, piles, isNew, isOnce }) => {
    const topOf = (pile, isIt) => pile.findLast(one => isIt(one.picture)) ?? pile.at(-1),
      // Those in which both runs show the same by chance are places of that kind as well.
      agreed = rest.filter(
        pile => keyOf(pile, names) && places.some(one => isAsLarge(one.box, dealtIn(pile, names).box))
      ),
      all = [...places.map(one => one.box), ...agreed.map(pile => dealtIn(pile, names).box)],
      tops = new Map(
        piles.flatMap((some, side) => some.map(pile => [pile, { ...topOf(pile, one => names.has(one)), side }]))
      ),
      seen = [...tops.values()],
      shows = new Set(seen.map(one => one.picture)),
      own = places
        .map(({ had }) => had.map(pile => tops.get(pile)))
        .filter(([one, other]) => one.picture !== other.picture)
        .flat(),
      shown = all.flatMap(box => {
        const pile = now.filter(one => isPiled(one, { box }));
        if (!pile.length) return [];
        const { picture } = topOf(pile, one => names.has(one) || isNew(one));
        return [{ side: 2, box, picture: shows.has(picture) ? picture : undefined }];
      }),
      isNamesake = (one, other) => one.picture === other.picture,
      looks = seen.map(lookOf),
      /**
       * Those of a `list` that look like nothing in the other run for which it `holds`. A run is no judge of itself: it may
       * have picked five kinds of cake out of ten, and then has many of each.
       */
      odd = (list, holds) =>
        list.filter(one => {
          const [light, a, b] = lookOf(one);
          return !seen.some(
            (other, i) =>
              other.side !== one.side &&
              holds(one, other) &&
              Math.hypot(light - looks[i][0], a - looks[i][1], b - looks[i][2]) <= UNLIKE
          );
        }),
      /** Those of a `list` that are like no other thing, if they are more than chance makes of so many. */
      tell = (list, dealt, holds) => {
        const found = odd(list, holds),
          // A mistake such as a wrong colour mostly holds for all of them.
          most = found.length === list.length ? 0.05 : 0.01;
        return found.length >= 3 && oddsOf(found.length, list.length, odd(dealt, holds).length, dealt.length) < most
          ? found
          : [];
      },
      named = shown.filter(one => one.picture),
      strange = tell(shown, own, () => true),
      off = tell(
        named,
        own.filter(one => seen.some(other => other.side !== one.side && isNamesake(one, other))),
        isNamesake
      ),
      // A card may lie below a picture that is fine. So the names are held to what was dealt layer by layer.
      layers = all.map(box => layersOf(now.filter(one => isPiled(one, { box })))),
      unknown = layers
        .reduce((longest, pile) => (pile.length > longest.length ? pile : longest), [])
        .flatMap((_, i) => {
          const list = layers.map(pile => pile[i]).filter(Boolean),
            found = list.filter(one => isNew(one.picture)),
            before = places.flatMap(({ had }) => had.map(pile => layersOf(pile)[i])).filter(Boolean),
            most = found.length === list.length ? 0.05 : 0.01;
          return found.length >= 3 &&
            before.length &&
            oddsOf(found.length, list.length, before.filter(one => isOnce(one.picture)).length, before.length) < most
            ? found
            : [];
        });
    // Dice that nobody throws show one thing all over. Where a game means that, the original does so as well.
    const mostOf = list =>
        [...Map.groupBy(list, one => one.picture).values()].reduce(
          (most, some) => (some.length > most.length ? some : most),
          []
        ),
      isFull = list => list.length * 2 > all.length,
      runs = [0, 1].map(side => [...places.map(one => one.had[side]), ...agreed].map(pile => tops.get(pile))),
      common = mostOf(shown.filter(one => one.picture)),
      before = runs.flat(),
      isStuck =
        isFull(common) &&
        !runs.some(list => isFull(mostOf(list))) &&
        oddsOf(common.length, shown.length, before.filter(one => isNamesake(one, common[0])).length, before.length) <
          0.001;
    return [
      ...(isStuck ? common : []),
      ...(strange.length * 8 >= all.length ? strange : []),
      ...(off.length * 2 > named.length ? off : []),
      ...(unknown.length * 8 >= all.length ? unknown : [])
    ].map(one => one.box);
  });
}

/**
 * Where both runs of the original show a picture in one place, another one each time, and the new game shows none. Chance
 * picks which picture it is, and not whether there is one.
 */
function barePlaces(old, again, next) {
  const [before, twin, now] = [old, again, next].map(told =>
    drawn(told)
      .filter(node => paints(node) && node.text === undefined)
      .map(node => ({ node, box: inkBox(node) }))
  );
  return before
    .filter(
      ({ node, box }) =>
        node.picture !== undefined &&
        area(box) >= SMALL.units &&
        twin.some(
          other =>
            other.node.path === node.path &&
            ![undefined, node.picture].includes(other.node.picture) &&
            isAtOnePlace(other.box, box)
        ) &&
        !now.some(other => shared(other.box, box) > 0.3 * Math.max(area(other.box), area(box)))
    )
    .map(({ box }) => box);
}

const RANK = ['same', 'close', 'different'];
/** The worst of some verdicts. */
export const worstOf = verdicts => RANK[Math.max(0, ...verdicts.map(one => RANK.indexOf(one)))];

/**
 * How much a side changes from moment to moment in some squares: what grows lighter and what darker than the middle one
 * of its pictures, in each colour. It says how much moves, how far and in which colours, wherever chance has put it.
 */
function glowOf({ width, unit, eachDot }, pictures, cells) {
  const glow = [0, 0, 0, 0, 0, 0];
  for (const at of cells)
    eachDot(at, (x, y) => {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        let low = 255,
          high = 0,
          sum = 0;
        for (const { data } of pictures) {
          const value = data[i + c];
          sum += value;
          if (value < low) low = value;
          if (value > high) high = value;
        }
        const middle = pictures.length === 3 ? sum - low - high : low;
        if (high - middle > MOVES) glow[c] += high - middle;
        if (middle - low > MOVES) glow[c + 3] += middle - low;
      }
    });
  return glow.map(value => value / (255 * unit * unit));
}
/** What lies over the original in the picture that marks the differences, and how much of it is hidden by that. */
const MARKS = { differs: [[255, 60, 30], 0.85], moves: [[70, 150, 255], 0.3], like: [[0, 0, 0], 0.75] };
const amount = glow => Math.hypot(...glow);
const sumOf = glows => [0, 1, 2, 3, 4, 5].map(i => glows.reduce((sum, glow) => sum + glow[i], 0));
/** How alike two movements are in their colours, whatever their amounts: 1 is the same. */
const likeness = (one, other) =>
  one.reduce((sum, value, i) => sum + value * other[i], 0) / (amount(one) * amount(other) || 1);
const timesOf = (one, other) => Math.max(one, other) / Math.max(1e-6, Math.min(one, other));
/** How many times as much moves in one of two movements as in the other, if things of one kind make them. */
const moreOf = (one, other) => (likeness(one, other) >= 0.85 ? timesOf(amount(one), amount(other)) : Infinity);

/**
 * Compares two screens. Each side gives `picture`, a file, `later`, files of two pictures some frames later, and `told`,
 * its described stage. `moments` are these and some more, each with its frame counted from the first, and `ahead` tells by
 * how many frames the clock of the page on the other side was ahead then. `again` is the original once more, with other
 * random numbers: where it is not like itself, the new game need not be like it either. `fickle` are the paths that
 * `ficklePaths` found, and `out` names a picture that marks the differences on the original.
 *
 * What a side shows at a place is everything that it shows there in its three pictures. So a thing that moves by itself
 * is held to how it looks and to how much it moves, and not to where it stands. `seen` tells what the pictures say of a
 * box on the stage: `same`, `nearly` where too few dots differ for a square, `moves` where something moves by itself, or
 * `differs`.
 */
export function compareScreens(old, next, { again, fickle, out, isChange } = {}) {
  const read = new Map(),
    pictureOf = file => read.get(file) ?? read.set(file, readPicture(file)).get(file),
    filesOf = side => (side ? [side.picture, ...(side.later ?? [])] : []),
    [olds, news, others] = [old, next, again].map(side => filesOf(side).map(pictureOf)),
    besideOf = side =>
      (side?.moments ?? [])
        .map(([, file]) => file)
        .filter(file => !filesOf(side).includes(file))
        .map(pictureOf),
    [one] = olds,
    [other] = news,
    { width, height } = one;
  if (other.width !== width || other.height !== height)
    return {
      status: 'different',
      sizes: [width, height, other.width, other.height],
      regions: [],
      seen: () => 'differs'
    };
  const lens = createLens(one),
    { across, down, cell, unit, enough, gapAt, eachDot } = lens,
    all = across * down,
    changing = ([first, ...later]) => (first ? changingCells(lens, first, later) : new Uint16Array(all)),
    [oldMoves, newMoves, otherMoves] = [olds, news, others].map(changing),
    range = rangeOf([...news, ...besideOf(next)]),
    density = old.density ?? 1;
  let chance = others.length
    ? compareDots(lens, rangeOf(olds), rangeOf(others)).counts.map(count => (count >= enough ? 1 : 0))
    : new Uint8Array(all);
  const dealt = again?.told && old.told ? dealtBy(old.told, again.told) : new Map();
  const stageOf = told =>
      told
        ? { x: told.stage[0] / told.view[2], y: told.stage[1] / told.view[3], left: told.view[0], top: told.view[1] }
        : { x: 1, y: 1, left: 0, top: 0 },
    scale = stageOf(old.told),
    squareOf = (place, side, most) =>
      Math.max(
        0,
        Math.min(most - 1, Math.floor(((place / scale[side] + scale[side === 'x' ? 'left' : 'top']) * density) / cell))
      ),
    /** The squares of a box on the stage. */
    squaresOf = ([left, top, right, bottom]) => {
      const squares = [];
      for (let row = squareOf(top, 'y', down); row <= squareOf(bottom, 'y', down); row++)
        for (let column = squareOf(left, 'x', across); column <= squareOf(right, 'x', across); column++)
          squares.push(row * across + column);
      return squares;
    };
  // Two runs that show something else altogether have gone apart. They say nothing about chance. A board that chance fills
  // may be as large, and is the same board.
  const isBoard = new Uint8Array(all);
  for (const { box } of [...dealt.values()].flatMap(one => one.places)) {
    const squares = squaresOf(box);
    if (squares.length < APART * all) for (const at of squares) isBoard[at] = 1;
  }
  const apart = chance.reduce((sum, value, at) => sum + (isBoard[at] ? 0 : value), 0) > APART * all;
  if (apart) {
    others.length = 0;
    chance = new Uint8Array(all);
  }
  // Where chance picks the words, `compareWords` says what is the matter with them.
  if (again?.told && !apart) {
    const { places, answers } = luckyPlaces(old.told, next.told, again.told, fickle),
      picked = next.told ? luckyPictures(dealt, next.told) : [];
    for (const box of [...places, ...answers.keys()].map(one => one.box).concat(picked))
      for (const at of squaresOf(box)) chance[at] = 1;
  }
  const loose = widened(
      lens,
      oldMoves.map((value, at) => value | newMoves[at] | (apart ? 0 : otherMoves[at]))
    ),
    before = rangeOf([...olds, ...besideOf(old), ...others, ...(apart ? [] : besideOf(again))]),
    { counts, dots } = compareDots(lens, before, range);
  const describe = (cells, rest) => {
    const columns = cells.map(at => at % across),
      rows = cells.map(at => Math.floor(at / across));
    const place = [
      ((Math.min(...columns) * cell) / density - scale.left) * scale.x,
      ((Math.min(...rows) * cell) / density - scale.top) * scale.y,
      (Math.min(width, (Math.max(...columns) + 1) * cell) / density - scale.left) * scale.x,
      (Math.min(height, (Math.max(...rows) + 1) * cell) / density - scale.top) * scale.y
    ].map(Math.round);
    return {
      at: [place[0], place[1], place[2] - place[0], place[3] - place[1]],
      ...rest,
      old: standsIn(old.told, place),
      new: standsIn(next.told, place)
    };
  };

  // What one side shows and the other never does. What lies around something that chance changes is its work as well:
  // the next words may be longer than the last ones.
  const regions = [],
    marks = new Uint8Array(all),
    differs = at => counts[at] >= enough && !chance[at],
    places = groupsOf(across, at => differs(at) || chance[at], all)
      .map(group => ({ cells: group.filter(differs), lucky: group.filter(at => chance[at]).length }))
      .filter(({ cells }) => cells.length)
      .map(({ cells, lucky }) => ({
        ...{ cells, chance: lucky * 2 >= cells.length },
        pixels: cells.reduce((sum, at) => sum + counts[at], 0),
        moved: movedBy(lens, before, range, cells, dots)
      })),
    lost =
      places.filter(region => !region.moved && !region.chance).reduce((sum, region) => sum + region.pixels, 0) /
      (width * height);
  for (const { cells, pixels, moved, chance: luck } of places.sort((a, b) => b.pixels - a.pixels)) {
    const small = pixels < SMALL.units * unit * unit;
    if (pixels < SMALL.speck * unit * unit || (luck && small)) continue;
    for (const at of cells) marks[at] = 1;
    const [kind, status] = moved
      ? ['moved', 'close']
      : luck
        ? ['chance', 'close']
        : ['looks', small && lost < SMALL.share ? 'close' : 'different'];
    regions.push(describe(cells, { kind, status, pixels, ...(moved && { moved }) }));
  }

  // A shade over a large place escapes every single dot. What moves by itself has one for each of its pictures.
  const blocks = blocksOf(lens, at => counts[at] < enough && !chance[at]).map(cells => {
    if (cells.length < 8) return undefined;
    const still = cells.filter(at => !loose[at]);
    if (still.length >= 8) {
      const lights = shadesOf(lens, one, other, still);
      return { cells: still, lights, gap: shadeGap(...lights), rests: true };
    }
    const [mine, its] = [[...olds, ...others], news].map(side => side.map(picture => lightOf(lens, picture, cells))),
      goes = Math.max(...[mine, its].flatMap(([first, ...later]) => later.map(light => shadeGap(first, light))), 0);
    let nearest = { gap: Infinity };
    for (const light of mine)
      for (const now of its) {
        const gap = shadeGap(light, now);
        if (gap < nearest.gap) nearest = { cells, lights: [light, now], gap };
      }
    return nearest.gap > Math.max(SHADE.plain, 2 * goes) ? nearest : undefined;
  });
  for (const group of groupsOf(Math.ceil(across / 4), at => blocks[at]?.gap >= SHADE.seen, blocks.length)) {
    const found = group.map(at => blocks[at]),
      lights = [0, 1].map(side =>
        [0, 1, 2].map(c => found.reduce((sum, block) => sum + block.lights[side][c], 0) / found.length)
      ),
      gap = found.reduce((sum, block) => sum + block.gap, 0) / found.length;
    // What moves by itself and is that small is judged by how much it moves.
    if (found.length === 1 && (gap < SHADE.plain || !found[0].rests)) continue;
    regions.push(
      describe(
        found.flatMap(block => block.cells),
        {
          kind: 'shade',
          status: gap >= SHADE.plain && found.length > 1 ? 'different' : 'close',
          gap: Number(gap.toFixed(3)),
          shades: lights.map(hex)
        }
      )
    );
  }

  // What one side does alone, where the other rests all around, also when the original is run again. It may be a matter of
  // time: `when` is `later` where the two are alike in the end, and `sooner` where they were alike before.
  const first = compareDots(lens, rangeOf([one]), rangeOf([other]), loose),
    [second, last] = [1, 2].map(at =>
      olds[at] && news[at] ? compareDots(lens, rangeOf([olds[at]]), rangeOf([news[at]]), loose).counts : undefined
    ),
    goesOn = [olds, news].map(side => changing(side.slice(1))),
    // Alike and at rest from the second pictures on. Where both were still on their way, nobody sees which one was further.
    settled = new Uint8Array(all).map((_, at) =>
      loose[at] && second && second[at] < enough && !goesOn[0][at] && !goesOn[1][at] ? 1 : 0
    ),
    alone = { old: [], new: [] },
    lonely = new Uint8Array(all),
    beside = cells => widened(lens, widened(lens, cells)),
    [always, ever] =
      apart || !again
        ? [oldMoves, oldMoves]
        : [oldMoves.map((value, at) => value && otherMoves[at]), oldMoves.map((value, at) => value | otherMoves[at])];
  const seenAt = new Map(next.moments),
    /** The pictures of both sides in which the clocks of their pages tell the same. */
    pairs = next.ahead
      ? (old.moments ?? [])
          .filter(([at]) => seenAt.has(at + next.ahead))
          .map(([at, file]) => [file, seenAt.get(at + next.ahead)].map(pictureOf))
      : [],
    /**
     * Whether a place goes by the clock of the page, which is further in the game that was opened first: `yes` where it is
     * alike and moves whenever both clocks tell the same, and `maybe` where it only rests then.
     */
    goesByClock = cells => {
      const only = new Uint8Array(all),
        hold = (share, holds) => cells.filter(holds).length >= share * cells.length;
      for (const at of cells) only[at] = 1;
      const isAlike = ([mine, its]) => {
        const { counts: apart } = compareDots(lens, rangeOf([mine]), rangeOf([its]), only);
        return hold(0.9, at => apart[at] < enough);
      };
      if (pairs.length < 2 || !pairs.every(isAlike)) return undefined;
      const [mine, its] = [0, 1].map(side => changing(pairs.map(pair => pair[side])));
      return hold(0.5, at => mine[at] && its[at]) ? 'yes' : 'maybe';
    };
  for (const [side, pictures, moves, others] of [
    ['old', olds, always, newMoves],
    ['new', news, newMoves, ever]
  ]) {
    const near = beside(others),
      close = widened(lens, near);
    const take = (cells, least, when) => {
      const glow = glowOf(lens, pictures, cells);
      if (amount(glow) >= least) alone[side].push({ cells, glow, when, large: cells.length >= GLOW.spark * all });
    };
    for (const cells of groupsOf(
      across,
      at => settled[at] && first.counts[at] >= enough && moves[at] && !others[at] && !chance[at],
      all
    ))
      take(cells, GLOW.faint, 'later');
    for (const cells of groupsOf(across, at => moves[at] && !settled[at] && !near[at] && !chance[at], all)) {
      for (const at of cells) lonely[at] = 1;
      const alike = counts => counts && cells.filter(at => counts[at] < enough).length >= 0.9 * cells.length,
        before = alike(first.counts);
      take(
        cells,
        cells.some(at => close[at]) ? GLOW.edge : GLOW.faint,
        before && alike(second) && cells.length < 0.25 * all ? 'sooner' : !before && alike(last) ? 'later' : undefined
      );
    }
    // What left one place and is in another one now walks about.
    const [left, reached] = ['later', 'sooner'].map(when =>
      sumOf(alone[side].filter(one => one.when === when).map(one => one.glow))
    );
    if (moreOf(left, reached) <= 3) for (const one of alone[side]) one.when = undefined;
  }
  const clocked = [...alone.old, ...alone.new].filter(one => !one.when).map(one => [one, goesByClock(one.cells)]),
    running = clocked.filter(([, goes]) => goes === 'yes').map(([one]) => one),
    light = sumOf(running.map(one => one.glow));
  for (const side of ['old', 'new']) alone[side] = alone[side].filter(one => !running.includes(one));
  // Of what goes by the clock some was seen where the clock of the other page never was. Its colours tell it.
  for (const [one, goes] of clocked)
    if (goes === 'maybe' && likeness(one.glow, light) >= 0.85) one.when = next.ahead > 0 ? 'later' : 'sooner';

  // What both sides do in one place. Three pictures tell how much and in which colours.
  for (const group of groupsOf(across, at => loose[at], all)) {
    const cells = group.filter(at => !settled[at] && !lonely[at]);
    if (cells.length < GLOW.spark * all) continue;
    if (cells.length > 0.25 * all) {
      regions.push(describe(cells, { kind: 'moves', status: 'close', large: true }));
      continue;
    }
    const [mine, its, twin] = [olds, news, others].map(side => (side.length ? glowOf(lens, side, cells) : undefined)),
      usual = twin ? sumOf([mine, twin]).map(value => value / 2) : mine,
      times = amount(its) / Math.max(1e-6, amount(usual)),
      turn = likeness(usual, its),
      // Chance alone turns the colours of the original by so much.
      own = twin ? likeness(mine, twin) : 1;
    if ((timesOf(times, 1) > 3 || turn < Math.min(0.85, own - 0.05)) && goesByClock(cells) !== 'yes')
      regions.push(
        describe(cells, {
          kind: 'moves',
          status: turn < Math.min(0.5, own - 0.1) ? 'different' : 'close',
          times: Number(times.toFixed(2)),
          likeness: Number(turn.toFixed(2))
        })
      );
  }
  // Chance puts sparks and leaves elsewhere each time. Where the original runs twice, those that only one of its runs has
  // tell of which kind they are and how many: what else is in another place is a mistake, such as a shard that has
  // another shape. Without a second run each side has to have some where the other has none, of one kind.
  const strewn = (pictures, moves, beyond) => {
      const near = beside(beyond),
        cells = [...moves.keys()].filter(at => moves[at] && !near[at]);
      return { cells, glow: glowOf(lens, pictures, cells) };
    },
    runs = again && !apart ? [strewn(olds, oldMoves, otherMoves), strewn(others, otherMoves, oldMoves)] : undefined,
    usual = runs && sumOf(runs.map(one => one.glow)),
    fewest = runs ? Math.min(...runs.map(one => amount(one.glow))) : 0,
    // Both runs of the original strew them, and the new game has hardly any, wherever it might have put them.
    lacks = fewest >= GLOW.edge && 4 * amount(strewn(news, newMoves, always).glow) < fewest,
    scattering =
      !lacks &&
      [one => !one.large, one => !one.large && !one.when]
        .map(takes => [alone.old, alone.new].map(list => list.filter(takes)))
        .filter(lists => lists.some(list => list.length))
        .map(lists => ({ lists, glows: lists.map(list => sumOf(list.map(one => one.glow))) }))
        .find(({ glows }) => {
          if (!usual) return moreOf(...glows) <= 8;
          const [missing, extra] = glows.map(amount),
            found = sumOf(glows);
          // Both runs of the original have what is missing, in one place: chance does that less often than it adds some.
          return missing <= 2 * extra && likeness(found, usual) >= 0.85 && amount(found) <= 2 * amount(usual);
        });
  if (lacks) regions.push(describe(runs[0].cells, { kind: 'moves', status: 'close', alone: 'old' }));
  if (scattering) {
    const { lists, glows } = scattering,
      many = usual ? amount(sumOf(glows)) > amount(usual) : moreOf(...glows) > 4;
    regions.push(
      describe(
        lists.flat().flatMap(one => one.cells),
        { kind: 'scattered', status: many ? 'close' : 'same', count: lists.map(list => list.length) }
      )
    );
    for (const [at, side] of ['old', 'new'].entries())
      alone[side] = alone[side].filter(one => !lists[at].includes(one));
  }
  for (const when of ['later', 'sooner']) {
    const [largest, ...more] = [...alone.old, ...alone.new]
      .filter(one => one.when === when && amount(one.glow) >= SMALL.units)
      .sort((one, other) => other.cells.length - one.cells.length);
    if (largest)
      regions.push(
        describe(largest.cells, { kind: 'late', status: 'close', when, ...(more.length && { more: more.length }) })
      );
  }
  // What one side lacks and the other has instead is one trouble, and counts together.
  const left = Object.entries(alone).map(([side, list]) => [side, list.filter(one => !one.when)]),
    status =
      left.reduce((sum, [, list]) => sum + amount(sumOf(list.map(one => one.glow))), 0) >= GLOW.plain
        ? 'different'
        : 'close';
  for (const [side, list] of left) {
    const tell = (cells, rest = {}) => regions.push(describe(cells, { kind: 'moves', status, alone: side, ...rest }));
    if (list.length > 6)
      tell(
        list.flatMap(one => one.cells),
        { count: list.length }
      );
    else for (const one of list) tell(one.cells);
  }

  if (out && (regions.length || counts.some(count => count >= enough) || first.counts.some(count => count >= enough))) {
    const marked = new PNG({ width, height });
    for (let i = 0; i < width * height; i++) {
      const at = Math.floor(Math.floor(i / width) / cell) * across + Math.floor((i % width) / cell),
        [colour, share] =
          dots[i] && differs(at)
            ? MARKS.differs
            : first.dots[i] && first.counts[at] >= enough
              ? MARKS.moves
              : MARKS.like;
      marked.data.set([...colour.map((value, c) => value * share + one.data[i * 4 + c] * (1 - share)), 255], i * 4);
    }
    fs.writeFileSync(out, PNG.sync.write(marked));
  }
  // Something may move there: as long as no square differs at that moment, a page of a book that is a picture on one side
  // and has its words on the other is the same page.
  const picked = compareDots(lens, rangeOf([one]), rangeOf([other]), chance),
    // Where both pictures are alike at that moment, words that only one stage lists lie below something else.
    changes = at => (chance[at] ? picked : first).counts[at] >= enough,
    // Both sides draw one text alike to the dot, for the most part. A 3 and an 8 differ, if only in a few dots.
    nearly = at => {
      let far = 0;
      eachDot(at, (x, y) => {
        const i = (y * width + x) * 4;
        far = Math.max(far, gapAt(before, i, range, i));
      });
      return far > VISIBLE;
    },
    seen = box => {
      const squares = squaresOf(box);
      if (squares.some(at => marks[at])) return 'differs';
      return squares.some(changes) ? 'moves' : squares.some(nearly) ? 'nearly' : 'same';
    };
  const told = new Uint8Array(all),
    // Chance says nothing against what is there at this moment.
    tellPicked = (cells, kind, status) => {
      const count = cells.reduce((sum, at) => sum + picked.counts[at], 0);
      if (count < SMALL.speck * unit * unit) return;
      for (const at of cells) told[at] = 1;
      regions.push(describe(cells, { kind, status, pixels: count }));
    },
    isPicked = at => chance[at] && !told[at] && picked.counts[at] >= enough;
  if (again?.told && old.told && next.told && !apart) {
    for (const box of barePlaces(old.told, again.told, next.told))
      tellPicked(squaresOf(box).filter(isPicked), 'looks', 'different');
    const looks = new Map(),
      /** The colour of a thing in its middle, on the side that shows it. */
      lookOf = thing => {
        if (!looks.has(thing))
          looks.set(thing, oklab(lightOf(lens, [one, others[0], other][thing.side], squaresOf(middleOf(thing.box)))));
        return looks.get(thing);
      },
      strange = new Uint8Array(all);
    for (const box of strangePlaces(dealt, next.told, lookOf)) for (const at of squaresOf(box)) strange[at] = 1;
    for (const cells of groupsOf(across, at => strange[at] && isPicked(at), all))
      tellPicked(cells, 'looks', 'different');
  }
  // Two versions of one game throw the same dice in the same order, so that even what chance decides is alike.
  if (isChange) for (const cells of groupsOf(across, isPicked, all)) tellPicked(cells, 'chance', 'close');
  const pixels = places.reduce((sum, region) => sum + region.pixels, 0);
  return {
    status: worstOf(regions.map(region => region.status)),
    share: Number((pixels / (width * height)).toFixed(5)),
    regions,
    seen,
    ...(apart && { apart })
  };
}

const plain = text => String(text).replace(/\s+/g, '');
const channel = (colour, shift) => (parseInt(String(colour).slice(1), 16) >> shift) & 255;
const colourGap = (one, other) =>
  Math.max(...[16, 8, 0].map(shift => Math.abs(channel(one, shift) - channel(other, shift))));
const middle = ([left, top, right, bottom]) => [(left + right) / 2, (top + bottom) / 2];

const listed = new WeakMap();
/** The words that a stage shows, those that are nearly clear or outside of it left out. Each stage is read once. */
function wordsOn(told) {
  if (!told) return [];
  if (!listed.has(told)) {
    const words = drawn(told)
      .filter(node => node.text !== undefined && plain(node.text) !== '' && node.shown > 0.05)
      .map(node => ({ ...node, words: plain(node.text), box: inkBox(node) }));
    listed.set(
      told,
      words.filter(({ box }) => area(box) > 0)
    );
  }
  return listed.get(told);
}

/** The same words of two stages, each with the one that stands nearest to it. */
function pairWords(some, others) {
  const pairs = new Map(),
    taken = new Set();
  const ways = some.flatMap(one =>
    others
      .filter(other => other.words === one.words)
      .map(other => [Math.hypot(...middle(other.box).map((value, i) => value - middle(one.box)[i])), one, other])
  );
  for (const [, one, other] of ways.sort(([near], [far]) => near - far)) {
    if (pairs.has(one) || taken.has(other)) continue;
    pairs.set(one, other);
    taken.add(other);
  }
  return pairs;
}

/** Words that another text holds in several pieces, as when each colour of a line stands alone, put together. */
function gather(whole, pieces) {
  const [left, top, right, bottom] = whole.box,
    inside = pieces
      .filter(({ words, box }) => {
        const [x, y] = middle(box);
        return whole.words.includes(words) && x > left - 6 && x < right + 6 && y > top - 6 && y < bottom + 6;
      })
      .sort((one, other) =>
        Math.abs(middle(one.box)[1] - middle(other.box)[1]) >
        Math.min(one.box[3] - one.box[1], other.box[3] - other.box[1]) / 2
          ? one.box[1] - other.box[1]
          : one.box[0] - other.box[0]
      );
  if (inside.length < 2 || inside.map(one => one.words).join('') !== whole.words) return undefined;
  return { ...inside[0], pieces: inside, box: hull(inside.map(one => one.box)) };
}

/** Whether two boxes stand in one place, although one may be longer. */
const overlaps = (one, other) => shared(one, other) > 0.3 * Math.min(area(one), area(other));

/** The words of some objects that no other object says. */
function unpaired(some, others) {
  const found = pairWords(some, others);
  return some.filter(one => !found.has(one));
}

/**
 * The paths of all objects whose words chance picks, each with whether they run through a window, as news do. `runs` are
 * the stages of two runs of the original, screen by screen. Words that are only there in one of them came a little sooner,
 * and a number that rolls does not tell of chance.
 */
export function ficklePaths(runs) {
  const paths = new Map(),
    cutOff = ({ box, within, ...node }) => {
      const whole = boxOf(node);
      return (
        (whole[0] < within[0] - 1 && box[0] < within[0] + 1) || (whole[2] > within[2] + 1 && box[2] > within[2] - 1)
      );
    };
  for (const [before, twin] of runs.map(pair => pair.map(wordsOn))) {
    const others = unpaired(twin, before);
    for (const one of unpaired(before, twin))
      if (others.some(other => other.path === one.path && !runsAs(one.words, other.words)))
        paths.set(one.path, paths.get(one.path) ?? false);
  }
  for (const node of runs.flat().flatMap(wordsOn)) if (paths.has(node.path) && cutOff(node)) paths.set(node.path, true);
  return paths;
}

/** One box around several. */
const hull = boxes =>
  [0, 1].map(i => Math.min(...boxes.map(box => box[i]))).concat([2, 3].map(i => Math.max(...boxes.map(box => box[i]))));

/**
 * Where chance picks the words of the original, or time changes them: where only one of two runs shows some words, and
 * where a fickle path is. What stands there several times, such as letters in a row, is one place, and what runs through
 * a window has all of it. Each place has a `box` and `words`, those that the original has there. `answers` leads from the
 * words that the new game has in such a place to it.
 */
function luckyPlaces(old, next, again, fickle = new Map()) {
  const [before, after, twin] = [old, next, again].map(wordsOn),
    all = new Map(),
    add = (node, box = node.box) => {
      const place = all.get(node.path) ?? { boxes: [], words: [] };
      place.boxes.push(box);
      if (node.words) place.words.push(node);
      all.set(node.path, place);
    };
  for (const node of [
    ...unpaired(before, twin),
    ...unpaired(twin, before),
    ...[...before, ...twin].filter(one => fickle.has(one.path))
  ])
    add(node);
  // News may be between two lines at the moment.
  for (const node of [old, again].flatMap(drawn).filter(one => fickle.get(one.path))) {
    const [, top, , bottom] = boxOf(node),
      [left, highest, right, lowest] = node.within;
    add(node, [left, Math.max(top, highest), right, Math.min(bottom, lowest)]);
  }
  const places = [...all.values()]
      .map(({ boxes, words }) => ({ box: hull(boxes), words }))
      .filter(({ box }) => area(box) > 0),
    answers = new Map();
  for (const one of unpaired(after, before)) {
    const place = places.find(({ box }) => overlaps(one.box, box));
    if (place) answers.set(one, place);
  }
  return { places, answers };
}

/** What two shows of the same words differ in, as `[name, value, whether anyone sees it]`. */
function changesOf(old, next) {
  const [x, y, right, bottom] = old.box,
    box = next.box,
    [width, height] = [right - x, bottom - y],
    [wide, high] = [box[2] - box[0], box[3] - box[1]],
    // One side measures the letters, the other what is drawn of them: with their outline, and without the empty half of
    // a mark at the end of the line.
    rim = (old.font?.stroke?.[0] ?? 0) * (old.scale?.[0] ?? 1),
    slack = 6 + 2 * rim,
    // Words of another size stand in their place if one of their edges or their middle does. An outline that only one
    // side counts moves an edge by its width.
    room = Math.abs(wide - width) > 2 ? rim : 0,
    off = [0, 1].map(i => {
      const ways = [box[i] - old.box[i], middle(box)[i] - middle(old.box)[i], box[i + 2] - old.box[i + 2]],
        least = ways.reduce((least, way) => (Math.abs(way) < Math.abs(least) ? way : least));
      return Math.round(Math.sign(least) * Math.max(0, Math.abs(least) - room) * 10) / 10;
    }),
    empty = /[\u3000-\u303f\uff00-\uff65]/.test(old.words) ? 0.75 * (old.font?.size ?? 0) * (old.scale?.[0] ?? 1) : 0,
    // A line of the original is as high as its font says. How much of the last one the letters fill is up to them: a plus
    // is less than half as high as a line, and a dash is next to nothing.
    line = height / (old.textSize?.[2] || Infinity),
    tall = high < height ? Math.min(height, high + line) : high,
    beyond = (one, other, room) => (Math.abs(one - other) > room ? Math.abs(one / other - 1) : 0),
    changes = [];
  if (Math.hypot(...off) > NEAR) changes.push(['off', off, Math.hypot(...off) > 4 * NEAR]);
  if (beyond(wide, width, slack + empty) > 0.06)
    changes.push(['width', [Math.round(width), Math.round(wide)], beyond(wide, width, slack + empty) > 0.2]);
  if (beyond(tall, height, slack) > 0.25)
    changes.push(['height', [Math.round(height), Math.round(high)], beyond(tall, height, slack) > 0.6]);
  if (old.font && next.font && !old.runs && !old.bitmapFont && !next.pieces) {
    const gap = colourGap(old.font.color, next.font.color);
    if (gap > VISIBLE) changes.push(['color', [old.font.color, next.font.color], gap > 80]);
    // Text of the engine itself, outside of a skin, does not say whether it is bold.
    if (next.font.bold !== undefined && next.font.bold !== Boolean(old.font.bold))
      changes.push(['bold', next.font.bold, false]);
  }
  if (Math.abs(old.shown - next.shown) > 0.15)
    changes.push([
      'alpha',
      [old.shown, next.shown].map(value => Math.round(value * 100) / 100),
      Math.abs(old.shown - next.shown) > 0.4
    ]);
  return changes;
}

/** What a described stage calls a picture that the original made of its own objects. It does not tell the words in it. */
const PAINTED = '(painted while running)';

/** Whether words that run on by themselves say the same: letters that come one by one, a clock, a number that rolls. */
const runsAs = (one, other) =>
  one.startsWith(other) || other.startsWith(one) || one.replace(/\d[\d,.]*/g, '0') === other.replace(/\d[\d,.]*/g, '0');

/**
 * What the words of two screens differ in: missing and extra ones, and those that stand, measure or look otherwise. Each
 * side gives `told`, its described stage, and `late`, the same some frames later. `seen` is what `compareScreens` gives:
 * where the pictures are the same, no player finds another place or another word, whatever the two engines say of it.
 * Where they are nearly so, only other letters and bold ones count, as long as nothing lies over them.
 *
 * `again` is the original once more, and `fickle` are the paths that `ficklePaths` found. Where the original says something
 * else each time, the new game may do so too, as long as `holds` finds the words in the files of the original.
 */
export function compareWords(old, next, { seen = () => 'differs', again, fickle, holds = () => true } = {}) {
  if (!old.told || !next.told) return [];
  const plainly = new Set(),
    hidden = (...nodes) => nodes.every(node => !plainly.has(node) && ['same', 'nearly'].includes(seen(node.box))),
    /** Whether the few dots that differ around some words are those of their letters. */
    legible = (node, { told }) =>
      seen(node.box) === 'nearly' &&
      !drawn(told).some(
        one => one.n > node.n && one.shown > 0.9 && paints(one) && shared(inkBox(one), node.box) > 0.5 * area(node.box)
      );
  const { places, answers } = again?.told
      ? luckyPlaces(old.told, next.told, again.told, fickle)
      : { places: [], answers: new Map() },
    [before, twin, oldLate, newLate] = [old.told, again?.told, old.late, next.late].map(wordsOn),
    after = wordsOn(next.told),
    found = pairWords(before, after),
    // Which words are still there, or have come, some frames later.
    [rests, comes] = [oldLate, newLate].map(late => pairWords(before, late)),
    [went, there] = [oldLate, newLate].map(late => pairWords(after, late)),
    twins = pairWords(before, twin),
    left = new Set(after),
    lost = [],
    notes = [],
    boxes = new Map();
  // Other words in one place are other words, however few dots tell a 3 from an 8. Two numbers may have changed places.
  const back = new Map([...found].map(([one, other]) => [other, one])),
    alone = (nodes, pairs) => nodes.filter(node => !pairs.has(node) || !overlaps(node.box, pairs.get(node).box));
  for (const one of alone(before, found))
    for (const other of alone(after, back)) {
      // One text may stand in pieces on the other side.
      const parted = one.words.includes(other.words) || other.words.includes(one.words);
      if (!parted && overlaps(one.box, other.box) && legible(one, old) && legible(other, next))
        plainly.add(one).add(other);
    }
  const say = (kind, node, rest = {}) => {
    const note = { kind, words: node.text, at: node.box.slice(0, 2).map(Math.round), object: nameOf(node), ...rest };
    boxes.set(note, node.box);
    notes.push(note);
  };
  const match = (one, other) => {
    let changes = changesOf(one, other);
    if (hidden(one, other))
      changes = changes.filter(([name]) => name === 'bold' && legible(one, old) && legible(other, next));
    if (!changes.length) return;
    // What still moves may be on its way to the same place.
    const [rest, goal] = [rests.get(one), there.get(other)];
    if (rest && goal && !changesOf(rest, goal).length) return;
    // What two runs of the original do not share is no fault of the new game.
    const own = new Set([
        ...(twins.has(one) ? changesOf(one, twins.get(one)).map(([name]) => name) : []),
        ...(fickle?.has(one.path) ? ['off', 'width', 'height'] : [])
      ]),
      left = changes.filter(([name]) => !own.has(name));
    if (left.length)
      say('changed', one, {
        status: left.some(([, , grave]) => grave) ? 'different' : 'close',
        ...Object.fromEntries(left)
      });
  };
  for (const [one, other] of found) {
    left.delete(other);
    match(one, other);
  }
  for (const one of before.filter(node => !found.has(node))) {
    const other = gather(one, [...left]);
    if (!other) {
      lost.push(one);
      continue;
    }
    for (const piece of other.pieces) left.delete(piece);
    match(one, other);
  }
  // Words that the original has in pieces, and the new game in one.
  for (const node of [...left]) {
    const one = gather(node, lost);
    if (!one) continue;
    left.delete(node);
    for (const piece of one.pieces) lost.splice(lost.indexOf(piece), 1);
    match({ ...one, font: undefined }, node);
  }
  // Where chance picks the words, any that the original knows will do, if they look like its own.
  for (const [node, { words }] of answers) {
    if (!left.delete(node)) continue;
    if (!words.some(one => runsAs(one.words, node.words)) && !holds(node.words))
      say('other', node, { status: 'close' });
    const [look] = words
      .map(one => changesOf(one, node).filter(([name]) => name === 'color'))
      .sort((one, other) => one.length - other.length);
    if (look?.length) say('changed', node, { status: look[0][2] ? 'different' : 'close', color: look[0][1] });
  }
  for (const one of lost) {
    const place = places.find(({ words }) => words.includes(one));
    if (hidden(one) || (place && [...answers.values()].includes(place))) continue;
    const alike = [...left, ...answers.keys()].filter(
      node => overlaps(node.box, one.box) && runsAs(node.words, one.words)
    );
    if (comes.has(one)) {
      // The first letters of the same words may be there already.
      for (const node of alike) if (!there.has(node)) left.delete(node);
      say('late', one, { status: 'close' });
      continue;
    }
    // Words that change by themselves are caught in another moment. On one side alone they are worth a look.
    const goes = !rests.has(one),
      running = alike.find(node => goes || !there.has(node));
    if (!running) {
      // One of two runs of the original does without them as well.
      const sometimes = place !== undefined && fickle?.get(one.path) !== false;
      say('missing', one, { status: sometimes ? 'close' : 'different', ...(sometimes && { sometimes }) });
      continue;
    }
    left.delete(running);
    if (!goes || there.has(running)) say('running', one, { status: 'close', now: running.text });
  }
  const painted = drawn(old.told)
    .filter(one => one.picture === PAINTED && one.shown > 0.05)
    .map(inkBox);
  for (const node of left) {
    if (went.has(node) || hidden(node)) continue;
    const inPicture = seen(node.box) !== 'differs' && painted.some(box => shared(box, node.box) > 0.9 * area(node.box));
    say('extra', node, { status: inPicture ? 'close' : 'different', ...(inPicture && { inPicture }) });
  }
  // Words that are missing where others are too many were replaced by them.
  const grave = wanted => notes.filter(({ kind, status }) => kind === wanted && status === 'different');
  for (const one of grave('missing')) {
    const other = grave('extra').find(note => overlaps(boxes.get(one), boxes.get(note)));
    if (!other) continue;
    Object.assign(one, { kind: 'replaced', now: other.words });
    notes.splice(notes.indexOf(other), 1);
  }
  return notes;
}

/** So long after a press a sound still answers it, in milliseconds. A game written anew may take a little longer. */
const ANSWERS = { old: 150, new: 400 };
/** From this length on a sound goes on beside the game, as music does. What matters is whether it is on. */
const LONG = 5;
/** Below this volume nobody hears it. Of what the code of the original makes, the volume is how loud it really gets. */
const isHeard = one => one?.volume >= (one?.made ? 0.002 : 0.01);

/**
 * How loud a sound and its quick changes are from moment to moment, in decibels against its loudest moment. The quicker
 * the changes the higher it sounds. What is 40 below the loudest counts as still.
 */
function levelsOf({ loud, high }) {
  const most = Math.max(...loud, 1e-6);
  return [loud, high].map(list => list.map(value => Math.max(-40, 20 * Math.log10(Math.max(value, 1e-6) / most))));
}

/**
 * From this gap on, in decibels, two sounds are not taken for the same recording. Of 611 sounds of six games, encoded anew
 * with few bits, 605 stayed nearer to themselves than that, and none was taken for another.
 */
const OTHER = 3;

/** How far two sounds are apart from moment to moment, in decibels. Encoders may put a moment of silence before a sound. */
export function soundGap(one, other) {
  if (!one.loud?.length || !other.loud?.length) return Infinity;
  if (Math.abs(one.seconds - other.seconds) > Math.max(0.12, 0.03 * other.seconds)) return Infinity;
  const sides = [one, other].map(levelsOf);
  let best = Infinity;
  for (let shift = -10; shift <= 10; shift++) {
    let sum = 0,
      count = 0;
    for (const [first, second] of [0, 1].map(kind => [sides[0][kind], sides[1][kind]]))
      for (let i = Math.min(0, shift); i < Math.max(first.length, second.length + shift); i++) {
        sum += ((first[i] ?? -40) - (second[i - shift] ?? -40)) ** 2;
        count++;
      }
    best = Math.min(best, Math.sqrt(sum / count));
  }
  return best;
}

/** How far two sounds of code may be apart and still be the same one, and how far before somebody has to listen to them. */
const OTHER_MADE = 4,
  NEAR_MADE = 1.5;

/**
 * How far two sounds are apart that the code of a game makes, without a file, in decibels and whatever their volume. They
 * come out nearly the same each time, but another tone is another sound, however alike the rest. Noise has no tone, and
 * comes out otherwise each time, so its parts are taken by the twentieth of a second.
 */
export function madeGap(one, other) {
  if (!one.loud?.length || Math.abs(one.seconds - other.seconds) > 0.02) return Infinity;
  const evenly = list =>
      list.map((_, i) => Math.sqrt(list.slice(i, i + 4).reduce((sum, value) => sum + value ** 2, 0) / 4)),
    [mine, its] = [one, other].map(({ loud, high }) => levelsOf({ loud: evenly(loud), high: evenly(high) })),
    // What is far below the loudest moment tells no tone.
    tones = one.tones.flatMap((tone, n) =>
      Math.max(mine[0][n], its[0][n] ?? -40) > -30 ? [[tone, other.tones[n] ?? 0]] : []
    ),
    differ = tones.filter(([mine, its]) => Math.abs(mine - its) > 0.04 * Math.max(mine, its)).length;
  if (differ > tones.length / 4) return Infinity;
  const apart = [0, 1].flatMap(kind => mine[kind].map((level, i) => level - (its[kind][i] ?? -40))),
    middle = apart.reduce((sum, value) => sum + value, 0) / apart.length;
  return Math.sqrt(apart.reduce((sum, value) => sum + (value - middle) ** 2, 0) / apart.length);
}

/**
 * The sounds that the code of the original makes itself, each under a name of its own. Two of the same at once are that
 * one and only louder, and what is made of chance is the same each time.
 */
export function madeSounds(heard) {
  const names = new Set(),
    list = [];
  for (const one of new Map(heard.filter(one => one.made).map(one => [one.sha256, one])).values()) {
    // Numbers of its own have no other name than how long they are.
    const length = `${Math.round(one.seconds * 1000)} ms`,
      called = one.name === length ? length : `${one.name}, ${length}`;
    let name = list.find(before => madeGap(one, before) < NEAR_MADE)?.name;
    for (let n = 1; name === undefined; n++) {
      const free = n > 1 ? `${called} (${n})` : called;
      if (!names.has(free)) name = free;
    }
    names.add(name);
    list.push({ ...one, name });
  }
  return list;
}

/** Sounds that begin within so many milliseconds are heard as one. A file may take a frame or two to begin. */
const AT_ONCE = 40;

/** How sounds that begin at once sound together, by their prints. */
function mixOf(sounds) {
  // The same file twice is as loud as both. Others meet at all angles, so that their powers add up.
  const parts = [...Map.groupBy(sounds, one => one.sha256).values()].map(same => ({
      ...same[0],
      level: same.reduce((sum, one) => sum + (one.made ? 1 : one.volume), 0)
    })),
    of = (one, kind, i) => (one[kind][i] ?? 0) * one.level,
    size = Math.max(...parts.map(one => one.loud.length)),
    sum = kind => Array.from({ length: size }, (_, i) => Math.hypot(...parts.map(one => of(one, kind, i)))),
    loud = sum('loud');
  return {
    ...{ ...sounds[0], parts, made: true, volume: Math.max(...loud) },
    name: sounds.map(one => one.name).join(' + '),
    sha256: parts.map(one => `${one.sha256} ${one.level.toFixed(2)}`).join(),
    seconds: Math.max(...parts.map(one => one.seconds)),
    ...{ loud, high: sum('high') },
    // Where nothing is far louder than all else, nobody knows the tone.
    tones: loud.map((_, i) => {
      const [most, next] = parts.toSorted((one, other) => of(other, 'loud', i) - of(one, 'loud', i));
      return next && of(next, 'loud', i) > of(most, 'loud', i) / 10 ? undefined : most.tones[i];
    })
  };
}

/**
 * What the code of the original makes in one frame is one sound there, and may be a coin and a bell. A new game may have a
 * file for each. Those that it plays at once are one sound here as well, where together they are more like one of
 * `originals` than any of them alone. The first of them stands for all, and nothing where the others were.
 */
export function inChorus(sounds, originals) {
  const list = [...sounds];
  if (!originals.length) return list;
  for (const [n, first] of sounds.entries()) {
    const all = sounds.flatMap((one, i) =>
      list[i] && one.loud?.length && i >= n && one.at - first.at <= AT_ONCE ? [i] : []
    );
    if (all.length < 2 || all[0] !== n) continue;
    const { parts, ...mix } = mixOf(all.map(i => sounds[i])),
      gaps = originals.map(one => madeGap(mix, one)),
      gap = Math.min(...gaps),
      one = originals[gaps.indexOf(gap)];
    if (gap >= OTHER_MADE || (parts.length > 1 && parts.some(part => madeGap(part, one) <= gap))) continue;
    for (const i of all) list[i] = i === n ? mix : undefined;
  }
  return list;
}

/**
 * Gives a function that tells which sound of the original a sound is, and `by` what that is known: `bytes`, the file is
 * the same; `record`, the project says what its file was made of; `sound`, it sounds the same. A sound that is none of
 * them comes with `asLong`, if just one of the original's is as long: it may be that one, made anew. `originals` are the
 * files of the original with their hashes, and with prints if they are needed, and the sounds that its code makes. `made`
 * leads from the hash of a file of the new game to the name of the sound it was made of. The volume of a file is that of
 * its player, and of what code makes how loud it gets. Where the two games differ in that, `scale` leads from the new
 * one's to the original's.
 */
export function createEar({ originals, made = new Map() }) {
  const byHash = new Map(),
    byName = new Map(originals.map(one => [one.name, one])),
    known = new Map();
  for (const one of originals) if (!byHash.has(one.sha256)) byHash.set(one.sha256, one.name);
  const hear = sound => {
    const same = byHash.get(sound.sha256);
    if (same) return { resource: same, by: 'bytes' };
    const record = byName.get(made.get(sound.sha256));
    if (record)
      return {
        resource: record.name,
        by: 'record',
        ...(sound.loud?.length && record.loud?.length && soundGap(sound, record) >= OTHER && { replaced: true })
      };
    const [nearest] = originals
      .map(one => ({ one, gap: one.made ? madeGap(sound, one) : soundGap(sound, one) }))
      .sort((one, other) => one.gap - other.gap);
    if (nearest?.gap < (nearest?.one.made ? OTHER_MADE : OTHER)) {
      const { name, made, loud } = nearest.one;
      return {
        ...{ resource: name, by: 'sound' },
        ...(made && nearest.gap >= NEAR_MADE && { replaced: true }),
        ...(Boolean(made) !== Boolean(sound.made) && {
          made: Boolean(made),
          scale: made ? Math.max(...sound.loud) : 1 / Math.max(...loud)
        })
      };
    }
    const asLong = originals.filter(one => Math.abs((one.seconds ?? Infinity) - sound.seconds) < 0.03);
    return asLong.length === 1 ? { asLong: asLong[0].name } : {};
  };
  return sound => {
    const key = sound.sha256 ?? sound.name;
    if (!known.has(key)) known.set(key, hear(sound));
    return known.get(key);
  };
}

/**
 * A sound that begins again right when it ended goes round: the original plays its music so. One that answers a press does
 * not: two buttons may well be pressed as far apart as their click is long.
 */
function joined(sounds) {
  const list = [];
  for (const one of sounds) {
    const last = list.findLast(before => before.name === one.name && before.page === one.page),
      isAnswer = one.press > last?.press && one.since <= ANSWERS.new;
    if (last?.seconds && !isAnswer && Math.abs(one.at - last.at - last.seconds * 1000 * last.times) < 40) {
      last.times++;
      last.loop = true;
    } else list.push({ ...one, times: 1 });
  }
  return list;
}

/** Which press of one side is which of the other. A side that stopped early lacks some. */
function pairPresses(old, next) {
  const pairs = new Map();
  let at = 0;
  for (const [index, label] of old.entries()) {
    const found = next.indexOf(label, at);
    if (found < 0 || found > at + 6) continue;
    pairs.set(index + 1, found + 1);
    at = found + 1;
  }
  return pairs;
}

const middleValue = values => values.sort((a, b) => a - b)[values.length >> 1];
const add = (map, name, one) => map.set(name, [...(map.get(name) ?? []), one]);

/**
 * What a player would hear otherwise. Each part, a steps file, has two sides with `sounds`, `presses`, the names of what
 * was pressed, and `on`, the long sounds that were on at each picture. A sound that always comes with a press has to come
 * with every one of them. Others come when the game decides, so they are counted over the whole. `again`, a second run
 * of the original, tells which ones chance decides about. How loud a sound is may change on the way, as when the player
 * turns it down, so that is compared where both sides play it at the same picture or press.
 */
export function compareSounds(parts) {
  const notes = [],
    heard = part => ['old', 'new', 'again'].map(side => joined((part[side]?.sounds ?? []).filter(isHeard))),
    all = parts.map(heard),
    every = side => all.flatMap(sides => sides[side]),
    nameOfSound = one => one.resource ?? one.name;
  const isLong = one => one.loop || one.seconds >= LONG,
    byItself = new Set(
      [...every(0), ...every(2)].filter(one => !(one.press > 0 && one.since <= ANSWERS.old)).map(nameOfSound)
    ),
    known = new Set([...every(0), ...every(2)].map(nameOfSound)),
    after = (list, press, limit) =>
      new Set(list.filter(one => one.press === press && one.since <= limit).map(nameOfSound)),
    [silent, extra, twice, levels] = [new Map(), new Map(), new Map(), new Map()];
  for (const [index, part] of parts.entries()) {
    if (!part.again) continue;
    const [old, , twin] = all[index];
    for (const [press, there] of pairPresses(part.old.presses, part.again.presses)) {
      const [one, other] = [after(old, press, ANSWERS.old), after(twin, there, ANSWERS.old)];
      for (const name of new Set([...one, ...other])) if (!one.has(name) || !other.has(name)) byItself.add(name);
    }
  }
  for (const [index, part] of parts.entries()) {
    const [old, next] = all[index].map(list => list.filter(one => !isLong(one) && !byItself.has(nameOfSound(one))));
    for (const [press, there] of pairPresses(part.old.presses, part.new.presses)) {
      const before = after(old, press, ANSWERS.old),
        now = after(next, there, ANSWERS.new),
        label = { part: part.name, press: part.old.presses[press - 1] };
      for (const name of before) {
        if (!now.has(name)) {
          add(silent, name, label);
          continue;
        }
        const plays = (list, at) => list.filter(one => one.press === at && nameOfSound(one) === name),
          [mine, its] = [plays(old, press), plays(next, there)];
        // As when a button and what it opens both answer the press.
        if (its.length > mine.length) add(twice, name, label);
        add(levels, name, [mine[0].volume, its[0].volume, label.press]);
      }
      for (const name of now) if (!before.has(name) && known.has(name)) add(extra, name, label);
    }
    for (const [screen, before] of part.old.on)
      for (const one of before.filter(isLong)) {
        const name = nameOfSound(one),
          other = part.new.on.get(screen)?.find(other => nameOfSound(other) === name);
        if (isHeard(one) && isHeard(other)) add(levels, name, [one.volume, other.volume, screen]);
      }
  }
  const counts = [0, 1, 2].map(side => {
    const list = new Map();
    for (const one of every(side)) add(list, nameOfSound(one), one);
    return list;
  });
  for (const [name, plays] of counts[0]) {
    const now = counts[1].get(name) ?? [];
    const twins = parts.every(part => part.again) ? (counts[2].get(name)?.length ?? 0) : plays.length;
    if (!now.length) {
      notes.push({ kind: 'never', status: twins ? 'different' : 'close', sound: name, times: plays.length });
      continue;
    }
    if (silent.has(name)) notes.push({ kind: 'silent', status: 'different', sound: name, presses: silent.get(name) });
    if (extra.has(name)) notes.push({ kind: 'uncalled', status: 'different', sound: name, presses: extra.get(name) });
    if (twice.has(name)) notes.push({ kind: 'twice', status: 'different', sound: name, presses: twice.get(name) });
    const apart = ([before, after]) => Math.abs(20 * Math.log10(after / before)),
      [first, ...more] = (levels.get(name) ?? [[plays, now].map(list => middleValue(list.map(one => one.volume)))])
        .filter(one => apart(one) > 3)
        .sort((one, other) => apart(other) - apart(one));
    if (first) {
      const [before, after, at] = first;
      notes.push({
        kind: 'volume',
        // A quarter as loud, or four times: nobody takes that for the same.
        status: Math.abs(20 * Math.log10(after / before)) >= 12 ? 'different' : 'close',
        sound: name,
        old: before,
        new: after,
        decibels: Math.round(20 * Math.log10(after / before)),
        ...(at && { at, more: more.length })
      });
    }
    if (
      byItself.has(name) &&
      !isLong(plays[0]) &&
      [plays.length, twins].every(
        times => Math.abs(times - now.length) > Math.max(2, 0.3 * times, Math.abs(plays.length - twins))
      )
    )
      notes.push({
        kind: 'times',
        status: [plays.length, twins].every(times => timesOf(times, now.length) > 2) ? 'different' : 'close',
        ...{ sound: name, old: plays.length, new: now.length }
      });
  }
  for (const [name, plays] of counts[1]) {
    const [{ asLong, replaced, seconds }] = plays;
    if (!known.has(name))
      notes.push({
        kind: 'own',
        status: 'different',
        sound: name,
        seconds,
        times: plays.length,
        ...(asLong && { asLong })
      });
    if (replaced) notes.push({ kind: 'replaced', status: 'close', sound: name, seconds });
  }
  // Music is on or it is not. A piece may have been asked for right before a picture, and is heard a little after it only.
  // Pictures that follow each other with the same trouble make one note.
  for (const part of parts)
    for (const [screen, before] of part.old.on) {
      const now = part.new.on.get(screen);
      if (!now) continue;
      const namesOf = list => [...new Set(list.filter(one => isLong(one) && isHeard(one)).map(nameOfSound))].sort(),
        names = [before, now].map(namesOf),
        [old, next, again] = [part.old, part.new, part.again].map(side =>
          [side?.on, side?.after].filter(all => all?.has(screen)).map(all => namesOf(all.get(screen)).join())
        );
      if (next.some(one => old.includes(one) || again.includes(one))) continue;
      const last = notes.at(-1);
      if (last?.kind === 'music' && last.old.join() === names[0].join() && last.new.join() === names[1].join())
        last.screens.push(screen);
      else notes.push({ kind: 'music', status: 'different', old: names[0], new: names[1], screens: [screen] });
    }
  return { status: worstOf(notes.map(note => note.status)), notes };
}
