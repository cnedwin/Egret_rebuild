// SPDX-License-Identifier: Apache-2.0
// The heroes of a 3D game are looked at and improved once the game is built (server/model-heroes.mjs): which models are
// chosen and where their code lies, which of two versions stays and that every other file is as it was, and when the
// studio does it at all. Stand-ins work as the bench, the reviewer and the builder: a model's quality, triangles and
// faults are words in its code, which the stand-in bench gives back as its pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AgentOrchestrator } from '../server/agent-orchestrator.mjs';
import { BuildJobs, BuildStopped, noteCheckpoint } from '../server/build-jobs.mjs';
import { runStudio, STUDIO_DEADLINES } from '../server/game-studio.mjs';
import {
  chooseHeroes,
  heroesLine,
  heroRounds,
  modelCandidates,
  ownModules,
  polishHeroes,
  putBackOpenRound,
  readModules
} from '../server/model-heroes.mjs';
import { jpegSize, lendModelLook } from '../server/model-look.mjs';
import { createWingServer } from '../server/index.mjs';
import { performAction } from '../server/model-studio.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { findBrowser } from '../server/playtest.mjs';
import { isolateWingHome } from './wing-home.mjs';

const wingHome = isolateWingHome();

const MODELS = `import { defineModel } from './kit/model3d.ts';
import { blade } from './blade.ts';
import { red } from './palette.ts';
export const heroModel = defineModel('hero', (m: unknown) => blade(m, red)); // quality 1, triangles 9000
export const foeModel = defineModel('foe', (m: unknown) => m);
`;
const GAME = {
  'src/main.ts': `import { wingPlay3d } from '@egret/wing/runtime';
import { arena } from './scenes/arena.ts';
await wingPlay3d({ width: 960, height: 540, setup: arena });
`,
  'src/scenes/arena.ts': `import { heroModel, foeModel } from '../models.ts';
import { red } from '../palette.ts';
export const arena = (game: any, w: any) => [
  w.slot3d('hero', { width: 1, fallback: () => heroModel.add(game) }),
  w.slot3d('foe', { width: 1, fallback: () => foeModel.add(game) }),
  game.sky(red)
];
`,
  'src/models.ts': MODELS,
  'src/blade.ts': 'export const blade = (m: unknown, colour: number) => [m, colour];\n',
  'src/palette.ts': 'export const red = 0xcc2211;\n',
  'src/kit/model3d.ts': 'export const defineModel = (name: string, make: unknown) => ({ name, make });\n',
  'wing.game.json': JSON.stringify({
    title: '竞技场',
    slots: [
      { id: 'hero', kind: 'model3d', role: 'hero', prompt: 'a small knight' },
      { id: 'foe', kind: 'model3d', role: 'figure', prompt: 'a horned beast' }
    ]
  }),
  '.wing/journal.md': '# Journal\n'
};
const HERO = { id: 'hero', label: '小骑士', kind: 'model3d', role: 'hero', prompt: 'a small knight', budget: 10000 };

function write(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

function folder(t, files = GAME) {
  const dir = fs.mkdtempSync(path.join(wingHome, 'game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  write(dir, files);
  return dir;
}

/** Every file of the game but Wing's own, by name. */
const filesOf = dir =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
      .filter(name => !name.startsWith('.wing/studio/'))
      .sort()
      .map(name => [name, fs.readFileSync(path.join(dir, name), 'utf8')])
  );

/** The stand-in bench: the code of the hero is its picture. */
const looker = dir => async request => {
  const code = ['src/models.ts', 'src/blade.ts'].map(name => fs.readFileSync(path.join(dir, name), 'utf8')).join('');
  if (request.model !== 'src/models.ts' || code.includes('BROKEN'))
    return { ok: false, error: 'The module does not compile.', models: [] };
  const problems = [...code.matchAll(/FLOATING|MANY_MESHES|OVER_BUDGET/g)].map(([found]) => ({ code: found }));
  const triangles = Number(/triangles (\d+)/.exec(code)[1]);
  // SLOW is a shape no check has the time for, and LATE one whose first check alone was not finished.
  const late = code.includes('SLOW') || (code.includes('LATE') && request.draw === 'lit');
  const model = late
    ? { triangles, problems: [], unchecked: 'its shape took too long to check' }
    : { triangles, problems, unchecked: '' };
  return { ok: true, models: [model], picture: { bytes: Buffer.from(`${request.draw}\n${code}`) } };
};

/** The stand-in reviewer: lists `defects`, and of two versions finds the one with the higher quality better. */
function reviewer({ defects = ['The hand is a ball.'], compare } = {}) {
  const asked = [];
  const review = async (prompt, options) => {
    const files = fs.readdirSync(options.folder).sort();
    asked.push({ prompt, ...options, files });
    if (prompt.startsWith('You judge one model')) return { ok: true, text: JSON.stringify({ defects }) };
    if (compare) return compare(prompt, options);
    const [a, b] = ['a', 'b'].map(side =>
      Number(/quality (\d+)/.exec(fs.readFileSync(path.join(options.folder, `${side}-lit.jpg`), 'utf8'))[1])
    );
    const better = a === b ? 'same' : a > b ? 'A' : 'B';
    return { ok: true, text: '```json\n' + JSON.stringify({ better, why: 'its hand has fingers' }) + '\n```' };
  };
  return { review, asked, compared: () => asked.filter(({ prompt }) => prompt.includes('two versions')).length };
}

/** Changes the line that makes the hero, as a builder does who finds it. */
const reshape = (dir, line) => {
  const file = path.join(dir, 'src/models.ts');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\/\/ quality.*/, `// ${line}`));
};

/** Polishes the hero of a game with a builder that writes `turns`, one after the other. */
async function polish(t, turns, { dir = folder(t), critic = reviewer(), rounds = () => 2, ...given } = {}) {
  const before = filesOf(dir);
  const asked = [];
  const said = [];
  let aside = '';
  const heroes = await polishHeroes({
    dir,
    slots: [HERO],
    style: null,
    bench: { look: looker(dir), rounds, missing: '' },
    review: critic.review,
    build: async (prompt, options) => {
      const turn = turns[asked.length];
      asked.push({ prompt: `${aside}\n\n${prompt}`, ...options });
      if (typeof turn === 'function') return turn(dir) ?? { ok: true, text: '改好了' };
      reshape(dir, turn);
      return { ok: true, text: '改好了' };
    },
    tell: text => (aside = text),
    report: (phase, detail) => said.push(detail),
    until: Date.now() + 60_000,
    changed: () => true,
    ...given
  });
  return { dir, before, heroes, asked, said: said.join('\n'), critic, model: heroes?.models?.[0] };
}

