// Maps of Tiled, as a `TiledMap` of Cocos Creator 3.8 shows them: cells that are squares, diamonds or hexagons, tiles that are
// turned over or that move, objects, and pictures.
//
//   const yard = tilemap(ui, frame, { in: game, map: mapOf('yard'), centerX: 0, centerY: 0 });
//   yard.layer('shadow').visible = true;
//   yard.layer('ground').put(3, 4, 17);
//   for (const { name, x, y } of yard.layer('spawns').objects) spawn(name, x, y);
//   picture(ui, { in: yard, picture: 'flag', x: 320, y: 96 });
//   yard.layer('walls').among.add(hero);
//
// A map is a box, and each of its layers is a box in it. What is put into the map lies over all layers, and what is put into
// one of them over its tiles. A layer of tiles turns and grows around the `pivot` of the map, and others around their middle.
// Places are counted from the top left and downwards. The map is a file in the JSON form of Tiled, and what is changed there
// is changed in the game. What has a picture tells its slot in the property `slot`.
import {
  Mesh2D,
  Sprite,
  createTexturedGeometry2D,
  type DisplayObject,
  type SkinBox,
  type SkinPartOptions,
  type SkinSize,
  type SkinUi
} from '@egret/2d';
import { readFile } from './files.ts';
import type { Frame } from './frame.ts';
import { label } from './label.ts';
import { filterOf, look, picture, type Art, type Standing } from './picture.ts';

type Value = string | number | boolean;
interface Told {
  readonly properties?: readonly { readonly name: string; readonly value: Value }[];
}
interface Pictured extends Told {
  readonly image?: string;
  readonly imagewidth?: number;
  readonly imageheight?: number;
}
interface Spot {
  readonly x: number;
  readonly y: number;
}
interface TileFile extends Pictured {
  readonly id: number;
  readonly type?: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly animation?: readonly { readonly tileid: number; readonly duration: number }[];
}
interface TilesetFile extends Pictured {
  readonly firstgid: number;
  readonly tilewidth: number;
  readonly tileheight: number;
  readonly columns?: number;
  readonly tilecount?: number;
  readonly spacing?: number;
  readonly margin?: number;
  readonly tileoffset?: Spot;
  readonly tiles?: readonly TileFile[];
}
interface TextFile {
  readonly text?: string;
  readonly pixelsize?: string;
  readonly halign?: string;
  readonly valign?: string;
}
interface ObjectFile extends Told, Spot {
  readonly id?: number;
  readonly name?: string;
  readonly type?: string;
  readonly width?: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly visible?: boolean;
  readonly gid?: number;
  readonly polygon?: readonly Spot[];
  readonly polyline?: readonly Spot[];
  readonly text?: TextFile;
}
interface LayerFile extends Pictured {
  readonly type: string;
  readonly name?: string;
  readonly visible?: boolean;
  readonly opacity?: number;
  readonly tintcolor?: string;
  readonly offsetx?: number;
  readonly offsety?: number;
  readonly width?: number;
  readonly height?: number;
  readonly data?: readonly number[];
  readonly draworder?: string;
  readonly objects?: readonly ObjectFile[];
}
/** A map as its file has it. */
export interface MapFile extends Told {
  readonly orientation: string;
  readonly renderorder?: string;
  /** How many cells it has, and how large each is. */
  readonly width: number;
  readonly height: number;
  readonly tilewidth: number;
  readonly tileheight: number;
  readonly hexsidelength?: number;
  readonly staggeraxis?: string;
  readonly staggerindex?: string;
  readonly tilesets: readonly TilesetFile[];
  readonly layers: readonly LayerFile[];
}
export type Properties = Readonly<Record<string, Value>>;
const propertiesOf = ({ properties = [] }: Told = {}): Properties =>
    Object.fromEntries(properties.map(({ name, value }) => [name, value])),
  /** The slot of what has a picture, and nothing for all else. */
  slotOf = (one: Pictured): string | undefined =>
    one.image === undefined ? undefined : String(propertiesOf(one).slot);

