// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test,{mock} from 'node:test';
import {DisplayObjectContainer,Shape,createEngine,createImageData2D} from '@egret/engine';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {SHADER_SCREEN_COPIES} from '../scene/project-shaders.mjs';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {wingFrames} from './wing-frame.mjs';

/** A picture whose red tells the column of a pixel and whose green tells its row. */
const chart = (width,height) => createImageData2D({width,height,
  pixels:Uint8Array.from({length:width*height*4},(_,i)=>[i/4%width,Math.floor(i/4/width),0,255][i%4])});

/** A game in a session of its own. `isOld` is for a player that has no draws that erase from a group. */
async function open(build,size=[4,4],{isOld=false,...options}={}) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,setup:game=>build({game,egret,ui:egret.createSkinUi(game)})});
  });
  host.images.decode = async()=>chart(...size);
  draws(host);
  if (isOld) host.sharedGameCapabilities = host.sharedGameCapabilities.filter(name=>name!=='ui.groupErase');
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,{...renderer,groupErase:!isOld});return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}

/** What a mesh shows at the middle of each unit of a rectangle, as the column and the row of its picture. */
function shown(frame,{width,height}) {
  const seen = new Map();
  for (const {kind,geometryIndex,regionIndex,matrix} of frame.commands) {
    if (kind!=='mesh'||frame.pages[frame.regions[regionIndex].pageIndex].builtin!==undefined) continue;
    const {positions:p,uvs,indices} = frame.geometries[geometryIndex], {packed} = frame.regions[regionIndex];
    const {source} = frame.pages[frame.regions[regionIndex].pageIndex];
    const at = i => [matrix.a*p[2*i]+matrix.tx,matrix.d*p[2*i+1]+matrix.ty,packed.x+uvs[2*i]*packed.width,packed.y+uvs[2*i+1]*packed.height];
    for (let i=0;i<indices.length;i+=3) {
      const [a,b,c] = [0,1,2].map(j=>at(indices[i+j])), area = (b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
      for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
        // A little beside the middle, so that no point lies on the side that two triangles share.
        const px = x+.5+1/64, py = y+.5+1/128;
        const u = ((b[0]-px)*(c[1]-py)-(c[0]-px)*(b[1]-py))/area, v = ((c[0]-px)*(a[1]-py)-(a[0]-px)*(c[1]-py))/area, w = 1-u-v;
        if (Math.min(u,v,w)<0) continue;
        const [s,t] = [2,3].map(axis=>Math.floor(u*a[axis]+v*b[axis]+w*c[axis])), key = x+','+y;
        assert.ok(!seen.has(key),'drawn twice: '+key);
        seen.set(key,[s,t,source.width,source.height]);
      }
    }
  }
  return seen;
}

test('a picture that repeats over a part is drawn as pieces of it, or from a page with many of it',async()=>{
  // Six copies of it are pieces; more than 32 are a page of up to 1024 pixels, which is as large as the part shows of it.
  for (const [width,height,drawnFrom] of [[10,6,'4x4'],[40,30,'40x32']]) {
    await using view = await open(async({ui})=>{
      await ui.load(['assets/a.png']);
      ui.picture({in:ui.screen(),x:0,y:0,width,height,picture:'assets/a.png',fill:'repeat'});
    });
    const frame = view.frame(), seen = shown(frame,{width,height});
    assert.equal(seen.size,width*height);
    const pages = new Set();
    for (const [key,[s,t,wide,high]] of seen) {
      const [x,y] = key.split(',').map(Number);
      assert.deepEqual([s%4,t%4],[x%4,y%4],key);
      pages.add(wide+'x'+high);
    }
    assert.deepEqual([...pages],[drawnFrom]);
    // A frame at rest keeps what was cut.
    assert.ok(view.frame().geometries.every(mesh=>frame.geometries.includes(mesh)));
  }
});

