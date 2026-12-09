import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { compileContent } from '../src/content.ts';
import { loadContent, type Wing } from '../src/data.ts';
import { advanceArts } from '../src/arts.ts';
import { advanceGrowth, choose, xpNeeded } from '../src/growth.ts';
import { newProfile, newRun, restore, snapshot } from '../src/state.ts';
import { learnedControls, runMetrics } from '../src/runMoments.ts';
import { completeTutorial, session } from '../src/session.ts';
import { ant, content, tables } from './fixture.ts';

test('Wing 提供已加载的原表和编辑值，玩家角色按编辑值创建', () => {
  const ids = new Set<string>();
  const wing = { table(id:string) {
    ids.add(id);
    const rows = tables[id].rows;
    return id === 'characters' ? rows.map(row=>({...row,hp:row.hp+1})) : rows;
  }} as unknown as Wing;
  const actual = loadContent(wing);
  assert.equal(newRun(actual,1,'edited').hp,content.hero.hp+1);
  assert.deepEqual(actual.waves,content.waves);
  const counts = JSON.parse(readFileSync(new URL('../plan.json',import.meta.url),'utf8')).scale.counts;
  for (const [id,sheet] of Object.entries(tables) as [string,{rows:unknown[]}][]) {
    assert.equal(counts[id],sheet.rows.length,id);
    if (id!=='strings' && id!=='credits') assert.ok(ids.has(id),id);
  }
  assert.deepEqual(Object.keys(counts).sort(),Object.keys(tables).sort());
});

test('双语发行信息齐备，中文配雪岭、英文配竹湖；完整商店包逐段核对正文', () => {
  const release = JSON.parse(readFileSync(new URL('../release.json', import.meta.url), 'utf8'));
  const store = new URL('../store/', import.meta.url);
  for (const lang of ['zh', 'en']) {
    for (const field of ['name', 'summary', 'description']) assert.match(release[field][lang], /\S/, field + '.' + lang);
    // Wing's isolated rules package includes the manifest. The full project also ships the store kit.
    if (existsSync(store)) {
      const page = readFileSync(new URL(lang + '.md', store), 'utf8').replaceAll('\r\n', '\n');
      const body = page.split('\n![')[0].trimEnd();
      assert.equal(body, ['# ' + release.name[lang], release.summary[lang], release.description[lang]].join('\n\n'));
    }
  }
  assert.deepEqual(release.screenshots.zh, ['store/screens/snow-temple.png']);
  assert.deepEqual(release.screenshots.en, ['store/screens/bamboo-lake.png']);
});

test('新增同类剑招和强化行可抽取、装备、造成表中规定的实际伤害并续局', () => {
  const rows = structuredClone(tables);
  const art = {...content.blade,id:'test-sweep',damage:7};
  const boost = {...content.passives.bone,id:'test-damage',amount:1};
  rows.weapons.rows.push(art);
  rows.passives.rows.push(boost);
  const c = compileContent(id => rows[id].rows);
  function learn(id:string) {
    for (let seed=1; seed<=512; seed++) {
      const r=newRun(c,seed,'new-row');
      r.xp=xpNeeded(r,c);
      advanceGrowth(r,c,[]);
      if (r.offers.includes(id)) {
        assert.ok(choose(r,c,id));
        return r;
      }
    }
    assert.fail('Missing offer '+id);
  }
  const r=learn(art.id);
  r.passives=learn(boost.id).passives;
  r.artReady[c.blade.id]=r.tick+Math.ceil(c.blade.cooldown*c.rules.ticksPerSecond);
  const foe=ant(1,r.x+1,r.z);
  r.enemies=[foe];
  advanceArts(r,c,[]);
  assert.equal(r.weaponDamage,art.damage*(1+boost.amount));
  assert.equal(foe.hp,content.ant.hp-r.weaponDamage);
  assert.equal(r.artReady[art.id],Math.ceil(art.cooldown*c.rules.ticksPerSecond));
  assert.deepEqual(restore(snapshot(r,newProfile(c)),c).run,r);
});

test('改动引羽距离和角色体力后，双语卡面与解锁预览读取同一行数值', () => {
  const rows = structuredClone(tables);
  rows.passives.rows.find(row => row.id === 'draw').amount = 1.25;
  rows.characters.rows.find(row => row.id === 'jiling').hp = 101;
  const changed = compileContent(id => rows[id].rows);
  const draw = changed.unlocks.find(row => row.target === 'draw')!;
  const jiling = changed.unlocks.find(row => row.target === 'jiling')!;
  for (const field of ['descriptionZh', 'descriptionEn'] as const) {
    assert.match(changed.passives.draw[field], /1\.25/);
    assert.match(draw[field], /1\.25/);
    assert.match(jiling[field], /101/);
  }
  assert.equal(changed.characters.jiling.hp, 101);
  assert.match(rows.passives.rows.find(row => row.id === 'draw').descriptionEn, /\{amount\}/);
});

test('引导须实做移动、命中、羽闪和滑翔，续局与再次满足条件只记一次', () => {
  const c=content;
  const r=newRun(c,1,'lesson');
  const lesson=c.rules.tutorial;
  r.travelMeters=lesson.moveMeters;
  r.weaponDamage=c.blade.damage;
  r.dashCount=1;
  r.tick=Math.ceil((lesson.minimumSeconds+1)*c.rules.ticksPerSecond);
  assert.equal(learnedControls(r,c),false);
  r.glideMeters=lesson.glideMeters+1;
  assert.ok(learnedControls(r,c));
  const events:{name:string; props:Record<string,unknown>}[]=[];
  const original={...session};
  const mock={progress:{save:()=>true},commercial:{track:(name:string,props:Record<string,unknown>)=>events.push({name,props})}} as unknown as Wing;
  try {
    Object.assign(session,{content:c,profile:newProfile(c),run:r});
    completeTutorial(mock,r);
    Object.assign(session,restore(snapshot(r,session.profile),c));
    completeTutorial(mock,session.run!);
    assert.equal(events.length,1);
    assert.equal(events[0].name,'tutorial_complete');
    const metrics=runMetrics(c,r);
    assert.equal(metrics.level,c.maps.findIndex(m=>m.id===r.mapId)+1);
    assert.equal(metrics.seconds,r.tick/c.rules.ticksPerSecond);
    for (const [key,value] of Object.entries(metrics)) assert.equal(events[0].props[key],value);
  } finally { Object.assign(session,original); }
});
