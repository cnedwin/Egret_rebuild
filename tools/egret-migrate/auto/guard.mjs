// SPDX-License-Identifier: Apache-2.0
/**
 * `egret-migrate guard`: what a change to the game changes for its players. It takes the project as it is now and as it
 * was in an earlier version, plays both along the steps of the project, and shows what looks, sounds or behaves
 * otherwise. The original is not needed for this, so it goes on working for as long as the game is worked on.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { json, refuse } from '../inspect.mjs';
import { reviewChange } from '../rewrite/review.mjs';
import { readJson } from './gates.mjs';
import { git } from './git.mjs';
import { gatherTools, toolFolder } from './tools.mjs';
import { waysIn } from './ways.mjs';
import { startWing } from './wing.mjs';

/** Holds the project in `options.project` against its version `options.from`. */
export async function guardProject(options, { signal, tell = () => {} } = {}) {
  const project = path.resolve(options.project ?? '.'),
    from = options.from ?? 'HEAD',
    manifest = path.join(project, 'wing.project.json');
  if (!isFile(manifest)) refuse('GUARD_INPUT', `There is no project of Egret Wing in ${project}.`);
  const top = await git(project, ['rev-parse', '--show-toplevel'], { quiet: true }),
    commit = top && (await git(project, ['rev-parse', '-q', '--verify', `${from}^{commit}`], { quiet: true }))?.trim();
  if (!top) refuse('GUARD_INPUT', `${project} has no versions to go back to. Keep it in Git.`);
  if (!commit) refuse('GUARD_INPUT', `The project has no version ${from}.`);
  const root = fs.realpathSync.native(top.trim()),
    within = path.relative(root, fs.realpathSync.native(project)),
    steps = options.steps
      ? [options.steps]
          .flat()
          .map(file => path.resolve(file))
          .sort()
      : waysIn(path.join(project, 'design/steps'));
  if (!steps.length) refuse('GUARD_INPUT', 'The project has no steps in design/steps. Name some with --steps.');

  // Both games take minutes to export, so this is said before.
  const out = path.resolve(options.out ?? path.join(os.tmpdir(), `egret-guard-${Date.now()}`));
  if (fs.existsSync(out))
    refuse('REVIEW_OUTPUT', `${out} is there already. Name a new folder with --out, or leave it out.`);
  tell(`The report goes to ${out}`);

  const tools = await gatherTools(
      { ...options, source: project },
      { signal, tell: (code, { what }) => tell(`${code}: ${what}`) }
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
        ? [`the last version (${short})`, `上次提交的版本（${short}）`]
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
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
    inProject(['worktree', 'prune']);
  };
  process.on('exit', tidy);

  async function exportBoth() {
    const place = path.join(earlier, within),
      own = path.join(place, 'wing.project.json');
    await git(project, ['worktree', 'add', '-q', '--detach', earlier, commit]);
    if (!isFile(own)) refuse('GUARD_INPUT', `The version ${from} has no project in this folder yet.`);
    // Wing knows a project by its id, and this is another one for as long as both are compared.
    fs.writeFileSync(own, json({ ...readJson(own), id: `${readJson(own).id}-earlier` }));
    const wing = await startWing({ bin: tools.wing, home: path.join(toolFolder(), '..', 'wing'), signal }),
      pagesOf = async (folder, name) => {
        tell(`Exporting ${name}`);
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
    return await reviewChange({
      ...{ ...pages, project, out, steps, tell, confined: true, change: { from: about } },
      ...{ view: options.view, density: options.density, language: options.language, backend: options.backend },
      ...{ seconds: options.seconds ?? 900, executable: options.executable, playwright: tools.playwright },
      page: { 'content-width': String(width ?? 720), 'content-height': String(height ?? 1280) }
    });
  } finally {
    tidy();
  }
}