test('a better version stays, and the reviewer sees nothing but pictures that do not say which is newer', async t => {
  const style = path.join(folder(t, { 'small.png': 'a style' }), 'small.png');
  const done = await polish(t, ['quality 2, triangles 9500', 'quality 3, triangles 9900'], { style });
  assert.match(fs.readFileSync(path.join(done.dir, 'src/models.ts'), 'utf8'), /quality 3/);
  assert.deepEqual(
    done.model.rounds.map(({ kept, why }) => [kept, why]),
    [
      [true, '评审认为新版本更好'],
      [true, '评审认为新版本更好']
    ]
  );
  assert.equal(done.model.module, 'src/models.ts');
  assert.equal(heroesLine(done.heroes), '- **主角模型**：「小骑士」按独立评审挑出的毛病改了 2 轮，留下 2 轮的改动');
  // Each version that stays is judged anew: a list of defects, a comparison, and both again.
  assert.deepEqual(
    done.critic.asked.map(({ files }) => files),
    [
      ['clay.jpg', 'lit.jpg', 'style.png'],
      ['a-clay.jpg', 'a-lit.jpg', 'b-clay.jpg', 'b-lit.jpg', 'style.png'],
      ['clay.jpg', 'lit.jpg', 'style.png'],
      ['a-clay.jpg', 'a-lit.jpg', 'b-clay.jpg', 'b-lit.jpg', 'style.png']
    ]
  );
  for (const { folder: own, images, prompt } of done.critic.asked) {
    assert.ok(!own.startsWith(done.dir) && images.every(file => path.dirname(file) === own));
    assert.equal(fs.existsSync(own), false);
    assert.match(prompt, /a small knight/);
    assert.doesNotMatch(prompt, /newer|earlier|src\/|budget/);
  }
  // The builder is told what is wrong, where the model is made, what it may touch and what it must keep to.
  const [{ prompt, images }] = done.asked;
  assert.match(prompt, /1\. The hand is a ball\./);
  assert.match(prompt, /look\.mjs src\/models\.ts --name heroModel/);
  assert.match(prompt, /Change only this model: `src\/models\.ts`, `src\/blade\.ts`, and new modules/);
  assert.match(prompt, /9000 triangles now, and a budget of 10000/);
  assert.match(prompt, /`\.wing\/studio\/heroes\/hero-0-lit\.jpg`/);
  assert.deepEqual(
    images.map(file => path.basename(file)),
    ['hero-0-lit.jpg', 'hero-0-clay.jpg']
  );
  assert.match(done.said, /接下来单独打磨主角的模型：小骑士，每个最多 2 轮。不想等/);
});

test('which of the two is shown first follows from the pictures, and both orders happen', async t => {
  const first = async quality => {
    const orders = [];
    const compare = (prompt, { folder: own }) => {
      orders.push(/quality 1\b/.test(fs.readFileSync(path.join(own, 'a-lit.jpg'), 'utf8')));
      return { ok: true, text: '{"better":"same"}' };
    };
    await polish(t, [`quality ${quality}, triangles 9000`], { critic: reviewer({ compare }), rounds: () => 1 });
    return orders[0];
  };
  const orders = [];
  for (let quality = 2; quality < 14; quality++) orders.push(await first(quality));
  assert.deepEqual(new Set(orders), new Set([true, false]));
  assert.equal(await first(2), orders[0]);
});

test('no date tells the reviewer which version is newer', async t => {
  const dates = [];
  const compare = (prompt, { images }) => {
    dates.push(...images.map(file => fs.statSync(file).mtimeMs));
    return { ok: true, text: '{"better":"same"}' };
  };
  await polish(t, ['quality 2, triangles 9000'], { critic: reviewer({ compare }), rounds: () => 1 });
  assert.deepEqual([dates.length, new Set(dates).size], [4, 1]);
});

test('the version a reviewer names stays, however it says so, and an answer that names none is no preference', async t => {
  const kept = async say => {
    const compare = (prompt, { folder: own }) => {
      const older = /quality 1\b/.test(fs.readFileSync(path.join(own, 'a-lit.jpg'), 'utf8')) ? 'A' : 'B';
      return { ok: true, text: say(older) };
    };
    const done = await polish(t, ['quality 2, triangles 9000'], { critic: reviewer({ compare }), rounds: () => 1 });
    return [done.model.rounds[0].kept, done.model.rounds[0].why];
  };
  for (const say of [
    older => JSON.stringify({ better: `Version ${older}` }),
    older => JSON.stringify({ better: ` ${older.toLowerCase()}.` }),
    older => `The {silhouette} decides.\n\`\`\`json\n{"better":"${older}"}\n\`\`\``
  ])
    assert.deepEqual(await kept(say), [false, '评审认为原来的更好'], say('X'));
  for (const better of ['A or B', 'neither', null, 'not A', 'not B', ['A'], 'same']) {
    assert.deepEqual(await kept(() => JSON.stringify({ better })), [false, '评审没有分出高下，保留原稿']);
  }
  assert.deepEqual(await kept(() => 'null'), [false, '评审没有给出比较，保留原稿']);
});

test('a worse version goes, with all it changed, and the next round knows why', async t => {
  const worse = dir => {
    reshape(dir, 'quality 0, triangles 9000');
    write(dir, { 'src/helmet.ts': 'export {};\n', '.wing/journal.md': '# Journal\n\nA new helmet.\n' });
  };
  const done = await polish(t, [worse, worse]);
  assert.deepEqual(filesOf(done.dir), done.before);
  assert.deepEqual(
    done.model.rounds.map(({ kept, why }) => [kept, why]),
    [
      [false, '评审认为原来的更好'],
      [false, '评审认为原来的更好']
    ]
  );
  assert.match(heroesLine(done.heroes), /改了 2 轮，保持原样；评审认为原来的更好$/);
  // The list belongs to the version that stayed: it is not asked for again.
  assert.equal(done.critic.asked.filter(({ prompt }) => prompt.startsWith('You judge')).length, 1);
  assert.match(done.asked[1].prompt, /1\. The hand is a ball\./);
  assert.match(
    done.asked[1].prompt,
    /was not kept: someone shown both.*"its hand has fingers"\. Its files are as they/
  );
});

test('a version that looks as before is not called a new one, and no reviewer is asked to compare it', async t => {
  const elsewhere = dir => write(dir, { 'src/palette.ts': 'export const red = 0x000000;\n' });
  const done = await polish(t, [elsewhere, 'quality 2, triangles 9000']);
  assert.deepEqual(
    done.model.rounds.map(({ kept, why }) => [kept, why]),
    [
      [false, '模型的样子没有变'],
      [true, '评审认为新版本更好']
    ]
  );
  assert.equal(done.critic.compared(), 1);
  assert.match(done.asked[1].prompt, /its pictures are the same as before.*changed elsewhere: src\/palette\.ts/);
});

test('a tie or missing comparison keeps the last accepted model, without another paid turn', async t => {
  const same = await polish(t, ['quality 1, triangles 9001']);
  assert.deepEqual(filesOf(same.dir), same.before);
  assert.equal(same.asked.length, 1);
  assert.deepEqual([same.model.rounds[0].kept, same.model.rounds[0].why], [false, '评审没有分出高下，保留原稿']);
  assert.match(heroesLine(same.heroes), /评审没有分出高下，保留原稿/);
  const critic = reviewer({ compare: async () => ({ ok: false, error: 'gone' }) });
  const silent = await polish(t, ['quality 2, triangles 9001'], { critic });
  assert.deepEqual(filesOf(silent.dir), silent.before);
  assert.equal(silent.asked.length, 1);
  assert.deepEqual([silent.model.rounds[0].kept, silent.model.rounds[0].why], [false, '评审没有给出比较，保留原稿']);
  assert.match(heroesLine(silent.heroes), /评审没有给出比较，保留原稿/);
  const second = await polish(t, ['quality 2, triangles 9000', 'quality 2, triangles 9001']);
  assert.deepEqual(
    second.model.rounds.map(r => r.kept),
    [true, false]
  );
  assert.match(fs.readFileSync(path.join(second.dir, 'src/models.ts'), 'utf8'), /quality 2, triangles 9000/);
});

