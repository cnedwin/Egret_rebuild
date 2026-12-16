import { content, type Point, type TubeRow } from './data.ts';
import { state, type Enemy, type Shot, type Projectile } from './state.ts';
import { consumeEffect, passiveValue } from './rewards.ts';

const radians=Math.PI/180;
export function enemyPoint(e:Enemy):Point {
  return {x:content.rules.columnX[e.col],y:content.rules.rowY+e.row*content.rules.rowPitch};
}
/** Whistle homing rotates the actual velocity a bounded number of radians per
 * fixed step, only after an audible bounce. The chime passage has priority. */
export function steerProjectile(p:Projectile,dt:number):boolean {
  const tube=content.tubes[p.tubeId??state.selectedTube];
  const rangeLimit=p.generation===1?tube?.forkRadius:tube?.seekRadius;
  if(!rangeLimit || !tube.turnDegrees || p.guided) return false;
  if(p.generation===1 && !p.targetId) return false;
  if(p.generation===0 && !content.evolvedTubes[tube.id] && !p.bounces) return false;
  let nearest:Point|undefined,range=rangeLimit;
  for(const e of state.enemies){
    if(e.id===p.ignoredEnemyId || p.hitEnemyIds?.includes(e.id) || (p.targetId && e.id!==p.targetId)) continue;
    const pos=enemyPoint(e),distance=Math.hypot(pos.x-p.x,pos.y-p.y);
    if(distance<=range && (!nearest || distance<range)){nearest=pos;range=distance;}
  }
  if(!nearest) return false;
  const speed=Math.hypot(p.vx,p.vy),angle=Math.atan2(p.vy,p.vx);
  const target=Math.atan2(nearest.y-p.y,nearest.x-p.x);
  const delta=Math.atan2(Math.sin(target-angle),Math.cos(target-angle));
  const arc=tube.turnDegrees*radians*dt;
  const heading=angle+Math.max(-arc,Math.min(arc,delta));
  p.vx=speed*Math.cos(heading);p.vy=speed*Math.sin(heading);
  return true;
}
export function retireProjectile(id:string):void {
  if(state.shot) state.shot.projectiles=state.shot.projectiles.filter(p=>p.id!==id);
}
export function noteBounce(id:string):void {
  const p=state.shot?.projectiles.find(p=>p.id===id);
  if(!p) return;
  p.bounces++;
  state.longestRicochet=Math.max(state.longestRicochet,p.bounces);
}
function hurt(enemy:Enemy,power:number,secondary:boolean) {
  const absorbed=Math.min(enemy.armor,power);
  enemy.armor-=absorbed;
  if(content.bosses[enemy.kind]){
    state.bossArmorStripped+=absorbed;
    if(absorbed>0 && enemy.armor===0){
      enemy.armorBrokenTurn=state.turn;
      if(enemy.intent?.kind==='summon') delete enemy.intent;
    }
  }
  const injury=Math.min(enemy.hp,power-absorbed);
  enemy.hp-=injury;
  const species=content.enemies[enemy.kind];
  if(enemy.intent?.kind==='ward' && !enemy.reforged && enemy.hp<enemy.maxHp*species.reforgeAt!){
    enemy.intent={kind:'reforge',col:enemy.col};
  }
  const damage=injury+absorbed;
  if(secondary) state.secondaryDamageDealt+=damage;
  const killed=enemy.hp===0;
  if(killed) {
    state.enemies=state.enemies.filter(e=>e.id!==enemy.id);
    state.kills++;
    state.earnings+=content.enemies[enemy.kind].bounty;
  }
  return {damage,killed};
}
export interface SalvoResult {x:number;y:number;row:number;hits:{id:string;x:number;y:number;damage:number;killed:boolean}[];last:boolean}
// The drum belongs to the shell in the chime corridor. No flight clock,
// lifetime high score or sum of child contacts can stand in for its own count.
export const drumBeat=()=>Math.ceil(content.rules.maxBounces/2);
export function drumWindow(p:Projectile):boolean {
  return p.generation===0 && !!p.guided && p.bounces>=drumBeat() && p.bounces<content.rules.maxBounces;
}
export function frontRank(enemies:Enemy[]):number {
  return enemies.reduce((row,e)=>Math.max(row,e.row),-1);
}
export function drumShell():Projectile|undefined {
  if(state.phase!=='flight' || !state.enemies.length) return;
  return state.shot?.projectiles.find(p=>p.guided && p.generation===0);
}
export function strikeDrum():boolean {
  const p=drumShell();
  if(!p || !drumWindow(p) || p.drumRow!==undefined) return false;
  p.drumRow=frontRank(state.enemies);
  return true;
}

/** Only a full count spends the shell. The drum changes the destination of
 * that single pass. Otherwise use the nearest occupied row, ties to the gate. */
