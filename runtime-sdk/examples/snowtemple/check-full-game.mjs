// SPDX-License-Identifier: Apache-2.0
// Run against a prepared project and the pinned game owner's test-only player.
import assert from 'node:assert/strict';
import {loadCheckedBot,loadCheckedGame} from './check-full-modules.mjs';
import {createIntentDriver, tapFullButton} from './full-test-driver.mjs';

const [project, source, bundler] = process.argv.slice(2);
if (!project || !source) throw Error('Usage: node check-full-game.mjs <prepared-project> <pinned-SnowTemple> <esbuild-module-dir>');
const {createFullGame} = await loadCheckedGame(project,bundler);
const {createBot} = await loadCheckedBot(source,project);
const saved = new Map();
const storage = {
  getItem:key=>saved.get(key) ?? null,
  setItem:(key,data)=>saved.set(key,data),
  removeItem:key=>saved.delete(key)
};
const launch = (seed=1) => createFullGame({storage,seed});
let app = launch();
function tap(id) { tapFullButton(app,id); }

assert.equal(app.screen,'title');
tap('help');
assert.ok(app.model().lines.length);
tap('back');
tap('settings'); tap('sound'); tap('back');
assert.equal(launch().model().settings.sound,false);
tap('chapter');
const tick = () => app.advance();
assert.equal(app.model().mood,'title');
assert.equal(app.model().stick,null);
assert.deepEqual(app.model().buttons.map(b=>b.id),['menu']);
for (let i=0;i<210;i++) tick();
const opening=app.drainUi();
assert.equal(opening.filter(e=>e.type==='gong').length,1);
assert.ok(opening.some(e=>e.type==='voice' && e.id==='lin-opening'));
assert.equal(app.model().mood,'road');
tap('bag'); assert.equal(app.model().audioPaused,true); tap('back');
const before = app.game.hero.z;
const pad = app.model().stick;
app.input({id:13,type:'down',x:pad.x,y:pad.y});
app.input({id:13,type:'move',x:pad.x,y:pad.y-pad.radius});
for (let i=0;i<8;i++) tick();
assert.ok(app.game.hero.z < before,'thumbstick moves the actual hero');
app.pause();
const paused = app.game.time;
for (let i=0;i<8;i++) tick();
assert.equal(app.game.time,paused);
app.resume();
const point = app.game.hero.z;
tick();
assert.equal(app.game.hero.z,point,'background releases stick');
const cold = launch();
tapFullButton(cold,'continue');
assert.equal(cold.game.time,paused);
assert.equal(cold.game.hero.z,point);
app = cold;
const eventTypes = new Set(), visited = new Set(), voices = new Set();
function finish(mode,tier) {
  const player=createIntentDriver(app,createBot());
  let steps=0, maxWave=0, sawBoss1=false, sawBoss2=false;
  for (;steps<150000 && app.screen==='play';steps++) {
    player.input();
    const events=app.advance();
    for (const event of events) eventTypes.add(event.type);
    for (const note of app.drainUi()) if (note.type==='voice') voices.add(note.id);
    visited.add(app.game.stage);
    maxWave=Math.max(maxWave,app.game.wave);
    if (app.game.stage==='boss') {
      sawBoss1 ||= app.game.boss.phase===1 && app.game.boss.hp>app.game.boss.maxHp/2;
      sawBoss2 ||= app.game.boss.phase===2 && app.game.boss.hp>0;
    }
  }
  assert.equal(app.screen,'result',mode+' ends');
  assert.equal(app.game.tier,tier);
  if (mode==='yard') {
    assert.ok(maxWave>=8,'the genuine stand reached at least wave eight');
    assert.ok(app.game.over && app.game.hero.hp===0);
    assert.equal(app.progress.wave,maxWave);
  } else {
    assert.ok(sawBoss1 && sawBoss2);
    assert.equal(app.game.boss.hp,0);
    assert.ok(app.progress.open>=tier+1);
    assert.match(app.progress.marks[tier],/^[甲乙丙丁]$/);
  }
  console.log(JSON.stringify({mode,tier,steps,maxWave,sawBoss1,sawBoss2,mark:app.progress.marks[tier]}));
}
finish('chapter',1);
assert.deepEqual([...visited].sort(),['boss','done','gate','road','yard']);
for (const type of ['stage','party','choice','boon','guardUp','death','cine']) assert.ok(eventTypes.has(type),'observed '+type+' in '+[...eventTypes]);
assert.ok(['lin-yard','lin-wave','lin-gate','lu-meet','lu-demand','lu-rage','lu-end'].every(id=>voices.has(id)));
const earned=JSON.stringify(app.progress);
tap('temple');
assert.equal(app.game.stage,'gate');
const rematch=createIntentDriver(app,createBot());
let rematchSecondPhase=false, rematchMeeting=false;
for (let i=0;i<30000 && app.screen==='play';i++) {
  rematch.input(); app.advance();
  rematchMeeting ||= app.drainUi().some(e=>e.type==='voice' && ['lu-meet','lu-demand'].includes(e.id));
  rematchSecondPhase ||= app.game.boss.phase===2;
}
assert.ok(rematchSecondPhase && app.screen==='result' && app.game.boss.hp===0);
assert.equal(rematchMeeting,false,'doorway replay skips the original meeting');
assert.equal(JSON.stringify(app.progress),earned,'a doorway rematch does not earn progress');
assert.ok(!app.model().buttons.some(b=>b.id==='climb'));
tap('title');
tap('tierUp'); tap('chapter');
finish('chapter',2);
app = launch(4);
assert.equal(app.progress.open,3);
tap('yard');
finish('yard',1);
const best=app.progress.wave;
assert.equal(launch().progress.wave,best);
// A player who does not fight back falls and wakes at the original brazier.
const newcomer=createFullGame({seed:1});
tapFullButton(newcomer,'chapter');
while (newcomer.game.cine>0) newcomer.advance();
const move=newcomer.model().stick;
newcomer.input({id:1,type:'down',x:move.x,y:move.y});
newcomer.input({id:1,type:'move',x:move.x,y:move.y-move.radius});
let fell=false,revived=false;
for (let i=0;i<24000 && !revived;i++) {
  for (const e of newcomer.advance()) {
    if (e.type==='fall') { fell=true; newcomer.input({id:1,type:'up',x:move.x,y:move.y}); }
    if (e.type==='revive') revived=true;
  }
}
assert.ok(fell && revived && newcomer.game.hero.hp===120 && newcomer.game.stage==='road');
console.log('Native controls, Home, checkpoint, two chapter clears and survival verified.');
