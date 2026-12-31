// SPDX-License-Identifier: Apache-2.0
/**
 * `egret-migrate guard`: what a change to the game changes for its players. It takes the project as it is now and as it
 * was in an earlier version, plays both along the steps of the project, and shows what looks, sounds or behaves
 * otherwise. The original is not needed for this, so it goes on working for as long as the game is worked on.
 *
 * `--keep` makes the game as it is now the one to compare with, and writes down what its owner changed: under which name
 * the steps find a thing by now, and which screens are otherwise than in the original on purpose.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFile, isFolder } from '../classic-project.mjs';
import { toolFolder } from '../doctor.mjs';
import { rm } from '../files.mjs';
import { hash, json } from '../inspect.mjs';
import { notesOf, PLAY, reviewChange } from '../rewrite/review.mjs';
import { queryOf } from '../rewrite/study.mjs';
import { changePage, changesIn, toldOf } from './change.mjs';
import { readJson } from './gates.mjs';
import { git, keepOwn, ownEnvironment, treeOf } from './git.mjs';
import { gatherTools, weightOf } from './tools.mjs';
import { waysBy, waysIn } from './ways.mjs';
import { placeOfWeb } from './web.mjs';
import { lend, projectAt, startWing } from './wing.mjs';
import { refuseIn, speaksChinese } from './say.mjs';
import { RECORD, writeSite } from './site.mjs';
import { nameOfWay, toGo, withoutStop, wordsOf } from './words.mjs';

/** How a game may be played: what stands in its address, the save that it begins with, its chance, and its window. */
const CONDITIONS = ['query', 'storage', 'seed', 'language', 'view', 'density', 'backend', 'online'];

/** Where the migration of a project is, if it was not deleted since. */
export function migrationOf(project) {
  const { migration } = notesOf(project);
  return migration ? path.resolve(project, migration) : `${project}-migration`;
}
/**
 * How the game was played when it was held against its original. The folder of the migration knows all of it, as long as
 * it is there. The project itself keeps what is nobody's secret.
 */
function playedAs(project) {
  const notes = notesOf(project),
    file = path.join(migrationOf(project), 'run.json'),
    canAsk = isFile(file),
    options = canAsk ? (readJson(file).options ?? {}) : (notes.with ?? {}),
    known = Object.fromEntries(
      CONDITIONS.filter(name => options[name] !== undefined).map(name => [name, options[name]])
    );
  // The file of a save may be gone by now.
  const isLost = Boolean(known.storage) && !isFile(known.storage);
  if (isLost) delete known.storage;
  return { canAsk, known, lacks: canAsk ? (isLost ? ['storage'] : []) : (notes.lacks ?? []) };
}

/** The version before what the AI changed last for the owner of a project, as far as the migration knows it. */
function sinceOf(project) {
  const file = path.join(migrationOf(project), 'run.json');
  return isFile(file) ? readJson(file).since?.slice(0, 7) : undefined;
}

/** What of a project the players get. The rest checks it, tells about it, or is for a new version. */
const PLAYED = /^(?:(?:src|assets)\/|(?:tables|layout|tuning|slots|wing\.game)\.json$)/;
/** The files of the game that are not what they were in a version of it. */
const changedSince = async (project, commit, tree) =>
  (await git(project, ['diff-tree', '-r', '--name-only', '--no-renames', '--relative', '-z', commit, tree, '--', '.']))
    .split('\0')
    .filter(name => PLAYED.test(name));

/** The project that `options` name, with its file and the folder of its versions. */
async function projectOf(options) {
  const project = projectAt(options, 'GUARD_INPUT'),
    top = await git(project, ['rev-parse', '--show-toplevel'], { quiet: true });
  if (!top)
    refuseIn(
      'GUARD_INPUT',
      `${project} has no versions to go back to. Keep it in Git.`,
      `${project} 没有用 Git 保存过版本，没有东西可以对照。`
    );
  return { project, top };
}

const headOf = async (project, from = 'HEAD') =>
  (await git(project, ['rev-parse', '-q', '--verify', `${from}^{commit}`], { quiet: true }))?.trim();

/** Whether everything in the project belongs to a version of it, as whoever has it told Git what does not. */
const isKept = async project =>
  !(await git(project, ['status', '--porcelain', '--untracked-files=normal', '--', '.'], { own: true })).trim();

