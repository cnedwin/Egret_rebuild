// SPDX-License-Identifier: Apache-2.0
// Unique per page, including when the browser duplicates a tab with its session storage.
export const workbenchId = () => crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
const session = workbenchId();
let writes = 0;
let freeze: { nonce: string; socket: WebSocket; inert: boolean } | undefined;

// The live preview is local to this tab. A computer without a graphics card spends nearly its whole processor on it, and
// the server's answers come late. Give only this tab's own work a chance to relieve that pressure, without waiting for the
// frame or sharing editor credentials. `writes`: whether every save counts, or only what is begun with `beginWait`.
let preview: { project: string; key: string; writes: () => boolean; begin: () => () => void } | undefined;
let waiting = false;
const others = new Set<(active: boolean) => void>();
export function observeWaits(project: string, key: string, writes: () => boolean, notify: (active: boolean) => void) {
  let pending = 0;
  const tell = (active: boolean) => {
    waiting = active;
    notify(active);
    for (const other of others) other(active);
  };
  const owner = {
    project: encodeURIComponent(project),
    key,
    writes,
    begin() {
      if (++pending === 1) tell(true);
      return () => {
        if (--pending === 0 && preview === owner) tell(false);
      };
    }
  };
  preview = owner;
  return () => {
    if (preview === owner) preview = undefined;
    if (pending) tell(false);
  };
}

// Anything else on the page that draws all the time, like the sample of a shader, may rest at the same times.
export function restWithPreview(rest: (active: boolean) => void) {
  others.add(rest);
  if (waiting) rest(true);
  return () => void others.delete(rest);
}

// Work of several requests holds them together, like a new shader and the list that is read after it.
export function beginWait(project: string, key: string) {
  if (preview?.key === key && preview.project === encodeURIComponent(project)) return preview.begin();
}

// So does a save that verifies a lost receipt and opens a copy.
export function beginSave(project: string, key: string) {
  if (preview?.writes()) return beginWait(project, key);
}

function beginWrite(path: string, headers: Headers) {
  if (!preview?.writes() || headers.get('x-wing-project-key') !== preview.key) return;
  const write =
    /^\/api\/projects\/([^/]+)\/(?:git\/save|tuning|layout|tables|files|upgrade-modular|slots\/[^/]+\/generate)$/.exec(
      path
    );
  if (write?.[1] === preview.project) return preview.begin();
}

export function resumeWindow(socket: WebSocket, nonce?: string) {
  if (!freeze || socket !== freeze.socket || (nonce !== undefined && nonce !== freeze.nonce)) return;
  document.body.inert = freeze.inert;
  freeze = undefined;
}

export function voteForRestart(socket: WebSocket, nonce: string, dirty: boolean) {
  const ready = !dirty && !writes && !freeze && !!nonce && socket.readyState === WebSocket.OPEN;
  if (ready) {
    freeze = { nonce, socket, inert: document.body.inert };
    document.body.inert = true;
  }
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ event: 'shutdown-check', nonce, ready }));
}

// Recover a lost response by reading the operation. A second POST could charge the creator twice.
async function recoverSound(project: string, headers: Headers) {
  const operation = headers.get('x-wing-operation');
  const receipt = await globalThis.fetch(`/api/projects/${project}/operations/${operation}`, {
    cache: 'no-store',
    headers: { 'x-wing-session': session },
    signal: AbortSignal.timeout(4000)
  });
  if (!receipt.ok) return;
  const row = await receipt.json();
  if (row.state !== 'committed' || row.kind !== 'sound' || row.operationId !== operation) return;
  return Response.json({
    ...row.result,
    operationId: operation,
    commitSeq: row.seq,
    recovered: true,
    autoForked: row.result.projectId !== decodeURIComponent(project)
  });
}

export const workbenchFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : undefined;
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return globalThis.fetch(input, init);
  const url = new URL(request?.url ?? String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return globalThis.fetch(input, init);
  if (freeze) throw new Error('正在确认重启，请稍后重试。');
  const headers = new Headers(init?.headers ?? request?.headers);
  headers.set('x-wing-session', session);
  if (!headers.has('x-wing-operation')) headers.set('x-wing-operation', workbenchId());
  const update = /^\/api\/desktop\/(apply|rollback)-update$/.test(url.pathname);
  const release = method === 'POST' ? beginWrite(url.pathname, headers) : undefined;
  if (!update) writes++;
  try {
    return await globalThis.fetch(input, { ...init, headers });
  } catch (error) {
    const slot = /^\/api\/projects\/([^/]+)\/slots\/[^/]+\/generate$/.exec(url.pathname);
    if (slot && !init?.signal?.aborted) {
      const saved = await recoverSound(slot[1], headers).catch(() => undefined);
      if (saved) return saved;
      throw new Error('未收到生成结果，请先检查项目中的素材，避免重复生成。');
    }
    throw error;
  } finally {
    if (!update) writes--;
    release?.();
  }
};
