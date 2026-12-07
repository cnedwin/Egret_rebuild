import type { MarketData, Need } from './data.ts'
import { reconcileStreet } from './rules/progression.ts'
import { seatedGuest, restoreQueuePlace } from './rules/guests.ts'
import { advanceDay,emptyProgress,localDay,tasksForDay } from './rules/calendar.ts'
import { counterRows,bookOffline,restoreLedger,type OfflineBill,type OfflineRate } from './rules/offline.ts'
import { sealFeast,validFeast,type FeastSnapshot } from './rules/feast.ts'
import { migrateDishReferences,type MarketSave } from './saved-dishes.ts'

export type { OfflineBill,OfflineRate } from './rules/offline.ts'
export type { FeastSnapshot } from './rules/feast.ts'

export interface Ticket { id:string; ticket:number; customer:string }
export interface Receipt { orderId:string; ticket:number; customer:string; gold:number; xp:number; needs:Need[] }
export interface Guest {
  id:string;visit:number;stall:string;x:number;y:number;entry:'west'|'east';direction:1|-1
  phase:'approaching'|'waiting'|'leaving';queueIndex:number;path:number[][];startedAt:number;endsAt:number
}
export interface GameState {
  /** Preserve the incoming ledger if a publisher removed a dish without a unique successor. */
  originalContentSave?:object
  version:6; seed:number; board:(string|null)[]; stalls:Record<string,{item:string|null;grade:number}>
  energy:number; gold:number; xp:number; marketLevel:number
  levelStartStreetMs:number; levelStarted:boolean
  clockMs:number; energyRemainderMs:number; salesRemainder:number
  pendingBills:OfflineBill[]; nextBillId:number; offlineGoldClaimed:number
  day:number; taskProgress:Record<string,number>; claimedTasks:string[]; taskRewardGold:number
  signedDays:number; lastSignedDay:number|null
  prepEnergySpent:number; highestMergedTier:number; onlineSalesGold:number; deliveredOrders:number
  renovationGoldSpent:number
  order:Ticket; receipt:Receipt|null; openingReceiptValue:number
  feast:FeastSnapshot|null
  ordersByStall:Record<string,Ticket>; nextTicket:number; orderRng:number; activeChain:string
  guests:Guest[];nextVisit:number;streetMs:number;streetFractionMs:number;trafficRng:number
  lastOrderByStall:Record<string,string>;installedDecorIds:string[];heardResidentIds:string[]
  tutorialDone:string[]; tutorialStep:number; tutorialHidden:boolean; outcome:'playing'|'won'|'lost'
}

export function createState(data:MarketData,now=0,seed=1):GameState {
  const {board:layout,economy}=data
  const board:(string|null)[]=Array(layout.columns*layout.rows).fill(null)
  for(const {col,row,item} of data.opening) {
    if(!Number.isInteger(col)||col<1||col>layout.columns || !Number.isInteger(row)||row<1||row>layout.rows || !data.items[item])
      throw new Error('Invalid opening stock')
    const index=(row-1)*layout.columns+col-1
    if(board[index]) throw new Error('Overlapping opening stock')
    board[index]=item
  }
  const marketLevel=data.levels[0].level
  const stalls=Object.fromEntries(Object.values(data.stalls).filter(s=>s.minLevel<=marketLevel)
    .map(s=>[s.id,{item:null,grade:data.grades[0].grade}]))
  const order={id:economy.firstOrder,ticket:1,customer:economy.firstCustomer}
  const clockMs=Math.max(0,Math.floor(now)),day=localDay(clockMs)
  const s:GameState={
    version:6,seed,board,stalls,energy:economy.initialEnergy,gold:economy.initialGold,xp:economy.initialXp,marketLevel,
    levelStartStreetMs:0,levelStarted:false,clockMs,energyRemainderMs:0,salesRemainder:0,
    day,taskProgress:emptyProgress(data,day),claimedTasks:[],taskRewardGold:0,signedDays:0,lastSignedDay:null,
    pendingBills:[],nextBillId:1,offlineGoldClaimed:0,
    prepEnergySpent:0,highestMergedTier:0,onlineSalesGold:0,deliveredOrders:0,renovationGoldSpent:0,
    order,ordersByStall:{[data.orders[order.id].stall]:order},nextTicket:2,orderRng:seed>>>0,activeChain:economy.chain,
    guests:[],nextVisit:1,streetMs:0,streetFractionMs:0,trafficRng:(seed^0x62feaf2d)>>>0,
    lastOrderByStall:{},installedDecorIds:[],heardResidentIds:Object.values(data.residents).filter(r=>r.voice.event==='open').map(r=>r.id),
    receipt:null,openingReceiptValue:0,feast:null,
    tutorialDone:[],tutorialStep:0,tutorialHidden:false,outcome:'playing',
  }
  s.guests.push(seatedGuest(s,data,order.customer,data.orders[order.id].stall))
  return s
}

