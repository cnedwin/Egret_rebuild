import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'

test('sale credits once at 10 seconds and rejects backwards time', () => {
  const s = fresh()
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  assert.equal(tick(s,data,9000),0)
  assert.equal(tick(s,data,10000),1)
  assert.equal(tick(s,data,9000),0)
  assert.equal(tick(s,data,10000),0)
  assert.equal(s.onlineSalesGold,1)
  assert.equal(s.gold,1)
})

test('old sample earns until the exact exchange; fractional cash survives many short frames', () => {
  const s = fresh()
  s.stalls.west.item = 'A3'
  s.board[15] = 'A4'
  act(s,data,{type:'stock',from:15},5000)
  tick(s,data,8334)
  assert.equal(s.onlineSalesGold,1)
  const split = fresh()
  split.stalls.west.item = 'A3'
  const bulk = structuredClone(split)
  for (let now=17; now<100007; now+=17) tick(split,data,now)
  tick(split,data,100007)
  tick(bulk,data,100007)
  assert.deepEqual(split,bulk)
})
