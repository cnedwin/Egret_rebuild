// SPDX-License-Identifier: Apache-2.0
// What a frame keeps of the one before: the places of texts, the areas of what is tapped, and what the ground of draws
// is known to be. In each case the game goes on as one that has kept nothing would.
import assert from 'node:assert/strict';
import test from 'node:test';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {toCode} from './wing-glow.mjs';
import {groundsOf,outlineOf} from './wing-ground.mjs';

/** Numbers from 0 to 1 that are the same ones at each run. */
function numbersOf(seed) {
  let state = seed;
  return ()=>(state = (state*1103515245+12345)%2147483648)/2147483648;
}

/** A game with what `build` puts in it, of which `frame` gives the next frame. */
async function open(build,options={}) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,setup:game=>build({game,egret,stage:game.world})});
  });
  draws(host);
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,renderer);return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
/** Where the pictures of a game are once it has made those of its words. */
async function settled(view) {
  for (let i = 0; i<4; i++) {
    view.frame();
    await new Promise(setImmediate);
  }
  return view.frame().commands.filter(({kind})=>kind==='image').map(({matrix,rect})=>({...matrix,...rect}));
}

test('a text of the interface that stays where it is keeps its place, and one that is moved has the place of a new one',async()=>{
  // What is done to the box that holds a text, and to the text itself, one after the other.
  const moves = [
    ({box})=>{box.x = 10.3;}, ({box})=>{box.y = 7.7;}, ({title})=>{title.x = 40.25;}, ({title})=>{title.y = 12.6;}, ({box})=>{box.scaleX = 1.3;},
    ({box})=>{box.scaleY = .7;}, ({title})=>{title.scaleX = 2;}, ({box})=>{box.anchorOffsetX = 3.3;}, ({title})=>{title.anchorOffsetY = 1.9;},
    ({box})=>{box.rotation = 30;}, ({box})=>{box.rotation = 360;}, ({title})=>{title.text = 'Longer words';}, ({box})=>{box.skewX = 10;},
    ({box})=>{box.skewX = 0;}, ({box})=>{box.visible = false;}, ({box})=>{box.x = 20.6;}, ({box})=>{box.visible = true;}, ()=>{}, ({title})=>{title.size = 31;}
  ];
  const make = parts=>({game,egret})=>{
    parts.box = game.ui.addChild(new egret.Sprite());
    parts.title = game.text('Words',{size:20,x:5.4,y:6.6});
    parts.box.addChild(parts.title);
  };
  const parts = {};
  await using kept = await open(make(parts));
  kept.frame();
  const places = new Set();
  for (let i = 0; i<moves.length; i++) {
    moves[i](parts);
    const shown = await settled(kept), others = {};
    await using made = await open(scene=>{
      make(others)(scene);
      for (const move of moves.slice(0,i+1)) move(others);
    });
    assert.deepEqual(shown,await settled(made),'move '+i);
    places.add(JSON.stringify(shown));
  }
  // The moves are seen, but for those that change nothing or what is hidden.
  assert.ok(places.size>=moves.length-4,String(places.size));
});

test('what takes taps by what is in it has the area of that after each change, and no other when it only moves',async()=>{
  const parts = {};
  await using view = await open(({game,egret})=>{
    const shape = (parent,x,y,width,height)=>{
      const made = parent.addChild(new egret.Sprite());
      made.graphics.beginFill(0x4080c0).drawRect(0,0,width,height).endFill();
      return Object.assign(made,{x,y});
    };
    const button = game.world.addChild(new egret.Sprite()), face = shape(button,10,10,60,30), mark = shape(face,5,5,10,10);
    Object.assign(parts,{button,face,mark,shape});
    game.onTap(button,()=>{});
  });
  const {button,face,mark,shape} = parts, areaOf = ()=>{view.frame();const {x,y,width,height} = button.hitArea;return [x,y,width,height];};
  assert.deepEqual(areaOf(),[10,10,60,30]);
  const same = button.hitArea;
  Object.assign(button,{x:50,y:20,scaleX:2,alpha:.5});
  assert.deepEqual(areaOf(),[10,10,60,30]);
  assert.equal(button.hitArea.width,same.width);
  face.x = 0;
  assert.deepEqual(areaOf(),[0,10,60,30]);
  mark.scaleX = 9;
  assert.deepEqual(areaOf(),[0,10,95,30]);
  mark.graphics.beginFill(0).drawRect(0,0,10,60).endFill();
  assert.deepEqual(areaOf(),[0,10,95,65]);
  mark.graphics.clear();
  assert.deepEqual(areaOf(),[0,10,60,30]);
  const more = shape(face,-20,0,5,5);
  assert.deepEqual(areaOf(),[-20,10,80,30]);
  face.removeChild(more);
  assert.deepEqual(areaOf(),[0,10,60,30]);
  button.addChild(more);
  assert.deepEqual(areaOf(),[-20,0,80,40]);
  more.dispose();
  assert.deepEqual(areaOf(),[0,10,60,30]);
  // An area that the game gives stays.
  button.hitArea = {x:1,y:2,width:3,height:4};
  face.x = 30;
  assert.deepEqual(areaOf(),[1,2,3,4]);
});

