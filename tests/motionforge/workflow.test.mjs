// SPDX-License-Identifier: Apache-2.0
// What a client meets on the way from art to a released rig, and the places where MotionForge's preview must pose a
// rig exactly as the official Spine runtime does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawCharacter } from '../../tools/motionforge/lib/procedural.mjs';
import { compileMotion } from '../../tools/motionforge/lib/motion.mjs';
import { buildRig } from '../../tools/motionforge/lib/rig.mjs';
import { createRig } from '../../tools/motionforge/lib/pose.mjs';
import { decodePng, encodePng } from '../../tools/motionforge/lib/png.mjs';
import { cutParts } from '../../tools/motionforge/lib/cut.mjs';
import { checkWithOfficialRuntime, loadOfficialRuntime } from '../../tools/motionforge/lib/official.mjs';
import {
  buildJob,
  checkCandidate,
  checkRelease,
  cutJob,
  frameCandidate,
  newJob
} from '../../tools/motionforge/lib/job.mjs';

const character = drawCharacter({ held: 'blade' });
const parts = character.manifest.parts;
const bones = ['root', ...parts.map(part => part.name), 'front_hand'];
const slots = Object.fromEntries(parts.map(part => [part.name, [part.name]]));
const temp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'motionforge-workflow-'));
const official = await loadOfficialRuntime({ target: '4.3', searchFrom: [process.cwd()] });

function rigOf(clips, extra = {}) {
  const motion = compileMotion({ roles: character.roles, clips, ...extra }, { bones, slots, height: 300, facing: 1 });
  return buildRig(character.manifest, file => character.images.get(file), motion, { scale: 1, stem: 's' });
}

/** A job of the sample character's separated layers, with its brief. */
function job(folder, brief, options = {}) {
  const art = path.join(folder, 'art.png');
  fs.writeFileSync(art, encodePng(character.source));
  fs.mkdirSync(path.join(folder, 'layers'));
  for (const [file, image] of character.images) fs.writeFileSync(path.join(folder, 'layers', file), encodePng(image));
  fs.writeFileSync(path.join(folder, 'layers/manifest.json'), JSON.stringify(character.manifest));
  const created = newJob({
    name: 'hero',
    art,
    parts: path.join(folder, 'layers/manifest.json'),
    output: path.join(folder, 'job'),
    ...options
  });
  if (brief)
    fs.writeFileSync(path.join(created, 'motion-brief.json'), JSON.stringify({ roles: character.roles, ...brief }));
  return created;
}

test('before a timeline’s first key the preview shows the setup pose, as the runtime does', () => {
  // An attachment switch from 0.2 s and a rotation from 0.4 s: before them, the rest pose.
  const variant = drawCharacter({ held: 'blade' });
  const head = variant.manifest.parts.find(part => part.name === 'head');
  head.variants = { wink: { ...head, file: 'head-wink.png' } };
  variant.images.set('head-wink.png', variant.images.get(head.file));
  const motion = compileMotion(
    {
      roles: variant.roles,
      clips: [
        { name: 'idle', preset: 'idle', loop: true },
        {
          name: 'cheer',
          duration: 1.2,
          keys: [{ at: 0.6, pose: { arm: { rotate: 40 } } }],
          slots: {
            head: [
              { at: 0.2, attachment: 'wink' },
              { at: 1, attachment: 'head' }
            ]
          }
        }
      ]
    },
    { bones, slots: { ...slots, head: ['head', 'wink'] }, height: 300, facing: 1 }
  );
  const rig = buildRig(variant.manifest, file => variant.images.get(file), motion, { scale: 1, stem: 's' });
  const atlas = rig.files.get('runtime/s.atlas');
  const preview = createRig(rig.skeleton, atlas);
  assert.equal(preview.pose({ animation: 'cheer', time: 0.1 }).draws.find(d => d.slot === 'head').attachment, 'head');
  const result = checkWithOfficialRuntime(official, rig.skeleton, atlas);
  assert.equal(result.status, 'passed', JSON.stringify(result.clips.filter(clip => !clip.passed)));
});

