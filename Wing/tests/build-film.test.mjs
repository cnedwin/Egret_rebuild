// SPDX-License-Identifier: Apache-2.0
// A build's film (`server/build-film.mjs`): the pictures taken of a game while an agent makes it, each new one taken
// once it is written whole and passed over when it is tiny, blank or nearly the one before; the copy's changed files,
// for the stage's version being made; the bounds of a film and of the films a game keeps; a film that outlives the
// copy and moves into its game; a clip of each step, recorded in a browser and bounded; what the workbench is told of
// it; none of it in an export, a snapshot, a fork or a template; nothing of it that fails or holds up a build: a page
// gone while it records, a film another program holds open, a picture file too large; its pictures developed in a
// worker thread; and the version being made keeping its databases and caches apart from the game's.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import {
  BuildFilm,
  BuildFilms,
  CLIP_SECONDS,
  developPicture,
  FILM_FOLDER,
  hashDistance,
  PictureDeveloper,
  pictureHeader,
  pictureLook,
  watchCopy
} from '../server/build-film.mjs';
import { BuildJobs } from '../server/build-jobs.mjs';
import { exportPlayableHtml, exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { createWingServer } from '../server/index.mjs';
import { findBrowser, recordClip } from '../server/playtest.mjs';
import { cleanWingFolder, WING_OWN_FOLDERS } from '../server/wing-folder.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const browserSkip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to record a clip in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  });
  return dir;
}

/** Sets Wing's home for the test and puts the old one back after it. */
function withHome(t, home) {
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
  });
}

/**
 * A picture of a game, `width` by `height`: blocks of colours chosen by `seed` over a gradient, so that two seeds look
 * different and one seed always looks the same. `touch` changes a few pixels without changing the look.
 */
function picture(seed, { width = 640, height = 360, touch = 0, brighten = 0 } = {}) {
  const rgba = Buffer.alloc(width * height * 4);
  let state = seed * 9301 + 49297;
  const random = () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
  const block = 40;
  const colours = [];
  for (let at = 0; at < Math.ceil(width / block) * Math.ceil(height / block); at++) {
    colours.push([random() * 255, random() * 255, random() * 255]);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colours[Math.floor(y / block) * Math.ceil(width / block) + Math.floor(x / block)];
      const at = (y * width + x) * 4;
      rgba[at] = Math.round(r * 0.8 + (x / width) * 50);
      rgba[at + 1] = Math.round(g * 0.8 + (y / height) * 50);
      rgba[at + 2] = Math.round(b);
      rgba[at + 3] = 255;
    }
  }
  for (let at = 0; at < touch; at++) rgba[(at * 97 * 4) % rgba.length] ^= 0x20;
  // A panel over the lower half: its rows lighter, each in the same order of light and dark.
  for (let at = (height >> 1) * width * 4; brighten && at < rgba.length; at += 4) {
    for (let channel = 0; channel < 3; channel++) rgba[at + channel] = Math.min(255, rgba[at + channel] + brighten);
  }
  return encodeRgbaToPng(width, height, rgba);
}

/** A picture of one colour. */
function blank(width = 640, height = 360) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let at = 0; at < rgba.length; at += 4) rgba.set([24, 32, 40, 255], at);
  return encodeRgbaToPng(width, height, rgba);
}

/** The bytes of a JPEG of `width` by `height` that holds next to nothing: its header and a little filler. */
function emptyJpeg(width, height, filler = 600) {
  const frame = Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01
  ]);
  return Buffer.concat([frame, Buffer.alloc(filler, 0x55), Buffer.from([0xff, 0xd9])]);
}

function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

test('a picture is read by its header, and two looks are compared by their hashes', () => {
  assert.deepEqual(pictureHeader(picture(1, { width: 300, height: 200 })), { kind: 'png', width: 300, height: 200 });
  assert.deepEqual(pictureHeader(emptyJpeg(1280, 720)), { kind: 'jpeg', width: 1280, height: 720 });
  // A WebP with its canvas in an extended header, 1024 × 576.
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0, 'ascii');
  webp.writeUInt32LE(32, 4);
  webp.write('WEBPVP8X', 8, 'ascii');
  webp.writeUIntLE(1023, 24, 3);
  webp.writeUIntLE(575, 27, 3);
  assert.deepEqual(pictureHeader(webp), { kind: 'webp', width: 1024, height: 576 });
  assert.equal(pictureHeader(Buffer.from('not a picture at all, only words')), null);

  // Black then white: wholly opaque, and its grey levels vary as much as they can.
  const look = pictureLook({ width: 2, height: 1, rgba: Buffer.from([0, 0, 0, 255, 255, 255, 255, 255]) });
  assert.equal(look.cover, 1);
  assert.ok(look.spread > 100);
  assert.match(look.hash, /^[0-9a-f]{16}$/);
  assert.equal(hashDistance('0000000000000000', 'ffffffffffffffff'), 64);
  assert.equal(hashDistance('00000000000000f0', '0000000000000000'), 4);
});

test('motion details keep a distinct caption from their four wide shots', async t => {
  const film = new BuildFilm(tempDir(t, 'motion'), { build: { id: 'build-focus-0001', title: '动作' } });
  const detail = await film.take(picture(1), { at: 1000, source: 'playtest', name: '8-motion-focus.png' });
  const wide = await film.take(picture(3), { at: 8000, source: 'playtest', name: '8-motion.png' });
  assert.equal(detail.taken.caption, 'Wing 试玩：角色动作局部');
  assert.equal(wide.taken.caption, 'Wing 试玩：连续四个瞬间');
});

