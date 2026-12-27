import { Bitmap, type AssetLease, type PlayGame, type Sprite, type Texture } from '@egret/2d';

export const lamplight=0xffb95f;
// The lights and shadows of the fight are small pictures without an edge, made once and shown as large as they are
// needed. A gradient shape suits what stands alone, such as a card or a title. It has hundreds of corners, though, and
// an installed player takes only so many of them in a frame, while a picture has four at any size.
const across=96;
type LightPicture=Promise<AssetLease<Texture>|undefined>;
const made=new WeakMap<object,Map<string,LightPicture>>();
/** A picture in one colour. `opacity` tells how much of it there is at a point from -1 to 1 across and down. */
function shade(game:PlayGame,name:string,color:number,opacity:(u:number,v:number)=>number) {
  // Wing wraps the browser anew for each scene. These shared lights live for the game.
  let pictures=made.get(game.scope);
  if(!pictures)made.set(game.scope,pictures=new Map());
  const key=name+color;
  let picture=pictures.get(key);
  if(!picture){
    const pixels=new Uint8Array(across*across*4),at=(i:number)=>(2*i+1)/across-1;
    for(let i=0;i<across*across;i++)
      pixels.set([color>>16,color>>8&255,color&255,Math.round(255*opacity(at(i%across),at(Math.floor(i/across))))],i*4);
    picture=game.browser.textureFromPixels(across,across,pixels).catch(()=>{
      // Leave out this optional light. The next visit can try the same colour again.
      if(pictures.get(key)===picture)pictures.delete(key);
      return undefined;
    });
    pictures.set(key,picture);
  }
  return picture;
}
function show(game:PlayGame,layer:Sprite,picture:LightPicture,rx:number,ry:number) {
  const scope=game.scope,root=game.sprite(undefined,layer);
  void picture.then(lease=>{
    if(!lease || scope.state!=='open' || root.isDisposed)return;
    const image=root.addChild(scope.use(new Bitmap(lease)));
    image.x=-rx;image.y=-ry;
    image.scaleX=2*rx/across;image.scaleY=2*ry/across;
  });
  return root;
}

/** A soft spot about the middle of a new sprite: `rx` to each side, `ry` up and down. Light is added to what lies under
 * it, a shadow is laid over it. `strength` is how much of the colour there is in the middle. */
export function softSpot(game:PlayGame,layer:Sprite,color:number,rx:number,ry=rx,{strength=1,light=true}={}) {
  const root=show(game,layer,shade(game,'spot',color,(u,v)=>Math.max(0,1-Math.hypot(u,v))**2),rx,ry);
  root.alpha=strength;
  if(light)root.blendMode='add';
  return root;
}

/** Night about the middle of a new sprite: clear for `clear` units, and then darker and darker out to `far`. */
export function nightfall(game:PlayGame,layer:Sprite,color:number,clear:number,far:number,darkness:number) {
  const width=1700,height=1200;
  return show(game,layer,shade(game,'night',color,(u,v)=>{
    const t=Math.max(0,Math.min(1,(Math.hypot(u*width,v*height*1.3)-clear)/(far-clear)));
    return darkness*t*(2-t);
  }),width,height);
}
