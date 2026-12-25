// SPDX-License-Identifier: Apache-2.0
// Shaders made from source: the declaration checked at once, the source read and translated a moment later, and the
// programs a frame carries. Nothing here touches a GPU: Hosts compile programs and say how it went.
import { EgretError, getErrorLanguage, recordShaderChange, reportDiagnostic } from '@egret/runtime';
import type { EngineContext } from '@egret/runtime';
import type {
  SharedRenderHostAdapter,
  SharedShader2D,
  SharedShaderFinding2D,
  SharedShaderTarget2D,
  SharedShaderText2D,
  SharedShaderTexture2D
} from '@egret/contracts';
import { describeShader2D, Shader2DInputError } from '../../rendering/shader2d/shaderDescription2D.js';
import type {
  ShaderDescription2D,
  ShaderInput2D,
  ShaderParameter2D
} from '../../rendering/shader2d/shaderDescription2D.js';
import type { ShaderDiagnostic2D } from '../../rendering/shader2d/shaderDiagnostics2D.js';
import type { ShaderLayout2D, ShaderParameterPlace2D } from '../../rendering/shader2d/shaderParameters2D.js';
import type { Printer2D, ReadShader2D } from './shaderCompiler.js';

/** One thing a shader's source or a driver has to say. Lines and columns count from 1; 0 is unknown. */
export interface ShaderMessage2D {
  readonly severity: 'error' | 'warning';
  /** A code of the shader language, or `DRIVER` for the words of a graphics driver. */
  readonly code: string;
  /** The function it is about. Absent where a graphics driver refused both together and does not say which. */
  readonly part?: 'fragment' | 'vertex';
  readonly line: number;
  readonly column: number;
  readonly length: number;
  readonly text: string;
  /** What to write instead; empty when the text says it. */
  readonly fix: string;
}
export interface ShaderReport2D {
  readonly name: string;
  readonly state: 'ready' | 'failed';
  readonly messages: readonly ShaderMessage2D[];
}
/**
 * Texts a build tool translated ahead with `compileShader2D`. It belongs to one source and its declarations; with
 * another source it is left aside and the source is translated when the game runs.
 */
export interface CompiledShader2D {
  readonly format: 'egret.shader2d/1';
  readonly key: string;
  /** Vectors of four floats in a row of parameters, and where each parameter stands. */
  readonly rowVectors: number;
  readonly places: readonly (readonly [name: string, type: string, offset: number, size: number, columns: number])[];
  readonly inputs: readonly string[];
  readonly texts: Readonly<
    Partial<
      Record<SharedShaderTarget2D, { readonly fragment: SharedShaderText2D; readonly vertex?: SharedShaderText2D }>
    >
  >;
}
export interface Shader2DOptions extends ShaderInput2D {
  readonly compiled?: CompiledShader2D;
}
/** A shader of `createShader2D`. It holds no GPU object: many materials, scopes and games may share one. */
export interface Shader2D {
  readonly name: string;
  readonly uniforms: Readonly<Record<string, ShaderParameter2D>>;
  /** `compiling` until the source is read; `failed` for a source with a mistake or one a device refused. */
  readonly state: 'compiling' | 'ready' | 'failed';
  readonly messages: readonly ShaderMessage2D[];
  /** Settles, and never rejects, when the source is read. `prepareShaders2D` also waits for a Host. */
  readonly ready: Promise<ShaderReport2D>;
  /**
   * Changes the functions while the game runs. Objects keep the program they have until the new one is read and every
   * Host that drew with the old one has compiled it; when it fails they keep the old one and the report says why.
   */
  replaceSource(source: { readonly fragment?: string; readonly vertex?: string }): Promise<ShaderReport2D>;
}

type Compiler = typeof import('./shaderCompiler.js');
let compiler: Compiler | undefined, compiling: Promise<Compiler> | undefined;
/** Loaded once; a failed load is tried again by the next shader. */
function loadCompiler(): Promise<Compiler> {
  return (compiling ??= import('./shaderCompiler.js').then(
    module => (compiler = module),
    (cause: unknown) => {
      compiling = undefined;
      throw cause;
    }
  ));
}
let metal: Printer2D | undefined;
async function loadMetal(): Promise<void> {
  metal = (await import('../../rendering/shader2d/shaderMsl2D.js')).printShaderMsl2D;
}

