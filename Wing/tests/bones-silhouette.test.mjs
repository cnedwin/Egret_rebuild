// SPDX-License-Identifier: Apache-2.0
// Synthetic silhouettes let us check the estimated joints against known coordinates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { repairOcclusions } from '../server/bones-occlusion.mjs';
import { editMarker, portraitArtwork, portraitReady, readGuides } from '../src/retro-rig-portrait.ts';
import * as artwork from '../server/bones-artwork.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { createRaster } from '../server/motionforge/lib/raster.mjs';
import { encodePng } from '../server/motionforge/lib/png.mjs';

function project(t) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-single-png-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  return { projectDir, projectId: 'demo', slotId: 'hero' };
}
const png = image => ({ path: 'source/character.png', data: Buffer.from(encodePng(image)).toString('base64') });
const corrected = (joints, other = {}) => ({
  path: 'joints.json',
  data: Buffer.from(JSON.stringify({ joints, ...other })).toString('base64')
});

function drawing({ x = 86, neck = 64, hip = 174, joinedArms = false, joinedLegs = false, people = 1 } = {}) {
  const image = createRaster(208 * people, 310);
  function box(x0, y0, x1, y1, color = [64, 126, 177, 255]) {
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) image.data.set(color, 4 * (v * image.width + u));
  }
  for (let i = 0; i < people; i++) {
    const c = x + 208 * i;
    const skin = [248, 185, 143, 255],
      boots = [72, 49, 28, 255];
    box(c - 7, neck - 15, c + 7, neck + 11, skin);
    for (let y = 9; y < neck - 4; y++) {
      const radius = Math.round(24 * Math.sqrt(1 - (((y - 9) * 2) / (neck - 13) - 1) ** 2));
      box(c - radius, y, c + radius, y + 1, skin);
    }
    box(c - 42, neck + 8, c + 42, neck + 26);
    box(c - 23, neck + 26, c + 23, hip);
    for (const side of [-1, 1]) {
      const arm = c + side * 35,
        leg = c + side * 13;
      box(arm - 7, neck + 16, arm + 7, hip + 15);
      box(arm - 9, neck + 52, arm + 9, neck + 60);
      box(arm - 9, hip + 15, arm + 9, hip + 28, skin);
      box(leg - 10, hip - 3, leg + 10, 280, boots);
      box(leg - 11, 280, leg + 11, 288, boots);
    }
    if (joinedArms) box(c - 40, neck + 21, c + 40, hip);
    if (joinedLegs) box(c - 21, hip - 1, c + 21, 287, boots);
  }
  return image;
}

test('single-image proposals follow the source silhouette, independent of canvas offsets and head-to-body ratio', async () => {
  for (const p of [
    { x: 86, neck: 64, hip: 174 },
    { x: 139, neck: 97, hip: 204 }
  ]) {
    const result = await artwork.previewArtwork([png(drawing(p))]);
    assert.deepEqual([result.width, result.height], [208, 310]);
    const { joints } = result;
    assert.ok(Math.abs(joints.head[0] - p.x) < 5 && Math.abs(joints.head[1] - p.neck) < 8);
    assert.ok(Math.abs(joints.arm[0] - (p.x + 35)) < 10 && Math.abs(joints.arm[1] - (p.neck + 17)) < 10);
    assert.ok(Math.abs(joints.back_arm[0] - (p.x - 35)) < 10);
    assert.ok(Math.abs(joints.leg[1] - p.hip) < 14 && Math.abs(joints.back_leg[1] - p.hip) < 14);
    assert.ok(joints.back_leg[0] < joints.body[0] && joints.leg[0] > joints.body[0]);
  }
});

