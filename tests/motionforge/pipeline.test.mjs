// SPDX-License-Identifier: Apache-2.0
// MotionForge from art to checked skeleton, on its own original procedural character.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { drawCharacter } from '../../tools/motionforge/lib/procedural.mjs';
import { compileMotion, listPresets } from '../../tools/motionforge/lib/motion.mjs';
import { buildRig } from '../../tools/motionforge/lib/rig.mjs';
import { inspectGeometry } from '../../tools/motionforge/lib/qa.mjs';
import { parseAtlas } from '../../tools/motionforge/lib/atlas.mjs';
import { createRig } from '../../tools/motionforge/lib/pose.mjs';
import { cutParts } from '../../tools/motionforge/lib/cut.mjs';
import { encodePng, decodePng } from '../../tools/motionforge/lib/png.mjs';
import { readZip, writeZip } from '../../tools/motionforge/lib/zip.mjs';
import { buildJob, checkRelease, newJob, VISUAL_CHECKS } from '../../tools/motionforge/lib/job.mjs';
import { exportArchives, workBuddySkill } from '../../tools/motionforge/export.mjs';
import { evaluatorScript } from '../../tools/motionforge/lib/preview.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const temp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'motionforge-test-'));
const character = drawCharacter({ held: 'blade' });
const bones = ['root', ...character.manifest.parts.map(part => part.name), 'front_hand'];
const slots = Object.fromEntries(character.manifest.parts.map(part => [part.name, [part.name]]));
const readPart = file => character.images.get(file);
// A game's own clips: nothing here is a built-in name.
const brief = {
  roles: character.roles,
  events: { hit: {} },
  clips: [
    { name: 'idle', preset: 'idle', loop: true },
    {
      name: 'dash',
      duration: 0.6,
      loop: true,
      keys: [
        { at: 0.25, pose: { front_leg: { rotate: 24 }, back_leg: { rotate: -24 }, body: { y: 0.02 } } },
        { at: 0.75, pose: { front_leg: { rotate: -24 }, back_leg: { rotate: 24 }, body: { y: 0.02 } } }
      ]
    },
    {
      name: 'slash',
      duration: 0.7,
      keys: [
        { at: 0.3, pose: { arm: { rotate: 35 }, body: { rotate: 4 } }, ease: 'out' },
        { at: 0.42, pose: { arm: { rotate: -70 }, wrist: { rotate: -20 } }, ease: 'sharp', events: ['hit'] }
      ]
    },
    {
      name: 'faint',
      duration: 0.8,
      settle: false,
      keys: [{ at: 1, pose: { body: { rotate: -20 }, head: { rotate: 15 } } }]
    }
  ]
};
const motion = compileMotion(brief, { bones, slots, height: 330, facing: 1 });

test('a brief makes exactly the clips it names, each channel its own timeline', () => {
  assert.deepEqual(Object.keys(motion.animations), ['idle', 'dash', 'slash', 'faint']);
  const slash = motion.animations.slash;
  assert.deepEqual(Object.keys(slash.bones.arm_front), ['rotate']);
  assert.deepEqual(slash.events, [{ time: 0.294, name: 'hit' }]);
  assert.deepEqual(Object.keys(motion.events), ['hit']);
  // A key that moves only y leaves x alone: dash has no translatex.
  assert.deepEqual(Object.keys(motion.animations.dash.bones.torso), ['translatey']);
  const dash = motion.animations.dash.bones.leg_front.rotate;
  assert.equal(dash.at(-1).time, 0.6);
  assert.equal(dash.at(-1).value, dash[0].value, 'a loop ends where it starts');
  // A one-shot returns to rest unless it holds.
  assert.equal(slash.bones.arm_front.rotate.at(-1).value, 0);
  assert.equal(motion.animations.faint.bones.torso.rotate.at(-1).value, -20);
  // Smooth keys carry Bézier handles; stepped and linear keys do not.
  assert.equal(slash.bones.arm_front.rotate[0].curve.length, 4);
  const stepped = compileMotion(
    { clips: [{ name: 'blink', duration: 0.2, keys: [{ at: 0.5, pose: { head: { y: 0.01 } }, ease: 'stepped' }] }] },
    { bones, slots, height: 330 }
  );
  assert.equal(stepped.animations.blink.bones.head.translatey[0].curve, 'stepped');
  assert.ok(listPresets().length >= 1);
});

