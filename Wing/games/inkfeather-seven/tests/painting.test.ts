import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceArts } from '../src/arts.ts';
import { moveHero } from '../src/movement.ts';
import { newProfile, newRun, report, restore, settle, snapshot } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('站立不落跑线；转弯沿实走里程每 0.75 米取样，羽闪两端保持实际位置', () => {
  const r = start(), startPoint = { x: r.x, z: r.z };
  assert.equal(c.rules.routeSpacing, .75);
  for (let i = 0; i < 60; i++) {
    r.tick++;
    moveHero(r,c,still,[]);
  }
  assert.deepEqual(r.route,[startPoint]);
  const reference = [startPoint];
  let total = 0, sample = .75;
  for (let i = 0; i < 95; i++) {
    const x = r.x, z = r.z;
    r.tick++;
    moveHero(r,c,{ x: i < 49 ? 1 : 0, z: i < 49 ? 0 : 1, dash: i === 48 },[]);
    const length = Math.hypot(r.x-x,r.z-z);
    while (sample <= total+length) {
      const t = (sample-total)/length;
      reference.push({x:x+(r.x-x)*t,z:z+(r.z-z)*t});
      sample += .75;
    }
    total += length;
    if (i === 48) assert.deepEqual(r.dashes[0].from, {x,z});
    if (r.tick === r.dashUntil-1) assert.deepEqual(r.dashes[0].to, {x:r.x,z:r.z});
  }
  assert.deepEqual(r.route, reference);
  assert.ok(reference.length > 8);
  assert.equal(r.dashes.length,1);
  // The eastward dash meets the lake bank before the full 4.2 metres.
  const dash = r.dashes[0];
  const length = Math.hypot(dash.to.x-dash.from.x,dash.to.z-dash.from.z);
  assert.ok(length > 0 && length < c.mobility.dashMeters);
  assert.ok(r.z > r.dashes[0].to.z);
});

test('终击把笔墨、翼闪、首领倒点和最后落点签入同一幅画，续局与重复落款均不改账', () => {
  const p = newProfile(c), r = start();
  r.tick = 25200;
  r.bossSpawnTicks = { reed:10800, eave:18000, abyss:25200 };
  moveHero(r,c,{x:1,z:0,dash:true},[]);
  const boss = { ...ant(2,r.x+1,r.z), kind:'abyss' as const, hp:1 };
  r.enemies = [{ ...ant(1,r.x+.9,r.z), hp:1 }, boss];
  advanceArts(r,c,[]);
  assert.equal(r.outcome,'won');
  assert.equal(r.marks.length,2);
  assert.equal(report(r,p).lastPaintingId,'');
  const reward = settle(r,p,c);
  const a = p.lastPainting!;
  assert.equal(report(r,p).lastPaintingId,r.id);
  assert.deepEqual(a.bossFalls,[{kind:'abyss',x:boss.x,z:boss.z}]);
  assert.deepEqual(a.finalPoint,{x:r.x,z:r.z});
  assert.deepEqual(a.marks,r.marks);
  assert.deepEqual(a.dashes,r.dashes);
  assert.deepEqual(a.route,r.route);
  assert.equal(a.reward,p.receipts[r.id].reward);
  const signed = snapshot(r,p);
  assert.equal(signed.run!.marks,undefined);
  const decoded = restore(JSON.parse(JSON.stringify(signed)));
  assert.deepEqual(decoded.run,r);
  assert.deepEqual(decoded.profile,p);
  r.marks[0].x++;
  r.weapons.brush = 4;
  assert.equal(settle(r,p,c),reward);
  assert.deepEqual(p.lastPainting,decoded.profile.lastPainting);
  assert.equal(p.wallet,reward);

  const next = newRun(c,2,'next','mobile',{...p,selectedMapId:'temple'});
  const recovered = restore(snapshot(next,p));
  assert.equal(recovered.run!.id,'next');
  assert.equal(report(recovered.run,recovered.profile).lastPaintingId,r.id);
  assert.deepEqual(recovered.profile.lastPainting,a);
  assert.deepEqual(recovered.run!.marks,[]);
  next.tick = 100;
  next.hp = 0;
  next.lastCause = 'hound';
  step(next,c,still);
  assert.equal(next.outcome,'lost');
  settle(next,p,c);
  assert.equal(p.lastPainting!.id,'next');
  assert.equal(p.lastPainting!.mapId,'temple');
  assert.equal(p.lastPainting!.lastCause,'hound');
  assert.equal(p.lastPainting!.marks.length,0);
  assert.deepEqual(p.lastPainting!.finalPoint,{x:next.x,z:next.z});
  assert.equal(settle(r,p,c),reward);
  assert.equal(p.lastPainting!.id,'next');
});

test('损坏的行军记录不会带走已归档的画与墨晶，损坏的画也不妨碍有效的战斗续局', () => {
  const p = newProfile(c), r = start();
  r.outcome = 'lost';
  r.defeated = 36;
  settle(r,p,c);
  const active = start(2), data = snapshot(active,p);
  data.run!.route = [];
  const recovered = restore(data);
  assert.equal(recovered.run,null);
  assert.deepEqual(recovered.profile.lastPainting,p.lastPainting);
  assert.equal(recovered.profile.wallet,2);
  const damaged = snapshot(active,p);
  damaged.profile.lastPainting!.marks = [[0,0,0,-1]];
  const loaded = restore(damaged);
  assert.equal(loaded.profile.lastPainting,null);
  assert.deepEqual(loaded.profile.receipts,p.receipts);
  assert.deepEqual(loaded.run,active);
  const missingContent = snapshot(active,p);
  missingContent.profile.lastPainting!.characterId = 'missing';
  missingContent.run!.weapons.brush = 700;
  const checked = restore(missingContent,c);
  assert.equal(checked.run,null);
  assert.equal(checked.profile.lastPainting,null);
  assert.deepEqual(checked.profile.receipts,p.receipts);
  assert.equal(checked.profile.wallet,2);
});
