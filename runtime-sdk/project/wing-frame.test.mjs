// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,createImageData2D} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {wingFrames} from './wing-frame.mjs';

/** A picture whose red tells the column of a pixel and whose green tells its row. */
const chart = (width,height) => createImageData2D({width,height,
  pixels:Uint8Array.from({length:width*height*4},(_,i)=>[i/4%width,Math.floor(i/4/width),0,255][i%4])});

async function open(build,size=[4,4]) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,setup:game=>build({game,egret,ui:egret.createSkinUi(game)})});
  });
  host.images.decode = async()=>chart(...size);
  draws(host);
  const session = await start();
  let tick = 0;
  return {session,frame(){elapse(20);encode(session,++tick,renderer);return session.capture(tick);},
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

test('what a picture erases from the group of an effect is left out and told once',async()=>{
  await using view = await open(async({ui})=>{
    await ui.load(['assets/a.png']);
    const box = ui.box({in:ui.screen(),x:0,y:0,width:40,height:40});
    ui.picture({in:box,picture:'assets/a.png'});
    ui.picture({in:box,x:2,picture:'assets/a.png',blend:'erase'});
    box.renderEffect = {blurRadius:2};
    ui.picture({in:ui.screen(),x:60,y:0,picture:'assets/a.png',blend:'erase'});
  });
  const count = () => view.frame().commands.filter(({kind})=>kind!=='barrier').length;
  assert.deepEqual([count(),count()],[2,2]);
  assert.deepEqual(view.session.adaptations,['2d-erase-not-drawn']);
});

test('a frame with more effects than a player draws keeps the masks, and the bounds of one that it leaves out',async()=>{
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
  });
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
});

test('a page of the player is given back by a picture that is not drawn any more, when another needs it',async()=>{
  const engine = await createEngine({host:{surface:{},close:async()=>{},setTimeout(){return()=>{};}}}), scope = engine.createScope();
  const held = new Set(), list = () => {table = [...held].map(source=>({source,width:source.width,height:source.height}));};
  let table = [];
  const frames = wingFrames({scope},{report(){},currentPages:()=>table,publish(source){
    if (held.size===3) return undefined;
    held.add(source);list();
    return {release(){held.delete(source);list();}};
  }});
  const [a,b,c,d,e] = Array.from({length:5},()=>chart(1,1));
  const draw = (...sources) => {frames({materials:[],commands:[],geometries:[],regions:[],pages:sources.map(source=>({source}))});
    return [a,b,c,d,e].filter(source=>held.has(source)).length;};
  assert.equal(draw(a,b,c),3);
  draw(a,c);
  draw(a,c,d);
  assert.deepEqual([a,b,c,d].map(source=>held.has(source)),[true,false,true,true]);
  assert.throws(()=>draw(a,b,c,d),/more pictures than a native player holds/);
  scope.dispose();
  assert.equal(held.size,0);
  await engine.dispose();
});
