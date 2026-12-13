// SPDX-License-Identifier: Apache-2.0
// Opt in with one card id. Only these built-in rule tests are executable. Guide text is never an input.
import fs from 'node:fs';
import path from 'node:path';

const checks = [
  {
    id: 'polish-quick-tap',
    game: 'stitch-of-light',
    file: 'tests/input-edges.test.ts',
    name: '两个规则步之间的触屏快点先按后松，轻重键长按不重发'
  },
  {
    id: 'polish-late-claim',
    game: 'lantern-bay-market',
    file: 'tests/offline.test.ts',
    name: 'FIFO receipt numbers survive reload, ordinary collection, reward replay and late callbacks'
  },
  {
    id: 'polish-hint-after-undo',
    game: 'tidelight',
    file: 'tests/hints.test.ts',
    name: '开帆混色关的偏航中盘：奖励指向从该盘面出发的最短下一手'
  }
];

async function replay(args) {
  const check = args.length === 1 && checks.find(item => item.id === args[0]);
  if (!check) return { status: 'refused', allowed: checks.map(item => item.id) };
  const report = { ...check, scope: 'template-rule', status: 'unverified' };
  const games = path.resolve(import.meta.dirname, '../games');
  const dir = path.join(games, check.game);
  try {
    for (const folder of [games, dir, path.join(dir, 'src'), path.join(dir, 'tests')]) {
      if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return report;
    }
    const { runGameTests } = await import('../server/game-tests.mjs');
    const result = await runGameTests(dir, { only: check });
    if (result.matched) report.status = 'passed';
    else if (result.failed.some(item => item.name === check.name)) report.status = 'failed';
  } catch {
    report.reason = 'Could not run the template. Check the Wing dependencies and template files.';
  }
  return report;
}

const result = await replay(process.argv.slice(2));
console.log(JSON.stringify(result));
process.exitCode = result.status === 'passed' ? 0 : result.status === 'refused' ? 2 : 1;
