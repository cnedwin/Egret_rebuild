import type { WingContext } from '@egret/wing/runtime';
import { rows } from './content.ts';

interface Credit { role: string; roleEn?: string; name: string; nameEn?: string }
const bound = new WeakSet<object>();
const original = new WeakMap<Credit, { role: string; name: string }>();

/** Wing reads role and name directly whenever the native sheet opens. Preserve the source
 * Chinese strings so switching the language back can also restore creator-edited credits. */
export function bindCredits(w: WingContext) {
  if (bound.has(w.settings)) return;
  bound.add(w.settings);
  function sync() {
    for (const row of rows<Credit>(w, 'credits')) {
      if (!original.has(row)) original.set(row, { role: row.role, name: row.name });
      const zh = original.get(row)!;
      Reflect.set(row, 'role', w.language === 'en' ? row.roleEn ?? zh.role : zh.role);
      Reflect.set(row, 'name', w.language === 'en' ? row.nameEn ?? zh.name : zh.name);
    }
  }
  sync();
  w.settings.onChange((_, change) => { if (change.languageChanged) sync(); });
  w.onTable('credits', sync);
}
