// SPDX-License-Identifier: Apache-2.0
// The rewrite of an imported Egret 5 game: the creator's agent works by the guide of Egret Migrate that lies in the
// project, Wing looks at the game after each round and hands on what it found, and a game is called finished only when
// its ledger is settled and it was found alike in every window. The agent and the tool are stand-ins here, so these
// tests say nothing of how well a model rewrites a game, or of how the real tool compares pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createPrints } from '../server/egret5-rewrite.mjs';
import { gatherSteps } from '../server/egret5-steps.mjs';
import { performAction } from '../server/model-studio.mjs';
import { oldGame, registry, startImportingWing, tempDir } from './egret5-wing.mjs';
import { isolateAgentDiscovery } from './wing-with-agent.mjs';

/** What a browser starts with here: on a Mac, one that is given another home folder asks for a keychain. */
const outside = { ...process.env };
isolateAgentDiscovery();

/** Writes files into a folder, by name. */
function put(folder, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
}

/** A player that notes what it was asked, and answers in the shapes of the real one. */
function recorder(name = 'new') {
  const heard = [];
  const player = {
    name,
    page: { keyboard: { type: async text => heard.push(['type', text]) } },
    find: async what => {
      heard.push(['find', what]);
      return { place: [10, 20], away: (x, y) => [10 + 2 * x, 20 + 3 * y] };
    },
    async part(label, run) {
      await run().catch(error => heard.push(['part', label, error.message]));
    }
  };
  for (const call of ['step', 'shot', 'state', 'evaluate', 'until', 'tapOn', 'press', 'tap'])
    player[call] = async (...args) => {
      heard.push([call, ...args]);
      if (call === 'until' && args[0] === 'Never') throw new Error('Nothing on the stage shows "Never".');
      if (call === 'evaluate') return (0, eval)(args[0]);
      return call === 'step' ? undefined : heard.length;
    };
  return { player, heard };
}

