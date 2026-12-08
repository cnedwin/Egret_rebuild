import {content} from '../data.ts';
import type {GameState,Spot} from '../state.ts';
import {distance,visible} from './geometry.ts';
import {bellSeconds,type Ferry} from './ferries.ts';

export function postWatchStart(gate:Ferry){return Math.max(gate.start,gate.end-bellSeconds()-4);}

/** 玩家、吊篮和两侧进路共享取景框，跑近后收紧构图。 */
export function streetFraming(s:GameState,follow:Spot,bellAge:number,lift:number,watchGate?:Ferry,reduced=false){
  const gate=watchGate??content.exits.find(e=>e.id===s.rallyExitId);
  const gap=distance(s.player,follow),lead=gap>2?2/gap:1;
  let x=s.player.x+(follow.x-s.player.x)*lead,z=s.player.z+(follow.z-s.player.z)*lead,blend=0,height=13;
  if(!reduced && gate && distance(s.player,gate)<18){
    const actors=s.guards.filter(g=>g.hp>0 && (watchGate || g.mode==='rally') && distance(g,gate)<24 && visible(s.player,g));
    const points=[gate,s.player,...actors];
    const xs=points.map(p=>p.x),zs=points.map(p=>p.z);
    const left=Math.min(...xs),right=Math.max(...xs),near=Math.max(...zs),far=Math.min(...zs);
    const age=watchGate?s.elapsed-postWatchStart(gate):bellAge;
    blend=Math.max(0,Math.min(1,age/.6));
    x+=((left+right)/2-x)*blend;
    z+=((near+far)/2-z)*blend;
    // 双侧岗仍在向吊舱收拢时保持宽景。进圈后从同一构图继续升高。
    const fit=Math.min(26,Math.max(13,(right-left)*.66,(near-far)*1.18));
    height+=(fit-height)*blend;
  }
  return {x,y:height+lift*8,z:z+8+blend*2+lift*4,focusZ:z,fov:53+blend*3};
}
