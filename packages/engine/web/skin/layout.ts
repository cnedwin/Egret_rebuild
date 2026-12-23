// SPDX-License-Identifier: Apache-2.0
// Where things in a row, a column or a grid go. Only numbers: boxes and lists give the sizes and place what they hold.
import type { SkinSize } from './part.js';

/** `'stretch'` gives a thing the whole room; `'grow'` does too, unless it is larger by itself. */
export type SkinAlign = 'start' | 'center' | 'end' | 'stretch' | 'grow';

/** How a box places the parts in it. */
export interface SkinLayout {
  /** One after another, or in cells. Without it each part stands where its own place says. */
  readonly layout?: 'row' | 'column' | 'grid' | undefined;
  /** The space between parts, and between the rows of a grid unless `rowGap` says otherwise. */
  readonly gap?: number | undefined;
  /** The space between the rows of a grid. */
  readonly rowGap?: number | undefined;
  /** The space inside the edges of a row, a column or a grid: one number, or top, right, bottom and left. */
  readonly padding?: number | readonly [top: number, right: number, bottom: number, left: number] | undefined;
  /** Across a row or a column, and down the cells of a grid. `'start'` unless given. */
  readonly align?: SkinAlign | undefined;
  /** Along a row or a column, and across the cells of a grid. `'start'` unless given; `'between'` shares the room that is left among the gaps of a row or a column. */
  readonly justify?: SkinAlign | 'between' | undefined;
  /** How many cells of a grid stand side by side: as many as fit unless given. */
  readonly columns?: number | undefined;
  /** How many cells of a grid stand one above another: as many as are needed unless given. */
  readonly rows?: number | undefined;
  /** Fills a grid downwards instead of across. */
  readonly down?: boolean | undefined;
  /** The size of a cell: that of the largest part unless given. */
  readonly cell?: readonly [width: number | undefined, height: number | undefined] | undefined;
  /** Gives room that is left beside the columns of a grid to the gaps between them, or to their cells. */
  readonly spread?: 'gaps' | 'cells' | undefined;
  /** Gives room that is left below the rows of a grid to the gaps between them, or to their cells. */
  readonly spreadRows?: 'gaps' | 'cells' | undefined;
}
/** The things to place, by their number. */
export interface Things {
  /** How many there are. */
  readonly count: number;
  /** The room that one takes, held to a width or a height if one is given. */
  size(index: number, width?: number, height?: number): SkinSize;
  /** The shares of the room that it asks for, in percent. */
  share(index: number): { readonly width?: number | undefined; readonly height?: number | undefined };
}
/** Where a thing goes. */
export interface Spot extends SkinSize {
  /** How far it stands from the left of the box. */
  readonly x: number;
  /** How far it stands from the top of the box. */
  readonly y: number;
  /** The width that it is given, where it does not have its own. */
  readonly wide?: number | undefined;
  /** The height that it is given, where it does not have its own. */
  readonly high?: number | undefined;
}
type Room = { readonly width?: number | undefined; readonly height?: number | undefined };

const part = (align: SkinAlign | 'between' | undefined): number => (align === 'center' ? 0.5 : align === 'end' ? 1 : 0);
/** The space inside each edge. */
export function edgesOf({ padding = 0 }: SkinLayout): { top: number; right: number; bottom: number; left: number } {
  const [top, right, bottom, left] = typeof padding === 'number' ? [padding, padding, padding, padding] : padding;
  return { top, right, bottom, left };
}

