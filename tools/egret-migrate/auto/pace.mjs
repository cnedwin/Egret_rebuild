// SPDX-License-Identifier: Apache-2.0
/**
 * How long the writing takes: one turn of an agent, and all that is left. It begins with what whole games took, and goes
 * by this migration as soon as there is something to go by.
 */
import { isPiece } from './words.mjs';

const MINUTE = 60_000,
  // What a turn takes however small a piece is, and what each line of the old code adds. This was measured with Codex and
  // Claude Code, in a game of 3 pieces and in one of 22, on pieces of 180 to 890 lines.
  FIRST = [8 * MINUTE, 600],
  NEXT = [3 * MINUTE, 270],
  LOOK = [2.5 * MINUTE, 150],
  MEND = 5 * MINUTE,
  // Both games and the original once more are played with a clock of their own, so a frame is over as soon as it is drawn:
  // 4 milliseconds in the small game, and three times that in the large one.
  FRAME = 10,
  // How many turns a piece takes, and how often another agent reads it. All others stand on the first one.
  USUAL = { first: { turns: 3.7, looks: 2 }, other: { turns: 2.4, looks: 1.7 } },
  // How many comparisons find something to be mended.
  MENDED = 0.35,
  MOST = 20;

const by = ([least, line], { lines = 0 }) => least + line * lines,
  waysIn = job => (job.now ?? job.steps ?? []).length || 1,
  /** What was measured before for one of its kind. */
  known = {
    turns: (run, job) => by(FIRST, job),
    looks: (run, job) => by(LOOK, job),
    mends: () => MEND,
    plays: ({ study, ways = {} }, job) =>
      waysIn(job) * Math.max(4000, FRAME * ((study?.frames ?? 0) / Math.max(1, Object.keys(ways).length)))
  };

/** How this migration does against that. What was measured before counts as much as one time here. */
function paceOf({ took = {} }, name) {
  const list = took[name] ?? [];
  return Math.exp(list.reduce((sum, share) => sum + Math.log(share), 0) / (list.length + 1));
}

/** Keeps how long a job took for something, for the next of its kind. */
export function remember(run, job, name, milliseconds) {
  const list = ((run.took ??= {})[name] ??= []);
  list.push(Math.max(0.01, milliseconds / known[name](run, job)));
  if (list.length > MOST) list.shift();
}

const timeOf = (run, job, name) => paceOf(run, name) * known[name](run, job),
  nextTurn = (run, job) => paceOf(run, 'turns') * by(NEXT, job);

/** How many milliseconds a job is usually in `status`. */
export function usually(run, job, status) {
  const time = {
    writing: () => (job.turns ? nextTurn(run, job) : timeOf(run, job, 'turns')),
    judged: () => timeOf(run, job, 'looks'),
    mending: () => timeOf(run, job, 'mends'),
    playing: () => timeOf(run, job, 'plays')
  }[status];
  return Math.round(time?.() ?? 20_000);
}

/** What a job takes from here: at the desk of an agent, and in the browser, which one job has at a time. */
function ahead(run, job) {
  const { status, turns = 0, looks = 0, expect = 0, since = Date.now() } = job,
    // What takes longer than usual is not over at once.
    here = Math.max(0.15 * expect, expect - (Date.now() - since));
  if (!isPiece(job)) {
    const play = timeOf(run, job, 'plays'),
      again = MENDED * timeOf(run, job, 'mends');
    if (status === 'mending') return { desk: here, play };
    return { desk: again, play: (status === 'playing' ? here : play) + MENDED * play };
  }
  const usual = job.needs.length ? USUAL.other : USUAL.first,
    isWriting = status === 'writing',
    begun = turns + (isWriting ? 1 : 0),
    read = looks + (status === 'judged' ? 1 : 0);
  return {
    play: 0,
    desk:
      (isWriting || status === 'judged' ? here : 0) +
      (begun ? 0 : timeOf(run, job, 'turns')) +
      Math.max(0, usual.turns - Math.max(1, begun)) * nextTurn(run, job) +
      Math.max(0, usual.looks - read) * timeOf(run, job, 'looks')
  };
}

/** How many milliseconds the agents work on all that is left, each of them counted. That is what an allowance feels. */
export const workToDo = run =>
  run.jobs.filter(job => !['done', 'aside'].includes(job.status)).reduce((sum, job) => sum + ahead(run, job).desk, 0);

/** How many milliseconds all that is left takes, with so many jobs at a time. */
export function timeToGo(run, workers) {
  const over = new Set(run.jobs.filter(job => ['done', 'aside'].includes(job.status)).map(job => job.id)),
    ends = new Map();
  let now = 0,
    browser = 0,
    left = run.jobs.filter(job => job.status === 'waiting');
  const begin = job => {
    const { desk, play } = ahead(run, job);
    let from = now;
    if (play) from = browser = Math.max(now, browser) + play;
    ends.set(job, from + desk);
  };
  for (const job of run.jobs) if (!over.has(job.id) && job.status !== 'waiting') begin(job);
  for (;;) {
    for (const job of left) {
      if (ends.size >= workers) break;
      if (job.needs.every(id => over.has(id))) begin(job);
    }
    left = left.filter(job => !ends.has(job));
    if (!ends.size) return now;
    const [first, end] = [...ends].reduce((one, other) => (other[1] < one[1] ? other : one));
    now = end;
    ends.delete(first);
    over.add(first.id);
  }
}

/**
 * A clock that tells how many seconds it takes yet. As long as that is about right it only runs down: nobody trusts one
 * that jumps.
 */
export function createClock(run, workers) {
  let said, at;
  return () => {
    const next = timeToGo(run, workers),
      kept = said - (Date.now() - at);
    said = Math.abs(next - kept) <= Math.max(3 * MINUTE, 0.25 * next) ? kept : next;
    at = Date.now();
    return Math.round(said / 1000);
  };
}
