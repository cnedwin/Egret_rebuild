// SPDX-License-Identifier: Apache-2.0
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const run = promisify(execFile);

export function parseEvents(stdout) {
  const events = stdout
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => JSON.parse(line));
  const messages = events.filter(e => e.type === 'item.completed').map(e => e.item);
  const completed = events.filter(e => e.type === 'turn.completed');
  const finals = messages.filter(i => i.type === 'agent_message' && (!i.phase || i.phase === 'final_answer'));
  const usage = completed[0]?.usage ?? null;
  if (usage && !['input_tokens', 'output_tokens'].every(k => Number.isSafeInteger(usage[k]) && usage[k] >= 0))
    throw Error('Bad usage event');
  if (
    completed.length !== 1 ||
    events.some(e => e.type === 'turn.failed') ||
    finals.length !== 1 ||
    messages.some(i => !['agent_message', 'reasoning'].includes(i.type))
  )
    return { usage, error: 'Unexpected CLI event, non-message tool or failed turn' };
  return { usage, text: finals[0].text };
}

// The only network-capable path. A new read-only CLI conversation per sheet,
// with a neutral filename and no previous turns, game directory or answer key.
export async function codex({ systemPrompt, userPrompt, png }, signal, model) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,78}$/.test(model)) throw Error('Invalid model ID');
  const cwd = await mkdtemp(join(tmpdir(), 'motion-sheet-'));
  try {
    await writeFile(join(cwd, 'sheet.png'), png, { mode: 0o600, flag: 'wx' });
    const args = [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '--sandbox',
      'read-only',
      '--disable',
      'shell_tool',
      '--disable',
      'apps',
      '-c',
      'mcp_servers={}',
      '-c',
      'web_search="disabled"',
      '-c',
      'model_reasoning_effort="low"',
      '--model',
      model,
      '--json',
      '--image',
      'sheet.png',
      '-'
    ];
    const task = run('codex', args, {
      cwd,
      signal,
      timeout: 115000,
      maxBuffer: 2 ** 21,
      env: { ...process.env, RUST_LOG: 'error' }
    });
    task.child.stdin.on('error', () => {});
    task.child.stdin.end(systemPrompt + '\n\n' + userPrompt);
    let output;
    try {
      output = (await task).stdout;
    } catch (e) {
      // Do not retain arbitrary CLI diagnostics, environment or account details.
      return {
        error: signal?.aborted || e.killed ? 'CLI timeout or abort' : 'CLI exit ' + String(e.code),
        usage: null
      };
    }
    try {
      return parseEvents(output);
    } catch {
      return { error: 'Malformed CLI response stream', usage: null };
    }
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}
