// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,createImageData2D} from '@egret/engine';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';
import {toCode,toLight} from './wing-glow.mjs';
import {wingBakes} from './wing-bake.mjs';
import {BYTES,cornersOf,sizeOf,wingPacket} from './wing-packet.mjs';

const EDGE = 1024;
const near = (a,b,much=1e-6,message) => assert.ok(Math.abs(a-b)<=much,`${message ?? ''} ${a} is not near ${b}`);

/** A frame with meshes of plain colours, each at a place. */
function frameOf(shapes,blend='normal') {
  return {width:320,height:200,pages:[{builtin:'solid-white',source:{width:1,height:1}}],
    regions:[{pageIndex:0,packed:{x:0,y:0,width:1,height:1},logicalWidth:1,logicalHeight:1,trimX:0,trimY:0,quarterTurn:0}],
    materials:[Object.freeze({blend,light:[1,1,1,1],dark:[0,0,0],filter:'linear',magFilter:'linear',minFilter:'linear',samplingDomain:'region'})],
    geometries:shapes.map(({mesh})=>mesh),
    commands:shapes.map(({matrix={}},i)=>({kind:'mesh',ordinal:i,materialIndex:0,geometryIndex:i,regionIndex:0,opacity:1,clips:[],
      matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0,...matrix}}))};
}
/** Triangles over some corners: x, y, and the light and the opacity of each. */
function meshOf(corners,indices) {
  return {vertexCount:corners.length,indexCount:indices.length,triangleCount:indices.length/3,indices:Uint32Array.from(indices),
    positions:Float32Array.from(corners.flatMap(([x,y])=>[x,y])),uvs:new Float32Array(2*corners.length).fill(.5),
    lightColors:Float32Array.from(corners.flatMap(([,,...color])=>color))};
}
/** Paints the shapes of a frame, and gives what is drawn of them: each as the dots of its picture. */
function painted(shapes,{density=1,blend='normal'}={}) {
  const images = [], bakes = wingBakes({density,hasRoom:()=>true,publish(image){images.push(image);return {release(){}};}}), frame = frameOf(shapes,blend);
  const cost = () => 1000;
  // What stays from one frame to the next is worth a picture.
  bakes.look(frame);
  assert.equal(bakes.shapesOf(frame,cost).isNew,true);
  bakes.look(frame);
  const found = bakes.shapesOf(frame,cost);
  assert.equal(found.isNew,false);
  assert.equal(found.list.length,shapes.length);
  assert.equal(bakes.paint(found,1e9),true);
  const drawn = bakes.drawn(frame);
  return drawn.commands.map(({kind,rect,regionIndex,geometryIndex,materialIndex})=>{
    assert.equal(kind,'image');
    assert.equal(geometryIndex,undefined);
    assert.equal(drawn.materials[materialIndex].blend,blend);
    const {packed,pageIndex,logicalWidth,logicalHeight} = drawn.regions[regionIndex], {source} = drawn.pages[pageIndex], pixels = copyImageData2DPixels(source);
    assert.deepEqual([logicalWidth,logicalHeight],[packed.width,packed.height]);
    return {rect,...packed,dot(x,y){const at = 4*((packed.y+y)*source.width+packed.x+x);return [...pixels.subarray(at,at+4)];}};
  });
}
const lights = (...codes) => codes.map(code=>toLight(code/255));

test('a shape is painted dot for dot where its corners are, as finely as the player shows it',()=>{
  const color = [...lights(200,100,50),1], box = meshOf([[2,3,...color],[6,3,...color],[6,5,...color],[2,5,...color]],[0,1,2,0,2,3]);
  const [picture] = painted([{mesh:box}],{density:2});
  // Four units by two are eight dots by four, with an empty one on each side.
  assert.deepEqual([picture.width,picture.height],[10,6]);
  assert.deepEqual(picture.rect,{x:1.5,y:2.5,width:5,height:3});
  for (let y=0;y<6;y++) for (let x=0;x<10;x++)
    assert.deepEqual(picture.dot(x,y),x>0&&x<9&&y>0&&y<5 ? [200,100,50,255] : [0,0,0,0],x+','+y);
  // One between two dots of the stage is painted as it lies there, and one that is larger in as many dots.
  const [moved,larger] = painted([{mesh:box,matrix:{tx:.25}},{mesh:{...box},matrix:{a:3,d:3}}],{density:2});
  assert.deepEqual([moved.width,moved.rect.x],[11,1.25]);
  assert.deepEqual([larger.width,larger.height],[26,14]);
  near(larger.rect.x+larger.rect.width/2,4);
});