/** What is given to each thing on a line, where it does not have its own length, and the room that is left. */
interface Shares {
  readonly lengths: readonly (number | undefined)[];
  readonly free: number;
}
type Of<Value> = (index: number) => Value;
/** Shares out the room along a line: `own` is how long a thing is by itself, `asked` the share it asks for. */
function along(
  { gap = 0, justify }: SkinLayout,
  count: number,
  room: number,
  own: Of<number>,
  asked: Of<number | undefined>
): Shares {
  const lengths: (number | undefined)[] = [];
  let free = room - Math.max(0, count - 1) * gap,
    carried = 0;
  // Each length is whole, and what that leaves over goes to the next one.
  const whole = (length: number): number => {
    const rounded = Math.round(length + carried);
    carried += length - rounded;
    return rounded;
  };
  if (justify === 'stretch' || justify === 'grow') {
    // Room that is left is shared by size; where there is too little, the large ones give way.
    const sizes = Array.from({ length: count }, (_, i) => own(i)),
      sum = sizes.reduce((a, b) => a + b, 0),
      average = Math.max(0, free) / count,
      small = sizes.filter(one => one <= average),
      left = Math.max(0, Math.max(0, free) - small.reduce((a, b) => a + b, 0));
    for (const one of sizes) {
      const length =
        free > sum
          ? sum > 0
            ? (free * one) / sum
            : average
          : free < sum && one > average
            ? left / (count - small.length)
            : undefined;
      lengths.push(length === undefined ? undefined : whole(length));
    }
    return { lengths, free: 0 };
  }
  const shares: { readonly index: number; readonly share: number }[] = [];
  let total = 0;
  for (let index = 0; index < count; index++) {
    const share = asked(index);
    if (share === undefined) free -= own(index);
    else {
      shares.push({ index, share });
      total += share;
    }
  }
  free = Math.max(0, free);
  const each = total > 0 ? Math.min(free, (room * total) / 100) / total : 0;
  for (const { index, share } of shares) free -= lengths[index] = whole(share * each);
  return { lengths, free: Math.max(0, free) };
}
/** The same across a line, where each thing has all of the room. */
function across(
  { align }: SkinLayout,
  count: number,
  room: number,
  own: Of<number>,
  asked: Of<number | undefined>
): Shares {
  let full = room;
  if (align === 'grow') for (let i = 0; i < count; i++) full = Math.max(full, own(i));
  full = Math.ceil(full);
  const lengths = Array.from({ length: count }, (_, i) => {
    if (align === 'stretch' || align === 'grow') return full;
    const share = asked(i);
    return share === undefined ? undefined : Math.round((room * Math.min(100, share)) / 100);
  });
  return { lengths, free: 0 };
}
/** The widths that things get in a row or a column of a width. */
function widthsIn(layout: SkinLayout, { count, size, share }: Things, room: number): Shares {
  const own = (i: number): number => size(i).width,
    asked = (i: number): number | undefined => share(i).width;
  return layout.layout === 'column' ? across(layout, count, room, own, asked) : along(layout, count, room, own, asked);
}

/**
 * The size that the things need. `room` is the size that the box is given, where it is given one: in a width that is given
 * words may break into lines, which need more height.
 */
export function measureLayout(layout: SkinLayout, things: Things, room: Room): SkinSize {
  const { top, right, bottom, left } = edgesOf(layout),
    { gap = 0 } = layout,
    { count } = things;
  let width = 0,
    height = 0;
  if (layout.layout === 'grid') {
    if (count > 0) {
      const cells = cellsOf(layout, things, room, false);
      width = (layout.columns ?? cells.columns) * (cells.width + cells.gap) - cells.gap;
      height =
        (layout.rows !== undefined && layout.columns === undefined ? layout.rows : cells.rows) *
          (cells.height + cells.rowGap) -
        cells.rowGap;
    }
  } else {
    const { lengths } =
      room.width === undefined ? { lengths: [] } : widthsIn(layout, things, Math.max(0, room.width - left - right));
    for (let i = 0; i < count; i++) {
      const size = things.size(i, lengths[i]);
      if (layout.layout === 'column') {
        width = Math.max(width, size.width);
        height += size.height;
      } else {
        width += size.width;
        height = Math.max(height, size.height);
      }
    }
    if (layout.layout === 'column') height += Math.max(0, count - 1) * gap;
    else width += Math.max(0, count - 1) * gap;
  }
  return { width: room.width ?? width + left + right, height: height + top + bottom };
}

/** Where the things go in a box of a size. */
export function placeLayout(layout: SkinLayout, things: Things, area: SkinSize): Spot[] {
  return layout.layout === 'grid'
    ? inGrid(layout, things, area)
    : inLine(layout, things, area, layout.layout === 'column');
}

function inLine(layout: SkinLayout, things: Things, area: SkinSize, down: boolean): Spot[] {
  const { count, size, share } = things,
    { gap = 0, align, justify } = layout,
    edges = edgesOf(layout),
    width = Math.max(0, area.width - edges.left - edges.right),
    height = Math.max(0, area.height - edges.top - edges.bottom),
    wide = widthsIn(layout, things, width),
    // Only now is it known in how many lines words break.
    ownHigh = (i: number): number => size(i, wide.lengths[i]).height,
    askedHigh = (i: number): number | undefined => share(i).height,
    high = down ? along(layout, count, height, ownHigh, askedHigh) : across(layout, count, height, ownHigh, askedHigh),
    { free } = down ? high : wide,
    between = justify === 'between' && count > 1 ? free / (count - 1) : 0,
    spots: Spot[] = [];
  let at = (down ? edges.top : edges.left) + free * part(justify);
  for (let i = 0; i < count; i++) {
    const given = { wide: wide.lengths[i], high: high.lengths[i] },
      own = size(i, given.wide, given.high),
      aside = Math.max(0, down ? width - own.width : height - own.height) * part(align);
    spots.push({
      x: Math.round(down ? edges.left + aside : at),
      y: Math.round(down ? at : edges.top + aside),
      width: own.width,
      height: own.height,
      ...given
    });
    at += Math.ceil(down ? own.height : own.width) + gap + between;
  }
  return spots;
}

