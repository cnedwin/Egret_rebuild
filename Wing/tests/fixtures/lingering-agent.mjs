// SPDX-License-Identifier: Apache-2.0
// A stand-in for Codex that leaves a program running as it ends its turn, as an agent that started a server did. It
// reads its request, starts a program that runs for a minute, answers as `codex exec --json` does and exits with
// LINGER_CODE. The program writes its process id to LINGER_BEAT ten times a second while it runs, so that a test can
// tell it is still the same program before it ends one a turn left.
//
// LINGER_HOLD=pipe: the program keeps the agent's standard output open. LINGER_HOLD=folder: it works in the agent's
// folder, and holds nothing else. LINGER_DETACHED=1 starts it on its own: on Windows without a console of the agent's,
// elsewhere in a session of its own. Without LINGER_HOLD no program is started. With LINGER_CODE other than 0 it says
// on standard error what Codex said when it crashed. With LINGER_WAIT the agent itself beats in that file and waits a
// minute before it answers.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

/** Writes this process's id to `file` now and ten times a second. */
const BEAT =
  "const fs = require('fs'); const beat = () => fs.writeFileSync(process.argv[1], String(process.pid)); beat(); setInterval(beat, 100);";

let request = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) request += chunk;

const hold = process.env.LINGER_HOLD;
if (hold) {
  const program = spawn(
    process.execPath,
    ['-e', `${BEAT} setTimeout(() => process.exit(0), 60000);`, process.env.LINGER_BEAT],
    {
      cwd: process.cwd(),
      detached: process.env.LINGER_DETACHED === '1',
      stdio: hold === 'pipe' ? ['ignore', 'inherit', 'inherit'] : 'ignore',
      windowsHide: true
    }
  );
  program.unref();
  // The turn ends once the program runs, as a server an agent started was running when it replied.
  while (!fs.existsSync(process.env.LINGER_BEAT)) await new Promise(resolve => setTimeout(resolve, 20));
}
if (process.env.LINGER_WAIT) {
  const beat = () => fs.writeFileSync(process.env.LINGER_WAIT, String(process.pid));
  beat();
  setInterval(beat, 100);
  await new Promise(resolve => setTimeout(resolve, 60000));
}

const code = Number(process.env.LINGER_CODE || 0);
if (code) {
  process.stderr.write("thread 'tokio-rt-worker' has overflowed its stack\nfatal runtime error: stack overflow\n");
  process.exit(code);
}
const args = process.argv.slice(2);
const reply = `写好了：${request.trim().split('\n')[0].slice(0, 40)}`;
const emit = event => process.stdout.write(JSON.stringify(event) + '\n');
emit({ type: 'thread.started', thread_id: 'thread-linger-1' });
emit({ type: 'turn.started' });
emit({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: reply } });
const last = args.indexOf('--output-last-message');
if (last >= 0 && args[last + 1]) fs.writeFileSync(args[last + 1], reply);
emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
process.exit(0);
