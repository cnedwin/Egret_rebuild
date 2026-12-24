// SPDX-License-Identifier: Apache-2.0
// Materials and filters: a shader with the values and the pictures of one use. The capture reads them through a port.
import {
  AssetLease,
  EgretError,
  isTexture,
  readTextureSnapshot,
  recordShaderChange,
  registerShaderPort2D
} from '@egret/runtime';
import type { ObjectFilter2D, ObjectMaterial2D, Scope, ShaderPort2D, ShaderValue2D, Texture } from '@egret/runtime';
import { isImageData2D } from '@egret/contracts';
import type { CompressedImageData2D, ImageData2D, SharedRenderHostAdapter, SharedShader2D } from '@egret/contracts';
import { requireShaderParameter2D, declaredShaderLayout2D } from '../../rendering/shader2d/shaderDescription2D.js';
import type { ShaderDescription2D } from '../../rendering/shader2d/shaderDescription2D.js';
import { acceptsShaderValue2D, writeShaderParameter2D } from '../../rendering/shader2d/shaderParameters2D.js';
import type { ShaderLayout2D } from '../../rendering/shader2d/shaderParameters2D.js';
import { admitted, insideOf, refuseInput } from './shader2D.js';
import type { Program, Shader2D, ShaderReport2D, ShaderSource } from './shader2D.js';

/** An extra picture: a lease of a texture, a texture, or pixels. It is read whole, never as a part of an atlas. */
export type ShaderPicture2D = AssetLease<Texture> | Texture | ImageData2D;
export interface ShaderMaterialOptions2D {
  readonly shader: Shader2D;
  /** Values other than the defaults of the shader. */
  readonly uniforms?: Readonly<Record<string, ShaderValue2D>>;
  /** One picture for every texture the shader declares. */
  readonly textures?: Readonly<Record<string, ShaderPicture2D>>;
}
export interface ShaderFilterOptions2D extends ShaderMaterialOptions2D {
  /** Units of the object, 0 to 256, by which the filtered picture is larger on each side. */
  readonly padding?: number;
}
export interface ShaderMaterial2D extends ObjectMaterial2D {
  readonly shader: Shader2D;
  /** Settles when the source is read; see `Shader2D.ready`. */
  readonly ready: Promise<ShaderReport2D>;
  /** Changes one of the extra pictures. */
  setTexture(name: string, picture: ShaderPicture2D): void;
}
export interface ShaderFilter2D extends ShaderMaterial2D, ObjectFilter2D {}

function padding(value: unknown): number {
  if (typeof value !== 'number' || !(value >= 0 && value <= 256)) return refuseInput('padding', 'must be 0 to 256');
  return value;
}
type Picture = () => ImageData2D | CompressedImageData2D;
/** Checks a picture now and gives what reads it for every frame: a lease may be released, a texture disposed. */
function pictureOf(field: string, value: unknown, data: boolean): Picture {
  if (isImageData2D(value)) return () => value;
  const texture = (): Texture => (value instanceof AssetLease ? (value.value as Texture) : (value as Texture));
  if (!isTexture(texture())) refuseInput(field, 'must be a texture, a lease of one, or image data');
  const { image, sourceRect, viewRegion } = readTextureSnapshot(texture());
  if (
    viewRegion !== null ||
    sourceRect.x !== 0 ||
    sourceRect.y !== 0 ||
    sourceRect.width !== image.width ||
    sourceRect.height !== image.height
  )
    refuseInput(field, 'must be a whole picture, not a part of an atlas');
  if (data && !isImageData2D(image))
    refuseInput(field, 'must be plain pixels for a texture of kind data, not compressed');
  return () => readTextureSnapshot(texture()).image;
}

