// SPDX-License-Identifier: Apache-2.0
// What a game of Wing asks of its page, and what the player answers.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createImageData2D} from '@egret/engine';
import {design,encode,fixture} from './wing-session.fixture.mjs';

async function open(build,player) {
  let game;
  const {host,open:start,elapse} = fixture('2d',session=>
    session.play({...design,async setup(made){game = made;await build?.({game,...session});}}));
  player?.(host);
  const session = await start();
  let tick = 0;
  return {game,host,session,frame(milliseconds=20){elapse(milliseconds);return encode(session,++tick);},
    async [Symbol.asyncDispose](){await session.close();}};
}
const noted = async(...names) => (await readFile(new URL('../../packages/engine/dist/web/game/BrowserGame.d.ts',import.meta.url),'utf8'))
  .match(/^export interface BrowserGame \{\n(.*?)^\}/ms)[1].match(/^ {4}(?:readonly )?\w+(?=[(:])/gm)
  .map(line=>line.trim().split(' ').at(-1)).filter(name=>!names.includes(name));

test('game.browser has each member of a browser game, and those without an answer say why',async()=>{
  await using view = await open();
  const {browser} = view.game;
  // A player tells of no wheel, has no page to show a panel in, and no rate until the game sets one.
  const members = await noted('hover','stats','frameRate');
  assert.ok(members.length>=29);
  assert.deepEqual(members.filter(name=>browser[name]===undefined),[]);
  assert.deepEqual([browser.backend,browser.hover,browser.stats],['native',undefined,undefined]);
  assert.deepEqual([browser.unitsPerCssPixel,browser.toStage(3,4)],[1,{x:3,y:4}]);
  assert.deepEqual(browser.getFrameUsage().limits,{pages:64,regions:4096,imageBytes:64*1024*1024});
  assert.equal(browser.getStartupTiming().firstSubmitMs,0);
  assert.equal(typeof browser.onContextChange(()=>{}),'function');
  assert.throws(()=>browser.onContextChange(),{code:'BROWSER_GAME_OPTIONS_INVALID'});
  await browser.host.whenIdle();
  assert.equal(browser.host.getStatus().pendingFrames,0);
  for (const name of ['createParagraphLabel','textureFromStaticGraphics','drawFrame'])
    assert.throws(()=>browser[name](),error=>error.name==='NotSupportedError'&&error.message.startsWith(`game.browser.${name} is not in a native game: `));
  const label = browser.createLabel({text:'lamp',style:{size:20}});
  for (let i=0;i<20;i++) {view.frame();await new Promise(resolve=>setImmediate(resolve));}
  assert.equal(typeof (await label).display.x,'number');
  assert.equal(browser.getLabelStatus().atlasLabels,1);
});

test('a hit area is as large as a finger, in the units of its node',async()=>{
  await using view = await open(({game,egret:{Shape}})=>{
    const dot = new Shape();
    dot.graphics.beginFill(0xffffff).drawRect(10,10,4,4).endFill();
    dot.scaleX = 2;
    game.browser.stage.addChild(dot);
    assert.deepEqual(game.browser.padHitArea(dot),{x:1,y:-10,width:22,height:44});
    assert.deepEqual(game.browser.padHitArea(dot,0),{x:10,y:10,width:4,height:4});
    // A node without extent gets a finite area, which counts once it is shown again.
    dot.scaleX = 0;
    const {width,height} = game.browser.padHitArea(dot);
    assert.ok(Number.isFinite(width)&&width>=44&&height>=44);
    assert.throws(()=>game.browser.padHitArea(dot,-1),{code:'BROWSER_GAME_OPTIONS_INVALID'});
    assert.throws(()=>game.browser.padHitArea(),{code:'BROWSER_GAME_OPTIONS_INVALID'});
  });
  view.frame();
});

test('the picture helpers of a page decode and draw with the player',async()=>{
  const png = Uint8Array.of(0x89,0x50,0x4e,0x47), color = [100,130,140,255];
  const canvas = (width,height) => {
    let shown;
    return {width,height,getContext:()=>({drawImage(source){shown = source;},getImageData:()=>({data:Uint8ClampedArray.from(shown.data)})})};
  };
  await using view = await open(async({game,egret,hostPorts})=>{
    const {decodeBrowserImage,textureFromCanvas,createAssetRef,createAssetType,isTexture,createBrowserImageTextureProvider} = egret;
    // An exported game has the canvas of its page environment. Without one, the refusal names what takes pixels.
    await assert.rejects(decodeBrowserImage(png),/^NotSupportedError: A canvas is not in a native game: .* game\.browser\.textureFromPixels/);
    hostPorts.createCanvas = canvas;
    for (const texture of [await decodeBrowserImage(png),textureFromCanvas({width:1,height:1,data:color})]) {
      assert.deepEqual([texture.width,texture.height],[1,1]);
      texture.dispose();
    }
    await assert.rejects(decodeBrowserImage(Uint8Array.of(1,2,3)),{code:'BROWSER_IMAGE_FORMAT_UNKNOWN'});
    // An asset type of the game itself. Its picture is on the stage, and the session gives it to the player.
    const {assets} = game.browser.engine, own = createAssetType('own',isTexture);
    assets.register(own,createBrowserImageTextureProvider({readBytes:async()=>png}));
    game.browser.stage.addChild(new egret.Bitmap(await assets.acquire(createAssetRef(own,'one'))));
  },host=>{host.images.decode = async()=>createImageData2D({width:1,height:1,pixels:Uint8Array.from(color)});});
  view.frame();
  assert.equal(view.session.currentPages().filter(({source})=>source.width===1).length,1);
});

test('saves of a database are saves of the player, each there as soon as it is set',async()=>{
  await using view = await open(async({egret})=>{
    const saves = await egret.openIndexedDBSaveStorage({database:'lamps'}), other = await egret.openIndexedDBSaveStorage({database:'boats'});
    saves.setItem('oil',7);
    assert.deepEqual([saves.getItem('oil'),other.getItem('oil')],['7',null]);
    await saves.flush();
    saves.setItem('wick','1');
    saves.removeItem('wick');
    saves.close();
    assert.throws(()=>saves.setItem('oil','8'),{code:'BROWSER_STORAGE_CLOSED'});
    await assert.rejects(egret.openIndexedDBSaveStorage(),{code:'BROWSER_STORAGE_OPTIONS_INVALID'});
  });
  assert.equal(view.host.storage.getItem('lamps/oil'),'7');
  assert.equal(view.host.storage.getItem('lamps/wick'),null);
});

test('named actions take the keys and the mouse of the player, and are let go as it goes to the background',async()=>{
  let actions, bound;
  await using view = await open(({egret,hostPorts})=>{
    actions = egret.createInputActions({jump:{type:'button',bindings:['Key:Space','Mouse:0']},aim:{type:'button',bindings:['Mouse:2']}});
    bound = egret.bindBrowserInputActions(actions,{pointerTarget:hostPorts.canvas});
  },host=>{
    host.keyboardAndMouse = true;
    host.sharedGameCapabilities.push('input.keyboard');
  });
  const held = () => {bound.poll();view.frame();return actions.pressed('jump');};
  const {session} = view;
  session.dispatchKey('down',{code:'Space',key:' '});
  assert.equal(held(),true);
  session.dispatchKey('up',{code:'Space',key:' '});
  assert.equal(held(),false);
  session.input({type:'down',id:1,x:4,y:4});
  assert.equal(held(),true);
  session.input({type:'up',id:1,x:4,y:4});
  assert.equal(held(),false);
  // While the mouse holds the right button, the left one goes down and up as moves of it.
  const mouse = (type,button,buttons) => session.input({type,id:1,x:4,y:4,pointerType:'mouse',button,buttons});
  mouse('down',2,2);
  assert.equal(held(),false);
  mouse('move',0,3);
  assert.equal(held(),true);
  mouse('move',-1,3);
  assert.equal(held(),true);
  mouse('move',0,2);
  assert.equal(held(),false);
  mouse('up',2,0);
  // A press that is taken back lets go of every button that was down in it, whichever began it.
  mouse('down',2,2);
  mouse('move',0,3);
  assert.deepEqual([held(),actions.pressed('aim')],[true,true]);
  mouse('cancel',0,0);
  assert.deepEqual([held(),actions.pressed('aim')],[false,false]);
  session.dispatchKey('down',{code:'Space',key:' '});
  session.pause();session.resume();
  assert.equal(held(),false);
  bound.dispose();
  session.dispatchKey('down',{code:'Space',key:' '});
  assert.equal(held(),false);
});

test('the engine has the frames of a page while a game is open',async()=>{
  assert.equal(globalThis.requestAnimationFrame,undefined);
  const drawn = [], errors = [], {error} = console;
  {
    await using first = await open();
    await using second = await open();
    assert.equal(requestAnimationFrame(()=>drawn.push('left')),1);
    cancelAnimationFrame(1);
    requestAnimationFrame(now=>{drawn.push(now);requestAnimationFrame(()=>drawn.push('next'));});
    console.error = value => errors.push(value);
    try {
      requestAnimationFrame(()=>{throw Error('A menu failed');});
      first.frame();
      reportError(Error('An observer failed'));
    } finally {console.error = error;}
    assert.equal(drawn.length,1);
    assert.equal(typeof drawn[0],'number');
    assert.match(String(errors),/A menu failed.*An observer failed/);
    second.frame();
    assert.equal(drawn[1],'next');
    requestAnimationFrame(()=>drawn.push('late'));
  }
  assert.deepEqual([globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame,globalThis.reportError],[undefined,undefined,undefined]);
  assert.equal(drawn.length,2);
});
