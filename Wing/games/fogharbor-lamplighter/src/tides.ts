import { data, enemyOf } from './data.ts';
import { makeFoe } from './enemies.ts';
import { random } from './random.ts';
import type { Formation, Point, Run } from './state.ts';
import type { CombatEvent } from './rules.ts';

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const tideGate={west:0,east:1,north:2,south:3};
export function cameraCenter(r:Run):Point {
  let x=r.x,y=r.y,northMargin=0;
  if(r.bossSpawned && !r.bossDefeated){
    const whale=r.foes.find(f=>f.rank==='boss');
    if(whale){
      const dx=whale.x-r.x,dy=whale.y-r.y;
      x+=clamp(dx*.33,-115,115);y+=clamp(dy*.40,-92,92)-12;
      if(Math.abs(dy)<340 && Math.abs(dx)<520){
        const top=Math.max(r.y-540+58,Math.min(y-270,whale.y-178));
        y=top+270;northMargin=112;
      }
    }
  }
  return {x:clamp(x,480-r.halfWidth,r.halfWidth-480),y:clamp(y,270-r.halfHeight-northMargin,r.halfHeight-270)};
}
export function updateTide(r:Run,events:CombatEvent[]):void {
  const ring=Math.min(data.map.rings,1+Math.floor((r.time+1e-8)/data.map.expandEvery));
  if (r.ring!==ring) {
    r.ring=ring;
    r.halfWidth=(data.map.width+(ring-1)*data.map.expandWidth)/2;
    r.halfHeight=(data.map.height+(ring-1)*data.map.expandHeight)/2;
    events.push({type:'tide',x:r.x,y:r.y,value:ring});
  }
  while(r.wave<data.waves.length && r.time+1e-8>=data.waves[r.wave].start) {
    r.wave++;r.patternIndex=0;
    events.push({type:'wave',x:r.x,y:r.y,value:r.wave});
  }
}
function fillFormation(r:Run,form:Formation):void {
  const slots=data.formationSlots, cap=data.rules.foeCap+r.strongAlive;
  if (r.foes.length>=cap) return;
  const cam=cameraCenter(r);
  // Index landed bodies once. Shifting one slot only tests its neighboring cells.
  const occupiedCells=new Map<number,Point[]>();
  const cell=(v:number)=>Math.floor(v/32);
  const key=(x:number,y:number)=>x*65536+y;
  function occupy(point:Point):void {
    const k=key(cell(point.x),cell(point.y)),list=occupiedCells.get(k);
    if (list) list.push(point); else occupiedCells.set(k,[point]);
  }
  for (const f of r.foes) if(f.formationAt===form.at) occupy(f);
  function occupied(x:number,y:number,margin:number):boolean {
    for(let i=cell(x-margin);i<=cell(x+margin);i++)
      for(let j=cell(y-margin);j<=cell(y+margin);j++) {
        const list=occupiedCells.get(key(i,j));
        if (!list) continue;
        for(const p of list) if(Math.abs(p.x-x)<margin && Math.abs(p.y-y)<margin) return true;
      }
    return false;
  }
  while (form.next<slots.length && r.foes.length<cap) {
    const index=form.next,slot=slots[index],spec=enemyOf(slot.enemy);
    const margin=spec.radius+2;
    const left=Math.max(-r.halfWidth,cam.x-480)+margin,right=Math.min(r.halfWidth,cam.x+480)-margin;
    const top=Math.max(-r.halfHeight,cam.y-270)+margin,bottom=Math.min(r.halfHeight,cam.y+270)-margin;
    const baseX=clamp(form.x+slot.x,left,right),y=clamp(form.y+slot.y,top,bottom);
    let x=baseX, placed=false;
    // Slide along the same row. Keep the safe cross and choose the nearest unoccupied landing.
    for (let n=0;n<=160;n++) {
      x=baseX+Math.ceil(n/2)*data.rules.formationSpacing*(n%2===1?-1:1);
      if (x<left || x>right || Math.abs(x-form.x)<data.rules.formationLaneHalfWidth || (x-r.x)**2+(y-r.y)**2<data.rules.formationSafeRadius**2) continue;
      if (data.landmarks.some(p=>p.ring<=r.ring && p.radius>0 && (x-p.x)**2+(y-p.y)**2<(p.radius+margin)**2)) continue;
      if (occupied(x,y,margin)) continue;
      placed=true;break;
    }
    if (!placed) break;
    const f=makeFoe(r,slot.enemy,x,y);
    f.formationAt=form.at;f.slotIndex=index;f.telegraph=data.rules.formationTelegraph;f.facing=slot.facing;
    r.foes.push(f);occupy(f);form.next++;
  }
}
export function spawnTide(r:Run,dt:number,events:CombatEvent[]):void {
  const next=data.waves.find(w=>w.formationAt!==undefined && w.formationAt>r.lastFormationAt);
  if (next?.formationAt && r.time+1e-8>=next.formationAt) {
    const cam=cameraCenter(r);
    const form={x:cam.x,y:cam.y,next:0,at:next.formationAt};
    r.formations.push(form);r.lastFormationAt=form.at;
    events.push({type:'formation',x:form.x,y:form.y,value:form.at});
  }
  while(r.formations.length) {
    const form=r.formations[0];
    fillFormation(r,form);
    if (form.next<data.formationSlots.length) return;
    r.formations.shift();
  }
  if (next?.formationAt && r.time>=next.formationAt-data.rules.formationReserveSeconds-1e-8) {
    r.spawnCredit=0;return;
  }
  const wave=data.waves[r.wave-1];
  r.spawnCredit+=wave.rate*dt;
  const count=Math.floor(r.spawnCredit);
  r.spawnCredit-=count;
  if (!count) return;
  const cam=cameraCenter(r);
  for(let i=0;i<count && r.foes.length<Math.min(wave.cap,data.rules.foeCap)+r.strongAlive;i++) {
    const flank=Math.floor(random(r)*4),frac=random(r)*2-1,margin=data.rules.spawnMargin;
    const gate=data.map.leadingSides[r.patternIndex],side=gate?tideGate[gate]:flank;
    let u=side<2?(side===0?-1:1):frac,v=side>=2?(side===2?-1:1):frac;
    let verticalEdge=side<2;
    for(let rotation=data.map.spawnRotation;rotation>0;rotation-=90){
      const oldU=u;u=-v;v=oldU;verticalEdge=!verticalEdge;
    }
    const x=cam.x+u*(480+(verticalEdge?margin:0));
    const y=cam.y+v*(270+(verticalEdge?0:margin));
    const kind=wave.pattern[r.patternIndex%wave.pattern.length];
    r.patternIndex++;
    r.foes.push(makeFoe(r,kind,x,y));
  }
}
export function countVisible(r:Run):void {
  const cam=cameraCenter(r);
  let n=0;
  for(const f of r.foes)
    if(!f.rank && f.hp>0 && f.telegraph<=0 && Math.abs(f.x-cam.x)<=480 && Math.abs(f.y-cam.y)<=270) n++;
  r.visibleFoes=n;r.peakVisibleFoes=Math.max(r.peakVisibleFoes,n);
}
