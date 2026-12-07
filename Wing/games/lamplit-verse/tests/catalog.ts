import type { TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { configureTiming } from '../src/tuning.ts';
import { loadData } from '../src/data.ts';

export function loadTestTables(edit?: (rows: Record<string, {rows: Record<string, unknown>[]}>) => void): void {
  const source = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'));
  const tuning = JSON.parse(readFileSync(new URL('../tuning.json', import.meta.url), 'utf8'));
  configureTiming(Object.fromEntries(tuning.parameters.map(row => [row.key,row.value])));
  edit?.(source);
  loadData({ table: (key, fallback) => source[key]?.rows ?? fallback });
}

/** Restrict route, host and verse data together for tests of the early seats. */
export function loadChapterSlice(t: TestContext, chapters: number): void {
  t.after(() => loadTestTables());
  loadTestTables(tables => {
    tables.encounters.rows = tables.encounters.rows.slice(0, chapters * 3);
    for (const key of ['stages', 'hosts', 'verses']) tables[key].rows = tables[key].rows.slice(0, chapters);
  });
}
