// SPDX-License-Identifier: Apache-2.0
import { frustumFromMatrix, frustumIntersectsSphere, mat4Invert, mat4LookAt, mat4Multiply, mat4Orthographic } from '@egret/engine/world3d';

import {planAdvancedWorldShadows,shadowFogPolicies} from './world3d-advanced-shadows.mjs';

const HEADER = 128, POINT = 28;
function refuse(reason) { throw new RangeError('Android World3D profile: ' + reason); }
function store(view, offset, values, nonnegative = false) {
  for (const value of values) {
    const n = Math.fround(value);
    if (!Number.isFinite(n) || (nonnegative && n < 0)) refuse('invalid lighting parameters');
    view.setFloat32(offset, n, true);
    offset += 4;
  }
}
function direction(light) {
  const m = light.matrixWorld, length = Math.hypot(m[8], m[9], m[10]);
  if (!(length > 0)) refuse('invalid directional light');
  return [m[8] / length, m[9] / length, m[10] / length];
}
function shadowMatrix(light) {
  const {extent, near, far} = light.shadow;
  if (!(extent > 0 && near > 0 && far > near) || light.shadow.cascades !== 1) refuse('unsupported shadow projection');
  const eye = light.matrixWorld.subarray(12, 15), axis = direction(light);
  const target = [eye[0] - axis[0], eye[1] - axis[1], eye[2] - axis[2]];
  const basis = mat4LookAt(new Float32Array(16), eye, target, Math.abs(axis[1]) > .99 ? [0, 0, 1] : [0, 1, 0]);
  const view = new Float32Array(16);
  if (!mat4Invert(view, basis)) refuse('invalid shadow light basis');
  const projection = mat4Orthographic(new Float32Array(16), -extent, extent, -extent, extent, near, far);
  return mat4Multiply(new Float32Array(16), projection, view);
}

/** Record exact camera-selected point lists, not an application-side light budget. */
export function validateTiledPoints(list,shadowPoint,allowTiledShadowPoint=false,shadowsDisabled=false) {
  const rangeFits=light=>Number.isFinite(light.range) && light.range>=0 && Number.isFinite(Math.fround(light.range)) && (light.range===0 || Math.fround(light.range)>0);
  if([...list.pointLights,...list.tiledPointLights].some(light=>!rangeFits(light)))refuse('point range cannot be represented in the native light row');
  if(list.stats.lightsDropped || list.pointLights.length>8 || list.tiledPointLights.length>256 ||
      (list.tiledPointLights.length && list.pointLights.length!==8) ||
      (!shadowsDisabled&&(list.pointLights.some(light=>light.castShadow&&light!==shadowPoint) ||
      list.tiledPointLights.some(light=>light.castShadow&&(!allowTiledShadowPoint||light!==shadowPoint)))) ||
      list.tiledPointLights.some(light=>!(light.range>0))) refuse('unsupported tiled lights or point shadows');
}

/** TIL1 preserves overflow points for the main and, when active, independent mirror camera. */
export function encodeTiledLightLane(main,mirror,shadowPoint,mirrorShadows=false,shadowsDisabled=false) {
  validateTiledPoints(main,shadowPoint,false,shadowsDisabled);if(mirror)validateTiledPoints(mirror,shadowPoint,!mirrorShadows,shadowsDisabled);
  const samePoints=(a,b)=>a.length===b.length && a.every((p,i)=>p===b[i]);
  if(!main.tiledPointLights.length && (!mirror || (!mirror.tiledPointLights.length && samePoints(main.pointLights,mirror.pointLights))))return undefined;
  const lists=[main.tiledPointLights,mirror?.pointLights??[],mirror?.tiledPointLights??[]];
  const bytes=new Uint8Array(20+28*lists.reduce((n,list)=>n+list.length,0)),v=new DataView(bytes.buffer);
  [0x314c4954,lists[0].length,Number(Boolean(mirror)),lists[1].length,lists[2].length].forEach((n,i)=>v.setUint32(4*i,n,true));
  let at=20;
  for(const list of lists)for(const light of list){
    store(v,at,light.matrixWorld.subarray(12,15));store(v,at+12,[light.range,...light.color.map(c=>c*light.intensity)],true);at+=28;
  }
  return bytes;
}

