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
}
/** A source on its way to the core: a mesh names its triangles, which were sent once before. */
export type NavSourceMessage3D =
  | Exclude<NavSource3D, NavMeshSource3D>
  | (Omit<NavMeshSource3D, 'triangles' | 'bins'> & { readonly geometry: number });
export type NavRequest3D =
  | { readonly t: 'open'; readonly options: NavCoreOptions3D }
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
  | { readonly t: 'ready' }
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
  #told = '';
  #job: Job | undefined;
  /** Jobs of the favored kinds taken in a row while others waited. */
  #streak = 0;

  constructor(options: NavCoreOptions3D, post: (message: NavReply3D) => void) {
    this.#options = options;
    this.#post = post;
    this.#size = options.config.cell * options.config.cells;
    this.#margin = navTileBorder3D(options.config) * options.config.cell;
    this.#builder = new NavTileBuilder3D(options.config);
    this.#store = new NavTileStore3D(options.config);
  }

  handle(m: NavRequest3D): void {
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
        this.#store.setLink(m.link);
        this.#restart();
        break;
      case 'unlink':
        this.#store.deleteLink(m.id);
        this.#restart();
        break;
      case 'focus':
        this.#seq = m.seq;
        this.#focus = m.points;
        this.#wantedStale = true;
        break;
      case 'path':
        this.#asks.push({ id: m.id, seq: m.seq, search: m.ask });
        break;
      case 'cancel': {
        const at = this.#asks.findIndex(ask => ask.id === m.id);
        if (at >= 0) this.#asks.splice(at, 1);
        else if (this.#job?.kind === 'path' && this.#job.ask.id === m.id) this.#job = undefined;
        break;
      }
      default:
        throw new World3DError('WORLD3D_INPUT_INVALID', 'unknown navigation message ' + String(m.t));
    }
  }
  /** A search under way starts again when connections change. */
  #restart(): void {
    if (this.#job?.kind === 'path') this.#job.steps = this.#store.search(this.#job.ask.search);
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
    if (needsNavBins3D(source)) this.#unsorted.add(source);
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
    const { radius, maxTiles } = this.#options,
      size = this.#size,
      found = new Map<number, number>();
    const offer = (tx: number, tz: number, reach: number): void => {
      const distance = this.#distance(tx, tz);
      if (distance <= reach) found.set(navTileKey3D(tx, tz), distance);
    };
    if (radius === Infinity) {
      for (const key of this.#byTile.keys()) offer(navTileX3D(key), navTileZ3D(key), Infinity);
      for (const source of this.#wide) {
        const [x0, z0, x1, z1] = this.#range(source);
        // A source may span far more tiles than can be held; only squares near its middle, or the focus, are tried.
        const cx = Math.min(Math.max(Math.floor((this.#focus[0] ?? ((x0 + x1 + 1) / 2) * size) / size), x0), x1),
          cz = Math.min(Math.max(Math.floor((this.#focus[1] ?? ((z0 + z1 + 1) / 2) * size) / size), z0), z1),
          half = Math.ceil(Math.sqrt(maxTiles)) + 1;
        for (let tz = Math.max(z0, cz - half); tz <= Math.min(z1, cz + half); tz++)
          for (let tx = Math.max(x0, cx - half); tx <= Math.min(x1, cx + half); tx++) offer(tx, tz, Infinity);
      }
    } else {
      // Tiles already built stay a tile's width longer, so walking along a border does not build them over and over.
      for (const key of this.#built)
        if (this.#byTile.has(key) || this.#wide.size > 0) offer(navTileX3D(key), navTileZ3D(key), radius + size);
      for (let i = 0; i + 1 < this.#focus.length; i += 2) {
        const fx = this.#focus[i]!,
          fz = this.#focus[i + 1]!;
        for (let tz = Math.floor((fz - radius) / size); tz <= Math.floor((fz + radius) / size); tz++)
          for (let tx = Math.floor((fx - radius) / size); tx <= Math.floor((fx + radius) / size); tx++)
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
    for (const source of this.#unsorted)
      if (needsNavBins3D(source))
        return { kind: 'sort', source, steps: binNavSource3D(source, this.#size, this.#margin) };
    if (this.#wantedStale) this.#choose();
    const missing = this.#missing(),
      ask = this.#asks[0];
    let changed: number | undefined;
    for (const key of this.#dirty.keys()) {
      changed = key;
      break;
    }
    if (ask) {
      // A path answers for every change made before it was asked for, and for the ground at both its ends.
      const waits = changed !== undefined && this.#dirty.get(changed)! <= ask.seq;
      if (!waits && !(changed !== undefined && this.#streak >= 4)) {
        for (const point of [ask.search.start, ask.search.end]) {
          const key = this.#tileOf(point);
          if (this.#wantedKeys.has(key) && !this.#built.has(key)) return this.#build(key);
        }
        this.#asks.shift();
        this.#streak++;
        return { kind: 'path', ask, steps: this.#store.search(ask.search) };
      }
      // While it waits, only the changed tiles matter.
      if (waits) return this.#build(changed!);
    }
    // Something that moves without pause must not keep new ground from being built.
    if (changed !== undefined && (missing === undefined || this.#streak < 4)) {
      this.#streak++;
      return this.#build(changed);
    }
    this.#streak = 0;
    return missing === undefined ? undefined : this.#build(missing);
  }
  #build(key: number): Job {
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
    const changed = this.#dirty.size;
    // Tiles wait in the order they were touched, so the first has the oldest change.
    let first = Infinity;
    for (const seq of this.#dirty.values()) {
      first = seq;
      break;
    }
    // Tiles left behind are dropped as soon as the wanted ones are chosen, so every built tile is a wanted one.
    const missing = this.#wantedStale ? 1 : this.#wanted.length - this.#built.size,
      seq = this.#unsorted.size > 0 ? 0 : first === Infinity ? this.#seq : first - 1,
      told = seq + ',' + missing + ',' + changed + ',' + this.#skipped;
    if (told === this.#told) return;
    this.#told = told;
    this.#post({ t: 'progress', seq, missing, changed, skipped: this.#skipped });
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
 * Build tiles and find paths on this end of a port for the `TiledNavMesh3D` on the other. In a worker this is the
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
        port.postMessage({ t: 'ready' } satisfies NavReply3D);
      } else if (message?.t === 'close') core = undefined;
      else core?.handle(message);
    } catch (error) {
      port.postMessage(navError3D(String(message?.t), error));
    }
    schedule();
  });
  port.start?.();
}