test('the film takes a new picture and passes over the tiny, the blank, the same and the nearly the same', async t => {
  const dir = tempDir(t, 'film');
  const film = new BuildFilm(dir, { build: { id: 'build-take-0001', title: '试拍' } });
  const first = await film.take(picture(1), {
    at: 1000,
    step: 2,
    caption: 'AI 在核对：第二关的门开了没有',
    source: 'agent'
  });
  assert.ok(first.taken, JSON.stringify(first));
  assert.equal(first.taken.step, 2);
  assert.equal(first.taken.caption, 'AI 在核对：第二关的门开了没有');
  // A full copy and a thumbnail, at most 320 pixels on its longer side.
  assert.ok(fs.existsSync(path.join(dir, first.taken.full)));
  const thumb = fs.readFileSync(path.join(dir, first.taken.thumb));
  assert.deepEqual(pictureHeader(thumb), { kind: 'jpeg', width: 320, height: 180 });

  assert.deepEqual(await film.take(picture(1), { at: 2000 }), { skipped: 'same' });
  assert.deepEqual(await film.take(picture(1, { touch: 40 }), { at: 3000 }), { skipped: 'similar' });
  // The same screen with a panel over it has a hash close to the first, and is a new picture all the same.
  const panel = await film.take(picture(1, { brighten: 60 }), { at: 3500, step: 2 });
  assert.ok(panel.taken, JSON.stringify(panel));
  assert.deepEqual(await film.take(picture(2, { width: 120, height: 400 }), { at: 4000 }), { skipped: 'tiny' });
  assert.deepEqual(await film.take(blank(), { at: 5000 }), { skipped: 'blank' });
  assert.deepEqual(await film.take(emptyJpeg(960, 540), { at: 6000 }), { skipped: 'blank' });
  assert.deepEqual(await film.take(Buffer.from('a log line, not a picture'), { at: 7000 }), { skipped: 'unknown' });

  // A playtest's picture is told by what it shows.
  const second = await film.take(picture(3), { at: 8000, step: 2, source: 'playtest', name: '2-playing.png' });
  assert.equal(second.taken.caption, 'Wing 试玩：操作中');
  assert.deepEqual(
    film.pictures.map(entry => entry.n),
    [1, 2, 3]
  );
  assert.deepEqual(film.index.skipped, { same: 1, similar: 1, tiny: 1, blank: 2, unknown: 1 });
  // The index is kept with the pictures, and read again; what tells pictures apart stays out of the summary.
  const again = new BuildFilm(dir);
  assert.equal(again.pictures.length, 3);
  assert.equal(again.summary().count, 3);
  assert.equal(again.summary().recent.at(-1).n, 3);
  for (const field of ['digest', 'hash', 'grid', 'bytes']) assert.equal(field in again.summary().recent[0], false);
});

test('the copy is watched: a new picture once it is written whole, not what was there; the changed files told', async t => {
  const copy = tempDir(t, 'copy');
  write(path.join(copy, 'src', 'main.ts'), 'export const a = 1;\n');
  write(path.join(copy, 'tables.json'), '{}');
  write(path.join(copy, '.wing', 'scratch', 'before.png'), picture(10));
  let clock = 10_000;
  let told = 0;
  const taken = [];
  const watch = watchCopy(copy, {
    take: async (bytes, { name, source }) => taken.push({ name, source, size: bytes.length }),
    onChange: () => told++,
    watch: false,
    everyMs: 60_000,
    settleMs: 800,
    now: () => clock
  });
  t.after(() => watch.stop());
  // A picture the agent is still writing is not taken: its size changes between two looks.
  const shot = path.join(copy, '.wing', 'scratch', 'check-1.png');
  write(shot, picture(11).subarray(0, 500));
  await watch.scan();
  clock += 1000;
  write(shot, picture(11));
  await watch.scan();
  assert.equal(taken.length, 0);
  clock += 1000;
  await watch.scan();
  assert.deepEqual(taken, [{ name: 'check-1.png', source: 'agent', size: picture(11).length }]);
  // Written again under the same name, it is a new picture.
  clock += 1000;
  write(shot, picture(12));
  fs.utimesSync(shot, new Date(clock), new Date(clock));
  await watch.scan();
  clock += 1000;
  await watch.scan();
  assert.equal(taken.length, 2);
  // Wing's playtest pictures are taken as playtest pictures; a script is not a picture.
  write(path.join(copy, '.wing', 'studio', 'playtest', 'step-1', '1-opening.png'), picture(13));
  write(path.join(copy, '.wing', 'scratch', 'look.mjs'), 'console.log(1)\n');
  // The game's own files changed: two of them, one removed.
  clock += 1000;
  write(path.join(copy, 'src', 'main.ts'), 'export const a = 2;\n');
  write(path.join(copy, 'assets', 'hero.png'), picture(14));
  fs.rmSync(path.join(copy, 'tables.json'));
  await watch.scan();
  assert.equal(watch.changes().length, 3);
  // Told once, when the look found them.
  assert.equal(told, 1);
  assert.ok(watch.changes().every(at => at === clock));
  // The last look takes what is there at once, so that the copy may go right after.
  await watch.stop();
  assert.deepEqual(
    taken.map(entry => [entry.name, entry.source]),
    [
      ['check-1.png', 'agent'],
      ['check-1.png', 'agent'],
      ['1-opening.png', 'playtest']
    ]
  );
});

