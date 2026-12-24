// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,createImageData2D} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {finer,lightAdded,toCode,toLight,wingGlow} from './wing-glow.mjs';
import {boxOf,groundOf,groundsOf} from './wing-ground.mjs';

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
    const {blend,light:tint,dark} = frame.materials[materialIndex];
    let color = [...codes(fillColor ?? 0).map(toLight),fillAlpha];
    if (kind!=='rect') {
      const {pageIndex,packed} = frame.regions[regionIndex], {source,builtin} = frame.pages[pageIndex];
      const dots = builtin ? [255,255,255,255] : [...copyImageData2DPixels(source).subarray(4*(packed.y*source.width+packed.x)).slice(0,4)];
      color = dots.map((value,i)=>i===3 ? value/255 : toLight(value/255));
    }
    if (kind==='mesh') {
      const {lightColors,darkColors=[],vertexCount} = frame.geometries[geometryIndex];
      const corners = Array.from({length:vertexCount},(_,i)=>[...lightColors.slice(4*i,4*i+4),...darkColors.slice(3*i,3*i+3)]);
      const most = corners.sort((a,b)=>(b[0]+b[1]+b[2])*b[3]-(a[0]+a[1]+a[2])*a[3])[0];
      color = color.map((value,i)=>value*most[i]+(i<3 ? (1-value)*(most[4+i] ?? 0) : 0));
    }
    const alpha = color[3]*opacity*tint[3], source = color.slice(0,3).map((value,i)=>(value*tint[i]+(1-value)*dark[i])*alpha);
    light = light.map((under,i)=>blend==='normal' ? source[i]+under*(1-alpha) : blend==='screen' ? source[i]+under*(1-source[i]) : source[i]+under);
  }
  return light.map(value=>255*toCode(Math.min(1,value)));
}
const apart = (a,b) => Math.max(...a.map((value,i)=>Math.abs(value-b[i])));

test('what a player adds for a code is what a page adds over that ground',()=>{
  for (const under of [0,.1,.33,.6,.75]) for (const code of [0,.05,.2,.5,1])
    assert.ok(Math.abs(toCode(Math.min(1,toLight(under)+lightAdded(code,under)))-Math.min(1,under+code))<1e-9,[under,code].join());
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
      assert.ok(off<=(blend==='screen' ? 12 : 7),[color.toString(16),alpha,opacity,blend,off].join());
      await using plain = await open(build,{images:{glow},options:{blendSpace:'linear'}});
      usual = Math.max(usual,apart(shown(plain.frame()),page));
    }
  }
  assert.ok(usual>60,String(usual));
});

test('a mesh has a corner wherever its opacity has changed much, and both triangles beside an edge have the same',()=>{
  // Four corners of a rectangle, opaque on one side only, and a corner far away that is as opaque as its neighbours.
  const mesh = {vertexCount:5,indexCount:9,triangleCount:3,indices:Uint16Array.of(0,1,2,2,1,3,1,4,3),
    positions:Float32Array.of(0,0,80,0,0,40,80,40,120,20),uvs:Float32Array.of(0,0,1,0,0,1,1,1,0,0),
    lightColors:Float32Array.from([0,1,0,1,1].flatMap(alpha=>[.2,.4,.8,alpha])),darkColors:new Float32Array(15).fill(.5)};
  const cut = finer(mesh), {positions:p,uvs,lightColors:light,indices,vertexCount} = cut;
  assert.deepEqual([p.length,uvs.length,light.length,cut.darkColors.length],[2,2,4,3].map(count=>count*vertexCount));
  assert.deepEqual([cut.indexCount,cut.triangleCount],[indices.length,indices.length/3]);
  const edges = new Map();
  let area = 0;
  for (let i=0;i<indices.length;i+=3) {
    const [a,b,c] = indices.slice(i,i+3);
    area += ((p[2*b]-p[2*a])*(p[2*c+1]-p[2*a+1])-(p[2*c]-p[2*a])*(p[2*b+1]-p[2*a+1]))/2;
    for (const [from,to] of [[a,b],[b,c],[c,a]]) {
      assert.ok(Math.abs(light[4*from+3]-light[4*to+3])<=.125);
      const key = [from,to].sort((one,other)=>one-other).join();
      edges.set(key,(edges.get(key) ?? 0)+1);
    }
  }
  assert.equal(area,80*40+40*40/2);
  // Only the outline belongs to one triangle: a corner in the middle of the edge of another would leave a gap.
  for (const [key,count] of edges) {
    const [a,b] = key.split(',').map(i=>[p[2*i],p[2*i+1]]), isOutside = [0,1].some(axis=>a[axis]===b[axis]&&[[0],[0,40]][axis].includes(a[axis]))||a[0]>80||b[0]>80;
    assert.equal(count,isOutside ? 1 : 2,key);
  }
  for (let i=0;i<vertexCount;i++) {
    if (p[2*i]<=80) assert.ok(Math.abs(light[4*i+3]-p[2*i]/80)<1e-6&&Math.abs(uvs[2*i]-p[2*i]/80)<1e-6);
    assert.deepEqual([...light.slice(4*i,4*i+3)],[...mesh.lightColors.slice(0,3)]);
  }
  assert.equal(finer(cut),cut);
  // The soft edge of a shape is as long as the shape, and too narrow to be seen as anything but an edge.
  const edge = {...mesh,indices:mesh.indices.slice(0,6),positions:mesh.positions.map((value,i)=>i%2 ? value : value/40)};
  assert.equal(finer(edge),edge);
});