export function resolveSalvo(p:Projectile):SalvoResult|null {
  const shot=state.shot;
  if(!shot?.projectiles.includes(p) || p.bounces<content.rules.maxBounces || !state.enemies.length) return null;
  let row=p.drumRow;
  if(row===undefined) {
    row=-1;
    let nearest=Infinity;
    for(const e of state.enemies) {
      const dist=Math.abs(enemyPoint(e).y-p.y);
      if(dist<nearest || (dist===nearest && e.row>row)){row=e.row;nearest=dist;}
    }
  }
  const hits=state.enemies.filter(e=>e.row===row).map(e=>({id:e.id,...enemyPoint(e),...hurt(e,p.damage+content.rules.salvoBonus,p.generation===1)}));
  retireProjectile(p.id);
  const last=state.enemies.length===0;
  if(last) shot.projectiles=[];
  return {x:p.x,y:p.y,row,hits,last};
}

export interface Hit extends Point {id:string;damage:number;killed:boolean}
function strike(target:Enemy,power:number,secondary:boolean):Hit {
  return {id:target.id,...enemyPoint(target),...hurt(target,power,secondary)};
}

/** A canopy petal has a physical fuse of its own. Even a petal that misses
 * the puppets bursts against the first obstacle, the drain, or its time limit. */
export function detonatePetal(p:Projectile){
  const shot=state.shot,tube=content.tubes[p.tubeId??state.selectedTube];
  if(!shot?.projectiles.includes(p) || p.generation!==1 || !tube.childBlastRadius) return null;
  const radius=tube.childBlastRadius+passiveValue('radius');
  const hits=state.enemies.filter(e=>{
    const at=enemyPoint(e);
    return Math.hypot(at.x-p.x,at.y-p.y)<=radius;
  }).map(e=>strike(e,p.damage,true));
  retireProjectile(p.id);
  return {radius,hits,last:!state.enemies.length};
}

function split(p:Projectile,tube:TubeRow,enemy:Enemy):Projectile[] {
  const heading=Math.atan2(p.vy,p.vx),speed=Math.hypot(p.vx,p.vy);
  const origin=enemyPoint(enemy);
  const aimAt=tube.forkRadius?state.enemies.filter(e=>e.id!==enemy.id)
    .map(e=>({id:e.id,pos:enemyPoint(e)}))
    .map(e=>({...e,distance:Math.hypot(e.pos.x-origin.x,e.pos.y-origin.y)}))
    .filter(e=>e.distance<=tube.forkRadius!).sort((a,b)=>a.distance-b.distance):[];
  return Array.from({length:tube.children},(_,i)=>{
    const spread=tube.children>1?2*i/(tube.children-1)-1:0;
    const aim=aimAt[i];
    const angle=aim?Math.atan2(aim.pos.y-p.y,aim.pos.x-p.x):heading+spread*(tube.childAngle??0)*radians;
    return {id:p.id+'-'+i,x:p.x,y:p.y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,
      generation:1,tubeId:tube.id,damage:tube.forkDamage??tube.childDamage??Math.ceil(p.damage*tube.childDamageScale!),
      ...(aim?{targetId:aim.id}:{}),
      ignoredEnemyId:enemy.id,bounces:0};
  });
}

function chainedHits(first:Enemy,tube:TubeRow,damage:number):Hit[] {
  const struck=new Set([first.id]);
  const hits:Hit[]=[];
  let from=enemyPoint(first);
  for(let i=0;i<(tube.chainJumps??0);i++) {
    let nearest:Enemy|undefined;
    let shortest=tube.chainRadius!;
    for(const enemy of state.enemies) {
      if(struck.has(enemy.id)) continue;
      const at=enemyPoint(enemy);
      const distance=Math.hypot(at.x-from.x,at.y-from.y);
      if(distance<=shortest && (!nearest || distance<shortest)) {
        nearest=enemy;shortest=distance;
      }
    }
    if(!nearest) break;
    struck.add(nearest.id);
    from=enemyPoint(nearest);
    hits.push(strike(nearest,Math.ceil(damage*tube.chainScale!),true));
  }
  return hits;
}

/** All three clocks (physical contacts, swept tests and resumed play) call this
 * one resolver. Each secondary only earns the armor or HP actually removed. */