test('a film keeps within its bounds: the pictures closest together go, never the first of a step or the last', async t => {
  const dir = tempDir(t, 'film-bounds');
  const film = new BuildFilm(dir, { limits: { pictures: 5 } });
  const times = [0, 1000, 1500, 60_000, 61_000, 62_000, 200_000, 400_000];
  for (const [index, at] of times.entries()) {
    const result = await film.take(picture(20 + index), { at, step: index < 3 ? 1 : 2 });
    assert.ok(result.taken, `${index} ${JSON.stringify(result)}`);
  }
  assert.equal(film.pictures.length, 5);
  assert.equal(film.pictures[0].at, 0);
  assert.equal(film.pictures.at(-1).at, 400_000);
  // The first picture of step 2 stays.
  assert.ok(film.pictures.some(entry => entry.at === 60_000));
  assert.equal(film.index.skipped.thinned, 3);
  // The files of those let go are gone with them.
  const kept = new Set(film.pictures.flatMap(entry => [entry.full, entry.thumb]));
  const files = ['p', 't'].flatMap(folder => fs.readdirSync(path.join(dir, folder)).map(name => `${folder}/${name}`));
  assert.deepEqual(files.sort(), [...kept].sort());

  // Bytes bound it too.
  const small = new BuildFilm(tempDir(t, 'film-bytes'), { limits: { bytes: 1 } });
  for (let index = 0; index < 4; index++) await small.take(picture(40 + index), { at: index * 1000 });
  assert.equal(small.pictures.length, 2);

  // A clip larger than a clip may be, one past what a film's clips may hold, and a second of a step are refused.
  const clips = new BuildFilm(tempDir(t, 'film-clips'), { limits: { clipBytes: 1000, clipsBytes: 1500 } });
  const clipFile = (step, size) => {
    const file = path.join(clips.dir, 'c', `step-${step}.webm`);
    write(file, Buffer.alloc(size, 1));
    write(file.replace(/webm$/, 'jpg'), Buffer.alloc(10, 2));
    return { file, poster: file.replace(/webm$/, 'jpg') };
  };
  assert.deepEqual(clips.clip({ step: 1, ...clipFile(1, 2000) }), { skipped: 'clip-large' });
  assert.equal(fs.existsSync(path.join(clips.dir, 'c', 'step-1.webm')), false);
  assert.ok(clips.clip({ step: 1, title: '湖岸第一剑', ...clipFile(1, 900) }).taken);
  assert.deepEqual(clips.clip({ step: 1, ...clipFile(1, 100) }), { skipped: 'clip-recorded' });
  assert.deepEqual(clips.clip({ step: 2, ...clipFile(2, 900) }), { skipped: 'clip-full' });
  assert.deepEqual(
    clips.clips.map(entry => [entry.step, entry.title, entry.file, entry.poster]),
    [[1, '湖岸第一剑', 'c/step-1.webm', 'c/step-1.jpg']]
  );
});

/** A running build as Wing keeps it, at step `index` of three, with what its agent last said. */
function runningJob(id, { projectId = null, index = 2, note = '正在接上第二关的门' } = {}) {
  return {
    id,
    kind: projectId ? 'edit' : 'create',
    title: '拾贝',
    projectId,
    state: 'running',
    startedAt: Date.now() - 600_000,
    detail: '',
    notes: [{ at: Date.now(), text: note }],
    milestone: {
      index,
      total: 3,
      through: 3,
      titles: ['海湾与拾贝', '潮汐', '结局'],
      begun: { 1: Date.now() - 600_000, 2: Date.now() - 240_000 },
      said: { 2: '加了涨潮和退潮' }
    }
  };
}

test('a film outlives the copy, moves into its game when the build ends, and a game keeps its last five', async t => {
  const home = tempDir(t, 'film-home');
  const game = tempDir(t, 'film-game');
  const copy = tempDir(t, 'film-copy');
  const changed = [];
  const films = new BuildFilms({
    home,
    projectDir: id => (id === 'shell-bay' ? game : null),
    onChange: job => changed.push(job.id)
  });
  const job = runningJob('build-shell-0001', { projectId: 'shell-bay' });
  const stop = films.watch(job, { studioId: 'studio-abc123', dir: copy });
  // While watched, the build is told with its copy and its film.
  let told = films.describe(job);
  assert.equal(told.studioId, 'studio-abc123');
  assert.deepEqual(told.draft, { changes: [] });
  assert.equal(told.film.count, 0);
  write(path.join(copy, '.wing', 'scratch', 'shot.png'), picture(50));
  // The build ends while its copy is still watched: its film waits for the watch to end.
  films.settle({ ...job, state: 'done', endedAt: Date.now() });
  await stop();
  fs.rmSync(copy, { recursive: true, force: true });
  const moved = path.join(game, '.wing', FILM_FOLDER, job.id);
  assert.ok(fs.existsSync(path.join(moved, 'index.json')));
  assert.equal(fs.existsSync(path.join(home, 'films', job.id)), false);
  const kept = JSON.parse(fs.readFileSync(path.join(moved, 'index.json'), 'utf8'));
  assert.equal(kept.pictures.length, 1);
  assert.equal(kept.pictures[0].step, 2);
  assert.equal(kept.pictures[0].caption, '正在接上第二关的门');
  assert.equal(kept.titles[2], '潮汐');
  assert.equal(kept.build.state, 'done');
  assert.ok(kept.build.endedAt);
  assert.ok(changed.includes(job.id));
  told = films.describe({ ...job, state: 'done' });
  assert.equal(told.studioId, '');
  assert.equal(told.film.count, 1);
  assert.equal(films.locate(job.id, 'shell-bay'), moved);
  assert.equal(films.whole(job.id, 'shell-bay').pictures.length, 1);
  assert.equal(films.locate('../../etc', 'shell-bay'), null);

  // Cleaning the game's .wing/ keeps its films and takes the agent's scratch work.
  write(path.join(game, '.wing', 'scratch', 'left.png'), picture(51));
  cleanWingFolder(game);
  assert.ok(WING_OWN_FOLDERS.includes(FILM_FOLDER));
  assert.ok(fs.existsSync(path.join(moved, 'index.json')));
  assert.equal(fs.existsSync(path.join(game, '.wing', 'scratch')), false);

  // Five more builds of the game: the oldest film goes.
  for (let at = 2; at <= 6; at++) {
    const next = { ...runningJob(`build-shell-000${at}`, { projectId: 'shell-bay' }), startedAt: Date.now() + at };
    await films.film(next).take(picture(60 + at), { at: Date.now() });
    films.settle({ ...next, state: 'done', endedAt: Date.now() });
  }
  const names = fs.readdirSync(path.join(game, '.wing', FILM_FOLDER)).sort();
  assert.equal(names.length, 5);
  assert.equal(names.includes(job.id), false);

  // A build that made no game keeps its film in Wing's home.
  const lost = runningJob('build-lost-0001');
  await films.film(lost).take(picture(70));
  films.settle({ ...lost, state: 'failed', endedAt: Date.now() });
  assert.ok(fs.existsSync(path.join(home, 'films', lost.id, 'index.json')));
  assert.equal(films.describe({ ...lost, state: 'failed' }).film.count, 1);
});

