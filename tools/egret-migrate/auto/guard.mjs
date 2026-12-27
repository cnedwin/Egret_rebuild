// SPDX-License-Identifier: Apache-2.0
/**
 * `egret-migrate guard`: what a change to the game changes for its players. It takes the project as it is now and as it
 * was in an earlier version, plays both along the steps of the project, and shows what looks, sounds or behaves
 * otherwise. The original is not needed for this, so it goes on working for as long as the game is worked on.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { json, refuse } from '../inspect.mjs';
import { reviewChange } from '../rewrite/review.mjs';
import { readJson } from './gates.mjs';
import { git } from './git.mjs';
import { gatherTools, toolFolder } from './tools.mjs';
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
    folder = path.join(project, 'design/steps'),
    steps = [
      options.steps ?? (fs.existsSync(folder) ? fs.readdirSync(folder).filter(file => file.endsWith('.mjs')) : [])
    ]
      .flat()
      .map(file => (options.steps ? path.resolve(file) : path.join(folder, file)))
      .sort();
  if (!steps.length) refuse('GUARD_INPUT', 'The project has no steps in design/steps. Name some with --steps.');

  const tools = await gatherTools(
      { ...options, source: project },
      { signal, tell: (code, { what }) => tell(`${code}: ${what}`) }
    ),
    out = path.resolve(options.out ?? path.join(os.tmpdir(), `egret-guard-${Date.now()}`)),
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-guard-')),
    earlier = path.join(work, 'earlier'),
    wing = await startWing({ bin: tools.wing, home: path.join(toolFolder(), '..', 'wing'), signal });
  try {
    const { engine, engineVersion, width, height } = readJson(manifest),
      about = `${from === 'HEAD' ? 'the last version' : from} (${commit.slice(0, 7)})`;
    const pagesOf = async (place, name) => {
      tell(`Exporting ${name}`);
      const own = readJson(path.join(place, 'wing.project.json'));
      return wing.pages(
        await wing.open(place, own.engine ?? engine ?? engineVersion),
        path.join(work, `${name}-pages`)
      );
    };
    await git(project, ['worktree', 'add', '-q', '--detach', earlier, commit]);
    const place = path.join(earlier, within),
      own = path.join(place, 'wing.project.json');
    if (!isFile(own)) refuse('GUARD_INPUT', `The version ${from} has no project in this folder yet.`);
    // Wing knows a project by its id, and this is another one for as long as both are compared.
    fs.writeFileSync(own, json({ ...readJson(own), id: `${readJson(own).id}-earlier` }));
    const before = await pagesOf(place, 'earlier'),
      game = await pagesOf(project, 'now');
    return await reviewChange({
      ...{ before, game, project, out, steps, tell, confined: true, change: { from: about } },
      ...{ view: options.view, density: options.density, language: options.language, backend: options.backend },
      ...{ seconds: options.seconds ?? 900, executable: options.executable, playwright: tools.playwright },
      page: { 'content-width': String(width ?? 720), 'content-height': String(height ?? 1280) }
    });
  } finally {
    await wing.stop();
    await git(project, ['worktree', 'remove', '--force', earlier], { quiet: true });
    fs.rmSync(work, { recursive: true, force: true });
    await git(project, ['worktree', 'prune'], { quiet: true });
  }
}
