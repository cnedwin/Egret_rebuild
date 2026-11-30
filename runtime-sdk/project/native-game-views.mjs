// SPDX-License-Identifier: Apache-2.0
import {Bitmap,Sprite,gameDragRuntime} from '@egret/engine';
import {createParagraphCache} from '@egret/engine/paragraph';
import {createNativeParagraphProvider} from './native-paragraph-provider.mjs';
import {createNativeViewConfirm} from './native-view-confirm.mjs';
import {createPlayViewSession,pointerTapActivation,clippedDisplayRect} from '@egret/engine/ui/view-session';

const abort=()=>Object.assign(new Error('Native view was retired'),{name:'AbortError'});

/** Native provider adapter, sharing the browser's view planner, painting and focus/scroll state. */
export function createNativeGameViews({engine,atlas,scope,screen,interactive,pointer,semantics,loadTexture,onError,createEditor,raster,onParagraphRaster,allowConfirm=false,allowDragAndDrop=false}) {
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
  let closed=false,glass;
  const dragOwners=new Set(),ghostHelpers=new Set();
  function requireDrag(){check();if(!allowDragAndDrop)throw Object.assign(Error('Native drag/drop requires ui.dragAndDrop admission'),{name:'NotSupportedError'});}
  function targetAt(node,x,y){
    if(!interactive()||!session.isInteractivePart(node)||!node.hitArea)return false;
    const {width,height}=screen();if(x<0||y<0||x>=width||y>=height)return false;
    const inside=(area,point)=>area.width>0&&area.height>0&&point.x>=area.x&&point.y>=area.y&&point.x<area.x+area.width&&point.y<area.y+area.height;
    try{
      if(!inside(node.hitArea,node.globalToLocal(x,y)))return false;
      // Respect actual transformed ancestor clips, not a bounding-box approximation of rotated/scrolled items.
      for(let at=node;at;at=at.parent){if(at.isDisposed||!at.visible||at.alpha===0)return false;if(at.clipRect&&!inside(at.clipRect,at.globalToLocal(x,y)))return false;if(at===engine.stage)return true;}
    }catch{}
    return false;
  }
  function dragAndDrop(){
    requireDrag();if(dragOwners.size>=16)throw RangeError('Too many native drag/drop owners');
    if(!glass){glass=scope.use(new Sprite());glass.touchEnabled=false;glass.touchChildren=false;engine.stage.addChild(glass);}
    const made=gameDragRuntime.createDragAndDrop({engine,scope,input:pointer,layer:glass,ignoreAdditionalContacts:true,
      sourceAllowed:node=>interactive()&&session.isInteractivePart(node),targetAt});
    const guarded=callback=>(...args)=>{try{return callback(...args);}catch(cause){failed(cause);}};
    const ghosts=new Set();let retired=false;
    const adapter=Object.freeze({
      source(node,options){if(retired)throw Error('Native drag/drop owner retired');if(!node?.hitArea||!options||typeof options.data!=='function'||(options.ghost!==undefined&&typeof options.ghost!=='function'))throw TypeError('Native drag source requires a named authored hit area and data');
        return made.source({node,data:options.data,...(options.ghost&&{ghost:data=>{const sprite=options.ghost(data);if(!sprite||typeof sprite!== 'object')throw TypeError('Native drag ghost');
          if(ghostHelpers.has(sprite)&&!ghosts.has(sprite)){if(ghosts.size>=32)throw RangeError('Too many retained drag ghosts');ghosts.add(sprite);}return sprite;}})});},
      target(node,options){if(retired)throw Error('Native drag/drop owner retired');if(!node?.hitArea||!options||typeof options.drop!=='function'||(options.accepts!==undefined&&typeof options.accepts!=='function')||(options.hover!==undefined&&typeof options.hover!=='function'))throw TypeError('Native drop target requires an authored hit area and drop');
        return made.target({node,drop:guarded(options.drop),...(options.accepts&&{accepts:options.accepts}),...(options.hover&&{hover:guarded(options.hover)})});},
      get dragging(){return made.dragging;},sync:()=>made.sync(),dispose(){if(retired)return;retired=true;dragOwners.delete(adapter);try{made.dispose();}finally{for(const node of ghosts){ghostHelpers.delete(node);if(!node.isDisposed)node.dispose();}ghosts.clear();}}
    });dragOwners.add(adapter);return adapter;
  }
  function check(){if(closed)throw Error('Native view owner closed');if(errors.length)throw errors.shift();}
  return Object.freeze({
    dragAndDrop,
    sprite(draw,layer){requireDrag();const node=scope.use(game.sprite(draw,layer));ghostHelpers.add(node);return node;},
    text(words,options){requireDrag();return scope.use(game.text(words,options));},
    confirm(message,options){check();if(!dialogs)throw Object.assign(Error('Native confirm requires ui.confirm admission'),{name:'NotSupportedError'});return dialogs.confirm(message,options);},
    show(description,options={}){
      check();
      if(typeof raster?.graphemes==="function")paragraphCache??=createParagraphCache(engine.assets,{provider:createNativeParagraphProvider(raster,{signal:scope.signal,onRaster:onParagraphRaster})});
      return session.view(description,{...options,paragraphCache:options.paragraphCache??paragraphCache});
    },
    tick(seconds=0){check();session.tick(seconds);for(const owner of dragOwners)owner.sync();for(const text of texts)text.sync();semantics.publish();check();},
    arrange(){check();session.arrange();for(const owner of dragOwners)owner.sync();for(const text of texts)text.sync();semantics.publish();check();},
    capturesTarget(target){if(session.modalActive)return true;for(let node=target;node;node=node.parent)if(node===ui)return true;return false;},
    keyDown(sample){check();return session.keyDown(sample,false);},
    padButtons(pressed){check();return session.padButtons(pressed,false);},
    wheel(x,y,delta,mode=0){check();return session.wheel(x,y,delta,mode);},
    dispose(){
      if(closed)return;closed=true;const failures=[];
      const cleanup=action=>{try{action();}catch(cause){failures.push(cause);}};
      for(const owner of [...dragOwners])cleanup(()=>owner.dispose());
      cleanup(()=>session.reset());cleanup(()=>paragraphCache?.dispose());
      cleanup(()=>{if(glass&&!glass.isDisposed)glass.dispose();});cleanup(()=>{if(!ui.isDisposed)ui.dispose();});
      ghostHelpers.clear();texts.clear();if(failures.length)throw new AggregateError(failures,'Native view disposal failed');
    }
  });
}
