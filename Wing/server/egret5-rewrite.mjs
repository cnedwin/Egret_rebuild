// SPDX-License-Identifier: Apache-2.0
/**
 * Writes an imported Egret 5 game anew with the creator's own agent, and holds it against the original.
 *
 * Egret Migrate makes the project and says how a game is rewritten: `design/how.md` is its own guide, `design.md` the
 * order of the files, `design/ledger.json` everything the old code does. An agent works by those in the project's
 * folder, a round at a time. After each round Wing does what that guide has a command for, as an agent here need not
 * have a shell: it checks the types, runs the game's tests, exports the game for the web, and has the tool play the old
 * game and the new one with the same steps and compare what they show (`egret5-steps.mjs`). What it found begins the
 * next round.
 *
 * The rounds end when the game is finished, when two of them in a row brought nothing on, or after a number of them,
 * and the creator may stop them at any time. Whatever stands then stays, and the next start goes on from it. A game is
 * finished when the whole ledger is settled, no type or test fails, and the comparison finds nothing a player would
 * notice: in the window of the study, in a longer one and on the sharp screen of a phone, as the guide asks. The
 * creator may also have only the comparison made, for which no agent is needed.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { heartbeat } from './build-jobs.mjs';
import { readJsonOr } from './durable-file.mjs';
import { ImportError, UNCOMPARED, finishedWords, ledgerOf, openEntries } from './egret5-import.mjs';
import { gatherSteps, STEPS_FOLDER } from './egret5-steps.mjs';
import { removeTree } from './engine-versions.mjs';
import { runGameTests } from './game-tests.mjs';
import { MigrateError } from './migrate-tool.mjs';

/** How many rounds one start may take, and how many in a row may bring nothing on. */
const MOST_ROUNDS = 40;
const IDLE_ROUNDS = 2;
/** After so many rounds an agent begins a new session: all it has to know stands in the folder. */
const SESSION_ROUNDS = 5;
/** How many comparisons are listed, and how many keep their pictures. */
const LISTED_REVIEWS = 20;
const KEPT_REVIEWS = 2;
/** What an agent is told and shown of a comparison. The rest is in its report. */
const TOLD_CHARS = 9000;
const SHOWN_SCREENS = 3;
const NEXT_UNITS = 30;
/** How many entries of the ledger the workbench lists that the tool does not take. */
const TOLD_ENTRIES = 12;
const LEDGER = 'design/ledger.json';
const RANK = { missing: 0, different: 1, explained: 2, close: 3, same: 4 };
/** What a model reached by its API may write here beside the files of any game. */
const PLAN_FILES = /^design\/(?:ledger\.json|steps\/(?:[\w-]+\/)*[\w.-]+\.mjs)$/;

