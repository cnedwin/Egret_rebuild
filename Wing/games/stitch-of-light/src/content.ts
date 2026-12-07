import type { WingContext } from '@egret/wing/runtime';

type Sheets = Record<string, { rows: unknown[] }>;
type Boot = { tables: Sheets; tuning: Record<string, number> };
let bundled: Boot = { tables: {}, tuning: {} };

async function readJson(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw Error('未能读取戏班内容 ' + url.pathname);
  return response.json();
}

export async function prepareContent(wing: WingContext): Promise<void> {
  const inline = (globalThis as { __WING_INLINE_BOOT__?: Boot }).__WING_INLINE_BOOT__;
  if (inline?.tables && inline.tuning) bundled = inline;
  else {
    const module = new URL(import.meta.url);
    const root = new URL(module.pathname.includes('/src/') ? '../' : './', module);
    if (root.pathname.includes('/games-live/')) bundled = await readJson(new URL('boot.json' + module.search, root));
    else {
      const [tables, tuning] = await Promise.all(['tables.json','tuning.json'].map(name => readJson(new URL(name, root))));
      bundled = { tables, tuning: Object.fromEntries(tuning.parameters.map(p => [p.key, p.value])) };
    }
  }
  // Register canonical fallbacks for Wing's own string and credit screens as well.
  for (const [id, sheet] of Object.entries(bundled.tables)) wing.table(id, sheet.rows);
}

export function rows<T>(wing: WingContext, name: string): T[] {
  const fallback = (bundled.tables[name]?.rows ?? []) as T[];
  return wing.table<T>(name, fallback) ?? fallback;
}

export function tune(wing: WingContext, key: string): number {
  const fallback = bundled.tuning[key];
  if (!Number.isFinite(fallback)) throw Error('缺少调节值 ' + key);
  return wing.tune(key, fallback) ?? fallback;
}
