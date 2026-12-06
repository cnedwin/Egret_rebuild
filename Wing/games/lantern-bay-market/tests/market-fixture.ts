import { readFileSync } from 'node:fs'
import { loadData } from '../src/data.ts'
import { createState } from '../src/state.ts'
const tables = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'))
export const data = loadData({table: id => tables[id]?.rows ?? []})
export function fresh(seed = 1) { return createState(data, 0, seed) }
