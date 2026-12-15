// SPDX-License-Identifier: Apache-2.0
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

// A window identifies its first edit across concurrent work. Legacy callers keep their old scope.
const context = new AsyncLocalStorage();
export const workspaceRequest = () => context.getStore() ?? {};
const token = (value) => (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : undefined);

export class WorkbenchLifecycle {
  #active = 0;
  #vote;
  #switching = false;
  draining = false;

  async handle(req, res, run) {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const control = req.method === 'POST' && /^\/api\/builds\/[^/]+\/stop$/.test(path);
    const work = !control && (req.method !== 'GET' || path.includes('/export/'));
    const update = /^\/api\/desktop\/(apply|rollback)-update$/.test(path);
    if (work && (this.draining || (update && this.#switching))) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '1' });
      res.end(JSON.stringify({ code: 'WING_DRAINING', error: '正在核对重启条件，请稍后重试。' }));
      return;
    }
    if (work) this.#active++;
    if (update) this.#switching = true;
    const controller = new AbortController();
    const cancel = () => {
      if (!res.writableFinished) controller.abort();
    };
    res.once('close', cancel);
    try {
      await context.run(
        {
          session: token(req.headers['x-wing-session']),
          operation: token(req.headers['x-wing-operation']),
          signal: controller.signal
        },
        run
      );
    } finally {
      res.off('close', cancel);
      if (work) this.#active--;
      if (update) this.#switching = false;
    }
  }

  reply(client, { nonce, ready }) {
    const vote = this.#vote;
    if (!vote || vote.nonce !== nonce || !vote.waiting.delete(client)) return;
    if (ready !== true) vote.resolve(false);
    else if (!vote.waiting.size) vote.resolve(true);
  }

  // A missing or disconnected voter never counts as an affirmative reply.
  async prepare(clients, busy, { ownRequest = false, requireWindow = false } = {}) {
    if (this.draining || this.#active > Number(ownRequest) || busy() || (requireWindow && !clients.size)) return false;
    this.draining = true;
    const { promise, resolve } = Promise.withResolvers();
    const vote = (this.#vote = { nonce: randomUUID(), waiting: new Set(clients), voters: new Set(clients), resolve });
    const timeout = setTimeout(() => resolve(false), 2000);
    try {
      for (const client of clients) {
        if (client.readyState !== 1) return this.resume();
        client.send(JSON.stringify({ event: 'shutdown-check', nonce: vote.nonce }));
      }
      if (vote.voters.size && !(await promise)) return this.resume();
      if (!this.ready(clients, busy)) return this.resume();
      return true;
    } catch {
      return this.resume();
    } finally {
      clearTimeout(timeout);
    }
  }

  ready(clients, busy) {
    const vote = this.#vote;
    return (
      !!vote &&
      !busy() &&
      vote.waiting.size === 0 &&
      vote.voters.size === clients.size &&
      [...clients].every((client) => client.readyState === 1 && vote.voters.has(client))
    );
  }

  resume() {
    const vote = this.#vote;
    this.draining = false;
    this.#vote = null;
    if (vote) {
      vote.resolve(false);
      for (const client of vote.voters) {
        if (client.readyState === 1) client.send(JSON.stringify({ event: 'shutdown-resume', nonce: vote.nonce }));
      }
    }
    return false;
  }
}
