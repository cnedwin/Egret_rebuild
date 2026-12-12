// SPDX-License-Identifier: Apache-2.0
// Fixed independently of the generated rules. Set EGS_EVALUATE_AUTHOR only for a local model campaign.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { samePhysicalPath } from '../../tools/lib/file-identity.mjs';
import { captureRun } from '../release/study.mjs';
import { binary, connect, request, server } from './support.mjs';

const execute = promisify(execFile);
const environment = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
const provider = {};
if (process.env.EGS_EVALUATE_AUTHOR === '1') {
  assert.ok(process.env.EGS_AUTHOR_URL && process.env.EGS_AUTHOR_MODEL);
  for (const key of ['EGS_AUTHOR_URL', 'EGS_AUTHOR_MODEL', 'EGS_AUTHOR_KEY']) provider[key] = process.env[key];
}
function cleanHead() {
  const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  assert.ok(samePhysicalPath(root, realpathSync(git('rev-parse', '--show-toplevel')))
    && !git('status', '--porcelain=v1', '--untracked-files=all'), 'Capture requires a clean checkout');
  return git('rev-parse', '--verify', 'HEAD^{commit}');
}
const capture = process.env.EGS_REVIEW_OUTPUT === undefined ? null
  : captureRun(process.env.EGS_REVIEW_OUTPUT, provider.EGS_AUTHOR_MODEL, process.env.EGS_AUTHOR_MODEL_SHA256, cleanHead());
if (capture) after(() => capture.finish(cleanHead()));
const firefly = (length, maxStep, noRepeat, misere, strategy, palette) =>
  ({ game: 'firefly', config: { length, maxStep, noRepeat, misere }, strategy, palette });
const quiz = (targetScore, questionMs, lockOnWrong) =>
  ({ game: 'buzzer', config: { targetScore, questionMs, lockOnWrong, botDelayMs: questionMs * 0.4 } });
const briefs = [
  ['抢答，先到 2 分胜，每题 10 秒，错了锁定本题。', quiz(2, 10000, true)],
  ['Buzzer quiz. First to 3 points, 9 seconds, allow retry.', quiz(3, 9000, false)],
  ['四人答题，每题 15 秒，1 分获胜，答错不能再抢。', quiz(1, 15000, true)],
  ['Two players cooperate to dribble a ball into a goal.', { game: 'dribble', config: {} }],
  ['萤火接力，7 格，每回合最多 3 步。', firefly(7, 3, false, false, 'highest', 'lagoon')],
  ['Firefly, 11 lights, 4 per turn, no repeats. Violet theme. Winning bot.', firefly(11, 4, true, false, 'winning', 'violet')],
  ['萤火接力，12 格，每次最多 2 步，最后点亮者输，紫色，机器人取最少。', firefly(12, 2, false, true, 'lowest', 'violet')],
  ['Firefly, 9 lights, 3 per turn, last loses, no repeats, winning bot.', firefly(9, 3, true, true, 'winning', 'lagoon')],
  ['萤火接力，5 格，每次最多 4 步，禁重复，机器人取最少。', firefly(5, 4, true, false, 'lowest', 'lagoon')],
  ['Firefly, 48 lights, 4 per turn, last loses, violet theme.', firefly(48, 4, false, true, 'highest', 'violet')]
];

async function play(t, root, expected) {
  const host = await server(t, ['--project', root]);
  assert.equal(host.game, expected.game);
  const [p1, p2, observer] = await Promise.all(['p1', 'p2', 'spectator'].map(seat => connect(t, host, seat)));
  async function act(player, command, payload) {
    const receipt = await player.send(request(player, command, payload));
    assert.equal(receipt.accepted, true);
    await Promise.all([p1, p2, observer].map(p => p.until(f => BigInt(f.seq) >= BigInt(receipt.seq))));
    assert.deepEqual(observer.current.view.actions, []);
    assert.ok(!('lastChoice' in observer.current.view));
  }
  await act(p1, 'start');
  if (expected.game === 'dribble') {
    for (const p of [p1, p2]) await act(p, 'move', { x: 1, y: 0 });
    await observer.until(f => f.view.winner === 'team');
    return;
  }
  const config = expected.config;
  if (expected.game === 'buzzer') {
    await act(p1, 'buzz');
    const solve = p => {
      const view = p.current.view;
      const sum = view.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
      return view.choices.indexOf(sum);
    };
    await act(p1, 'answer', { choice: (solve(p1) + 1) % 4 });
    assert.equal(p1.current.view.actions.includes('buzz'), !config.lockOnWrong);
    for (let n = 0; n < config.targetScore; n++) {
      await act(p2, 'buzz');
      await act(p2, 'answer', { choice: solve(p2) });
    }
    assert.equal(observer.current.view.winner, 'p2');
    return;
  }
  let remaining = config.length;
  let previous = 0;
  let player = p1;
  while (remaining > 0) {
    const legal = Array.from({ length: Math.min(config.maxStep, remaining) }, (_, i) => i + 1)
      .filter(n => remaining === 1 || !config.noRepeat || previous !== n);
    assert.deepEqual(player.current.view.choices, legal);
    assert.deepEqual(observer.current.view.choices, []);
    previous = legal.at(-1);
    await act(player, 'light', { count: previous });
    remaining -= previous;
    assert.equal(observer.current.view.lit, config.length - remaining);
    player = player === p1 ? p2 : p1;
  }
  assert.equal(observer.current.view.winner, (player === p1) === config.misere ? 'p1' : 'p2');
}

for (const [i, [description, expected]] of briefs.entries()) {
  test('authoring brief ' + (i + 1) + ' produces a playable ' + expected.game + ' project', { timeout: 45_000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'egs-brief-'));
    const project = join(root, 'source');
    t.after(async () => {
      try { capture?.record(project, i + 1, t.passed); }
      finally { await rm(root, { recursive: true, force: true }); }
    });
    const deployment = join(root, 'package');
    const result = await execute(binary, ['--project', fileURLToPath(new URL('../', import.meta.url)), 'new', project, '--description', description], { env: { ...environment, ...provider } });
    const manifest = JSON.parse(await readFile(join(project, 'game.json'), 'utf8'));
    assert.deepEqual(manifest, { version: 1, game: expected.game, config: expected.config });
    if (expected.game === 'firefly') {
      const source = JSON.parse(result.stdout);
      assert.deepEqual(source.design, { strategy: expected.strategy, palette: expected.palette });
      for (const [file, token] of [['play/board.mjs', "fireflyPalette = '" + expected.palette + "'"],
        ['rules/agents/firefly.ts', 'FireflyStrategy = "' + expected.strategy + '"'],
        ['rules/firefly.ts', 'length = ' + expected.config.length + ', maxStep = ' + expected.config.maxStep],
        ['rules/tests/generated.test.mjs', 'assert.deepEqual']]) {
        assert.ok((await readFile(join(project, file), 'utf8')).includes(token), file);
      }
      await execute(process.execPath, ['--test', 'rules/tests/generated.test.mjs'], { cwd: project, env: environment });
    }
    await execute(process.execPath, [fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url)), '--ignoreConfig', '--strict', '--noEmit',
      '--target', 'es2023', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--lib', 'ES2023',
      '--allowImportingTsExtensions', join(project, 'rules/index.ts')], { env: environment });
    await execute(binary, ['--project', project, 'build', '--output', deployment], { env: environment });
    await play(t, deployment, expected);
  });
}
