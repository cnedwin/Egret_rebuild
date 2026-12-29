// SPDX-License-Identifier: Apache-2.0
/**
 * Begins the rewrite of an old game: a project of Egret 7 that opens in Wing and runs at once, with all of the original in
 * it that a rule can carry over. What is left is what a person or an agent writes anew, named in design/ledger.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { refuse } from '../inspect.mjs';
import { ORIGINS } from '../origins/index.mjs';

export async function beginRewrite(options) {
  const out = path.resolve(options.out),
    study = path.resolve(options.study),
    file = path.join(study, 'ledger.json'),
    // Somebody may have made it beforehand, or stand in it.
    isMade = isFolder(out);
  if (isMade ? fs.readdirSync(out).length : fs.existsSync(out))
    refuse('REWRITE_OUTPUT', 'The output folder holds something. Name a new one.');
  if (!isFile(file)) refuse('REWRITE_INPUT', '--study is the folder that `egret-migrate study` wrote.');
  const ledger = JSON.parse(fs.readFileSync(file, 'utf8')),
    { begin, guide } = ORIGINS[ledger.origin ?? 'egret5'];
  try {
    return await begin({ options: { ...options, guide: options.guide?.(guide) }, out, study, ledger });
  } catch (error) {
    if (isMade) for (const name of fs.readdirSync(out)) rm(path.join(out, name));
    else rm(out);
    throw error;
  }
}
