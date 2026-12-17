import test from 'node:test';
import { originals } from '../src/scenes/original-print.ts';
import assert from 'node:assert/strict';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { campaign, values } from './studio-data.ts';
import { createTurnHold } from '../src/turn-preview.ts';
import { boardCellCenter, createBoard } from '../src/scenes/level.ts';
import { beginHint, grantHint, initialize, perform, report, restart, snapshot, state, undo } from '../src/state.ts';
import type { Level } from '../src/rules.ts';

const level = (id:string):Level => campaign.levels.rows.find(row=>row.id===id);

// Drive the game's own cell bindings and rule transitions. The display here
// only records node lifetime and orientation, not browser picking or pixels.
function desk(id:string, piece=0, assets:Record<string,string>={}) {
  const plate = level(id);
  initialize([plate]);
  const cell = state.board[piece].cell;
  const at = boardCellCenter(cell,plate.size);
  const hits = [];
  const slots = new Map();
  const cues:boolean[] = [];
  let observe, commits = 0, released = false;
  const input = {
    events:{begin:'begin',move:'move',end:'end',tap:'tap'}, contacts:[],
    observe(fn) { observe=fn; return ()=>{observe=undefined;}; }
  };
  const children=new Map();
  function sprite(draw?,parent?) {
    const graphics = new Proxy({}, {get:()=>()=>graphics});
    draw?.(graphics);
    const node={graphics, numChildren:0, addChild(){}, addChildAt(){}, visible:true};
    if(parent){
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent).push(node);
    }
    return node;
  }
  function turn(where:number) {
    commits++;
    perform({kind:'rotate',piece:state.board.findIndex(p=>p.cell===where)});
  }
  const pad = {index:0,id:'first',standard:true,buttonCount:16,pressed:(name:string)=>name==='a' && !released};
  const game = {
    reducedMotion:true, paused:false, browser:{pointer:input}, sprite,
    keys:{released:()=>released,down:()=>!released,gamepad:():typeof pad | undefined=>pad},
    fromStage:(x,y)=>({x,y}), mix:color=>color,
    rect(x,y) {
      const node = {x,y,removed:false,handlers:{},on(kind,fn){this.handlers[kind]=fn;}};
      hits.push(node);
      return node;
    },
    remove(node){node.removed=true;},
    onTap(node,fn){node.tap=fn;}, gestures(){}
  };
  const wing = {
    language:'zh', asset:id=>assets[id], slots:{[plate.panel]:'plate'}, text:key=>key, tag(){},
    table:id=>campaign[id].rows, tune:key=>values[key],
    slot2d(id,opts){slots.set(id,opts);return sprite();}
  };
  const turns=createTurnHold(game as unknown as PlayGame,()=>true,turn,on=>cues.push(on));
  const board=createBoard(game as unknown as PlayGame,wing as unknown as WingContext,
    {cell:turn,drop(){},turns},id==='01');
  const hit=hits.find(node=>node.x===at.x && node.y===at.y);
  function send(kind:string,session:object,dx=0) {
    const payload={session,globalX:at.x+dx,globalY:at.y,buttons:1};
    let stopped=false;
    if(kind==='begin' || kind==='cancel') observe({kind,contact:payload});
    hit.handlers[kind]?.({payload,stopImmediatePropagation(){stopped=true;}});
    if(kind==='tap' && !stopped) hit.tap();
    if(kind==='end') observe({kind,contact:payload});
    return stopped;
  }
  function step(dt:number) {
    turns.update(dt);
    board.update(dt,cell,null);
  }
  return {turns,board,hit,send,step,cues,cell,game,slots,pad,children,commits:()=>commits,
    press:()=>{released=false;},release:()=>{released=true;}};
}

test('首关按住试光不替换触控区，不消耗提示，不写入存档，抬手和随后点击只转一次',()=>{
  const d=desk('01');
  assert.ok(grantHint(beginHint()!));
  const hint=state.hintAction, saved=snapshot(), before=report(), live=state.trace;
  const finger={pointerType:'touch'};
  const face=d.slots.get('mirror').layer;
  d.send('begin',finger);
  d.step(.18);
  assert.equal(d.turns.preview(),undefined);
  d.step(.14);
  const trial=d.turns.preview()!;
  assert.equal(trial.trace.won,true);
  assert.deepEqual(trial.trace.lit,[7]);
  assert.equal(face.rotation,0);
  d.step(3);
  assert.equal(d.turns.preview(),trial);
  assert.equal(state.trace,live);
  assert.equal(d.hit.removed,false);
  assert.equal(d.board.winTime(),-1);
  assert.deepEqual(d.cues,[true]);
  assert.deepEqual(report(),before);
  assert.deepEqual(snapshot(),saved);
  assert.equal(state.hintAction,hint);
  d.send('end',finger);
  assert.ok(d.send('tap',finger));
  d.step(.01);
  assert.equal(d.commits(),1);
  assert.equal(state.moves,1);
  assert.equal(report().totalStars,3);
  assert.ok(d.board.winTime()>=0);
  assert.deepEqual(state.trace,trial.trace);
  initialize([level('01')],snapshot());
  assert.ok(state.won);
  assert.equal(d.turns.key('enter',d.cell),false);
});

