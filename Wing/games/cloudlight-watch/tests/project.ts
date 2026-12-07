import { readFileSync } from 'node:fs';
import { tableRows, type Tuning } from '../src/settings.ts';
import { compile as compileIsland, type Tables } from '../src/content.ts';

function projectJson(name: string) {
    return JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
}
export const sheets = projectJson('tables.json');
export const tables = tableRows(sheets);
export const tuning = Object.fromEntries(projectJson('tuning.json').parameters.map(p => [p.key, p.value])) as unknown as Tuning;
export const compile = (rows: Tables, id = rows.levels[0].id) => compileIsland(rows, tuning, id);
