// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadGltf3D } from '../public/vendor/egret/egret3d.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import {
  checkParametricModel,
  compileParametricModel,
  modelDesignRequest,
  PARAMETRIC_MODEL_PROMPT,
  modelRecipe,
  refineRecipe
} from '../server/parametric-model.mjs';

function unpack(glb) {
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(8), glb.length);
  const end = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, end));
  const read = id => {
    const a = doc.accessors[id];
    const offset = 8 + end + doc.bufferViews[a.bufferView].byteOffset;
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    return Array.from({ length: a.count }, (_, i) =>
      Array.from({ length: width }, (_, k) =>
        a.componentType === 5126 ? glb.readFloatLE(offset + 4 * (i * width + k)) : glb.readUInt16LE(offset + 2 * i)
      )
    );
  };
  return { doc, read };
}
const curved = {
  name: 'wing',
  shape: 'loft',
  sections: [
    [0, -1, 0, 0, 0],
    [0, 0, 0, 0.6, 0.2],
    [0.3, 0.6, 0.2, 0.35, 0.12],
    [0.8, 1, 0.3, 0, 0]
  ],
  rotation: [0, 0, 90],
  pos: [0, 0, 0],
  color: '#48abde',
  metallic: 0.45,
  roughness: 0.32,
  emissive: 0.1
};

test('a curved plan keeps every part, joint, UV and material in a GLB that Wing can load', async () => {
  const parts = [
    curved,
    ...Array.from({ length: 18 }, (_, i) => ({
      shape: 'box',
      name: 'bead' + i,
      scale: [0.1, 0.1, 0.1],
      pos: [i * 0.09, 0, 0]
    }))
  ];
  const { glb, previewSvg, stats } = compileParametricModel(JSON.stringify({ parts }));
  const { doc, read } = unpack(glb);
  assert.equal(doc.nodes.length, 19);
  assert.equal(stats.parts, 19);
  assert.equal(stats.lofts, 1);
  assert.ok(stats.triangles > 18 * 12);
  assert.match(previewSvg, /<svg/);
  const node = doc.nodes[0];
  assert.ok(Math.abs(node.rotation[2] - Math.SQRT1_2) < 1e-6);
  const { attributes } = doc.meshes[node.mesh].primitives[0];
  const points = read(attributes.POSITION);
  assert.ok(points.some(([x, y, z]) => x > 0.65 && y === 1 && z > 0.25));
  assert.ok(points.some(([, y]) => y > 0 && y < 0.6));
  const uv = read(attributes.TEXCOORD_0);
  assert.equal(uv.length, points.length);
  assert.ok(uv.flat().every(v => v >= 0 && v <= 1));
  const mat = doc.materials[0];
  assert.equal(mat.pbrMetallicRoughness.roughnessFactor, 0.32);
  assert.equal(mat.pbrMetallicRoughness.metallicFactor, 0.45);
  assert.ok(mat.emissiveFactor[2] > 0);
  const asset = await loadGltf3D(glb);
  try {
    assert.equal(asset.geometries.length, 19);
  } finally {
    asset.dispose();
  }
});

const sub = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a.reduce((v, x, k) => v + x * b[k], 0);
function cross([x, y, z], [u, v, w]) {
  return [y * w - z * v, z * u - x * w, x * v - y * u];
}

test('every primitive face winds outwards and agrees with unit vertex normals, including tips, caps and seams', () => {
  const shapes = ['sphere', 'box', 'cylinder', 'cone'];
  const parts = [
    ...shapes.map(shape => ({ shape })),
    {
      shape: 'loft',
      sections: [
        [0, -1, 0, 0.3, 0.5],
        [0, 1, 0, 0.5, 0.2]
      ],
      smooth: false
    },
    curved
  ];
  const { doc, read } = unpack(compileParametricModel({ parts }).glb);
  for (const [i, mesh] of doc.meshes.entries()) {
    const { attributes, indices } = mesh.primitives[0];
    const p = read(attributes.POSITION);
    const normals = read(attributes.NORMAL);
    const ids = read(indices).flat();
    for (const n of normals) assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-5);
    for (let j = 0; j < ids.length; j += 3) {
      const [a, b, c] = ids.slice(j, j + 3);
      const n = cross(sub(p[b], p[a]), sub(p[c], p[a]));
      if (i < shapes.length) assert.ok(dot(p[a], n) > 0, parts[i].shape + ' face ' + j / 3 + ' points inside');
      for (const id of [a, b, c])
        assert.ok(dot(normals[id], n) > 0, parts[i].shape + ' face ' + j / 3 + ' opposes vertex ' + id);
    }
  }
});

