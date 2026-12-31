// SPDX-License-Identifier: Apache-2.0
// The working half of a tiled navigation mesh: it holds the scene's sources, decides
// which tile to build next, builds it, and answers path requests. It runs to the end
// in a worker, or a slice at a time on the page; either way the same steps are taken,
// so both give the same tiles. Work is one job at a time, and tiles change only
// between jobs, so a search never sees the mesh change under it.
import { World3DError } from './core3D.js';
import {
  NavTileBuilder3D,
  binNavSource3D,
  navTileBorder3D,
  needsNavBins3D,
  type NavMeshSource3D,
  type NavSource3D,
  type NavTileConfig3D,
  type NavTileData3D,
  type NavTriangles3D
} from './navTileBuild3D.js';
import {
  NAV_TILE_HALF_RANGE,
  NavTileStore3D,
  navTileKey3D,
  navTileX3D,
  navTileZ3D,
  type NavFoundPath3D,
  type NavLinkRecord3D,
  type NavSearch3D
} from './navTileStore3D.js';

/** A Worker, a worker's global scope or a MessagePort: what a navigation mesh and its worker talk through. */
export interface NavPort3D {
  postMessage(message: unknown, transfer?: never): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  /** A MessagePort delivers nothing until it is started; workers have no such step. */
  start?(): void;
}
export interface NavCoreOptions3D {
  readonly config: NavTileConfig3D;
  /** Tiles within this distance of a focus are kept; Infinity keeps every tile the sources touch. */
  readonly radius: number;
  readonly maxTiles: number;
  /** Every request is answered from what was asked before it and nothing later, however fast the work goes. */
  readonly replayable: boolean;
}
/** A source on its way to the core: a mesh names its triangles, which were sent once before. */
export type NavSourceMessage3D =
  | Exclude<NavSource3D, NavMeshSource3D>
  | (Omit<NavMeshSource3D, 'triangles' | 'bins'> & { readonly geometry: number });
export type NavRequest3D =
  | { readonly t: 'open'; readonly id: number; readonly options: NavCoreOptions3D }
  | { readonly t: 'geometry'; readonly id: number; readonly triangles: NavTriangles3D }
  | { readonly t: 'forget'; readonly id: number }
  | { readonly t: 'source'; readonly seq: number; readonly source: NavSourceMessage3D }
  | { readonly t: 'remove'; readonly seq: number; readonly id: number }
  | { readonly t: 'link'; readonly link: NavLinkRecord3D }
  | { readonly t: 'unlink'; readonly id: number }
  | { readonly t: 'focus'; readonly seq: number; readonly points: readonly number[] }
  | { readonly t: 'path'; readonly id: number; readonly seq: number; readonly ask: NavSearch3D }
  | { readonly t: 'cancel'; readonly id: number }
  | { readonly t: 'close' };
export type NavReply3D =
  /** Answers an `open` by its number: whatever a worker sent before belongs to the mesh it served last. */
  | { readonly t: 'ready'; readonly id: number }
  | { readonly t: 'tile'; readonly data: NavTileData3D }
  | { readonly t: 'drop'; readonly key: number }
  | { readonly t: 'path'; readonly id: number; readonly path: NavFoundPath3D | undefined }
  | {
      readonly t: 'progress';
      /** Every change up to this one shows in the tiles sent so far. */
      readonly seq: number;
      /** Tiles still to be built for the first time, tiles waiting to be built again, and tiles over the limit. */
      readonly missing: number;
      readonly changed: number;
      readonly skipped: number;
    }
  | { readonly t: 'error'; readonly about: string; readonly code: string; readonly message: string };

type Job =
  | { readonly kind: 'sort'; readonly source: NavSource3D; readonly steps: Generator<void, void> }
  | { readonly kind: 'tile'; readonly key: number; readonly steps: Generator<void, NavTileData3D> }
  | { readonly kind: 'path'; readonly ask: Ask; steps: Generator<void, NavFoundPath3D | undefined> };
interface Ask {
  readonly id: number;
  readonly seq: number;
  readonly search: NavSearch3D;
}
/** Sources over more tiles than this are looked up by their bounds instead of tile by tile. */
const WIDE = 1024;
const MIDDLE: readonly number[] = [0, 0];
/** Changed tiles built, or paths found in their place, before one tile of new ground has its turn. */
const TURN = 4,
  PATHS = 8;
