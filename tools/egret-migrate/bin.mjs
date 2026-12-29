#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// This file is read by whatever Node somebody has, and an old one cannot read the rest. So it loads the rest only once
// it knows the version, and is written for old ones itself.
const args = process.argv.slice(2),
  LEAST = 26,
  isOld = Number(process.versions.node.split('.')[0]) < LEAST,
  // These are for people. Whoever sits at a terminal is told in words, and a program reads JSON.
  isForPeople = args[0] === 'auto' || args[0] === 'guard' || args[0] === 'web',
  chinese = /^zh/i.test(Intl.DateTimeFormat().resolvedOptions().locale);

function fail(error) {
  if ((isForPeople || error.isForPeople) && process.stderr.isTTY) {
    // What stopped a migration was told already, and is not said twice.
    if (!error.told) console.error((chinese && error.chinese) || error.message);
    if (error.told)
      console.error(
        chinese
          ? '解决以后，再运行同一条命令，会从这里接着做。'
          : 'Once that is settled, run the same command again. It goes on from here.'
      );
    if (error.code) console.error(chinese ? `（错误码 ${error.code}）` : `(${error.code})`);
  } else
    console.error(
      JSON.stringify({
        status: 'failed',
        diagnostic: { code: error.code || 'MIGRATE_FAILED', message: error.message, details: error.details },
        next: error.next
      })
    );
  process.exitCode = 1;
}

/** What to do about a Node that is too old, in place of whatever went wrong because of it. */
const tooOld = () => ({
  code: 'MIGRATE_NODE',
  message: `Egret Migrate needs Node.js ${LEAST} or newer, and this is ${process.versions.node}. Install it from https://nodejs.org and run the same command again.`,
  chinese: `Egret Migrate 需要 Node.js ${LEAST} 或更新的版本，这台电脑上现在用的是 ${process.versions.node}。请到 https://nodejs.org 下载安装，然后重新打开终端，再运行同一条命令。`
});

(isOld && isForPeople
  ? Promise.reject(tooOld())
  : import('./cli.mjs').then(
      tool => tool.runCli(args),
      error => Promise.reject(isOld ? tooOld() : error)
    )
)
  .catch(fail)
  .then(() => {
    // A steps file may leave a timer or a connection of its own, and the command would wait for it.
    if (['auto', 'guard', 'web', 'compare', 'study', 'review'].includes(args[0]))
      process.stdout.write('', () => process.stderr.write('', () => process.exit()));
  });
