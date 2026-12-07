import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, canDeliver, tick } from '../src/rules.ts'

test('only complete, current tickets consume board stock and pay once', () => {
  const s = fresh()
  const ticket = s.order.ticket
  const original = [...s.board]
  assert.equal(act(s,data,{type:'deliver',ticket}).reason,'err_missing')
  assert.deepEqual(s.board,original)
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  act(s,data,{type:'generate'})
  assert.equal(canDeliver(s,data),true)
  assert.equal(act(s,data,{type:'deliver',ticket}).gold,48)
  assert.equal(s.board.filter(Boolean).length,0)
  assert.equal(s.stalls.west.item,'A3')
  assert.equal(s.gold,48)
  assert.equal(s.xp,8)
  assert.equal(s.deliveredOrders,1)
  assert.equal(act(s,data,{type:'deliver',ticket}).reason,'err_ticket')
  assert.equal(s.gold,48)
  assert.equal(s.ordersByStall.west,undefined)
  tick(s,data,30000)
  assert.equal(s.ordersByStall.west.id,'west02')
})

test('counter display does not fill a customer ticket', () => {
  const s = fresh()
  s.stalls.west.item='A3'
  s.board.fill(null)
  s.board[0]='A1'
  assert.equal(canDeliver(s,data),false)
  assert.equal(act(s,data,{type:'deliver',ticket:s.order.ticket}).ok,false)
  assert.equal(s.board[0],'A1')
})
