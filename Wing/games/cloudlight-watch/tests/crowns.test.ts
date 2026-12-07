import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { effectiveRank } from '../src/content.ts';
import { refreshFields } from '../src/fields.ts';
import { build, selectCrown, upgrade, type Fact } from '../src/rules.ts';
import { report, restore, snapshot, type Enemy } from '../src/state.ts';
import { advanceWeapons, fireTowers, visible } from '../src/weapons.ts';

const plot = c.plots[0];
function foe(id: number, type = 'runner', offset = 0): Enemy {
    return { id, type, x: plot.x + offset, z: plot.z, yaw: 0, route: 'A', travel: 10,
        hp: 200, maxHp: 200 };
}

function ranked(type: string) {
    const run = fresh();
    run.sand = 1000;
    assert.ok(build(run, c, plot.id, type));
    assert.ok(upgrade(run, c, plot.id));
    assert.ok(upgrade(run, c, plot.id));
    return run;
}

function crowned(id: string) {
    const branch = c.branches.find(b => b.id === id)!;
    const run = ranked(branch.tower);
    assert.ok(selectCrown(run, c, plot.id, id));
    return run;
}

test('十个塔冠各自按表收费；拒绝低级塔、已结束的关卡、错误塔种、少一砂以及重复付款', () => {
    assert.equal(c.branches.length, 10);
    for (const b of c.branches) {
        const run = ranked(b.tower), tower = run.towers[0];
        const sibling = c.branches.find(other => other.tower === b.tower && other.id !== b.id)!;
        const wrong = c.branches.find(other => other.tower !== b.tower)!;
        const spent = run.spent;
        run.sand = b.price;
        tower.level = 2;
        assert.equal(selectCrown(run, c, plot.id, b.id), false);
        tower.level = 3;
        run.outcome = 'lost';
        assert.equal(selectCrown(run, c, plot.id, b.id), false);
        run.outcome = 'playing';
        assert.equal(selectCrown(run, c, plot.id, wrong.id), false);
        run.sand--;
        assert.equal(selectCrown(run, c, plot.id, b.id), false);
        assert.equal(run.spent, spent);
        run.sand++;
        tower.cooldown = effectiveRank(c, tower).reload * .45;
        const events: Fact[] = [];
        assert.ok(selectCrown(run, c, plot.id, b.id, events));
        assert.ok(Math.abs(tower.cooldown - effectiveRank(c, tower).reload * .45) < 1e-8);
        assert.equal(run.sand, 0);
        run.sand = 200;
        assert.equal(selectCrown(run, c, plot.id, b.id, events), false);
        assert.equal(selectCrown(run, c, plot.id, sibling.id, events), false);
        assert.deepEqual([run.sand, run.spent, tower.level, tower.branch], [200, spent+b.price, 3, b.id]);
        assert.equal(events.filter(e => e.kind === 'crown').length, 1);
        assert.equal(report(run).crownedTowerCount, 1);
        assert.deepEqual(restore(snapshot(run, 0), c)!.towers, run.towers);
    }
});

test('穿甲弩给 50% 护甲造成 27 伤害；双弦弓对两名目标各造成 23 伤害，单敌只发一箭', () => {
    const piercer = crowned('piercer');
    piercer.foes = [foe(1, 'armor')];
    fireTowers(piercer, c, 0, []);
    advanceWeapons(piercer, c, 1, []);
    assert.equal(piercer.foes[0].hp, 173);
    const twin = crowned('twin');
    twin.foes = [foe(1), foe(2), foe(3)];
    fireTowers(twin, c, 0, []);
    assert.deepEqual(twin.arrows.map(a => a.target), [1, 2]);
    advanceWeapons(twin, c, 1, []);
    assert.deepEqual(twin.foes.map(f => f.hp), [177, 177, 200]);
    twin.foes = [foe(3)];
    fireTowers(twin, c, 1, []);
    assert.equal(twin.arrows.length, 1);
});

