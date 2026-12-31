// SPDX-License-Identifier: Apache-2.0
// Disposing what a scene or subtree owns: the geometries, materials and textures its nodes use that nothing outside
// it uses as far as the engine can see, leaving shared ones to whoever else holds them.
import { AnimationTexture3D, SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import { World3DError, isSharedResource3D } from './core3D.js';
import { Geometry3D } from './Geometry3D.js';
import type { Impostor3D } from './Impostor3D.js';
import { MassInstances3D } from './MassInstances3D.js';
import { Material3D } from './Material3D.js';
import { Mesh3D } from './Mesh3D.js';
import { Object3D, Scene3D } from './Object3D.js';
import { CubeTexture3D, RenderTarget3D, Texture3D } from './Texture3D.js';
import { TextureArray3D } from './TextureArray3D.js';

/** A resource that a subtree can own. */
export type OwnedResource3D = Geometry3D | Material3D | Texture3D | CubeTexture3D | AnimationTexture3D;
/** How a subtree is disposed: what to leave alone, and whether it leaves its parent. */
export interface DisposeSubtreeOptions3D {
  /**
   * What is still in use outside the scene graph `root` belongs to: another scene or subtree, such as a template the
   * game clones from, or a geometry, material or texture it keeps for later. Everything these use is left alone.
   */
  readonly keep?: readonly (Object3D | OwnedResource3D)[];
  /** Take `root` out of its parent after disposing. True by default. */
  readonly detach?: boolean;
}
/** What disposing a subtree disposed. */
export interface DisposedResources3D {
  readonly geometries: readonly Geometry3D[];
  readonly materials: readonly Material3D[];
  readonly textures: readonly (Texture3D | CubeTexture3D)[];
  readonly animations: readonly AnimationTexture3D[];
}

// Keep the 7.6 resource union and records closed. Only calls that use layered textures need the wider input.
type LayeredOptions = Omit<DisposeSubtreeOptions3D, 'keep'> & {
  readonly keep?: readonly (Object3D | OwnedResource3D | TextureArray3D)[];
};
type DisposalReport = DisposedResources3D & {
  /** The arrays released by this call, in disposal order. */
  readonly textureArrays: readonly TextureArray3D[];
};

interface Uses {
  readonly impostors: Set<Impostor3D>;
  readonly geometries: Set<Geometry3D>;
  readonly materials: Set<Material3D>;
  readonly textures: Set<Texture3D | CubeTexture3D | TextureArray3D>;
  readonly animations: Set<AnimationTexture3D>;
}
const uses = (): Uses => ({
  impostors: new Set(),
  geometries: new Set(),
  materials: new Set(),
  textures: new Set(),
  animations: new Set()
});

function addTexture(value: unknown, into: Uses): void {
  // A render target's texture is the target's own.
  if (
    value instanceof CubeTexture3D ||
    value instanceof TextureArray3D ||
    (value instanceof Texture3D && !(value.source instanceof RenderTarget3D))
  )
    into.textures.add(value);
}
/** A material and every texture it holds, in its fields, in arrays of them and in objects such as `splat` and `shader`. */
function addMaterial(material: Material3D, into: Uses): void {
  if (into.materials.has(material)) return;
  into.materials.add(material);
  for (const value of Object.values(material)) {
    if (Array.isArray(value)) for (const item of value) addTexture(item, into);
    else if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
      for (const inner of Object.values(value as Record<string, unknown>)) {
        if (Array.isArray(inner)) for (const item of inner) addTexture(item, into);
        else addTexture(inner, into);
      }
    else addTexture(value, into);
  }
  for (const texture of Object.values(material.extension?.textures ?? {})) addTexture(texture, into);
}
/** What one node uses: a mesh's geometry and materials, a scene's background, environment and override material. */
function addNode(node: Object3D, into: Uses): void {
  if (node instanceof Mesh3D) {
    into.geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) addMaterial(material, into);
    if (node instanceof SkinnedInstancedMesh3D) into.animations.add(node.animations);
    if (node instanceof MassInstances3D)
      for (const { geometry, material, impostor } of node.levels) {
        if (impostor) into.impostors.add(impostor);
        into.geometries.add(impostor?.geometry ?? geometry!);
        const materials = impostor?.material ?? material!;
        for (const each of Array.isArray(materials) ? materials : [materials]) addMaterial(each, into);
      }
  }
  if (node instanceof Scene3D) {
    addTexture(node.background, into);
    addTexture(node.environment, into);
    if (node.overrideMaterial) addMaterial(node.overrideMaterial, into);
  }
}

