#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Stdio MCP entrypoint for external Claude Code / Codex / WorkBuddy clients.
 */
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveBootWingRoot } from '../server/desktop-runtime.mjs';

const BASE_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.EGRET_WING_BASE_DIR) {
  process.env.EGRET_WING_BASE_DIR = BASE_ROOT_DIR;
}
const { activeRootDir } = resolveBootWingRoot({ baseRootDir: BASE_ROOT_DIR });
const importFromActive = rel => import(pathToFileURL(path.join(activeRootDir, 'server', rel)).href);

const [
  { engineVersions },
  { prepareWechat, prepareDouyin },
  { ROOT_DIR },
  { WorkspaceManager },
  { MemoryEngine },
  { MultimodalByokHub },
  { AgentOrchestrator },
  { createMcpDispatcher, loadGameServerTools }
] = await Promise.all([
  importFromActive('engine-versions.mjs'),
  importFromActive('weapp-delivery.mjs'),
  importFromActive('index.mjs'),
  importFromActive('workspace-manager.mjs'),
  importFromActive('memory-engine.mjs'),
  importFromActive('multimodal-byok.mjs'),
  importFromActive('agent-orchestrator.mjs'),
  importFromActive('mcp-server.mjs')
]);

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
const gameServer = await loadGameServerTools?.();
const mcp = createMcpDispatcher({
  gameServer,
  prepareWechatProject: projectPreparer(prepareWechat),
  prepareDouyinProject: projectPreparer(prepareDouyin),
  workspace,
  // A standalone MCP installation can operate on existing sources without the optional engine declarations.
  ensureWritableTarget: (projectId, options) =>
    workspace.writableProject(projectId, undefined, {
      modular: options?.modular ?? 'if-available'
    }),
  memory,
  orchestrator
});

const rl = readline.createInterface({ input: process.stdin, terminal: false });
if (gameServer) {
  const stop = () => rl.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  rl.once('close', () => {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    void gameServer.dispose();
  });
}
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