test('each step records one clip, with its title, what it added and how long it took', t => {
  const home = tempDir(t, 'film-clip-home');
  const films = new BuildFilms({ home });
  const job = runningJob('build-clip-0001');
  const plan = films.planClip(job);
  assert.equal(plan.seconds, CLIP_SECONDS);
  assert.match(plan.file.split(path.sep).join('/'), /films\/build-clip-0001\/c\/step-2\.webm$/);
  // A second playtest of the same step while the first records does not record.
  assert.equal(films.planClip(job), null);
  write(plan.file, Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]));
  write(plan.poster, picture(80));
  const kept = plan.done({ seconds: 8, start: 1.25, width: 960, height: 540 });
  assert.equal(kept.taken.step, 2);
  assert.equal(kept.taken.title, '潮汐');
  assert.equal(kept.taken.said, '加了涨潮和退潮');
  assert.equal(kept.taken.minutes, 4);
  assert.equal(kept.taken.start, 1.25);
  // The step has its clip: later playtests of it record none.
  assert.equal(films.planClip(job), null);
  // A recording that did not come leaves nothing.
  const next = { ...job, milestone: { ...job.milestone, index: 3 } };
  const missed = films.planClip(next);
  missed.done({ skipped: '游戏没有启动' });
  assert.equal(fs.existsSync(missed.file), false);
  assert.deepEqual(
    films.describe(job).film.clips.map(clip => clip.step),
    [2]
  );
});

