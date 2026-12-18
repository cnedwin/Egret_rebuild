// SPDX-License-Identifier: Apache-2.0
import { InstancedMesh3D, planShadowAtlas3D } from '@egret/engine/world3d';
import { activeInstanceCount } from './world3d-instances.mjs';

export const SHD2_MAGIC = 0x32444853;
export const SHD2_NONE = 0xffffffff;
const HEADER = 80, TILE = 80, MAX_DRAWS = 4096;
const CASCADE = 1, POINT = 2;

function refuse(reason) {
  throw new RangeError('Native advanced shadows: ' + reason);
}
const finite = value => typeof value === 'number' && Number.isFinite(Math.fround(value));
const atlasEdge = size => Number.isInteger(size) && size >= 128 && size <= 2048 && (size & (size - 1)) === 0;
const pointIndex = index => Number.isInteger(index) && index >= 0 && index < 8;
const vectorOf = (vector, length) => vector?.length === length && Array.from(vector).every(finite);
const sameDraw = (a, b) => a.mesh === b.mesh && a.geometry === b.geometry &&
  a.material === b.material && a.start === b.start && a.count === b.count;

function store(view, offset, values) {
  for (const value of values) {
    if (!finite(value)) refuse('nonfinite shadow parameters');
    view.setFloat32(offset, value, true);
    offset += 4;
  }
}

/** Write canonical slot-order SHD2 bytes. Coordinate conversion and the actual
 * atlas are backend responsibilities; this block never owns a GPU resource. */
export function encodeAdvancedShadowPlan({ kind, atlasSize, tiles, rows, items, mainPointIndex, mirrorPointIndex,
  cameraNear, splits, viewDepthPlane, blend }) {
  if (!atlasEdge(atlasSize) || !Array.isArray(tiles) || !Array.isArray(rows) ||
      rows.length > MAX_DRAWS || rows.length === 0 || !Array.isArray(items) || items.length !== rows.length ||
      !Array.isArray(splits) || !vectorOf(viewDepthPlane, 4))
    refuse('invalid atlas or draw descriptor');
  const count = tiles.length;
  if (kind === CASCADE) {
    if (count < 2 || count > 4 || mainPointIndex !== SHD2_NONE || mirrorPointIndex !== SHD2_NONE ||
        !finite(cameraNear) || !(Math.fround(cameraNear) > 0) ||
        splits.length !== count || !finite(blend) || !(Math.fround(blend) > 0 && Math.fround(blend) < 1) ||
        Math.abs(Math.hypot(...viewDepthPlane.slice(0, 3).map(Math.fround)) - 1) > 1e-4)
      refuse('invalid cascade selection');
    let previous = Math.fround(cameraNear);
    for (const split of splits) {
      const current = Math.fround(split);
      if (!finite(split) || !(current > previous)) refuse('invalid cascade split');
      previous = current;
    }
  } else if (kind === POINT) {
    if (count !== 4 || !pointIndex(mainPointIndex) ||
        (mirrorPointIndex !== SHD2_NONE && !pointIndex(mirrorPointIndex)) ||
        cameraNear !== 0 || splits.length !== 0 || blend !== 0 || viewDepthPlane.some(value => value !== 0))
      refuse('invalid point tetrahedral selection');
  } else refuse('unknown shadow atlas kind');

  const tileMask = (1 << count) - 1;
  let hasCaster = false;
  for (const [index, tile] of tiles.entries()) {
    if (tile.slot !== index || tile.x !== (index & 1) * (atlasSize / 2) ||
        tile.y !== (index >> 1) * (atlasSize / 2) || tile.tile !== atlasSize / 2 ||
        !vectorOf(tile.matrix, 16) || !finite(tile.bias) || !finite(tile.normalBias) || tile.normalBias < 0 ||
        !finite(tile.radiusPixels) || tile.radiusPixels < 0 || tile.radiusPixels > atlasSize / 4)
      refuse('invalid slot, projection or filter radius');
  }
  for (const [index, row] of rows.entries()) {
    if (!Number.isInteger(row.casterMask) || row.casterMask < 0 || row.casterMask > tileMask ||
        typeof row.receive !== 'boolean' || typeof row.shadowOnly !== 'boolean' ||
        (row.shadowOnly && (!row.casterMask || row.receive)) ||
        (row.casterMask && items[index].material.alphaMode === 'blend'))
      refuse('invalid shadow draw mask');
    hasCaster ||= row.casterMask !== 0;
  }
  if (!hasCaster) refuse('atlas requires actual depth casters');

  const bytes = new Uint8Array(HEADER + count * TILE + rows.length * 4), view = new DataView(bytes.buffer);
  [SHD2_MAGIC, bytes.length, atlasSize, count, kind, mainPointIndex, mirrorPointIndex, 0, rows.length]
    .forEach((word, index) => view.setUint32(index * 4, word, true));
  if (kind === CASCADE) {
    store(view, 36, [cameraNear]);
    store(view, 40, splits);
    store(view, 56, viewDepthPlane);
    store(view, 72, [blend]);
  }
  let offset = HEADER;
  for (const tile of tiles) {
    store(view, offset, tile.matrix);
    store(view, offset + 64, [tile.bias, tile.normalBias, tile.radiusPixels]);
    offset += TILE;
  }
  for (const row of rows) {
    view.setUint32(offset, row.casterMask | (row.receive ? 16 : 0) | (row.shadowOnly ? 32 : 0), true);
    offset += 4;
  }
  return bytes;
}