/** 106 bits of a text, in hexadecimal: names a program among those of a page, and no more than that. */
function hash(text: string): string {
  const half = (seed: number): string => {
    let a = 0xdeadbeef ^ seed,
      b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
  };
  return half(0) + half(0x9e3779b9);
}

/** What a program is made of, read now or translated ahead. */
interface Content {
  readonly key: string;
  readonly layout: ShaderLayout2D;
  readonly inputs: ReadonlySet<string>;
  text(target: SharedShaderTarget2D, part: 'fragment' | 'vertex'): SharedShaderText2D | undefined;
}
function readContent(key: string, read: ReadShader2D, printers: Compiler['PRINTERS']): Content {
  const texts = new Map<string, SharedShaderText2D | undefined>();
  return {
    key,
    layout: read.layout,
    inputs: read.inputs,
    text(target, part) {
      const module = read[part],
        print = target === 'msl' ? metal : printers[target];
      if (module === undefined || print === undefined) return undefined;
      const name = target + part;
      if (!texts.has(name)) texts.set(name, Object.freeze(print(module, read.layout)));
      return texts.get(name);
    }
  };
}
function compiledContent(compiled: CompiledShader2D): Content {
  const places = new Map<string, ShaderParameterPlace2D>(
    compiled.places.map(([name, type, offset, size, columns]) => [name, { type, offset, size, columns }])
  );
  return {
    key: compiled.key,
    layout: { slots: compiled.rowVectors, places },
    inputs: new Set(compiled.inputs),
    text: (target, part) => compiled.texts[target]?.[part]
  };
}

/** What stays the same when the source changes. */
export interface ShaderShape2D {
  readonly name: string;
  readonly alpha: 'straight' | 'premultiplied';
  readonly legacy: boolean;
  readonly reach: number;
  readonly grid: readonly [number, number];
  readonly textures: readonly SharedShaderTexture2D[];
}
export class Program implements SharedShader2D {
  public readonly id: string;
  public readonly name: string;
  public readonly alpha: 'straight' | 'premultiplied';
  public readonly appliesTint: boolean;
  public readonly rowVectors: number;
  public readonly usesTime: boolean;
  public readonly usesLocal: boolean;
  public readonly usesScreen: boolean;
  public readonly vertex: boolean;
  public readonly reach: number;
  public readonly grid: readonly [number, number];
  public readonly textures: readonly SharedShaderTexture2D[];
  public failed = false;
  public readonly content: Content;
  readonly #source: ShaderSource;
  public constructor(
    source: ShaderSource,
    content: Content,
    public readonly drawing: 'direct' | 'offscreen',
    public readonly replaces?: string
  ) {
    const { shape } = source;
    this.#source = source;
    this.content = content;
    this.id = `${content.key}-${drawing}`;
    this.name = shape.name;
    this.alpha = shape.alpha;
    this.appliesTint = shape.legacy;
    this.rowVectors = content.layout.slots;
    this.usesTime = content.inputs.has('$time');
    this.usesLocal = content.inputs.has('$localPosition');
    this.usesScreen = content.inputs.has('$screen');
    this.vertex = content.text('glsl', 'vertex') !== undefined;
    this.reach = this.vertex ? shape.reach : 0;
    this.grid = this.vertex ? shape.grid : ONE;
    this.textures = shape.textures;
    Object.preventExtensions(this);
  }
  public text(target: SharedShaderTarget2D, part: 'fragment' | 'vertex' = 'fragment'): SharedShaderText2D | undefined {
    return this.content.text(target, part);
  }
  public async prepare(target: SharedShaderTarget2D): Promise<void> {
    if (target !== 'msl' || metal !== undefined || this.content.text('msl', 'fragment') !== undefined) return;
    try {
      await loadMetal();
      recordShaderChange(true);
    } catch {
      // `text` goes on giving nothing for the language, which is what its reader asks.
    }
  }
  public compiled(host: object): void {
    this.#source.drawnBy(host);
    recordShaderChange(true);
  }
  public report(_host: object, finding: SharedShaderFinding2D): void {
    if (this.failed) return;
    this.failed = true;
    this.#source.refused(this, finding);
  }
}
const ONE = Object.freeze([1, 1] as const);