test('briefs are refused with a reason before anything is built', () => {
  const rig = { bones, slots, height: 330 };
  const refuse = (value, pattern) => assert.throws(() => compileMotion(value, rig), pattern);
  refuse({ clips: [] }, /1–256 clips/);
  refuse({ clips: [{ name: 'a', keys: [{ at: 0.5, pose: { tail: { rotate: 5 } } }] }] }, /neither a role nor a bone/);
  refuse({ clips: [{ name: 'a', keys: [{ at: 0.5, pose: { head: { spin: 5 } } }] }] }, /unknown channel spin/);
  refuse({ clips: [{ name: 'a', keys: [{ at: 2, pose: { head: { rotate: 5 } } }] }] }, /outside the clip/);
  refuse({ clips: [{ name: 'a', preset: 'dance' }] }, /unknown preset/);
  refuse(
    {
      clips: [
        { name: 'a', keys: [{ at: 0.5, pose: {} }] },
        { name: 'a', keys: [] }
      ]
    },
    /unique name/
  );
  refuse(
    { clips: [{ name: 'a', slots: { head: [{ at: 0.5, attachment: 'grin' }] }, keys: [{ at: 0.1 }] }] },
    /does not have/
  );
  refuse({ roles: { body: 'nobody' }, clips: [{ name: 'a', keys: [{ at: 0.1 }] }] }, /must name a bone/);
});

const rig = buildRig(character.manifest, readPart, motion, { scale: 1, stem: 'keeper' });
const atlasText = rig.files.get('runtime/keeper.atlas');

test('the rig is Spine 4.3 by default and 4.1 on request, with an atlas the evaluator reads', () => {
  assert.equal(rig.skeleton.skeleton.spine, '4.3.13');
  const older = buildRig(character.manifest, readPart, motion, { scale: 1, stem: 'keeper', spine: '4.1' });
  assert.equal(older.skeleton.skeleton.spine, '4.1.24');
  assert.throws(
    () => buildRig(character.manifest, readPart, motion, { scale: 1, stem: 'keeper', spine: '4.2' }),
    /4.3 or 4.1/
  );
  // The held item hangs from the hand's end bone, which follows its part.
  const order = rig.skeleton.bones.map(bone => bone.name);
  assert.ok(order.indexOf('front_hand') < order.indexOf('held'));
  assert.equal(rig.skeleton.bones.find(bone => bone.name === 'held').parent, 'front_hand');
  const atlas = parseAtlas(atlasText);
  assert.equal(atlas.pages.length, 1);
  assert.equal(atlas.regions.length, character.manifest.parts.length);
  const page = decodePng(rig.files.get('runtime/keeper.png'));
  assert.equal(page.width, atlas.pages[0].width);
});

test('geometry checks pass through every clip, and a broken weight is caught', () => {
  const report = inspectGeometry(rig.skeleton, atlasText, { idle: 'idle', endAtRest: ['idle', 'dash', 'slash'] });
  assert.equal(report.passed, true);
  assert.deepEqual(
    report.clips.map(clip => clip.name),
    ['idle', 'dash', 'slash', 'faint']
  );
  // Times are 32-bit floats, as the Spine runtimes store them.
  assert.deepEqual(report.clips.find(clip => clip.name === 'slash').events, [
    { name: 'hit', timeSeconds: Math.fround(0.294) }
  ]);
  // Holding its last pose, faint does not end at rest, and is not required to.
  assert.equal(report.clips.find(clip => clip.name === 'faint').endpoints.end.required, false);
  assert.equal(
    inspectGeometry(rig.skeleton, atlasText, { idle: 'idle' }).passed,
    false,
    'unless every clip must end at rest'
  );
  // Turning the torso's mesh inside out through an animation is a geometry failure.
  const twisted = structuredClone(rig.skeleton);
  twisted.animations.dash.bones.torso = {
    scalex: [
      { time: 0, value: 1 },
      { time: 0.3, value: -1 },
      { time: 0.6, value: 1 }
    ]
  };
  assert.equal(inspectGeometry(twisted, atlasText, { idle: 'idle' }).geometryPassed, false);
});

