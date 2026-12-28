// SPDX-License-Identifier: Apache-2.0
// Desktop and package workbenches share the transport. A choice and a random id belong to just one channel.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { lockOf, withFileLock, writeJsonDurable } from './durable-file.mjs';
import { readBodyJson, sendJson } from './workbench/http.mjs';

export const DEFAULT_TELEMETRY_URL = 'https://www.egret.com/api/wing/usage/v2';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FEATURES = new Set(['bones', 'multiplayer', 'shader', 'skin', 'gameplay', 'other']);
const TARGETS = new Set(['web', 'wechat', 'douyin', 'android', 'ios', 'harmony', 'desktop']);
const CREATE = new Map([
  ['fork', 'fork'],
  ['auto_fork', 'fork'],
  ['gene_trial', 'fork'],
  ['spark', 'new'],
  ['guided', 'new'],
  ['resume_create', 'new'],
  ['import_egret5', 'import'],
  ['open_external', 'import']
]);

function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    return null; // An unreadable setting is never consent.
  }
}

function testReceiver(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/api/wing/usage/v2'
      ? url.href
      : '';
  } catch {
    return '';
  }
}

export function createDesktopTelemetry({
  homeDir,
  isDesktopShell,
  telemetryUrl,
  enabled,
  wingVersion,
  fetchImpl = globalThis.fetch,
  timeoutMs = 3000,
  env = process.env
} = {}) {
  const channel = (isDesktopShell ?? env.EGRET_WING_DESKTOP_SHELL === '1') ? 'desktop' : 'npm';
  const file = homeDir && path.join(homeDir, 'usage-v2-' + channel + '.json');
  const legacy = homeDir && path.join(homeDir, 'telemetry.json');
  const testing = env.NODE_ENV === 'test' || !!env.NODE_TEST_CONTEXT;
  const automated = testing || !!env.CI || !!env.GITHUB_ACTIONS || !!env.VITEST || !!env.JEST_WORKER_ID;
  // Never pass a saved preference to an arbitrary URL. A test may explicitly use a loopback receiver.
  const override = telemetryUrl ?? env.EGRET_WING_TELEMETRY_URL;
  const endpoint = override ? (testing || telemetryUrl ? testReceiver(override) : '') : DEFAULT_TELEMETRY_URL;
  const host = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] ?? 'other';
  const pending = new Map();
  const projects = new Set();
  const agents = new WeakSet();
  let stopped = false;

  function preference() {
    const state = file && read(file);
    const id =
      state?.v === 2 && state.enabled === true && typeof state.id === 'string' && UUID.test(state.id) ? state.id : '';
    const prior = legacy && read(legacy);
    const disabledByEnvironment =
      !file ||
      enabled === false ||
      !endpoint ||
      typeof fetchImpl !== 'function' ||
      (automated && endpoint === DEFAULT_TELEMETRY_URL) ||
      /^(0|false|off|no)$/i.test(String(env.EGRET_WING_TELEMETRY ?? '').trim()) ||
      typeof wingVersion !== 'string' ||
      !/^\d{1,3}\.\d{1,3}\.\d{1,5}$/.test(wingVersion) ||
      prior === null ||
      prior?.enabled === false;
    return {
      id: stopped || disabledByEnvironment ? '' : id,
      status: {
        channel,
        enabled: !!id && !disabledByEnvironment && !stopped,
        optedIn: !!id,
        // A local stop cannot attest to the saved choice after a failed write.
        ...(stopped && state?.enabled !== false ? { withdrawalPending: true } : {}),
        decided: !!id || state?.enabled === false || prior?.enabled === false,
        disabledByEnvironment
      }
    };
  }

  function stop() {
    stopped = true;
    projects.clear();
    for (const controller of pending.values()) controller.abort();
  }

  // Build every field here. Do not spread a request body, an Agent message or a project record onto the wire.
  function send(event, dimension, result) {
    try {
      if (stopped || pending.size >= 16) return false;
      const { id } = preference();
      if (!id) return false;
      const body = JSON.stringify({
        v: 2,
        id,
        eid: randomUUID(),
        channel,
        event,
        version: wingVersion,
        os: host,
        dimension,
        result
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref?.();
      const task = Promise.resolve()
        .then(async () => {
          if (controller.signal.aborted || preference().id !== id) return;
          const response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
            signal: controller.signal,
            redirect: 'error',
            credentials: 'omit',
            referrerPolicy: 'no-referrer'
          });
          await response?.body?.cancel();
        })
        .catch(() => {})
        .finally(() => {
          clearTimeout(timer);
          pending.delete(task);
        });
      pending.set(task, controller);
      return true;
    } catch {
      return false;
    }
  }

  function setConsent(allow) {
    if (allow === false) stop(); // Even if storage fails, stop this process immediately.
    if (!file || typeof allow !== 'boolean') throw new Error('Invalid preference');
    withFileLock(lockOf(file), () => {
      const current = preference();
      if (allow && (current.status.withdrawalPending || current.status.disabledByEnvironment || current.id)) return;
      const state = allow ? { v: 2, enabled: true, id: randomUUID() } : { v: 2, enabled: false };
      writeJsonDurable(file, state, { keepPrevious: false });
      // A successful write is authoritative across workbenches. Aborted requests stay cancelled.
      stopped = false;
      if (allow) send('first_open');
    });
    return preference().status;
  }

  async function handle(req, res, pathname) {
    const consent = pathname === '/api/insights/consent';
    if (consent && req.method === 'GET') return sendJson(res, 200, preference().status);
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false });
    if (
      req.headers.origin !== 'http://' + req.headers.host ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')
    )
      return sendJson(res, 403, { ok: false });
    const body = await readBodyJson(req, 256).catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(res, 400, { ok: false });
    const count = Object.keys(body).length;
    if (consent) {
      if (count !== 1 || typeof body.enabled !== 'boolean') return sendJson(res, 400, { ok: false });
      try {
        return sendJson(res, 200, setConsent(body.enabled));
      } catch {
        return sendJson(res, 503, { ok: false });
      }
    }
    if (body.event === 'feature' && count === 2 && FEATURES.has(body.dimension)) send('feature', body.dimension);
    else if (count === 1 && ['project_open', 'play', 'edit'].includes(body.event)) send(body.event);
    else return sendJson(res, 400, { ok: false });
    return sendJson(res, 200, { ok: true });
  }

  function trackProjectCreate({ kind, projectId }) {
    if (!projectId || projects.has(projectId) || !CREATE.has(kind)) return false;
    if (!send('create', CREATE.get(kind))) return false;
    if (projects.size === 512) projects.delete(projects.values().next().value);
    projects.add(projectId);
    return true;
  }

  // An export may span a change in consent. Attribute the result only to the original, still active choice.
  function beginExport(target) {
    const { id } = preference();
    if (!id) return () => {};
    if (target === 'harmonyos') target = 'harmony';
    if (target === 'pc') target = 'desktop';
    const dimension = TARGETS.has(target) ? target : 'other';
    let done = false;
    return ok => {
      if (done) return;
      done = true;
      if (preference().id === id) send('export', dimension, ok === true ? 'ok' : 'fail');
    };
  }

  function trackAgent(job, phase) {
    if (phase !== 'cli' && phase !== 'llm') return;
    if (job && agents.has(job)) return;
    if (job) agents.add(job);
    send('agent');
  }

  return {
    get active() {
      return preference().status.enabled;
    },
    endpoint,
    handle,
    stop,
    setConsent,
    trackAgent,
    trackProjectCreate,
    beginExport,
    // A watchdog relaunch restores an existing desktop window.
    opened: () => (channel !== 'desktop' || !(Number(env.EGRET_WING_WATCHDOG_RESTARTS) > 0)) && send('open'),
    async flush() {
      await Promise.allSettled([...pending.keys()]);
    }
  };
}