test('bad plans and excess geometry fail as a whole, with no interpretation of program text', () => {
  const dense = { shape: 'loft', sides: 32, steps: 4, sections: Array.from({ length: 32 }, (_, i) => [0, i, 0, 1, 1]) };
  for (const answer of [
    'throw Error()',
    '{',
    '{"parts":[{"shape":"box"}]} trailing',
    { parts: [] },
    { parts: Array(65).fill({ shape: 'box' }) },
    { parts: Array(5).fill(dense) },
    ...[
      { ...dense, sides: 48 },
      { shape: 'file' },
      { shape: 'sphere', code: '1+1' },
      { shape: 'cone', scale: [1, -1, 1] },
      {
        ...curved,
        sections: [
          [0, 1, 0, 0, 0],
          [0, 1, 0, 1, 1]
        ]
      },
      {
        ...curved,
        sections: [
          [0, 0, 0, 0, 0],
          [0, 1, 0, 0, 0]
        ]
      },
      {
        ...curved,
        sections: [
          [0, 0, 0, 1, 0],
          [0, 1, 0, 1, 1]
        ]
      },
      { ...curved, steps: 1.2 },
      { ...curved, rotation: [NaN, 0, 0] },
      { ...curved, color: '<script>' },
      { ...curved, metallic: Infinity },
      { ...curved, roughness: 1.01 },
      { ...curved, smooth: 'false' }
    ].map(part => ({ parts: [part] }))
  ])
    assert.throws(() => compileParametricModel(answer), { code: 'MODEL_PLAN_INVALID' });
});

test('a chosen agent bypasses cloud models, failed plans keep existing assets, zero-key stand-ins are explicit', async t => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const hub = Object.create(MultimodalByokHub.prototype);
  hub.loadRawConfig = () => ({ preferred3dProvider: 'auto' });
  hub.pickAvailableLlm = () => null;
  const opts = { projectDir, slotId: 'bird', label: 'bird', kind: 'model3d', prompt: 'a silver bird' };
  const placeholder = await hub.generateSlotAsset(opts);
  assert.equal(placeholder.placeholder, true);
  hub.pickAvailableLlm = () => assert.fail('unexpected cloud selection');
  const agent = {
    ...opts,
    providerOverride: 'agent-model',
    modelPlanner: async ({ systemPrompt, userPrompt }) => {
      assert.equal(systemPrompt, modelDesignRequest(opts.label, opts.prompt).systemPrompt);
      assert.ok(systemPrompt.startsWith(PARAMETRIC_MODEL_PROMPT));
      assert.match(systemPrompt, /physically supported pose/);
      assert.match(userPrompt, /a silver bird/);
      return { text: JSON.stringify({ parts: [curved] }), provider: 'test-agent' };
    }
  };
  const generated = await hub.generateSlotAsset(agent);
  assert.equal(generated.placeholder, false);
  assert.equal(generated.modelStats.lofts, 1);
  const assets = path.join(projectDir, 'assets');
  const files = () =>
    fs
      .readdirSync(assets)
      .sort()
      .map(file => [file, fs.readFileSync(path.join(assets, file))]);
  const before = files();
  await assert.rejects(hub.generateSlotAsset({ ...agent, modelPlanner: async () => ({ text: 'bad' }) }), {
    code: 'MODEL_PLAN_INVALID'
  });
  await assert.rejects(hub.generateSlotAsset({ ...agent, modelPlanner: null }));
  hub.pickAvailableLlm = () => true;
  hub.generateMultimodalText = async () => ({ text: 'bad' });
  await assert.rejects(hub.generateSlotAsset(opts), { code: 'MODEL_PLAN_INVALID' });
  assert.deepEqual(files(), before);
});

