import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, restore, snapshot } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { floodBounds, advanceFlood, floodPush } from '../src/phase.ts';
import { frames } from './fixture.ts';
import { retryDuel } from '../src/campaign.ts';

function westBank(x: number) {
    const s = fresh();
    s.bossPhase = 2;
    s.bossHp = 100;
    s.heroX = x;
    s.heroZ = 0;
    s.bossX = -4;
    s.bossZ = 0;
    s.bossReady = 10000;
    s.nextFloodFrame = 1;
    return s;
}

test('岸纹预警48帧无伤，实浪持续24帧；长按格挡受8点并朝安全面推出0.5米', () => {
    const s = westBank(-7.1);
    assert.ok(step(s, {guard:true}).some(e => e.kind === 'floodWarn'));
    assert.equal(s.activeFloodZone, 'wharf-left');
    assert.deepEqual(floodBounds(s), { side: -1, inner: 6.6, outer: 8 });
    frames(s, 47, {guard:true});
    assert.equal(s.playerHp, 110);
    const contacts = step(s, {guard:true});
    assert.deepEqual(contacts.map(e => e.kind), ['floodSurge','floodHit']);
    assert.equal(s.playerHp, 102);
    assert.ok(Math.abs(s.heroX + 6.6) < 1e-7);
    assert.equal(s.stamina, 100);
    const copy = fresh();
    assert.ok(restore(snapshot(s), copy));
    s.heroX = copy.heroX = -7.1; // 在同一次实浪中再次踏入边带。
    for (let i = 1; i < 24; i++) {
        assert.deepEqual(step(copy), step(s));
        assert.equal(s.floodStage, 'active');
        assert.equal(s.playerHp, 102);
    }
    step(s);
    assert.equal(s.activeFloodZone, '');
});

test('两岸每300帧交替，中央线始终可过，第一轮右岸也不伤人', () => {
    for (const x of [0, 7.1]) {
        const s = westBank(x);
        frames(s, 300);
        assert.equal(s.playerHp, 110);
        step(s);
        assert.equal(s.activeFloodZone, 'wharf-right');
        assert.equal(floodBounds(s).side, 1);
        frames(s, 48);
        assert.equal(s.playerHp, x ? 102 : 110);
    }
});

test('第4帧无敌可以掠过浪头，之后仍站在实浪上会受一次冲击', () => {
    const s = westBank(-7.3);
    frames(s, 45);
    step(s, { dodge: true, z: 1 });
    frames(s, 3);
    assert.equal(s.floodStage, 'active');
    assert.equal(s.playerHp, 110);
    frames(s, 10);
    assert.equal(s.playerHp, 110);
    step(s);
    assert.equal(s.playerHp, 102);
    assert.equal(s.floodHit, true);
});
test('六关水势都能找到踩浪与安全位置，同一次实浪只扣8；近岸、环带、角台、十字分别判形',()=>{
    for (const [boss,x,z,safeX,safeZ] of [
        ['pole',-7,0,0,0],['heron',-2.6,2,0,2],['winch',0,3.5,0,1],
        ['cup',-5.2,-4.8,-3,-4.8],['eave',-4.5,0,0,0],['bell',0,2,2,2]
    ] as const) {
        const s=fresh(11,boss);s.bossPhase=2;s.nextFloodFrame=0;s.heroX=x;s.heroZ=z;
        advanceFlood(s,[]);
        assert.ok(floodPush(s,x,z),boss);
        assert.equal(floodPush(s,safeX,safeZ),null,boss);
        for(let i=1;i<=48;i++)advanceFlood(s,[]);
        assert.equal(s.playerHp,102,boss);
        for(let i=1;i<24;i++)advanceFlood(s,[]);
        assert.equal(s.playerHp,102,boss);
    }
    const s=fresh(2,'bell');s.bossPhase=2;s.floodIndex=1;
    assert.ok(floodPush(s,4,0));assert.equal(floodPush(s,0,4),null);
});
test('致命实浪写下触冰岸名，败局可续读，重走关首时清空败因', () => {
    const s=westBank(-7.1);
    s.playerHp=8;
    frames(s,49);
    assert.equal(s.outcome,'lost');
    assert.equal(s.defeatSource,'wharf-left');
    const resumed=fresh();
    assert.ok(restore(snapshot(s),resumed));
    assert.equal(resumed.defeatSource,'wharf-left');
    assert.ok(retryDuel(resumed));
    assert.equal(resumed.defeatSource,'');
});
