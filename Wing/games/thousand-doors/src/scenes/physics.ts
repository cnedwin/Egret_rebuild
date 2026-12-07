import { createPhysicsWorld, type PhysicsBody, type PhysicsShape } from '@egret/engine/physics2d';
import { content, type Point } from '../data.ts';
import { advanceRotor, corridorCrossing, enemyPoint, enterCorridor, impactEnemy, noteBounce,
  hasShotWork, resolveEchoes, resolveSalvo, retireProjectile, settleShot, steerProjectile, strikeRotor } from '../rules.ts';
import { state, type Projectile } from '../state.ts';
import type { WeaponMark } from './tube-effects.ts';
import { detonatePetal } from '../projectiles.ts';

type Role = 'shell' | 'enemy' | 'wall' | 'lantern' | 'post' | 'rotor' | 'arch' | 'mouth';
interface ContactTag { role: Role; id: string }
interface ShellContact { type:'begin'|'end'; shell:string; other:ContactTag; face:Point }
interface Hooks {
  bounce(p:Projectile, obstacle:string, face?:Point):void;
  hit(id:string,x:number,y:number,damage:number,killed:boolean,last:boolean,salvo?:boolean):void;
  travel(p:Projectile):void;
  bloom(x:number,y:number,radius:number):void;
  weapon?(mark:WeaponMark):void;
  curved?():void;
  corridor?(p:Projectile):void;
  salvo?(p:Projectile,rowY:number,face:Point):void;
  settled():void;
}

