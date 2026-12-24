// SPDX-License-Identifier: Apache-2.0
// EGR6 interleaves EGR5 draws with a small, bounded set of isolated groups.
import {SHADER_EFFECT, SHADER_FILTER_BYTES, writeShaderFilters} from './project-shaders.mjs';

export const EFFECT_MAGIC = 0x36524745;
export const EFFECT_ENTER = 128, EFFECT_EXIT = 129;
export const MAX_EFFECT_GROUPS = 8, MAX_EFFECT_DEPTH = 4;

function within(value, low, high) {
  return Number.isFinite(value) && low <= value && value <= high;
}

// Match the shared browser compositor: the whole mask page is fetched by
// nearest texel in effect-local bounds, after color/filter processing.
function prepareMask(effect, slots, alphaMask) {
  if (effect.maskPageIndex === undefined && effect.maskRect === undefined) return undefined;
  if (alphaMask!==true) throw new Error('Project alpha mask requires an independently capable native host');
  const index=effect.maskPageIndex, rect=effect.maskRect, m=effect.matrix;
  if (!Number.isInteger(index) || index<0 || !Number.isInteger(slots[index]) || slots[index]<1 ||
      !rect || !m) throw new Error('Invalid project mask page or bounds');
  const determinant=m.a*m.d-m.b*m.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant)<1e-12) throw new RangeError('Invalid project mask transform');
  const a=m.d/determinant,b=-m.b/determinant,c=-m.c/determinant,d=m.a/determinant;
  const inverse=[a,b,c,d,-a*m.tx-c*m.ty,-b*m.tx-d*m.ty].map(Math.fround);
  const bounds=[rect.x,rect.y,rect.width,rect.height].map(Math.fround);
  if (![...inverse,...bounds].every(Number.isFinite) || bounds[2]<=0 || bounds[3]<=0 ||
      inverse[0]*inverse[3]-inverse[1]*inverse[2]===0)
    throw new RangeError('Invalid project mask transform or bounds');
  return {page:slots[index],inverse,bounds};
}

/** Check the complete group before allocating the frame or reading mesh payloads. */
export function prepareProjectEffect(effect, compositionClip, slots, alphaMask, clipId = 0, filters = []) {
  if (!effect) throw new Error('Unsupported project effect');
  const mask=prepareMask(effect,slots,alphaMask);
  const matrix = effect.colorMatrix, blur = effect.blurRadius, glow = effect.glow;
  if (!Number.isInteger(blur) || !within(blur, 0, 8)) throw new RangeError('Invalid project blur radius');
  if (matrix !== undefined && (!Array.isArray(matrix) || matrix.length !== 20 ||
      !Array.from(matrix).every(v => within(v, -65536, 65536))))
    throw new RangeError('Invalid project color matrix');
  if (glow !== undefined && (!glow || typeof glow !== 'object' || !['glow', 'outline'].includes(glow.kind) || !Number.isInteger(glow.color) ||
      !within(glow.color, 0, 0xffffff) || !within(glow.alpha, 0, 1) || !within(glow.strength, 0, 255) ||
      !within(glow.spread, 0, 16) || !within(glow.offsetX, -256, 256) || !within(glow.offsetY, -256, 256) ||
      typeof glow.inner !== 'boolean' || typeof glow.knockout !== 'boolean'))
    throw new RangeError('Invalid project glow');
  // A deliberately empty group still isolates its children's blending. Represent it with radius zero.
  const flags = (matrix ? 1 : 0) | (blur || (!matrix && !glow && !mask && !filters.length) ? 2 : 0) | (glow ? 4 : 0) | (mask ? 8 : 0) | (clipId ? 16 : 0) | (filters.length ? SHADER_EFFECT : 0);
  return {flags, matrix, blur, glow, mask, compositionClip, clipId, filters, extra: filters.length ? 4 + SHADER_FILTER_BYTES * filters.length : 0,
    length: 24 + (matrix ? 80 : 0) + (flags & 2 ? 4 : 0) + (glow ? 28 : 0) + (mask ? 44 : 0) + (clipId ? 4 : 0)};
}

export function writeEffectEnter(view, at, group) {
  const {flags, matrix, blur, glow, mask, compositionClip, clipId, filters} = group;
  view.setUint32(at, EFFECT_ENTER, true);
  view.setUint32(at + 4, flags, true);
  let p = at + 8;
  for (const edge of compositionClip) { view.setFloat32(p, edge, true); p += 4; }
  if (matrix) for (const factor of matrix) { view.setFloat32(p, factor, true); p += 4; }
  if (flags & 2) { view.setFloat32(p, blur, true); p += 4; }
  if (glow) {
    view.setFloat32(p, glow.spread, true);
    view.setFloat32(p + 4, glow.strength, true);
    view.setUint32(p + 8, glow.color, true);
    view.setFloat32(p + 12, glow.alpha, true);
    view.setFloat32(p + 16, glow.offsetX, true);
    view.setFloat32(p + 20, glow.offsetY, true);
    view.setUint32(p + 24, (glow.inner ? 1 : 0) | (glow.knockout ? 2 : 0) | (glow.kind === 'outline' ? 4 : 0), true);
    p += 28;
  }
  if (mask) {
    view.setUint32(p,mask.page,true);p+=4;
    for (const value of [...mask.inverse,...mask.bounds]) {view.setFloat32(p,value,true);p+=4;}
  }
  if (clipId) {view.setUint32(p,clipId,true);p+=4;}
  if (filters.length) writeShaderFilters(view,p,filters);
}
