// SPDX-License-Identifier: Apache-2.0
// A stand-in for a local agent such as Codex or Claude Code. It records the arguments and the specification it was
// given, then fails or answers with the game in FAKE_AGENT_GAME, as FAKE_AGENT_MODE says.
import fs from 'node:fs';

let specification = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) specification += chunk;

if (process.env.FAKE_AGENT_LOG) {
  fs.writeFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ args: process.argv.slice(2), specification }));
}

if (process.env.FAKE_AGENT_MODE === 'fail') {
  process.stderr.write('starting\nUsage limit reached for this account\n');
  process.exit(3);
}

const game = fs.readFileSync(process.env.FAKE_AGENT_GAME, 'utf8');
process.stdout.write('Here is the game.\n\n```json\n' + game + '\n```\n');
