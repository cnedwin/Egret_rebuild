// SPDX-License-Identifier: Apache-2.0
// Use generated artwork so the native path can be checked without third-party character files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { generateAgentBonesCharacter, retargetBonesAnimation } from '../server/bones-character.mjs';
import { motionforgePreviewPage, generateAgentSpineCharacter } from '../server/spine-character.mjs';
import { projectUsesSpine } from '../server/spine-runtime.mjs';

function project(t) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-bones-character-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  return { projectDir, projectId: 'test', slotId: 'hero' };
}
function read(options, result) {
  const assets = path.join(options.projectDir, 'assets');
  const text = url => fs.readFileSync(path.join(assets, path.basename(url)), 'utf8');
  return { document: JSON.parse(text(result.url)), atlasText: text(result.atlasUrl), assets };
}

test('a native MotionForge export contains weighted layers, playable poses and events without external runtime files', async t => {
  const options = project(t);
  const result = await generateAgentBonesCharacter({
    ...options,
    slotId: 'a'.repeat(100),
    actions: ['move', 'attack', 'hit', 'jump', 'die', 'victory']
  });
  const { document, atlasText, assets } = read(options, result);
  assert.equal(result.format, 'egret.bones/1');
  assert.equal(result.runtime, 'Egret Bones 1');
  assert.match(result.url, /\.bones\.json$/);
  assert.equal(document.format, result.format);
  assert.doesNotMatch(JSON.stringify(document), /spine/i);
  assert.equal(document._wingBonesMeta.generator, 'motionforge');
  assert.deepEqual(document._wingBonesMeta.clips, ['idle', 'move', 'attack', 'hit', 'jump', 'die', 'victory']);
  assert.deepEqual(result.animations, document._wingBonesMeta.clips);
  assert.equal(result.qa.passed, true);
  assert.deepEqual(result.qa.sampleRatesHz, [30, 60]);
  assert.ok(result.qa.setup.comparableTriangles > 0);
  assert.ok(result.qa.clips.every(clip => clip.samples[60].comparedTriangleSamples > 0));
  const rig = createBonesRig(document, atlasText);
  const transferred = retargetBonesAnimation({
    source: document,
    target: document,
    animation: 'attack',
    name: '突击',
    atlasText
  });
  assert.equal(transferred.qa.events, 1);
  assert.equal(document.animations['突击'], undefined);
  assert.deepEqual(transferred.document.animations['突击'], document.animations.attack);
  assert.deepEqual(
    rig.pages.map(page => page.name),
    Object.keys(document._wingBonesMeta.pageUrls)
  );
  assert.equal(rig.bones.length, result.boneCount);
  assert.ok(rig.pose({ animation: 'jump', time: 0.3 }).draws.some(draw => draw.type === 'mesh'));
  assert.deepEqual(
    rig.events({ animation: 'attack', from: 0, to: 1 }).map(e => e.name),
    ['hit']
  );
  assert.equal(projectUsesSpine(options.projectDir), false);
  assert.deepEqual(
    fs.readdirSync(assets).sort(),
    [result.url, result.atlasUrl, result.previewUrl, ...Object.values(document._wingBonesMeta.pageUrls)]
      .map(url => path.basename(url))
      .sort()
  );
  const preview = motionforgePreviewPage(options.projectDir, path.basename(result.motionforgePreview, '.html'));
  assert.match(preview, /MotionForge preview/);
  assert.match(preview, /Egret Bones 1/);
  assert.doesNotMatch(preview, /<script[^>]+src=/);
});

test('the palette can choose empty hands without breaking attacks in either format', async t => {
  const options = project(t);
  const byok = { pickAvailableLlm: () => true, generateMultimodalText: async () => ({ text: '{"held":"none"}' }) };
  for (const generate of [generateAgentBonesCharacter, generateAgentSpineCharacter]) {
    const result = await generate({ ...options, byok });
    const { document } = read(options, result);
    assert.equal(
      document.bones.some(b => b.name === 'held'),
      false
    );
    assert.deepEqual(
      document.animations.attack.events.map(event => event.name),
      ['hit']
    );
  }
});