/** The program of a source now, the one before it while it is being replaced, and who has to be told of a failure. */
export class ShaderSource {
  public state: 'compiling' | 'ready' | 'failed' = 'compiling';
  public messages: readonly ShaderMessage2D[] = Object.freeze([]);
  public ready: Promise<ShaderReport2D>;
  readonly #hosts: WeakRef<object>[] = [];
  #programs = new Map<string, Program>();
  #contents: Partial<Record<'upright' | 'flipped', Content>> = {};
  #failure: EgretError | undefined;
  #told = new WeakSet<object>();
  // Counts replacements, and the last one that is in use: one that is done after a later one is not used.
  #turn = 0;
  #used = 0;
  public constructor(
    public readonly shape: ShaderShape2D,
    private readonly read: (compiler: Compiler, upright: boolean) => ReadShader2D,
    key: string,
    compiled?: CompiledShader2D
  ) {
    if (compiled !== undefined && compiled.format === 'egret.shader2d/1' && compiled.key === key) {
      this.#contents.upright = compiledContent(compiled);
      this.state = 'ready';
      this.ready = Promise.resolve(this.#report());
    } else this.ready = this.#start(key);
  }
  #report(): ShaderReport2D {
    return Object.freeze({
      name: this.shape.name,
      state: this.state === 'failed' ? 'failed' : 'ready',
      messages: this.messages
    });
  }
  async #start(key: string): Promise<ShaderReport2D> {
    const made = await this.#make(key, this.read);
    this.messages = made.messages;
    if (made.contents === undefined) this.#fail(made.messages);
    else {
      this.#contents = made.contents;
      this.state = 'ready';
    }
    recordShaderChange(true);
    return this.#report();
  }
  async #make(
    key: string,
    read: (compiler: Compiler, upright: boolean) => ReadShader2D
  ): Promise<{
    readonly contents?: Partial<Record<'upright' | 'flipped', Content>>;
    readonly messages: readonly ShaderMessage2D[];
  }> {
    try {
      const module = compiler ?? (await loadCompiler());
      const upright = read(module, true),
        // The two readings of an Egret 5 source find the same mistakes.
        flipped = this.shape.legacy ? read(module, false) : undefined;
      const messages = upright.findings.length === 0 ? Object.freeze([]) : await describe(upright.findings);
      if (messages.some(one => one.severity === 'error')) return { messages };
      return {
        messages,
        contents: {
          upright: readContent(`${key}${flipped === undefined ? '' : 'u'}`, upright, module.PRINTERS),
          ...(flipped === undefined ? {} : { flipped: readContent(`${key}f`, flipped, module.PRINTERS) })
        }
      };
    } catch (cause) {
      return {
        messages: Object.freeze([driverMessage('fragment', 0, `The shader could not be read: ${String(cause)}`)])
      };
    }
  }
  #fail(messages: readonly ShaderMessage2D[]): void {
    this.state = 'failed';
    this.#failure = failure(this.shape.name, messages);
    this.#told = new WeakSet();
  }
  public content(upright: boolean): Content | undefined {
    return this.shape.legacy && !upright ? this.#contents.flipped : this.#contents.upright;
  }
  public program(drawing: 'direct' | 'offscreen', upright: boolean): Program | undefined {
    const content = this.content(upright);
    if (content === undefined) return undefined;
    const name = drawing + (upright ? '+' : '-');
    let program = this.#programs.get(name);
    if (program === undefined) this.#programs.set(name, (program = new Program(this, content, drawing)));
    return program;
  }
  public drawnBy(host: object): void {
    if (!this.#hosts.some(one => one.deref() === host)) this.#hosts.push(new WeakRef(host));
  }
  /** A driver refused a program: the words of the driver at the line of the author. */
  public refused(program: Program, finding: SharedShaderFinding2D): void {
    const { part } = finding,
      lines = program.text(finding.target, part ?? 'fragment')?.lines ?? [];
    let line = 0;
    for (let i = Math.min(finding.line ?? 0, lines.length) - 1; i >= 0 && line === 0; i--) line = lines[i]!;
    const messages = Object.freeze([driverMessage(part, line, finding.log)]);
    // A program that was to replace the one in use is judged by `replace`.
    if (![...this.#programs.values()].includes(program)) {
      this.#refusals.set(program, messages);
      return;
    }
    this.messages = messages;
    this.#fail(messages);
    recordShaderChange(true);
  }
  readonly #refusals = new WeakMap<Program, readonly ShaderMessage2D[]>();
  public seen(engine: EngineContext): void {
    const cause = this.#failure;
    if (cause === undefined || this.#told.has(engine)) return;
    this.#told.add(engine);
    // A frame is being captured: the application is told after it.
    queueMicrotask(() =>
      reportDiagnostic(diagnostic => engine.report(diagnostic), {
        code: 'SHADER2D_COMPILE_FAILED',
        phase: 'graphics',
        severity: 'warning',
        cause
      })
    );
  }
  public async replace(
    key: string,
    read: (compiler: Compiler, upright: boolean) => ReadShader2D
  ): Promise<ShaderReport2D> {
    const turn = ++this.#turn,
      { name } = this.shape;
    await this.ready;
    const made = await this.#make(key, read);
    const refuse = (messages: readonly ShaderMessage2D[]): ShaderReport2D =>
      Object.freeze({ name, state: 'failed', messages });
    if (made.contents === undefined) {
      // Without a program to keep, the shader is as wrong as it was, for the new reason.
      if (this.#contents.upright === undefined && turn === this.#turn) {
        this.messages = made.messages;
        this.#fail(made.messages);
        recordShaderChange(true);
      }
      return refuse(made.messages);
    }
    const contents = made.contents,
      programs = new Map<string, Program>();
    for (const [place, old] of this.#programs)
      programs.set(
        place,
        new Program(
          this,
          place.endsWith('+') ? contents.upright! : (contents.flipped ?? contents.upright!),
          old.drawing,
          old.id
        )
      );
    const next = [...programs.values()];
    for (const one of this.#hosts) {
      const host = one.deref() as Partial<SharedRenderHostAdapter> | undefined;
      if (host?.prepareShaders2D !== undefined && next.length > 0)
        await host.prepareShaders2D(next).catch(() => undefined);
    }
    const bad = next.find(program => program.failed);
    if (bad !== undefined) return refuse(this.#refusals.get(bad) ?? Object.freeze([]));
    if (turn > this.#used) {
      this.#used = turn;
      this.#programs = programs;
      this.#contents = contents;
      this.#failure = undefined;
      this.messages = made.messages;
      this.state = 'ready';
      this.ready = Promise.resolve(this.#report());
      recordShaderChange(true);
    }
    return Object.freeze({ name, state: 'ready', messages: made.messages });
  }
}

function driverMessage(part: 'fragment' | 'vertex' | undefined, line: number, text: string): ShaderMessage2D {
  return Object.freeze({
    severity: 'error',
    code: 'DRIVER',
    ...(part && { part }),
    line,
    column: 0,
    length: 0,
    text,
    fix: ''
  });
}
/** The findings in the language of `setErrorLanguage`; their sentences are loaded with the first finding. */
async function describe(findings: readonly ShaderDiagnostic2D[]): Promise<readonly ShaderMessage2D[]> {
  const { describeShaderDiagnostic2D } = await import('../../rendering/shader2d/shaderDiagnosticText2D.js');
  const language = getErrorLanguage();
  return Object.freeze(
    findings.map(one => {
      const { message, fix } = describeShaderDiagnostic2D(one, language);
      const { severity, code, stage: part, line, column, length } = one;
      return Object.freeze({ severity, code, part, line, column, length, text: message, fix });
    })
  );
}
function failure(name: string, messages: readonly ShaderMessage2D[]): EgretError {
  const first = messages.find(one => one.severity === 'error') ?? messages[0];
  const text =
    first === undefined
      ? ''
      : `${first.part ?? 'shader'}:${first.line}:${first.column}: ${first.text} ${first.fix}`.trim();
  return new EgretError('SHADER2D_COMPILE_FAILED', { cause: new SyntaxError(`${name} ${text}`) });
}

/** What the source and its declarations are, as one text: programs of the same text are one program. */
function keyOf(shader: ShaderDescription2D): string {
  return hash(
    JSON.stringify([
      1,
      shader.alpha,
      shader.fragment ?? null,
      shader.vertex ?? null,
      [...shader.uniforms].map(([name, { type }]) => [name, type]),
      [...shader.textures],
      shader.reach,
      shader.grid
    ])
  );
}
export function legacyKey(vertex: string, fragment: string): string {
  return hash(JSON.stringify([1, 'egret5', vertex, fragment]));
}
/** Runs a check of the shader language and gives its refusal the shape of the engine's errors. */
export function admitted<T>(run: () => T): T {
  try {
    return run();
  } catch (cause) {
    if (cause instanceof Shader2DInputError) throw new EgretError(cause.code, { cause });
    throw cause;
  }
}
export function refuseInput(field: string, rule: string): never {
  throw new EgretError('SHADER2D_INPUT_INVALID', {
    cause: new Shader2DInputError('SHADER2D_INPUT_INVALID', field, rule)
  });
}

interface ShaderInside {
  readonly description: ShaderDescription2D;
  readonly source: ShaderSource;
}
const insides = new WeakMap<object, ShaderInside>();
export function insideOf(shader: unknown): ShaderInside {
  return (
    (typeof shader === 'object' && shader !== null ? insides.get(shader) : undefined) ??
    refuseInput('shader', 'must be made by createShader2D')
  );
}
/** Declarations as `createShader2D` takes them, with `compiled` taken off and a vertex function held to its reach. */
function describeOptions(options: Shader2DOptions): readonly [ShaderDescription2D, CompiledShader2D | undefined] {
  if (typeof options !== 'object' || options === null) refuseInput('shader', 'must be a plain object');
  const { compiled, ...input } = options;
  const description = admitted(() => describeShader2D(input));
  if (description.vertex !== undefined && input.reach === undefined)
    refuseInput('reach', 'must say how far customVertex moves a corner at most, in units of the object');
  return [description, compiled];
}

/**
 * Makes a shader from `customFragment` and `customVertex` functions. Declarations are checked now and refused with an
 * EgretError. The source is read a moment later: `ready` and `messages` say what is wrong with it, and objects are
 * drawn without the shader until it can be used.
 */
export function createShader2D(options: Shader2DOptions): Shader2D {
  const [description, compiled] = describeOptions(options);
  const { name, alpha, reach, grid } = description;
  const source = new ShaderSource(
    {
      name,
      alpha,
      reach,
      grid,
      legacy: false,
      textures: Object.freeze([...description.textures].map(([name, texture]) => Object.freeze({ name, ...texture })))
    },
    module => module.readShaderSource(description),
    keyOf(description),
    compiled
  );
  const shader: Shader2D = Object.freeze({
    name,
    uniforms: Object.freeze(Object.fromEntries(description.uniforms)),
    get state() {
      return source.state;
    },
    get messages() {
      return source.messages;
    },
    get ready() {
      return source.ready;
    },
    replaceSource(next: { readonly fragment?: string; readonly vertex?: string }) {
      const { compiled: _old, fragment: _fragment, vertex: _vertex, ...declared } = options;
      const changed = admitted(() => describeShader2D({ ...declared, ...next }));
      return source.replace(keyOf(changed), module => module.readShaderSource(changed));
    }
  });
  insides.set(shader, { description, source });
  return shader;
}

/**
 * Translates a shader ahead for `createShader2D({ ..., compiled })`, for build tools. A source with a mistake is
 * refused with SHADER2D_COMPILE_FAILED.
 */
export async function compileShader2D(options: ShaderInput2D): Promise<CompiledShader2D> {
  const [description] = describeOptions(options);
  const module = await loadCompiler();
  if (metal === undefined) await loadMetal();
  const read = module.readShaderSource(description);
  if (read.fragment === undefined) throw failure(description.name, await describe(read.findings));
  const content = readContent(keyOf(description), read, module.PRINTERS);
  const text = (target: SharedShaderTarget2D) => {
    const vertex = content.text(target, 'vertex');
    return { fragment: content.text(target, 'fragment')!, ...(vertex === undefined ? {} : { vertex }) };
  };
  return {
    format: 'egret.shader2d/1',
    key: content.key,
    rowVectors: read.layout.slots,
    places: [...read.layout.places].map(([name, { type, offset, size, columns }]) => [
      name,
      type,
      offset,
      size,
      columns
    ]),
    inputs: [...read.inputs],
    texts: { glsl: text('glsl'), wgsl: text('wgsl'), msl: text('msl') }
  };
}
