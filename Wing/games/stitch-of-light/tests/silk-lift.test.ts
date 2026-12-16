import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { content, gridQuery } from '../src/data.ts';
import { emptyState, currentLevel, restore, snapshot, startRun, report } from '../src/state.ts';
import { step, hurt, type FrameEvent } from '../src/rules.ts';
import { canLift, eave, maxLiftTicks } from '../src/silk-lift.ts';
import { previewPacing, steer } from '../src/autoplay.ts';

// Same inputs as two thumbs. Do not remove the patrol or skip the first step.
function approach(hero:string, column:number) {
  const s=fresh(hero);
  while (s.farthestColumn<column && s.ticks<200) step(s,{move:1,jump:s.ticks===35});
  assert.equal(report(s).farthestColumn,column);
  return s;
}

test('三侠从台口跑过守卒，第 17 至 22 列均能单按闪借影上檐，地面实接住双脚', () => {
  for (const hero of content.heroes) for (let col=17;col<=22;col++) {
    const s=approach(hero.id,col), level=currentLevel(s), p=s.player;
    assert.ok(canLift(s,level));
    const events:FrameEvent[]=[];
    for(let i=0;i<50;i++) {
      const x=p.x,y=p.y;
      const next=step(s,{move:1,dodge:i===0});
      events.push(...next);
      assert.ok(Math.abs(p.x-x)<=11 && Math.abs(p.y-y)<=13);
      if(next.some(e=>e.type==='secret')) {
        const r=level.secret.entry;
        assert.ok(p.x>=r.x && p.x<=r.x+r.width && p.y>=r.y && p.y<=r.y+r.height);
        assert.ok(!s.pickedIds.includes(level.secret.wickId));
      }
      if(next.some(e=>e.type==='wick')) {
        const wick=level.wicks.find(w=>w.id===level.secret.wickId)!;
        assert.ok(Math.hypot(wick.x-p.x,wick.y-p.y+content.rules.motion.height/2)<=content.wick.radius);
      }
      if(next.some(e=>e.type==='land')) break;
    }
    assert.deepEqual(events.map(e=>e.type),['dodge','taut','secret','unhook','wick','land']);
    assert.equal(s.secretRouteId,level.secret.id);
    assert.equal(p.y,320);
    assert.equal(gridQuery(level)(Math.floor(p.x/level.tileSize),10),'=');
    assert.ok(p.grounded && p.jumpsRemaining===2 && p.dodgeCooldown>0);
  }
});

test('暗台松手能留在灯芯左边，整段提线可存取，旧存档仍能按原路跳', () => {
  const s=approach('needle',19), p=s.player, saved=snapshot(s);
  const before=p.energy;
  for(let i=0;i<12;i++) step(s,{move:i===0?1:0,dodge:i===0});
  assert.ok(p.liftTick && !p.grounded && p.vy<0 && p.airDodgeUsed);
  assert.equal(p.jumpsRemaining,1);
  const checkpoint=snapshot(s), resumed=emptyState();
  assert.ok(restore(checkpoint,resumed));
  for(let i=0;i<42;i++)
    assert.deepEqual(step(resumed,{move:0}),step(s,{move:0}));
  assert.deepEqual(snapshot(resumed),snapshot(s));
  assert.equal(p.y,320);
  assert.ok(p.x>=704 && p.x<730);
  assert.equal(s.secretRouteId,'drying-eaves');
  assert.equal(p.energy,before);
  assert.ok(!s.pickedIds.includes('drying-23'));
  checkpoint.run.player.liftTick=maxLiftTicks;
  assert.equal(restore(checkpoint,resumed),false);
  assert.ok(!('liftTick' in saved.run.player) && restore(saved,resumed));
  assert.equal(step(resumed,{move:1,jump:true})[0].kind,'ground');
  step(resumed,{move:1});
  assert.equal(step(resumed,{move:1,jump:true})[0].kind,'air');
});

test('提线不补闪避无敌，挨打、撞实墙、主动二跳都会脱线', () => {
  const s=approach('needle',20), life=s.player.hp;
  for(let i=0;i<8;i++) step(s,{move:1,dodge:true});
  hurt(s,4,1);
  assert.equal(s.player.hp,life);
  for(let i=0;i<4;i++) step(s,{move:1,dodge:true});
  hurt(s,4,1);
  assert.equal(s.player.hp,life-4);
  assert.ok(!s.player.liftTick);
  const wall=approach('needle',19), tile=gridQuery(currentLevel(wall));
  for(let i=0;i<12;i++) step(wall,{move:1,dodge:true},(x,y)=>x===21?'#':tile(x,y));
  assert.ok(!wall.player.liftTick && wall.player.x<=660 && !wall.secretRouteId);
  const hop=approach('needle',19);
  for(let i=0;i<9;i++) step(hop,{move:1,dodge:true});
  assert.ok(step(hop,{move:1,jump:true}).some(e=>e.type==='jump' && e.kind==='air'));
  assert.ok(!hop.player.liftTick && !hop.player.jumpsRemaining);
});

test('低帘、远帘、回身和长按路过仍按原规则，五处高帘才有落脚点', () => {
  const high=['drying','drum','gallery','hall','eaves'];
  for(const level of content.levels) {
    const knot=eave(level);
    assert.equal(!!knot,high.includes(level.id));
    const s=startRun('needle',emptyState(),level.id);
    Object.assign(s.player,{x:level.secret.entry.x-90,y:448});
    const ev=step(s,{move:1,dodge:true});
    assert.equal(ev[0].kind==='thread',!!knot);
    if(!knot) continue;
    for(let i=0;i<40;i++) step(s,{move:1});
    assert.equal(s.secretRouteId,level.secret.id);
    assert.equal(s.player.y,knot.deck);
  }
  const back=approach('needle',19);
  step(back,{move:-1,dodge:true});
  assert.ok(!back.player.liftTick && back.player.vx===-510);
  const early=approach('needle',15);
  for(let i=0;i<60;i++) step(early,{move:1,dodge:true});
  assert.ok(!early.secretRouteId && !early.player.dodgeCooldown && !early.player.liftTick);
});

test('三侠自玩只送普通按键，提线与收势常速可见，落暗台后可拾三芯并通关', () => {
  for (const h of content.heroes) {
    const s=fresh(h.id), pace=previewPacing(new Set(),true);
    let caught=false, landed=false;
    while(s.outcome==='playing' && s.elapsed<32) {
      const input=steer(s,1,true,'thread');
      const events=step(s,input), speed=pace(s,events);
      if(events.some(e=>e.type==='taut')) caught=true;
      if(caught && !landed) {
        assert.equal(speed,1);
        if(events.some(e=>e.type==='land')) {
          assert.equal(s.player.y,320);
          landed=true;
        }
      }
    }
    assert.ok(landed);
    assert.equal(s.pickedIds.length,3);
    assert.equal(s.outcome,'won');
  }
});