/** Wing serializes this payload on save. Preserve actual counter prices through later table edits. */
export function snapshotForSave(s:GameState,data:MarketData) {
  const dishCatalog=Object.fromEntries(Object.values(data.items).map(({id,chain,tier,slot})=>[id,{chain,tier,slot}]))
  return {...s,dishCatalog,departureRows:counterRows(s,data)}
}

/** Book only the time since the last processed instant, without advancing street traffic. */
export function restoreState(raw:unknown,data:MarketData,now=0):GameState {
  const incoming=raw as MarketSave
  const initial=createState(data,now)
  if(!incoming || ![1,2,3,4,5,6].includes(incoming.version??0) || !Array.isArray(incoming.board) || incoming.board.length!==initial.board.length
    || !incoming.board.every(item=>item===null||typeof item==='string')
    || !incoming.order || !Object.hasOwn(data.orders,incoming.order.id) || !Number.isSafeInteger(incoming.order.ticket)
    || !Array.isArray(incoming.tutorialDone) || !incoming.stalls || !Object.keys(initial.stalls).every(id=>incoming.stalls[id]))
    return initial
  const saved:MarketSave=JSON.parse(JSON.stringify(incoming))
  if(!migrateDishReferences(saved,data) && !saved.originalContentSave)
    saved.originalContentSave=JSON.parse(JSON.stringify(incoming))
  for(const key of ['energy','gold','xp','marketLevel','clockMs','energyRemainderMs','salesRemainder','prepEnergySpent','highestMergedTier','onlineSalesGold','deliveredOrders','openingReceiptValue','tutorialStep'] as const)
    if(!Number.isSafeInteger(saved[key]) || saved[key]<0) return initial
  const {departureRows,dishCatalog,...fields}=saved
  const restored:GameState={...fields,version:6}
  restored.version=6
  restored.renovationGoldSpent=saved.version>=3 && Number.isSafeInteger(saved.renovationGoldSpent) &&
    saved.renovationGoldSpent>=0 ? saved.renovationGoldSpent : 0
  restored.activeChain=saved.activeChain??data.economy.chain
  restored.orderRng=(saved.orderRng??saved.seed)>>>0
  // The first milestone kept only the western counter's head. Keep that serial on migration.
  const focusStall=data.orders[restored.order.id].stall
  const oldHeads=saved.version!==1 && restored.ordersByStall ? restored.ordersByStall : {}
  restored.ordersByStall={}
  const used=new Set<number>()
  const level=[...data.levels].reverse().find(row=>row.xp<=restored.xp)??data.levels[0]
  const hasGuestSave=saved.version>=4
  const heads=hasGuestSave?oldHeads:{...oldHeads,[focusStall]:restored.order}
  for(const [stall,head] of Object.entries(heads)) {
    if(!level.stalls.includes(stall) || !head || data.orders[head.id]?.stall!==stall || !data.residents[head.customer]?.customer ||
      !Number.isSafeInteger(head.ticket) || head.ticket<1 || used.has(head.ticket)) continue
    restored.ordersByStall[stall]=head
    used.add(head.ticket)
  }
  const serialFloor=Math.max(restored.receipt?.ticket??0,restored.order.ticket,...used)+1
  restored.nextTicket=Math.max(serialFloor,Number.isSafeInteger(saved.nextTicket)?saved.nextTicket:serialFloor)
  for(const [id,counter] of Object.entries(restored.stalls)) {
    const definition=data.stalls[id]
    if(!definition || !counter || !level.stalls.includes(id)) { delete restored.stalls[id]; continue }
    const sample=counter.item && data.items[counter.item]
    if(!sample || sample.chain!==definition.chain || !data.tiers.find(t=>t.tier===sample.tier)?.displayable)
      counter.item=null
    if(!data.grades.some(g=>g.grade===counter.grade)) counter.grade=data.grades[0].grade
  }
  const receipt=restored.receipt
  if(receipt && (!data.orders[receipt.orderId] || !data.residents[receipt.customer]
    || !Array.isArray(receipt.needs) || !receipt.needs.length || receipt.needs.some(n=>!data.items[n.item] || n.qty<1))) {
    restored.receipt=null
    restored.openingReceiptValue=0
  }
  reconcileStreet(restored,data)
  restored.order=Object.values(restored.ordersByStall).find(h=>h.ticket===restored.order.ticket)??Object.values(restored.ordersByStall)[0]??restored.order
  const current=hasGuestSave
  restored.installedDecorIds=current&&Array.isArray(saved.installedDecorIds)?
    [...new Set(saved.installedDecorIds.filter(id=>level.decorations.includes(id)))]:[]
  restored.heardResidentIds=current&&Array.isArray(saved.heardResidentIds)?
    [...new Set(saved.heardResidentIds.filter(id=>data.residents[id]))]:[...initial.heardResidentIds]
  restored.lastOrderByStall=current&&saved.lastOrderByStall ? {...saved.lastOrderByStall} : {}
  restored.streetMs=current&&Number.isSafeInteger(saved.streetMs)&&saved.streetMs>=0?saved.streetMs:0
  restored.levelStarted=saved.levelStarted??(restored.deliveredOrders>0 || restored.tutorialStep>0)
  restored.levelStartStreetMs=Number.isSafeInteger(saved.levelStartStreetMs) ?
    Math.min(restored.streetMs,Math.max(0,saved.levelStartStreetMs)) : restored.streetMs
  restored.streetFractionMs=current&&saved.streetFractionMs>=0&&saved.streetFractionMs<1?saved.streetFractionMs:0
  restored.trafficRng=current?(saved.trafficRng>>>0):((saved.seed^0x62feaf2d)>>>0)
  restored.nextVisit=current&&Number.isSafeInteger(saved.nextVisit)&&saved.nextVisit>0?saved.nextVisit:1
  const guests=current&&Array.isArray(restored.guests)?restored.guests:[]
  restored.guests=[]
  for(const guest of guests){
    if(!guest || !data.residents[guest.id]?.customer || !restored.stalls[guest.stall] || restored.guests.some(g=>g.id===guest.id) ||
      !Number.isFinite(guest.x) || !Number.isFinite(guest.y) || !['approaching','waiting','leaving'].includes(guest.phase) ||
      guest.phase!=='waiting' && (!(guest.endsAt>restored.streetMs) || !Array.isArray(guest.path) || guest.path.length<1 ||
      !guest.path.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))) continue
    if(guest.phase!=='leaving' && (!Number.isInteger(guest.queueIndex) || !data.street.queue[guest.queueIndex]))continue
    restored.guests.push(restoreQueuePlace(guest,data,restored.streetMs))
    restored.nextVisit=Math.max(restored.nextVisit,guest.visit+1)
  }
  for(const [stall,ticket] of Object.entries(restored.ordersByStall)) {
    const held=restored.guests.some(g=>g.id===ticket.customer && g.stall===stall && g.phase==='waiting' && g.queueIndex===0)
    if(held)continue
    if(current) delete restored.ordersByStall[stall]
    else restored.guests.push(seatedGuest(restored,data,ticket.customer,stall))
  }
  if(!current){
    for(const r of Object.values(data.residents)){
      if(!restored.heardResidentIds.includes(r.id) && ((r.voice.event==='serve'&&restored.receipt?.customer===r.id) ||
        (['order','arrival'].includes(r.voice.event)&&restored.guests.some(g=>g.id===r.id)))) restored.heardResidentIds.push(r.id)
    }
  }
  if(saved.version>=5) restoreLedger(restored,restored.pendingBills,restored.nextBillId,restored.offlineGoldClaimed)
  else restoreLedger(restored,[],1,0)
  const resumedAt=Number.isSafeInteger(Math.floor(now)) ? Math.max(restored.clockMs,Math.floor(now)) : restored.clockMs
  const hasCalendar=saved.version>=6 && Number.isSafeInteger(saved.day)
  restored.day=hasCalendar?saved.day:localDay(resumedAt)
  restored.taskProgress=emptyProgress(data,restored.day)
  restored.claimedTasks=[]
  for(const task of tasksForDay(data,restored.day)) {
    const n=hasCalendar?saved.taskProgress?.[task.id]:0
    if(Number.isSafeInteger(n) && n>0) restored.taskProgress[task.id]=Math.min(n,task.target)
  }
  if(hasCalendar && Array.isArray(saved.claimedTasks)) {
    restored.claimedTasks=[...new Set(saved.claimedTasks.filter(id=>Object.hasOwn(restored.taskProgress,id)))]
    for(const task of tasksForDay(data,restored.day))
      if(restored.claimedTasks.includes(task.id)) restored.taskProgress[task.id]=task.target
  }
  restored.taskRewardGold=hasCalendar && Number.isSafeInteger(saved.taskRewardGold)?Math.max(0,saved.taskRewardGold):0
  restored.signedDays=hasCalendar && Number.isSafeInteger(saved.signedDays)?
    Math.max(0,Math.min(data.checkInRewards.length,saved.signedDays)):0
  restored.lastSignedDay=restored.signedDays>0?
    (Number.isSafeInteger(saved.lastSignedDay)?Math.min(saved.lastSignedDay!,restored.day):restored.day):null
  advanceDay(restored,data,localDay(resumedAt))
  const elapsedMs=resumedAt-restored.clockMs
  recoverEnergy(restored,data,elapsedMs)
  bookOffline(restored,data,elapsedMs,departureRows)
  restored.clockMs=resumedAt
  restored.feast=validFeast(restored.feast,data)?restored.feast:null
  restored.outcome=restored.feast?'won':'playing'
  sealFeast(restored,data)
  return restored
}

