// SPDX-License-Identifier: Apache-2.0
// A stand-in for a local agent such as Codex or Claude Code. It records the arguments and the specification of each
// call, one line each, then does what FAKE_AGENT_MODE says: fails, says it is not signed in, answers with the game in
// FAKE_AGENT_GAME as plain text, or streams the events `codex exec --json` and Claude Code's `--output-format
// stream-json` write. Asked to repair what Wing's engine check found, it answers with the patches in
// FAKE_AGENT_FIX_FILE.
import fs from 'node:fs';

let specification = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) specification += chunk;

const args = process.argv.slice(2);
if (process.env.FAKE_AGENT_LOG) {
  fs.appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ args, specification }) + '\n');
}

if (process.env.FAKE_AGENT_FIX_FILE && specification.includes('PROBLEMS')) {
  const patches = JSON.parse(fs.readFileSync(process.env.FAKE_AGENT_FIX_FILE, 'utf8'));
  process.stdout.write('```json\n' + JSON.stringify({ patches }) + '\n```\n');
  process.exit(0);
}

const mode = process.env.FAKE_AGENT_MODE;
if (mode === 'fail') {
  process.stderr.write('starting\nUsage limit reached for this account\n');
  process.exit(3);
}

// Claude Code that is not signed in says so on standard output, not on standard error.
if (mode === 'signed-out') {
  process.stdout.write('Not logged in · Please run /login\n');
  process.exit(1);
}

const answer = 'Here is the game.\n\n```json\n' + fs.readFileSync(process.env.FAKE_AGENT_GAME, 'utf8') + '\n```\n';
const emit = event => process.stdout.write(JSON.stringify(event) + '\n');
// FAKE_AGENT_PAUSE_MS lets a test watch the events arrive one by one.
const pause = () => new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_AGENT_PAUSE_MS) || 20));

// The plan both agents lay out when asked, step by step.
const PLAN = ['搭建海湾与沙滩场景', '设计八种鱼和它们的稀有度', '编写下网与捕获判定'];

if (mode === 'codex-events') {
  const todo = (event, done) => ({
    type: event,
    item: { id: 'plan', type: 'todo_list', items: PLAN.map((text, index) => ({ text, completed: index < done })) }
  });
  emit({ type: 'thread.started', thread_id: 'thread-1' });
  emit({ type: 'turn.started' });
  emit(todo('item.started', 0));
  await pause();
  emit({
    type: 'item.completed',
    item: { id: 'item_0', type: 'reasoning', text: '**Designing fish tiers**\n\nFrom minnow to whale.' }
  });
  emit({
    type: 'item.started',
    item: {
      id: 'item_1',
      type: 'command_execution',
      command:
        '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'Get-Content C:/Users/someone/.codex/plugins/cache/SKILL.md\'',
      status: 'in_progress'
    }
  });
  emit({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: '先搭建海湾和沙滩场景。' } });
  emit(todo('item.updated', 1));
  await pause();
  emit(todo('item.updated', 2));
  emit({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: answer } });
  // Codex also writes its last message where --output-last-message says.
  const file = args[args.indexOf('--output-last-message') + 1];
  if (args.includes('--output-last-message') && file) fs.writeFileSync(file, answer);
  emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  process.exit(0);
}

if (mode === 'claude-events') {
  const todos = done => ({
    type: 'tool_use',
    name: 'TodoWrite',
    input: {
      todos: PLAN.map((content, index) => ({ content, status: index < done ? 'completed' : 'pending' }))
    }
  });
  emit({ type: 'system', subtype: 'init', model: 'claude-test' });
  emit({
    type: 'stream_event',
    event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }
  });
  emit({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Plan' } }
  });
  emit({
    type: 'assistant',
    message: {
      content: [
        { type: 'text', text: '先把要做的拆成几步。' },
        todos(0),
        { type: 'tool_use', name: 'Read', input: { file_path: 'C:/work/docs/llms.txt' } }
      ]
    }
  });
  emit({ type: 'assistant', message: { content: [todos(2)] } });
  for (let at = 0; at < answer.length; at += 400) {
    const text = answer.slice(at, at + 400);
    emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
    await pause();
  }
  emit({
    type: 'assistant',
    message: {
      content: [
        { type: 'thinking', thinking: '**Laying out the harbour**' },
        { type: 'text', text: answer }
      ]
    }
  });
  emit({ type: 'result', subtype: 'success', is_error: false, result: answer });
  process.exit(0);
}

process.stdout.write(answer);