test('a single transparent image becomes a weighted animated character with hidden seam overlap and a contact event', async t => {
  const options = project(t);
  const result = await artwork.generateArtworkCharacter(options, [png(drawing())]);
  const read = url => fs.readFileSync(path.join(options.projectDir, 'assets', path.basename(url)), 'utf8');
  const doc = JSON.parse(read(result.url)),
    rig = createBonesRig(doc, read(result.atlasUrl));
  assert.equal(doc.format, 'egret.bones/1');
  assert.equal(result.qa.passed, true);
  assert.equal(result.qa.artwork.input, 'silhouette');
  assert.equal(doc._wingBonesMeta?.profile, 'front-standing');
  assert.equal(result.qa.artwork.layers, 6);
  assert.ok(result.qa.artwork.overlapPixels > 0);
  assert.ok(result.qa.clips.every(clip => clip.samples[60].comparedTriangleSamples > 0));
  assert.deepEqual(result.animations, ['idle', 'move', 'attack', 'hit']);
  assert.deepEqual(
    rig.events({ animation: 'attack', from: 0, to: 1 }).map(e => e.name),
    ['hit']
  );
  const parts = rig.pose().draws;
  assert.equal(parts.length, 6);
  assert.ok(parts.every(part => part.type === 'mesh'));
  assert.ok(
    Object.values(doc.skins[0].attachments).some(entries =>
      Object.values(entries).some(a => a.vertices[0] > 1 || a.vertices.length > a.uvs.length * 2.5)
    )
  );
  assert.ok(rig.bones.length >= 11);
  assert.notDeepEqual(rig.pose({ animation: 'move', time: 0.15 }).draws, parts);
});

test('manual joint corrections affect the produced pivots and invalid corrections cannot publish', async t => {
  const options = project(t);
  const file = png(drawing());
  const { joints } = await artwork.previewArtwork([file]);
  const edited = { ...joints, arm: [joints.arm[0] + 1, joints.arm[1] + 1] };
  const result = await artwork.generateArtworkCharacter(options, [file, corrected(edited)]);
  const read = url => fs.readFileSync(path.join(options.projectDir, 'assets', path.basename(url)), 'utf8');
  const rig = createBonesRig(JSON.parse(read(result.url)), read(result.atlasUrl));
  const shoulder = rig.pose().bones.find(b => b.name === 'arm_front');
  assert.ok(
    Math.abs(shoulder.worldX - (edited.arm[0] - 104)) < 1e-6 && Math.abs(shoulder.worldY - (310 - edited.arm[1])) < 1e-6
  );
  const initial = fs.readdirSync(path.join(options.projectDir, 'assets'));
  for (const patch of [
    corrected({ ...joints, extra: [0, 0] }),
    corrected({ ...joints, head: [0, 0] }),
    corrected({ ...joints, arm: joints.back_arm }),
    corrected({ ...joints, body: undefined }),
    corrected({ ...joints, leg: [-1, 12] }),
    corrected({ ...joints, knee: [0, '1'] }),
    corrected(joints, { width: 208 })
  ]) {
    await assert.rejects(artwork.generateArtworkCharacter(options, [file, patch]));
  }
  assert.deepEqual(fs.readdirSync(path.join(options.projectDir, 'assets')), initial);
});

test('ambiguous or opaque input gets a correction message with no assets written', async t => {
  const options = project(t),
    opaque = drawing();
  for (let i = 3; i < opaque.data.length; i += 4) opaque.data[i] = 255;
  for (const img of [
    opaque,
    drawing({ joinedArms: true }),
    drawing({ joinedLegs: true }),
    drawing({ people: 2 }),
    createRaster(120, 160)
  ]) {
    await assert.rejects(
      artwork.generateArtworkCharacter(options, [png(img)]),
      /透明|轮廓|单人|手臂|双腿|可见像素|分层原画/
    );
  }
  assert.deepEqual(fs.readdirSync(options.projectDir), []);
});

