import type { Graphics,PlayGame,Sprite } from '@egret/2d';
import { clamp01, facePhase, sampleOptic, type Incident } from './exposure.ts';
import { broad } from './pen.ts';

type Point={x:number;y:number};
type Draw=(g:Graphics)=>void;
const deep=0x0b2049,shade=0x173e66,steel=0x6097b7,ice=0xb9f0ff,white=0xfffbee;
const rust=0x8b4438,copper=0xe88b53,brass=0xffcb78;
const guidePitch=76.8;

// Facets are in 5x5 cell coordinates. Keep every cut anchored to the bearing,
// including on the smallest 62px glass. Build once; moving parts only transform.
function cut(g:Graphics,color:number,opacity:number,x:number,y:number,...xy:number[]){
  // The dark body and the glints have soft edges. The facets between them meet each other, and need none.
  const soft=g.smoothing;
  if(color!==deep && color!==white)g.smoothing=0;
  g.lineStyle(0).beginFill(color,opacity).moveTo(x,y);
  for(let i=0;i<xy.length;i+=2)g.lineTo(xy[i],xy[i+1]);
  g.lineTo(x,y).endFill();
  g.smoothing=soft;
}
function frame(game:PlayGame,parent:Sprite,p:Point,pitch:number,draw?:Draw){
  const root=game.sprite(draw,parent);
  root.touchChildren=root.touchEnabled=false;
  root.x=p.x;root.y=p.y;
  root.scaleX=root.scaleY=pitch/guidePitch;
  return root;
}
const origin={x:0,y:0};

export function waterContact(game:PlayGame,layer:Sprite,p:Point,pitch:number,color:number,water:boolean){
  const foot=frame(game,layer,p,pitch,g=>{
    cut(g,deep,.57,-32,23,-17,18,19,18,33,22,16,28,-11,29);
    cut(g,shade,.75,-26,23,-11,20,24,21,14,25,-15,26);
    if(water){
      cut(g,ice,.58,-41,25,-18,24,-28,26);
      cut(g,ice,.72,12,28,36,24,28,27);
      cut(g,ice,.34,-35,29,-9,30,-17,32);
    }
  });
  if(!water)return;
  const track=game.sprite(g=>{
    for(let j=0;j<8;j++){
      const y=31+j*3.2+j*j*.42,x=5*Math.sin(j*8.4),w=6+j*1.22;
      cut(g,color,.73-j*.061,x-w,y,x+3,y-1.8,x+w,y-.2,x-1,y+1.6);
      cut(g,white,.81-j*.085,x-w*.6,y,x-2,y-.9,x+w*.45,y,x+1,y+.6);
    }
  },foot);
  return (time:number,power:number)=>{
    track.alpha=.22+.65*power;
    track.x=2.5*Math.sin(2.4*time+p.x);
    track.scaleX=.94+.13*Math.cos(1.6*time+p.y);
  };
}

export function lampGlass(game:PlayGame,layer:Sprite,p:Point,pitch:number,dir:number,color:number){
  const lamp=frame(game,layer,p,pitch,g=>{
    // A deep hood, a narrow rear sight and the brass Fresnel retaining hoops.
    cut(g,deep,.95,-35,-9,-31,-13,2,-13,8,-17,25,-17,30,-13,14,-10,-32,-8);
    cut(g,deep,.93,-35,9,-7,9,3,13,27,12,24,18,4,18,0,14,-29,14);
    cut(g,brass,1,-34,-9,-29,-13,1,-13,1,-11,-26,-10);
    cut(g,steel,1,-33,7,-28,9,-12,9,-12,12,-29,11);
    cut(g,ice,1,-26,-5,-23,-5,-23,5,-26,5);
    cut(g,shade,1,-17,-12,-9,-12,-9,12,-17,12);
    cut(g,brass,1,-16,-12,-12,-12,-12,12,-16,12);
    cut(g,white,1,-16,-10,-12,-10,-12,-6,-16,-5);
    for(const x of [4,11]){
      cut(g,rust,1,x,-15,x+4,-17,x+4,15,x,16);
      cut(g,brass,1,x+1,-15,x+3,-16,x+3,12,x+1,14);
    }
    cut(g,color,.86,19,-11,30,-11,35,-7,35,7,29,11,19,11);
    cut(g,white,.8,22,-11,29,-11,33,-8,25,-6,21,4);
  });
  lamp.rotation=(dir-1)*90;
  const shutter=game.sprite(g=>{
    cut(g,white,1,-4,-9,2,-10,5,-4,5,5,1,10,-4,9,-7,1);
    cut(g,color,.61,0,-9,2,-7,3,6,-1,9);
  },lamp);
  shutter.x=26;
  return (pulse:number)=>{
    shutter.scaleX=.63+.59*pulse;
    shutter.x=26+2*pulse;
  };
}