test('a version that is not made, has more faults or is far over its budget loses without being compared', async t => {
  for (const [line, why, told] of [
    ['quality 9, triangles 9000 BROKEN', '新版本做不出来', /it could not be shown: The module does not compile/],
    [
      'quality 9, triangles 9000 FLOATING',
      '模型检查发现的问题从 0 处变成了 1 处',
      /found 1 things wrong with its shape, and 0 before/
    ],
    ['quality 9, triangles 20001', '有 20001 个三角形，超过预算 10000 的两倍', /20001 triangles, more than twice/]
  ]) {
    const done = await polish(t, [line, line]);
    assert.deepEqual(filesOf(done.dir), done.before, line);
    assert.deepEqual([done.model.rounds[0].kept, done.model.rounds[0].why], [false, why]);
    assert.match(done.asked[1].prompt, told);
    assert.equal(done.critic.compared(), 0);
  }
  // Up to twice its budget, or with more meshes, a version is judged by its looks.
  const large = await polish(t, ['quality 2, triangles 20000 OVER_BUDGET MANY_MESHES'], { rounds: () => 1 });
  assert.equal(large.model.rounds[0].kept, true);
  // A model far over its budget from the start may come down to it in steps.
  const dir = folder(t, { ...GAME, 'src/models.ts': MODELS.replace('triangles 9000', 'triangles 50000') });
  const lighter = await polish(t, ['quality 2, triangles 30000'], { dir, rounds: () => 1 });
  assert.equal(lighter.model.rounds[0].kept, true);
});

test('a version whose shape could not be checked does not win for having no faults found', async t => {
  const done = await polish(t, ['quality 9, triangles 9000 FLOATING SLOW'], { rounds: () => 1 });
  assert.deepEqual(filesOf(done.dir), done.before);
  assert.deepEqual(done.model.rounds[0].why, '新版本的模型检查没有做完，原来的做完了');
  assert.equal(done.critic.compared(), 0);
  // Its second picture brings a check as well, and one that was finished counts.
  const late = await polish(t, ['quality 9, triangles 9000 FLOATING LATE'], { rounds: () => 1 });
  assert.equal(late.model.rounds[0].why, '模型检查发现的问题从 0 处变成了 1 处');
  // Where the earlier version was not checked either, there is nothing to count against, and the looks decide.
  const dir = folder(t, { ...GAME, 'src/models.ts': MODELS.replace('triangles 9000', 'triangles 9000 SLOW') });
  const seen = await polish(t, ['quality 9, triangles 9000 FLOATING', 'quality 8, triangles 9000'], { dir });
  assert.deepEqual(
    seen.model.rounds.map(({ kept }) => kept),
    [true, false]
  );
});

test('a builder that fails half-way leaves the model as it was, and nothing more is asked of it', async t => {
  const crash = dir => {
    reshape(dir, 'quality 5 BROKEN');
    return { ok: false, crashed: true, error: 'exit 3' };
  };
  const done = await polish(t, [crash]);
  assert.deepEqual(filesOf(done.dir), done.before);
  assert.equal(done.asked.length, 1);
  assert.equal(heroesLine(done.heroes), '- **主角模型**：「小骑士」AI 没有改完，模型保持原样（exit 3）');
});

test('a reviewer that finds nothing wrong, or no list that can be read, ends it before any change', async t => {
  const content = await polish(t, [], { critic: reviewer({ defects: [] }) });
  assert.equal(content.model.end, '评审看过，没有要改的地方');
  const mute = await polish(t, [], { critic: { review: async () => ({ ok: true, text: 'Looks fine to me.' }) } });
  assert.equal(mute.model.end, '评审没有给出可读的清单');
  // Defects in another form than asked for are not "nothing to change".
  const shaped = await polish(t, [], { critic: reviewer({ defects: [{ where: 'left hand', what: 'a ball' }] }) });
  assert.equal(shaped.model.end, '评审没有给出可读的清单');
  const many = reviewer({ defects: Array.from({ length: 12 }, (_, index) => `Defect ${index}.`) });
  const long = await polish(t, ['quality 2, triangles 9000'], { critic: many, rounds: () => 1 });
  assert.equal(long.model.rounds[0].defects.length, 8);
  assert.deepEqual([content.asked.length, mute.asked.length], [0, 0]);
});

test('a turn may change the modules of its model alone: all else is put back, and it is told', async t => {
  const astray = dir => {
    reshape(dir, 'quality 2, triangles 9000');
    const models = fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8');
    write(dir, {
      'src/models.ts': models.replace('import { blade }', "import './helmet.ts';\nimport { blade }"),
      'src/helmet.ts': 'export {};\n',
      'src/blade.ts': 'export const blade = (m: unknown, colour: number) => [m, colour, 2];\n',
      'src/palette.ts': 'export const red = 0;\n',
      'src/unused.ts': 'export {};\n',
      '.wing/journal.md': '# Journal\n\nA new helmet.\n',
      'slots.json': '{}'
    });
    fs.rmSync(path.join(dir, 'src/scenes/arena.ts'));
  };
  const done = await polish(t, [astray, 'quality 3, triangles 9000']);
  const now = filesOf(done.dir);
  const kept = ['.wing/journal.md', 'src/blade.ts', 'src/helmet.ts', 'src/models.ts'];
  assert.deepEqual(
    [...new Set([...Object.keys(now), ...Object.keys(done.before)])].filter(name => now[name] !== done.before[name]),
    kept
  );
  const strays = ['src/unused.ts', 'src/palette.ts', 'src/scenes/arena.ts'];
  assert.deepEqual(done.model.rounds[0].putBack.sort(), strays.sort());
  assert.match(
    done.asked[1].prompt,
    /Wing put back what your last turn changed elsewhere: src\/unused\.ts, src\/palette/
  );
  assert.match(done.said, /只该动模型，AI 还改了 src\/unused\.ts、/);
});

/** A restart always reads the job list from disk. Hold its final rename to simulate a busy builds.json. */
function recordedRound(t) {
  const home = folder(t, {});
  const dir = path.join(home, 'studio-round');
  const file = path.join(home, 'builds.json');
  const plan = { kind: 'action', systems: [], milestones: [{ title: '核心', build: '竞技场' }] };
  write(dir, { ...GAME, 'plan.json': JSON.stringify(plan) });
  const jobs = new BuildJobs({ file });
  const job = jobs.start({ kind: 'create', title: '竞技场' });
  const marker = path.join(dir, '.wing/studio/heroes/round-open');
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')).builds.find(b => b.id === job.id);
  const checkpoint = { kind: 'create', dir, mode: '3d', built: ['核心'], heroRound: null };
  let held = false;
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (held && to === file) throw Object.assign(new Error('builds.json busy'), { code: 'EBUSY' });
    return rename(from, to);
  });
  const start = build =>
    jobs.run(job, () => {
      noteCheckpoint(checkpoint);
      return build();
    });
  return { dir, file, job, marker, saved, start, hold: on => (held = on) };
}

test('a hero cannot start while its recovery checkpoint cannot be saved', async t => {
  const { dir, job, saved, start, hold } = recordedRound(t);
  const done = await start(() => {
    hold(true);
    return polish(t, ['quality 2, triangles 9000'], { dir, rounds: () => 1 });
  });
  assert.equal(done.asked.length, 0);
  assert.match(done.model.end, /构建记录/);
  assert.equal(job.checkpoint.heroRound, null);
  assert.equal(saved().checkpoint.heroRound, null);
  assert.deepEqual(filesOf(dir), done.before);
  assert.equal(done.model.rounds.length, 0);
});