/** A map with its pictures, by their slots. */
export interface LoadedMap {
  readonly file: MapFile;
  readonly art: Readonly<Record<string, Art>>;
}
/** Reads a map and its pictures. */
export async function loadMap(ui: Pick<SkinUi, 'load' | 'pictures'>, url: string): Promise<LoadedMap> {
  const file: MapFile = await readFile(url, 'json'),
    pictured = [...file.tilesets.flatMap(set => [set, ...(set.tiles ?? [])]), ...file.layers],
    names = [...new Set(pictured.flatMap(one => slotOf(one) ?? []))];
  await ui.load(names);
  return { file, art: Object.fromEntries(names.map(name => [name, ui.pictures.art(name)!])) };
}

/** The bits of a tile that is turned over: from side to side, upside down, and across, with its lower left at the upper right. */
const [ASIDE, DOWN, ACROSS, BITS] = [0x80000000, 0x40000000, 0x20000000, 0xe0000000],
  numberOf = (tile: number): number => (tile & ~BITS) >>> 0;
/** What a tile shows: a part of a picture, and how far from its cell. */
interface Cut extends Spot, SkinSize {
  readonly slot: string;
  readonly art: Art;
  readonly offset: Spot;
  /** How much of a dot is left off at each side, so that nothing of the tiles beside it is seen. */
  readonly inset: number;
}
/** What the tiles of a map show, by their numbers. */
function cutsOf({ file, art }: LoadedMap): (tile: number) => Cut | undefined {
  const known = new Map<number, Cut | undefined>(),
    find = (number: number): Cut | undefined => {
      const set = file.tilesets.filter(one => one.firstgid <= number).at(-1),
        id = number - (set?.firstgid ?? 0),
        // Of some tilesets, each tile has a picture of its own.
        single = set?.tiles?.find(one => one.id === id && one.image !== undefined),
        slot = slotOf(single ?? set ?? {}) ?? '',
        shown = art[slot];
      if (set === undefined || shown === undefined) return undefined;
      const { tilewidth: width, tileheight: height, spacing = 0, margin = 0, columns = 1, tilecount = 1 } = set,
        told = { slot, art: shown, offset: set.tileoffset ?? { x: 0, y: 0 } },
        inset = Number(propertiesOf(set).inset ?? 0);
      if (single !== undefined) {
        const { imagewidth = shown.value.width, imageheight = shown.value.height, x, y } = single,
          { width = imagewidth, height = imageheight } = single;
        return { ...told, x: x ?? 0, y: y ?? 0, width, height, inset: x === undefined ? 0 : inset };
      }
      if (id >= tilecount) return undefined;
      const [x, y] = [(id % columns) * (width + spacing), Math.floor(id / columns) * (height + spacing)];
      return { ...told, x: x + margin, y: y + margin, width, height, inset };
    };
  return tile => {
    const number = numberOf(tile);
    if (!known.has(number)) known.set(number, find(number));
    return known.get(number);
  };
}

/** A tile that is drawn, with its corners from the upper left and with the clock. */
interface Quad {
  readonly cut: Cut;
  readonly corners: readonly number[];
  readonly uvs: readonly number[];
}
/** Draws a part of a picture into a rectangle, turned over as the bits of the tile say. */
function quadOf(
  cut: Cut,
  tile: number,
  x: number,
  y: number,
  { width, height }: SkinSize = cut,
  inset = cut.inset
): Quad {
  const { width: wide, height: high } = cut.art.value,
    [u0, u1] = [(cut.x + inset) / wide, (cut.x + cut.width - inset) / wide],
    [v0, v1] = [(cut.y + inset) / high, (cut.y + cut.height - inset) / high];
  let [a, b, c, d] = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1]
  ] as [number[], number[], number[], number[]];
  if (tile & ACROSS) [b, d] = [d, b];
  if (tile & ASIDE) [a, b, c, d] = [b, a, d, c];
  if (tile & DOWN) [a, b, c, d] = [d, c, b, a];
  return { cut, corners: [x, y, x + width, y, x + width, y + height, x, y + height], uvs: [a, b, c, d].flat() };
}
/** Draws quads one after another. Where none lies on another, all of one picture go together. */
function draw(on: Sprite, quads: readonly Quad[], tint: number, areApart = false): void {
  const groups: Quad[][] = [];
  for (const quad of quads) {
    const group = areApart ? groups.find(one => one[0]!.cut.art === quad.cut.art) : groups.at(-1);
    if (group?.[0]!.cut.art === quad.cut.art) group.push(quad);
    else groups.push([quad]);
  }
  while (on.numChildren > groups.length) on.getChildAt(on.numChildren - 1).dispose();
  for (const [i, group] of groups.entries()) {
    const { art, slot } = group[0]!.cut,
      geometry = createTexturedGeometry2D({
        positions: Float64Array.from(group.flatMap(one => one.corners)),
        uvs: Float64Array.from(group.flatMap(one => one.uvs)),
        lightColors: new Float64Array(group.length * 16).fill(1),
        indices: Uint32Array.from(group.flatMap((_, n) => [0, 1, 2, 0, 2, 3].map(corner => n * 4 + corner)))
      });
    if (i < on.numChildren) (on.getChildAt(i) as Mesh2D).setContent(art, geometry);
    else on.addChild(new Mesh2D(art, geometry));
    on.getChildAt(i).sharedMaterial = look({ tint }, filterOf(slot));
  }
}

