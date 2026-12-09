/** 分配敌群队形席位并控制包围时的前排轮换。 */
import type { Content } from './content.ts';
import type { Run } from './state.ts';

// A seat belongs to its live occupant. Rebuild from the current roster on an arrival, so a death,
// a resume and a new expedition all release the same seats without maintaining a second roster.
const scratch = new WeakMap<Run, Uint8Array>();
export function claimSeat(run: Run, c: Content): number {
  const last = c.waves[c.waves.length - 1];
  const limit = Math.min(c.formationSeats.length, run.crowdTier === 'desktop' ? last.desktopCap : last.cap);
  let used = scratch.get(run);
  if (!used || used.length !== limit) {
    used = new Uint8Array(limit);
    scratch.set(run, used);
  } else used.fill(0);
  for (const e of run.enemies) if (e.hp > 0 && e.seat !== undefined) used[e.seat] = 1;
  let seat = run.seatCursor % limit;
  for (let i = 0; i < limit; i++) {
    if (!used[seat]) {
      run.seatCursor = (seat + 1) % limit;
      return seat;
    }
    seat = (seat + 1) % limit;
  }
  throw Error('Formation capacity exceeds the number of available seats.');
}
