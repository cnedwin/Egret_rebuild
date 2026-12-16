import { timing } from './tuning.ts';
import type { Bill, ScoreStep } from './state.ts';

export type RecitalBeat = {
  at: number;
  note: number | null;
  bloom: boolean;
  entry: ScoreStep | NonNullable<Bill['preSealBaseCap']>;
};

/** The written bill is authoritative. Times are integral milliseconds so the
 * last note, target crossing and fully legible poem keep distinct boundaries. */
export function scoreRecital(bill: Bill, prior: number, target: number, bloomThreshold: number,
  cardBeat = timing('cardBeat'), sealBeat = timing('sealBeat')) {
  const entries: RecitalBeat['entry'][] = [...bill.steps];
  const cap = bill.preSealBaseCap;
  if (cap && cap.base < cap.beforeBase) {
    const firstSeal = entries.findIndex(s => 'kind' in s && s.kind === 'seal');
    entries.splice(firstSeal < 0 ? entries.length : firstSeal, 0, cap);
  }
  const lead = timing('leadMs'), capPause = timing('capMs');
  let time = lead;
  let notes = 0;
  let hasBloomed = bill.initialMultiplier >= bloomThreshold;
  const beats: RecitalBeat[] = entries.map((entry, i) => {
    const prev = entries[i - 1];
    if (prev) {
      const isSeal = !('kind' in entry) || entry.kind === 'seal';
      time += !('kind' in prev) ? capPause : Math.round((isSeal ? sealBeat : cardBeat) * 1000);
    }
    const active = 'kind' in entry && !entry.frozen && entry.triggered !== false;
    const bloom = active && !hasBloomed && entry.multiplier >= bloomThreshold;
    if (bloom) hasBloomed = true;
    return { at: time, note: active ? notes++ : null, bloom, entry };
  });
  const last = beats.at(-1);
  const settleAt = last ? last.at + ('kind' in last.entry ? timing('settleMs') : capPause) : lead;
  const finalScore = prior + bill.total;
  const crosses = prior < target && finalScore >= target;
  return {
    beats, initialBloom: bill.initialMultiplier >= bloomThreshold, settleAt, finalScore,
    burnAt: crosses ? settleAt : null,
    poemReadableAt: crosses ? settleAt + timing('revealMs') : null,
    doneAt: settleAt + (crosses ? timing('revealMs') + timing('poemHoldMs') : timing('restMs')),
  };
}

/** The original fire choreography spans 600 ms. Scale the fire and the following
 * paper edge together to fit the edited reveal interval, including a slow last frame. */
export function poemFrame(ageMs: number, durationMs: number, calm: boolean) {
  const progress = calm || durationMs <= 0 ? 1 : Math.max(0, Math.min(1, ageMs / durationMs));
  const fire = progress * .6;
  return { fire, unfurled: progress === 1 ? 1 : Math.max(0, (fire - .13) / .47) };
}

/** A pentatonic string rises beyond the first octave for long bills. */
export function recitalPitch(note: number): number {
  const semitones = [0, 2, 5, 7, 9][note % 5] + 12 * Math.floor(note / 5);
  return 2 ** (semitones / 12);
}
