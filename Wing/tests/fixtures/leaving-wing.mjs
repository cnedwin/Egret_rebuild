// SPDX-License-Identifier: Apache-2.0
// A Wing that leaves while its agent works: it starts the agent at the path it is given on a request in the folder it
// is given, and exits as soon as the agent has written its process id to the file it is given (`LINGER_WAIT`). Given
// `signalled` as well, it waits to be told to stop instead, and given `asks`, it stays when it is told to, and says so.
import fs from 'node:fs';
import { tryRunLocalAgentCli } from '../../server/local-agents.mjs';

const [bin, dir, pidFile, leaves] = process.argv.slice(2);
if (leaves === 'asks') process.on('SIGINT', () => process.stdout.write('wait for the work\n'));
tryRunLocalAgentCli(bin, 'codex', 'build the bay', dir, { write: true });
const waiting = setInterval(() => {
  if (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8').trim()) return;
  clearInterval(waiting);
  if (!leaves) process.exit(0);
  process.stdout.write('at work\n');
}, 50);
