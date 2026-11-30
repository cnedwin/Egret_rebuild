// SPDX-License-Identifier: Apache-2.0
import {Bitmap,Sprite} from '@egret/engine';
import {createParagraphCache} from '@egret/engine/paragraph';
import {createNativeParagraphProvider} from './native-paragraph-provider.mjs';
import {createNativeViewConfirm} from './native-view-confirm.mjs';
import {createPlayViewSession,pointerTapActivation,clippedDisplayRect} from '@egret/engine/ui/view-session';

const abort=()=>Object.assign(new Error('Native view was retired'),{name:'AbortError'});

/** Native provider adapter, sharing the browser's view planner, painting and focus/scroll state. */
export function createNativeGameViews({engine,atlas,scope,screen,interactive,pointer,semantics,loadTexture,onError,createEditor,raster,onParagraphRaster,allowConfirm=false}) {
  const ui=scope.use(new Sprite());
  engine.stage.addChild(ui);
  const texts=new Set();
  const errors=[];let paragraphCache;
  const failed=cause=>{
    if(cause?.name==='AbortError')return;
    if(onError)onError(cause);
    else if(!errors.length)errors.push(cause);
  };
  const alive=node=>{
    for(let at=node;at;at=at.parent){
      if(at.isDisposed||!at.visible||at.alpha===0)return false;
      if(at===engine.stage)return true;
    }
    return false;
  };
  class OwnedSprite extends Sprite {
    constructor(cleanup){super();this.cleanup=cleanup;}
    dispose(){if(this.isDisposed)return;const end=this.cleanup;this.cleanup=undefined;try{end?.();}finally{super.dispose();}}
  }
  class AtlasText extends OwnedSprite {
    constructor(words,options){
      super(()=>{texts.delete(this);this.label?.dispose();});
      this.options=options;this.words=String(words);this.tint=options.color??0xffffff;this.fontSize=options.size??24;
      this.version=0;this.active=true;this.touchEnabled=false;
      this.x=options.x??0;this.y=options.y??0;
      this.open=atlas.createAtlasLabel({...this.style(),scope});
      this.open.then(label=>{
        if(this.isDisposed){label.dispose();throw abort();}
        this.label=label;this.addChild(label.display);label.display.touchEnabled=false;
        label.set(this.style());label.setRasterActive(this.active);
      }).catch(failed);
      texts.add(this);
      this.update();
    }
    style(){return {text:this.words,color:this.tint,fontSize:this.fontSize,fontFamily:this.options.fontFamily??'sans-serif',
      fontWeight:this.options.fontWeight??(this.options.bold?700:400),italic:this.options.italic??false,locale:this.options.locale??'en'};}
    get text(){return this.words;} set text(value){const next=String(value);if(next!==this.words){this.words=next;this.update();}}
    get color(){return this.tint;} set color(value){if(Number.isInteger(value)&&value>=0&&value<=0xffffff&&value!==this.tint){this.tint=value;this.update();}}
    get size(){return this.fontSize;} set size(value){if(Number.isFinite(value)&&value>0&&value!==this.fontSize){this.fontSize=value;this.update();}}
    get ready(){return this.pending;}
    position(){
      if(!this.label||this.isDisposed)return;
      const {bounds,display}=this.label;
      display.x=-(this.options.align==='center'?bounds.width/2:this.options.align==='right'?bounds.width:0);
      display.y=-(this.options.baseline==='middle'?bounds.height/2:0);
    }
    update(){
      const version=++this.version;
      if(this.label)this.label.set(this.style());
      this.pending=this.open.then(async label=>{
        if(this.isDisposed||!this.active||this.version!==version)throw abort();
        // The same native label owns every revision; a stale readiness must reject.
        await label.ready;
        if(this.isDisposed||!this.active||this.version!==version)throw abort();
        this.position();
      });
      this.pending.catch(failed);
    }
    sync(){
      const part=this.parent, area=part?.hitArea;
      const active=alive(this)&&(!area||clippedDisplayRect(part,area,screen())!==undefined);
      if(active!==this.active){
        this.active=active;
        if(this.label){this.label.setRasterActive(active);if(active)this.update();}
      }
      if(active)this.position();
    }
  }
  function parent(layer){return typeof layer==='object'&&layer?layer:ui;}
  const game={
    engine,ui,
    get screen(){const value=screen();return {x:0,y:0,width:value.width,height:value.height};},
    get safe(){return screen().safe;},
    get orientation(){const {width,height}=screen();return width<height?'portrait':'landscape';},
    get paused(){return !interactive();},
    get surface(){const value=screen();return {stage:engine.stage,pointer,screen:{width:value.width,height:value.height,scale:value.scale}};},
    sprite(draw,layer){const node=new Sprite();parent(layer).addChild(node);if(draw)draw(node.graphics);return node;},
    remove(node){if(!node.isDisposed)node.dispose();},
    text(words,options={}){const text=new AtlasText(words,options);parent(options.layer).addChild(text);return text;},
    async image(url,options={}){
      const lease=await loadTexture(url);
      if(scope.signal.aborted){lease.release();throw abort();}
      let allowed=false;
      const node=new OwnedSprite(()=>lease.release());
      try{
        const image=new Bitmap(lease);
        const source=image.sourceRect;
        if(options.width!==undefined&&source?.width)image.scaleX=options.width/source.width;
        if(options.height!==undefined&&source?.height)image.scaleY=options.height/source.height;
        image.touchEnabled=false;node.addChild(image);
        node.x=options.x??0;node.y=options.y??0;
        parent(options.layer).addChild(node);
        allowed=true;return node;
      }finally{if(!allowed)node.dispose();}
    },
    onTap(node,callback){
      node.touchEnabled=true;
      node.on(pointer.events.tap,event=>{try{callback(pointerTapActivation(node,event));}catch(error){failed(error);}});
    }
  };
  let dialogs;
  const session=createPlayViewSession(game,{failed,semantics:()=>semantics,
    uiScale:()=>screen().scale,createEditor,paragraphModule:()=>import('@egret/engine/paragraph'),
    ...(allowConfirm&&{createDialogs:context=>(dialogs=createNativeViewConfirm(context,{screen,raster}))})});
  let closed=false;
  function check(){if(closed)throw Error('Native view owner closed');if(errors.length)throw errors.shift();}
  return Object.freeze({
    confirm(message,options){check();if(!dialogs)throw Object.assign(Error('Native confirm requires ui.confirm admission'),{name:'NotSupportedError'});return dialogs.confirm(message,options);},
    show(description,options={}){
      check();
      if(typeof raster?.graphemes==="function")paragraphCache??=createParagraphCache(engine.assets,{provider:createNativeParagraphProvider(raster,{signal:scope.signal,onRaster:onParagraphRaster})});
      return session.view(description,{...options,paragraphCache:options.paragraphCache??paragraphCache});
    },
    tick(seconds=0){check();session.tick(seconds);for(const text of texts)text.sync();semantics.publish();check();},
    arrange(){check();session.arrange();for(const text of texts)text.sync();semantics.publish();check();},
    capturesTarget(target){if(session.modalActive)return true;for(let node=target;node;node=node.parent)if(node===ui)return true;return false;},
    keyDown(sample){check();return session.keyDown(sample,false);},
    padButtons(pressed){check();return session.padButtons(pressed,false);},
    wheel(x,y,delta,mode=0){check();return session.wheel(x,y,delta,mode);},
    dispose(){if(closed)return;closed=true;session.reset();paragraphCache?.dispose();if(!ui.isDisposed)ui.dispose();texts.clear();}
  });
}
