import {readFileSync} from 'node:fs';
import {loadData, type PackagedTables} from '../src/data.ts';
const document = (path:string) => JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
export const tables:PackagedTables = document('../tables.json');
export const tuning = Object.fromEntries(document('../tuning.json').parameters.map(p=>[p.key,p.value]));
export const data = loadData({table:(_id,fallback)=>fallback},tables);