test('pictures that a game makes itself reach the player, with a blend that draws the same',async()=>{
  await using view = await open(async({game,egret})=>{
    const {Bitmap,Mesh2D,createAssetRef,createAssetType,createTexture,isTexture,createSharedMaterial2D,createTexturedGeometry2D} = egret;
    const type = createAssetType('chart',isTexture);
    game.browser.engine.assets.register(type,{load:async()=>createTexture(chart(2,2)),dispose:texture=>texture.dispose()});
    const texture = await game.browser.engine.assets.acquire(createAssetRef(type,'own'));
    const add = (blend,options={}) => {
      const bitmap = new Bitmap(texture);
      bitmap.sharedMaterial = createSharedMaterial2D({blend,...options});
      game.browser.stage.addChild(bitmap);
    };
    add('add-preserve');add('erase');add('normal',{filter:'linear-srgb'});add('normal',{filter:'linear',mipmapFilter:'linear'});
    game.browser.stage.addChild(new Mesh2D(texture,createTexturedGeometry2D({positions:Float32Array.of(0,0,8,0,0,8),
      uvs:Float32Array.of(0,0,1,0,0,1),lightColors:new Float32Array(12).fill(1),indices:Uint16Array.of(0,1,2)})));
  });
  const frame = view.frame(), drawn = frame.commands.filter(({kind})=>kind!=='barrier').map(({materialIndex})=>frame.materials[materialIndex]);
  assert.deepEqual(drawn.map(({blend,light})=>[blend,...light]),
    [['add-accumulate',1,1,1,1],['normal',0,0,0,1],['normal',1,1,1,1],['normal',1,1,1,1],['normal',1,1,1,1]]);
  assert.ok(drawn.every(({filter,mipmapFilter='none'})=>['linear','nearest'].includes(filter)&&mipmapFilter==='none'));
  assert.deepEqual(view.session.adaptations,[]);
  assert.ok(view.session.currentPages().some(({source})=>source.width===2));
});

test('what is erased from the stage shows the background of the game',async()=>{
  await using view = await open(async({game,ui,egret:{Shape}})=>{
    await ui.load(['assets/a.png']);
    ui.picture({in:ui.screen(),picture:'assets/a.png',blend:'erase',alpha:.5});
    const shape = new Shape();
    shape.graphics.beginFill(0xffffff).drawRect(0,0,20,20).endFill();
    shape.blendMode = 'erase';
    game.browser.stage.addChild(shape);
  },undefined,{background:0x0a80ff});
  const light = [10,128,255].map(code=>code/255<=.04045 ? code/255/12.92 : ((code/255+.055)/1.055)**2.4);
  const frame = view.frame(), drawn = frame.commands.filter(({kind})=>kind!=='barrier').map(({materialIndex})=>frame.materials[materialIndex]);
  assert.equal(drawn.length,2);
  // Both tints alike give all of a picture that colour, whatever its own is, and leave it the alpha it has.
  for (const {blend,light:bright,dark} of drawn) {
    assert.equal(blend,'normal');
    for (const [i,value] of light.entries()) assert.ok(Math.abs(bright[i]-value)<1e-9&&Math.abs(dark[i]-value)<1e-9,String([bright,dark]));
    assert.equal(bright[3],1);
  }
  assert.deepEqual(view.session.adaptations,[]);
});

/** What a frame draws, as the blend of each draw and how deep it is in groups. */
function blends({commands,materials}) {
  const list = [];
  let depth = 0;
  for (const {kind,reason,materialIndex} of commands) {
    if (kind!=='barrier') list.push([materials[materialIndex].blend,depth]);
    depth += (reason==='effect-enter')-(reason==='effect-exit');
  }
  return list;
}