test('a clip of attachment switches only keeps the length the brief gives it, and switch times stay in it', () => {
  const variant = drawCharacter({ held: 'blade' });
  const head = variant.manifest.parts.find(part => part.name === 'head');
  head.variants = { blink: { ...head, file: 'head-blink.png' } };
  variant.images.set('head-blink.png', variant.images.get(head.file));
  const rig = { bones, slots: { ...slots, head: ['head', 'blink'] }, height: 300, facing: 1 };
  const motion = compileMotion(
    {
      roles: variant.roles,
      clips: [
        { name: 'idle', preset: 'idle', loop: true },
        {
          name: 'blink',
          duration: 3,
          loop: true,
          keys: [{ at: 0 }],
          slots: {
            head: [
              { time: 0, attachment: 'head' },
              { time: 0.15, attachment: 'blink' },
              { time: 0.25, attachment: 'head' }
            ]
          }
        }
      ]
    },
    rig
  );
  const built = buildRig(variant.manifest, file => variant.images.get(file), motion, { scale: 1, stem: 's' });
  const blink = createRig(built.skeleton, built.files.get('runtime/s.atlas')).animations.find(a => a.name === 'blink');
  assert.equal(blink.duration, 3);
  assert.throws(
    () =>
      compileMotion(
        {
          roles: variant.roles,
          clips: [{ name: 'idle', duration: 1, keys: [{ at: 0 }], slots: { head: [{ time: 4, attachment: 'blink' }] } }]
        },
        rig
      ),
    /outside the clip/
  );
  assert.throws(
    () => compileMotion({ roles: character.roles, clips: [{ name: 'idle', keys: [{ at: 0.5, events: 'hit' }] }] }, rig),
    /events are a list/
  );
});

test('keys on the 30 Hz sampling grid compare as the runtime stores them', () => {
  const rig = rigOf([
    { name: 'idle', preset: 'idle', loop: true },
    { name: 'hop', duration: 0.6, keys: [{ at: 0.5, pose: { body: { y: 0.05 } }, ease: 'stepped' }] }
  ]);
  const result = checkWithOfficialRuntime(official, rig.skeleton, rig.files.get('runtime/s.atlas'));
  assert.equal(result.status, 'passed', JSON.stringify(result.clips.filter(clip => !clip.passed)));
});

test('atlas pages carry each part’s edge colour into its transparent border', () => {
  const rig = rigOf([{ name: 'idle', preset: 'idle', loop: true }]);
  const page = decodePng(rig.files.get('runtime/s.png'));
  let border = 0,
    black = 0;
  for (let y = 1; y < page.height - 1; y++)
    for (let x = 1; x < page.width - 1; x++) {
      const i = (y * page.width + x) * 4;
      if (page.data[i + 3] !== 0) continue;
      const touches = [-1, 1, -page.width, page.width].some(d => page.data[i + d * 4 + 3] > 0);
      if (!touches) continue;
      border++;
      if (page.data[i] + page.data[i + 1] + page.data[i + 2] === 0) black++;
    }
  assert.ok(border > 100);
  // Only parts drawn in black keep black beside them.
  assert.ok(black / border < 0.5, black + ' of ' + border + ' border texels are black');
});

