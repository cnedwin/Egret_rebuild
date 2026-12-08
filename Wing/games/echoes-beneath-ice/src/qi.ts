import { catalog, sword } from './data.ts';
import type { CombatEvent } from './duelInput.ts';
import { formValue } from './forms.ts';
import type { GameState } from './state.ts';

export function spendFullQi(s: GameState) {
    if (s.qi < catalog.playerStats[0].qi) return false;
    s.qi = 0;
    return true;
}

/** 只收取本帧已裁决的接触。渡音、落空、受伤和处决均不回气。 */
export function collectQi(s: GameState, events: CombatEvent[]) {
    const r = catalog.duelRules[0];
    let firstPithGain: CombatEvent | undefined;
    for (const event of events) {
        let gain = 0;
        if (event.kind === 'parry') gain = r.parryQi + formValue(s, 'gainQi', 'parry');
        if (event.kind === 'block') gain = r.blockQi;
        if (event.kind === 'hit' && event.move) {
            const move = sword(event.move);
            if (move?.kind === 'light' || move?.kind === 'heavy') {
                const base = move.kind === 'heavy' ? r.heavyQi : r.lightQi;
                gain = base + formValue(s, 'hitQi', move.id);
                const actual = Math.min(gain, catalog.playerStats[0].qi - s.qi);
                if (actual > base && !s.pithQiShown) {
                    s.pithQiShown = true;
                    firstPithGain = {kind:'pithQi', move:move.id, qiGain:{base, bonus:actual-base}};
                }
            }
        }
        if (gain) s.qi = Math.min(catalog.playerStats[0].qi, s.qi + gain);
    }
    if (firstPithGain) events.push(firstPithGain);
}
