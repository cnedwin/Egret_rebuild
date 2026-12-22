// SPDX-License-Identifier: Apache-2.0
// The build queue: every build of a Wing home in one list, across its projects, each with its game or the brief it was
// started from, its state (a build gone quiet for twenty minutes told as stalled, and a state a later Wing reports shown
// by its name), its stage and step with the step's title, its times and the latest note of its agent; and, in the
// workbench, the queue reached from the topbar and the hub, kept live and telling of a build that ends.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { BuildFilm, FILM_FOLDER } from '../server/build-film.mjs';
import { buildQueue, queueEntry, STALL_MINUTES } from '../server/build-queue.mjs';
import { createWingServer } from '../server/index.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';
const MINUTE = 60_000;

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

/** A build as `BuildJobs.snapshot` tells it, with what a test gives. */
function snapshot(fields) {
  return {
    id: 'build-0001',
    kind: 'edit',
    kindName: '修改',
    projectId: null,
    title: '',
    state: 'running',
    startedAt: 0,
    updatedAt: 0,
    endedAt: null,
    error: '',
    stage: 'build',
    stageName: '搭建',
    stages: {},
    detail: '',
    milestone: null,
    remainingMinutes: null,
    typical: null,
    agent: '',
    model: '',
    effort: '',
    turn: '',
    turns: 0,
    chars: 0,
    notes: [],
    plan: null,
    shots: [],
    ...fields
  };
}

test('a build in the queue: its game or brief, its step with its title, its times and its latest note', () => {
  const now = 100 * MINUTE;
  const titles = new Map([['bay', '海湾拾贝']]);
  const projectTitle = id => titles.get(id) ?? null;
  // A new game has no project yet: it is named by its brief.
  const making = queueEntry(
    snapshot({
      kind: 'create',
      kindName: '新游戏',
      title: '在海湾里拾贝壳',
      startedAt: now - 50 * MINUTE,
      updatedAt: now - MINUTE,
      milestone: { index: 2, total: 3, through: 3, titles: ['海湾', '潮汐', '结局'] },
      remainingMinutes: 40,
      agent: 'OpenAI Codex CLI',
      model: 'gpt-6.2-astra',
      effort: 'high',
      notes: [
        { at: now - 3 * MINUTE, text: '先搭建海湾' },
        { at: now - MINUTE, text: '正在画潮汐的浪' }
      ]
    }),
    { now, projectTitle }
  );
  assert.equal(making.game, '在海湾里拾贝壳');
  assert.equal(making.openable, false);
  assert.equal(making.state, 'running');
  assert.equal(making.active, true);
  assert.deepEqual(making.step, { index: 2, total: 3, through: 3, title: '潮汐' });
  assert.equal(making.elapsedMs, 50 * MINUTE);
  assert.deepEqual(making.remaining, { minutes: 40, basis: 'steps' });
  assert.deepEqual(making.note, { at: now - MINUTE, text: '正在画潮汐的浪' });
  assert.equal(making.quietMinutes, 1);

  // A change is named by its game; before its steps are paced, the builds of its kind on this machine tell the rest.
  const changing = queueEntry(
    snapshot({
      projectId: 'bay',
      title: '加一个商店',
      startedAt: now - 10 * MINUTE,
      updatedAt: now,
      typical: { minutes: 25, count: 3 },
      detail: '正在检查'
    }),
    { now, projectTitle }
  );
  assert.equal(changing.game, '海湾拾贝');
  assert.equal(changing.brief, '加一个商店');
  assert.equal(changing.openable, true);
  assert.deepEqual(changing.remaining, { minutes: 15, basis: 'typical' });
  // Without a note of its agent, what it last reported.
  assert.equal(changing.note.text, '正在检查');

  // Quiet for twenty minutes, a running build is stalled; a stopping one is not.
  const quiet = { startedAt: now - 90 * MINUTE, updatedAt: now - STALL_MINUTES * MINUTE };
  const stalled = queueEntry(snapshot(quiet), { now });
  assert.equal(stalled.state, 'stalled');
  assert.equal(stalled.reportedState, 'running');
  assert.equal(stalled.active, true);
  assert.equal(stalled.quietMinutes, STALL_MINUTES);
  assert.equal(queueEntry(snapshot({ ...quiet, state: 'stopping' }), { now }).state, 'stopping');
  // Ended by Wing for going quiet, it is under way no longer.
  const given = queueEntry(snapshot({ ...quiet, state: 'stalled', endedAt: now - MINUTE }), { now });
  assert.deepEqual([given.state, given.active], ['stalled', false]);
  assert.equal(queueEntry(snapshot(quiet), { now, stallMinutes: 30 }).state, 'running');

  // A build that ended took what it took; a project no longer there cannot be opened.
  const ended = queueEntry(
    snapshot({
      projectId: 'gone',
      title: '换一个结局',
      state: 'done',
      startedAt: now - 80 * MINUTE,
      updatedAt: now - 20 * MINUTE,
      endedAt: now - 20 * MINUTE,
      remainingMinutes: 5
    }),
    { now, projectTitle }
  );
  assert.equal(ended.elapsedMs, 60 * MINUTE);
  assert.equal(ended.remaining, null);
  assert.equal(ended.game, '换一个结局');
  assert.equal(ended.openable, false);
  assert.equal(ended.active, false);
  assert.equal(ended.quietMinutes, 0);
});