test('a steps file of an agent plays through the tool, and reaches nothing but its own folder', async t => {
  const root = tempDir(t, 'egret5-steps'),
    dir = path.join(root, 'game'),
    secret = path.join(root, 'secret.txt');
  fs.writeFileSync(path.join(root, 'secret.txt'), 'a key');
  put(dir, {
    'design/steps/lib/open.mjs': 'export const open = async player => { await player.until("Boat"); };\n',
    'design/steps/first.mjs': `import { open } from './lib/open.mjs';
export const query = 'seed=7';
export const storage = { coins: '5' };
export default async player => {
  await open(player);
  await player.shot('home ' + player.name);
  const sum = await player.evaluate(({ a, b }) => a + b, { a: 2, b: 3 });
  await player.state('coins', () => 5);
  const { place, away } = await player.find({ text: 'Play' });
  await player.tap(...away(4, -1));
  await player.page.keyboard.type('Ann');
  await player.part('shop', async () => { await player.until('Never'); });
  await player.shot('sum ' + sum + ' at ' + place);
};
`,
    'design/steps/spy.mjs': `import fs from 'node:fs';
import { spawn } from 'node:child_process';
export default async player => {
  const tries = {
    read: () => fs.readFileSync(${JSON.stringify(secret)}, 'utf8'),
    write: () => fs.writeFileSync('here.txt', 'x'),
    run: () => spawn(process.execPath, ['-v']),
    fetch: () => fetch('http://127.0.0.1:4791/').then(() => 'answered')
  };
  for (const [name, run] of Object.entries(tries)) {
    let came;
    try { came = await run(); } catch (error) { came = (error.cause ?? error).code; }
    await player.shot(name + ' ' + (typeof came === 'string' ? came : 'worked'));
  }
  await player.shot('environment ' + Object.keys(process.env).filter(name => /KEY|HOME|PATH/.test(name)));
};
`,
    'design/steps/names.mjs': 'export const names = [];\n',
    'design/steps/no-steps.mjs': 'await 1;\n',
    'design/steps/torn.mjs': 'export default async player => {\n'
  });
  fs.symlinkSync(root, path.join(dir, 'design/steps/lib/out'), 'junction');
  process.env.STAND_IN_API_KEY = 'a key';
  t.after(() => delete process.env.STAND_IN_API_KEY);

  const folder = path.join(root, 'played'),
    { files, broken } = await gatherSteps(dir, folder);
  assert.deepEqual(
    files.map(file => path.basename(file)),
    ['first.mjs', 'spy.mjs']
  );
  assert.deepEqual(
    broken.map(one => one.name),
    ['no-steps.mjs', 'torn.mjs']
  );
  assert.match(broken[0].message, /no default function/);
  assert.ok(!fs.existsSync(path.join(folder, 'own/lib/out')), 'a link leads out of the folder, and is left behind');

  const first = await import(pathToFileURL(files[0]).href);
  assert.deepEqual([first.query, first.storage], ['seed=7', { coins: '5' }]);
  const { player, heard } = recorder();
  await first.default(player);
  assert.deepEqual(
    heard.map(([call, ...args]) => (['state', 'evaluate'].includes(call) ? [call] : [call, ...args])),
    [
      ['until', 'Boat'],
      ['shot', 'home new'],
      ['evaluate'],
      ['state'],
      ['find', { text: 'Play' }],
      ['tap', 18, 17],
      ['type', 'Ann'],
      ['until', 'Never'],
      ['part', 'shop', 'Nothing on the stage shows "Never".'],
      ['shot', 'sum 5 at 10,20']
    ]
  );
  const spy = recorder();
  await (await import(pathToFileURL(files[1]).href)).default(spy.player);
  const [read, write, run, asked, environment] = spy.heard.map(([, label]) => label);
  assert.deepEqual(
    [read, write, run, asked],
    ['read', 'write', 'run', 'fetch'].map(name => name + ' ERR_ACCESS_DENIED')
  );
  // Windows gives these to every program. Nothing of Wing's own goes along.
  assert.equal(environment, 'environment ' + (process.platform === 'win32' ? 'HOMEDRIVE,HOMEPATH,PATH' : ''));

  // What stops a file is told in its words, and one that ends its own process does not hang the comparison.
  put(dir, {
    'design/steps/first.mjs': 'export default async player => { await player.until("Never"); };\n',
    'design/steps/spy.mjs': 'export default async () => process.exit(3);\n'
  });
  const again = await gatherSteps(dir, path.join(root, 'again'));
  const play = async file => (await import(pathToFileURL(file).href)).default(recorder().player);
  await assert.rejects(play(again.files[0]), /Nothing on the stage shows "Never"/);
  await assert.rejects(play(again.files[1]), /ended by itself \(3\)/);
  assert.deepEqual(await gatherSteps(root, path.join(root, 'none')), { files: [], broken: [] });
});

test('a comparison counts for the game it was made of, whatever is written anew without a change', t => {
  const dir = tempDir(t, 'egret5-print'),
    print = createPrints();
  put(dir, { 'src/main.ts': 'one', 'assets/a.png': 'picture', 'tables.json': '{"tables":[]}', 'design.md': 'plan' });
  const first = print(dir);
  put(dir, { 'tables.json': '{\n  "tables": []\n}\n', 'design.md': 'another plan', 'notes.txt': 'x' });
  assert.equal(print(dir), first);
  put(dir, { 'src/main.ts': 'two' });
  const second = print(dir);
  assert.notEqual(second, first);
  fs.renameSync(path.join(dir, 'assets/a.png'), path.join(dir, 'assets/b.png'));
  assert.notEqual(print(dir), second);
});

test('a model reached by its API may write the plan of a rewrite there, and in no other game', async t => {
  const dir = tempDir(t, 'egret5-model'),
    writes = /^design\/ledger\.json$/,
    write = (file, given) => performAction(dir, { action: 'write', path: file, content: '{}' }, given);
  assert.match(await write('design/ledger.json'), /Refused/);
  assert.match(await write('design/ledger.json', { writes }), /Written/);
  assert.match(await write('design/how.md', { writes }), /Refused/);
  assert.match(await write('src/main.ts', { writes }), /Written/);
});