test('triangles that share a side leave no dot out and paint none twice, and those over others cover them',()=>{
  // A fan around a middle that is between the dots, of a colour that lets half through.
  const color = [...lights(255,255,255),.5], ring = Array.from({length:13},(_,i)=>[8.3+7*Math.cos(i*Math.PI*2/13),8.1+7*Math.sin(i*Math.PI*2/13),...color]);
  const fan = meshOf([[8.3,8.1,...color],...ring],ring.flatMap((_,i)=>[0,i+1,(i+1)%13+1]));
  const [disc] = painted([{mesh:fan}]);
  let count = 0;
  for (let y=0;y<disc.height;y++) for (let x=0;x<disc.width;x++) {
    const alpha = disc.dot(x,y)[3];
    assert.ok(alpha===0||alpha===128,x+','+y+' '+alpha);
    if (alpha) count++;
  }
  // About as many dots as the area has units, and the middle of the disc without a hole.
  near(count,13/2*49*Math.sin(2*Math.PI/13),6);
  for (let i=-4;i<5;i++) assert.equal(disc.dot(8-disc.rect.x+i,8-disc.rect.y)[3],128);
  // Half of white over a dark red one: both have a part, in light.
  const red = [...lights(120,0,0),.5], square = color => [[0,0,...color],[4,0,...color],[4,4,...color],[0,4,...color]], order = [0,1,2,0,2,3];
  const [both] = painted([{mesh:meshOf([...square(red),...square(color)],[...order,...order.map(i=>i+4)])}]);
  const [r,g,,alpha] = both.dot(2,2), code = light => 255*toCode(light);
  near(alpha,255*.75,1);
  near(r,code((.5+toLight(120/255)*.25)/.75),1);
  near(g,code(.5/.75),1);
});

test('opacities and colours go on from corner to corner as they do on the stage',()=>{
  const [a,b] = [lights(255,0,0),lights(0,0,255)], wide = [[0,0,...a,1],[16,0,...b,0],[16,4,...b,0],[0,4,...a,1]];
  const [fade] = painted([{mesh:meshOf(wide,[0,1,2,0,2,3])}]);
  for (let x=0;x<16;x++) {
    const [red,,blue,alpha] = fade.dot(x+1,2), at = (x+.5)/16;
    near(alpha,255*(1-at),1);
    near(red,255*toCode(1-at),1.5);
    near(blue,255*toCode(at),1.5);
  }
  // One colour whose opacity goes on.
  const plain = lights(10,200,90), [soft] = painted([{mesh:meshOf(wide.map(([x,y,,,,alpha])=>[x,y,...plain,alpha]),[0,1,2,0,2,3])}]);
  for (let x=0;x<16;x++) assert.deepEqual(soft.dot(x+1,1),[10,200,90,Math.round(255*(1-(x+.5)/16))]);
});

test('a shape that erases is painted like others, and its picture takes away what its layers do one after the other',()=>{
  // A hole with a rim, of which each layer leaves a part of what the one before has left, and a soft side.
  const square = (from,to,part) => [[from,from,0,0,0,part],[to,from,0,0,0,part],[to,to,0,0,0,part],[from,to,0,0,0,part]], order = [0,1,2,0,2,3];
  const [hole] = painted([{mesh:meshOf([...square(0,8,.24),...square(1,7,.24),...square(2,6,1)],[0,4,8].flatMap(first=>order.map(i=>i+first)))}],{blend:'erase'});
  near(hole.dot(1,4)[3],255*.24,1);
  near(hole.dot(2,4)[3],255*(1-.76**2),1);
  assert.deepEqual([hole.dot(4,4)[3],hole.dot(0,4)[3]],[255,0]);
  const [side] = painted([{mesh:meshOf([[0,0,0,0,0,0],[16,0,0,0,0,1],[16,4,0,0,0,1],[0,4,0,0,0,0]],order)}],{blend:'erase'});
  for (let x=0;x<16;x++) near(side.dot(x+1,2)[3],255*(x+.5)/16,1);
});

