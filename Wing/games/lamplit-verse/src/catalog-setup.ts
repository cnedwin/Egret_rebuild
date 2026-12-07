import type { WingContext } from '@egret/wing/runtime';
import { loadData } from './data.ts';
import { configureTiming } from './tuning.ts';

type Credit = { role:string; name:string; roleEn:string; nameEn:string };

export function prepareCatalog(wing: WingContext): void {
  loadData(wing);
  configureTiming({}, wing);
  // The native credits view reads role/name. Keep the source translations for language changes.
  const credits = wing.table<Credit>('credits', []);
  const originals = credits.map(row=>({...row}));
  const localize = () => credits.forEach((row,i)=>{
    const original = originals[i];
    row.role = wing.language === 'en' ? original.roleEn || original.role : original.role;
    row.name = wing.language === 'en' ? original.nameEn || original.name : original.name;
  });
  localize();
  wing.settings.onChange(localize);
}
