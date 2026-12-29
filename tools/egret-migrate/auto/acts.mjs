// SPDX-License-Identifier: Apache-2.0
/**
 * What the owner of a game can do on the page of a migration while it goes on: hold it, talk to the agents, answer a
 * question, take a difference as it is, or have something changed. None of it is ever waited for.
 */
import { chainOf } from './alike.mjs';
import { acceptedIn, afresh, isOver, isPiece } from './jobs.mjs';
import { speaksChinese } from './say.mjs';
import { isOnWayOf, toOwner } from './words.mjs';

/** Words that somebody typed, in one line, or nothing. All of them: nobody hears of what is cut off. */
const wordsIn = text =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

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
    note = (words, job, more = {}) => {
      state.change(() => run.notes.push({ at: new Date().toISOString(), text: words, ...(job && { job }), ...more }));
      state.note('note', { text: words, ...(job && { job }) });
    },
    jobOf = id => run.jobs.find(one => one.id === id),
    retry = job => {
      state.change(() => Object.assign(job, afresh(job)));
      state.note('begins', { job: job.id });
    },
    /** What the owner wants becomes a piece of work of its own. It has to do with `job`, or with any of them. */
    want = (asked, job, more = {}) => {
      const number = run.jobs.filter(one => one.asked).length + 1,
        isWay = job && !isPiece(job);
      state.change(() =>
        run.jobs.push({
          ...{ id: `wish-${number}`, kind: 'walk', title: asked.slice(0, 80), asked },
          ...{ names: isWay ? job.names.slice(0, 1) : [], taps: isWay ? job.taps : [], units: job?.units ?? [] },
          ...{ needs: isWay ? job.needs : job ? [job.id] : [], places: [], skins: [], files: [], free: true },
          // One way through what was changed shows whether it still works. The last look at everything follows.
          steps: isWay ? job.steps.slice(0, 1) : (job?.steps ?? []).slice(0, 1).map(one => `${one}.mjs`),
          ...{ status: 'waiting', turns: 0, ...more }
        })
      );
      if (!run.notes.some(one => one.text === asked)) state.note('wish', { text: asked });
    };
  /** Whether somebody still takes a turn on a job for certain. A comparison that agrees ends without one. */
  const isWritten = job => isPiece(job) && !isOver(job);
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
      // The same command goes on with a run that was stopped, and brings the same words along.
      if (body.given) {
        if (run.given?.includes(text) || run.jobs.some(one => one.asked === text && one.status !== 'done')) return;
        state.change(() => (run.given = [...(run.given ?? []), text]));
      }
      const job = jobOf(body.job),
        isIdle = run.jobs.length > 0 && run.jobs.every(isOver);
      if (isIdle || job?.status === 'done') return want(text, job, { maybe: true });
      note(text, job?.id);
      // Whoever still works hears it, and whoever comes later. What is written already takes somebody to change it.
      if (!job && run.jobs.some(one => isPiece(one) && one.status === 'done')) want(text, undefined, { maybe: true });
    },
    /** What an agent decided is not to be: the original is right after all. */
    undo() {
      const decision = run.decisions[body.decision],
        job = jobOf(decision?.job),
        bestOf = one => chainOf(run.told, toOwner(one.text)).at(-1);
      if (!decision || decision.undone) throw new Error('This was never decided.');
      // The page shows one of those that say the same. None of them holds after this.
      state.change(() => {
        for (const one of run.decisions) if (bestOf(one) === bestOf(decision)) one.undone = true;
      });
      const asked = speaksChinese(run.options?.language)
        ? `这一处不要自己改，照原作的来：${decision.text}`
        : `Not so. Do here as the original does: ${decision.text}`;
      if (job && !isWritten(job) && !(isPiece(job) && job.status === 'aside')) return want(asked, job, { back: true });
      note(asked, job?.id, { back: true });
      if (job?.status === 'aside') retry(job);
    },
    answer() {
      const question = run.questions[body.question],
        job = jobOf(question?.job);
      if (!question || !text) throw new Error('This question does not exist.');
      state.change(() => (question.answer = text));
      note(`${question.text} — ${text}`);
      const isAside = job?.status === 'aside';
      if (isAside) retry(job);
      // A comparison that agrees by now asks nobody anything.
      if (job && (isAside ? !isPiece(job) && !job.asked : !isWritten(job)))
        want(text, job, { question: question.text, maybe: true });
    },
    /** Something that was set aside gets another try, with everything that was said since. */
    again() {
      const job = jobOf(body.job);
      if (job?.status !== 'aside') throw new Error('This was not set aside.');
      if (text) note(text, job.id);
      retry(job);
      if (text && !isPiece(job) && !job.asked) want(text, job, { maybe: true });
    },
    /** A difference is meant, or does not matter. */
    accept() {
      const screen = screenOf(),
        job = wayOf(run, screen),
        held = new Set([job, jobOf(screen.job), jobOf(screen.elsewhere?.job)]);
      state.change(() => {
        (run.accepted ??= {})[body.screen] =
          text ||
          (speaksChinese(run.options?.language)
            ? '你看过，说这样就行。'
            : 'You looked at it and said that it may stay so.');
        Object.assign(screen, { status: 'explained', elsewhere: undefined });
      });
      state.note('accepted', { text: body.screen, ...(job && { job: job.id }) });
      // What held them up may be settled by this.
      for (const one of run.jobs)
        if (one.status === 'aside' && (held.has(one) || (!isPiece(one) && isOnWayOf(one, screen)))) retry(one);
    },
    /** Something is to be another way. It becomes a piece of work of its own. */
    change() {
      const screen = screenOf(),
        way = wayOf(run, screen),
        // It holds again if this comes to nothing.
        was = acceptedIn(run)[body.screen];
      if (!text || !way) throw new Error('Say what is to be changed.');
      // It is not to be like the original any more.
      state.change(() => ((run.accepted ??= {})[body.screen] = text));
      want(text, way, { screen: body.screen, ...(was && { was }) });
    }
  };
  if (!Object.hasOwn(acts, what)) throw new Error('This page asks for something that does not exist.');
  acts[what]();
  if (what !== 'stop') wake();
}
