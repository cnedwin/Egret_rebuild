import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content, countText } from '../data.ts';
import { paperImpact } from '../paper-beats.ts';
import { corridorReady, enemyPoint } from '../rules.ts';
import { state } from '../state.ts';
import { page } from './screen-fit.ts';
import { mountPrint } from './prints.ts';
import { lampLight } from './light.ts';
import { board, label } from './street.ts';
import { mountBellows, mountVane } from './chime-cuts.ts';

const amber=0xffb94d, ivory=0xffe9a5;

export function makeCorridorView(game:PlayGame,w:WingContext) {
  const {corridor:c,arch,rotor}=content.arena;
  const steps=content.rules.maxBounces;
  const shade=game.sprite(g=>g.beginFill(0x0a1523,.68)
    .drawRect(c.left-c.wallThickness,c.top,c.right-c.left+2*c.wallThickness,c.bottom-c.top).endFill());
  shade.visible=false;
  const roof=mountPrint(game,w,'prop-arch',{x:arch.x,y:arch.y,width:arch.width,height:arch.height,id:'arch',label:content.mechanisms.arch[w.language],role:'obstacle'});
  roof.rotation=arch.angle;
  const rails=[c.left-c.wallThickness/2,c.right+c.wallThickness/2].map((x,i)=>
    mountPrint(game,w,'prop-rail',{x,y:(c.top+c.bottom)/2,width:c.wallThickness,height:c.bottom-c.top,id:'rail-'+i,role:'obstacle'}));
  const wheel=mountPrint(game,w,'prop-wheel',{x:rotor.x,y:rotor.y,width:rotor.width,height:rotor.height,
    id:'rotor',label:content.mechanisms.rotor[w.language],role:'obstacle',fallbackDraw:g=>{
      const half=rotor.width/2,tip=rotor.height/2;
      g.lineStyle(1,amber).beginFill(0xa44335).moveTo(-half,0).lineTo(-half+tip,-tip)
        .lineTo(0,0).lineTo(-half+tip,tip).lineTo(-half,0).endFill();
      g.beginFill(0x566e66).moveTo(0,0).lineTo(half-tip,-tip).lineTo(half,0)
        .lineTo(half-tip,tip).lineTo(0,0).endFill().beginFill(amber).drawCircle(0,0,3).endFill();
    }
  });
  const vane=mountVane(game);
  const bellows=mountBellows(game);
  const vaneHeight=vane.scaleY;
  let vaneAge=1;
  const etching=game.sprite();
  // The open mouth of the corridor is lit from inside, and more brightly when the aim line leads into it.
  const glow=lampLight(game,game.world,c.entryX,c.entryY-4,54,30,.62);
  const mouth=game.sprite();
  const readout=game.sprite(undefined,page(game));
  const plateWidth=w.language==='zh'?134:203;
  const side=c.entryX<game.width/2?1:-1;
  readout.x=side>0?game.width-24-plateWidth/2:24+plateWidth/2;
  readout.y=c.bottom+23;
  board(readout.graphics,-plateWidth/2,-15,plateWidth,30,12,.95);
  const caption=label(game,'',0,0,18,ivory,true,readout,true);
  const marks=game.sprite();
  let lastWords='';
  let lastNotch='';
  const rowColor=0xd7984c;
  // The inlaid ruler is fixed to the collision faces. Every fourth stroke is longer,
  // and each true contact lights one more notch, including all 32 in the last beat.
  const rightFace=(i:number)=>c.direction===1 ? i%2===0 : i%2===1;
  for(let i=0;i<steps;i++) {
    const railX=rightFace(i)?c.right:c.left, sign=rightFace(i)?-1:1;
    const y=c.bottom-(i+.5)*(c.bottom-c.top)/steps;
    etching.graphics.lineStyle(1.4,rowColor,.58).moveTo(railX,y).lineTo(railX+sign*(i%4===3?9:5),y);
  }
  function update(elapsed:number,onTarget:boolean,contact:number,guided:boolean,finishing:boolean,pressure:number,dt:number) {
    wheel.rotation=state.rotorAngle;
    const flight=!!state.shot;
    shade.visible=flight;
    for(const rail of rails) rail.alpha=flight?.30:1;
    etching.alpha=flight?.45:1;
    marks.alpha=flight?.6:1;
    wheel.alpha=flight?.55:1;
    const available=corridorReady();
    const braces=mouth.graphics;
    const selected=available && onTarget;
    vane.rotation=wheel.rotation;
    const dent=game.reducedMotion?0:paperImpact(vaneAge);
    vane.scaleY=vaneHeight*(1-.19*dent);
    vane.alpha=flight?.48+.3*Math.max(0,dent):.86;
    vaneAge+=dt;
    bellows(dt,pressure,selected&&!flight,guided,available);
    const bright=available||guided||finishing;
    const color=bright?amber:0xa39179;
    const pulse=game.reducedMotion?1:.86+.14*Math.sin(elapsed*4.2);
    glow.alpha=(selected||guided?1:bright?.5:.12)*pulse;
    braces.clear();
    const half=c.entryWidth/2, y=c.entryY;
    braces.lineStyle(selected?6:4,color,(selected?.57:.28)*pulse)
      .moveTo(c.entryX-half-4,y-7).lineTo(c.entryX-half,y+1).lineTo(c.entryX+half,y+1).lineTo(c.entryX+half+4,y-7);
    braces.lineStyle(2,bright?ivory:color,.93)
      .moveTo(c.entryX-half-4,y-7).lineTo(c.entryX-half,y+1).lineTo(c.entryX+half,y+1).lineTo(c.entryX+half+4,y-7);
    if(available) {
      // One luminous chevron identifies the entrance without obscuring the projectile.
      braces.lineStyle(2.4,ivory,pulse).moveTo(c.entryX-6,y+13).lineTo(c.entryX,y+7).lineTo(c.entryX+6,y+13);
    }
    const preview=selected&&!state.shot;
    const lit=finishing?steps:guided?contact:preview?steps:0;
    const stamp=[lit,preview].join('/');
    if(stamp!==lastNotch) {
      lastNotch=stamp;
      const g=marks.graphics;g.clear();
      for(let i=0;i<lit;i++){
        const railX=rightFace(i)?c.right:c.left,sign=rightFace(i)?-1:1;
        const h=c.bottom-(i+.5)*(c.bottom-c.top)/steps;
        g.lineStyle(preview?1.8:2.8,preview?amber:ivory,preview?.8:1).moveTo(railX,h).lineTo(railX+sign*(i%4===3?10:7),h);
      }
    }
    const words=finishing?countText(w,'bounceCount',{n:steps}):contact>0&&state.shot?countText(w,'bounceCount',{n:contact}):
      available?w.text('corridorReady'):countText(w,'corridorCooling',{n:Math.max(0,state.corridorReadyTurn-state.turn)});
    if(words!==lastWords){caption.text=words;lastWords=words;}
    // A puppet that has come as far as the plate matters more than its words. A count of chimes is always seen.
    const counts=finishing||contact>0&&flight;
    const hides=!counts&&state.enemies.some(enemy=>{
      const at=enemyPoint(enemy);
      return enemy.hp>0&&Math.abs(at.y-readout.y)<46&&Math.abs(at.x-readout.x)<plateWidth/2+20;
    });
    readout.alpha+=((hides?0:1)-readout.alpha)*Math.min(1,dt*9);
  }
  return {update,wheel,strikeVane(){vaneAge=0;}};
}
