import { rowsOf } from './content.ts';
import type {WingContext} from '@egret/wing/runtime';

interface Credit {role:string; name:string; roleEn?:string; nameEn?:string}
const installed=new WeakSet<object>();

/** Wing's native sheet reads the role and name columns verbatim when it opens. */
export function bindCredits(wing:WingContext):void {
  if(installed.has(wing.settings)) return;
  installed.add(wing.settings);
  const originals=new WeakMap<Credit,{role:string;name:string}>();
  const select=()=>{
    const english=wing.language==='en';
    for(const credit of rowsOf<Credit>(wing,'credits')) {
      if (!originals.has(credit)) originals.set(credit,{role:credit.role,name:credit.name});
      const base=originals.get(credit)!;
      // Frozen/custom credits retain their literal display values.
      Reflect.set(credit,'role',english ? credit.roleEn ?? base.role : base.role);
      Reflect.set(credit,'name',english ? credit.nameEn ?? base.name : base.name);
    }
  };
  select();
  wing.settings.onChange((_settings,change)=>{if(change.languageChanged) select();});
  wing.onTable?.('credits',select);
}
