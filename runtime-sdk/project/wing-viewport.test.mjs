// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createAndroidPortableProject} from './portable-android.mjs';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';

const portrait = {width:720,height:1280};
const surface = (revision,width,height,insets={left:0,top:24,right:0,bottom:16}) => ({revision,width,height,
  pixelWidth:width*2,pixelHeight:height*2,pixelRatio:2,insets});
const stageOf = packet => { const view = new DataView(packet); return [view.getUint32(8,true),view.getUint32(12,true)]; };

/** A Wing game in the script of the Android player, on a surface whose measure the test changes. */
function android(size,start) {
  const {host,open,elapse} = fixture('2d',start,size), pages = new Set();
  draws(host);
  let measured = null, tick = 0;
  const native = {projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),
    projectFrameVersion:()=>8,projectMaskVersion:()=>1,projectClipVersion:()=>1,projectTintVersion:()=>1,
    page(slot){pages.add(slot);},releasePage(slot){pages.delete(slot);}};
  const player = createAndroidPortableProject({...size,dynamicViewport:true,openGame(services) {
    Object.assign(host,{viewport:services.viewport,signal:services.signal});
    return open();
  }},native);
  return {player,measure(value){measured = value;},
    /** The size of the stage in the next frame, once the player has drawn it. */
    frame() {
      elapse(20);
      const packet = player.frame(20*tick,1,tick-1), stage = stageOf(packet);
      assert.equal(player.confirmFrame(tick++,1),true);
      return stage;
    },
    /** A finger at a place of the surface, in parts of its sides. */
    tap(across,down) {
      for (const type of ['down','up']) player.input({type,id:0,x:across*size.width,y:down*size.height});
    }};
}

test('a game that fills its window has the whole surface of an Android player, and follows it',async()=>{
  const told = [], arranged = [], events = [];
  let game, pressed = 0;
  const {player,measure,frame,tap} = android(portrait,async({play,egret,hostPorts})=>{
    hostPorts.events = {emit(type){if (type!=='tick') events.push(type);}};
    await play({...portrait,fit:'fixedWidth',setup(it) {
      game = it;
      game.browser.onScreenChange(({width,height})=>told.push([width,height]));
      const ui = egret.createSkinUi(game);
      ui.button({in:ui.screen(),bottom:20,centerX:0,width:200,height:80,text:'Go',onTap(){pressed++;}});
    },arrange({screen,safe}){arranged.push([{...screen},{...safe}]);}});
  });
  measure(surface(1,360,800));
  await player.start();
  try {
    // As wide as the design at half a point to the unit, and as high as the surface: 1600 units of it.
    assert.deepEqual(frame(),[720,1600]);
    assert.deepEqual(arranged,[[{x:0,y:-160,width:720,height:1600},{x:0,y:-112,width:720,height:1520}]]);
    assert.deepEqual([game.browser.frame,game.browser.unitsPerCssPixel,game.canvas.clientHeight],[{width:720,height:1600},2,1600]);
    // It has as many pixels as in a page: two to the unit, on a screen with two or more to the point.
    assert.deepEqual([game.canvas.width,game.canvas.height],[1440,3200]);
    // The button is above the lower edge of the surface, and so far above the edge of the design.
    tap(.5,(1600-60)/1600);
    frame();
    assert.equal(pressed,1);
    // A wider surface shows less of the design than there is.
    measure(surface(2,720,640,{left:0,top:0,right:0,bottom:0}));
    tap(.5,(1600-60)/1600);
    assert.deepEqual(frame(),[720,640]);
    assert.deepEqual([game.canvas.width,game.canvas.height],[1440,1280]);
    assert.deepEqual([told,events.filter(type=>type==='resize')],[[[720,640]],['resize']]);
    assert.deepEqual(arranged.slice(1),[[{x:0,y:320,width:720,height:640},{x:0,y:320,width:720,height:640}]]);
    assert.equal(pressed,1,'the finger was on the former surface');
    tap(.5,(640-60)/640);
    frame();
    assert.equal(pressed,2);
    assert.deepEqual(game.pointer,{...game.pointer,x:360,y:900});
  } finally { await player.close(); }
});

test('the canvas has the pixels that a page gives it',async()=>{
  for (const [box,pixelRatio,asked,wanted] of [
    [[360,800],3,{},[1440,3200]],
    [[360,800],1.25,{},[900,2000]],
    // A unit covers one and a half pixels of this screen, and two are drawn. On the next they would be too many.
    [[360,800],3,{pixelRatio:'screen'},[1440,3200]],
    [[360,800],2,{pixelRatio:'screen'},[720,1600]],
    [[1080,2400],3,{pixelRatio:'screen'},[1574,3497]],
    [[360,800],3,{pixelRatio:1.5},[1080,2400]],
    [[360,800],3,{wholeScale:true},[720,1600]]
  ]) {
    let game;
    const {player,measure,frame} = android(portrait,({play})=>play({...portrait,fit:'fixedWidth',...asked,setup(it){game = it;}}));
    measure({...surface(1,...box),pixelRatio,pixelWidth:box[0]*pixelRatio,pixelHeight:box[1]*pixelRatio});
    await player.start();
    try {
      frame();
      assert.deepEqual([game.canvas.width,game.canvas.height],wanted,JSON.stringify([box,pixelRatio,asked]));
    } finally { await player.close(); }
  }
});

