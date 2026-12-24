// SPDX-License-Identifier: Apache-2.0
// The whole way from an author's source to checked stages and their parameter layout, for both dialects. Printers are
// separate modules that a caller picks, so a browser build carries GLSL and WGSL and leaves Metal to the build tools.

import type { ShaderDiagnostic2D } from './shaderDiagnostics2D.js';
import type { ShaderDescription2D } from './shaderDescription2D.js';
import { readLegacyVertex2D } from './shaderLegacy2D.js';
import { layoutShaderParameters2D, type ShaderLayout2D, shaderParameterGlslType2D } from './shaderParameters2D.js';
import { readShader2D } from './shaderReader2D.js';
import type { ShaderModule2D } from './shaderTree2D.js';

export interface CheckedShader2D {
  /** Errors and warnings of all stages. The stages are missing when one is an error. */
  readonly findings: readonly ShaderDiagnostic2D[];
  readonly fragment?: ShaderModule2D;
  readonly vertex?: ShaderModule2D;
  /** Parameters both stages read, in one row. */
  readonly layout: ShaderLayout2D;
  /** Parameters by name with their types; for an Egret 5 source the uniforms it declares. */
  readonly parameters: ReadonlyMap<string, string>;
}

const isError = (one: ShaderDiagnostic2D): boolean => one.severity === 'error';

function finish(
  findings: readonly ShaderDiagnostic2D[],
  parameters: ReadonlyMap<string, string>,
  stages: { readonly fragment?: ShaderModule2D | undefined; readonly vertex?: ShaderModule2D | undefined }
): CheckedShader2D {
  const ready = !findings.some(isError);
  const { fragment, vertex } = stages;
  const used = new Set([...(fragment?.inputs ?? []), ...(vertex?.inputs ?? [])]);
  return {
    findings,
    parameters,
    layout: layoutShaderParameters2D(parameters, used),
    ...(ready && fragment ? { fragment } : {}),
    ...(ready && vertex ? { vertex } : {})
  };
}

/** Checks the functions of a described shader. */
export function checkShader2D(shader: ShaderDescription2D): CheckedShader2D {
  const parameters = new Map<string, string>();
  for (const [name, { type }] of shader.uniforms) parameters.set(name, type);
  const read = (source: string | undefined, stage: 'fragment' | 'vertex') =>
    source === undefined
      ? undefined
      : readShader2D({
          source,
          stage,
          dialect: 'egret7',
          parameters: new Map([...parameters].map(([name, type]) => [name, shaderParameterGlslType2D(type)])),
          textures: [...shader.textures.keys()]
        });
  const fragment = read(shader.fragment, 'fragment'),
    vertex = read(shader.vertex, 'vertex');
  return finish([...(fragment?.findings ?? []), ...(vertex?.findings ?? [])], parameters, {
    fragment: fragment?.module,
    vertex: vertex?.module
  });
}

export interface LegacyShaderInput2D {
  /** Leave it out, or empty, for the default vertex shader of Egret 5. */
  readonly vertex?: string | undefined;
  readonly fragment: string;
  /**
   * How Egret 5 drew the object. `direct`: one filter without padding on an object of one draw; the picture stood
   * upright. `offscreen`: everything else; the picture was drawn first and read upside down, so sources written
   * against it count upwards.
   */
  readonly drawing: 'direct' | 'offscreen';
}

/**
 * Checks the sources of an Egret 5 CustomFilter. `vTextureCoord` runs from 0 to 1 over the image a direct draw is cut
 * from, or over the offscreen picture, and `uTextureSize` is `1.0 / pixelSize`; Egret 5 drew offscreen pictures at twice the size or more, which
 * a renderer repeats by giving `s2d_pixelSize` that size.
 */
export function checkLegacyShader2D(input: LegacyShaderInput2D): CheckedShader2D {
  const parameters = new Map<string, string>();
  const vertex = input.vertex?.trim() ? readLegacyVertex2D(input.vertex, parameters) : undefined;
  const before = vertex?.findings ?? [];
  const fragment = readShader2D({
    source: input.fragment,
    stage: 'fragment',
    dialect: 'egret5',
    parameters,
    textures: [],
    flipped: input.drawing === 'offscreen',
    ...(vertex?.vertex ? { vertex: vertex.vertex } : {})
  });
  return finish([...before, ...fragment.findings], parameters, { fragment: fragment.module });
}
