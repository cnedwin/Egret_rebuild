import { createSharedWebGL2Host, type AssetLease, type DisplayObject, type PlayGame,
  type SharedLayerWebGL2Host, type Sprite, type Texture } from '@egret/2d';

type Frames = NonNullable<ReturnType<typeof capture>>;

/** Egret's solid-Graphics baker cannot sample slot textures or glyph atlases. Capture the
 * authored display tree and bake it in a retained Egret GPU layer, which supports both. */
function capture(game:PlayGame, source:Sprite, width:number, height:number, labels:readonly Sprite[]) {
  const stage=game.engine.stage, parent=source.parent, index=parent?.getChildIndex(source);
  // Readiness belongs to the current visible atlas revision, not the time
  // this work entered the FIFO. Never publish a capture of a hidden master.
  let ancestor:DisplayObject|undefined=source;
  while(ancestor && ancestor.visible && ancestor.alpha>0 && ancestor!==stage)ancestor=ancestor.parent;
  if(ancestor!==stage)return;
  const regions=labels.map(label=>{
    const r=label.getBounds();
    return {x:2*(width/2+label.x+r.x),y:2*(height/2+label.y+r.y),w:2*r.width,h:2*r.height};
  });
  if(regions.some(r=>r.w<=0||r.h<=0))return;
  const shown:DisplayObject[]=[];
  const x=source.x,y=source.y,sx=source.scaleX,sy=source.scaleY,visible=source.visible;
  const options={width:width*2,height:height*2,clearAlpha:0,outputAlpha:'premultiplied' as const};
  // Isolate only during synchronous capture. No stage frame, input or await occurs here.
  try {
    for(let i=0;i<stage.numChildren;i++){
      const child=stage.getChildAt(i);
      if(child.visible){shown.push(child);child.visible=false;}
    }
    const clear=game.engine.captureSharedFrame({...options,width:options.width*2});
    stage.addChild(source);source.visible=true;
    source.x=width;source.y=height;source.scaleX=source.scaleY=2;
    const face=game.engine.captureSharedFrame(options);
    // A matching plate without lettering distinguishes real ink from any
    // marks already in the illustration. Moving the labels preserves their
    // atlas revisions; no render tick occurs before their positions return.
    const positions=labels.map(label=>label.x);
    try{
      labels.forEach(label=>{label.x+=width*3;});
      return {clear,face,plate:game.engine.captureSharedFrame(options),regions};
    }finally{labels.forEach((label,i)=>{label.x=positions[i];});}
  } finally {
    source.x=x;source.y=y;source.scaleX=sx;source.scaleY=sy;source.visible=visible;
    if(parent)parent.addChildAt(source,index!);
    else if(source.parent===stage)stage.removeChild(source);
    for(const child of shown)child.visible=true;
  }
}

function hasLettering(bytes:Uint8Array,width:number,height:number,regions:Frames['regions']){
  return regions.every(r=>{
    let ink=0;
    const minimumInk=Math.max(8,Math.ceil(r.w*r.h*.012));
    for(let y=Math.max(0,Math.floor(r.y));y<Math.min(height,Math.ceil(r.y+r.h));y++){
      for(let x=Math.max(0,Math.floor(r.x));x<Math.min(width,Math.ceil(r.x+r.w));x++){
        const i=(y*width*2+x)*4, j=i+width*4;
        const difference=Math.max(Math.abs(bytes[i]-bytes[j]),Math.abs(bytes[i+1]-bytes[j+1]),
          Math.abs(bytes[i+2]-bytes[j+2]),Math.abs(bytes[i+3]-bytes[j+3]));
        if(difference>=20 && ++ink>=minimumInk)return true;
      }
    }
    return false;
  });
}

class FaceRenderer {
  private host?:SharedLayerWebGL2Host;
  private failed=new WeakSet<PlayGame>();
  private tail:Promise<void>=Promise.resolve();
  private closed=false;

  dispose() {
    this.closed=true;
    void this.tail.then(()=>this.host?.close()).catch(()=>{});
  }
  texture(game:PlayGame,source:Sprite,width:number,height:number,alive:()=>boolean,labels:readonly Sprite[]):Promise<AssetLease<Texture>|undefined> {
    const task=this.tail.then(async()=>{
      if(this.closed||!alive())throw new Error('Face retired');
      if(this.failed.has(game))throw new Error('Face renderer unavailable on this screen');
      const frames=capture(game,source,width,height,labels);
      if(!frames)return;
      // Fall back for this screen, then allow a fresh screen to recover from a transient startup failure.
      if(!this.host){
        try {this.host=await this.open(frames);}catch(error){this.failed.add(game);throw error;}
      }
      const host=this.host;
      const layer=host.createSharedLayer2D();
      const plate=host.createSharedLayer2D();
      try {
        await layer.update(frames.face);
        await plate.update(frames.plate);
        // The retained layer is host-local. Publish it as a regular game Texture so it
        // travels with the rack/draft display tree, including glow, tilt and masking.
        const readback=host.requestReadback();
        void readback.catch(()=>{});
        const w=frames.face.width,h=frames.face.height;
        host.renderSharedFrameWithLayers(frames.clear,[{layer,x:0,y:0,width:w,height:h},
          {layer:plate,x:w,y:0,width:w,height:h}]);
        const pixels=await readback;
        if(this.closed||!alive())throw new Error('Face retired');
        if(!hasLettering(pixels.bytes,w,h,frames.regions))return;
        const rgba=new Uint8Array(w*h*4); // Egret readback is top-down premultiplied sRGB.
        for(let y=0;y<h;y++)rgba.set(pixels.bytes.subarray(y*w*8,y*w*8+w*4),y*w*4);
        for(let i=0;i<rgba.length;i+=4){
          const alpha=rgba[i+3];if(alpha===0||alpha===255)continue;
          for(let channel=0;channel<3;channel++)rgba[i+channel]=Math.min(255,Math.round(rgba[i+channel]*255/alpha));
        }
        return game.browser.textureFromPixels(w,h,rgba);
      } finally {plate.dispose();layer.dispose();}
    });
    this.tail=task.then(()=>{},()=>{});
    return task;
  }
  private async open(frames:Frames) {
    const host=createSharedWebGL2Host({canvas:document.createElement('canvas'),pixelRatio:1,
      outputAlpha:'premultiplied',enableReadback:true,
      blendSpace:frames.face.colorRecipe==='egret.linear-srgb-pma/1'?'linear':'srgb'});
    try {await host.start();return host;}catch(error){await host.close();throw error;}
  }
}
// Screen changes replace the PlayGame wrapper but keep the engine and its GPU host.
const renderers=new WeakMap<PlayGame['scope'],FaceRenderer>();
export function renderFace(game:PlayGame,source:Sprite,width:number,height:number,alive:()=>boolean,labels:readonly Sprite[]) {
  let renderer=renderers.get(game.scope);
  if(!renderer){renderer=game.scope.use(new FaceRenderer());renderers.set(game.scope,renderer);}
  return renderer.texture(game,source,width,height,alive,labels);
}
