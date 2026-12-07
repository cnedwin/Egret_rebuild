// SPDX-License-Identifier: Apache-2.0
// A Wing that leaves while its agent works: it starts the agent at the path it is given on a request in the folder it
// is given, and exits as soon as the agent has written its process id to the file it is given (`LINGER_WAIT`).
import fs from 'node:fs';
import { tryRunLocalAgentCli } from '../../server/local-agents.mjs';

const [bin, dir, pidFile] = process.argv.slice(2);
tryRunLocalAgentCli(bin, 'codex', 'build the bay', dir, { write: true });
const waiting = setInterval(() => {
  if (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8').trim()) return;
  clearInterval(waiting);
  process.exit(0);
}, 50);
