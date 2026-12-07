import { data } from './data.ts';
import type { Run, Settlement } from './state.ts';

const endings = {
  berth: { title:'berth', line:'voyage.berthHint', picture:'end-berth', music:'won', sound:'win', ink:0x825222 },
  lostcourse: { title:'voyage.misguided', line:'voyage.misguidedHint', picture:'end-lostcourse', music:'missing', sound:'lost-course', ink:0x3f6468 },
  extinguished: { title:'extinguished', line:'voyage.extinguishedHint', picture:'end-fog', music:'lost', sound:'loss', ink:0x84483c }
} as const;

export function passageReceipt(run:Run, settled:Settlement|null) {
  if(run.outcome==='playing' || run.phase!=='end')return null;
  const ending=endings[run.endReason??(run.outcome==='won'?'berth':'extinguished')];
  const recorded=settled?.id===run.id ? settled : null;
  const bonus=recorded?.bonus??run.winBonus;
  const entries:[string,number][] = run.legacyCoins ?
    [['earned',run.coins]] :
    [['portCoins',run.ordinaryCoinsPicked],['purses',run.groundCoins-run.ordinaryCoinsPicked],['wages',run.cardCoins]];
  entries.push(['bonus',bonus]);
  const eliteTotal=data.encounters.filter(row=>row.rank==='elite').length;
  return {ending,entries,eliteTotal,total:recorded?.total??run.coins+bonus};
}