test('UV seam is smooth, caps have their own normals and faceting is opt-in', () => {
  const shell = {
    shape: 'loft',
    sections: [
      [0, 0, 0, 1, 1],
      [0, 1, 0, 1, 1]
    ],
    steps: 1,
    sides: 12,
    caps: false
  };
  const { glb, stats } = compileParametricModel({ parts: [shell] });
  const { doc, read } = unpack(glb);
  const { attributes } = doc.meshes[0].primitives[0];
  const n = read(attributes.NORMAL),
    p = read(attributes.POSITION),
    uv = read(attributes.TEXCOORD_0);
  assert.equal(stats.triangles, 24);
  const seam = uv.map(([u, v], i) => (!v && (u === 0 || u === 1) ? i : -1)).filter(i => i !== -1);
  assert.equal(seam.length, 2);
  assert.deepEqual(p[seam[0]], p[seam[1]]);
  assert.deepEqual(n[seam[0]], n[seam[1]]);
  assert.ok(n[seam[0]][0] > 0.999);
  const capped = unpack(compileParametricModel({ parts: [{ ...shell, caps: true }] }).glb);
  const normals = capped.read(capped.doc.meshes[0].primitives[0].attributes.NORMAL);
  assert.equal(normals.filter(v => Math.abs(v[1]) === 1).length, 26);
  const faceted = compileParametricModel({ parts: [{ ...shell, smooth: false }] });
  assert.equal(faceted.stats.vertices, 72);
  assert.ok(faceted.stats.vertices > stats.vertices);
});

test('exact part and triangle budgets are admitted and one more face group is refused', () => {
  const parts = Array.from({ length: 64 }, () => ({ shape: 'box' }));
  assert.equal(compileParametricModel({ parts }).stats.parts, 64);
  const dense = {
    shape: 'loft',
    sections: Array.from({ length: 17 }, (_, i) => [0, i, 0, 1, 1]),
    sides: 32,
    steps: 8,
    caps: false
  };
  const exact = Array(4).fill(dense);
  assert.equal(compileParametricModel({ parts: exact }).stats.triangles, 32768);
  assert.throws(() => compileParametricModel({ parts: [...exact, { shape: 'box' }] }), { code: 'MODEL_PLAN_INVALID' });
});

test('explicit providers never switch to other keys, and a protected slot gets no generated stand-in files', async t => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-plan-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const opts = { projectDir, slotId: 'test', kind: 'model3d' };
  const hub = Object.create(MultimodalByokHub.prototype);
  let config = { preferred3dProvider: 'auto' };
  hub.loadRawConfig = () => config;
  hub.generateMultimodalText = async () => assert.fail('unexpected cloud request');
  await assert.rejects(hub.generateSlotAsset({ ...opts, allowPlaceholder: false }), {
    code: 'MODEL_PLACEHOLDER_BLOCKED'
  });
  config = { ...config, openai: { apiKey: 'test' } };
  for (const providerOverride of ['meshy', 'agent', 'agent-model', 'unknown']) {
    await assert.rejects(hub.generateSlotAsset({ ...opts, providerOverride }), { code: 'MODEL_PROVIDER_UNAVAILABLE' });
  }
  for (const preferredBrain of ['deepseek', 'local-cli']) {
    config = { ...config, preferredBrain };
    await assert.rejects(hub.generateSlotAsset(opts), { code: 'MODEL_PROVIDER_UNAVAILABLE' });
  }
  assert.deepEqual(fs.readdirSync(path.join(projectDir, 'assets')), []);
  config = { ...config, preferredBrain: 'openai' };
  hub.generateMultimodalText = async request => {
    assert.equal(request.providerOverride, 'openai');
    assert.equal(request.strictProvider, true);
    return { text: '```json\n{"parts":[{"shape":"box","name":"<script>"}]}\n```' };
  };
  await assert.rejects(hub.generateSlotAsset({ ...opts, slotId: '../elsewhere' }));
  const result = await hub.generateSlotAsset(opts);
  assert.equal(result.placeholder, false);
  const svg = fs.readFileSync(path.join(projectDir, 'assets', path.basename(result.url)), 'utf8');
  assert.doesNotMatch(svg, /<script>/);
});

