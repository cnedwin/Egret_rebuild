// SPDX-License-Identifier: Apache-2.0
import {
  Bitmap, Sprite, createAssetRef, createAssetType, createEngine, createImageData2D,
  createSequenceClip, createTexture, isTexture
} from '@egret/engine';
import {createSequenceController} from '@egret/engine/animation';
import {createPointerInput} from '@egret/engine/input';
import {createActionControl, createScrollControl} from '@egret/engine/ui';
import {AnimationMixer3D, Scene3D, createAmbientLight3D, createPerspectiveCamera3D} from '@egret/engine/world3d';
import {createPortableWorld3D, loadPortableGlb} from '@egret/native-world3d';
import {makeHudAtlas} from './lettering.mjs';

const width = 320, height = 192, cycle = 2;
const saveKey = 'wind-pennant/v1';
const textureType = createAssetType('wind-pennant-hud',isTexture);

function checkpoint(storage) {
  const text = storage.getItem(saveKey);
  if (text !== null) {
    try {
      const value = JSON.parse(text);
      if (typeof value?.playing === 'boolean' && Number.isFinite(value.position) &&
          value.position >= 0 && value.position <= cycle && Number.isFinite(value.offset) &&
          value.offset >= 0 && value.offset <= 192) return value;
    } catch { /* Start at the trailhead if an older checkpoint cannot be read. */ }
  }
  return {playing:true,position:0,offset:0};
}

