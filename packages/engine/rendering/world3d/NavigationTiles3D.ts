// SPDX-License-Identifier: Apache-2.0
// Navigation for large worlds. The walkable ground is kept as square tiles around
// the players: tiles are built as they come near and let go when they are left
// behind, and an obstacle put down or taken away rebuilds only the tiles it
// touches. Building and long searches run in a worker, or in short slices each
// frame where there is none, with the same results.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { Geometry3D, createGeometry3D } from './Geometry3D.js';
import { MassInstances3D } from './MassInstances3D.js';
import { Mesh3D } from './Mesh3D.js';
import type { NavPoint3D } from './Navigation3D.js';
import { Object3D } from './Object3D.js';
import type { HeightField3D } from './Terrain3D.js';
import { type NavBlockSource3D, type NavFieldSource3D, type NavTileConfig3D } from './navTileBuild3D.js';
import {
  NavTileCore3D,
  navClock3D,
  type NavPort3D,
  type NavReply3D,
  type NavRequest3D,
  type NavSourceMessage3D
} from './navTileCore3D.js';
import {
  NavTileStore3D,
  navTileKey3D,
  type NavFoundPath3D,
  type NavLinkRecord3D,
  type NavSearch3D
} from './navTileStore3D.js';

/** The most tiles, sources, connections and cells a side a tiled navigation mesh has. */
export const NAV_TILES3D_LIMITS = Object.freeze({
  maxTiles: 8192,
  maxSources: 262144,
  maxLinks: 4096,
  maxTileCells: 256
} as const);

/** A tiled navigation mesh to make: its tiles and cells, the body that walks on it, and where the work is done. */
export interface TiledNavMeshOptions3D {
  /** Side of a tile in world units; a whole number of cells. Defaults to 32. */
  readonly tileSize?: number;
  /** Side of a cell, the smallest detail kept. Defaults to 0.25. */
  readonly cellSize?: number;
  /** Radius of the bodies that walk here; the ground is drawn in by it. Defaults to 0.4. */
  readonly agentRadius?: number;
  /** Room a body needs overhead. Defaults to 1.8. */
  readonly agentHeight?: number;
  /** Highest step a body walks up or down. Defaults to 0.4. */
  readonly stepHeight?: number;
  /** Steepest walkable slope in radians. Defaults to 45 degrees. */
  readonly slopeLimit?: number;
  /** Tiles within this distance of a focus given to `update` are held. Defaults to Infinity: every tile with ground. */
  readonly loadRadius?: number;
  /** The most tiles held at once; the nearest are kept. Defaults to 1024. */
  readonly maxTiles?: number;
  /** Milliseconds `update` may use on the calling thread. Defaults to 0.5. */
  readonly frameBudgetMs?: number;
  /**
   * Answer every `requestPath` alike in every run: from the changes and the focus given before it, none given after it,
   * and all the ground near the focus. For rules played in fixed steps, replays and saved games. A path then waits
   * until the ground near the focus is built. Defaults to false.
   */
  readonly replayable?: boolean;
  /**
   * A worker that runs `serveNavigation3D(self)`. Without one the work is done in slices by `update`. It serves one
   * mesh at a time: give each mesh its own, or use it again after `dispose`.
   */
  readonly port?: NavPort3D;
  /** How long to wait for the worker's first answer, while updates run, before doing its work here. Defaults to 5000. */
  readonly portTimeoutMs?: number;
  /** Told when a tile could not be built or a request not carried out. */
  readonly onError?: (error: World3DError) => void;
}
/** An obstacle to put down: an upright box or cylinder, given by its middle. */
export interface NavObstacleOptions3D {
  readonly shape: 'box' | 'cylinder';
  /** The middle of the shape in the world. */
  readonly position: ArrayLike<number>;
  /** A box's width, height and depth. */
  readonly size?: ArrayLike<number>;
  /** A cylinder's radius and height. */
  readonly radius?: number;
  readonly height?: number;
  /** A box's turn about the vertical axis, in radians, as a node's `setEuler(0, yaw, 0)`. Defaults to 0. */
  readonly yaw?: number;
  /**
   * Whether its top can be walked on, as a platform's. Defaults to false. One no higher than a step above walkable
   * ground is walked over either way.
   */
  readonly walkable?: boolean;
}
/** Triangles or ground to add to a tiled navigation mesh. */
export interface NavSourceOptions3D {
  /** Where the geometry stands: a column-major 4 by 4 matrix such as `node.matrixWorld`. */
  readonly matrix?: ArrayLike<number>;
  /**
   * False for things that are only in the way, such as trees: their faces cannot be walked on, unless they lie no more
   * than a step above walkable ground. Defaults to true.
   */
  readonly walkable?: boolean;
}
/** Where a height field lies, and the height under which its ground cannot be walked. */
export interface NavFieldOptions3D {
  /** The middle of the field in the world. Defaults to the origin. */
  readonly position?: ArrayLike<number>;
  /** Ground lower than this world height is left out, as under water. */
  readonly minHeight?: number;
}
/** A connection to add between two places a body cannot walk between. */
export interface NavLinkOptions3D {
  readonly from: ArrayLike<number>;
  readonly to: ArrayLike<number>;
  /** What it is, for the game to pick an action by: 'jump', 'climb', 'ladder', 'teleport' or any word. */
  readonly type: string;
  /** Usable from `to` to `from` as well. Defaults to false. */
  readonly bidirectional?: boolean;
  /** The price of using it, in units of walking distance. Defaults to its length. */
  readonly cost?: number;
  /** The ability a body needs, looked up in a request's `abilities`. Defaults to `type`. */
  readonly ability?: string;
  /** How far each end may lie from the walkable ground, at most two tiles. Defaults to twice the agent's radius plus a cell. */
  readonly snapDistance?: number;
  readonly enabled?: boolean;
  readonly userData?: unknown;
}
/** How a path is found on a tiled navigation mesh. */
export interface NavTilePathOptions3D {
  /** Connections the body can use, by ability. Every connection when left out; none for an empty list. */
  readonly abilities?: readonly string[];
  /** How far the start and end may lie from the walkable ground. Defaults to 2, capped at two tiles. */
  readonly snapDistance?: number;
  /** Add points where the ground rises or falls between corners. Defaults to false. */
  readonly followSurface?: boolean;
}
/** A connection a path uses: it leaves the ground at `points[at]` and lands at `points[at + 1]`. */
export interface NavPathLink3D {
  readonly at: number;
  readonly link: NavLink3D;
  /** True when it is taken from its `to` end to its `from` end. */
  readonly reversed: boolean;
}
/** A path found on a tiled navigation mesh. */
export interface NavTilePath3D {
  readonly points: NavPoint3D[];
  /** False when the end could not be reached and the path stops at the nearest place that can. */
  readonly complete: boolean;
  /**
   * True when the end lies outside what is loaded and the path leads to where the ground, or a connection, goes on.
   * False when nothing that can be reached leads any farther, as at the end of the world.
   */
  readonly beyond: boolean;
  /** Distance walked, connections left out. */
  readonly length: number;
  /** Walking distance along the ground plan plus the price of each connection. */
  readonly cost: number;
  /** The connections used, in order; everything between them is walked. */
  readonly links: NavPathLink3D[];
}
/** What a tiled navigation mesh holds and what is waiting. The same object is brought up to date by each `update`. */
export interface NavTileStats3D {
  /** Where tiles are built: 'worker', or 'main' in slices on this thread. */
  mode: 'worker' | 'main';
  tiles: number;
  polygons: number;
  /** Bytes of the tiles on this side; a worker holds as much again. */
  bytes: number;
  /** Tiles near a focus that were never built. */
  missingTiles: number;
  /** Built tiles waiting to be built again after a change. */
  changedTiles: number;
  /** Tiles left out because `maxTiles` was reached. */
  skippedTiles: number;
  /** Milliseconds the latest `update` took. */
  updateMs: number;
  /** Milliseconds from the latest change that has been taken in to its last tile being in place. */
  changeMs: number;
}

