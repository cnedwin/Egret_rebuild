import {bellSeconds,boardSeconds} from './sim/ferries.ts';
import type { GameState, Input, Spot } from './state.ts';
import {currentFerry,atFareDesk,fareItem,timetable} from './sim/ferries.ts';
import {postWatchStart} from './sim/framing.ts';
import {equipment,planStatus} from './sim/workbench.ts';
import { content } from './data.ts';
import {canUnhook,claspPosition,weightSource} from './sim/pendulum.ts';
import { angleDiff, angleTo, distance, pathDirection, visible } from './sim/geometry.ts';
/** 试玩只给移动、瞄准、开柜与保险等玩家输入。按已揭示货物安排班次。 */
function botInput(s: GameState, markNorth=s.trackSalvage, seekBenchParts=s.record.runs>1): Input {
  const p = s.player, cmd: Input = {};
  if (!s.active || demoFarePage(s))
    return cmd;
  const advance = (target: Spot, radius = .5) => {
    if (distance(p, target) > radius) {
      const dir = pathDirection(p, target);
      cmd.moveX = dir.x;
      cmd.moveZ = dir.z;
      if (s.elapsed >= 7 && s.elapsed < 9 && s.rollCooldown <= 0 && distance(p,target)>3) cmd.roll=true;
    }
  };
  const survey = s.elapsed < 3 ? Math.PI + .72 * Math.sin(s.elapsed * 2.7) : Math.PI + .85 * Math.sin(s.elapsed * .55);
  let facing = survey;
  const threat = s.guards.filter(g => g.hp > 0 && distance(p, g) < (s.elapsed < 23 ? 14 : 4.1) && visible(p, g)).sort((a, b) => distance(p, a) - distance(p, b))[0];
  if (threat && s.elapsed > 2)
    facing = angleTo(p, threat);
  const off = angleDiff(facing, p.angle), angle = p.angle + Math.max(-.13, Math.min(.13, off));
  cmd.aimX = Math.sin(angle);
  cmd.aimZ = Math.cos(angle);
  if (threat && s.elapsed > 2 && Math.abs(off) < .12)
    cmd.fire = true;
  if (s.elapsed < 2.6)
    return cmd;
  if (!s.insured && s.bag.some(b => b.w * b.h === 1)) {
    cmd.insure = true;
    return cmd;
  }
  const loot = (id: string, limit: number) => {
    const c = s.crates.find(b => b.id === id);
    if (!c || c.opened && !c.items.length || s.bag.length + (s.insured ? 1 : 0) >= limit)
      return false;
    if (distance(p, c) > 1.30)
      advance(c, 1.25);
    else if (Math.hypot(s.vx, s.vz) < .02 && !s.searchId) {
      // 查看柜货时逐件读标签，再把物品放进包内。
      const count=s.bag.filter(it=>it.origin===id).length+(s.insured?.origin===id?1:0);
      if(!c.opened||s.elapsed-(c.openedAt??0)>.18+count*.22)cmd.interact = true;
    }
    return true;
  };
  if(s.currentDistrictId!=='quay'){
    const sailings=timetable(s.currentDistrictId),first=sailings[0],cabinet=s.crates.find(c=>c.kind==='locker');
    const vault=content.map.crates.find(c=>c.guaranteed?.includes('lens'));
    const signVault=s.currentDistrictId==='arcade' && vault && s.crates.find(c=>c.id===vault.id);
    const exit=signVault?.opened ? sailings.filter(e=>s.elapsed<e.end && (!e.fee || fareItem(s,e)))
      .sort((a,b)=>distance(a,signVault)-distance(b,signVault))[0]??first : first;
    const source=weightSource(s);
    if(source && s.elapsed<exit.start-65){
      if(source.carrierId){
        const keeper=s.guards.find(g=>g.id===source.carrierId)!;
        const d=distance(p,keeper);
        if(keeper.mode==='engage' && visible(p,keeper)){
          const aim=angleTo(p,keeper);
          cmd.aimX=Math.sin(aim);cmd.aimZ=Math.cos(aim);cmd.fire=d<content.weapon.range;
          if(d>content.weapon.range-1)advance(keeper);
          else if(d<5 && !s.crouched){cmd.moveX=-cmd.aimX;cmd.moveZ=-cmd.aimZ;}
        }else{
          if(d<11){
            if(!s.crouched)cmd.crouch=true;
            cmd.fire=false;
          }
          if(canUnhook(s,keeper))cmd.interact=true;
          else advance(claspPosition(keeper),.15);
        }
      }else if(loot(source.id,8) && source.opened && cmd.interact)
        cmd.itemId=source.items.find(it=>it.kind==='heart')?.id;
      return cmd;
    }
    if(s.currentDistrictId==='arcade' && cabinet && s.elapsed<60 && loot(cabinet.id,4))return cmd;
    // 后续出勤按尚缺材料选柜。柜门打开前只知道容器种类，不读取柜内实例。
    if(s.currentDistrictId==='arcade' && seekBenchParts && s.elapsed<300){
      const needsLens=!(s.warehouse.lens || s.bag.some(it=>it.kind==='lens') || s.insured?.kind==='lens');
      const wanted=needsLens?'strongbox':'husk';
      const next=s.crates.filter(c=>c.kind===wanted && (!c.opened || c.items.length))
        .sort((a,b)=>distance(p,a)-distance(p,b))[0];
      if(next && loot(next.id,7))return cmd;
    }
    // 运回母摆时顺路停靠煤斗口，给钟架带回两件轻货；四格母摆先入袋。
    if(s.currentDistrictId==='foundry' && s.bag.some(it=>it.kind==='heart') && s.elapsed<exit.start-65){
      const drawer=s.crates.filter(c=>c.kind==='drawer').sort((a,b)=>distance(a,exit)-distance(b,exit))[0];
      if(drawer && loot(drawer.id,4))return cmd;
      const tools=s.crates.find(c=>c.kind==='locker');
      if(tools && loot(tools.id,4))return cmd;
    }
    // 第一座封存柜没有留下所缺的月刻镜，再沿门牌去第三地标的保底柜。
    if(s.currentDistrictId==='arcade' && seekBenchParts && s.elapsed>=300 && s.elapsed<exit.start-60 &&
        !s.warehouse.lens && !s.bag.some(it=>it.kind==='lens') && s.insured?.kind!=='lens'){
      if(vault && loot(vault.id,9))return cmd;
    }
    if(s.magazineRounds<4 && !threat)cmd.reload=true;
    const wait={x:exit.x-4,z:exit.z+3};
    if(!threat && !s.crouched && s.elapsed<exit.end-bellSeconds())cmd.crouch=true;
    if(s.crouched && s.elapsed>=exit.end-bellSeconds())cmd.crouch=true;
    if(exit.fee && s.openExitId===exit.id && s.authorizedExitId!==exit.id && atFareDesk(s,exit))cmd.fareExitId=exit.id;
    advance(s.elapsed>=exit.end-(boardSeconds()*(exit.fee?2:1))?exit:wait,.5);
    return cmd;
  }
  // 熟悉北岸的打捞者可按与玩家相同的可选路标补足台架材料。
  const northRun=markNorth && !s.installedUpgradeIds.includes('bench1');
  if(northRun && s.elapsed<100){
    if(loot('scale-drawer',2) || loot('north-drawer',6))return cmd;
  }else if (s.elapsed < 100) {
    if (loot('scale-drawer', 3))
      return cmd;
    if (loot('lane-locker', 7))
      return cmd;
  }
  // 拿到第一份工台卷簧即可赶首班；缺料者留下搜远处的北柜，争取末班。
  const hasSpring = s.bag.some(b => b.kind === 'spring' && (northRun || b.origin === 'lane-locker'));
  const schedule=timetable(s.currentDistrictId);
  const live=currentFerry(s);
  if(live && atFareDesk(s,live) && fareItem(s,live) && s.authorizedExitId!==live.id)cmd.fareExitId=live.id;
  const last=schedule[schedule.length-1];
  const barge=schedule.find(e=>e.fee==='cell');
  const exit=hasSpring && s.elapsed<schedule[0].end?schedule[0]:
    barge && s.elapsed<barge.end && fareItem(s,barge)?barge:last;
  // 未取到卷簧，继续查远岸的工具柜，再沿潮尺路往油灯驳或末班。
  if(!hasSpring && s.elapsed>=160 && s.elapsed<420){
    const locker=s.crates.find(c=>c.id==='berth-locker');
    if(locker && !locker.opened){
      if(distance(p,locker)>1.25)advance(locker,1.25);
      else if(!s.searchId && Math.hypot(s.vx,s.vz)<.02)cmd.interact=true;
      return cmd;
    }
    if(loot('berth-locker',8))return cmd;
    advance({x:143,z:-82},.6);return cmd;
  }
  const refuge=exit===schedule[0]?{x:-2,z:-12.5}:{x:exit.x-3.6,z:exit.z+3.4};
  const until = exit.end - s.elapsed;
  // 藏在街角等开环。玩家用目测直线估计最后一程，绕开泊位的拐角会吃掉余量。
  const runTime = Math.max(boardSeconds(), (distance(refuge, exit) - exit.radius) / content.salvager.walk + .55);
  if (until < runTime) {
    if (s.crouched)
      cmd.crouch = true;
    advance(exit, .65);
    return cmd;
  }
  // 缺卷簧时沿北路继续查柜，留出赶末班的路程；已有足够货物便收手。
  if (!hasSpring && s.elapsed >= 110 && s.elapsed < 235 && loot('yard-locker', 7))
    return cmd;
  if (s.elapsed > exit.start - 70) {
    if (!s.crouched)
      cmd.crouch = true;
    advance(refuge, .35);
    return cmd;
  }
  if(hasSpring && s.elapsed>=125 && s.elapsed<152){
    const lookout=content.map.sideDoors.find(g=>g.x>30)??refuge;
    advance(lookout,.7);
    const contact=s.guards.find(g=>g.kind==='cup' && g.hp>0 && distance(g,p)<content.salvager.lightRange && visible(p,g));
    if(contact){const bearing=angleTo(p,contact);cmd.aimX=Math.sin(bearing);cmd.aimZ=Math.cos(bearing);}
    return cmd;
  }
  if (s.elapsed < 110 && s.bag.length < 4 && loot('east-husk', 6))
    return cmd;
  if (!s.crouched)
    cmd.crouch = true;
  // 巡看可见航路；同一区的地标固定，路线来回掩护，先近后远。
  const stops = hasSpring ? [{ x: -1, z: -8 }, { x: 3, z: -12 }, { x: -4, z: -16 }, { x: -2, z: -12.5 }] :
    [{ x: 14, z: 10 }, { x: 10, z: 3 }, { x: 17, z: -1 }, { x: 23, z: 11 }];
  const position = Math.floor((s.elapsed - 10) / 35);
  advance(stops[((position % stops.length) + stops.length) % stops.length], .4);
  if (s.crouched && s.elapsed >= 18 && s.elapsed < 18.08 && s.rollCooldown <= 0)
    cmd.roll = true;
  if (s.magazineRounds < 4 && !threat)
    cmd.reload = true;
  return cmd;
}
/** 在安全街角翻班表，依次点第二、第三行。翻表时城钟与守卫继续行动。 */
export function demoFarePage(s:GameState){
  if(s.elapsed>=121 && s.elapsed<124.6)return s.elapsed<122.8?2:3;
  return 0;
}
export function demoSeed(s:GameState){
  return s.record.runs===0?5:6+s.record.runs;
}
export function demoInput(s:GameState,route?:{markNorth?:boolean;seekBenchParts?:boolean}):Input{
  if(route)return botInput(s,route.markNorth,route.seekBenchParts);
  const watched=demoWatchGate(s);
  if(watched){
    const cmd=botInput(s),left=watched.end-s.elapsed;
    const sentry=s.guards.find(g=>g.id===content.map.berthWatch?.guard);
    const opposite=s.guards.filter(g=>g.hp>0 && sentry && (g.x-watched.x)*(sentry.x-watched.x)<0 && visible(s.player,g))
      .sort((a,b)=>distance(a,watched)-distance(b,watched))[0];
    const target=left<=4?watched:left>12 || left<8?opposite:sentry;
    if(target){
      const off=angleDiff(angleTo(s.player,target),s.player.angle);
      const bearing=s.player.angle+Math.max(-.13,Math.min(.13,off));
      cmd.aimX=Math.sin(bearing);cmd.aimZ=Math.cos(bearing);
    }
    // Use the same fire selector as the player to keep the approaching guards in sight.
    cmd.toggleAuto=s.autoFire;cmd.fire=false;
    return cmd;
  }
  // After restoring the clock, try one more salvage detour. The secured item
  // survives if the long return from the far locker costs the final crossing.
  if(s.heartInstalled && s.record.runs===s.record.wins && s.currentDistrictId==='quay' && s.insured){
    const schedule=timetable('quay'),last=schedule[schedule.length-1];
    const locker=s.crates.find(c=>c.id==='berth-locker')!;
    const target=s.elapsed>=last.end-2?last:locker;
    const dir=pathDirection(s.player,target);
    if(distance(s.player,target)>1.2)return {moveX:dir.x,moveZ:dir.z,aimX:dir.x,aimZ:dir.z};
    return {interact:!locker.opened || locker.items.length>0 && !s.bag.some(it=>it.origin===locker.id)};
  }
  return botInput(s,s.trackSalvage,!s.installedUpgradeIds.includes('bench2'));
}
export function demoSpeed(s: GameState): number {
  if(s.record.runs>0)return 2400;
  if(s.elapsed<3.1)return 3;
  const drawer=s.crates.find(c=>c.id==='scale-drawer');
  if(drawer?.openedAt!==undefined && s.elapsed-drawer.openedAt<.85)return 1;
  if(demoWatchGate(s))return s.rallyExitId?1.4:3;
  if(s.elapsed<12 || demoFarePage(s))return 20;
  return 2200;
}

