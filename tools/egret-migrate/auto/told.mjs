// SPDX-License-Identifier: Apache-2.0
/**
 * Has the lines read once more that the owner of the game is told at the end. The agents wrote them along the way, and the
 * game was changed after most of them: one may tell of a difference that is none any more, and the owner would go by it.
 */
import { originOf } from '../origins/index.mjs';
import { chainOf, wantedOf } from './alike.mjs';
import { headOf } from './git.mjs';
import { gameFilesSince } from './jobs.mjs';
import { jsonIn, toldText } from './prompts.mjs';
import { gather, nameOfThing } from './report.mjs';

/** So many lines are read in one turn, */
const MOST = 80,
  /** and so many things that never came up are asked about, */
  AT_ONCE = 60,
  /** in so many turns at most. The report tells how many things were left even then. */
  TIMES = 4,
  /** What a line may tell of. What only checks the game or tells of it makes none of them untrue. */
  SHOWS = /^(?:(?:src|assets)\/|(?:tables|layout|tuning|slots)\.json$)/,
  /** So many of the places in the old code that have the same reason are named. */
  PLACES = 6;

/** A line as it is read: one for programmers with the places in the old code that it is said of. */
function asRead({ text, entries }) {
  if (!entries?.length) return text;
  const places = entries.map(({ unit, thing }) => `\`${unit}${thing ? ` > ${thing}` : ''}\``),
    more = places.length - PLACES;
  return `${text} (${places.slice(0, PLACES).join(', ')}${more > 0 ? ` and ${more} more` : ''})`;
}

/**
 * Asks an agent which of the lines still hold, which say the same, and how to say those that a player would not
 * understand. What it answers stands in `run.told`, by the text of each line, and `gather` goes by it. How a player comes
 * upon what never came up while both games were played stands in `run.tries`. `turn` has an agent take a turn that changes
 * nothing. As long as the game is the one that was read last, only what is new is a reason to ask. Gives the entries of the
 * ledger that tell of a difference which is none any more.
 */
export async function checkTold(state, { account, language, project, turn }) {
  const { run } = state,
    // Nobody can tell what has changed since a version that is not known.
    since = project && ((await gameFilesSince(project, run.toldAt)) ?? ['src/']),
    version = project && (await headOf(project)),
    // In another game what held no longer may hold again, and the other way round.
    isOther = Boolean(since?.some(one => SHOWS.test(one))),
    all = gather(isOther ? { ...run, told: {} } : run, account, { apart: true }),
    isRead = one => !isOther && run.told?.[one.first] !== undefined,
    // What nobody has read yet goes first. Where there are more than are ever read, those for programmers wait.
    lines = [...all.filter(one => !one.isCode), ...all.filter(one => one.isCode)].toSorted(
      (a, b) => isRead(a) - isRead(b)
    ),
    faults = run.jobs.flatMap(job => (job.doubts ?? []).map(text => ({ job, text }))),
    unseen = account.unseen ?? [],
    isAsked = one => nameOfThing(one) in (run.tries ?? {}),
    isNew = !lines.every(isRead) || faults.some(one => isOther || !one.job.confirms);
  if (!isNew && unseen.every(isAsked)) return [];
  state.note('checks-told', { lines: lines.length, faults: faults.length });

  /** One turn about some of the lines, faults and things. Nothing when it gives no answer to go by. */
  const read = async given => {
      for (const again of [false, true]) {
        const { text, failure } = await turn(
            toldText({ ...given, again, language, origin: originOf(run), asked: [...new Set(wantedOf(run))] })
          ),
          answer = failure ? undefined : jsonIn(text);
        if (answer || failure) return answer;
      }
      return undefined;
    },
    count = { gone: 0, same: 0, mended: 0, left: 0 },
    over = [];
  /** Takes in what was found about some lines. */
  const take = (some, { gone, same, words = {} }) => {
    const numbers = list => (Array.isArray(list) ? list.map(Number).filter(Number.isInteger) : []),
      told = { ...run.told },
      rootOf = one => chainOf(told, one.first).at(-1),
      // What a picture shows is so, whatever anybody says.
      isGone = one => numbers(gone).includes(some.indexOf(one) + 1) && !one.screens.length;
    for (const one of some) {
      const { as, words } = told[one.first] ?? {};
      told[one.first] = isGone(one) ? { gone: true } : { ...(as && { as }), ...(words && { words }) };
    }
    for (const group of Array.isArray(same) ? same : []) {
      const [best, ...others] = [...new Set(numbers(group))].map(n => some[n - 1]).filter(one => one && !isGone(one));
      for (const one of others) {
        const [to, from] = [rootOf(best), rootOf(one)];
        if (to === from) continue;
        told[from] = { as: to };
        count.same++;
      }
    }
    for (const [number, line] of Object.entries(words)) {
      const one = some[number - 1];
      if (one && !one.isCode && typeof line === 'string' && line.trim() && !isGone(one))
        told[one.first] = { ...told[one.first], words: line.trim() };
    }
    state.change(() => (run.told = told));
    const past = some.filter(isGone);
    count.gone += past.length;
    over.push(...past.flatMap(one => one.entries ?? []));
  };

  const left = () => unseen.filter(one => !isAsked(one));
  for (let turns = 0; turns < TIMES; turns++) {
    const isFirst = turns === 0,
      // The first ones in each turn are those for programmers.
      some = lines.slice(turns * MOST, (turns + 1) * MOST).toSorted((a, b) => Boolean(b.isCode) - Boolean(a.isCode)),
      things = (isFirst ? [...left(), ...unseen.filter(isAsked)] : left()).slice(0, AT_ONCE),
      doubts = isFirst ? faults : [];
    if (!isFirst && !things.length && some.every(isRead)) break;
    const answer = await read({
      ...{ lines: some.map(asRead), code: some.filter(one => one.isCode).length },
      faults: doubts.map(one => one.text),
      unseen: things.map(one => `\`${nameOfThing(one)}\` ${String(one.what).slice(0, 200)}`)
    });
    if (!answer) {
      state.note('not-checked');
      return over;
    }
    take(some, answer);
    const before = some.length + doubts.length,
      isMended = n => Array.isArray(answer.gone) && answer.gone.map(Number).includes(some.length + n + 1),
      wordsFor = (one, n) => {
        const words = answer.tries?.[before + n + 1];
        return typeof words === 'string' ? words.trim() : (run.tries?.[nameOfThing(one)] ?? '');
      };
    state.change(() => {
      if (things.length)
        run.tries = {
          ...run.tries,
          ...Object.fromEntries(things.map((one, n) => [nameOfThing(one), wordsFor(one, n)]))
        };
      for (const job of new Set(doubts.map(one => one.job))) {
        const open = doubts.filter((one, n) => one.job === job && !isMended(n)).map(one => one.text);
        count.left += open.length;
        // Somebody has looked at them now.
        Object.assign(job, { doubts: open.length ? open : undefined, confirms: job.confirms || 1 });
      }
    });
    count.mended += doubts.filter((_, n) => isMended(n)).length;
  }
  state.change(() => (run.toldAt = version));
  state.note('told-checked', count);
  return over;
}
