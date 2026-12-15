// SPDX-License-Identifier: Apache-2.0
import { workbenchFetch as fetch } from './workbench/request';
import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import './work-progress.css';

type Task = { label: string; percent?: number };
const visible = new Map<symbol, Task>();
const listeners = new Set<() => void>();
let snapshot: (Task & { count: number }) | null = null;

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

function publish() {
  const first = visible.values().next().value;
  snapshot = first ? { ...first, count: visible.size } : null;
  for (const notify of listeners) notify();
}

// Each operation earns its own delay. A short task never borrows an older
// task's time on screen. Phase updates keep the original start time.
export function beginWork(label: string) {
  const id = Symbol();
  let task: Task = { label };
  let done = false;
  const show = setTimeout(() => {
    visible.set(id, task);
    publish();
  }, 3000);
  return {
    update(label: string, percent?: number) {
      if (done) return;
      task = {
        label,
        percent: percent !== undefined && Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : undefined
      };
      if (visible.has(id)) {
        visible.set(id, task);
        publish();
      }
    },
    finish() {
      if (done) return;
      done = true;
      clearTimeout(show);
      if (visible.delete(id)) publish();
    }
  };
}

export async function workFetch(label: string, input: string, init?: RequestInit): Promise<Response> {
  const work = beginWork(label);
  try {
    return await fetch(input, init);
  } finally {
    work.finish();
  }
}

export function WorkProgress() {
  const task = useSyncExternalStore(subscribe, () => snapshot);
  if (!task) return null;
  const { label, percent, count } = task;
  return createPortal(
    <div className="work-progress" data-testid="work-progress">
      <div className="work-progress-heading" role="status">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 3h14M5 21h14M7 3v2c0 4 5 6 5 7s-5 3-5 7v2M17 3v2c0 4-5 6-5 7s5 3 5 7v2M8 8h8" />
        </svg>
        <span>{label}</span>
        {count > 1 && <small>共 {count} 项</small>}
        {percent !== undefined && <strong aria-hidden="true">{Math.floor(percent)}%</strong>}
      </div>
      <div
        className="work-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div style={percent === undefined ? undefined : { width: percent + '%' }} />
      </div>
    </div>,
    document.body
  );
}