test('the first-party evaluator agrees with Spine Core 4.3.13 on the built rig', () => {
  const require = createRequire(path.join(root, 'package.json'));
  const spine = require('@esotericsoftware/spine-core');
  const atlas = new spine.TextureAtlas(atlasText);
  for (const page of atlas.pages) page.setTexture(new spine.FakeTexture({ width: page.width, height: page.height }));
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(
    JSON.stringify(rig.skeleton)
  );
  const ours = createRig(rig.skeleton, parseAtlas(atlasText));
  let worst = 0;
  for (const name of ['idle', 'dash', 'slash', 'faint'])
    for (const time of [0, 0.1, 0.29, 0.5, 0.7]) {
      const skeleton = new spine.Skeleton(data);
      skeleton.setupPose();
      data.findAnimation(name).apply(skeleton, time, time, false, null, 1, spine.MixFrom.setup, false, false, false);
      skeleton.updateWorldTransform(spine.Physics.none);
      const pose = ours.pose({ animation: name, time });
      for (const draw of pose.draws) {
        const slot = skeleton.findSlot(draw.slot);
        const attachment = slot.appliedPose.attachment;
        const vertices = new Float32Array(attachment.worldVerticesLength);
        attachment.computeWorldVertices(skeleton, slot, 0, vertices.length, vertices, 0, 2);
        for (let i = 0; i < vertices.length; i++) worst = Math.max(worst, Math.abs(vertices[i] - draw.positions[i]));
      }
    }
  // Spine's runtime approximates Bézier curves with line segments; the evaluator solves them.
  assert.ok(worst < 0.5, 'worst vertex difference ' + worst);
});

test('Egret’s Spine runtime loads and plays the 4.3 output', async t => {
  const { createHash } = await import('node:crypto');
  const { buildResourceManifest } = await import('@egret/contracts/resources');
  const { createEngine, createImageData2D, createTexture } = await import('@egret/engine');
  const { createSpineContentLoader, createSpineInstance, createSpineDisplay } = await import('@egret/spine');
  const { host } = await import('../helpers/engine.mjs');
  const values = new Map([
    ['e_page', Buffer.from(rig.files.get('runtime/keeper.png'))],
    ['e_atlas', Buffer.from(atlasText)],
    ['e_json', Buffer.from(rig.files.get('runtime/keeper.json'))]
  ]);
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const provenance = {
    origin: 'MotionForge procedural sample',
    license: 'Apache-2.0',
    notice: 'Original programmatic art'
  };
  const row = (id, kind, importer, format, mediaType, dependencies, settings) => {
    const bytes = values.get(id);
    const file = asset => ({
      id: (asset ? 'f_a_' : 'f_s_') + id.slice(2),
      path: (asset ? 'assets/' : 'sources/') + id.slice(2),
      role: asset ? 'asset' : 'source',
      mediaType,
      sha256: sha(bytes),
      byteLength: bytes.length
    });
    return {
      id,
      resourceKind: kind,
      source: file(false),
      artifact: file(true),
      importer: { id: importer, version: '1.0.0' },
      settings,
      artifactFormatVersion: format,
      targetProfile: 'web-shared/1',
      dependencies,
      provenance
    };
  };
  const built = buildResourceManifest({
    format: 'egret.resource-build/1',
    projectId: 'p_motionforge',
    targetProfile: 'web-shared/1',
    versions: { engineVersion: '0.0.0', resourceFormatVersion: '1.0', toolProtocolVersion: '1.0' },
    entries: [
      row('e_page', 'image', 'egret.png', 'png/1', 'image/png', [], {}),
      row('e_atlas', 'spine-atlas', 'egret.spine-atlas', 'spine-atlas/4.3-1', 'text/plain', ['e_page'], {
        coreVersion: '4.3.13',
        pageNames: ['keeper.png']
      }),
      row('e_json', 'spine', 'egret.spine-json', 'spine-json/4.3-1', 'application/json', ['e_atlas'], {
        coreVersion: '4.3.13'
      })
    ]
  });
  assert.ok(built.ok);
  const factory = bindings => {
    const ids = new Map(bindings.map(binding => [binding.binding.ref.id, binding.id]));
    async function load(ref) {
      const id = ids.get(ref.id);
      if (id !== 'e_page') return values.get(id).toString('utf8');
      const image = decodePng(values.get(id));
      return createTexture(
        createImageData2D({ width: image.width, height: image.height, pixels: new Uint8Array(image.data) })
      );
    }
    return { textures: { load, dispose: value => value.dispose() }, metadata: { load, dispose() {} } };
  };
  const engine = await createEngine({ host: host().adapter });
  const loader = createSpineContentLoader(engine, engine.createScope(), built.value, factory);
  t.after(async () => {
    await loader.close();
    await engine.dispose();
  });
  const group = loader.load(engine.createScope(), ['e_json']);
  await group.ready;
  const asset = group.getSpine('e_json');
  assert.deepEqual(
    asset.info.animations.map(animation => animation.name),
    ['idle', 'dash', 'slash', 'faint']
  );
  const player = createSpineInstance(asset, engine.createScope(), { maxSegments: 120 });
  const display = createSpineDisplay(player, engine.createScope(), { colorProfile: 'egret-shared-linear/1' });
  engine.stage.addChild(display.node);
  player.setAnimation(0, 'slash');
  let id = 0,
    hits = 0;
  for (let time = 0; time < 0.8; time += 1 / 30)
    hits += player
      .advance({ tickId: ++id, elapsedSeconds: id / 30, deltaSeconds: 1 / 30 })
      .events.filter(event => event.kind === 'event').length;
  assert.equal(hits, 1);
  assert.ok(display.getStatus().vertices > 0);
});