test('what erases in the group of an effect takes away from it, and on the stage it shows the background',async()=>{
  const told = [];
  const build = async({game,ui,egret:{Bitmap,createSharedMaterial2D}})=>{
    await ui.load(['assets/a.png']);
    const box = ui.box({in:ui.screen(),x:0,y:0,width:40,height:40}), erase = createSharedMaterial2D({blend:'erase',light:[.5,.25,1,.75]});
    const texture = await game.browser.loadTexture('assets/a.png'), hole = parent=>{
      const made = parent.addChild(new Bitmap(texture));
      made.sharedMaterial = erase;
    };
    ui.picture({in:box,picture:'assets/a.png'});
    hole(box);
    // One that repeats, which is drawn in pieces.
    ui.picture({in:box,x:4,width:10,height:6,picture:'assets/a.png',fill:'repeat',blend:'erase'});
    box.renderEffect = {blurRadius:2};
    hole(game.browser.stage);
  };
  const options = {background:0x0a80ff,onWarning:({code,message})=>told.push([code,message])};
  await using view = await open(build,undefined,options);
  const frame = view.frame(), drawn = frame.commands.filter(({kind})=>kind!=='barrier');
  assert.deepEqual(blends(frame),[['normal',1],['erase',1],['erase',1],['normal',0]]);
  // Its alpha is all that counts. The one with the same material on the stage has the colour of the background.
  const [,hole,pieces,bare] = drawn.map(({materialIndex})=>frame.materials[materialIndex]);
  assert.deepEqual([hole.light,hole.dark],[[1,1,1,.75],[0,0,0]]);
  assert.deepEqual([pieces.addressU,pieces.addressV,pieces.light],['clamp-to-edge','clamp-to-edge',[1,1,1,1]]);
  assert.equal(frame.geometries[drawn[2].geometryIndex].triangleCount>=12,true);
  assert.ok(bare.light[2]>.99&&bare.dark[2]>.99&&bare.light[3]===.75);
  // It is the same draw in the next frame, so that the encoder keeps what it made of it.
  const next = view.frame();
  assert.deepEqual([next.commands.includes(drawn[1]),next.materials.includes(hole)],[true,true]);
  assert.deepEqual([view.session.adaptations,told],[[],[]]);

  await using old = await open(build,undefined,{...options,isOld:true});
  assert.deepEqual([blends(old.frame()),blends(old.frame())],[[['normal',1],['normal',0]],[['normal',1],['normal',0]]]);
  assert.deepEqual(old.session.adaptations,['2d-erase-not-drawn']);
  assert.deepEqual(told,[['2d-erase-not-drawn','What erases a part of a node with an effect, or of what lies over a world, is not drawn by this native player.']]);
});

test('what erases over a world does so in a group of all that was drawn before it',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), view = {width:80,height:80,clearAlpha:0};
  const add = (blend,parent=engine.stage,color=0x3366cc) => {
    const shape = new Shape();
    shape.graphics.beginFill(color,.5).drawRect(10*parent.numChildren,0,30,30).endFill();
    shape.blendMode = blend;
    parent.addChild(shape);
    return shape;
  };
  const told = [];
  function draws(captured,sharedGameCapabilities=['ui.groupErase']) {
    const frames = wingFrames({sharedGameCapabilities,scope:engine.createScope(),views:{frame:view}},{report:name=>told.push(name),currentPages:()=>[],publish(){}});
    frames.begin({...captured,commands:[]});
    const frame = frames.draw(1,()=>captured);
    encodeProjectFrame(frame,1,new Map(),{...renderer,groupErase:sharedGameCapabilities.length>0});
    return blends(frame);
  }
  const box = new DisplayObjectContainer();
  add('normal');
  engine.stage.addChild(box);
  add('normal',box);
  box.renderEffect = {blurRadius:1};
  const eraser = add('erase');
  add('normal');
  assert.deepEqual(draws(engine.captureSharedFrame(view)),[['normal',1],['normal',2],['erase',1],['normal',0]]);
  assert.deepEqual(told,[]);
  assert.deepEqual(draws(engine.captureSharedFrame(view),[]),[['normal',0],['normal',1],['normal',0]]);
  assert.deepEqual(told.splice(0),['2d-erase-not-drawn']);
  // A player has four groups one in the other at most, and eight in a frame. Then the rest is drawn, and this is told.
  let inner = box;
  for (let i=0;i<3;i++) {
    const next = new DisplayObjectContainer();
    inner.addChild(next);
    next.renderEffect = {blurRadius:1};
    add('normal',inner = next);
  }
  assert.deepEqual(draws(engine.captureSharedFrame(view)).map(([blend])=>blend),Array(6).fill('normal'));
  assert.deepEqual(told.splice(0),['2d-effect-limit']);
  // Below the last one that erases there is nothing to set apart.
  eraser.parent.addChildAt(eraser,0);
  assert.deepEqual(draws(engine.captureSharedFrame(view)).slice(0,3),[['erase',1],['normal',0],['normal',1]]);
  assert.deepEqual(told,[]);
  await engine.dispose();
});

