// SPDX-License-Identifier: Apache-2.0
import { totalmem } from 'node:os';

export function capacity() {
  return Object.assign(new Error('工程输入超过本机容量或后台任务已满。请分批处理或稍后重试。'), {
    code: 'WORKSPACE_CAPACITY',
    status: 503
  });
}

export const inputLimit = Math.min(768 * 1024 ** 2, Math.max(64 * 1024 ** 2, Math.floor(totalmem() / 20)));

// Only large file stages use this queue. Status, stop and small editor transactions never wait here.
// Reserve the entire stage at once. A large waiter can be passed only a finite number of times.
export class FileBudget {
  #active = new Set();
  #waiting = [];
  #used = 0;
  #last;
  constructor({ slots = 2, bytes = inputLimit, queued = 24, bypass = 2 } = {}) {
    Object.assign(this, { slots, bytes, queued, bypass });
  }

  get busy() {
    return !!(this.#waiting.length || this.#active.size);
  }

  async run(project, size, execute, signal) {
    signal?.throwIfAborted();
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > this.bytes ||
      this.#waiting.length >= this.queued ||
      this.#waiting.reduce((sum, item) => sum + item.size, size) > this.bytes * 4
    )
      throw capacity();
    const { promise, resolve, reject } = Promise.withResolvers();
    const abort = () => {
      const i = this.#waiting.indexOf(item);
      if (i < 0) return;
      this.#waiting.splice(i, 1);
      reject(signal.reason);
      this.#pump();
    };
    const item = { project, size, execute, signal, resolve, reject, abort, passed: 0 };
    signal?.addEventListener('abort', abort, { once: true });
    this.#waiting.push(item);
    this.#pump();
    return promise;
  }

  #pump() {
    while (this.#active.size < this.slots && this.#waiting.length) {
      const seen = new Set(this.#active);
      let pick = -1;
      for (let i = 0; i < this.#waiting.length; i++) {
        const next = this.#waiting[i];
        if (seen.has(next.project)) continue;
        seen.add(next.project);
        if (this.#used + next.size <= this.bytes) {
          pick = i;
          if (next.project !== this.#last || next.passed >= this.bypass) break;
        }
        if (next.passed >= this.bypass) break;
      }
      if (pick < 0) return;
      for (const earlier of this.#waiting.slice(0, pick)) earlier.passed++;
      const [item] = this.#waiting.splice(pick, 1);
      item.signal?.removeEventListener('abort', item.abort);
      this.#active.add(item.project);
      this.#last = item.project;
      this.#used += item.size;
      const release = () => {
        this.#active.delete(item.project);
        this.#used -= item.size;
        this.#pump();
      };
      Promise.resolve()
        .then(() => {
          item.signal?.throwIfAborted();
          return item.execute();
        })
        .finally(release)
        .then(item.resolve, item.reject);
    }
  }
}

// Each participant may stop waiting. A shared operation is stopped only when its last user leaves.
export function subscribe(task, signal) {
  task.users++;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (accept, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abandon);
      task.users--;
      accept(value);
    };
    const abandon = () => {
      finish(reject, signal.reason);
      if (!task.users) task.controller.abort();
    };
    task.promise.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error)
    );
    if (signal?.aborted) abandon();
    else signal?.addEventListener('abort', abandon, { once: true });
  });
}

// All file producers in this process share one physical memory budget.
export const workspaceFiles = new FileBudget();
