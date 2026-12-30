// SPDX-License-Identifier: Apache-2.0
// A strict consumer of the abilities for large 3D scenes: what their guides show compiles as written.
import {
  createCharacterHead3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createSkinMaterial3D,
  type Camera3D,
  type Object3D,
  type Scene3D
} from '@egret/engine/world3d';
import type { Renderer3D } from '@egret/engine/webgl2/world3d';

declare const bone: Object3D;
const face = createSkinMaterial3D({ curvature: 200 }),
  hair = createHairMaterial3D();
face.set('curvature', 180);
// @ts-expect-error a skin has no flattened strands
face.set('flatten', 1);
createCharacterHead3D(bone, { materials: [createSkinMaterial3D()] });
const head = createCharacterHead3D(bone, { materials: [face, hair, createEyeMaterial3D()] });
head.update();
for (const material of head.materials) material.stylization = 0.6;

// The renderer of `createWorld3DApp` may be either.
declare const renderer: Renderer3D, scene: Scene3D, camera: Camera3D;
const ready: boolean = await renderer.preparePipelines(scene, camera);
await renderer.preparePipelines(scene, camera, undefined, { ...renderer.postProcess, renderScale: 0.75 });
void ready;