test('a held build record keeps the copy until adoption saves the earlier job, even across a second crash', async t => {
  const { dir, file, job, marker, saved, start, hold } = recordedRound(t);
  let stamp;
  const change = () => {
    stamp = saved().checkpoint.heroRound;
    assert.match(stamp, /^[0-9a-f]{64}$/);
    reshape(dir, 'quality 2, triangles 9000');
    hold(true);
  };
  await assert.rejects(
    start(() => polish(t, [change], { dir, rounds: () => 1 })),
    /构建记录/
  );
  const intact = () => {
    assert.equal(saved().checkpoint.heroRound, stamp);
    assert.equal(fs.existsSync(marker), true);
    assert.equal(fs.readFileSync(path.join(dir, '.wing/studio/heroes/before/src/models.ts'), 'utf8'), MODELS);
  };
  intact();
  assert.equal(job.checkpoint.heroRound, stamp);
  const resume = (reportProgress = () => {}) => {
    hold(false);
    const jobs = new BuildJobs({ file });
    const earlier = jobs.jobs.get(job.id);
    assert.ok(jobs.resumable(earlier));
    const next = jobs.start({ kind: 'create' });
    jobs.markResumed(earlier.id, next.id);
    return {
      jobs,
      earlier,
      adopt: () =>
        jobs.run(next, () =>
          AgentOrchestrator.prototype.adoptStudioFolder.call(
            { studioDirs: new Map(), mountGame: async given => given, reportProgress },
            earlier.checkpoint
          )
        )
    };
  };

  const first = resume();
  hold(true);
  await assert.rejects(first.adopt(), /构建记录/);
  assert.equal(first.earlier.checkpoint.heroRound, stamp);
  intact();
  hold(false);
  first.jobs.markResumed(first.earlier.id, '');

  // Save the file as it stood at the start of the engine checks, before the resuming job can finish.
  let interrupted;
  const second = resume(() => {
    interrupted = fs.readFileSync(file);
    throw new BuildStopped();
  });
  await assert.rejects(second.adopt(), BuildStopped);
  assert.equal(fs.existsSync(marker), false);
  fs.writeFileSync(file, interrupted);
  assert.equal(saved().checkpoint.heroRound, null);
  const mounted = await resume().adopt();
  assert.match(mounted.spec.code, /wingPlay3d/);
  assert.equal(fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), MODELS);
});

test('a round that a closed Wing left open is put back when the build is taken up again', async t => {
  const plan = { kind: 'action', systems: [], milestones: [{ title: '核心', build: '竞技场' }] };
  const dir = folder(t, { ...GAME, 'plan.json': JSON.stringify(plan) });
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: '竞技场' });
  const half = () => {
    reshape(dir, 'quality 5 BROKEN');
    write(dir, { 'src/main.ts': '' });
    jobs.stop(job.id);
  };
  const before = filesOf(dir);
  // A builder that has stopped with its build answers nothing Wing uses, as `runStudio` sees to.
  const stopped = jobs.run(job, () =>
    polish(
      t,
      [
        () => {
          half();
          throw new BuildStopped();
        }
      ],
      { dir }
    )
  );
  await assert.rejects(stopped, BuildStopped);
  assert.notDeepEqual(filesOf(dir), before);
  // A file in the game cannot claim another build's approval to roll the folder back.
  assert.match(job.checkpoint.heroRound, /^[0-9a-f]{64}$/);
  const changed = filesOf(dir);
  putBackOpenRound(dir, null);
  assert.deepEqual(filesOf(dir), changed);
  assert.throws(() => putBackOpenRound(dir, 'wrong snapshot'), /副本|清单/);
  assert.deepEqual(filesOf(dir), changed);
  const mounted = await AgentOrchestrator.prototype.adoptStudioFolder.call(
    {
      studioDirs: new Map(),
      mountGame: async given => given,
      reportProgress() {},
      byok: { loadRawConfig: () => ({ studioHeroRounds: 1 }) }
    },
    { ...job.checkpoint, dir, brief: '竞技场', mode: '3d', built: ['核心'] }
  );
  assert.match(mounted.spec.code, /wingPlay3d/);
  assert.match(mounted.notice, /接管时没有额外打磨主角模型/);
  assert.equal(fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), MODELS);
  // A game with no round open keeps what it has.
  reshape(dir, 'quality 6');
  putBackOpenRound(dir);
  assert.match(fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), /quality 6/);
});

test('a project-local marker cannot authorize deleting the files missing from a matching but partial copy', t => {
  const dir = folder(t);
  const before = filesOf(dir);
  const root = path.join(dir, '.wing/studio/heroes');
  write(root, { 'round-open': JSON.stringify(['src/main.ts']), 'before/src/main.ts': 'one file' });
  putBackOpenRound(dir, null);
  assert.deepEqual(filesOf(dir), before);
});

test('a build no longer authorizes restoring the recovery copy once a round has finished', async t => {
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: '竞技场' });
  await jobs.run(job, () => polish(t, ['quality 2, triangles 9000'], { rounds: () => 1 }));
  assert.equal(job.checkpoint.heroRound, null);
});

test('a round is put back whole: folders that changed their case, a folder in the place of a file, a file gone', async t => {
  const dir = folder(t, { ...GAME, LICENSE: 'free', 'assets/bell.mp3': 'a bell' });
  const upset = () => {
    const at = name => path.join(dir, name);
    fs.renameSync(at('src/scenes'), at('src/scenes-'));
    fs.renameSync(at('src/scenes-'), at('src/Scenes'));
    fs.rmSync(at('LICENSE'));
    fs.rmSync(at('assets'), { recursive: true });
    write(dir, { 'LICENSE/of/all.txt': 'free', 'src/new/deep/file.ts': 'export {};\n', assets: 'a file' });
    return { ok: false, error: 'exit 3' };
  };
  const done = await polish(t, [upset], { dir });
  assert.deepEqual(filesOf(dir), done.before);
  // As the disk names them: a game's modules are found by their exact case.
  const modules = ['blade.ts', 'kit', 'main.ts', 'models.ts', 'palette.ts', 'scenes'];
  assert.deepEqual(fs.readdirSync(path.join(dir, 'src')).sort(), modules);
  // The copy goes with the round: a search of the game would find each file twice, the old one first.
  assert.deepEqual(fs.readdirSync(path.join(dir, '.wing/studio/heroes')).sort(), ['hero-0-clay.jpg', 'hero-0-lit.jpg']);
});