test('AI can direct the tempo and style of a custom action but cannot replace game event contracts', async t => {
  const options = project(t);
  const byok = {
    pickAvailableLlm: () => true,
    generateMultimodalText: async ({ systemPrompt, userPrompt }) => {
      assert.match(systemPrompt, /motion/);
      assert.match(userPrompt, /greet/);
      return {
        text: JSON.stringify({
          held: 'lantern',
          motion: {
            greet: { kind: 'cheer', tempo: 1.25 },
            attack: { kind: 'die', tempo: -1 },
            idle: { kind: 'die' },
            extra: { kind: 'attack' }
          }
        })
      };
    }
  };
  const result = await generateAgentBonesCharacter({ ...options, byok, actions: ['attack', 'greet'] });
  const { document, atlasText } = read(options, result);
  const rig = createBonesRig(document, atlasText);
  assert.deepEqual(
    rig.animations.map(c => c.name),
    ['idle', 'attack', 'greet']
  );
  assert.equal(rig.animations.find(c => c.name === 'greet').duration, Math.fround(0.8));
  assert.deepEqual(
    rig.events({ animation: 'attack', from: 0, to: 1 }).map(e => e.name),
    ['hit']
  );
  assert.equal(document.animations.idle.bones.root, undefined);
});

const atlasText = 'hero.png\nsize: 16,16\nbody\nbounds: 0,0,16,16\n';
function pair() {
  const target = {
    format: 'egret.bones/1',
    skeleton: { height: 32, width: 32 },
    bones: [{ name: 'root' }, { name: 'body', parent: 'root' }],
    slots: [{ name: 'art', bone: 'body', attachment: 'body' }],
    skins: [{ name: 'default', attachments: { art: { body: { width: 16, height: 16 } } } }],
    animations: { idle: { bones: { root: { rotate: [{}, { time: 1 }] } } } },
    _wingBonesMeta: { clips: ['idle'] }
  };
  const source = {
    ...structuredClone(target),
    skeleton: { height: 16, width: 16 },
    bones: [{ name: 'root' }, { name: 'torso', parent: 'root' }],
    slots: [{ name: 'art', bone: 'torso', attachment: 'body' }],
    events: { start: { string: 'ready' }, unused: {} },
    animations: {
      leap: {
        bones: {
          torso: {
            translate: [{ curve: [0.2, 1, 0.8, 3, 0.2, 2, 0.8, 6] }, { time: 1, x: 4, y: 8 }],
            rotate: [{}, { time: 1, value: 25 }]
          }
        },
        events: [{ name: 'start', time: 0.25 }]
      }
    }
  };
  return { source, target, animation: 'leap', name: 'hop', boneMap: { torso: 'body' }, atlasText };
}

test('retargeting preserves source and target, scales Bézier distances only and transfers used events', () => {
  const args = pair();
  const before = structuredClone(args);
  const result = retargetBonesAnimation(args);
  assert.deepEqual(args, before);
  assert.equal(result.animation, 'hop');
  assert.equal(result.qa.passed, true);
  const doc = result.document;
  assert.deepEqual(doc._wingBonesMeta.clips, ['idle', 'hop']);
  assert.deepEqual(doc.events, { start: { string: 'ready' } });
  const tracks = doc.animations.hop.bones.body;
  assert.deepEqual(tracks.translate[0].curve, [0.2, 2, 0.8, 6, 0.2, 4, 0.8, 12]);
  assert.deepEqual(tracks.translate[1], { time: 1, x: 8, y: 16 });
  assert.deepEqual(tracks.rotate, args.source.animations.leap.bones.torso.rotate);
  const rig = createBonesRig(doc, atlasText);
  assert.equal(rig.events({ animation: 'hop', from: 0, to: 1 })[0].string, 'ready');
  const from = createBonesRig(args.source, atlasText).pose({ animation: 'leap', time: 0.4 });
  const to = rig.pose({ animation: 'hop', time: 0.4 });
  assert.equal(to.bones[1].x, from.bones[1].x * 2);
  assert.equal(to.bones[1].y, from.bones[1].y * 2);
});

test('incompatible maps, track and event conflicts, malformed inputs and implicit replacement are rejected', () => {
  for (const change of [
    a => (a.name = 'idle'),
    a => (a.name = '__proto__'),
    a => (a.atlasText = ''),
    a => (a.boneMap = {}),
    a => (a.boneMap.torso = 'root'),
    a => (a.boneMap.root = 'body'),
    a => (a.source.animations.leap.slots = { art: { attachment: [{ name: 'body' }] } }),
    a => (a.source.animations.leap.bones.torso.translate[0].curve[1] = Infinity),
    a => (a.source.animations.leap.bones.torso.rotate[1].time = 1e8),
    a => (a.source.bones[1].parent = 'torso'),
    a => (a.target.events = { start: { string: 'different' } }),
    a => (a.source.events = {}),
    a => (a.target.skeleton.height = 0),
    a => (a.target.format = 'egret.bones/2')
  ]) {
    const args = pair();
    change(args);
    const before = structuredClone(args);
    assert.throws(() => retargetBonesAnimation(args), undefined, String(change));
    assert.deepEqual(args, before);
  }
  const args = pair();
  assert.equal(retargetBonesAnimation({ ...args, name: 'idle', overwrite: true }).animation, 'idle');
});
