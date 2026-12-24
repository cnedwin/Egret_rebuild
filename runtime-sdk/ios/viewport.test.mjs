// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';
import {draws,fixture} from '../project/wing-session.fixture.mjs';

const portrait={width:720,height:1280}, none={left:0,top:0,right:0,bottom:0};
/** A window of the device, with what a notch and the bar at the bottom cover of it. */
const phone={width:360,height:800,insets:{left:0,top:60,right:0,bottom:20}};
const stageOf=packet=>{const view=new DataView(packet);return [view.getUint32(8,true),view.getUint32(12,true)];};

/** The view of the player: it lays its surface over the window, or over what nothing covers, and measures it. */
function player(size,start,{dynamicViewport=true,...bridge}={}) {
  const {host,open,elapse}=fixture('2d',start,size), filled=[];
  draws(host);
  let window, clear=false, revision=0, measured='null', tick=0;
  const measure=()=>{
    if(!window)return;
    const {insets}=window, cut=clear ? insets : none;
    const width=window.width-cut.left-cut.right, height=window.height-cut.top-cut.bottom;
    const next={width,height,pixelWidth:width*3,pixelHeight:height*3,pixelRatio:3,insets:clear ? none : insets};
    if(JSON.stringify({...JSON.parse(measured),revision:undefined})!==JSON.stringify(next))
      measured=JSON.stringify({revision:++revision,...next});
  };
  const scene=createIosScene({projectViewportVersion:()=>1,projectViewport:()=>measured,
    fillView(keepsClear,color,aspect){filled.push([keepsClear,color,aspect]);clear=keepsClear;measure();},
    projectFrameVersion:()=>8,projectMaskVersion:()=>1,projectClipVersion:()=>1,projectTintVersion:()=>1,
    now:()=>0,upload:()=>true,releasePage(){},...bridge},services=>{
    Object.assign(host,{viewport:services.viewport,signal:services.signal});
    return open();
  },{dynamicViewport});
  return {scene,host,filled,
    turn(value){window=value;measure();},
    capture(){elapse(20);return stageOf(scene.frame(tick++));},
    /** The size of the stage in the next frame, once the player has drawn it. */
    frame(){const stage=this.capture();scene.confirmFrame(tick-1);return stage;},
    /** A finger at a place of the surface, in parts of its sides. */
    tap(across,down){return ['down','up'].map(type=>scene.touch(type,1,across*300,down*500,300,500));}};
}

test('a game has custom 2D shaders where its iOS player decodes and draws them',async()=>{
  const shaders={projectFrameVersion:()=>9,projectTintVersion:()=>2,projectShaderVersion:()=>1,shader2dLanguage:()=>'msl',
    shader2d:()=>true,shader2dState:()=>1,shader2dLog:()=>'{}',releaseShader2d(){}};
  for(const [bridge,has] of [[shaders,true],[{...shaders,projectShaderVersion:()=>0},false],[{...shaders,projectFrameVersion:()=>8},false],
    [{...shaders,shader2dLog:undefined},false]]){
    let given;
    const scene=createIosScene({projectMaskVersion:()=>1,projectClipVersion:()=>1,now:()=>0,upload:()=>true,releasePage(){},...bridge},
      services=>{given=services.sharedGameCapabilities;throw Error('seen');});
    await assert.rejects(scene.start(),/seen/);
    assert.equal(given.includes('ui.customShader2D'),has);
  }
});

