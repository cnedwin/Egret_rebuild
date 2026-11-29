// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {loadCheckedBot,loadCheckedGame} from './check-full-modules.mjs';
import {createIntentDriver,tapFullButton} from './full-test-driver.mjs';

const [project,source,bundler]=process.argv.slice(2);
if (!project || !source) throw Error('Usage: node check-full-checkpoint.mjs <prepared-project> <pinned-SnowTemple> <esbuild-module-dir>');
const {createFullGame,runKey,packRun,unpackRun,createRun,createFullControls,aimPad,movePad,combatButtons,fullHud,step}=await loadCheckedGame(project,bundler);
const {createBot}=await loadCheckedBot(source,project);
const storageOf=entries=>({getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)});

// Cold restore must preserve actual references, original RNG and future rules.
let restored=false;
const a=createRun(4,{mode:'yard',tier:1}), bot=createBot();
for(let frame=0;frame<12000 && !restored;frame++) {
  step(a.game,bot(a.game),1/60);
  if (a.game.wave<3 || !a.game.shots.some(shot=>shot.owner) || !a.game.hero.target) continue;
  const b=unpackRun(JSON.parse(JSON.stringify(packRun(a))));
  assert.equal(b.game.boss,b.game.foes.find(foe=>foe.kind==='lu'));
  assert.equal(b.game.hero.target,b.game.foes.find(foe=>foe.id===a.game.hero.target.id));
  for (const shot of b.game.shots.filter(s=>s.owner)) assert.equal(shot.owner,b.game.foes.find(foe=>foe.id===shot.owner.id));
  for(let i=0;i<4000;i++) {
    const input=bot(a.game);
    step(a.game,input,1/60); step(b.game,input,1/60);
    if (i%41===0) assert.deepEqual(packRun(b),packRun(a));
  }
  restored=true;
}
assert.ok(restored,'captured a third-wave fight with a projectile owner and target');

// Capture one real campaign checkpoint in battle, reload through the Continue
// button, and compare every subsequent decision using independently sampled input.
const data1=new Map(),data2=new Map(),s1=storageOf(data1),s2=storageOf(data2);
let first=createFullGame({storage:s1,seed:1}),second=createFullGame({storage:s2,seed:1});
for (const app of [first,second]) tapFullButton(app,'chapter');
const brain1=createBot(),brain2=createBot();
let driver1=createIntentDriver(first,brain1),driver2=createIntentDriver(second,brain2);
for (let i=0;i<950;i++) {driver1.input(); driver2.input(); first.advance(); second.advance();}
first.pause(); second.pause(); first.resume();
const saved=JSON.parse(data2.get(runKey));
assert.ok(saved.data.payload.length<1024*1024);
second=createFullGame({storage:s2,seed:22});
tapFullButton(second,'continue');
driver2=createIntentDriver(second,brain2); driver1=createIntentDriver(first,brain1);
for(let i=0;i<1800;i++) {
  driver1.input(); driver2.input();
  assert.deepEqual(second.advance(),first.advance());
  if (i%35===0) assert.deepEqual({...first.game,rand:null},{...second.game,rand:null});
}
const declined=storageOf(new Map());
for (const raw of ['{',JSON.stringify({...saved,version:99}),JSON.stringify({...saved,data:{...saved.data,check:saved.data.check^1}})]) {
  declined.setItem(runKey,raw);
  const app=createFullGame({storage:declined,seed:7});
  assert.ok(app.model().buttons.every(b=>b.id!=='continue'));
  tapFullButton(app,'chapter');
  assert.equal(app.game.stage,'road');
}
const refused={getItem(){throw Error('unavailable');},setItem(){throw Error('unavailable');},removeItem(){throw Error('unavailable');}};
for (const storage of [undefined,refused]) {
  const app=createFullGame({storage}); tapFullButton(app,'yard');
  assert.ok(app.game && app.screen==='play');
}

// The result sheet grades THIS finish even if a stronger run set the personal best.
const result=fullHud({screen:'result',panel:'',game:{mode:'chapter',tier:1,stage:'done'},
  progress:{open:2,tier:1,wave:0,marks:{1:'甲'}},summary:{time:1200,falls:5,kills:20,hurts:12,parries:0,ripostes:0},
  settings:{sound:true,volume:1}});
assert.ok(result.lines[0].includes('评第 丁'));

// The native fight shows red danger markings. Verify the original lesson strings
// at the HUD boundary, including a reminder retained after its counter window.
const teaching=createRun(4,{mode:'chapter',tier:1}).game;
const lessonLines=(hint,speech)=>fullHud({screen:'play',game:teaching,progress:{open:1,tier:1},settings:{},hint,speech}).lines;
const danger='斜纹不可挡，闪避离开预警范围。', counterLesson='金环亮起，出枪接回马枪。';
assert.deepEqual(lessonLines(danger),['红色预警不可挡，闪避离开范围。']);
teaching.hero.counter=0.5;
assert.deepEqual(lessonLines(counterLesson),['现在出枪可接回马枪。']);
teaching.hero.state='dodge';
assert.deepEqual(lessonLines(counterLesson),[]);
teaching.hero.state='guard';
teaching.cine=1;
assert.deepEqual(lessonLines(counterLesson),[]);
teaching.cine=0;
teaching.hero.counter=0;
assert.deepEqual(lessonLines(counterLesson),[]);
assert.deepEqual(lessonLines(danger,'对白'),['对白']);
assert.deepEqual(lessonLines('其它提示'),['其它提示']);

// Simultaneous movement, aim, guard and attack; cancel and pause never leave
// a charge, direction or defensive button held on a later game frame.
const controls=createFullControls();
const layout={buttons:combatButtons,stick:movePad,aimStick:aimPad};
const pointer=(id,type,x,y)=>controls.pointer({id,type,x,y},layout,()=>{});
pointer(1,'down',movePad.x,movePad.y);pointer(1,'move',movePad.x+movePad.radius,movePad.y);
pointer(2,'down',aimPad.x,aimPad.y);pointer(2,'move',aimPad.x,aimPad.y-aimPad.radius);
for (const [id,key] of [[3,'attack'],[4,'guard']]) { const b=combatButtons.find(b=>b.id===key); pointer(id,'down',b.x+3,b.y+3); }
const firstInput=controls.sample(), held=controls.sample();
assert.deepEqual([firstInput.mx,firstInput.mz,firstInput.ax,firstInput.az,firstInput.attack,firstInput.guard,firstInput.charge],[1,0,0,-1,true,true,true]);
assert.ok(!held.attack && held.charge && held.guard);
pointer(3,'cancel',0,0);pointer(4,'up',0,0);controls.clear();
const quiet=controls.sample();
assert.deepEqual([quiet.mx,quiet.az,quiet.attack,quiet.charge,quiet.guard],[0,0,false,false,false]);
console.log('Checkpoint graph, 4000-step original-rule continuity, 1800 native input frames, corrupt/too-new saves and multitouch release verified.');
