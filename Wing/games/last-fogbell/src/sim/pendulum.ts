import {content,enemyKind,lootKind} from '../data.ts';
import type {Crate,GameState,Guard} from '../state.ts';
import {angleDiff,angleTo,distance,visible} from './geometry.ts';

export function weightSource(s:GameState){
  if(s.currentDistrictId==='foundry' && !s.heartInstalled && !s.warehouse.heart)
    return s.crates.find(c=>c.items.some(i=>i.kind==='heart'));
}

export function approachingClasp(s:GameState,g:Guard){
  const rearArc=enemyKind(g.kind).rearArc;
  return !!rearArc && g.hp>0 && g.mode!=='engage' && !g.windup && s.crouched && s.stance!=='roll'
    && Math.abs(angleDiff(angleTo(g,s.player),g.angle+Math.PI))<=rearArc*Math.PI/360;
}

export function canUnhook(s:GameState,g:Guard){
  return approachingClasp(s,g) && distance(s.player,g)<=content.salvager.interactRange && visible(s.player,g);
}

export function claspPosition(g:Guard){
  return {x:g.x-.65*Math.sin(g.angle),z:g.z-.65*Math.cos(g.angle)};
}

/** 炉庭出勤时把唯一的母摆扣在司摆背架上。 */
export function equipPendulum(s:GameState){
  if(s.currentDistrictId!=='foundry' || s.heartInstalled || s.warehouse.heart || s.bag.some(i=>i.kind==='heart'))return;
  const g=s.guards.find(g=>enemyKind(g.kind).rearCargo);
  if(!g)return;
  const kind=enemyKind(g.kind).rearCargo, row=lootKind(kind);
  const sourceId='clasp-'+g.id;
  const item={id:s.runId+'-'+sourceId+'-0',kind,w:row.w,h:row.h,grams:row.grams,col:-1,row:-1,origin:sourceId};
  s.crates.push({id:sourceId,kind:'clasp',carrierId:g.id,opened:true,...claspPosition(g),items:[item]});
}

export function releaseClasp(s:GameState,g:Guard,corpse:Crate){
  const i=s.crates.findIndex(c=>c.carrierId===g.id);
  if(i>=0)corpse.items.unshift(...s.crates.splice(i,1)[0].items);
}
