// SPDX-License-Identifier: Apache-2.0
// The shader generators the census reads. The generators are not public: this module is the one place that imports
// them, from the built engine, by these exact files (see the "Shader variant census units" section of AGENTS.md).
// Materials, hooks and textures come from the public World3D entries.

/** The built private generator modules, relative to the repository root. */
export const GENERATOR_MODULES = Object.freeze({
  wgsl3D: 'packages/engine/dist/web/world3d/wgsl3D.js',
  post3D: 'packages/engine/dist/web/world3d/post3D.js',
  shaders3D: 'packages/engine/dist/web/world3d/shaders3D.js',
  materialWebGL2: 'packages/engine/dist/web/world3d/materialWebGL23D.js',
  masses: 'packages/engine/dist/rendering/world3d/massShader3D.js',
  massesWebGL2: 'packages/engine/dist/web/world3d/massWebGL23D.js',
  sharedPass: 'packages/engine/dist/web/webgpu/webgpuSharedPass.js',
  sharedResolve: 'packages/engine/dist/web/webgpu/webgpuSharedResolvePass.js',
  sharedEffects: 'packages/engine/dist/web/shared/sharedEffectShaders.js',
  sharedWebGL2: 'packages/engine/dist/web/webgl2/sharedWebGL2Shaders.js'
});

/** Loads every generator, and the public World3D scene graph and atmosphere factory the profiles use. */
export async function loadShaderGenerators() {
  const root = new URL('../../', import.meta.url);
  const generators = {};
  for (const [name, file] of Object.entries(GENERATOR_MODULES))
    generators[name] = await import(new URL(file, root).href);
  generators.world3d = await import('@egret/engine/world3d');
  generators.atmosphere = await import('@egret/engine/webgpu/world3d');
  return generators;
}
