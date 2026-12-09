import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceFinale, finaleFrame, shouldShowFinale } from '../src/finaleRules.ts';
import { entranceFrame, presentationShot, shotFor } from '../src/bossEntrance.ts';
import { previewActions } from '../src/autoplay.ts';
import { step } from '../src/rules.ts';
import { content, start, still } from './fixture.ts';

test('试玩缩短三场题名，同进度的运镜和墨压保持一致', () => {
  for (const boss of content.bosses) {
    const full = shotFor(boss), preview = presentationShot(boss, true);
    assert.equal(preview.seconds, full.seconds / 3);
    for (const fraction of [0, .5, 1])
      assert.deepEqual(entranceFrame(preview, preview.seconds * fraction, false),
        entranceFrame(full, full.seconds * fraction, false));
  }
});

test('试玩快进将普通命中间隔九十毫秒，其他招式每帧至多两次，首领信号全数保留', () => {
  const actions = [0,1,2,3,4,5].map(id => ({ id, kind: 'hit', bossKind: id === 1 ? 'abyss' : undefined }));
  const next = new Map<string, number>();
  assert.deepEqual(previewActions(actions, 0, next).map(e => e.id), [1,5]);
  assert.deepEqual(previewActions(actions, .08, next).map(e => e.id), [1]);
  assert.deepEqual(previewActions(actions, .09, next).map(e => e.id), [1,5]);
  assert.deepEqual(previewActions(actions.map(e => ({...e,kind:'slash'})), .09, next).map(e => e.id), [1,4,5]);
  assert.equal(actions.length, 6);
});

test('登场与中途首领击杀都不升墨，最终首领的实战击杀才开启演出', () => {
  const final = content.boss.id;
  for (const boss of content.bosses) {
    const run = start();
    run.tick = Math.round(boss.second * content.rules.ticksPerSecond) - 1;
    const arrival = step(run, content, still);
    const foe = run.enemies.find(enemy => enemy.kind === boss.id)!;
    assert.ok(arrival.some(event => event.kind === 'boss' && event.bossKind === foe.kind));
    assert.equal(shouldShowFinale(run, final), false);
    foe.x = run.x + 1;
    foe.z = run.z;
    foe.hp = 1;
    run.artReady[content.blade.id] = 0;
    const strike = step(run, content, still);
    assert.ok(strike.some(event => event.kind === 'bossKill' && event.bossKind === boss.id));
    assert.equal(shouldShowFinale(run, final), boss.id === final);
  }
});

test('阵亡结算与没有最终击杀落点的记录都不触发天空演出', () => {
  const run = start();
  run.hp = 0;
  step(run, content, still);
  assert.equal(run.outcome, 'lost');
  assert.equal(shouldShowFinale(run, content.boss.id), false);
  run.outcome = 'won';
  assert.equal(shouldShowFinale(run, content.boss.id), false);
});

test('三首领分别侧推、侧拉、正面逼近，安静模式保留压墨并在题字收束时复原', () => {
  const shots = content.bosses.map(shotFor);
  assert.deepEqual(shots.map(s => s.seconds),[1.8,2,2.35]);
  assert.deepEqual(shots.map(s => Math.sign(s.side)),[-1,1,0]);
  assert.deepEqual(shots.map(s => Math.sign(s.fov)),[-1,1,-1]);
  for (const shot of shots) {
    const held = entranceFrame(shot,shot.seconds/2,false);
    assert.ok(held.focus > .5 && held.ink >= .7);
    const quiet = entranceFrame(shot,shot.seconds/2,true);
    assert.ok(quiet.focus === 0 && quiet.fov === 0 && quiet.ink > 0 && quiet.ink < held.ink);
    for (const edge of [0,shot.seconds,shot.seconds+1]) {
      const frame = entranceFrame(shot,edge,false);
      assert.ok(frame.focus===0 && frame.fov===0 && frame.side===0 && frame.ink===0);
    }
  }
});

test('终幕在真实播放的6.5秒内依次揭墨、聚字、亮七和收卷', () => {
  const cue = content.rules.finale;
  let time=0;
  const ranges={rise:0, gather:0, glow:0, hold:0};
  const stepSeconds=.01;
  for (let i=0;i<649;i++) {
    time=advanceFinale(cue,time,stepSeconds);
    const frame=finaleFrame(cue,time,false);
    if(frame.flyInk && frame.rise<1) ranges.rise+=stepSeconds;
    if(frame.join>0 && frame.join<1) ranges.gather+=stepSeconds;
    if(frame.light>0 && frame.light<1) ranges.glow+=stepSeconds;
    if(frame.light===1 && !frame.canContinue) ranges.hold+=stepSeconds;
    assert.equal(frame.done,false);
  }
  assert.ok(ranges.rise>=1.68 && ranges.gather>=1.08 && ranges.glow>=.51 && ranges.hold>=1.75);
  assert.equal(finaleFrame(cue,advanceFinale(cue,time,.02),false).done,true);
});

test('最终一笔全亮后保留阅读时间，才允许手动收卷，纸幕合上后自动结算', () => {
  const cue = content.rules.finale;
  for (const calm of [false, true]) {
    const frame = (time: number) => finaleFrame(cue, time, calm);
    assert.equal(frame(cue.light).light, 0);
    assert.equal(frame(cue.fullLight).light, 1);
    assert.ok(cue.paper > cue.fullLight);
    assert.equal(frame(cue.paper - 0.001).canContinue, false);
    assert.equal(frame(cue.paper).canContinue, true);
    assert.equal(frame(cue.paper).paper, 0);
    assert.equal(frame((cue.paper + cue.end) / 2).done, false);
    assert.equal(frame(cue.end).paper, 1);
    assert.equal(frame(cue.end).done, true);
  }
});

test('减少动态效果固定镜头、停用飞墨，以静止墨字和最后渐亮的青色七呈现同一局胜利', () => {
  const cue = content.rules.finale;
  const opening = cue.release / 2;
  assert.ok(finaleFrame(cue, opening, false).camera > 0);
  assert.equal(finaleFrame(cue, opening, true).camera, 0);
  const mid = (cue.release + cue.gather) / 2;
  const moving = finaleFrame(cue, mid, false);
  const still = finaleFrame(cue, mid, true);
  assert.equal(moving.flyInk, true);
  assert.equal(moving.print, 0);
  assert.equal(still.flyInk, false);
  assert.ok(still.print > 0 && still.print < 1);
  assert.equal(still.light, 0);
  assert.equal(finaleFrame(cue, cue.gather, true).print, 1);
  assert.equal(finaleFrame(cue, cue.light, false).flyInk, false);
  const glow = finaleFrame(cue, (cue.light + cue.fullLight) / 2, true).light;
  assert.ok(glow > 0 && glow < 1);
});
