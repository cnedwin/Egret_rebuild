import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act } from '../src/rules.ts'

test('a rejected or stale drop cannot consume, duplicate or overwrite a dish', () => {
  const s = fresh()
  const move = { type: 'drop', from: 30, to: 62, expected: 'A2' } as const
  assert.equal(act(s, data, move).kind, 'move')
  assert.equal(act(s, data, move).ok, false)
  assert.equal(s.board[62], 'A2')
  s.board[0] = 'A1'
  for (const to of [0, -1, 63, 62]) assert.equal(act(s, data, {...move, from: 62, to}).ok,false)
  assert.equal(s.board[0], 'A1')
  assert.equal(s.board[62], 'A2')
  s.board[0] = s.board[62] = 'A10'
  assert.equal(act(s, data, { type: 'drop', from: 0, to: 62 }).reason, 'err_max')
})