/** The long axis of the print runs from lower left to upper right.
 * Keep the centre free for the original rivet, light path and mixed spectra. */
export function mirrorGlass(game:PlayGame,node:Sprite,pitch:number,fixed:boolean){
  const axis=frame(game,node,origin,pitch,g=>{
    cut(g,deep,.97,-30,7,30,7,30,11,-30,11);
    cut(g,steel,1,-28,7,28,7,22,10,-28,9);
    cut(g,white,.95,-29,-7,29,-7,23,-5,-26,-6);
    cut(g,shade,.54,-27,6,-19,0,1,5,28,-1,28,6);
    cut(g,ice,.72,4,5,12,0,25,-2,22,1);
    for(const s of [-1,1]){
      cut(g,deep,1,27*s,-10,31*s,-12,39*s,-11,44*s,-6,44*s,6,39*s,11,29*s,11,27*s,7,30*s,3,30*s,-4);
      cut(g,rust,1,29*s,-9,38*s,-10,42*s,-5,42*s,5,38*s,9,30*s,9,32*s,1);
      cut(g,copper,1,29*s,-9,38*s,-10,42*s,-5,38*s,2,31*s,5);
      cut(g,brass,1,27*s,-9,33*s,-11,40*s,-8,33*s,-7,30*s,-4,30*s,7,27*s,9);
      cut(g,white,.94,28*s,-9,36*s,-10,31*s,-7);
      cut(g,shade,1,33*s,0,36*s,-4,40*s,0,36*s,4);
      cut(g,brass,1,34*s,0,36*s,-2,39*s,0,36*s,2);
    }
  });
  axis.rotation=-45;
  const shine=game.sprite(g=>{
    cut(g,ice,.75,-9,6,-2,-6,9,-6,2,6);
    cut(g,white,.94,-7,6,0,-6,4,-6,-2,6);
  },axis);
  const catches=fixed?[]:[-1,1].map(s=>game.sprite(g=>{
    cut(g,brass,1,s*28,-8,s*24,-14,s*33,-11,s*33,-8);
    cut(g,ice,1,s*28,8,s*24,14,s*33,11,s*33,8);
  },axis));
  return (pulse:number,active:boolean,trial:boolean,turn:number,calm:boolean)=>{
    shine.visible=active;
    shine.alpha=(trial ? .82 : .22)+pulse*.17;
    shine.x=(fixed?13:-16)+(fixed?4:32)*pulse;
    const lift=trial ? 1 : calm || turn>=1 ? 0 : Math.sin(Math.PI*clamp01(turn));
    for(let i=0;i<catches.length;i++){
      const tooth=catches[i];
      tooth.visible=lift>0;
      tooth.x=(i*2-1)*lift*2;
      tooth.scaleY=.74+.52*lift;
    }
  };
}

/** A split salt geode. Side crystals hinge from the dark metal shoe.
 * Behind the clear facet an incoming ray folds twice, entirely inside
 * the cut. Wrong light remains in the entry facet, never the crown. */
