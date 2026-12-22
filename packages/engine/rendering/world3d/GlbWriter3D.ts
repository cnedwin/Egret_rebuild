// SPDX-License-Identifier: Apache-2.0
// The container of a binary glTF: the lists of its JSON, its one buffer, and the bytes of the finished file. What
// goes into the lists is decided by Export3D.ts and GlbMaterials3D.ts.
import { World3DError } from './core3D.js';

/** One entry of a list in a glTF's JSON. An undefined field is left out of the file. */
export type GlbEntry3D = Record<string, unknown>;
type GlbValues3D = Float32Array | Uint8Array | Uint16Array | Uint32Array;

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const;
/** What a buffer view is bound as, where it holds vertices or indices. */
export const GLB_VERTICES = 34962,
  GLB_INDICES = 34963;

/** An error for input that cannot be written. */
export function glbInvalid(what: string): World3DError {
  return new World3DError('WORLD3D_INPUT_INVALID', 'export ' + what);
}

/** UTF-8 bytes of a string; this module runs where no TextEncoder is promised. */
function utf8(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 3);
  let at = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out[at++] = c;
    else {
      if (c < 0x800) out[at++] = 0xc0 | (c >> 6);
      else {
        if (c < 0x10000) out[at++] = 0xe0 | (c >> 12);
        else {
          out[at++] = 0xf0 | (c >> 18);
          out[at++] = 0x80 | ((c >> 12) & 63);
        }
        out[at++] = 0x80 | ((c >> 6) & 63);
      }
      out[at++] = 0x80 | (c & 63);
    }
  }
  return out.subarray(0, at);
}

export class GlbWriter3D {
  readonly nodes: GlbEntry3D[] = [];
  readonly meshes: GlbEntry3D[] = [];
  readonly materials: GlbEntry3D[] = [];
  readonly textures: GlbEntry3D[] = [];
  readonly images: GlbEntry3D[] = [];
  readonly samplers: GlbEntry3D[] = [];
  readonly skins: GlbEntry3D[] = [];
  readonly animations: GlbEntry3D[] = [];
  readonly cameras: GlbEntry3D[] = [];
  readonly lights: GlbEntry3D[] = [];
  readonly #accessors: GlbEntry3D[] = [];
  readonly #views: GlbEntry3D[] = [];
  readonly #used = new Set<string>();
  readonly #required = new Set<string>();
  readonly #chunks: Uint8Array[] = [];
  #byteLength = 0;

  /** Names an extension the file uses, and whether a reader that does not know it must refuse the file. */
  use(extension: string, required = false): void {
    this.#used.add(extension);
    if (required) this.#required.add(extension);
  }
  /** Adds bytes to the buffer, at a multiple of four, and returns the number of their view. */
  view(bytes: Uint8Array, target?: number): number {
    const pad = -this.#byteLength & 3;
    if (pad > 0) this.#chunks.push(new Uint8Array(pad));
    this.#byteLength += pad;
    this.#views.push({ buffer: 0, byteOffset: this.#byteLength, byteLength: bytes.byteLength, target });
    this.#chunks.push(bytes);
    this.#byteLength += bytes.byteLength;
    return this.#views.length - 1;
  }
  /**
   * Adds numbers and returns the number of their accessor. `what` names them in the error for a number that is not
   * finite, which no glTF may hold; `bounds` writes the least and greatest of each component beside them.
   */
  accessor(
    values: GlbValues3D,
    type: keyof typeof COMPONENTS,
    what: string,
    options: { readonly target?: number; readonly bounds?: boolean } = {}
  ): number {
    const size = COMPONENTS[type],
      min: number[] = new Array(size).fill(Infinity),
      max: number[] = new Array(size).fill(-Infinity);
    if (values instanceof Float32Array || options.bounds)
      for (let i = 0; i < values.length; i++) {
        const value = values[i]!,
          c = i % size;
        if (!Number.isFinite(value)) throw glbInvalid(what);
        if (value < min[c]!) min[c] = value;
        if (value > max[c]!) max[c] = value;
      }
    this.#accessors.push({
      bufferView: this.view(new Uint8Array(values.buffer, values.byteOffset, values.byteLength), options.target),
      componentType:
        values instanceof Float32Array
          ? 5126
          : values instanceof Uint8Array
            ? 5121
            : values instanceof Uint16Array
              ? 5123
              : 5125,
      count: values.length / size,
      type,
      ...(options.bounds ? { min, max } : {})
    });
    return this.#accessors.length - 1;
  }
  /** An accessor of `count` vectors of zeros, which takes no bytes. */
  zeros(count: number, type: 'VEC2' | 'VEC3'): number {
    const zero = new Array<number>(COMPONENTS[type]).fill(0);
    this.#accessors.push({ componentType: 5126, count, type, min: zero, max: zero });
    return this.#accessors.length - 1;
  }
  /** The finished file. */
  finish(): Uint8Array {
    const binLength = this.#byteLength + (-this.#byteLength & 3),
      lists = {
        extensionsUsed: [...this.#used],
        extensionsRequired: [...this.#required],
        nodes: this.nodes,
        meshes: this.meshes,
        materials: this.materials,
        textures: this.textures,
        images: this.images,
        samplers: this.samplers,
        skins: this.skins,
        animations: this.animations,
        cameras: this.cameras,
        accessors: this.#accessors,
        bufferViews: this.#views,
        buffers: binLength > 0 ? [{ byteLength: binLength }] : []
      };
    // A list without entries is not allowed in a glTF; it is left out.
    const text = utf8(
        JSON.stringify({
          asset: { version: '2.0', generator: 'Egret Engine World3D' },
          scene: 0,
          scenes: [{ nodes: [0] }],
          ...Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length > 0)),
          ...(this.lights.length > 0 ? { extensions: { KHR_lights_punctual: { lights: this.lights } } } : {})
        })
      ),
      jsonLength = text.byteLength + (-text.byteLength & 3),
      total = 20 + jsonLength + (binLength > 0 ? 8 + binLength : 0);
    // The file says its own length in 32 bits.
    if (total > 0xffffffff) throw new World3DError('WORLD3D_BUDGET', 'export size');
    const out = new Uint8Array(total),
      head = new DataView(out.buffer);
    head.setUint32(0, 0x46546c67, true);
    head.setUint32(4, 2, true);
    head.setUint32(8, total, true);
    head.setUint32(12, jsonLength, true);
    head.setUint32(16, 0x4e4f534a, true);
    out.set(text, 20);
    out.fill(0x20, 20 + text.byteLength, 20 + jsonLength);
    if (binLength > 0) {
      let at = 20 + jsonLength;
      head.setUint32(at, binLength, true);
      head.setUint32(at + 4, 0x004e4942, true);
      at += 8;
      for (const chunk of this.#chunks) {
        out.set(chunk, at);
        at += chunk.byteLength;
      }
    }
    return out;
  }
}
