import type { Content } from './content.ts';
import type { Run } from './state.ts';
import type { Fact } from './rules.ts';
import { waveReward } from './research.ts';

export function settleWave(r: Run, c: Content, events: Fact[]) {
    const reward = waveReward(c.waves[r.wave], r.research);
    r.sand += reward;
    r.earnedSand += reward;
    events.push({ kind: 'clear', amount: reward });
    r.arrows = [];
    r.shells = [];
    r.chains = [];
    if (r.wave + 1 >= c.waves.length) {
        r.outcome = 'won';
        return;
    }
    if (r.bossPhase === 4) {
        r.bossPhase = 0;
        r.bossClock = 0;
        r.bossPose = null;
    }
    r.wave++;
    r.phase = 'prepare';
    r.wait = c.rules.prepare;
    r.waveTime = 0;
    r.spawned = [];
}