function receives(item) {
  return Boolean(item.mesh.receiveShadow && item.material.shading !== 'unlit');
}

/** The depth pass uses the mesh's original materials, not a color-pass scene
 * override. Only complete indexed triangles are admitted by the native draw wire. */
function casterDraws(mesh) {
  const geometry = mesh.geometry;
  if (geometry.isDisposed || geometry.topology !== 'triangles' ||
      (mesh instanceof InstancedMesh3D && activeInstanceCount(mesh) === 0)) return [];
  const grouped = Array.isArray(mesh.material) && geometry.groups.length > 0;
  const ranges = grouped
    ? geometry.groups.map(group => ({ material: mesh.materialAt(group.materialIndex), start: group.start, count: group.count }))
    : [{ material: mesh.materialAt(0), start: 0, count: geometry.drawCount }];
  const result = [];
  for (const { material, start, count } of ranges) {
    if (!material.visible || material.isDisposed || material.billboard || count <= 0) continue;
    if (start !== 0 || count !== geometry.index?.count) refuse('grouped or partial shadow geometry');
    if (material.alphaMode !== 'opaque' && material.alphaMode !== 'mask') refuse('transparent depth caster');
    result.push({ mesh, geometry, material, start, count });
  }
  return result;
}

/** Capture the browser planner's actual caster sets, including automatic
 * caster-only batches. A material-identical color batch is not a caster batch. */