test('a clip of the game playing itself is recorded in a browser, as a WebM with a poster', {
  skip: browserSkip
}, async t => {
  const home = tempDir(t, 'clip-home');
  withHome(t, home);
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const out = tempDir(t, 'clip-out');
  const url = `${app.orchestrator.previewOrigin}/stage.html?project=catch-the-moon`;
  // The game's canvas recorded in the page, which every Chromium can, and Playwright's recording where it can.
  for (const by of ['canvas', null]) {
    const file = path.join(out, `${by || 'any'}.webm`);
    const poster = path.join(out, `${by || 'any'}.jpg`);
    const made = await recordClip(browser, { url, width: 640, height: 360, seconds: 2, file, poster, by });
    assert.ok(!made.skipped, JSON.stringify(made));
    assert.ok(['canvas', 'video'].includes(made.by));
    assert.equal(made.seconds, 2);
    const bytes = fs.readFileSync(file);
    // A WebM begins with its EBML header.
    assert.deepEqual([...bytes.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
    assert.ok(bytes.length > 2000 && bytes.length < 6 * 1024 * 1024, String(bytes.length));
    assert.equal(pictureHeader(fs.readFileSync(poster)).kind, 'jpeg');
  }
});

test('the workbench is told of a build with its film, its copy and each step’s start and what it added', () => {
  const told = { studioId: 'studio-told01', draft: { changes: [5] }, film: { count: 3, recent: [], clips: [] } };
  const jobs = new BuildJobs({ extend: job => (job.kind === 'create' ? told : {}) });
  let now = 1000;
  jobs.now = () => now;
  const job = jobs.start({ kind: 'create', title: '拾贝' });
  jobs.apply(job, { phase: 'milestone', milestone: 1, milestones: ['海湾', '潮汐'], through: 2 });
  now = 5000;
  jobs.apply(job, { phase: 'step-done', stepDone: { index: 1, said: '✅ 海湾可以走了' } });
  jobs.apply(job, { phase: 'milestone', milestone: 2, milestones: ['海湾', '潮汐'], through: 2 });
  now = 9000;
  jobs.apply(job, { phase: 'milestone', milestone: 2, milestones: ['海湾', '潮汐'], through: 2 });
  const snapshot = jobs.get(job.id);
  assert.equal(snapshot.studioId, 'studio-told01');
  assert.deepEqual(snapshot.draft, { changes: [5] });
  assert.equal(snapshot.film.count, 3);
  // A step's start is when it was first reported, and what it added has no picture characters.
  assert.deepEqual(snapshot.milestone.begun, { 1: 1000, 2: 5000 });
  assert.deepEqual(snapshot.milestone.said, { 1: '海湾可以走了' });
  // A new game being made is told with its stage's size, and nothing else of where its work lies.
  assert.equal(snapshot.stageSize, null);
  job.checkpoint = { kind: 'create', dir: '/somewhere/studio-told01', width: 450, height: 800 };
  const held = jobs.get(job.id);
  assert.deepEqual(held.stageSize, { width: 450, height: 800 });
  assert.doesNotMatch(JSON.stringify(held), /somewhere/);
  // A build of another kind has no film to tell.
  const edit = jobs.start({ kind: 'edit', projectId: 'p1', title: '改' });
  const plain = jobs.get(edit.id);
  assert.equal(plain.studioId, '');
  assert.equal(plain.film, null);
  assert.equal(plain.draft, null);
});

test('the film is served to the workbench, a clip by ranges, and nothing outside it', async t => {
  const home = tempDir(t, 'film-routes');
  withHome(t, home);
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(() => app.close());
  const job = app.jobs.start({ kind: 'edit', projectId: 'catch-the-moon', title: '加一颗星' });
  const live = app.jobs.jobs.get(job.id);
  const film = app.films.film(live);
  const { taken } = await film.take(picture(90), { at: Date.now(), caption: '看第一颗星' });
  write(path.join(film.dir, 'c', 'step-0.webm'), Buffer.alloc(5000, 7));
  write(path.join(film.dir, 'c', 'step-0.jpg'), Buffer.alloc(50, 8));
  film.clip({ step: 0, file: path.join(film.dir, 'c', 'step-0.webm'), poster: path.join(film.dir, 'c', 'step-0.jpg') });

  const whole = await (await fetch(`${app.url}/api/builds/${job.id}/film`)).json();
  assert.equal(whole.projectId, 'catch-the-moon');
  assert.equal(whole.pictures[0].caption, '看第一颗星');
  assert.equal(whole.clips.length, 1);
  assert.equal('folder' in whole, false);
  const full = await fetch(`${app.url}/api/builds/${job.id}/film/${taken.full}`);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'image/png');
  const part = await fetch(`${app.url}/api/builds/${job.id}/film/c/step-0.webm`, {
    headers: { Range: 'bytes=100-199' }
  });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 100-199/5000');
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  // The snapshot of the build carries the film's summary.
  const listed = (await (await fetch(`${app.url}/api/builds`)).json()).running.find(build => build.id === job.id);
  assert.equal(listed.film.count, 1);
  assert.equal(listed.film.clips[0].file, 'c/step-0.webm');

  // Its index, a folder outside it and a build with no film are not served.
  assert.equal((await fetch(`${app.url}/api/builds/${job.id}/film/p/index.json`)).status, 404);
  const outside = await fetch(`${app.url}/api/builds/${job.id}/film/x/0001.png`);
  assert.doesNotMatch(outside.headers.get('content-type') || '', /^image\//);
  assert.equal((await fetch(`${app.url}/api/builds/${job.id}/film/p/..%2F..%2Fbuilds.json`)).status >= 400, true);
  assert.equal((await fetch(`${app.url}/api/builds/no-such-build-1/film`)).status, 404);
  // Nor is it to another site's page.
  const foreign = await fetch(`${app.url}/api/builds/${job.id}/film/${taken.full}`, {
    headers: { 'Sec-Fetch-Site': 'cross-site' }
  });
  assert.equal(foreign.status, 403);

  // Once the build ends its film is in the game, and still served, by the game's name when Wing forgets the build.
  await app.jobs.run(app.jobs.jobs.get(job.id), async () => ({}));
  const moved = path.join(gamesRoot, 'catch-the-moon', '.wing', FILM_FOLDER, job.id, 'index.json');
  const workspace = new WorkspaceManager({ templatesRoot: gamesRoot, protectTemplates: false });
  const dir = workspace.resolveProject('catch-the-moon').dir;
  assert.ok(fs.existsSync(path.join(dir, '.wing', FILM_FOLDER, job.id, 'index.json')), moved);
  app.jobs.jobs.delete(job.id);
  assert.equal((await fetch(`${app.url}/api/builds/${job.id}/film`)).status, 404);
  const found = await fetch(`${app.url}/api/builds/${job.id}/film?project=catch-the-moon`);
  assert.equal(found.status, 200);
  assert.equal((await found.json()).pictures.length, 1);
});

test('a film never ships: not in an export, a snapshot of the hub, a fork or a template', async t => {
  const home = tempDir(t, 'film-ships');
  withHome(t, home);
  const projectDir = path.join(home, 'projects', 'catch-the-moon');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), projectDir, { recursive: true });
  const filmDir = path.join(projectDir, '.wing', FILM_FOLDER, 'build-ships-0001');
  const film = new BuildFilm(filmDir);
  await film.take(picture(95), { caption: '一个秘密的画面' });
  write(path.join(filmDir, 'c', 'step-1.webm'), Buffer.alloc(400, 3));
  const options = {
    projectDir,
    vendorDir: path.join(wingDir, 'vendor'),
    sdkPath: path.join(wingDir, 'public/runtime/wing-sdk.mjs')
  };
  for (const archive of [await exportProjectSourceZip(options), exportWechatMiniGameZip(options)].map(data =>
    unzipSync(data)
  )) {
    assert.deepEqual(
      Object.keys(archive).filter(name => /film|step-1\.webm|0001\.(png|jpg)/.test(name)),
      []
    );
  }
  const html = await exportPlayableHtml(options);
  assert.doesNotMatch(html, /一个秘密的画面|step-1\.webm|\.wing\/film/);

  // The hub's snapshots leave the films out, and keep the game.
  fs.mkdirSync(path.join(home, 'games'), { recursive: true });
  const workspace = new WorkspaceManager({ templatesRoot: path.join(home, 'games'), protectTemplates: false });
  assert.equal(workspace.resolveProject('catch-the-moon').dir, path.resolve(projectDir));
  const saved = workspace.saveSnapshotBackup('catch-the-moon', 'test');
  const zip = unzipSync(fs.readFileSync(path.join(projectDir, '.wing', 'backups', saved.fileName)));
  assert.ok(Object.keys(zip).includes('game.mjs'));
  assert.deepEqual(
    Object.keys(zip).filter(name => name.startsWith('.wing/film')),
    []
  );

  // A fork is a game of its own: it takes the game and what Wing keeps of it, and none of the original's films.
  write(path.join(projectDir, '.wing', 'journal.md'), '# 日志\n');
  const forked = workspace.forkProject({ sourceId: 'catch-the-moon' });
  const forkDir = workspace.resolveProject(forked.id).dir;
  assert.notEqual(path.resolve(forkDir), path.resolve(projectDir));
  assert.ok(fs.existsSync(path.join(forkDir, 'game.mjs')));
  assert.ok(fs.existsSync(path.join(forkDir, '.wing', 'journal.md')));
  assert.equal(fs.existsSync(path.join(forkDir, '.wing', FILM_FOLDER)), false);
  assert.ok(fs.existsSync(path.join(filmDir, 'index.json')));
});

/** Records the rejections no code handled while a test runs. */
function unhandledRejections(t) {
  const seen = [];
  const note = reason => seen.push(String(reason?.message || reason));
  process.on('unhandledRejection', note);
  t.after(() => process.off('unhandledRejection', note));
  return seen;
}

/**
 * A browser whose stage starts, and whose page then goes away while the game's canvas is recorded, as when its renderer
 * crashes or the browser ends: the recording rejects a moment after the wait for the poster does. With `hang`, the
 * page stays, and its recording never ends.
 */
