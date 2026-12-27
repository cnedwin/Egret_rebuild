#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import { runCli } from './cli.mjs';

const args = process.argv.slice(2);

runCli(args)
  .catch(error => {
    console.error(
      JSON.stringify({
        status: 'failed',
        diagnostic: { code: error.code ?? 'MIGRATE_FAILED', message: error.message, details: error.details },
        next: error.next
      })
    );
    process.exitCode = 1;
  })
  .then(() => {
    // A steps file may leave a timer or a connection of its own, and the command would wait for it.
    if (['auto', 'guard', 'compare', 'study', 'review'].includes(args[0]))
      process.stdout.write('', () => process.stderr.write('', () => process.exit()));
  });
