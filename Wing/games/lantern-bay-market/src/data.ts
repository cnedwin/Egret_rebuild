import type { SfxRecipe, MusicMood } from '@egret/2d'
/** Content lives in tables.json. Wing supplies its edited rows; rule tests read the same file. */
export interface NamedRow { id: string; zh: string; en: string }
export interface FeastGoal extends NamedRow {
  music:string; intensity:number; voiceSlot:string; goalLevel:number; stallIds:string[]; minGrade:number; signatureTier:number; decorIds:string[]
  copy:Record<string,{zh:string;en:string}>
}
export interface BoardLayout { id: string; columns: number; rows: number; x: number; y: number; cellWidth: number; cellHeight: number }
export interface OpeningStock { id: string; col: number; row: number; item: string }
export interface Economy {
  id: string; initialGold: number; initialEnergy: number; initialXp: number; energyCap: number
  recoveryMs: number; salesDenominator: number; autosaveMs: number; offlineCapMs:number
  firstOrder: string; firstCustomer: string; chain: string
  guestIntervalMs:number; walkSpeed:number; queueCapacity:number
}
export interface Tier { id: string; tier: number; displayable: boolean; fireworks: number }
export interface Item extends NamedRow { chain: string; tier: number; next: string | null; slot: string; previousIds?:string[] }
export interface Chain extends NamedRow { minLevel: number; generator: string; stall: string }
export interface Generator extends NamedRow { item: string; cost: number; slot: string; sound:string }
export interface Stall extends NamedRow {
  minLevel:number; chain:string
  /** One facade per grade and one price for each transition starting at grade one. */
  facades:string[]; renovationPrices:number[]
}
export interface Need { item: string; qty: number }
export interface Order extends NamedRow { stall: string; minLevel: number; needs: Need[]; gold: number; xp: number }
export interface Tutorial extends NamedRow { action: string; item: string }
export interface CalendarReward { gold:number; energy:number }
export type DailyEvent = 'generate'|'merge'|'deliver'|'sales'
export interface DailyTask extends NamedRow,CalendarReward {
  slot:string; group:number; event:DailyEvent; target:number; zhDetail:string; enDetail:string
}
export interface CheckInReward extends NamedRow,CalendarReward { page:number }
export interface Resident extends NamedRow {
  slot:string; minLevel:number; preferredStall:string; customer:boolean; entry:'west'|'east'
  voice:{pitch:number;rate:number;id:string;zh:string;en:string;event:'open'|'arrival'|'order'|'serve'}
}
export interface Decoration extends NamedRow {
  minLevel:number; slot:string; x:number; y:number; pictureWidth:number; pictureHeight:number
  streetWidth:number; streetHeight:number; swaySpeed:number; swayAngle:number
}
export interface StreetLayout extends NamedRow {
  width:number; height:number; stalls:{id:string;x:number;y:number;width:number;height:number}[]
  route:number[][]; lamps:number[][]; queue:number[][]
  fireworks:number[][]; reflection:number[]
}
export interface Grade extends NamedRow { grade:number; minLevel:number; multiplier:number }
interface Price { id:string; tier:number; perMinute:number }
export interface Level {
  id:string; level:number; xp:number; lamps:number; music:string; intensity:number; guestCap:number
  chains:string[]; stalls:string[]; decorations:string[]; residents:string[]
}
interface TableReader { table<Row>(id:string, fallback?:Row[]):Row[] }
export type TableDefaults = Record<string,{rows:unknown[]}>
export class MissingTable extends Error {}
function index<R extends {id:string}>(rows:R[]):Record<string,R> {
  return Object.fromEntries(rows.map(row => [row.id,row]))
}
export function loadData(reader:TableReader, defaults:TableDefaults={}) {
  const table=<R>(id:string):R[]=>{
    const fallback=defaults[id]?.rows as R[]|undefined
    let rows:R[]|undefined
    try { rows=reader.table<R>(id,fallback) } catch(error) {
      if(!fallback) throw new MissingTable(id, {cause:error})
    }
    if(rows?.length) return rows
    if(fallback) return fallback
    throw new MissingTable(id)
  }
  const goalRows=table<NamedRow|FeastGoal>('goals')
  const feast=goalRows.find((row):row is FeastGoal=>row.id==='feast' && 'goalLevel' in row)
  if(!feast) throw new Error('Missing feast goal')
  const goals:Record<string,NamedRow>&{feast:FeastGoal}=Object.assign(index(goalRows),{feast})
  const chains=index(table<Chain>('chains')), stalls=index(table<Stall>('stalls'))
  const residents=index(table<Resident>('residents')), decorations=index(table<Decoration>('decorations'))
  const openAt=(rows:Record<string,{id:string;minLevel:number}>,level:number)=>
    Object.values(rows).filter(r=>r.minLevel<=level).map(r=>r.id)
  const levels=table<Level>('levels').map(row=>({...row,chains:openAt(chains,row.level),
    stalls:openAt(stalls,row.level),residents:openAt(residents,row.level),decorations:openAt(decorations,row.level)}))
  const keeper=Object.values(residents).find(r=>!r.customer)
  if(!keeper) throw new Error('Missing market keeper')
  const tiers=table<Tier>('tiers')
  const displayTier=Math.min(...tiers.filter(t=>t.displayable).map(t=>t.tier))
  const fireworkTier=Math.min(...tiers.filter(t=>t.fireworks>0).map(t=>t.tier))
  const dishes=table<Item>('items')
  const items=index(dishes.map(dish=>({...dish,next:dish.next ??
    dishes.find(it=>it.chain===dish.chain && it.tier===dish.tier+1)?.id ?? null})))
  const dailyTasks=table<DailyTask>('dailyTasks')
  const taskGroups=[...new Set(dailyTasks.map(task=>task.group))].sort((a,b)=>a-b)
  const data={
    board:table<BoardLayout>('boardLayouts')[0], opening:table<OpeningStock>('openingStock'),
    economy:table<Economy>('economy')[0], chains,
    items, generators:index(table<Generator>('generators')),
    stalls, tiers,displayTier,fireworkTier,
    grades:table<Grade>('stallGrades'), rates:table<Price>('stallRates'),
    music:index(table<{id:string;mood:MusicMood;seed:string;tempo:number;bars:4|8;volume:number}>('music')),
    sounds:table<{id:string;recipe:SfxRecipe}>('sounds'),
    levels, orders:index(table<Order>('orders')),
    residents, keeper, tutorial:table<Tutorial>('tutorial'),
    decorations,
    dailyTasks, taskGroups,
    goals,
    checkInRewards:[...table<CheckInReward>('checkInRewards')].sort((a,b)=>a.page-b.page),
    street:table<StreetLayout>('streetLayouts')[0],
  }
  if(!data.music[feast.music] || levels.some(l=>!data.music[l.music])) throw new Error('Missing market music')
  if(!feast.voiceSlot.startsWith('voice-') || Object.values(residents).some(r=>!r.voice.id.startsWith('voice-')))
    throw new Error('Invalid voice slot')
  if (!data.board || !data.economy || !data.levels.length || !data.grades.length)
    throw new Error('Missing board, economy, level or stall grade in tables.json')
  const available=data.levels.find(row=>row.level===feast.goalLevel)
  const validIds=(ids:string[],open:string[])=>Array.isArray(ids) && ids.length>0 &&
    new Set(ids).size===ids.length && ids.every(id=>open.includes(id))
  if(!available || !validIds(feast.stallIds,available.stalls) || !validIds(feast.decorIds,available.decorations) ||
    !data.grades.some(row=>row.grade===feast.minGrade && row.minLevel<=feast.goalLevel) ||
    !data.tiers.some(row=>row.tier===feast.signatureTier && row.displayable))
    throw new Error('Invalid feast goal requirements')
  if(!Number.isSafeInteger(data.economy.offlineCapMs) || data.economy.offlineCapMs<=0)
    throw new Error('Invalid offline sales cap')
  const validReward=(r:CalendarReward)=>[r.gold,r.energy].every(n=>Number.isSafeInteger(n)&&n>=0)
  if(!data.dailyTasks.length ||
    new Set(data.dailyTasks.map(t=>t.id)).size!==data.dailyTasks.length ||
    data.dailyTasks.some(t=>(!Number.isSafeInteger(t.group) || t.group<0) || !['generate','merge','deliver','sales'].includes(t.event) ||
      !Number.isSafeInteger(t.target) || t.target<1 || !validReward(t)))
    throw new Error('Invalid daily task rotation')
  if(!data.checkInRewards.length || data.checkInRewards.some((r,i)=>r.page!==i+1 || !validReward(r)))
    throw new Error('Invalid check-in rewards')
  if(!data.street || data.street.route.length<2 || !(data.economy.walkSpeed>0) ||
    !(data.economy.guestIntervalMs>=1) || !Number.isSafeInteger(data.economy.queueCapacity) ||
    data.economy.queueCapacity<1 || data.economy.queueCapacity>data.street.queue.length)
    throw new Error('Invalid street route, guest clock or queue capacity')
  const validPoint=(point:number[])=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)
  const road=data.street.route
  if(!road.every((point,i)=>validPoint(point)&&(i===0||point[0]>road[i-1][0])) ||
    !data.street.queue.every(validPoint) || !data.street.fireworks.every(validPoint) || !validPoint(data.street.reflection))
    throw new Error('Invalid street waypoints')
  for(const stall of Object.values(data.stalls)){
    const anchor=data.street.stalls.find(row=>row.id===stall.id)
    if(!anchor || !Number.isFinite(anchor.y) || !(anchor.x>road[0][0] && anchor.x<road[road.length-1][0]))
      throw new Error('Invalid street anchor: '+stall.id)
  }
  for(const [i,row] of data.grades.entries()) {
    if(row.grade!==i+1 || !Number.isSafeInteger(row.multiplier) || row.multiplier<1 ||
      !data.levels.some(level=>level.level===row.minLevel))
      throw new Error('Invalid stall grade: '+row.id)
  }
  for(const stall of Object.values(data.stalls)) {
    if(stall.facades?.length!==data.grades.length || !stall.facades.every(slot=>typeof slot==='string' && slot.length>0) ||
      stall.renovationPrices?.length!==data.grades.length-1 || !stall.renovationPrices.every(p=>Number.isSafeInteger(p) && p>=0))
      throw new Error('Invalid stall facades or renovation prices: '+stall.id)
  }
  for(const tier of data.tiers.filter(t=>t.displayable)) {
    const matches=data.rates.filter(r=>r.tier===tier.tier)
    if(matches.length!==1 || !Number.isSafeInteger(matches[0].perMinute) || matches[0].perMinute<0)
      throw new Error('Missing or invalid sample price: '+tier.id)
  }
  for(const row of Object.values(data.items)) {
    if(!data.chains[row.chain] || (row.next && !data.items[row.next]) || !data.tiers.some(t=>t.tier===row.tier))
      throw new Error('Broken recipe reference: '+row.id)
  }
  for(const row of Object.values(data.chains)) {
    if(!data.generators[row.generator] || !data.items[data.generators[row.generator].item] || !data.stalls[row.stall])
      throw new Error('Broken chain reference: '+row.id)
  }
  for(const row of Object.values(data.orders)) {
    if(!data.stalls[row.stall] || row.needs.some(n=>!data.items[n.item] || !Number.isInteger(n.qty) || n.qty<1 ||
      data.chains[data.items[n.item].chain].minLevel>row.minLevel))
      throw new Error('Invalid order: '+row.id)
  }
  data.levels.forEach((row,i)=>{
    if(row.level!==i+1 || (i===0?row.xp!==0:row.xp<=data.levels[i-1].xp))
      throw new Error('Invalid cumulative XP threshold: '+row.id)
    for(const group of ['chains','stalls','residents','decorations'] as const) {
      if(!Array.isArray(row[group]) || row[group].some(id=>!data[group][id]))
        throw new Error('Invalid street unlock list: '+row.id+'/'+group)
    }
    for(const stall of row.stalls) {
      if(!Object.values(data.orders).some(o=>o.stall===stall && o.minLevel<=row.level && o.id!==data.economy.firstOrder &&
        o.needs.every(n=>row.chains.includes(data.items[n.item].chain))))
        throw new Error('Open stall needs a serviceable regular ticket: '+row.id+'/'+stall)
    }
  })
  if (!data.orders[data.economy.firstOrder] || !data.residents[data.economy.firstCustomer])
    throw new Error('Invalid opening customer or ticket')
  return data
}
export type MarketData = ReturnType<typeof loadData>