test('a frame with more effects than a player draws keeps the masks, and the bounds of one that it leaves out',async()=>{
  const told = [];
  await using view = await open(async({ui,egret:{Shape}})=>{
    await ui.load(['assets/a.png']);
    const page = ui.box({in:ui.screen(),x:10,y:20,width:200,height:100,clip:true});
    page.renderEffect = {colorMatrix:[.3,.6,.1,0,0,.3,.6,.1,0,0,.3,.6,.1,0,0,0,0,0,1,0]};
    for (let i=0;i<9;i++) {
      const face = ui.box({in:page,x:i*20,y:0,width:16,height:16}), round = new Shape();
      ui.picture({in:face,width:16,height:16,picture:'assets/a.png'});
      round.graphics.beginFill(0xffffff).drawCircle(8,8,6).endFill();
      face.addChild(round);
      face.mask = round;
    }
  },undefined,{onWarning:warning=>told.push(warning)});
  const place = clips => clips.map(({matrix,rect})=>[matrix.tx+rect.x,matrix.ty+rect.y,rect.width,rect.height].map(Math.round));
  const {commands} = view.frame(), groups = commands.filter(({reason})=>reason==='effect-enter');
  // Nine masks and the matrix of the page around them are ten. The matrix goes, and the last mask.
  assert.equal(groups.length,8);
  assert.ok(groups.every(({effect})=>effect.maskRect!==undefined&&effect.colorMatrix===undefined));
  // What the page cut off is still cut off, in the groups that are left and beside them.
  for (const {effect} of groups) assert.deepEqual(place(effect.clips),[[10,20,200,100]]);
  const faces = commands.filter(({kind})=>kind==='image');
  assert.equal(faces.length,9);
  assert.deepEqual(faces.slice(0,8).flatMap(({clips})=>place(clips)),[]);
  const [,bounds] = place(faces[8].clips);
  assert.deepEqual(place(faces[8].clips)[0],[10,20,200,100]);
  assert.ok(bounds[0]<=172&&bounds[0]+bounds[2]>=184&&bounds[2]<=16,String(bounds));
  assert.deepEqual(view.session.adaptations,['2d-effect-limit']);
  view.frame();
  assert.deepEqual(told.map(({code,usage})=>[code,usage.refusedFrames]),[['2d-effect-limit',0]]);
  assert.match(told[0].message,/more than 8 nodes with effects/);
});

test('the numbers of a mesh reach the player as the engine has them, in typed arrays that are made once',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}});
  const view = {width:80,height:80}, shape = new Shape();
  const frames = wingFrames({scope:engine.createScope(),views:{frame:view}},{report(){},currentPages:()=>[],publish(){}});
  shape.graphics.beginFill(0x3366cc,.5).drawCircle(40,40,30).endFill();
  engine.stage.addChild(shape);
  const captured = engine.captureSharedFrame(view), [mesh] = captured.geometries;
  const {geometries:[drawn]} = frames.draw(1,()=>captured);
  assert.ok(mesh.vertexCount>8);
  // Nothing tints it.
  assert.ok(mesh.darkColors.every(value=>value===0));
  assert.equal(drawn.darkColors,undefined);
  for (const name of ['positions','uvs','lightColors','indices']) {
    // Frozen lists, which the engine makes when they are asked for, took most of a frame in a player without a compiler.
    assert.ok(ArrayBuffer.isView(drawn[name]),name);
    assert.deepEqual([...drawn[name]],[...mesh[name]],name);
  }
  assert.deepEqual([drawn.vertexCount,drawn.indexCount,drawn.triangleCount],[mesh.vertexCount,mesh.indexCount,mesh.triangleCount]);
  shape.x = 4;
  const moved = engine.captureSharedFrame(view);
  assert.notEqual(moved,captured);
  assert.equal(frames.draw(2,()=>moved).geometries[0],drawn);
  await engine.dispose();
});