test('recipes preserve the written fields and refine only named parts without sharing mutable data', () => {
  const source = {
    parts: [{ shape: 'box', color: '#010203' }, structuredClone(curved), { name: 'head', shape: 'sphere' }]
  };
  const original = structuredClone(source);
  const recipe = modelRecipe('```json\n' + JSON.stringify(source) + '\n```');
  assert.deepEqual(recipe.parts, [{ ...source.parts[0], name: 'part_0' }, source.parts[1], source.parts[2]]);
  assert.deepEqual(compileParametricModel(recipe).glb, compileParametricModel(source).glb);
  const changes = {
    edits: [
      { name: 'wing', set: { color: '#ff3300', rotation: [12, 0, 75], roughness: 0.6 } },
      { name: 'part_0', set: { scale: [0.15, 0.1, 0.3] } }
    ]
  };
  const refined = refineRecipe(recipe, changes);
  assert.deepEqual(refined.parts[0], { ...recipe.parts[0], scale: [0.15, 0.1, 0.3] });
  assert.deepEqual(refined.parts[1], { ...curved, ...changes.edits[0].set });
  assert.deepEqual(refined.parts[2], recipe.parts[2]);
  assert.notDeepEqual(compileParametricModel(refined).glb, compileParametricModel(recipe).glb);
  refined.parts[1].sections[0][0] = 42;
  refined.parts[1].rotation[0] = 42;
  refined.parts[2].name = 'changed';
  assert.equal(changes.edits[0].set.rotation[0], 12);
  assert.deepEqual(recipe.parts[1], curved);
  assert.equal(recipe.parts[2].name, 'head');
  recipe.parts[1].sections[0][0] = 73;
  assert.deepEqual(source, original);
});

test('refinement accepts 16 distinct names, rejecting empty, duplicate, unknown or unsafe edits as a whole', () => {
  const recipe = modelRecipe({ parts: Array.from({ length: 17 }, () => ({ shape: 'box' })) });
  const edits = recipe.parts.map(({ name }) => ({ name, set: { color: '#ff0000' } }));
  const ok = refineRecipe(recipe, JSON.stringify({ edits: edits.slice(0, 16) }));
  assert.equal(ok.parts.filter(p => p.color).length, 16);
  const first = edits[0];
  const invalid = { code: 'MODEL_PLAN_INVALID' };
  for (const answer of [
    { edits },
    { edits: [] },
    { edits: [first, first] },
    { parts: [first] },
    { edits: [first], other: 2 },
    { edits: [{ ...first, other: 1 }] },
    { edits: [first, { ...first, name: 'not_there' }] },
    { edits: [{ ...first, name: 'PART_0' }] },
    '{"edits":[{"name":"part_0","set":{"__proto__":{"color":"#ff0000"}}}]}',
    ...[
      {},
      { name: 'part_0' },
      { shape: 'box' },
      { scale: [1, 1, 1] },
      { pos: [NaN, 2, 3] },
      { color: undefined },
      { sides: 5 },
      { sections: [] },
      { script: '() => 1' },
      { constructor: 3 },
      Object.create({ color: '#ff0000' })
    ].map(set => ({ edits: [{ name: 'part_0', set }] }))
  ])
    assert.throws(() => refineRecipe(recipe, answer), invalid);
  const pos = [0, 1, 2];
  Object.defineProperty(pos, 0, {
    get() {
      assert.fail('data-only input must not execute getters');
    }
  });
  assert.throws(() => refineRecipe(recipe, { edits: [{ name: 'part_0', set: { pos } }] }), invalid);
  assert.ok(recipe.parts.every(p => p.color === undefined));
  assert.throws(() => modelRecipe(JSON.stringify(JSON.stringify(recipe))), invalid);
  assert.throws(() => modelRecipe({ parts: [{ shape: 'box', script: true }] }), invalid);
  assert.throws(() => modelRecipe({ parts: [{ shape: 'box' }, { shape: 'box', name: 'part_0' }] }), invalid);
});

