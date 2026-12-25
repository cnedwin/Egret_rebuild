import { Bitmap, NineSliceBitmap, Sprite, type AssetLease, type PlayGame, type Scope, type Texture } from '@egret/2d';
import { renderFace } from './face-renderer.ts';
import { soft } from './pen.ts';
import type { WingContext } from '@egret/wing/runtime';

/** Wing restarts the UI tree on a page turn. The browser game's root scope stays
 * alive, so a scene's own leases and listeners follow this empty display node. */
class PaperScene extends Sprite {
  constructor(readonly local:Scope){super();}
  override dispose(){try{this.local.dispose();}finally{super.dispose();}}
}
const owners=new WeakMap<Sprite,PaperScene>();
export function paperSceneScope(game:PlayGame):Scope {
  const current=owners.get(game.ui);
  if(current&&!current.isDisposed)return current.local;
  const owner=new PaperScene(game.engine.createScope());
  game.ui.addChild(owner);
  owners.set(game.ui,owner);
  return owner.local;
}

/** The warm paper border is UI chrome. Each scene owns one texture and borrows it
 * for all NineSliceBitmaps, so a glossary sheet keeps the same corner widths as a slip. */
function borderSheet() {
  const sheet=document.createElement('canvas');
  sheet.width=sheet.height=32;
  const ctx=sheet.getContext('2d')!;
  ctx.fillStyle='#ead9b6'; ctx.fillRect(0,0,32,32);
  ctx.strokeStyle='#ae956c'; ctx.lineWidth=1;ctx.strokeRect(.5,.5,31,31);
  ctx.strokeStyle='#cfb98f';ctx.strokeRect(3.5,3.5,25,25);
  for(const x of [4,25])for(const y of [4,25]) {
    ctx.fillStyle='#ad8f61';ctx.fillRect(x,y,3,1);ctx.fillRect(x+1,y-1,1,3);
  }
  return sheet;
}

type Lease=AssetLease<Texture>;
type PaperCache={borders:Map<string,Promise<Lease>>, faces:Map<string,Face>};
const caches=new WeakMap<object,PaperCache>();
function cache(game:PlayGame):PaperCache {
  const scope=paperSceneScope(game);
  let c=caches.get(scope);
  if(!c){
    const created:PaperCache={borders:new Map(),faces:new Map()};
    scope.use({dispose:()=>{
      for(const face of created.faces.values())face.dispose();
      created.faces.clear();created.borders.clear();caches.delete(scope);
    }});
    c=created;
    caches.set(scope,c);
  }
  return c;
}
export function paperBacking(game:PlayGame,wing:WingContext,layer:Sprite,width:number,height:number,slot='panel-border') {
  if(typeof document==='undefined')return;
  const scope=paperSceneScope(game);
  const c=cache(game), url=wing.asset(slot);
  let pending=c.borders.get(url);
  if(!pending){
    pending=url?game.browser.loadTexture(url):game.browser.textureFromCanvas(borderSheet());
    c.borders.set(url,pending);
  }
  void pending.then(texture=>{
    if(scope.signal.aborted || layer.isDisposed)return;
    // Fourteen source pixels protect the drawn corners of each 96px master.
    const edge=url?14:7;
    const sheet=new NineSliceBitmap(texture,{width,height,insets:{left:edge,right:edge,top:edge,bottom:edge}});
    sheet.x=-width/2;sheet.y=-height/2;
    layer.addChildAt(sheet,0);
  }).catch(()=>{/* The paper-coloured Graphics surface already fills this rectangle. */});
}

type Composition={source:Sprite, art:Sprite, labels:readonly Sprite[], ready:()=>Promise<void>};
type Compose=(parent:Sprite,transient?:boolean)=>Composition;

/** A master survives a rapidly removed draft thumbnail and is shared by every copy.
 * The placeholder is off-stage spatially, still attached so Wing can prepare its glyphs. */
class Face {
  private readonly views=new Set<Sprite>();
  private readonly images=new Map<Sprite,Bitmap>();
  private readonly master:Composition;
  private readonly previews=new Map<Sprite,Sprite>();
  private lease?:Lease;
  private stopped=false;
  private busy=false;
  private timer?:ReturnType<typeof setTimeout>;
  private lastArt?:object;
  private failed=false;

