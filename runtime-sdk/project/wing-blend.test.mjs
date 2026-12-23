// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {design,encode,fixture} from './wing-session.fixture.mjs';
import {opacityInLight} from './wing-blend.mjs';

const toLight = code => code <= .04045 ? code/12.92 : ((code+.055)/1.055)**2.4;
const toCode = light => light <= .0031308 ? 12.92*light : 1.055*light**(1/2.4)-.055;
const codes = color => [color>>>16,color>>>8&255,color&255].map(value=>value/255);
const mean = color => codes(color).reduce((sum,value)=>sum+value)/3;
/** How far, of 255, what a player shows is from what a page shows: over grounds from black to white, for each channel. */
function apart(color,authored,given) {
  const found = [];
  for (let ground=0;ground<=20;ground++) for (const code of codes(color)) {
    const page = authored*code+(1-authored)*ground/20, player = toCode(given*toLight(code)+(1-given)*toLight(ground/20));
    found.push(255*Math.abs(page-player));
  }
  return {most:Math.max(...found),mean:found.reduce((sum,value)=>sum+value)/found.length};
}

async function open(build,options={}) {
  const {host,open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,setup:game=>build({game,egret})});
  });
  const session = await start();
  let tick = 0;
  return {frame(){elapse(20);encode(session,++tick);return session.capture(tick);},async [Symbol.asyncDispose](){await session.close();}};
}
/** A shape that a game draws, on the stage. */
function shape({game,egret},draw) {
  const made = new egret.Shape();
  draw(made.graphics);
  game.browser.stage.addChild(made);
  return made;
}

test('a dark fill looks in a player nearly as in a page over any ground, and a bright one much nearer than before',()=>{
  for (const opacity of [.05,.1,.25,.4,.5,.62,.75,.9]) {
    for (const color of [0,0x080a1a,0x120e30]) {
      const {most,mean:usual} = apart(color,opacity,opacityInLight(mean(color),opacity));
      assert.ok(most<20&&usual<6,[color,opacity,most,usual].join());
    }
    for (const color of [0xffffff,0xfff2d9]) assert.ok(apart(color,opacity,opacityInLight(mean(color),opacity)).mean<
      .6*apart(color,opacity,opacity).mean,color+' '+opacity);
    // One opacity cannot do for three channels that want different ones. It is no worse than before.
    for (const color of [0xff3333,0x3366ff,0x808080,0xffcc4d]) assert.ok(apart(color,opacity,opacityInLight(mean(color),opacity)).mean<
      apart(color,opacity,opacity).mean+1,color+' '+opacity);
  }
  assert.ok(apart(0,.62,.62).most>60);
  for (const value of [0,.2,.46,.5,.8,1]) assert.ok(opacityInLight(value,0)===0&&opacityInLight(value,1)===1,String(value));
});

test('the fills of a game that mixes colours by their codes are given to the player for linear light',async()=>{
  const veil = scene=>shape(scene,graphics=>graphics.beginFill(0x080a1a,.62).drawRect(0,0,320,200).endFill());
  const near = (actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' '+expected);
  let made;
  await using view = await open(scene=>{made = veil(scene);});
  const [rect] = view.frame().commands.filter(({kind})=>kind==='rect');
  near(rect.opacity*rect.fillAlpha,opacityInLight(mean(0x080a1a),.62));
  assert.ok(rect.opacity>.8);
  // The encoder keeps the bytes of a command that is the same object as in the frame before.
  assert.equal(view.frame().commands.find(({kind})=>kind==='rect'),rect);
  made.alpha = .5;
  const fading = view.frame().commands.find(({kind})=>kind==='rect');
  near(fading.opacity*fading.fillAlpha,opacityInLight(mean(0x080a1a),.31));
  await using plain = await open(veil,{blendSpace:'linear'});
  const kept = plain.frame().commands.find(({kind})=>kind==='rect');
  near(kept.opacity*kept.fillAlpha,.62);
});

test('the corners of a shape that cover nothing or all stay, and those between are for linear light',async()=>{
  let made;
  await using view = await open(scene=>{
    made = shape(scene,graphics=>graphics.lineStyle(2,0xe0a04a).beginFill(0x120e30,.75).drawRoundRect(10,10,120,40,20,20).endFill());
    const across = new scene.egret.Matrix();
    across.createGradientBox(40,40,0,180,80);
    shape(scene,graphics=>graphics.beginGradientFill('linear',[0xffffff,0xffffff,0xffffff],[0,.3,1],[0,128,255],across).drawCircle(200,100,20).endFill());
    shape(scene,graphics=>graphics.beginFill(0,.4).drawCircle(200,150,20).endFill()).alpha = .5;
  });
  const opacities = frame=>frame.commands.filter(({kind})=>kind==='mesh').map(({geometryIndex,opacity})=>{
    const {lightColors} = frame.geometries[geometryIndex];
    return [opacity,[...new Set(Array.from(lightColors.filter((_,i)=>i%4===3),value=>value.toFixed(3)))].sort()];
  });
  const frame = view.frame(), [panel,disc,shade] = opacities(frame), of = (color,opacity)=>opacityInLight(mean(color),opacity);
  assert.deepEqual(panel,[1,[of(0x120e30,.75).toFixed(3),'1.000']]);
  assert.equal(disc[0],1);
  assert.deepEqual([disc[1][0],disc[1].at(-1)],['0.000','1.000']);
  assert.ok(disc[1].includes(of(0xffffff,.3).toFixed(3)),disc[1].join());
  assert.deepEqual(shade[1],[of(0,.4).toFixed(3)]);
  assert.ok(Math.abs(shade[0]*of(0,.4)-of(0,.2))<1e-6);
  const mesh = value=>value.geometries[value.commands.find(({kind})=>kind==='mesh').geometryIndex];
  assert.equal(mesh(view.frame()),mesh(frame));
  made.visible = false;
  assert.equal(opacities(view.frame()).length,2);
});

test('a picture and what adds light keep the opacity that they have',async()=>{
  await using view = await open(async scene=>{
    const {game,egret} = scene, texture = await game.browser.loadTexture('assets/a.png');
    const picture = new egret.Bitmap(texture);
    picture.alpha = .5;
    game.browser.stage.addChild(picture);
    const glow = shape(scene,graphics=>graphics.beginFill(0xffffff,.5).drawRect(0,0,9,9).endFill());
    glow.sharedMaterial = egret.createSharedMaterial2D({blend:'add-accumulate'});
  });
  assert.deepEqual(view.frame().commands.filter(({kind})=>kind!=='barrier').map(({opacity,fillAlpha=1})=>opacity*fillAlpha),[.5,.5]);
});