test('a page of the player is given back by a picture that is not drawn any more, when another needs it',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), scope = engine.createScope();
  const pages = new Set(), list = () => {table = [...pages].map(source=>({source,width:source.width,height:source.height}));};
  let table = [];
  const frame = {width:1,height:1}, frames = wingFrames({scope,views:{frame}},{report(){},currentPages:()=>table,publish(source){
    if (pages.size===3) return undefined;
    pages.add(source);list();
    return {release(){pages.delete(source);list();}};
  }});
  const [a,b,c,d] = Array.from({length:4},()=>chart(1,1)), told = [];
  frames.onWarning = ({code,message,usage,cause}) => told.push([code,message,usage.refusedFrames,cause.cause.message]);
  let tick = 0;
  const showing = (...sources) => ({...frame,materials:[],commands:[],geometries:[],regions:[],pages:sources.map(source=>({source}))});
  const draw = (...sources) => frames.draw(++tick,()=>showing(...sources));
  frames.begin(showing());
  assert.deepEqual(draw(a,b,c,d),showing());
  told.pop();
  draw(a,b,c);
  draw(a,c);
  draw(a,c,d);
  assert.deepEqual([a,b,c,d].map(source=>pages.has(source)),[true,false,true,true]);
  // The last frame stays, and the game goes on behind it.
  assert.deepEqual(draw(a,b,c,d).pages.map(({source})=>source),[a,c,d]);
  assert.equal(frames.usage().refusedFrames,2);
  assert.match(told.shift().join(),/^FRAME_IMAGE_BUDGET,A frame held more images than a frame may, .* until one fits\.,2,This frame shows more pictures than a native player holds/);
  assert.equal(told.length,0);
  scope.dispose();
  assert.equal(pages.size,0);
  await engine.dispose();
});

test('what the loaders give takes the place of pictures that are not drawn any more, also while the stage rests',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), scope = engine.createScope();
  // Pages are told by their size alone here: 4 MiB each.
  const page = () => ({width:1024,height:1024}), own = Array.from({length:3},page), pages = new Set(), list = () => {
    table = [...pages].map(source=>({source,...source}));
  };
  let table = [];
  const frame = {width:1,height:1}, frames = wingFrames({scope,views:{frame}},{report(){},currentPages:()=>table,publish(source){
    pages.add(source);list();
    return {release(){pages.delete(source);list();}};
  }});
  let tick = 0;
  const showing = (...sources) => ({...frame,materials:[],commands:[],geometries:[],regions:[],pages:sources.map(source=>({source}))});
  frames.begin(showing());
  frames.draw(++tick,()=>showing(...own));
  const still = showing(own[0]);
  frames.draw(++tick,()=>still);
  assert.equal(pages.size,3);
  // Fourteen more are 68 MiB with these three, and the player holds 64.
  for (let i=0;i<14;i++) pages.add(page());
  list();
  frames.draw(++tick,()=>still);
  assert.equal(pages.size,16);
  assert.equal(own.filter(source=>pages.has(source)).length,2);
  assert.ok(pages.has(own[0]));
  assert.equal(frames.usage().refusedFrames,0);
  // Now the loaders alone give as much as it holds. The picture that is shown goes to it all the same, and one that is not waits.
  pages.add(page()).add(page());
  list();
  assert.deepEqual(frames.draw(++tick,()=>still).pages,[{source:own[0]}]);
  assert.equal(pages.size,17);
  const held = frames.hold();
  assert.equal(held.length,16);
  assert.ok(held.some(({source})=>source===own[0]));
  assert.equal(frames.usage().refusedFrames,0);
  scope.dispose();
  await engine.dispose();
});

test('a game hears once how often the encoder copies the screen in a frame for its custom shaders',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), scope = engine.createScope();
  const frames = wingFrames({scope,views:{frame:{width:1,height:1}}},{report(){},currentPages:()=>[],publish(){}}), told = [];
  frames.onWarning = ({code,message}) => told.push([code,Number(message.match(/ (\d+) times at most/)[1]),message.includes('ripples reads the last copy')]);
  frames.unshaded('copies','ripples');
  frames.unshaded('copies','ripples');
  assert.deepEqual(told,[['2d-custom-shader-copies',SHADER_SCREEN_COPIES,true]]);
  await engine.dispose();
});