/**
 * Dispose the geometries, materials and textures a scene or subtree owns, then take it out of its parent.
 *
 * The subtree owns what its nodes use (a mesh's geometry and materials, those of every level of a mass of instances
 * with its impostor, the textures those materials hold, and a scene's background, environment and override material) unless something outside it uses the same resource: a node
 * elsewhere in the scene graph `root` belongs to (everything under its topmost ancestor), or anything named in `keep`.
 * Shared resources stay as they are. The engine cannot see what is held outside every scene graph, such as a model a
 * game clones from or a material kept in a variable: name those in `keep`. Render-target textures stay with their
 * target, the quad all sprites share stays, and nodes that made resources of their own, such as terrain or water,
 * release those through their own `dispose()`. Disposing is final for each resource and repeats harmlessly.
 * This also disposes of owned texture arrays. Use `disposeSubtreeWithArrays3D` to keep or list them explicitly.
 */
export function disposeSubtree3D(root: Object3D, options: DisposeSubtreeOptions3D = {}): DisposedResources3D {
  const { geometries, materials, textures, animations } = disposeSubtreeWithArrays3D(root, options);
  return { geometries, materials, textures, animations };
}

/**
 * Dispose a subtree as `disposeSubtree3D` does, accepting texture arrays in `keep` and listing released arrays in `textureArrays`.
 * The four original lists are unchanged. Each texture is disposed once, in the order it was found.
 */
export function disposeSubtreeWithArrays3D(root: Object3D, options: LayeredOptions = {}): DisposalReport {
  if (!(root instanceof Object3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'root');
  if (typeof options !== 'object' || options === null || (options.keep !== undefined && !Array.isArray(options.keep)))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'dispose options');
  const inside = uses(),
    outside = uses();
  root.traverse(node => addNode(node, inside));
  let top = root;
  while (top.parent) top = top.parent;
  if (top !== root)
    top.traverse(node => {
      if (node === root) return false;
      addNode(node, outside);
      return true;
    });
  for (const kept of options.keep ?? []) {
    if (kept instanceof Object3D) kept.traverse(node => addNode(node, outside));
    else if (kept instanceof Geometry3D) outside.geometries.add(kept);
    else if (kept instanceof Material3D) addMaterial(kept, outside);
    else if (kept instanceof Texture3D || kept instanceof CubeTexture3D || kept instanceof TextureArray3D)
      outside.textures.add(kept);
    else if (kept instanceof AnimationTexture3D) outside.animations.add(kept);
    else throw new World3DError('WORLD3D_INPUT_INVALID', 'keep');
  }
  const owned = <T extends object>(mine: Set<T>, theirs: Set<T>): T[] =>
    [...mine].filter(resource => !theirs.has(resource) && !isSharedResource3D(resource));
  // Partition the report without changing the order in which texture disposal listeners run.
  const allTextures = owned(inside.textures, outside.textures);
  const textures: (Texture3D | CubeTexture3D)[] = [];
  const textureArrays: TextureArray3D[] = [];
  for (const texture of allTextures) {
    if (texture instanceof TextureArray3D) textureArrays.push(texture);
    else textures.push(texture);
  }
  const disposed: DisposalReport = {
    geometries: owned(inside.geometries, outside.geometries),
    materials: owned(inside.materials, outside.materials),
    textures,
    textureArrays,
    animations: owned(inside.animations, outside.animations)
  };
  for (const material of disposed.materials) material.dispose();
  for (const texture of allTextures) texture.dispose();
  for (const geometry of disposed.geometries) geometry.dispose();
  for (const animation of disposed.animations) animation.dispose();
  // A level or a single atlas can still be in use elsewhere. Finish the owner only after all its parts are gone.
  for (const impostor of inside.impostors) {
    if (
      !outside.impostors.has(impostor) &&
      impostor.geometry.isDisposed &&
      impostor.material.isDisposed &&
      impostor.color.isDisposed &&
      impostor.normalDepth.isDisposed
    )
      impostor.dispose();
  }
  if (options.detach ?? true) root.parent?.removeChild(root);
  return disposed;
}
