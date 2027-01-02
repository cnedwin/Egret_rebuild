// SPDX-License-Identifier: Apache-2.0
// Predict material passes without building a RenderList3D. Building one updates transforms, selects LODs,
// runs user callbacks and stamps meshes as drawn. Here even a dirty transform stays dirty.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { worldRenderSphere3D } from '../../rendering/world3d/AnimationTexture3D.js';
import { detailTier3D } from '../../rendering/world3d/detail3D.js';
import { frustumIntersectsSphere } from '../../rendering/world3d/math3D.js';
import { Lod3D, chooseLod3D } from '../../rendering/world3d/helpers3D.js';
import type { Light3D } from '../../rendering/world3d/Light3D.js';
import type { MassInstances3D } from '../../rendering/world3d/MassInstances3D.js';
import { isMass3D, massSource3D } from '../../rendering/world3d/massSource3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import type { Object3D, Scene3D } from '../../rendering/world3d/Object3D.js';
import type { RenderItem3D } from '../../rendering/world3d/RenderList3D.js';
import { drawsAfterPost3D } from './frame3D.js';

// 'hdr-msaa' is a post-processed scene drawn multisampled, then resolved into the chain's half-float target.
// 'canvas-single' draws over what the chain wrote to the canvas, single-sampled like that output.
export type PassKind = 'canvas' | 'canvas-single' | 'target' | 'hdr' | 'hdr-msaa' | 'depth' | 'scene-depth';

export interface PreparedDraw3D {
  item: RenderItem3D;
  kind: PassKind;
  mirrored: boolean;
  batch: boolean;
  shadows: boolean;
  soft: boolean;
  grab: boolean;
}

export function writesSceneDepth3D(item: RenderItem3D): boolean {
  return (
    item.geometry.topology === 'triangles' &&
    item.material.depthWrite &&
    !item.material.billboard &&
    !item.material.screenSpace
  );
}

function transparent(material: Material3D): boolean {
  return material.isTransparent || material.transmission > 0;
}

/** A conservative superset before frustum, light and distance culling. Empty steps let the caller yield on large trees. */
export function* preparationDraws3D(
  scene: Scene3D,
  camera: Camera3D,
  color: PassKind,
  after: PassKind | undefined,
  shadowsEnabled: boolean,
  threshold: number
): Generator<PreparedDraw3D | undefined> {
  const draws: { item: RenderItem3D; mirrored: boolean; shadow: boolean; group: string }[] = [];
  const sizes = new Map<string, number>();
  let light = false,
    caster = false,
    soft = false;
  const override = scene.overrideMaterial?.isDisposed ? undefined : scene.overrideMaterial;
  function add(
    mesh: Mesh3D,
    material: Material3D,
    mirrored: boolean,
    shadow: boolean,
    start: number,
    count: number
  ): void {
    if (!material.visible || material.isDisposed || count <= 0) return;
    const geometry = mesh.geometry;
    const item = { mesh, geometry, material, start, count, depth: 0 };
    if (!shadow && transparent(material) && material.softness > 0) soft = true;
    // Count possible matrix-only batches, including their ordinary draws in case culling breaks the batch.
    // Do not consult mesh.canInstance: its winding refers to the last world matrix update.
    const possible =
      threshold > 1 &&
      !mesh.isInstanced &&
      !mirrored &&
      !mesh.skeleton &&
      !geometry.morphTargets.length &&
      !material.billboard &&
      !material.screenSpace &&
      !material.wireframe &&
      !material.extension?.program.drawData.length &&
      (shadow ? !Array.isArray(mesh.material) : !transparent(material));
    const group = possible ? [geometry.id, material.id, shadow, shadow ? false : mesh.receiveShadow].join('/') : '';
    if (group) sizes.set(group, (sizes.get(group) ?? 0) + 1);
    draws.push({ item, mirrored, shadow, group });
  }

  /** Every level of a mass of instances, for those that fade and those that do not. */
  function* addMass(mesh: MassInstances3D, mirrored: boolean): Generator<undefined> {
    const casts = shadowsEnabled && mesh.castShadow,
      { parts, view } = massSource3D(mesh);
    caster ||= casts;
    for (const { geometry, material: own, impostor, pictured } of parts) {
      if (geometry.isDisposed || !geometry.drawCount) continue;
      const groups = Array.isArray(own) && geometry.groups.length ? geometry.groups : [undefined];
      for (const group of groups) {
        const material = Array.isArray(own) ? (own[group?.materialIndex ?? 0] ?? own[0]!) : own;
        if (!material.visible || material.isDisposed) continue;
        for (let massPart = 0; massPart < 2; massPart++) {
          const item = {
            mesh,
            geometry,
            start: group?.start ?? 0,
            count: group?.count ?? geometry.drawCount,
            depth: 0,
            mass: view(0),
            massPart
          };
          if (pictured && mesh.layers & camera.layerMask && !(impostor && override))
            draws.push({ item: { ...item, material: override ?? material }, mirrored, shadow: false, group: '' });
          if (casts && !impostor && geometry.topology === 'triangles' && !material.billboard)
            draws.push({ item: { ...item, material }, mirrored, shadow: true, group: '' });
        }
        yield undefined;
      }
    }
  }

  function* visit(node: Object3D, parentTurn: number, level = false): Generator<undefined> {
    yield undefined;
    if (!node.visible && !level) return;
    const s = node.scale;
    // A zero scale anywhere in the hierarchy leaves a plane. Its front face stays unchanged even under a mirror.
    const turn = parentTurn * Math.sign(s[0]! * s[1]! * s[2]!);
    const mirrored = turn < 0;
    if (node.kind === 'light') {
      const source = node as Light3D;
      if (source.castShadow && source.intensity > 0 && ['directional', 'spot', 'point'].includes(source.lightType))
        light = true;
    } else if (isMass3D(node)) yield* addMass(node, mirrored);
    else if (node.kind === 'mesh') {
      const mesh = node as Mesh3D,
        geometry = mesh.geometry;
      if (!geometry.isDisposed && geometry.drawCount && geometry.getAttribute('position')) {
        const casts = shadowsEnabled && mesh.castShadow;
        caster ||= casts;
        const range = (index: number, start: number, count: number): void => {
          const own = mesh.materialAt(index);
          if (!own.visible) return;
          if (mesh.layers & camera.layerMask) add(mesh, override ?? own, mirrored, false, start, count);
          if (casts && geometry.topology === 'triangles' && !own.billboard)
            add(mesh, own, mirrored, true, start, count);
        };
        if (Array.isArray(mesh.material) && geometry.groups.length) {
          for (const group of geometry.groups) {
            range(group.materialIndex, group.start, group.count);
            yield undefined;
          }
        } else range(0, 0, geometry.drawCount);
      }
    }
    for (const child of node.children)
      yield* visit(child, turn, node instanceof Lod3D && node.levels.some(entry => entry.object === child));
  }
  let parentTurn = 1;
  for (let parent = scene.parent; parent; parent = parent.parent) {
    const s = parent.scale;
    parentTurn *= Math.sign(s[0]! * s[1]! * s[2]!);
  }
  yield* visit(scene, parentTurn);
  const shadows = light && caster;
  for (const { item, mirrored, shadow, group } of draws) {
    if (shadow && !shadows) {
      yield undefined;
      continue;
    }
    const material = item.material;
    const later = after !== undefined && drawsAfterPost3D(material);
    const kind = shadow ? 'depth' : later ? after : color;
    const grab = !shadow && !later && material.transmission > 0 && material.shading === 'standard';
    const mayLoseShadows = !shadow && shadows && item.mesh.receiveShadow;
    const opaqueWithDepth = !shadow && soft && !transparent(material);
    const variants = group && (sizes.get(group) ?? 0) >= threshold ? 2 : 1;
    for (let index = 0; index < variants; index++) {
      const draw = { item, mirrored, kind, shadows, soft, grab, batch: index === 1 };
      yield draw;
      // Culling can independently remove the last caster and the last transparent soft surface.
      if (mayLoseShadows) yield { ...draw, shadows: false };
      if (opaqueWithDepth) {
        if (material.softness > 0) {
          yield { ...draw, soft: false };
          if (mayLoseShadows) yield { ...draw, soft: false, shadows: false };
        }
        if (writesSceneDepth3D(item)) yield { ...draw, kind: 'scene-depth' };
      }
    }
  }
}

