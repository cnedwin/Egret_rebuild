// SPDX-License-Identifier: Apache-2.0
import { parseArgs } from 'node:util';
import { gameVersions, personalGame, gitError } from './project/git-project.mjs';

const usage = 'egret-wing git save --project <目录> [--message <版本说明>] | egret-wing git history --project <目录>';

export async function gitCli(args) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) return { usage };
  const [action, ...flags] = args;
  let values;
  try {
    const options = { project: { type: 'string' } };
    if (action === 'save') options.message = { type: 'string' };
    const parsed = parseArgs({ args: flags, options, tokens: true });
    if (
      !['history', 'save'].includes(action) ||
      !parsed.values.project ||
      Object.keys(parsed.values).length !== parsed.tokens.length
    )
      throw Error();
    values = parsed.values;
  } catch {
    throw gitError(400, 'GIT_USAGE', usage);
  }
  const game = personalGame(values.project);
  const result = await gameVersions(game, action, values.message);
  return { ...result, projectId: game.id, projectKey: game.key };
}