/** The first sailing is watched from the two posts through boarding on the same city clock. */
export function demoWatchGate(s:GameState){
  if(s.runId!==1)return;
  const gate=content.exits.find(e=>e.id===content.map.berthWatch?.exit && e.district===s.currentDistrictId);
  if(gate && s.elapsed>=postWatchStart(gate) && s.elapsed<gate.end)return gate;
}

/** Studio's moment recorder composites the live 3D view and its interface after this frame. */
export function captureDemoBeat(beat:string,label:string){
  const host=globalThis as typeof globalThis & {__wingController?:{captureNow?:(label:string)=>Promise<{snapshot:unknown}>}};
  const recorder=host.__wingController;
  if(!recorder?.captureNow || recordedBeats.has(beat))return;
  recordedBeats.add(beat);
  void recorder.captureNow(label).then(frame=>{
    if(!frame?.snapshot)recordedBeats.delete(beat);
  },()=>recordedBeats.delete(beat));
}
const recordedBeats=new Set<string>();

export function demoBlueprint(s:GameState){
  return content.upgrades.find(p=>planStatus(s,p)==='readyPlan');
}
export function demoKit(s:GameState){
  const weapons=equipment(s.installedUpgradeIds).weapons;
  const revisit=s.heartInstalled && s.record.runs===s.record.wins;
  return {district:revisit?'quay':s.unlockedDistrictIds.at(-1)??'quay',weapon:weapons[weapons.length-1]};
}

/** 归舱货单记录单趟结果，试玩在装回母摆时展示整段航程的胜利。 */
export function voyageOutcome(s:GameState){
  return s.outcome==='won' && !s.heartInstalled?'playing':s.outcome;
}
