import {readFileSync} from 'node:fs';
import {configurePuzzleRules} from '../src/rules.ts';

export const campaign=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
export const sliders=JSON.parse(readFileSync(new URL('../tuning.json',import.meta.url),'utf8')).parameters;
export const values=Object.fromEntries(sliders.map(row=>[row.key,row.value]));
configurePuzzleRules(values.searchLimit,values.twoStarSlack);
