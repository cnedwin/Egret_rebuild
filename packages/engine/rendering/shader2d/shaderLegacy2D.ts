// SPDX-License-Identifier: Apache-2.0
// The vertex shader of an Egret 5 CustomFilter. The engine places vertices itself, so the question is whether the
// author's text does what the default one does. It is answered by running it on sample numbers instead of comparing
// text, because games copied the default shader in many spellings. Texture coordinates that were moved or scaled are
// kept: a sum of products of the corner values is the same whether it is made at the corners or at a pixel.

import type { ShaderDiagnostic2D } from './shaderDiagnostics2D.js';
import { type LegacyVarying2D, type LegacyVertex2D, readShader2D } from './shaderReader2D.js';
import { SHADER_TYPES_2D, type ShaderStatement2D, type ShaderVariable2D } from './shaderTree2D.js';
import { evaluateShader2D } from './shaderValues2D.js';

type Values = Map<ShaderVariable2D, readonly number[]>;

/** Runs straight-line code on numbers; false when it branches or needs a GPU. */
function run(list: readonly ShaderStatement2D[], values: Values, inputs: (name: string) => readonly number[]): boolean {
  const known = (of: ShaderVariable2D | string): readonly number[] | undefined =>
    typeof of === 'string' ? inputs(of) : values.get(of);
  for (const one of list) {
    if (one.kind === 'block') {
      if (!run(one.body, values, inputs)) return false;
      continue;
    }
    if (one.kind !== 'declare' && one.kind !== 'assign') return false;
    const value = evaluateShader2D(one.value, known);
    if (!value) return false;
    if (one.kind === 'declare') {
      values.set(one.variable, value);
      continue;
    }
    let { target } = one,
      letters = '';
    if (target.kind === 'swizzle') {
      letters = target.name;
      target = target.args[0]!;
    }
    if (target.kind !== 'variable') return false;
    const { variable } = target;
    const next = [...(values.get(variable) ?? new Array<number>(SHADER_TYPES_2D[variable.type]?.[1] ?? 0).fill(0))];
    if (letters) [...letters].forEach((letter, i) => (next['xyzw'.indexOf(letter)] = value[i]!));
    values.set(variable, letters ? next : value);
  }
  return true;
}

const near = (a: readonly number[] | undefined, b: readonly number[]): boolean =>
  a !== undefined && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) < 1e-4);

/** Reads the vertex source. Its uniforms join `parameters`, because changed coordinates may use them. */
export function readLegacyVertex2D(
  source: string,
  parameters: Map<string, string>
): { readonly findings: readonly ShaderDiagnostic2D[]; readonly vertex?: LegacyVertex2D } {
  const own = new Map(parameters);
  const { findings, legacy } = readShader2D({
    source,
    stage: 'vertex',
    dialect: 'egret5',
    parameters: own,
    textures: []
  });
  if (!legacy || findings.some(one => one.severity === 'error')) return { findings };
  const { main, attributes, varyings, globals } = legacy;
  const refuse = (reason: string): ReturnType<typeof readLegacyVertex2D> => ({
    findings: [
      ...findings,
      {
        code: 'LEGACY_VERTEX',
        severity: 'error',
        stage: 'vertex',
        line: main.line,
        column: 1,
        length: 1,
        words: [reason]
      }
    ]
  });
  const position = globals[0]!;
  const spare = [...attributes.keys()].find(
    name => !['aVertexPosition', 'aTextureCoord', 'aColor', 'projectionVector'].includes(name)
  );
  if (spare) return refuse(spare);
  // Uniforms take fixed values that no simple formula cancels.
  const inputs = (name: string): readonly number[] => {
    const [, size, columns] = SHADER_TYPES_2D[own.get(name) ?? 'vec2'] ?? ['f', 1, 1];
    return Array.from({ length: size * columns }, (_, i) => Math.fround(0.37 + i * 0.21));
  };
  const tint = [0.3, 0.5, 0.7, 0.9].map(Math.fround);
  const sample = (at: readonly number[], uv: readonly number[]): Values | undefined => {
    const values: Values = new Map();
    for (const [name, of] of attributes) {
      const whole =
        name === 'aVertexPosition' ? at : name === 'aTextureCoord' ? uv : name === 'aColor' ? tint : [400, -300];
      const size = SHADER_TYPES_2D[of.type]?.[1] ?? 0;
      values.set(of, [...whole, 0, 1].slice(0, size));
    }
    return run(main.body, values, inputs) ? values : undefined;
  };
  const places: readonly (readonly [number, number])[] = [
    [0, 0],
    [800, 600],
    [123, 457]
  ];
  for (const [x, y] of places) {
    const values = sample([x, y], [0.25, 0.75]);
    if (!values) return refuse('it branches or calls a function');
    if (!near(values.get(position), [x / 400 - 1, y / -300 + 1, 0, 1])) return refuse('gl_Position');
  }
  const found = new Map<string, LegacyVarying2D>();
  let changed = false;
  const low = sample([10, 20], [0.125, 0.25])!,
    high = sample([700, 500], [0.875, 0.5])!,
    middle = sample([90, 30], [0.5, 0.375])!;
  for (const [name, of] of varyings) {
    const [a, b, c] = [low, high, middle].map(values => values.get(of));
    // A varying nobody writes is only a mistake if the fragment shader reads it.
    if (!a || !b || !c) continue;
    const { type } = of;
    if (type === 'vec2' && near(a, [0.125, 0.25]) && near(b, [0.875, 0.5]) && near(c, [0.5, 0.375]))
      found.set(name, { type, from: 'uv' });
    else if (near(a, tint.slice(0, a.length)) && near(b, a)) found.set(name, { type, from: 'tint' });
    else if (type === 'vec4' && near(a, [tint[0]!, tint[0]!, tint[0]!, tint[0]!]) && near(b, a))
      found.set(name, { type, from: 'tintX' });
    else {
      if (
        !near(
          c,
          a.map((x, i) => (x + b[i]!) / 2)
        )
      )
        return refuse(name);
      const moved = sample([333, 44], [0.5, 0.375])!.get(of);
      if (!near(moved, c)) return refuse(name);
      changed = true;
      found.set(name, { type, from: of });
    }
  }
  if (changed) for (const [name, type] of own) parameters.set(name, type);
  return {
    findings,
    vertex: {
      varyings: found,
      body: changed ? main.body : [],
      attributes,
      globals: changed ? [...globals, ...varyings.values(), ...attributes.values()] : [],
      inputs: legacy.inputs
    }
  };
}
