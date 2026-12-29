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

function read(file, writing = false) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    // Do not reset the counter when a temporary I/O error hides a newer choice.
    // A readable but malformed record can still be replaced by an explicit withdrawal.
    if (writing && !(error instanceof SyntaxError)) throw error;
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
  let lastChoice;
  let revision;

  // Repairing a damaged file can restart the counter. Bind a refusal to its atomic replacement
  // as well, without persisting a new identifier on the user's machine.
  function refusalKey() {
    try {
      const stat = fs.statSync(file, { bigint: true });
      return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}:${stat.ctimeNs}`;
    } catch {
      return null;
    }
  }

  function preference(writing = false) {
    const state = file && read(file, writing);
    const id =
      state?.v === 2 && state.enabled === true && typeof state.id === 'string' && UUID.test(state.id) ? state.id : '';
    const off = state?.v === 2 && state.enabled === false && !('id' in state);
    // Count writes locally, including repeated refusals. A refusal contains no installation ID.
    // The UI receives only a process-local token, which never goes to the statistics service.
    const generation = state?.generation ?? 0;
    const validGeneration = Number.isSafeInteger(generation) && generation >= 0 && generation < Number.MAX_SAFE_INTEGER;
    const identity = off ? refusalKey() : id;
    const unavailable = identity === null || (!id && !off && state !== undefined) || !validGeneration;
    const key = unavailable ? null : state === undefined ? 'unset' : `${generation}:${identity}`;
    if (key !== lastChoice) {
      lastChoice = key;
      revision = randomUUID();
    }
    const prior = legacy && read(legacy);
    const disabledByEnvironment =
      unavailable ||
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
      unavailable,
      generation: validGeneration ? generation : 0,
      id: stopped || disabledByEnvironment ? '' : id,
      status: {
        revision,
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
    lastChoice = undefined;
    projects.clear();
    for (const controller of pending.values()) controller.abort();
  }

  // Build every field here. Do not spread a request body, an Agent message or a project record onto the wire.
  function send(event, dimension, result, choice) {
    try {
      if (stopped || pending.size >= 16) return false;
      const { id } = choice ?? preference();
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

  function setConsent(allow, expected) {
    if (allow === false) stop(); // Even if storage fails, stop this process immediately.
    if (!file || typeof allow !== 'boolean') throw new Error('Invalid preference');
    withFileLock(lockOf(file), () => {
      const current = preference(true);
      if (allow && current.unavailable) throw new Error('Cannot read preference');
      // Check and write under the same lock. Withdrawal always wins, including from a stale window.
      if (allow && expected !== undefined && expected !== current.status.revision)
        throw Object.assign(new Error('Preference changed'), { code: 'STALE_CONSENT' });
      if (allow && (current.status.withdrawalPending || current.status.disabledByEnvironment || current.id)) return;
      const state = {
        v: 2,
        enabled: allow,
        generation: current.generation + 1,
        ...(allow ? { id: randomUUID() } : {})
      };
      writeJsonDurable(file, state, { keepPrevious: false });
      // A successful write is authoritative across workbenches. Aborted requests stay cancelled.
      stopped = false;
      if (allow) send('first_open');
    });
    const saved = preference();
    if (saved.unavailable) throw new Error('Cannot confirm preference');
    return saved.status;
  }

  async function handle(req, res, pathname) {
    const consent = pathname === '/api/insights/consent';
    if (consent && req.method === 'GET') {
      const current = preference();
      return current.unavailable ? sendJson(res, 503, { ok: false }) : sendJson(res, 200, current.status);
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false });
    if (
      req.headers.origin !== 'http://' + req.headers.host ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')
    )
      return sendJson(res, 403, { ok: false });
    const body = await readBodyJson(req, 256).catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(res, 400, { ok: false });
    const expected = req.headers['x-wing-consent'] ?? '';
    const count = Object.keys(body).length;
    if (consent) {
      if (count !== 1 || typeof body.enabled !== 'boolean') return sendJson(res, 400, { ok: false });
      try {
        return sendJson(res, 200, setConsent(body.enabled, expected));
      } catch (error) {
        return sendJson(res, error.code === 'STALE_CONSENT' ? 409 : 503, { ok: false });
      }
    }
    const valid =
      body.event === 'feature'
        ? count === 2 && FEATURES.has(body.dimension)
        : count === 1 && ['project_open', 'play', 'edit'].includes(body.event);
    if (!valid) return sendJson(res, 400, { ok: false });
    const current = preference();
    if (current.unavailable) return sendJson(res, 503, { ok: false });
    if (current.status.revision !== expected) return sendJson(res, 409, { ok: false });
    send(body.event, body.dimension, undefined, current);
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
      const current = preference();
      if (current.id === id) send('export', dimension, ok === true ? 'ok' : 'fail', current);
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
