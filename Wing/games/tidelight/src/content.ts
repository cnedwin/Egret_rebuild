import type { WingContext } from '@egret/wing/runtime';

type Sheets = Record<string, {rows: unknown[]}>;
let bundled: Sheets = {};
let parameters: Record<string, number> = {};

/** The boot payload is sufficient for normal play, including offline exports.
 * If the host omits an entry, read the same project document as its fallback. */
export async function prepareContent(wing: WingContext) {
  const sheets = ['chapters','levels','panels','optics','spectra','strings','credits','sounds','music'];
  const keys = ['glowWidth','pulsePeriod','returnDuration','sfxGain','returnLead','developDuration',
    'plateHold','mixLead','mixRest','twoStarSlack','searchLimit','turnDuration','moveDuration','pushDuration','seatDuration',
    'mixDuration','crystalStop','crystalShake','shakeDuration'];
  // Some hosts retain the exact fallback array in their text and credits registries.
  const pending=new Map<string,unknown[]>();
  for (const id of sheets) {
    const rows=wing.table(id,[]);
    if (rows?.length) bundled[id]={rows};
    else pending.set(id,rows ?? []);
  }
  let missingParameter=false;
  for (const key of keys) {
    const value=wing.tune(key,NaN);
    if (Number.isFinite(value)) parameters[key]=value;
    else missingParameter=true;
  }
  if (!pending.size && !missingParameter) return;
  const inline = typeof window !== 'undefined' && (window as Window & {
    __WING_INLINE_BOOT__?:{tables:Sheets;tuning:Record<string,number>}
  }).__WING_INLINE_BOOT__;
  const base=inline ? undefined : new URL('../',import.meta.url);
  if (inline || base!.pathname.includes('/games-live/')) {
    const boot=inline || await fetch(new URL('boot.json',base)).then(r=>r.json());
    bundled=boot.tables;
    parameters=boot.tuning;
  } else {
    const [sheets, sliders] = await Promise.all(['tables.json','tuning.json'].map(async file=>{
      const response=await fetch(new URL(file,base));
      if (!response.ok) throw new Error('无法读取灯桌配置：'+file);
      return response.json();
    }));
    bundled=sheets;
    parameters=Object.fromEntries(sliders.parameters.map(p=>[p.key,p.value]));
  }
  for(const [id,rows] of pending) rows.push(...(bundled[id]?.rows ?? []));
}

export function rowsOf<T>(wing: WingContext, id: string): T[] {
  const fallback=(bundled[id]?.rows ?? []) as T[];
  const rows=wing.table<T>(id,fallback);
  return rows?.length ? rows : fallback;
}

export function setting(wing: WingContext, key: string): number {
  return Number(wing.tune(key, parameters[key]) ?? parameters[key]);
}

export interface Optic { id:string; slot:string; socketSlot?:string; shellSlots?:string[] }
export function optic(wing:WingContext, id:string):Optic {
  const row = rowsOf<Optic>(wing,'optics').find(row=>row.id===id);
  if (!row) throw new Error('缺少棋具：'+id);
  return row;
}

export interface Spectrum { mask:number; zh:string; en:string; hex:string; marks:string[]; hz:number }
