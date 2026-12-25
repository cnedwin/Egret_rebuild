import type { PlayGame, Sprite } from '@egret/2d';
import { createLamp, type Brush } from './light.ts';
import { broad } from './pen.ts';

type Wave=(t:number)=>number;
const breath=(speed:number,start=0):Wave=>t=>.5+.5*Math.sin(t*speed+start);

/**
 * The lights that go on in a finished painting: the lamp of the lighthouse, the morning star over the sails, the dew on
 * the petals, the lamp of the ferry. They are drawn together, as one layer over the painting.
 */
export function paintingLights(game:PlayGame,layer:Sprite,effect:string|undefined,left:number,top:number,width:number,height:number) {
  const root=game.sprite(undefined,layer);
  const lamp=createLamp(game,root);
  const x=(u:number)=>left+u*width,y=(v:number)=>top+v*height;
  let sweep:Sprite|undefined;
  const lights:((light:Brush,time:number,rise:number)=>void)[]=[];
  // A light is smaller while it is weak.
  const size=(strength:number)=>.7+.3*strength;
  const glow=(u:number,v:number,radius:number,color:number,power:Wave)=>lights.push((light,time,rise)=>{
    const strength=power(time)*rise;
    light.glow(x(u),y(v),radius*size(strength),color,.7*strength);
  });
  const star=(u:number,v:number,reach:number,color:number,power:Wave,drift?:Wave,turn?:Wave)=>lights.push((light,time,rise)=>{
    const strength=power(time)*rise;
    light.star(x(u+(drift?.(time) ?? 0)),y(v),reach*size(strength),color,strength,turn?.(time));
  });
  /** Glints that drift on the water. */
  const water=(count:number,u:number,sway:number,v:number,step:number,color:number)=>{
    for(let n=0;n<count;n++)
      star(u,v+n*step,9+n,color,t=>.25+.75*breath(1.7,n*1.2)(t),t=>sway*Math.sin(t*.8+n*2.3));
  };
  if(effect==='beacon') {
    // The beam sweeps over the bay, and thins out on its way.
    const beam=sweep=game.sprite(g=>{
      broad(g);
      for(const [reach,open,power] of [[.76,.1,.3],[.6,.055,.34]]) {
        g.beginLinearGradientFill(0,0,-width*reach,0,[{offset:0,color:0xfff2c0,alpha:power},{offset:.5,color:0xffdc96,alpha:power*.45},{offset:1,color:0xffdc96,alpha:0}])
          .moveTo(0,-3).lineTo(-width*reach,-height*open).lineTo(-width*reach,height*open).lineTo(0,3).endFill();
      }
    },root);
    beam.blendMode='add';
    beam.x=x(.753);beam.y=y(.198);
    glow(.753,.198,30,0xffd287,t=>.55+.45*breath(2.2)(t));
    star(.753,.198,26,0xffe2a4,t=>.35+.65*breath(2.2)(t));
  }
  if(effect==='sails') {
    glow(.455,.047,20,0xffe0a4,t=>.4+.5*breath(2.5)(t));
    star(.455,.047,22,0xffe9bf,t=>.35+.65*breath(2.5)(t));
    water(4,.62,.16,.71,.048,0xffdb92);
  }
  if(effect==='petals') {
    ([[.122,.140,0xf49cb0],[.266,.182,0xc4d8ff],[.766,.155,0xbcdeb6],[.213,.677,0xffc18b],[.538,.596,0xf5bce5],
      [.213,.162,0x9be1dc],[.337,.169,0xffeab3]] as const).forEach(([u,v,tone],i)=>
      star(u,v,17,tone,t=>Math.max(0,Math.cos(t*1.65-i*.89))**5,undefined,t=>.21*Math.sin(t+i)));
  }
  if(effect==='ferry') {
    glow(.365,.433,32,0xffcb73,t=>.5+.4*breath(1.55)(t));
    water(3,.52,.075,.74,.051,0xffda93);
  }
  root.visible=false;
  let frame=0;
  /** Each frame: how long the painting has been whole, in seconds. */
  return (time:number)=>{
    root.visible=time>0 && !game.reducedMotion;
    // They breathe slowly enough to move in every other frame.
    if(!root.visible || frame++%2)return;
    const rise=Math.min(1,time/.8);
    lamp.draw(light=>{for(const paint of lights)paint(light,time,rise);});
    if(sweep) {
      sweep.alpha=(.6+.4*breath(1.1)(time))*rise;
      sweep.rotation=-4+7*Math.sin(time*.55);
    }
  };
}
