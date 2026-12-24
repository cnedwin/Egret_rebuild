// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,createImageData2D} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {wingBlend} from './wing-blend.mjs';
import {erasedInLight,isWipe} from './wing-erase.mjs';
import {opacityInLight,toCode,toLight} from './wing-glow.mjs';
import {groundsOf} from './wing-ground.mjs';

const codes = color => [color>>>16,color>>>8&255,color&255].map(value=>value/255);
const PLAIN = [1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,1,0];
/** A disc of 64 dots whose opacity goes from all in the middle to nothing at its edge. */
const dot = createImageData2D({width:64,height:64,pixels:Uint8Array.from({length:4*64*64},(_,i)=>i%4<3 ? 255 :
  Math.round(255*Math.max(0,1-Math.hypot((i>>2)%64-31.5,(i>>8)-31.5)/32)))});

/** A game whose colours are mixed by their codes, as in a page, or as it draws them where `isRaw`. */
async function open(build,{isRaw=false,isOld=false}={}) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,blendSpace:isRaw ? 'linear' : 'srgb',setup:game=>build({game,egret,
      eraser:egret.createSharedMaterial2D({filter:'linear-srgb',blend:'erase'}),
      add(layer,draw){const made = new egret.Sprite();draw?.(made.graphics);layer.addChild(made);return made;}})});
  });
  host.images.decode = async()=>dot;
  draws(host);
  if (isOld) host.sharedGameCapabilities = host.sharedGameCapabilities.filter(name=>name!=='ui.groupErase');
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,{...renderer,groupErase:!isOld});return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
/** The third frame of a game, by which it knows what stays. */
async function still(build,options) {
  await using view = await open(build,options);
  view.frame();view.frame();
  return view.frame();
}

const copies = new WeakMap();
/** The dots of a picture, copied once. */
function dotsOf(image) {
  if (!copies.has(image)) copies.set(image,copyImageData2DPixels(image));
  return copies.get(image);
}
/**
 * What is at a point of the stage: its three codes, how much covers it, and how much each group of an effect did. The
 * colours are mixed as light, as a player does, or by their codes as a page does.
 */
