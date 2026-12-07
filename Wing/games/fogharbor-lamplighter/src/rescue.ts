import { data,enemyOf } from './data.ts';
import { closeVoyage } from './economy.ts';
import { compacted } from './spatial.ts';
import { snapshot,state,type Foe,type GameState,type Run } from './state.ts';

let committing=false;
function pendingRun(id:string):Run|undefined {
  const r=state.run;
  if(!committing && r?.id===id && r.phase==='rescue' && !r.reviveUsed &&
     r.outcome==='playing' && r.hp<=0 && r.time<data.rules.duration-1e-8)return r;
}
function scatter(r:Run,f:Foe):void {
  const dx=f.x-r.x,dy=f.y-r.y,radius=data.rules.reviveRadius;
  if(f.hp<=0 || dx*dx+dy*dy>=radius*radius)return;
  const angle=dx||dy?Math.atan2(dy,dx):f.id*2.399963229728653;
  const body=enemyOf(f.kind).radius;
  // Inspect the radial exit first. Along walls and piers, find the closest open direction on the same ring.
  for(let n=0;n<72;n++){
    const a=angle+(n%2?1:-1)*Math.ceil(n/2)*Math.PI/36;
    const x=r.x+Math.cos(a)*radius,y=r.y+Math.sin(a)*radius;
    if(Math.abs(x)>r.halfWidth-body || Math.abs(y)>r.halfHeight-body ||
       data.landmarks.some(p=>p.ring<=r.ring && p.radius>0 && (x-p.x)**2+(y-p.y)**2<(p.radius+body)**2))continue;
    const hazard=f.hazard;
    if(hazard && ['ram','roll','lanes'].includes(hazard.kind)){
      hazard.x+=x-f.x;hazard.y+=y-f.y;
    }
    f.x=x;f.y=y;return;
  }
}
export function grantRevive(id:string,persist?:(candidate:GameState)=>boolean|void):boolean {
  const r=pendingRun(id);if(!r)return false;
  const candidate=snapshot(),next=candidate.run!;
  next.reviveUsed=true;next.phase='field';next.hp=Math.ceil(next.maxHp*data.rules.reviveHpFraction);
  next.invulnerable=next.reviveProtectionLeft=data.rules.reviveProtection;
  next.vx=0;next.vy=0;next.movingSeconds=0;
  for(const f of next.foes)scatter(next,f);
  if(persist)candidate.savedRunSecond=next.time;
  committing=true;
  try{
    if(persist?.(candidate)===false)return false;
    if(state.run!==r || r.phase!=='rescue' || r.reviveUsed)return false;
    Object.assign(r,next);compacted(r);state.savedRunSecond=candidate.savedRunSecond;
    return true;
  }catch{return false}finally{committing=false}
}
export function declineRescue(id:string):boolean {
  const r=pendingRun(id);if(!r)return false;
  closeVoyage(r,'extinguished');return true;
}
