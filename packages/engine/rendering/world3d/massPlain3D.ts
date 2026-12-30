// SPDX-License-Identifier: Apache-2.0
// Ordinary instanced meshes in the place of a mass of instances, for a host whose renderer draws no masses.
import type { Camera3D } from './Camera3D.js';
import { requireCount3D, World3DError } from './core3D.js';
import { MASS_RANGE_STRIDE_3D, MASS_ROW_WORDS_3D } from './massCull3D.js';
import { MassInstances3D, massSource3D } from './MassInstances3D.js';
import { InstancedMesh3D, MESH3D_LIMITS } from './Mesh3D.js';

/** How much wider than the view what is taken reaches, so that things beside it still cast shadows into it. */
const WIDER = 1.4;
const BINS = 64;

/** What a camera sees of a mass of instances, held in ordinary instanced meshes. */
export interface PlainMass3D {
  /**
   * One mesh for each level that has a model, in the space of the mass: give them the place the mass has in the scene,
   * and hide the mass itself. Neighbouring levels do not dither, and the coarsest model stands where pictures would.
   */
  readonly meshes: readonly InstancedMesh3D[];
  /** False when the last update found more instances than the limit and left the farthest ones out. */
  readonly complete: boolean;
  /** Take what this camera sees of the mass, at the levels it has there. Call it before each frame. */
  update(camera: Camera3D): void;
}

interface RowViews {
  readonly words: Float32Array;
  readonly shorts: Int16Array;
  readonly bytes: Uint8Array;
}
const rowViews = ({ buffer, byteOffset, length }: Uint32Array): RowViews => ({
  words: new Float32Array(buffer, byteOffset, length),
  shorts: new Int16Array(buffer, byteOffset, length * 2),
  bytes: new Uint8Array(buffer, byteOffset, length * 4)
});

/** Stand ordinary instanced meshes in for a mass, for a host that draws no masses. `limit` holds for each level. */
export function createPlainMass3D(mass: MassInstances3D, limit = 4096): PlainMass3D {
  if (!(mass instanceof MassInstances3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'mass of instances');
  if (limit === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'limit: at least 1');
  const most = Math.min(requireCount3D(limit, 'limit', MESH3D_LIMITS.maxInstances), mass.capacity);
  const source = massSource3D(mass),
    meshes = source.parts
      .filter(part => !part.impostor && part.pictured)
      .map(({ geometry, material }) => {
        const mesh = new InstancedMesh3D(geometry, material, most);
        mesh.instanceColors = new Float32Array(most * 3);
        mesh.count = 0;
        return mesh;
      }),
    // The coarsest model has no ring of its own where every level after it is a picture.
    slots: number[] = [];
  let slot = -1;
  for (const { pictured, impostor } of source.parts) slots.push(pictured && !impostor ? ++slot : slot);
  const wide = new Float32Array(16),
    bins = new Uint32Array(BINS);
  let complete = true;
  return {
    meshes,
    get complete() {
      return complete;
    },
    update(camera) {
      complete = true;
      for (const mesh of meshes) mesh.count = 0;
      mass.updateWorldMatrix();
      if (meshes.length === 0 || !(mass.worldBoundingSphere[3]! >= 0)) return;
      if (!source.begin(camera.matrixWorld, 1, true)) return;
      wide.set(camera.viewProjectionMatrix);
      for (let i = 0; i < 16; i += 4) {
        wide[i]! /= WIDER;
        wide[i + 1]! /= WIDER;
      }
      const { ranges, starts } = source.collect(0, wide),
        [ex, ey, ez] = mass.worldToLocal([0, 0, 0], camera.matrixWorld.subarray(12, 15)) as [number, number, number],
        all = rowViews(source.rows),
        picked = rowViews(source.picked.rows);
      for (let level = 0; level < source.parts.length; level++) {
        const mesh = meshes[slots[level]!];
        if (!mesh || starts[level * 2] === starts[level * 2 + 2]) continue;
        const m = mesh.instanceMatrices,
          c = mesh.instanceColors!;
        let farthest = Infinity,
          used = 0;
        /** Visit the rows of the level that show at least as much as the level they fade into. */
        const each = (visit: (rows: RowViews, at: number, distance: number) => void): void => {
          for (let i = starts[level * 2]!; i < starts[level * 2 + 2]!; i++) {
            const o = i * MASS_RANGE_STRIDE_3D,
              rows = ranges[o + 2] === 1 ? picked : all,
              { words, shorts } = rows,
              fading = ranges[o + 1] === 1;
            for (let row = ranges[o + 3]!, end = row + ranges[o + 4]!; row < end; row++) {
              const at = row * MASS_ROW_WORDS_3D;
              if (fading) {
                const faded = shorts[at * 2 + 14]! / 32767;
                if (faded > 0 ? faded > 0.5 : faded >= -0.5) continue;
              }
              if (words[at + 3] === 0) continue;
              visit(rows, at, Math.hypot(words[at]! - ex, words[at + 1]! - ey, words[at + 2]! - ez));
            }
          }
        };
        let count = 0,
          reach = 0;
        each((_, __, distance) => {
          count++;
          if (distance > reach) reach = distance;
        });
        if (count > most) {
          // The nearest ones, to a sixty-fourth of the reach.
          complete = false;
          bins.fill(0);
          each((_, __, distance) => bins[Math.min(BINS - 1, Math.floor((distance / reach) * BINS))]!++);
          let bin = 0;
          for (let sum = bins[0]!; sum <= most && bin < BINS - 1; ) sum += bins[++bin]!;
          farthest = (Math.max(bin, 1) / BINS) * reach;
        }
        each(({ words, shorts, bytes }, at, distance) => {
          if (distance >= farthest || used === most) return;
          const q = (at + 4) * 2,
            size = words[at + 3]!,
            length = Math.hypot(shorts[q]!, shorts[q + 1]!, shorts[q + 2]!, shorts[q + 3]!) || 1,
            x = shorts[q]! / length,
            y = shorts[q + 1]! / length,
            z = shorts[q + 2]! / length,
            w = shorts[q + 3]! / length,
            o = used * 16;
          m[o] = (1 - 2 * (y * y + z * z)) * size;
          m[o + 1] = 2 * (x * y + w * z) * size;
          m[o + 2] = 2 * (x * z - w * y) * size;
          m[o + 4] = 2 * (x * y - w * z) * size;
          m[o + 5] = (1 - 2 * (x * x + z * z)) * size;
          m[o + 6] = 2 * (y * z + w * x) * size;
          m[o + 8] = 2 * (x * z + w * y) * size;
          m[o + 9] = 2 * (y * z - w * x) * size;
          m[o + 10] = (1 - 2 * (x * x + y * y)) * size;
          m[o + 12] = words[at]!;
          m[o + 13] = words[at + 1]!;
          m[o + 14] = words[at + 2]!;
          m[o + 15] = 1;
          for (let i = 0; i < 3; i++) c[used * 3 + i] = (bytes[(at + 6) * 4 + i]! / 255) ** 2;
          used++;
        });
        mesh.count = used;
        mesh.instanceVersion++;
      }
    }
  };
}
