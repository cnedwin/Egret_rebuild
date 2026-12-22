// SPDX-License-Identifier: Apache-2.0
// What players did with a game once it was out, read back into the studio: an exported game reported to its maker and
// nothing had read the reports.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluateCoDirectorCards } from '../server/codirector.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import {
  cleanBatch,
  importLiveData,
  insightLines,
  insightPrompt,
  liveCard,
  liveInsights,
  liveLine,
  recordLiveBatch
} from '../server/live-insights.mjs';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-insights-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

let clock = 1_000;
const event = (name, props = {}) => ({ event: name, props, at: (clock += 10) });
const batch = (session, events, version = '1.0.0') => ({ game: 'tide', version, session, events });

/** Four players: two lose the second level, one stops at the title, one meets an error in battle. */
function players(dir) {
  const sessions = [
    batch('s1', [
      event('session_start'),
      event('screen', { id: 'title' }),
      event('screen', { id: 'map' }),
      event('level_start', { level: 1 }),
      event('level_win', { level: 1, seconds: 40 }),
      event('level_start', { level: 2 }),
      event('level_lose', { level: 2, seconds: 20 }),
      event('session_end')
    ]),
    batch('s2', [
      event('screen', { id: 'title' }),
      event('screen', { id: 'map' }),
      event('level_start', { level: 1 }),
      event('level_win', { level: 1, seconds: 30 }),
      event('level_start', { level: 2 }),
      event('level_lose', { level: 2, seconds: 25 }),
      event('upgrade', { item: 'net' })
    ]),
    batch('s3', [event('screen', { id: 'title' })]),
    batch(
      's4',
      [
        event('screen', { id: 'title' }),
        event('screen', { id: 'map' }),
        event('screen', { id: 'battle' }),
        event('level_start', { level: 2 }),
        event('level_lose', { level: 2, seconds: 9 }),
        event('error', { message: 'boom in the tide', screen: 'battle' })
      ],
      '1.0.1'
    )
  ];
  for (const each of sessions) assert.equal(recordLiveBatch(dir, each), true);
}

test('a report is kept as Wing reads it, and what is not one is refused', t => {
  assert.equal(cleanBatch(null), null);
  assert.equal(cleanBatch({ session: 'a b', events: [event('x')] }), null);
  assert.equal(cleanBatch({ session: 's', events: [{ event: 'bad name!' }] }), null);
  const clean = cleanBatch({
    game: 'tide',
    version: '1.0.0',
    session: 's1',
    events: [{ event: 'level_win', props: { level: 2, note: 'x'.repeat(400), nested: { a: 1 }, ok: true }, at: 5 }]
  });
  assert.deepEqual(clean.events[0].props, { level: 2, note: 'x'.repeat(300), ok: true });
  const dir = folder(t);
  assert.equal(recordLiveBatch(dir, { session: 's1', events: [] }), false);
  assert.equal(liveInsights(dir), null);
  assert.deepEqual(insightLines(null), []);
  assert.equal(liveLine(null), '');
  assert.equal(liveCard(null), null);
  assert.equal(insightPrompt(null), '');
});

test("players' reports say where they stop, which levels they lose and which errors recur", t => {
  const dir = folder(t);
  players(dir);
  const insights = liveInsights(dir);
  assert.equal(insights.sessions, 4);
  assert.deepEqual(insights.versions, ['1.0.0', '1.0.1']);
  assert.deepEqual(insights.screens, [
    { id: 'title', sessions: 4, share: 1 },
    { id: 'map', sessions: 3, share: 0.75 },
    { id: 'battle', sessions: 1, share: 0.25 }
  ]);
  assert.deepEqual(insights.endedOn, [
    { id: 'map', sessions: 2, share: 0.5 },
    { id: 'title', sessions: 1, share: 0.25 },
    { id: 'battle', sessions: 1, share: 0.25 }
  ]);
  assert.deepEqual(insights.levels, [
    { key: 'level 1', starts: 2, wins: 2, losses: 0, winRate: 1, seconds: 35 },
    { key: 'level 2', starts: 3, wins: 0, losses: 3, winRate: 0, seconds: 18 }
  ]);
  assert.deepEqual(insights.errors, [{ message: 'boom in the tide', screen: 'battle', count: 1, sessions: 1 }]);
  assert.deepEqual(
    insights.moments.find(moment => moment.event === 'upgrade'),
    { event: 'upgrade', count: 1 }
  );

  assert.deepEqual(insightLines(insights), [
    '4 局（版本 1.0.0、1.0.1）',
    '最多人停在「map」：50% 的局在这里结束',
    '到达画面：「map」75%，「battle」25%',
    '最难的是「level 2」：胜率 0%（0/3）',
    '出错 1 次（在「battle」）：boom in the tide'
  ]);
  assert.match(liveLine(insights), /^- \*\*玩家数据\*\*：4 局（版本 1\.0\.0、1\.0\.1）；最多人停在「map」/);
  const card = liveCard(insights);
  assert.equal(card.kind, 'live');
  assert.equal(card.title, '玩家遇到 1 次让游戏停下的错误');
  assert.match(card.actionPrompt, /^按玩家数据调整游戏（4 局/);
  const prompt = insightPrompt(insights);
  assert.match(
    prompt,
    /^PLAYERS' DATA\. Players of the exported game reported 4 sessions of version 1\.0\.0, 1\.0\.1\./
  );
  assert.match(prompt, /- level 2: 3 begun, 0 won, 3 lost \(win rate 0%\), 18 s on average/);
  assert.match(prompt, /- Error that stopped the game on battle, 1 times in 1 sessions: boom in the tide/);
  assert.match(prompt, /Fix every error first\./);
});

