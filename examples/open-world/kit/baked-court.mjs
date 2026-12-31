// SPDX-License-Identifier: Apache-2.0
// Bind the offline maps to the original scene. This sample owns all of its meshes and materials.
import { createBakeScene3D } from './stone-court.mjs';

export function viewBakedCourt3D(W, manifest, bytes) {
  const { root, receivers, options, mirror } = createBakeScene3D(W);
  const { size, padding, maps } = manifest;
  if (
    manifest.format !== 'egret-light-v1' ||
    size !== options.size ||
    padding !== options.padding ||
    maps.length !== receivers.length
  )
    throw Error('unexpected court export');
  const camera = W.createPerspectiveCamera3D({ fov: 42, aspect: 1.6, near: 0.1, far: 50 });
  camera.setPosition(...mirror.camera).lookAt(...mirror.center);
  root.addChild(camera);
  const sun = W.createDirectionalLight3D({ color: 0xffefdb, intensity: 1.2, castShadow: true });
  sun.setPosition(9.2, 16, 7.6).lookAt(0, 0, 0);
  Object.assign(sun.shadow, { cascades: 1, radius: 1.5, normalBias: 0.015, far: 50 });
  root.addChild(sun);
  const ambient = W.createAmbientLight3D({ color: 0xd6e8ff, intensity: 0.56 });
  root.addChild(ambient);
  root.updateWorldMatrix();
  root.updateWorldMatrices();
  function texture(record, width, height, channel) {
    const data = bytes(record.file);
    if (!(data instanceof Uint8Array) || data.length !== width * height * (channel ? 8 : 4))
      throw Error('wrong size: ' + record.file);
    let source = data;
    if (channel) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      source = new Uint16Array(width * height * 4);
      for (let i = 0; i < source.length; i++) source[i] = view.getUint16(2 * i, true);
    }
    return new W.Texture3D(
      { width, height, data: source },
      { channel, flipY: false, colorSpace: 'linear', mipmaps: false, wrapS: 'clamp', wrapT: 'clamp' }
    );
  }
  const lights = receivers.map(({ id, mesh }) => {
    const record = maps.find(m => m.id === id);
    if (!record) throw Error('missing light map: ' + id);
    const previous = mesh.geometry;
    mesh.geometry = W.createLightMapGeometry3D(previous, { size, padding, matrixWorld: mesh.matrixWorld });
    previous.dispose();
    mesh.castShadow = mesh.receiveShadow = true;
    return { material: mesh.material, lightMap: texture(record, size, size, 1) };
  });
  const { columns, rows, cpu, native } = manifest.mirror;
  if (columns !== mirror.columns || rows !== mirror.rows) throw Error('wrong mirror size');
  const reflections = [cpu, native].map(map => {
    if (!map) return;
    const material = W.createUnlitMaterial3D({ map: texture(map, columns, rows, 0) });
    const panel = new W.Mesh3D(W.createPlaneGeometry3D({ width: mirror.width, height: mirror.height }), material);
    panel.setPosition(...mirror.center);
    return root.addChild(panel);
  });
  let current;
  // Keep the same camera and key light. Replace the uniform sky once, without adding it again to the maps.
  function select(baked, reflection) {
    if (reflection === 'dxr' && !reflections[1]) throw Error('no hardware result');
    if (current !== baked) {
      current = baked;
      ambient.visible = !baked;
      for (const { material, lightMap } of lights) {
        material.lightMap = baked ? lightMap : undefined;
        material.touch();
      }
    }
    if (reflections[0]) reflections[0].visible = reflection === 'cpu';
    if (reflections[1]) reflections[1].visible = reflection === 'dxr';
  }
  select(true, native ? 'dxr' : 'cpu');
  return { root, camera, select };
}