test('an invalid plan names every part that is wrong, and what is over a budget by how much', () => {
  const reason = answer => {
    try {
      checkParametricModel(answer);
    } catch (error) {
      assert.equal(error.code, 'MODEL_PLAN_INVALID');
      return error.reason;
    }
    return assert.fail('expected a refusal');
  };
  const box = (name, more) => ({ name, shape: 'box', ...more });
  assert.equal(
    reason({ parts: [box('a', { color: 'red' }), box('b'), box('c', { emissive: 3 }), box('b')] }),
    'a color 应为 #RRGGBB；c emissive 应为 0 到 1 之间的有限数；parts[3] 需要唯一的部件名，最多 80 个字符'
  );
  const many = Array.from({ length: 30 }, (_, i) => box('p' + i, { color: 'red' }));
  assert.match(reason({ parts: many }), /^p0 .*；p7 color 应为 #RRGGBB；另有 22 处问题$/);
  const rings = Array.from({ length: 17 }, (_, i) => [0, i, 0, 1, 1]);
  const mast = (name, sides) => ({ name, shape: 'loft', sides, steps: 8, sections: rings });
  assert.equal(reason({ parts: [mast('hair', 33), box('b')] }), 'hair 有 8514 个三角形，每个部件最多 8192 个');
  assert.match(
    reason({ parts: [...['a', 'b', 'c', 'd'].map(name => mast(name, 31)), mast('tail', 8)] }),
    /^模型有 34056 个三角形，最多 32768 个，占得最多的是 a（7998）、b（7998）、c（7998）、d（7998）、tail（2064）$/
  );
  for (const cut of ['{"parts":[{"shape":"box"', '{"parts":[{"shape":"bo', ''])
    assert.equal(reason(cut), '无法解析完整的 JSON，内容在结尾前中断');
  // Most answers open a fence, so most answers cut off have one that never closes.
  for (const cut of ['```json\n{"parts":[{"shape":"bo', 'Here is the crate:\n```json\n{"parts":[{"shape":"box",'])
    assert.equal(reason(cut), '无法解析完整的 JSON，内容在结尾前中断');
  assert.equal(reason('Sorry.'), '无法解析完整的 JSON');
  assert.match(reason('{"parts":[{"shape":"box",}]}'), /^无法解析完整的 JSON，第 \d+ 个字符附近有误$/);
});

test('one fenced block is read whatever is said around it, and two leave no plan to guess', () => {
  const plan = { parts: [{ name: 'a`b', shape: 'box' }] };
  const block = '```json\n' + JSON.stringify(plan) + '\n```';
  for (const answer of [block, 'Here is the crate:\n\n' + block, block + '\n\nIt has one part.'])
    assert.deepEqual(modelRecipe(answer), plan);
  for (const answer of [block + '\n' + block, 'Here is the crate: ' + JSON.stringify(plan), block.slice(0, -3), '```'])
    assert.throws(() => modelRecipe(answer), { code: 'MODEL_PLAN_INVALID' });
});

test('an edit that changes nothing is let be beside one that does, and no edit at all is a refusal', () => {
  const recipe = { parts: [curved, { name: 'gem', shape: 'sphere', color: '#ffffff' }] };
  const same = { name: 'gem', set: { color: '#ffffff' } };
  const refined = refineRecipe(recipe, { edits: [same, { name: 'wing', set: { roughness: 0.9 } }] });
  assert.equal(refined.parts[0].roughness, 0.9);
  assert.deepEqual(refined.parts[1], recipe.parts[1]);
  assert.throws(() => refineRecipe(recipe, { edits: [same] }), { reason: '部件参数未改变：gem' });
  assert.throws(() => refineRecipe(recipe, { edits: [] }), { code: 'MODEL_PLAN_INVALID', declined: true });
  assert.throws(
    () =>
      refineRecipe(recipe, {
        edits: [
          { name: 'gone', set: { color: '#ffffff' } },
          { name: 'gem', set: { steps: 2 } }
        ]
      }),
    {
      reason: '部件名不存在或重复：gone；gem 的 set 包含不支持的字段 steps'
    }
  );
});

test('parts that touch nothing are moved into contact by name, and a model in the air is grounded whole', () => {
  const staff = { name: 'staff', shape: 'box', scale: [0.1, 2, 0.1], pos: [0, 5, 0] };
  const orb = { name: 'orb', shape: 'sphere', pos: [0, 6.4, 0] };
  assert.deepEqual(checkParametricModel({ parts: [staff, orb] }), { moved: [] });
  const apart = { parts: [staff, { ...orb, pos: [0, 8, 0] }] };
  assert.deepEqual(checkParametricModel(apart), { moved: ['orb'] });
  // Two parts that touch only each other hover all the same, so the prompt asks for one joined whole.
  const ring = { name: 'ring', shape: 'cylinder', scale: [2, 0.1, 2], pos: [0, 8, 0] };
  assert.deepEqual(checkParametricModel({ parts: [staff, ring, { ...orb, pos: [0, 8.4, 0] }] }).moved, ['ring', 'orb']);
  assert.match(
    PARAMETRIC_MODEL_PROMPT,
    /moves a part, or a group of parts, that stands apart until it touches the rest/
  );
  const { doc } = unpack(compileParametricModel(apart).glb);
  const [low, high] = doc.nodes.map(node => node.translation[1]);
  assert.ok(Math.abs(low - 1) < 1e-6);
  assert.ok(high > 2 && high < 2.51, String(high));
});

test('the example shown to every model is a valid matte part, with no polish to copy onto fur or cloth', () => {
  const example = JSON.parse(PARAMETRIC_MODEL_PROMPT.match(/^\{"name".*$/m)[0]);
  assert.equal(checkParametricModel({ parts: [example] }).moved.length, 0);
  assert.equal(example.metallic, 0);
  assert.ok(example.roughness >= 0.7);
  assert.equal(example.clearcoat, undefined);
  const { doc } = unpack(compileParametricModel({ parts: [example] }).glb);
  assert.equal(doc.extensionsUsed, undefined);
  const pattern = JSON.parse(PARAMETRIC_MODEL_PROMPT.match(/\{"pattern".*?\}/)[0]);
  assert.equal(
    checkParametricModel({ parts: [{ ...example, paint: { ...example.paint, ...pattern } }] }).moved.length,
    0
  );
});

test('the prompt asks for no attribute the checker refuses on a box', () => {
  const crate = { name: 'crate', shape: 'box' };
  for (const more of [{ smooth: false }, { sides: 4 }])
    assert.throws(() => checkParametricModel({ parts: [{ ...crate, ...more }] }), { code: 'MODEL_PLAN_INVALID' });
  // Named in one breath with boxes, few sides and "smooth":false read as if a box took them.
  assert.match(PARAMETRIC_MODEL_PROMPT, /with boxes, or with round shapes of few sides and "smooth":false\./);
  assert.match(PARAMETRIC_MODEL_PROMPT, /A box takes neither/);
});

test('paint tints existing vertices in Egret, retaining UV seams and the exact unpainted geometry budget', async () => {
  const part = { ...curved, rotation: [180, 0, 0], color: '#3070a0', metallic: 0.2, roughness: 0.4 };
  const plain = compileParametricModel({ parts: [part] });
  const glaze = { ...part, paint: { low: '#001e49', high: '#8deed2' }, clearcoat: 0.82, clearcoatRoughness: 0.26 };
  const result = compileParametricModel({ parts: [glaze] });
  assert.deepEqual(result.stats, plain.stats);
  assert.notEqual(result.previewSvg, plain.previewSvg);
  const before = unpack(plain.glb).doc;
  const { doc } = unpack(result.glb);
  const attr = doc.meshes[0].primitives[0].attributes;
  assert.equal(before.meshes[0].primitives[0].attributes.COLOR_0, undefined);
  assert.equal(before.extensionsUsed, undefined);
  assert.deepEqual(doc.extensionsUsed, ['KHR_materials_clearcoat']);
  const acc = doc.accessors[attr.COLOR_0];
  assert.equal(acc.type, 'VEC4');
  assert.equal(acc.componentType, 5121);
  assert.equal(acc.normalized, true);
  assert.equal(doc.buffers[0].byteLength - before.buffers[0].byteLength, 4 * result.stats.vertices);
  const asset = await loadGltf3D(result.glb);
  try {
    const mat = asset.materials[0];
    assert.equal(mat.vertexColors, true);
    assert.equal(mat.clearcoat, 0.82);
    assert.equal(mat.clearcoatRoughness, 0.26);
    assert.equal(mat.metallic, 0.2);
    assert.equal(mat.roughness, 0.4);
    const geo = asset.geometries[0];
    const pos = geo.getAttribute('position').data;
    const colors = geo.getAttribute('color').data;
    const observed = new Map();
    for (let i = 0; i < result.stats.vertices; i++) {
      const p = Array.from(pos.slice(3 * i, 3 * i + 3));
      const rgb = Array.from(colors.slice(4 * i, 4 * i + 3), (c, k) => c * mat.color[k]);
      assert.equal(colors[4 * i + 3], 1);
      if (observed.has(p.join())) assert.deepEqual(rgb, observed.get(p.join()));
      observed.set(p.join(), rgb);
      // A 180-degree turn places the first local tip at the top of the painted model.
      if (p[1] === -1) assert.ok(rgb[1] > 0.8);
      if (p[1] === 1) assert.ok(rgb[1] < 0.02);
    }
    assert.ok(observed.size < result.stats.vertices);
  } finally {
    asset.dispose();
  }
});

test('material motifs are deterministic, individually adjustable, and removable by a named edit', () => {
  const original = { parts: [curved, { shape: 'sphere', name: 'gem' }] };
  const pristine = compileParametricModel(original);
  const variants = new Set();
  for (const pattern of ['rim', 'bands', 'veins', 'flecks']) {
    const paint = { axis: 'y', low: '#0A2148', pattern, frequency: 2, accent: '#ffc439', strength: 0.42 };
    const model = refineRecipe(original, { edits: [{ name: 'wing', set: { paint } }] });
    const first = compileParametricModel(model);
    assert.deepEqual(first.glb, compileParametricModel(model).glb);
    variants.add(first.previewSvg);
    const changed = refineRecipe(model, { edits: [{ name: 'wing', set: { paint: { strength: 0.8 } } }] });
    assert.deepEqual(changed.parts[0].paint, { ...paint, strength: 0.8 });
    assert.notDeepEqual(compileParametricModel(changed).glb, first.glb);
    const stripped = refineRecipe(changed, { edits: [{ name: 'wing', set: { paint: null } }] });
    assert.deepEqual(compileParametricModel(stripped).glb, pristine.glb);
    assert.equal(model.parts[0].paint.strength, 0.42);
  }
  assert.equal(variants.size, 4);
  const glaze = compileParametricModel({
    parts: [
      { ...curved, clearcoat: 0.6 },
      { shape: 'sphere', name: 'gem' }
    ]
  });
  assert.equal(unpack(glaze.glb).doc.meshes[0].primitives[0].attributes.COLOR_0, undefined);
});

test('paint accepts only bounded color and material data', () => {
  const plan = { parts: [curved] };
  const good = { pattern: 'bands', accent: '#aebbdf' };
  for (const paint of [
    {},
    { axis: 'url', high: '#ffffff' },
    { low: 0 },
    { high: 'red' },
    { pattern: 'bands' },
    { pattern: 'eval', accent: '#ffffff' },
    { ...good, strength: NaN },
    { ...good, strength: 1.01 },
    { ...good, frequency: 0 },
    { ...good, frequency: 2.5 },
    { ...good, frequency: 9 },
    { ...good, foo: 'x' },
    { accent: '#ffffff' },
    { low: '#ff0000', frequency: 1 },
    JSON.parse('{"low":"#000000","__proto__":{}}')
  ]) {
    assert.throws(() => compileParametricModel({ parts: [{ ...curved, paint }] }), { code: 'MODEL_PLAN_INVALID' });
    assert.throws(() => refineRecipe(plan, { edits: [{ name: 'wing', set: { paint } }] }), {
      code: 'MODEL_PLAN_INVALID'
    });
  }
  for (const set of [{ clearcoat: 1.02 }, { clearcoatRoughness: -0.1 }, { clearcoat: Infinity }, { paint: null }]) {
    assert.throws(() => refineRecipe(plan, { edits: [{ name: 'wing', set }] }), { code: 'MODEL_PLAN_INVALID' });
  }
});
