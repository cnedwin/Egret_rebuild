#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { exec, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveBootWingRoot, recordBootFailureAndRollback } from '../server/desktop-runtime.mjs';

const ENTRY_SCRIPT_PATH = fileURLToPath(import.meta.url);
const BASE_ROOT_DIR = path.resolve(path.dirname(ENTRY_SCRIPT_PATH), '..');
if (!process.env.EGRET_WING_BASE_DIR) {
  process.env.EGRET_WING_BASE_DIR = BASE_ROOT_DIR;
}

const args = process.argv.slice(2);
// The active application may run from a newer OTA slot. Reserve its signing data before starting tooling.
const appleEnv = Object.create(null);
for (const key of Object.keys(process.env)) {
  if (!/^EGRET_ASC_/i.test(key)) continue;
  if (args[0] === 'apple') appleEnv[key] = process.env[key];
  delete process.env[key];
}
const mobileEnv = { ...process.env };
for (const key of Object.keys(process.env))
  if (
    /^(EGRET_ANDROID_(KEYSTORE|STORE_PASSWORD|KEY_PASSWORD|KEY_ALIAS)|APPLE_TEAM_ID|WING_HARMONY_(SIGN_DIR|SIGN_NAME|SIGN_MODE|KEY_ALIAS|KEY_PASSWORD|STORE_PASSWORD))$/i.test(
      key
    )
  )
    delete process.env[key];
const noOpen = args.includes('--no-open');
const portArg = args.find(a => a.startsWith('--port='));
const port = portArg ? Number(portArg.split('=')[1]) : Number(process.env.PORT || 4777);

async function bootFromRoot(targetRootDir) {
  const distIndex = path.join(targetRootDir, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    console.log('🪽 首次启动正在构建前端静态资源...');
    const { build } = await import('vite');
    await build({ root: targetRootDir, logLevel: 'warn' });
  }
  const serverMod = await import(pathToFileURL(path.join(targetRootDir, 'server', 'index.mjs')).href);
  const engineMod = await import(pathToFileURL(path.join(targetRootDir, 'server', 'engine-versions.mjs')).href);
  // The engine's releases are read from npm, and from GitHub when npm cannot be reached (`EGRET_WING_ENGINE_OFFLINE=1`
  // reads neither).
  return serverMod.createWingServer({
    workbenchLaunch: true,
    port,
    baseRootDir: BASE_ROOT_DIR,
    mobileEnv,
    engineSources: engineMod.engineSourcesFromEnvironment(),
    async onRestart(activeServer) {
      const boundPort = activeServer.port;
      await activeServer.close();
      if (process.env.EGRET_WING_DESKTOP_SHELL !== '1') {
        const child = spawn(process.execPath, [ENTRY_SCRIPT_PATH, '--no-open', `--port=${boundPort}`], {
          cwd: BASE_ROOT_DIR,
          env: process.env,
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
      }
      process.exit(0);
    }
  });
}

const usage = `用法：
  egret-wing [--no-open] [--port=4777]                    打开工作台
  egret-wing git <save|history> …                         保存工程版本，查看历史
  egret-wing player --scene <目录> --out <新目录> …         引擎源码内的桌面播放器调试会话
  egret-wing mobile <doctor|export|sync|build> …          导出和构建安卓、iOS、鸿蒙与电脑版安装包
  egret-wing apple <inspect|validate|upload|status|distribute> …   检查并上传 iOS 安装包
在 git、mobile 或 apple 后面加 --help 查看它的参数。
`;

if (['help', '--help', '-h'].includes(args[0])) {
  process.stdout.write(usage);
} else if (args[0] && !args[0].startsWith('-') && !['git', 'apple', 'mobile', 'player'].includes(args[0])) {
  // A mistyped command opens no workbench.
  process.stderr.write(`没有“${args[0]}”这个命令。\n${usage}`);
  process.exitCode = 1;
} else if (args[0] === 'player') {
  try {
    // Leave stdin and stdout to the engine's JSONL session. Never boot the studio or select an OTA slot.
    const { playerCli } = await import('../server/player-session.mjs');
    process.exitCode = await playerCli(args.slice(1));
  } catch (error) {
    process.stderr.write(JSON.stringify({ error: error.message }) + '\n');
    process.exitCode = 1;
  }
} else if (args[0] === 'git') {
  try {
    // CLI operations never boot the studio, switch OTA slots or launch a browser.
    const { gitCli } = await import('../server/git-cli.mjs');
    process.stdout.write(JSON.stringify(await gitCli(args.slice(1))) + '\n');
  } catch (error) {
    const known = error.status && typeof error.code === 'string';
    process.stderr.write(
      JSON.stringify(
        known
          ? { code: error.code, error: error.message }
          : { code: 'GIT_FAILED', error: '操作失败，请检查工程目录和本机 Git。' }
      ) + '\n'
    );
    process.exitCode = 1;
  }
} else if (args[0] === 'apple') {
  try {
    const { appleCli } = await import('../server/apple-release.mjs');
    process.stdout.write(JSON.stringify(await appleCli(args.slice(1), appleEnv)) + '\n');
  } catch (error) {
    process.stderr.write(JSON.stringify({ error: error.message, diagnostics: error.diagnostics }) + '\n');
    process.exitCode = 1;
  }
} else if (args[0] === 'mobile') {
  try {
    // IDE tasks use the installed toolchain. Only the desktop can confirm an OTA boot.
    const { mobileCli } = await import('../server/mobile-cli.mjs');
    const result = await mobileCli(args.slice(1), mobileEnv);
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.ready === false) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(JSON.stringify({ error: error.message, diagnostics: error.diagnostics }) + '\n');
    process.exitCode = 1;
  }
} else {
  const boot = resolveBootWingRoot({ baseRootDir: BASE_ROOT_DIR });
  if (boot.autoRolledBack) {
    console.warn(`⚠️ ${boot.autoRolledBack.reason}`);
  }
  let app;
  try {
    app = await bootFromRoot(boot.activeRootDir);
  } catch (err) {
    if (boot.isOtaSlot) {
      const safeDir = recordBootFailureAndRollback({ baseRootDir: BASE_ROOT_DIR, error: err });
      console.warn(`⚠️ 热更新槽位启动异常，已自动回退至稳定底座: ${err?.message || err}`);
      app = await bootFromRoot(safeDir);
    } else {
      throw err;
    }
  }

  console.log(`\n========================================================`);
  console.log(`🪽 Egret Wing · 白鹭引擎 7 AI-Native 游戏工作台已就绪`);
  console.log(`   本机浏览器打开: ${app.url}`);
  console.log(`   无感 MCP 端点 : ${app.url}/mcp`);
  console.log(`========================================================\n`);

  // An ordinary terminal close follows the same editor and task checks as an update.
  // Older application slots do not implement this handshake. Keep their existing signal behavior.
  if (typeof app.shutdown === 'function') {
    process.on('SIGINT', async () => {
      try {
        if (await app.shutdown()) process.exit(0);
        else console.warn('请先保存窗口中的草稿并等待工作完成，然后再退出。');
      } catch {
        console.warn('无法确认工作台已安全关闭，请检查窗口和正在执行的任务。');
      }
    });
  }

  if (!noOpen) {
    const openCmd =
      process.platform === 'win32'
        ? `start "" "${app.url}"`
        : process.platform === 'darwin'
          ? `open "${app.url}"`
          : `xdg-open "${app.url}"`;
    exec(openCmd);
  }
}