/** Filter a preparation draw without choosing LODs or invoking user callbacks. Updates world matrices. */
export function inPreparationView3D(
  owner: object,
  mesh: Mesh3D,
  camera: Camera3D,
  shadow: boolean,
  levels: Map<Lod3D, Set<number>>
): boolean {
  mesh.updateWorldMatrix();
  const eye = camera.matrixWorld;
  for (let node: Object3D = mesh; node.parent; node = node.parent) {
    const parent = node.parent;
    if (!(parent instanceof Lod3D)) continue;
    const level = parent.levels.findIndex(entry => entry.object === node);
    if (level < 0) continue;
    // A custom selector is a draw hook. Do not invoke it to guess which level it will choose.
    if (parent.select !== Lod3D.prototype.select || parent.levelFor !== Lod3D.prototype.levelFor) continue;
    let chosen = levels.get(parent);
    if (chosen === undefined) {
      // Do not traverse a complete subtree or call a custom screen-size hook within a slice.
      // With no constant radius, consider each visible candidate as the traversal reaches it.
      const first = parent.levels[0]!;
      if (
        first.screenSize !== undefined &&
        (parent.radius === undefined || parent.screenSizeFor !== Lod3D.prototype.screenSizeFor)
      )
        continue;
      // Cover both RenderList3D's tier and its full-detail subject/near-view fallback without
      // changing the camera's protection history. Secondary choices never write visibility.
      const tier = detailTier3D(owner);
      const scale = tier === 'low' ? 1.6 : tier === 'medium' ? 1.25 : 1;
      const full = parent.levelFor(eye[12]!, eye[13]!, eye[14]!, camera);
      chosen = new Set([full]);
      if (scale > 1) chosen.add(chooseLod3D(parent, eye[12]!, eye[13]!, eye[14]!, camera, scale, false));
      // Hysteresis may retain the current level or an intermediate one across close thresholds.
      const band = parent.hysteresis ?? (first.screenSize === undefined ? 0 : 0.1);
      const current = parent.currentLevel;
      if (camera.choosesLevels && band > 0 && current >= 0 && current < parent.levels.length) {
        const last = Math.max(current, ...chosen);
        for (let i = Math.min(current, ...chosen); i <= last; i++) chosen.add(i);
      }
      levels.set(parent, chosen);
    }
    if (!chosen.has(level)) return false;
  }
  // A pose or a draw hook can replace these bounds on the first actual draw.
  if (mesh.skeleton || mesh.beforeRender) return true;
  const bounds = worldRenderSphere3D(mesh);
  if (!bounds || bounds[3]! < 0) return true;
  if (
    mesh.cullDistance < Infinity &&
    Math.hypot(bounds[0]! - eye[12]!, bounds[1]! - eye[13]!, bounds[2]! - eye[14]!) - bounds[3]! > mesh.cullDistance
  )
    return false;
  return shadow || !mesh.frustumCulled || frustumIntersectsSphere(camera.frustum, bounds);
}