/** Store real elapsed milliseconds below the cap, discarding residual charge upon reaching it. */
export function recoverEnergy(s:GameState,data:MarketData,elapsed:number) {
  const {energyCap,recoveryMs}=data.economy
  if(s.energy>=energyCap) {s.energyRemainderMs=0;return}
  const total=s.energyRemainderMs+elapsed
  s.energy=Math.min(energyCap,s.energy+Math.floor(total/recoveryMs))
  s.energyRemainderMs=s.energy>=energyCap?0:total%recoveryMs
}

export function report(s:GameState):Record<string,unknown> {
  return {
    gold:s.gold,energy:s.energy,xp:s.xp,marketLevel:s.marketLevel,prepEnergySpent:s.prepEnergySpent,
    highestMergedTier:s.highestMergedTier,stockedStalls:Object.values(s.stalls).filter(v=>v.item).length,
    onlineSalesGold:s.onlineSalesGold,offlineGoldClaimed:s.offlineGoldClaimed,deliveredOrders:s.deliveredOrders,openingReceiptValue:s.openingReceiptValue,
    tutorialStep:s.tutorialStep,outcome:s.outcome,activeChain:s.activeChain,openStalls:Object.keys(s.stalls).length,
    activeTickets:Object.keys(s.ordersByStall).length,renovationGoldSpent:s.renovationGoldSpent,
    waitingGuests:s.guests.filter(g=>g.phase==='waiting').length,installedDecorCount:s.installedDecorIds.length,
    day:s.day,taskRewardGold:s.taskRewardGold,signedDays:s.signedDays,
  }
}
