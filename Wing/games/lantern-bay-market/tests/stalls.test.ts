import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, rate } from '../src/rules.ts'
import { report } from '../src/state.ts'

test('one sample can be exchanged even on a full board; taking down needs a free square', () => {
  const s = fresh()
  assert.equal(act(s,data,{type:'stock',from:30}).reason,'err_grade')
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  assert.equal(report(s).stockedStalls,1)
  assert.equal(s.board[31],null)
  assert.equal(rate(s,data),6)
  s.board.fill('A1')
  s.board[62] = 'A4'
  act(s,data,{type:'stock',from:62})
  assert.equal(s.stalls.west.item,'A4')
  assert.equal(s.board[62],'A3')
  assert.equal(rate(s,data),9)
  assert.equal(act(s,data,{type:'unstock'}).reason,'err_full')
  s.board[17] = null
  assert.equal(act(s,data,{type:'unstock'}).to,17)
  assert.equal(s.board[17],'A4')
  assert.equal(report(s).stockedStalls,0)
})

test('accepting a replacement quote only exchanges the two dishes originally quoted', () => {
  const s=fresh()
  s.stalls.west={grade:2,item:'A3'}
  s.board[62]='A4'
  const quote={type:'stock',from:62,expected:'A4',stall:'west',expectedSample:'A3'} as const
  s.stalls.west.item='A5'
  assert.equal(act(s,data,quote).reason,'err_stale')
  assert.equal(s.board[62],'A4')
  assert.equal(s.stalls.west.item,'A5')
  s.stalls.west.item='A3'
  s.board[62]='A6'
  assert.equal(act(s,data,quote).reason,'err_stale')
  assert.equal(s.stalls.west.item,'A3')
  s.board[62]='A4'
  assert.equal(rate(s,data),12)
  assert.ok(act(s,data,quote).ok)
  assert.equal(rate(s,data),18)
  assert.equal(s.board[62],'A3')
})