/** A version as whoever has the game knows it, in both languages: when it was kept, and with which words. */
async function versionOf(project, commit, from) {
  const told = await git(project, ['log', '-1', '--format=%ct %s', commit]),
    [, seconds, words] = /^(\d+) (.*)/.exec(told),
    at = new Date(seconds * 1000),
    time = [at.getHours(), at.getMinutes()].map(one => String(one).padStart(2, '0')).join(':'),
    day = [
      `${at.toLocaleString('en', { month: 'short' })} ${at.getDate()}`,
      `${at.getMonth() + 1} 月 ${at.getDate()} 日`
    ],
    // Whoever gave it a name of its own knows it by that.
    name = commit.startsWith(from) || from === 'HEAD' ? commit.slice(0, 7) : from;
  return from === 'HEAD'
    ? [`the version that was kept last (${day[0]}, ${time}, ${name})`, `上次记下的样子（${day[1]} ${time}，${name}）`]
    : [`the version of ${day[0]}, ${time}: “${words}” (${name})`, `${day[1]} ${time} 的版本：“${words}”（${name}）`];
}

/** The language of a report: that of the game, or that of the computer. */
export const languageOf = options => options.language ?? playedAs(path.resolve(options.project ?? '.')).known.language;

/** Where the last look at a project is noted: beside its versions, as it belongs to none of them. */
async function placeOfLook(project) {
  const folder = await git(project, ['rev-parse', '--git-dir']),
    within = (await git(project, ['rev-parse', '--show-prefix'])).trim().replace(/[^\w-]+/g, '-');
  return path.join(path.resolve(project, folder.trim()), `egret-guard${within && `-${within}`}.json`);
}

/** What a look says that `--keep` writes down. */
const SAID = ['changes', 'after', 'stopped', 'unseen', 'errors', 'renamed'],
  /** The look at a project as it is played without a say in how. */
  USUAL = 'usual';
/** Whatever any of some looks at one state of a project saw, as when one of them was in another window. */
const together = looks =>
  Object.fromEntries(
    SAID.map(name => [
      name,
      [...new Map(looks.flatMap(one => one[name] ?? []).map(each => [JSON.stringify(each), each])).values()]
    ])
  );
/** The looks at a project in this very state, by how it was played. */
function looksAt(place, tree, head) {
  const last = isFile(place) ? readJson(place) : {};
  return last.tree === tree && last.head === head ? (last.looks ?? {}) : {};
}
/** The folder for players, when it was made before some files of the project were changed. */
function staleWeb(project, files) {
  const web = placeOfWeb(project),
    timeOf = file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs,
    made = timeOf(path.join(web, RECORD)) ?? 0;
  if (!isFolder(web)) return undefined;
  // A file that is gone does not tell since when.
  return files.some(one => (timeOf(path.join(project, one)) ?? Infinity) > made) ? web : undefined;
}
/** A name for how a look has the game played. What stands in its address may be a secret, so that is not in it. */
function howPlayed(options) {
  const asked = CONDITIONS.filter(name => options[name] !== undefined).map(name => [name, options[name]]);
  return asked.length ? hash(JSON.stringify(asked)) : USUAL;
}

/**
 * Makes the project as it is now the version that it is held against from then on. What its owner changed is written down
 * with it: the names under which the steps find things by now, and for every screen how it differs from the original on
 * purpose. Without the latter a later `auto` would take the changes of the owner for mistakes.
 */
