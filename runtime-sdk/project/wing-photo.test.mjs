// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,Matrix,Mesh2D,Shape,Sprite,createAssetRef,createAssetType,createEngine,createImageData2D,createSharedGeometry2D,
  createSharedMaterial2D,createTexture,isTexture} from '@egret/engine';
import {captureHost} from '../scene/scene.mjs';
import {paintFrame,wingPhotos} from './wing-photo.mjs';

/** A stage to put things on, and what a photograph of it has at a place: red, green, blue and alpha. */
async function studio(t,{width = 8,height = 8,density = 1} = {}) {
  const engine = await createEngine({host:captureHost()}), {stage,assets} = engine, scope = engine.createScope();
  t.after(()=>engine.dispose());
  const size = {width:width*density,height:height*density,density}, images = createAssetType('test.photo',isTexture), given = new Map();
  assets.register(images,{load:async ({id})=>createTexture(given.get(id)),dispose:texture=>texture.dispose()});
  const capture = () => engine.captureSharedFrame({width,height,clearAlpha:0});
  function shoot() {
    const {value,done} = paintFrame(capture(),size).next();
    assert.ok(done);
    const bytes = new Uint8Array(value.buffer);
    return (x,y) => [...bytes.subarray(4*(y*size.width+x),4*(y*size.width+x)+4)];
  }
  const shape = (color,x,y,wide,high,alpha = 1,parent = stage) => {
    const drawn = parent.addChild(new Shape());
    drawn.graphics.beginFill(color,alpha).drawRect(x,y,wide,high).endFill();
    return drawn;
  };
  /** A lease of a picture, of which `dotOf` gives the four bytes at a place. */
  async function picture(wide,high,dotOf) {
    const id = String(given.size), pixels = Uint8Array.from({length:4*wide*high},(_,i)=>dotOf((i>>2)%wide,Math.floor((i>>2)/wide))[i%4]);
    given.set(id,createImageData2D({width:wide,height:high,pixels}));
    return scope.use(await assets.acquire(createAssetRef(images,id),{signal:scope.signal}));
  }
  return {engine,stage,size,capture,shoot,shape,picture};
}
/** Each code is no further than `most` from what it should be. */
function near(found,wanted,most = 1) {
  assert.ok(found.every((code,i)=>Math.abs(code-wanted[i])<=most),`${found} is not ${wanted}`);
}

test('colours are mixed by their codes, and what nothing covers stays clear',async t=>{
  const {shape,shoot} = await studio(t);
  shape(0xffffff,0,0,8,4);
  shape(0x000000,0,0,4,8,.5);
  const at = shoot();
  // Half of black over white is the code 128 in a page. By light it would be 188.
  near(at(1,1),[128,128,128,255]);
  assert.deepEqual(at(6,1),[255,255,255,255]);
  near(at(1,6),[0,0,0,128]);
  assert.deepEqual(at(6,6),[0,0,0,0]);
});

test('a picture is shown at another size, turned, mirrored and tinted',async t=>{
  const {picture,shoot,stage} = await studio(t,{width:16,height:8});
  const quarters = (x,y)=>[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,0,255]][2*y+x];
  const lease = await picture(2,2,quarters), large = stage.addChild(new Bitmap(lease)), turned = stage.addChild(new Bitmap(lease));
  Object.assign(large,{scaleX:4,scaleY:4,sharedMaterial:createSharedMaterial2D({filter:'nearest'})});
  Object.assign(turned,{x:16,scaleX:4,scaleY:4,rotation:90,sharedMaterial:createSharedMaterial2D({filter:'nearest'})});
  let at = shoot();
  assert.deepEqual([at(1,1),at(6,1),at(1,6),at(6,6)],[quarters(0,0),quarters(1,0),quarters(0,1),quarters(1,1)]);
  assert.deepEqual([at(9,1),at(14,1),at(9,6),at(14,6)],[quarters(0,1),quarters(0,0),quarters(1,1),quarters(1,0)]);
  // Between two dots a smooth picture goes on evenly, and it is held at its edges.
  large.sharedMaterial = createSharedMaterial2D({filter:'linear',light:[1,1,1,.5]});
  Object.assign(turned,{x:8,scaleX:-4,rotation:0,visible:false});
  at = shoot();
  near(at(0,0),[255,0,0,128]);
  near(at(3,0),[255*.625,255*.375,0,128],3);
  stage.removeChild(large);
  turned.visible = true;
  at = shoot();
  assert.deepEqual([at(1,1),at(6,1)],[quarters(1,0),quarters(0,0)]);
});