test('the queue lists the builds under way first, then those that ended, and passes on a state it does not know', () => {
  const now = 1000 * MINUTE;
  const list = {
    running: [
      snapshot({ id: 'older', startedAt: now - 60 * MINUTE, updatedAt: now }),
      snapshot({ id: 'newer', startedAt: now - 5 * MINUTE, updatedAt: now }),
      snapshot({ id: 'quiet', startedAt: now - 30 * MINUTE, updatedAt: now - 25 * MINUTE })
    ],
    recent: [
      snapshot({ id: 'failed', state: 'failed', error: 'agent quit', startedAt: 0, endedAt: now - 50 * MINUTE }),
      snapshot({ id: 'done', state: 'done', startedAt: 0, endedAt: now - 10 * MINUTE }),
      // A later Wing may pause a build and resume it: paused is still under way.
      snapshot({ id: 'paused', state: 'paused', startedAt: now - 2 * MINUTE, updatedAt: now - MINUTE }),
      snapshot({ id: 'odd', state: 'waiting-for-quota', startedAt: 0, updatedAt: now - 40 * MINUTE })
    ]
  };
  const queue = buildQueue(list, { now });
  assert.deepEqual(
    queue.builds.map(entry => entry.id),
    ['paused', 'newer', 'quiet', 'older', 'done', 'odd', 'failed']
  );
  assert.equal(queue.builds.find(entry => entry.id === 'quiet').state, 'stalled');
  assert.equal(queue.builds.find(entry => entry.id === 'odd').state, 'waiting-for-quota');
  assert.equal(queue.builds.find(entry => entry.id === 'failed').error, 'agent quit');
  assert.deepEqual(queue.counts, { running: 2, stalled: 1, paused: 1, failed: 1, done: 1, 'waiting-for-quota': 1 });
  assert.equal(queue.stallMinutes, STALL_MINUTES);
  assert.equal(queue.at, now);
  assert.deepEqual(buildQueue({ running: [], recent: [] }, { now }).builds, []);
});

