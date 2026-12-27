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
import { isFile } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { json } from '../inspect.mjs';
import { notesOf, PLAY, reviewChange } from '../rewrite/review.mjs';
import { changePage, changesIn, toldOf } from './change.mjs';
import { readJson } from './gates.mjs';
import { git, keepOwn, treeOf } from './git.mjs';
import { gatherTools, toolFolder } from './tools.mjs';
import { waysIn } from './ways.mjs';
import { startWing } from './wing.mjs';
import { refuseIn, speaksChinese } from './say.mjs';
import { withoutStop, wordsOf } from './words.mjs';

/** How a game may be played: what stands in its address, the save that it begins with, its chance, and its window. */
const CONDITIONS = ['query', 'storage', 'seed', 'language', 'view', 'density', 'backend'];

/**
 * How the game was played when it was held against its original. The folder of the migration knows all of it, as long as
 * it is there. The project itself keeps what is nobody's secret.
 */
function playedAs(project) {
  const { migration, ...notes } = notesOf(project),
    folder = migration ? path.resolve(project, migration) : `${project}-migration`,
    file = path.join(folder, 'run.json'),
    canAsk = isFile(file),
    options = canAsk ? (readJson(file).options ?? {}) : (notes.with ?? {}),
    known = Object.fromEntries(
      CONDITIONS.filter(name => options[name] !== undefined).map(name => [name, options[name]])
    );
  // The file of a save may be gone by now.
  if (known.storage && !isFile(known.storage)) delete known.storage;
  return { canAsk, known, lacks: canAsk ? [] : (notes.lacks ?? []) };
}

/** The project that `options` name, with its file and the folder of its versions. */
async function projectOf(options) {
  const project = path.resolve(options.project ?? '.'),
    manifest = path.join(project, 'wing.project.json');
  if (!isFile(manifest))
    refuseIn(
      'GUARD_INPUT',
      `There is no project of Egret Wing in ${project}. Run this in the folder of the new project, or name it with --project.`,
      `${project} 里没有 Egret Wing 的工程。请在新工程的文件夹里运行，或者用 --project 指出它。`
    );
  const top = await git(project, ['rev-parse', '--show-toplevel'], { quiet: true });
  if (!top)
    refuseIn(
      'GUARD_INPUT',
      `${project} has no versions to go back to. Keep it in Git.`,
      `${project} 没有用 Git 保存过版本，没有东西可以对照。`
    );
  return { project, manifest, top };
}

const headOf = async (project, from = 'HEAD') =>
  (await git(project, ['rev-parse', '-q', '--verify', `${from}^{commit}`], { quiet: true }))?.trim();

/** The language of a report: that of the game, or that of the computer. */
export const languageOf = options => options.language ?? playedAs(path.resolve(options.project ?? '.')).known.language;