test('light is added, and colours are multiplied, screened and taken away as in a page',async t=>{
  const {shape,shoot,stage} = await studio(t);
  const under = [40,60,200], own = [140,100,120], half = 128/255;
  const blends = {
    'add-accumulate':(d,s)=>Math.min(255,d+s*half),
    'multiply-factor':(d,s)=>d*(s*half/255+1-half),
    screen:(d,s)=>d+s*half-d*s*half/255,
    erase:d=>d
  };
  shape(0x283cc8,0,0,8,8);
  const over = shape(0x8c6478,0,0,4,8,half);
  for (const [blend,mix] of Object.entries(blends)) {
    over.sharedMaterial = createSharedMaterial2D({blend});
    const at = shoot();
    near(at(1,1),[...under.map((code,i)=>mix(code,own[i])),blend === 'erase' ? 127 : 255],2);
    assert.deepEqual(at(6,1),[...under,255]);
  }
  over.graphics.clear().beginFill(0).drawRect(0,0,4,8).endFill();
  assert.deepEqual(shoot()(1,1),[0,0,0,0]);
});

test('clips, masks and groups cut what they hold, and a group fades as one',async t=>{
  const {shape,shoot,stage} = await studio(t,{width:12,height:12});
  shape(0xffffff,0,0,12,12);
  const clipped = stage.addChild(new Sprite());
  clipped.clipRect = {x:0,y:0,width:4,height:4};
  shape(0xff0000,0,0,12,12,1,clipped);
  const group = stage.addChild(new Sprite());
  group.x = 6;
  shape(0x0000ff,0,0,4,4,1,group);
  shape(0x0000ff,2,2,4,4,1,group);
  group.renderEffect = {colorMatrix:[1,0,0,0,0, 0,1,0,0,0, 0,0,1,0,0, 0,0,0,.5,0]};
  const masked = stage.addChild(new Sprite()), hole = stage.addChild(new Shape());
  shape(0x00ff00,0,6,12,6,1,masked);
  hole.graphics.beginFill(0).drawRect(0,8,6,2).endFill();
  masked.mask = hole;
  const at = shoot();
  assert.deepEqual([at(1,1),at(4,1),at(1,4)],[[255,0,0,255],[255,255,255,255],[255,255,255,255]]);
  // Where the two parts of the group lie on each other there is no more of them than elsewhere.
  for (const place of [[7,1],[9,3],[11,5]]) near(at(...place),[128,128,255,255]);
  assert.deepEqual([at(1,8),at(1,9),at(1,7),at(7,8)],[[0,255,0,255],[0,255,0,255],[255,255,255,255],[255,255,255,255]]);
});

test('a blur, a glow and an outline are spread as far as in a page',async t=>{
  const {shape,shoot,stage} = await studio(t,{width:20,height:9});
  const dot = shape(0xff0000,4,4,1,1), other = shape(0x00ff00,14,4,1,1);
  dot.renderEffect = {blurRadius:1};
  other.renderEffect = {outline:{color:0x0000ff,width:2}};
  let at = shoot();
  // The mean of nine dots, of which one is red.
  near(at(4,4),[255,0,0,28],2);
  near(at(3,3),[255,0,0,28],2);
  assert.deepEqual([at(2,4),at(14,4),at(12,4),at(12,2),at(11,4)],[[0,0,0,0],[0,255,0,255],[0,0,255,255],[0,0,255,255],[0,0,0,0]]);
  other.renderEffect = {glow:{color:0x0000ff,blur:1,strength:4,offsetX:3}};
  at = shoot();
  near(at(17,4),[0,0,255,113],3);
  assert.deepEqual([at(14,4),at(19,4)],[[0,255,0,255],[0,0,0,0]]);
});