test('GET /api/build-queue lists every build of the home with its game, state, step and latest note', async t => {
  const home = tempDir(t, 'queue-home');
  withHome(t, home);
  fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ preferredBrain: 'builtin-synth' }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(() => app.close());
  const read = async () => {
    const response = await fetch(`${app.url}/api/build-queue`);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual((await read()).builds, []);

  const { jobs } = app;
  const project = (await (await fetch(`${app.url}/api/workspace`)).json()).userProjects.find(
    entry => entry.id === 'catch-the-moon'
  );
  // A new game that was made, and one that failed.
  const made = jobs.start({ id: 'queue-made-0001', kind: 'create', title: '接月亮' });
  await jobs.run(
    made,
    async () => ({ id: 'catch-the-moon', title: project.title }),
    out => ({ projectId: out.id })
  );
  const failed = jobs.start({ id: 'queue-failed-0001', kind: 'create', title: '一款会失败的游戏' });
  await assert.rejects(
    jobs.run(failed, async () => {
      throw new Error('the agent quit');
    })
  );
  // A new game being made, at its second step.
  const making = jobs.start({ id: 'queue-making-0001', kind: 'create', title: '🌊 在海湾里拾贝壳' });
  const steps = ['海湾', '潮汐', '结局'];
  jobs.progress({ phase: 'plan', detail: '分成 3 步', milestones: steps });
  jobs.progress({ phase: 'milestone', detail: '第 1/3 步', milestone: 1, milestones: steps, through: 3 });
  jobs.progress({ phase: 'milestone', detail: '第 2/3 步', milestone: 2, milestones: steps, through: 3 });
  jobs.progress({ phase: 'cli-activity', note: '正在画潮汐的浪', chars: 1200 });
  // A change of the game that went quiet half an hour ago.
  const changing = jobs.start({ id: 'queue-edit-0001', kind: 'edit', projectId: 'catch-the-moon', title: '加商店' });
  jobs.progress({ phase: 'cli-activity', projectId: 'catch-the-moon', note: '正在写商店' });
  // The builds began and ended in a moment here; they are set apart as hours apart.
  const now = Date.now();
  Object.assign(jobs.jobs.get(made.id), { startedAt: now - 200 * MINUTE, endedAt: now - 100 * MINUTE });
  Object.assign(jobs.jobs.get(failed.id), { startedAt: now - 90 * MINUTE, endedAt: now - 80 * MINUTE });
  Object.assign(jobs.jobs.get(making.id), { startedAt: now - 50 * MINUTE });
  Object.assign(jobs.jobs.get(changing.id), { startedAt: now - 40 * MINUTE, updatedAt: now - 30 * MINUTE });

  const queue = await read();
  assert.deepEqual(
    queue.builds.map(entry => entry.id),
    ['queue-edit-0001', 'queue-making-0001', 'queue-failed-0001', 'queue-made-0001']
  );
  const [edit, newGame, lost, done] = queue.builds;
  assert.equal(newGame.game, '在海湾里拾贝壳');
  assert.equal(newGame.state, 'running');
  assert.equal(newGame.openable, false);
  assert.deepEqual(newGame.step, { index: 2, total: 3, through: 3, title: '潮汐' });
  assert.equal(newGame.stageName, '搭建');
  assert.equal(newGame.note.text, '正在画潮汐的浪');
  assert.equal(newGame.remaining?.basis, 'steps');
  assert.equal(edit.state, 'stalled');
  assert.equal(edit.game, project.title);
  assert.equal(edit.openable, true);
  assert.equal(edit.note.text, '正在写商店');
  assert.ok(edit.quietMinutes >= 29);
  assert.equal(lost.state, 'failed');
  assert.equal(lost.error, 'the agent quit');
  assert.equal(lost.game, '一款会失败的游戏');
  assert.equal(done.state, 'done');
  assert.equal(done.projectId, 'catch-the-moon');
  assert.equal(done.game, project.title);
  assert.deepEqual(queue.counts, { stalled: 1, running: 1, failed: 1, done: 1 });

  // A state a later Wing reports is passed on by its name.
  jobs.jobs.get(making.id).state = 'paused';
  const paused = (await read()).builds.find(entry => entry.id === making.id);
  assert.equal(paused.state, 'paused');
  assert.equal(paused.active, true);
});