test('a player that has no room for all pages has those of the frame and of the world, then the ones drawn last',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), scope = engine.createScope();
  // A letter for each page of 16 MiB. The player holds four.
  const pages = Object.fromEntries(Array.from('abcdefg',name=>[name,{name,width:2048,height:2048}]));
  for (const page of Object.values(pages)) page.source = page;
  const {a,b,c,d,e,f,g} = pages;
  let table = [a,b,c,d,e,f], tick = 0;
  const size = {width:1,height:1}, frames = wingFrames({scope,views:{frame:size}},{report(){},currentPages:()=>table,publish(){}}), told = [];
  frames.onWarning = ({code}) => told.push(code);
  const showing = (...sources) => ({...size,materials:[],commands:[],geometries:[],regions:[],pages:sources.map(source=>({source}))});
  const draw = (...sources) => {
    const drawn = frames.draw(++tick,()=>showing(...sources)).pages.map(({source})=>source.name).join('');
    return drawn+' of '+frames.hold().map(({name})=>name).join('');
  };
  frames.begin(showing());
  assert.equal(frames.hold().length,4,'as many as there is room for, before anything is drawn');
  assert.equal(draw(e),'e of abce');
  assert.equal(draw(f,e),'fe of abef');
  assert.equal(draw(d),'d of adef');
  const held = frames.hold();
  assert.equal(draw(e),'e of adef');
  assert.equal(frames.hold(),held,'the same pages are the same list, which a player need not look through');
  assert.equal(draw(a,b,c,d),'abcd of abcd');
  // Five are more than it holds at once. The last frame stays, as in a page.
  assert.equal(draw(a,b,c,d,e),'abcd of abcd');
  assert.deepEqual(told,['FRAME_IMAGE_BUDGET']);
  // Nobody tells here what a world draws, so its pages always have their room.
  assert.equal(draw(a,b),'ab of abcd');
  table = [a,b,c,{...d,worldColor:true},{...e,worldData:true}];
  assert.equal(draw(a),'a of abde');
  assert.equal(draw(a,b,c),'a of abde');
  // The world takes more before the next frame, when a player that has lost its graphics asks for all of them again.
  assert.equal(draw(a,b),'ab of abde');
  table = [...table,{...g,worldColor:true}];
  assert.deepEqual(frames.hold().map(({name})=>name),['a','d','e','g']);
  assert.equal(draw(b),'b of bdeg');
  scope.dispose();
  await engine.dispose();
});

test('a frame with too many effects keeps the groups that something is erased from, and erases nothing without its group',async()=>{
  const told = [], groupsOf = ({commands})=>commands.filter(({reason})=>reason==='effect-enter').length;
  const build = (count,erasing) => ({ui,egret:{Shape}})=>{
    for (let i=0;i<count;i++) {
      const box = ui.box({in:ui.screen(),x:20*i,y:0,width:16,height:16});
      ui.shape({in:box,width:16,height:16,color:0x3366cc});
      box.renderEffect = {};
      if (!erasing.includes(i)) continue;
      const hole = new Shape();
      hole.graphics.beginFill(0).drawCircle(8,8,4).endFill();
      hole.blendMode = 'erase';
      box.addChild(hole);
    }
  };
  // The last ones go first, but for those that erase.
  await using some = await open(build(10,[8,9]),undefined,{onWarning:({code,message})=>told.push([code,message])});
  const frame = some.frame();
  assert.equal(groupsOf(frame),8);
  assert.deepEqual(blends(frame).map(([blend,depth])=>blend[0]+depth).join(' '),'n1 n1 n1 n1 n1 n1 n0 n0 n1 e1 n1 e1');
  assert.deepEqual(told.map(([code])=>code),['2d-effect-limit']);
  await using all = await open(build(10,[0,1,2,3,4,5,6,7,8,9]));
  assert.equal(blends(all.frame()).map(([blend,depth])=>blend[0]+depth).join(' '),'n1 e1 '.repeat(8)+'n0 n0');
});

/** The corners of all triangles in the order in which they are drawn, each with its place and its colour. */
function corners(frame) {
  const list = [];
  for (const {kind,geometryIndex,materialIndex,matrix} of frame.commands) if (kind==='mesh') {
    const {positions:p,lightColors,indices} = frame.geometries[geometryIndex], {light} = frame.materials[materialIndex];
    for (const i of indices) list.push([p[2*i]+matrix.tx,p[2*i+1]+matrix.ty,...light.map((value,j)=>Math.fround(value*lightColors[4*i+j]))]);
  }
  return list;
}