/** A row of the values of a material, written anew when a value or the layout changed. */
class Values {
  readonly #values = new Map<string, ShaderValue2D>();
  #row: Float32Array | undefined;
  #layout: ShaderLayout2D | undefined;
  readonly #declared: ShaderLayout2D;
  public readonly uniforms: Record<string, ShaderValue2D>;
  public constructor(private readonly description: ShaderDescription2D) {
    this.#declared = declaredShaderLayout2D(description);
    const uniforms: Record<string, ShaderValue2D> = {};
    for (const [name, { value }] of description.uniforms) {
      this.#values.set(name, value);
      Object.defineProperty(uniforms, name, {
        enumerable: true,
        get: () => this.#values.get(name),
        set: (value: ShaderValue2D) => this.set(name, value)
      });
    }
    this.uniforms = Object.preventExtensions(uniforms);
  }
  public check(name: string, value: unknown): void {
    admitted(() => requireShaderParameter2D(this.description, this.#declared, name, value));
  }
  public set(name: string, value: ShaderValue2D): void {
    this.check(name, value);
    const copy = typeof value === 'number' ? value : Object.freeze(Array.from(value));
    if (Object.is(this.#values.get(name), copy)) return;
    this.#values.set(name, copy);
    this.#row = undefined;
    recordShaderChange(false);
  }
  public write(layout: ShaderLayout2D, into: Float32Array, at: number): void {
    if (this.#row === undefined || this.#layout !== layout) {
      const row = new Float32Array(4 * layout.slots);
      for (const [name, place] of layout.places) {
        const value = this.#values.get(name);
        if (value !== undefined) writeShaderParameter2D(place, value, row, 0);
      }
      this.#row = row;
      this.#layout = layout;
    }
    into.set(this.#row, at);
  }
}

/** The part of a port that is the same for materials, filters and Egret 5 filters. */
export function portOf(
  source: ShaderSource,
  kind: 'material' | 'filter'
): Pick<ShaderPort2D, 'kind' | 'legacy' | 'program' | 'seen' | 'simple' | 'writeValue'> {
  return {
    kind,
    legacy: source.shape.legacy,
    program: (drawing, upright) => source.program(drawing, upright),
    seen: engine => source.seen(engine),
    /** A colour function of the pixel alone, whatever picture the pixel is on. */
    get simple() {
      const inputs = source.content(true)?.inputs;
      return inputs !== undefined && !['$source', '$pixelSize', '$screen'].some(name => inputs.has(name));
    },
    writeValue(shader: SharedShader2D, name, value, into, at) {
      const place = (shader as Program).content.layout.places.get(name);
      if (place !== undefined && acceptsShaderValue2D(place.type, value))
        writeShaderParameter2D(place, value, into, at);
    }
  };
}
const sources = new WeakMap<
  object,
  { readonly source: ShaderSource; readonly drawings: () => readonly SharedShader2D[] }
>();
/** Lets `prepareShaders2D` find the programs of a material or a filter. */
export function registerSource(owner: object, source: ShaderSource, drawings: () => readonly SharedShader2D[]): void {
  sources.set(owner, { source, drawings });
}

function make(scope: Scope, options: ShaderFilterOptions2D, kind: 'material' | 'filter'): ShaderFilter2D {
  if (typeof options !== 'object' || options === null) refuseInput('options', 'must be { shader, uniforms, textures }');
  const { shader } = options,
    { description, source } = insideOf(shader);
  if (kind === 'filter' && description.vertex !== undefined)
    refuseInput('shader', 'moves corners, which a filter does not have: use it in a material');
  const values = new Values(description);
  for (const [name, value] of Object.entries(options.uniforms ?? {})) values.set(name, value);
  const given = options.textures ?? {};
  for (const name of Object.keys(given))
    if (!description.textures.has(name)) refuseInput(`textures.${name}`, 'is not declared by the shader');
  const pictures = new Map<string, Picture>();
  const setTexture = (name: string, picture: unknown): void => {
    const declared = description.textures.get(name);
    if (declared === undefined) refuseInput(`textures.${name}`, 'is not declared by the shader');
    pictures.set(name, pictureOf(`textures.${name}`, picture, declared!.kind === 'data'));
  };
  for (const name of description.textures.keys()) {
    if (!Object.hasOwn(given, name)) refuseInput(`textures.${name}`, 'is missing');
    setTexture(name, given[name]);
  }
  let pad = padding(options.padding ?? 0),
    disposed = false;
  const owner: ShaderFilter2D = {
    shader,
    uniforms: values.uniforms,
    get ready() {
      return source.ready;
    },
    get padding() {
      return pad;
    },
    set padding(value) {
      pad = padding(value);
      recordShaderChange(false);
    },
    setTexture(name, picture) {
      setTexture(name, picture);
      recordShaderChange(false);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pictures.clear();
      scope.forget(owner);
      recordShaderChange(true);
    }
  };
  if (kind === 'material') delete (owner as { padding?: number }).padding;
  const base = portOf(source, kind);
  registerShaderPort2D(owner, {
    kind,
    legacy: false,
    get simple() {
      return base.simple;
    },
    get padding() {
      return pad;
    },
    program: (drawing, upright) => (disposed ? undefined : base.program(drawing, upright)),
    seen: base.seen,
    writeValue: base.writeValue,
    writeRow: (program, into, at) => values.write((program as Program).content.layout, into, at),
    check: (name, value) => values.check(name, value),
    images() {
      try {
        return [...description.textures.keys()].map(name => pictures.get(name)!());
      } catch {
        return undefined;
      }
    }
  });
  registerSource(owner, source, () =>
    (kind === 'material' ? (['direct'] as const) : (['offscreen', 'direct'] as const))
      .filter(drawing => kind === 'material' || drawing === 'offscreen' || base.simple)
      .map(drawing => source.program(drawing, true))
      .filter(program => program !== undefined)
  );
  return scope.use(owner);
}
/** A shader with values and pictures for `DisplayObject.material`. It ends with the scope. */
export function createShaderMaterial2D(scope: Scope, options: ShaderMaterialOptions2D): ShaderMaterial2D {
  return make(scope, options, 'material');
}
/** A shader with values and pictures for `DisplayObject.filters`. It ends with the scope. */
export function createShaderFilter2D(scope: Scope, options: ShaderFilterOptions2D): ShaderFilter2D {
  return make(scope, options, 'filter');
}

/** A Host, or a game that has one. */
export type ShaderHost2D = object;
/**
 * Has a Host compile the shaders of materials and filters before they are shown, as while a game loads. It settles
 * when each is compiled or refused, with a report for each in the order given. A Host without custom shaders is
 * refused with SHADER2D_UNSUPPORTED.
 */
export async function prepareShaders2D(
  host: ShaderHost2D,
  uses: readonly (ObjectMaterial2D | ObjectFilter2D)[]
): Promise<readonly ShaderReport2D[]> {
  const find = (value: unknown): SharedRenderHostAdapter | undefined =>
    typeof (value as Partial<SharedRenderHostAdapter> | undefined)?.prepareShaders2D === 'function'
      ? (value as SharedRenderHostAdapter)
      : undefined;
  const compiler = find(host) ?? find((host as { readonly host?: unknown } | undefined)?.host);
  if (compiler === undefined)
    throw new EgretError('SHADER2D_UNSUPPORTED', {
      cause: new TypeError('host: a Host with custom shaders, or a game with one, is needed')
    });
  const known = uses.map((use, i) => sources.get(use) ?? refuseInput(`uses[${i}]`, 'must be a material or a filter'));
  await Promise.all(known.map(one => one.source.ready));
  const programs = new Map<string, SharedShader2D>();
  for (const one of known) for (const program of one.drawings()) programs.set(program.id, program);
  if (programs.size > 0) await compiler.prepareShaders2D!([...programs.values()]);
  return Object.freeze(
    known.map(({ source }) =>
      Object.freeze({
        name: source.shape.name,
        state: source.state === 'failed' ? ('failed' as const) : ('ready' as const),
        messages: source.messages
      })
    )
  );
}