export async function keepProject(options, { signal, tell } = {}) {
  const { project } = await projectOf(options),
    chinese = speaksChinese(languageOf(options)),
    head = await headOf(project),
    nothing = { changes: [], stopped: [], unseen: [], errors: [] };
  if (await isKept(project)) return { status: 'kept', project, isNew: false, ...nothing };
  if (!head) {
    // The first version of all has none to be compared with.
    await keepOwn(project, chinese ? '记下游戏现在的样子' : 'Keep the game as it is now');
    return { status: 'kept', project, isNew: true, ...nothing };
  }
  // What was looked at a moment ago need not be looked at again.
  const tree = await treeOf(project),
    looks = looksAt(await placeOfLook(project), tree, head),
    web = staleWeb(project, await changedSince(project, head, tree));
  looks[USUAL] ??= await guardProject(
    { ...options, from: undefined, steps: undefined, out: undefined },
    { signal, tell }
  );
  const { changes, after, stopped, unseen, errors, renamed } = together(Object.values(looks)),
    notes = notesOf(project),
    isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other),
    names = new Map(
      [
        // The name by which the earlier version was found has gone. One that stands elsewhere stays beside the new one.
        ...(notes.names ?? []).filter(
          ([what, now]) => !renamed.some(one => isSame(one[0], what) && isSame(one[2], now))
        ),
        ...renamed.map(([what, now]) => [what, now])
      ].map(one => [JSON.stringify(one), one])
    );
  if (renamed.length)
    fs.writeFileSync(path.join(project, PLAY), json({ schemaVersion: 1, ...notes, names: [...names.values()] }));
  const file = path.join(project, 'design/ledger.json');
  if (changes.length + after.length && isFile(file)) {
    const ledger = readJson(file),
      differences = { ...ledger.differences };
    for (const { text, screens, values = [] } of [...changes, ...after])
      for (const name of [...screens, ...values]) {
        const known = differences[name]?.note ?? differences[name],
          reason = chinese ? `你自己改的：${text}` : `You changed this yourself: ${text}`;
        if (known?.includes(text)) continue;
        differences[name] = known ? `${withoutStop(known)}${chinese ? '；' : '; '}${reason}` : reason;
      }
    fs.writeFileSync(file, json({ ...ledger, differences }));
  }
  const what = changes.length
    ? changes
        .slice(0, 3)
        .map(one => one.text)
        .join(chinese ? '；' : '; ')
    : '';
  const isNew = await keepOwn(
    project,
    chinese ? `记下游戏现在的样子${what && `：${what}`}` : `Keep the game as it is now${what && `: ${what}`}`
  );
  return { ...{ status: 'kept', project, isNew, changes, stopped, unseen, errors }, ...(web && { web }) };
}