function vanishingBrowser({ hang = false } = {}) {
  const closed = () => new Error('page.evaluate: Target page, context or browser has been closed');
  const later = (ms, error) =>
    new Promise((resolve, reject) => setTimeout(() => (error ? reject(error) : resolve()), ms));
  let evaluations = 0;
  const page = {
    setDefaultTimeout() {},
    goto: async () => {},
    waitForFunction: async () => {},
    // The first asks for the stage's boot error; the second records.
    evaluate: async () => {
      if (++evaluations === 1) return '';
      return hang ? new Promise(() => {}) : later(60, closed());
    },
    waitForTimeout: ms =>
      later(evaluations < 2 || hang ? Math.min(ms, 5) : 10, evaluations < 2 || hang ? null : closed()),
    screenshot: async () => {},
    close: async () => {}
  };
  return { newPage: async () => page };
}

test('a recording whose page goes away loses its clip, and leaves nothing unhandled to fail the build', async t => {
  const unhandled = unhandledRejections(t);
  const out = tempDir(t, 'clip-gone');
  const clip = { width: 320, height: 180, seconds: 2, file: path.join(out, 'c.webm'), poster: path.join(out, 'c.jpg') };
  const url = 'http://127.0.0.1:9/stage.html?project=x';
  const made = await recordClip(vanishingBrowser(), { url, ...clip, by: 'canvas', timeoutMs: 1000 });
  assert.match(made.skipped ?? '', /closed/);
  // The recording the page took with it rejects after the clip was given up; that is handled all the same.
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(unhandled, []);
  assert.equal(fs.existsSync(clip.file), false);

  // A recording that never ends is given up within its time, and the playtest goes on.
  const started = Date.now();
  const hung = await recordClip(vanishingBrowser({ hang: true }), { url, ...clip, by: 'canvas', timeoutMs: 300 });
  assert.match(hung.skipped ?? '', /时限/);
  assert.ok(Date.now() - started < 10_000);
  assert.deepEqual(unhandled, []);
});

test('a recording whose page closes in a browser loses its clip, and leaves nothing unhandled', {
  skip: browserSkip
}, async t => {
  const unhandled = unhandledRejections(t);
  const home = tempDir(t, 'clip-closed-home');
  withHome(t, home);
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  // The page the recorder opens goes away two seconds in, while it records.
  const closing = {
    newPage: async options => {
      const page = await browser.newPage(options);
      page.once('load', () => setTimeout(() => page.close().catch(() => {}), 2000));
      return page;
    }
  };
  const out = tempDir(t, 'clip-closed');
  const file = path.join(out, 'c.webm');
  const url = `${app.orchestrator.previewOrigin}/stage.html?project=catch-the-moon`;
  const made = await recordClip(closing, {
    url,
    width: 640,
    height: 360,
    seconds: 8,
    file,
    poster: path.join(out, 'c.jpg'),
    by: 'canvas'
  });
  assert.ok(made.skipped, JSON.stringify(made));
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.deepEqual(unhandled, []);
  assert.equal(fs.existsSync(file), false);
});

/** Eight films of builds that made no game in Wing's home, the oldest first. Returns their folders. */
function homelessFilms(home) {
  return Array.from({ length: 8 }, (_, at) => {
    const dir = path.join(home, 'films', `build-old-000${at + 1}`);
    write(
      path.join(dir, 'index.json'),
      JSON.stringify({ version: 1, build: { startedAt: 1000 * (at + 1) }, pictures: [], clips: [] })
    );
    write(path.join(dir, 'p', '0001.png'), Buffer.alloc(64, 1));
    return dir;
  });
}

test('a film another program holds open is left for later: Wing starts and tells a build that ended all the same', async t => {
  const home = tempDir(t, 'film-held');
  withHome(t, home);
  const [held, second] = homelessFilms(home);
  // An image viewer has a picture of the oldest film open: on Windows it cannot be removed, nor its folder.
  const rmSync = fs.rmSync;
  const tried = [];
  t.mock.method(fs, 'rmSync', (target, options) => {
    if (path.resolve(String(target)).startsWith(held)) {
      tried.push(target);
      throw Object.assign(new Error(`EPERM: operation not permitted, rmdir '${target}'`), { code: 'EPERM' });
    }
    return rmSync(target, options);
  });
  const films = new BuildFilms({ home });
  films.settle({ id: 'build-new-0009', state: 'failed', projectId: null, endedAt: Date.now() });
  // Six are kept: the next oldest went, the one held stays for a later look, and is not tried again at once.
  assert.equal(fs.existsSync(second), false);
  assert.ok(fs.existsSync(held));
  assert.equal(tried.length, 1);
  films.settle({ id: 'build-new-0010', state: 'failed', projectId: null, endedAt: Date.now() });
  assert.equal(tried.length, 1);

  // Wing settles every recent build as it starts: the film held does not keep it from starting.
  write(
    path.join(home, 'builds.json'),
    JSON.stringify({
      builds: [
        { id: 'build-new-0011', kind: 'create', state: 'failed', startedAt: 9000, endedAt: 9500, notes: [], stages: {} }
      ]
    })
  );
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(() => app.close());
  assert.equal(tried.length, 2);

  // A build that ends is told to the workbench even when its film cannot be settled at all.
  t.mock.method(app.films, 'settle', () => {
    throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  });
  const { WebSocket } = await import('ws');
  const socket = new WebSocket(app.url.replace(/^http/, 'ws') + '/ws', { origin: app.url });
  t.after(() => socket.terminate());
  await once(socket, 'open');
  const job = app.jobs.start({ kind: 'edit', projectId: 'catch-the-moon', title: '加一颗星' });
  const told = new Promise(resolve =>
    socket.on('message', data => {
      const message = JSON.parse(String(data));
      if (message.event === 'build-updated' && message.build?.id === job.id && message.build.state === 'done') {
        resolve(message.build);
      }
    })
  );
  await app.jobs.run(app.jobs.jobs.get(job.id), async () => ({}));
  const build = await Promise.race([told, new Promise(resolve => setTimeout(() => resolve(null), 5000))]);
  assert.equal(build?.state, 'done');
});

