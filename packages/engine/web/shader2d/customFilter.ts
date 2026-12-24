// SPDX-License-Identifier: Apache-2.0
// Egret 5's CustomFilter: two sources of WebGL 1 and a plain object of uniforms, read anew for every frame.
import { recordShaderChange, registerShaderPort2D } from '@egret/runtime';
import type { ObjectFilter2D } from '@egret/runtime';
import type { SharedShader2D } from '@egret/contracts';
import { acceptsShaderValue2D, writeShaderParameter2D } from '../../rendering/shader2d/shaderParameters2D.js';
import type { ShaderParameterValue2D } from '../../rendering/shader2d/shaderParameters2D.js';
import { legacyKey, refuseInput, ShaderSource } from './shader2D.js';
import type { Program, ShaderMessage2D, ShaderReport2D } from './shader2D.js';
import { portOf, registerSource } from './shaderMaterial2D.js';

/** The same two texts are one program, as in Egret 5: games make a filter for every object. */
const known = new Map<string, ShaderSource>();
const KEPT = 256;
function sourceOf(vertex: string, fragment: string): ShaderSource {
  const key = legacyKey(vertex, fragment);
  let source = known.get(key);
  if (source === undefined) {
    source = new ShaderSource(
      { name: 'CustomFilter', alpha: 'premultiplied', legacy: true, reach: 0, grid: [1, 1], textures: [] },
      (module, upright) => module.readLegacySource(vertex, fragment, upright),
      key
    );
    if (known.size >= KEPT) known.delete(known.keys().next().value!);
    known.set(key, source);
  }
  return source;
}
const NONE: readonly never[] = Object.freeze([]);

/**
 * A filter written for Egret 5, for `DisplayObject.filters`. The vertex source may be empty; one that moves corners is
 * refused. A uniform holds a number, `{ x, y }` to `{ x, y, z, w }` or a list; one without a value is 0. Changing a
 * field of `uniforms`, also with a tween, shows in the next frame.
 */
export class CustomFilter implements ObjectFilter2D {
  public readonly uniforms: Record<string, unknown>;
  readonly #source: ShaderSource;
  #padding = 0;
  public constructor(vertexSource: string, fragmentSource: string, uniforms: Record<string, unknown> = {}) {
    if (typeof fragmentSource !== 'string' || !fragmentSource.trim())
      refuseInput('fragmentSource', 'must be the text of a fragment shader');
    if (vertexSource !== undefined && vertexSource !== null && typeof vertexSource !== 'string')
      refuseInput('vertexSource', 'must be the text of a vertex shader, or empty');
    if (typeof uniforms !== 'object' || uniforms === null) refuseInput('uniforms', 'must be an object');
    this.uniforms = uniforms;
    const source = (this.#source = sourceOf(vertexSource ?? '', fragmentSource));
    const paddingOf = (): number => this.#padding;
    const last = new Float32Array(64),
      now = new Float32Array(64);
    let program: Program | undefined;
    const write = (shader: SharedShader2D, into: Float32Array, at: number): void => {
      const { places, slots } = (shader as Program).content.layout;
      into.fill(0, at, at + 4 * slots);
      for (const [name, place] of places) {
        const value = this.uniforms[name];
        if (acceptsShaderValue2D(place.type, value))
          writeShaderParameter2D(place, value as ShaderParameterValue2D, into, at);
      }
    };
    const port = portOf(source, 'filter'),
      { program: programOf, seen, writeValue } = port;
    registerShaderPort2D(this, {
      kind: 'filter',
      legacy: true,
      simple: true,
      program: programOf,
      seen,
      writeValue,
      get padding() {
        return paddingOf();
      },
      get reading() {
        return port.reading;
      },
      check: () => undefined,
      images: () => NONE,
      writeRow: (shader, into, at) => {
        write(shader, into, at);
        program = shader as Program;
        last.set(into.subarray(at, at + 4 * shader.rowVectors));
      },
      changed: () => {
        if (program === undefined) return false;
        write(program, now, 0);
        for (let i = 4 * program.rowVectors - 1; i >= 0; i--) if (!Object.is(last[i], now[i])) return true;
        return false;
      }
    });
    registerSource(this, source, () =>
      [source.program('direct', true), source.program('offscreen', true), source.program('offscreen', false)].filter(
        one => one !== undefined
      )
    );
  }
  /** Units of the object by which the picture is larger on each side; the filter then runs on a picture of its own. */
  public get padding(): number {
    return this.#padding;
  }
  public set padding(value: number) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 256)) refuseInput('padding', 'must be 0 to 256');
    this.#padding = value;
    recordShaderChange(false);
  }
  /** Settles, and never rejects, when the sources are read; the report says what is wrong with them. */
  public get ready(): Promise<ShaderReport2D> {
    return this.#source.ready;
  }
  public get messages(): readonly ShaderMessage2D[] {
    return this.#source.messages;
  }
  /** Egret 5 needed this call for its native renderer. Values are read for every frame here, so it only asks for one. */
  public onPropertyChange(): void {
    recordShaderChange(false);
  }
}