export function planAdvancedWorldShadows({ list, camera, shadows, items, tier = 'high' }) {
  if (!shadows) return undefined;
  const sun = list.directionalLights[0];
  const directionals = list.directionalLights.filter(light => light.castShadow);
  const points = list.pointLights.filter(light => light.castShadow);
  const spots = list.spotLights.filter(light => light.castShadow);
  if (list.tiledPointLights.some(light => light.castShadow)) refuse('tiled light cannot cast an advanced shadow');
  const wantsCascade = Boolean(sun?.castShadow && sun.shadow.cascades !== 1);
  const advanced = wantsCascade || points.length !== 0;
  if (!advanced) {
    // The existing LIT1 path retains its ordinary primary directional shadow.
    if (directionals.some(light => light !== sun) || spots.length) refuse('only one advanced shadow light');
    return undefined;
  }
  if (directionals.length + points.length + spots.length !== 1 ||
      (wantsCascade && directionals[0] !== sun) || (!wantsCascade && points.length !== 1))
    refuse('only one advanced shadow light');
  let atlasSize = shadows.mapSize;
  const kind = wantsCascade ? CASCADE : POINT;
  const light = wantsCascade ? sun : points[0];
  const mainPointIndex = wantsCascade ? SHD2_NONE : list.pointLights.indexOf(light);
  if (!atlasEdge(atlasSize) || !Array.isArray(items) || items.length > MAX_DRAWS)
    refuse('invalid advanced shadow atlas or draw count');
  if (!wantsCascade && !pointIndex(mainPointIndex)) refuse('point shadow must be a ranked direct light');
  const shape = light.shadow;
  if (![shape.near, shape.far, shape.radius, shape.normalBias, shape.bias].every(finite) ||
      !(shape.near > 0 && shape.far > shape.near) || shape.radius < 0 ||
      shape.radius > atlasSize / 4 || shape.normalBias < 0)
    refuse('invalid shadow projection or filter radius');
  if (wantsCascade) {
    if (!Number.isInteger(shape.cascades) || shape.cascades < 2 || shape.cascades > 4 ||
        !finite(shape.cascadeDistance) || !(shape.cascadeDistance > camera?.near) ||
        !finite(shape.cascadeLambda) || shape.cascadeLambda < 0 || shape.cascadeLambda > 1 ||
        !finite(camera?.near) || !(camera.near > 0) || !finite(camera.far) || !(camera.far > camera.near) ||
        camera.customProjection !== undefined || !vectorOf(camera.viewMatrix, 16))
      refuse('unsupported cascade camera or split distance');
  } else if (!finite(light.range) || light.range < 0 || (light.range > 0 && light.range <= shape.near)) {
    refuse('invalid point shadow range');
  }

  // Validate the original descriptor before reducing work. Refit the cascades
  // at the selected texel size so the matrices, caster masks and SHD2 agree.
  if (tier !== 'high' && shape.mapSize === 0) {
    const cap = tier === 'low' && shape.radius <= 128 ? 512 : 1024;
    if (shape.radius <= cap / 4) atlasSize = Math.min(atlasSize,cap);
  }
  const plan = {
    kind, atlasSize, items: [...items], rows: items.map(() => ({ casterMask: 0, receive: false, shadowOnly: false })),
    tiles: [], mainPointIndex, mirrorPointIndex: SHD2_NONE,
    pointLight: wantsCascade ? undefined : light, cameraNear: 0, splits: [], viewDepthPlane: [0, 0, 0, 0], blend: 0,
    shadowOnly: new Set(), bytes: undefined
  };
  // Keep the admitted authored intent available even when no depth caster is
  // selected. In that case no atlas is allocated and LIT1 needs only fog/direct light.
  if (list.shadowCasters.length === 0) return plan;
  const atlas = planShadowAtlas3D(list, atlasSize, true, camera);
  if (atlas.tiles.length !== (wantsCascade ? shape.cascades : 4) ||
      (wantsCascade ? atlas.cascade?.light !== light : atlas.point?.light !== light) ||
      atlas.tiles.some(tile => tile.light !== light))
    refuse('shadow planner cannot represent the requested atlas');
  const masks = new Map();
  for (const [index, tile] of atlas.tiles.entries()) {
    for (const mesh of tile.casters) masks.set(mesh, (masks.get(mesh) ?? 0) | (1 << index));
  }
  const visible = new Map();
  for (const [index, item] of items.entries()) {
    const group = visible.get(item.mesh) ?? [];
    group.push(index);
    visible.set(item.mesh, group);
  }
  for (const [mesh, casterMask] of masks) {
    for (const item of casterDraws(mesh)) {
      const group = visible.get(mesh);
      const existing = group?.find(index => sameDraw(plan.items[index], item) && !plan.rows[index].casterMask);
      if (existing !== undefined) {
        plan.rows[existing].casterMask = casterMask;
        continue;
      }
      // The caster itself may be outside the view or be an autonomous
      // automatic depth batch. Append exactly one native draw for its geometry.
      if (group?.some(index => sameDraw(plan.items[index], item))) continue;
      if (plan.items.length >= MAX_DRAWS) refuse('too many scene and shadow draws');
      const index = plan.items.length;
      plan.items.push(item);
      plan.rows.push({ casterMask, receive: false, shadowOnly: true });
      plan.shadowOnly.add(index);
      if (group) group.push(index);
      else visible.set(mesh, [index]);
    }
  }
  if (!plan.rows.some(row => row.casterMask !== 0)) return plan;
  plan.tiles = atlas.tiles;
  for (let index = 0; index < items.length; index++) plan.rows[index].receive = receives(plan.items[index]);
  if (kind === CASCADE) {
    plan.cameraNear = camera.near;
    plan.splits = [...atlas.cascade.splits];
    plan.blend = atlas.cascade.blend;
    plan.viewDepthPlane = [2, 6, 10, 14].map(index => -camera.viewMatrix[index]);
  }
  plan.bytes = encodeAdvancedShadowPlan(plan);
  return plan;
}

/** Mirror-only rows are receivers at most, never additional atlas casters. A
 * point atlas is view independent, so its exact light may be named in both
 * direct lists. Camera-fitted cascades must not masquerade as mirror coverage. */
export function extendAdvancedWorldShadows(plan, { items, mirrorShadows = false, mirrorPoints }) {
  if (!plan) return undefined;
  if (!Array.isArray(items) || typeof mirrorShadows !== 'boolean' || items.length > MAX_DRAWS ||
      items.length < plan.items.length || plan.items.some((item, index) => !sameDraw(item, items[index])))
    refuse('mirror changed the main draw order');
  const active = Boolean(plan.bytes);
  let mirrorPointIndex = SHD2_NONE;
  if (active && mirrorShadows) {
    if (plan.kind === CASCADE) refuse('cascade atlas cannot cover the mirror shadow view');
    mirrorPointIndex = Array.isArray(mirrorPoints) && mirrorPoints.length <= 8 &&
      new Set(mirrorPoints).size === mirrorPoints.length ? mirrorPoints.indexOf(plan.pointLight) : -1;
    if (!pointIndex(mirrorPointIndex)) refuse('point shadow must remain a ranked direct mirror light');
  }
  const rows = [...plan.rows, ...items.slice(plan.items.length).map(item => ({
    casterMask: 0, receive: active && mirrorShadows && receives(item), shadowOnly: false
  }))];
  const extended = { ...plan, items: [...items], rows, mirrorPointIndex };
  extended.bytes = active ? encodeAdvancedShadowPlan(extended) : undefined;
  return extended;
}

/** SHD2 exclusively owns shadow bits. LIT1 preserves only the existing fog bit
 * for each final draw when a separate atlas is present. */
export function shadowFogPolicies(scene, items) {
  return Uint8Array.from(items, item => scene.fog && item.material.fog ? 4 : 0);
}