function seen({commands,materials,geometries,regions,pages,clearColor,clearAlpha=1},x,y,isPage) {
  const to = isPage ? toCode : light=>light, covers = [];
  const planes = [[...codes(clearColor).map(code=>(isPage ? code : toLight(code))*clearAlpha),clearAlpha]];
  function draw({materialIndex,opacity},[red,green,blue,alpha]) {
    const {blend,light} = materials[materialIndex], part = Math.min(1,alpha*light[3]*opacity), own = [red*light[0],green*light[1],blue*light[2]].map(value=>to(value)*part);
    if (blend==='add-accumulate') planes.push(planes.pop().map((under,i)=>Math.min(1,under+(i===3 ? part : own[i]))));
    else planes.push(planes.pop().map((under,i)=>(blend==='erase' ? 0 : i===3 ? part : own[i])+under*(1-part)));
  }
  for (const command of commands) {
    const {kind,reason,rect,matrix:m,clips,regionIndex,geometryIndex,fillColor,fillAlpha} = command;
    if (kind==='barrier') {
      if (reason==='effect-enter') planes.push([0,0,0,0]);
      else if (reason==='effect-exit') {
        const group = planes.pop(), under = planes.pop();
        covers.push(group[3]);
        planes.push(under.map((value,i)=>group[i]+value*(1-group[3])));
      }
      continue;
    }
    /** The point in the coordinates of a matrix, and whether it is in a rectangle there. */
    const at = m=>[(m.d*(x-m.tx)-m.c*(y-m.ty))/(m.a*m.d-m.b*m.c),(m.a*(y-m.ty)-m.b*(x-m.tx))/(m.a*m.d-m.b*m.c)];
    const holds = (rect,u,v)=>u>rect.x && v>rect.y && u<rect.x+rect.width && v<rect.y+rect.height;
    if (!clips.every(({matrix,rect})=>holds(rect,...at(matrix)))) continue;
    const [u,v] = at(m), isIn = rect && holds(rect,u,v);
    if (kind==='rect' && isIn) draw(command,[...codes(fillColor).map(toLight),fillAlpha]);
    if (kind==='image' && isIn) {
      const {packed,pageIndex} = regions[regionIndex], {source} = pages[pageIndex], place = (at,start,size,first,count)=>first+Math.floor((at-start)/size*count);
      const at = 4*(place(v,rect.y,rect.height,packed.y,packed.height)*source.width+place(u,rect.x,rect.width,packed.x,packed.width));
      draw(command,[...dotsOf(source).subarray(at,at+4)].map((value,i)=>i===3 ? value/255 : toLight(value/255)));
    }
    if (kind!=='mesh') continue;
    const {positions:p,uvs,indices,lightColors:c} = geometries[geometryIndex], {packed,pageIndex} = regions[regionIndex], {source,builtin} = pages[pageIndex];
    /** The opacity of its picture there. */
    function dotAt(column,row) {
      if (builtin!==undefined) return 1;
      return dotsOf(source)[4*((packed.y+Math.round(row*(packed.height-1)))*source.width+packed.x+Math.round(column*(packed.width-1)))+3]/255;
    }
    for (let i=0;i<indices.length;i+=3) {
      const [a,b,d] = indices.slice(i,i+3), all = (p[2*b]-p[2*a])*(p[2*d+1]-p[2*a+1])-(p[2*d]-p[2*a])*(p[2*b+1]-p[2*a+1]);
      const f = ((p[2*b]-u)*(p[2*d+1]-v)-(p[2*d]-u)*(p[2*b+1]-v))/all, g = ((p[2*d]-u)*(p[2*a+1]-v)-(p[2*a]-u)*(p[2*d+1]-v))/all;
      if (all===0||Math.min(f,g,1-f-g)<0) continue;
      const mixed = (lane,count,j)=>f*lane[count*a+j]+g*lane[count*b+j]+(1-f-g)*lane[count*d+j];
      draw(command,[0,1,2,3].map(j=>mixed(c,4,j)*(j===3 ? dotAt(mixed(uvs,2,0),mixed(uvs,2,1)) : 1)));
    }
  }
  const [red,green,blue,cover] = planes[0];
  return {codes:[red,green,blue].map(value=>255*(isPage ? value : toCode(value))),cover,covers};
}
const apart = (one,other)=>Math.max(...one.map((value,i)=>Math.abs(value-other[i])));
/** Places all over the stage, none of them on a line between two dots. */
const places = Array.from({length:32*20},(_,i)=>[i%32*10+3.37,Math.floor(i/32)*10+4.61]);

/** What games erase with: a hole with a soft edge, one with four rims, a faint one, one that fades in from the side, a picture, and particles and the ribbon of a trail that show it. */
const erasers = {
  round(graphics) {
    const stops = [{offset:0,color:0,alpha:1},{offset:.77,color:0,alpha:.9},{offset:1,color:0,alpha:0}];
    graphics.beginRadialGradientFill(160,100,90,stops).drawCircle(160,100,90).beginFill(0).drawCircle(160,100,66);
  },
  rims(graphics) {
    for (const out of [36,27,18,9]) graphics.beginFill(0,.24).drawRoundRect(80-out,60-out,160+2*out,80+2*out,40+2*out,40+2*out);
    graphics.beginFill(0).drawRoundRect(80,60,160,80,36,36);
  },
  faint(graphics) {graphics.beginFill(0,.5).drawRect(60,40,200,120);},
  side(graphics) {graphics.beginLinearGradientFill(40,0,280,0,[{offset:0,color:0,alpha:0},{offset:1,color:0,alpha:1}]).drawRect(40,30,240,140);},
  picture() {}, sparks() {}, trail() {}
};
/** A veil in a group with one of them, over a ground. */
const scene = (ground,color,opacity,name,alpha=1)=>async({game,egret,eraser,add})=>{
  add(game.ui,graphics=>graphics.beginFill(ground).drawRect(0,0,320,200));
  const dim = add(game.ui,graphics=>graphics.beginFill(color,opacity).drawRect(0,0,320,200)), hole = add(dim,erasers[name]);
  dim.renderEffect = {colorMatrix:PLAIN};
  hole.sharedMaterial = eraser;
  hole.alpha = alpha;
  if (!['picture','sparks','trail'].includes(name)) return;
  const texture = await game.browser.loadTexture('assets/a.png');
  if (name==='picture') {
    const made = hole.addChild(new egret.Bitmap(texture));
    [made.x,made.y,made.scaleX,made.scaleY] = [60,20,2.5,2.5];
    made.sharedMaterial = eraser;
  } else if (name==='sparks') {
    const sparks = egret.createParticleEmitter({texture,rate:0,lifetime:100,speed:0,size:70,startAlpha:.9,endAlpha:.9,shape:{kind:'rectangle',width:240,height:140},blendMode:'erase'});
    hole.addChild(sparks.display);
    [sparks.x,sparks.y] = [160,100];
    sparks.burst(12);
    sparks.update(.01);
  } else {
    const trail = egret.createTrail2D({texture,lifetime:100,startWidth:110,endWidth:110,startAlpha:1,endAlpha:1,blendMode:'erase'});
    hole.addChild(trail.display);
    for (let x=30;x<=290;x+=20) trail.moveTo(x,100+20*Math.sin(x/40));
    trail.update(.01);
  }
};

