// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,createImageData2D} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {lightAdded,toCode,toLight} from './wing-glow.mjs';
import {groundOf} from './wing-ground.mjs';

const codes = color => [color>>>16,color>>>8&255,color&255].map(value=>value/255);
/** A picture whose dots `dot` tells by their column, as four bytes. */
const picture = (width,height,dot) => createImageData2D({width,height,
  pixels:Uint8Array.from({length:4*width*height},(_,i)=>dot(Math.floor(i/4)%width)[i%4])});

async function open(build,{images={},options={},tint=true}={}) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    const add = (blend,filter='nearest')=>egret.createSharedMaterial2D({blend,filter});
    await play({...design,...options,setup:game=>build({game,egret,stage:game.browser.stage,add})});
  });
  const made = Object.values(images);
  host.images.decode = async()=>made.shift();
  draws(host);
  if (!tint) host.sharedGameCapabilities = host.sharedGameCapabilities.filter(name=>name!=='ui.spineTintScreen');
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,{...renderer,spineTintScreen:tint});return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
async function bitmap({game,egret,stage},url='assets/a.png') {
  return stage.addChild(new egret.Bitmap(await game.browser.loadTexture(url)));
}
function shape({egret,stage},draw) {
  const made = stage.addChild(new egret.Shape());
  draw(made.graphics);
  return made;
}
const ground = (scene,color) => shape(scene,graphics=>graphics.beginFill(color).drawRect(0,0,320,200).endFill());

/** The colour that a player shows where every draw of a frame covers the ground: its first dot, or its brightest corner. */
function shown(frame) {
  let light = [0,0,0];
  for (const {kind,opacity,materialIndex,regionIndex,geometryIndex,fillColor,fillAlpha} of frame.commands) {
    if (kind==='barrier') continue;
    const {blend,light:tint} = frame.materials[materialIndex];
    let color = [...codes(fillColor ?? 0).map(toLight),fillAlpha];
    if (kind!=='rect') {
      const {pageIndex,packed} = frame.regions[regionIndex], {source,builtin} = frame.pages[pageIndex];
      const dots = builtin ? [255,255,255,255] : [...copyImageData2DPixels(source).subarray(4*(packed.y*source.width+packed.x)).slice(0,4)];
      color = dots.map((value,i)=>i===3 ? value/255 : toLight(value/255));
    }
    if (kind==='mesh') {
      const {lightColors,vertexCount} = frame.geometries[geometryIndex], corners = Array.from({length:vertexCount},(_,i)=>[...lightColors.slice(4*i,4*i+4)]);
      const most = corners.sort((a,b)=>(b[0]+b[1]+b[2])*b[3]-(a[0]+a[1]+a[2])*a[3])[0];
      color = color.map((value,i)=>value*most[i]);
    }
    const alpha = color[3]*opacity*tint[3], source = color.slice(0,3).map((value,i)=>value*tint[i]*alpha);
    light = light.map((under,i)=>blend==='normal' ? source[i]+under*(1-alpha) : blend==='screen' ? source[i]+under*(1-source[i]) : source[i]+under);
  }
  return light.map(value=>255*toCode(Math.min(1,value)));
}
const apart = (a,b) => Math.max(...a.map((value,i)=>Math.abs(value-b[i])));

test('what a player adds for a code is what a page adds over that ground',()=>{
  for (const under of [0,.1,.33,.6,.75]) for (const code of [0,.05,.2,.5,1]) {
    const over = blend=>toCode(Math.min(1,toLight(under)+lightAdded(blend,code,under)*(blend==='screen' ? 1-toLight(under) : 1)));
    assert.ok(Math.abs(over('add-accumulate')-Math.min(1,under+code))<1e-9,[under,code].join());
    assert.ok(Math.abs(over('screen')-(under+code*(1-under)))<1e-9,[under,code].join());
  }
});

test('a glow looks in a player as in a page, over a dark ground and over a bright one',async()=>{
  let usual = 0;
  for (const color of [0,0x182848,0x5a5078,0x90d0e8,0xf0e0c0]) for (const alpha of [40,150,255]) for (const opacity of [1,.5]) {
    const dot = [255,226,160,alpha], glow = picture(4,4,()=>dot);
    for (const blend of ['add-accumulate','screen']) {
      const build = async scene=>{
        ground(scene,color);
        const made = await bitmap(scene);
        Object.assign(made,{scaleX:40,scaleY:40,alpha:opacity,sharedMaterial:scene.add(blend)});
      };
      const page = codes(color).map((under,i)=>{
        const added = dot[i]/255*alpha/255*opacity;
        return 255*Math.min(1,blend==='screen' ? under+added*(1-under) : under+added);
      });
      await using view = await open(build,{images:{glow}});
      const off = apart(shown(view.frame()),page);
      assert.ok(off<=(opacity===1 ? 7 : 20),[color.toString(16),alpha,opacity,blend,off].join());
      await using plain = await open(build,{images:{glow},options:{blendSpace:'linear'}});
      usual = Math.max(usual,apart(shown(plain.frame()),page));
    }
  }
  assert.ok(usual>60,String(usual));
});