const stopped = () => new MigrateError('MIGRATE_STOPPED', '已停止');
const plural = (count, one, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
const cut = (text, most) => (text.length > most ? `${text.slice(0, most)}…` : text);

/** What a comparison rests on: the files a game is made of, and its ledger. An agent works on its tests and steps too. */
const GAME = { files: ['slots.json', 'tables.json', 'tuning.json', 'layout.json', LEDGER], folders: ['src', 'assets'] };
const WORK = { files: GAME.files, folders: [...GAME.folders, 'tests', STEPS_FOLDER] };

/**
 * Files of a project as one hash: whether a comparison still stands is told by it. Spaces in data do not count, since
 * Wing writes tables and settings anew. A file is read again only when its size or time changed.
 */
export function createPrints() {
  const known = new Map();
  const print = (file, key) => {
    const { size, mtimeMs } = fs.statSync(file),
      last = known.get(file);
    if (last?.size === size && last.mtimeMs === mtimeMs) return last.print;
    let data = fs.readFileSync(file);
    if (key.endsWith('.json'))
      try {
        data = JSON.stringify(JSON.parse(data));
      } catch {
        // It counts as it stands.
      }
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    known.set(file, { size, mtimeMs, print: hash });
    return hash;
  };
  return (dir, { files, folders } = GAME) => {
    const keys = files.filter(key => fs.existsSync(path.join(dir, key)));
    for (const folder of folders)
      try {
        for (const entry of fs.readdirSync(path.join(dir, folder), { recursive: true, withFileTypes: true }))
          if (entry.isFile())
            keys.push(path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
      } catch {
        // A project without the folder.
      }
    const all = crypto.createHash('sha256');
    for (const key of keys.sort()) all.update(`${key} ${print(path.join(dir, key), key)}\n`);
    return all.digest('hex');
  };
}

export class Egret5Rewriter {
  /**
   * What Wing lends: `clis()` the agents the creator lets Wing use, in their order, with those left out;
   * `writer(cli, work)` runs one in a folder; `signedOut(cli)` remembers one that has to sign in; `types(dir)` gives
   * the type errors of a project; `exportPages(projectId, signal)` the game for the web, as a ZIP; `snapshot`, `say`
   * and `changed` keep a version of a project, write into its conversation and have the workbench read it anew.
   */
  constructor({ clis, writer, signedOut, types, exportPages, snapshot, say, changed, tests = runGameTests, rounds }) {
    Object.assign(this, { clis, writer, signedOut, types, exportPages, snapshot, say, changed, tests });
    this.rounds = rounds ?? MOST_ROUNDS;
    this.print = createPrints();
  }

  /** Whether an agent is here to rewrite a game, and in the workbench's words why not. */
  agent() {
    const [cli] = this.clis().clis;
    if (cli) return { ready: true, name: cli.name, message: '' };
    return {
      ready: false,
      name: '',
      message:
        '还没有能重写游戏的 Agent。装好并登录 Codex 或 Claude Code，或者在 AI 中心填一个大模型的密钥，再回到这里。建好的工程都留着，也可以自己照着工程里的 design/how.md 写。'
    };
  }

  admit(record, { review }) {
    const { ready, message } = this.agent();
    if (!review && !ready) throw new ImportError(409, 'IMPORT_NO_AGENT', message);
  }

  /** Whether the game or its ledger was changed since a comparison. */
  outdated(review, dir) {
    try {
      return this.print(dir) !== review.print;
    } catch {
      return true;
    }
  }

  async run(record, { tools, dir, review, signal, imports }) {
    const work = { record, tools, dir, signal, imports };
    if (review) await this.#check(work, { whole: true });
    else await this.#rewrite(work);
  }

  async #rewrite(work) {
    const { record, dir, signal, imports } = work,
      clis = [...this.clis().clis];
    let cli = clis.shift(),
      agent = await this.#writer(work, cli),
      session = '',
      since = 0,
      idle = 0,
      failure = '';
    record.rewrite = { said: '', ...record.rewrite, agent: cli.name, rounds: record.rewrite?.rounds ?? 0, ended: '' };
    imports.at(record, 'rewrite', '先给现在的工程留一个备份');
    await this.snapshot(record.projectId, '白鹭 5 重写之前', { signal });
    let found = await this.#check(work);
    for (let round = 1; !found.finished; round++) {
      if (round > this.rounds) return this.#pause(work, `这次写了 ${this.rounds} 轮，先停在这里，可以接着写。`);
      if (idle >= IDLE_ROUNDS)
        return this.#pause(
          work,
          failure
            ? `${cli.name} 连着 ${idle} 轮没有做成：${failure.replace(/[。.]$/, '')}。`
            : `连着 ${idle} 轮没有进展，先停下来。看看还差什么，改过以后可以接着写。`
        );
      const fresh = !session || since >= SESSION_ROUNDS,
        total = ++record.rewrite.rounds,
        stood = this.print(dir, WORK);
      record.rewrite.agent = cli.name;
      imports.at(record, 'rewrite', `第 ${total} 轮：${cli.name} 正在写`);
      const turn = await agent.run(this.#prompt(work, found, { fresh, idle }), {
        resume: fresh ? '' : session,
        images: found.shown,
        // Mending what is left takes less thought than writing a game.
        phase: found.settled ? 'fix' : 'build',
        label: `正在由 ${cli.name} 重写，第 ${total} 轮`
      });
      if (turn.stopped || signal.aborted) throw stopped();
      if (turn.signedOut) {
        this.signedOut(cli);
        cli = clis.shift();
        if (!cli) throw new Error(turn.error);
        agent = await this.#writer(work, cli);
        session = '';
        round--;
        record.rewrite.rounds--;
        continue;
      }
      // The machine or the account stands in the way: another round would end the same.
      if (turn.environment) throw new Error(turn.error);
      failure = turn.ok ? '' : String(turn.error || '没有说明原因').trim();
      record.rewrite.said = cut(turn.ok ? String(turn.text || '').trim() : failure, 1200);
      session = turn.ok ? turn.session || '' : '';
      since = fresh ? 1 : since + 1;
      // An agent that wrote nothing leaves nothing new to look at.
      if (this.print(dir, WORK) === stood) {
        idle++;
        continue;
      }
      this.changed(record.projectId);
      const before = found.score;
      found = await this.#check(work);
      idle = further(before, found.score) ? 0 : idle + 1;
    }
    await this.snapshot(record.projectId, '白鹭 5 重写完成', { signal });
    const { screens } = record.reviews.at(-1),
      ledger = ledgerOf(dir);
    this.say(
      record.projectId,
      [
        `《${record.title}》${finishedWords(ledger, record.reviews.at(-1))}`,
        ...(screens.explained + ledger.changed + ledger.dropped
          ? [
              `有意和原作不同的地方：画面 ${screens.explained} 个，台账里改动 ${ledger.changed} 条、去掉 ${ledger.dropped} 条。原因都写在对照报告和 design/ledger.json 里，请看一遍。`
            ]
          : [])
      ].join('\n\n')
    );
  }

  /** Ends the rounds of a start before the game is finished, and says so where the creator looks. */
  #pause({ record, dir }, why) {
    const last = record.reviews.at(-1),
      seen = !last?.compared
        ? `还没有比过画面${last ? `：${UNCOMPARED[last.lacks]}` : ''}`
        : last.open
          ? `上次对照还有 ${last.open} 处不同`
          : '对照过的画面没有看得见的差别',
      all = `还没有重写完：${openEntries(ledgerOf(dir), last)}；${seen}`;
    record.rewrite.ended = why;
    this.say(record.projectId, `${all}。${why}\n\n在“更多 → 导入白鹭 5 项目”里看对照结果，也从那里接着写。`);
    throw Object.assign(new Error(`${all}。${why}`), { code: 'REWRITE_GOES_ON' });
  }

  /** Takes up an agent. What keeps it from working on this computer is told at once, and not after a first round. */
  async #writer({ record, dir, imports, ...work }, cli) {
    const agent = this.writer(cli, {
      projectId: record.projectId,
      dir,
      writes: PLAN_FILES,
      // The creator sees what the agent says it does beside the number of the round.
      onActivity: ({ note }) =>
        note && imports.at(record, 'rewrite', `第 ${record.rewrite.rounds} 轮：${cut(String(note), 80)}`),
      ...work
    });
    const ready = await agent.checkEnvironment?.();
    if (ready && !ready.ok) throw new Error(ready.message);
    return agent;
  }

  /**
   * Looks at the game as it stands: its types, its tests, its ledger and, where there are steps to play, what it shows
   * beside the original. `whole` has it compared in other windows too, though its ledger is not settled yet.
   */
  async #check(work, { whole = false } = {}) {
    const { record, tools, dir, signal, imports } = work,
      home = imports.folder(record.id),
      print = this.print(dir);
    imports.at(record, 'review', '检查类型，运行规则测试');
    const types = await this.types(dir),
      tests = await this.tests(dir);
    if (signal.aborted) throw stopped();
    const steps = await gatherSteps(dir, path.join(home, 'steps'), { signal }),
      unread = unreadable(path.join(dir, LEDGER));
    let pages = '',
      trouble = '';
    if (steps.files.length && record.study?.complete && !unread) {
      imports.at(record, 'review', '导出网页版');
      try {
        pages = await this.#pages(work, path.join(home, 'pages'));
      } catch (error) {
        if (signal.aborted) throw stopped();
        trouble = error.message;
      }
    }
    const compare = async (view = []) => {
      // The tool takes no ledger that it cannot read, and the last count of its entries still tells how far it was.
      if (unread) return { name: '', out: '', result: { ...NOT_COMPARED, ledger: work.ledger ?? NOT_COMPARED.ledger } };
      const name = `review-${(record.compared = (record.compared ?? 0) + 1)}`,
        out = path.join(home, name);
      // A Wing that breaks off now does not give the next comparison the folder this command may still write into.
      imports.save(record);
      await imports.command(
        record,
        tools,
        'review',
        [
          ...['--study', path.join(home, 'study'), '--game', pages || dir, '--project', dir, '--out', out],
          ...(pages ? steps.files.flatMap(file => ['--steps', file]) : []),
          ...view
        ],
        { signal, onLine: line => this.#heard(work, line) }
      );
      const result = readJsonOr(path.join(out, 'review.json'), null);
      if (!result) throw new Error('对照没有留下结果。');
      work.ledger = result.ledger;
      keepShown(result, out);
      return { name, out, result };
    };
    imports.at(record, 'review', pages ? '两边一起玩，逐屏对照' : '核对台账');
    const clean = types.checked && !types.problems.length && !tests.error && !tests.failed.length,
      first = await compare(),
      settled = !unread && first.result.ledger.status === 'complete',
      shown = [first];
    // What looks alike in one window may be cut off or blurred in another.
    if (pages && passes(first.result) && (whole || (settled && clean)))
      for (const view of otherViews(first.result.view)) {
        imports.at(record, 'review', `换一种屏幕再对照：${view[1]}`);
        const other = await compare(view);
        shown.push(other);
        if (!passes(other.result)) break;
      }
    // The last one is where the comparison ended: the first that failed, or the last of all.
    const last = passes(shown.at(-1).result) ? first : shown.at(-1),
      { result, name, out } = last,
      review = {
        at: new Date().toISOString(),
        print,
        view: result.view ?? '',
        compared: result.status !== 'not compared',
        lacks: result.status !== 'not compared' ? '' : lacking(record.study, { steps, trouble, unread }),
        whole: shown.length === 1 + otherViews(first.result.view).length,
        // The tool reads the ledger closer than a count of its entries does.
        settled,
        unsettled: first.result.ledger.unfinished.length,
        refused: unread ? [] : refused(first.result.ledger, dir),
        ...told(result, name, out, { steps, types, tests, trouble, unread }),
        report: name && `${name}/index.html`
      };
    review.passed = passes(result) && !review.failures.length;
    review.open = review.screens.different + review.screens.missing + review.failures.length;
    record.reviews = [...record.reviews, review].slice(-LISTED_REVIEWS);
    this.#tidy(record, home, name);
    imports.save(record);
    return {
      ...{ types, tests, steps, trouble, unread, result, out, settled },
      shown: pictures(result, out),
      finished: settled && review.passed && review.whole,
      score: {
        open: result.ledger.unfinished.length,
        differs: review.compared ? review.screens.different + review.screens.missing : Infinity,
        alike: review.screens.same + review.screens.close + review.screens.explained,
        types: types.problems.length,
        tests: tests.failed.length + (tests.error ? 1 : 0),
        broken: steps.broken.length + (trouble ? 1 : 0) + (unread ? 1 : 0)
      }
    };
  }

  /** The game as Wing exports it for the web, in a folder. */
  async #pages({ record, signal }, folder) {
    const files = unzipSync(await this.exportPages(record.projectId, signal));
    removeTree(folder);
    for (const [name, bytes] of Object.entries(files)) {
      const file = path.join(folder, name);
      if (name.endsWith('/') || path.relative(folder, file).startsWith('..')) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    return folder;
  }

  #heard({ record, imports }, line) {
    heartbeat();
    const [, name, at, all] = /^Playing (.+) \((\d+) of (\d+)\)$/.exec(line) ?? [],
      [, count] = /^Judging (\d+) screens?$/.exec(line) ?? [];
    if (name) imports.at(record, 'review', `原作和重写版一起玩“${name}”，${at}/${all}`);
    if (count) imports.at(record, 'review', `逐屏比较 ${count} 个画面`);
  }

  /** Keeps the reports of the last comparisons: each holds three pictures of every screen. */
  #tidy(record, home, latest) {
    const kept = new Set(
      [latest, ...record.reviews.slice(-KEPT_REVIEWS).map(one => one.report.split('/')[0])].filter(Boolean)
    );
    for (const name of fs.readdirSync(home))
      if (/^review-\d+$/.test(name) && !kept.has(name)) removeTree(path.join(home, name));
    for (const one of record.reviews)
      if (one.report && !kept.has(one.report.split('/')[0])) Object.assign(one, { report: '', list: [] });
  }

  /**
   * What an agent is asked for. How the rewrite is done stands in the guide of Egret Migrate that lies in the folder;
   * this says what differs in Wing, what the last look found, and what comes next.
   */
  #prompt({ record, dir }, found, { fresh, idle }) {
    const { types, tests, steps, trouble, unread, result, out, settled } = found,
      { ledger } = result,
      all = ledger.units + ledger.does,
      open = ledger.unfinished,
      // The rest was only not filled in yet, and is listed by file below.
      refused = open.filter(one => one.why !== 'empty'),
      files = new Map();
    for (const { unit, thing } of open) files.set(unit, (files.get(unit) ?? 0) + (thing ? 1 : 0));
    const list = (title, rows, most) =>
      rows.length
        ? [
            `${title}\n${rows
              .slice(0, most)
              .map(row => `- ${row}`)
              .join('\n')}${rows.length > most ? `\n- … and ${rows.length - most} more` : ''}`
          ]
        : [];
    const next = [...files]
      .slice(0, NEXT_UNITS)
      .map(([unit, things]) => (things ? `${unit}: ${plural(things, 'thing')} open` : unit));
    return [
      ...(fresh
        ? [
            `# Rewrite an Egret 5 game for Egret 7

This folder is the Egret 7 project that Egret Migrate made of 《${record.title}》, a game for Egret ${record.engineVersion || '5'}. Its pictures, sounds, skins, tables and texts are converted. Its logic is not: you write it anew, until a player can tell no difference from the original.

\`design/how.md\` says how this is done and when the game is finished. \`design.md\` lists the files to write, in their order. Read both in full before you write anything, and keep to them. \`design/original/\` holds the old code and pictures of the original as it ran. \`design/ledger.json\` lists everything the old code does, and you settle each entry there as you go.

You work inside Egret Wing, so a few things differ from \`design/how.md\`:

- Leave out Git, curl, npx, tsc and egret-migrate. When your turn ends, Wing checks the types, runs \`tests/*.test.ts\`, exports the game for the web, plays the old game and the new one with every steps file, compares them, and tells you what it found.
- Steps files are \`${STEPS_FOLDER}/<name>.mjs\`; what several of them share goes into \`${STEPS_FOLDER}/lib/\`. They can read nothing outside that folder. Their player does all that \`design/how.md\` lists, and types and scrolls with \`player.page.keyboard.type\`, \`keyboard.press\`, \`mouse.move\` and \`mouse.wheel\`; the page has nothing else for them. A function you give to \`state\` or \`evaluate\` runs in the page, and sees nothing of the file around it.
- Write in this folder only, and leave \`design/original/\`, \`design/how.md\` and \`types/\` as they are.
- The creator reads every note in the ledger and every reason in its \`differences\`. Give a reason only for a difference that is meant. A mistake is mended, not explained.`
          ]
        : ['Wing has looked at the game after your turn.']),
      `# Where the game is\n\n${all - open.length} of the ${all} entries of the ledger are settled. ${
        !record.study?.complete
          ? 'The original could not be played on this computer, so nothing can be compared: go by the old code.'
          : result.status === 'not compared'
            ? trouble || unread
              ? `The screens could not be compared, as ${unread ? 'the ledger could not be read' : 'the game could not be exported'}.`
              : `The screens were not compared: there is no steps file that can be played in \`${STEPS_FOLDER}/\` yet.`
            : `The last comparison played ${plural(steps.files.length, 'steps file')} in a window of ${result.view}: ${result.screens.same} screens are the same, ${result.screens.close} close, ${result.screens.explained} different on purpose, ${result.screens.different} different, ${result.screens.missing} missing on one side.`
      }${idle ? ' The last turn brought none of this on. Take a smaller piece, and finish it.' : ''}`,
      ...(unread ? [`# ${LEDGER} is no JSON any more\n\n${unread}\n\nMend it first.`] : []),
      ...(trouble ? [`# The game could not be exported\n\n${trouble}`] : []),
      ...list(
        '# Type errors',
        types.problems.map(one => `${one.file}:${one.line} ${one.code} ${one.message}`),
        40
      ),
      ...(tests.error ? [`# The tests did not run\n\n${tests.error}`] : []),
      ...list(
        '# Tests that fail',
        tests.failed.map(one => `${one.name}${one.detail ? `: ${one.detail}` : ''}`),
        20
      ),
      ...list(
        '# Steps files that cannot be played',
        steps.broken.map(one => `${one.name}: ${one.message}`),
        20
      ),
      ...(result.status === 'not compared' || passes(result)
        ? []
        : [
            `# What the comparison found\n\nIts report is ${path.join(out, 'review.txt')}, with the pictures beside it${found.shown.length ? '; those of the worst screens come with this message' : ''}. Look at the pictures before you change anything.\n\n${compared(out)}`
          ]),
      ...list(
        '# Entries of the ledger that are filled in but not settled',
        refused.map(one => `${one.unit}${one.thing ? ` > ${one.thing}` : ''}: ${REFUSED[one.why]?.(one) ?? one.why}`),
        30
      ),
      ...(next.length
        ? [
            `# Files that still have open entries${files.size > NEXT_UNITS ? `, the first ${NEXT_UNITS} of ${files.size}` : ''}\n${next.map(row => `- ${row}`).join('\n')}`
          ]
        : []),
      `# This turn\n\n${
        !steps.files.length && !steps.broken.length
          ? `Begin with the steps files for the ways through the game, since they show you and Wing whether it plays as before: the first visit, each window, a win, a loss, and coming back with an old save. Then write what all other files stand on, \`src/main.ts\`, and the first screens in the order of \`design.md\`.`
          : settled
            ? 'Every entry of the ledger is settled. Mend all that is listed above, and see to what section 7 of `design/how.md` asks for at the end.'
            : 'Mend what is listed above first. Then go on with the next files in the order of `design.md`.'
      } Take as much as you can finish well in this turn. Write a file whole, settle its entries in \`design/ledger.json\` when it is written, and say \`done\` only of what the code does. End with one line that says what now works.`
    ].join('\n\n');
  }
}