export function impactEnemy(projectileId:string,enemyId:string) {
  const shot=state.shot;
  const p=shot?.projectiles.find(member=>member.id===projectileId);
  const enemy=state.enemies.find(member=>member.id===enemyId);
  if(!shot || !p || !enemy || p.guided || p.ignoredEnemyId===enemyId || p.hitEnemyIds?.includes(enemyId)) return null;
  const tube=content.tubes[p.tubeId??state.selectedTube];
  const primary=p.generation===0;
  const previous=p.hitEnemyIds?.length??0;
  const direct=primary && previous===0;
  const centre=enemyPoint(enemy);
  const curtain=primary && !!tube.fallColumns;
  const frontOfCurtain=!curtain || state.enemies.filter(e=>e.col===enemy.col && e.row>enemy.row).length<tube.fallTargetsPerColumn!;
  let power=p.damage;
  if(direct && frontOfCurtain) {
    power+=passiveValue('firstHit')+(enemy.exposed?content.enemies[enemy.kind].exposedDamage??0:0);
    consumeEffect('firstHit');delete enemy.exposed;
  }
  if(primary && tube.bouncesPerBead) power+=Math.min(tube.maxBeads!,Math.floor(p.bounces/tube.bouncesPerBead));
  // The extra seal removes armor only. Once that armor runs out, excess
  // stripping never spills into HP. The bare bonus reads pre-contact armor.
  if(primary && tube.stripArmor) power+=enemy.armor?Math.min(enemy.armor,tube.stripArmor):tube.bareBonus!;
  const reduction=content.enemies[enemy.kind].foldReduction;
  if(direct && frontOfCurtain && reduction && enemy.shell!=='broken'){
    if(enemy.shell==='folded'){power=Math.max(1,power-reduction);enemy.shell='broken';}
    else enemy.shell='folded';
  }
  // The curtain opens at contact. The nearest two to the gate in each printed
  // column take the fire, even if the paper that opened it stands further back.
  const first=curtain?{id:enemy.id,...centre,damage:0,killed:false}:strike(enemy,power,!direct);
  const hits=curtain?[]:[first];
  if(curtain){
    const reach=Math.floor(tube.fallColumns!/2);
    for(let col=enemy.col-reach;col<=enemy.col+reach;col++){
      const victims=state.enemies.filter(e=>e.col===col).sort((a,b)=>b.row-a.row)
        .slice(0,tube.fallTargetsPerColumn);
      for(const victim of victims){
        const hit=strike(victim,victim===enemy?power:tube.fallDamage!,victim!==enemy);
        hits.push(hit);
        if(victim===enemy) Object.assign(first,hit);
      }
    }
  }
  const radius=(primary?tube.blastRadius:tube.childBlastRadius)??0;
  const blastRadius=radius?radius+passiveValue('radius'):0;
  if(blastRadius) for(const other of [...state.enemies]){
    if(other===enemy) continue;
    const at=enemyPoint(other);
    if(Math.hypot(at.x-centre.x,at.y-centre.y)<=blastRadius) hits.push(strike(other,p.damage,true));
  }
  if(primary && tube.falls) {
    const below=state.enemies.filter(other=>other.col===enemy.col && other.row>enemy.row)
      .sort((a,b)=>a.row-b.row).slice(0,tube.falls);
    for(const target of below) hits.push(strike(target,Math.ceil(p.damage*tube.fallScale!),true));
  }
  if(primary && tube.chainJumps) hits.push(...chainedHits(enemy,tube,p.damage));

  const last=state.enemies.length===0;
  const capacity=primary?(tube.pierceTargets??(1+(tube.returns??0))):1;
  const survivor=!last && previous+1<capacity;
  if(survivor) {
    (p.hitEnemyIds??=[]).push(enemyId);
    if(tube.returns) {p.vx=-p.vx;p.vy=-p.vy;}
  } else retireProjectile(p.id);

  const children=primary && (!last || tube.childBlastRadius) && tube.children?split(p,tube,enemy):[];
  shot.projectiles.push(...children);
  if(primary && tube.echoDelay && !last) {
    (shot.echoes??=[]).push({due:shot.age+tube.echoDelay,row:enemy.row,col:enemy.col});
  }
  if(last && !tube.childBlastRadius) shot.projectiles=[];
  return {damage:first.damage,killed:first.killed,last,children,hits,blastRadius,survivor};
}

export function hasShotWork(shot:Shot):boolean {
  return shot.projectiles.length>0 || Boolean(shot.echoes?.length);
}

/** Echoes occupy board cells, not enemy identities. The same target can take
 * both the initial impact and a later echo. They hold the turn until due. */
export function resolveEchoes() {
  const shot=state.shot;
  const results:{x:number;y:number;hits:Hit[];last:boolean}[]=[];
  if(!shot?.echoes?.length) return results;
  const ready=shot.echoes.filter(e=>e.due<=shot.age+1e-9);
  if(!ready.length) return results;
  shot.echoes=shot.echoes.filter(e=>e.due>shot.age+1e-9);
  const tube=content.tubes[state.selectedTube];
  for(const e of ready) {
    const x=content.rules.columnX[e.col],y=content.rules.rowY+e.row*content.rules.rowPitch;
    const radius=tube.echoRadius?tube.echoRadius+passiveValue('radius'):0;
    const targets=state.enemies.filter(other=>{
      if(!radius) return other.row===e.row && Math.abs(other.col-e.col)<=tube.echoColumns!;
      const at=enemyPoint(other);
      return Math.hypot(at.x-x,at.y-y)<=radius;
    });
    const hits=targets.map(target=>strike(target,tube.echoDamage!,true));
    const last=state.enemies.length===0;
    results.push({x,y,hits,last});
    if(last){shot.projectiles=[];shot.echoes=[];break;}
  }
  return results;
}
