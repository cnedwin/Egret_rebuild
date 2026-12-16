import type { WingContext } from '@egret/wing/runtime';
import { bondRules, cards, elementRules, type Card } from '../data.ts';
import type { CardPreview, forecastCast } from '../rules.ts';
import type { Fighter } from '../state.ts';

export function elementName(w: WingContext, elem: number) {
  const element = elementRules[elem];
  return w.language === 'en' ? element.en : element.zh;
}

export function markName(w: WingContext, elem: number) {
  const element = elementRules[elem];
  return w.language === 'en' ? element.markEn : element.markZh;
}

export function generationHint(w: WingContext, elem: number | null) {
  if (elem === null) return '';
  return elementName(w,elem)+' → '+elementName(w,elementRules[elem].generates)+'  ·  '+w.text('generating')+' ×1.5';
}

export function shortage(w: WingContext, elem: number, points: number) {
  return w.text('missing', {n: points, elem: elementName(w, elem)});
}

export function hitTotal(p:CardPreview) {
  return p.hits.length>1 ? p.damage+' ('+p.hits.join('+')+')' : String(p.damage);
}

export function factors(w: WingContext, p: CardPreview) {
  const terms: string[] = [];
  if (p.sameOrigin) terms.push((w.language==='en' ? bondRules.origin.en : bondRules.origin.zh) + ' −' + bondRules.origin.discount);
  if (p.chain) terms.push((w.language==='en' ? bondRules.chain.en : bondRules.chain.zh) + ' +' + bondRules.chain.firstHitBonus);
  if (p.generating) terms.push(w.text('generating') + ' ×1.5');
  if (p.overcoming) terms.push(w.text('overcoming') + ' ×1.25');
  if (p.critical) terms.push(w.text('critical') + ' ×1.5');
  return terms.join(' · ');
}

/** Show the condition while the player can still choose which beads to swap. */
export function bondHint(w: WingContext, who: Fighter, card?: Card) {
  if (!who.castsLeft) return '';
  const en = w.language === 'en';
  const tag = card?.tag;
  const {origin, chain} = bondRules;
  const originHint = (en ? origin.hintEn : origin.hintZh).replace('{discount}', String(origin.discount));
  const chainHint = (en ? chain.hintEn : chain.hintZh).replace('{firstHitBonus}', String(chain.firstHitBonus));
  function mark(tag: string) {
    const match = cards.find(c => c.tag === tag);
    return match ? markName(w, match.elem) : '';
  }
  if (who.turnTag === origin.from && (!card || tag === origin.to)) {
    return originHint;
  }
  if (who.turnTag === chain.from && (!card || tag === chain.to)) {
    return who.cascaded ? (en ? chain.en : chain.zh) + ' · ' + mark(chain.to) + ' +' + chain.firstHitBonus :
      en ? chain.waitEn : chain.waitZh;
  }
  if (who.castsLeft < 2) return '';
  if (tag === origin.from) return originHint;
  if (tag === chain.from) return chainHint;
  if (tag === origin.to) return mark(origin.from)+' → '+mark(origin.to)+' · '+(en ? origin.en : origin.zh)+' −'+origin.discount;
  if (tag === chain.to) return mark(chain.from)+' → '+mark(chain.to)+' · '+chainHint;
  return '';
}

/** Describe the resolved effects, including caps, blocked hits and retaliation, without quoting base damage. */
export function castReadout(w:WingContext, card:Card, who:Fighter, foe:Fighter, cast:ReturnType<typeof forecastCast>) {
  const p=cast.preview, en=w.language==='en';
  const main:string[]=[], extras:string[]=[];
  const range=(a:number,b:number)=>a+' → '+b;
  const name=en?card.en:card.zh;
  const remaining=who.energy[card.elem]-p.cost;
  const fee=remaining<0 ? shortage(w,card.elem,-remaining) :
    elementName(w,card.elem)+' '+range(who.energy[card.elem],remaining)+' (−'+p.cost+')';
  if(card.hits) {
    main.push(w.text('damage')+' '+hitTotal(p));
    main.push((en?'Foe HP ':'敌方生命 ')+range(foe.hp,cast.target.hp));
  }
  for(const {kind,side,value} of cast.effects) {
    if(kind==='damage' && side==='player') extras.unshift((en?'You −':'我方 −')+value);
    if(kind==='absorb' && side==='player') extras.push((en?'Your ward −':'我方盾 −')+value);
    if(kind==='heal') extras.push((en?'Heal +':'回血 +')+value);
    if(kind==='pierce') extras.push(w.text('armorBreak')+' '+value);
    if(kind==='growth') extras.push(w.text('growth')+' +'+value);
    if(kind==='block' || kind==='counter' || kind==='chill') {
      const key=kind==='block'?'shield':kind;
      (card.hits ? extras : main).push(w.text(key)+' +'+value);
    }
  }
  if(card.targets && cast.actor.hp && cast.target.hp)
    extras.push((en?'Turn to water ×':'化水 ×')+card.targets);
  if(!card.hits && !main.length) main.push(en?'No increase':'状态无提升');
  if(foe.block>cast.target.block && !card.pierce) extras.push((en?'Foe ward −':'敌方盾 −')+(foe.block-cast.target.block));
  if(!cast.actor.hp) main.push(en?'Defeat':'落败');
  return {headline:[name,...main].join('  ·  '),fee,extras:extras.join(' · ')};
}
