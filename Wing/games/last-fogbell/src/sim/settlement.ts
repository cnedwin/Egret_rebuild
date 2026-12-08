import { content } from '../data.ts';
import type { GameState, Item } from '../state.ts';
import { cargoWeight } from './cargo.ts';
import { payFare, type Ferry } from './ferries.ts';
import { planStatus, updateRoutes } from './workbench.ts';

export function settle(s: GameState, outcome: 'won' | 'lost', reason: string, exit?:Ferry) {
  if (!s.active || s.lastReceipt?.runId===s.runId) return false;
  const paidItems:Item[]=[];
  if(outcome==='won' && exit && !payFare(s,exit,paidItems))return false;
  s.authorizedExitId='';
  s.active = false;
  s.outcome = outcome;
  s.reason = reason;
  s.record.runs++;
  if (outcome === 'won') {
    s.record.wins++;
    s.districtWins[s.currentDistrictId] = (s.districtWins[s.currentDistrictId] ?? 0) + 1;
    if (!s.record.best || s.elapsed < s.record.best)
      s.record.best = s.elapsed;
  }
  updateRoutes(s);
  const kept = [...(outcome === 'won' ? s.bag : []), ...(s.insured ? [s.insured] : [])];
  s.lastManifest = kept.map(i => ({ ...i }));
  s.lastRecoveredGrams = kept.reduce((sum, i) => sum + i.grams, 0);
  s.stockItems.push(...kept.map(it=>({...it})));
  const fresh=kept.filter(it=>it.id.startsWith(s.runId+'-'));
  s.lastNewCount=fresh.length;s.lastNewGrams=cargoWeight(fresh);
  const bench=content.upgrades.find(p=>p.id==='bench1')!;
  const neededBench=planStatus(s,bench)==='missingStock';
  s.totalRecoveredGrams+=s.lastNewGrams;
  const warehouseDelta:Record<string,number>={};
  for (const i of kept){
    warehouseDelta[i.kind]=(warehouseDelta[i.kind]??0)+1;
    s.warehouse[i.kind] = (s.warehouse[i.kind] ?? 0) + 1;
  }
  s.lastReceipt={runId:s.runId,district:s.currentDistrictId,exitId:exit?.id??'',outcome,reason,
    cols:s.fieldGear.cols,rows:s.fieldGear.rows,insuredId:s.insured?.id??'',paidItems,warehouseDelta};
  s.benchReceipt=neededBench && planStatus(s,bench)==='readyPlan';
  return true;
}