/** What kept a look from comparing screens: the tool was given no steps, and compares nothing without them. */
const lacking = (study, { steps, trouble, unread }) =>
  (!study?.complete && 'original') ||
  (unread && 'ledger') ||
  (trouble && 'export') ||
  (steps.broken.length && 'broken') ||
  'steps';

/** What a look gives where the tool was not asked. */
const NOT_COMPARED = {
  status: 'not compared',
  ledger: { status: 'incomplete', units: 0, does: 0, unfinished: [] },
  screens: { same: 0, close: 0, explained: 0, different: 0, missing: 0, list: [] },
  failures: { old: [], new: [] }
};

/** Why a file holds no JSON, or nothing when it does. */
function unreadable(file) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
    return '';
  } catch (error) {
    return error.message.split('\n')[0];
  }
}

/** Why the tool does not take an entry of the ledger as settled. */
const REFUSED = {
  status: one => `its status is ${JSON.stringify(one.status)}, and not done, changed or dropped`,
  'no reason': one => `it is ${one.status}, and its note gives no reason`,
  'no place': () => 'it does not say where it is now',
  plan: one => `${one.place} belongs to the plan and not to the game`,
  'no file': one => `there is no file ${one.place}`,
  'no words': one => `${one.place} does not hold ${JSON.stringify(one.words)}`,
  'no line': one => `${one.place} is past the end of the file, which has ${one.lines} lines`
};

