// SPDX-License-Identifier: Apache-2.0
// Reads and translates the source of a custom shader. Loaded by `shader2D.ts` when a source has no translation yet, so
// a game whose shaders were compiled when it was built, and a game without any, does not load it.
import { checkLegacyShader2D, checkShader2D } from '../../rendering/shader2d/shaderCompiler2D.js';
import type { CheckedShader2D } from '../../rendering/shader2d/shaderCompiler2D.js';
import { describeShader2D } from '../../rendering/shader2d/shaderDescription2D.js';
import type { ShaderDescription2D } from '../../rendering/shader2d/shaderDescription2D.js';
import type { ShaderDiagnostic2D } from '../../rendering/shader2d/shaderDiagnostics2D.js';
import { printShaderGlsl2D } from '../../rendering/shader2d/shaderGlsl2D.js';
import type { ShaderLayout2D } from '../../rendering/shader2d/shaderParameters2D.js';
import type { PrintedShader2D } from '../../rendering/shader2d/shaderPrinter2D.js';
import type { ShaderModule2D } from '../../rendering/shader2d/shaderTree2D.js';
import { printShaderWgsl2D } from '../../rendering/shader2d/shaderWgsl2D.js';

/** One source as it was read: what its rows hold, what it uses, and its stages, to be printed when asked. */
export interface ReadShader2D {
  readonly findings: readonly ShaderDiagnostic2D[];
  readonly layout: ShaderLayout2D;
  readonly inputs: ReadonlySet<string>;
  readonly parameters: ReadonlyMap<string, string>;
  readonly fragment: ShaderModule2D | undefined;
  readonly vertex: ShaderModule2D | undefined;
}
export type Printer2D = (module: ShaderModule2D, layout: ShaderLayout2D) => PrintedShader2D;
export const PRINTERS: Readonly<Record<'glsl' | 'wgsl', Printer2D>> = {
  glsl: printShaderGlsl2D,
  wgsl: printShaderWgsl2D
};

function readOf(checked: CheckedShader2D): ReadShader2D {
  const { findings, layout, parameters, fragment, vertex } = checked;
  return {
    findings,
    layout,
    parameters,
    fragment,
    vertex,
    inputs: new Set([...(fragment?.inputs ?? []), ...(vertex?.inputs ?? [])])
  };
}
let passes: ShaderModule2D | undefined;
/** A shader with a vertex function alone keeps the colours, so a Host always has a fragment function to call. */
function passing(): ShaderModule2D {
  return (passes ??= checkShader2D(
    describeShader2D({ name: 'passing', fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color; }' })
  ).fragment!);
}
export function readShaderSource(shader: ShaderDescription2D): ReadShader2D {
  const read = readOf(checkShader2D(shader));
  return read.vertex !== undefined && read.fragment === undefined ? { ...read, fragment: passing() } : read;
}
export function readLegacySource(vertex: string, fragment: string, upright: boolean): ReadShader2D {
  return readOf(checkLegacyShader2D({ vertex, fragment, drawing: upright ? 'direct' : 'offscreen' }));
}
