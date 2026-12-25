// SPDX-License-Identifier: Apache-2.0
/**
 * The translator of custom 2D shaders in the packed engine: one function between two comments at the head of
 * `egret2d.js` and its siblings (`tools/pack-single-file.mjs`, `engine-packer.mjs`). An exported game whose shaders were
 * all translated when it was built, as one that has none, leaves it out.
 */
const PART = /\/\*egret:shader2d-compiler\{\*\/[\s\S]*?\/\*\}egret:shader2d-compiler\*\//;

/** The engine without the translator. An engine packed before it was a part of its own is given back as it is. */
export function withoutShaderCompiler(engine) {
  return engine.replace(
    PART,
    () =>
      "function egretShader2DCompiler(){throw Error('This game carries only the shaders translated when it was built')}"
  );
}
/** Whether a game's code may hand the engine a shader source that no build has seen. */
export const makesShadersItself = code => /\b(?:CustomFilter|compileShader2D|replaceSource)\b/.test(code);
/** Whether every shader the notes of `bundlePlayableProject` tell of was translated. */
export const allShadersTranslated = notes => notes.every(one => one.isTranslated);