test('陨星炮打 112 点、半径 1.45；花火炮打 68 点、半径 2.45、装填 1.45 秒', () => {
    for (const [id, radius, hit, reload] of [['meteor', 1.45, 112, 1.65], ['bloom', 2.45, 68, 1.45]] as const) {
        const run = crowned(id);
        run.foes = [foe(1),foe(2)];
        fireTowers(run, c, 0, []);
        const shell = run.shells[0];
        assert.equal(run.towers[0].cooldown, reload);
        for (const [index,f] of run.foes.entries()) {
            f.x = shell.endX + radius + (index === 0 ? -.01 : .01);
            f.z = shell.endZ;
        }
        advanceWeapons(run,c,.72,[]);
        assert.deepEqual(run.foes.map(f => f.hp), [200-hit,200]);
    }
});

test('深霜针减速 55% 持续 2.1 秒；雾环同时打击 1.65 内可见空地目标，越界和隐身者免伤', () => {
    const deep = crowned('deep');
    deep.foes = [foe(1)];
    fireTowers(deep, c, 0, []);
    assert.deepEqual(deep.foes[0].slows, [{ strength:.55, remaining:2.1 }]);
    const mist = crowned('mist');
    mist.foes = [foe(1),foe(2,'flier',1.64),foe(3,'armor',1.66),{...foe(4,'cloak',.5),hidden:true}];
    fireTowers(mist, c, 0, []);
    assert.deepEqual(mist.foes.map(f => f.hp), [187,187,200,200]);
    assert.deepEqual(mist.foes.map(f => f.slows?.[0].strength ?? 0), [.38,.38,0,0]);
});

test('折光链可越过 3.09 格连七只；短路针限三只，后续跳段同样用双倍盾伤，将余量作用于生命', () => {
    const prism = crowned('prism');
    prism.foes = Array.from({length:8}, (_, i) => foe(i+1,'runner',i*3.09));
    fireTowers(prism,c,0,[]);
    assert.equal(prism.chains[0].targets.length,7);
    advanceWeapons(prism,c,.42,[]);
    assert.deepEqual(prism.foes.map(f => f.hp < 200), [true,true,true,true,true,true,true,false]);
    const short = crowned('short');
    short.foes = Array.from({length:4}, (_, i) => ({...foe(i+1,'shield',i),shield:32}));
    const facts: Fact[] = [];
    fireTowers(short,c,0,facts);
    advanceWeapons(short,c,.14,facts);
    assert.deepEqual(short.foes.map(f => [f.shield,f.hp]), [[0,168],[0,180],[0,189],[32,200]]);
    assert.equal(short.absorbedByShield,96);
    assert.equal(facts.filter(e => e.kind === 'shieldHit' && e.broken).length,3);
});

test('望远镜在 6 格内增益和显形，离圈保留 2 秒；疾鸣钟给邻塔 38% 射速', () => {
    const scope = crowned('scope');
    const remotePlot = {...plot, id:'range-test', x:plot.x+5.99};
    const extended = {...c, plots:[...c.plots, remotePlot]};
    assert.ok(build(scope,extended,remotePlot.id,'arrow'));
    assert.equal(scope.towers[1].boost,.24);
    const fox = {...foe(1,'cloak',5.99), cloakClock:2, hidden:true};
    scope.foes = [fox];
    refreshFields(scope,extended);
    assert.equal(fox.revealedFor,2);
    fox.x += 1;
    fox.cloakClock = 1.99;
    refreshFields(scope,extended,1.99);
    assert.ok(visible(fox));
    refreshFields(scope,extended,.01);
    assert.equal(visible(fox),false);
    const bell = crowned('bell');
    assert.ok(build(bell,c,'cape-2','arrow'));
    assert.equal(bell.towers[1].boost,.38);
    const at = c.plots.find(p=>p.id==='cape-2')!;
    bell.foes = [{...foe(1), x:at.x, z:at.z}];
    fireTowers(bell,c,0,[]);
    assert.equal(bell.towers[1].cooldown,.65/1.38);
});