test('the queue is reached from the topbar and the hub, follows its builds and tells of one that ends', {
  skip
}, async t => {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'queue-ui-home');
  withHome(t, home);
  fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ preferredBrain: 'builtin-synth' }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  // Builds an earlier Wing ran: one that made the game, one that failed, and one Wing was closed during.
  const day = Date.now() - 24 * 60 * MINUTE;
  const kept = (id, fields) => ({
    ...snapshot({ id, kind: 'create', startedAt: day, updatedAt: day + 30 * MINUTE }),
    stages: { prepare: day },
    ...fields
  });
  fs.writeFileSync(
    path.join(home, 'builds.json'),
    JSON.stringify({
      builds: [
        kept('ui-made-0001', {
          title: '接月亮',
          projectId: 'catch-the-moon',
          state: 'done',
          endedAt: day + 90 * MINUTE
        }),
        kept('ui-failed-0001', { title: '收集星星', state: 'failed', error: 'the agent quit', endedAt: day + MINUTE }),
        kept('ui-closed-0001', { title: '月下捕鱼', state: 'running' })
      ]
    })
  );
  // The build that made the game left its film in the game: a clip of its one step.
  const film = new BuildFilm(path.join(gamesRoot, 'catch-the-moon', '.wing', FILM_FOLDER, 'ui-made-0001'));
  fs.mkdirSync(path.join(film.dir, 'c'), { recursive: true });
  fs.writeFileSync(path.join(film.dir, 'c', 'step-1.webm'), Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  film.clip({ step: 1, title: '接住第一颗月亮', file: path.join(film.dir, 'c', 'step-1.webm') });
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(app.url);

  await page.getByTestId('open-build-queue').click();
  const queue = page.getByTestId('build-queue');
  await queue.waitFor();
  await queue.getByTestId('queue-row-ui-closed-0001').waitFor();
  assert.equal(await queue.getByTestId('queue-state-ui-closed-0001').innerText(), '已中断');
  assert.equal(await queue.getByTestId('queue-state-ui-failed-0001').innerText(), '失败');
  assert.match(await queue.getByTestId('queue-row-ui-failed-0001').innerText(), /the agent quit/);
  assert.equal(await queue.getByTestId('queue-state-ui-made-0001').innerText(), '完成');
  assert.match(await queue.getByTestId('queue-elapsed-ui-made-0001').innerText(), /^1:30:00$/);
  await queue.getByTestId('queue-open-ui-made-0001').waitFor();
  // Its growth replay opens from the queue, over it, and closes back to it.
  await queue.getByTestId('queue-replay-ui-made-0001').click();
  const replay = page.getByTestId('growth-replay');
  assert.match(await replay.getByTestId('replay-title').innerText(), /第 1 步 · 接住第一颗月亮/);
  await page.keyboard.press('Escape');
  await replay.waitFor({ state: 'detached' });
  await queue.waitFor();
  await queue.getByTestId('queue-notify').waitFor();

  // A build that begins shows at once, with its step and the latest note of its agent.
  const job = app.jobs.start({ id: 'ui-edit-0001', kind: 'edit', projectId: 'catch-the-moon', title: '加商店' });
  app.jobs.progress({
    phase: 'milestone',
    projectId: 'catch-the-moon',
    detail: '第 1/2 步',
    milestone: 1,
    milestones: ['商店', '货架'],
    through: 2
  });
  app.jobs.progress({ phase: 'cli-activity', projectId: 'catch-the-moon', note: '正在写商店' });
  const row = queue.getByTestId('queue-row-ui-edit-0001');
  await row.waitFor();
  await queue.getByTestId('queue-note-ui-edit-0001').getByText('正在写商店').waitFor();
  assert.equal(await queue.getByTestId('queue-state-ui-edit-0001').innerText(), '进行中');
  assert.match(await queue.getByTestId('queue-stage-ui-edit-0001').innerText(), /第 1\/2 步「商店」/);
  // Running builds come first.
  assert.equal(await queue.locator('.queue-row').first().getAttribute('data-testid'), 'queue-row-ui-edit-0001');

  // It ends: the queue follows, and the workbench tells of it.
  app.jobs.finish(job, { state: 'done' });
  await row.and(page.locator('[data-state="done"]')).waitFor();
  const notice = page.getByTestId('build-notice-ui-edit-0001');
  await notice.waitFor();
  assert.match(await notice.innerText(), /完成了/);

  // A page written waits for its creator, who opens it from the notice: no game was made yet.
  const brief = app.jobs.start({ id: 'ui-brief-0001', kind: 'brief', title: '割草游戏' });
  await queue.getByTestId('queue-row-ui-brief-0001').waitFor();
  app.jobs.finish(brief, { state: 'done', title: '麦田守夜', briefId: 'b-0123456789ab' });
  const written = page.getByTestId('build-notice-ui-brief-0001');
  await written.waitFor();
  assert.match(await written.innerText(), /《麦田守夜》的说明写好了/);
  assert.doesNotMatch(await written.innerText(), /完成了/);
  await page.getByTestId('build-notice-open-ui-brief-0001').waitFor();

  // The hub reaches the same queue.
  await page.getByTestId('build-queue-close').click();
  await queue.waitFor({ state: 'detached' });
  await page.getByTestId('open-project-hub').click();
  await page.getByTestId('hub-open-queue').click();
  await page.getByTestId('build-queue').getByTestId('queue-row-ui-edit-0001').waitFor();
});
