// SPDX-License-Identifier: Apache-2.0
import { createFullSourceLock } from './full-source-lock.mjs';

const [source] = process.argv.slice(2);
if (!source || process.argv.length !== 3)
  throw Error('Usage: node lock-full-source.mjs <local SnowTemple directory>');
process.stdout.write(JSON.stringify(await createFullSourceLock(source), null, 2) + '\n');