/** The line of cells that one is in, and its place there, both counted as Cocos counts them: from the lower left. */
type Rank = readonly [line: number, step: number];
/** How the cells of a map lie. */
interface Lattice {
  readonly size: SkinSize;
  /** The lower left corner of a cell, on which its tile stands. */
  cornerOf(column: number, row: number): Spot;
  rankOf(column: number, row: number): Rank;
  /** The rank of the cell at a place, as Cocos works it out for what stands among the tiles. */
  rankAt(x: number, y: number): Rank;
}
function latticeOf(file: MapFile, columns = file.width, rows = file.height): Lattice {
  const { orientation, tilewidth: wide, tileheight: high, hexsidelength: side = 0 } = file;
  if (orientation === 'isometric') {
    const size = { width: ((columns + rows) * wide) / 2, height: ((columns + rows) * high) / 2 };
    return {
      size,
      cornerOf: (column, row) => ({ x: ((rows + column - row - 1) * wide) / 2, y: ((column + row + 2) * high) / 2 }),
      rankOf: (column, row) => [rows + columns - column - row - 2, rows + column - row - 1],
      rankAt: (x, y) => [Math.floor((2 * (size.height - y)) / high), Math.floor((2 * x) / wide)]
    };
  }
  // Of hexagons, every second row or column is moved by half a cell, and they reach into each other.
  const isHexagonal = orientation === 'hexagonal',
    inColumns = isHexagonal && file.staggeraxis === 'x',
    [evenWide, evenHigh] = [wide & ~1, high & ~1],
    overlap = isHexagonal ? ((inColumns ? evenWide : evenHigh) - side) / 2 : 0,
    [across, down] = inColumns ? [wide - overlap, high] : [wide, high - overlap],
    half = (line: number): number => (isHexagonal && line % 2 === 1 ? (file.staggerindex === 'odd' ? 0.5 : -0.5) : 0),
    size = !isHexagonal
      ? { width: columns * wide, height: rows * high }
      : inColumns
        ? { width: (overlap + side) * columns + overlap, height: evenHigh * (rows + 0.5) }
        : { width: evenWide * (columns + 0.5), height: (overlap + side) * rows + overlap };
  return {
    size,
    cornerOf: (column, row) => ({
      x: column * across + (inColumns ? 0 : half(row) * wide),
      y: size.height - (rows - row - 1) * down + (inColumns ? half(column) * high : 0)
    }),
    rankOf: (column, row) => [rows - row - 1, column],
    rankAt(x, y) {
      const up = size.height - y,
        [line, step] = [Math.floor(up / down), Math.floor(x / across)];
      return inColumns
        ? [Math.floor((up + half(step) * high) / high), step]
        : [line, Math.floor((x - half(line) * wide) / wide)];
    }
  };
}

