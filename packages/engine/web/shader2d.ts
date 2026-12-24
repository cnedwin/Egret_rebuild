// SPDX-License-Identifier: Apache-2.0
// Optional entry of custom 2D shaders: functions in a part of GLSL that colour objects, filter groups and move corners.
// Outside the default Engine graph; what reads and translates the source is loaded when the first shader is made.
export { compileShader2D, createShader2D } from './shader2d/shader2D.js';
export { createShaderFilter2D, createShaderMaterial2D, prepareShaders2D } from './shader2d/shaderMaterial2D.js';
export { CustomFilter } from './shader2d/customFilter.js';
export type {
  CompiledShader2D,
  Shader2D,
  Shader2DOptions,
  ShaderMessage2D,
  ShaderReport2D
} from './shader2d/shader2D.js';
export type {
  ShaderFilter2D,
  ShaderFilterOptions2D,
  ShaderHost2D,
  ShaderMaterial2D,
  ShaderMaterialOptions2D,
  ShaderPicture2D
} from './shader2d/shaderMaterial2D.js';
export type {
  ShaderInput2D,
  ShaderParameter2D,
  ShaderParameterInput2D,
  ShaderTextureInput2D
} from '../rendering/shader2d/shaderDescription2D.js';
export type { ShaderParameterType2D } from '../rendering/shader2d/shaderParameters2D.js';
export type { ObjectFilter2D, ObjectMaterial2D, ShaderValue2D } from '@egret/runtime';