/** Where the last look at a project is noted: beside its versions, as it belongs to none of them. */
async function placeOfLook(project) {
  const folder = await git(project, ['rev-parse', '--git-dir']),
    within = (await git(project, ['rev-parse', '--show-prefix'])).trim().replace(/[^\w-]+/g, '-');
  return path.join(path.resolve(project, folder.trim()), `egret-guard${within && `-${within}`}.json`);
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
  if (!(await git(project, ['status', '--porcelain', '--', '.'])).trim())
    return { status: 'kept', project, isNew: false, ...nothing };
  if (!head) {
    // The first version of all has none to be compared with.
    await keepOwn(project, chinese ? '记下游戏现在的样子' : 'Keep the game as it is now');
    return { status: 'kept', project, isNew: true, ...nothing };
  }
  const place = await placeOfLook(project),
    tree = await treeOf(project),
    last = isFile(place) ? readJson(place) : {},
    // What was looked at a moment ago need not be looked at again.
    {
      changes,
      after = [],
      stopped,
      unseen,
      errors,
      renamed
    } = last.tree === tree && last.head === head
      ? last
      : await guardProject({ ...options, from: undefined, steps: undefined, out: undefined }, { signal, tell }),
    notes = notesOf(project),
    names = new Map([...(notes.names ?? []), ...renamed].map(([what, now]) => [JSON.stringify(what), [what, now]]));
  if (renamed.length)
    fs.writeFileSync(path.join(project, PLAY), json({ schemaVersion: 1, ...notes, names: [...names.values()] }));
  const file = path.join(project, 'design/ledger.json');
  if (changes.length + after.length && isFile(file)) {
    const ledger = readJson(file),
      differences = { ...ledger.differences };
    for (const { text, screens, values = [] } of [...changes, ...after])
      for (const name of [...screens, ...values]) {
        const known = differences[name]?.note ?? differences[name],
          reason = chinese ? `按主人的意思改的：${text}` : `Changed by the owner of the game: ${text}`;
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
  await keepOwn(
    project,
    chinese ? `记下游戏现在的样子${what && `：${what}`}` : `Keep the game as it is now${what && `: ${what}`}`
  );
  return { status: 'kept', project, isNew: true, changes, stopped, unseen, errors };
}

/** Holds the project in `options.project` against its version `options.from`. */
export async function guardProject(options, { signal, tell = () => {} } = {}) {
  const { project, manifest, top } = await projectOf(options),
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
  const { known, lacks, canAsk } = playedAs(project),
    given = Object.fromEntries(
      CONDITIONS.map(name => [name, options[name] ?? known[name]])
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => [name, ['seed', 'density'].includes(name) ? Number(value) : value])
    ),
    chinese = speaksChinese(given.language);
  for (const name of lacks)
    if (name === 'storage' ? !given.storage : ![given.query ?? []].flat().some(one => one.startsWith(`${name}=`)))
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
    tree = isWhole ? await treeOf(project) : undefined;
  const tools = await gatherTools(
      { ...options, source: project },
      { signal, tell: (code, detail) => tell(...[false, true].map(chinese => wordsOf({ code, ...detail }, chinese))) }
    ),
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-guard-')),
    earlier = path.join(work, 'earlier'),
    // Wing brings these two up to date when it opens a project, which is none of the business of a check.
    written = [manifest, path.join(project, 'tsconfig.json')]
      .filter(isFile)
      .map(file => ({ file, content: fs.readFileSync(file) })),
    { engine, engineVersion, width, height } = JSON.parse(written[0].content),
    short = commit.slice(0, 7),
    about =
      from === 'HEAD'
        ? [`the version that was kept last (${short})`, `上次记下的样子（${short}）`]
        : [`${from} (${short})`, `${from}（${short}）`];
  // What changes in them once Wing is gone was changed by somebody who works on the game, so this is done only once.
  let isBack = false;
  const giveBack = () => {
    for (const { file, content } of isBack ? [] : written)
      if (!isFile(file) || !fs.readFileSync(file).equals(content)) fs.writeFileSync(file, content);
    isBack = true;
  };
  /** Leaves nothing behind. The browser ends the whole process on a signal, so none of this may wait. */
  const tidy = () => {
    process.off('exit', tidy);
    giveBack();
    const inProject = args => spawnSync('git', args, { cwd: project, stdio: 'ignore', windowsHide: true });
    inProject(['worktree', 'remove', '--force', earlier]);
    rm(work);
    inProject(['worktree', 'prune']);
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
        const mine = readJson(path.join(folder, 'wing.project.json')),
          id = await wing.open(folder, mine.engine ?? engine ?? engineVersion);
        return wing.pages(id, path.join(work, `${name}-pages`));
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
        ...{ ...pages, ...given, project, out, steps, tell, confined: true, change: { from: about } },
        ...{ seconds: options.seconds ?? 900, executable: options.executable, playwright: tools.playwright },
        page: { 'content-width': String(width ?? 720), 'content-height': String(height ?? 1280) }
      }),
      changes = changesIn(report, steps),
      told = toldOf(changes, chinese),
      // Each thing once, however many ways look for it.
      renamed = [
        ...new Map((report.renamed ?? []).map(({ what, now }) => [JSON.stringify(what), [what, now]])).values()
      ],
      page = path.join(out, 'report.html');
    fs.writeFileSync(
      page,
      changePage(report, changes, { title: JSON.parse(written[0].content).title ?? '', project, canAsk, chinese })
    );
    if (isWhole) fs.writeFileSync(await placeOfLook(project), json({ tree, head: commit, ...told, renamed }));
    return { review: report, page, renamed, ...told };
  } finally {
    tidy();
  }
}