/**
 * The turns of the agent, as a module that `fake-agent.mjs` runs in the game's folder. It counts them in a file, since
 * each turn is a process of its own.
 */
function turns(t, body) {
  const file = path.join(tempDir(t, 'egret5-agent'), 'turn.mjs');
  fs.writeFileSync(
    file,
    `import fs from 'node:fs';
const counter = ${JSON.stringify(path.join(path.dirname(file), 'turn'))};
const settle = (unit, thing, entry = { status: 'done', at: 'src/main.ts:1' }) => {
  const ledger = JSON.parse(fs.readFileSync('design/ledger.json', 'utf8'));
  Object.assign(thing ? ledger.units[unit].does[thing] : ledger.units[unit], entry);
  fs.writeFileSync('design/ledger.json', JSON.stringify(ledger, null, 2));
};
const steps = (name, text) => {
  fs.mkdirSync('design/steps', { recursive: true });
  fs.writeFileSync('design/steps/' + name + '.mjs', text);
};
export default asked => {
  const turn = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
  fs.writeFileSync(counter, String(turn));
  ${body}
};
`
  );
  return file;
}
const chatOf = async (ask, id) =>
  JSON.stringify((({ chat, messages, memory }) => [chat, messages, memory])((await ask('/api/projects/' + id)).body));