/** The same in the workbench's words, and what it says of an entry that the ledger does not hold any more. */
const NOT_TAKEN = {
  empty: () => '台账里没有这一条了',
  status: one => `状态写的是 ${JSON.stringify(one.status)}，应当是 done、changed 或 dropped`,
  'no reason': one => `标成了 ${one.status}，但没有写明原因`,
  'no place': () => '没有写明现在写在哪里',
  plan: one => `写的 ${one.place} 是计划，不是游戏的文件`,
  'no file': one => `工程里没有它写的文件 ${one.place}`,
  'no words': one => `它写的 ${one.place} 里没有 ${JSON.stringify(one.words)}`,
  'no line': one => `它写的 ${one.place} 超出了文件的末尾，那个文件只有 ${one.lines} 行`
};

/** The entries of the ledger that look settled and are not, in the workbench's words. Those still empty are counted. */
function refused({ unfinished }, dir) {
  const units = readJsonOr(path.join(dir, LEDGER), null)?.units ?? {},
    stands = ({ unit, thing }) => (thing ? units[unit]?.does?.[thing] : units[unit]),
    rows = unfinished
      .filter(one => one.why !== 'empty' || !stands(one))
      .map(one => `${one.unit}${one.thing ? ` 的“${one.thing}”` : ''}：${NOT_TAKEN[one.why]?.(one) ?? one.why}`);
  return rows.length > TOLD_ENTRIES
    ? [...rows.slice(0, TOLD_ENTRIES), `……还有 ${rows.length - TOLD_ENTRIES} 条`]
    : rows;
}