/** What stands in an object layer. */
export interface MapObject extends Spot, SkinSize {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  /** Where the file has it: `offset` in Cocos. In a map of diamonds that is another place than `x` and `y`. */
  readonly offset: Spot;
  readonly rotation: number;
  /** The tile that it shows, or 0. */
  readonly tile: number;
  /** The corners of a shape, from `x` and `y` and downwards. */
  readonly points: readonly Spot[];
  readonly properties: Properties;
  /** What is seen of it: a tile, or words. A shape is not seen. */
  readonly view: SkinBox | undefined;
}
export interface MapLayer extends SkinBox {
  readonly properties: Properties;
  /** The colour that its tiles, or its picture, are multiplied by. */
  tint: number;
  /** The number of the tile in a cell, counted from 1 through all tilesets as in Tiled, or 0. */
  at(column: number, row: number): number;
  /** Puts another tile into a cell, or takes it out with 0. */
  put(column: number, row: number, tile: number): void;
  /**
   * Those parts of the layer that stand among its tiles, and not over all of them. Tiles that are drawn later than the one at
   * the point of a part lie over it: `layer.among.add(hero)`, which goes on while it walks.
   */
  readonly among: Set<SkinBox>;
  readonly objects: readonly MapObject[];
}
export interface Tilemap extends SkinBox {
  readonly file: MapFile;
  readonly properties: Properties;
  /** From the lowest to the highest. */
  readonly layers: readonly MapLayer[];
  layer(name: string): MapLayer;
  /** The upper left corner of a cell. */
  placeOf(column: number, row: number): Spot;
  /** What the file says of a tile. */
  tileOf(tile: number): { readonly type: string; readonly properties: Properties };
}
/** Layers of different sizes have the `pivot` in common, or their middle unless it is given. */
export interface TilemapOptions extends SkinPartOptions, Standing {
  readonly map: LoadedMap;
}

/** A tile that moves, which of its pictures it shows, and for how long already. */
interface Film {
  readonly frames: readonly { readonly tile: number; readonly seconds: number }[];
  at: number;
  passed: number;
}
/** Cells of a layer that are drawn as one, while they can be seen. */
interface Piece {
  readonly cells: readonly number[];
  readonly area: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  view?: Sprite;
  isStale: boolean;
  hasFilms: boolean;
}
/** Of tiles that fill their cells and no more, so many rows and columns are a piece. Others are drawn line by line. */
const [BLOCK, STRETCH] = [16, 32],
  /** A map of no more tiles is drawn whole, wherever it is. */
  FEW = 4096;