test('a shape that adds light does too, of one colour or of many',async()=>{
  for (const color of [0x101418,0x3a5a8a,0xc0d8e0]) {
    const page = [0xff,0xc1,0x5e].map((value,i)=>255*Math.min(1,codes(color)[i]+value/255*.3));
    for (const draw of [graphics=>graphics.beginFill(0xffc15e,.3).drawRect(0,0,320,200).endFill(),
      graphics=>graphics.beginFill(0xffc15e,.3).drawCircle(160,100,90).endFill()]) {
      await using view = await open(scene=>{
        ground(scene,color);
        shape(scene,draw).sharedMaterial = scene.add('add-accumulate');
      });
      const off = apart(shown(view.frame()),page);
      assert.ok(off<=6,color.toString(16)+' '+off);
    }
  }
});

test('a glow at rest is the same command from frame to frame, and one that fades is another',async()=>{
  let made;
  await using view = await open(async scene=>{
    ground(scene,0x203040);
    made = await bitmap(scene);
    made.sharedMaterial = scene.add('add-accumulate');
  },{images:{glow:picture(2,2,()=>[255,255,255,99])}});
  const glow = frame=>frame.commands.at(-1), first = view.frame(), second = view.frame();
  assert.equal(glow(second),glow(first));
  assert.equal(second.materials[glow(second).materialIndex],first.materials[glow(first).materialIndex]);
  made.alpha = .5;
  const third = view.frame();
  assert.notEqual(glow(third),glow(first));
  assert.equal(third.pages.at(-1).source,first.pages.at(-1).source);
});

test('a glow keeps its own picture in the group of an effect, over a world, and where a player has no tint',async()=>{
  const dot = [255,255,255,99], images = ()=>({glow:picture(2,2,()=>dot)});
  const sourceOf = frame=>{
    const command = frame.commands.findLast(({kind})=>kind==='image');
    return [...copyImageData2DPixels(frame.pages[frame.regions[command.regionIndex].pageIndex].source).slice(0,4),command.opacity];
  };
  const build = inGroup=>async scene=>{
    ground(scene,0x203040);
    const made = await bitmap(scene);
    made.sharedMaterial = scene.add('add-accumulate');
    if (inGroup) made.renderEffect = {blurRadius:2};
  };
  await using group = await open(build(true),{images:images()});
  assert.deepEqual(sourceOf(group.frame()),[...dot,1]);
  await using older = await open(build(false),{images:images(),tint:false});
  assert.deepEqual(sourceOf(older.frame()),[...dot,1]);
  await using current = await open(build(false),{images:images()});
  assert.equal(sourceOf(current.frame())[3],255);
});

test('a player that has no page left adds a glow as it is, and goes on',async()=>{
  // Nine pictures of 4 MiB are 36, and nine more would be past the 64 that a player holds.
  const told = [], side = 1024, count = 9;
  await using view = await open(async scene=>{
    ground(scene,0x203040);
    for (let i=0;i<count;i++) {
      const texture = await scene.game.browser.textureFromPixels(side,side,new Uint8Array(4*side*side).fill(i+1));
      scene.stage.addChild(new scene.egret.Bitmap(texture)).sharedMaterial = scene.add('add-accumulate');
    }
  },{options:{onWarning:({code})=>told.push(code)}});
  for (const frame of [view.frame(),view.frame()]) {
    assert.deepEqual(told,[]);
    assert.equal(frame.commands.filter(({kind})=>kind==='image').length,count);
    assert.equal(view.session.currentPages().length,count);
  }
});

test('the ground is told by what covers it: pictures in parts, shapes by their area, and nothing outside a clip',async()=>{
  const night = [20,30,80,255], day = [240,220,160,255];
  await using view = await open(async scene=>{
    const {game,egret,stage} = scene;
    const sky = await bitmap(scene);
    Object.assign(sky,{scaleX:320/16,scaleY:200/16});
    shape(scene,graphics=>graphics.beginFill(0,.5).drawRect(0,100,320,100).endFill());
    shape(scene,graphics=>graphics.beginFill(0xff0000).drawRoundRect(200,0,120,60,20,20).endFill());
    shape(scene,graphics=>graphics.lineStyle(2,0x00ff00).drawRoundRect(5,5,310,190,10,10));
    const list = stage.addChild(new egret.Sprite());
    list.clipRect = {x:0,y:0,width:60,height:40};
    const row = list.addChild(new egret.Shape());
    row.graphics.beginFill(0xffffff).drawRect(0,0,320,200).endFill();
    assert.equal(game.browser.stage,stage);
  },{images:{sky:picture(16,16,x=>x<8 ? night : day)},options:{blendSpace:'linear'}});
  const frame = view.frame();
  // A shape is not looked at before it comes a second time.
  const [,stage] = [1,2].map(()=>{
    const made = groundOf(frame,toCode);
    for (const command of frame.commands) if (command.kind!=='barrier') made.cover(command);
    return made;
  });
  const under = (x,y)=>stage.under({kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:x-2,ty:y-2},rect:{x:0,y:0,width:4,height:4}}).map(code=>Math.round(255*code));
  const near = (actual,expected)=>assert.ok(apart(actual,expected)<=12,actual+' '+expected);
  near(under(90,80),night.slice(0,3));
  near(under(230,80),day.slice(0,3));
  near(under(90,150),night.slice(0,3).map(value=>value/2));
  near(under(230,150),day.slice(0,3).map(value=>value/2));
  near(under(260,30),[255,0,0]);
  near(under(30,20),[255,255,255]);
});
