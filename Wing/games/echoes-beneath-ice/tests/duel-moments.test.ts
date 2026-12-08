import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, phaseFor, windupFor } from '../src/data.ts';
import { canExecute, cutFrame } from '../src/execution.ts';
import { keeperImmersion, lakeFrame } from '../src/phase.ts';
import { step } from '../src/rules.ts';
import { fresh } from '../src/state.ts';

test('六位守关者均在接触帧触发弹反与破势，近身处决结束后裂湖，潜没后只触发一次出水', () => {
    const rules = catalog.duelRules[0];
    for (const boss of catalog.bosses) {
        const s = fresh(17, boss.id);
        const sweep = catalog.bossMoves.find(move => move.bossId === boss.id && move.family === 'sweep')!;
        const phase = phaseFor(boss.id, 1);
        s.heroX = s.heroZ = s.bossX = 0;
        s.bossZ = boss.radius + catalog.playerStats[0].radius;
        s.bossStage = 'windup';
        s.bossMoveId = sweep.id;
        s.bossAimZ = -1;
        s.bossActionFrame = windupFor(sweep.id, 1) - 1;
        s.bossPosture = s.maxBossPosture - rules.parryPosture;
        assert.ok(!canExecute(s));
        assert.ok(!step(s, { guard: true }).some(event => event.kind === 'parry'));
        const contact = step(s, { guard: true }).map(event => event.kind);
        assert.ok(contact.includes('parry') && contact.includes('break'), boss.id);
        assert.ok(canExecute(s));
        s.bossZ = rules.executionRange + .01;
        assert.ok(!canExecute(s));
        s.bossZ = rules.executionRange;
        assert.deepEqual(step(s, { heavy: true }).map(e => e.kind), ['execution']);

        const hpBefore = s.bossHp, threshold = Math.round(s.maxBossHp * phase.hpFraction);
        for (let frame = 1; frame <= rules.executionFrames; frame++) {
            const events = step(s, { heavy: true });
            const expected = [];
            if (frame === rules.executionContact) expected.push('executeHit');
            if (frame === rules.executionFrames) expected.push('executeEnd', 'phaseBreak');
            assert.deepEqual(events.map(e => e.kind), expected, boss.id);
            assert.equal(s.bossHp, frame < rules.executionContact ? hpBefore : threshold);
            if (frame === rules.executionContact) assert.equal(cutFrame(frame), 31);
        }
        assert.equal(s.bossStage, 'submerged');
        assert.equal(keeperImmersion(lakeFrame(s)), 0);
        let fullySubmerged = false;
        for (let frame = 1; frame <= phase.transitionFrames; frame++) {
            const events = step(s, { heavy: true, guard: true });
            assert.deepEqual(events.map(e => e.kind), frame === phase.transitionFrames ? ['phaseRise'] : []);
            if (keeperImmersion(lakeFrame(s)) === 1) fullySubmerged = true;
        }
        assert.ok(fullySubmerged, boss.id);
        assert.equal(keeperImmersion(lakeFrame(s)), 0);
        assert.equal(s.bossPhase, 2);
        assert.equal(s.bossStage, 'approach');
        assert.ok(!step(s).some(e => e.kind === 'phaseBreak' || e.kind === 'phaseRise'));
    }
});
