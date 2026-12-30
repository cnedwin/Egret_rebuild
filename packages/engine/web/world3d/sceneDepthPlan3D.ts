// SPDX-License-Identifier: Apache-2.0
// How soft surfaces get the depth of the solid scene behind them. The plain way draws every opaque triangle once
// more, into a depth image, before the scene. Where the scene itself is drawn with one sample a pixel into a depth
// image that can be read, its own opaque pass has made that image already, and this file decides whether to take it.
// The picture has to come out the same, so the few draws whose own depth is not what the extra pass would have
// written are put after the point where the depth is taken, and drawn into the copy where that pass has them.
import { drawnInstances3D } from '../../rendering/world3d/AnimationTexture3D.js';
import { GpuParticles3D } from '../../rendering/world3d/GpuParticles3D.js';
import { MASS_RANGE_STRIDE_3D } from '../../rendering/world3d/massCull3D.js';
import type { ShaderExtension3D } from '../../rendering/world3d/MaterialExtension3D.js';
import type { InstancedMesh3D, Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import type { RenderItem3D, RenderList3D } from '../../rendering/world3d/RenderList3D.js';
import { drawsAfterPost3D } from './frame3D.js';
import { writesSceneDepth3D } from './pipelinePreparation3D.js';

/**
 * Opaque triangles below which the extra pass is kept. Taking the depth ends the scene's pass and opens another, which
 * stores and loads the whole picture on a tiled GPU; a few triangles are cheaper than that. WebGL2 cannot sample a
 * depth image that is attached, so it always pays for a copy as well.
 */
export const SCENE_DEPTH_REUSE_TRIANGLES_3D = { webgpu: 200000, webgl2: 2000000 } as const;

/**
 * `draw` every opaque item into a depth image first; `share` the scene's own depth, attached read-only while soft
 * surfaces read it; or `copy` it, where something drawn later writes depth.
 */
export type SceneDepthSource3D = 'draw' | 'share' | 'copy';
/** Drawn in the scene after its depth was taken. */
export const LATE_3D = 1;
/** Drawn into the copy of the depth. */
export const PATCH_3D = 2;

export class SceneDepthPlan3D {
  source: SceneDepthSource3D = 'draw';
  /** LATE_3D and PATCH_3D bits of each opaque item of the list last planned. Only `copy` has any. */
  readonly roles: number[] = [];
  /** Whether any item has each of the bits. */
  late = false;
  patched = false;
  /** Triangles of the extra pass that taking the depth saves. */
  saved = 0;
  minTriangles: number;

  constructor(backend: keyof typeof SCENE_DEPTH_REUSE_TRIANGLES_3D) {
    this.minTriangles = SCENE_DEPTH_REUSE_TRIANGLES_3D[backend];
  }

  /**
   * Decide for one view. `after` says that draws which wait for the post chain leave the scene, `split` that its pass
   * ends after the opaque surfaces anyway, and `alike` whether an item covers the same pixels in both passes.
   */
  update(list: RenderList3D, after: boolean, split: boolean, alike: (item: RenderItem3D) => boolean): void {
    const { opaque, transparent } = list,
      { roles } = this;
    this.source = 'draw';
    this.late = this.patched = false;
    this.saved = 0;
    roles.length = opaque.length;
    let line = false,
      order = 0;
    for (let i = 0; i < opaque.length; i++) {
      const item = opaque[i]!,
        { material } = item,
        writes = material.depthWrite && material.depthTest,
        extra = writes && writesSceneDepth3D(item);
      let role = 0;
      if (after && drawsAfterPost3D(material)) {
        // The scene has no trace of it, and the extra pass does.
        if (extra) role = PATCH_3D;
      } else if (material.softness > 0 || (writes && (!extra || !alike(item)))) {
        role = extra ? LATE_3D | PATCH_3D : LATE_3D;
        if (!this.late) order = item.order ?? item.mesh.renderOrder;
        this.late = true;
        // Lines often lie in the very plane of a surface, where the later of the two shows.
        line ||= item.geometry.topology !== 'triangles';
        // Without a depth of its own, what it covers depends on what was drawn before it.
        if (!writes) return;
      } else {
        // So does a surface that the application asks to have drawn over another in its own plane.
        if (this.late && (!writes || line || (item.order ?? item.mesh.renderOrder) > order)) return;
        if (extra) this.saved += (item.count / 3) * copies(item);
      }
      if (role & PATCH_3D) this.patched = true;
      roles[i] = role;
    }
    let copy = this.late || this.patched;
    // Where the pass ends anyway, its depth costs next to nothing, unless something has to be put right.
    // What is drawn late ends the pass once more, which takes about as many triangles again to pay for.
    if ((copy || !split) && this.saved < (this.late ? 2 : 1) * this.minTriangles) return;
    for (let i = 0; i < transparent.length && !copy; i++) {
      const { material } = transparent[i]!;
      // Over the finished picture the same depth image is an attachment that is written.
      copy = after && drawsAfterPost3D(material) ? material.softness > 0 : material.depthWrite && material.depthTest;
    }
    this.source = copy ? 'copy' : 'share';
  }
}

/** How many times a draw shows its triangles. */
function copies({ mesh, mass, massPart }: RenderItem3D): number {
  if (!mass) return mesh.isInstanced ? drawnInstances3D(mesh as InstancedMesh3D) : 1;
  let rows = 0;
  for (let i = mass.starts[massPart!]!; i < mass.starts[massPart! + 1]!; i++)
    rows += mass.ranges[i * MASS_RANGE_STRIDE_3D + 4]!;
  return rows;
}

/** Whether an item covers the same pixels in the scene as in the extra pass, its hooks and extensions aside. */
export function coversAlike3D({ mesh, material }: RenderItem3D): boolean {
  if (!mesh.isInstanced) return true;
  // Depth passes leave particles where they started, and do without the colors of instances, whose alpha cuts too.
  return !(mesh instanceof GpuParticles3D || (material.alphaMode === 'mask' && instanceAlpha(mesh)));
}
function instanceAlpha(mesh: Mesh3D): boolean {
  const { instanceColors, instanceColorSize } = mesh as InstancedMesh3D;
  return instanceColors !== undefined && instanceColorSize === 4;
}

/** What an extension does with `base`, whose alpha may decide which pixels a surface covers. */
interface BaseUse3D {
  /** Its `base` slot, which only the scene runs, may change that alpha. */
  readonly changes: boolean;
  /** Its `depth` slot looks at it, */
  readonly tests: boolean;
  /** or at the color, of which the extra pass has less. */
  readonly colors: boolean;
}
const baseUses = new WeakMap<ShaderExtension3D, BaseUse3D>();
function baseUse(extension: ShaderExtension3D): BaseUse3D {
  let use = baseUses.get(extension);
  if (!use) {
    const { base = '', depth = '' } = extension.wgsl;
    use = {
      changes: /\bbase\b(?!\s*\.\s*(?:rgb|xyz|[rgbxyz])\b)/.test(base),
      tests: /\bbase\b/.test(depth),
      colors: /\bbase\b(?!\s*\.\s*[aw]\b)/.test(depth)
    };
    baseUses.set(extension, use);
  }
  return use;
}
/** Whether an extension of the material and the `added` ones of the scene cut an item alike in both passes. */
export function extensionsCutAlike3D(
  { mesh, material }: RenderItem3D,
  added: readonly { readonly extension?: ShaderExtension3D }[]
): boolean {
  const program = material.extension?.program;
  let tests = false,
    changes = false;
  for (let i = -1; i < added.length; i++) {
    const extension = i < 0 ? program : added[i]!.extension;
    if (!extension) continue;
    const use = baseUse(extension);
    if (use.colors) return false;
    tests ||= use.tests;
    changes ||= use.changes;
  }
  // The extra pass leaves out the map of a surface without a cutoff, and the colors of instances.
  if (tests && ((material.map && material.alphaMode !== 'mask') || instanceAlpha(mesh))) return false;
  return !(changes && (tests || material.alphaMode === 'mask'));
}