test('a shape that is wider or higher than a page is painted in parts, which go on from each other dot for dot',()=>{
  for (const [width,height] of [[2500,400],[700,1400]]) {
    // Opacity goes on to the right and light goes on down, so each dot tells where it is.
    const corner = (x,y) => [x,y,1-y/height,0,0,1-x/width];
    const all = painted([{mesh:meshOf([corner(0,0),corner(width,0),corner(width,height),corner(0,height)],[0,1,2,0,2,3])}]);
    assert.deepEqual(all.map(({rect})=>rect),width>height ? [{x:-1,y:-1,width:1024,height:402},{x:1023,y:-1,width:1024,height:402},
      {x:2047,y:-1,width:454,height:402}] : [{x:-1,y:-1,width:702,height:1024},{x:-1,y:1023,width:702,height:378}]);
    for (const {rect,dot,width:wide,height:high} of all) {
      assert.deepEqual([rect.width,rect.height],[wide,high]);
      for (const row of [0,1,300,high-2,high-1]) for (const column of [0,1,400,wide-2,wide-1]) {
        const x = rect.x+column+.5, y = rect.y+row+.5, [red,,,alpha] = dot(column,row);
        if (x<0||y<0||x>width||y>height) assert.equal(alpha,0);
        else {
          near(alpha,255*(1-x/width),1);
          if (alpha>0) near(red,255*toCode(1-y/height),1.5);
        }
      }
    }
  }
});