test('what a player erases leaves the opacity that a fill of what is left has there',()=>{
  for (const mean of [0,.17,.5,.8,1]) for (const cover of [.25,.5,.72,1]) {
    assert.deepEqual([erasedInLight(mean,cover,0),erasedInLight(mean,cover,1)],[0,1]);
    let before = 0;
    for (let part=.1;part<1;part+=.1) {
      const taken = erasedInLight(mean,cover,part), left = opacityInLight(mean,cover)*(1-taken);
      assert.ok(Math.abs(left-opacityInLight(mean,cover*(1-part)))<1e-9&&taken>before,[mean,cover,part].join());
      before = taken;
    }
  }
  // A black veil lets more light through than the part that a page takes from it, and a white one less.
  assert.ok(erasedInLight(0,1,.5)<.25&&erasedInLight(1,1,.5)>.65);
  assert.equal(erasedInLight(.5,0,.3),.3);
});

test('what is left of a group under each kind of eraser covers as much in a player as a fill of what is left in a page',async()=>{
  for (const [color,opacity] of [[0x1d3532,.72],[0xffffff,1],[0,.5],[0x808080,1]]) for (const name of Object.keys(erasers)) for (const alpha of [1,.6]) {
    const build = scene(0x808080,color,opacity,name,alpha), label = [color.toString(16),opacity,name,alpha].join();
    const page = await still(build,{isRaw:true}), player = await still(build), mean = codes(color).reduce((sum,code)=>sum+code)/3;
    // A faint eraser takes parts of what its corners do, and particles lie over each other.
    const isPile = name==='sparks', far = (alpha===1 ? .04 : .08)*(isPile ? 1.4 : 1);
    // A fill whose colour is changed for the ground as well covers more, and what is left of it does.
    const [all] = seen(player,3.3,3.7,false).covers, more = all/opacityInLight(mean,opacity);
    let most = 0, before = 0, touched = 0;
    for (const [x,y] of places) {
      const [cover] = seen(page,x,y,true).covers, left = more*opacityInLight(mean,cover);
      most = Math.max(most,Math.abs(seen(player,x,y,false).covers[0]-left));
      // The same part taken from light.
      before = Math.max(before,Math.abs(all*cover/opacity-left));
      if (cover<.99*opacity) touched++;
    }
    assert.ok(touched>100,label);
    assert.ok(most<far,[label,most].join());
    if (mean<.2) assert.ok(before>.05&&most<(isPile ? .8 : .5)*before,[label,most,before].join());
  }
});