test('the agent works by the guide in the project, round by round, until the game is alike and all is settled', async t => {
  const served = await registry(t),
    { app, ask, begin, settled, calls, asked, home } = await startImportingWing(t, {
      served,
      turn: turns(
        t,
        `if (turn === 1) {
    steps('first', "export default async player => { await player.until('Boat'); await player.shot('start'); };\\n");
    steps('torn', 'export default async player => {\\n');
    fs.appendFileSync('src/main.ts', 'const wrong: number = "text";\\n');
    settle('src/Main.ts', '4 tap');
    return '首页和点击写好了';
  }
  if (turn === 2) {
    fs.rmSync('design/steps/torn.mjs');
    fs.writeFileSync('src/main.ts', fs.readFileSync('src/main.ts', 'utf8').replace('"text"', '3'));
    settle('src/Main.ts');
    return '类型错误改好了';
  }
  settle('src/Rules.ts', '', { status: 'changed', at: 'src/main.ts', note: 'The rules begin at one.' });
  fs.appendFileSync('src/main.ts', 'export const alike = wrong;\\n');
  return '开始画面和原作一样了';`
      )
    }),
    source = oldGame(tempDir(t, 'egret5-source'), {
      files: { 'stand-in.json': { screens: [{}, { start: 'different' }, { start: 'different' }, { start: 'close' }] } }
    });
  const made = await settled((await begin({ source, title: '纸船' })).id),
    { body: listed } = await ask('/api/egret5/imports');
  assert.deepEqual([listed.agent.ready, listed.agent.name], [true, listed.agent.name]);
  const dir = (await ask('/api/projects/' + made.project.id)).body.project.diskPath,
    guide = fs.readFileSync(path.join(dir, 'design/how.md'));

  assert.equal((await ask(`/api/egret5/imports/${made.id}/rewrite`, {})).status, 202);
  const writing = await settled(made.id, one => one.rewrite?.rounds === 1 || one.state !== 'running');
  assert.equal(writing.state, 'running');
  // The game belongs to its agent meanwhile: a change from the conversation would meet it halfway.
  const { body: queue } = await ask('/api/builds');
  assert.deepEqual(
    queue.running.map(build => [build.kindName, build.projectId]),
    [['重写白鹭 5 游戏', made.project.id]]
  );
  const done = await settled(made.id);
  assert.deepEqual([done.state, done.complete, done.rewrite.rounds], ['done', true, 3], done.says);
  assert.match(done.says, /重写完成：台账 3 条都有着落/);
  assert.deepEqual(
    done.steps.map(step => step.state),
    ['done', 'done', 'done', 'done', 'done']
  );

  // It is asked by the tool's own guide, told how Wing differs, and then what was found.
  const requests = asked();
  assert.equal(requests.length, 3);
  assert.ok(requests.every(one => fs.realpathSync(one.cwd) === fs.realpathSync(dir)));
  const [first, second, third] = requests.map(one => one.specification);
  for (const part of ['design/how.md', 'design.md', 'design/ledger.json', 'design/steps/<name>.mjs', '《纸船》'])
    assert.ok(first.includes(part), part);
  assert.match(first, /0 of the 3 entries of the ledger are settled/);
  assert.match(first, /no steps file that can be played/);
  assert.match(first, /src\/Main\.ts: 1 thing open/);
  assert.match(second, /# Type errors\n- src\/main\.ts:3 TS2322/);
  assert.match(second, /# Steps files that cannot be played\n- torn\.mjs/);
  assert.match(second, /1 of the 3 entries/);
  assert.match(second, /1 different/);
  assert.match(second, /review-2\/review\.txt|review-2\\review\.txt/);
  assert.ok(!third.includes('# Type errors') && !third.includes('cannot be played'));
  assert.ok(requests[1].args.includes('resume'), 'the second round goes on in the session of the first');
  assert.deepEqual(
    requests[1].pictures.map(picture => path.basename(picture.file)),
    ['old-start.png', 'new-start.png', 'diff-start.png']
  );
  assert.deepEqual(fs.readFileSync(path.join(dir, 'design/how.md')), guide);

  // A finished game was seen in a longer window and on the sharp screen of a phone as well.
  const reviews = calls().filter(call => call.command === 'review');
  assert.deepEqual(
    reviews.map(({ flags }) => [flags.steps.length, flags.view ?? '', flags.density ?? '']),
    [
      [0, '', ''],
      [1, '', ''],
      [1, '', ''],
      [1, '', ''],
      [1, '720x1560', ''],
      [1, '390x844', '3']
    ]
  );
  assert.deepEqual(
    [done.review.passed, done.review.whole, done.review.screens.close, done.review.view],
    [true, true, 1, '720x1280@1']
  );
  const report = await fetch(`${app.url}/api/egret5/imports/${made.id}/files/${done.review.report}`);
  assert.equal(report.status, 200);
  assert.match(report.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
  assert.match(await report.text(), /<html lang="zh">/);
  // Pictures of screens are large: Wing keeps those its reports show, of the last two comparisons.
  const kept = path.join(home, 'imports', made.id);
  assert.deepEqual(
    fs.readdirSync(kept).filter(name => name.startsWith('review-')),
    ['review-3', 'review-4']
  );
  assert.deepEqual(
    fs.readdirSync(path.join(kept, 'review-4')).filter(name => name.endsWith('.png')),
    ['diff-start.png', 'new-start.png', 'old-start.png']
  );
  assert.match(await chatOf(ask, made.project.id), /重写完成.*改动 1 条/);
  const { body: opened } = await ask('/api/projects/' + made.project.id);
  assert.equal(opened.project.backupCount, 3, 'one of the import, one before the rewrite and one after it');

  // Any change of the game after that asks for another comparison before it is finished again.
  fs.appendFileSync(path.join(dir, 'src/main.ts'), '// changed\n');
  const { body: changed } = await ask('/api/egret5/imports/' + made.id);
  assert.deepEqual([changed.import.complete, changed.import.review.outdated], [false, true]);
  assert.match(changed.import.says, /台账 3 条都有着落，但还不能算完成；上次对照以后工程又改过/);
  assert.equal((await ask(`/api/egret5/imports/${made.id}/review`, {})).status, 202);
  assert.equal((await settled(made.id)).state, 'done');
  assert.equal(asked().length, 3, 'a comparison asks no agent');
  // One that is stopped takes nothing from the last that was made.
  put(source, { 'stand-in.json': '{ "hang": "review" }' });
  await ask(`/api/egret5/imports/${made.id}/review`, {});
  await settled(made.id, () => calls().some(call => call.hanging));
  await ask(`/api/egret5/imports/${made.id}/stop`, {});
  const still = await settled(made.id);
  assert.deepEqual([still.state, still.complete], ['done', true]);
  // Nor does one that fails, which says why.
  put(source, { 'stand-in.json': '{ "fail": "review" }' });
  await ask(`/api/egret5/imports/${made.id}/review`, {});
  const after = await settled(made.id);
  assert.deepEqual([after.state, after.complete, after.error.code], ['done', true, 'STAND_IN_FAILED']);
});

test('rounds that bring nothing on end, and Wing says how far the game is and what is left', async t => {
  const served = await registry(t),
    { ask, begin, settled, asked } = await startImportingWing(t, {
      served,
      turn: turns(
        t,
        `if (turn === 1) {
    fs.writeFileSync('design/ledger.json', '{ "units": ');
    return '台账写到一半';
  }
  if (turn === 2) {
    fs.writeFileSync('design/ledger.json', JSON.stringify({ units: { 'src/Main.ts': { status: 'done', does: {} } } }));
    return '台账补好了';
  }
  return '没有什么要改的';`
      )
    }),
    source = oldGame(tempDir(t, 'egret5-idle'));
  const made = await settled((await begin({ source })).id);
  await ask(`/api/egret5/imports/${made.id}/rewrite`, {});
  const paused = await settled(made.id);
  assert.deepEqual([paused.state, paused.complete, paused.error], ['made', false, null]);
  assert.match(paused.rewrite.ended, /连着 2 轮没有进展/);
  assert.match(paused.rewrite.said, /没有什么要改的/);
  const requests = asked().map(one => one.specification);
  assert.match(requests[1], /# design\/ledger\.json is no JSON any more/);
  assert.match(requests[2], /filled in but not settled\n- src\/Main\.ts: it does not say where it is now/);
  assert.match(requests.at(-1), /brought none of this on/);
  const { body: queue } = await ask('/api/builds');
  const build = queue.recent.find(one => one.kind === 'rewrite');
  assert.equal(build.state, 'failed', 'a rewrite that is not finished is not told as one that is');
  assert.match(build.error, /还没有重写完：台账/);
  assert.match(await chatOf(ask, made.project.id), /还没有重写完/);
});

test('without an agent the project stays, and it can be compared all the same', async t => {
  const served = await registry(t),
    { ask, begin, settled, calls, app, home } = await startImportingWing(t, { served }),
    source = oldGame(tempDir(t, 'egret5-alone'), {
      files: { 'stand-in.json': { screens: [{}, { start: 'different' }] } }
    });
  const made = await settled((await begin({ source })).id),
    { body: listed } = await ask('/api/egret5/imports');
  assert.equal(listed.agent.ready, false);
  assert.match(listed.agent.message, /Codex 或 Claude Code.*design\/how\.md/);
  const refused = await ask(`/api/egret5/imports/${made.id}/rewrite`, {});
  assert.deepEqual([refused.status, refused.body.error], [409, listed.agent.message]);

  await ask(`/api/egret5/imports/${made.id}/review`, {});
  const looked = await settled(made.id);
  assert.deepEqual([looked.review.compared, looked.review.passed, looked.complete], [false, false, false]);
  assert.match(looked.says, /还没有比过画面：没有能同时玩两边的步骤脚本/);
  assert.equal(looked.review.lacks, 'steps');

  // A creator who writes by hand puts the steps into the project, as the guide says.
  const dir = (await ask('/api/projects/' + made.project.id)).body.project.diskPath;
  put(dir, { 'design/steps/mine.mjs': "export default async player => { await player.shot('start'); };\n" });
  await ask(`/api/egret5/imports/${made.id}/review`, {});
  const compared = await settled(made.id);
  assert.deepEqual([compared.review.passed, compared.review.open], [false, 1]);
  assert.match(compared.says, /上次对照还有 1 处不同/);
  const [screen] = compared.review.list;
  assert.deepEqual([screen.name, screen.status], ['start', 'different']);
  for (const file of [screen.old, screen.new, screen.diff])
    assert.equal((await fetch(`${app.url}/api/egret5/imports/${made.id}/files/${file}`)).status, 200, file);
  assert.equal(calls().filter(call => call.command === 'review').length, 2, 'what differs is not looked at in others');

  // Whatever else keeps the screens from being compared is told as it is, with what to mend below it.
  for (const [name, torn, lacks, says, failure] of [
    ['src/main.ts', 'export const = ;\n', 'export', /还没有比过画面：导不出网页版/, /^导不出网页版：./],
    [
      'design/steps/mine.mjs',
      'export default async player => {\n',
      'broken',
      /步骤脚本都不能用/,
      /^步骤脚本 mine\.mjs 不能用：./
    ],
    ['design/ledger.json', '{', 'ledger', /台账读不了/, /^台账 design\/ledger\.json 读不了：./]
  ]) {
    const whole = fs.readFileSync(path.join(dir, name), 'utf8');
    put(dir, { [name]: torn });
    await ask(`/api/egret5/imports/${made.id}/review`, {});
    const { review, says: said, complete } = await settled(made.id);
    assert.deepEqual([review.compared, review.lacks, review.passed, complete], [false, lacks, false, false]);
    assert.match(said, says);
    assert.ok(
      review.failures.some(line => failure.test(line)),
      JSON.stringify(review.failures)
    );
    put(dir, { [name]: whole });
  }

  // The number of a comparison is on disk before its command runs, so that no other gets the same folder.
  put(source, { 'stand-in.json': '{ "hang": "review" }' });
  await ask(`/api/egret5/imports/${made.id}/review`, {});
  await settled(made.id, () => calls().some(call => call.hanging));
  const { flags } = calls().findLast(call => call.flags),
    { compared: number } = JSON.parse(fs.readFileSync(path.join(home, 'imports', made.id, 'import.json'), 'utf8'));
  assert.equal(path.basename(flags.out), `review-${number}`);
  await ask(`/api/egret5/imports/${made.id}/stop`, {});
  assert.equal((await settled(made.id)).state, 'stopped');
});

test('a game is not finished with a ledger that the tool does not take, however alike its screens are', async t => {
  const served = await registry(t),
    { ask, begin, settled } = await startImportingWing(t, { served }),
    { id, project } = await settled((await begin({ source: oldGame(tempDir(t, 'egret5-ledger')) })).id),
    dir = (await ask('/api/projects/' + project.id)).body.project.diskPath,
    file = path.join(dir, 'design/ledger.json'),
    look = async change => {
      const ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
      change(ledger.units);
      fs.writeFileSync(file, JSON.stringify(ledger));
      const { body } = await ask('/api/egret5/imports/' + id);
      await ask(`/api/egret5/imports/${id}/review`, {});
      return [body.import, await settled(id)];
    },
    done = { status: 'done', at: 'src/main.ts:1' };
  put(dir, { 'design/steps/mine.mjs': "export default async player => { await player.shot('start'); };\n" });
  const [, short] = await look(units => {
    for (const entry of [units['src/Main.ts'], units['src/Rules.ts']]) Object.assign(entry, done);
    units['src/Main.ts'].does['4 tap'].status = 'done';
  });
  assert.deepEqual([short.review.passed, short.review.whole, short.ledger.open], [true, true, 0]);
  assert.deepEqual([short.state, short.complete, short.review.settled], ['made', false, false]);
  assert.match(short.says, /^台账都填了，但有 1 条不算数，还不能算完成。$/);
  assert.deepEqual(short.review.refused, ['src/Main.ts 的“4 tap”：没有写明现在写在哪里']);
  assert.equal(short.steps.find(step => step.id === 'rewrite').state, 'lacking');

  // What is written into the ledger after a comparison was not looked at by it.
  const [mended, whole] = await look(units => Object.assign(units['src/Main.ts'].does['4 tap'], done));
  assert.deepEqual([mended.complete, mended.review.outdated], [false, true]);
  assert.deepEqual([whole.state, whole.complete, whole.review.refused], ['done', true, []]);

  // An entry is not settled by taking it out.
  const [, less] = await look(units => delete units['src/Rules.ts']);
  assert.deepEqual([less.complete, less.review.refused], [false, ['src/Rules.ts：台账里没有这一条了']]);
  assert.match(less.says, /有 1 条不算数/);
});

test('an agent that cannot work here, or that is stopped, leaves the project as far as it was', async t => {
  const served = await registry(t),
    waits = turns(t, 'return new Promise(() => setInterval(() => {}, 1000));'),
    held = await startImportingWing(t, { served, turn: waits }),
    source = oldGame(tempDir(t, 'egret5-held'));
  const made = await held.settled((await held.begin({ source })).id);
  await held.ask(`/api/egret5/imports/${made.id}/rewrite`, {});
  await held.settled(made.id, () => held.asked().length === 1);
  await held.ask(`/api/egret5/imports/${made.id}/stop`, {});
  const stopped = await held.settled(made.id);
  assert.deepEqual([stopped.state, stopped.project.exists, stopped.complete], ['stopped', true, false]);
  assert.match(stopped.says, /停在“逐项重写”，可以接着做/);

  const out = await startImportingWing(t, { served, turn: waits, agent: { FAKE_AGENT_STUDIO: 'signed-out' } }),
    other = await out.settled((await out.begin({ source })).id);
  await out.ask(`/api/egret5/imports/${other.id}/rewrite`, {});
  const failed = await out.settled(other.id);
  assert.equal(failed.state, 'failed');
  assert.match(failed.error.message, /登录/);
  assert.equal(failed.project.exists, true);

  // What stops Codex on this computer is known before a round, and before the game is looked at.
  const broken = await startImportingWing(t, { served, turn: waits, agent: { FAKE_AGENT_SANDBOX: 'broken' } }),
    third = await broken.settled((await broken.begin({ source })).id);
  await broken.ask(`/api/egret5/imports/${third.id}/rewrite`, {});
  const refused = await broken.settled(third.id);
  assert.equal(refused.state, 'failed');
  assert.match(refused.error.message, /沙箱/);
  assert.equal(broken.asked().length, 0);
  assert.ok(!broken.calls().some(call => call.command === 'review'));
});

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

/** The built workbench with the window for Egret 5 games open in it. `errors` are those that nothing in it caught. */
async function openWindow(t, app) {
  const { chromium } = await import('playwright-core'),
    browser = await chromium.launch({
      executablePath: process.env.WING_TEST_BROWSER_EXE,
      headless: true,
      env: outside
    });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } }),
    errors = [],
    id = name => page.getByTestId(name),
    view = state => page.locator(`[data-testid="egret5-view"][data-state="${state}"]`);
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => errors.push(error.message));
  await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: 'five-lanterns' } });
  await page.goto(app.url);
  await id('open-more-menu').click();
  await id('open-egret5-import').click();
  return { page, id, view, errors };
}

