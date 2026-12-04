#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Stdio MCP entrypoint for external Claude Code / Codex / WorkBuddy clients.
 */
import readline from 'node:readline';
import path from 'node:path';
import { ROOT_DIR } from '../server/index.mjs';
import { MemoryEngine } from '../server/memory-engine.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { AgentOrchestrator } from '../server/agent-orchestrator.mjs';
import { createMcpDispatcher } from '../server/mcp-server.mjs';

const gamesRoot = path.join(ROOT_DIR, 'games');
const memory = new MemoryEngine(gamesRoot);
const byok = new MultimodalByokHub();
const orchestrator = new AgentOrchestrator({ gamesRoot, memory, byok });
const mcp = createMcpDispatcher({
  gamesRoot,
  memory,
  orchestrator,
  llmsTxtPath: path.join(ROOT_DIR, 'vendor', 'egret2d', 'llms.txt')
});

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async line => {
  if (!line.trim()) return;
  try {
    const rpc = JSON.parse(line);
    const reply = await mcp.handleRpc(rpc);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  } catch (err) {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: err?.message || 'Parse error' }
    }) + '\n');
  }
});