/** @internal A path with the tiles it crosses, by which a crowd knows when to ask again. */
export interface NavTrackedPath3D extends NavTilePath3D {
  readonly tiles: readonly number[];
}
/** Ports with a mesh at this end. */
const taken = new WeakSet<NavPort3D>();
let opened = 0;
type Answer = (path: NavTrackedPath3D | undefined) => void;
interface Waiting {
  readonly ask: NavSearch3D;
  readonly answer: Answer;
}

const point = (value: ArrayLike<number> | undefined, field: string): [number, number, number] => {
  if (!value || value.length < 3) throw new World3DError('WORLD3D_INPUT_INVALID', field + ' needs x, y and z');
  return [requireFinite3D(value[0], field), requireFinite3D(value[1], field), requireFinite3D(value[2], field)];
};

/** Something a tiled navigation mesh is built around: a mesh, a height field or an obstacle. */
export class NavSourceHandle3D {
  readonly id: number;
  readonly #mesh: TiledNavMesh3D;
  /** @internal */
  constructor(mesh: TiledNavMesh3D, id: number) {
    this.#mesh = mesh;
    this.id = id;
  }
  /** Take it away again; the ground it touched is rebuilt. */
  remove(): void {
    this.#mesh.removeSource(this);
  }
}
/** An obstacle on a tiled navigation mesh: move it or take it away. */
export class NavObstacle3D extends NavSourceHandle3D {
  readonly #place: (x: number, y: number, z: number, yaw: number) => void;
  /** @internal */
  constructor(mesh: TiledNavMesh3D, id: number, place: (x: number, y: number, z: number, yaw: number) => void) {
    super(mesh, id);
    this.#place = place;
  }
  /** Put it somewhere else. Only the tiles it left and the tiles it reached are rebuilt. */
  move(x: number, y: number, z: number, yaw = 0): void {
    this.#place(
      requireFinite3D(x, 'obstacle x'),
      requireFinite3D(y, 'obstacle y'),
      requireFinite3D(z, 'obstacle z'),
      requireFinite3D(yaw, 'obstacle yaw')
    );
  }
}
/** A jump, climb, ladder or teleport between two places of a tiled navigation mesh. */
export class NavLink3D {
  readonly id: number;
  readonly from: NavPoint3D;
  readonly to: NavPoint3D;
  readonly type: string;
  readonly ability: string;
  readonly bidirectional: boolean;
  userData: unknown;
  #cost: number;
  #enabled: boolean;
  readonly #snap: number;
  readonly #mesh: TiledNavMesh3D;
  /** @internal */
  constructor(mesh: TiledNavMesh3D, id: number, options: NavLinkOptions3D) {
    this.#mesh = mesh;
    this.id = id;
    this.from = point(options.from, 'link from');
    this.to = point(options.to, 'link to');
    if (typeof options.type !== 'string' || options.type === '')
      throw new World3DError('WORLD3D_INPUT_INVALID', "a link needs a type, such as 'jump'");
    this.type = options.type;
    this.ability = options.ability ?? options.type;
    this.bidirectional = options.bidirectional === true;
    this.userData = options.userData;
    this.#cost = price(
      options.cost ?? Math.hypot(this.to[0] - this.from[0], this.to[1] - this.from[1], this.to[2] - this.from[2])
    );
    this.#enabled = options.enabled !== false;
    this.#snap = requirePositive3D(options.snapDistance ?? mesh.agentRadius * 2 + mesh.cellSize, 'link snapDistance');
    if (this.#snap > mesh.tileSize * 2)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'link snapDistance must be at most two tiles');
  }
  get cost(): number {
    return this.#cost;
  }
  set cost(value: number) {
    if (this.#cost === price(value)) return;
    this.#cost = value;
    this.#mesh.sendLink(this);
  }
  /** Close or open it, as for a drawbridge or a portal without power. */
  get enabled(): boolean {
    return this.#enabled;
  }
  set enabled(value: boolean) {
    if (this.#enabled === value) return;
    this.#enabled = value;
    this.#mesh.sendLink(this);
  }
  /** True when both ends stand on loaded, walkable ground, without which no path uses it. */
  get attached(): boolean {
    return this.#mesh.isAttached(this);
  }
  remove(): void {
    this.#mesh.removeLink(this);
  }
  /** @internal */ get record(): NavLinkRecord3D {
    return {
      id: this.id,
      from: this.from,
      to: this.to,
      twoWay: this.bidirectional,
      cost: this.#cost,
      ability: this.ability,
      snap: this.#snap,
      enabled: this.#enabled
    };
  }
}
const price = (value: number): number => {
  if (requireFinite3D(value, 'link cost') < 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'link cost cannot be below zero');
  return value;
};

/**
 * The walkable ground of a large world, in tiles. Add ground and obstacles, call `update` once a frame, and ask for
 * paths. Questions such as `findPath`, `raycast` and `findNearest` read the tiles in place at that moment.
 */
export class TiledNavMesh3D {
  readonly tileSize: number;
  readonly cellSize: number;
  readonly agentRadius: number;
  readonly agentHeight: number;
  readonly loadRadius: number;
  /** Whether paths come out alike in every run, as asked for when it was made. */
  readonly replayable: boolean;
  /** Milliseconds `update` may use on this thread. */
  frameBudgetMs: number;
  readonly stats: NavTileStats3D;
  /** Told when a tile could not be built or a request not carried out. */
  onError: ((error: World3DError) => void) | undefined;
  /** Raised each time a tile comes, changes or goes. */
  revision = 0;
  readonly #store: NavTileStore3D;
  readonly #open: Extract<NavRequest3D, { t: 'open' }>;
  #core: NavTileCore3D | undefined;
  #port: NavPort3D | undefined;
  /** Everything asked of a worker that has not answered yet, to be done here if it never does. */
  #unheard: NavRequest3D[] | undefined;
  /** Milliseconds left for a worker to answer, counted from update to update. */
  #patience: number;
  #seen = navClock3D();
  readonly #inbox: NavReply3D[] = [];
  #read = 0;
  #disposed = false;
  #next = 1;
  #seq = 0;
  #doneSeq = 0;
  /** Changes not yet taken in: the number of each and when it was made, two numbers a change, oldest first. */
  readonly #changes: number[] = [];
  readonly #sources = new Map<number, { readonly handle: NavSourceHandle3D; readonly geometry: Shared | undefined }>();
  readonly #geometry = new Map<object, Shared>();
  readonly #links = new Map<number, NavLink3D>();
  /** Connections taken away from a replayable mesh while paths asked for before that may still use them. */
  readonly #goneLinks = new Map<number, NavLink3D>();
  readonly #asked = new Map<number, Waiting>();
  readonly #waits: { readonly seq: number; readonly all: boolean; readonly resolve: () => void }[] = [];
  /** @internal */ readonly watchers = new Set<(key: number) => void>();
  readonly #focus: number[] = [];
  #focusTile = NaN;
  readonly #listener = (event: { readonly data: unknown }): void => {
    const reply = event.data as NavReply3D;
    // Until it answers this mesh, a worker used before is still sending what its last mesh asked for.
    if (reply.t === 'ready') {
      if (reply.id === this.#open.id) this.#unheard = undefined;
    } else if (!this.#unheard) this.#inbox.push(reply);
  };

  constructor(options: TiledNavMeshOptions3D = {}) {
    const cell = (this.cellSize = requirePositive3D(options.cellSize ?? 0.25, 'cellSize')),
      size = (this.tileSize = requirePositive3D(options.tileSize ?? 32, 'tileSize')),
      cells = Math.round(size / cell);
    if (cells < 8 || cells > NAV_TILES3D_LIMITS.maxTileCells || Math.abs(cells * cell - size) > size * 1e-9)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        `tileSize must be a whole number of cells, from 8 to ${NAV_TILES3D_LIMITS.maxTileCells}; ${size} / ${cell} is ${size / cell}`
      );
    this.agentRadius = requireFinite3D(options.agentRadius ?? 0.4, 'agentRadius');
    if (this.agentRadius < 0 || this.agentRadius > size / 4)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'agentRadius must be from 0 to a quarter of tileSize');
    this.agentHeight = requirePositive3D(options.agentHeight ?? 1.8, 'agentHeight');
    const slope = requirePositive3D(options.slopeLimit ?? Math.PI / 4, 'slopeLimit');
    if (slope >= 1.5) throw new World3DError('WORLD3D_INPUT_INVALID', 'slopeLimit must be under 1.5 radians');
    // Two neighboring cells of the steepest walkable slope must count as one step.
    const climb = Math.max(requireFinite3D(options.stepHeight ?? 0.4, 'stepHeight'), cell * Math.tan(slope) + 1e-3);
    if (climb * 2 >= this.agentHeight)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        'agentHeight must be over twice stepHeight, and over twice cellSize times the tangent of slopeLimit; use smaller cells or a gentler slope'
      );
    this.loadRadius =
      options.loadRadius === undefined || options.loadRadius === Infinity
        ? Infinity
        : requirePositive3D(options.loadRadius, 'loadRadius');
    const maxTiles = requireCount3D(options.maxTiles ?? 1024, 'maxTiles', NAV_TILES3D_LIMITS.maxTiles);
    if (maxTiles < 1) throw new World3DError('WORLD3D_INPUT_INVALID', 'maxTiles must be at least 1');
    this.frameBudgetMs = requirePositive3D(options.frameBudgetMs ?? 0.5, 'frameBudgetMs');
    this.onError = options.onError;
    this.replayable = options.replayable === true;
    const config: NavTileConfig3D = {
      cell,
      cells,
      radius: this.agentRadius,
      height: this.agentHeight,
      climb,
      minUp: Math.cos(slope) - 1e-9
    };
    this.#store = new NavTileStore3D(config);
    this.#open = {
      t: 'open',
      id: ++opened,
      options: { config, radius: this.loadRadius, maxTiles, replayable: this.replayable }
    };
    this.#patience = requirePositive3D(options.portTimeoutMs ?? 5000, 'portTimeoutMs');
    this.stats = {
      mode: options.port ? 'worker' : 'main',
      tiles: 0,
      polygons: 0,
      bytes: 0,
      missingTiles: 0,
      changedTiles: 0,
      skippedTiles: 0,
      updateMs: 0,
      changeMs: 0
    };
    if (options.port) {
      if (typeof options.port.postMessage !== 'function') throw new World3DError('WORLD3D_INPUT_INVALID', 'port');
      if (taken.has(options.port))
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          'this port already serves another navigation mesh; give each mesh a worker of its own'
        );
      taken.add(options.port);
      this.#port = options.port;
      this.#unheard = [];
      this.#port.addEventListener('message', this.#listener);
      this.#port.start?.();
      this.#send(this.#open);
    } else this.#core = new NavTileCore3D(this.#open.options, reply => this.#inbox.push(reply));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }
  #live(): void {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'tiled navigation mesh');
  }
  #send(message: NavRequest3D): void {
    if (this.#core) {
      this.#core.handle(message);
      return;
    }
    this.#unheard?.push(message);
    this.#port?.postMessage(message);
  }
  /** Do the work here after all: the worker never answered. */
  #takeOver(): void {
    const unheard = this.#unheard!;
    this.#unheard = undefined;
    this.#release();
    this.stats.mode = 'main';
    this.#core = new NavTileCore3D(this.#open.options, reply => this.#inbox.push(reply));
    for (const message of unheard) if (message.t !== 'open') this.#core.handle(message);
    this.onError?.(
      new World3DError(
        'WORLD3D_RESOURCE_FAILED',
        'the navigation worker did not answer; its work is done on this thread'
      )
    );
  }
  /** Let go of the worker, which stops its work should it still come to it. */
  #release(): void {
    if (!this.#port) return;
    this.#port.postMessage({ t: 'close' } satisfies NavRequest3D);
    this.#port.removeEventListener('message', this.#listener);
    taken.delete(this.#port);
    this.#port = undefined;
  }
  #change(): number {
    this.#seq++;
    if (this.#changes.length < 1024) this.#changes.push(this.#seq, navClock3D());
    return this.#seq;
  }

  // ---- ground and obstacles ------------------------------------------------------
  #room(): number {
    this.#live();
    if (this.#sources.size >= NAV_TILES3D_LIMITS.maxSources)
      throw new World3DError('WORLD3D_BUDGET', 'navigation sources; merge small ones into fewer geometries');
    return this.#next++;
  }
  #share(source: Geometry3D | { readonly positions: ArrayLike<number>; readonly indices?: ArrayLike<number> }): Shared {
    const attribute = source instanceof Geometry3D ? source.getAttribute('position') : undefined,
      version = source instanceof Geometry3D ? [source.version, attribute?.version, source.index?.version].join() : '',
      known = this.#geometry.get(source);
    if (known && known.version === version && source instanceof Geometry3D) {
      known.uses++;
      return known;
    }
    if (source instanceof Geometry3D && source.topology !== 'triangles')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation needs a geometry of triangles');
    const positions = Float32Array.from(source instanceof Geometry3D ? (attribute?.data ?? []) : source.positions),
      given = source instanceof Geometry3D ? source.index?.data : source.indices,
      count = positions.length / 3,
      indices = new Uint32Array(given ? given.length : count);
    for (let i = 0; i < indices.length; i++) {
      const at = given ? given[i]! : i;
      if (!Number.isInteger(at) || at < 0 || at >= count)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation index ' + String(at));
      indices[i] = at;
    }
    if (indices.length === 0 || indices.length % 3 !== 0 || !Number.isInteger(count))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation triangles need three corners of x, y and z each');
    const bounds = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const value = requireFinite3D(positions[i + k], 'navigation position');
        if (value < bounds[k]!) bounds[k] = value;
        if (value > bounds[k + 3]!) bounds[k + 3] = value;
      }
    const shared: Shared = {
      id: this.#next++,
      key: source,
      version,
      bounds,
      uses: 1
    };
    this.#geometry.set(source, shared);
    this.#send({ t: 'geometry', id: shared.id, triangles: { positions, indices } });
    return shared;
  }
  #unshare(shared: Shared): void {
    if (--shared.uses > 0) return;
    if (this.#geometry.get(shared.key) === shared) this.#geometry.delete(shared.key);
    this.#send({ t: 'forget', id: shared.id });
  }
  #place(source: NavSourceMessage3D): void {
    const b = source.bounds,
      far = 32000 * this.tileSize;
    for (let i = 0; i < 6; i++)
      if (!Number.isFinite(b[i]!) || (i % 3 !== 2 && Math.abs(b[i]!) > far))
        throw new World3DError('WORLD3D_INPUT_INVALID', `navigation source lies past ${far} units from the origin`);
    this.#send({ t: 'source', seq: this.#change(), source });
  }
  /**
   * Add triangles: a level's floor and walls, a bridge, a rock. Geometry added many times at different places is sent
   * and kept once.
   */
  addGeometry(
    source: Geometry3D | { readonly positions: ArrayLike<number>; readonly indices?: ArrayLike<number> },
    options: NavSourceOptions3D = {}
  ): NavSourceHandle3D {
    const id = this.#room();
    if (!source || !(source instanceof Geometry3D || 'positions' in source))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation source needs a geometry or positions');
    let matrix: number[] | undefined;
    if (options.matrix) {
      if (options.matrix.length !== 16) throw new World3DError('WORLD3D_INPUT_INVALID', 'matrix needs 16 numbers');
      matrix = Array.from(options.matrix, value => requireFinite3D(value, 'matrix'));
    }
    const shared = this.#share(source),
      l = shared.bounds,
      bounds = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let corner = 0; corner < 8; corner++) {
      const x = l[corner & 1 ? 3 : 0]!,
        y = l[corner & 2 ? 4 : 1]!,
        z = l[corner & 4 ? 5 : 2]!,
        m = matrix;
      const wx = m ? m[0]! * x + m[4]! * y + m[8]! * z + m[12]! : x,
        wy = m ? m[1]! * x + m[5]! * y + m[9]! * z + m[13]! : y,
        wz = m ? m[2]! * x + m[6]! * y + m[10]! * z + m[14]! : z;
      bounds[0] = Math.min(bounds[0]!, wx);
      bounds[1] = Math.min(bounds[1]!, wz);
      bounds[2] = Math.min(bounds[2]!, wy);
      bounds[3] = Math.max(bounds[3]!, wx);
      bounds[4] = Math.max(bounds[4]!, wz);
      bounds[5] = Math.max(bounds[5]!, wy);
    }
    try {
      this.#place({ kind: 'mesh', id, bounds, walkable: options.walkable !== false, matrix, geometry: shared.id });
    } catch (error) {
      this.#unshare(shared);
      throw error;
    }
    const handle = new NavSourceHandle3D(this, id);
    this.#sources.set(id, { handle, geometry: shared });
    return handle;
  }
  /**
   * Add every mesh under a node where it stands now, or none when one is refused. Instanced and skinned meshes are left
   * out; add an instanced mesh's geometry once per place with `addGeometry`.
   */
  addObject(object: Object3D, options: { readonly walkable?: boolean } = {}): NavSourceHandle3D[] {
    if (!(object instanceof Object3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation object');
    let root = object;
    while (root.parent) root = root.parent;
    root.updateWorldMatrices(true);
    const handles: NavSourceHandle3D[] = [];
    try {
      object.traverse(node => {
        if (
          node instanceof Mesh3D &&
          !node.isInstanced &&
          !(node instanceof MassInstances3D) &&
          node.skeleton === undefined &&
          node.geometry.topology === 'triangles' &&
          (node.geometry.index ?? node.geometry.getAttribute('position'))?.count
        )
          handles.push(
            this.addGeometry(node.geometry, { matrix: node.matrixWorld, walkable: options.walkable !== false })
          );
      });
    } catch (error) {
      for (const handle of handles) handle.remove();
      throw error;
    }
    return handles;
  }
  /** Add the ground of a height field. After changing its heights, remove it and add it again. */
  addHeightField(field: HeightField3D, options: NavFieldOptions3D = {}): NavSourceHandle3D {
    const id = this.#room(),
      [x, y, z] = point(options.position ?? [0, 0, 0], 'position');
    if (!field || !(field.heights instanceof Float32Array))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'navigation height field');
    const source: NavFieldSource3D = {
      kind: 'field',
      id,
      bounds: new Float64Array([
        x - field.width / 2,
        z - field.depth / 2,
        y + field.minHeight,
        x + field.width / 2,
        z + field.depth / 2,
        y + field.maxHeight
      ]),
      walkable: true,
      columns: field.columns,
      rows: field.rows,
      width: field.width,
      depth: field.depth,
      // A copy: a tile may be built in several slices, and the caller may write new heights meanwhile.
      // The same for the copy kept until a worker answers. A worker that did has one of its own.
      heights: this.#core || this.#unheard ? field.heights.slice() : field.heights,
      x,
      y,
      z,
      floor: options.minHeight === undefined ? -Infinity : requireFinite3D(options.minHeight, 'minHeight')
    };
    this.#place(source);
    const handle = new NavSourceHandle3D(this, id);
    this.#sources.set(id, { handle, geometry: undefined });
    return handle;
  }
  /** Put down an obstacle. Paths asked for from now on with `requestPath` go around it. */
  addObstacle(options: NavObstacleOptions3D): NavObstacle3D {
    const id = this.#room(),
      box = options?.shape === 'box';
    if (!box && options?.shape !== 'cylinder')
      throw new World3DError('WORLD3D_INPUT_INVALID', "obstacle shape must be 'box' or 'cylinder'");
    const [px, py, pz] = point(options.position, 'obstacle position');
    const size = box ? point(options.size, 'obstacle size') : undefined,
      width = size
        ? requirePositive3D(size[0], 'obstacle size') / 2
        : requirePositive3D(options.radius, 'obstacle radius'),
      half =
        (size ? requirePositive3D(size[1], 'obstacle size') : requirePositive3D(options.height, 'obstacle height')) / 2,
      depth = size ? requirePositive3D(size[2], 'obstacle size') / 2 : 0,
      walkable = options.walkable === true;
    const place = (x: number, y: number, z: number, yaw: number): void => {
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw),
        reachX = box ? Math.abs(cos) * width + Math.abs(sin) * depth : width,
        reachZ = box ? Math.abs(sin) * width + Math.abs(cos) * depth : width;
      const source: NavBlockSource3D = {
        kind: 'block',
        id,
        bounds: new Float64Array([x - reachX, z - reachZ, y - half, x + reachX, z + reachZ, y + half]),
        walkable,
        x,
        z,
        width,
        depth,
        sin,
        cos
      };
      this.#place(source);
    };
    place(px, py, pz, requireFinite3D(options.yaw ?? 0, 'obstacle yaw'));
    const handle = new NavObstacle3D(this, id, (x, y, z, yaw) => {
      this.#live();
      if (!this.#sources.has(id)) throw new World3DError('WORLD3D_INPUT_INVALID', 'this obstacle was removed');
      place(x, y, z, yaw);
    });
    this.#sources.set(id, { handle, geometry: undefined });
    return handle;
  }
  /** Take away a source or an obstacle; does nothing the second time. */
  removeSource(handle: NavSourceHandle3D): void {
    const entry = this.#sources.get(handle.id);
    if (this.#disposed || entry?.handle !== handle) return;
    this.#sources.delete(handle.id);
    this.#send({ t: 'remove', seq: this.#change(), id: handle.id });
    if (entry.geometry) this.#unshare(entry.geometry);
  }

  // ---- connections ---------------------------------------------------------------
  /** Connect two places a body cannot walk between: a jump, a climb, a ladder, a teleport. */
  addLink(options: NavLinkOptions3D): NavLink3D {
    this.#live();
    if (this.#links.size >= NAV_TILES3D_LIMITS.maxLinks) throw new World3DError('WORLD3D_BUDGET', 'navigation links');
    if (!options) throw new World3DError('WORLD3D_INPUT_INVALID', 'link options');
    const link = new NavLink3D(this, this.#next++, options);
    this.#links.set(link.id, link);
    this.sendLink(link);
    return link;
  }
  removeLink(link: NavLink3D): void {
    if (this.#disposed || this.#links.get(link.id) !== link) return;
    this.#links.delete(link.id);
    if (this.replayable && this.#asked.size > 0) this.#goneLinks.set(link.id, link);
    this.#store.deleteLink(link.id);
    this.#send({ t: 'unlink', id: link.id });
  }
  get links(): IterableIterator<NavLink3D> {
    return this.#links.values();
  }
  /** @internal */ sendLink(link: NavLink3D): void {
    if (this.#disposed || this.#links.get(link.id) !== link) return;
    this.#store.setLink(link.record);
    this.#send({ t: 'link', link: link.record });
  }
  /** @internal */ isAttached(link: NavLink3D): boolean {
    return this.#store.isLinkAttached(link.id);
  }

  // ---- each frame ----------------------------------------------------------------
  /**
   * Take in finished tiles and paths, and without a worker build a little more, within the frame's budget. `focus` is
   * the place, or places, tiles are held around. Call it once a frame, and with a larger budget behind a loading
   * screen.
   */
  update(focus?: ArrayLike<number> | readonly ArrayLike<number>[], budgetMs = this.frameBudgetMs): void {
    this.#live();
    if (!(budgetMs >= 0)) throw new World3DError('WORLD3D_INPUT_INVALID', 'the budget of an update must be 0 or more');
    const start = navClock3D(),
      stats = this.stats;
    if (this.#unheard) {
      // One long frame, as while a level is made, counts little: the answer may be waiting for it to end.
      this.#patience -= Math.min(start - this.#seen, 100);
      this.#seen = start;
      if (this.#patience < 0) this.#takeOver();
    }
    if (focus) this.#look(focus);
    // A slice may run a little over, so stop just short of the budget.
    const until = start + budgetMs * 0.9;
    for (;;) {
      if (this.#read < this.#inbox.length) this.#take(this.#inbox[this.#read++]!);
      else if (!this.#core || !this.#core.step()) {
        if (this.#read < this.#inbox.length) continue;
        break;
      }
      if (navClock3D() >= until) break;
    }
    if (this.#read > 0 && this.#read === this.#inbox.length) this.#inbox.length = this.#read = 0;
    stats.tiles = this.#store.tiles.size;
    stats.polygons = this.#store.polygons;
    stats.bytes = this.#store.bytes;
    stats.updateMs = navClock3D() - start;
  }
  /**
   * Pass a focus on only when it has moved far enough to matter: an eighth of a tile, which the core allows for. A
   * replayable mesh passes on the middle of the tile a place is in, so the way it came there makes no difference.
   */
  #look(focus: ArrayLike<number> | readonly ArrayLike<number>[]): void {
    const many = typeof focus[0] !== 'number',
      count = many ? focus.length : 1,
      places = this.#focus,
      size = this.tileSize,
      step = this.replayable ? 0 : this.loadRadius === Infinity ? size : size / 8,
      place = (value: number): number => (this.replayable ? (Math.floor(value / size) + 0.5) * size : value);
    let moved = places.length !== count * 2 || Number.isNaN(this.#focusTile);
    for (let i = 0; i < count; i++) {
      const p = (many ? focus[i] : focus) as ArrayLike<number>,
        x = place(p[0]!),
        z = place(p[2]!);
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new World3DError('WORLD3D_INPUT_INVALID', 'focus');
      if (Math.hypot(x - places[i * 2]!, z - places[i * 2 + 1]!) > step) moved = true;
    }
    if (!moved) return;
    places.length = count * 2;
    this.#focusTile = 0;
    // Every place is brought up to date, not only the one that moved far enough.
    for (let i = 0; i < count; i++) {
      const p = (many ? focus[i] : focus) as ArrayLike<number>;
      places[i * 2] = place(p[0]!);
      places[i * 2 + 1] = place(p[2]!);
    }
    this.#send({ t: 'focus', seq: ++this.#seq, points: places.slice() });
  }
  #take(m: NavReply3D): void {
    const stats = this.stats;
    switch (m.t) {
      case 'tile': {
        this.#store.put(m.data);
        this.revision++;
        const key = navTileKey3D(m.data.tx, m.data.tz);
        for (const watcher of this.watchers) watcher(key);
        break;
      }
      case 'drop':
        this.#store.drop(m.key);
        this.revision++;
        for (const watcher of this.watchers) watcher(m.key);
        break;
      case 'path': {
        const waiting = this.#asked.get(m.id);
        if (!waiting) break;
        this.#asked.delete(m.id);
        // A connection taken away since the search is no way through; ask again.
        if (m.path && !this.#linksKnown(m.path)) this.#ask(m.id, waiting);
        else {
          const path = m.path && this.#finish(m.path);
          if (this.#asked.size === 0) this.#goneLinks.clear();
          waiting.answer(path);
        }
        break;
      }
      case 'progress': {
        stats.missingTiles = m.missing;
        stats.changedTiles = m.changed;
        stats.skippedTiles = m.skipped;
        if (m.seq > this.#doneSeq) this.#doneSeq = m.seq;
        let taken = 0;
        while (taken < this.#changes.length && this.#changes[taken]! <= this.#doneSeq) taken += 2;
        if (taken > 0) {
          stats.changeMs = navClock3D() - this.#changes[1]!;
          this.#changes.splice(0, taken);
        }
        for (let i = this.#waits.length - 1; i >= 0; i--) {
          const wait = this.#waits[i]!;
          if (m.seq < wait.seq || (wait.all && m.missing + m.changed > 0)) continue;
          this.#waits.splice(i, 1);
          wait.resolve();
        }
        break;
      }
      case 'error':
        this.onError?.(new World3DError(m.code as World3DError['code'], m.about + ': ' + m.message));
        break;
    }
  }
  /**
   * True when every tile near the focus is built and shows every change made so far. Questions answered at once, such as
   * `findPath`, `raycast` and `moveAlong`, and a crowd, then see the same ground in every run.
   */
  get settled(): boolean {
    return this.#doneSeq >= this.#seq && this.stats.missingTiles + this.stats.changedTiles === 0;
  }
  /** Paths asked for, by `requestPath` and by crowds, that have not come back yet. */
  get pendingPaths(): number {
    return this.#asked.size;
  }
  /** @internal Changes with the ground: for a replayable mesh with what was asked, not with how often it was built. */
  get era(): number {
    return this.replayable ? this.#seq : this.revision;
  }
  /** Resolves when every change made so far shows in the tiles that were already loaded. `update` must keep running. */
  whenChangesApplied(): Promise<void> {
    return this.#wait(false);
  }
  /** Resolves when every tile near the focus is built and up to date. `update` must keep running. */
  whenLoaded(): Promise<void> {
    return this.#wait(true);
  }
  #wait(all: boolean): Promise<void> {
    this.#live();
    if (all ? this.settled : this.#doneSeq >= this.#seq) return Promise.resolve();
    return new Promise(resolve => this.#waits.push({ seq: this.#seq, all, resolve }));
  }

  // ---- questions -----------------------------------------------------------------
  /** The nearest walkable place within `maxDistance` that is loaded, or undefined. */
  findNearest(position: ArrayLike<number>, maxDistance = Math.min(2, this.tileSize * 2)): NavPoint3D | undefined {
    const [x, y, z] = point(position, 'position'),
      store = this.#store;
    if (!(maxDistance > 0 && maxDistance <= this.tileSize * 2))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'maxDistance must be above 0 and at most two tiles');
    return store.nearest(x, y, z, maxDistance) ? [store.outX, store.outY, store.outZ] : undefined;
  }
  /** True when a body can stand at a place, with the ground at most `tolerance` above or below it. */
  isWalkable(position: ArrayLike<number>, tolerance = 0.5): boolean {
    return this.#store.locate(position[0]!, position[1]!, position[2]!, tolerance);
  }
  /** How far a straight walk gets, from 0 to 1; 1 means nothing is in the way. 0 when the start is off the mesh. */
  raycast(from: ArrayLike<number>, x: number, z: number): number {
    const store = this.#store;
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new World3DError('WORLD3D_INPUT_INVALID', 'raycast target');
    if (!store.locate(from[0]!, from[1]!, from[2]!, this.agentHeight)) return 0;
    return store.trace(store.outTile!, store.outPoly, from[0]!, from[2]!, x, z);
  }
  /**
   * Walk from a place toward a ground position, sliding along edges. Writes the place reached to `out` and returns
   * it, or undefined when `from` is not on the mesh.
   */
  moveAlong(from: ArrayLike<number>, x: number, z: number, out: NavPoint3D = [0, 0, 0]): NavPoint3D | undefined {
    const store = this.#store;
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new World3DError('WORLD3D_INPUT_INVALID', 'move target');
    if (!store.move(from[0]!, from[1]!, from[2]!, x, z)) return undefined;
    out[0] = store.outX;
    out[1] = store.outY;
    out[2] = store.outZ;
    return out;
  }
  /** @internal Whether an edge stopped the latest `moveAlong`. */
  get blocked(): boolean {
    return this.#store.blocked;
  }
  #search(start: ArrayLike<number>, end: ArrayLike<number>, options: NavTilePathOptions3D): NavSearch3D {
    this.#live();
    const snap = requirePositive3D(options.snapDistance ?? Math.min(2, this.tileSize * 2), 'snapDistance');
    if (snap > this.tileSize * 2)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'snapDistance must be at most two tiles');
    if (options.abilities !== undefined && !Array.isArray(options.abilities))
      throw new World3DError('WORLD3D_INPUT_INVALID', "abilities must be a list such as ['jump', 'ladder']");
    return {
      start: point(start, 'path start'),
      end: point(end, 'path end'),
      snap,
      abilities: options.abilities && [...options.abilities],
      followSurface: options.followSurface === true
    };
  }
  /**
   * Find a path at once, on this thread, over the tiles in place now. For long distances use `requestPath`, which
   * does not hold up the frame. Undefined when either end is too far from walkable ground.
   */
  findPath(
    start: ArrayLike<number>,
    end: ArrayLike<number>,
    options: NavTilePathOptions3D = {}
  ): NavTilePath3D | undefined {
    const steps = this.#store.search(this.#search(start, end, options));
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value ? this.#finish(value) : undefined;
    }
  }
  /**
   * Ask for a path. It is searched for in the worker, or in slices by `update`, after every change made before this
   * call, and arrives in a later `update`. A change made after this call may be in it too, unless the mesh is
   * `replayable`. Undefined when either end is too far from walkable ground, or when the mesh was disposed of first.
   */
  requestPath(
    start: ArrayLike<number>,
    end: ArrayLike<number>,
    options: NavTilePathOptions3D = {}
  ): Promise<NavTilePath3D | undefined> {
    const search = this.#search(start, end, options);
    return new Promise(resolve => this.#ask(this.#next++, { ask: search, answer: resolve }));
  }
  /** @internal */ ask(
    start: ArrayLike<number>,
    end: ArrayLike<number>,
    options: NavTilePathOptions3D,
    answer: Answer
  ): number {
    const id = this.#next++;
    this.#ask(id, { ask: this.#search(start, end, options), answer });
    return id;
  }
  /** @internal */ cancel(id: number): void {
    if (this.#asked.delete(id)) this.#send({ t: 'cancel', id });
  }
  #ask(id: number, waiting: Waiting): void {
    this.#asked.set(id, waiting);
    this.#send({ t: 'path', id, seq: this.#seq, ask: waiting.ask });
  }
  /** True when the walked parts of a path are still open and its connections still usable. */
  isPathClear(path: NavTilePath3D): boolean {
    const flat: number[] = [];
    for (const p of path.points) flat.push(p[0], p[1], p[2]);
    let next = 0;
    for (let i = 0; i + 1 < path.points.length; i++) {
      const used = path.links[next];
      if (used?.at === i) {
        next++;
        if (!used.link.enabled || !used.link.attached) return false;
      } else if (!this.#store.isStraight(flat, i * 3, i * 3 + 3)) return false;
    }
    return true;
  }
  #link(id: number): NavLink3D | undefined {
    return this.#links.get(id) ?? this.#goneLinks.get(id);
  }
  #linksKnown(found: NavFoundPath3D): boolean {
    for (let i = 1; i < found.links.length; i += 3) if (!this.#link(found.links[i]!)) return false;
    return true;
  }
  #finish(found: NavFoundPath3D): NavTrackedPath3D {
    const points: NavPoint3D[] = [],
      links: NavPathLink3D[] = [];
    for (let i = 0; i < found.points.length; i += 3)
      points.push([found.points[i]!, found.points[i + 1]!, found.points[i + 2]!]);
    for (let i = 0; i < found.links.length; i += 3)
      links.push({
        at: found.links[i]!,
        link: this.#link(found.links[i + 1]!)!,
        reversed: found.links[i + 2] === 1
      });
    let length = 0;
    for (let i = 1, k = 0; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      if (links[k]?.at === i - 1) k++;
      else length += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    return {
      points,
      complete: found.complete,
      beyond: found.beyond,
      length,
      cost: found.cost,
      links,
      tiles: found.tiles
    };
  }
  /**
   * Geometry of the mesh within `radius` of a place, for looking at while tuning: 'lines' around its rectangles, or
   * the 'triangles' of its ground.
   */
  createDebugGeometry(
    center: ArrayLike<number>,
    radius: number,
    topology: 'lines' | 'triangles' = 'lines',
    lift = 0.05
  ): Geometry3D | undefined {
    const positions = this.#store.draw(
      requireFinite3D(center[0], 'center'),
      requireFinite3D(center[2], 'center'),
      requirePositive3D(radius, 'radius'),
      lift,
      topology === 'lines'
    );
    return positions.length === 0 ? undefined : createGeometry3D({ positions, topology });
  }
  /** Stop all work and answer every waiting request. The worker itself is the caller's to end. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#release();
    this.#core = this.#unheard = undefined;
    this.#inbox.length = this.#read = 0;
    for (const key of [...this.#store.tiles.keys()]) this.#store.drop(key);
    this.#sources.clear();
    this.#geometry.clear();
    this.#links.clear();
    this.#goneLinks.clear();
    this.watchers.clear();
    const asked = [...this.#asked.values()],
      waits = this.#waits.splice(0);
    this.#asked.clear();
    for (const waiting of asked) waiting.answer(undefined);
    for (const wait of waits) wait.resolve();
  }
}
interface Shared {
  readonly id: number;
  readonly key: object;
  readonly version: string;
  /** Least x, y and z, then greatest. */
  readonly bounds: Float64Array;
  uses: number;
}

/** Makes a navigation mesh in tiles, for worlds too large to build, or to rebuild, at once. */
export function createTiledNavMesh3D(options?: TiledNavMeshOptions3D): TiledNavMesh3D {
  return new TiledNavMesh3D(options);
}
