// SPDX-License-Identifier: Apache-2.0
import {Bitmap,DisplayObject,Sprite,gameDragRuntime} from '@egret/engine';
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
    constructor(words,options,owner=scope){
      super(()=>{texts.delete(this);this.label?.dispose();});
      this.options=options;this.words=String(words);this.tint=options.color??0xffffff;this.fontSize=options.size??24;
      this.version=0;this.active=true;this.touchEnabled=false;
      this.x=options.x??0;this.y=options.y??0;
      this.open=atlas.createAtlasLabel({...this.style(),scope:owner});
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
    sprite(draw,layer){const node=new Sprite();try{parent(layer).addChild(node);if(draw)draw(node.graphics);return node;}catch(cause){node.dispose();throw cause;}},
    remove(node){if(!node.isDisposed)node.dispose();},
    text(words,options={},owner=scope){const text=new AtlasText(words,options,owner);parent(options.layer).addChild(text);return text;},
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
  const dragOwners=new Set(),ghostHelpers=new Map();
  let creatingGhost;
  function helperAt(node){
    for(let at=node;at;at=at.parent){const helper=ghostHelpers.get(at);if(helper)return helper;}
  }
  function retireHelper(helper){
    if(!helper||ghostHelpers.get(helper.node)!==helper)return;
    ghostHelpers.delete(helper.node);helper.scope.dispose();
  }
  function makeHelper(layer,factory){
    const parent=helperAt(layer);
    if(parent)return parent.scope.use(factory(parent.scope));
    // Independent child scopes release replaced helper nodes, labels and cleanup registrations immediately.
    // A game may retain one adopted ghost, or other explicitly created helpers until host closure.
    if(ghostHelpers.size>=128)throw RangeError('Too many unretired native view helpers');
    const owner=engine.createScope();
    let node;
    try{
      node=owner.use(factory(owner));
      check(); // A drawing callback may have closed the owning native UI.
      const helper={node,scope:owner,dragOwner:undefined};
      ghostHelpers.set(node,helper);creatingGhost?.add(helper);return node;
    }catch(cause){owner.dispose();throw cause;}
  }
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
    requireDrag();
    if(dragOwners.size>=16)throw RangeError('Too many native drag/drop owners');
    if(!glass){glass=scope.use(new Sprite());glass.touchEnabled=false;glass.touchChildren=false;engine.stage.addChild(glass);}
    const ownerScope=engine.createScope();
    let made,lastGhost,pendingGhost,retired=false;
    const guarded=callback=>(...args)=>{try{return callback(...args);}catch(cause){failed(cause);}};
    function buildGhost(factory,data){
      const prior=creatingGhost,created=new Set();creatingGhost=created;
      let selected;
      try{
        const ghost=factory(data);
        if(!(ghost instanceof DisplayObject)||ghost.isDisposed)throw TypeError('Native drag ghost');
        const helper=helperAt(ghost);
        if(helper&&helper.node!==ghost)throw TypeError('Return the native helper root as a drag ghost');
        if(helper&&created.has(helper))selected=helper;
        pendingGhost=selected;
        return ghost;
      }finally{
        creatingGhost=prior;
        for(const helper of created)if(helper!==selected)retireHelper(helper);
      }
    }
    function admitGhost(ghost){
      const helper=ghostHelpers.get(ghost);
      if(helper?.dragOwner&&helper.dragOwner!==adapter)throw Error('Native drag helper already belongs to another owner');
      if(lastGhost&&lastGhost!==helper)retireHelper(lastGhost);
      lastGhost=helper;pendingGhost=undefined;
      if(helper)helper.dragOwner=adapter;
    }
    function retireGhost(ghost,reason){
      if(reason==='abandoned'){
        if(pendingGhost?.node===ghost)retireHelper(pendingGhost);
        pendingGhost=undefined;return;
      }
      // Reusable detached ghosts hold no active raster page. External nodes are borrowed, never disposed here.
      for(const text of texts){
        for(let at=text;at;at=at.parent)if(at===ghost){text.sync();break;}
      }
    }
    try{
      made=gameDragRuntime.createDragAndDrop({engine,scope:ownerScope,input:pointer,layer:glass,ignoreAdditionalContacts:true,
        sourceAllowed:node=>interactive()&&session.isInteractivePart(node),targetAt,admitGhost,retireGhost});
    }catch(cause){ownerScope.dispose();throw cause;}
    const adapter=Object.freeze({
      source(node,options){
        if(retired)throw Error('Native drag/drop owner retired');
        if(!node?.hitArea||!options||typeof options.data!=='function'||(options.ghost!==undefined&&typeof options.ghost!=='function'))
          throw TypeError('Native drag source requires a named authored hit area and data');
        return made.source({node,data:options.data,...(options.ghost&&{ghost:data=>buildGhost(options.ghost,data)})});
      },
      target(node,options){
        if(retired)throw Error('Native drag/drop owner retired');
        if(!node?.hitArea||!options||typeof options.drop!=='function'||(options.accepts!==undefined&&typeof options.accepts!=='function')||(options.hover!==undefined&&typeof options.hover!=='function'))
          throw TypeError('Native drop target requires an authored hit area and drop');
        return made.target({node,drop:guarded(options.drop),...(options.accepts&&{accepts:options.accepts}),...(options.hover&&{hover:guarded(options.hover)})});
      },
      get dragging(){return made.dragging;},
      sync:()=>made.sync(),
      dispose(){
        if(retired)return;retired=true;dragOwners.delete(adapter);
        try{made.dispose();}
        finally{
          try{retireHelper(lastGhost);retireHelper(pendingGhost);}
          finally{lastGhost=undefined;pendingGhost=undefined;ownerScope.dispose();}
        }
      }
    });
    dragOwners.add(adapter);return adapter;
  }
  function check(){if(closed)throw Error('Native view owner closed');if(errors.length)throw errors.shift();}
  return Object.freeze({
    dragAndDrop,
    sprite(draw,layer){requireDrag();return makeHelper(layer,()=>game.sprite(draw,layer));},
    text(words,options){requireDrag();return makeHelper(options?.layer,owner=>game.text(words,options,owner));},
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
      for(const helper of [...ghostHelpers.values()])cleanup(()=>retireHelper(helper));
      cleanup(()=>session.reset());cleanup(()=>paragraphCache?.dispose());
      cleanup(()=>{if(glass&&!glass.isDisposed)glass.dispose();});cleanup(()=>{if(!ui.isDisposed)ui.dispose();});
      ghostHelpers.clear();texts.clear();if(failures.length)throw new AggregateError(failures,'Native view disposal failed');
    }
  });
}
