// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing without its window. The migration needs it for two things that only it does: it fetches the engine of a
 * project with its types, and it exports the game as web pages. It runs with a home of its own, apart from the projects
 * and settings of whoever uses this computer.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { refuseIn } from './say.mjs';
import { siteOf } from './site.mjs';
import { filesIn } from './unzip.mjs';

const HOST = '127.0.0.1',
  /** Fetching an engine takes as long as the network does. */
  START_MS = 60_000,
  ENGINE_MS = 10 * 60_000,
  EXPORT_MS = 5 * 60_000;

const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** The folder of the project that `options` name. Without a name it is the one in which the command runs. */
export function projectAt(options, code) {
  const project = path.resolve(options.project ?? '.');
  if (!isFile(path.join(project, 'wing.project.json')))
    refuseIn(
      code,
      `There is no project of Egret Wing in ${project}. Run this in the folder of the new project, or name it with --project.`,
      `${project} 里没有 Egret Wing 的工程。请在新工程的文件夹里运行，或者用 --project 指出它。`
    );
  return project;
}

/**
 * Wing brings two files of a project up to date when it opens it. That is none of the business of a command that only
 * reads the game, so the function that this gives back puts them as they were. It does so once: what changes in them
 * when Wing is gone was changed by somebody who works on the game.
 */
export function lend(project) {
  const written = ['wing.project.json', 'tsconfig.json']
    .map(name => path.join(project, name))
    .filter(isFile)
    .map(file => ({ file, content: fs.readFileSync(file) }));
  let isBack = false;
  return () => {
    for (const { file, content } of isBack ? [] : written)
      if (!isFile(file) || !fs.readFileSync(file).equals(content)) fs.writeFileSync(file, content);
    isBack = true;
  };
}

/** Starts the Wing whose command is `bin`, with its files in `home`. */
export async function startWing({ bin, home, signal }) {
  fs.mkdirSync(home, { recursive: true });
  const port = await freePort(),
    log = fs.openSync(path.join(home, 'wing.log'), 'a'),
    child = spawn(process.execPath, [bin, '--no-open', `--port=${port}`], {
      cwd: home,
      env: { ...process.env, EGRET_WING_HOME: home, EGRET_WING_DISABLE_OTA: '1' },
      stdio: ['ignore', log, log],
      windowsHide: true
    });
  fs.closeSync(log);
  let ended = false;
  child.on('exit', () => (ended = true));
  child.on('error', () => (ended = true));
  const end = () => child.kill();
  process.on('exit', end);

  const api = `http://${HOST}:${port}/api`;
  async function ask(address, body, milliseconds = START_MS) {
    const late = AbortSignal.timeout(milliseconds),
      response = await fetch(`${api}${address}`, {
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, late]) : late
      });
    if (response.ok) return response;
    const text = await response.text();
    let told = text;
    try {
      const { error, message } = JSON.parse(text);
      told = error?.message ?? message ?? error ?? text;
    } catch {
      // It answered in plain words.
    }
    throw Object.assign(new Error(String(told).slice(0, 600)), { code: 'AUTO_WING', status: response.status });
  }

  async function begin() {
    for (const until = Date.now() + START_MS; ; await pause(200)) {
      if (ended || Date.now() > until)
        refuseIn(
          'AUTO_WING',
          `Egret Wing did not start. Its last words are in ${path.join(home, 'wing.log')}.`,
          `Egret Wing 没有启动起来，原因写在 ${path.join(home, 'wing.log')} 的最后。`
        );
      signal?.throwIfAborted();
      try {
        return await ask('/health', undefined, 2000);
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
  }
  try {
    await begin();
  } catch (error) {
    // Nobody else knows of this one, and another may be started in its place.
    process.off('exit', end);
    end();
    throw error;
  }

  return {
    port,
    /** Whether this Wing is gone, so that another one has to be started. */
    get ended() {
      return ended;
    },
    /** Opens the project in `folder` and has it use `engine`. Then its `types` are there. */
    async open(folder, engine) {
      const { id } = JSON.parse(fs.readFileSync(path.join(folder, 'wing.project.json'), 'utf8'));
      await ask('/projects/open-external', { folderPath: folder });
      const chosen = async () => {
        const { list } = await (await ask(`/engines?project=${id}`, undefined, ENGINE_MS)).json();
        try {
          return await (await ask(`/projects/${id}/engine`, { engine }, ENGINE_MS)).json();
        } catch (error) {
          // Which releases there are comes over the network too. Without that Wing knows of none.
          if (error.status === 404 && list?.error) return { message: list.error };
          throw error;
        }
      };
      for (const until = Date.now() + ENGINE_MS; ; await pause(1000)) {
        const now = await chosen();
        if (now.state === 'ready' && now.engine?.choice === engine) break;
        if (Date.now() > until)
          refuseIn(
            'AUTO_ENGINE',
            `Egret Wing could not fetch Egret ${engine}. ${now.message ?? now.error ?? ''}`.trim(),
            `白鹭 ${engine} 没有下载下来，多半是网络的问题。${now.message ?? now.error ?? ''}`.trim()
          );
      }
      return id;
    },
    /** The game as web pages: its files for a web server, by their names. */
    async site(id) {
      const response = await ask(`/projects/${id}/export/source.zip`, undefined, EXPORT_MS);
      return siteOf(filesIn(Buffer.from(await response.arrayBuffer())));
    },
    async stop() {
      process.off('exit', end);
      if (ended) return;
      child.kill();
      for (let turn = 0; turn < 50 && !ended; turn++) await pause(100);
      if (!ended) child.kill('SIGKILL');
    }
  };
}
