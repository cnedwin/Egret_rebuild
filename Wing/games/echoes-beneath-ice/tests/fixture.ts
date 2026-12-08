import { fresh } from '../src/state.ts';
import { step } from '../src/rules.ts';
import type { GameState } from '../src/state.ts';
import type { CombatInput } from '../src/duelInput.ts';
import { catalog, rewardFor, windupFor } from '../src/data.ts';

export function atShore(seed:number,bossId:string) {
    const s=fresh(seed,bossId);
    s.defeatedBossIds=catalog.bosses.slice(0,s.bossIndex).map(b=>b.id);
    s.learnedForms=s.defeatedBossIds.map(id=>rewardFor(id).forms[0]);
    return s;
}
export function ring() {
    const s = fresh(17);
    s.heroX = 0;
    s.heroZ = 0;
    s.bossX = 0;
    s.bossZ = 1.42;
    s.bossReady = 99999;
    return s;
}
export function frames(s: GameState, count: number, input: CombatInput = {}) {
    for (let i = 0; i < count; i++)
        step(s, input);
}
export function incoming(s: GameState) {
    s.bossStage = 'windup';
    s.bossMoveId = catalog.bossMoves.find(row => row.bossId === s.bossId && row.family === 'sweep')!.id;
    s.bossActionFrame = windupFor(s.bossMoveId, s.bossPhase);
    s.bossAimX = 0;
    s.bossAimZ = -1;
    s.bossHit = false;
}
