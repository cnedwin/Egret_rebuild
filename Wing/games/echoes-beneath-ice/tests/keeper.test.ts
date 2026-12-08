import test from 'node:test';
import assert from 'node:assert/strict';
import { ring } from './fixture.ts';
import { fresh, restore, snapshot } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { catalog, enemyMove, phaseFor, windupFor } from '../src/data.ts';
import { advanceKeeper, advanceShot, keeperContact } from '../src/keeper.ts';
test('首次横扫起手后42帧无伤，第43帧13伤；收势结束再选突刺', () => {
    const s = ring();
    s.bossReady = 0;
    step(s);
    assert.equal(s.bossMoveId, 'pole-sweep');
    assert.equal(s.bossStamina, 84);
    for (let i = 1; i < 42; i++) {
        step(s);
        assert.equal(s.playerHp, 110);
    }
    assert.equal(s.bossActionFrame, 42);
    step(s);
    assert.equal(s.playerHp, 97);
    for (let i = 0; i < 120 && s.bossMoveId !== 'pole-thrust'; i++)
        step(s);
    assert.equal(s.bossMoveId, 'pole-thrust');
    assert.equal(s.bossStage, 'windup');
});
test('锁轴后移出突刺窄线，五帧均不受伤', () => {
    const s = ring();
    s.bossMoveId = 'pole-thrust';
    s.bossStage = 'windup';
    s.bossActionFrame = 34;
    s.bossAimX = 1;
    s.bossAimZ = 0;
    for (let i = 0; i < 8; i++)
        step(s);
    assert.equal(s.playerHp, 110);
});

test('篙衣六招均能由合法距离与种子选中，逐招支付体力、禁连发，前摇一律加六帧', () => {
    const eligible = catalog.bossMoves.filter(m => phaseFor('pole', 1).moves.includes(m.id));
    const seen = new Set<string>();
    for (const distance of [1.15, 2, 2.8, 4.1, 8]) {
        for (let seed = 1; seed <= 60; seed++) {
            const s = ring();
            s.openingSweep = false;
            s.bossReady = 0;
            s.bossZ = distance;
            s.rng = seed * 14671;
            advanceKeeper(s, []);
            const m = enemyMove(s.bossMoveId)!;
            assert.ok(m && distance >= m.minDistance && distance <= m.maxDistance);
            assert.equal(s.bossStamina, catalog.bosses[0].stamina - m.cost);
            assert.equal(windupFor(m.id), m.windup + catalog.bosses[0].windupOffset);
            seen.add(m.family);
            s.bossStage = 'approach';
            advanceKeeper(s, []);
            assert.notEqual(s.bossStage === 'windup' && s.bossMoveId === m.id, true);
        }
    }
    assert.ok(eligible.length >= catalog.moveFamilies.length);
    assert.equal(seen.size, new Set(eligible.map(move=>move.family)).size);
});

test('落篙末十帧锁住落点，落环外 1.51 米无伤，环内 1.49 米命中', () => {
    const s = ring();
    s.bossStage = 'windup';
    s.bossMoveId = 'pole-leap';
    s.bossActionFrame = 47;
    advanceKeeper(s, []);
    assert.deepEqual([s.bossTargetX, s.bossTargetZ], [0, 0]);
    s.heroX = 1.51;
    for (let i = 0; i < 11; i++) advanceKeeper(s, []);
    assert.equal(s.bossStage, 'active');
    assert.equal(keeperContact(s), false);
    s.heroX = 1.49;
    assert.equal(keeperContact(s), true);
});

test('压舷只击中前方 100 度、3.2 米内；挽客只及 55 度、2.3 米', () => {
    for (const [id, halfArc, range] of [['pole-charge',50,3.2],['pole-grab',27.5,2.3]] as const) {
        const s = ring();
        s.bossMoveId = id;
        s.bossStage = 'active';
        s.bossAimX = 1;
        s.bossAimZ = 0;
        for (const [angle, distance, hit] of [[halfArc - .1,range - .01,true],[halfArc + .1,range - .01,false],[0,range + .01,false]] as const) {
            s.heroX = s.bossX + distance * Math.cos(angle * Math.PI / 180);
            s.heroZ = s.bossZ + distance * Math.sin(angle * Math.PI / 180);
            assert.equal(keeperContact(s), hit);
        }
    }
});