test('双桅的 1/2 只在预览中变成 2/2，滑出又滑回也不会提交，下次短点正常',()=>{
  const d=desk('16');
  assert.equal(report().litCrystals,1);
  const mouse={pointerType:'mouse'};
  d.send('begin',mouse);
  d.step(.35);
  assert.deepEqual(d.turns.preview()!.trace.lit.slice().sort((a,b)=>a-b),[2,14]);
  assert.equal(d.board.winTime(),-1);
  assert.ok(d.send('move',mouse,60));
  d.send('end',mouse);
  d.send('tap',mouse);
  d.step(.02);
  assert.equal(d.commits(),0);
  assert.equal(d.slots.get('prism').layer.rotation,90);
  assert.deepEqual(d.cues,[true,false]);
  assert.equal(report().litCrystals,1);
  assert.equal(state.moves,0);
  const next={pointerType:'mouse'};
  d.send('begin',next);
  d.step(.04);
  d.send('end',next);
  assert.equal(d.commits(),0);
  assert.equal(d.send('tap',next),false);
  assert.equal(d.commits(),1);
  assert.equal(state.won,true);
});

test('活动镜先拖动仍交给移位，先试光再拖出则撤回，即使只收到界外抬手',()=>{
  const d=desk('05');
  const first={}, second={}, third={};
  d.send('begin',first);
  assert.equal(d.send('move',first,18),false);
  d.step(.5);
  assert.equal(d.turns.preview(),undefined);
  d.send('end',first);
  assert.ok(d.send('tap',first));
  d.send('begin',second);
  d.step(.5);
  assert.ok(d.send('move',second,65));
  d.send('end',second,65);
  d.send('begin',third);
  d.step(.5);
  d.send('end',third,70);
  assert.equal(d.turns.preview(),undefined);
  assert.equal(d.commits(),0);
  assert.equal(state.moves,0);
});

test('失去触控、第二指、暂停和重开后，旧会话不能转镜',()=>{
  for(const reason of ['cancel','second','pause','restart']) {
    const d=desk('01'), finger={};
    d.send('begin',finger);
    d.step(.5);
    if(reason==='cancel') d.send('cancel',finger);
    if(reason==='second') {
      d.game.browser.pointer.contacts.push(finger,{});
      const other={};
      d.send('begin',other);
      d.send('end',other);
      d.send('tap',other);
    }
    if(reason==='pause') d.game.paused=true;
    if(reason==='restart') restart();
    d.send('end',finger);
    d.send('tap',finger);
    assert.equal(d.turns.preview(),undefined,reason);
    assert.equal(d.commits(),0,reason);
    assert.equal(state.moves,0,reason);
  }
});

test('键盘和手柄可预览、取消、短按和撤销，长按松开只计一步',()=>{
  for(const key of ['enter','space','pad:a']) {
    const d=desk('02');
    assert.ok(d.turns.key(key,d.cell));
    d.step(.4);
    assert.equal(d.turns.preview()?.key,key);
    assert.ok(d.turns.cancel());
    assert.ok(d.turns.key(key,d.cell));
    d.step(.4);
    d.release();
    d.step(.02);
    d.step(.02);
    assert.equal(d.commits(),1);
    assert.equal(state.moves,1);
    assert.ok(undo());
    assert.equal(state.moves,0);
    if(key==='pad:a') d.press();
    assert.ok(d.turns.key(key,d.cell));
    if(key==='pad:a') {
      assert.equal(d.commits(),1);
      d.release();
      d.step(.02);
    }
    assert.equal(d.commits(),2);
    assert.equal(state.moves,1);
    d.turns.dispose();
  }
});

