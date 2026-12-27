// SPDX-License-Identifier: Apache-2.0
/**
 * What the owner of a game can do on the page of a migration while it goes on: hold it, talk to the agents, answer a
 * question, take a difference as it is, or have something changed. None of it is ever waited for.
 */

/** Words that somebody typed: one line of a sensible length, or nothing. */
const wordsIn = text =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);

/** The way on which a screen of the album is seen. */
const wayOf = (run, screen) => run.jobs.find(one => one.kind === 'walk' && !one.view && one.names[0] === screen.way);

/** Does one thing that the page asks for. `wake` has the run look around at once, and `stop` ends it. */
export function doAct(state, what, body, { wake, stop }) {
  const { run } = state,
    text = wordsIn(body.text),
    screenOf = () => {
      const screen = run.screens?.[body.screen];
      if (!screen) throw new Error('This page asks for a screen that does not exist.');
      return screen;
    },
    note = (words, job) => {
      state.change(() => run.notes.push({ at: new Date().toISOString(), text: words, ...(job && { job }) }));
      state.note('note', { text: words, ...(job && { job }) });
    };
  const acts = {
    stop,
    pause() {
      state.change(() => (run.paused = true));
      state.note('paused');
    },
    continue() {
      state.change(() => (run.paused = false));
      state.note('continued');
    },
    /** The run has ended, and nobody wants anything more of it. */
    leave: () => state.change(() => (run.leaving = true)),
    note() {
      if (!text) throw new Error('There is nothing to tell.');
      note(text, run.jobs.some(one => one.id === body.job) ? body.job : undefined);
    },
    answer() {
      const question = run.questions[body.question];
      if (!question || !text) throw new Error('This question does not exist.');
      state.change(() => (question.answer = text));
      note(`${question.text} — ${text}`);
    },
    /** Something that was set aside gets another try, with everything that was said since. */
    again() {
      const job = run.jobs.find(one => one.id === body.job && one.status === 'aside');
      if (!job) throw new Error('This was not set aside.');
      if (text) note(text, job.id);
      state.change(() =>
        Object.assign(job, {
          ...{ status: 'waiting', why: undefined, idle: 0, best: undefined, looks: 0 },
          ...{ now: undefined, agreed: undefined },
          ...{ next: undefined, session: undefined, again: true }
        })
      );
      state.note('begins', { job: job.id });
    },
    /** A difference is meant, or does not matter. */
    accept() {
      const screen = screenOf(),
        job = wayOf(run, screen);
      state.change(() => {
        (run.accepted ??= {})[body.screen] = text || 'The owner of the game looked at it and is content.';
        Object.assign(screen, { status: 'explained', elsewhere: undefined });
      });
      state.note('accepted', { text: body.screen, ...(job && { job: job.id }) });
      // What held a way up may be settled by this.
      if (job?.status === 'aside') acts.again();
    },
    /** Something is to be another way. It becomes a piece of work of its own. */
    change() {
      const screen = screenOf(),
        way = wayOf(run, screen);
      if (!text || !way) throw new Error('Say what is to be changed.');
      const number = run.jobs.filter(one => one.asked).length + 1;
      state.change(() => {
        run.jobs.push({
          ...{ id: `wish-${number}`, kind: 'walk', names: [way.names[0]], title: text.slice(0, 80), asked: text },
          ...{ screen: body.screen, taps: way.taps, needs: way.needs, units: way.units, steps: way.steps },
          ...{ places: [], skins: [], files: [], free: true, status: 'waiting', turns: 0 }
        });
        // It is not to be like the original any more.
        (run.accepted ??= {})[body.screen] = text;
      });
      state.note('wish', { text });
    }
  };
  if (!Object.hasOwn(acts, what)) throw new Error('This page asks for something that does not exist.');
  if (what === 'accept' && body.job === undefined) body.job = wayOf(run, screenOf())?.id;
  acts[what]();
  if (what !== 'stop') wake();
}
