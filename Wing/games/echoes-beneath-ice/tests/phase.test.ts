import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames } from './fixture.ts';
import { step } from '../src/rules.ts';
import { fresh, report, restore, snapshot } from '../src/state.ts';
import { arenaFor, floodForBoss, phaseFor, sword } from '../src/data.ts';

function crossMidpoint() {
    const s = ring();
    const heavy = sword('H')!;
    const overflow = Math.min(5, heavy.damage);
    s.bossHp = Math.round(s.maxBossHp*phaseFor(s.bossId,1).hpFraction) + overflow;
    step(s, { heavy: true });
    frames(s, heavy.windup-1);
    s.bossPosture = 70;
    s.shotMoveId = 'pole-shot';
    s.shotX = -4;
    s.shotRemaining = 8;
    s.shotDirX = -1;
    s.riposteBonusDamage = 4;
    s.riposteUntil = s.frame + 12;
    const events = step(s);
    assert.deepEqual(events.map(e => e.kind), ['hit', 'phaseBreak']);
    assert.equal(events[0].amount, overflow);
    return s;
}

test('105生命承受18点沉桩只扣5，沉湖清掉旧弹、回剑、剑路、架势，不结算胜利', () => {
    const s = crossMidpoint();
    assert.equal(s.bossHp, Math.round(s.maxBossHp*phaseFor(s.bossId,1).hpFraction));
    assert.equal(s.bossPhase, 2);
    assert.equal(s.bossStage, 'submerged');
    assert.equal(s.shotRemaining, 0);
    assert.equal(s.shotMoveId, '');
    assert.equal(s.riposteBonusDamage, 0);
    assert.equal(s.bossPosture, 0);
    assert.equal(s.comboNode, 'idle');
    assert.equal(s.activeFloodZone, '');
    assert.equal(s.defeatedBossIds.length, 0);
    assert.equal(s.outcome, 'playing');
});

test('沉湖96帧内不耗体、不移动、不受击，水下第43帧保存可接着浮出安全岸标', () => {
    const s = crossMidpoint();
    const before = [s.frame, s.stamina, s.bossStamina, s.playerHp, s.qi, s.heroX, s.bossZ];
    const input = { heavy: true, dodge: true, guard: true, x: 1 };
    const duration=phaseFor(s.bossId,1).transitionFrames;
    const checkpoint=Math.floor(duration*.45);
    frames(s, checkpoint, input);
    const copy = fresh();
    assert.ok(restore(snapshot(s), copy));
    assert.equal(report(copy).phaseFrame, checkpoint);
    for (let i = checkpoint+1; i <= duration; i++) {
        const events = step(s, input);
        assert.deepEqual(events, step(copy, input));
        if (i < duration) {
            assert.deepEqual([s.frame, s.stamina, s.bossStamina, s.playerHp, s.qi, s.heroX, s.bossZ], before);
            assert.equal(s.bossStage, 'submerged');
            assert.equal(events.length, 0);
        } else assert.deepEqual(events.map(e => e.kind), ['phaseRise']);
    }
    assert.deepEqual(copy, s);
    const arena=arenaFor(s.bossId);
    assert.deepEqual([s.heroX,s.heroZ,s.bossX,s.bossZ], [arena.heroX,arena.heroZ,arena.bossX,arena.bossZ]);
    assert.equal(s.bossStage, 'approach');
    assert.equal(s.resumePoint, 'duel/pole');
    frames(s, floodForBoss(s.bossId).safeFrames-1);
    assert.equal(s.activeFloodZone, '');
});