test('a mesh has the colours of its corners, and no dot of it is drawn twice or left out',async t=>{
  const {shoot,stage,picture} = await studio(t,{width:16,height:16}), white = await picture(1,1,()=>[255,255,255,255]);
  const fan = (lights,opacity) => createSharedGeometry2D({positions:Float32Array.of(0,0,16,0,16,16,0,16),uvs:Float32Array.of(0,0,1,0,1,1,0,1),
    lightColors:Float32Array.from(lights.flatMap(light=>[light,light,light,opacity])),darkColors:new Float32Array(12),indices:Uint16Array.of(0,1,2,0,2,3)});
  const mesh = stage.addChild(new Mesh2D(white,fan([1,1,1,1],.5)));
  let at = shoot();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) near(at(x,y),[255,255,255,128]);
  stage.removeChild(mesh);
  // Light goes on evenly from one side to the other, and its code is told at each dot.
  stage.addChild(new Mesh2D(white,fan([0,1,1,0],1)));
  at = shoot();
  for (const x of [0,5,11]) {
    const light = (x+.5)/16, code = 255*(1.055*light**(1/2.4)-.055);
    near(at(x,9),[code,code,code,255],2);
  }
  stage.removeChildren();
  const plain = stage.addChild(new Shape());
  plain.graphics.beginGradientFill('linear',[0xff0000,0x0000ff],[1,.5],[0,255],new Matrix(16/1638.4,0,0,16/1638.4,8,8)).drawRect(0,0,16,16).endFill();
  at = shoot();
  for (const x of [0,6,15]) {
    const part = (x+.5)/16;
    near(at(x,4),[255*(1-part),0,255*part,255*(1-part/2)],3);
  }
});

test('a photograph takes a few milliseconds of a frame at most, and shows the stage as it was when it was asked for',async t=>{
  const {shape,stage,engine} = await studio(t,{width:64,height:64});
  const ground = shape(0x204060,0,0,64,64);
  for (let i = 0; i < 40; i++) shape(0xffffff,0,0,64,64,.01);
  // A clock of its own: every look at it takes a tenth of a millisecond, as a row does where scripts are not compiled.
  let time = 0, canvas;
  const now = () => time += .1, sizes = [[], []];
  const photos = wingPhotos({now,capture:options=>engine.captureSharedFrame(options),createCanvas:(width,height)=>({width,height,data:new Uint8Array(4*width*height)})});
  // The display shows 60 frames a second. A pause of the game is no slow frame.
  for (let i = 0; i < 40; i++) photos.work(time,1000/60);
  photos.work(time,60000);
  for (let i = 0; i < 40; i++) photos.work(time,1000/60);
  const taken = photos.take({width:64,height:64,density:1}).then(made=>canvas = made);
  stage.removeChild(ground);
  // Every second frame of this game has taken twelve milliseconds itself.
  for (let i = 0; i < 1000 && canvas === undefined; i++) {
    const before = time;
    photos.work(before-(i%2)*12,1000/60);
    sizes[i%2].push(time-before);
    await Promise.resolve();
    await Promise.resolve();
  }
  assert.equal(await taken,canvas);
  // 41 draws and the end have 64 rows each.
  const [longest,longestLate] = sizes.map(list=>Math.max(...list)), count = sizes.flat().length;
  assert.ok(count > 40 && longest < 8.6 && longestLate < 3.5,`${count} parts, the longest of ${longest} and ${longestLate} ms`);
  const [red,green,blue,alpha] = canvas.data.subarray(4*(32*64+32));
  assert.ok(red > 32 && green > 64 && blue > 96 && alpha === 255,[red,green,blue,alpha].join());
  assert.throws(()=>canvas.toDataURL(),{name:'NotSupportedError'});
  // One that is not ready when the game closes is refused.
  const late = photos.take({width:64,height:64,density:1});
  photos.dispose(Error('closed'));
  await assert.rejects(late,/closed/);
});
