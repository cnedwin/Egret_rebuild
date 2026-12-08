#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import { engineSourcesFromEnvironment } from '../server/engine-versions.mjs';

const distIndex = path.join(ROOT_DIR, 'dist', 'index.html');
if (!fs.existsSync(distIndex)) {
  console.log('🪽 首次启动正在构建前端静态资源...');
  const { build } = await import('vite');
  await build({ root: ROOT_DIR, logLevel: 'warn' });
}

const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const portArg = args.find(a => a.startsWith('--port='));
const port = portArg ? Number(portArg.split('=')[1]) : Number(process.env.PORT || 4777);

// The engine's releases are read from npm, and from GitHub when npm cannot be reached (`EGRET_WING_ENGINE_OFFLINE=1`
// reads neither).
const app = await createWingServer({ port, engineSources: engineSourcesFromEnvironment() });
console.log(`\n========================================================`);
console.log(`🪽 Egret Wing · 白鹭引擎 7 AI-Native 游戏工作台已就绪`);
console.log(`   本机浏览器打开: ${app.url}`);
console.log(`   无感 MCP 端点 : ${app.url}/mcp`);
console.log(`========================================================\n`);

if (!noOpen) {
  const openCmd =
    process.platform === 'win32'
      ? `start "" "${app.url}"`
      : process.platform === 'darwin'
        ? `open "${app.url}"`
        : `xdg-open "${app.url}"`;
  exec(openCmd);
}