test('the stage grows where a game with the whole surface asks for bars, and is never too large for its player',async()=>{
  for (const [size,box,options,stage] of [
    [portrait,[360,800],{},[720,1600]],
    [portrait,[360,800],{fit:'expand'},[720,1600]],
    [portrait,[800,360],{fit:'fixedHeight'},[2844,1280]],
    [portrait,[800,360],{fit:'fixedWide',portrait:{width:200,height:300}},[720,324]],
    [{width:320,height:200},[300,600],{fit:'fixedWide',portrait:{width:200,height:300}},[150,300]],
    // Ten thousand units would be needed for all of the width. As many are shown as a player draws.
    [{width:4000,height:1000},[300,750],{fit:'fixedWidth'},[1638,4096]]
  ]) {
    const {player,measure,frame} = android(size,({play})=>play({...size,...options,setup(){}}));
    measure(surface(1,...box));
    await player.start();
    try { assert.deepEqual(frame(),stage,JSON.stringify([box,options])); }
    finally { await player.close(); }
  }
});

test('a game goes on while a bar of the system covers all of its window',async()=>{
  let places;
  const {player,measure,frame} = android(portrait,({play})=>play({...portrait,setup(){},arrange(layout){places = layout;}}));
  measure(surface(1,360,800));
  await player.start();
  try {
    assert.deepEqual(frame(),[720,1600]);
    measure(surface(2,300,58,{left:0,top:58,right:0,bottom:0}));
    const [width,height] = frame(), {screen,safe} = places;
    assert.deepEqual([screen.width,screen.height,safe.width,safe.height,safe.y],[width,height,width,0,screen.y+height]);
    measure(surface(3,360,800));
    assert.deepEqual(frame(),[720,1600]);
  } finally { await player.close(); }
});

test('a frame that holds too much leaves the background, on a surface that has changed and at the start',async()=>{
  const warnings = [];
  let crowd, stage;
  const {host,open,elapse} = fixture('2d',async({play,egret:{DisplayObjectContainer,Shape}})=>{
    await play({...design,fit:'expand',background:0x123456,onWarning:({code})=>warnings.push(code),setup(game) {
      stage = game.browser.stage;
      crowd = stage.addChild(new DisplayObjectContainer());
      for (let i=0;i<4200;i++) crowd.addChild(new Shape()).graphics.beginFill(i).drawCircle(20,20,8).endFill();
    }});
  });
  draws(host);
  const viewport = host.viewport = {current:surface(1,320,200)}, session = await open();
  try {
    let tick = 0;
    const next = () => {
      elapse(20);
      encode(session,++tick,renderer);
      const {width,height,clearColor,clearAlpha,commands} = session.capture(tick);
      return [width,height,clearColor,clearAlpha,commands.length];
    };
    assert.deepEqual([next(),warnings],[[320,200,0x123456,1,0],['FRAME_BUDGET_EXCEEDED']]);
    stage.removeChild(crowd);
    assert.deepEqual(next(),[320,200,0x123456,1,0]);
    stage.addChild(crowd);
    viewport.current = surface(2,320,300);
    session.resize();
    assert.deepEqual([next(),session.width,session.height],[[320,300,0x123456,1,0],320,300]);
  } finally { await session.close(); }
});

test('the view of a 3D game takes the shape of the surface',async()=>{
  const {host,open} = fixture('3d',({play3d})=>play3d({...design,fit:'expand',setup(){}}));
  const viewport = host.viewport = {current:surface(1,320,160)};
  const session = await open();
  try {
    const {camera} = session.currentWorld3D();
    assert.deepEqual([session.width,session.height,camera.aspect],[400,200,2]);
    viewport.current = surface(2,320,400);
    session.resize();
    assert.deepEqual([session.width,session.height,camera.aspect],[320,400,.8]);
  } finally { await session.close(); }
});

test('a player that does not tell its size shows the design',async()=>{
  const {open} = fixture('2d',({play})=>play({...design,fit:'expand',insets:{top:10,right:0,bottom:0,left:0},setup(game) {
    assert.deepEqual([game.screen,game.safe,game.browser.unitsPerCssPixel],
      [{x:0,y:0,...design},{x:0,y:10,width:320,height:190},1]);
  }}));
  const session = await open();
  try { assert.deepEqual([session.width,session.height,session.resize],[320,200,undefined]); }
  finally { await session.close(); }
});

test('a game of few frames a second is on a surface of another size at once, before its next step',async()=>{
  let steps = 0;
  const {player,measure,frame} = android(portrait,async({play})=>{
    await play({...portrait,fit:'fixedWidth',frameRate:10,update(){steps++;}});
  });
  measure(surface(1,360,800));
  await player.start();
  try {
    for (let i=0;i<6;i++) assert.deepEqual(frame(),[720,1600]);
    assert.equal(steps,1);
    measure(surface(2,720,640));
    assert.deepEqual(frame(),[720,640]);
    assert.equal(steps,1);
  } finally { await player.close(); }
});
