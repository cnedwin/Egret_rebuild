import { bondRules, elementRules, type Card } from './data.ts';
import { bondWindow, type Fighter, type Side } from './state.ts';

export interface Effect { kind:string; side:Side; value:number }
export interface Combat {
  actor:Fighter; target:Fighter; side:Side; other:Side; effects:Effect[];
}
export interface CardPreview {
  cost:number; missing:number; damage:number; hits:number[]; rawHits:number[];
  generating:boolean; overcoming:boolean; critical:boolean; sameOrigin:boolean; chain:boolean;
}

export function cardCost(card:Card,actor:Fighter):number {
  const discounted=bondWindow(actor)==='sword' && card.tag===bondRules.origin.to;
  return discounted ? Math.max(1,card.cost-bondRules.origin.discount) : card.cost;
}

export function quote(card:Card,actor:Fighter,target:Fighter):CardPreview {
  const window=bondWindow(actor);
  const cost=cardCost(card,actor);
  const direct=card.kind==='attack' && card.hits>0 && card.value>0;
  return {
    cost,missing:Math.max(0,cost-actor.energy[card.elem]),damage:0,hits:[],rawHits:[],
    generating:direct && actor.lastElement!==null && elementRules[actor.lastElement]?.generates===card.elem,
    overcoming:direct && elementRules[card.elem]?.overcomes===target.affinity,
    critical:direct && card.elem===2 && target.block>0 && card.pierce>=target.block,
    sameOrigin:window==='sword' && card.tag===bondRules.origin.to,
    chain:direct && window==='ember' && card.tag===bondRules.chain.to
  };
}

function emit(ctx:Combat,kind:string,side:Side,value:number):void {
  if(value>0) ctx.effects.push({kind,side,value});
}

function grow(ctx:Combat,amount:number):void {
  const delta=Math.min(amount,3-ctx.actor.growth);
  ctx.actor.growth+=delta;
  emit(ctx,'growth',ctx.side,delta);
}

function wound(ctx:Combat,who:Fighter,side:Side,amount:number):number {
  const shield=Math.min(who.block,amount);
  who.block-=shield;
  emit(ctx,'absorb',side,shield);
  const damage=Math.min(who.hp,amount-shield);
  who.hp-=damage;
  emit(ctx,'damage',side,damage);
  return shield;
}

/** Resolve each hit together with its retaliation, before checking either life total. */
export function resolveHits(card:Card,ctx:Combat,preview:CardPreview):void {
  const {actor,target,side,other}=ctx;
  const block=Math.min(card.block,18-actor.block);
  actor.block+=block;
  emit(ctx,'block',side,block);
  const counter=Math.max(0,card.counter-actor.counter);
  actor.counter+=counter;
  emit(ctx,'counter',side,counter);
  if(card.growthFirst) grow(ctx,card.growth);
  const heal=Math.min(card.heal,actor.maxHp-actor.hp);
  actor.hp+=heal;
  emit(ctx,'heal',side,heal);

  const stripped=Math.min(target.block,card.pierce);
  target.block-=stripped;
  emit(ctx,'pierce',other,stripped);
  if(preview.critical) emit(ctx,'critical',other,1.5);
  if(card.kind==='attack' && card.value>0){
    const base=card.value+(card.elem===4 ? actor.growth : 0);
    const factor=(preview.generating ? 1.5 : 1)*(preview.overcoming ? 1.25 : 1)*(preview.critical ? 1.5 : 1);
    for(let hit=0;hit<card.hits;hit++){
      const added=hit===0 && preview.chain ? bondRules.chain.firstHitBonus : 0;
      const amount=Math.floor((base+added)*factor);
      preview.rawHits.push(amount);
      const reduction=Math.min(amount,target.chill);
      target.chill=0;
      emit(ctx,'reduce',other,reduction);
      const oldHp=target.hp;
      const absorbed=wound(ctx,target,other,amount-reduction);
      const lost=oldHp-target.hp;
      preview.hits.push(lost);
      preview.damage+=lost;
      if(absorbed>0 && target.counter>0){
        const returned=target.counter;
        target.counter=0;
        emit(ctx,'retaliate',side,returned);
        wound(ctx,actor,side,returned);
      }
      if(!target.hp || !actor.hp) return;
    }
  }
  if(!card.growthFirst) grow(ctx,card.growth);
}

export function applyChill(card:Card,ctx:Combat):void {
  const added=Math.max(0,card.chill-ctx.actor.chill);
  ctx.actor.chill+=added;
  emit(ctx,'chill',ctx.side,added);
}
