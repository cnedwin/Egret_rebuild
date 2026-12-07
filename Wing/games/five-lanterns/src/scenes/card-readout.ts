import type { WingContext } from '@egret/wing/runtime';
import { bondRules, cards, elementRules, type Card } from '../data.ts';
import type { CardPreview } from '../rules.ts';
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
