// Characters with bones: clips that fade into each other, clothes, colours, marks in a clip, and things held in a hand.
// They play the same .bones.json files that `wing.slot2d` plays and Wing's skeleton editor opens. Fades, repeats and
// marks keep the timing DragonBones had in Egret 5, so a game that waited for them still fits.
//
//   const rig = await loadRig(game, wing.asset('actor-keeper'));   // once
//   const cast = new Cast();                                       // the clock of a scene
//   const keeper = cast.add(new Actor(rig));
//   layer.addChild(keeper);
//   keeper.play('attack', { fade: 0.12, times: 1, then: 'idle' });
//   // in update(seconds): cast.update(seconds);
import {
  createSharedGeometry2D, createSharedMaterial2D, Mesh2D, Sprite,
  type AssetLease, type DisplayObject, type PlayGame, type SharedGeometry2D, type SharedMaterial2D, type Texture
} from '@egret/2d';

/** A mark that an artist put into a clip. */
export interface ActorEvent {
  readonly name: string;
  readonly clip: string;
  /** Seconds into the clip. */
  readonly time: number;
  readonly int: number;
  readonly float: number;
  readonly string: string;
  /** What DragonBones could say more: the bone or slot meant, and numbers and texts beyond the first. */
  readonly bone?: string;
  readonly slot?: string;
  readonly ints?: readonly number[];
  readonly floats?: readonly number[];
  readonly strings?: readonly string[];
}
export interface PlayClip {
  /** Seconds in which the pose before goes over into this clip; 0, at once, unless given. */
  readonly fade?: number;
  /** How often it plays, 0 for ever. What the skeleton says unless given. */
  readonly times?: number;
  readonly speed?: number;
  /** Where it begins, from 0 to 1. */
  readonly from?: number;
  /** After the last time: a clip, with the same fade, or anything else. Without it the last pose stays. */
  readonly then?: string | (() => void);
  /** Runs while it fades in. Otherwise it waits on its first pose until the fade is over, as DragonBones did. */
  readonly run?: boolean;
  /**
   * Whether it ends the overlays too, with the same fade. Unless given it does when no `fade` is: that is what `play`
   * did in DragonBones, while `fadeIn`, even with 0, left the other layers alone.
   */
  readonly alone?: boolean;
}
export interface Overlay extends PlayClip {
  /** The bones that the overlay moves, each with all below it. */
  readonly bones: readonly string[];
}
/** A place in the coordinates of the actor: `actor.localToGlobal(x, y)` gives the place on the stage. */
export interface BonePlace {
  readonly x: number;
  readonly y: number;
  /** Degrees, clockwise. */
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

// ---- The file -----------------------------------------------------------------------------------------------------

/** A number over time in straight pieces; `hold[i]` keeps `v[i]` until the next key. */
interface Track {
  readonly t: number[];
  readonly v: number[];
  readonly hold: boolean[];
}
/** What a slot can show: triangles on a page, their corners said from one bone or from several. */
interface Picture {
  readonly page: number;
  readonly count: number;
  readonly uvs: number[];
  readonly triangles: readonly number[];
  readonly points: number[];
  /** For a mesh that several bones pull: per corner the end of its rows in `bones` and `weights`. */
  readonly ends?: number[];
  readonly bones?: number[];
  readonly weights?: number[];
  readonly color: readonly number[];
  /** Most of it can be seen through: a veil, a glow. */
  readonly soft: boolean;
}
interface Bone {
  readonly name: string;
  readonly parent: number;
  readonly rest: number[];
}
interface Slot {
  readonly name: string;
  readonly bone: number;
  readonly picture: string | null;
  readonly color: readonly number[];
  readonly blend: 'normal' | 'add-accumulate' | 'multiply-factor' | 'screen';
  /** The slot that holds this one's added light. */
  readonly flash: number;
  readonly hidden: boolean;
}
interface Clip {
  readonly name: string;
  readonly seconds: number;
  readonly times: number;
  readonly bones: { readonly bone: number; readonly at: number; readonly track: Track }[];
  readonly shows: Map<number, { readonly t: number[]; readonly names: (string | null)[] }>;
  readonly colors: Map<number, (Track | undefined)[]>;
  readonly bends: { readonly slot: number; readonly picture: Picture; readonly track: Track; readonly shapes: number[][] }[];
  readonly orders: { readonly t: number; readonly order: number[] }[];
  readonly events: ActorEvent[];
  /** For every bone that keeps its own direction: how this clip turns the bones above it. */
  readonly above: { readonly bone: number; readonly tracks: Track[] }[];
}
interface Region {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly turn: number;
}

/** x, y, rotation, scaleX, scaleY, shearX, shearY. */
const PARTS = 7;
/** Which numbers of a bone a timeline moves, and under which names its keys say them. */
const MOVES: Record<string, [number, string, string?]> = {
  translate: [0, 'x', 'y'], translatex: [0, 'value'], translatey: [1, 'value'], rotate: [2, 'value'],
  scale: [3, 'x', 'y'], scalex: [3, 'value'], scaley: [4, 'value'], shear: [5, 'x', 'y'], shearx: [5, 'value'], sheary: [6, 'value']
};
const BLENDS = { normal: 'normal', additive: 'add-accumulate', multiply: 'multiply-factor', screen: 'screen' } as const;
const FLASH = '.flash';
const RAD = Math.PI / 180;

/**
 * Straight pieces from keys. A curve becomes ten of them, the same ten that Wing's own player joins. `less` is taken
 * away from every value.
 */
function trackOf(keys: readonly any[], read: (key: any) => number, channel = 0, less = 0): Track {
  const track: Track = { t: [], v: [], hold: [] };
  const put = (t: number, v: number, hold = false) => {
    track.t.push(t);
    track.v.push(v - less);
    track.hold.push(hold);
  };
  keys.forEach((key, i) => {
    const time = key.time ?? 0, value = read(key), next = keys[i + 1], curve = key.curve;
    put(time, value, curve === 'stepped');
    if (!next || !Array.isArray(curve)) return;
    const [ax, ay, bx, by] = curve.slice(channel * 4, channel * 4 + 4), end = next.time ?? 0, to = read(next);
    for (let k = 1; k < 10; k++) {
      const s = k / 10, r = 1 - s, p = r * r * r, q = 3 * r * r * s, u = 3 * r * s * s, w = s * s * s;
      put(p * time + q * ax + u * bx + w * end, p * value + q * ay + u * by + w * to);
    }
  });
  return track;
}
const NEVER: Track = { t: [], v: [], hold: [] };
/** The last key at or before a time, or -1. */
function keyAt(t: readonly number[], time: number): number {
  let low = 0, high = t.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (t[middle]! <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
/** The value at a time; `rest` before the first key. */
function valueAt(track: Track, time: number, rest: number): number {
  const i = keyAt(track.t, time), v = track.v[i];
  if (v === undefined) return rest;
  const next = track.v[i + 1];
  if (next === undefined || track.hold[i]) return v;
  return v + ((next - v) * (time - track.t[i]!)) / (track.t[i + 1]! - track.t[i]!);
}
/** Keys were set on frames: give back the digits that the file rounded away, so that marks come neither early nor late. */
function onFrames(value: any, fps: number): void {
  if (!value || typeof value !== 'object') return;
  if (typeof value.time === 'number') {
    const frame = Math.round(value.time * fps);
    if (Math.abs(frame / fps - value.time) < 2e-6) value.time = frame / fps;
  }
  for (const inner of Object.values(value)) onFrames(inner, fps);
}
const hex = (text: string, at: number) => parseInt(text.slice(at * 2, at * 2 + 2), 16) / 255;
const colorOf = (text: string | undefined): number[] => [0, 1, 2, 3].map(i => (text === undefined || (i === 3 && text.length < 8) ? 1 : hex(text, i)));

function readAtlas(text: string): { pages: { name: string; width: number; height: number; nearest: boolean }[]; regions: Map<string, Region> } {
  const pages: { name: string; width: number; height: number; nearest: boolean }[] = [], regions = new Map<string, Region>();
  let fresh = true, name = '', fields: Record<string, string[]> = {};
  const close = () => {
    if (!name) return;
    const [x, y, width, height] = (fields.bounds ?? [...(fields.xy ?? []), ...(fields.size ?? [])]).map(Number) as [number, number, number, number];
    const [left = 0, bottom = 0, fullWidth = width, fullHeight = height] = (fields.offsets ?? [...(fields.offset ?? []), ...(fields.orig ?? [])]).map(Number);
    const turn = fields.rotate?.[0] === 'true' ? 90 : Number(fields.rotate?.[0]) || 0;
    regions.set(name, { page: pages.length - 1, x, y, width, height, left, top: fullHeight - bottom - height, fullWidth, fullHeight, turn });
    name = '';
    fields = {};
  };
  for (const line of text.split(/\r?\n/)) {
    const words = line.trim(), colon = words.indexOf(':');
    if (!words) {
      close();
      fresh = true;
    } else if (fresh) {
      pages.push({ name: words, width: 0, height: 0, nearest: false });
      fresh = false;
    } else if (colon < 0) {
      close();
      name = words;
    } else {
      const key = words.slice(0, colon).trim(), values = words.slice(colon + 1).split(',').map(v => v.trim()), page = pages[pages.length - 1]!;
      if (name) fields[key] = values;
      else if (key === 'size') Object.assign(page, { width: Number(values[0]), height: Number(values[1]) });
      else if (key === 'filter') page.nearest = values[0] === 'Nearest';
    }
  }
  close();
  return { pages, regions };
}

/** A skeleton with its clips and pictures, read once and shared by all its actors. `loadRig` makes one. */
export class Rig {
  /** The clips by name, and their seconds. */
  readonly clips: Readonly<Record<string, number>>;
  readonly skins: readonly string[];
  /** @internal */ readonly bones: Bone[];
  /** @internal */ readonly slots: Slot[];
  /** @internal */ readonly moves = new Map<string, Clip>();
  /** @internal */ readonly pictures = new Map<string, Picture>();
  /** @internal */ readonly boneAt: Map<string, number>;
  /** @internal */ readonly slotAt: Map<string, number>;
  /** @internal */ readonly old: any;
  /** @internal Bones that did not turn with their parents in the old skeleton, and all bones above each. */
  readonly upright: { readonly bone: number; readonly above: number[] }[];
  readonly #regions: Map<string, Region>;
  readonly #pages: { width: number; height: number; nearest: boolean }[];
  /** @internal */ readonly leases: (AssetLease<Texture> | undefined)[] = [];
  readonly #materials = new Map<string, SharedMaterial2D>();

  /** @internal */
  constructor(file: any, atlas: ReturnType<typeof readAtlas>) {
    this.#regions = atlas.regions;
    this.#pages = atlas.pages;
    this.old = file._wingBonesMeta?.dragonBones ?? {};
    this.boneAt = new Map(file.bones.map((b: any, i: number) => [b.name, i]));
    this.bones = file.bones.map((b: any) => ({
      name: b.name,
      parent: b.parent === undefined ? -1 : this.boneAt.get(b.parent)!,
      rest: [b.x ?? 0, b.y ?? 0, b.rotation ?? 0, b.scaleX ?? 1, b.scaleY ?? 1, b.shearX ?? 0, b.shearY ?? 0]
    }));
    this.upright = (this.old.upright ?? []).map((name: string) => {
      const bone = this.boneAt.get(name)!, above: number[] = [];
      for (let p = this.bones[bone]!.parent; p >= 0; p = this.bones[p]!.parent) above.push(p);
      return { bone, above };
    });
    const slots: any[] = file.slots ?? [];
    this.slotAt = new Map(slots.map((s, i) => [s.name, i]));
    this.slots = slots.map(s => ({
      name: s.name,
      bone: this.boneAt.get(s.bone)!,
      picture: s.visible === false ? null : (s.attachment ?? null),
      color: colorOf(s.color),
      blend: BLENDS[(s.blend ?? 'normal') as keyof typeof BLENDS],
      flash: this.slotAt.get(s.name + FLASH) ?? -1,
      hidden: s.name.endsWith(FLASH) && this.slotAt.has(s.name.slice(0, -FLASH.length))
    }));
    this.skins = (file.skins ?? []).map((s: any) => s.name);
    for (const skin of file.skins ?? [])
      for (const [slot, list] of Object.entries<any>(skin.attachments ?? {})) {
        if (this.slots[this.slotAt.get(slot)!]!.hidden) continue; // the slot below draws its light itself
        for (const [key, a] of Object.entries<any>(list)) this.pictures.set(`${skin.name}\n${slot}\n${key}`, this.#picture(a, key));
      }
    onFrames(file.animations, file.skeleton?.fps || 24);
    onFrames(this.old.events, file.skeleton?.fps || 24);
    for (const [name, a] of Object.entries<any>(file.animations ?? {})) this.moves.set(name, this.#clip(name, a));
    this.clips = Object.fromEntries([...this.moves].map(([name, c]) => [name, c.seconds]));
  }
  /** How many seconds a clip lasts, 0 if there is none of that name. */
  seconds(clip: string): number {
    return this.clips[clip] ?? 0;
  }
  /**
   * A picture out of the skeleton's sheet by itself, for a portrait or an icon. Its upper left corner is at 0, 0, and it
   * has no empty border, as `getTextureDisplay` gave it in Egret 5.
   */
  picture(name: string): Sprite {
    const { page: at, x, y, width, height, turn } = this.#region(name), page = this.#pages[at]!, lease = this.leases[at], node = new Sprite();
    if (!lease) throw Error(`The page of ${name} is not loaded`);
    const [w, h] = turn === 90 || turn === 270 ? [height, width] : [width, height], [u, v, r, b] = [x / page.width, y / page.height, (x + w) / page.width, (y + h) / page.height];
    // The corners on the page, clockwise from the upper left one of the picture.
    const corners = [[u, v], [r, v], [r, b], [u, b]], first = turn / 90;
    const mesh = new Mesh2D<SharedGeometry2D>(lease, createSharedGeometry2D({
      positions: new Float32Array([0, 0, width, 0, width, height, 0, height]), uvs: new Float32Array([0, 1, 2, 3].flatMap(i => corners[(i + 4 - first) % 4]!)),
      indices: new Uint16Array([0, 1, 2, 2, 3, 0]), lightColors: new Float32Array(16).fill(1), darkColors: new Float32Array(12)
    }));
    mesh.sharedMaterial = this.material(at, 'normal');
    node.addChild(mesh);
    return node;
  }
  /** How large such a picture is. */
  size(name: string): { readonly width: number; readonly height: number } {
    const { width, height } = this.#region(name);
    return { width, height };
  }
  /** Lets go of the sheet. Actors of the rig must be gone. */
  dispose(): void {
    for (const lease of this.leases.splice(0)) lease?.release();
  }
  /** @internal */
  material(page: number, blend: Slot['blend']): SharedMaterial2D {
    const nearest = this.#pages[page]!.nearest, key = blend + nearest;
    let material = this.#materials.get(key);
    // Colours between pixels are mixed as stored, which is how Egret 5 enlarged its pictures.
    if (!material) this.#materials.set(key, (material = createSharedMaterial2D({ blend, filter: nearest ? 'nearest' : 'linear-srgb', samplingDomain: 'page' })));
    return material;
  }

  #region(name: string): Region {
    const region = this.#regions.get(name);
    if (!region) throw Error(`No picture ${name} in the sheet: ${[...this.#regions.keys()].join(', ')}`);
    return region;
  }
  #picture(a: any, key: string): Picture {
    const path = a.path ?? a.name ?? key, r = this.#region(path);
    const page = this.#pages[r.page]!, uvs: number[] = [], color = colorOf(a.color), soft = this.old.soft?.includes(path) ?? false;
    /** From a pixel of the whole picture to the page; `turn` says how the packed part lies there. */
    const map = (x: number, y: number) => {
      const p = x - r.left, q = y - r.top;
      const [u, v] = r.turn === 90 ? [q, r.width - p] : r.turn === 180 ? [r.width - p, r.height - q] : r.turn === 270 ? [r.height - q, p] : [p, q];
      uvs.push((r.x + u) / page.width, (r.y + v) / page.height);
    };
    if (a.type !== 'mesh') {
      const c = Math.cos((a.rotation ?? 0) * RAD), s = Math.sin((a.rotation ?? 0) * RAD), points: number[] = [];
      for (const [x, y] of [[r.left, r.top], [r.left + r.width, r.top], [r.left + r.width, r.top + r.height], [r.left, r.top + r.height]] as const) {
        const px = (x / r.fullWidth - 0.5) * a.width * (a.scaleX ?? 1), py = (0.5 - y / r.fullHeight) * a.height * (a.scaleY ?? 1);
        points.push(px * c - py * s + (a.x ?? 0), px * s + py * c + (a.y ?? 0));
        map(x, y);
      }
      return { page: r.page, count: 4, uvs, triangles: [0, 1, 2, 2, 3, 0], points, color, soft };
    }
    for (let i = 0; i < a.uvs.length; i += 2) map(a.uvs[i] * r.fullWidth, a.uvs[i + 1] * r.fullHeight);
    const count = a.uvs.length / 2, given: number[] = a.vertices;
    if (given.length === a.uvs.length) return { page: r.page, count, uvs, triangles: a.triangles, points: given, color, soft };
    const points: number[] = [], ends: number[] = [], bones: number[] = [], weights: number[] = [];
    for (let i = 0; i < given.length; ) {
      for (let n = given[i++]!; n > 0; n--, i += 4) {
        bones.push(given[i]!);
        points.push(given[i + 1]!, given[i + 2]!);
        weights.push(given[i + 3]!);
      }
      ends.push(bones.length);
    }
    return { page: r.page, count, uvs, triangles: a.triangles, points, ends, bones, weights, color, soft };
  }

  #clip(name: string, a: any): Clip {
    const old = this.old.clips?.[name], count = this.slots.length;
    const clip: Clip = { name, seconds: lastKey(a), times: old?.plays ?? 0, bones: [], shows: new Map(), colors: new Map(), bends: [], orders: [], events: [], above: [] };
    for (const [bone, lines] of Object.entries<any>(a.bones ?? {}))
      for (const [kind, keys] of Object.entries<any>(lines)) {
        const move = MOVES[kind], b = this.boneAt.get(bone)!;
        if (!move) throw Error(`Clip ${name} moves ${bone} in a way that is not known here: ${kind}`);
        const [part, ...fields] = move, size = part === 3 || part === 4;
        // Kept as the distance from the resting pose, so that clips can be mixed by adding.
        fields.forEach((field, i) => clip.bones.push({ bone: b, at: b * PARTS + part + i, track: trackOf(keys, k => k[field!] ?? (size ? 1 : 0), i, size ? 1 : 0) }));
      }
    for (const { bone, above } of this.upright) clip.above.push({ bone, tracks: clip.bones.filter(t => t.at === t.bone * PARTS + 2 && above.includes(t.bone)).map(t => t.track) });
    for (const [slot, lines] of Object.entries<any>(a.slots ?? {})) {
      const s = this.slotAt.get(slot)!, color: (Track | undefined)[] = [];
      if (lines.attachment) clip.shows.set(s, { t: lines.attachment.map((k: any) => k.time ?? 0), names: lines.attachment.map((k: any) => k.name ?? null) });
      const keys = lines.rgba ?? lines.rgb;
      if (keys) for (let i = 0; i < (lines.rgba ? 4 : 3); i++) color[i] = trackOf(keys, k => hex(k.color, i), i);
      if (lines.alpha) color[3] = trackOf(lines.alpha, k => k.value ?? 1);
      if (color.length) clip.colors.set(s, color);
    }
    for (const [skin, bySlot] of Object.entries<any>(a.attachments ?? {}))
      for (const [slot, byName] of Object.entries<any>(bySlot))
        for (const [key, lines] of Object.entries<any>(byName)) {
          const s = this.slotAt.get(slot)!, picture = this.pictures.get(`${skin}\n${slot}\n${key}`);
          if (!lines.deform || !picture) continue;
          const shapes = lines.deform.map((k: any) => {
            const shape = new Array<number>(picture.points.length).fill(0);
            (k.vertices ?? []).forEach((v: number, i: number) => (shape[(k.offset ?? 0) + i] = v));
            return shape;
          });
          // The curve between two shapes runs from 0 to 1: make it run from one shape's number to the next one's.
          const steps = lines.deform.map((k: any, i: number) => ({ ...k, at: i, curve: Array.isArray(k.curve) ? [k.curve[0], i + k.curve[1], k.curve[2], i + k.curve[3]] : k.curve }));
          clip.bends.push({ slot: s, picture, track: trackOf(steps, k => k.at), shapes });
        }
    for (const key of a.drawOrder ?? []) {
      const order = new Array<number>(count).fill(-1), moved = new Set<number>();
      for (const { slot, offset } of key.offsets ?? []) {
        const s = this.slotAt.get(slot)!;
        order[s + offset] = s;
        moved.add(s);
      }
      for (let i = 0, free = 0; i < count; i++) {
        if (moved.has(i)) continue;
        while (order[free] !== -1) free++;
        order[free] = i;
      }
      clip.orders.push({ t: key.time ?? 0, order });
    }
    const more: any[] = (this.old.events ?? []).filter((e: any) => e.clip === name);
    for (const e of a.events ?? []) {
      const { clip: _, time: __, ...rest } = more.find(m => m.name === e.name && Math.abs(m.time - (e.time ?? 0)) < 1e-4) ?? {};
      clip.events.push({ ...rest, name: e.name, clip: name, time: e.time ?? 0, int: e.int ?? 0, float: e.float ?? 0, string: e.string ?? '' });
    }
    return clip;
  }
}
/** A clip lasts until the last key in it. */
function lastKey(value: any): number {
  if (Array.isArray(value)) return value.reduce((most, key) => Math.max(most, key?.time ?? 0), 0);
  return value && typeof value === 'object' ? Math.max(0, ...Object.values(value).map(lastKey)) : 0;
}

/** Reads a `.bones.json` with its sheet. `url` is what `wing.asset('actor-…')` gives. */
export async function loadRig(game: PlayGame, url: string | null): Promise<Rig> {
  if (!url) throw Error('No skeleton file: is the slot filled?');
  const get = async (address: string) => {
    const reply = await fetch(address);
    if (!reply.ok) throw Error(`${address} answers ${reply.status}`);
    return reply;
  };
  const file = await (await get(url)).json(), meta = file._wingBonesMeta;
  if (file.format !== 'egret.bones/1' || !meta?.atlasUrl) throw Error(`${url} is not a skeleton of Wing`);
  const atlas = readAtlas(await (await get(meta.atlasUrl)).text()), rig = new Rig(file, atlas);
  const used = new Set([...rig.pictures.values()].map(p => p.page));
  await Promise.all(atlas.pages.map(async (page, i) => {
    if (used.has(i)) rig.leases[i] = await game.browser.loadTexture(meta.pageUrls?.[page.name] ?? meta.textureUrl);
  }));
  return rig;
}

// ---- Playing ------------------------------------------------------------------------------------------------------

/** One playing of a clip. */
interface Run {
  readonly clip: Clip;
  /** Seconds since the start, all repeats together. */
  total: number;
  readonly times: number;
  speed: number;
  readonly fade: number;
  /** The fade that was asked for, also for the clip after this one. */
  readonly wish: number;
  readonly runs: boolean;
  /** How far the fade is: 1 when the clip stands alone. */
  share: number;
  waited: number;
  started: boolean;
  /** Whether it has played its last time, and whether that was before this step. */
  done: boolean;
  over: boolean;
  then: PlayClip['then'];
  /** Whether `hold` made it, which leaves pictures and their order alone. */
  held: boolean;
  /** What it said last of the slots and their order. It speaks again when that changes, and the last word counts. */
  readonly said: { readonly shown: (string | null | undefined)[]; readonly tone: Float64Array; order?: readonly number[] };
  /** Once another clip took over: how long this one takes to go, from which share. */
  leaving?: { readonly seconds: number; readonly from: number; passed: number };
}
interface Layer {
  readonly name: string;
  /** By bone; without it the layer moves the whole figure. */
  mask: Uint8Array | undefined;
  runs: Run[];
  /** An armature that was nested in the old one: it goes on by itself, whatever the figure does. */
  readonly nested: boolean;
}
/** Pictures that go into one mesh. `light` and `dark` are what white and black of the picture become. */
interface Row {
  readonly page: number;
  readonly blend: Slot['blend'];
  count: number;
  size: number;
  readonly parts: { readonly slot: number; readonly name: string; readonly picture: Picture; readonly light: readonly number[]; readonly dark: readonly number[] }[];
}
type Told = { readonly kind: 'mark'; readonly event: ActorEvent } | { readonly kind: 'loop' | 'end'; readonly run: Run };

const toLight = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toCode = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
/** Whether something is seen through, by itself or by what holds it. */
const faded = (node: DisplayObject | undefined): boolean => node !== undefined && (node.alpha < 1 || faded(node.parent));
const channels = (color: number) => [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
/**
 * Egret 5 cut a brightened colour off at white before it made it see-through or tinted it. Two drawings cannot cut, but by these
 * numbers, fitted for every tenth of added light, they come within 18 of 255 of it: how much of the colour the first
 * keeps, and what the second adds on white and on black.
 */
const CUT: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [1, 0.003, 0.012], [1, 0.003, 0.048], [1, 0, 0.091], [0.86, 0.001, 0.177], [0.716, 0.006, 0.279],
  [0.558, 0.022, 0.405], [0.391, 0.061, 0.553], [0.202, 0.168, 0.724], [0.044, 0.503, 0.886], [0, 1, 1], [0, 1, 1]
];
const PLAIN = { tint: [1, 1, 1], light: [0, 0, 0] };

/** The end of a clip that repeats is its beginning: stop a hair before it. */
const within = (progress: number) => Math.max(0, Math.min(1 - 1e-6, progress));
/** Seconds into the clip. */
function clipTime(run: Run): number {
  const { seconds } = run.clip;
  if (run.done || seconds <= 0) return run.done ? seconds : 0;
  const t = run.total % seconds;
  return run.times && run.total >= run.times * seconds ? seconds : t;
}
const shareOf = (run: Run) => (run.leaving ? run.leaving.from * Math.max(0, 1 - run.leaving.passed / run.leaving.seconds) : run.share);

/**
 * A figure on the stage. It is a sprite: place, turn, mirror (`scaleX = -1`), fade and tween it as any other. It moves
 * only when its `Cast` is updated, or by `advance`. `game.remove(actor)` ends it.
 */
export class Actor extends Sprite {
  readonly rig: Rig;
  /** How fast all its clips run; 0 stands still. */
  speed = 1;
  /** @internal */ cast: Cast | undefined;
  readonly #body = new Sprite();
  #skin = 'default';
  #paint = PLAIN;
  readonly #painted = new Map<number, typeof PLAIN>();
  readonly #layers: Layer[];
  readonly #pins = new Map<number, string | null>();
  readonly #bends = new Map<number, number[]>();
  readonly #held: { readonly holder: Sprite; readonly bone: number; readonly slot: number }[] = [];
  readonly #shown: (string | null)[];
  /** Per slot red, green, blue and alpha, and the colour its flash adds; as stored in pictures, 0 to 1. */
  readonly #tone: Float64Array;
  readonly #local: Float64Array;
  readonly #world: Float64Array;
  readonly #left: Float64Array;
  #order: readonly number[];
  readonly #plain: readonly number[];
  readonly #meshes: Mesh2D<SharedGeometry2D>[] = [];
  #shape = '';
  #told: Told[] = [];
  #busy = false;
  /** Whether something was asked for that the pose does not show yet, and whether the meshes show the pose. */
  #changed = false;
  #drawn = false;
  readonly #hear = { mark: new Set<(event: ActorEvent) => void>(), loop: new Set<(clip: string) => void>(), end: new Set<(clip: string) => void>() };

  constructor(rig: Rig, skin = 'default') {
    super();
    this.rig = rig;
    this.#skin = skin;
    this.#local = new Float64Array(rig.bones.length * PARTS);
    this.#world = new Float64Array(rig.bones.length * 6);
    this.#left = new Float64Array(rig.bones.length);
    this.#tone = new Float64Array(rig.slots.length * 7);
    this.#shown = rig.slots.map(s => s.picture);
    this.#plain = this.#order = rig.slots.map((_, i) => i);
    this.#layers = [{ name: '', mask: undefined, runs: [], nested: false }];
    this.addChild(this.#body);
    rig.slots.forEach((slot, s) => this.#tone.set(slot.color, s * 7));
    for (const { clip, bones } of rig.old.layers ?? [])
      if (rig.moves.has(clip)) this.#layers.push({ name: clip, mask: this.#mask(bones), runs: [this.#start(clip, 0, {})], nested: true });
    this.#settle();
    this.#refresh();
  }

  // -- Clips --

  /** The clip played last. */
  get clip(): string | null {
    return this.#layers[0]!.runs.at(-1)?.clip.name ?? null;
  }
  /** Whether that clip has played its last time. */
  get done(): boolean {
    return this.#layers[0]!.runs.at(-1)?.done ?? true;
  }
  /** Seconds into that clip. */
  get time(): number {
    const run = this.#layers[0]!.runs.at(-1);
    return run ? clipTime(run) : 0;
  }
  /** Plays a clip from its start. A name the skeleton does not know changes nothing. */
  play(clip: string, options: PlayClip = {}): this {
    if (!this.rig.moves.has(clip)) return this.#unknown(clip);
    if (options.alone ?? options.fade === undefined) for (const layer of this.#layers) if (layer.name && !layer.nested) this.#end(layer, options.fade ?? 0);
    return this.#put(this.#layers[0]!, clip, options);
  }
  /**
   * Plays a clip on some bones only, over everything below: a wave of the hand while walking. Each `layer` has a name;
   * a layer that came later wins over the ones before. `null` ends the layer. As in DragonBones, a picture that it
   * showed stays until a clip begins or shows another one there: `play` the clip below again to have its own back.
   */
  overlay(layer: string, clip: string | null, options: Partial<Overlay> = {}): this {
    let found = this.#layers.find(l => l.name === layer && !l.nested);
    if (clip === null) {
      if (found && layer) this.#end(found, options.fade ?? 0);
      return this.#refresh();
    }
    if (!layer) throw Error('An overlay needs a name');
    if (!this.rig.moves.has(clip)) return this.#unknown(clip);
    if (!found) {
      if (!options.bones?.length) throw Error(`The overlay ${layer} says no bones`);
      this.#layers.push((found = { name: layer, mask: undefined, runs: [], nested: false }));
    }
    if (options.bones) found.mask = this.#mask(options.bones);
    return this.#put(found, clip, options);
  }
  /**
   * Stands still in a clip, `progress` from 0 to 1, and ends the overlays. As in DragonBones, that moves and colours the
   * figure, but pictures and the order of the slots stay as they were.
   */
  hold(clip: string, progress: number): this {
    const run = this.#layers[0]!.runs.at(-1);
    if (run?.clip.name === clip && run.speed === 0 && run.share >= 1 && !this.#layers.some(l => l.name && !l.nested)) {
      run.total = within(progress) * run.clip.seconds;
      this.#settle();
      return this.#refresh();
    }
    for (const layer of this.#layers) if (layer.name && !layer.nested) layer.runs = [];
    return this.#put(this.#layers[0]!, clip, { from: progress, speed: 0, times: 0 }, true);
  }

  // -- Looks --

  /**
   * Changes what a slot shows: the number of the picture in the old skeleton, its name, or `null` for nothing. It
   * stays through all clips; without a second argument the clips decide again.
   */
  show(slot: string, what?: number | string | null): this {
    const s = this.#slot(slot);
    if (what === undefined) this.#pins.delete(s);
    else {
      const name = typeof what === 'number' ? (this.rig.old.displays?.[slot]?.[what] ?? null) : what;
      if (name !== null && !this.#find(s, name)) throw Error(`The slot ${slot} has no picture ${String(what)}`);
      this.#pins.set(s, name);
    }
    return this.#refresh();
  }
  /** What a slot shows now. */
  shows(slot: string): string | null {
    return this.#picked(this.#slot(slot));
  }
  /** The skin: the set of pictures; what it does not have comes from `default`. */
  get skin(): string {
    return this.#skin;
  }
  set skin(name: string) {
    if (!this.rig.skins.includes(name)) throw Error(`No skin ${name}: ${this.rig.skins.join(', ')}`);
    this.#skin = name;
    this.#refresh();
  }
  /**
   * Colours the figure, or one slot of it: `tint` multiplies every colour, `light` is added after that. White light
   * makes a white shape, a black tint with some light a shape in that light's colour.
   */
  paint(tint = 0xffffff, light = 0, slot?: string): this {
    const paint = { tint: channels(tint), light: channels(light) };
    if (slot === undefined) this.#paint = paint;
    else this.#painted.set(this.#slot(slot), paint);
    return this.#refresh();
  }

  // -- Bones --

  /** Where a bone is now. */
  bone(name: string): BonePlace {
    const [a, b, c, d, x, y] = this.#place(this.#bone(name));
    return { x, y, rotation: Math.atan2(b, a) / RAD, scaleX: Math.hypot(a, b), scaleY: (a * d - b * c < 0 ? -1 : 1) * Math.hypot(c, d) };
  }
  /** Moves a bone on top of what its clip does: degrees clockwise, pixels, and sizes to multiply. `null` ends it. */
  nudge(bone: string, by: Partial<BonePlace> | null): this {
    const b = this.#bone(bone);
    if (by) this.#bends.set(b, [by.x ?? 0, -(by.y ?? 0), -(by.rotation ?? 0), by.scaleX ?? 1, by.scaleY ?? 1]);
    else this.#bends.delete(b);
    return this.#refresh();
  }
  /**
   * Hangs a display object on the figure. On a slot it lies between the slots behind and before it and fades when a
   * clip fades the slot, on a bone it lies in front of everything. Its own place, size and alpha count on top of that.
   * It leaves with `game.remove` or with the figure.
   */
  attach<T extends DisplayObject>(node: T, to: string): T {
    const slot = this.rig.slotAt.get(to) ?? -1, bone = slot < 0 ? this.#bone(to) : this.rig.slots[slot]!.bone, holder = new Sprite();
    holder.addChild(node);
    this.#held.push({ holder, bone, slot: slot < 0 ? Infinity : slot });
    this.#shape = '';
    this.#refresh();
    return node;
  }

  // -- Listening --

  /** Hears the marks in the clips, those of overlays too. Gives back what ends the listening. */
  onEvent(listener: (event: ActorEvent) => void): () => void {
    this.#hear.mark.add(listener);
    return () => this.#hear.mark.delete(listener);
  }
  /** Hears the end of every repeat, the last one too. */
  onLoop(listener: (clip: string) => void): () => void {
    this.#hear.loop.add(listener);
    return () => this.#hear.loop.delete(listener);
  }
  /** Hears when a clip has played its last time. */
  onEnd(listener: (clip: string) => void): () => void {
    this.#hear.end.add(listener);
    return () => this.#hear.end.delete(listener);
  }

  // -- Time --

  /** Moves this figure by itself; a `Cast` does it for all of its figures. */
  advance(seconds: number): void {
    this.step(seconds);
    this.tell();
  }
  /** @internal */
  step(seconds: number): void {
    const dt = seconds * this.speed;
    this.#busy = true;
    if (dt > 0) {
      for (const layer of this.#layers) {
        for (const run of layer.runs) this.#move(run, dt, !layer.nested);
        layer.runs = layer.runs.filter(({ leaving }) => !leaving || leaving.passed < leaving.seconds);
      }
      for (let i = this.#layers.length - 1; i > 0; i--) if (!this.#layers[i]!.runs.length) this.#layers.splice(i, 1);
      this.#settle(true);
      this.#pose();
      this.#drawn = false;
    }
  }
  /** @internal */
  tell(): void {
    const told = this.#told;
    this.#told = [];
    for (const t of told) {
      if (this.isDisposed) return;
      if (t.kind === 'mark') for (const f of [...this.#hear.mark]) f(t.event);
      else for (const f of [...this.#hear[t.kind]]) f(t.run.clip.name);
      if (t.kind !== 'end') continue;
      const { run } = t, { then, wish: fade } = run, layer = this.#layers.find(l => l.runs.at(-1) === run);
      run.then = undefined;
      if (typeof then === 'function') then();
      // Whoever listened may have chosen another clip already.
      else if (then !== undefined && layer) this.#put(layer, then, { fade });
    }
    this.#busy = false;
    if (this.isDisposed) return;
    if (this.#changed) this.#pose();
    if (this.#changed || !this.#drawn) this.#draw();
  }
  override dispose(): void {
    this.cast?.remove(this);
    for (const mesh of this.#meshes.splice(0)) mesh.dispose();
    super.dispose();
  }

  // -- Inside --

  #unknown(clip: string): this {
    console.warn(`No clip ${clip}: ${Object.keys(this.rig.clips).join(', ')}`);
    return this;
  }
  #slot(name: string): number {
    const s = this.rig.slotAt.get(name);
    if (s === undefined) throw Error(`No slot ${name}: ${this.rig.slots.filter(x => !x.hidden).map(x => x.name).join(', ')}`);
    return s;
  }
  #bone(name: string): number {
    const b = this.rig.boneAt.get(name);
    if (b === undefined) throw Error(`No bone ${name}: ${this.rig.bones.map(x => x.name).join(', ')}`);
    return b;
  }
  #mask(names: readonly string[]): Uint8Array {
    const mask = new Uint8Array(this.rig.bones.length);
    for (const name of names) mask[this.#bone(name)] = 1;
    this.rig.bones.forEach((b, i) => b.parent >= 0 && mask[b.parent] && (mask[i] = 1));
    return mask;
  }
  #start(clip: string, wish: number, { fade = 0, times, speed = 1, from = 0, then, run = false }: PlayClip): Run {
    const c = this.rig.moves.get(clip)!;
    return { clip: c, total: within(from) * c.seconds, times: times ?? c.times, speed, fade, wish, runs: run, share: fade > 0 ? 0 : 1, waited: 0, started: false, done: false, over: false, held: false, then, said: { shown: [], tone: new Float64Array(this.#tone.length).fill(NaN) } };
  }
  #put(layer: Layer, clip: string, options: PlayClip, held = false): this {
    if (!this.rig.moves.has(clip)) return this.#unknown(clip);
    // The first clip of all has nothing to fade from and begins at once.
    const run = this.#start(clip, options.fade ?? 0, this.#layers.some(l => !l.nested && l.runs.length) ? options : { ...options, fade: 0 });
    run.held = held;
    if (run.fade > 0) this.#end(layer, run.fade);
    else layer.runs = [];
    layer.runs.push(run);
    if (run.fade <= 0) this.#settle();
    return this.#refresh();
  }
  /** Lets every clip of a layer go. One that is going already keeps its own pace. */
  #end(layer: Layer, seconds: number): void {
    if (seconds <= 0) layer.runs = [];
    for (const run of layer.runs) run.leaving ??= { seconds, from: run.share, passed: 0 };
  }
  #move(run: Run, dt: number, heard: boolean): void {
    run.over = run.done;
    if (run.leaving) {
      run.leaving.passed += dt;
      return;
    }
    if (run.share < 1) {
      run.waited += dt;
      run.share = Math.min(1, run.waited / run.fade);
      if (run.share < 1 && !run.runs) return;
    }
    if (run.done) return;
    const { clip, times } = run, length = clip.seconds, from = run.total, first = !run.started;
    run.started = true;
    run.total += dt * run.speed;
    if (length <= 0) return;
    const whole = times ? times * length : Infinity, to = Math.min(run.total, whole);
    if (heard && run.speed > 0)
      for (let lap = Math.floor(from / length); lap * length <= to && lap * length < whole; lap++) {
        for (const event of clip.events) {
          const at = lap * length + event.time;
          if (at <= to && (at > from || (first && at === from))) this.#told.push({ kind: 'mark', event });
        }
        const end = (lap + 1) * length;
        if (end > from && end <= to) this.#told.push({ kind: 'loop', run });
      }
    if (run.total < whole) return;
    run.done = true;
    if (heard || run.then) this.#told.push({ kind: 'end', run });
  }

  #find(slot: number, name: string): Picture | undefined {
    const { rig } = this, key = `\n${rig.slots[slot]!.name}\n${name}`;
    return rig.pictures.get(this.#skin + key) ?? rig.pictures.get('default' + key);
  }
  #picked(slot: number): string | null {
    const pin = this.#pins.get(slot);
    return pin === undefined ? this.#shown[slot]! : pin;
  }
  /**
   * Pictures, colours and the order of the slots belong to the clip that spoke last, as in DragonBones. When its fade
   * is over, a clip speaks of every slot that it can reach, and later of those in which it changes something. Colours
   * go over during the fade. Layers speak from the top down, so the lowest has the last word in a step; `grow` says
   * that this is a step in time.
   */
  #settle(grow = false): void {
    const { rig } = this, tone = this.#tone, want = new Float64Array(7);
    for (let l = this.#layers.length - 1; l >= 0; l--) {
      const { mask, runs, nested } = this.#layers[l]!, run = runs.at(-1);
      if (!run || run.leaving || (run.share < 1 && !grow)) continue;
      const { clip, said, share } = run, time = clipTime(run), full = share >= 1, part = share ** 4;
      rig.slots.forEach((slot, s) => {
        if (slot.hidden || (mask && !mask[slot.bone])) return;
        // Of what was nested, only what it changes itself counts: the rest is up to the clips of the figure.
        const shows = clip.shows.get(s), colors = clip.colors.get(s), flash = slot.flash >= 0 ? clip.colors.get(slot.flash) : undefined;
        if (full && !run.held && (shows || !nested)) {
          const i = shows ? keyAt(shows.t, time) : -1, name = i < 0 ? slot.picture : shows!.names[i]!;
          if (name !== said.shown[s]) this.#shown[s] = said.shown[s] = name;
        }
        if (nested && !colors && !flash) return;
        const strength = flash ? valueAt(flash[3] ?? NEVER, time, 1) : 0;
        let news = !full;
        for (let c = 0; c < 7; c++) {
          const rest = c < 4 ? slot.color[c]! : 0, track = c < 4 ? colors?.[c] : flash?.[c - 4], value = track ? valueAt(track, time, rest) : rest;
          // The file says how much light is left; Egret 5 faded the stored numbers.
          want[c] = (c === 3 || value === 0 || value === 1 ? value : toCode(value)) * (c < 4 ? 1 : strength);
          news ||= want[c] !== said.tone[s * 7 + c];
        }
        if (!news) return;
        for (let c = 0, i = s * 7; c < 7; c++, i++) {
          tone[i]! += (want[c]! - tone[i]!) * part;
          if (full) said.tone[i] = want[c]!;
        }
      });
      if (!full || run.held || (nested && !clip.orders.length)) continue;
      const order = clip.orders.filter(o => o.t <= time).at(-1)?.order ?? this.#plain;
      if (order !== said.order) this.#order = said.order = order;
    }
  }

  /** Mixes the clips and places the bones, as a, b, c, d, x, y with y up. */
  #pose(): void {
    const { rig } = this, local = this.#local.fill(0), left = this.#left.fill(1), world = this.#world;
    // The uppermost layer takes its share first; what it leaves goes to the next.
    for (let l = this.#layers.length - 1; l >= 0; l--) {
      const { runs, mask } = this.#layers[l]!;
      let sum = 0;
      for (const run of runs) {
        const share = shareOf(run), time = clipTime(run);
        if (share <= 0) continue;
        sum += share;
        for (const { bone, at, track } of run.clip.bones) if (!mask || mask[bone]) local[at]! += valueAt(track, time, 0) * share * left[bone]!;
        for (const { bone, tracks } of run.clip.above) if (!mask || mask[bone]) for (const track of tracks) local[bone * PARTS + 2]! += valueAt(track, time, 0) * share * left[bone]!;
      }
      for (let b = 0; b < left.length; b++) if (!mask || mask[b]) left[b]! *= Math.max(0, 1 - sum);
    }
    // The keys of a bone that keeps its own direction undo how their clip turns the bones above it. A layer or a nudge
    // may turn those otherwise: what the clips meant was added just now, what really happens is taken off.
    for (const { bone, above } of rig.upright) for (const p of above) local[bone * PARTS + 2]! -= local[p * PARTS + 2]! + (this.#bends.get(p)?.[2] ?? 0);
    rig.bones.forEach(({ parent, rest }, b) => {
      const i = b * PARTS, by = this.#bends.get(b);
      const x = rest[0]! + local[i]! + (by?.[0] ?? 0), y = rest[1]! + local[i + 1]! + (by?.[1] ?? 0), turn = rest[2]! + local[i + 2]! + (by?.[2] ?? 0);
      const sx = rest[3]! * (1 + local[i + 3]!) * (by?.[3] ?? 1), sy = rest[4]! * (1 + local[i + 4]!) * (by?.[4] ?? 1);
      const p = (turn + rest[5]! + local[i + 5]!) * RAD, q = (turn + rest[6]! + local[i + 6]!) * RAD;
      const a = Math.cos(p) * sx, c = Math.sin(p) * sx, e = -Math.sin(q) * sy, d = Math.cos(q) * sy, w = b * 6;
      if (parent < 0) {
        world[w] = a;
        world[w + 1] = e;
        world[w + 2] = c;
        world[w + 3] = d;
        world[w + 4] = x;
        world[w + 5] = y;
        return;
      }
      const u = parent * 6, pa = world[u]!, pb = world[u + 1]!, pc = world[u + 2]!, pd = world[u + 3]!;
      world[w] = pa * a + pb * c;
      world[w + 1] = pa * e + pb * d;
      world[w + 2] = pc * a + pd * c;
      world[w + 3] = pc * e + pd * d;
      world[w + 4] = pa * x + pb * y + world[u + 4]!;
      world[w + 5] = pc * x + pd * y + world[u + 5]!;
    });
  }
  /** The matrix of a bone as the stage counts, y down. */
  #place(bone: number): [number, number, number, number, number, number] {
    const w = bone * 6, m = this.#world;
    return [m[w]!, -m[w + 2]!, -m[w + 1]!, m[w + 3]!, m[w + 4]!, -m[w + 5]!];
  }
  /** Shows what was changed: now, or at the end of the tick that is going on. */
  #refresh(): this {
    this.#changed = true;
    if (this.#busy) return this;
    this.#pose();
    this.#draw();
    return this;
  }

  /** The corners of a picture where the bones put them, y down. */
  #corners(slot: number, picture: Picture, out: Float32Array, at: number): void {
    const world = this.#world, bone = this.rig.slots[slot]!.bone;
    let points: ArrayLike<number> = picture.points, bent: Float64Array | undefined, left = 1;
    const layers = this.#layers.filter(({ mask }) => !mask || mask[bone]), bendOf = (run: Run) => run.clip.bends.find(b => b.slot === slot && b.picture === picture);
    // As in DragonBones, a clip that is over bends nothing once another one does.
    const others = layers.some(({ runs }) => runs.some(run => !run.over && bendOf(run)));
    for (let l = layers.length - 1; l >= 0; l--) {
      let sum = 0;
      for (const run of layers[l]!.runs) {
        if (run.over && others) continue;
        const share = shareOf(run) * left, bend = share > 0 ? bendOf(run) : undefined;
        sum += shareOf(run);
        if (!bend) continue;
        const step = valueAt(bend.track, clipTime(run), -1);
        if (step < 0) continue;
        const i = Math.floor(step), a = bend.shapes[i]!, b = bend.shapes[i + 1] ?? a, part = step - i;
        if (!bent) points = bent = Float64Array.from(picture.points);
        for (let k = 0; k < bent.length; k++) bent[k]! += (a[k]! + (b[k]! - a[k]!) * part) * share;
      }
      left *= Math.max(0, 1 - sum);
    }
    if (!picture.ends) {
      const w = bone * 6, a = world[w]!, b = world[w + 1]!, c = world[w + 2]!, d = world[w + 3]!, x = world[w + 4]!, y = world[w + 5]!;
      for (let i = 0; i < picture.count * 2; i += 2) {
        out[at + i] = a * points[i]! + b * points[i + 1]! + x;
        out[at + i + 1] = -(c * points[i]! + d * points[i + 1]! + y);
      }
      return;
    }
    const { ends, bones, weights } = picture;
    for (let v = 0, k = 0; v < picture.count; v++) {
      let x = 0, y = 0;
      for (; k < ends[v]!; k++) {
        const w = bones![k]! * 6, px = points[k * 2]!, py = points[k * 2 + 1]!, share = weights![k]!;
        x += (world[w]! * px + world[w + 1]! * py + world[w + 4]!) * share;
        y += (world[w + 2]! * px + world[w + 3]! * py + world[w + 5]!) * share;
      }
      out[at + v * 2] = x;
      out[at + v * 2 + 1] = -y;
    }
  }

  /** Puts the slots, from back to front, into as few meshes as their pages and blends allow. */
  #draw(): void {
    const { rig } = this;
    this.#changed = false;
    this.#drawn = true;
    const rows: (Row | Sprite)[] = [], tone = this.#tone, isFaded = faded(this);
    for (let i = this.#held.length - 1; i >= 0; i--)
      if (!this.#held[i]!.holder.isDisposed && !this.#held[i]!.holder.numChildren) this.#held.splice(i, 1)[0]!.holder.dispose();
    const add = (page: number, blend: Slot['blend'], part: Row['parts'][number]) => {
      let row = rows.at(-1);
      if (!row || row instanceof Sprite || row.page !== page || row.blend !== blend || row.count + part.picture.count > 65535) rows.push((row = { page, blend, count: 0, size: 0, parts: [] }));
      row.count += part.picture.count;
      row.size += part.picture.triangles.length;
      row.parts.push(part);
    };
    for (const s of this.#order) {
      const slot = rig.slots[s]!;
      if (slot.hidden) continue;
      const name = this.#picked(s), picture = name === null ? undefined : this.#find(s, name), alpha = tone[s * 7 + 3]! * (picture?.color[3] ?? 1);
      if (picture && alpha > 0 && rig.leases[picture.page]) {
        const own = this.#painted.get(s) ?? PLAIN, { tint, light: extra } = this.#paint, clear = picture.soft || alpha < 1 || isFaded;
        const light = [0, 0, 0], over = [0, 0, 0], under = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
          // Colours as stored: what the clip and the slot's paint leave of the picture's, and what they add to it.
          const kept = tone[s * 7 + c]! * own.tint[c]!, more = Math.min(1, (tone[s * 7 + 4 + c]! / alpha) * own.tint[c]! + own.light[c]!);
          let keep = toLight(kept), white = toLight(more), black = white;
          if (more > 0 && kept + more > 1 && (clear || tint[c]! < 1)) {
            const i = Math.floor(more * 10), f = more * 10 - i, at = (k: 0 | 1 | 2) => CUT[i]![k] + (CUT[i + 1]![k] - CUT[i]![k]) * f;
            black = at(2);
            white = black + keep * (at(1) - black);
            keep *= at(0);
          }
          // The paint of the whole figure comes after that, as a filter on it did.
          const lit = (l: number) => Math.min(1, toCode(l) * tint[c]! + extra[c]!);
          light[c] = keep * toLight(tint[c]!) * picture.color[c]!;
          over[c] = lit(white);
          under[c] = lit(black);
        }
        const part = { slot: s, name: name!, picture }, left = light.some(v => v > 0), most = Math.max(...over, ...under);
        // On black the added light is all there is: one drawing does.
        if (left || !most) add(picture.page, slot.blend, { ...part, light: [...light, alpha], dark: PLAIN.light });
        // Adding adds up alpha too, and a figure with an effect is drawn on its own first: soft edges and see-through parts
        // would come out dark there. The brightest channel says how little alpha the light can do with.
        const least = left ? most : 1, shine = (v: number) => toLight(v / least);
        if (most) add(picture.page, left ? 'add-accumulate' : slot.blend, { ...part, light: [...over.map(shine), alpha * least], dark: under.map(shine) });
      }
      for (const held of this.#held) if (held.slot === s) rows.push(held.holder);
    }
    for (const held of this.#held) if (held.slot === Infinity) rows.push(held.holder);
    let used = 0;
    const nodes: DisplayObject[] = rows.map(row => {
      if (row instanceof Sprite) return row;
      const lease = rig.leases[row.page]!, geometry = this.#geometry(row);
      let mesh = this.#meshes[used++];
      if (mesh) mesh.setContent(lease, geometry);
      else this.#meshes.push((mesh = new Mesh2D<SharedGeometry2D>(lease, geometry)));
      const material = rig.material(row.page, row.blend);
      if (mesh.sharedMaterial !== material) mesh.sharedMaterial = material;
      return mesh;
    });
    const shape = rows.map(row => (row instanceof Sprite ? 'h' : 'm')).join('') + this.#held.length;
    if (shape !== this.#shape) {
      this.#shape = shape;
      nodes.forEach((node, i) => {
        if (this.#body.numChildren <= i || this.#body.getChildAt(i) !== node) this.#body.addChildAt(node, i);
      });
      while (this.#body.numChildren > nodes.length) this.#body.removeChild(this.#body.getChildAt(this.#body.numChildren - 1));
    }
    for (const { holder, bone, slot } of this.#held) {
      const [a, b, c, d, x, y] = this.#place(bone);
      holder.x = x;
      holder.y = y;
      holder.scaleX = Math.hypot(a, b);
      holder.scaleY = Math.hypot(c, d);
      holder.skewY = Math.atan2(b, a) / RAD;
      holder.skewX = Math.atan2(-c, d) / RAD;
      if (slot < Infinity) holder.alpha = Math.max(0, Math.min(1, tone[slot * 7 + 3]!)); // as the display of a slot in Egret 5
    }
  }
  #geometry(row: Row): SharedGeometry2D {
    const positions = new Float32Array(row.count * 2), uvs = new Float32Array(row.count * 2), indices = new Uint16Array(row.size);
    const lightColors = new Float32Array(row.count * 4), darkColors = new Float32Array(row.count * 3);
    let v = 0, i = 0;
    for (const { slot, picture, light, dark } of row.parts) {
      this.#corners(slot, picture, positions, v * 2);
      uvs.set(picture.uvs, v * 2);
      for (let k = 0; k < picture.count; k++) {
        lightColors.set(light, (v + k) * 4);
        darkColors.set(dark, (v + k) * 3);
      }
      for (const t of picture.triangles) indices[i++] = t + v;
      v += picture.count;
    }
    return createSharedGeometry2D({ positions, uvs, lightColors, darkColors, indices });
  }
}

/** The clock of a group of actors, a scene's or a battle's: faster, slower or paused together. */
export class Cast {
  speed = 1;
  paused = false;
  readonly actors = new Set<Actor>();
  add<T extends Actor>(actor: T): T {
    actor.cast?.remove(actor);
    this.actors.add(actor);
    actor.cast = this;
    return actor;
  }
  remove(actor: Actor): void {
    this.actors.delete(actor);
    if (actor.cast === this) actor.cast = undefined;
  }
  /** Moves all by the seconds since the last picture. What they tell is heard when all have moved. */
  update(seconds: number): void {
    const dt = this.paused ? 0 : seconds * this.speed, all = [...this.actors];
    for (const actor of all) actor.step(dt);
    for (const actor of all) if (!actor.isDisposed) actor.tell();
  }
}