/** Requests carried out in one step of a replayable mesh. */
const BATCH = 64;

export class NavTileCore3D {
  readonly #options: NavCoreOptions3D;
  readonly #size: number;
  readonly #margin: number;
  readonly #post: (message: NavReply3D) => void;
  readonly #builder: NavTileBuilder3D;
  readonly #store: NavTileStore3D;
  readonly #geometry = new Map<number, NavTriangles3D>();
  readonly #sources = new Map<number, NavSource3D>();
  readonly #byTile = new Map<number, Set<NavSource3D>>();
  readonly #wide = new Set<NavSource3D>();
  /** Sources whose triangles are still to be sorted. */
  readonly #unsorted = new Set<NavSource3D>();
  readonly #built = new Set<number>();
  /** Built tiles a change touched, with the first change each has not seen yet. */
  readonly #dirty = new Map<number, number>();
  readonly #asks: Ask[] = [];
  #focus: readonly number[] = [];
  #wanted: number[] = [];
  readonly #wantedKeys = new Set<number>();
  #wantedStale = true;
  /** Every tile of `#wanted` before this place is built. */
  #cursor = 0;
  #skipped = 0;
  #seq = 0;
  // The latest progress sent.
  #toldSeq = -1;
  #toldMissing = 0;
  #toldChanged = 0;
  #toldSkipped = 0;
  #job: Job | undefined;
  /** Paths found in a row while changed tiles waited. */
  #paths = 0;
  /** Work done in a row while new ground waited, a path counting an eighth of a tile. */
  #streak = 0;
  /** Connections that changed while a path was searched for; put in place when it is done. */
  readonly #later: Extract<NavRequest3D, { t: 'link' | 'unlink' }>[] = [];
  /** What a replayable mesh was asked and has not begun, oldest first from `#begun` on. */
  readonly #queue: NavRequest3D[] = [];
  #begun = 0;

  constructor(options: NavCoreOptions3D, post: (message: NavReply3D) => void) {
    this.#options = options;
    this.#post = post;
    this.#size = options.config.cell * options.config.cells;
    this.#margin = navTileBorder3D(options.config) * options.config.cell;
    this.#builder = new NavTileBuilder3D(options.config);
    this.#store = new NavTileStore3D(options.config);
  }