/** Puts a map into a box. It moves with the frame, and rests while it is hidden. */
export function tilemap(ui: SkinUi, frame: Frame, options: TilemapOptions): Tilemap {
  const { map, pivot, ...place } = options,
    [across, down] = pivot ?? [0.5, 0.5],
    { file, art } = map,
    { tilewidth, tileheight, tilesets, renderorder = 'right-down' } = file,
    isDiamond = file.orientation === 'isometric',
    cutOf = cutsOf(map),
    lattice = latticeOf(file),
    films = new Map<number, Film>(
      tilesets.flatMap(({ firstgid, tiles = [] }) =>
        tiles.flatMap(({ id, animation }) => {
          const frames = animation?.map(({ tileid, duration }) => ({
            tile: firstgid + tileid,
            seconds: duration / 1000
          }));
          return frames?.length ? [[firstgid + id, { frames, at: 0, passed: 0 }]] : [];
        })
      )
    ),
    /** What a tile shows now. */
    shownBy = (tile: number): Cut | undefined => {
      const film = films.get(numberOf(tile));
      return cutOf(film === undefined ? tile : film.frames[film.at]!.tile);
    },
    sizes = tilesets.flatMap(({ tilewidth: w, tileheight: h, tileoffset: { x, y } = { x: 0, y: 0 }, tiles = [] }) => [
      { w, h, x, y },
      ...tiles.map(({ width, height, imagewidth, imageheight }) => ({
        ...{ w: width ?? imagewidth ?? w, h: height ?? imageheight ?? h, x, y }
      }))
    ]),
    areApart =
      file.orientation === 'orthogonal' &&
      sizes.every(({ w, h, x, y }) => w <= tilewidth && h <= tileheight && x === 0 && y === 0),
    /** How far a tile may reach out of its cell. */
    reach = Math.max(
      tilewidth,
      tileheight,
      ...sizes.map(({ w, h, x, y }) => Math.max(w + Math.abs(x), h + Math.abs(y)))
    ),
    // A line comes after another one, and a cell after another one of its line, as the map says.
    [lineWay, stepWay] = [renderorder.endsWith('up') ? 1 : -1, renderorder.startsWith('left') ? -1 : 1],
    turns: ((changed: ReadonlySet<number>) => void)[] = [],
    /** Shows what the objects have that moves. */
    moving: (() => void)[] = [],
    /** How large a layer is. */
    sizeOf = (told: LayerFile): SkinSize => {
      if (told.type === 'tilelayer') return latticeOf(file, told.width, told.height).size;
      if (told.type === 'imagelayer') return art[slotOf(told) ?? '']?.value ?? { width: 0, height: 0 };
      if (file.orientation !== 'hexagonal') return lattice.size;
      const { width, height, hexsidelength: side = 0, staggeraxis } = file,
        half = (one: number, count: number): number => (one + side) * Math.floor(count / 2) + one * (count % 2);
      return staggeraxis === 'x'
        ? { width: half(tilewidth, width), height: tileheight * (height + 0.5) }
        : { width: tilewidth * (width + 0.5), height: half(tileheight, height) };
    },
    // Cocos leaves out what lies in groups of layers.
    all = file.layers.filter(one => one.type !== 'group'),
    whole = {
      width: Math.max(0, ...all.map(one => sizeOf(one).width)),
      height: Math.max(0, ...all.map(one => sizeOf(one).height))
    },
    box = ui.box({ ...place, ...(pivot && { anchor: [across * whole.width, down * whole.height] }) });
  let count = 0;

  /** The part of a layer that is on the screen, and an eighth more on each side. */
  function seenOf(layer: SkinBox): Piece['area'] {
    const { x, y, width, height } = ui.game.screen;
    try {
      const corners = [-0.125, 1.125].flatMap(u =>
          [-0.125, 1.125].map(v => {
            const at = ui.game.toStage(x + u * width, y + v * height);
            return layer.globalToLocal(at.x, at.y);
          })
        ),
        [xs, ys] = [corners.map(one => one.x), corners.map(one => one.y)];
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    } catch {
      // What is scaled to nothing has no part on the screen.
      return { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    }
  }

  function tileLayer(
    layer: SkinBox,
    told: LayerFile,
    layerTint: number
  ): Pick<MapLayer, 'at' | 'put' | 'among'> & { paint(tint: number): void } {
    const { width: columns, height: rows, data = [], offsetx = 0, offsety = 0 } = { ...file, ...told },
      { cornerOf, rankOf, rankAt } = latticeOf(file, columns, rows),
      cells = Uint32Array.from({ length: columns * rows }, (_, i) => data[i] ?? 0),
      rankOfCell = (cell: number): Rank => rankOf(cell % columns, Math.floor(cell / columns)),
      among = new Set<SkinBox>(),
      /** Where each of those is. */
      places = new Map<SkinBox, string>(),
      /** The cells of each line in their order, once they are drawn line by line. */
      lines = new Map<number, number[]>(),
      pieces = new Map<number, Piece[]>(),
      pieceOf = new Map<number, Piece>();
    let tint = layerTint,
      isInOrder = false;
    /** The last line that has a tile, and the last place in a line that has one, as Cocos finds them cell by cell. */
    const last: [number, number] = [-1, -1],
      reaches = (cell: number): void =>
        rankOfCell(cell).forEach((one, i) => {
          if (last[i]! < one) last[i] = one + Number(isDiamond);
        });
    count += cells.reduce((sum, tile) => sum + Number(tile !== 0), 0);
    for (const [cell, tile] of cells.entries()) if (cutOf(tile) !== undefined) reaches(cell);

    function piece(all: readonly number[]): Piece {
      const corners = all.map(cell => cornerOf(cell % columns, Math.floor(cell / columns))),
        [xs, ys] = [corners.map(one => one.x + offsetx), corners.map(one => one.y + offsety)],
        made = {
          cells: all,
          area: {
            ...{ left: Math.min(...xs) - reach, top: Math.min(...ys) - reach },
            ...{ right: Math.max(...xs) + reach, bottom: Math.max(...ys) + reach }
          },
          ...{ isStale: true, hasFilms: false }
        };
      for (const cell of all) pieceOf.set(cell, made);
      return made;
    }
    /** Cuts a line into pieces, and also where something stands in it. */
    function cut(line: number): void {
      for (const { view } of pieces.get(line) ?? []) view?.dispose();
      const all = lines.get(line)!,
        standing = [...places.values()].map(one => one.split(' ').map(Number)).filter(([at]) => at === line),
        ends = new Set(
          standing
            .map(([, step]) => all.findIndex(cell => (rankOfCell(cell)[1] - step!) * stepWay >= 0))
            .filter(i => i > 0)
        ),
        made: Piece[] = [];
      for (let i = 0, from = 0; i <= all.length; i++) {
        if (i !== all.length && !ends.has(i) && i - from < STRETCH) continue;
        if (i > from) made.push(piece(all.slice(from, i)));
        from = i;
      }
      pieces.set(line, made);
    }
    /** Makes the pieces: blocks of tiles that may be drawn in any order, or lines. */
    function divide(inOrder: boolean): void {
      for (const { view } of [...pieces.values()].flat()) view?.dispose();
      pieces.clear();
      isInOrder = inOrder;
      if (inOrder) {
        for (const cell of cells.keys()) {
          const [line] = rankOfCell(cell),
            all = lines.get(line);
          if (all === undefined) lines.set(line, [cell]);
          else all.push(cell);
        }
        for (const [line, all] of lines) {
          all.sort((a, b) => (rankOfCell(a)[1] - rankOfCell(b)[1]) * stepWay);
          cut(line);
        }
        return;
      }
      const blocks = new Map<number, number[]>();
      for (const cell of cells.keys()) {
        const name = Math.floor(cell / columns / BLOCK) * columns + Math.floor((cell % columns) / BLOCK),
          all = blocks.get(name);
        if (all === undefined) blocks.set(name, [cell]);
        else all.push(cell);
      }
      for (const [name, all] of blocks) pieces.set(name, [piece(all)]);
    }
    function redraw(one: Piece): void {
      const quads = one.cells.flatMap(cell => {
        const tile = cells[cell]!,
          shown = shownBy(tile);
        if (shown === undefined) return [];
        const { x, y } = cornerOf(cell % columns, Math.floor(cell / columns)),
          { offset } = shown;
        return [quadOf(shown, tile, x + offsetx + offset.x, y + offsety + offset.y - shown.height)];
      });
      one.isStale = false;
      one.hasFilms = one.cells.some(cell => films.has(numberOf(cells[cell]!)));
      draw(one.view!, quads, tint, !isInOrder);
    }
    /** Puts what is drawn, and what stands among it, one after the other below all else in the layer. */
    function arrange(): void {
      let i = 0;
      const next = (node: DisplayObject): void => {
          if (node.parent !== layer) layer.addChildAt(node, i);
          else if (layer.getChildAt(i) !== node) layer.setChildIndex(node, i);
          i++;
        },
        // Those of one cell in the order in which they came.
        standing = [...places].map(([part, at]) => ({ part, at: at.split(' ').map(Number) as [number, number] })),
        order = isInOrder ? [...pieces.keys()].sort((a, b) => (a - b) * lineWay) : [...pieces.keys()],
        isBefore = ([line, step]: Rank, [otherLine, otherStep]: Rank): boolean =>
          line === otherLine ? (step - otherStep) * stepWay <= 0 : (line - otherLine) * lineWay < 0,
        waiting = standing.sort((a, b) => (a.at[0] - b.at[0]) * lineWay || (a.at[1] - b.at[1]) * stepWay);
      for (const line of order)
        for (const { cells, view } of pieces.get(line)!) {
          while (waiting.length > 0 && isBefore(waiting[0]!.at, rankOfCell(cells[0]!))) next(waiting.shift()!.part);
          if (view !== undefined) next(view);
        }
      for (const { part } of waiting) next(part);
    }
    /** Looks where they stand, and whether one has come to another cell. */
    function follow(): boolean {
      const [before, now] = [new Map(places), new Map<SkinBox, string>()];
      for (const part of among) {
        if (part.isDisposed || part.parent !== layer) {
          among.delete(part);
          continue;
        }
        const { x, y, width, height } = part.frame(),
          [atX, atY] = part.spot.anchor ? [part.x, part.y] : [x + width / 2, y + height / 2],
          at = rankAt(atX, atY);
        // What walks past the last tile stands there, as in Cocos.
        now.set(part, at.map((one, i) => Math.max(0, Math.min(one, last[i]!))).join(' '));
      }
      if (now.size === before.size && [...now].every(([part, at]) => before.get(part) === at)) return false;
      places.clear();
      for (const [part, at] of now) places.set(part, at);
      const touched = new Set([...before.values(), ...now.values()].map(at => Number(at.split(' ')[0])));
      for (const line of touched) if (lines.has(line)) cut(line);
      return true;
    }

    divide(!areApart);
    turns.push(changed => {
      const isSeen = layer.visible;
      if (isSeen && among.size > 0 && !isInOrder) divide(true);
      let isOther = isSeen && (among.size > 0 || places.size > 0) && follow();
      const area = isSeen && count > FEW ? seenOf(layer) : undefined;
      for (const one of [...pieces.values()].flat()) {
        const { left, top, right, bottom } = one.area,
          isIn =
            isSeen &&
            (area === undefined || (right > area.left && left < area.right && bottom > area.top && top < area.bottom));
        if (!isIn) {
          // What cannot be seen is taken off, and not only hidden: hidden things count towards what a frame can hold.
          one.view?.dispose();
          delete one.view;
          continue;
        }
        if (one.view === undefined) {
          one.view = new Sprite();
          isOther = true;
        } else if (!one.isStale && !(one.hasFilms && changed.size > 0)) continue;
        redraw(one);
      }
      if (isOther) layer.together(arrange);
    });
    const cellOf = (column: number, row: number): number =>
      column >= 0 && row >= 0 && column < columns && row < rows ? Math.floor(row) * columns + Math.floor(column) : -1;
    return {
      among,
      at: (column, row) => numberOf(cells[cellOf(column, row)] ?? 0),
      put(column, row, tile) {
        const cell = cellOf(column, row);
        if (cell < 0 || cells[cell] === tile >>> 0) return;
        // As in Cocos, one that has no picture leaves the cell empty.
        const next = cutOf(tile) === undefined ? 0 : tile >>> 0;
        count += Number(next !== 0) - Number(cells[cell] !== 0);
        cells[cell] = next;
        if (next !== 0) reaches(cell);
        pieceOf.get(cell)!.isStale = true;
      },
      paint(next) {
        tint = next;
        for (const one of [...pieces.values()].flat()) one.isStale = true;
      }
    };
  }

  function objectOf(layer: SkinBox, one: ObjectFile, tint: number, alpha: number): MapObject {
    const { id = 0, name = '', type = '', x: fileX, y: fileY, rotation = 0, visible = true, gid: tile = 0, text } = one,
      shown = tile === 0 ? undefined : shownBy(tile),
      size = { width: one.width || (shown?.width ?? 0), height: one.height || (shown?.height ?? 0) },
      // In a map of diamonds, a place of the file is counted along the sides of the cells.
      [x, y] = isDiamond
        ? [
            ((file.height + (fileX - fileY) / tileheight) * tilewidth) / 2,
            ((fileX + fileY) * lattice.size.height) / ((file.width + file.height) * tileheight)
          ]
        : [fileX, fileY],
      where = { in: layer, x, y, ...size, rotation, visible, alpha };
    let view: SkinBox | undefined;
    if (text !== undefined)
      view = label(ui, {
        ...{ ...where, name: `text${id}`, anchor: [0, 0], text: text.text ?? '', color: tint, overflow: 'shrink' },
        ...{ size: Number(text.pixelsize ?? 16), lineHeight: size.height },
        align: text.halign === 'center' || text.halign === 'right' ? text.halign : 'left',
        verticalAlign: text.valign === 'center' ? 'middle' : text.valign === 'bottom' ? 'bottom' : 'top'
      });
    else if (shown !== undefined) {
      const { offset } = shown,
        on = new Sprite();
      view = ui.box({
        ...{ ...where, name: `img${id}` },
        anchor: [(isDiamond ? size.width / 2 : 0) + offset.x, size.height - offset.y]
      });
      view.addChildAt(on, 0);
      let last: Cut | undefined;
      const show = (): void => {
        const now = shownBy(tile);
        if (now === undefined || now === last || on.isDisposed) return;
        // It is turned over from side to side or upside down, but never across.
        draw(on, [quadOf(now, tile & ~ACROSS, 0, 0, size, 0)], tint);
        last = now;
      };
      show();
      if (films.has(numberOf(tile))) moving.push(show);
    }
    const points = one.polygon ?? one.polyline ?? [];
    return {
      ...{ id, name, type, x, y, ...size, offset: { x: fileX, y: fileY } },
      ...{ rotation, tile, points, properties: propertiesOf(one), view }
    };
  }
  function layerOf(told: LayerFile): MapLayer {
    const { name = '', visible = true, offsetx = 0, offsety = 0, objects = [] } = told,
      { width, height } = sizeOf(told),
      properties = propertiesOf(told),
      nothing = { at: () => 0, put: () => undefined, among: new Set<SkinBox>(), objects: [] };
    let { tint, alpha } = colourOf(told.tintcolor, told.opacity ?? 1);
    if (told.type === 'imagelayer') {
      const shown = picture(ui, {
        ...{ in: box, name, visible, alpha, tint, width, height, pivot: [0.5, 0.5] },
        ...{ picture: art[slotOf(told) ?? ''], x: offsetx + width / 2, y: offsety + height / 2 }
      });
      return Object.assign(shown, { ...nothing, properties }) as unknown as MapLayer;
    }
    if (told.type === 'objectgroup') {
      const layer = ui.box({
          ...{ in: box, name, visible, width, height, anchor: [width / 2, height / 2] },
          ...{ x: offsetx + width / 2, y: offsety + height / 2 }
        }),
        // Unless the map says otherwise, those further down lie over the others.
        inOrder = told.draworder === 'index' ? objects : [...objects].sort((a, b) => a.y - b.y);
      return Object.assign(layer, {
        ...{ ...nothing, properties, tint },
        objects: inOrder.map(one => objectOf(layer, one, tint, alpha))
      });
    }
    const layer = ui.box({
        ...{ in: box, name, visible, alpha, width, height, anchor: [width * across, height * down] },
        ...{ x: whole.width * across, y: whole.height * down }
      }),
      { paint, ...cells } = tileLayer(layer, told, tint);
    return Object.defineProperty(Object.assign(layer, { ...cells, properties, objects: [] }), 'tint', {
      get: () => tint,
      set(next: number) {
        if (next !== tint) paint((tint = next));
      }
    }) as unknown as MapLayer;
  }

  box.natural(whole);
  const layers = all.map(layerOf),
    turn = (seconds: number): void => {
      const changed = new Set<number>();
      for (const [tile, film] of films) {
        film.passed += seconds;
        if (film.passed <= film.frames[film.at]!.seconds) continue;
        film.passed = 0;
        film.at = (film.at + 1) % film.frames.length;
        changed.add(tile);
      }
      for (const one of turns) one(changed);
    };
  // It has its turn after all others, which may move it.
  frame.add(
    {
      order: Infinity,
      start: () => turns.forEach(one => one(new Set())),
      update: () => moving.forEach(show => show()),
      lateUpdate: turn
    },
    box
  );
  return Object.assign(box, {
    file,
    properties: propertiesOf(file),
    layers,
    layer(name: string): MapLayer {
      const found = layers.find(one => one.name === name);
      if (found === undefined) throw new Error(`The map has no layer called ${name}.`);
      return found;
    },
    placeOf(column: number, row: number): Spot {
      const { x, y } = lattice.cornerOf(column, row);
      return { x, y: y - tileheight };
    },
    tileOf(tile: number): { type: string; properties: Properties } {
      const set = tilesets.filter(one => one.firstgid <= numberOf(tile)).at(-1),
        told = set?.tiles?.find(one => one.id === numberOf(tile) - set.firstgid);
      return { type: told?.type ?? '', properties: propertiesOf(told) };
    }
  });
}

/** A colour of Tiled, `#rrggbb` or `#aarrggbb`, and how much of something is seen. */
function colourOf(text: string | undefined, opacity: number): { readonly tint: number; readonly alpha: number } {
  const value = Number.parseInt((text ?? '').replace('#', ''), 16);
  return Number.isNaN(value)
    ? { tint: 0xffffff, alpha: opacity }
    : { tint: value & 0xffffff, alpha: opacity * (text!.length > 7 ? (value >>> 24) / 255 : 1) };
}
