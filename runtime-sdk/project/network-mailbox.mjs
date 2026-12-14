// SPDX-License-Identifier: Apache-2.0
// All native JS work belongs to the scene's owning thread. A pulled request remains
// owned by this session until its reply or cancellation is retired.
export function createNativeNetworkMailbox(notify) {
  return createNativeRequestMailbox('network.request',notify);
}

// Providers own their queue. Multiplexed providers receive the validated action on each job.
export function createNativeRequestMailbox(admittedAction,notify) {
  const actions=Array.isArray(admittedAction) ? new Set(admittedAction) : undefined;
  let closed = false;
  const jobs = new Map();
  const cancels = new Set();
  const replies = new Map();
  return {
    bridge: {
      hostStart(id, action, json) {
        if (closed || (actions ? !actions.has(action) : action !== admittedAction) || jobs.size + cancels.size >= 32 || jobs.has(id)) return false;
        jobs.set(id, { id, action, json, pulled: false });
        return true;
      },
      hostCancel(id) {
        const job = jobs.get(id);
        if (job?.pulled) cancels.add(id);
        jobs.delete(id);
        replies.delete(id);
      },
      hostTake(id) {
        const reply = replies.get(id);
        replies.delete(id);
        return reply;
      }
    },
    pull() {
      if (closed) return [];
      const pending = [];
      for (const id of cancels) {
        if (pending.length >= 8) break;
        pending.push({ id, cancel: true });
        cancels.delete(id);
      }
      for (const job of jobs.values()) {
        if (pending.length >= 8) break;
        if (job.pulled) continue;
        job.pulled = true;
        pending.push({ id: job.id, json: job.json, ...(actions && {action:job.action}) });
      }
      return pending;
    },
    deliver(id, ok, text) {
      if (!jobs.get(id)?.pulled) return;
      jobs.delete(id);
      replies.set(id, text);
      try { notify(id, ok); } finally { replies.delete(id); }
    },
    close() { closed=true; jobs.clear(); cancels.clear(); replies.clear(); }
  };
}
