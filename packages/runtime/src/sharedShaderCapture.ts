// SPDX-License-Identifier: Apache-2.0
// The part of one shared capture that custom shaders take: the programs, their uses and their parameters. It is made
// when the first node with a shader is drawn, so a frame without any holds nothing of it.
import type {
  Matrix2D,
  SharedShader2D,
  SharedShaderCall2D,
  SharedShaderFilter2D,
  SharedShaderUse2D
} from '@egret/contracts';
import type { EngineContext } from './ownership.js';
import type { TextureImage2D } from './Texture.js';
import type { MovingFrame } from './displayVisualState.js';
import type { ObjectFilter2D, NodeShading, ShaderPort2D, ShaderValue2D } from './displayShader.js';
import { shaderPortOf } from './displayShader.js';
import { EgretError } from './EgretError.js';

/** What a node is drawn with and gives on to the nodes in it. */
export interface Shade {
  readonly port: ShaderPort2D;
  readonly shader: SharedShader2D;
  readonly use: number;
  readonly local: Matrix2D | undefined;
  /** The values of the nodes on the way here from the one with the material, that one first. */
  readonly values: readonly ReadonlyMap<string, ShaderValue2D>[];
  readonly call: SharedShaderCall2D;
}
const USES = 1024;
const NO_VALUES: Shade['values'] = Object.freeze([]);
// The inverse of a matrix, by the matrix: a node at rest keeps its matrix, and so the inverse and the call with it.
const inverses = new WeakMap<Matrix2D, Matrix2D | null>();
function inverseOf(m: Matrix2D): Matrix2D | null {
  let value = inverses.get(m);
  if (value === undefined) {
    const det = m.a * m.d - m.b * m.c,
      a = m.d / det,
      b = -m.b / det,
      c = -m.c / det,
      d = m.a / det,
      tx = -a * m.tx - c * m.ty,
      ty = -b * m.tx - d * m.ty;
    // A node pressed flat covers nothing, whatever it is drawn with.
    value = [a, b, c, d, tx, ty].every(Number.isFinite) ? Object.freeze({ a, b, c, d, tx, ty }) : null;
    inverses.set(m, value);
  }
  return value;
}

export class ShaderCapture {
  public readonly shaders: SharedShader2D[] = [];
  public readonly uses: SharedShaderUse2D[] = [];
  readonly #indexes = new Map<string, number>();
  readonly #uses = new Map<string, number>();
  /** By program: where its last row begins, to give the same values the same row. */
  readonly #last: number[] = [];
  #rows = new Float32Array(256);
  #used = 0;
  readonly #polled: ShaderPort2D[] = [];
  /** Something was captured without its shader, whose source is still being read. */
  public reading = false;
  public constructor(
    private readonly engine: EngineContext,
    private readonly pageOf: (image: TextureImage2D, data: boolean) => number,
    private readonly charge: (bytes: number) => void,
    private readonly snapshot = false
  ) {}

