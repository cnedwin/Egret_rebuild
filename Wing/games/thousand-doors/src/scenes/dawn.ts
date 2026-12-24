import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {content} from '../data.ts';
import { hangPicture } from './still-prints.ts';
import { page } from './screen-fit.ts';

/** The leaves pivot away from their outer hinges. The sunrise underneath is a
 * separate print, so the street remains visible while the brasswork moves. Its step says how far the gate is open. */
export function dawnGate(g:PlayGame,w:WingContext) {
  const center=225,half=121,y=292;
  const street=hangPicture(g,w,'dawn-gates',page(g),half*2,half*2);
  street.x=center;street.y=y;
  const doors=[-1,1].map(side=>{
    const hinge=g.sprite(undefined,page(g));
    hinge.x=center+side*half; hinge.y=y;
    const leaf=hangPicture(g,w,'dawn-leaf',hinge,half,half*2);
    leaf.x=-side*half/2;leaf.scaleX=-side;
    return hinge;
  });
  const studs=Array.from({length:content.rules.fullNight},(_,i)=>{
    const boss=content.waves[i]?.boss, r=boss?5:2.8;
    return g.sprite(p=>{
      p.lineStyle(.9,0xa46b34).beginFill(boss?0xffca63:0xf5d7a2)
        .moveTo(0,-r).lineTo(r,0).lineTo(0,r).lineTo(-r,0).lineTo(0,-r).endFill();
    },page(g));
  });
  return (seconds:number)=>{
    const progress=Math.min(1,Math.max(0,(seconds-.15)/.9));
    for(const door of doors) {
      door.scaleX=g.reducedMotion?.11:.11+.89*Math.pow(1-progress,2);
    }
    studs.forEach((stud,i)=>{
      stud.x=center+(i-(studs.length-1)/2)*15;stud.y=428;
      stud.alpha=g.reducedMotion || progress*studs.length>=i ? 1:.22;
    });
    return progress;
  };
}
