import test from 'node:test'
import assert from 'node:assert/strict'
import { data,fresh } from './market-fixture.ts'
import { act } from '../src/rules.ts'
import { report,restoreState } from '../src/state.ts'
test('decorations become free to hang at street levels 2, 4 and 6 and survive reload',()=>{
  let s=fresh()
  for(const {id,minLevel} of Object.values(data.decorations)){
    const xp=data.levels.find(l=>l.level===minLevel)!.xp
    s=restoreState({...s,xp:xp-1},data)
    assert.equal(act(s,data,{type:'installDecor',id}).reason,'err_locked')
    s=restoreState({...s,xp},data)
    assert.equal(act(s,data,{type:'installDecor',id}).ok,true)
    assert.equal(act(s,data,{type:'installDecor',id}).reason,'err_installed')
    assert.equal(s.gold,0)
    s=restoreState(JSON.parse(JSON.stringify(s)),data)
  }
  assert.equal(report(s).installedDecorCount,Object.keys(data.decorations).length)
  assert.deepEqual(s.installedDecorIds,Object.keys(data.decorations))
})