export function makeStreetPhysics(hooks:Hooks) {
  const {arena,rules}=content;
  const dt=rules.step;
  // 舞台像素即物理距离，速度单位为像素/秒。只用引擎刚体求解反弹，渲染帧可包含多个固定步。
  const world=createPhysicsWorld({gravity:{x:0,y:0},fixedStep:dt,maxSteps:1,bounceThreshold:0});
  const shells=new Map<string,PhysicsBody>();
  const enemies=new Map<string,PhysicsBody>();
  const tags=new Map<number,ContactTag>();
  const pending:ShellContact[]=[];
  const atMouth=new Set<string>();
  const freshBodies=new Set<string>();
  const enteringFrom=new Map<string,Point>();
  let carry=0;
  const bottom=arena.drain+24;
  const middleY=(arena.top+bottom)/2;
  const box=(width:number,height:number):PhysicsShape=>({kind:'box',width,height});
  function solid(role:Role,id:string,x:number,y:number,shape:PhysicsShape,angle=0) {
    const body=world.addBody({kind:'static',x,y,angle,shape,layer:2,mask:1,friction:0,restitution:1,
      sensor:role==='mouth'});
    tags.set(body.id,{role,id});
    return body;
  }

  const c=arena.corridor;
  // The outer rail is only one pixel inside the map edge. Interrupt the side wall there so an
  // impulse from a deeply overlapping contact cannot resolve against both coplanar inner faces.
  function boundary(x:number,id:string,broken:boolean) {
    if(!broken) {solid('wall',id,x,middleY,box(20,bottom-arena.top+20));return;}
    const start=arena.top-10, end=bottom+10;
    solid('wall',id+'-upper',x,(start+c.top)/2,box(20,c.top-start));
    solid('wall',id+'-lower',x,(c.bottom+end)/2,box(20,end-c.bottom));
  }
  boundary(arena.left-10,'west',c.direction===1);
  boundary(arena.right+10,'east',c.direction===-1);
  solid('wall','roof',(arena.left+arena.right)/2,arena.top-10,box(arena.right-arena.left+40,20));
  for(const ob of arena.obstacles)
    solid(ob.kind,ob.id,ob.x,ob.y,{kind:'circle',radius:ob.radius});
  const railShape=box(c.wallThickness,c.bottom-c.top);
  solid('arch','rail-left',c.left-c.wallThickness/2,(c.top+c.bottom)/2,railShape);
  solid('arch','rail-right',c.right+c.wallThickness/2,(c.top+c.bottom)/2,railShape);
  solid('mouth','mouth',c.entryX,c.entryY,box(c.entryWidth,2));
  const arch=arena.arch, rotor=arena.rotor;
  solid('arch','eave',arch.x,arch.y,box(arch.width,arch.height),arch.angle);
  // 零长度 distance 关节把动态叶梁的中心钉在轴座。引擎按角度解算碰面，转速由机关表驱动。
  const blade=world.addBody({kind:'dynamic',x:rotor.x,y:rotor.y,angle:state.rotorAngle,
    shape:box(rotor.width,rotor.height),density:1200,friction:0,restitution:1,layer:2,mask:1});
  world.addJoint({kind:'distance',a:blade,point:{x:rotor.x,y:rotor.y},length:0});
  tags.set(blade.id,{role:'rotor',id:'rotor'});
  world.onContact(({type,a,b,normal})=>{
    const u=tags.get(a.id),v=tags.get(b.id);
    if(!u||!v) return;
    // The solver normal points from a to b. Offset a circular shell's center by
    // its signed radius to put the first gold spark on the actual striking face.
    if(u.role==='shell') pending.push({type,shell:u.id,other:v,
      face:{x:a.x+normal.x*rules.radius,y:a.y+normal.y*rules.radius}});
    else if(v.role==='shell') pending.push({type,shell:v.id,other:u,
      face:{x:b.x-normal.x*rules.radius,y:b.y-normal.y*rules.radius}});
  });

  function prune(map:Map<string,PhysicsBody>,live:Set<string>) {
    for(const [id,b] of map) if(!live.has(id)) {
      tags.delete(b.id);
      world.removeBody(b);
      map.delete(id);
      atMouth.delete(id);
    }
  }
  function sync() {
    const family=state.shot?.projectiles??[];
    prune(enemies,new Set(state.enemies.map(e=>e.id)));
    prune(shells,new Set(family.map(p=>p.id)));
    for(const e of state.enemies) {
      const pos=enemyPoint(e), existing=enemies.get(e.id);
      if(existing) {existing.x=pos.x;existing.y=pos.y;continue;}
      const b=world.addBody({kind:'static',...pos,shape:{kind:'circle',radius:rules.enemyRadius},
        layer:4,mask:1,sensor:true});
      enemies.set(e.id,b);
      tags.set(b.id,{role:'enemy',id:e.id});
    }
    for(const p of family) {
      if(shells.has(p.id)) continue;
      const b=world.addBody({kind:'dynamic',x:p.x,y:p.y,vx:p.vx,vy:p.vy,
        shape:{kind:'circle',radius:rules.radius},layer:1,mask:2|4,friction:0,restitution:1});
      shells.set(p.id,b);
      tags.set(b.id,{role:'shell',id:p.id});
      freshBodies.add(p.id);
    }
  }
  function tick() {
    advanceRotor(dt);
    blade.angle=state.rotorAngle;
    const shot=state.shot;
    if(!shot) {world.step(dt);return;}
    sync();
    enteringFrom.clear();
    for(const p of shot.projectiles) {
      enteringFrom.set(p.id,{x:p.x,y:p.y});
      // 寻檐哨的转向限制按物理秒计算。先调刚体速度，再让引擎处理此步的碰撞与反射。
      if(steerProjectile(p,dt)) {
        const body=shells.get(p.id)!;
        if(Math.abs(body.vx*p.vy-body.vy*p.vx)>.01) hooks.curved?.();
        body.vx=p.vx; body.vy=p.vy;
      }
    }
    world.step(dt);
    shot.age+=dt;
    for(const p of shot.projectiles) {
      const b=shells.get(p.id)!;
      p.x=b.x;p.y=b.y;p.vx=b.vx;p.vy=b.vy;
    }
    const priorTouch=new Map<string,Set<string>>();
    // Recreating a saved world recreates its broadphase too. Suppress a saved overlap only
    // on its first rebuilt step. A body that already separated must be able to strike again.
    for(const p of shot.projectiles) if(freshBodies.has(p.id)) {
      priorTouch.set(p.id,new Set(p.touchingSolids));p.touchingSolids=[];
    }
    freshBodies.clear();
    // 一次 begin 记一响，真实 end 才释放该接触。同一步碰到墙角的两个面也只记一次。
    const bounced=new Set<string>();
    for(const {type,shell,other,face} of pending.splice(0)) {
      const p=shot.projectiles.find(member=>member.id===shell);
      if(!p) continue;
      if(other.role==='mouth') {
        if(type==='begin') atMouth.add(shell);else atMouth.delete(shell);
        continue;
      }
      if(other.role==='enemy') {
        if(type==='end') continue;
        const target=state.enemies.find(e=>e.id===other.id);
        if(!target) continue;
        const pos=enemyPoint(target),armor=target.armor,incoming=Math.atan2(p.vy,p.vx);
        const hit=impactEnemy(shell,other.id);
        if(!hit) continue;
        // Paper targets are sensors. The penetration rule leaves velocity intact;
        // the return rule reverses it. Commit both to the same live Egret body.
        if(hit.survivor) {
          const body=shells.get(shell)!;
          body.vx=p.vx;body.vy=p.vy;
        }
        const tubeId=p.tubeId??state.selectedTube;
        if(p.generation===0 || content.evolvedTubes[tubeId]) hooks.weapon?.({tube:tubeId,origin:pos,
          face,angle:incoming,points:hit.hits.filter(d=>d.id!==other.id || content.tubes[tubeId].fallColumns),
          armor,bounces:p.bounces,continues:hit.survivor,stage:'impact'});
        if(hit.blastRadius>0) hooks.bloom(pos.x,pos.y,hit.blastRadius);
        hit.hits.forEach((damage,index)=>hooks.hit(damage.id,damage.x,damage.y,damage.damage,damage.killed,
          hit.last && index===hit.hits.length-1));
        continue;
      }
      if(type==='begin' && burstPetal(p)) continue;
      const touching=p.touchingSolids??(p.touchingSolids=[]);
      if(type==='end') {
        p.touchingSolids=touching.filter(id=>id!==other.id);
        continue;
      }
      if(touching.includes(other.id)) continue;
      touching.push(other.id);
      if(priorTouch.get(shell)?.has(other.id)||bounced.has(shell)) continue;
      bounced.add(shell);
      noteBounce(shell);
      if(other.role==='rotor') strikeRotor();
      hooks.bounce(p,other.id,face);
      if(!state.enemies.length && p.bounces>=rules.maxBounces) {
        hooks.salvo?.(p,p.y,face);
        retireProjectile(shell);
        continue;
      }
      const blast=resolveSalvo(p);
      if(blast) {
        hooks.salvo?.(p,rules.rowY+blast.row*rules.rowPitch,face);
        blast.hits.forEach((hit,i)=>hooks.hit(hit.id,hit.x,hit.y,hit.damage,hit.killed,
          blast.last && i===blast.hits.length-1,true));
        continue;
      }
      const scale=content.mechanisms[other.role]?.speedScale??1;
      const b=shells.get(shell)!;
      const speed=Math.hypot(b.vx,b.vy);
      if(speed*scale>rules.maxSpeed||scale!==1) {
        const ratio=Math.min(rules.maxSpeed,speed*scale)/Math.max(.001,speed);
        b.vx*=ratio;b.vy*=ratio;p.vx=b.vx;p.vy=b.vy;
      }
    }
    for(const p of [...shot.projectiles]) {
      const from=enteringFrom.get(p.id);
      if(from && atMouth.has(p.id) && corridorCrossing(from,p) && enterCorridor(p)) {
        const b=shells.get(p.id)!;
        b.x=p.x;b.y=p.y;b.vx=p.vx;b.vy=p.vy;
        hooks.corridor?.(p);
      }
      hooks.travel(p);
      if(p.y>=arena.drain||shot.age>=rules.shotSeconds) {
        if(!burstPetal(p)) retireProjectile(p.id);
      }
    }
    // 鼓芯的余响与刚体共用战场时钟，暂停、慢动作与续局都保留两击的间隔。
    for(const echo of resolveEchoes()){
      hooks.weapon?.({tube:state.selectedTube,stage:'echo',origin:{x:echo.x,y:echo.y},points:echo.hits});
      echo.hits.forEach((damage,index)=>hooks.hit(damage.id,damage.x,damage.y,damage.damage,damage.killed,
        echo.last && index===echo.hits.length-1));
    }
    if(!hasShotWork(shot)) {
      // Remove spent bodies immediately, including the blast's source, before an idle rotor tick.
      prune(shells,new Set());
      settleShot();
      hooks.settled();
    }
  }
  function burstPetal(p:Projectile) {
    const burst=detonatePetal(p);
    if(!burst) return false;
    hooks.bloom(p.x,p.y,burst.radius);
    burst.hits.forEach((hit,i)=>hooks.hit(hit.id,hit.x,hit.y,hit.damage,hit.killed,burst.last && i===burst.hits.length-1));
    return true;
  }
  return {
    advance(seconds:number,catchupLimit=.3) {
      carry+=Math.min(seconds,catchupLimit);
      while(carry+1e-9>=dt) {carry-=dt;tick();}
    },
    dispose(){world.dispose();}
  };
}