  constructor(private game:PlayGame,private parking:Sprite,private compose:Compose,
    private width:number,private height:number,private needsArt:()=>boolean){
    this.master=compose(parking);
    this.schedule(0);
  }
  mount(view:Sprite){
    this.views.add(view);
    if(this.lease)this.show(view,this.lease);
    else if(this.master.source.parent===this.parking)view.addChild(this.master.source);
    else this.livePreview(view);
    this.schedule(0);
  }
  private livePreview(view:Sprite){
    const preview=this.compose(view,true);
    this.previews.set(view,preview.source);
    void preview.ready().catch(()=>{});
  }
  private prepareMaster(){
    const source=this.master.source, parent=source.parent;
    source.visible=true;
    // A shared face may first be mounted in the host's example. That entire
    // rack disappears during scoring even while the player's drafts are visible.
    let ancestor=parent;
    while(ancestor && ancestor.visible && ancestor.alpha>0){
      if(ancestor===this.game.engine.stage)return;
      ancestor=ancestor.parent;
    }
    if(parent instanceof Sprite && this.views.has(parent))this.livePreview(parent);
    this.parking.addChild(source);
  }
  unmount(view:Sprite){
    if(!this.stopped&&this.master.source.parent===view)this.parking.addChild(this.master.source);
    this.views.delete(view);this.images.delete(view);this.previews.delete(view);
  }
  private show(view:Sprite,lease:Lease){
    const bitmap=new Bitmap(lease);
    bitmap.sharedMaterial=soft;
    bitmap.x=-this.width/2;bitmap.y=-this.height/2;
    bitmap.scaleX=bitmap.scaleY=.5;
    view.addChild(bitmap);
    const preview=this.previews.get(view);
    if(preview){preview.dispose();this.previews.delete(view);}
    const old=this.images.get(view);
    old?.dispose();
    this.images.set(view,bitmap);
  }
  private schedule(delay:number){
    if(this.timer!==undefined||this.stopped||this.failed)return;
    this.timer=setTimeout(()=>{this.timer=undefined;this.check();},delay);
  }
  private check(){
    if(this.stopped)return;
    for(const view of this.views){
      let ancestor=view.parent;
      while(ancestor&&ancestor!==this.game.engine.stage)ancestor=ancestor.parent;
      if(!ancestor)this.unmount(view);
    }
    if(!this.views.size)return;
    const {art,source}=this.master;
    // Wing swaps the slot's mounted bitmap after a workbench replacement has decoded.
    const visual=art.numChildren>1?art.getChildAt(art.numChildren-1):this.needsArt()?undefined:art;
    if(visual&&visual!==this.lastArt&&!this.busy&&!this.failed){
      this.busy=true;
      this.prepareMaster();
      void this.master.ready().then(()=>renderFace(this.game,source,this.width,this.height,()=>!this.stopped,this.master.labels)).then(lease=>{
        // Keep the live master and every draft preview until all the lettering
        // has actually reached this candidate texture.
        if(!lease)return;
        if(this.stopped){lease.release();return;}
        const old=this.lease;
        this.lease=lease;this.lastArt=visual;
        this.parking.addChild(source);source.visible=false;
        for(const view of this.views)this.show(view,lease);
        old?.release();
      }).catch((error)=>{
        if(this.stopped||error?.name==='AbortError')return;
        // Without a render target the slip keeps its live picture and lettering; no texture is retried.
        this.failed=true;
      }).finally(()=>{this.busy=false;});
    }
    if(!this.failed)this.schedule(this.lease?500:40);
  }
  dispose(){
    this.stopped=true;clearTimeout(this.timer);
    this.views.clear();this.images.clear();this.previews.clear();this.lease?.release();
  }
}
class FaceView extends Sprite {
  constructor(readonly face:Face){super();}
  override dispose(){if(!this.isDisposed)this.face.unmount(this);super.dispose();}
}

export function cacheFace(game:PlayGame,outer:Sprite,key:string,width:number,height:number,
  displayWidth:number,displayHeight:number,needsArt:()=>boolean,compose:Compose){
  const c=cache(game);
  let face=c.faces.get(key);
  if(!face){
    const parking=game.sprite(undefined,owners.get(game.ui)!);
    parking.x=-2048;
    parking.y=c.faces.size*(height+8);
    face=new Face(game,parking,compose,width,height,needsArt);
    c.faces.set(key,face);
  }
  const view=new FaceView(face);
  // One scale both ways, so the picture and the lettering keep their shape on a shorter rack or draft slip.
  view.scaleX=view.scaleY=Math.min(displayWidth/width,displayHeight/height);
  outer.addChild(view);
  face.mount(view);
}