const passes = result => ['same', 'close'].includes(result?.status) && !result.stale;

/** The other windows a finished game is seen in: a longer one, and a phone's with its sharp screen. */
function otherViews(view = '') {
  const [, width, height] = /^(\d+)x(\d+)/.exec(view) ?? [0, 720, 1280],
    lying = Number(width) > Number(height);
  return [
    ['--view', lying ? '1560x720' : '720x1560'],
    ['--view', lying ? '844x390' : '390x844', '--density', '3']
  ];
}

/** Whether a round brought the game on: something was settled, mended, or can be compared that could not before. */
function further(before, now) {
  return (
    now.alike > before.alike || ['open', 'differs', 'types', 'tests', 'broken'].some(name => now[name] < before[name])
  );
}

/** Leaves the pictures the report shows. The tool takes each screen at three moments, to see what moves by itself. */
function keepShown(result, out) {
  const shown = new Set(
    result.screens.list.flatMap(({ file, mark }) => [`old-${file}.png`, `new-${file}.png`, mark ?? ''])
  );
  for (const name of fs.readdirSync(out))
    if (name.endsWith('.png') && !shown.has(name)) removeTree(path.join(out, name));
}

/** What the tool wrote of the screens and sounds, without the open entries of the ledger, which are told apart. */
function compared(out) {
  let text;
  try {
    text = fs.readFileSync(path.join(out, 'review.txt'), 'utf8');
  } catch {
    return '';
  }
  return cut(text.split('\n# Open entries of the ledger')[0].trim(), TOLD_CHARS);
}