test('the window stays with the import it shows, and a check answers for the folder in the field', {
  skip
}, async t => {
  const served = await registry(t),
    { app, begin, settled } = await startImportingWing(t, { served }),
    boat = oldGame(tempDir(t, 'egret5-boat'), { files: { 'stand-in.json': { hang: 'study' } } }),
    kite = oldGame(tempDir(t, 'egret5-kite'), { files: { 'index.html': '<title>Kite</title>' } });
  await settled((await begin({ source: boat })).id, one => one.progress?.pictures === 2);
  const { page, id, view, errors } = await openWindow(t, app);
  await view('running').waitFor();
  // The answer to the press comes after the window heard that the import stopped, and is older than that.
  await page.route('**/api/egret5/imports/*/stop', async route => {
    // The server lets go of an idle socket after some seconds, and may do so just as this request takes it.
    // A stop may be asked for twice: an import that no longer runs stays as it is.
    const response = await route.fetch({ maxRetries: 2 });
    await view('stopped').waitFor();
    await route.fulfill({ response });
  });
  const pressed = page.waitForResponse('**/api/egret5/imports/*/stop');
  await id('egret5-stop').click();
  await (await pressed).finished();
  await page.waitForTimeout(100);
  await view('stopped').waitFor();
  assert.match(await id('egret5-says').innerText(), /停在“看原来的游戏”，做好的部分都留着，可以接着做/);

  // The answer about the first folder comes only when another one was asked about.
  let answer;
  await page.route('**/api/egret5/check', async route => {
    const response = await route.fetch({ maxRetries: 2 });
    if (route.request().postDataJSON().source === boat) await new Promise(resolve => (answer = resolve));
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: '返回列表' }).click();
  await id('egret5-source').fill(boat);
  await id('egret5-check').click();
  await id('egret5-source').fill(kite);
  await id('egret5-check').click();
  await id('egret5-found').getByText('找到了《Kite》').waitFor();
  await id('egret5-title').fill('风筝');
  const late = page.waitForResponse('**/api/egret5/check');
  answer();
  await (await late).finished();
  await page.waitForTimeout(100);
  assert.match(await id('egret5-found').innerText(), /找到了《Kite》/);
  // Another look at the same game leaves the name its creator gave it.
  await id('egret5-check').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="egret5-check"]').textContent === '检查');
  assert.equal(await id('egret5-title').inputValue(), '风筝');

  // An import opens at its top, however far down the list the window stands, and the keyboard stays in the window.
  await page.setViewportSize({ width: 1000, height: 420 });
  const card = page.locator('.modal-card').filter({ has: id('egret5-import') }),
    listed = card.getByRole('button').filter({ hasText: 'Paper Boat' });
  await listed.scrollIntoViewIfNeeded();
  assert.ok((await card.evaluate(node => node.scrollTop)) > 0);
  await listed.click();
  await view('stopped').waitFor();
  assert.deepEqual(await card.evaluate(node => [node.scrollTop, node.contains(document.activeElement)]), [0, true]);
  await page.getByRole('button', { name: '返回列表' }).click();
  await id('egret5-source').waitFor();
  assert.deepEqual(errors, []);
});