test('a triangle is cut where its opacity changes much along four units or more, whichever of its corners differ',()=>{
  const mesh = (positions,alphas)=>({vertexCount:3,indexCount:3,triangleCount:1,indices:Uint16Array.of(0,1,2),positions:Float32Array.from(positions),
    uvs:new Float32Array(6),lightColors:Float32Array.from(alphas.flatMap(alpha=>[1,1,1,alpha]))});
  const cut = [0,0];
  let seed = 1;
  const value = ()=>(seed = Math.imul(seed^seed>>>15,0x2c1b3c6d)+0x9e3779b9|0,(seed>>>8)/2**24);
  for (let i=0;i<4000;i++) {
    // Triangles of about that size at any angle, some of which have two corners as opaque as each other.
    const corners = Array.from({length:6},()=>12*value()), alphas = [value(),value(),value()];
    if (i%2) alphas[i%3] = alphas[(i+1)%3];
    const shape = mesh(corners,alphas);
    const [p,q,r] = [0,1,2].map(n=>[shape.positions[2*n],shape.positions[2*n+1],shape.lightColors[4*n+3]]);
    // How far one goes from the least opaque corner to the most opaque one straight up the slope of the opacity.
    const [[a,b,u],[c,d,v]] = [q,r].map(corner=>corner.map((value,axis)=>value-p[axis])), area = a*d-b*c;
    const change = Math.max(Math.abs(u),Math.abs(v),Math.abs(u-v)), way = change/Math.hypot((u*d-v*b)/area,(v*a-u*c)/area);
    if (area===0||Math.abs(way-4)<1e-9) continue;
    const isCut = finer(shape)!==shape;
    assert.equal(isCut,change>.125&&way>4,JSON.stringify([corners,alphas]));
    cut[Number(isCut)]++;
  }
  assert.ok(Math.min(...cut)>400,cut.join());
});

