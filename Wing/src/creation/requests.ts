// SPDX-License-Identifier: Apache-2.0
import type { QueueEntry } from '../BuildQueue';
import { requestFailure, wasStopped } from '../workbench/presentation';
import { workbenchFetch as fetch } from '../workbench/request';
import type { Work } from './ideas';

/** What came of a request: its answer, or why there is none to go by; `status` is 0 when Wing was not there. */
export type Outcome =
  | { state: 'done'; data: any }
  | { state: 'stopped' }
  | { state: 'failed'; why: string; status: number };

/** What a request comes to when Wing's answer never got here. */
export const NO_ANSWER: Outcome = { state: 'failed', why: '', status: 0 };

/** Where the server keeps a draft: a page, or a guided creation. */
export const routeOf = (draft: string) => `/api/${draft.startsWith('g-') ? 'guided' : 'briefs'}/${draft}`;

export async function request(method: 'GET' | 'POST' | 'DELETE', route: string, body?: object): Promise<Outcome> {
  try {
    const res = await fetch(route, {
      method,
      cache: 'no-store',
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    const data = await res.json();
    if (wasStopped(res.status, data)) return { state: 'stopped' };
    if (res.ok) return { state: 'done', data };
    return { state: 'failed', why: data?.error || '请求失败', status: res.status };
  } catch (err) {
    return { state: 'failed', why: requestFailure(err, '请求失败'), status: 0 };
  }
}

/** The builds this page waits for the answer of; what comes of the others is told by the build queue. */
export const awaited = new Set<string>();

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Stops a build. One that has only just been asked for may not be there yet: it is stopped once it is. */
export async function stopBuild(id: string) {
  for (let tries = 0; tries < 12; tries++) {
    const { state } = await request('POST', `/api/builds/${encodeURIComponent(id)}/stop`);
    if (state === 'done' || !awaited.has(id)) return;
    await pause(250);
  }
}

/** Whether Wing is at a build still. The queue counts one that it gave up as stalled among those under way. */
export const goesOn = ({ active, endedAt }: QueueEntry) => active && !endedAt;

/**
 * What came of a build by what the queue tells of it, as its request would have told it. A game that is a project
 * already is there, however the build ended.
 */
export async function outcomeOf({ step }: Work, draft: string, build: QueueEntry | undefined): Promise<Outcome> {
  if (step === 'game' && build?.projectId) {
    return { state: 'done', data: { projectId: build.projectId, stopped: build.state === 'stopped' } };
  }
  if (!build || build.state === 'interrupted') {
    return { state: 'failed', why: '这次没有完成：Wing 中途关闭过，或者没有收到这个请求。', status: 0 };
  }
  if (build.state === 'stopped') return { state: 'stopped' };
  if (build.state !== 'done') return { state: 'failed', why: build.error || '这次没有做成', status: 500 };
  const written = build.briefId || draft;
  if (step !== 'game' && written) return request('GET', routeOf(written));
  // The first step of a guided creation tells which one it began, or there is nothing to go on with.
  if (step === 'step') return { state: 'failed', why: '设定文档写好了，但没能取回来，请再试一次。', status: 500 };
  return { state: 'done', data: {} };
}

/**
 * What came of the `work` on an idea by the `answer` of its request; null while Wing is at it still. An answer lost on
 * the way, as when the computer slept, is not the end of its build, and one of a game gone on with does not tell that
 * the game is a project: the queue knows of both.
 */
export async function endOf(work: Work, draft: string, answer: Outcome): Promise<Outcome | null> {
  const lost = answer.state === 'failed' && !answer.status;
  if (answer.state === 'done' || !(lost || work.resumed)) return answer;
  for (let tries = 0; tries < 3; tries++) {
    const queue = await request('GET', '/api/build-queue');
    if (queue.state === 'done') {
      const build: QueueEntry | undefined = queue.data.builds.find((one: QueueEntry) => one.id === work.id);
      if (!build) return answer;
      return goesOn(build) ? null : outcomeOf(work, draft, build);
    }
    await pause(1000);
  }
  return answer;
}
