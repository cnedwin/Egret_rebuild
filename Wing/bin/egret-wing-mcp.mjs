#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Stdio MCP entrypoint for external Claude Code / Codex / WorkBuddy clients.
 */
import readline from 'node:readline';
import { engineVersions } from '../server/engine-versions.mjs';
import { prepareWechat, prepareDouyin } from '../server/weapp-delivery.mjs';
import path from 'node:path';
import { ROOT_DIR } from '../server/index.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';
import { MemoryEngine } from '../server/memory-engine.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { AgentOrchestrator } from '../server/agent-orchestrator.mjs';
import { createMcpDispatcher } from '../server/mcp-server.mjs';

const gamesRoot = path.join(ROOT_DIR, 'games');
const workspace = new WorkspaceManager({ templatesRoot: gamesRoot });
const resolveProjectDir = projectId => workspace.resolveProjectDir(projectId);
const memory = new MemoryEngine(gamesRoot, resolveProjectDir);
const byok = new MultimodalByokHub();
const orchestrator = new AgentOrchestrator({
  gamesRoot,
  memory,
  byok,
  resolveProjectDir,
  getCreateRootDir: () => workspace.getUserWorkspaceRoot()
});
const engines = engineVersions();
function projectPreparer(prepare) {
  return (id, options) => {
    const { dir: projectDir } = workspace.requireProject(id);
    return prepare(
      {
        projectDir,
        projectId: id,
        vendorDir: engines.resolveProject(projectDir).dir,
        sdkPath: path.join(ROOT_DIR, 'public', 'runtime', 'wing-sdk.mjs')
      },
      { build: options.build, launch: false, outputBaseDir: workspace.getUserWorkspaceRoot() }
    );
  };
}
const mcp = createMcpDispatcher({
  prepareWechatProject: projectPreparer(prepareWechat),
  prepareDouyinProject: projectPreparer(prepareDouyin),
  workspace,
  ensureWritableTarget: projectId => workspace.ensureWritableTarget(projectId),
  memory,
  orchestrator
});

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async line => {
  if (!line.trim()) return;
  try {
    const rpc = JSON.parse(line);
    const reply = await mcp.handleRpc(rpc);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err?.message || 'Parse error' }
      }) + '\n'
    );
  }
});