test('a shape that fades from side to side ends in a soft edge, which has its corners too',()=>{
  // A rectangle that fades from the left to the right, and above it an edge of one unit that fades to nothing.
  const mesh = {vertexCount:6,indexCount:12,triangleCount:4,indices:Uint16Array.of(0,1,2,2,1,3,4,1,0,4,5,1),
    positions:Float32Array.of(0,0,80,0,0,40,80,40,0,-1,80,-1),uvs:new Float32Array(12),
    lightColors:Float32Array.from([.25,1,.25,1,0,0].flatMap(alpha=>[1,1,1,alpha]))};
  const {positions:p,lightColors:light,indices} = finer(mesh), edges = new Map();
  let area = 0;
  for (let i=0;i<indices.length;i+=3) {
    const [a,b,c] = indices.slice(i,i+3);
    area += ((p[2*b]-p[2*a])*(p[2*c+1]-p[2*a+1])-(p[2*c]-p[2*a])*(p[2*b+1]-p[2*a+1]))/2;
    for (const pair of [[a,b],[b,c],[c,a]]) {
      const key = pair.sort((one,other)=>one-other).join();
      edges.set(key,(edges.get(key) ?? 0)+1);
    }
  }
  assert.ok(Math.abs(area-80*41)<1e-3,String(area));
  const along = [...edges].map(([key,count])=>({count,ends:key.split(',').map(Number)})).filter(({ends})=>ends.every(i=>p[2*i+1]===0));
  // Eight pieces, each between the rectangle and its edge.
  assert.deepEqual([along.length,...new Set(along.map(({count})=>count))],[8,2]);
  for (const {ends:[a,b]} of along) assert.ok(Math.abs(Math.abs(light[4*a+3]-light[4*b+3])-.75/8)<1e-6);
  // The edge itself has no corners between its two sides.
  for (let i=0;i<p.length;i+=2) assert.ok(p[i+1]>=0||p[i+1]===-1);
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

test('a picture that adds light in two tints keeps its soft edge, and one of a single colour has that colour',async()=>{
  const flash = [.45,.23,.05].map(toLight), dot = [255,226,60], opacity = .9;
  for (const color of [0x182848,0x5a5078,0x90d0e8]) for (const alpha of [0,40,150,255]) for (const light of [[1,1,1],flash]) for (const isMesh of [true,false]) {
    await using view = await open(async scene=>{
      ground(scene,color);
      const {egret,stage} = scene, texture = await scene.game.browser.loadTexture('assets/a.png'), look = {blend:'add-accumulate',filter:'nearest'};
      const corners = (colour,count)=>Float32Array.from({length:4*count},(_,i)=>[...colour,opacity][i%count]);
      if (isMesh) stage.addChild(new egret.Mesh2D(texture,egret.createSharedGeometry2D({positions:Float32Array.of(0,0,320,0,320,200,0,200),
        uvs:Float32Array.of(0,0,1,0,1,1,0,1),indices:Uint16Array.of(0,1,2,2,3,0),lightColors:corners(light,4),darkColors:corners(flash,3)})))
        .sharedMaterial = egret.createSharedMaterial2D(look);
      else Object.assign(stage.addChild(new egret.Bitmap(texture)),{scaleX:80,scaleY:50,alpha:opacity,
        sharedMaterial:egret.createSharedMaterial2D({...look,light:[...light,1],dark:flash})});
    },{images:{glow:picture(4,4,()=>[...dot,alpha])}});
    const page = codes(color).map((under,i)=>{
      const own = toLight(dot[i]/255);
      return 255*Math.min(1,under+toCode(own*light[i]+(1-own)*flash[i])*alpha/255*opacity);
    });
    const off = apart(shown(view.frame()),page);
    assert.ok(off<=10,[color.toString(16),alpha,light[0],isMesh,off].join());
  }
});

test('a glow at rest is the same draws from frame to frame, and one that fades is others of the same pictures',async()=>{
  let made;
  await using view = await open(async scene=>{
    ground(scene,0x203040);
    made = await bitmap(scene);
    made.sharedMaterial = scene.add('add-accumulate');
  },{images:{glow:picture(2,2,()=>[255,255,255,99])}});
  const drawn = frame=>frame.commands.filter(({kind})=>kind==='image').map(command=>[command,frame.materials[command.materialIndex],
    frame.pages[frame.regions[command.regionIndex].pageIndex].source]);
  const [first,second] = [drawn(view.frame()),drawn(view.frame())];
  assert.equal(first.length,2);
  second.forEach((parts,i)=>parts.forEach((part,j)=>assert.equal(part,first[i][j])));
  made.alpha = .5;
  const third = drawn(view.frame());
  assert.deepEqual(third.map(([,,source])=>source===first[0][2]||source===first[1][2]),[true,true]);
  third.forEach(([command,{light}],i)=>assert.ok(command!==first[i][0]&&light[0]<first[i][1].light[0]));
});

test('a mesh that is another one in the next frame, under the same command, is that one',async()=>{
  await using view = await open(async scene=>{
    ground(scene,0x203040);
    const texture = await scene.game.browser.loadTexture('assets/a.png'), {Mesh2D,createTexturedGeometry2D} = scene.egret;
    const mesh = createTexturedGeometry2D({positions:Float32Array.of(0,0,9,0,0,9),uvs:Float32Array.of(0,0,1,0,0,1),
      lightColors:new Float32Array(12).fill(.5),indices:Uint16Array.of(0,1,2)});
    scene.stage.addChild(new Mesh2D(texture,mesh)).sharedMaterial = scene.add('add-accumulate');
  },{images:{glow:picture(2,2,()=>[255,255,255,99])},options:{blendSpace:'linear'}});
  const frame = view.frame(), glow = wingGlow(), [mesh] = frame.geometries;
  assert.deepEqual([...mesh.lightColors],Array(12).fill(.5));
  const plain = {...mesh,lightColors:new Float32Array(12).fill(1)};
  const meshesOf = given=>{
    const {commands,geometries} = glow(given,()=>({codes:[.1,.2,.3]}));
    return commands.filter(({kind})=>kind==='mesh').map(({geometryIndex})=>geometries[geometryIndex]);
  };
  for (const lit of meshesOf(frame)) assert.ok(lit!==mesh&&lit.lightColors[3]===1&&lit.lightColors[0]<.5);
  assert.deepEqual(meshesOf({...frame,geometries:[plain]}).map(lit=>lit===plain),[true,true]);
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
  // Nine pictures of 4 MiB are 36, and two more for each would be past the 64 that a player holds.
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

test('a frame with more glows than it has draws for adds them as they are, and the next one that has room does not',async()=>{
  const told = [], many = 2500;
  let sparks;
  await using view = await open(async scene=>{
    ground(scene,0x203040);
    const texture = await scene.game.browser.textureFromPixels(2,2,new Uint8Array(16).fill(99));
    sparks = Array.from({length:many},(_,i)=>{
      const made = scene.stage.addChild(new scene.egret.Bitmap(texture));
      made.x = i%320;
      made.sharedMaterial = scene.add('add-accumulate');
      return made;
    });
  },{options:{onWarning:({code})=>told.push(code)}});
  const count = frame=>frame.commands.filter(({kind})=>kind==='image').length;
  assert.deepEqual([count(view.frame()),count(view.frame())],[many,many]);
  for (const spark of sparks.slice(9)) spark.visible = false;
  assert.equal(count(view.frame()),18);
  assert.deepEqual(told,[]);
});

test('the ground is told through a fill that is seen through, a picture that is turned, and what was erased',()=>{
  const night = [20,30,80,255], day = [240,220,160,255], matrix = {a:1,b:0,c:0,d:1,tx:0,ty:0};
  const materials = [['normal',1],['normal',.5],['erase',1]].map(([blend,alpha])=>({light:[1,1,1,alpha],blend}));
  const frame = {width:320,height:200,clearColor:0x808080,geometries:[],materials,pages:[{source:picture(16,16,x=>x<8 ? night : day)}],
    regions:[0,1].map(quarterTurn=>({pageIndex:0,packed:{x:0,y:0,width:16,height:16},quarterTurn}))}, stage = groundOf(frame,toCode,true);
  const fill = (x,color,look={})=>stage.cover({kind:'rect',matrix,rect:{x,y:0,width:80,height:200},clips:[],opacity:1,materialIndex:0,fillColor:color,fillAlpha:1,...look});
  // An eighth of red over grey, and black of which a quarter is erased.
  fill(0,0xff0000,{opacity:.5,fillAlpha:.5,materialIndex:1});
  fill(80,0);
  fill(80,0xffffff,{fillAlpha:.25,materialIndex:2});
  [0,1].forEach(regionIndex=>stage.cover({kind:'image',matrix,rect:{x:160+80*regionIndex,y:0,width:80,height:200},clips:[],opacity:1,materialIndex:0,regionIndex}));
  const under = x=>stage.under({kind:'rect',matrix,rect:{x:x-2,y:98,width:4,height:4},clips:[]}).codes.map(code=>Math.round(255*code));
  assert.deepEqual(under(40),[144,112,112]);
  assert.deepEqual(under(120),[32,32,32]);
  assert.deepEqual([under(180),under(220)],[night,day].map(color=>color.slice(0,3)));
  // Where a part of a turned picture lies on the stage is not told, so it is as bright as all of it.
  assert.deepEqual([under(260),under(300)],[0,1].map(()=>[130,125,120]));
});

test('the ground is told by what covers it: pictures and shapes in parts, and nothing outside a clip',async()=>{
  const night = [20,30,80,255], day = [240,220,160,255], frameOf = [90,40,20,255], inside = [200,180,120,255];
  await using view = await open(async scene=>{
    const {egret,stage} = scene;
    const sky = await bitmap(scene);
    Object.assign(sky,{scaleX:320/16,scaleY:200/16});
    shape(scene,graphics=>graphics.beginFill(0,.5).drawRect(0,100,320,100).endFill());
    shape(scene,graphics=>graphics.beginFill(0xff0000).drawRoundRect(200,0,120,60,20,20).endFill());
    shape(scene,graphics=>graphics.lineStyle(2,0x00ff00).drawRoundRect(5,5,310,190,10,10));
    const list = stage.addChild(new egret.Sprite());
    list.clipRect = {x:0,y:0,width:60,height:40};
    list.addChild(new egret.Shape()).graphics.beginFill(0xffffff).drawRect(0,0,320,200).endFill();
    shape(scene,graphics=>graphics.beginFill(0x00ffff).drawCircle(150,120,30).endFill());
    // A frame whose middle is wide on the stage and small in its picture, and a rectangle that is turned.
    const dots = Uint8Array.from({length:4*16*16},(_,i)=>(Math.floor(i/4)%16>5&&Math.floor(i/4)%16<10 ? inside : frameOf)[i%4]);
    const columns = [[0,0],[6,6/16],[94,10/16],[100,1]], corners = columns.flatMap(([x,u])=>[[x,0,u,0],[x,60,u,1]]);
    const panel = stage.addChild(new egret.Mesh2D(await scene.game.browser.textureFromPixels(16,16,dots),egret.createTexturedGeometry2D({
      positions:Float32Array.from(corners.flatMap(([x,y])=>[x,y])),uvs:Float32Array.from(corners.flatMap(([,,u,v])=>[u,v])),
      lightColors:new Float32Array(32).fill(1),indices:Uint16Array.from([0,2,4].flatMap(i=>[i,i+1,i+2,i+2,i+1,i+3]))})));
    Object.assign(panel,{x:200,y:120});
    Object.assign(shape(scene,graphics=>graphics.beginFill(0xff00ff).drawRect(-40,-4,80,8).endFill()),{x:60,y:140,rotation:45});
  },{images:{sky:picture(16,16,x=>x<8 ? night : day)},options:{blendSpace:'linear'}});
  const frame = view.frame();
  // A shape is not looked at before it comes a second time.
  const [,stage] = [1,2].map(()=>{
    const made = groundOf(frame,toCode);
    for (const command of frame.commands) if (command.kind!=='barrier') made.cover(command);
    return made;
  });
  const at = (x,y,width=4,height=4)=>stage.under({kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:x-width/2,ty:y-height/2},rect:{x:0,y:0,width,height},clips:[]});
  const under = (x,y)=>at(x,y).codes.map(code=>Math.round(255*code));
  const near = (actual,expected)=>assert.ok(apart(actual,expected)<=2,actual+' '+expected);
  near(under(90,80),night.slice(0,3));
  near(under(230,80),day.slice(0,3));
  near(under(90,150),night.slice(0,3).map(value=>value/2));
  near(under(310,150),day.slice(0,3).map(value=>value/2));
  near(under(260,30),[255,0,0]);
  near(under(30,20),[255,255,255]);
  // In a circle there is its colour, and beside it in its box what is behind it.
  near(under(150,120),[0,255,255]);
  near(under(123,147),night.slice(0,3).map(value=>value/2));
  // The middle of a frame is as wide as it is on the stage, and not as in its picture.
  for (const x of [215,250,285]) near(under(x,150),inside.slice(0,3));
  near(under(70,150),[255,0,255]);
  near(under(70,130),night.slice(0,3).map(value=>value/2));
  // What is wide is told at more places, and how far they differ.
  assert.ok(at(90,80,60,30).spread<.01);
  assert.ok(at(160,80,60,30).spread>.5);
});
test('what is in an effect is told as its colour matrix makes it, and only where its mask and its clips show it',async()=>{
  const day = [143,211,232,255], dim = [.42,.1,.04,0,-8, .04,.5,.06,0,-6, .04,.14,.5,0,6, 0,0,0,1,0], turned = [-1,0,0,0,255, 0,-1,0,0,255, 0,0,-1,0,255, 0,0,0,1,0];
  const mixed = (color,matrix)=>[0,5,10].map(row=>Math.max(0,Math.min(255,color.reduce((sum,value,i)=>sum+matrix[row+i]*value,matrix[row+4]))));
  await using view = await open(async scene=>{
    const {egret,stage} = scene, box = (parent,color,x,y,width,height)=>{
      const made = parent.addChild(new egret.Bitmap(color));
      return Object.assign(made,{x,y,scaleX:width/16,scaleY:height/16});
    };
    const [sky,mark] = await Promise.all([day,[200,40,20,255]].map(color=>
      scene.game.browser.textureFromPixels(16,16,Uint8Array.from({length:4*16*16},(_,i)=>color[i%4]))));
    box(stage,sky,0,0,320,200).renderEffect = {colorMatrix:dim};
    // One effect in another: the inner one is first.
    const outer = stage.addChild(new egret.Sprite());
    outer.renderEffect = {colorMatrix:turned};
    box(outer,sky,0,0,80,100).renderEffect = {colorMatrix:dim};
    // A picture that a mask shows a part of, and one in a clip.
    box(stage,mark,100,0,80,100).renderEffect = {alphaMask:new egret.Bitmap(sky),maskRect:{x:0,y:0,width:16,height:8}};
    const list = stage.addChild(new egret.Sprite());
    list.clipRect = {x:200,y:0,width:80,height:50};
    box(list,mark,200,0,80,100).renderEffect = {colorMatrix:turned};
    // What comes after an effect is not in it.
    box(stage,mark,0,120,320,80);
    shape(scene,graphics=>graphics.beginFill(0,.5).drawRect(0,0,320,200).endFill());
  },{options:{blendSpace:'linear'}});
  const frame = view.frame(), last = frame.commands.at(-1);
  const under = (x,y)=>groundsOf(frame,command=>command===last ? {kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:x-2,ty:y-2},rect:{x:0,y:0,width:4,height:4},clips:[]} : undefined,toCode)
    .get(last).codes.map(code=>255*code);
  const near = (at,expected)=>assert.ok(apart(under(...at),expected)<=2,at+' '+under(...at)+' '+expected), night = mixed(day.slice(0,3),dim);
  near([300,75],night);
  near([40,50],night.map(value=>255-value));
  near([140,25],[200,40,20]);
  near([140,75],night);
  near([240,25],[55,215,235]);
  near([240,75],night);
  near([160,160],[200,40,20]);
});

test('what is drawn in a group of an effect is told as it is there, with what is under the group where that shows through',async()=>{
  const day = [143,211,232], mark = [200,40,20], turned = [-1,0,0,0,255, 0,-1,0,0,255, 0,0,-1,0,255, 0,0,0,1,0];
  let light;
  await using view = await open(async scene=>{
    const {egret,stage,game} = scene, box = (parent,texture,x,y,width,height)=>
      Object.assign(parent.addChild(new egret.Bitmap(texture)),{x,y,scaleX:width/16,scaleY:height/16});
    const [sky,red] = await Promise.all([day,mark].map(color=>
      game.browser.textureFromPixels(16,16,Uint8Array.from({length:4*16*16},(_,i)=>[...color,255][i%4]))));
    box(stage,sky,0,0,320,200);
    const group = stage.addChild(new egret.Sprite());
    group.renderEffect = {colorMatrix:turned};
    box(group,red,0,0,160,200);
    // A group in the group, which is done before the last draw.
    box(group,red,0,100,80,100).renderEffect = {colorMatrix:turned};
    light = box(group,sky,0,0,16,16);
  },{options:{blendSpace:'linear'}});
  const frame = view.frame(), last = frame.commands.findLast(({kind})=>kind==='image');
  const under = (x,y)=>groundsOf(frame,command=>command===last ? {kind:'rect',matrix:{a:1,b:0,c:0,d:1,tx:x-2,ty:y-2},rect:{x:0,y:0,width:4,height:4},clips:[]} : undefined,toCode).get(last);
  const near = (at,color)=>{
    const found = under(...at);
    assert.ok(apart(found.codes.map(code=>255*code),color)<=2,at+' '+found.codes.map(code=>255*code)+' '+color);
  };
  near([120,50],mark);
  near([40,150],mark.map(value=>255-value));
  near([240,50],day);
  assert.ok(light);
});

test('light in the group of an effect covers like a picture where nothing solid is under it there',async()=>{
  // Each way to have a ground, and the glows over it as the box of each and what of it has something solid under it.
  const nothing = undefined, across = [40,30,120,90], over = [130,30,120,90], beyond = [270,30,40,90];
  const grounds = {
    pictures:[({sky,place})=>[place(sky,0,0,100,200),place(sky,100,0,150,200)],[across,[40,30,160,120]],[over,[130,30,250,120]],[beyond,nothing]],
    gradient:[({fill})=>fill(graphics=>graphics.beginGradientFill('linear',[0x1e2846,0x46281e],[1,1],[0,255]).drawRect(0,0,250,200).endFill()),
      [across,[40,30,160,120]],[over,[130,30,250,120]]],
    // What is seen through, or has another shape than its box, leaves places with nothing under them.
    round:[({fill})=>fill(graphics=>graphics.beginFill(0x1e2846).drawCircle(125,100,125).endFill()),[across,nothing]],
    faint:[({sky,place})=>[place(sky,0,0,250,200).alpha=.5],[across,nothing]],
    edged:[({edged,place})=>[place(edged,0,0,250,200)],[across,nothing]],
  };
  for (const [name,[make,...glows]] of Object.entries(grounds)) {
    await using view = await open(async scene=>{
      const {egret,stage,game,add} = scene, group = stage.addChild(new egret.Sprite());
      const texture = dot=>game.browser.textureFromPixels(16,16,Uint8Array.from({length:4*16*16},(_,i)=>dot(Math.floor(i/4)%16)[i%4]));
      const [sky,edged,lamp] = await Promise.all([()=>[30,40,70,255],x=>[30,40,70,x===15 ? 250 : 255],()=>[90,60,30,128]].map(texture));
      const place = (texture,x,y,width,height)=>Object.assign(group.addChild(new egret.Bitmap(texture)),{x,y,scaleX:width/16,scaleY:height/16});
      group.renderEffect = {blurRadius:1};
      make({sky,edged,place,fill:draw=>draw(group.addChild(new egret.Shape()).graphics)});
      for (const [box] of glows) place(lamp,...box).sharedMaterial = add('add-accumulate');
    });
    // A mesh is looked at once it comes again.
    view.frame();
    const frame = view.frame(), found = [];
    for (const {kind,matrix,rect,clips,regionIndex,materialIndex} of frame.commands) {
      if (kind!=='image'||frame.materials[materialIndex].blend==='normal') continue;
      const box = boxOf(matrix,rect), {pageIndex,packed} = frame.regions[regionIndex], {source} = frame.pages[pageIndex];
      for (const {rect:{x,y,width,height}} of clips) Object.assign(box,{left:Math.max(box.left,x),top:Math.max(box.top,y),right:Math.min(box.right,x+width),bottom:Math.min(box.bottom,y+height)});
      const isLight = copyImageData2DPixels(source)[4*(packed.y*source.width+packed.x)+3]===255, key = [isLight,box.left,box.top,box.right,box.bottom].join();
      if (!found.includes(key)) found.push(key);
    }
    const expected = glows.flatMap(([[x,y,width,height],solid])=>solid===nothing ? [[false,x,y,x+width,y+height]] :
      [...(solid[2]<x+width ? [[false,solid[2],y,x+width,y+height]] : []),[true,...solid]]).map(String);
    assert.deepEqual(found.sort(),expected.sort(),name);
  }
});

test('a glow in the group of an effect that covers what is under it looks there as it does on the stage',async()=>{
  const night = [30,40,70], glow = [90,60,30], seen = [];
  for (const isGroup of [false,true]) {
    await using view = await open(async({egret,stage,game,add})=>{
      const [sky,lamp] = await Promise.all([night,glow].map(color=>
        game.browser.textureFromPixels(16,16,Uint8Array.from({length:4*16*16},(_,i)=>[...color,255][i%4]))));
      const group = stage.addChild(new egret.Sprite());
      if (isGroup) group.renderEffect = {blurRadius:1};
      Object.assign(group.addChild(new egret.Bitmap(sky)),{scaleX:20,scaleY:12.5});
      Object.assign(group.addChild(new egret.Bitmap(lamp)),{scaleX:20,scaleY:12.5,sharedMaterial:add('add-accumulate')});
    });
    seen.push(shown(view.frame()));
  }
  assert.deepEqual(seen[1],seen[0]);
  assert.ok(apart(seen[1],night.map((value,i)=>value+glow[i]))<=5,String(seen[1]));
});