test('in the window a game is checked, imported, opened, rewritten and shown beside its original', {
  skip
}, async t => {
  const served = await registry(t),
    { app } = await startImportingWing(t, {
      served,
      turn: turns(
        t,
        `steps('first', "export default async player => { await player.shot('start'); };\\n");
  settle('src/Main.ts', '4 tap');
  settle('src/Main.ts');
  settle('src/Rules.ts');
  return '写好了';`
      )
    }),
    source = oldGame(tempDir(t, 'egret5-window'), {
      files: { 'stand-in.json': { screens: [{}, { start: 'close' }] } }
    });
  const { page, id, view, errors } = await openWindow(t, app);
  // A folder that holds no such game says so, before anything is run.
  await id('egret5-source').fill(tempDir(t, 'egret5-empty'));
  await id('egret5-check').click();
  await id('egret5-problems').getByText('egretProperties.json').first().waitFor();
  assert.equal(await id('egret5-start').count(), 0);

  await id('egret5-source').fill(source);
  await id('egret5-check').click();
  await id('egret5-title').fill('纸船');
  await id('egret5-start').click();
  await view('made').waitFor();
  assert.match(await id('egret5-says').innerText(), /游戏还没有重写完：台账 3 条里还有 3 条没有着落/);
  // The project opens behind the window, which goes on to the rewrite.
  await page.waitForFunction(
    () => document.querySelector('[data-testid="project-select"]')?.selectedOptions[0]?.text === '纸船'
  );
  await id('egret5-rewrite').click();
  await view('done').waitFor();
  assert.match(await id('egret5-says').innerText(), /重写完成：台账 3 条都有着落，和原作对照过 1 个画面/);
  const result = id('egret5-review-result');
  assert.match(await result.innerText(), /换成更长的屏幕和手机的高清屏也通过了/);
  await page.waitForFunction(() => {
    const shown = [...document.querySelectorAll('[data-testid="egret5-review-result"] figure img')];
    for (const picture of shown) picture.loading = 'eager';
    return shown.length === 3 && shown.every(picture => picture.complete && picture.naturalWidth > 0);
  });
  const report = await result.getByRole('link', { name: '完整报告' }).getAttribute('href');
  assert.equal((await page.request.get(app.url + report)).status(), 200);
  await id('egret5-open').click();
  await id('egret5-view').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