/** Keep the ordinary envelope unchanged. LIT1 follows its draw table and describes the same game tick. */
export function planWorldLighting(scene, list, shadows, allowTransparent = false, allowTiled = false, allowAdvancedShadows = false, camera, allowLinearFog = false, tier = 'high') {
  const fog = scene.fog, points = list.pointLights;
  const sun = list.directionalLights[0], fill = list.directionalLights[1];
  if (fog && fog.kind !== 'exponential' && !(allowLinearFog && fog.kind==='linear')) refuse('linear fog requires its explicit capability; otherwise expected exponential fog');
  if (list.directionalLights.length > 2 || list.spotLights.length || (!allowTiled && list.tiledPointLights.length) ||
      list.stats.lightsDropped || points.length > 8) refuse('unsupported lights');
  const activeItems = allowTransparent && list.transparent.length ? [...list.opaque,...list.transparent] : list.opaque;
  const advancedShadow=allowAdvancedShadows?planAdvancedWorldShadows({list,camera,shadows,items:activeItems,tier}):undefined;
  if(allowTiled)validateTiledPoints(list,advancedShadow?.pointLight,false,allowAdvancedShadows&&!shadows);
  if (shadows && (!Number.isInteger(shadows.mapSize) || shadows.mapSize < 64 || shadows.mapSize > 2048 ||
      (shadows.mapSize & (shadows.mapSize - 1)) !== 0)) refuse('invalid shadow map size');
  if (shadows && !advancedShadow && (fill?.castShadow || points.some(light => light.castShadow))) refuse('only one directional shadow map');
  const size = !advancedShadow && shadows && sun?.castShadow && list.shadowCasters.length ? shadows.mapSize : 0;
  if (!fog && !points.length && !size && !fill && !advancedShadow?.bytes) return { items: activeItems, advancedShadow };

  let items = advancedShadow?.items??activeItems, active = activeItems.length, casters;
  const matrix = size ? shadowMatrix(sun) : undefined;
  if (matrix) {
    const planes = frustumFromMatrix(new Float32Array(24), matrix);
    casters = new Set();
    const visible = new Set(items.map(item => item.mesh));
    for (const mesh of list.shadowCasters) {
      const sphere = mesh.worldBoundingSphere;
      if (mesh.frustumCulled && sphere[3] >= 0 && !frustumIntersectsSphere(planes, sphere)) continue;
      // The main pass already filtered invisible material slots on its own draws.
      if (visible.has(mesh)) {
        casters.add(mesh);
        continue;
      }
      if (Array.isArray(mesh.material) && mesh.geometry.groups.length) {
        for (const group of mesh.geometry.groups) {
          const slot = mesh.materialAt(group.materialIndex);
          if (group.count > 0 && slot.visible && !slot.isDisposed && !slot.billboard) refuse('grouped offscreen shadow caster');
        }
        continue;
      }
      const material = mesh.materialAt(0);
      if (!material.visible || material.isDisposed || material.billboard) continue;
      casters.add(mesh);
      if (items === list.opaque) items = items.slice();
      items.push({mesh, geometry: mesh.geometry, material, start: 0, count: mesh.geometry.drawCount});
    }
  }
  if (items.length > 4096) refuse('too many scene and shadow draws');
  const flagStart = HEADER + POINT * points.length;
  const bytes = new Uint8Array(flagStart + Math.ceil(items.length / 4) * 4), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x3154494c, true); // LIT1
  view.setUint32(4, points.length, true);
  view.setUint32(8, size, true);
  if (fog) {
    const rgb = fog.color;
    if (rgb?.length !== 3 || !Number.isFinite(rgb[0]) || !Number.isFinite(rgb[1]) || !Number.isFinite(rgb[2])) {
      refuse('expected three finite fog color components');
    }
    store(view, 12, [fog.kind==='linear'?0:fog.density, rgb[0], rgb[1], rgb[2]], true);
  }
  if (matrix) {
    store(view, 28, [sun.shadow.bias]);
    store(view, 32, [sun.shadow.normalBias, sun.shadow.radius], true);
    store(view, 40, matrix);
  }
  if (fill) {
    store(view, 104, direction(fill));
    store(view, 116, fill.color.map(value => value * fill.intensity), true);
  }
  points.forEach((light, i) => {
    const offset = HEADER + POINT * i;
    store(view, offset, light.matrixWorld.subarray(12, 15));
    store(view, offset + 12, [light.range, ...light.color.map(value => value * light.intensity)], true);
  });
  if(advancedShadow)bytes.set(shadowFogPolicies(scene,items),flagStart);
  else items.forEach(({mesh, material}, i) => {
    bytes[flagStart + i] = (casters?.has(mesh) && !material.billboard ? 1 : 0) | (size && mesh.receiveShadow ? 2 : 0) |
      (fog && material.fog ? 4 : 0) | (i >= active ? 8 : 0);
  });
  return {items, bytes, advancedShadow};
}