export async function openGame(host) {
  const saved = checkpoint(host.storage);
  const engine = await createEngine({host}), scope = engine.createScope();
  async function close() {
    try { scope.dispose(); } finally { await engine.dispose(); }
  }
  try {
    const model = scope.use(await loadPortableGlb(host.assets,'pennant.egret-model',{signal:host.signal}));
    const scene = new Scene3D();
    scene.background = [0.01033,0.02624,0.03955];
    scene.addChild(model.scene);
    scene.addChild(createAmbientLight3D({color:0xffffff,intensity:1}));
    const camera = createPerspectiveCamera3D({fov:44,aspect:width/height,near:0.1,far:20});
    camera.setPosition(0,0,2.5);
    const mixer = new AnimationMixer3D(model.scene);
    const wind = mixer.clipAction(model.animations[0]).play();
    wind.paused = true;
    scope.use({dispose:() => wind.stop()});

    const atlas = makeHudAtlas();
    const source = createImageData2D(atlas);
    engine.assets.register(textureType,{load:() => createTexture(source),dispose:t => t.dispose()});
    const [lease] = await engine.createAssetGroup(scope,[createAssetRef(textureType,'controls')]).ready;

    function box(x,y,w,h,color,interactive = false) {
      const sprite = scope.use(new Sprite());
      sprite.x = x; sprite.y = y;
      sprite.graphics.beginFill(color).drawRect(0,0,w,h).endFill();
      if (interactive) {
        sprite.touchEnabled = true;
        sprite.hitArea = {x:0,y:0,width:w,height:h};
      }
      engine.stage.addChild(sprite);
      return sprite;
    }
    function label(x,y,rect,scale = 1) {
      const bitmap = scope.use(new Bitmap(lease));
      bitmap.sourceRect = rect;
      bitmap.x = x; bitmap.y = y;
      bitmap.scaleX = bitmap.scaleY = scale;
      engine.stage.addChild(bitmap);
      return bitmap;
    }

    box(0,0,width,36,0x182b35);
    label(12,8,{x:0,y:0,width:98,height:10},2);
    const lamps = label(246,13,{x:0,y:40,width:32,height:5},2);
    box(0,132,width,60,0x182b35);
    const playButton = box(8,143,80,37,0x24564e,true);
    const playLabel = label(20,155,{x:0,y:14,width:30,height:7},2);
    const seekButton = box(96,143,80,37,0x355366,true);
    label(112,155,{x:68,y:14,width:24,height:7},2);
    const strip = label(184,138,{x:0,y:27,width:96,height:7});
    box(184,156,96,12,0x47616e);
    const thumb = box(184,150,32,24,0x80efcc,true);
    const input = createPointerInput({engine,scope,width,height,capacity:10});
    const contacts = new Map();
    let eventTime = 0, thumbContact;
    function route(event) {
      const sample = {globalX:event.x,globalY:event.y,buttons:event.type === 'up' ? 0 : 1,timestamp:++eventTime};
      if (event.type === 'down') {
        const session = input.begin({...sample,pointerId:event.id,pointerType:'touch'});
        if (session) {
          contacts.set(event.id,session);
          if (thumbContact === undefined && scroll.dragging) thumbContact = event.id;
        }
        return;
      }
      const session = contacts.get(event.id);
      if (!session) return;
      if (event.type === 'move') input.move(session,sample);
      else {
        contacts.delete(event.id);
        if (event.type === 'cancel') input.cancel(session,'pointercancel');
        else input.end(session,sample);
        if (event.id === thumbContact) {
          thumbContact = undefined;
          if (event.type === 'up') save();
        }
      }
    }

    const clip = createSequenceClip({atlasWidth:atlas.width,atlasHeight:atlas.height,
      frames:[0,1,2,3].map(index => ({x:index*32,y:40,width:32,height:5,durationSeconds:0.5}))});
    const sequence = createSequenceController(engine,scope,lamps,clip,{
      profile:'egret.sequence-control/1',totalPlays:'infinite'
    });
    engine.advanceTime(0);
    sequence.start();
    sequence.seek({timeSeconds:saved.position});
    let playing = saved.playing;
    if (!playing) sequence.pause();
    function refreshPlayLabel() {
      playLabel.sourceRect = {x:playing ? 0 : 36,y:14,width:30,height:7};
    }
    function refreshScroll(offset) {
      strip.sourceRect = {x:Math.round(offset),y:27,width:96,height:7};
      thumb.x = 184 + offset/3;
      sequence.setRate(1 + offset/192);
    }
    const scroll = scope.use(createScrollControl({
      axis:'x',viewportLength:96,contentLength:288,offset:saved.offset,
      thumb:{input,target:thumb,trackLength:96},
      onScroll:refreshScroll
    }));
    refreshPlayLabel();
    refreshScroll(scroll.offset);

    function save() {
      host.storage.setItem(saveKey,JSON.stringify({playing,position:sequence.getStatus().positionSeconds,offset:scroll.offset}));
    }
    scope.use(createActionControl({input,target:playButton,activation:'tap',onActivate() {
      playing = !playing;
      if (playing) sequence.resume(); else sequence.pause();
      refreshPlayLabel();
      save();
    }}));
    scope.use(createActionControl({input,target:seekButton,activation:'tap',onActivate() {
      playing = false;
      sequence.pause();
      sequence.seek({timeSeconds:1});
      refreshPlayLabel();
      save();
    }}));

    let elapsed = 0, lastTime;
    return {
      width,height,input:route,
      pages:[...model.pages,{slot:2,source,width:atlas.width,height:atlas.height,pixels:() => atlas.pixels}],
      world3D:createPortableWorld3D(() => ({scene,camera}),{skinning:true,residentGeometry:true}),
      pause() {
        lastTime = undefined;
        save();
      },
      resume() { lastTime = undefined; },
      capture() {
        const now = Date.now();
        if (lastTime !== undefined) elapsed += Math.min(0.25,Math.max(0,(now-lastTime)/1000));
        lastTime = now;
        engine.advanceTime(elapsed);
        // The same foreground clock drives the authored two-bone GLB pose and HUD lamps.
        const position = sequence.getStatus().positionSeconds;
        wind.time = Math.min(position,cycle-position) * wind.clip.duration;
        mixer.update(0);
        return engine.captureSharedFrame({width,height,clearAlpha:0,outputAlpha:'premultiplied'});
      },
      close
    };
  } catch (error) { await close(); throw error; }
}