test('飞苇出手时不隔空伤人，按 8 米/秒飞过 4 米，收桨后仍仅碰撞一次', () => {
    const s = ring();
    s.bossStage = 'windup';
    s.bossMoveId = 'pole-shot';
    s.bossActionFrame = 48;
    s.bossAimX = 0;
    s.bossAimZ = -1;
    s.bossZ = 4;
    advanceKeeper(s, []);
    assert.equal(keeperContact(s), false);
    for (let i = 0; i < 27; i++) {
        assert.equal(advanceShot(s), '');
        advanceKeeper(s, []);
    }
    assert.equal(s.bossStage,'recover');
    assert.equal(advanceShot(s), 'pole-shot');
    assert.equal(advanceShot(s), '');
    assert.equal(s.shotMoveId, '');
});

test('横移出 0.65 米水线，飞苇走足 10 米后消失', () => {
    const s = ring();
    s.heroX = .33;
    s.shotMoveId = 'pole-shot';
    s.shotX = 0;
    s.shotZ = 4;
    s.shotDirZ = -1;
    s.shotRemaining = 10;
    for (let i = 0; i < 75; i++) assert.equal(advanceShot(s), '');
    assert.ok(Math.abs(s.shotZ + 6) < 1e-6);
    assert.equal(s.shotMoveId, '');
});

test('飞苇以实际触身帧和入射方向判防；迎面可回剑，背后来弹扣 12 血', () => {
    for (const behind of [false, true]) {
        const s = ring();
        s.shotMoveId = 'pole-shot';
        s.shotZ = behind ? -.4 : .4;
        s.shotDirZ = behind ? 1 : -1;
        s.shotRemaining = 3;
        const events = step(s, {guard:true});
        assert.equal(s.playerHp, behind ? 98 : 110);
        assert.equal(s.riposteBonusDamage, behind ? 0 : 4);
        assert.equal(events.some(e => e.kind === 'parry'), !behind);
        assert.equal(s.shotMoveId, '');
    }
});

function beginDouble() {
    const s = ring();
    s.bossPhase = 2;
    s.bossHp = 100;
    s.openingSweep = false;
    s.bossReady = 0;
    s.rng = 1500;
    step(s);
    assert.equal(s.bossMoveId, 'pole-double');
    assert.equal(s.bossStamina, 70);
    assert.equal(s.signatureReady, 301);
    return s;
}

test('双点渡三米内可承诺，三米以外直到六米不入候选',()=>{
    for(const distance of [2.99,3,3.01,4,6]){
        let selected=false;
        for(let seed=1;seed<=80;seed++){
            const s=ring();s.openingSweep=false;s.bossPhase=2;s.bossReady=0;
            s.rng=seed*14671;s.bossZ=distance;
            advanceKeeper(s,[]);
            selected ||= s.bossMoveId==='pole-double';
        }
        assert.equal(selected,distance<=3);
    }
});
test('出水后六招各快3帧，第七招权重3、耗体30、冷却300帧；相一不可抽到', () => {
    for (const m of phaseFor('pole', 1).moves)
        assert.equal(windupFor(m, 2), windupFor(m) + phaseFor('pole',2).windupDelta - phaseFor('pole',1).windupDelta);
    assert.ok(!phaseFor('pole', 1).moves.includes('pole-double'));
    assert.ok(phaseFor('pole', 2).moves.includes('pole-double'));
    assert.equal(enemyMove('pole-double')!.weight, 3);
    const s = beginDouble();
    for(const frame of [299, 300, 301]) {
        s.bossStamina = 100;
        s.frame = frame;
        s.rng = 1500;
        s.bossMoveId = '';
        s.bossStage = 'approach';
        s.previousMove = '';
        advanceKeeper(s, []);
        assert.equal(s.bossMoveId === 'pole-double', frame === 301);
    }
});
test('双点渡在第38与60帧触地，各4帧判一次；两道轴一左一右，第二点后收势38帧', () => {
    const s = beginDouble();
    const impacts: number[] = [];
    const axes: number[] = [];
    const hits: number[] = [];
    while (s.frame < 102) {
        // 第一桨早防，第二桨松防吃实伤，验证命中标志在两点间重置。
        const events = step(s, {guard:s.frame < 42});
        if (events.some(e => e.kind === 'bossStrike')) {
            impacts.push(s.frame);
            axes.push(s.bossAimX);
        }
        if (events.some(e => e.kind === 'block' || e.kind === 'hurt')) hits.push(s.frame);
        if (s.frame === 64) assert.equal(s.bossStage, 'recover');
        if (s.frame === 101) assert.equal(s.bossActionFrame, 38);
    }
    assert.deepEqual(impacts,[38,60]);
    assert.deepEqual(hits,[38,60]);
    assert.ok(axes[0] * axes[1] < 0);
    assert.equal(s.playerHp, 96);
    assert.equal(s.bossStage, 'approach');
    assert.equal(s.bossReady, 121);
});
test('双点渡第一点有效帧弹反即截断第二点', () => {
    const s = beginDouble(), impacts: number[] = [];
    while(s.frame < 61) {
        const events = step(s, {guard:s.frame >= 36});
        if(events.some(e => e.kind === 'bossStrike')) impacts.push(s.frame);
    }
    assert.deepEqual(impacts,[38]);
    assert.equal(s.bossStage, 'parried');
    assert.equal(s.playerHp,110);
    assert.equal(s.riposteBonusDamage,4);
});

