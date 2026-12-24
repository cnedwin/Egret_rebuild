// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders on WebGL2: the programs a Host keeps, how they are compiled between frames, and what a draw or a
// filter with one binds beside an ordinary draw. A Host loads this with the first custom shader it is given and says
// when its context starts and ends; everything native goes through the session of that context.
import type { SharedMaterial2D, SharedRenderFrame2D, SharedShader2D, SharedShaderFinding2D } from '@egret/contracts';
import { SHARED_REGION_WINDOW_BYTES_2D } from '../../rendering/packSharedDraws2D.js';
import type { PackedSharedEntry2D } from '../../rendering/packSharedDraws2D.js';
import type { PreparedSharedFrame2D } from '../../rendering/prepareSharedDraws2D.js';
import type { PreparedEffect2D } from '../../rendering/sharedEffects2D.js';
import { SHARED_SHADER_WINDOW_BYTES_2D } from '../../rendering/sharedShading2D.js';
import type { SharedHostResourceStatus } from '../shared/sharedDeviceSession.js';
import { screenCopiesError, sharedDrawPlace2D, SharedScreenReads2D } from '../shared/sharedScreenReads2D.js';
import type { SharedWebGL2ArenaPlan } from './sharedWebGL2Arena.js';
import { packSharedWebGL2Uniforms, packSharedWebGL2Vertices } from './sharedWebGL2Arena.js';
import {
  customWebGL2Sources,
  mixedSampling,
  SCREEN_COPY_FRAGMENT,
  SHADER_SCREEN_UNIT
} from './sharedWebGL2CustomShaders.js';
import type { BuiltShaderSource, ShaderDrawKind, ShaderSourceSettings } from './sharedWebGL2CustomShaders.js';
import { sharedWebGL2BlendFactors, sharedWebGL2ResolveVertexSource } from './sharedWebGL2Shaders.js';
import type { GLNativeOwner, GLNativeSession } from './webgl2Native.js';

type Range = SharedWebGL2ArenaPlan['sharedRanges'][number];
/** A page as the Host keeps it, with how its texture is sampled now. */
export interface ShadingPage {
  readonly native: GLNativeOwner;
  minFilter: number;
  magFilter: number;
  wrapS: number;
  wrapT: number;
}
/** What a frame with custom shaders adds to its record. */
export interface RecordShading {
  /** The bytes of the buffer that holds the windows of parameters. */
  readonly bytes: number;
  /** Rows and blocks written anew because a group's target reaches over the edge of the frame. */
  readonly moved: { readonly rows: Float32Array<ArrayBuffer>; readonly blocks: Uint8Array<ArrayBuffer> } | undefined;
  /** The target the positions of a draw count from, for the draws of such a group. */
  readonly origins: ReadonlyMap<Range, PreparedEffect2D['rect']>;
  /** Which targets are read by shaders while they are drawn to, and when their copies are brought up to date. */
  readonly screens: SharedScreenReads2D;
  readonly drawn: Set<ShaderEntry>;
}
/** The target that draws go to now: how deep in groups it is and where it is on the frame. */
export interface ShadingTarget {
  readonly texture: WebGLTexture;
  readonly rect: PreparedEffect2D['rect'];
  readonly depth: number;
}
export interface ShadingHost {
  /** What programs are told about: the Host itself. */
  readonly host: object;
  readonly settings: ShaderSourceSettings;
  /** Whether the Host draws now. */
  active(): boolean;
  /** Settles when the Host draws again, and rejects when it never will. */
  whenReady(): Promise<void>;
  schedule(run: () => void, delayMs: number): void;
  now(): number;
  /** Calls `over` when the device has had something as long as only a loop without an end takes, unless `isDone` then. */
  watch(isDone: () => boolean, over: () => void): void;
  /** Asks for the errors of frames that have not asked, so that they are not taken for those of a program. */
  settle(): void;
  /** A frame needed more copies of the screen than there are: told once. */
  shortOfCopies(cause: Error): void;
}
interface Variant {
  readonly entry: ShaderEntry;
  readonly kind: ShaderDrawKind;
  state: 'waiting' | 'ready';
  /** Contexts lost while the driver had it, since it was last compiled, and whether in one it had no other. */
  jams: number;
  alone: boolean;
  /** Whether the driver has it again after such a loss, so long that it may never be done. */
  held: boolean;
  program: WebGLProgram | undefined;
  owner: GLNativeOwner | undefined;
  readonly places: Map<string, WebGLUniformLocation | null>;
}
/** One source on this Host. */
export interface ShaderEntry {
  readonly shader: SharedShader2D;
  readonly variants: Map<ShaderDrawKind, Variant>;
  readonly told: WeakSet<SharedShader2D>;
  finding: SharedShaderFinding2D | undefined;
  /** The number of the last frame that asked for it. */
  used: number;
  /** Frames on the device that draw with it, and when the first of them had finished on this context. */
  flying: number;
  finished: number | undefined;
  /** Contexts lost while its first frame was on the device, or right after it. */
  strikes: number;
  /** Whether the device has its first frame so long that a loop in it may have no end. */
  held: boolean;
  /** Where its first frame was when a context was lost that it alone may have been lost by. */
  doubt: 'drawing' | 'drawn' | undefined;
}
interface Screen {
  readonly owner: GLNativeOwner;
  readonly width: number;
  readonly height: number;
  used: number;
}
/** A program the driver has, until its outcome is known. */
interface Sent {
  /** What it draws; undefined for the program that copies targets for shaders that read them. */
  readonly variant: Variant | undefined;
  readonly built: BuiltShaderSource | undefined;
  readonly program: GLNativeOwner;
  readonly vertex: GLNativeOwner;
  readonly fragment: GLNativeOwner;
  /** Stands behind the programs that went in one turn: once it is reached, their outcome is there. */
  mark: { sync: GLNativeOwner | undefined; readonly at: number };
  /** Whether it linked and was drawn with out of sight, which the mark now stands behind. */
  drawn: boolean;
}
/** What a new program is drawn with out of sight: one point, nothing in its blocks, and a picture of one pixel. */
interface Trial {
  readonly framebuffer: GLNativeOwner;
  readonly target: GLNativeOwner;
  readonly picture: GLNativeOwner;
  readonly buffer: GLNativeOwner;
  readonly rows: GLNativeOwner;
  readonly none: GLNativeOwner;
}

