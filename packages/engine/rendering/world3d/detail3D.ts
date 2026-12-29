// SPDX-License-Identifier: Apache-2.0
// The app owns the policy. Standalone renderers and lists keep their original defaults.
import type { Camera3D } from './Camera3D.js';
import type { Object3D, Scene3D } from './Object3D.js';
import type { Material3D } from './Material3D.js';
import type { Texture3D } from './Texture3D.js';

export type DetailTier3D = 'low' | 'medium' | 'high';

const tiers = new WeakMap<object, DetailTier3D>();

export function setDetailTier3D(owner: object, tier: DetailTier3D): void {
  if (tier === 'high') {
    if (tiers.delete(owner)) views.delete(owner);
  } else tiers.set(owner, tier);
}

export function detailTier3D(owner: object): DetailTier3D {
  return tiers.get(owner) ?? 'high';
}

export const reflectionObservers3D = new WeakMap<object, { observe(node: Object3D): void }>();

// Only the game session knows its registered tap targets and followed subject. A mesh's
// default pickable flag, name and free-form user data carry no gameplay meaning here.
interface Subjects3D {
  readonly taps: Set<Object3D>;
  followed: Object3D | undefined;
}
export const detailSubjects3D = new WeakMap<Scene3D, Subjects3D>();

// Keep a narrow release band per camera. A far secondary view must not clear the
// protection that the main view earned just before a small camera movement.
export function protectSize3D(near: WeakSet<object>, key: object, size: number): boolean {
  if (!(size > 0) || size >= 0.5) {
    near.add(key);
    return true;
  }
  if (size >= 0.45) return near.has(key);
  near.delete(key);
  return false;
}

// Fraction of the output height. A smaller drawing buffer must not move these thresholds.
// Use axial depth also for objects at the side of the view. Unknown bounds keep authored detail.
export function largeProjection3D(
  camera: Camera3D,
  sphere: Float32Array,
  near: WeakSet<object>,
  key: object,
  depth?: number
): boolean {
  const radius = sphere[3]!;
  if (!(radius > 0)) return true;
  const p = camera.projectionMatrix;
  if (
    camera.customProjection &&
    (p[3] !== 0 ||
      p[7] !== 0 ||
      p[1] !== 0 ||
      p[9] !== 0 ||
      (camera.projectionKind === 'orthographic' ? p[11] !== 0 || p[15] !== 1 : p[11] !== -1 || p[15] !== 0))
  )
    return true;
  const scale = Math.abs(camera.projectionMatrix[5]!);
  if (camera.projectionKind === 'orthographic') return protectSize3D(near, key, radius * scale);
  const v = camera.viewMatrix;
  const distance = depth ?? -(v[2]! * sphere[0]! + v[6]! * sphere[1]! + v[10]! * sphere[2]! + v[14]!);
  return protectSize3D(near, key, distance > radius + camera.near ? (radius * scale) / distance : Infinity);
}

// A list's stamp expires the preceding view without clearing the table or retaining old materials.
// Record the finest demand before automatic instancing can hide which members were close.
export interface DetailView3D {
  readonly materials: WeakMap<Material3D, number>;
  readonly cameras: WeakMap<Camera3D, WeakSet<object>>;
  near: WeakSet<object>;
  frame: number;
  shadowDepth: number;
}
const views = new WeakMap<object, DetailView3D>();
export function beginDetailView3D(list: object, camera: Camera3D): DetailView3D {
  let view = views.get(list);
  if (!view) {
    const near = new WeakSet<object>();
    view = { materials: new WeakMap(), cameras: new WeakMap(), near, frame: 0, shadowDepth: 0 };
    view.cameras.set(camera, near);
    views.set(list, view);
  } else {
    let near = view.cameras.get(camera);
    if (!near) view.cameras.set(camera, (near = new WeakSet()));
    view.near = near;
  }
  view.frame++;
  view.shadowDepth = 0;
  return view;
}
export function detailShadowDepth3D(list: object): number {
  return detailTier3D(list) === 'high' ? 0 : (views.get(list)?.shadowDepth ?? 0);
}
export function detailShadowTier3D(list: object): DetailTier3D {
  return detailShadowDepth3D(list) > 0 ? 'high' : detailTier3D(list);
}
function protectedMaterial(list: object, material: Material3D): boolean {
  const view = views.get(list);
  return !!view && view.materials.get(material) === view.frame;
}

// Keep overlays, cutouts, transparent surfaces and custom shader inputs at their authored precision.
export function detailMaterial3D(material: Material3D, list?: object, mirrorList?: object): boolean {
  return (
    material.toneMapped &&
    !material.screenSpace &&
    !material.billboard &&
    material.shading !== 'unlit' &&
    material.alphaMode === 'opaque' &&
    material.transmission === 0 &&
    !material.shader &&
    !material.extension &&
    !(list && protectedMaterial(list, material)) &&
    !(mirrorList && protectedMaterial(mirrorList, material))
  );
}

export function detailTexture3D(texture: Texture3D): boolean {
  return (
    !('getContext' in texture.source || 'videoWidth' in texture.source) &&
    texture.mipmaps &&
    texture.minFilter === 'linear' &&
    texture.magFilter === 'linear' &&
    texture.anisotropy === 1
  );
}

export function detailMip3D(owner: object, width: number, height: number, maxMip: number): number {
  const tier = detailTier3D(owner);
  if (tier === 'high' || !(maxMip >= 1 && width >= 512 && height >= 512)) return 0;
  return tier === 'low' && maxMip >= 2 && width >= 1024 && height >= 1024 ? 2 : 1;
}