test('a film a program really holds open on Windows is left for later, and Wing starts', {
  skip: process.platform !== 'win32' && 'Only Windows keeps a file another program holds open from being removed'
}, async t => {
  const home = tempDir(t, 'film-locked');
  withHome(t, home);
  const [held, second] = homelessFilms(home);
  // The oldest film's index is held open, sharing reading only: it is read, and it cannot be removed.
  const locked = path.join(held, 'index.json');
  const holder = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$f = [System.IO.File]::Open('${locked}', 'Open', 'Read', 'Read'); Write-Output 'held'; Start-Sleep -Seconds 60; $f.Close()`
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  const released = once(holder, 'exit');
  await new Promise((resolve, reject) => {
    holder.stdout.on('data', data => String(data).includes('held') && resolve());
    holder.on('exit', () => reject(new Error('the file could not be held open')));
  });
  try {
    const films = new BuildFilms({ home });
    assert.doesNotThrow(() =>
      films.settle({ id: 'build-new-0009', state: 'failed', projectId: null, endedAt: Date.now() })
    );
    assert.equal(fs.existsSync(second), false);
    assert.ok(fs.existsSync(locked));
    // Wing settles every recent build as it starts, the film held still the oldest.
    write(
      path.join(home, 'builds.json'),
      JSON.stringify({
        builds: [
          {
            id: 'build-new-0011',
            kind: 'create',
            state: 'failed',
            startedAt: 9000,
            endedAt: 9500,
            notes: [],
            stages: {}
          }
        ]
      })
    );
    const gamesRoot = path.join(home, 'games');
    fs.mkdirSync(gamesRoot, { recursive: true });
    const app = await createWingServer({ gamesRoot, port: 0 });
    await app.close();
    assert.ok(fs.existsSync(locked));
  } finally {
    holder.kill();
    await released;
  }
});

test('a picture file larger than a film takes is passed over by its size, never read', async t => {
  const copy = tempDir(t, 'copy-large');
  const scratch = path.join(copy, '.wing', 'scratch');
  fs.mkdirSync(scratch, { recursive: true });
  let clock = 10_000;
  const handed = [];
  const watch = watchCopy(copy, {
    take: async (bytes, { name }) => handed.push([name, bytes === null ? null : bytes.length]),
    watch: false,
    everyMs: 60_000,
    settleMs: 800,
    largest: 4096,
    now: () => clock
  });
  t.after(() => watch.stop());
  // What is opened to be read, of the copy's pictures.
  const opened = [];
  for (const name of ['openSync', 'readFileSync']) {
    const original = fs[name];
    t.mock.method(fs, name, (file, flags, ...rest) => {
      const reading = name === 'readFileSync' || flags === undefined || flags === 'r';
      if (reading && String(file).startsWith(scratch)) opened.push(path.basename(String(file)));
      return original(file, flags, ...rest);
    });
  }
  write(path.join(scratch, 'big.png'), Buffer.alloc(5000, 1));
  write(path.join(scratch, 'small.png'), Buffer.alloc(1000, 2));
  await watch.scan();
  clock += 1000;
  await watch.scan();
  // The last look reads every new picture at once, but one too large.
  write(path.join(scratch, 'huge.png'), Buffer.alloc(9000, 3));
  await watch.stop();
  assert.deepEqual(handed, [
    ['big.png', null],
    ['small.png', 1000],
    ['huge.png', null]
  ]);
  assert.deepEqual(
    opened.filter(name => name !== 'small.png'),
    []
  );

  // The film counts such a file as one too large.
  const film = new BuildFilm(tempDir(t, 'film-large'));
  assert.deepEqual(await film.take(null, { name: 'big.png' }), { skipped: 'large' });
});

/** A picture of noise, `width` by `height`, which a PNG holds in about four bytes a pixel, as a playtest's does. */
function noisy(seed, width = 960, height = 540) {
  const rgba = Buffer.alloc(width * height * 4);
  let state = seed * 2654435761;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      state = (state * 1103515245 + 12345) >>> 0;
      rgba[at] = ((x * seed) ^ y) & 255;
      rgba[at + 1] = (y * 3 + (state & 15)) & 255;
      rgba[at + 2] = ((x + y) * seed + (state >> 8)) & 255;
      rgba[at + 3] = 255;
    }
  }
  return encodeRgbaToPng(width, height, rgba);
}

/** What a development comes to, its pictures told by their lengths and digests, to be compared. */
function plain(result) {
  const told = bytes => (bytes ? `${bytes.length}:${crypto.createHash('sha256').update(bytes).digest('hex')}` : bytes);
  return result.skipped ? { ...result } : { look: result.look, full: told(result.full), thumb: told(result.thumb) };
}

test('a picture is developed in a worker as on the server’s thread, and on the thread when the worker fails', async t => {
  const pictures = [noisy(1), picture(5), blank(), picture(5, { touch: 40 }), emptyJpeg(960, 540, 60_000)];
  const recent = [pictureLook(decodePngToRgba(picture(5)))].map(({ hash, grid }) => ({ hash, grid }));
  const developers = {
    worker: new PictureDeveloper(),
    // A worker whose script is not there cannot start; one that ends at once fails while it holds a picture.
    missing: new PictureDeveloper({ script: new URL('./no-such-worker.mjs', import.meta.url) }),
    ending: new PictureDeveloper({ script: new URL('data:text/javascript,process.exit(3)') })
  };
  t.after(() => Object.values(developers).forEach(developer => developer.close()));
  for (const bytes of pictures) {
    const header = pictureHeader(bytes);
    const options = { ...header, recent: bytes === pictures[3] ? recent : [], keepAsJpeg: bytes.length > 600 * 1024 };
    const here = plain(developPicture(bytes, options));
    for (const [name, developer] of Object.entries(developers)) {
      assert.deepEqual(
        plain(await developer.develop(bytes, options)),
        here,
        `${name} ${header.width}x${header.height}`
      );
    }
  }
  // The large opaque picture is kept as a JPEG of its size, the blank one and the near repeat are passed over.
  const first = await developers.worker.develop(pictures[0], { ...pictureHeader(pictures[0]), keepAsJpeg: true });
  assert.deepEqual(pictureHeader(Buffer.from(first.full)), { kind: 'jpeg', width: 960, height: 540 });
  assert.equal(developers.missing.worker, null);
  assert.equal(developers.ending.worker, null);
});

test('a build’s pictures are developed off the server’s thread, by a worker that ends with the build', async t => {
  const home = tempDir(t, 'film-worker');
  const films = new BuildFilms({ home });
  const job = runningJob('build-worker-0001');
  const film = films.film(job);
  const pictures = [noisy(2), noisy(3), noisy(4)];
  // The server answers while they are developed: a clock that ticks every millisecond goes on ticking.
  let ticks = 0;
  const ticker = setInterval(() => ticks++, 1);
  const results = await Promise.all(pictures.map((bytes, at) => film.take(bytes, { at: 1000 + at, step: 1 })));
  clearInterval(ticker);
  assert.ok(
    results.every(result => result.taken),
    JSON.stringify(results)
  );
  assert.ok(ticks >= 5, `the server's thread ticked ${ticks} times`);
  const developer = films.live.get(job.id).developer;
  assert.ok(developer.worker);
  // Opaque and large, each is kept as a JPEG of its size, with a thumbnail.
  assert.deepEqual(
    film.pictures.map(entry => [entry.full, entry.thumb]),
    [
      ['p/0001.jpg', 't/0001.jpg'],
      ['p/0002.jpg', 't/0002.jpg'],
      ['p/0003.jpg', 't/0003.jpg']
    ]
  );
  // The same pictures developed on the thread make the same film.
  const here = new BuildFilm(tempDir(t, 'film-here'));
  for (const [at, bytes] of pictures.entries()) await here.take(bytes, { at: 1000 + at, step: 1 });
  for (const entry of film.pictures) {
    const twin = here.pictures.find(other => other.n === entry.n);
    assert.deepEqual({ ...entry }, { ...twin });
    for (const name of [entry.full, entry.thumb]) {
      assert.ok(fs.readFileSync(path.join(film.dir, name)).equals(fs.readFileSync(path.join(here.dir, name))));
    }
  }
  films.settle({ ...job, state: 'failed', endedAt: Date.now() });
  assert.equal(developer.worker, null);
  assert.equal(developer.closed, true);
});

