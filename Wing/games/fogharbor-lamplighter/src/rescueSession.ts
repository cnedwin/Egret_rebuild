import type { WingContext } from '@egret/wing/runtime';
import { declineRescue, grantRevive } from './rules.ts';
import { data } from './data.ts';
import { state, type Run } from './state.ts';

export type RescueStatus = 'ready' | 'waiting' | 'skipped' | 'unavailable' | 'saveFailed';

interface AdHost {
  __WING_INLINE_BOOT__?: unknown;
  __WING_REWARDED_AD__?: unknown;
  __WING_WEAPP_REWARDED_AD__?: unknown;
}

// The exported web SDK grants a courtesy callback when no ad provider is installed.
// A voyage requires a provider. The authoring stage has its own explicit reward/skip dialog.
export function hasRewardProvider(host: AdHost): boolean {
  return typeof host.__WING_WEAPP_REWARDED_AD__ === 'function' || !host.__WING_INLINE_BOOT__ ||
    typeof host.__WING_REWARDED_AD__ === 'function';
}

export function rescueSession(wing: WingContext, run: Run, active: () => boolean,
  status: (value: RescueStatus) => void, relit: () => void, settled: () => void,
  available = () => typeof window !== 'undefined' && hasRewardProvider(window as AdHost)) {
  let request = 0, waiting = false, earned = false, closed = false;
  const current = () => !closed && active() && state.run === run && run.phase === 'rescue';

  function commit() {
    if (!current() || !earned) return;
    if (!grantRevive(run.id, candidate => !!wing.progress.save('auto', candidate))) {
      status('saveFailed');
      return;
    }
    closed = true;
    relit();
  }
  function watch() {
    if (!current() || waiting) return;
    if (earned) { commit(); return; }
    if (!available()) { status('unavailable'); return; }
    waiting = true;
    const ticket = ++request;
    const take = () => {
      if (ticket !== request || !waiting || !current()) return false;
      waiting = false;
      ++request;
      return true;
    };
    status('waiting');
    try {
      wing.commercial.rewardedAd({
        placement: 'voyage_relight', rewardText: wing.text('rescueRelit',{hp:Math.ceil(run.maxHp * data.rules.reviveHpFraction)}),
        onReward() { if (take()) { earned = true; commit(); } },
        onSkip() { if (take()) status('skipped'); }
      });
    } catch {
      if (take()) status('unavailable');
    }
  }
  function settle() {
    if (!current() || !declineRescue(run.id)) return;
    closed = true;
    settled();
  }
  return {watch, settle};
}
