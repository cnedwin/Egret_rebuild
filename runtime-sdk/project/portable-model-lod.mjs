// SPDX-License-Identifier: Apache-2.0
import { Geometry3D, Lod3D, Mesh3D } from '@egret/engine/world3d';
import { LEVEL_MAGIC, levelChecksum } from './portable-model-format.mjs';

const levels = new WeakMap();

// Only split the final optional chunk after the ordinary JSON/BIN pair.
// Its contents cannot authorize a buffer, image, path or a larger container.
export function originalModelBytes(bytes) {
  if (bytes.length < 44) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = at => view.getUint32(at, true);
  const bin = 20 + word(12);
  if (bin % 4 || bin + 8 > bytes.length || word(16) !== 0x4e4f534a || word(bin + 4) !== 0x004e4942) return bytes;
  const end = bin + 8 + word(bin);
  return end % 4 === 0 && end + 8 <= bytes.length && word(end + 4) === LEVEL_MAGIC ? bytes.subarray(0, end) : bytes;
}

export function registerModelLevel(bytes, at, model) {
  if (at + 16 > bytes.length) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(at + 8, true);
  if (count < 3 || count > 49152 || count % 3 || at + 16 + Math.ceil(count / 2) * 4 !== bytes.length ||
      view.getUint32(at, true) !== bytes.length - at - 8 ||
      view.getUint32(bytes.length - 4, true) !== levelChecksum(bytes)) return;
  const mesh = model.scene.children[0];
  if (model.animations.length || model.scene.children.length !== 1 || mesh?.constructor !== Mesh3D ||
      mesh.skeleton || mesh.children.length || mesh.geometry.morphTargets.length || mesh.geometry.groups.length) return;
  const {geometry, material} = mesh;
  if (geometry.topology !== 'triangles' || !geometry.index || geometry.vertexCount > 16384 ||
      geometry.drawCount < 6144 || geometry.drawCount > 98304 || count * 2 > geometry.drawCount ||
      !geometry.getAttribute('normal') || !geometry.getAttribute('position') ||
      [...geometry.attributes.keys()].some(name => !['normal','position','uv'].includes(name))) return;
  // Copy out of the transient input. A legacy renderer never has to construct the second geometry.
  const indices = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    indices[i] = view.getUint16(at + 12 + 2 * i, true);
    if (indices[i] >= geometry.vertexCount) return;
  }
  const state = {
    indices, version: geometry.version, layout: geometry.layoutVersion,
    attributes: [geometry.index, ...geometry.attributes.values()].map(attribute => [attribute, attribute.version]),
    far: null
  };
  owners.set(mesh, { state, parent: mesh.parent.id, material: material.id, map: material.map?.id,
    materialVersion: material.version, mapVersion: material.map?.version });
  levels.set(geometry, state);
  live++;
  geometry.onDispose(() => {
    levels.delete(geometry);
    live--;
    state.indices = null;
    state.attributes.length = 0;
    state.far?.dispose();
    state.far = null;
  });
}

// Holding just the geometry must not retain its scene, mesh, material or texture.
const owners = new WeakMap();
let live = 0;

function eligible(item, level) {
  const { geometry, material, mesh } = item, owner = owners.get(mesh);
  if (owner?.state !== level || mesh.parent?.id !== owner.parent || mesh.geometry !== geometry || mesh.beforeRender ||
      mesh.skeleton || material.id !== owner.material || mesh.material !== material || material.map?.id !== owner.map ||
      material.version !== owner.materialVersion || material.map?.version !== owner.mapVersion ||
      material.metallicRoughnessMap || material.emissiveMap || material.occlusionMap ||
      material.alphaMode !== 'opaque' || material.shading !== 'standard' || material.side !== 'front' ||
      material.map?.hasTransform || material.shader || material.wireframe || material.transmission ||
      material.reflectionMap || material.normalMap || material.billboard || material.screenSpace ||
      item.start !== 0 || item.count !== geometry.drawCount || geometry.isDisposed ||
      geometry.topology !== 'triangles' || geometry.groups.length || geometry.morphTargets.length ||
      geometry.layoutVersion !== level.layout || geometry.version !== level.version)
    return false;
  for (const [attribute, version] of level.attributes) if (attribute.version !== version || attribute.dynamic) return false;
  for (let parent = mesh.parent; parent; parent = parent.parent) if (parent instanceof Lod3D) return false;
  return true;
}

function distant(mesh, camera, previous) {
  const sphere = mesh.worldBoundingSphere, p = camera.projectionMatrix, v = camera.viewMatrix;
  const depth = -(v[2] * sphere[0] + v[6] * sphere[1] + v[10] * sphere[2] + v[14]);
  const radius = sphere[3], distance = p[11] === 0 ? 1 : depth - radius;
  return distance > 0 && radius > 0 && radius * Math.abs(p[5]) <= distance * (previous ? 0.0525 : 0.0475);
}

// One encoder owns its camera history. Only the packed definition and its draw
// reference change. Preserve the scene graph, list, original validation and picks.
export function createModelLevelSelector() {
  const choices = new WeakMap();
  let serial = 0;
  const chosen = geometry => choices.get(geometry)?.far ?? geometry;
  return function select(items, camera) {
    if (!live) return;
    serial++;
    let changed = false;
    for (const item of items) {
      const geometry = item.geometry, level = levels.get(geometry);
      if (!level) continue;
      let choice = choices.get(geometry);
      if (!choice) choices.set(geometry, choice = {});
      const previous = choice.camera === camera.id && choice.far;
      choice.camera = camera.id;
      choice.far = null;
      // A second visible user forces both draws back to their one original
      // allocation, preserving the geometry count and residency limits.
      if (choice.serial === serial) continue;
      choice.serial = serial;
      if (!eligible(item, level) || !distant(item.mesh, camera, previous)) continue;
      if (!level.far) {
        const candidate = new Geometry3D();
        try {
          for (const [name, attribute] of geometry.attributes) candidate.setAttribute(name, attribute);
          candidate.setIndex(level.indices);
          level.far = candidate;
        } catch {
          candidate.dispose();
          levels.delete(geometry);
          continue;
        }
      }
      choice.far = level.far;
      changed = true;
    }
    return changed ? chosen : undefined;
  };
}