test('finger gaps at waist height do not lower hip pivots and a translucent floor shadow stays put', async t => {
  const options = project(t);
  const image = drawing();
  const set = (x, y, rgba) => image.data.set(rgba, 4 * (y * image.width + x));
  for (let y = 192; y < 201; y++) {
    for (const x of [50, 120]) for (let k = -1; k <= 1; k++) set(x + k, y, [0, 0, 0, 0]);
  }
  for (let y = 282; y < 296; y++)
    for (let x = 45; x < 127; x++) if (!image.data[4 * (y * image.width + x) + 3]) set(x, y, [24, 36, 48, 35]);
  const file = png(image);
  const { joints } = await artwork.previewArtwork([file]);
  assert.ok(Math.abs(joints.leg[1] - 164) < 4 && Math.abs(joints.back_leg[1] - 164) < 4);
  const result = await artwork.generateArtworkCharacter(options, [file, corrected(joints)]);
  assert.equal(result.qa.artwork.layers, 7);
  const read = url => fs.readFileSync(path.join(options.projectDir, 'assets', path.basename(url)), 'utf8');
  const rig = createBonesRig(JSON.parse(read(result.url)), read(result.atlasUrl));
  const shadow = animation => rig.pose({ animation, time: 0.15 }).draws.find(d => d.slot === 'ground_shadow').positions;
  assert.deepEqual(shadow('idle'), shadow('move'));
});

test('only one source and its optional correction list take the silhouette route', async t => {
  const options = project(t),
    file = png(drawing());
  const { joints } = await artwork.previewArtwork([file]);
  await assert.rejects(artwork.previewArtwork([file, corrected(joints)]));
  await assert.rejects(
    artwork.generateArtworkCharacter(options, [file, corrected(joints), { path: 'cut-plan.json', data: 'e30=' }]),
    /关节/
  );
  const bytes = Buffer.from(file.data, 'base64');
  bytes.writeUInt32BE(4096, 16);
  bytes.writeUInt32BE(2048, 20);
  await assert.rejects(artwork.previewArtwork([{ path: file.path, data: bytes.toString('base64') }]), /像素/);
  assert.deepEqual(fs.readdirSync(options.projectDir), []);
});

test('replacing a portrait cancels a pending estimate and permits a fresh preview', async () => {
  const files = [png(drawing())];
  const current = new AbortController();
  const pending = artwork.previewArtwork(files, current.signal);
  current.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(artwork.previewArtwork(files, current.signal), { name: 'AbortError' });
  assert.ok((await artwork.previewArtwork(files)).joints.head);
});

test('contacting sleeves and a tunic need reviewed seams. Occluded pixels come from clothing, never the hand', async t => {
  const image = drawing({ joinedArms: true });
  for (let y = 130; y < 209; y++)
    for (let x = 60; x < 112; x++) image.data.set([18 + x, 110, 190, 255], 4 * (y * image.width + x));
  const options = project(t);
  const file = png(image);
  const { joints, guides } = await artwork.previewArtwork([file]);
  assert.equal(guides.hem, 209);
  assert.ok(guides.left.length >= 3 && guides.right.length >= 3);
  await assert.rejects(artwork.generateArtworkCharacter(options, [file, corrected(joints)]));
  for (const invalid of [
    { ...guides, hem: 290 },
    { ...guides, right: guides.left },
    { ...guides, left: [] },
    {
      ...guides,
      left: [
        [41, 80],
        [52, 90],
        [30, 85]
      ]
    },
    { ...guides, right: Array(80).fill([95, 90]) }
  ])
    await assert.rejects(artwork.generateArtworkCharacter(options, [file, corrected(joints, { guides: invalid })]));
  assert.deepEqual(fs.readdirSync(options.projectDir), []);
  assert.throws(() => readGuides({ ...guides, hem: -1 }, image));
  const draft = { data: file.data, joints, guides: readGuides(guides, image) };
  assert.ok(!portraitReady(draft));
  const reviewed = { ...draft, reviewed: true };
  assert.ok(portraitReady(reviewed));
  const moved = editMarker(reviewed, 'left1', [guides.left[1][0] + 1, guides.left[2][1] + 10]);
  assert.ok(!portraitReady(moved));
  assert.equal(moved.guides.left[1][1], guides.left[2][1] - 1);
  assert.ok(!portraitReady(editMarker(reviewed, 'hem', [86, 208])));
  const result = await artwork.generateArtworkCharacter(options, portraitArtwork(draft.data, joints, draft.guides));
  assert.ok(result.qa.passed);
  assert.ok(result.qa.artwork.repairedPixels > 100);
  assert.equal(result.qa.artwork.guided, true);
  assert.equal(result.qa.artwork.layers, 6);
});