/** Programs of sources beyond this many go when no frame asked for them this long: a page that edits a shader makes many. */
const KEPT_SOURCES = 32,
  FORGET_FRAMES = 1200;
/** Frames without a reader of a target after which its copy is let go. */
const SCREEN_IDLE = 120;
/** A context lost this soon after the first frame with a program may have been lost by it. */
const SUSPECT_MS = 2000;
/** Turns of 8 ms that a Host which ends waits for programs the driver still has. */
const DRAIN_TURNS = 250;
const COMPLETION_STATUS = 0x91b1;
/**
 * Programs the driver has at once while the game draws and while something waits for them. With
 * KHR_parallel_shader_compile it links them beside each other, and a frame between them is not held up long. Without it
 * a fence tells when their outcome is there; asked for sooner, it would hold the page until the driver has them, 0.2
 * seconds for four on some phones.
 */
const AT_ONCE_PARALLEL = [4, 8] as const,
  AT_ONCE = [1, 4] as const,
  /** A fence that is not reached for this long is not waited for. */
  MARK_MS = 1000;
/** The time a turn takes for programs: while the game draws, and at least while something waits for them. */
const TURN_MS = 6,
  WAITED_TURN_MS = 24;
const ROW = 13,
  /** The size and the byte offset of each attribute of a row. */
  ROWS = [
    [2, 0],
    [2, 8],
    [4, 16],
    [3, 32],
    [2, 44]
  ] as const;

const repeats = (material: SharedMaterial2D): boolean =>
  material.samplingDomain === 'region' &&
  (material.addressU !== 'clamp-to-edge' || material.addressV !== 'clamp-to-edge');
const kindOf = (material: SharedMaterial2D, solid: boolean): ShaderDrawKind =>
  solid ? 'solid' : repeats(material) ? 'repeat' : 'page';
const failed = (cause: unknown): SharedShaderFinding2D => ({
  stage: 'link',
  target: 'glsl',
  log: cause instanceof Error ? cause.message : String(cause)
});
const isOver = ({ x, y, width, height }: PreparedEffect2D['rect'], w: number, h: number): boolean =>
  x < 0 || y < 0 || x + width > w || y + height > h;

export class SharedWebGL2Shading {
  readonly #host: ShadingHost;
  /** Draws made without a shader that is fine but waits to be tried, all told. */
  public heldBack = 0;
  readonly #entries = new Map<string, ShaderEntry>();
  #native: GLNativeSession | undefined;
  #queue: Variant[] = [];
  #running = false;
  /** Calls of `prepare` that wait, and whether a context that came back compiles what was there before. */
  #asked = 0;
  #again = false;
  /** An error came with several programs and named none: they go one at a time. */
  #alone = false;
  #copierFinding: SharedShaderFinding2D | undefined;
  /** The programs the driver of this context has. */
  #sent: Sent[] = [];
  #unseen: Trial | undefined;
  #ended = false;
  #drained: Promise<void> | undefined;
  #waiters: (() => void)[] = [];
  #frame = 0;
  #copier: WebGLProgram | undefined;
  /** Of the programs a context may have been lost by, the one that is tried now. */
  #trial: ShaderEntry | undefined;
  /** The copies of targets that shaders read, by depth. */
  readonly #screens = new Map<number, Screen>();
  #copies = 0;
  #skipped = 0;

  public constructor(host: ShadingHost) {
    this.#host = host;
  }

