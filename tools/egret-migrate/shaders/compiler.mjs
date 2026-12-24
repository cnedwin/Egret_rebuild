// SPDX-License-Identifier: Apache-2.0
/**
 * Reads the sources of an Egret 5 `CustomFilter` with the shader language of the engine itself, so that what the tool
 * says of a shader is what a game will meet when it runs. This is the only module of the tool that imports the built
 * language; the published commands carry a copy of it.
 */
import {
  checkLegacyShader2D,
  checkShader2D
} from '../../../packages/engine/dist/rendering/shader2d/shaderCompiler2D.js';
import { describeShader2D } from '../../../packages/engine/dist/rendering/shader2d/shaderDescription2D.js';
import { describeShaderDiagnostic2D } from '../../../packages/engine/dist/rendering/shader2d/shaderDiagnosticText2D.js';
import { readLegacyVertex2D } from '../../../packages/engine/dist/rendering/shader2d/shaderLegacy2D.js';

/** What the engine gives a filter by itself. */
export const BUILT_IN = new Set(['projectionVector', 'uTextureSize', 'uSampler', 'uSamplerAlphaMask', '$filterScale']);

/** A source without its remarks, with every line where it was. */
export const withoutRemarks = source => source.replace(/\/\/[^\n]*|\/\*[^]*?\*\//g, one => one.replace(/[^\n]/g, ' '));

/**
 * The vertex shader: `plain` does what the one of Egret 5 does, and then nothing of it is needed; `coordinates` also
 * moves the texture coordinates, which the engine takes over; `refused` moves the corners or reads what no engine gives.
 */
export function readVertex(source) {
  if (!source?.trim()) return { kind: 'none', findings: [] };
  const { findings, vertex } = readLegacyVertex2D(source, new Map());
  if (!vertex) return { kind: 'refused', findings };
  const varyings = [...vertex.varyings].map(([name, { from }]) => [name, typeof from === 'string' ? from : 'own']);
  const usual = varyings.every(([name, from]) =>
    from === 'uv' ? name === 'vTextureCoord' : name === 'vColor' && (from === 'tint' || from === 'tintX')
  );
  return {
    kind: varyings.some(([, from]) => from === 'own') ? 'coordinates' : usual ? 'plain' : 'renamed',
    // The copy that most games took over spreads the red of the tint over all four numbers.
    ...{ onlyRed: varyings.some(([, from]) => from === 'tintX'), findings }
  };
}

/** What the engine says of both sources: its findings in both languages, and the uniforms with their types. */
export function readShader({ vertex = '', fragment, drawing = 'direct' }) {
  const { findings, parameters } = checkLegacyShader2D({ vertex, fragment, drawing });
  return {
    uniforms: Object.fromEntries(parameters),
    findings: findings.map(one => ({
      ...{ code: one.code, severity: one.severity, stage: one.stage, line: one.line, words: one.words },
      ...{ en: describeShaderDiagnostic2D(one, 'en'), zh: describeShaderDiagnostic2D(one, 'zh') }
    }))
  };
}

/** Whether the engine takes what is given to `createShader2D`. */
export function takesShader(given) {
  try {
    return !checkShader2D(describeShader2D(given)).findings.some(one => one.severity === 'error');
  } catch {
    return false;
  }
}