test('a failed snapshot skips the round, a failed restore stops the build and is retried on recovery', async t => {
  const dir = folder(t, { ...GAME, 'assets/bell.mp3': 'a bell', 'assets/drum.mp3': 'a drum' });
  const { readFileSync, renameSync } = fs;
  const bell = path.join(dir, 'assets/bell.mp3');
  const busy = () => {
    throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
  };
  const heldSource = t.mock.method(fs, 'renameSync', (from, to) =>
    to === path.join(dir, '.wing/studio/heroes/before/assets/bell.mp3') ? busy() : renameSync(from, to)
  );
  const { outcome, names } = await studio(t, { dir });
  heldSource.mock.restore();
  assert.match(outcome.heroes.models[0].end, /^没能打磨完：assets\/bell\.mp3 复制不了（EBUSY）/);
  assert.equal(names.includes('MODEL'), false);
  assert.ok(names.includes('engine'));
  assert.equal(fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), MODELS);

  // With the destination held, the current file and the recovery copy must both survive the failed replacement.
  const heldTarget = t.mock.method(fs, 'renameSync', (from, to) => (to === bell ? busy() : renameSync(from, to)));
  const astray = () => {
    reshape(dir, 'quality 0, triangles 9000');
    write(dir, { 'assets/bell.mp3': 'a gong', 'assets/drum.mp3': 'a gong' });
  };
  await assert.rejects(polish(t, [astray], { dir }), /assets\/bell\.mp3 没能改回原样/);
  assert.equal(readFileSync(bell, 'utf8'), 'a gong');
  assert.equal(readFileSync(path.join(dir, '.wing/studio/heroes/before/assets/bell.mp3'), 'utf8'), 'a bell');
  assert.equal(readFileSync(path.join(dir, 'assets/drum.mp3'), 'utf8'), 'a drum');
  assert.equal(readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), MODELS);
  heldTarget.mock.restore();
  putBackOpenRound(dir);
  assert.equal(readFileSync(bell, 'utf8'), 'a bell');
  write(dir, { 'src/main.ts': '// fixed later\n' });
  putBackOpenRound(dir);
  assert.equal(readFileSync(path.join(dir, 'src/main.ts'), 'utf8'), '// fixed later\n');
});

test('an agent that searches the game during a round finds the game, and not the copy the round keeps', async t => {
  const dir = folder(t);
  const search = () => performAction(dir, { action: 'search', text: 'defineModel(' });
  const before = await search();
  let found;
  await polish(t, [() => search().then(text => ((found = text), { ok: false, error: 'exit 3' }))], { dir });
  assert.match(before, /src\/models\.ts:4/);
  assert.equal(found, before);
});

test('a partial or altered snapshot stops the build before any other files can be removed', async t => {
  for (const damage of [
    root => fs.rmSync(path.join(root, 'before/src'), { recursive: true }),
    root => fs.writeFileSync(path.join(root, 'before/src/main.ts'), 'damaged'),
    root => fs.writeFileSync(path.join(root, 'round-open'), '["src/main.ts"]')
  ]) {
    const dir = folder(t);
    const root = path.join(dir, '.wing/studio/heroes');
    const before = filesOf(dir);
    const breakIt = () => {
      damage(root);
      return { ok: false, error: 'exit 3' };
    };
    await assert.rejects(polish(t, [breakIt], { dir }), /副本|清单/);
    assert.deepEqual(filesOf(dir), before);
    assert.ok(fs.existsSync(path.join(root, 'round-open')));
    assert.throws(() => putBackOpenRound(dir), /副本|清单/);
    assert.deepEqual(filesOf(dir), before);
  }
});

test('changing the case of the private folder cannot make the recovery files look like new game files', async t => {
  const dir = folder(t);
  const before = filesOf(dir);
  const rename = (from, to) => {
    const moving = path.join(dir, 'moving');
    fs.renameSync(path.join(dir, from), moving);
    fs.renameSync(moving, path.join(dir, to));
  };
  const change = () => {
    reshape(dir, 'quality 0, triangles 9000');
    rename('.wing', '.Wing');
    return { ok: false, error: 'exit 3' };
  };
  await assert.rejects(polish(t, [change], { dir }), /清单|目录/);
  const copy = path.join(dir, '.Wing/studio/heroes');
  assert.equal(fs.readFileSync(path.join(copy, 'before/src/models.ts'), 'utf8'), MODELS);
  assert.ok(fs.existsSync(path.join(copy, 'round-open')));
  rename('.Wing', '.wing');
  putBackOpenRound(dir);
  assert.deepEqual(filesOf(dir), before);
});

test('an unreadable round marker is kept and an earlier complete copy can still be recovered', t => {
  const dir = folder(t);
  const root = path.join(dir, '.wing/studio/heroes');
  write(path.join(root, 'before'), GAME);
  write(dir, { 'src/main.ts': 'broken' });
  const before = filesOf(dir);
  for (const marker of ['[', '["../main.ts"]', '["src/main.ts"]', '[]']) {
    write(root, { 'round-open': marker });
    assert.throws(() => putBackOpenRound(dir), /副本|清单/);
    assert.deepEqual(filesOf(dir), before);
  }
  write(root, { 'round-open': JSON.stringify(Object.keys(GAME)) });
  putBackOpenRound(dir);
  assert.deepEqual(filesOf(dir), GAME);
});

test('a build that is stopped stops the rounds: no reviewer or builder is asked again', async t => {
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: '竞技场' });
  const critic = reviewer();
  const review = async (...given) => {
    const answer = await critic.review(...given);
    jobs.stop(job.id);
    return answer;
  };
  const asked = [];
  const run = jobs.run(job, () => polish(t, [() => asked.push('built')], { critic: { ...critic, review } }));
  await assert.rejects(run, BuildStopped);
  assert.deepEqual([critic.asked.length, asked.length], [1, 0]);
});

test('AI Center says how many rounds, before each of them, and none begins once the time is used up', async t => {
  assert.deepEqual(
    [undefined, { studioHeroRounds: 0 }, { studioHeroRounds: 1 }, { studioHeroRounds: 9 }].map(heroRounds),
    [0, 0, 1, 2]
  );
  const off = await polish(t, [], { rounds: () => 0 });
  assert.deepEqual([off.heroes, off.said, off.critic.asked.length], [null, '', 0]);
  // Turned off before a model had its first round, there is nothing to tell of it.
  let asked = 0;
  const early = await polish(t, [], { rounds: () => (asked++ < 2 ? 2 : 0) });
  assert.deepEqual([early.heroes, early.critic.asked.length], [null, 0]);
  let allowed = 2;
  const cut = () => {
    allowed = 0;
  };
  const ended = await polish(t, [cut], { rounds: () => allowed });
  assert.equal(ended.model.rounds.length, 1);
  const late = await polish(t, [], { until: Date.now() - 1 });
  assert.deepEqual([late.model.end, late.critic.asked.length], ['打磨的时间用完了', 0]);
  // A rejected edit reuses the previous defect list. It still needs time left to begin a new round.
  const started = Date.now();
  let now = started;
  t.mock.method(Date, 'now', () => now);
  const expired = await polish(
    t,
    [
      dir => {
        reshape(dir, 'quality 0, triangles 9000');
        now += 200;
      }
    ],
    { until: started + 100 }
  );
  assert.equal(expired.asked.length, 1);
  assert.equal(expired.model.end, '打磨的时间用完了');
});

test('the rounds are chosen in AI Center and saved with its settings', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async t => {
  const app = await createWingServer({ gamesRoot: folder(t, {}), port: 0 });
  t.after(() => app.close());
  // The studio's settings are in the view of the local agents, which a machine without one does not open by itself.
  app.byok.saveConfig({ preferredBrain: 'local-cli' });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(app.url);
  await page.getByTestId('open-more-menu').click();
  await page.getByTestId('open-byok-modal').click();
  const rounds = page.getByTestId('studio-hero-rounds');
  assert.equal(await rounds.inputValue(), '0');
  await rounds.selectOption({ value: '1' });
  const saved = page.waitForResponse(
    response => response.request().method() === 'POST' && response.url().endsWith('/api/byok')
  );
  await page.getByTestId('btn-save-byok').click();
  assert.equal((await (await saved).json()).byokStatus.studio.heroRounds, 1);
  assert.equal(heroRounds(app.byok.loadRawConfig()), 1);
});