/** Holds the project in `options.project` against its version `options.from`. */
export async function guardProject(options, { signal, tell = () => {} } = {}) {
  const { project, top } = await projectOf(options),
    from = options.from ?? 'HEAD',
    commit = await headOf(project, from);
  if (!commit) refuseIn('GUARD_INPUT', `The project has no version ${from}.`, `工程里没有 ${from} 这个版本。`);
  const root = fs.realpathSync.native(top.trim()),
    within = path.relative(root, fs.realpathSync.native(project)),
    steps = options.steps
      ? [options.steps]
          .flat()
          .map(file => path.resolve(file))
          .sort()
      : waysIn(path.join(project, 'design/steps'));
  if (!steps.length)
    refuseIn(
      'GUARD_INPUT',
      'The project has no steps in design/steps. Name some with --steps.',
      '工程的 design/steps 里没有步骤脚本。可以用 --steps 指定。'
    );

  // Both games take minutes to export, so this is said before.
  const out = path.resolve(options.out ?? path.join(os.tmpdir(), `egret-guard-${Date.now()}`));
  if (fs.existsSync(out))
    refuseIn(
      'REVIEW_OUTPUT',
      `${out} is there already. Name a new folder with --out, or leave it out.`,
      `${out} 已经有东西了。用 --out 换一个新文件夹，或者不写 --out。`
    );
  tell(`The report goes to ${out}`, `报告会放在 ${out}`);
  const kept = await isKept(project),
    // What the AI changed for its owner was kept when it was done.
    unchanged = from === 'HEAD' && kept && { since: sinceOf(project) };
  if (unchanged)
    tell(
      `Nothing has changed since the game was kept last, so both sides are the same game. To look further back, add --from ${unchanged.since ?? '<version>'}.`,
      `和上次记下的一样，没有新的改动，所以两边是同一份游戏。想和更早的样子比，加上 --from ${unchanged.since ?? '<版本号>'}。`
    );
  const { known, lacks, canAsk } = playedAs(project),
    // What is given now joins what is known: a token that was missing takes nothing else away.
    query = queryOf({ query: options.query }, known.query).slice(1) || undefined,
    given = Object.fromEntries(
      CONDITIONS.map(name => [name, name === 'query' ? query : (options[name] ?? known[name])])
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => [name, ['seed', 'density'].includes(name) ? Number(value) : value])
    ),
    chinese = speaksChinese(given.language);
  for (const name of lacks)
    if (name === 'storage' ? !given.storage : !new URLSearchParams(given.query).has(name))
      tell(
        name === 'storage'
          ? 'The game was once played with a save that is not here. Some ways may end early without it. Name it with --storage.'
          : `The game was once played with ${name} in its address, whose value is not kept here. Give it with --query ${name}=…`,
        name === 'storage'
          ? '当初试玩时带着一份存档，这里没有。少了它，有的走法可能走不完。可以用 --storage 指出来。'
          : `当初试玩时网址里带着 ${name}，它的值没有写进工程。需要的话加上 --query ${name}=……`
      );

  // What is looked at is the game as it is at this moment, whatever happens to it in the meantime.
  const isWhole = !options.steps && from === 'HEAD',
    tree = await treeOf(project),
    files = await changedSince(project, commit, tree);
  const tools = await gatherTools(
      { ...options, source: project },
      { signal, tell: (code, detail) => tell(...[false, true].map(chinese => wordsOf({ code, ...detail }, chinese))) }
    ),
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-guard-')),
    earlier = path.join(work, 'earlier'),
    giveBack = lend(project),
    { title = '', width, height } = readJson(path.join(project, 'wing.project.json')),
    about = await versionOf(project, commit, from),
    called = Object.fromEntries(
      Object.entries(waysBy(steps)).map(([name, way]) => [name, [false, true].map(isIn => nameOfWay(way, isIn))])
    );
  /** Leaves nothing behind. The browser ends the whole process on a signal, so none of this may wait. */
  const tidy = () => {
    process.off('exit', tidy);
    giveBack();
    const inProject = args =>
      spawnSync('git', args, { cwd: project, stdio: 'ignore', windowsHide: true, env: ownEnvironment() });
    inProject(['worktree', 'remove', '--force', earlier]);
    rm(work);
  };
  process.on('exit', tidy);

  async function exportBoth() {
    const place = path.join(earlier, within),
      own = path.join(place, 'wing.project.json');
    await git(project, ['worktree', 'add', '-q', '--detach', earlier, commit]);
    if (!isFile(own))
      refuseIn(
        'GUARD_INPUT',
        `The version ${from} has no project in this folder yet.`,
        `${from} 那个版本里，这个文件夹还没有工程。`
      );
    // Wing knows a project by its id, and this is another one for as long as both are compared.
    fs.writeFileSync(own, json({ ...readJson(own), id: `${readJson(own).id}-earlier` }));
    const wing = await startWing({ bin: tools.wing, home: path.join(toolFolder(), '..', 'wing'), signal }),
      pagesOf = async (folder, name) => {
        tell(
          `Exporting the game as it ${name === 'now' ? 'is now' : 'was'}`,
          name === 'now' ? '导出现在的游戏' : '导出之前的版本'
        );
        // Resolve the choice independently. After a reset, engineVersion can still name the original release.
        const mine = readJson(path.join(folder, 'wing.project.json')),
          id = await wing.open(folder, mine.engine ?? 'default');
        return writeSite(await wing.site(id), path.join(work, `${name}-pages`));
      };
    try {
      return { before: await pagesOf(place, 'earlier'), game: await pagesOf(project, 'now') };
    } finally {
      await wing.stop();
      giveBack();
    }
  }
  try {
    const pages = await exportBoth();
    signal?.throwIfAborted();
    const report = await reviewChange({
        ...{ ...pages, ...given, project, out, steps, called, confined: true, change: { from: about } },
        // What takes less than a minute is over before anybody asks.
        tell: (en, zh, left) =>
          left > 60 ? tell(`${en}, ${toGo(left, false)}`, `${zh}，${toGo(left, true)}`) : tell(en, zh),
        earlier: path.join(earlier, within),
        ...{ seconds: options.seconds ?? 900, executable: options.executable, playwright: tools.playwright },
        page: { 'content-width': String(width ?? 720), 'content-height': String(height ?? 1280) }
      }),
      changes = { ...changesIn(report, steps), files },
      told = toldOf(changes, chinese),
      // Each thing once, however many ways look for it.
      renamed = [
        ...new Map(
          (report.renamed ?? []).map(({ what, now, was }) => [
            JSON.stringify([what, now]),
            [what, now, ...(was === undefined ? [] : [was])]
          ])
        ).values()
      ],
      page = path.join(out, 'report.html');
    fs.writeFileSync(
      page,
      changePage(report, changes, { title, project, migration: migrationOf(project), canAsk, isKept: kept, chinese })
    );
    if (isWhole) {
      const place = await placeOfLook(project),
        looks = { ...looksAt(place, tree, commit), [howPlayed(options)]: { ...told, renamed } };
      fs.writeFileSync(place, json({ tree, head: commit, looks }));
    }
    return {
      ...{ review: report, page, renamed, ...told, isKept: kept, megabytes: Math.round(weightOf(out) ?? 0) },
      ...(unchanged && { unchanged })
    };
  } finally {
    tidy();
  }
}
