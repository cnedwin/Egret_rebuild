import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import { effectTexture } from './effectTexture.ts';
import type { Run } from '../state.ts';
import type { BeaconLight } from './beaconView.ts';
import { data } from '../data.ts';

/** Projected light, wind and wakes use different spaces. None is collidable.
 * Only atmosphere at the edge of the view may cross the silhouettes of enemies. */
export function harborAir(game:PlayGame, ground:Sprite, overhead:Sprite) {
  const scope = game.scope, dock=data.map.id==='dock';
  const depth=game.sprite(undefined,ground);
  const wakes=game.sprite(undefined,ground);
  const shadow=game.sprite(g=>g.beginFill(0x010b12,.34).drawEllipse(-18,-4,36,12).endFill(),ground);
  const fringe=game.sprite(undefined,overhead);
  const spray=game.sprite(undefined,overhead);
  const currents:Sprite[]=[];
  // Bake the broad, dithered pools once. Share a single texture between all
  // moving banks of fog and release its lease with this visit to the harbor.
  const ready=effectTexture(game,512,256,ctx=>{
    let state=107;
    const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
    for(let i=0;i<70;i++){
      const x=84+rand()*344,y=84+rand()*88,r=20+rand()*62;
      const color=dock?'139,200,225':'62,213,220';
      const falloff=ctx.createRadialGradient(x,y,0,x,y,r);
      falloff.addColorStop(0,'rgba('+color+',0.23)');
      falloff.addColorStop(1,'rgba('+color+',0)');
      ctx.fillStyle=falloff;ctx.fillRect(x-r,y-r,2*r,2*r);
    }
  }).then(lease=>{
    if(!lease)return;
    if(scope.state!=='open'){lease.release();return;}
    scope.use(lease);
    for(let i=0;i<5;i++){
      const field=game.sprite(undefined,i<3?depth:fringe);
      const bank=field.addChild(scope.use(new Bitmap(lease)));
      bank.x=-256;bank.y=-128;
      field.scaleX=i<3?1.62:1.89;field.scaleY=i<3?.94:1.25;
      field.rotation=i%2?-16:-29;
      field.alpha=i<3?.33:.18;
      currents.push(field);
    }
  });
  const marks:{x:number;y:number;age:number}[]=[];
  let distance=-99;
  const steps=game.sprite(g=>{
    for(let i=0;i<40;i++){
      const x=(i*89)%401, y=(i*31)%153;
      g.lineStyle(1,0x82d3ce,.18+(i%4)*.085)
        .moveTo(x,y).lineTo(x+3+i%9,y-1-i%3).endFill();
    }
  },depth);
  // Moonlight comes through the cloud in three shafts. Each is brightest along its middle and has no edge.
  const shafts=game.sprite(g=>{
    const tint=0x9fe6ee,slope=.44;
    for(let i=0;i<3;i++){
      const w=54+i*44,x=i*92-i*i*8,fall=920,to=w/(1+slope*slope);
      g.beginLinearGradientFill(x,0,x+to,to*slope,[{offset:0,color:tint,alpha:0},{offset:.5,color:tint,alpha:.17-i*.03},{offset:1,color:tint,alpha:0}])
        .moveTo(x,0).lineTo(x+w,0).lineTo(x+w-slope*fall,fall).lineTo(x-slope*fall,fall).lineTo(x,0).endFill();
    }
  },depth);
  shafts.blendMode='add';
  const particles=Array.from({length:24},(_,i)=>game.sprite(g=>{
    if(i%4===0)g.beginFill(0xffcf73).moveTo(-1,0).lineTo(0,-3).lineTo(1,0)
      .lineTo(0,2).lineTo(-1,0).endFill();
    else g.lineStyle(1,0xbbebe8).moveTo(0,0).lineTo(-4,8+i%7).endFill();
  },spray));
  const reduced=()=>game.reducedMotion;
  function paint(r:Run,dt:number,compact:boolean,opening:number,light?:BeaconLight) {
    const x=game.view.x,y=game.view.y;
    const quiet=reduced(),time=quiet?0:r.time;
    overhead.x=x;overhead.y=y;
    const {screen}=game,near=screen.x,far=near+screen.width;
    shadow.x=r.x;shadow.y=r.y;
    const drift=Math.sin(time*.38);
    steps.x=-210+x*.26+drift*17;steps.y=-90+y*.18+drift*7;
    shafts.x=x+820+Math.cos(time*.25)*46;shafts.y=y-120;
    for(const [i,fog] of currents.entries()){
      const atEdge=i>=3;
      fog.x=(atEdge?i===3?near+16:far-16:x*.15+(i-1)*425)+95*Math.sin(time*.16+i*2);
      // Clear the shipping lane beneath the actors. Quiet mode only changes opacity.
      const side=i===0 || i===3 ? -1:1;
      if(!quiet)fog.x+=side*opening*(atEdge?205:486);
      fog.alpha=(atEdge?.14:.31)*(1-opening*.87);
      fog.y=(atEdge?i===3?470:39:i%2?-179:155)+39*Math.cos(time*.19+i);
      // Only the three world-space banks part around a lit beacon. Keep the
      // foreground fringe attached to the camera and clear of enemy silhouettes.
      if(!atEdge && light){
        const strength=light.strengthAt(fog.x,fog.y);
        const dx=fog.x-light.site.x,dy=fog.y-light.site.y;
        const push=106*strength/Math.max(90,Math.hypot(dx,dy));
        fog.x+=dx*push;
        fog.y+=dy*push;
        fog.alpha*=1-.72*strength;
      }
    }
    if(!quiet&&r.distanceWalked-distance>=18.85){
      if(distance>=0)marks.push({x:r.x,y:r.y+2,age:0});
      if(marks.length>10)marks.shift();
      distance=r.distanceWalked;
    }
    const g=wakes.graphics.clear();
    for(let i=marks.length-1;i>=0;i--){
      const m=marks[i];m.age+=dt;
      if(quiet||m.age>.42){marks.splice(i,1);continue;}
      const radius=4+32*m.age;
      g.lineStyle(1,0xb1fff4,.52*(1-m.age/.42))
        .drawEllipse(m.x-radius,m.y-radius*.35,radius*2,radius*.7).endFill();
    }
    spray.visible=!quiet&&!compact;
    if(spray.visible)particles.forEach((bit,i)=>{
      const ash=i%4===0;
      const t=(time*(ash?.24:.77)+i*.618)%1;
      const wide=screen.width+140;
      bit.x=(((i*257-t*(ash?42:113)-x*.18)%wide)+wide)%wide+near-54;
      bit.y=ash?528-t*492:t*550;
      bit.alpha=Math.sin(Math.PI*t)*(ash?.75:.26);
    });
  }
  return {ready,paint};
}