test('cutting one illustration by a plan rebuilds it exactly, with colour rules from the plan', () => {
  const { source } = character;
  // Claim the head by a rectangle, then give its hair back to a separate part by a colour trace.
  const plan = {
    size: [source.width, source.height],
    parts: [
      { name: 'body', parent: null, pivot: [160, 322] },
      { name: 'head', parent: 'body', pivot: [160, 218], rectangles: [[90, 90, 232, 222]], joint_radius: 20 },
      {
        name: 'hair',
        parent: 'head',
        pivot: [160, 120],
        within: 'head',
        traces: [{ area: [90, 90, 232, 200], seed: [160, 110], color: { r: [0, 90], b: [40, 120] } }],
        joint_radius: 14
      }
    ],
    drawOrder: ['body', 'head', 'hair'],
    underlaps: [{ name: 'head', coveredBy: ['hair'], area: [120, 100, 200, 150], pixels: 4 }]
  };
  const cut = cutParts(source, plan, { readImage: () => assert.fail(), readMask: () => assert.fail() });
  assert.deepEqual(
    cut.manifest.parts.map(part => part.name),
    ['body', 'head', 'hair']
  );
  const hair = cut.images.get('hair.png');
  let opaque = 0;
  for (let i = 3; i < hair.data.length; i += 4) if (hair.data[i]) opaque++;
  assert.ok(opaque > 1000, 'the trace found the hair');
  // A cover drawn under the part it covers is refused.
  assert.throws(
    () =>
      cutParts(
        source,
        { ...plan, underlaps: [{ name: 'hair', coveredBy: ['head'], area: [120, 100, 200, 150], pixels: 4 }] },
        {}
      ),
    /must be drawn over/
  );
  assert.throws(
    () =>
      cutParts(
        source,
        {
          ...plan,
          parts: [
            plan.parts[0],
            { ...plan.parts[1], traces: [{ area: [90, 90, 232, 200], seed: [160, 110], color: { q: [0, 1] } }] },
            plan.parts[2]
          ]
        },
        {}
      ),
    /unknown key q/
  );
});