test('两桨之间续行只再落一桨，读档后的水印和收势与连续交锋一致', () => {
    const s = beginDouble();
    while (s.signatureBeat === 0) step(s, {guard:true});
    const copy = fresh();
    assert.ok(restore(JSON.parse(JSON.stringify(snapshot(s))), copy));
    const beats:number[] = [];
    while (s.bossStage !== 'recover') {
        const input = {x:1};
        const events = step(s, input);
        assert.deepEqual(step(copy,input),events);
        for(const event of events)if(event.tap)beats.push(event.tap.beat);
    }
    assert.deepEqual(beats,[1]);
    assert.deepEqual(copy,s);
});

test('六关各有六类基础招；每相从自己的招池抽取，42种招式均可在实战距离下抽到', () => {
    const all = new Set<string>();
    for(const boss of catalog.bosses) for(const phase of [1,2]){
        const seen = new Set<string>();
        for(const distance of [1.1,2,2.8,4.1,8]) for(let seed=1;seed<=70;seed++){
            const s=fresh(seed,boss.id);
            s.openingSweep=false;s.bossPhase=phase;s.bossReady=0;
            s.heroX=0;s.heroZ=0;s.bossX=0;s.bossZ=distance;
            s.rng=seed*14671;
            advanceKeeper(s,[]);
            const move=enemyMove(s.bossMoveId)!;
            assert.equal(move.bossId,boss.id);
            seen.add(move.id);
            all.add(move.id);
        }
        assert.deepEqual(seen,new Set(phaseFor(boss.id,phase).moves));
        assert.ok(seen.size >= catalog.moveFamilies.length);
    }
    assert.equal(all.size,catalog.bossMoves.length);
});

test('盏雨三圆在目标及左右2.3米，钟口三段分别查扇、窄线与1.5米落环', () => {
    for(const [bossId,moveId] of [['cup','cup-shower'],['bell','bell-recall']]){
        const s=fresh(1,bossId), m=enemyMove(moveId)!;
        s.bossPhase=2;s.bossMoveId=m.id;
        s.bossX=0;s.bossZ=0;s.heroZ=2;
        for(const [index,b] of m.beats!.entries()){
            s.heroX=0;
            if(index>0 && bossId==='cup'){
                // 从上一段走进下一段，沿首次定下的横轴换圈。
                s.bossStage='active';s.bossActionFrame=m.active;advanceKeeper(s,[]);
            }else{
                s.signatureBeat=index;s.bossStage='windup';s.bossActionFrame=1;s.bossHit=false;
                advanceKeeper(s,[]);
            }
            assert.equal(s.bossTargetX,b.lateral);
            s.bossStage='active';
            if(b.shape==='circle'){
                s.heroX=s.bossTargetX+b.range+.01;
                assert.equal(keeperContact(s),false);
                s.heroX-=.02;
                assert.equal(keeperContact(s),true);
            }else if(b.shape==='line'){
                s.heroX=b.width/2+.01;assert.equal(keeperContact(s),false);
                s.heroX-=.02;assert.equal(keeperContact(s),true);
            }else{
                assert.equal(keeperContact(s),true);
                s.heroZ=-2;assert.equal(keeperContact(s),false);s.heroZ=2;
            }
        }
    }
});