test("a creator's own reports are imported as a JSON list, an object of batches or a line each", t => {
  const dir = folder(t);
  const one = batch('a1', [event('screen', { id: 'title' })]);
  const two = batch('a2', [event('screen', { id: 'map' })]);
  assert.deepEqual(importLiveData(dir, JSON.stringify([one, { nope: true }])), { kept: 1, refused: 1 });
  assert.deepEqual(importLiveData(dir, JSON.stringify({ batches: [two] })), { kept: 1, refused: 0 });
  assert.deepEqual(importLiveData(dir, `${JSON.stringify(one)}\nnot json\n${JSON.stringify(two)}\n`), {
    kept: 2,
    refused: 1
  });
  assert.equal(liveInsights(dir).sessions, 2);
});

test("the co-director shows players' data after the game's next step", t => {
  const dir = folder(t);
  players(dir);
  const cards = evaluateCoDirectorCards({
    project: { title: '潮汐', plan: { milestones: [{ title: '地图', build: '三座岛' }] } },
    tuning: { parameters: [] },
    live: liveInsights(dir)
  });
  assert.deepEqual(
    cards.slice(0, 2).map(card => card.kind),
    ['milestone', 'live']
  );
});

test('the co-director tells of a playtest only what was measured', () => {
  const card = lastAudit =>
    evaluateCoDirectorCards({ project: { title: '潮汐' }, tuning: { parameters: [] }, lastAudit }).find(
      entry => entry.id === 'cd-audit-green'
    );
  const personas = [
    { id: 'novice', firstFeedbackSeconds: 0.6 },
    { id: 'idle', eventsTriggered: 2 }
  ];
  const seen = card({ errors: [], fps: 58, agencyDelta: 4, personas });
  assert.equal(seen.title, '四种玩家都试玩过，没有报错，每秒 58 帧');
  assert.equal(seen.reason, '新手 0.6 秒内得到第一次回应；一直不操作的玩家触发了 2 次事件');
  // Sixty frames and four tenths of a second had stood in for what nothing had measured.
  const bare = card({ errors: [], personas: [{ id: 'novice', firstFeedbackSeconds: null }] });
  assert.equal(bare.title, '四种玩家都试玩过，没有报错');
  assert.equal(bare.reason, '没有测到新手多久得到第一次回应');
});

test("Wing collects a game's reports, reads them back, and keeps none for a template", async t => {
  const home = folder(t);
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'tide');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'tide', title: '潮汐', mode: '2d' }));
  fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify({ parameters: [] }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import { wingPlay } from '/runtime/wing-sdk.mjs';\n");
  // An official template beside it, which the server protects.
  const template = path.join(gamesRoot, 'five-lanterns');
  fs.cpSync(path.join(ROOT_DIR, 'games', 'five-lanterns'), template, { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const live = `${app.url}/api/projects/tide/live`;
  // A game's beacon sends its batch as text, from another origin.
  const sent = await fetch(live, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify(batch('w1', [event('screen', { id: 'title' }), event('level_start', { level: 1 })]))
  });
  assert.equal(sent.status, 204);
  assert.equal(sent.headers.get('access-control-allow-origin'), '*');
  assert.equal((await fetch(live, { method: 'POST', body: '{"events":[]}' })).status, 400);
  const read = await (await fetch(live)).json();
  assert.equal(read.insights.sessions, 1);
  assert.deepEqual(read.lines, ['1 局（版本 1.0.0）', '最多人停在「title」：100% 的局在这里结束']);
  const imported = await (
    await fetch(`${live}/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: JSON.stringify([batch('w2', [event('screen', { id: 'map' })])]) })
    })
  ).json();
  assert.equal(imported.kept, 1);
  assert.equal(imported.insights.sessions, 2);
  // The co-director reads them with the rest of the game.
  const bundle = await (await fetch(`${app.url}/api/projects/tide`)).json();
  assert.ok(
    (bundle.coDirectorCards ?? []).some(card => card.kind === 'live'),
    JSON.stringify(bundle.coDirectorCards)
  );
  assert.equal((await (await fetch(live, { method: 'DELETE' })).json()).insights, null);
  // A template is read-only: it keeps no reports.
  const refused = await fetch(`${app.url}/api/projects/five-lanterns/live`, { method: 'POST', body: '{}' });
  assert.equal(refused.status, 409);
  assert.ok(!fs.existsSync(path.join(template, '.wing', 'live')));
});