test('a job runs from new to a release check, and keeps old cues working', async () => {
  const folder = temp();
  try {
    const art = path.join(folder, 'art.png');
    fs.writeFileSync(art, encodePng(character.source));
    // A Word brief becomes requirements.md.
    const docx = path.join(folder, 'brief.docx');
    fs.writeFileSync(
      docx,
      writeZip([
        {
          name: 'word/document.xml',
          data: '<w:document><w:body><w:p><w:r><w:t>Hero &amp; friends</w:t></w:r></w:p><w:p><w:r><w:t>Needs a dash.</w:t></w:r></w:p></w:body></w:document>'
        }
      ])
    );
    const job = newJob({ name: 'keeper', art, brief: docx, output: path.join(folder, 'job') });
    assert.equal(fs.readFileSync(path.join(job, 'requirements.md'), 'utf8'), 'Hero & friends\n\nNeeds a dash.\n');
    const settings = JSON.parse(fs.readFileSync(path.join(job, 'job.json'), 'utf8'));
    assert.equal(settings.spine, '4.3');
    // Use the separated parts and the brief.
    fs.mkdirSync(path.join(job, 'parts'));
    for (const [file, image] of character.images) fs.writeFileSync(path.join(job, 'parts', file), encodePng(image));
    fs.writeFileSync(path.join(job, 'parts/manifest.json'), JSON.stringify(character.manifest));
    fs.writeFileSync(path.join(job, 'motion-brief.json'), JSON.stringify(brief));
    fs.writeFileSync(
      path.join(job, 'job.json'),
      JSON.stringify({ ...settings, scale: 0.8, partsManifest: 'parts/manifest.json' })
    );
    const candidate = path.join(folder, 'build');
    const report = await buildJob(job, candidate);
    // The official Spine runtime of the output's version loaded and played every clip.
    assert.equal(report.officialRuntime.status, 'passed');
    assert.equal(report.officialRuntime.version, '4.3.13');
    const runtimeReport = JSON.parse(fs.readFileSync(path.join(candidate, 'qa/runtime.json'), 'utf8'));
    assert.deepEqual(
      runtimeReport.clips.map(clip => [clip.name, clip.passed]),
      [
        ['idle', true],
        ['dash', true],
        ['slash', true],
        ['faint', true]
      ]
    );
    assert.deepEqual(
      runtimeReport.clips.find(clip => clip.name === 'slash').events.map(event => event.name),
      ['hit']
    );
    assert.equal(report.spine, '4.3.13');
    assert.equal(report.motionSource, 'brief');
    // The review page plays the rig with the same official runtime, its browser build and licence beside the page.
    assert.equal(report.officialPreview, 'preview/official.html');
    const page = fs.readFileSync(path.join(candidate, 'preview/official.html'), 'utf8');
    assert.ok(page.includes('<script src="official/spine-core-4.3.13.min.js"></script>'));
    assert.match(page, /SkeletonRendererCore/);
    const core = path.join(path.dirname(createRequire(import.meta.url).resolve('@esotericsoftware/spine-core')), '..');
    assert.ok(
      fs
        .readFileSync(path.join(candidate, 'preview/official/spine-core-4.3.13.min.js'))
        .equals(fs.readFileSync(path.join(core, 'dist/iife/spine-core.min.js')))
    );
    assert.ok(
      fs
        .readFileSync(path.join(candidate, 'preview/official/SPINE-LICENSE.txt'))
        .equals(fs.readFileSync(path.join(core, 'LICENSE')))
    );
    for (const file of [
      'runtime/keeper.json',
      'runtime/keeper.atlas',
      'runtime/keeper.png',
      'editor/keeper.json',
      'art/keeper.ora',
      'preview/index.html',
      'qa/geometry.json',
      'qa/keyframes.json',
      'qa/visual-review.json',
      'motion-plan.json'
    ])
      assert.ok(fs.existsSync(path.join(candidate, file)), file);
    assert.equal(readZip(fs.readFileSync(path.join(candidate, 'art/keeper.ora'))).get('mimetype').length, 16);
    await assert.rejects(buildJob(job, candidate), /already exists/);
    // Release needs every visual item passed with captures, on unchanged runtime files.
    assert.throws(() => checkRelease(candidate), /unfinished/);
    const review = JSON.parse(fs.readFileSync(path.join(candidate, 'qa/visual-review.json'), 'utf8'));
    fs.writeFileSync(path.join(candidate, 'qa/slash.png'), encodePng(character.source));
    review.status = 'pass';
    for (const check of Object.keys(VISUAL_CHECKS)) review.checks[check].status = 'pass';
    review.captures = [{ clip: 'slash', time: 0.294, file: 'qa/slash.png' }];
    fs.writeFileSync(path.join(candidate, 'qa/visual-review.json'), JSON.stringify(review));
    assert.equal(checkRelease(candidate).status, 'passed');
    fs.appendFileSync(path.join(candidate, 'runtime/keeper.atlas'), '\n');
    assert.throws(() => checkRelease(candidate), /changed/);
    // A version 1 job with role cues still builds, as Spine 4.1 unless asked otherwise.
    fs.writeFileSync(
      path.join(job, 'cues.json'),
      JSON.stringify({
        roles: { body: 'torso', head: 'head', arm: 'arm_front', wrist: 'front_hand' },
        clips: [
          { name: 'idle', kind: 'idle' },
          { name: 'greet', kind: 'greet' }
        ]
      })
    );
    fs.writeFileSync(
      path.join(job, 'job.json'),
      JSON.stringify({
        version: 1,
        name: 'keeper',
        art: 'source/character.png',
        motions: 'none.json',
        motionCues: 'cues.json',
        idle: 'idle',
        scale: 0.8,
        partsManifest: 'parts/manifest.json'
      })
    );
    // No official 4.1 runtime here: the 4.1 candidate is built but cannot be released until it is checked with one.
    const old = await buildJob(job, path.join(folder, 'old'));
    assert.equal(old.spine, '4.1.24');
    assert.equal(old.officialRuntime.status, 'pending');
    assert.match(old.officialRuntime.reason, /4.1/);
    assert.deepEqual(old.officialPreview, { missing: 'not checked yet' });
    assert.equal(fs.existsSync(path.join(folder, 'old/preview/official.html')), false);
    assert.throws(() => checkRelease(path.join(folder, 'old')), /official Spine runtime 4.1/);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the preview carries the evaluator as a script that compiles', () => {
  const script = evaluatorScript();
  assert.doesNotMatch(script, /^\s*(?:import|export)\b/m);
  const context = vm.createContext({});
  vm.runInContext(script + '\nglobalThis.ok = typeof MotionForgePose.createRig === "function";', context);
  assert.equal(context.ok, true);
});

test('the Codex plugin and the WorkBuddy Skill come from one source and run without the engine', () => {
  const archives = exportArchives();
  assert.deepEqual([...archives.keys()], ['motionforge-codex-plugin.zip', 'motionforge-workbuddy-skill.zip']);
  assert.deepEqual(
    exportArchives().get('motionforge-codex-plugin.zip'),
    archives.get('motionforge-codex-plugin.zip'),
    'deterministic'
  );
  const codex = readZip(archives.get('motionforge-codex-plugin.zip'));
  const workbuddy = readZip(archives.get('motionforge-workbuddy-skill.zip'));
  const plugin = JSON.parse(Buffer.from(codex.get('motionforge/plugin.json')).toString());
  assert.equal(plugin.name, 'motionforge');
  for (const file of [
    'SKILL.md',
    'references/motion.md',
    'scripts/bin/motionforge.mjs',
    'scripts/lib/pose.mjs',
    'scripts/presets/idle.json',
    'LICENSE',
    'NOTICE'
  ]) {
    assert.ok(codex.has('motionforge/skills/motionforge/' + file), 'codex ' + file);
    assert.ok(workbuddy.has('motionforge/' + file), 'workbuddy ' + file);
  }
  const skill = Buffer.from(workbuddy.get('motionforge/SKILL.md')).toString();
  assert.match(skill, /# MotionForge 角色骨骼动画/, 'WorkBuddy carries the Chinese edition');
  const english = Buffer.from(codex.get('motionforge/skills/motionforge/SKILL.md')).toString();
  assert.match(english, /# MotionForge character animation/, 'Codex carries the English edition');
  assert.ok(![...workbuddy.keys(), ...codex.keys()].some(name => name.endsWith('.zh-CN.md')));
  assert.match(skill, /^---\nname: motionforge\n[\s\S]*display_name: "MotionForge/);
  assert.match(skill, /\(@references\/motion\.md\)/);
  assert.doesNotMatch(skill, /\]\(references\//);
  assert.equal(
    workBuddySkill('---\nname: x\n---\n[a](references/b.md)\n'),
    '---\nname: x\n' + skill.match(/display_name:[\s\S]*?author: "Egret Engine"/)[0] + '\n---\na (@references/b.md)\n'
  );
  // Unpacked alone, the Skill's own script runs with Node and nothing else.
  const folder = temp();
  try {
    for (const [name, data] of codex) {
      const file = path.join(folder, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    }
    const skillDir = path.join(folder, 'motionforge/skills/motionforge');
    const run = spawnSync(process.execPath, ['scripts/bin/motionforge.mjs', 'presets'], {
      cwd: skillDir,
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr);
    // Each preset with what it does.
    assert.deepEqual(
      run.stdout
        .trim()
        .split('\n')
        .map(line => line.split(/\s+/)[0]),
      listPresets()
    );
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
