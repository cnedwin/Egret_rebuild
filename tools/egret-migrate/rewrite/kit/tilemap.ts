// Maps of Tiled, drawn as the `tiled` library of Egret 5 draws them: square, diamond and hexagonal cells, tiles that
// move, objects and pictures. A map is a file in the JSON form of Tiled, and what is changed there is changed in the game.
// What has a picture tells its slot in the property `slot`. Without one it is the name of the file, as `cave_png`.
import { Mesh2D, Sprite, createTexturedGeometry2D, type DisplayObject, type PlayGame } from '@egret/2d';
import { repeat } from './motion.ts';
import { look, type Art } from './picture.ts';

type Value = string | number | boolean;
interface Told {
  readonly properties?: readonly { readonly name: string; readonly value: Value }[];
}
interface Spot {
  readonly x: number;
  readonly y: number;
}
interface TileFile extends Told {
  readonly id: number;
  readonly type?: string;
  readonly image?: string;
  readonly animation?: readonly { readonly tileid: number; readonly duration: number }[];
}
interface TilesetFile {
  readonly firstgid: number;
  readonly name?: string;
  readonly tilewidth: number;
  readonly tileheight: number;
  readonly columns?: number;
  readonly spacing?: number;
  readonly margin?: number;
  readonly tileoffset?: Spot;
  /** One picture for all tiles, or one for each in `tiles`. */
  readonly image?: string;
  readonly tiles?: readonly TileFile[];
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
  readonly ellipse?: boolean;
  readonly polygon?: readonly Spot[];
  readonly polyline?: readonly Spot[];
}
interface LayerFile extends Told {
  readonly type: string;
  readonly name?: string;
  readonly opacity?: number;
  readonly visible?: boolean;
  readonly x?: number;
  readonly y?: number;
  readonly data?: readonly number[];
  readonly color?: string;
  readonly objects?: readonly ObjectFile[];
  readonly image?: string;
}
/** A map as its file has it. */
export interface MapFile extends Told {
  readonly orientation: string;
  readonly width: number;
  readonly height: number;
  readonly tilewidth: number;
  readonly tileheight: number;
  readonly hexsidelength?: number;
  readonly staggeraxis?: string;
  readonly staggerindex?: string;
  /** Not drawn here, and in Egret 5 only after `showHideBackground(true)`. */
  readonly backgroundcolor?: string;
  readonly tilesets: readonly TilesetFile[];
  readonly layers: readonly LayerFile[];
}
type Properties = Readonly<Record<string, Value>>;
const propertiesOf = ({ properties = [] }: Told = {}): Properties =>
    Object.fromEntries(properties.map(({ name, value }) => [name, value])),
  /** The slot of what has a picture, and nothing for all else. */
  slotOf = (one: (Told & { readonly image?: string }) | undefined): string | undefined =>
    one?.image && String(propertiesOf(one).slot ?? one.image.replace(/^.*\//, '').replaceAll('.', '_'));

/** A map with its pictures. */
export interface Tiles {
  readonly file: MapFile;
  /** By slot. */
  readonly art: Readonly<Record<string, Art>>;
}
/** Reads a map and its pictures: `await loadTiles(ui, wing.asset('cave_tmx'))`. */
export async function loadTiles(
  ui: { load(names: readonly string[]): Promise<unknown>; readonly pictures: { art(name: string): Art | undefined } },
  url: string | null
): Promise<Tiles> {
  const response = url === null ? undefined : await fetch(url);
  if (!response?.ok) throw new Error(`The map ${url} was not loaded: ${response?.status ?? 'is its slot filled?'}`);
  const file = (await response.json()) as MapFile,
    pictured = [...file.tilesets.flatMap(set => [set, ...(set.tiles ?? [])]), ...file.layers],
    names = [...new Set(pictured.flatMap(one => slotOf(one) ?? []))];
  await ui.load(names);
  return { file, art: Object.fromEntries(names.map(name => [name, ui.pictures.art(name)!])) };
}

/** What stands in an object layer. Its numbers are those of the file. */
export interface MapObject {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  /** The tile that it shows, or 0. */
  readonly tile: number;
  /** The corners of a shape, from `x` and `y`. */
  readonly points: readonly Spot[];
  readonly properties: Properties;
  /** What is seen of it, to move, to hide or to remove. */
  readonly view: Sprite;
}
export interface MapLayer {
  readonly name: string;
  readonly properties: Properties;
  /** All of the layer, to hide or to fade. */
  readonly view: Sprite;
  /** The number of the tile in a cell, counted from 1 through all tilesets as in Tiled. It is 0 where there is none. */
  at(column: number, row: number): number;
  /** Puts another tile into a cell, or takes it out with 0. It is seen from the next frame on. */
  set(column: number, row: number, tile: number): void;
  readonly objects: readonly MapObject[];
}
export interface Tilemap {
  /** Move, scale and remove this. */
  readonly view: Sprite;
  readonly file: MapFile;
  readonly properties: Properties;
  /** From the lowest to the highest. */
  readonly layers: readonly MapLayer[];
  layer(name: string): MapLayer;
  /** The cell at a place of `view`. It may lie outside of the map. */
  cellAt(x: number, y: number): { readonly column: number; readonly row: number };
  /** The upper left corner of a cell in `view`. */
  placeOf(column: number, row: number): Spot;
  /** What the file says of a tile: what it is, and its properties. */
  tileOf(tile: number): { readonly tileset: string; readonly id: number; readonly type: string; readonly properties: Properties };
}
export interface TilemapOptions {
  readonly tiles: Tiles;
  readonly x?: number;
  readonly y?: number;
  /** `game.ui` unless given. */
  readonly layer?: Sprite;
}

/** The bits of a tile that is turned over: to the side, and upside down. The third turns by a quarter, which Egret 5 did not. */
const [ASIDE, DOWN, BITS] = [0x80000000, 0x40000000, 0xe0000000],
  numberOf = (tile: number): number => (tile & ~BITS) >>> 0,
  /** A part of a layer is so many cells wide and high. It is drawn as one, where it can be seen. */
  PART = 16,
  /** A map of fewer tiles is always drawn whole. */
  FEW = 4096;
/** A tile that moves, with the picture that it shows now and since when. */
interface Film {
  readonly frames: NonNullable<TileFile['animation']>;
  readonly first: number;
  at: number;
  since: number;
}
interface Quad {
  readonly art: Art;
  readonly corners: readonly number[];
  readonly uvs: readonly number[];
}
interface Part {
  readonly view: Sprite;
  /** Where its cells begin and end. */
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  readonly cells: number[];
  /** What it draws, when something has changed. */
  readonly quads: () => Quad[];
  stale: boolean;
}

/** Draws quads one after another. Where none lies on another, all of one picture go together. */
function draw(on: Sprite, quads: readonly Quad[], areApart = true): void {
  while (on.numChildren > 0) on.getChildAt(0).dispose();
  const groups: Quad[][] = [];
  for (const quad of quads) {
    const group = areApart ? groups.find(one => one[0]!.art === quad.art) : groups.at(-1);
    if (group?.[0]!.art === quad.art) group.push(quad);
    else groups.push([quad]);
  }
  for (const group of groups) {
    const geometry = createTexturedGeometry2D({
      positions: Float64Array.from(group.flatMap(one => one.corners)),
      uvs: Float64Array.from(group.flatMap(one => one.uvs)),
      lightColors: new Float64Array(group.length * 16).fill(1),
      indices: Uint32Array.from(group.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map(corner => i * 4 + corner)))
    });
    on.addChild(new Mesh2D(group[0]!.art, geometry));
  }
}

/** Puts a map on the stage. */
export function tilemap(game: PlayGame, options: TilemapOptions): Tilemap {
  const { tiles, layer = game.ui } = options,
    { file, art } = tiles,
    { orientation, width, height, tilewidth, tileheight, tilesets } = file,
    view = layer.addChild(new Sprite()),
    isSquare = orientation === 'orthogonal',
    isDiamond = orientation === 'isometric',
    // Of hexagons, every second row or column is moved by half a cell.
    { hexsidelength: side = 0, staggerindex } = file,
    inColumns = file.staggeraxis === 'x',
    across = inColumns ? (tilewidth + side) / 2 : tilewidth,
    down = inColumns ? tileheight : (tileheight + side) / 2,
    shift = (line: number): number => ((line & 1) === (staggerindex === 'even' ? 0 : 1) ? 0.5 : 0),
    placeOf = (column: number, row: number): Spot =>
      isSquare
        ? { x: column * tilewidth, y: row * tileheight }
        : isDiamond
          ? { x: ((column - row + width - 1) * tilewidth) / 2, y: ((column + row) * tileheight) / 2 }
          : {
              x: column * across + (inColumns ? 0 : shift(row) * tilewidth),
              y: row * down + (inColumns ? shift(column) * tileheight : 0)
            };

  /** The tileset of a tile, its number there, and what the file says of it. */
  const known = new Map<number, { readonly set?: TilesetFile; readonly id: number; readonly said?: TileFile }>();
  function find(tile: number): { readonly set?: TilesetFile; readonly id: number; readonly said?: TileFile } {
    const number = numberOf(tile),
      before = known.get(number);
    if (before !== undefined) return before;
    const set = tilesets.filter(one => one.firstgid <= number).at(-1),
      id = number - (set?.firstgid ?? 0),
      found = { set, id, said: set?.tiles?.find(one => one.id === id) };
    known.set(number, found);
    return found;
  }
  /** A tile that stands on a place with its lower left corner, cut out of its picture as Tiled cuts it. */
  function quadOf(tile: number, left: number, bottom: number): Quad[] {
    const { set, id, said } = find(tile),
      single = slotOf(said),
      picture = art[single ?? slotOf(set) ?? ''];
    if (set === undefined || picture === undefined) return [];
    const { tilewidth: w, tileheight: h, spacing = 0, margin = 0, tileoffset = { x: 0, y: 0 } } = set,
      { width: wide, height: high } = picture.value,
      columns = set.columns || Math.max(1, Math.floor((wide - margin + spacing) / (w + spacing))),
      [u, v] =
        single === undefined
          ? [margin + (id % columns) * (w + spacing), margin + Math.floor(id / columns) * (h + spacing)]
          : [0, 0],
      // What lies outside of the picture is not there.
      [cutX, cutY] = [Math.max(0, u + w - wide), Math.max(0, v + h - high)];
    if (cutX >= w || cutY >= h) return [];
    const [aside, over] = [(tile & ASIDE) !== 0, (tile & DOWN) !== 0],
      x = left + tileoffset.x + (aside ? cutX : 0),
      y = bottom + tileoffset.y - h + (over ? cutY : 0),
      [x1, y1] = [x + w - cutX, y + h - cutY],
      ends = [u / wide, (u + w - cutX) / wide],
      sides = [v / high, (v + h - cutY) / high],
      [u0, u1] = aside ? ends.reverse() : ends,
      [v0, v1] = over ? sides.reverse() : sides;
    return [{ art: picture, corners: [x, y, x1, y, x1, y1, x, y1], uvs: [u0!, v0!, u1!, v0!, u1!, v1!, u0!, v1!] }];
  }

  // Tiles that move. As in Egret 5, each picture stays until the time of the next one has passed.
  const now = (): number => Math.floor(game.engine.clock.elapsedSeconds * 1000 + 0.001),
    films = new Map<number, Film>(
      tilesets.flatMap(set =>
        (set.tiles ?? []).flatMap(({ id, animation: frames = [] }) =>
          frames.length > 0 ? [[set.firstgid + id, { frames, first: set.firstgid, at: 0, since: now() }]] : []
        )
      )
    ),
    // Tiles that fill their cells and no more can be drawn in any order.
    areApart =
      isSquare &&
      tilesets.every(one => one.tilewidth <= tilewidth && one.tileheight <= tileheight && one.tileoffset === undefined),
    /** How far a tile may reach out of its cell. */
    reach = Math.max(
      ...tilesets.flatMap(({ tilewidth: w, tileheight: h, tileoffset: { x, y } = { x: 0, y: 0 } }) => [
        w + Math.abs(x),
        h + tileheight + Math.abs(y)
      ]),
      tilewidth
    ),
    parts: Part[] = [],
    moving: Part[] = [];
  let count = 0;

  function tileLayer(on: Sprite, data: readonly number[]): Pick<MapLayer, 'at' | 'set'> {
    const cells = new Uint32Array(width * height),
      placeOfCell = (cell: number): Spot => placeOf(cell % width, Math.floor(cell / width)),
      // Tiles are drawn row after row, and those of diamonds from the back to the front. What moves lies on the others.
      rowOf = (cell: number): number => Math.floor(cell / width) + (isDiamond ? cell % width : 0),
      order = [...cells.keys()].sort((a, b) => rowOf(a) - rowOf(b) || (a % width) - (b % width)),
      stands = on.addChild(new Sprite()),
      moves = on.addChild(new Sprite()),
      byName = new Map<string, Part[]>(),
      byCell = new Map<number, Part[]>();
    cells.set(data.slice(0, cells.length));
    const quadsOf = (cells: readonly number[], areMoving: boolean): Quad[] =>
      cells.flatMap(cell => {
        const tile = tileIn(cell),
          film = films.get(numberOf(tile)),
          { x, y } = placeOfCell(cell);
        if (tile === 0 || (film !== undefined) !== areMoving) return [];
        return quadOf(film === undefined ? tile : film.first + film.frames[film.at]!.tileid, x, y + tileheight);
      });
    const tileIn = (cell: number): number => cells[cell] ?? 0;
    for (const cell of order) {
      const row = rowOf(cell),
        name = `${areApart ? Math.floor(row / PART) : row} ${Math.floor((cell % width) / PART)}`,
        { x, y } = placeOfCell(cell);
      let here = byName.get(name);
      if (here === undefined) {
        here = (films.size > 0 ? [stands, moves] : [stands]).map((under, i) => {
          const cells: number[] = [],
            quads = (): Quad[] => quadsOf(cells, i === 1);
          return { view: under.addChild(new Sprite()), from: { x, y }, to: { x, y }, cells, quads, stale: true };
        });
        byName.set(name, here);
        parts.push(...here);
        moving.push(...here.slice(1));
      }
      byCell.set(cell, here);
      if (tileIn(cell) !== 0) count++;
      for (const { cells, from, to } of here) {
        cells.push(cell);
        [from.x, from.y, to.x, to.y] = [Math.min(from.x, x), Math.min(from.y, y), Math.max(to.x, x), Math.max(to.y, y)];
      }
    }
    const cellOf = (column: number, row: number): number =>
      column >= 0 && row >= 0 && column < width && row < height ? row * width + column : -1;
    return {
      at: (column, row) => numberOf(tileIn(cellOf(column, row))),
      set(column, row, tile) {
        const cell = cellOf(column, row);
        if (cell < 0) return;
        count += Number(tile !== 0) - Number(tileIn(cell) !== 0);
        cells[cell] = tile;
        for (const part of byCell.get(cell)!) part.stale = true;
      }
    };
  }
  /** The part of the map that is on the screen, and an eighth more on each side, for a map that is moved. */
  function seen(): { left: number; top: number; right: number; bottom: number } {
    // What is scaled to nothing, as a window that opens, has no part on the screen, and no place in it can be asked for.
    for (let node: DisplayObject | undefined = view; node !== undefined; node = node.parent)
      if (node.scaleX === 0 || node.scaleY === 0) return { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const { x, y, width, height } = game.screen,
      corners = [-0.125, 1.125].flatMap(u =>
        [-0.125, 1.125].map(v => {
          const at = game.toStage(x + u * width, y + v * height);
          return view.globalToLocal(at.x, at.y);
        })
      ),
      [xs, ys] = [corners.map(one => one.x), corners.map(one => one.y)];
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  function refresh(): void {
    const time = now();
    for (const film of films.values()) {
      const next = (film.at + 1) % film.frames.length;
      if (time - film.since <= film.frames[next]!.duration) continue;
      [film.at, film.since] = [next, time];
      for (const part of moving) part.stale = true;
    }
    const box = count > FEW ? seen() : undefined;
    for (const part of parts) {
      const { from, to } = part,
        isSeen =
          box === undefined ||
          (to.x + reach > box.left && from.x - reach < box.right && to.y + reach > box.top && from.y - reach < box.bottom);
      // What has left the screen is taken off, and not only hidden: hidden things count towards what a frame can hold.
      if (isSeen ? !part.stale : part.view.numChildren === 0) continue;
      part.stale = !isSeen;
      draw(part.view, isSeen ? part.quads() : [], areApart);
    }
  }

  function objectOf(on: Sprite, one: ObjectFile, colour: number): MapObject {
    const { id = 0, name = '', type = '', x, y, width = 0, height = 0, rotation = 0, visible = true, gid: tile = 0 } = one,
      points = one.polygon ?? one.polyline ?? [],
      // Egret 5 leaves lines open: that of a box has no left side.
      box = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => ({ x: x!, y: y! })),
      node = on.addChild(new Sprite());
    Object.assign(node, { x, y, rotation, visible });
    if (tile !== 0) draw(node, quadOf(tile, 0, 0));
    else {
      const shape = node.addChild(new Sprite()),
        pen = shape.graphics.lineStyle(2, colour).beginFill(colour, 0.2);
      if (one.ellipse) pen.drawEllipse(0, 0, width, height);
      else (points.length > 0 ? points : box).forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
      pen.endFill();
      if (isDiamond) Object.assign(shape, { rotation: 45, scaleX: Math.SQRT1_2, scaleY: Math.SQRT1_2 });
    }
    return { id, name, type, x, y, width, height, rotation, tile, points, properties: propertiesOf(one), view: node };
  }
  function layerOf(one: LayerFile): MapLayer {
    const { name = '', opacity = 1, visible = true, data, objects = [], color = '', x = 0, y = 0 } = one,
      on = view.addChild(new Sprite()),
      cells = data === undefined ? { at: () => 0, set: () => {} } : tileLayer(on, data),
      picture = art[slotOf(one) ?? ''],
      colour = /[\da-f]{6}$/i.exec(color)?.[0] ?? 'a0a0a4';
    Object.assign(on, { alpha: opacity, visible });
    if (picture !== undefined) {
      // Egret 5 lays the picture into the corner of the map, and shows of it what lies right of and below its place.
      const { width: w, height: h } = picture.value,
        [left, top, dx, dy] = [Math.max(0, x), Math.max(0, y), Math.min(0, x), Math.min(0, y)],
        corners = [left + dx, top + dy, w + dx, top + dy, w + dx, h + dy, left + dx, h + dy];
      draw(on, [{ art: picture, corners, uvs: [left / w, top / h, 1, top / h, 1, 1, left / w, 1] }]);
    }
    return {
      ...{ name, view: on, properties: propertiesOf(one) },
      ...cells,
      objects: objects.map(each => objectOf(on, each, parseInt(colour, 16)))
    };
  }

  Object.assign(view, { x: options.x ?? 0, y: options.y ?? 0 });
  view.sharedMaterial = look();
  // Egret 5 leaves out what lies in groups of layers.
  const layers = file.layers.filter(one => one.type !== 'group').map(layerOf);
  refresh();
  repeat(game, { seconds: 0, owner: view, call: refresh });
  return {
    view,
    file,
    properties: propertiesOf(file),
    layers,
    layer(name) {
      const found = layers.find(one => one.name === name);
      if (found === undefined) throw new Error(`The map has no layer called ${name}.`);
      return found;
    },
    cellAt(x, y) {
      const [column, row] = [Math.floor(x / across), Math.floor(y / down)];
      if (isSquare) return { column: Math.floor(x / tilewidth), row: Math.floor(y / tileheight) };
      if (isDiamond) {
        const slant = x / tilewidth - width / 2;
        return { column: Math.floor(y / tileheight + slant), row: Math.floor(y / tileheight - slant) };
      }
      // The hexagon whose middle is nearest.
      const near = [-1, 0, 1].flatMap(c => [-1, 0, 1].map(r => ({ column: column + c, row: row + r }))),
        away = (one: { readonly column: number; readonly row: number }): number => {
          const place = placeOf(one.column, one.row);
          return Math.hypot(place.x + tilewidth / 2 - x, place.y + tileheight / 2 - y);
        };
      return near.reduce((best, one) => (away(one) < away(best) ? one : best));
    },
    placeOf,
    tileOf(tile) {
      const { set, id, said } = find(tile);
      return { tileset: set?.name ?? '', id, type: said?.type ?? '', properties: propertiesOf(said) };
    }
  };
}