test('a frame that is too large for the packet with a colour at every corner has it once for each run of triangles',async()=>{
  // Three discs of one colour each and a box that goes from one colour to another, all in one mesh.
  const colors = [[1,0,0,1],[0,.5,0,1],[0,0,1,.25]], positions = [], lights = [], indices = [];
  colors.forEach((color,n)=>{
    const first = positions.length / 2;
    for (let i=0;i<24;i++) {
      positions.push(n*4+2+2*Math.cos(i*Math.PI/12),2+2*Math.sin(i*Math.PI/12));
      lights.push(...color);
      if (i>1) indices.push(first,first+i-1,first+i);
    }
  });
  indices.push(72,73,74,72,74,75);
  for (const [x,y] of [[0,0],[1,0],[1,1],[0,1]]) { positions.push(x,y); lights.push(1,x,y,1); }
  const count = 130;
  let shows;
  const build = isAll => async({game,egret:{Mesh2D,createTexturedGeometry2D}}) => {
    const picture = await game.browser.loadTexture('assets/a.png');
    const mesh = createTexturedGeometry2D({positions:Float32Array.from(positions),uvs:new Float32Array(positions.length),
      lightColors:Float32Array.from(lights),indices:Uint16Array.from(indices)});
    for (let i=0;i<(isAll ? count : 1);i++) {
      const node = new Mesh2D(picture,mesh);
      node.x = i % 8;
      game.browser.stage.addChild(node);
    }
    shows = game;
  };
  await using one = await open(build(false),undefined,{blendSpace:'linear'});
  const whole = one.frame();
  assert.equal(whole.commands.length,1);
  await using all = await open(build(true),undefined,{blendSpace:'linear'});
  const frame = all.frame();
  assert.equal(shows.browser.getFrameUsage().refusedFrames,0);
  // Each is its three discs and the box now. A disc has its colour in its material, and the meshes are shared.
  assert.equal(frame.commands.length,4*count);
  assert.deepEqual(frame.commands.slice(0,4).map(({materialIndex})=>frame.materials[materialIndex].light),[...colors,[1,1,1,1]]);
  assert.equal(new Set(frame.commands.map(({geometryIndex})=>geometryIndex)).size,4);
  const drawn = corners(whole), seen = corners(frame);
  assert.equal(seen.length,count*drawn.length);
  for (let i=0;i<count;i++)
    assert.deepEqual(seen.slice(i*drawn.length,(i+1)*drawn.length),drawn.map(([x,...rest])=>[x+i%8,...rest]));
});

test('a frame that holds more than the packet takes shows as much as it takes, and the game is told once',async()=>{
  const warnings = [], logged = [];
  mock.method(console,'warn',text=>logged.push(text));
  let many, moved, game;
  await using view = await open(async({game:made,egret,ui})=>{
    game = made;
    await ui.load(['assets/a.png']);
    moved = ui.picture({in:ui.screen(),x:1,picture:'assets/a.png'});
    const {Mesh2D,DisplayObjectContainer,createTexturedGeometry2D} = egret;
    const picture = await game.browser.loadTexture('assets/a.png');
    // Four thousand drawn strips of eight corners are twice the bytes of a packet.
    const strip = createTexturedGeometry2D({positions:Float32Array.of(0,0,1,0,2,0,3,0,0,1,1,1,2,1,3,1),
      uvs:Float32Array.of(0,0,.3,0,.6,0,1,0,0,1,.3,1,.6,1,1,1),lightColors:new Float32Array(32).fill(1),
      indices:Uint16Array.of(0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6)});
    many = new DisplayObjectContainer();
    many.visible = false;
    for (let i=0;i<4000;i++) many.addChild(new Mesh2D(picture,strip));
    game.browser.stage.addChild(many);
  },[4,4],{onWarning:warning=>warnings.push(warning)});
  const place = frame => frame.commands.filter(({kind})=>kind==='mesh'||kind==='image').map(({matrix})=>matrix.tx);
  assert.deepEqual(place(view.frame()),[1]);
  many.visible = true;moved.x = 2;
  const [first,second] = [view.frame(),view.frame()], shown = place(first);
  // What moved is among them, and of the strips as many as there is room for.
  assert.ok(shown.includes(2)&&shown.length>1000&&shown.length<4000,`${shown.length}`);
  assert.deepEqual(place(second),shown);
  assert.equal(warnings.length,1);
  assert.equal(warnings[0].code,'2d-frame-size');
  assert.match(warnings[0].message,/^A frame has more shapes than a native player takes at once: 4001 draws, and 1008\d+ bytes of them and their corners\. \d+ of them are not drawn\./);
  assert.equal(game.browser.getFrameUsage().refusedFrames,0);
  many.visible = false;
  assert.deepEqual(place(view.frame()),[2]);
  many.visible = true;
  view.frame();
  assert.equal(warnings.length,1);
  mock.restoreAll();
  assert.ok(logged.length<=1);
});