test('a game that fills its window has the whole surface of an iOS player, and follows it',async()=>{
  const arranged=[];
  let game,pressed=0;
  const view=player(portrait,({play,egret})=>play({...portrait,fit:'fixedWidth',background:0x102030,setup(it) {
    game=it;
    const ui=egret.createSkinUi(game);
    ui.button({in:ui.screen(),bottom:20,centerX:0,width:200,height:80,text:'Go',onTap(){pressed++;}});
  },arrange({screen,safe}){arranged.push([{...screen},{...safe}]);}}));
  const opening=view.scene.start();
  view.turn(phone);
  await opening;
  try {
    assert.deepEqual(view.filled,[[false,0,0],[false,0x102030,0]]);
    // As wide as the design at half a point to the unit, and as high as the window: 1600 units of it.
    assert.deepEqual(view.frame(),[720,1600]);
    assert.deepEqual(arranged,[[{x:0,y:-160,width:720,height:1600},{x:0,y:-40,width:720,height:1440}]]);
    assert.deepEqual(view.tap(.5,(1600-60)/1600),[true,true]);
    view.frame();
    assert.equal(pressed,1);
    // Until the stage has the size of the new window, a finger is on no place of it.
    view.turn({width:720,height:640,insets:none});
    assert.deepEqual(view.tap(.5,(1600-60)/1600),[false,false]);
    assert.deepEqual(view.frame(),[720,640]);
    assert.deepEqual(arranged.at(-1),[{x:0,y:320,width:720,height:640},{x:0,y:320,width:720,height:640}]);
    view.tap(.5,(640-60)/640);
    view.frame();
    assert.deepEqual([pressed,game.pointer.x,game.pointer.y],[2,360,900]);
  } finally { await view.scene.close(); }
});

test('a page without viewport-fit=cover keeps its stage clear of a notch and of the bar at the bottom',async()=>{
  let whole=false;
  const view=player(portrait,({play,hostPorts})=>{
    hostPorts.covers=()=>whole;
    return play({...portrait,fit:'fixedWidth',background:0x102030,setup(){}});
  });
  view.turn(phone);
  await view.scene.start();
  try {
    assert.deepEqual(view.filled,[[false,0,0],[true,0x102030,0]]);
    assert.deepEqual([view.frame(),view.host.viewport.current.insets],[[720,1440],none]);
    // The page may ask for all of the window later, as in a browser. It has it with the next change of its size.
    whole=true;
    view.turn({...phone,height:780});
    assert.deepEqual([view.frame(),view.host.viewport.current.insets],[[720,1560],phone.insets]);
  } finally { await view.scene.close(); }
});

test('a game made for one orientation tells its shape, for a window of the other',async()=>{
  for (const [options,aspect] of [[{orientation:'landscape'},1.6],[{orientation:'portrait'},1.6],[{orientation:'any'},0],
    [{orientation:'portrait',portrait:{width:200,height:400}},.5],[{orientation:'landscape',portrait:{width:200,height:400}},1.6]]) {
    const view=player({width:320,height:200},({play})=>play({width:320,height:200,fit:'expand',...options,setup(){}}));
    view.turn({width:640,height:400,insets:none});
    await view.scene.start();
    try { assert.deepEqual([view.filled.at(-1)[2],view.frame()],[aspect,[320,200]]); }
    finally { await view.scene.close(); }
  }
});

test('an iOS player that is not asked for its whole surface, or does not measure it, shows the design',async()=>{
  for (const options of [{dynamicViewport:false},{projectViewportVersion:()=>0},{fillView:undefined}]) {
    const view=player(portrait,({play})=>play({...portrait,fit:'fixedWidth',setup(){}}),options);
    view.turn(phone);
    await view.scene.start();
    try { assert.deepEqual([view.frame(),view.filled,view.host.viewport],[[720,1280],[],undefined]); }
    finally { await view.scene.close(); }
  }
});

test('a frame that was not drawn before the player was left does not stop the next one',async()=>{
  const view=player(portrait,({play})=>play({...portrait,fit:'fixedWidth',setup(){}}));
  view.turn(phone);
  await view.scene.start();
  try {
    view.capture();
    assert.throws(()=>view.capture(),/previous frame not acknowledged/);
    view.scene.pause();
    view.turn({width:800,height:360,insets:none});
    view.scene.resume();
    assert.deepEqual(view.frame(),[720,324]);
  } finally { await view.scene.close(); }
});
