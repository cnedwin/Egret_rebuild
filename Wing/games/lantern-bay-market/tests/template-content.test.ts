import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadFeel, loadMarket } from '../src/content.ts'
import { loadData } from '../src/data.ts'
import { act, tasksForDay } from '../src/rules.ts'
import { createState } from '../src/state.ts'
import { trackAction, trackEntry, beforeAction } from '../src/market-events.ts'
import { bindScore, playScore } from '../src/score.ts'
import { data, fresh } from './market-fixture.ts'

function json(file:string) { return JSON.parse(readFileSync(new URL('../'+file,import.meta.url),'utf8')) }

test('Wing edits win and a missing sheet or slider uses its packaged JSON values',async()=>{
  const tables=json('tables.json'), tuning=json('tuning.json')
  const edited={...tables.economy.rows[0],initialGold:137}
  const market=await loadMarket({table:(key,fallback)=>key==='economy'?[edited]:fallback} as Parameters<typeof loadMarket>[0],
    async()=>tables)
  const s=createState(market)
  assert.equal(s.gold,edited.initialGold)
  assert.deepEqual(market.items,data.items)
  const reader={tune:(key:string,fallback:number)=>key==='mergePop'?1.24:fallback}
  const feel=await loadFeel(reader as Parameters<typeof loadFeel>[0],async()=>tuning)
  for(const row of tuning.parameters) assert.equal(feel(row.key),row.key==='mergePop'?1.24:row.value)
})

test('one new resident or task row participates at its declared level or on its declared day',()=>{
  const tables=json('tables.json')
  const guest={...tables.residents.rows.find(r=>r.customer),id:'visitor',minLevel:data.levels[1].level}
  const task={...tables.dailyTasks.rows[0],id:'extra-errand'}
  tables.residents.rows.push(guest)
  tables.dailyTasks.rows.push(task)
  const market=loadData({table:id=>tables[id].rows})
  for(const level of market.levels)assert.equal(level.residents.includes(guest.id),level.level>=guest.minLevel)
  assert.ok(tasksForDay(market,task.group).some(r=>r.id===task.id))
})

test('the release and the content ledger describe the shipped tables, pictures and sounds',()=>{
  const tables=json('tables.json'),release=json('release.json')
  assert.deepEqual(json('plan.json').scale.counts,Object.fromEntries(Object.entries(tables)
    .map(([name,sheet]:[string,any])=>[name,sheet.rows.length])))
  assert.equal(release.version,'1.0.0')
  for(const lang of ['zh','en']){
    assert.ok(release.name[lang] && release.summary[lang] && release.keywords[lang].length)
    assert.ok(release.description[lang].split(/\n\s*\n/).length>=2)
  }
  const slots=json('wing.game.json').slots
  const preview=json('slots.json').slots
  const declarations=rows=>rows.map(({id,kind,file,sounds})=>({id,kind,file,sounds})).sort((a,b)=>a.id.localeCompare(b.id))
  assert.deepEqual(declarations(preview),declarations(slots))
  const cues = tables.music.rows.map(row=>'bay-'+row.id)
  assert.deepEqual(slots.filter(s=>s.kind==='audio_bgm').map(s=>s.id).sort(),['theme-bgm',...cues].sort())
  for(const id of cues)assert.equal(slots.find(s=>s.id===id)?.file,'assets/'+id+'.ogg')
  assert.equal(slots.find(s=>s.id==='lantern-welcome')?.kind,'sprite2d')
  assert.ok(tables.credits.rows.some(row=>row.id==='sound' && row.name.includes('1804')))
  const effects=slots.filter(s=>s.kind==='audio_sfx')
  assert.deepEqual(effects.flatMap(s=>s.sounds).sort(),tables.sounds.rows.map(s=>s.id).sort())
  assert.deepEqual(effects.find(s=>s.id==='sfx-ripples')?.sounds,['ripples'])
  const icon=slots.find(s=>s.id==='icon')
  assert.equal(icon.kind,'sprite2d')
  assert.ok(icon.file.endsWith('.png'))
})

test('screen setup keeps one music playhead and a receipt only lowers its volume',()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'Audio')
  const cleanup:{dispose():void}[]=[]
  const players:Stub[]=[]
  class Stub {
    paused=true; volume=1; src=''
    constructor(){players.push(this)}
    play(){this.paused=false;return Promise.resolve()}
    pause(){this.paused=true}
    removeAttribute(){this.src=''}
    load(){}
  }
  const game={music:{stop(){}},sfx:{muted:false},scope:{use(resource:{dispose():void}){cleanup.push(resource)}}}
  const wing={settings:{values:{music:1},onChange:()=>()=>{}},pause:{paused:false},asset:(id:string)=>id==='theme-bgm'?'':id}
  const setup=()=>bindScore(game as unknown as Parameters<typeof bindScore>[0],wing as unknown as Parameters<typeof bindScore>[1])
  try{
    Object.defineProperty(globalThis,'Audio',{value:Stub,configurable:true})
    setup();playScore(data.music.opening)
    const first=players[0], full=first.volume
    setup();playScore(data.music.opening,true)
    assert.equal(players.length,1)
    assert.ok(first.volume>0&&first.volume<full)
    setup();playScore(data.music.market)
    assert.equal(first.paused,true)
    assert.deepEqual(players.filter(p=>!p.paused).map(p=>p.src),['bay-market'])
    playScore(data.music.feast)
    assert.deepEqual(players.filter(p=>!p.paused).map(p=>p.src),['bay-feast'])
  }finally{
    cleanup.forEach(r=>r.dispose())
    if(saved)Object.defineProperty(globalThis,'Audio',saved)
    else Reflect.deleteProperty(globalThis,'Audio')
  }
  assert.ok(players.every(p=>p.paused&&p.src===''))
})

test('opening, a refused delivery, tutorial completion and paid renovation report real level time',()=>{
  const s=fresh(), events:{name:string;fields:Record<string,number|string>}[]=[]
  const track=(name:string,fields:Record<string,number|string>)=>events.push({name,fields})
  const publisher={commercial:{track}}
  const apply=(action:Parameters<typeof act>[2],now:number)=>{
    const previous=beforeAction(s)
    const result=act(s,data,action,now)
    trackAction(s,data,previous,action,result,publisher)
    return result
  }
  trackEntry(s,publisher)
  apply({type:'deliver',ticket:s.order.ticket},1000)
  assert.equal(events.at(-1)!.name,'action_failed')
  assert.equal(events.at(-1)!.fields.seconds,1)
  assert.equal(s.outcome,'playing')
  const from=s.board.indexOf(data.opening[0].item),to=s.board.indexOf(data.opening[0].item,from+1)
  apply({type:'drop',from,to},2000)
  apply({type:'stock',from:to},3000)
  apply({type:'generate'},4000)
  apply({type:'deliver',ticket:s.order.ticket},5000)
  assert.deepEqual(events.filter(e=>e.name==='tutorial_complete').map(e=>e.fields.steps),[data.tutorial.length])
  assert.equal(events.find(e=>e.name==='level_win')!.fields.seconds,5)
  const stall=data.keeper.preferredStall
  apply({type:'renovate',stall,fromGrade:s.stalls[stall].grade,toGrade:s.stalls[stall].grade+1},6000)
  const paid=events.at(-1)!
  assert.equal(paid.name,'upgrade')
  assert.deepEqual([paid.fields.level,paid.fields.seconds,paid.fields.price],[s.marketLevel,1,s.renovationGoldSpent])
  trackEntry(s,publisher)
  assert.equal(events.at(-1)!.name,'level_resume')
})