test('a hero backed by a model file is named as skipped even alongside a hero in code', async t => {
  const glb = { ...HERO, label: '红龙', id: 'dragon', glbUrl: '/games-live/g/assets/dragon.glb' };
  const only = await polish(t, [], { slots: [glb] });
  assert.equal(only.critic.asked.length, 0);
  assert.equal(only.asked.length, 0);
  assert.match(heroesLine(only.heroes), /没有打磨.*红龙.*模型文件/);
  assert.match(only.said, /红龙.*模型文件/);
  const mixed = await polish(t, ['quality 2, triangles 9000'], { slots: [HERO, glb], rounds: () => 1 });
  assert.match(heroesLine(mixed.heroes), /小骑士.*留下 1 轮.*红龙.*模型文件/);
  assert.equal(mixed.asked.length, 1);
});

test('without a browser the heroes are skipped with one line', async t => {
  const bench = { look: () => assert.fail('no look'), rounds: () => 2, missing: '没有找到浏览器' };
  const done = await polish(t, [], { bench });
  assert.deepEqual(done.heroes, { skipped: '没有找到浏览器' });
  assert.equal(done.said, 'ℹ️ 跳过主角模型的打磨：没有找到浏览器');
  assert.equal(heroesLine(done.heroes), '- **主角模型**：没有打磨（没有找到浏览器）');
  assert.equal(heroesLine(null), '');
});

test('a model whose code cannot be shown on its own is left as it is, and the creator is told', async t => {
  const dir = folder(t, { ...GAME, 'src/models.ts': MODELS.replace('quality', 'BROKEN quality') });
  const done = await polish(t, [], { dir });
  assert.equal(heroesLine(done.heroes), '- **主角模型**：「小骑士」没有找到能单独拍照的模型代码，没有打磨');
});

test('when the pictures show another model of the game, the next one its slot names is taken, and never that one', async t => {
  const arena = GAME['src/scenes/arena.ts'].replace('heroModel.add(game)', 'mount(game, foeModel, heroModel)');
  const dir = folder(t, { ...GAME, 'src/scenes/arena.ts': arena });
  const shown = [];
  const look = async request => {
    shown.push(request.name);
    return looker(dir)(request);
  };
  const critic = right => {
    const { review, asked } = reviewer();
    return {
      asked,
      review: async (prompt, options) => {
        const answer = await review(prompt, options);
        const other = prompt.startsWith('You judge one model') && shown.at(-1) !== right;
        return other ? { ok: true, text: '{"other": true}' } : answer;
      }
    };
  };
  const bench = { look, rounds: () => 1, missing: '' };
  const done = await polish(t, ['quality 2, triangles 9000'], { dir, bench, critic: critic('heroModel') });
  assert.deepEqual([...new Set(shown)], ['foeModel', 'heroModel']);
  assert.match(done.critic.asked[0].prompt, /answer \{ "other": true \} and no more/);
  assert.match(done.asked[0].prompt, /look\.mjs src\/models\.ts --name heroModel/);
  assert.equal(done.model.rounds.length, 1);
  assert.equal(done.model.rounds[0].kept, true);

  const none = await polish(t, [], { dir, bench, critic: critic('nothing') });
  assert.equal(heroesLine(none.heroes), '- **主角模型**：「小骑士」能拍到的都不是这个模型，没有打磨');
  assert.deepEqual(filesOf(dir), none.before);
});

test('a hero made in the module of a scene leaves the other modules of that scene alone', async t => {
  const scene = `import { defineModel } from './kit/model3d.ts';
import { sky } from './sky.ts';
export const heroModel = defineModel('hero', (m: unknown) => m); // quality 1, triangles 9000
export const arena = (game: any, w: any) => [w.slot3d('hero', { fallback: () => heroModel.add(game) }), sky(game)];
`;
  const sky = 'export const sky = (game: any) => game.sky(1);\n';
  const main = GAME['src/main.ts'].replace('./scenes/arena.ts', './models.ts');
  const kit = { 'src/kit/model3d.ts': GAME['src/kit/model3d.ts'], 'wing.game.json': GAME['wing.game.json'] };
  const dir = folder(t, { ...kit, 'src/main.ts': main, 'src/models.ts': scene, 'src/sky.ts': sky, 'src/blade.ts': '' });
  const turn = () => {
    reshape(dir, 'quality 2, triangles 9000');
    write(dir, { 'src/sky.ts': sky.replace('1', '2') });
  };
  const done = await polish(t, [turn], { dir, rounds: () => 1 });
  assert.match(done.asked[0].prompt, /Change only this model: `src\/models\.ts`, and new modules/);
  assert.equal(done.model.rounds[0].kept, true);
  assert.deepEqual(done.model.rounds[0].putBack, ['src/sky.ts']);
  assert.equal(fs.readFileSync(path.join(dir, 'src/sky.ts'), 'utf8'), sky);
});

test('the heroes are chosen by their role, else the figures the first shot names, and none that a file shows', () => {
  const slot = (id, role, more) => ({ id, kind: 'model3d', role, ...more });
  const ids = (slots, shot = '') => chooseHeroes(slots, shot).map(({ id }) => id);
  const figures = [slot('guard', 'figure'), slot('witch', 'figure', { budget: 12000 }), slot('cat', 'figure')];
  assert.deepEqual(ids([...figures, slot('a', 'hero'), slot('b', 'hero'), slot('c', 'hero')]), ['a', 'b']);
  assert.deepEqual(ids([slot('a', 'hero', { url: '/a.glb' }), slot('b', 'hero')]), ['b']);
  // A model a 3D service made, or the creator accepted from a preview, has its address here alone.
  assert.deepEqual(ids([slot('a', 'hero', { url: null, glbUrl: '/games-live/g/assets/design-1.glb' })]), []);
  assert.deepEqual(ids([{ id: 'face', kind: 'sprite2d', role: 'hero' }]), []);
  assert.deepEqual(ids([{ id: 'knight', type: 'model3d', role: 'hero' }]), ['knight']);
  const shot = JSON.stringify([{ slot: 'guard' }, { slot: 'witch' }, { slot: 'tower' }]);
  assert.deepEqual(ids([...figures, slot('tower', 'scenery')], shot), ['witch', 'guard']);
  assert.deepEqual(ids(figures), []);
});

test('the code of a model is found from the call that shows its slot, however the game has spread it', t => {
  const named = files => {
    const dir = folder(t, files);
    return modelCandidates(readModules(dir), HERO).map(({ model, name }) => `${model} ${name}`);
  };
  const call = made => `export const scene = (g: any, w: any) => w.slot3d('hero', { fallback: () => ${made} });\n`;
  // Through a function of the scene, a whole module and a type that is no code; a call in a comment is none.
  assert.deepEqual(
    named({
      'src/scene.ts': `import * as m from './models.ts';\nimport type { Look } from './look.ts';\n// w.slot3d('hero', { fallback: () => old(g) })\nconst dress = (g: any) => m.knight.add(g);\n${call('dress(g)')}`,
      'src/models.ts': 'const shape = 1;\nconst knight = shape;\nexport { knight };\n',
      'src/look.ts': 'export type Look = 1;\n'
    }),
    ['src/models.ts knight']
  );
  // A model shown under another name comes before the kit's kind of the slot's name, which the game may have left.
  assert.deepEqual(
    named({
      'src/scene.ts': `import spire from './spire.ts';\n${call('spire.add(g)')}`,
      'src/spire.ts': "export default defineModel('spire', () => 1);\n",
      'src/old.ts': "export const hero = defineModel('hero', () => 1);\n"
    }),
    ['src/spire.ts default', 'src/old.ts hero']
  );
  // The module that declares a model makes it, not one that passes it on, which would own every model of the game.
  const barrel = name => ({
    'src/scene.ts': `import { ${name} } from './models/index.ts';\n${call(`${name}.add(g)`)}`,
    'src/models/index.ts':
      "import { foe } from './foe.ts';\nexport { knight as lead } from './knight.ts';\nexport * from './foe.ts';\nexport { foe as rival };\nexport * from './index.ts';\n",
    'src/models/knight.ts': 'export const knight = 1;\n',
    'src/models/foe.ts': 'export const foe = 1;\nexport const imp = 1;\n'
  });
  assert.deepEqual(named(barrel('lead')), ['src/models/knight.ts knight']);
  assert.deepEqual(named(barrel('imp')), ['src/models/foe.ts imp']);
  assert.deepEqual(named(barrel('rival')), ['src/models/foe.ts foe']);
  assert.deepEqual(named(barrel('unknown')), ['src/models/index.ts unknown']);
  assert.deepEqual(named({ 'src/scene.ts': 'this is no module\n' }), []);
});

