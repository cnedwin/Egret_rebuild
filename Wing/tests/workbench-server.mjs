// SPDX-License-Identifier: Apache-2.0
// The real server belongs to another process. Synchronous project IO there must not
// delay Playwright's observations, especially on a software-rendered Windows runner.
import { AsyncLocalStorage } from 'node:async_hooks';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(import.meta.url);
const clock = () => performance.timeOrigin + performance.now();

function observeRequests(app, fileTimings) {
  const requests = new AsyncLocalStorage();
  let id = 0;
  app.server.prependListener('request', (req, res) => {
    const endpoint = req.url.split('?')[0];
    if (
      req.method !== 'POST' ||
      !(
        endpoint === '/api/memory/bible' ||
        endpoint === '/api/sparks' ||
        /^\/api\/projects\/[^/]+\/(?:iterate|files|slots\/[^/]+\/generate|git\/(?:save|play|restore))$/.test(endpoint)
      )
    )
      return;
    const requestId = ++id;
    const mark = (phase, status) => {
      if (process.connected) process.send({ timing: { phase, endpoint, id: requestId, at: clock(), status } });
    };
    requests.enterWith(mark);
    mark('request');
    if (fileTimings && endpoint.endsWith('/files')) {
      req.once('end', () => mark('body'));
      res.once('close', () => {
        if (!res.writableFinished) mark('closed early');
      });
    }
    res.once('finish', () => mark('finish', res.statusCode));
  });
  // Only this test instance is wrapped. Keep the real generator, arguments,
  // return value and exceptions, and attribute concurrent jobs by HTTP request.
  // In a source save the revision is planned before the backup and commit. Only after
  // both have succeeded does the server read the pins for the returned project bundle.
  if (fileTimings) {
    const plan = app.memory.planRevisionSnapshot;
    app.memory.planRevisionSnapshot = function (...args) {
      const mark = requests.getStore();
      mark?.('planning revision');
      const result = plan.apply(this, args);
      mark?.('revision planned');
      return result;
    };
    const pins = app.memory.getPins;
    app.memory.getPins = function (...args) {
      requests.getStore()?.('reading pins');
      return pins.apply(this, args);
    };
  }
  // A first save can fork and verify a whole template before it reaches the ordinary text writer.
  const saveBible = app.memory?.saveBible;
  if (saveBible)
    app.memory.saveBible = function (...args) {
      const mark = requests.getStore();
      mark?.('saving');
      const result = saveBible.apply(this, args);
      mark?.('committed');
      return result;
    };
  const generate = app.byok.generateSlotAsset;
  app.byok.generateSlotAsset = async function (...args) {
    const mark = requests.getStore();
    mark?.('generating');
    try {
      return await generate.apply(this, args);
    } finally {
      mark?.('generated');
    }
  };
}

async function serve() {
  const { createWingServer } = await import(pathToFileURL(path.resolve('server/index.mjs')));
  const app = await createWingServer({
    gamesRoot: process.argv[3],
    port: 0,
    protectTemplates: process.argv[5] !== 'project',
    modelModules: false
  });
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  observeRequests(app, process.argv[6] === 'file-timings');
  const settings = process.argv[4] === 'fixtures' ? app.byok.loadRawConfig() : null;
  if (settings)
    app.byok.loadRawConfig = () => ({ ...settings, preferred3dProvider: 'agent', preferredBrain: 'builtin-synth' });

  let modelCalls = 0;
  process.on('message', ({ command, id }) => {
    if (command === 'model' && settings) {
      app.byok.loadRawConfig = () => ({
        ...settings,
        preferred3dProvider: 'agent',
        preferredBrain: 'openai',
        openai: { apiKey: 'fixture' }
      });
      app.byok.generateMultimodalText = async () => {
        process.send({ modelCalls: ++modelCalls });
        return {
          provider: 'fixture',
          text: JSON.stringify({ parts: [{ shape: 'sphere', color: modelCalls === 1 ? '#df8422' : '#23a3bf' }] })
        };
      };
    }
    process.send({ id, lag: { p95Ms: delay.count ? delay.percentile(95) / 1e6 : 0, maxMs: delay.max / 1e6 } });
  });
  process.once('disconnect', async () => {
    delay.disable();
    await app.close();
  });
  process.send({ ready: { url: app.url, previewOrigin: app.orchestrator.previewOrigin } });
}

if (process.argv[2] === '--wing-workbench-server' && process.send) await serve();

export async function startWorkbenchServer({
  wingRoot = path.dirname(import.meta.dirname),
  gamesRoot,
  home,
  slotFixtures = false,
  fileTimings = false,
  protectTemplates = true,
  startupTimeoutMs = 60_000
}) {
  const env = { ...process.env, EGRET_WING_HOME: path.resolve(home) };
  delete env.NODE_TEST_CONTEXT;
  const child = fork(
    script,
    [
      '--wing-workbench-server',
      path.resolve(gamesRoot),
      slotFixtures ? 'fixtures' : '',
      protectTemplates ? 'templates' : 'project',
      fileTimings ? 'file-timings' : ''
    ],
    {
      cwd: wingRoot,
      env,
      execArgv: []
    }
  );
  const exited = once(child, 'exit');
  const stopped = exited.then(([code, signal]) => {
    throw Error('Wing test server exited before replying (' + (signal ?? code) + ')');
  });
  const listeners = new Set();
  const pending = new Map();
  let modelCalls = 0,
    sequence = 0;
  const ready = new Promise(resolve => {
    child.on('message', event => {
      if (event.ready) resolve(event.ready);
      if (event.timing) for (const listen of listeners) listen(event.timing);
      if (event.modelCalls) modelCalls = event.modelCalls;
      if (pending.has(event.id)) {
        pending.get(event.id)(event.lag);
        pending.delete(event.id);
      }
    });
  });
  async function command(name, timeout = 30_000) {
    if (!(timeout > 0)) throw Error('No time left for the Wing test server reply');
    const id = ++sequence;
    let deadline;
    try {
      const reply = new Promise((resolve, reject) => {
        deadline = setTimeout(() => reject(Error('Wing test server did not reply to ' + name)), timeout);
        pending.set(id, resolve);
        child.send({ command: name, id });
      });
      return await Promise.race([stopped, reply]);
    } finally {
      clearTimeout(deadline);
      pending.delete(id);
    }
  }
  async function close() {
    if (child.connected) child.disconnect();
    const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {
      const [code, signal] = await exited;
      if (code !== 0) throw Error('Wing test server shutdown failed (' + (signal ?? code) + ')');
    } finally {
      clearTimeout(deadline);
    }
  }
  // Until ready, callers have no close handle. Own startup failure and
  // reap the child before any caller removes its temporary project.
  let address, startupTimer;
  try {
    const timeout = new Promise((_, reject) => {
      startupTimer = setTimeout(() => reject(Error('Wing test server startup timed out')), startupTimeoutMs);
    });
    address = await Promise.race([ready, stopped, timeout]);
  } catch (error) {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited.catch(() => {});
    throw error;
  } finally {
    clearTimeout(startupTimer);
  }
  return {
    ...address,
    pid: child.pid,
    close,
    serviceLag: timeout => command('lag', timeout),
    enableModelFixture: () => command('model'),
    get modelCalls() {
      return modelCalls;
    },
    onTiming(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
