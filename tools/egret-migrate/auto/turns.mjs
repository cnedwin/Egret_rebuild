// SPDX-License-Identifier: Apache-2.0
/**
 * Has the agents take turns. What hinders one from outside, such as a used-up allowance or no network, never counts
 * against the work: another agent takes over, or it is waited out.
 */
import { takeTurn } from './agents.mjs';

/** Minutes until an agent is asked again, longer each time. Whoever has just signed in should not wait long. */
const WAITS = { network: [0.5, 1, 2, 5, 10], busy: [1, 3, 5, 10, 15], 'signed-out': [1], other: [5, 10, 20, 30, 60] },
  /** What is soon over. A session is worth waiting for, unless it happens so often in a row. */
  SOON = ['network', 'busy'],
  OFTEN = 3;

/**
 * `agents` are those that can write, and `rest(minutes)` ends early when somebody asks for something on the page. After
 * `most` minutes of waiting for one that can work a turn fails.
 * `turn` gives the answer of `takeTurn` with the number of the `agent` that gave it, and `whenGoing` waits while the
 * migration is paused.
 */
export function createTurns(state, { agents, rest, signal, effort, most = Number.POSITIVE_INFINITY }) {
  let waited = 0,
    /** Counts what begins and what hinders: two of these may share a millisecond. */
    count = 0;
  const { run } = state,
    /** What hinders an agent, by its number: the cause, since when, until when, and how often in a row. */
    held = new Map(),
    isHeld = n => held.has(n) && held.get(n).until > Date.now(),
    from = first => agents.map((_, n) => (first + n) % agents.length),
    isLong = n => {
      const { cause, times } = held.get(n);
      // No agent can write on a full disk.
      return cause !== 'disk' && (!SOON.includes(cause) || times >= OFTEN);
    };

  async function whenGoing() {
    while (run.paused) await rest(0.02);
    signal?.throwIfAborted();
  }

  /** The agent for a turn: the one that is wanted, or another one while that is hindered for long. */
  async function pick(wanted, job) {
    for (;;) {
      await whenGoing();
      if (!isHeld(wanted)) return wanted;
      const all = isLong(wanted) ? from(wanted) : [wanted],
        free = all.find(n => !isHeld(n));
      if (free !== undefined) return free;
      await waitFor(
        all.reduce((one, n) => (held.get(n).until < held.get(one).until ? n : one)),
        job
      );
    }
  }

  /** Waits until an agent can be asked again. Several pieces may wait for the same one. */
  async function waitFor(n, job) {
    const one = held.get(n),
      { cause, minutes, why, since } = one,
      { name, remedies } = agents[n];
    if (!one.over) {
      const left = Math.max(0, one.until - Date.now()) / 60_000;
      waited += left;
      if (waited > most) throw new Error(why);
      one.over = rest(left);
      const about = { job, agent: name, cause, minutes, remedy: remedies?.[cause], why };
      // One that nobody is signed in to is asked every minute, and that is told once.
      if (cause !== 'signed-out' || one.times === 1) state.note('waits', about);
      state.change(() => (run.waiting = { ...about, since, jobs: [] }));
    }
    state.change(() => run.waiting?.jobs.push(job));
    try {
      await one.over;
    } finally {
      one.until = 0;
      state.change(() => delete run.waiting);
    }
  }

  function hold(n, { cause, failure }, order) {
    const before = held.get(n);
    // Two pieces that ran into the same thing at once met it once.
    if (before?.order > order) return;
    const times = (before?.times ?? 0) + 1,
      waits = WAITS[cause] ?? WAITS.other,
      minutes = waits[Math.min(times, waits.length) - 1],
      since = Date.now();
    held.set(n, { cause, times, minutes, since, order: ++count, until: since + minutes * 60_000, why: failure });
  }

  /**
   * One turn in `folder` by the agent with the number `agent`, or by whoever can work in its place. `prompt` is for the
   * one that knows the `session`. Every other one hears `whole()`, the task from its beginning.
   */
  async function turn({ agent: wanted = 0, session, prompt, whole = () => prompt, readOnly = false, job, ...task }) {
    const first = wanted % agents.length;
    let known = session,
      isNew = !session;
    for (;;) {
      const n = await pick(first, job),
        knows = n === first && !isNew,
        began = Date.now(),
        order = ++count,
        answer = await takeTurn(agents[n], {
          ...task,
          ...{ readOnly, effort, signal, session: knows ? known : undefined },
          prompt: knows || !session ? prompt : whole()
        }),
        { cause, acted } = answer;
      state.change(() => {
        const { usage } = run;
        for (const [name, count] of Object.entries(answer.usage ?? {})) usage[name] = (usage[name] ?? 0) + count;
        usage.milliseconds = (usage.milliseconds ?? 0) + Date.now() - began;
        if (cause) return;
        usage.turns++;
        run.agents[n].turns = (run.agents[n].turns ?? 0) + 1;
      });
      if (!cause) {
        held.delete(n);
        return { ...answer, agent: n, spent: Date.now() - began };
      }
      if (cause === 'session') {
        isNew = true;
        continue;
      }
      // What it began before it was stopped is worth going on with.
      if (n === first && acted && answer.session) [known, isNew] = [answer.session, false];
      hold(n, answer, order);
      const next = isLong(n) ? from(first).find(other => !isHeld(other)) : undefined;
      if (next !== undefined) state.note('other-agent', { job, agent: agents[next].name, was: agents[n].name, cause });
    }
  }

  return { turn, whenGoing };
}
