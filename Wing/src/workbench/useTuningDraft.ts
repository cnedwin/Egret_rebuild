// SPDX-License-Identifier: Apache-2.0
import { workbenchFetch as fetch } from './request';
import { useLayoutEffect, useReducer, useRef } from 'react';
import type { ProjectReads } from '../project-documents';

type Values = Record<string, number>;
type Owner = { id: string; projectKey: string; isTemplate?: boolean };
type Tuning = { parameters: { key: string; value: number }[] };
type Receipt = {
  projectId: string;
  projectKey: string;
  autoForked: boolean;
  projects?: unknown;
  tuning: Tuning;
  pins: unknown;
};
type Lane = {
  target: Owner;
  base: Values;
  pending: Values;
  active?: Values;
  writing?: Promise<void>;
  timer?: number;
  dragging: boolean;
  error?: string;
  fork?: Receipt;
};
const valuesOf = (tuning: Tuning) => Object.fromEntries(tuning.parameters.map(p => [p.key, p.value]));

// The captured target survives a project switch. Only the originating session may follow a new copy.
export function useTuningDraft(
  key: string | undefined,
  session: { current: ProjectReads },
  saved: (receipt: Receipt, version: number) => void
) {
  const lanes = useRef(new Map<string, Lane>());
  // A click may still reach the preceding render between a verified tuning
  // response and React retiring its writer. Keep only that session's last
  // successful lane. A new edit invalidates it before starting any I/O.
  const completed = useRef(new WeakMap<ProjectReads, Lane>());
  const renderedSession = session.current;
  const [version, changed] = useReducer((v: number) => v + 1, 0);
  const lane = key ? lanes.current.get(key) : undefined;
  useLayoutEffect(
    () => () => {
      if (lane?.dragging) finish();
    },
    [lane]
  );
  async function flush(id: string, state: Lane, origin: ProjectReads) {
    window.clearTimeout(state.timer);
    state.timer = undefined;
    if (state.active || state.dragging || state.error || !Object.keys(state.pending).length) return;
    const target = state.target;
    const version = origin.sectionVersion('tuning');
    const values = state.pending;
    const baseValues = Object.fromEntries(Object.keys(values).map(k => [k, state.base[k]]));
    state.pending = {};
    state.active = values;
    let complete!: () => void;
    state.writing = new Promise<void>(done => {
      complete = done;
    });
    changed();
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(target.id) + '/tuning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': target.projectKey },
        body: JSON.stringify({ values, baseValues, authorDirect: true })
      });
      const result = (await response.json()) as Receipt & { error?: string };
      if (!response.ok) throw Error(result.error || '调参未保存');
      const correct = result.autoForked
        ? target.isTemplate &&
          result.projectId &&
          result.projectKey &&
          result.projectKey !== target.projectKey &&
          result.projectId !== target.id
        : result.projectId === target.id && result.projectKey === target.projectKey;
      if (!correct || !result.tuning?.parameters) throw Error('无法核实调参结果');
      const next = valuesOf(result.tuning);
      if (Object.keys(values).some(k => next[k] !== values[k])) throw Error('保存的参数与预期不符');
      state.base = next;
      if (result.autoForked) {
        state.fork = result;
        state.target = { id: result.projectId, projectKey: result.projectKey };
      }
      state.active = undefined;
      if (!Object.keys(state.pending).length) {
        lanes.current.delete(id);
        if (origin === session.current) {
          completed.current.set(origin, state);
          saved(state.fork ? { ...result, autoForked: true, projects: state.fork.projects } : result, version);
        }
      } else if (!state.timer && !state.dragging) void flush(id, state, origin);
    } catch (error) {
      state.pending = { ...values, ...state.pending };
      state.active = undefined;
      state.error = error instanceof Error ? error.message : '调参未保存';
    } finally {
      complete();
      changed();
    }
  }
  function edit(target: Owner, tuning: Tuning, patch: Values, immediate = false, dragging = false) {
    const id = target.projectKey;
    if (!id || id !== key) return;
    const state: Lane = lanes.current.get(id) ?? { target, base: valuesOf(tuning), pending: {}, dragging: false };
    const origin = session.current;
    completed.current.delete(origin);
    lanes.current.set(id, state);
    Object.assign(state.pending, patch);
    state.dragging = dragging;
    window.clearTimeout(state.timer);
    state.timer = undefined;
    changed();
    if (immediate) void flush(id, state, origin);
    else if (!dragging) state.timer = window.setTimeout(() => void flush(id, state, origin), 260);
  }
  function finish() {
    const state = key && lanes.current.get(key);
    if (!key || !state || !state.dragging) return;
    state.dragging = false;
    void flush(key, state, session.current);
  }
  async function saveForVersion() {
    const state = lane;
    const origin = renderedSession;
    if (!key || !state || origin !== session.current) return;
    if (state.dragging) throw Error('请结束本次拖动再保存版本。');
    while (lanes.current.get(key) === state) {
      if (state.error) throw Error(state.error);
      if (origin !== session.current || state.dragging) throw Error('调参状态已变化，请重新保存版本。');
      if (state.active) await state.writing;
      else await flush(key, state, origin);
    }
    if (origin !== session.current || state.error || lanes.current.has(key) || completed.current.get(origin) !== state)
      return;
    return state.fork ?? { projectId: state.target.id, projectKey: state.target.projectKey };
  }
  function discard() {
    if (key && lane?.error) {
      window.clearTimeout(lane.timer);
      lanes.current.delete(key);
      changed();
    }
  }
  return {
    edit,
    finish,
    discard,
    version,
    pending: lanes.current.size > 0,
    saveForVersion: lane ? saveForVersion : undefined,
    values: { ...lane?.active, ...lane?.pending },
    status: lane?.error ? '未保存 · ' + lane.error : lane?.active ? '正在保存' : lane ? '未保存' : '',
    failed: !!lane?.error
  };
}