test('a fill in a group that is laid over the stage as it is looks as in a page over one ground, and comes near over more',async()=>{
  const build = (grounds,color,opacity,effect={colorMatrix:PLAIN})=>({game,add})=>{
    const width = 320/grounds.length;
    grounds.forEach((ground,i)=>add(game.ui,graphics=>graphics.beginFill(ground).drawRect(width*i,0,width,200)));
    add(game.ui,graphics=>graphics.beginFill(color,opacity).drawRect(0,0,320,200)).renderEffect = effect;
  };
  /** How far each of the grounds is from a page under the fill. */
  const off = async(grounds,...rest)=>{
    const page = await still(build(grounds,...rest),{isRaw:true}), player = await still(build(grounds,...rest));
    return grounds.map((_,i)=>[320/grounds.length*(i+.5)+.3,90.7]).map(([x,y])=>apart(seen(page,x,y,true).codes,seen(player,x,y,false).codes));
  };
  const blur = {blurRadius:2}, night = 0x203040, day = 0xe8e0c8, stripes = [0,0xffffff,0x404040,0xc0c0c0,0x808080,0xc03022,0x2f9e50,0x2447a5];
  for (const [color,opacity] of [[0x1d3532,.72],[0,.5],[0xffffff,.6],[0x24423f,.35]]) {
    const label = [color.toString(16),opacity].join(), mean = values=>values.reduce((sum,value)=>sum+value)/values.length;
    for (const ground of [night,0x808080,day,0xffffff]) assert.ok(Math.max(...await off([ground],color,opacity))<1,[label,ground.toString(16)].join());
    for (const grounds of [[night,day],[day,day,day,night],stripes]) {
      const near = mean(await off(grounds,color,opacity)), before = mean(await off(grounds,color,opacity,blur));
      assert.ok(near<=before+1&&near<10,[label,grounds.length,near,before].join());
    }
  }
  // Under black what is black stays black. A blur changes the edges of a fill and not what is under it, so in the group of
  // one a fill is converted for that as well.
  assert.ok((await off(stripes,0,.5))[0]<1.5);
  for (const ground of [night,day,0xffffff]) assert.ok(Math.max(...await off([ground],0x1d3532,.72,blur))<1,ground.toString(16));
});

test('what reaches beyond the stage is converted for what is under it on the stage, where alone a page shows it',async()=>{
  const far = async(build,points)=>{
    const page = await still(build,{isRaw:true}), player = await still(build);
    return Math.max(...points.map(([x,y])=>apart(seen(page,x,y,true).codes,seen(player,x,y,false).codes)));
  };
  // A dark panel with four rims that has its lower right corner on the stage, and a veil with a faint hole there.
  for (const effect of [undefined,{colorMatrix:PLAIN}]) assert.ok(await far(({game,add})=>{
    add(game.ui,graphics=>graphics.beginFill(0xffffff).drawRect(0,0,320,200));
    add(game.ui,graphics=>{
      for (const [out,alpha] of [[12,.12],[9,.12],[6,.12],[3,.12],[0,.5]]) graphics.beginFill(0x24423f,alpha).drawRect(-900-out,-600-out,1100+2*out,720+2*out);
    }).renderEffect = effect;
  },[[20.3,30.7],[150.3,90.7],[190.3,110.7]])<2);
  assert.ok(await far(({game,eraser,add})=>{
    add(game.ui,graphics=>graphics.beginFill(0xf0f0f0).drawRect(0,0,320,200));
    const dim = add(game.ui,graphics=>graphics.beginFill(0x1d3532,.72).drawRect(-400,-300,1200,900)), hole = add(dim,graphics=>graphics.beginFill(0,.5).drawRect(-900,-600,1100,720));
    [dim.renderEffect,hole.sharedMaterial] = [{colorMatrix:PLAIN},eraser];
  },[[20.3,30.7],[190.3,110.7],[290.3,150.7]])<4);
});

test('a hole in a veil looks in a player as in a page: bright in it, dim beside it, and near that where its edge is soft',async()=>{
  for (const [ground,far] of [[0x203040,1],[0x808080,4],[0xffffff,14]]) for (const name of ['round','rims','side','picture','sparks','trail']) {
    const build = scene(ground,0x1d3532,.72,name), page = await still(build,{isRaw:true}), player = await still(build);
    const beside = apart(seen(page,5.3,5.7,true).codes,seen(player,5.3,5.7,false).codes);
    // Particles that lie over each other are further off over white: each takes its part as if it were alone.
    const most = Math.min(far,beside+(name==='sparks'&&ground===0xffffff ? 9 : 5));
    for (const [x,y] of places) {
      const [wanted,shown] = [seen(page,x,y,true),seen(player,x,y,false)], [left] = wanted.covers;
      assert.ok(apart(wanted.codes,shown.codes)<(left<.001||left>.7199 ? 1 : most),[ground.toString(16),name,x,y,wanted.codes,shown.codes].join());
    }
  }
});