  #use(port: ShaderPort2D, shader: SharedShader2D): number | undefined {
    const images = port.images();
    if (images === undefined) {
      if (this.snapshot) throw new EgretError('RENDER_TARGET_DEPENDENCY');
      return undefined;
    }
    let shaderIndex = this.#indexes.get(shader.id);
    if (shaderIndex === undefined) {
      this.charge(256);
      shaderIndex = this.shaders.push(shader) - 1;
      this.#indexes.set(shader.id, shaderIndex);
    }
    const pages = images.map((image, i) => this.pageOf(image, shader.textures[i]!.kind === 'data')),
      key = shaderIndex + ':' + pages.join();
    let use = this.#uses.get(key);
    if (use === undefined) {
      if (this.uses.length >= USES) throw new EgretError('FRAME_SHADER_BUDGET');
      this.charge(64 + 8 * pages.length);
      use = this.uses.push(Object.freeze({ shaderIndex, pages: Object.freeze(pages) })) - 1;
      this.#uses.set(key, use);
    }
    return use;
  }
  #row(port: ShaderPort2D, shader: SharedShader2D, values: Shade['values']): number {
    const length = 4 * shader.rowVectors;
    if (length === 0) return 0;
    const at = this.#used;
    if (at + length > this.#rows.length) {
      const grown = new Float32Array(2 * this.#rows.length);
      grown.set(this.#rows);
      this.#rows = grown;
    }
    const rows = this.#rows;
    port.writeRow(shader, rows, at);
    for (const map of values) for (const [name, value] of map) port.writeValue(shader, name, value, rows, at);
    const index = this.#indexes.get(shader.id)!,
      last = this.#last[index];
    if (last !== undefined) {
      let same = true;
      for (let i = 0; same && i < length; i++) same = Object.is(rows[last + i], rows[at + i]);
      if (same) return last / 4;
    }
    this.charge(4 * length);
    this.#last[index] = at;
    this.#used = at + length;
    return at / 4;
  }
  /** `before` is the call the node had in the last frame, given again while it says the same. */
  #shade(
    port: ShaderPort2D,
    shader: SharedShader2D,
    use: number,
    local: Matrix2D | undefined,
    values: Shade['values'],
    before: SharedShaderCall2D | undefined
  ): Shade {
    const row = this.#row(port, shader, values);
    const call =
      before !== undefined && before.use === use && before.row === row && before.local === local
        ? before
        : Object.freeze({ use, row, ...(local === undefined ? {} : { local }) });
    return { port, shader, use, local, values, call };
  }
  /** What a node with something of its own is drawn with, under what the node above it is drawn with. */
  public node(
    shading: NodeShading,
    above: Shade | undefined,
    matrix: Matrix2D,
    before: SharedShaderCall2D | undefined
  ): Shade | undefined {
    const values = shading.values;
    if (shading.material !== null)
      return this.direct(shaderPortOf(shading.material)!, matrix, values === undefined ? NO_VALUES : [values], before);
    if (above === undefined || values === undefined) return above;
    return this.#shade(above.port, above.shader, above.use, above.local, [...above.values, values], before);
  }
  public direct(
    port: ShaderPort2D,
    matrix: Matrix2D,
    values: Shade['values'],
    before: SharedShaderCall2D | undefined
  ): Shade | undefined {
    port.seen(this.engine);
    const shader = port.program('direct', true);
    if (shader === undefined) {
      this.reading ||= this.snapshot || port.reading;
      return undefined;
    }
    const local = shader.usesLocal || shader.vertex ? inverseOf(matrix) : undefined;
    if (local === null) return undefined;
    const use = this.#use(port, shader);
    if (use === undefined) return undefined;
    this.#poll(port);
    return this.#shade(port, shader, use, local, values, before);
  }
  /** The filters of a group that can run now, or undefined when none can. */
  public filters(
    filters: readonly ObjectFilter2D[],
    matrix: Matrix2D,
    upright: boolean
  ): readonly SharedShaderFilter2D[] | undefined {
    const result: SharedShaderFilter2D[] = [];
    for (const filter of filters) {
      const port = shaderPortOf(filter)!;
      port.seen(this.engine);
      const shader = port.program('offscreen', upright),
        local = shader?.usesLocal === true ? inverseOf(matrix) : undefined;
      if (shader === undefined) this.reading ||= this.snapshot || port.reading;
      if (shader === undefined || local === null) continue;
      const use = this.#use(port, shader);
      if (use === undefined) continue;
      this.#poll(port);
      const row = this.#row(port, shader, NO_VALUES);
      result.push(Object.freeze({ use, row, padding: port.padding, ...(local === undefined ? {} : { local }) }));
    }
    return result.length === 0 ? undefined : Object.freeze(result);
  }
  #poll(port: ShaderPort2D): void {
    if (port.changed !== undefined && !this.#polled.includes(port)) this.#polled.push(port);
  }
  public rows(): Float32Array<ArrayBuffer> {
    return this.#rows.slice(0, this.#used);
  }
  /** What makes the frame look different later though nothing is written to its nodes, or undefined for a still one. */
  public moving(): MovingFrame | undefined {
    const timed = this.shaders.some(shader => shader.usesTime),
      polled = this.#polled;
    if (!timed && polled.length === 0) return undefined;
    return { timed, changed: () => polled.some(port => port.changed!()) };
  }
}
