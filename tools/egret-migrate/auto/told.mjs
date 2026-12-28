// SPDX-License-Identifier: Apache-2.0
/**
 * Has the lines read once more that the owner of the game is told at the end. The agents wrote them along the way, and the
 * game was changed after most of them: one may tell of a difference that is none any more, and the owner would go by it.
 */
import { jsonIn, toldText } from './prompts.mjs';
import { gather, nameOfThing } from './report.mjs';

/** So many lines at most are read once more, the newest ones first. */
const MOST = 80,
  /** So many things that never came up are asked about at most. */
  MOST_UNSEEN = 60;

/**
 * Asks an agent which of the lines still hold, which say the same, and how to say those that a player would not
 * understand. What it answers stands in `run.told`, by the text of each line, and `gather` goes by it. How a player comes
 * upon what never came up while both games were played stands in `run.tries`. `turn` has an agent take a turn that changes
 * nothing. Without anything new there is nothing to ask. Gives the entries of the ledger that tell of a difference which
 * is none any more.
 */
export async function checkTold(state, { account, language, turn }) {
  const { run } = state,
    known = run.told ?? {},
    all = gather(run, account),
    code = all.filter(one => one.isCode),
    // Where there are too many, those for programmers are left out first.
    lines = [...code, ...all.filter(one => !one.isCode)].slice(-MOST),
    faults = run.jobs.flatMap(job => (job.doubts ?? []).map(text => ({ job, text }))),
    tries = run.tries ?? {},
    unseen = (account.unseen ?? []).slice(0, MOST_UNSEEN);
  if (!faults.length && lines.every(one => known[one.first]) && unseen.every(one => nameOfThing(one) in tries))
    return [];
  state.note('checks-told', { lines: lines.length, faults: faults.length });
  const { text, failure } = await turn(
      toldText({
        ...{ lines: lines.map(one => one.text), code: lines.filter(one => one.isCode).length },
        ...{ faults: faults.map(one => one.text), language },
        unseen: unseen.map(one => `\`${nameOfThing(one)}\` ${String(one.what).slice(0, 200)}`)
      })
    ),
    answer = (!failure && jsonIn(text)) || {},
    numbers = list => (Array.isArray(list) ? list.map(Number).filter(Number.isInteger) : []),
    gone = new Set(numbers(answer.gone)),
    told = Object.fromEntries(lines.map(one => [one.first, known[one.first] ?? {}])),
    at = number => lines[number - 1];
  for (const number of gone) if (at(number) && !at(number).screens.length) told[at(number).first] = { gone: true };
  const isGone = one => told[one.first].gone;
  let joined = 0;
  for (const group of Array.isArray(answer.same) ? answer.same : []) {
    const [first, ...others] = [...new Set(numbers(group))].map(at).filter(one => one && !isGone(one));
    for (const one of others) {
      told[one.first] = { as: first.first };
      joined++;
    }
  }
  for (const [number, words] of Object.entries(answer.words ?? {})) {
    const one = at(Number(number));
    if (one && !one.isCode && typeof words === 'string' && words.trim() && !isGone(one))
      told[one.first] = { ...told[one.first], words: words.trim() };
  }
  const mended = faults.filter((_, n) => gone.has(lines.length + n + 1)),
    tryOf = n => {
      const words = answer.tries?.[lines.length + faults.length + n + 1];
      return typeof words === 'string' ? words.trim() : (tries[nameOfThing(unseen[n])] ?? '');
    };
  state.change(() => {
    run.told = { ...known, ...told };
    if (!failure && unseen.length)
      run.tries = { ...tries, ...Object.fromEntries(unseen.map((one, n) => [nameOfThing(one), tryOf(n)])) };
    for (const job of new Set(faults.map(one => one.job))) {
      const left = faults.filter(one => one.job === job && !mended.includes(one)).map(one => one.text);
      // Somebody has looked at them now.
      Object.assign(job, { doubts: left.length ? left : undefined, confirms: job.confirms ?? 1 });
    }
  });
  state.note('told-checked', {
    ...{ gone: lines.filter(isGone).length, same: joined },
    ...{ mended: mended.length, left: faults.length - mended.length }
  });
  return lines.filter(isGone).flatMap(one => one.entries ?? []);
}