test('a frame at rest has the same draws and pictures again, and a player without such draws has none of them',async()=>{
  await using view = await open(scene(0x808080,0x1d3532,.72,'picture'));
  view.frame();view.frame();
  const first = view.frame(), next = view.frame(), wiping = ({commands,materials})=>commands.filter(({kind,materialIndex})=>kind!=='barrier'&&materials[materialIndex].blend==='erase');
  assert.equal(wiping(first).length,1);
  assert.equal(wiping(next)[0],wiping(first)[0]);
  const sourceOf = frame=>frame.pages[frame.regions[wiping(frame)[0].regionIndex].pageIndex].source;
  assert.equal(sourceOf(next),sourceOf(first));
  // Its dots take away what a page does already, so the player gets them as they are.
  assert.ok(isWipe(sourceOf(first)));
  const given = view.session.currentPages().find(({source})=>source===sourceOf(first));
  assert.deepEqual(given.pixels(),copyImageData2DPixels(sourceOf(first)));
  assert.deepEqual([sourceOf(first).width,sourceOf(first).height],[64,64]);
  const old = await still(scene(0x808080,0x1d3532,.72,'round'),{isOld:true});
  assert.equal(wiping(old).length,0);
  assert.ok(seen(old,160.3,100.7,false).covers[0]>.7);
});

test('what is drawn over a hole is told with the ground that shows through it, and beside it with the veil',async()=>{
  for (const [x,ground] of [[145,0xe8e0c8],[4,undefined]]) {
    const build = async all=>{
      await scene(0xe8e0c8,0x080a1a,.9,'faint')(all);
      all.add(all.game.ui.getChildAt(1),undefined);
      // The hole of this one takes all, and a pale fill lies over it.
      const {game,add,eraser} = all, dim = add(game.ui,graphics=>graphics.beginFill(0x080a1a,.9).drawRect(0,0,320,200)), hole = add(dim,erasers.rims);
      dim.renderEffect = {colorMatrix:PLAIN};
      hole.sharedMaterial = eraser;
      game.ui.getChildAt(1).visible = false;
      add(game.ui,graphics=>graphics.beginFill(0x5b8db8,.5).drawRect(x,90,24,24));
    };
    const page = await still(build,{isRaw:true}), player = await still(build), at = [x+12.3,101.7];
    if (ground!==undefined) assert.ok(apart(seen(page,...at,true).codes,codes(ground).map((code,i)=>127.5*(code+codes(0x5b8db8)[i])))<1e-3);
    // The veil under the other one is not quite as in a page, and the fill is as right as what is under it.
    assert.ok(apart(seen(page,...at,true).codes,seen(player,...at,false).codes)<(ground===undefined ? 12 : 2),
      [x,seen(page,...at,true).codes,seen(player,...at,false).codes].join());
  }
});

test('over a world the stage is a group of its own, and what erases from it is told as in one',async()=>{
  const build = ({game,eraser,add})=>{
    add(game.ui,graphics=>graphics.beginFill(0x1d3532,.72).drawRect(0,0,320,200));
    add(game.ui,erasers.faint).sharedMaterial = eraser;
  };
  const raw = {...await still(build,{isRaw:true}),clearAlpha:0,outputAlpha:'premultiplied'}, {commands,materials} = raw;
  // On a stage that nothing is under, what erases was made the background. It erases again here.
  const [veil,hole] = commands.filter(({kind})=>kind!=='barrier'), frame = ()=>({...raw,commands:[...commands],
    materials:materials.map((material,i)=>i===hole.materialIndex ? {...material,blend:'erase',light:[1,1,1,1]} : material)});
  assert.notEqual(veil.materialIndex,hole.materialIndex);
  const blend = wingBlend(true,true), mean = codes(0x1d3532).reduce((sum,code)=>sum+code)/3, coverOf = frame=>seen(frame,160.3,100.7,false).cover;
  // Shapes are known once they come again.
  blend(frame());
  assert.ok(Math.abs(seen(frame(),160.3,100.7,true).cover-.36)<1e-6);
  assert.ok(Math.abs(coverOf(blend(frame()))-opacityInLight(mean,.36))<.02,String(coverOf(blend(frame()))));
  // A player that has no such draws gets this one as it is, and leaves it out.
  assert.equal(wingBlend(true)(frame()).commands.at(-1),hole);
  // All that is in that group is one draw each, as in others. What is drawn after it has two over the world.
  const blends = frame=>frame.commands.map(({kind,materialIndex})=>kind==='barrier' ? kind : frame.materials[materialIndex].blend);
  assert.deepEqual(blends(blend(frame())),['normal','erase']);
  assert.deepEqual(blends(blend({...frame(),commands:[...commands,{...veil}]})),['normal','erase','multiply-factor','add-accumulate']);
});

