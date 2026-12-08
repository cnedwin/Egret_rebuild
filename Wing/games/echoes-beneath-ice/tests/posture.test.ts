import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames, incoming } from './fixture.ts';
import { step } from '../src/rules.ts';
import { restore, snapshot } from '../src/state.ts';

test('两次独立起防把架势从零推到32、64，沉桩击中封顶72并破防', () => {
    const s = ring();
    for (const expected of [32, 64]) {
        incoming(s);
        step(s, { guard: true });
        assert.equal(s.bossPosture, expected);
        frames(s, 33);
    }
    step(s, { heavy: true });
    frames(s, 18);
    assert.ok(step(s).some(e => e.kind === 'break'));
    assert.equal(s.bossPosture, 72);
    assert.equal(s.bossStage, 'broken');
});

test('重击加21架势，最后一次伤势后150帧不退，随后每秒回落6', () => {
    const s = ring();
    step(s, { heavy: true });
    frames(s, 19);
    assert.equal(s.bossPosture, 21);
    assert.equal(s.qi, 7);
    frames(s, 150);
    assert.equal(s.bossPosture, 21);
    frames(s, 60);
    assert.ok(Math.abs(s.bossPosture - 15) < 1e-8);
});

test('弹反叠满72使篙衣跪地150帧；中途再斩无续时，起身回到29点', () => {
    const s = ring();
    s.bossPosture = 44;
    incoming(s);
    const events = step(s, { guard: true });
    assert.ok(events.some(e => e.kind === 'parry'));
    assert.ok(events.some(e => e.kind === 'break'));
    assert.equal(s.bossPosture, 72);
    assert.equal(s.bossStage, 'broken');
    const copy = ring();
    assert.ok(restore(snapshot(s), copy));
    step(copy, { light: true });
    frames(copy, 148);
    assert.equal(copy.bossStage, 'broken');
    assert.equal(copy.playerHp, 110);
    assert.equal(copy.bossHp, 187);
    assert.ok(step(copy).some(e => e.kind === 'rise'));
    assert.equal(copy.bossPosture, 29);
    assert.equal(copy.bossStage, 'approach');
    assert.equal(copy.outcome, 'playing');
});

test('长按守势十四帧后续行仍需松键重起，读档不会重开弹反窗口', () => {
    const s = ring();
    frames(s, 14, { guard: true });
    const copy = ring();
    assert.ok(restore(snapshot(s), copy));
    incoming(copy);
    const events = step(copy, { guard: true });
    assert.ok(events.some(e => e.kind === 'block'));
    assert.equal(copy.riposteBonusDamage, 0);
});
