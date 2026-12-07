import {content} from './data.ts';
import {chooseShotAngle,corridorAimAngle,corridorReady,enemyPoint,trajectoryInfo} from './rules.ts';
import {state} from './state.ts';
import {aimLength} from './workshop.ts';

/** Decide from printed slips and the fireworks already on the keeper's rack.
 * Every caller still selects and confirms through the ordinary game rules. */
export function keeperSlip():string {
  const offers=state.draftOffers.map(id=>content.upgrades[id]);
  const recipe=content.recipes.find(r=>r.a===content.hero.tube || r.b===content.hero.tube);
  if(recipe && !state.inventory[recipe.result]) {
    const parts=[recipe.a,recipe.b].sort((a,b)=>(state.inventory[a]??0)-(state.inventory[b]??0));
    for(const part of parts) {
      const slip=offers.find(card=>card.target===part && card.kind===(state.inventory[part]?'level':'new'));
      if(slip) return slip.id;
    }
  }
  const charm=offers.find(card=>card.kind==='passive');
  return (charm??offers[0]).id;
}

export function keeperTube():string {
  const evolved=Object.keys(state.inventory).find(id=>content.evolvedTubes[id]);
  return state.pendingIgnitionIds[0]??evolved??(Object.keys(state.inventory).find(id=>content.baseTubes[id]?.blastRadius)??state.selectedTube);
}

export function keeperAngle():number {
  const mouth=corridorAimAngle();
  if(corridorReady() && trajectoryInfo(mouth).entry) return thumbRelease(mouth);
  return thumbRelease(chooseShotAngle(false));
}

/** Only the front three visible puppets, nearest the launch axis first on ties.
 * Each trial ends where the on-screen guide runs out. The marked arch is the
 * one additional suggested angle and never requires searching reflection angles. */
export function noviceGuides() {
  const {rules}=content;
  const length=aimLength();
  const front=state.enemies.filter(e=>e.hp>0).sort((a,b)=>b.row-a.row ||
    Math.abs(enemyPoint(a).x-rules.originX)-Math.abs(enemyPoint(b).x-rules.originX)).slice(0,rules.noviceTargets);
  const angles=front.map(e=>{
    const p=enemyPoint(e);
    const direct=Math.atan2(p.x-rules.originX,rules.originY-p.y)*180/Math.PI;
    return Math.max(-rules.maxAngle,Math.min(rules.maxAngle,Math.round(direct/rules.keyAngle)*rules.keyAngle));
  });
  if(corridorReady() && !state.pendingIgnitionIds.includes(state.selectedTube)) angles.unshift(corridorAimAngle());
  return [...new Set(angles)].map(angle=>({angle,guide:trajectoryInfo(angle,rules.previewReflections,length)}));
}

export function noviceAngle():number {
  const candidates=noviceGuides();
  const chosen=candidates.find(c=>c.guide.entry)??candidates.find(c=>c.guide.enemyId && !c.guide.dynamic)??candidates[0];
  return thumbRelease(chosen?.angle??0);
}

function thumbRelease(angle:number):number {
  const {aimErrorPeriod,aimErrorDegrees}=content.rules;
  if((state.ammoSpent+1)%aimErrorPeriod!==0) return angle;
  // A single seeded thumb error on every fourth release, independent of how
  // many preview frames or candidate rays were evaluated.
  let hash=Math.imul(state.seed,0x85ebca6b)^Math.imul(state.ammoSpent+1,0x9e3779b1);
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b);
  const error=((hash^(hash>>>13))>>>0)%(2*aimErrorDegrees+1)-aimErrorDegrees;
  return Math.max(-content.rules.maxAngle,Math.min(content.rules.maxAngle,angle+error));
}