test('what covers a part, what adds light and what erases are all converted in one group, each for what the others left',async()=>{
  const ground = 0xd8c8a0, veil = 0x1d3532, panel = 0x203040, pale = 0x5b8db8, glow = 0x5a3c1e;
  const build = ({game,egret,eraser,add})=>{
    const light = egret.createSharedMaterial2D({filter:'linear-srgb',blend:'add-accumulate'});
    const box = (layer,color,opacity,x,y,width,height)=>add(layer,graphics=>graphics.beginFill(color,opacity).drawRect(x,y,width,height));
    box(game.ui,ground,1,0,0,320,200);
    const group = box(game.ui,veil,.72,0,0,320,200);
    group.renderEffect = {colorMatrix:PLAIN};
    box(group,panel,1,210,10,100,180);
    // One takes a half of the veil, and one all of the panel at its lower end.
    box(group,0,.5,10,10,90,180).sharedMaterial = eraser;
    box(group,0,1,210,110,100,80).sharedMaterial = eraser;
    for (const x of [20,120]) box(group,pale,.5,x,30,60,60);
    for (const y of [20,120]) box(group,glow,1,220,y,80,60).sharedMaterial = light;
  };
  const page = await still(build,{isRaw:true}), player = await still(build);
  // Each place, how far a player may be from a page there, and how far it is with the numbers of the page. What is left of
  // a veil has one opacity for its three codes.
  for (const [name,x,y,limit,before] of [
    ['the veil',110.3,150.7,1.5,30],['what is left of it',50.3,150.7,4.5,25],['a fill over that',50.3,60.7,3,20],['a fill over the veil',150.3,60.7,1.5,15],
    ['a glow over the panel',260.3,50.7,5,10],['the hole in the panel',214.3,150.7,.01,0],['a glow in it',260.3,150.7,.01,0]]) {
    const wanted = seen(page,x,y,true).codes, off = apart(wanted,seen(player,x,y,false).codes), raw = apart(wanted,seen(page,x,y,false).codes);
    assert.ok(off<limit&&raw>=before,[name,off,raw].join());
  }
  // Nothing of the group is under the glow in the hole, so it covers like any fill, as it was drawn.
  const glows = ({commands,materials})=>commands.filter(({kind,materialIndex})=>kind!=='barrier'&&materials[materialIndex].blend==='add-accumulate').map(({fillColor})=>fillColor);
  assert.deepEqual(glows(page),[glow,glow]);
  assert.equal(glows(player).at(-1),glow);
  assert.notEqual(glows(player)[0],glow);
});

