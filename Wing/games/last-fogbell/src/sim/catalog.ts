import type tableFile from '../../tables.json';
import type tuningFile from '../../tuning.json';

type Catalog = { tables: typeof tableFile; tuning: Record<string, number> };

/** The editor serves both JSON documents in boot.json. Exported games embed that
 * same document, and Node rule tests read the two original project files. */
async function readCatalog(): Promise<Catalog> {
  const embedded = (globalThis as typeof globalThis & { __WING_INLINE_BOOT__?: Catalog }).__WING_INLINE_BOOT__;
  if (embedded) return embedded;
  if (typeof window === 'undefined') {
    const read = async (name: string) => (await import(new URL('../../' + name, import.meta.url).href, { with: { type: 'json' } })).default;
    const [tables, tuning]: [typeof tableFile, typeof tuningFile] = await Promise.all([read('tables.json'), read('tuning.json')]);
    return { tables, tuning: Object.fromEntries(tuning.parameters.map(p => [p.key, p.value])) };
  }
  const query = new URLSearchParams(window.location.search);
  const url = new URL('../../boot.json', import.meta.url);
  if (query.has('rev')) url.searchParams.set('rev', query.get('rev')!);
  const response = await fetch(url);
  if (!response.ok) throw new Error('无法读取雾城班表 · Could not read the fog city timetable');
  return response.json();
}
export const catalog = await readCatalog();
export const tuningValues = {...catalog.tuning};

export function feel(key: string) { return tuningValues[key]; }
export function bindTuning(wing: {tune(key:string, fallback:number):number; onTune(key:string, listener:(value:unknown)=>void):unknown}) {
  for (const [key, fallback] of Object.entries(catalog.tuning)) {
    tuningValues[key] = wing.tune(key, fallback);
    wing.onTune(key, value => { if (typeof value === 'number') tuningValues[key] = value; });
  }
}