  handle(m: NavRequest3D): void {
    if (!this.#options.replayable) this.#carry(m);
    else if (m.t === 'cancel') this.#cancel(m.id);
    else this.#queue.push(m);
  }
  /**
   * Carry out requests in order, up to the first one made after a path that is still to be found. What a path sees
   * then depends on the requests alone and not on how much was built when each arrived.
   */
  #advance(): void {
    const queue = this.#queue;
    for (let n = 0; n < BATCH && this.#begun < queue.length; n++) {
      const m = queue[this.#begun]!;
      if (m.t !== 'path' && this.#asks.length > 0) return;
      this.#begun++;
      try {
        this.#carry(m);
        // Now and not with the next job, or a place left and come back to would be let go of on a fast machine only.
        if (m.t === 'focus' && this.#wantedStale) this.#choose();
      } catch (error) {
        this.#post(navError3D(m.t, error));
      }
    }
    if (this.#begun === queue.length) queue.length = this.#begun = 0;
    else if (this.#begun >= 1024) {
      queue.splice(0, this.#begun);
      this.#begun = 0;
    }
  }
  #cancel(id: number): void {
    const at = this.#asks.findIndex(ask => ask.id === id);
    if (at >= 0) this.#asks.splice(at, 1);
    else if (this.#job?.kind === 'path' && this.#job.ask.id === id) this.#job = undefined;
    else {
      const waiting = this.#queue.findIndex((m, i) => i >= this.#begun && m.t === 'path' && m.id === id);
      if (waiting >= 0) this.#queue.splice(waiting, 1);
    }
  }
  #carry(m: NavRequest3D): void {
    switch (m.t) {
      case 'geometry':
        this.#geometry.set(m.id, m.triangles);
        break;
      case 'forget':
        this.#geometry.delete(m.id);
        break;
      case 'source': {
        let source: NavSource3D;
        if (m.source.kind === 'mesh') {
          const triangles = this.#geometry.get(m.source.geometry);
          if (!triangles) throw new World3DError('WORLD3D_INPUT_INVALID', 'unknown navigation geometry');
          source = { ...m.source, triangles };
        } else source = m.source;
        this.#seq = m.seq;
        const old = this.#sources.get(source.id);
        if (old) this.#take(old, m.seq);
        this.#sources.set(source.id, source);
        this.#give(source, m.seq);
        break;
      }
      case 'remove': {
        this.#seq = m.seq;
        const old = this.#sources.get(m.id);
        if (old) this.#take(old, m.seq);
        this.#sources.delete(m.id);
        break;
      }
      case 'link':
      case 'unlink':
        // Beginning the search again instead would keep it from ending while a connection changes every frame.
        if (this.#job?.kind === 'path') this.#later.push(m);
        else this.#join(m);
        break;
      case 'focus':
        this.#seq = m.seq;
        this.#focus = m.points;
        // With everything held and built there is nothing left for a place to decide.
        if (this.#options.radius !== Infinity || this.#skipped > 0 || this.#built.size < this.#wanted.length)
          this.#wantedStale = true;
        break;
      case 'path':
        this.#asks.push({ id: m.id, seq: m.seq, search: m.ask });
        break;
      case 'cancel':
        this.#cancel(m.id);
        break;
      default:
        throw new World3DError('WORLD3D_INPUT_INVALID', 'unknown navigation message ' + String(m.t));
    }
  }
  #join(m: Extract<NavRequest3D, { t: 'link' | 'unlink' }>): void {
    if (m.t === 'link') this.#store.setLink(m.link);
    else this.#store.deleteLink(m.id);
  }

  // ---- sources -------------------------------------------------------------------
  #range(source: NavSource3D): [number, number, number, number] {
    const b = source.bounds,
      m = this.#margin;
    return [
      Math.floor((b[0]! - m) / this.#size),
      Math.floor((b[1]! - m) / this.#size),
      Math.floor((b[3]! + m) / this.#size),
      Math.floor((b[4]! + m) / this.#size)
    ];
  }
  #give(source: NavSource3D, seq: number): void {
    const [x0, z0, x1, z1] = this.#range(source);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > WIDE) {
      this.#wide.add(source);
      this.#wantedStale = true;
    } else
      for (let tz = z0; tz <= z1; tz++)
        for (let tx = x0; tx <= x1; tx++) {
          const key = navTileKey3D(tx, tz);
          let list = this.#byTile.get(key);
          if (!list) {
            this.#byTile.set(key, (list = new Set()));
            this.#wantedStale = true;
          }
          list.add(source);
        }
    if (needsNavBins3D(source, (x1 - x0 + 1) * (z1 - z0 + 1))) this.#unsorted.add(source);
    this.#touch(x0, z0, x1, z1, seq);
  }
  #take(source: NavSource3D, seq: number): void {
    const [x0, z0, x1, z1] = this.#range(source);
    if (this.#wide.delete(source)) this.#wantedStale = true;
    else
      for (let tz = z0; tz <= z1; tz++)
        for (let tx = x0; tx <= x1; tx++) {
          const key = navTileKey3D(tx, tz),
            list = this.#byTile.get(key);
          if (list?.delete(source) && list.size === 0) {
            this.#byTile.delete(key);
            this.#wantedStale = true;
          }
        }
    this.#unsorted.delete(source);
    if (this.#job?.kind === 'sort' && this.#job.source === source) this.#job = undefined;
    this.#touch(x0, z0, x1, z1, seq);
  }
  #touch(x0: number, z0: number, x1: number, z1: number, seq: number): void {
    const mark = (key: number): void => {
      if (this.#built.has(key) && !this.#dirty.has(key)) this.#dirty.set(key, seq);
    };
    if ((x1 - x0 + 1) * (z1 - z0 + 1) <= this.#built.size) {
      for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) mark(navTileKey3D(tx, tz));
      return;
    }
    for (const key of this.#built) {
      const tx = navTileX3D(key),
        tz = navTileZ3D(key);
      if (tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1) mark(key);
    }
  }
  #sourcesOf(key: number): NavSource3D[] {
    const list = [...(this.#byTile.get(key) ?? [])];
    for (const source of this.#wide) if (this.#covers(source, key)) list.push(source);
    return list;
  }
  #covers(source: NavSource3D, key: number): boolean {
    const [x0, z0, x1, z1] = this.#range(source),
      tx = navTileX3D(key),
      tz = navTileZ3D(key);
    return tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1;
  }
  #bare(key: number): boolean {
    if (this.#byTile.has(key)) return false;
    for (const source of this.#wide) if (this.#covers(source, key)) return false;
    return true;
  }

  // ---- which tiles ---------------------------------------------------------------
  #distance(tx: number, tz: number): number {
    // Without a focus the world's middle counts as one, so that what goes over the limit is left out on every side.
    const f = this.#focus.length === 0 ? MIDDLE : this.#focus,
      x = tx * this.#size,
      z = tz * this.#size;
    let best = Infinity;
    for (let i = 0; i + 1 < f.length; i += 2) {
      const dx = Math.max(x - f[i]!, 0, f[i]! - x - this.#size),
        dz = Math.max(z - f[i + 1]!, 0, f[i + 1]! - z - this.#size);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  }
  /** Work out the tiles to hold, nearest first, and let go of those left behind. */
  #choose(): void {
    this.#wantedStale = false;
    const { maxTiles, replayable } = this.#options,
      size = this.#size,
      // The page names a place again only when it has moved an eighth of a tile; for a replayable mesh it names the
      // middle of the tile the place is in, which lies up to half a diagonal away.
      radius = this.#options.radius + size * (replayable ? Math.SQRT1_2 : 1 / 8),
      found = new Map<number, number>();
    const offer = (tx: number, tz: number, reach: number): void => {
      const distance = this.#distance(tx, tz);
      if (distance <= reach) found.set(navTileKey3D(tx, tz), distance);
    };
    if (radius === Infinity) {
      for (const key of this.#byTile.keys()) offer(navTileX3D(key), navTileZ3D(key), Infinity);
      for (const source of this.#wide) {
        const [x0, z0, x1, z1] = this.#range(source),
          wide = x1 - x0 + 1,
          deep = z1 - z0 + 1;
        // A source may span far more tiles than can be held; only squares near its middle, or near each place, are
        // tried. They are wide enough to fill the limit from a long and narrow source too.
        let half = Math.ceil(Math.sqrt(maxTiles)) + 1;
        while (Math.min(wide, half * 2 + 1) * Math.min(deep, half * 2 + 1) < Math.min(wide * deep, maxTiles * 4))
          half *= 2;
        for (let i = 0; i < Math.max(this.#focus.length, 2); i += 2) {
          const cx = Math.min(Math.max(Math.floor((this.#focus[i] ?? ((x0 + x1 + 1) / 2) * size) / size), x0), x1),
            cz = Math.min(Math.max(Math.floor((this.#focus[i + 1] ?? ((z0 + z1 + 1) / 2) * size) / size), z0), z1);
          for (let tz = Math.max(z0, cz - half); tz <= Math.min(z1, cz + half); tz++)
            for (let tx = Math.max(x0, cx - half); tx <= Math.min(x1, cx + half); tx++) offer(tx, tz, Infinity);
        }
      }
    } else {
      // Tiles already built stay a tile's width longer, so walking along a border does not build them over and over.
      // For a replayable mesh the tiles held must follow from the places alone, not from what was built before.
      for (const key of replayable ? [] : this.#built)
        if (this.#byTile.has(key) || this.#wide.size > 0) offer(navTileX3D(key), navTileZ3D(key), radius + size);
      for (let i = 0; i + 1 < this.#focus.length; i += 2) {
        const fx = this.#focus[i]!,
          fz = this.#focus[i + 1]!,
          // Clip before packing the tile key so a distant focus cannot load a tile on the other side.
          firstX = Math.max(-NAV_TILE_HALF_RANGE, Math.floor((fx - radius) / size)),
          firstZ = Math.max(-NAV_TILE_HALF_RANGE, Math.floor((fz - radius) / size)),
          lastX = Math.min(NAV_TILE_HALF_RANGE - 1, Math.floor((fx + radius) / size)),
          lastZ = Math.min(NAV_TILE_HALF_RANGE - 1, Math.floor((fz + radius) / size));
        for (let tz = firstZ; tz <= lastZ; tz++)
          for (let tx = firstX; tx <= lastX; tx++)
            if (this.#byTile.has(navTileKey3D(tx, tz)) || this.#wide.size > 0) offer(tx, tz, radius);
      }
    }
    if (this.#wide.size > 0) for (const key of [...found.keys()]) if (this.#bare(key)) found.delete(key);
    this.#wanted = [...found.keys()].sort((a, b) => found.get(a)! - found.get(b)! || a - b);
    this.#skipped = Math.max(this.#wanted.length - maxTiles, 0);
    if (this.#skipped > 0) this.#wanted.length = maxTiles;
    this.#wantedKeys.clear();
    for (const key of this.#wanted) this.#wantedKeys.add(key);
    this.#cursor = 0;
    for (const key of this.#built)
      if (!this.#wantedKeys.has(key)) {
        this.#built.delete(key);
        this.#dirty.delete(key);
        this.#store.drop(key);
        this.#post({ t: 'drop', key });
      }
  }
  #missing(): number | undefined {
    while (this.#cursor < this.#wanted.length && this.#built.has(this.#wanted[this.#cursor]!)) this.#cursor++;
    return this.#wanted[this.#cursor];
  }
  #tileOf(point: readonly number[]): number {
    const { cell, cells } = this.#options.config;
    return navTileKey3D(
      Math.floor(Math.floor(point[0]! / cell) / cells),
      Math.floor(Math.floor(point[2]! / cell) / cells)
    );
  }

  // ---- jobs ----------------------------------------------------------------------
  #pick(): Job | undefined {
    if (this.#later.length > 0) for (const m of this.#later.splice(0)) this.#join(m);
    if (this.#unsorted.size > 0)
      for (const source of this.#unsorted)
        if (source.kind === 'mesh')
          return { kind: 'sort', source, steps: binNavSource3D(source, this.#size, this.#margin) };
    if (this.#wantedStale) this.#choose();
    const missing = this.#missing(),
      ask = this.#asks[0];
    let changed: number | undefined;
    if (this.#dirty.size > 0)
      for (const key of this.#dirty.keys()) {
        changed = key;
        break;
      }
    if (this.#options.replayable) {
      // A path waits for all the ground there is to be, so that what had been built by then makes no difference.
      if (changed !== undefined) return this.#build(changed, false);
      if (missing !== undefined) return this.#build(missing, true);
      if (!ask) return undefined;
      this.#asks.shift();
      return { kind: 'path', ask, steps: this.#store.search(ask.search) };
    }
    // Paths come first, then changed tiles, then new ground; but no kind of work that never ends, such as a cart that
    // moves every frame, may keep the kinds after it, or before it, waiting for ever.
    if (missing !== undefined && this.#streak >= TURN * PATHS) return this.#build(missing, true);
    if (ask) {
      // A path answers for every change made before it was asked for, and for the ground at both its ends.
      const waits = changed !== undefined && this.#dirty.get(changed)! <= ask.seq;
      if (!waits && (changed === undefined || this.#paths < TURN)) {
        const from = this.#unbuilt(ask.search.start) ?? this.#unbuilt(ask.search.end);
        if (from !== undefined) return this.#build(from, true);
        this.#asks.shift();
        this.#paths = changed === undefined ? 0 : this.#paths + 1;
        this.#streak = missing === undefined ? 0 : this.#streak + 1;
        return { kind: 'path', ask, steps: this.#store.search(ask.search) };
      }
    }
    if (changed !== undefined) {
      this.#paths = 0;
      this.#streak = missing === undefined ? 0 : this.#streak + PATHS;
      return this.#build(changed, false);
    }
    return missing === undefined ? undefined : this.#build(missing, true);
  }
  /** The tile under a point, when it is to be held and was not built yet. */
  #unbuilt(point: readonly number[]): number | undefined {
    const key = this.#tileOf(point);
    return this.#wantedKeys.has(key) && !this.#built.has(key) ? key : undefined;
  }
  #build(key: number, fresh: boolean): Job {
    if (fresh) this.#streak = 0;
    // Changes that arrive while the tile is being built mark it again.
    this.#dirty.delete(key);
    this.#built.add(key);
    return {
      kind: 'tile',
      key,
      steps: this.#builder.build(navTileX3D(key), navTileZ3D(key), this.#sourcesOf(key))
    };
  }
  /** Take one small step of the current job, or start the next; false when there is nothing left to do. */
  step(): boolean {
    if (!this.#job && this.#queue.length > 0) {
      this.#advance();
      // More to carry out, and no path to find first.
      if (this.#begun < this.#queue.length && this.#asks.length === 0) return true;
    }
    const job = (this.#job ??= this.#pick());
    if (!job) {
      this.#tell();
      return false;
    }
    try {
      const { done, value } = job.steps.next();
      if (!done) return true;
      this.#job = undefined;
      if (job.kind === 'sort') this.#unsorted.delete(job.source);
      else if (job.kind === 'path')
        this.#post({ t: 'path', id: job.ask.id, path: value as NavFoundPath3D | undefined });
      else {
        this.#store.put(value as NavTileData3D);
        this.#post({ t: 'tile', data: value as NavTileData3D });
        this.#tell();
      }
    } catch (error) {
      // The job is given up, not tried for ever; the caller hears why.
      this.#job = undefined;
      if (job.kind === 'sort') this.#unsorted.delete(job.source);
      if (job.kind === 'path') this.#post({ t: 'path', id: job.ask.id, path: undefined });
      this.#post(navError3D(job.kind, error));
      this.#tell();
    }
    return true;
  }
  #tell(): void {
    const changed = this.#dirty.size,
      skipped = this.#skipped;
    // Tiles wait in the order they were touched, so the first has the oldest change.
    let first = Infinity;
    if (changed > 0)
      for (const seq of this.#dirty.values()) {
        first = seq;
        break;
      }
    // Tiles left behind are dropped as soon as the wanted ones are chosen, so every built tile is a wanted one.
    const missing = this.#wantedStale ? 1 : this.#wanted.length - this.#built.size,
      seq = this.#unsorted.size > 0 ? 0 : first === Infinity ? this.#seq : first - 1;
    if (
      seq === this.#toldSeq &&
      missing === this.#toldMissing &&
      changed === this.#toldChanged &&
      skipped === this.#toldSkipped
    )
      return;
    this.#toldSeq = seq;
    this.#toldMissing = missing;
    this.#toldChanged = changed;
    this.#toldSkipped = skipped;
    this.#post({ t: 'progress', seq, missing, changed, skipped });
  }
}
export function navError3D(about: string, error: unknown): NavReply3D {
  const known = error instanceof World3DError;
  return {
    t: 'error',
    about,
    code: known ? error.code : 'WORLD3D_RESOURCE_FAILED',
    message: known ? (error.detail ?? error.code) : error instanceof Error ? error.message : String(error)
  };
}

interface Scheduler {
  setImmediate?: (call: () => void) => void;
  setTimeout?: (call: () => void, ms: number) => void;
  MessageChannel?: new () => {
    port1: { onmessage: (() => void) | null };
    port2: { postMessage(message: unknown): void };
  };
  performance?: { now(): number };
}
/** Milliseconds of a steady clock. */
export const navClock3D = (): number => (globalThis as Scheduler).performance?.now() ?? Date.now();

/**
 * Build tiles and find paths on this end of a port for the one `TiledNavMesh3D` on the other. In a worker this is the
 * whole script:
 *     import {serveNavigation3D} from '@egret/engine/world3d';
 *     serveNavigation3D(self);
 */
export function serveNavigation3D(port: NavPort3D): void {
  if (!port || typeof port.postMessage !== 'function') throw new World3DError('WORLD3D_INPUT_INVALID', 'port');
  let core: NavTileCore3D | undefined,
    scheduled = false;
  const scope = globalThis as Scheduler;
  // Between slices the thread looks at its messages, so a fresh obstacle overtakes ground still to be built.
  const channel = scope.setImmediate || !scope.MessageChannel ? undefined : new scope.MessageChannel();
  const run = (): void => {
    scheduled = false;
    const until = navClock3D() + 4;
    let more = core !== undefined;
    while (more && navClock3D() < until) more = core!.step();
    if (more) schedule();
  };
  if (channel) channel.port1.onmessage = run;
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    if (channel) channel.port2.postMessage(0);
    else if (scope.setImmediate) scope.setImmediate(run);
    else scope.setTimeout!(run, 0);
  };
  port.addEventListener('message', event => {
    const message = event.data as NavRequest3D;
    try {
      if (message?.t === 'open') {
        core = new NavTileCore3D(message.options, reply => port.postMessage(reply));
        port.postMessage({ t: 'ready', id: message.id } satisfies NavReply3D);
      } else if (message?.t === 'close') core = undefined;
      else core?.handle(message);
    } catch (error) {
      port.postMessage(navError3D(String(message?.t), error));
    }
    schedule();
  });
  port.start?.();
}
