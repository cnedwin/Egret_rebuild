import type { DisplayObject, PlayGame, Sprite } from '@egret/2d';
import { createLamp, type Brush } from './light.ts';
import { broad } from './pen.ts';

type Wave=(t:number)=>number;
const breath=(speed:number,start=0):Wave=>t=>.5+.5*Math.sin(t*speed+start);

/**
 * The lights that go on in a finished painting: the lamp of the lighthouse, the morning star over the sails, the dew on
 * the petals, the lamp of the ferry. Each is drawn once, and only its strength and its place change.
 */
export function paintingLights(game:PlayGame,layer:Sprite,effect:string|undefined,left:number,top:number,width:number,height:number) {
  const root=game.sprite(undefined,layer);
  type Move=(t:number,node:DisplayObject)=>void;
  const lights:{node:DisplayObject;power:Wave;move?:Move}[]=[];
  function put(node:DisplayObject,u:number,v:number,power:Wave,move?:Move) {
    node.x=left+u*width;node.y=top+v*height;
    lights.push({node,power,move});
  }
  function add(paint:(light:Brush)=>void,u:number,v:number,power:Wave,move?:Move) {
    const lamp=createLamp(game,root);
    lamp.draw(paint);
    put(lamp.node,u,v,power,move);
  }
  const glow=(u:number,v:number,radius:number,color:number,power:Wave)=>add(light=>light.glow(0,0,radius,color,.7),u,v,power);
  const star=(u:number,v:number,reach:number,color:number,power:Wave,move?:Move)=>add(light=>light.star(0,0,reach,color,1),u,v,power,move);
  /** Glints that drift on the water. */
  const water=(count:number,u:number,sway:number,v:number,step:number,color:number)=>{
    for(let n=0;n<count;n++)star(u,v+n*step,9+n,color,t=>.25+.75*breath(1.7,n*1.2)(t),(t,node)=>{
      node.x=left+width*(u+sway*Math.sin(t*.8+n*2.3));
    });
  };
  if(effect==='beacon') {
    // The beam sweeps over the bay, and thins out on its way.
    const beam=game.sprite(g=>{
      broad(g);
      for(const [reach,open,power] of [[.76,.1,.3],[.6,.055,.34]]) {
        g.beginLinearGradientFill(0,0,-width*reach,0,[{offset:0,color:0xfff2c0,alpha:power},{offset:.5,color:0xffdc96,alpha:power*.45},{offset:1,color:0xffdc96,alpha:0}])
          .moveTo(0,-3).lineTo(-width*reach,-height*open).lineTo(-width*reach,height*open).lineTo(0,3).endFill();
      }
    },root);
    beam.blendMode='add';
    put(beam,.753,.198,t=>.6+.4*breath(1.1)(t),(t,node)=>{node.rotation=-4+7*Math.sin(t*.55);});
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
      star(u,v,17,tone,t=>Math.max(0,Math.cos(t*1.65-i*.89))**5,(t,node)=>{node.rotation=12*Math.sin(t+i);}));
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
    for(const {node,power,move} of lights) {
      const strength=power(time)*rise;
      node.visible=strength>.02;
      node.alpha=strength;
      node.scaleX=node.scaleY=.7+.3*strength;
      move?.(time,node);
    }
  };
}