test('hidden textile repair continues the donor colours and never paints under a translucent edge', () => {
  const source = createRaster(24, 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 24; x++) {
      source.data.set(x < 12 ? [8 * x, 40, 101, 255] : [209, 0, 0, y === 5 && x === 14 ? 226 : 255], (y * 24 + x) * 4);
    }
  const original = source.data.slice();
  const plan = { parts: [{ name: 'torso' }, { name: 'arm_front', rectangles: [[12, 0, 24, 16]] }], underlaps: [] };
  const shape = { limbs: [{ side: 1, leg: 'leg', arm: 'arm', thickness: 12, legWidth: 3 }], bottom: 16 };
  const joints = { leg: [9, 11], back_leg: [4, 11], arm: [14, 6], back_arm: [6, 6], head: [10, 2] };
  const { patches } = repairOcclusions(source, plan, shape, joints, 12);
  const patch = patches.get('torso-behind-arm_front.png');
  const [left, top] = plan.underlaps[0].area;
  const get = (x, y) =>
    Array.from(
      patch.data.slice(((y - top) * patch.width + x - left) * 4, ((y - top) * patch.width + x - left) * 4 + 4)
    );
  assert.deepEqual(get(12, 6), [88, 40, 101, 255]);
  assert.ok(get(14, 6)[0] < get(13, 6)[0]);
  assert.deepEqual(get(14, 6).slice(1), [40, 101, 255]);
  assert.equal(get(14, 5)[3], 0);
  assert.equal(get(15, 5)[3], 0);
  assert.deepEqual(source.data, original);
});

test('extra sleeve handles remain editable through the last index and bounded on both sides', () => {
  const left = Array.from({ length: 9 }, (_, i) => [30, 80 + 10 * i]);
  const guides = { left, right: left.map(([, y]) => [125, y]), hem: 200 };
  assert.deepEqual(readGuides(guides, drawing()), guides);
  const original = { guides, reviewed: true };
  const moved = editMarker(original, 'right8', [122, 155]);
  assert.deepEqual(moved.guides.right[8], [122, 155]);
  assert.ok(!moved.reviewed);
  assert.deepEqual(original.guides.right[8], [125, 160]);
  assert.throws(() => readGuides({ ...guides, left: [...left, [30, 175]] }, drawing()));
});

test('manual sleeve bends split visible spans and preserve end points', async () => {
  const { changeBend } = await import('../src/retro-rig-portrait.ts');
  const line = [
    [33, 80],
    [36, 90],
    [31, 120]
  ];
  const source = {
    guides: {
      left: line,
      right: [
        [144, 80],
        [122, 90],
        [123, 120]
      ],
      hem: 190
    },
    reviewed: true
  };
  assert.equal(changeBend(source, 'hem', 1), undefined);
  assert.equal(changeBend(source, 'left1', -1), undefined);
  const added = changeBend(source, 'left2', 1);
  assert.deepEqual(added.prepared.guides.left[2], [34, 105]);
  assert.equal(added.current, 'left2');
  assert.equal(added.prepared.reviewed, false);
  assert.equal(changeBend(added.prepared, 'left0', -1), undefined);
  assert.equal(changeBend(added.prepared, 'left3', -1), undefined);
  assert.deepEqual(changeBend(added.prepared, 'left2', -1).prepared.guides, source.guides);
  assert.equal(source.guides.left.length, 3);
  const dense = {
    guides: {
      ...source.guides,
      left: [
        [32, 80],
        [33, 81],
        [34, 82]
      ]
    }
  };
  assert.equal(changeBend(dense, 'left0', 1), undefined);
  const full = { guides: { ...source.guides, left: Array.from({ length: 9 }, (_, i) => [33, i * 5]) } };
  assert.equal(changeBend(full, 'left0', 1), undefined);
});
