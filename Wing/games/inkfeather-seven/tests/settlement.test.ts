import { finish, session } from '../src/session.ts';
import type { Wing } from '../src/data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';
import { newProfile, report, restore, settle, snapshot } from '../src/state.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('同一步角色与墨渊均倒下时先提交胜局', () => {
  const r = start();
  const final = c.boss.second*c.rules.ticksPerSecond;
  r.tick = final;
  r.bossSpawnTicks[c.boss.id] = final;
  r.hp = 1;
  r.enemies = [{ ...ant(4, r.x + 1, r.z), kind: c.boss.id, hp: 1, maxHp: c.abyss.hp,
      windup: 1, bossMove: 'inkstone', targetX: r.x, targetZ: r.z }];
  step(r, c, still);
  assert.equal(r.hp, 0);
  assert.equal(r.outcome, 'won');
  assert.deepEqual(step(r, c, still), []);
  assert.equal(r.tick, final+1);
});

test('快照经 JSON 往返，后续 1200 次推进的逐步事件与最终战局状态一致', () => {
  const original = start(4), p = newProfile(c);
  while (original.tick < 998)
    step(original, c, steer(original, c));
  const saved = snapshot(original, p);
  const restored = restore(JSON.parse(JSON.stringify(saved)));
  assert.ok(restored.run);
  for (let i = 0; i < 1200; i++) {
    const a = step(original, c, steer(original, c));
    const b = step(restored.run, c, steer(restored.run, c));
    assert.deepEqual(a, b);
  }
  assert.deepEqual(original, restored.run);
  assert.equal(saved.run!.tick, 998);
  assert.equal(restore({}).run, null);
});

test('36 蚁、1 精英、1 首领的败局恰得 13 晶；重开战报不二次入账', () => {
  const r = start(), p = newProfile(c);
  assert.equal(settle(r, p, c), 0);
  assert.equal(Object.keys(p.receipts).length, 0);
  Object.assign(r, { defeated: 38, bossKills: 1, eliteKills: 1, outcome: 'lost' });
  assert.equal(settle(r, p, c), 13);
  const loaded = restore(snapshot(r, p));
  assert.equal(settle(loaded.run!, loaded.profile, c), 13);
  assert.equal(loaded.profile.wallet, 13);
  assert.equal(report(loaded.run, loaded.profile).lifetimeCrystalsEarned, 13);
  const win = { ...r, id: 'next-lake', outcome: 'won' as const };
  assert.equal(settle(win, p, c), 31);
  assert.equal(p.wallet, 44);
});

test('坏手牌只丢弃该战局，已入账的墨晶、凭据与画卷仍可读回', () => {
  const p=newProfile(c), previous=start(3);
  Object.assign(previous,{outcome:'lost',defeated:54});
  settle(previous,p,c);
  const next=start(4);
  next.offers=['brush','bone'];
  assert.deepEqual(restore(snapshot(next,p),c).run?.offers,next.offers);
  for(const unknown of ['missing-art','constructor','__proto__']) {
    next.offers=['brush',unknown];
    const restored=restore(snapshot(next,p),c);
    assert.equal(restored.run,null);
    assert.deepEqual(restored.profile,p);
  }
});

test('结算写入失败保留原档案；重试成功后才发布胜负，且只入账一次', () => {
  const original={...session};
  const r=start(2), profile=newProfile(c);
  const previous=start(1);previous.outcome='lost';previous.defeated=54;
  settle(previous,profile,c);
  const before=structuredClone(profile);
  r.outcome='won'; r.bossKills=3; r.defeated=39;
  Object.assign(session,{content:c,run:r,profile});
  let allowed=false, attempts=0, announcements=0, reports=0;
  let written:ReturnType<typeof snapshot>;
  const w={
    text(id:string){return id;},
    progress:{save(_key:string,data:ReturnType<typeof snapshot>) {
      attempts++; if(!allowed)return false;
      written=data;return true;
    }},
    emitEvent(){announcements++;},
    commercial:{track(){reports++;}}
  } as unknown as Wing;
  try {
    assert.equal(finish(w),false);
    assert.deepEqual(session.profile,before);
    assert.deepEqual([announcements,reports],[0,0]);
    allowed=true;
    assert.equal(finish(w),true);
    assert.equal(finish(w),true);
    assert.deepEqual([attempts,announcements,reports],[2,1,1]);
    const actual=restore(written!,c);
    assert.deepEqual(actual.run,r);
    assert.deepEqual(actual.profile,session.profile);
    assert.equal(actual.profile.lastPainting?.id,r.id);
    assert.equal(actual.profile.wallet,before.wallet+actual.profile.receipts[r.id].reward);
  } finally { Object.assign(session,original); }
});