test('the version being made keeps its databases and caches apart from the game’s, and an earlier draft’s go', {
  skip: browserSkip
}, async t => {
  const home = tempDir(t, 'draft-storage');
  withHome(t, home);
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const context = await browser.newContext();
  const open = async query => {
    const page = await context.newPage();
    await page.goto(`${app.orchestrator.previewOrigin}/stage.html?${query}`, { waitUntil: 'domcontentloaded' });
    return page;
  };
  // The game's save storage over IndexedDB and its bundle cache, as the engine's kit opens them.
  const draft = await open('project=catch-the-moon&draft=1');
  const kept = await draft.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('saves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('slots');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const write = db.transaction('slots', 'readwrite');
      write.objectStore('slots').put('draft', 'best');
      write.oncomplete = resolve;
      write.onerror = () => reject(write.error);
    });
    const name = db.name;
    db.close();
    const cache = await caches.open('bundle');
    await cache.put('https://egret.bundle.cache/a', new Response('draft'));
    return {
      name,
      databases: (await indexedDB.databases()).map(info => info.name).filter(one => one === 'saves'),
      caches: await caches.keys(),
      has: await caches.has('bundle'),
      hit: await (await caches.match('https://egret.bundle.cache/a'))?.text()
    };
  });
  assert.deepEqual(kept, { name: 'saves', databases: ['saves'], caches: ['bundle'], has: true, hit: 'draft' });
  await draft.close();

  // What the origin holds, read from a page of it that is not the stage: the draft's under names of its own.
  const plainPage = await context.newPage();
  await plainPage.goto(`${app.orchestrator.previewOrigin}/brand/svg/egret7-horizontal-zh-reverse.svg`);
  const held = () =>
    plainPage.evaluate(async () => ({
      databases: (await indexedDB.databases()).map(info => info.name).sort(),
      caches: (await caches.keys()).sort()
    }));
  const before = await held();
  assert.ok(before.databases.includes('wing-draft:catch-the-moon:saves'), JSON.stringify(before));
  assert.ok(before.caches.includes('wing-draft:catch-the-moon:bundle'), JSON.stringify(before));
  assert.equal(before.databases.includes('saves'), false);
  assert.equal(before.caches.includes('bundle'), false);

  // The game itself sees none of it: its database of the same name is a new one, and its caches hold nothing.
  const game = await open('project=catch-the-moon');
  const seen = await game.evaluate(async () => {
    const databases = (await indexedDB.databases()).map(info => info.name);
    const fresh = await new Promise(resolve => {
      const request = indexedDB.open('saves');
      request.onsuccess = () => {
        const stores = [...request.result.objectStoreNames];
        request.result.close();
        resolve(stores);
      };
    });
    return {
      draft: databases.some(name => name.startsWith('wing-draft:')),
      fresh,
      caches: await caches.keys(),
      hit: Boolean(await caches.match('https://egret.bundle.cache/a'))
    };
  });
  assert.deepEqual(seen, { draft: false, fresh: [], caches: [], hit: false });

  // A draft of another copy clears what the earlier one left; the game's own stay.
  await open('project=studio-another1&draft=1');
  let left = null;
  for (let tries = 0; tries < 50; tries++) {
    left = await held();
    if (!left.databases.some(name => name.startsWith('wing-draft:catch-the-moon:')) && !left.caches.length) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.deepEqual(left, { databases: ['saves'], caches: [] });
});