  /** A context starts, the first or one after a loss: what was compiled before it is compiled again. */
  public begin(native: GLNativeSession): void {
    this.#native = native;
    this.#run();
  }
  /** The context is gone, and every native object with it. */
  public lose(): void {
    if (this.#native === undefined) return;
    this.#native = undefined;
    this.#copier = undefined;
    this.#screens.clear();
    const jammed = this.#sent.flatMap(({ variant }) => (variant?.entry.finding === undefined ? (variant ?? []) : []));
    this.#sent = [];
    this.#unseen = undefined;
    for (const variant of jammed) variant.jams++;
    // Drawing one of them may be what the device failed at: those whose first frame it never finished, or else those
    // it finished a moment ago, unless it was compiling. One alone is known; several are tried again one at a time.
    const now = this.#host.now(),
      entries = [...this.#entries.values()].filter(({ finding }) => finding === undefined),
      unfinished = entries.filter(({ flying, finished }) => flying > 0 && finished === undefined),
      suspects = new Set(
        unfinished.length > 0
          ? unfinished
          : jammed.length > 0
            ? []
            : entries.filter(({ finished }) => finished !== undefined && now - finished < SUSPECT_MS)
      );
    // A browser also takes contexts for reasons of its own, twice in a row at times, while one program compiles or draws
    // for the first time. That one is off when it held the device as a loop without an end does, or when it is the only
    // one it can be for the second time.
    const [stuck] = jammed;
    if (unfinished.length === 0 && jammed.length === 1) {
      if (stuck!.jams > 1 && (stuck!.held || stuck!.alone))
        this.#refuse(stuck!.entry, {
          stage: 'device',
          target: 'glsl',
          log: 'The graphics device was lost each time this shader was compiled. The shader is off on this Host.'
        });
      stuck!.alone = true;
    }
    for (const entry of this.#entries.values()) {
      if (suspects.has(entry)) {
        entry.strikes++;
        if (suspects.size === 1) {
          if ((entry.held && unfinished.length === 1 && jammed.length === 0) || entry.doubt !== undefined)
            this.#refuse(entry, {
              stage: 'device',
              target: 'glsl',
              log: 'The graphics device was lost while it drew with this shader for the first time. The shader is off on this Host; look for a loop that is too long.'
            });
          entry.doubt = unfinished.length === 1 ? 'drawing' : 'drawn';
        }
      } else if (entry.finished !== undefined) {
        entry.strikes = 0;
        entry.doubt = undefined;
      }
      entry.flying = 0;
      entry.finished = undefined;
      entry.held = false;
      for (const variant of entry.variants.values()) {
        variant.program = undefined;
        variant.owner = undefined;
        variant.places.clear();
        if (variant.state === 'ready' && entry.finding === undefined) {
          variant.state = 'waiting';
          this.#queue.push(variant);
          this.#again = true;
        }
      }
    }
  }
  /**
   * Nothing more is compiled. It settles when what the driver has now is done, or after a while without: a browser asks
   * a program of its own whether it is linked, and reports an error when the program was deleted meanwhile.
   */
  public end(): Promise<void> {
    this.#ended = true;
    this.#queue = [];
    this.#settle();
    return (this.#drained ??= new Promise(done => {
      const wait = (rest: number): void => {
        if (!this.#running || rest === 0) done();
        else this.#host.schedule(() => wait(rest - 1), 8);
      };
      wait(DRAIN_TURNS);
    }));
  }
  #settle(): void {
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const done of waiters) done();
  }

  #entry(shader: SharedShader2D): ShaderEntry {
    let entry = this.#entries.get(shader.id);
    if (entry === undefined) {
      entry = {
        shader,
        variants: new Map(),
        told: new WeakSet(),
        finding: undefined,
        used: this.#frame,
        flying: 0,
        finished: undefined,
        strikes: 0,
        held: false,
        doubt: undefined
      };
      this.#entries.set(shader.id, entry);
    }
    return entry;
  }
  #refuse(entry: ShaderEntry, finding: SharedShaderFinding2D): void {
    entry.finding = finding;
    const native = this.#native;
    for (const { owner } of entry.variants.values()) if (owner !== undefined) native?.cleanup(owner);
    entry.variants.clear();
    entry.shader.report(this.#host.host, finding);
  }
  #want(entry: ShaderEntry, kind: ShaderDrawKind): Variant {
    let variant = entry.variants.get(kind);
    if (variant === undefined) {
      variant = {
        entry,
        kind,
        state: 'waiting',
        jams: 0,
        alone: false,
        held: false,
        program: undefined,
        owner: undefined,
        places: new Map()
      };
      entry.variants.set(kind, variant);
      this.#queue.push(variant);
      this.#run();
    }
    return variant;
  }
  /** The answer to the preparation of a frame: whether a program is there now. Compiles nothing itself. */
  public admit(
    shader: SharedShader2D,
    draw?: { readonly material: SharedMaterial2D; readonly solid: boolean }
  ): boolean {
    const entry = this.#entry(shader);
    entry.used = this.#frame;
    if (entry.finding !== undefined) {
      // Another program object of the same source hears of it too.
      if (!entry.told.has(shader)) {
        entry.told.add(shader);
        const { finding } = entry;
        queueMicrotask(() => shader.report(this.#host.host, finding));
      }
      return false;
    }
    if (this.#want(entry, draw === undefined ? 'filter' : kindOf(draw.material, draw.solid)).state !== 'ready')
      return false;
    if (!entry.told.has(shader)) {
      entry.told.add(shader);
      queueMicrotask(() => shader.compiled(this.#host.host));
    }
    // After a loss the sources it may be due to are tried one at a time, to know which it is.
    if (entry.strikes === 0 || entry.finished !== undefined) return true;
    if (this.#sent.some(({ variant }) => variant !== undefined && variant.jams > 0)) {
      this.heldBack++;
      return false;
    }
    const trial = this.#trial;
    if (
      trial === undefined ||
      trial.finding !== undefined ||
      trial.finished !== undefined ||
      trial.used < this.#frame - 1
    )
      this.#trial = entry;
    if (this.#trial !== entry) this.heldBack++;
    return this.#trial === entry;
  }
  /**
   * Compiles programs before a frame asks for them: for the draws of `frame`, for those the program was drawn with that
   * this one replaces, or for each way one is usually drawn.
   */
  public async prepare(shaders: readonly SharedShader2D[], frame?: SharedRenderFrame2D): Promise<void> {
    if (this.#ended) return;
    const entries = shaders.map(shader => {
      const entry = this.#entry(shader);
      if (entry.finding !== undefined) shader.report(this.#host.host, entry.finding);
      else if (frame === undefined) {
        const before = [...((shader.replaces && this.#entries.get(shader.replaces)?.variants.keys()) || [])];
        const usual = shader.drawing === 'offscreen' ? (['filter'] as const) : (['page', 'solid'] as const);
        for (const kind of before.length > 0 ? before : usual) this.#want(entry, kind);
      }
      return entry;
    });
    for (const command of frame?.commands ?? [])
      if (command.kind !== 'barrier' && command.shader !== undefined) {
        const entry = entries[frame!.shaderUses![command.shader.use]!.shaderIndex]!;
        if (entry.finding === undefined)
          this.#want(entry, kindOf(frame!.materials[command.materialIndex]!, command.kind === 'rect'));
      }
    this.#asked++;
    while (
      entries.some(
        ({ finding, variants }) => finding === undefined && [...variants.values()].some(v => v.state !== 'ready')
      )
    ) {
      // Nothing waits for what the driver still has once the Host has ended.
      if (this.#ended || (this.#queue.length === 0 && !this.#running)) break;
      await new Promise<void>(done => this.#waiters.push(done));
    }
    this.#asked--;
    if (this.#ended) return;
    entries.forEach((entry, i) => {
      const shader = shaders[i]!;
      if (entry.told.has(shader)) return;
      entry.told.add(shader);
      if (entry.finding !== undefined) shader.report(this.#host.host, entry.finding);
      // A Host that failed meanwhile compiled nothing.
      else if ([...entry.variants.values()].some(({ state }) => state === 'ready')) shader.compiled(this.#host.host);
      else entry.told.delete(shader);
    });
  }

  #run(): void {
    if (this.#running || this.#queue.length === 0) return;
    this.#running = true;
    void this.#work().finally(() => {
      this.#running = false;
      this.#settle();
      if (this.#native !== undefined && this.#host.active()) this.#run();
    });
  }
  #turn(delayMs: number): Promise<void> {
    return new Promise(done => this.#host.schedule(done, delayMs));
  }
  /**
   * Programs go to the driver and are asked about in turns between frames, never while a frame is made. While the game
   * draws one goes at a time; while something waits for them several go at once and take as long as the frames do.
   */
  async #work(): Promise<void> {
    let native: GLNativeSession | undefined,
      left = this.#host.now();
    while (this.#queue.length > 0 || (this.#sent.length > 0 && !this.#ended)) {
      if (!this.#host.active() || this.#native === undefined) {
        try {
          await this.#host.whenReady();
        } catch {
          // Not now: what is wanted then is asked for again when the Host draws after all.
          for (const variant of this.#queue)
            if (variant.entry.variants.get(variant.kind) === variant) variant.entry.variants.delete(variant.kind);
          this.#queue = [];
          return;
        }
        // The Host says so itself just after. A context that went again meanwhile is waited for like the first.
        if (this.#native === undefined) await this.#turn(0);
        if (this.#native === undefined) continue;
      }
      // What a context was given goes with it, and is given to the next one again.
      if (this.#native !== native) {
        native = this.#native!;
        this.#copierFinding = undefined;
      }
      const waited = this.#asked > 0 || this.#again,
        // After a loss while the driver had several, one at a time tells which of them it is.
        alone = this.#alone || this.#queue.some(({ jams }) => jams > 0),
        most = alone ? 1 : (native.parallelPrograms ? AT_ONCE_PARALLEL : AT_ONCE)[waited ? 1 : 0],
        read: Variant[] = [];
      // One more is read than goes now, so that it can follow in the turn that finishes another.
      for (const variant of [...this.#queue]) {
        if (this.#sent.length + read.length > most) break;
        const { entry, kind } = variant;
        if (entry.finding !== undefined || entry.variants.get(kind) !== variant) this.#leave(variant);
        else if (!this.#sent.some(one => one.variant === variant)) {
          await entry.shader.prepare('glsl');
          read.push(variant);
        }
      }
      await this.#turn(this.#sent.length === 0 && !this.#isTrying() ? 0 : native.parallelPrograms ? 8 : 16);
      if (this.#native !== native || this.#ended || !this.#host.active()) continue;
      const began = this.#host.now(),
        until = began + (waited ? Math.max(WAITED_TURN_MS, began - left) : TURN_MS);
      try {
        const known: Sent[] = [];
        for (const one of this.#sent) {
          if (!this.#isBuilt(native, one)) break;
          known.push(one);
        }
        if (known.length > 0) {
          const { taken, kept } = this.#finish(native, known, until, waited);
          this.#sent = [...kept, ...this.#sent.slice(taken)];
        }
        const mark: Sent['mark'] = { sync: undefined, at: began },
          before = this.#sent.length;
        let sent = this.#sent;
        for (const variant of read) {
          if (sent.length >= most || (sent.length > 0 && this.#host.now() > until) || this.#isTrying()) break;
          // Another way it is drawn was refused just now, and with it the source.
          if (variant.entry.finding !== undefined) {
            this.#leave(variant);
            continue;
          }
          const lacksCopier = variant.entry.shader.usesScreen && this.#copier === undefined;
          if (lacksCopier && this.#copierFinding === undefined && !sent.some(one => one.variant === undefined)) {
            this.#send(native, mark, undefined, sharedWebGL2ResolveVertexSource, SCREEN_COPY_FRAGMENT);
            // One at a time to learn whose an error is: it would not be known with this one beside it.
            if (alone) break;
          }
          // Without the copy of the screen there is nothing for the shader to read.
          let finding = lacksCopier ? this.#copierFinding : undefined;
          try {
            const built = finding ?? customWebGL2Sources(variant.entry.shader, variant.kind, this.#host.settings);
            if (built === undefined)
              finding = { stage: 'compile', target: 'glsl', log: 'The source has no text in GLSL.' };
            else if ('vertex' in built) this.#send(native, mark, variant, built.vertex, built.fragment, built);
          } catch (cause) {
            if (this.#isGone(native)) throw cause;
            finding = failed(cause);
            this.#sent = sent = sent.filter(one => one.variant !== variant);
          }
          if (finding === undefined) continue;
          this.#leave(variant);
          this.#refuse(variant.entry, finding);
          this.#settle();
        }
        if (sent.length > before && !native.parallelPrograms) {
          mark.sync = native.create('Sync');
          native.gl.flush();
        }
      } catch (cause) {
        // A context that is gone, or a Host that ended, says nothing of the shaders: they wait for the next one.
        if (!this.#isGone(native)) {
          this.#sent = [];
          for (const variant of [...this.#queue]) {
            this.#leave(variant);
            if (variant.entry.finding === undefined) this.#refuse(variant.entry, failed(cause));
          }
        }
      }
      left = this.#host.now();
    }
    while (this.#ended && native?.parallelPrograms && !native.invalidated && this.#native === native) {
      try {
        this.#sent = this.#sent.filter(one => !this.#isBuilt(native, one));
      } catch {
        // The Host waited long enough and has let go of the context.
        this.#sent = [];
      }
      if (this.#sent.length === 0) break;
      await this.#turn(8);
    }
    if (this.#unseen !== undefined && native !== undefined && !this.#isGone(native))
      native.cleanupTogether(Object.values(this.#unseen) as GLNativeOwner[]);
    this.#unseen = undefined;
    this.#again = false;
    this.#alone = false;
  }
  /** Whether the device has the first frame of a shader a context may have been lost by: nothing compiles meanwhile. */
  #isTrying(): boolean {
    const trial = this.#trial;
    return trial !== undefined && trial.strikes > 0 && trial.flying > 0 && trial.finished === undefined;
  }
  #isGone(native: GLNativeSession): boolean {
    return native.invalidated || this.#native !== native || !this.#host.active();
  }
  #leave(variant: Variant): void {
    const at = this.#queue.indexOf(variant);
    if (at >= 0) this.#queue.splice(at, 1);
  }
  /** Whether the outcome of a program is there, asked without waiting for it. */
  #isBuilt({ gl, parallelPrograms }: GLNativeSession, { program, mark, drawn }: Sent): boolean {
    if (parallelPrograms && !drawn)
      return gl.getProgramParameter(program.value as WebGLProgram, COMPLETION_STATUS) === true;
    return (
      mark.sync === undefined ||
      this.#host.now() - mark.at > MARK_MS ||
      gl.clientWaitSync(mark.sync.value as WebGLSync, 0, 0) !== gl.TIMEOUT_EXPIRED
    );
  }
  #send(
    native: GLNativeSession,
    mark: Sent['mark'],
    variant: Variant | undefined,
    vertex: string,
    fragment: string,
    built?: BuiltShaderSource
  ): void {
    const gl = native.gl,
      sent: Sent = {
        variant,
        built,
        vertex: native.create('Shader', 0, gl.VERTEX_SHADER),
        fragment: native.create('Shader', 0, gl.FRAGMENT_SHADER),
        program: native.create('Program'),
        mark,
        drawn: false
      },
      program = sent.program.value as WebGLProgram;
    // Before the driver sees any of it, so that a context lost by it is known to be.
    this.#sent.push(sent);
    if (variant !== undefined && variant.jams > 0) {
      variant.held = false;
      this.#host.watch(
        () => !this.#sent.includes(sent),
        () => (variant.held = true)
      );
    }
    for (const [owner, source] of [
      [sent.vertex, vertex],
      [sent.fragment, fragment]
    ] as const) {
      const shader = owner.value as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
  }
  /**
   * Learns the outcome of programs, the first at least and more until the time is up. Returns how many it learned of,
   * and those of them that are drawn with out of sight first, one at a time while nothing waits for them.
   */
  #finish(
    native: GLNativeSession,
    known: readonly Sent[],
    until: number,
    waited: boolean
  ): { readonly taken: number; readonly kept: Sent[] } {
    const outcomes: { readonly one: Sent; readonly finding: SharedShaderFinding2D | undefined }[] = [];
    let failure: { readonly cause: unknown } | undefined;
    this.#host.settle();
    for (const one of known) {
      if (outcomes.length > 0 && (this.#host.now() > until || (!waited && !one.drawn))) break;
      let finding: SharedShaderFinding2D | undefined;
      if (one.drawn) {
        outcomes.push({ one, finding });
        continue;
      }
      try {
        finding = this.#outcome(native, one);
        if (finding === undefined && one.variant !== undefined)
          this.#place(native, one.variant, one.program.value as WebGLProgram);
      } catch (cause) {
        if (this.#isGone(native)) throw cause;
        finding = failed(cause);
      }
      outcomes.push({ one, finding });
    }
    // One question for all of them: each waits for the driver, some milliseconds on some phones.
    try {
      native.check();
    } catch (cause) {
      failure = { cause };
    }
    if (failure !== undefined && this.#isGone(native)) throw failure.cause;
    const done = outcomes.flatMap(({ one }) => (one.drawn ? [] : [one.vertex, one.fragment]));
    for (const { mark } of known) {
      if (mark.sync !== undefined) done.push(mark.sync);
      mark.sync = undefined;
    }
    native.cleanupTogether(done);
    if (failure !== undefined && outcomes.length > 1) {
      // It is one of them, and nothing says which: they go again one at a time.
      native.cleanupTogether(outcomes.map(({ one }) => one.program));
      this.#alone = true;
      return { taken: outcomes.length, kept: [] };
    }
    const kept: Sent[] = [];
    for (const { one, finding: found } of outcomes) {
      const { variant } = one;
      let finding = found;
      if (finding === undefined && failure !== undefined) finding = failed(failure.cause);
      if (finding !== undefined) native.cleanup(one.program);
      if (finding === undefined && !one.drawn && (variant === undefined || this.#isWanted(variant))) {
        kept.push(one);
        continue;
      }
      if (variant === undefined) {
        if (finding === undefined) this.#copier = one.program.value as WebGLProgram;
        else this.#copierFinding = finding;
        continue;
      }
      const { entry } = variant;
      this.#leave(variant);
      if (!this.#isWanted(variant)) {
        if (finding === undefined) native.cleanup(one.program);
        continue;
      }
      // Without the copy of the screen there is nothing for the shader to read.
      if (finding === undefined && entry.shader.usesScreen && this.#copier === undefined) {
        finding = this.#copierFinding;
        native.cleanup(one.program);
      }
      if (finding !== undefined) this.#refuse(entry, finding);
      else {
        variant.owner = one.program;
        variant.program = one.program.value as WebGLProgram;
        variant.state = 'ready';
        variant.jams = 0;
        variant.alone = false;
        entry.told.add(entry.shader);
        entry.shader.compiled(this.#host.host);
      }
    }
    this.#settle();
    if (kept.length > 0) this.#draw(native, kept);
    return { taken: outcomes.length, kept };
  }
  #isWanted(variant: Variant): boolean {
    return variant.entry.finding === undefined && variant.entry.variants.get(variant.kind) === variant;
  }
  /**
   * Draws once with each of these programs where nobody sees it. Many drivers finish a program only when it is first
   * drawn with: 24 of them held the first frame of a game for a second and a half in a browser on a Mac. The state is
   * that of a usual draw, so that what the driver makes here is what a frame needs.
   */
  #draw(native: GLNativeSession, programs: readonly Sent[]): void {
    const gl = native.gl,
      { framebuffer, picture, buffer, rows, none } = (this.#unseen ??= this.#makeTrial(native)),
      bind = (buffer: WebGLBuffer | null, texture: WebGLTexture | null): void => {
        for (const [index, bytes] of [128, SHARED_REGION_WINDOW_BYTES_2D, SHARED_SHADER_WINDOW_BYTES_2D].entries())
          gl.bindBufferRange(gl.UNIFORM_BUFFER, index, buffer, 0, bytes);
        gl.bindBuffer(gl.UNIFORM_BUFFER, null);
        for (let unit = SHADER_SCREEN_UNIT; unit >= 0; unit--) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, texture);
        }
      };
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer.value as WebGLFramebuffer);
    gl.viewport(0, 0, 1, 1);
    bind(buffer.value as WebGLBuffer, picture.value as WebGLTexture);
    for (const one of programs) {
      const isFilter = (one.variant?.kind ?? 'filter') === 'filter';
      gl.useProgram(one.program.value as WebGLProgram);
      gl.bindVertexArray((isFilter ? none : rows).value as WebGLVertexArrayObject);
      if (isFilter) gl.disable(gl.BLEND);
      else {
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(...sharedWebGL2BlendFactors('normal'));
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      one.drawn = true;
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    bind(null, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const mark: Sent['mark'] = { sync: native.create('Sync'), at: this.#host.now() };
    for (const one of programs) one.mark = mark;
    gl.flush();
  }
  #makeTrial(native: GLNativeSession): Trial {
    const gl = native.gl,
      bytes = SHARED_SHADER_WINDOW_BYTES_2D,
      trial: Trial = {
        framebuffer: native.create('Framebuffer'),
        target: native.create('Texture', 4),
        picture: native.create('Texture', 4),
        buffer: native.create('Buffer', bytes),
        rows: native.create('VertexArray'),
        none: native.create('VertexArray')
      };
    native.texture(trial.picture, 1, 1, true);
    native.texture(trial.target, 1, 1, true);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, trial.framebuffer.value as WebGLFramebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, trial.target.value as WebGLTexture, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, trial.buffer.value as WebGLBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(trial.rows.value as WebGLVertexArrayObject);
    for (const [index, [size, offset]] of ROWS.entries()) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, 4 * ROW, offset);
      gl.vertexAttribDivisor(index, 0);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return trial;
  }
  #outcome(native: GLNativeSession, one: Sent): SharedShaderFinding2D | undefined {
    const gl = native.gl,
      program = one.program.value as WebGLProgram;
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
    for (const part of ['vertex', 'fragment'] as const) {
      const shader = one[part].value as WebGLShader;
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) continue;
      const log = (gl.getShaderInfoLog(shader) ?? '').replaceAll('\0', '').trim(),
        told = /ERROR: \d+:(\d+):/.exec(log),
        [before, lines] = one.built?.place[part] ?? [0, 0],
        line = told === null ? 0 : Number(told[1]) - before;
      return { stage: 'compile', target: 'glsl', part, log, ...(line >= 1 && line <= lines ? { line } : {}) };
    }
    return {
      stage: 'link',
      target: 'glsl',
      log: (gl.getProgramInfoLog(program) ?? '').replaceAll('\0', '').trim() || 'The driver did not link the program.'
    };
  }
  /** Where a new program finds its blocks and pictures: fixed for its life. */
  #place(native: GLNativeSession, { entry, kind }: Variant, program: WebGLProgram): void {
    const gl = native.gl;
    for (const [name, binding] of [
      ['DrawUniform', 0],
      ['RegionWindow', 1],
      ['S2DWindow', 2]
    ] as const) {
      const index = gl.getUniformBlockIndex(program, name);
      if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, index, binding);
    }
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, kind === 'filter' ? 'S2D_picture' : 'page'), 0);
    entry.shader.textures.forEach((_, i) => gl.uniform1i(gl.getUniformLocation(program, `S2D_${i}`), i + 1));
    if (entry.shader.usesScreen) gl.uniform1i(gl.getUniformLocation(program, 'S2D_screen'), SHADER_SCREEN_UNIT);
    gl.useProgram(null);
  }

  /** The pages of the extra pictures that the draws and filters of a frame read now. */
  public *pages(prepared: PreparedSharedFrame2D, packed: readonly PackedSharedEntry2D[]): Iterable<number> {
    const uses = prepared.frame.shaderUses!;
    for (const draw of packed) if ('shader' in draw && draw.shader) yield* uses[draw.shader.use]!.pages;
    for (const { filters } of prepared.effects.groups) for (const { use } of filters ?? []) yield* uses[use]!.pages;
  }
  #shaderOf({ frame }: PreparedSharedFrame2D, use: number): SharedShader2D {
    return frame.shaders![frame.shaderUses![use]!.shaderIndex]!;
  }
  /** What the record of a frame needs of its shaders, once its draws are packed and batched. */
  public plan(prepared: PreparedSharedFrame2D, arena: SharedWebGL2ArenaPlan): RecordShading {
    const { width, height, frame, effects } = prepared,
      { groups } = effects;
    const origins = new Map<Range, PreparedEffect2D['rect']>(),
      over = groups.some(group => isOver(group.rect, width, height)),
      screens = new SharedScreenReads2D();
    const read = (depth: number): void =>
      screens.need(depth, depth === 0 ? { width, height } : effects.levels[depth - 1]!);
    for (const range of arena.sharedRanges) {
      const { draw } = range,
        reads = draw.shader !== undefined && this.#shaderOf(prepared, draw.shader.use).usesScreen;
      if (!over && !reads) continue;
      const { ordinal } = draw.prepared.command;
      let inner: PreparedEffect2D | undefined;
      for (const group of groups)
        if (group.enter < ordinal && ordinal < group.exit && (inner === undefined || group.depth > inner.depth))
          inner = group;
      if (inner !== undefined && isOver(inner.rect, width, height)) origins.set(range, inner.rect);
      if (reads) read(inner?.depth ?? 0);
    }
    for (const { filters, depth } of groups)
      for (const { use } of filters ?? []) if (this.#shaderOf(prepared, use).usesScreen) read(depth - 1);
    let moved: RecordShading['moved'];
    if (origins.size > 0) {
      const rows = packSharedWebGL2Vertices(arena).slice(),
        blocks = packSharedWebGL2Uniforms(arena),
        floats = new Float32Array(blocks.buffer);
      for (const [{ vertexOffset, uniformOffset, draw }, rect] of origins) {
        for (let i = vertexOffset / 4, end = i + draw.data.length; i < end; i += ROW) {
          rows[i] = rows[i]! - rect.x;
          rows[i + 1] = rows[i + 1]! - rect.y;
        }
        floats[uniformOffset / 4] = rect.width;
        floats[uniformOffset / 4 + 1] = rect.height;
      }
      moved = { rows, blocks };
    }
    // Sizes are steps, so that frames with a few more or fewer rows use the same buffers again.
    let bytes = SHARED_SHADER_WINDOW_BYTES_2D;
    while (bytes < prepared.shading!.table.byteLength) bytes *= 2;
    return { bytes, moved, origins, screens, drawn: new Set() };
  }

  /** The drawing of a frame begins. */
  public frame(): void {
    this.#frame++;
    for (const [depth, screen] of this.#screens)
      if (this.#frame - screen.used > SCREEN_IDLE) this.#releaseScreen(depth, screen);
    if (this.#entries.size <= KEPT_SOURCES) return;
    for (const [id, entry] of this.#entries) {
      if (this.#entries.size <= KEPT_SOURCES) break;
      if (this.#frame - entry.used <= FORGET_FRAMES || entry.flying > 0) continue;
      for (const { owner } of entry.variants.values()) if (owner !== undefined) this.#native?.cleanup(owner);
      entry.variants.clear();
      this.#entries.delete(id);
    }
  }
  /** Gives back what a frame makes anew: memory is short. */
  public releaseScreens(): void {
    for (const [depth, screen] of this.#screens) this.#releaseScreen(depth, screen);
  }
  #releaseScreen(depth: number, { owner }: Screen): void {
    this.#native?.cleanup(owner);
    this.#screens.delete(depth);
  }
  #copyOf(
    native: GLNativeSession,
    depth: number,
    { width, height }: { width: number; height: number }
  ): Screen | undefined {
    const gl = native.gl;
    let screen = this.#screens.get(depth);
    if (screen !== undefined && (screen.width !== width || screen.height !== height)) {
      // An error of the frame so far would be taken for one of the deletion, and the Host could not close safely.
      native.check();
      this.#releaseScreen(depth, screen);
      screen = undefined;
    }
    if (screen === undefined) {
      // It outlives the frame that asks for it first.
      const { recordOwners } = native;
      native.recordOwners = undefined;
      try {
        const owner = native.create('Texture', 4 * width * height);
        native.texture(owner, width, height, true);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, null);
        if (!native.hasRoom()) {
          native.cleanup(owner);
          return undefined;
        }
        screen = { owner, width, height, used: 0 };
        this.#screens.set(depth, screen);
      } finally {
        native.recordOwners = recordOwners;
      }
    }
    screen.used = this.#frame;
    return screen;
  }
  /** Brings the copy of a target up to date where a shader that is next may read it. Returns whether it drew. */
  #copy(
    native: GLNativeSession,
    { screens }: RecordShading,
    { texture, rect, depth }: ShadingTarget,
    framebuffer: WebGLFramebuffer,
    vao: WebGLVertexArrayObject
  ): boolean {
    const part = screens.read(depth);
    if (part === undefined) return false;
    const gl = native.gl,
      screen = this.#copyOf(native, depth, screens.sizeOf(depth));
    if (screen === undefined) return false;
    // A target holds its first row at the bottom of its place, and its place may be smaller than it is.
    const y = rect.height - part.y - part.height,
      copy = screen.owner.value as WebGLTexture;
    gl.activeTexture(gl.TEXTURE0 + SHADER_SCREEN_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, copy, 0);
    native.workingAttachment(copy, null, false);
    gl.viewport(part.x, y, part.width, part.height);
    gl.scissor(part.x, y, part.width, part.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.#copier!);
    gl.bindVertexArray(vao);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(this.#copier!, 'S2D_picture'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.#copies++;
    return true;
  }
  /**
   * A draw is next. Returns whether the copy its shader reads was brought up to date: the caller then binds its target
   * and its state again.
   */
  public before(
    native: GLNativeSession,
    record: RecordShading,
    prepared: PreparedSharedFrame2D,
    { shader, data }: Range['draw'],
    target: ShadingTarget,
    framebuffer: WebGLFramebuffer,
    vao: WebGLVertexArrayObject
  ): boolean {
    const reads = shader !== undefined && this.#shaderOf(prepared, shader.use).usesScreen,
      copied = reads && this.#copy(native, record, target, framebuffer, vao);
    record.screens.drew(target.depth, reads, () => sharedDrawPlace2D(data, target.rect));
    return copied;
  }
  /** The same for a filter, which reads the target its group is drawn into. */
  public beforeFilter(
    native: GLNativeSession,
    record: RecordShading,
    prepared: PreparedSharedFrame2D,
    use: number,
    parent: ShadingTarget,
    framebuffer: WebGLFramebuffer,
    vao: WebGLVertexArrayObject
  ): boolean {
    return this.#shaderOf(prepared, use).usesScreen && this.#copy(native, record, parent, framebuffer, vao);
  }

  /**
   * Binds the program of a draw or a filter with its parameters and its pictures on units 1 to 5, and returns those
   * units. Unit 0 is active before and after.
   */
  public bind(
    native: GLNativeSession,
    record: RecordShading,
    prepared: PreparedSharedFrame2D,
    call: { readonly use: number; readonly span: number },
    kind: { readonly material: SharedMaterial2D; readonly solid: boolean } | undefined,
    origin: PreparedEffect2D['rect'] | undefined,
    behind: ShadingTarget,
    table: WebGLBuffer,
    pageOf: (index: number) => ShadingPage
  ): readonly number[] {
    const gl = native.gl,
      { frame, shading } = prepared,
      use = frame.shaderUses![call.use]!,
      entry = this.#entries.get(frame.shaders![use.shaderIndex]!.id)!,
      variant = entry.variants.get(kind === undefined ? 'filter' : kindOf(kind.material, kind.solid))!,
      { shader } = entry,
      program = variant.program!,
      units: number[] = [];
    const place = (name: string): WebGLUniformLocation | null => {
      let location = variant.places.get(name);
      if (location === undefined) variant.places.set(name, (location = gl.getUniformLocation(program, name)));
      return location;
    };
    if (!record.drawn.has(entry)) {
      record.drawn.add(entry);
      if (entry.flying++ === 0 && entry.finished === undefined)
        this.#host.watch(
          () => this.#native !== native || entry.finished !== undefined || entry.flying === 0,
          () => (entry.held = true)
        );
    }
    gl.useProgram(program);
    gl.bindBufferRange(gl.UNIFORM_BUFFER, 2, table, shading!.offsets[call.span]!, SHARED_SHADER_WINDOW_BYTES_2D);
    if (kind !== undefined) gl.uniform2f(place('s2d_origin'), origin?.x ?? 0, origin?.y ?? 0);
    use.pages.forEach((index, i) => {
      const page = pageOf(index),
        declared = shader.textures[i]!;
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, page.native.value as WebGLTexture);
      units.push(i + 1);
      if (declared.kind !== 'data' || mixedSampling(shader)) return;
      const filter = declared.filter === 'linear' ? gl.LINEAR : gl.NEAREST,
        wrap = declared.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      if (page.minFilter !== filter || page.magFilter !== filter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        page.minFilter = page.magFilter = filter;
      }
      if (page.wrapS !== wrap || page.wrapT !== wrap) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        page.wrapS = page.wrapT = wrap;
      }
    });
    if (shader.usesScreen) {
      const { rect, depth } = behind,
        screen = this.#screens.get(depth);
      gl.activeTexture(gl.TEXTURE0 + SHADER_SCREEN_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, (screen?.owner.value as WebGLTexture | undefined) ?? null);
      gl.uniform2f(place('s2d_screenFrom'), rect.x, rect.y);
      gl.uniform2f(place('s2d_screenSize'), rect.width, rect.height);
      units.push(SHADER_SCREEN_UNIT);
    }
    gl.activeTexture(gl.TEXTURE0);
    return units;
  }
  /** The device finished a frame, or gave it up. */
  public finished({ drawn, screens }: RecordShading, whole: boolean): void {
    if (this.#skipped === 0 && screens.skipped > 0) this.#host.shortOfCopies(screenCopiesError());
    this.#skipped += screens.skipped;
    screens.skipped = 0;
    for (const entry of drawn) {
      entry.flying = Math.max(0, entry.flying - 1);
      if (!whole || entry.finished !== undefined) continue;
      entry.finished = this.#host.now();
      // The same frame is done this time, so the context was not lost by it before.
      if (entry.doubt === 'drawing') entry.doubt = undefined;
      // The next of those a context may have been lost by can be tried: a game that draws on demand has to draw for it.
      if (entry.strikes > 0)
        for (const other of this.#entries.values())
          if (other.strikes > 0 && other.finished === undefined && other.finding === undefined)
            other.shader.compiled(this.#host.host);
    }
    drawn.clear();
  }
  public status(): NonNullable<SharedHostResourceStatus['shaders']> {
    let programs = 0,
      refused = 0;
    for (const entry of this.#entries.values()) {
      if (entry.finding !== undefined) refused++;
      for (const variant of entry.variants.values()) if (variant.state === 'ready') programs++;
    }
    return Object.freeze({
      programs,
      compiling: this.#queue.length,
      refused,
      screenCopies: this.#copies,
      screenCopiesSkipped: this.#skipped
    });
  }
}