const worst = result => [...result.screens.list].sort((one, other) => RANK[one.status] - RANK[other.status]);

/** The pictures of the worst screens: the original, the new game and where they differ. */
function pictures(result, out) {
  return worst(result)
    .filter(one => one.status === 'different' || one.status === 'missing')
    .slice(0, SHOWN_SCREENS)
    .flatMap(one => [`old-${one.file}.png`, `new-${one.file}.png`, one.mark ?? ''])
    .filter(Boolean)
    .map(name => path.join(out, name))
    .filter(file => fs.existsSync(file));
}

/** What the workbench shows of a comparison. */
function told(result, name, out, { steps, types, tests, trouble, unread }) {
  const { same, close, explained, different, missing } = result.screens,
    at = file => (fs.existsSync(path.join(out, file)) ? `${name}/${file}` : ''),
    first = (list, most, say) => [
      ...list.slice(0, most).map(say),
      ...(list.length > most ? [`……还有 ${list.length - most} 条`] : [])
    ];
  return {
    screens: { same, close, explained, different, missing },
    list: worst(result)
      .filter(one => one.status !== 'same')
      .slice(0, 60)
      .map(one => ({
        name: one.name,
        status: one.status,
        old: at(`old-${one.file}.png`),
        new: at(`new-${one.file}.png`),
        diff: one.mark ? at(one.mark) : '',
        notes: notes(one)
      })),
    failures: [
      ...(unread ? [`台账 ${LEDGER} 读不了：${unread}`] : []),
      ...(types.checked ? [] : ['类型没有检查成']),
      ...(types.problems.length ? [`有 ${types.problems.length} 处类型错误，第一处在 ${types.problems[0].file}`] : []),
      ...(tests.error ? [`规则测试没有跑成：${tests.error}`] : []),
      ...first(tests.failed, 5, one => `规则测试没有通过：${one.name}`),
      ...(trouble ? [`导不出网页版：${trouble}`] : []),
      ...first(steps.broken, 5, one => `步骤脚本 ${one.name} 不能用：${one.message}`),
      ...first(result.failures.old, 5, one => `步骤在原作里停下了：${one}`),
      ...first(result.failures.new, 5, one => `步骤在重写版里停下了：${one}`),
      // The tool tells the errors that count from those the original has as well.
      ...first(passes(result) ? [] : (result.errors?.new ?? []), 5, one => `重写版报错：${one}`),
      ...first(
        (result.sounds?.notes ?? []).filter(one => one.status === 'different'),
        5,
        one =>
          one.kind === 'never'
            ? `重写版里始终没有放过声音 ${one.sound}`
            : `声音和原作不同：${one.sound ?? [...(one.new ?? []), ...(one.old ?? [])].join('、')}`
      ),
      ...first(
        (result.states ?? []).filter(one => one.status === 'different'),
        5,
        one =>
          `${one.name} 是 ${cut(JSON.stringify(one.new) ?? '没有', 80)}，原作是 ${cut(JSON.stringify(one.old) ?? '没有', 80)}`
      ),
      ...(result.stale ? ['对照的时候工程又改过，要再对照一次'] : [])
    ]
  };
}

/** What differs on a screen, in short. The whole of it, place by place, is in the report. */
function notes({ purpose, on, words = [], regions = [], errors = [], sizes, slower }) {
  const other = words.filter(one => one.status !== 'same'),
    places = regions.filter(one => one.status !== 'same');
  return [
    ...(purpose ? [`有意不同：${purpose}`] : []),
    ...(on ? [on === 'old' ? '重写版没有拍到这个画面' : '原作没有这个画面'] : []),
    ...errors.map(one => `重写版在这里报错：${one}`),
    ...(sizes ? [`两张图的大小不一样：${sizes[0]}×${sizes[1]} 和 ${sizes[2]}×${sizes[3]}`] : []),
    ...(other.length
      ? [
          `${other.length} 处文字不同：${other
            .slice(0, 4)
            .map(one => `“${cut(String(one.words), 20)}”`)
            .join('、')}`
        ]
      : []),
    ...(places.length ? [`${places.length} 处画面不同`] : []),
    ...(slower ? [`比原作${slower > 0 ? '晚' : '早'} ${Math.abs(slower)} 秒出现`] : [])
  ];
}
