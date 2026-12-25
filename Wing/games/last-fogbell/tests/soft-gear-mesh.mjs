// node tests/soft-gear-mesh.mjs [path to egret3d.mjs]: shapes the hood, the scarf and the straps from the cuts in
// src/softGearCut.ts and writes their meshes to src/softGearMesh.ts, so that a game that starts has only to read them.
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const game = path.join(import.meta.dirname, '..');
const engine = path.resolve(process.argv[2] ?? path.join(game, '../../vendor/egret3d/egret3d.mjs'));
if (!fs.existsSync(engine)) {
  console.error(`No engine at ${engine}. Give the path of the egret3d.mjs of your Egret Wing.`);
  process.exit(1);
}
registerHooks({
  resolve: (name, context, next) =>
    name === '@egret/3d' ? { url: pathToFileURL(engine).href, shortCircuit: true } : next(name, context)
});
const { shape, unfold } = await import('../src/softGear.ts');
const { cut, markOf } = await import('../src/softGearCut.ts');

const byte = value => Math.max(0, Math.min(255, Math.round(value)));
function fold(geometry) {
  const read = name => geometry.getAttribute(name)?.data,
    positions = read('position'),
    colors = geometry.getAttribute('color');
  const vertices = positions.length / 3,
    indices = geometry.index.data,
    joints = read('joints'),
    weights = read('weights');
  const box = geometry.boundingBox,
    low = [0, 1, 2].map(i => Math.fround(box[i])),
    span = low.map((from, i) => box[i + 3] - from);
  const out = [];
  positions.forEach((value, i) => {
    const step = Math.round(((value - low[i % 3]) / span[i % 3]) * 65535);
    out.push(step & 255, step >> 8);
  });
  read('normal').forEach(value => out.push(byte((value + 1) * 127.5)));
  for (let i = 0; i < vertices * 3; i++)
    out.push(byte(Math.sqrt(colors.data[Math.floor(i / 3) * colors.itemSize + (i % 3)]) * 255));
  indices.forEach(value => out.push(value & 255, value >> 8));
  if (joints) {
    joints.forEach(value => out.push(value));
    weights.forEach(value => out.push(byte(value * 255)));
  }
  return {
    vertices,
    faces: indices.length / 3,
    low: low.map(value => +value.toFixed(6)),
    span: span.map(value => +value.toFixed(6)),
    jointed: Boolean(joints),
    data: Buffer.from(out).toString('base64')
  };
}

const rows = Object.keys(cut).map(piece => {
  const geometry = shape(piece),
    mesh = fold(geometry),
    again = unfold(mesh).getAttribute('position').data;
  const off = geometry
    .getAttribute('position')
    .data.reduce((most, value, i) => Math.max(most, Math.abs(value - again[i])), 0);
  console.log(`${piece}: ${mesh.faces} triangles, ${mesh.vertices} points, at most ${(off * 1000).toFixed(3)} mm off`);
  const { data, ...rest } = mesh;
  const lines = data
    .match(/.{1,120}/g)
    .map(line => `    '${line}'`)
    .join(' +\n');
  return `  ${piece}: {\n    mark: '${markOf(piece)}',\n${Object.entries(rest)
    .map(([key, value]) => `    ${key}: ${Array.isArray(value) ? `[${value.join(', ')}]` : value},`)
    .join('\n')}\n    data:\n${lines.replace(/^ {4}/gm, '      ')}\n  }`;
});
fs.writeFileSync(
  path.join(game, 'src/softGearMesh.ts'),
  `// Mesh data of the salvager's soft gear, written by tests/soft-gear-mesh.mjs from the cuts in softGearCut.ts.
// There is nothing to read or edit here: change the cut instead.
/** Corners in steps of a box, normals and colours in bytes, triangles, and for the loose ends the bones each point follows. */
export interface KeptMesh {
  mark: string;
  vertices: number;
  faces: number;
  low: readonly number[];
  span: readonly number[];
  jointed: boolean;
  data: string;
}
export const kept: Record<string, KeptMesh> = {
${rows.join(',\n')}
};
`
);
console.log('wrote src/softGearMesh.ts');