test('a model owns the modules that only it uses', t => {
  const modules = readModules(
    folder(t, {
      ...GAME,
      'src/blade.ts': "import './steel.ts';\nimport './palette.ts';\n",
      'src/steel.ts': "import './models.ts';\n"
    })
  );
  assert.deepEqual([...ownModules(modules, 'src/models.ts')].sort(), ['src/blade.ts', 'src/models.ts', 'src/steel.ts']);
});

/** A studio run whose first turn writes the game, or, as an edit, changes it as `edits` says. */
async function studio(t, { dir = folder(t), seen, rounds = 0, edits, look = looker(dir), ...given } = {}) {
  const steps = [];
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'claude',
    run: async (prompt, { phase, images, label }) => {
      steps.push({ step: prompt.split(/[\s:]/)[0], phase, prompt, images, label });
      if (steps.length === 1) (edits ?? (() => fs.appendFileSync(path.join(dir, 'src/main.ts'), '// made\n')))(dir);
      if (prompt.startsWith('MODEL')) reshape(dir, 'quality 2, triangles 9000');
      return { ok: true, text: 'DONE', session: 's' };
    },
    // It is asked of the hero alone here: the review of the whole game has no folder and gets no answer.
    review: async (prompt, options) => {
      if (!options.folder) return { ok: false };
      steps.push({ step: 'review' });
      return reviewer().review(prompt, options);
    },
    heroBench: { look, rounds: () => 1, missing: '' },
    checkEngine: async () => {
      steps.push({ step: 'engine' });
      return { problems: [], checked: true };
    },
    playtest: async () => {
      steps.push({ step: 'playtest' });
      return seen;
    },
    previewId: 'heroes',
    rounds,
    ...given
  });
  assert.equal(outcome.ok, true, outcome.error);
  return { outcome, steps, names: steps.map(({ step }) => step) };
}

test('the studio improves the heroes after the game is built and before it is checked and played', async t => {
  const { outcome, steps, names } = await studio(t);
  assert.deepEqual(names.slice(0, 5), ['task', 'review', 'MODEL', 'review', 'engine']);
  const model = steps[2];
  assert.deepEqual([model.phase, model.images], ['build', []]);
  assert.equal(outcome.heroes.models[0].rounds[0].kept, true);
  // A look that never ends is given up.
  const stuck = await studio(t, { look: () => new Promise(() => {}), deadlines: { ...STUDIO_DEADLINES, look: 20 } });
  assert.match(stuck.outcome.heroes.models[0].end, /没有找到能单独拍照的模型代码/);
  // So is a reviewer who never answers about the pictures; the review of the whole game keeps its longer time.
  const silent = await studio(t, {
    review: (prompt, { folder }) => (folder ? new Promise(() => {}) : { ok: false }),
    deadlines: { ...STUDIO_DEADLINES, pictures: 20 }
  });
  assert.equal(silent.outcome.heroes.models[0].rounds.length, 0);
  assert.deepEqual(silent.names.slice(0, 2), ['task', 'engine']);
  // A game Wing has no bench for, or no reviewer, has none.
  for (const without of [{ heroBench: null }, { review: null }])
    assert.equal((await studio(t, without)).outcome.heroes, undefined);
});

test('the last round of a hero is told to its builder as well, with the request that comes next', async t => {
  const steps = [];
  const run = async (prompt, { label }) => {
    steps.push({ prompt, label });
    const dir = fs.readFileSync(path.join(game, 'src/models.ts'), 'utf8');
    if (steps.length === 1) fs.appendFileSync(path.join(game, 'src/main.ts'), '// made\n');
    else if (prompt.startsWith('MODEL')) reshape(game, 'quality 0, triangles 9000');
    else write(game, { 'src/more.ts': dir });
    return { ok: true, text: 'DONE', session: 's' };
  };
  const game = folder(t);
  let checks = 0;
  const checkEngine = async () => ({ problems: checks++ ? [] : ['x'], checked: true, prompt: 'PROBLEMS' });
  await studio(t, { dir: game, run, checkEngine });
  assert.deepEqual(
    steps.map(({ prompt }) => prompt.split(/[\s:]/)[0]),
    ['task', 'MODEL', 'Your', 'Wing']
  );
  assert.match(
    steps[2].prompt,
    /^Your last change to the model of `hero` was not kept: someone shown both.*\n\nPROBLEMS$/
  );
  // The creator reads what this turn is for as long as it runs, which may be an hour.
  assert.equal(steps[1].label, '🛠️ 评审列出 1 处毛病，正在请 AI 改「hero」的模型（第 1 轮）…');
});

test('a hero that the game paints from its model sheet is judged by its shape', async t => {
  const plain = await polish(t, ['quality 2, triangles 9000'], { rounds: () => 1 });
  const slots = [HERO, { id: 'hero-sheet', kind: 'sprite2d', file: 'assets/hero-sheet.png' }];
  const painted = await polish(t, ['quality 2, triangles 9000'], { slots, rounds: () => 1 });
  const says = ({ critic, asked }) =>
    [...critic.asked, ...asked].map(({ prompt }) => prompt.includes('so its colours and surfaces do not count'));
  assert.deepEqual(
    [says(plain), says(painted)],
    [
      [false, false, false],
      [true, true, true]
    ]
  );
  assert.match(painted.asked[0].prompt, /paints it from the slot `hero-sheet`: keep its outline to that drawing/);
  assert.doesNotMatch(plain.asked[0].prompt, /paints it/);
});

test('each kind of agent is told its own way to look at the model', async t => {
  const way = async agent =>
    /preview bench, (.*), and go on/.exec((await polish(t, [''], { agent })).asked[0].prompt)[1];
  assert.equal(await way('codex'), '`node .wing/studio/look.mjs src/models.ts --name heroModel`');
  assert.equal(await way('claude'), 'your tool `look_at_model` with `{"model":"src/models.ts","name":"heroModel"}`');
  assert.equal(await way('model'), '`{"action":"look","model":"src/models.ts","name":"heroModel"}`');
});

test('an edit improves the heroes it built with a milestone, and leaves the others', async t => {
  const models = dir => reshape(dir, 'quality 1, triangles 9000, a cape');
  const heroes = async given => (await studio(t, { edit: true, ...given })).outcome.heroes;
  assert.equal(await heroes({ edits: models }), undefined);
  assert.equal(await heroes({ writeTests: true }), undefined);
  assert.equal((await heroes({ writeTests: true, edits: models })).models.length, 1);
});

