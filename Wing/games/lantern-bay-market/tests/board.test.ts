import test from 'node:test'
import assert from 'node:assert/strict'
import * as game from '../src/state.ts'
import * as rules from '../src/rules.ts'
import { loadData } from '../src/data.ts'
import { readFileSync } from 'node:fs'

test('two matching leaf parcels become one tier-three cake in the target square', () => {
  assert.equal(typeof game.createState, 'function', 'opening market state is required')
  const tables = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'))
  const data = loadData({ table: id => tables[id].rows })
  const s = game.createState(data)
  assert.equal(s.board.length, 63)
  const result = rules.act(s, data, { type: 'drop', from: 30, to: 31, expected: 'A2' })
  assert.equal(result.kind, 'merge')
  assert.equal(s.board[30], null)
  assert.equal(s.board[31], 'A3')
  assert.equal(s.highestMergedTier, 3)
  assert.equal(s.board.filter(Boolean).length, 2)
})