test('手柄断连、换柄或采样失效产生的释放不确认短按或试光',()=>{
  for(const age of [.04,.4]) {
    for(const fault of ['disconnect','other index','other id','reconnect','lost A','still held','failed sample']) {
      const d=desk('01'), before=snapshot();
      assert.ok(d.turns.key('pad:a',d.cell));
      d.step(age);
      assert.equal(!!d.turns.preview(),age>=.3);
      d.release();
      if(fault==='disconnect') d.game.keys.gamepad=()=>undefined;
      if(fault==='other index') d.game.keys.gamepad=()=>({...d.pad,index:1});
      if(fault==='other id') d.game.keys.gamepad=()=>({...d.pad,id:'second'});
      if(fault==='reconnect') d.game.keys.gamepad=()=>({...d.pad});
      if(fault==='lost A') d.pad.buttonCount=0;
      if(fault==='still held') d.pad.pressed=()=>true;
      if(fault==='failed sample') d.game.keys.gamepad=()=>{throw new Error('sample unavailable');};
      d.step(.02);
      assert.equal(d.turns.preview(),undefined,fault);
      assert.equal(d.commits(),0,fault);
      assert.equal(d.board.winTime(),-1,fault);
      assert.deepEqual(snapshot(),before,fault);
      d.turns.dispose();
    }
  }
});

test('换柄同帧释放旧 A 并按下新 A 时不转镜，随后独立按放仍可确认',()=>{
  const d=desk('01');
  d.turns.key('pad:a',d.cell);
  d.step(.4);
  const replacement={...d.pad,id:'second'};
  d.game.keys.gamepad=()=>replacement;
  const released=d.game.keys.released;
  d.game.keys.released=()=>true;
  d.step(.02);
  // Returning false here would let the desk treat the new key as a tap.
  assert.ok(d.turns.key('pad:a',d.cell));
  d.game.keys.released=released;
  d.step(.4);
  assert.equal(d.turns.preview(),undefined);
  d.release();
  d.step(.02);
  assert.equal(d.commits(),0);
  d.press();
  assert.ok(d.turns.key('pad:a',d.cell));
  d.step(.4);
  d.release();
  d.step(.02);
  assert.equal(d.commits(),1);
  assert.equal(state.moves,1);
  d.turns.dispose();
});

test('replacing the mirror during a hold removes its copper fittings without changing the trial or hit zone', async t=>{
  const png = Buffer.from('hello');
  const previous = originals.mirror;
  t.after(() => { originals.mirror = previous; });
  originals.mirror = [5,0x4f9f2cab];
  const assets={mirror:'original.png'};
  t.mock.method(globalThis,'fetch',async(url:string)=>
    new Response(url==='original.png'?png:new Uint8Array(png.length)));
  const d=desk('01',0,assets);
  const mirror=d.slots.get('mirror').layer;
  const glass=d.children.get(mirror)[0];
  assert.equal(glass.visible,false);
  await new Promise(resolve=>setImmediate(resolve));
  d.step(.01);
  assert.equal(glass.visible,true);
  const finger={pointerType:'touch'};
  d.send('begin',finger);
  d.step(.32);
  const trial=d.turns.preview();
  assert.ok(trial?.trace.won);
  assets.mirror='replacement.png';
  d.step(.01);
  assert.equal(glass.visible,false);
  await new Promise(resolve=>setImmediate(resolve));
  d.step(.01);
  assert.equal(glass.visible,false);
  assert.equal(d.turns.preview(),trial);
  assert.equal(d.hit.removed,false);
  d.send('end',finger);
  d.send('tap',finger);
  assert.equal(d.commits(),1);
  d.turns.dispose();
});

test('试光先显示将熄灭的晶体，滑出撤回不扣步，确认和撤销都沿用真实光路',()=>{
  const d=desk('17',2),finger={};
  assert.deepEqual(state.trace.lit,[27]);
  d.send('begin',finger);
  d.step(.35);
  assert.deepEqual(d.turns.preview()?.extinguished,[27]);
  assert.deepEqual(state.trace.lit,[27]);
  d.send('move',finger,65);
  d.send('end',finger,65);
  d.step(.02);
  assert.equal(d.turns.preview(),undefined);
  assert.equal(state.moves,0);
  const again={};
  d.send('begin',again);
  d.step(.35);
  d.send('end',again);
  d.send('tap',again);
  d.step(.02);
  assert.equal(d.commits(),1);
  assert.deepEqual(state.trace.lit,[]);
  undo();
  d.step(.02);
  assert.deepEqual(state.trace.lit,[27]);
});