test('what is in a group is told with what was erased from it, its matrix and its mask',async()=>{
  const ground = codes(0xd8c8a0), own = codes(0x203040), turned = [-1,0,0,0,255, 0,-1,0,0,255, 0,0,-1,0,255, 0,0,0,1,0];
  const build = async({game,egret,eraser,add})=>{
    const texture = await game.browser.loadTexture('assets/a.png');
    const box = (layer,color,opacity,x,y,width,height)=>add(layer,graphics=>graphics.beginFill(color,opacity).drawRect(x,y,width,height));
    box(game.ui,0xd8c8a0,1,0,0,320,200);
    const group = box(game.ui,0x203040,1,0,0,160,200);
    group.renderEffect = {colorMatrix:turned};
    box(group,0,.5,0,0,80,100).sharedMaterial = eraser;
    box(group,0,1,80,0,80,100).sharedMaterial = eraser;
    box(group,0xffffff,.5,0,0,160,200);
    // A mask shows a corner of this one, and what erases from it goes far beyond that.
    const masked = box(game.ui,0x203040,.8,160,0,160,200);
    masked.renderEffect = {alphaMask:new egret.Bitmap(texture),maskRect:{x:160,y:0,width:32,height:32}};
    box(masked,0,.5,160,0,160,200).sharedMaterial = eraser;
    box(game.ui,0,.5,0,0,320,200);
  };
  const frame = await still(build,{isRaw:true}), drawn = frame.commands.filter(({kind})=>kind!=='barrier'), last = drawn.at(-1);
  const [inner] = drawn.filter(({kind,opacity,fillAlpha,fillColor})=>kind==='rect'&&fillColor===0xffffff&&opacity*fillAlpha===.5);
  const at = (command,x,y)=>groundsOf(frame,each=>each===command ? {kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:x-2,ty:y-2},rect:{x:0,y:0,width:4,height:4},clips:[]} : undefined,toCode,true).get(command);
  // Shapes are known once they come again.
  at(last,1,1);
  const near = (found,wanted)=>assert.ok(apart(found.codes,wanted)<.01,[found.codes,wanted].join(' ')), mixed = (one,other,part)=>one.map((code,i)=>code*(1-part)+other[i]*part);
  // In the group its colours are those that were drawn, and the ground shows through what was erased.
  for (const [x,y,left] of [[40,50,.5],[120,50,0],[40,150,1]]) {
    const found = at(inner,x,y);
    near(found,mixed(ground,own,left));
  }
  // Once it is done they are those that its matrix makes, with the pale fill that came last in it.
  const pale = left=>{
    const cover = .5+left/2, colour = own.map(code=>(.5+code*left/2)/cover);
    return mixed(ground,colour.map(code=>1-code),cover);
  };
  for (const [x,y,left] of [[40,50,.5],[120,50,0],[40,150,1]]) near(at(last,x,y),pale(left));
  const [wide] = drawn.filter(({materialIndex,matrix,rect})=>frame.materials[materialIndex].blend==='erase'&&rect?.width===160&&matrix.tx+rect.x===160);
  const held = groundsOf(frame,each=>each===wide ? wide : undefined,toCode,true).get(wide);
  near(held,own);
  assert.ok(Math.abs(held.cover-.8)<1e-6&&Math.abs(held.under-ground.reduce((sum,code)=>sum+code)/3)<.01,[held.cover,held.under].join());
});

test('light in a group is added where something solid is left under it, and covers like a picture over a hole',async()=>{
  const build = ({game,egret,eraser,add})=>{
    const box = (layer,color,x,y,width,height)=>add(layer,graphics=>graphics.beginFill(color).drawRect(x,y,width,height));
    box(game.ui,0xd8c8a0,0,0,320,200);
    const group = box(game.ui,0x203040,0,0,320,200);
    group.renderEffect = {colorMatrix:PLAIN};
    add(group,graphics=>graphics.beginFill(0).drawRoundRect(200,60,80,80,20,20)).sharedMaterial = eraser;
    box(group,0x5a3c1e,20,80,280,40).sharedMaterial = egret.createSharedMaterial2D({filter:'linear-srgb',blend:'add-accumulate'});
  };
  const page = await still(build,{isRaw:true}), player = await still(build), at = (x,y=100.7)=>[seen(page,x,y,true).codes,seen(player,x,y,false).codes];
  // It lies over the panel on one side of the hole, over nothing in it, and beside the light there is what was there.
  for (const [x,y,limit] of [[60.3,100.7,5],[180.3,100.7,5],[240.3,100.7,.01],[240.3,70.7,.01],[60.3,70.7,.01]]) assert.ok(apart(...at(x,y))<limit,[x,y,...at(x,y)].join());
  // What erases is no ground itself. One that is new with every frame, as particles are, leaves a hole as well.
  const [light] = page.commands.filter(({kind,materialIndex})=>kind!=='barrier'&&page.materials[materialIndex].blend==='add-accumulate');
  for (const geometries of [page.geometries,page.geometries.map(mesh=>({...mesh}))]) {
    const {solid,open} = groundsOf({...page,geometries},command=>command===light ? command : undefined,toCode,true).get(light);
    assert.deepEqual([solid,...open],[{left:20,top:80,right:200,bottom:120},{left:200,top:80,right:300,bottom:120}]);
  }
  // A player without such draws leaves the panel whole, and so does what erases nothing.
  const isOpen = (frame,erases)=>groundsOf(frame,command=>command===light ? command : undefined,toCode,erases).get(light).open!==undefined;
  const faint = {...page,commands:page.commands.map(command=>page.materials[command.materialIndex]?.blend==='erase' ? {...command,opacity:0} : command)};
  assert.deepEqual([isOpen(page,true),isOpen(page,false),isOpen(faint,true)],[true,false,false]);
});
