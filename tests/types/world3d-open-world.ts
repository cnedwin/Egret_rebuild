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
import {
  createPostProcessSettings3D, createWorld3DApp, createWebGL2Renderer3D, WebGL2Renderer3D,
  type Renderer3D, type PostProcessSettings3D, type World3DApp
} from '@egret/engine/webgl2/world3d';
import { type WebGPUStage3D, type WebGPUFramePass3D, WebGPURenderer3D, createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import type { EngineContext } from '@egret/runtime';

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
declare const canvas: HTMLCanvasElement, scene: Scene3D, camera: Camera3D;
const { renderer } = await createWorld3DApp(canvas);
createWebGL2Renderer3D({ canvas }).postProcess.passes.push(...renderer.postProcess.passes);
const directScale: number = (await createWebGPURenderer3D({ canvas })).postProcess.renderScale;
void directScale;
const ready: boolean = await renderer.preparePipelines(scene, camera);
await renderer.preparePipelines(scene, camera, undefined, { ...renderer.postProcess, renderScale: 0.75 });
void ready;
renderer.postProcess.passes.push(...createPostProcessSettings3D().passes);
const scale: number = renderer.postProcess.renderScale;
void scale;

// 7.6 applications may supply their own renderer, settings and complete timing tables.
declare const implementation: Omit<Renderer3D, 'preparePipelines'>;
const legacyRenderer: Renderer3D = implementation;
const legacyPost: PostProcessSettings3D = {
  enabled: false, bloom: true, bloomThreshold: 1, bloomKnee: 0.5, bloomIntensity: 0.6, bloomLevels: 5,
  fxaa: true, msaa: false, saturation: 1, contrast: 1, brightness: 1, vignette: 0,
  ssao: false, ssaoRadius: 0.5, ssaoIntensity: 1, ssaoBias: 0.025,
  dof: false, dofFocus: 10, dofRange: 3, dofRadius: 6, custom: undefined,
  outlineLayers: 0, outlineColor: [1, 0.6, 0.1], outlineThickness: 2
};
// A library may use a factory's ReturnType for an adapter or override its settings on a subclass.
class GLAdapter extends WebGL2Renderer3D {
  override readonly postProcess: PostProcessSettings3D = legacyPost;
}
class GPUAdapter extends WebGPURenderer3D {
  override readonly postProcess: PostProcessSettings3D = legacyPost;
}
declare const existing: World3DApp, glAdapter: GLAdapter, gpuAdapter: GPUAdapter;
const throughFactory: Awaited<ReturnType<typeof createWorld3DApp>> = existing;
const throughSettings: ReturnType<typeof createPostProcessSettings3D> = legacyPost;
const throughGL: ReturnType<typeof createWebGL2Renderer3D> = glAdapter;
const throughGPU: Awaited<ReturnType<typeof createWebGPURenderer3D>> = gpuAdapter;
type MakeApp = (...args: Parameters<typeof createWorld3DApp>) => ReturnType<typeof createWorld3DApp>;
const mock: MakeApp = async () => existing;
void [throughFactory, throughSettings, throughGL, throughGPU, mock];
const kinds: Record<WebGPUFramePass3D['kind'], number> = {
  mipmap: 0, shadow: 0, 'depth-prepass': 0, 'outline-mask': 0, color: 0, postprocess: 0, 'depth-resolve': 0
};
const stages: Record<WebGPUStage3D, number> = {
  mipmap: 0, shadow: 0, 'depth-prepass': 0, 'outline-mask': 0, color: 0, transmission: 0, 'depth-resolve': 0,
  ssao: 0, dof: 0, 'bloom-down': 0, 'bloom-up': 0, composite: 0, fxaa: 0, 'after-post': 0
};
declare const gpu: WebGPURenderer3D;
for (const pass of gpu.measureFrame(() => {}).passes) {
  kinds[pass.kind]++;
  stages[pass.stage]++;
}
const register: EngineContext['registerDisplayRevision'] = watch => watch().dispose();
const legacy: EngineContext['registerDisplayRevision'] = (watch: () => { readonly revision: number; dispose(): void }) => watch().dispose();
void [legacyRenderer, legacyPost, register, legacy];
for (const pass of gpu.measureFrame(() => {}).allPasses ?? []) {
  if (pass.kind === 'compute' || pass.stage === 'post-pass') void pass.label;
}
// @ts-expect-error a custom renderer may omit preparation
legacyRenderer.preparePipelines(scene, camera);
await legacyRenderer.preparePipelines?.(scene, camera, undefined, legacyPost);