export function saltGlass(game:PlayGame,layer:Sprite,p:Point,pitch:number,required:number){
  const root=frame(game,layer,p,pitch,g=>{
    for(const s of [-1,1]){
      cut(g,deep,.89,0,-33,s*12,-15,s*18,12,0,31,0,26,s*15,10,s*10,-14,0,-29);
    }
    cut(g,ice,.88,-16,9,-10,-15,0,-30,-4,-9,-8,5);
    cut(g,white,.92,-12,-4,-10,-15,0,-31,-6,-11);
    cut(g,steel,.5,-15,9,-4,-1,9,-14,5,-1,-1,6);
    cut(g,white,.51,-8,3,10,-12,12,-8,2,0);
    cut(g,deep,.48,3,10,9,-14,17,11,5,22);
    cut(g,required,.88,11,-9,15,7,7,11);
    cut(g,white,.89,1,-29,12,-13,9,-14);
    cut(g,deep,1,-22,12,0,16,22,12,15,21,-15,21);
    cut(g,brass,1,-20,12,0,15,20,12,16,15,0,18,-16,15);
  });
  const leaves=[-1,1].map(s=>{
    const wing=game.sprite(g=>{
      cut(g,deep,1,0,1,-4,-5,-2,-16,6,-28,10,-12,8,-4);
      cut(g,steel,1,0,0,-2,-6,0,-16,6,-26,8,-10);
      cut(g,ice,.89,-2,-5,0,-16,6,-26,4,-12);
      cut(g,required,.86,1,0,5,-16,8,-10,6,-4);
      cut(g,white,.98,-1,-11,0,-17,6,-26,3,-18);
      cut(g,brass,1,-3,-5,2,-1,8,-6,6,-1,1,2);
    },root);
    wing.x=s*14;wing.y=14;wing.scaleX=s;
    return wing;
  });
  const inner=game.sprite(g=>{
    cut(g,required,.72,-11,6,-4,-8,0,-28,5,-12,12,6,2,17,-5,15);
    cut(g,white,.89,0,-25,4,-9,0,4,-4,10,-2,-7);
    cut(g,white,.72,-7,9,10,2,4,9,-1,13);
  },root);
  const bend=game.sprite(undefined,root);
  const lens=game.sprite(g=>{
    cut(g,deep,1,-8,0,0,-12,8,0,0,12);
    cut(g,required,1,-6,0,0,-9,6,0,0,9);
    cut(g,white,1,-4,0,0,-5,4,0,0,5);
  },root);
  let lastMask=-1, carried=0;
  return (hit:Incident|undefined,received:number,rgb:number,lit:boolean,held:boolean,age:number,
    forward:number,back:number,calm:boolean)=>{
    // On release continue from the held split. Never snap shut before opening.
    if(!lit || age>=.19)carried=0;
    const open=facePhase(lit,held,age,calm,held?0:carried);
    if(held)carried=open;
    const pulse=sampleOptic(hit,forward,back,calm);
    for(let j=0;j<2;j++){
      const wing=leaves[j];
      wing.rotation=(2*j-1)*(-11+23*open);
      wing.scaleY=.62+.35*open;
    }
    inner.alpha=lit ? .51+.28*open+.1*pulse : 0;
    inner.scaleY=.66+.34*open;
    lens.visible=lit;
    lens.scaleX=lens.scaleY=.7+.32*open+.1*pulse;
    if(lastMask!==received){
      lastMask=received;
      const g=bend.graphics.clear();
      if(received){
        cut(g,rgb,.85,-17,0,-4,-3,6,-7,0,1,8,6,1,4,-4,1);
        cut(g,white,.92,-17,0,-2,-2,4,-5,-1,0,4,3,-4,0);
      }
    }
    if(hit)bend.rotation=(hit.dir-1)*90;
    bend.alpha=lit ? .82+.18*pulse : .42+.32*pulse;
    bend.scaleX=.84+.16*pulse;
    return pulse;
  };
}

/** Paint only during the existing development interval, under the border.
 * The diagonal emulsion front is clipped to the glass, away from type and stars. */
export function silverBath(game:PlayGame,parent:Sprite,x:number,y:number,width:number){
  const box=game.sprite(undefined,parent);
  box.x=x;box.y=y;
  box.clipRect={x:0,y:0,width,height:width};
  box.touchEnabled=box.touchChildren=false;
  const strip=game.sprite(g=>{
    broad(g).beginLinearGradientFill(-96,0,52,0,[
      {offset:0,color:0xd1faff,alpha:0},{offset:.45,color:0xd1faff,alpha:.2},
      {offset:.66,color:white,alpha:.72},{offset:.78,color:brass,alpha:.3},
      {offset:1,color:brass,alpha:0}
    ]).drawRect(-96,-width,148,width*2).endFill();
  },box);
  strip.rotation=18;
  strip.y=width/2;
  box.visible=false;
  return (t:number)=>{
    box.visible=!game.reducedMotion && t>0 && t<1;
    if(!box.visible)return;
    strip.x=-145+(width+290)*t;
    strip.alpha=.77*Math.sin(Math.PI*t);
  };
}
