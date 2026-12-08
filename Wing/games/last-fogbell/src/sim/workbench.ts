import { content } from '../data.ts';
import type { GameState } from '../state.ts';

export type Blueprint = typeof content.upgrades[number];
export function availableStock(s:GameState, kind:string){
  return (s.warehouse[kind] ?? 0) - s.loadout.filter(item=>item.kind===kind).length;
}
export function planStatus(s:GameState, plan:Blueprint){
  if(s.installedUpgradeIds.includes(plan.id)) return 'installed';
  if(plan.requires.some(id=>!s.installedUpgradeIds.includes(id))) return 'needsPlans';
  if(Object.entries(plan.cost).some(([kind,n])=>availableStock(s,kind)<n)) return 'missingStock';
  return 'readyPlan';
}
export function benchToInspect(s:GameState){
  const benches=content.upgrades.filter(plan=>plan.group==='bench');
  return benches.find(plan=>!s.installedUpgradeIds.includes(plan.id))??
    benches.find(plan=>content.maps.some(map=>map.requireUpgrade===plan.id&&!s.unlockedDistrictIds.includes(map.id)));
}
export function equipment(ids:string[]){
  const base=content.salvager;
  const gear={bench:0,armor:0,cols:base.cols,rows:base.rows,capacity:base.capacity,weapons:[content.weapons[0].id]};
  for(const plan of content.upgrades.filter(row=>ids.includes(row.id))){
    for(const key of ['bench','armor','cols','rows','capacity'] as const)
      gear[key]=Math.max(gear[key],plan[key]??0);
    if(plan.weapon && !gear.weapons.includes(plan.weapon))gear.weapons.push(plan.weapon);
  }
  return gear;
}
export function updateRoutes(s:GameState){
  for(const map of content.maps){
    if(!s.unlockedDistrictIds.includes(map.id) && (!map.requireUpgrade || s.installedUpgradeIds.includes(map.requireUpgrade)) &&
        (!map.requireWin || s.districtWins[map.requireWin]>0)){
      s.unlockedDistrictIds.push(map.id);
      s.selectedDistrictId=map.id;
    }
  }
}
export function installPlan(s:GameState,id:string){
  const plan=content.upgrades.find(row=>row.id===id);
  if(s.active || !plan || planStatus(s,plan)!=='readyPlan')return false;
  const reserved=new Set(s.loadout.map(item=>item.id));
  for(const [kind,count] of Object.entries(plan.cost)){
    s.warehouse[kind]-=count;
    let used=0;
    s.stockItems=s.stockItems.filter(item=>{
      if(item.kind!==kind || reserved.has(item.id) || used>=count)return true;
      used++;
      return false;
    });
  }
  s.installedUpgradeIds.push(id);
  updateRoutes(s);
  if(plan.weapon)s.selectedWeaponId=plan.weapon;
  return true;
}
export function selectFieldKit(s:GameState,district:string,weapon:string){
  if(s.active || !s.unlockedDistrictIds.includes(district) || !content.maps.some(map=>map.id===district) ||
    !equipment(s.installedUpgradeIds).weapons.includes(weapon))return false;
  s.selectedDistrictId=district;
  s.selectedWeaponId=weapon;
  return true;
}

export function installHeart(s:GameState){
  if(s.active || s.heartInstalled || !(s.warehouse.heart>0))return false;
  s.warehouse.heart--;
  const item=s.stockItems.find(i=>i.kind==='heart')??s.loadout.find(i=>i.kind==='heart');
  if(item){
    s.stockItems=s.stockItems.filter(i=>i.id!==item.id);
    s.loadout=s.loadout.filter(i=>i.id!==item.id);
  }
  s.heartInstalled=true;
  return true;
}