/** A game with many soft discs, more than a packet has room for, on a sheet that it moves. */
async function open(build,options={},extras={}) {
  const warnings = [], shown = {};
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,onWarning:warning=>warnings.push(warning),setup(game) {
      const sheet = new egret.DisplayObjectContainer();
      game.browser.stage.addChild(sheet);
      Object.assign(shown,{game,egret,sheet,disc(x,y,color=0x3366cc,alpha=1,radius=6) {
        const node = new egret.Shape();
        node.graphics.smoothing = 1;
        node.graphics.beginFill(color,alpha).drawCircle(0,0,radius).endFill();
        node.x = x;node.y = y;
        sheet.addChild(node);
        return node;
      }});
      return build(shown);
    }});
  },extras);
  draws(host);
  const session = await start();
  let tick = 0;
  return {...shown,host,session,warnings,frame(){elapse(20);encode(session,++tick,renderer);return session.capture(tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
/** The draws of a frame, without the walls around groups. */
const draw = frame => frame.commands.filter(({kind})=>kind!=='barrier');
const count = (frame,kind) => draw(frame).filter(command=>command.kind===kind).length;
/** The page of the player that a picture is drawn from. */
const pageOf = (view,frame,{regionIndex}) => view.session.currentPages().find(({source})=>source===frame.pages[frame.regions[regionIndex].pageIndex].source);
const many = 500, across = 25;
const field = ({disc},color,alpha) => Array.from({length:many},(_,i)=>disc(6+i%across*12.5,6+Math.floor(i/across)*9.5,color ?? i*7919%0xffffff,alpha,6+i/1e4));

test('a frame that is too large has shapes as pictures from its second frame on, each where it was',async()=>{
  let discs;
  await using view = await open(shown=>{discs = field(shown);});
  // The first frame waits for the next one, which tells what of it stays. Nobody is told of a frame that was left out.
  assert.equal(draw(view.frame()).length,0);
  const frame = view.frame(), all = draw(frame);
  assert.equal(all.length,many);
  assert.ok(count(frame,'image')>many/4&&count(frame,'mesh')>0,'only as many as it takes are pictures');
  assert.deepEqual([view.warnings,view.game.browser.getFrameUsage().refusedFrames],[[],0]);
  all.forEach((command,i)=>{
    near(command.matrix.tx,discs[i].x,1e-4);
    near(command.matrix.ty,discs[i].y,1e-4);
    if (command.kind!=='image') return;
    // A soft disc: whole in the middle, and nothing around it.
    const page = pageOf(view,frame,command), {packed} = frame.regions[command.regionIndex], pixels = page.pixels(), {rect} = command;
    const dot = (x,y) => [...pixels.subarray(4*((packed.y+y)*page.width+packed.x+x)).subarray(0,4)], color = i*7919%0xffffff;
    assert.deepEqual(dot(packed.width>>1,packed.height>>1),[color>>16,color>>8&255,color&255,255]);
    assert.equal(dot(0,0)[3],0);
    near(rect.x+rect.width/2,0,.3);
    near(packed.width/rect.width,2);
  });
  // A frame at rest is drawn from the same pages with the same commands.
  const pictures = () => draw(view.frame()).filter(({kind})=>kind==='image'), first = new Set(pictures());
  assert.ok(pictures().every(command=>first.has(command)));
  // Once there is room for all of them, the pages go.
  const held = view.session.currentPages().length;
  discs.slice(20).forEach(node=>view.sheet.removeChild(node));
  for (let i=0;i<119;i++) assert.equal(view.session.currentPages().length,(view.frame(),held));
  const plain = view.frame();
  assert.deepEqual([count(plain,'image'),count(plain,'mesh')],[0,20]);
  assert.ok(view.session.currentPages().length<held);
});

test('a band across the stage that has most of the corners is drawn too, as pictures beside each other',async()=>{
  const stage = {width:1280,height:720};
  await using view = await open(({game,egret})=>{
    const band = new egret.Shape(), {graphics} = band;
    graphics.smoothing = 1;
    graphics.beginFill(0x3366cc);
    for (let i=0;i<many;i++) graphics.drawCircle(8+i%100*12,8+Math.floor(i/100)*12,6);
    graphics.endFill();
    band.y = 100;
    game.browser.stage.addChild(band);
  },stage,stage);
  assert.equal(draw(view.frame()).length,0);
  const parts = draw(view.frame());
  assert.deepEqual(parts.map(({kind})=>kind),['image','image','image']);
  for (let i=1;i<3;i++) near(parts[i].rect.x,parts[i-1].rect.x+parts[i-1].rect.width);
  assert.deepEqual([view.warnings,view.game.browser.getFrameUsage().refusedFrames],[[],0]);
  // At rest it is drawn with the same commands.
  assert.ok(draw(view.frame()).every((command,i)=>command===parts[i]));
});

test('shapes have room for their pictures also where the game has loaded as many as the player holds',async()=>{
  // Sixteen MiB each: three that the game has loaded and does not draw, and one of its own that it has drawn before.
  const big = () => createImageData2D({width:2048,height:2048,pixels:new Uint8Array(1<<24)}), names = ['assets/a.png','assets/b.png','assets/c.png'];
  let own;
  await using view = await open(async({game,egret})=>{
    const type = egret.createAssetType('own',egret.isTexture), {assets} = game.browser.engine;
    assets.register(type,{load:async()=>egret.createTexture(big()),dispose:texture=>texture.dispose()});
    own = new egret.Bitmap(await assets.acquire(egret.createAssetRef(type,'big')));
    game.browser.stage.addChild(own);
  },{},{assets:Object.fromEntries(names.map(name=>[name,name]))});
  view.host.images.decode = async()=>big();
  view.frame();
  await Promise.all(names.map(name=>view.game.browser.loadTexture(name)));
  const held = () => view.session.currentPages().reduce((sum,{width,height})=>sum+width*height/(1<<18),0);
  own.visible = false;
  view.frame();
  assert.equal(held(),64);
  const discs = field(view);
  view.frame();
  assert.ok(count(view.frame(),'image')>many/4);
  assert.deepEqual([view.warnings,view.game.browser.getFrameUsage().refusedFrames],[[],0]);
  assert.ok(held()<=64);
  // What had to wait is there again with the frame that shows it. A picture without a page would have no packet.
  discs.forEach(node=>view.sheet.removeChild(node));
  own.visible = true;
  assert.equal(count(view.frame(),'image'),1);
  assert.ok(held()<=64);
});

test('a frame that is too large is drawn at once where nothing is left of the last one, as in another scene',async()=>{
  await using view = await open(()=>{},{},{assets:{'assets/a.png':'a'}});
  view.host.images.decode = async()=>createImageData2D({width:4,height:4,pixels:new Uint8Array(64).fill(255)});
  const {game,egret,sheet} = view, lease = await game.browser.loadTexture('assets/a.png'), old = new egret.Bitmap(lease);
  sheet.addChild(old);
  assert.equal(count(view.frame(),'image'),1);
  // The picture goes with its scene, and no frame had the shapes of the next one before.
  sheet.removeChild(old);
  old.dispose();
  lease.release();
  field(view);
  const frame = view.frame();
  assert.equal(draw(frame).length,many);
  assert.ok(count(frame,'image')>many/4);
  assert.deepEqual([view.warnings,game.browser.getFrameUsage().refusedFrames],[[],0]);
});

test('shapes beside the stage or outside their clip take nothing, and what blurs into it stays',async()=>{
  await using view = await open(shown=>{
    field(shown).forEach((node,i)=>{ if (i>=30) node.x += 1000; });
    const {sheet,egret:{DisplayObjectContainer}} = shown, blurred = new DisplayObjectContainer(), cut = new DisplayObjectContainer();
    const [near,far] = [shown.disc(-20,100),shown.disc(200,100)];
    blurred.addChild(near);
    blurred.renderEffect = {blurRadius:8};
    cut.addChild(far);
    cut.clipRect = {x:0,y:0,width:50,height:50};
    sheet.addChild(blurred);
    sheet.addChild(cut);
  });
  // Enough of it goes that nothing has to wait or to be painted.
  const frame = view.frame();
  assert.deepEqual([count(frame,'mesh'),count(frame,'image')],[31,0]);
  assert.ok(draw(frame).some(({matrix})=>matrix.tx===-20));
});

test('what a game draws anew in every frame is not painted, and a sheet is painted again once it has its size',async()=>{
  let discs, live, serial = 0;
  await using view = await open(shown=>{
    discs = field(shown);
    live = shown.disc(100,100);
  });
  const step = () => {
    live.graphics.clear();
    live.graphics.beginFill(0xff0000).drawCircle(0,0,5+serial++%2).endFill();
    return view.frame();
  };
  const dots = frame => { const {regionIndex,rect} = draw(frame).find(({kind})=>kind==='image'); return frame.regions[regionIndex].packed.width/rect.width; };
  const sources = frame => frame.pages.map(({source})=>source);
  step();
  const first = step();
  near(dots(first),2);
  for (let i=0;i<5;i++) {
    const frame = step();
    assert.equal(draw(frame).at(-1).kind,'mesh');
    assert.deepEqual(sources(frame),sources(first));
  }
  // While it grows, the pictures grow with it.
  for (const scale of [1.2,1.4,1.6]) {
    view.sheet.scaleX = view.sheet.scaleY = scale;
    const frame = step();
    near(dots(frame),2);
    near(draw(frame)[0].matrix.a,scale);
  }
  for (let i=0;i<5;i++) near(dots(step()),2);
  const large = step();
  near(dots(large),3.2,.01);
  assert.deepEqual(view.warnings,[]);
  assert.equal(discs.length,many);
});

test('the opacity of a soft shape is made for the light of a player once, with a picture and without',async()=>{
  for (const blendSpace of ['srgb','linear']) {
    await using view = await open(shown=>{field(shown,0x204060,.5);},{blendSpace});
    view.frame();
    const frame = view.frame(), seen = {mesh:new Set(),image:new Set()};
    for (const command of draw(frame)) {
      if (command.kind==='mesh') seen.mesh.add(Math.round(255*Math.max(...frame.geometries[command.geometryIndex].lightColors.filter((_,i)=>i%4===3))));
      else {
        const page = pageOf(view,frame,command), {packed} = frame.regions[command.regionIndex], pixels = page.pixels();
        seen.image.add(pixels[4*((packed.y+(packed.height>>1))*page.width+packed.x+(packed.width>>1))+3]);
      }
    }
    assert.deepEqual([seen.mesh.size,seen.image.size],[1,1]);
    assert.deepEqual(seen.mesh,seen.image);
    const [alpha] = seen.image;
    // In light, less than half of a dark colour looks as half of it does among codes.
    assert.ok(blendSpace==='linear' ? alpha===128 : alpha>150,blendSpace+' '+alpha);
  }
});

test('a frame that nothing makes small enough waits once and then goes without as few shapes as it takes',()=>{
  const color = [...lights(200,100,50),1], ring = Array.from({length:30},(_,i)=>[8+7*Math.cos(i*Math.PI/15),8+7*Math.sin(i*Math.PI/15),...color]);
  const disc = () => meshOf(ring,ring.slice(2).flatMap((_,i)=>[0,i+1,i+2])), anew = () => frameOf(Array.from({length:600},()=>({mesh:disc()})));
  // Its colour is told once for all corners, in 28 bytes instead of 16 for each.
  const frame = anew(), one = 52+28+cornersOf(frame.geometries[0])-16*30;
  // What is drawn of a frame fills the packet but for less than a shape, in the order of the frame.
  const isAsLargeAsItFits = shown => {
    const {bytes} = sizeOf(shown), places = shown.commands.map(command=>command.ordinal);
    assert.ok(bytes<=BYTES&&bytes>BYTES-one,`${bytes}`);
    assert.deepEqual(places,[...places].sort((a,b)=>a-b));
  };
  // No room in the player, no page of it that is free, and shapes that are other ones in every frame.
  for (const [hasRoom,given] of [[false,{}],[true,undefined]]) {
    const told = [], fit = wingPacket(wingBakes({density:1,hasRoom:()=>hasRoom,publish:()=>given}),true,(count,{draws})=>told.push([count,draws]));
    assert.ok(fit(frame)===undefined);
    assert.deepEqual(told,[]);
    const [shown,again] = [fit(frame),fit(frame)];
    isAsLargeAsItFits(shown);
    assert.deepEqual(again.commands,shown.commands,'the same frame goes without the same shapes');
    assert.deepEqual(told,Array(2).fill([600-shown.commands.length,600]));
  }
  const images = [], fit = wingPacket(wingBakes({density:1,hasRoom:()=>true,publish(image){images.push(image);return {release(){}};}}),true);
  assert.ok(fit(anew())===undefined);
  // A game that has other shapes in every frame is not held up any more.
  for (let i=0;i<3;i++) isAsLargeAsItFits(fit(anew()));
  assert.equal(images.length,0);
  // The same one twice is what it takes.
  const next = anew();
  isAsLargeAsItFits(fit(next));
  assert.equal(fit(next).commands.length,600);
  assert.equal(images.length,1);
});

test('a frame that has nothing to show in its place does not wait, and shapes that no frame had before are pictures at once',()=>{
  const color = [...lights(200,100,50),1], ring = Array.from({length:30},(_,i)=>[8+7*Math.cos(i*Math.PI/15),8+7*Math.sin(i*Math.PI/15),...color]);
  const anew = () => frameOf(Array.from({length:600},()=>({mesh:meshOf(ring,ring.slice(2).flatMap((_,i)=>[0,i+1,i+2]))})));
  const images = [], less = [], bakes = wingBakes({density:1,hasRoom:()=>true,publish(image){images.push(image);return {release(){}};}});
  const fit = wingPacket(bakes,true,count=>less.push(count));
  for (const frame of [anew(),anew()]) {
    const shown = fit(frame,false);
    assert.equal(shown.commands.length,600);
    assert.ok(shown.commands.some(({kind})=>kind==='image'));
  }
  assert.ok(images.length>0);
  assert.deepEqual(less,[]);
});

test('a frame of too many draws goes without the smallest on the stage, and one of too many turned clips without the rarest',()=>{
  const color = [...lights(200,100,50),1], box = meshOf([[0,0,...color],[9,0,...color],[9,9,...color],[0,9,...color]],[0,1,2,0,2,3]);
  const fit = wingPacket(wingBakes({density:1,hasRoom:()=>false,publish:()=>undefined}),true);
  /** A frame of pictures, each of a thousand with a smaller one among them, which is smaller the later it comes. */
  const crowd = (count,change={}) => {
    const frame = frameOf([]);
    frame.commands = Array.from({length:count},(_,i)=>{
      const size = i%1000===7 ? 3-i/4000 : 9;
      return {kind:'image',ordinal:i,materialIndex:0,regionIndex:0,opacity:1,clips:[],rect:{x:0,y:0,width:size,height:size},matrix:{a:1,b:0,c:0,d:1,tx:i%300,ty:0}};
    });
    return {...frame,...change};
  };
  const without = (frame,shown) => frame.commands.map(({ordinal})=>ordinal).filter(ordinal=>!shown.commands.some(command=>command.ordinal===ordinal));
  const many = crowd(4099), shown = fit(many,false);
  assert.equal(shown.commands.length,4096);
  assert.deepEqual(without(many,shown),[2007,3007,4007]);
  // Pictures that are tinted and turned in their page are more than a packet, also without any shape.
  const plain = many.materials[0], tinted = crowd(4096,{materials:[{...plain,light:[.5,1,1,1]}],regions:[{...many.regions[0],quarterTurn:1}]});
  const less = fit(tinted,false), {bytes} = sizeOf(less);
  assert.ok(bytes<=BYTES&&bytes>BYTES-116,`${bytes}`);
  assert.deepEqual([7,1007,2007,3007,4007].filter(i=>!without(tinted,less).includes(i)),[],'the smallest go first');
  const frame = frameOf(Array.from({length:300},()=>({mesh:box}))), stacks = [];
  // Each two of the first two hundred have their clips together, and each of the last hundred has its own.
  frame.commands.forEach((command,i)=>{
    const stack = i<200 ? i>>1 : i;
    command.clips = stacks[stack] ??= [{matrix:{a:.6,b:.8,c:-.8,d:.6,tx:100+stack,ty:20},rect:{x:-300,y:-300,width:600,height:600}}];
  });
  const turned = fit(frame,false);
  assert.equal(sizeOf(turned).turned,128);
  assert.deepEqual(turned.commands.map(({ordinal})=>ordinal),Array.from({length:228},(_,i)=>i));
});

test('a shape at rest is painted once more at its own size, also while another one goes on growing',()=>{
  const color = [...lights(200,100,50),1], box = () => meshOf([[0,0,...color],[20,0,...color],[20,20,...color],[0,20,...color]],[0,1,2,0,2,3]);
  const [still,growing] = [box(),box()], images = [];
  const bakes = wingBakes({density:1,hasRoom:()=>true,publish(image){images.push(image);return {release(){}};}});
  let widths;
  for (let i=0;i<120;i++) {
    const size = .7+i/400, frame = frameOf([{mesh:still,matrix:{a:.8,d:.8}},{mesh:growing,matrix:{a:size,d:size,tx:100}}]);
    bakes.look(frame);
    const shapes = bakes.shapesOf(frame,()=>1000);
    bakes.refresh(shapes);
    if (i===1) assert.equal(bakes.paint(shapes,1e9),true);
    const {commands,regions} = bakes.drawn(frame);
    widths = commands.map(({regionIndex})=>regions[regionIndex].packed.width);
  }
  assert.equal(images.length,2);
  // The one that grows has the size of the drawing.
  assert.deepEqual(widths,[18,22]);
});

test('pages that are full of what is gone make room for what is there',()=>{
  const color = [...lights(200,100,50),1], released = [], images = [];
  const box = size => meshOf([[0,0,...color],[size,0,...color],[size,size,...color],[0,size,...color]],[0,1,2,0,2,3]);
  const bakes = wingBakes({density:1,hasRoom:()=>true,publish(image){images.push(image);return {release(){released.push(image);}};}});
  const paint = shapes => {
    const frame = frameOf(shapes.map(mesh=>({mesh})));
    bakes.look(frame);
    bakes.shapesOf(frame,()=>1000);
    bakes.look(frame);
    assert.equal(bakes.paint(bakes.shapesOf(frame,()=>1000),1e9),true);
    const drawn = bakes.drawn(frame);
    bakes.settle(drawn.pages);
    assert.ok(drawn.commands.every(({kind})=>kind==='image'));
    return new Set(drawn.commands.map(({regionIndex})=>drawn.pages[drawn.regions[regionIndex].pageIndex].source));
  };
  // Four of these fill a page, so four pages are sixteen.
  const boxes = Array.from({length:17},()=>box(500)), first = paint(boxes.slice(0,16));
  assert.equal(first.size,4);
  assert.equal(images.length-released.length,4);
  const [last] = paint(boxes.slice(16));
  assert.ok(!first.has(last));
  assert.equal(images.length-released.length,1);
  bakes.dispose();
  assert.equal(images.length,released.length);
});

test('a shape whose parts have no place together leaves the room to others, and so does one that covers more than a page',()=>{
  const color = [...lights(200,100,50),1], images = [];
  const box = (width,height) => ({mesh:meshOf([[0,0,...color],[width,0,...color],[width,height,...color],[0,height,...color]],[0,1,2,0,2,3])});
  const bakes = wingBakes({density:1,hasRoom:()=>true,publish(image){images.push(image);return {release(){}};}});
  // Two of the wide ones leave a page of the four, which is not enough for the other. Four of the small ones fill it.
  const frame = frameOf([box(1400,900),...Array.from({length:3},()=>box(1400,700)),...Array.from({length:5},()=>box(500,500))]);
  bakes.look(frame);
  bakes.shapesOf(frame,()=>1000);
  bakes.look(frame);
  assert.equal(bakes.paint(bakes.shapesOf(frame,()=>1000),1e9),true);
  const {commands} = bakes.drawn(frame);
  assert.deepEqual(commands.map(({kind})=>kind),['mesh',...Array(4).fill('image'),'mesh',...Array(4).fill('image'),'mesh']);
  assert.equal(images.length,4);
});