test('the ground of each draw is what it is without the frame before, whatever changes from one to the next',async()=>{
  const erased = [], effects = [{blurRadius:2},{colorMatrix:[-1,0,0,0,255, 0,-1,0,0,255, 0,0,-1,0,255, 0,0,0,1,0]},
    {colorMatrix:[.5,0,0,0,0, 0,.5,0,0,0, 0,0,1,0,40, 0,0,0,1,0]}];
  for (let seed = 1; seed<=12; seed++) {
    const next = numbersOf(seed*7919), pick = list=>list[Math.floor(next()*list.length)];
    const scene = {};
    await using view = await open(async({game,egret,stage})=>{
      const textures = await Promise.all([[143,211,232,255],[200,40,20,255],[20,60,90,128]].map(color=>
        game.browser.textureFromPixels(16,16,Uint8Array.from({length:4*16*16},(_,i)=>color[i%4]))));
      const mixes = ['add-accumulate','erase'].map(blend=>egret.createSharedMaterial2D({filter:'linear-srgb',blend}));
      Object.assign(scene,{egret,stage,textures,mixes,all:[],groups:[stage]});
    });
    const {egret,stage,textures,mixes,all,groups} = scene;
    function add() {
      const parent = pick(groups), kind = next();
      let made;
      if (kind<.15 && groups.length<5) {
        made = new egret.Sprite();
        groups.push(made);
        made.renderEffect = pick(effects);
      } else if (kind<.6) {
        made = new egret.Bitmap(pick(textures));
        made.scaleX = 1+next()*12;made.scaleY = 1+next()*8;
      } else {
        made = new egret.Sprite();
        made.graphics.beginFill(Math.floor(next()*0xffffff),pick([1,1,.5]));
        if (next()<.5) made.graphics.drawRect(0,0,20+next()*200,20+next()*120);
        else made.graphics.drawCircle(30,30,10+next()*30);
        made.graphics.endFill();
      }
      if (made.renderEffect===undefined && next()<.3) made.sharedMaterial = mixes[parent===stage ? 0 : pick([0,1])];
      Object.assign(made,{x:next()*280-20,y:next()*160-20,alpha:pick([1,1,.6])});
      parent.addChildAt(made,Math.floor(next()*(parent.numChildren+1)));
      all.push(made);
    }
    for (let i = 0; i<14; i++) add();
    const memory = {};
    for (let turn = 0; turn<25; turn++) {
      for (let i = Math.floor(next()*3); i>0; i--) {
        const one = pick(all), what = next();
        if (what<.35) one.x += next()*40-20;
        else if (what<.45) one.alpha = pick([1,.8,.4]);
        else if (what<.55) one.visible = !one.visible;
        else if (what<.65) one.parent.addChildAt(one,Math.floor(next()*one.parent.numChildren));
        else if (what<.74) one.clipRect = pick([undefined,{x:0,y:0,width:8+next()*30,height:8+next()*30}]);
        else if (what<.84 && groups.length>1) pick(groups.slice(1)).renderEffect = pick(effects);
        else add();
      }
      const frame = view.frame();
      const placeOf = command=>{
        const {kind,reason,matrix,rect,clips,geometryIndex,materialIndex} = command;
        if (kind!=='barrier') return {kind,matrix,rect:rect ?? outlineOf(frame.geometries[geometryIndex]),clips,geometryIndex,materialIndex,grid:3};
        return reason==='effect-enter' ? {kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0},rect:{x:40,y:30,width:90,height:70},clips:[]} : undefined;
      };
      // A mesh hides nothing at its first sight, so that each of them is seen here before.
      groundsOf(frame,placeOf,toCode,true);
      const plain = groundsOf(frame,placeOf,toCode,true), kept = groundsOf(frame,placeOf,toCode,true,memory);
      assert.deepEqual([...kept.values()],[...plain.values()],`scene ${seed}, frame ${turn}`);
      assert.deepEqual([...kept.keys()],[...plain.keys()]);
      for (const command of plain.keys()) if (command.kind!=='barrier' && frame.materials[command.materialIndex].blend==='erase') erased.push(command);
    }
  }
  assert.ok(erased.length>50,String(erased.length));
});