test('new refuses art without a transparent background, or that is not a PNG', () => {
  const folder = temp();
  try {
    const opaque = { ...character.source, data: Uint8Array.from(character.source.data) };
    for (let i = 3; i < opaque.data.length; i += 4) opaque.data[i] = 255;
    fs.writeFileSync(path.join(folder, 'opaque.png'), encodePng(opaque));
    fs.writeFileSync(path.join(folder, 'art.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    assert.throws(
      () => newJob({ name: 'a', art: path.join(folder, 'opaque.png'), output: path.join(folder, 'a') }),
      /no transparent pixels/
    );
    assert.throws(
      () => newJob({ name: 'b', art: path.join(folder, 'art.jpg'), output: path.join(folder, 'b') }),
      /reads PNG art only/
    );
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a cut plan names the part and field it cannot use', () => {
  const plan = { size: [character.source.width, character.source.height], drawOrder: ['body', 'head'], parts: [] };
  const base = { pivot: [10, 10] };
  assert.throws(
    () =>
      cutParts(character.source, {
        ...plan,
        parts: [
          { name: 'body', ...base, traces: [{}] },
          { name: 'head', parent: 'body', ...base, rectangles: [] }
        ]
      }),
    /first part \(body\).*"traces"/
  );
  assert.throws(
    () =>
      cutParts(character.source, {
        ...plan,
        parts: [
          { name: 'body', ...base },
          { name: 'head', parent: 'body', ...base, polygon: [[1, 2], [3]] }
        ]
      }),
    /polygon of head/
  );
});

test('cut, build, runtime-check, frames and release-check, as a client runs them', async () => {
  const folder = temp();
  try {
    const created = job(folder, {
      clips: [
        { name: 'idle', preset: 'idle', loop: true },
        { name: 'greet', preset: 'greet' }
      ]
    });
    const cut = cutJob(created, path.join(created, 'cut'));
    assert.deepEqual(
      cut.parts,
      character.manifest.parts.map(part => part.name)
    );
    assert.deepEqual(cut.islands, []);
    assert.ok(fs.existsSync(path.join(created, 'cut/ownership.png')));
    // A runtime the user names must be usable, before any work.
    await assert.rejects(
      buildJob(created, path.join(folder, 'x'), { spineRuntime: path.join(folder, 'nowhere') }),
      /cannot check/
    );
    assert.equal(fs.existsSync(path.join(folder, 'x')), false);
    // A 4.1 build without a 4.1 runtime is pending; runtime-check refuses without one too.
    const candidate = path.join(folder, 'build-41');
    const report = await buildJob(created, candidate, { spine: '4.1' });
    assert.equal(report.officialRuntime.status, 'pending');
    await assert.rejects(checkCandidate(candidate), /No official Spine runtime 4.1/);
    assert.throws(() => checkRelease(candidate), /runtime-check/);
    // The 4.3 build is checked, framed and released with a capture.
    const built = path.join(folder, 'build');
    await assert.rejects(
      buildJob(created, path.join(folder, 'build'), {}).then(() => buildJob(created, built)),
      /--output/
    );
    const again = await checkCandidate(built);
    assert.equal(again.officialRuntime.status, 'passed');
    const frames = frameCandidate(built, { clips: ['greet'], frames: 4 });
    assert.equal(frames.file, 'qa/frames-greet.png');
    assert.equal(frames.poses.length, 4);
    const image = decodePng(fs.readFileSync(path.join(built, frames.file)));
    assert.equal(image.width, 4 * 220);
    const review = JSON.parse(fs.readFileSync(path.join(built, 'qa/visual-review.json'), 'utf8'));
    for (const check of Object.values(review.checks)) check.status = 'pass';
    review.status = 'pass';
    review.captures = [{ file: path.join(built, frames.file) }];
    fs.writeFileSync(path.join(built, 'qa/visual-review.json'), JSON.stringify(review));
    assert.throws(() => checkRelease(built), /path inside the candidate/);
    review.captures = [{ file: 'qa/missing.png' }];
    fs.writeFileSync(path.join(built, 'qa/visual-review.json'), JSON.stringify(review));
    assert.throws(() => checkRelease(built), /missing: qa\/missing.png/);
    review.captures = [{ file: frames.file }];
    fs.writeFileSync(path.join(built, 'qa/visual-review.json'), JSON.stringify(review));
    assert.equal(checkRelease(built).status, 'passed');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('hand-written timelines in motion-plan.json are used as written, and may hold their last pose', async () => {
  const folder = temp();
  try {
    const created = job(folder, undefined, { idle: 'stand' });
    const torso = character.roles.body;
    fs.writeFileSync(
      path.join(created, 'motion-plan.json'),
      JSON.stringify({
        holds: ['fall'],
        animations: {
          stand: {
            bones: {
              [torso]: {
                rotate: [
                  { time: 0, value: 0 },
                  { time: 1, value: 0 }
                ]
              }
            }
          },
          fall: {
            bones: {
              root: {
                rotate: [
                  { time: 0, value: 0 },
                  { time: 0.8, value: 80 }
                ]
              }
            }
          }
        }
      })
    );
    const report = await buildJob(created, path.join(folder, 'build'));
    assert.equal(report.motionSource, 'authored');
    assert.equal(report.idle, 'stand');
    // A job's rest clip has the name it was given, and the message says how to give one.
    fs.writeFileSync(path.join(created, 'motion-plan.json'), JSON.stringify({ animations: { fall: {} } }));
    await assert.rejects(buildJob(created, path.join(folder, 'b2')), /no clip named stand.*--idle/);
    fs.writeFileSync(path.join(created, 'motion-plan.json'), '{ "animations": ');
    await assert.rejects(buildJob(created, path.join(folder, 'b3')), /motion-plan\.json: /);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
