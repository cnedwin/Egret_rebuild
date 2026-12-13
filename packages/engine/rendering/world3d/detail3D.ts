// SPDX-License-Identifier: Apache-2.0
// The app owns the policy. Standalone renderers and lists keep their original defaults.
import type { Material3D } from './Material3D.js';
import type { Texture3D } from './Texture3D.js';

export type DetailTier3D = 'low' | 'medium' | 'high';

const tiers = new WeakMap<object, DetailTier3D>();

export function setDetailTier3D(owner: object, tier: DetailTier3D): void {
  if (tier === 'high') tiers.delete(owner);
  else tiers.set(owner, tier);
}

export function detailTier3D(owner: object): DetailTier3D {
  return tiers.get(owner) ?? 'high';
}

// Keep overlays, cutouts, transparent surfaces and custom shader inputs at their authored precision.
export function detailMaterial3D(material: Material3D): boolean {
  return (
    material.toneMapped &&
    !material.screenSpace &&
    !material.billboard &&
    material.shading !== 'unlit' &&
    material.alphaMode === 'opaque' &&
    material.transmission === 0 &&
    !material.shader
  );
}

export function detailTexture3D(texture: Texture3D): boolean {
  return (
    texture.mipmaps && texture.minFilter === 'linear' && texture.magFilter === 'linear' && texture.anisotropy === 1
  );
}

export function detailMip3D(owner: object, width: number, height: number, maxMip: number): number {
  const tier = detailTier3D(owner);
  if (tier === 'high' || !(maxMip >= 1 && width >= 512 && height >= 512)) return 0;
  return tier === 'low' && maxMip >= 2 && width >= 1024 && height >= 1024 ? 2 : 1;
}