interface Cells extends SkinSize {
  readonly columns: number;
  readonly rows: number;
  readonly gap: number;
  readonly rowGap: number;
}
/** What a cell gives a thing in it: all of its side, the share that the thing asks for, or nothing. */
const inCell = (
  side: number,
  align: SkinAlign | 'between' | undefined,
  share: number | undefined
): number | undefined =>
  align === 'stretch' || align === 'grow'
    ? Math.round(side)
    : share === undefined
      ? undefined
      : Math.round((side * share) / 100);
/** How many cells there are, how large they are and how far apart. `spread` shares the room that is left. */
function cellsOf(layout: SkinLayout, { count, size, share }: Things, room: Room, spread: boolean): Cells {
  const { top, right, bottom, left } = edgesOf(layout),
    { cell: [cellWidth, cellHeight] = [], down = false, justify } = layout,
    acrossRoom = room.width === undefined ? undefined : Math.max(0, room.width - left - right),
    downRoom = room.height === undefined ? undefined : Math.max(0, room.height - top - bottom),
    largest = (side: keyof SkinSize, wide: (index: number) => number | undefined = () => undefined): number => {
      let most = 0;
      for (let i = 0; i < count; i++) most = Math.max(most, size(i, wide(i))[side]);
      return most;
    },
    fits = (space: number, one: number, between: number): number =>
      Math.max(1, Math.min(count, Math.floor((space + between) / Math.max(1, one + between))));
  let { gap = 0 } = layout,
    { rowGap = gap, columns, rows } = layout,
    width = cellWidth ?? largest('width'),
    height = cellHeight ?? largest('height');
  if (columns !== undefined || rows !== undefined) {
    if (columns !== undefined && rows !== undefined) down ? (columns = undefined) : (rows = undefined);
    if (columns !== undefined) columns = Math.max(1, Math.min(columns, count));
    if (rows !== undefined) rows = Math.max(1, Math.min(rows, count));
  } else if (acrossRoom === undefined && downRoom === undefined) {
    const side = Math.sqrt(count * (width + gap) * (height + rowGap));
    if (down) rows = Math.max(1, Math.round(side / Math.max(1, height + rowGap)));
    else columns = Math.max(1, Math.round(side / Math.max(1, width + gap)));
  } else if (acrossRoom !== undefined && (downRoom === undefined || !down)) columns = fits(acrossRoom, width, gap);
  else rows = fits(downRoom!, height, rowGap);
  columns ??= Math.max(1, Math.ceil(count / rows!));
  rows ??= Math.max(1, Math.ceil(count / columns));
  const wider = acrossRoom !== undefined && acrossRoom > width * columns,
    wide = wider && layout.spread === 'cells' ? (acrossRoom - (columns - 1) * gap) / columns : width;
  // Words in a cell of that width may need more height, or less.
  if (cellHeight === undefined) height = largest('height', index => inCell(wide, justify, share(index).width));
  if (spread) {
    width = wide;
    if (wider && layout.spread === 'gaps') gap = (acrossRoom - width * columns) / Math.max(1, columns - 1);
    if (downRoom !== undefined && downRoom > height * rows) {
      if (layout.spreadRows === 'gaps') rowGap = (downRoom - height * rows) / Math.max(1, rows - 1);
      else if (layout.spreadRows === 'cells') height = (downRoom - (rows - 1) * rowGap) / rows;
    }
  }
  return { columns, rows, width, height, gap, rowGap };
}
function inGrid(layout: SkinLayout, things: Things, area: SkinSize): Spot[] {
  if (things.count === 0) return [];
  const { align, justify, down = false } = layout,
    { top, left } = edgesOf(layout),
    cells = cellsOf(layout, things, area, true);
  return Array.from({ length: things.count }, (_, index) => {
    const column = down ? Math.floor(index / cells.rows) : index % cells.columns,
      row = down ? index % cells.rows : Math.floor(index / cells.columns),
      share = things.share(index),
      wide = inCell(cells.width, justify, share.width),
      high = inCell(cells.height, align, share.height),
      own = things.size(index, wide, high);
    return {
      x: Math.round(left + column * (cells.width + cells.gap) + (cells.width - own.width) * part(justify)),
      y: Math.round(top + row * (cells.height + cells.rowGap) + (cells.height - own.height) * part(align)),
      width: own.width,
      height: own.height,
      wide,
      high
    };
  });
}