test('a playtest that finds fault with models and looks alone is given a builder its effort and time', async t => {
  const shape = { problems: [{ code: 'FLOATING' }] };
  const far = { sides: { front: { overlap: 0.1, bands: [] } } };
  const phase = async (autoplay, seen = {}, given = {}) => {
    const played = { shots: [], errors: [], fps: 60, autoplay: { errors: [], ...autoplay }, ...seen };
    const { steps } = await studio(t, { heroBench: null, rounds: 1, seen: played, ...given });
    return steps.find(({ prompt }) => prompt?.startsWith('PLAYTEST')).phase;
  };
  assert.equal(await phase({ models: { models: [shape] } }), 'build');
  assert.equal(await phase({ models: { models: [], sheets: { models: [far] } } }), 'build');
  assert.equal(await phase({ models: { models: [], style: { off: [{ slotId: 'hero' }] } } }), 'build');
  assert.equal(await phase({ models: { models: [{ problems: [{ code: 'MANY_MESHES' }] }] } }), 'fix');
  assert.equal(await phase({}), 'fix');
  assert.equal(await phase({ models: { models: [shape] }, errors: ['x is not defined'] }), 'fix');
  assert.equal(await phase({ models: { models: [shape] } }, { errors: ['x is not defined'] }), 'fix');
  // A system of the plan that did not move is a fix as well, and one that did is none.
  const plan = {
    kind: 'action',
    systems: [{ name: '计分', what: '得分', check: { key: 'score', expect: 'increases' } }],
    milestones: [{ title: '核心', build: '竞技场', systems: ['计分'], done: true }]
  };
  for (const [last, expected] of [
    [0, 'fix'],
    [9, 'build']
  ]) {
    const given = { edit: true, dir: folder(t, { ...GAME, 'plan.json': JSON.stringify(plan) }) };
    const series = { score: { first: 0, last, min: 0, max: last, changes: last } };
    assert.equal(await phase({ models: { models: [shape] }, series }, {}, given), expected);
  }
});

test('a model reached by its API may judge the pictures of a hero when it sees pictures, and never the game', async t => {
  const dir = folder(t, { 'lit.jpg': 'a picture' });
  const hub = new MultimodalByokHub(folder(t, {}));
  const sent = [];
  hub.generateMultimodalText = async request => {
    sent.push(request);
    return { text: '{"defects":[]}' };
  };
  const runners = provider => {
    hub.saveConfig({ preferredBrain: provider.id, providers: { [provider.id]: { apiKey: 'test-key', ...provider } } });
    return AgentOrchestrator.prototype.studioRunners.call(
      { byok: hub, reportProgress() {} },
      { cli: { kind: 'model', id: 'model', name: 'model' }, dir, looks: { turn() {}, look: async () => ({}) } }
    );
  };
  const sees = runners({ id: 'openai' });
  assert.equal(sees.heroBench.rounds(), 0);
  hub.saveConfig({ studioHeroRounds: 2 });
  assert.equal(sees.heroBench.rounds(), 2);
  const image = path.join(dir, 'lit.jpg');
  assert.deepEqual(await sees.review('Judge.', { folder: dir, images: [image] }), { ok: true, text: '{"defects":[]}' });
  assert.equal(sent[0].attachments[0].dataUrl, `data:image/jpeg;base64,${Buffer.from('a picture').toString('base64')}`);
  assert.equal((await sees.review('Review the game.', { images: [image] })).ok, false);
  assert.equal(sent.length, 1);
  assert.equal(runners({ id: 'deepseek' }).heroBench, null);
});

test('on the real bench a hero is photographed from its code, and a version that does not compile is put back', {
  skip: !findBrowser() && 'no Edge or Chrome on this machine'
}, async t => {
  const knight = parts => `import { defineModel } from './kit/model3d.ts';
export const heroModel = defineModel('hero', m => {
  const body = m.taper(0.26, 0.2, 0.9, 0xe9c46a).ground().name('body');
  m.ball(0.17, 0xf2d3ad).on(body).sink().name('head');${parts}
});
`;
  const hand = "\n  m.ball(0.1, 0xf2d3ad).beside(body, 'right').sink().name('hand');";
  const dir = folder(t, {
    ...GAME,
    'src/kit/model3d.ts': fs.readFileSync(new URL('../server/kits/model3d.ts', import.meta.url), 'utf8'),
    'src/models.ts': knight('')
  });
  const looks = await lendModelLook(dir);
  t.after(() => looks.close());
  const { heroBench } = AgentOrchestrator.prototype.studioRunners.call(
    { byok: { loadRawConfig: () => ({ studioHeroRounds: 2 }) }, reportProgress() {} },
    { cli: { id: 'codex', name: 'Codex' }, dir, looks }
  );
  const sizes = [];
  const compare = (prompt, { images }) => {
    sizes.push(...images.map(file => jpegSize(fs.readFileSync(file)).width));
    // The order is chosen from the picture bytes. Identify the new version by its own measurement.
    const added = images.findIndex(file =>
      fs.readFileSync(file).equals(fs.readFileSync(path.join(dir, '.wing/studio/heroes/hero-1-lit.jpg')))
    );
    assert.ok(added === 0 || added === 2);
    return { ok: true, text: JSON.stringify({ better: added === 0 ? 'A' : 'B' }) };
  };
  const done = await polish(
    t,
    [
      () => write(dir, { 'src/models.ts': knight(hand) }),
      () => write(dir, { 'src/models.ts': knight(`${hand}\n  m.ball(0.1, 0xff0000`) })
    ],
    { dir, bench: heroBench, critic: reviewer({ compare }) }
  );
  assert.deepEqual(
    done.model.rounds.map(({ kept, why }) => [kept, why]),
    [
      [true, '评审认为新版本更好'],
      [false, '新版本做不出来']
    ]
  );
  assert.equal(fs.readFileSync(path.join(dir, 'src/models.ts'), 'utf8'), knight(hand));
  assert.equal(sizes.length, 4);
  assert.ok(sizes.every(width => width > 400 && width <= 960));
});

test('a local agent judges a hero in the folder of the pictures, in a session that only reads', async t => {
  const dir = folder(t);
  const own = folder(t, { 'lit.jpg': 'a picture' });
  const log = path.join(folder(t, {}), 'log.json');
  const script = path.join(folder(t, {}), 'agent.mjs');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('2.1.347 (Claude Code)'); process.exit(0); }
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd() }));
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '{"defects":[]}' }));
`
  );
  const windows = process.platform === 'win32';
  const bin = path.join(path.dirname(script), windows ? 'claude.cmd' : 'claude');
  fs.writeFileSync(
    bin,
    windows ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`,
    { mode: 0o755 }
  );
  const told = [];
  const { review } = AgentOrchestrator.prototype.studioRunners.call(
    { byok: {}, reportProgress: (id, phase, detail, extra) => told.push({ phase, turn: extra.turn }) },
    { cli: { id: 'claude', name: 'Claude Code', binaryPath: bin }, dir, looks: null }
  );
  const answer = await review('Judge.', { folder: own, images: [path.join(own, 'lit.jpg')], label: '…' });
  assert.equal(answer.ok, true, answer.error);
  const { args, cwd } = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.equal(fs.realpathSync.native(cwd), fs.realpathSync.native(own));
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(!args.includes('--add-dir'));
  // It is a part of building the game, not the review of the whole of it.
  assert.deepEqual(told[0], { phase: 'cli', turn: 'build' });
});
