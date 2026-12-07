import type { MarketData, Resident } from '../data.ts'
import type { GameState,Guest } from '../state.ts'
import { issueTicket } from './progression.ts'

function counterFoot(data:MarketData,stall:string) {
  return data.street.stalls.find(row=>row.id===stall)!
}
function place(data:MarketData,stall:string,index:number):number[] {
  const anchor=counterFoot(data,stall), offset=data.street.queue[index]
  return [anchor.x+offset[0],anchor.y+offset[1]]
}
function roadAt(data:MarketData,x:number):number[] {
  const road=data.street.route
  const end=road.findIndex(point=>point[0]>=x)
  if(end<1) return [...road[end<0?road.length-1:0]]
  const [x1,y1]=road[end-1],[x2,y2]=road[end]
  return [x,y1+(y2-y1)*(x-x1)/(x2-x1)]
}
function entrance(data:MarketData,stall:string,index:number,entry:Guest['entry']) {
  const x=counterFoot(data,stall).x
  const route=entry==='west'?data.street.route.filter(p=>p[0]<x):data.street.route.filter(p=>p[0]>x).reverse()
  return [...route,roadAt(data,x),place(data,stall,index)]
}
function exit(data:MarketData,g:Guest) {
  const x=counterFoot(data,g.stall).x
  const road=g.entry==='west'?data.street.route.filter(p=>p[0]>x):data.street.route.filter(p=>p[0]<x).reverse()
  return [[g.x,g.y],roadAt(data,x),...road]
}
function length(a:number[],b:number[]) {return Math.hypot(a[0]-b[0],a[1]-b[1])}
function beginWalk(g:Guest,points:number[][],at:number,speed:number) {
  g.path=points.filter((p,i)=>i===0 || length(points[i-1],p)>0).map(p=>[...p])
  g.startedAt=at
  const distance=g.path.reduce((n,p,i)=>n+(i?length(g.path[i-1],p):0),0)
  g.endsAt=at+Math.max(1,Math.ceil(1000*distance/speed))
}
/** Position from the departure instant, so identical elapsed time yields identical results across frame rates. */
function segmentAt(g:Guest,now:number,speed:number) {
  let distance=(now-g.startedAt)*speed/1000
  for(let i=1;i<g.path.length;i++) {
    const a=g.path[i-1],b=g.path[i],segment=length(a,b)
    if(distance<segment) return {index:i,x:a[0]+(b[0]-a[0])*distance/segment,y:a[1]+(b[1]-a[1])*distance/segment,
      direction:b[0]<a[0]?-1:1}
    distance-=segment
  }
  const last=g.path[g.path.length-1]
  return {index:g.path.length,x:last[0],y:last[1],direction:g.direction}
}
function firstLine(s:GameState,r:Resident,event:Resident['voice']['event']) {
  if(r.voice.event===event && !s.heardResidentIds.includes(r.id)) s.heardResidentIds.push(r.id)
}
export function seatedGuest(s:GameState,data:MarketData,id:string,stall:string):Guest {
  const [x,y]=place(data,stall,0)
  const entry=data.residents[id].entry
  return {id,visit:s.nextVisit++,stall,x,y,entry,direction:entry==='west'?1:-1,phase:'waiting',queueIndex:0,
    path:[],startedAt:s.streetMs,endsAt:s.streetMs}
}

/** A saved ticket keeps its owner and queue position when the pavement layout changes. */
export function restoreQueuePlace(g:Guest,data:MarketData,now:number):Guest {
  if(g.phase==='leaving')return g
  const target=place(data,g.stall,g.queueIndex)
  if(g.phase==='waiting')return {...g,x:target[0],y:target[1]}
  const end=g.path[g.path.length-1]
  if(end[0]===target[0] && end[1]===target[1])return g
  const guest={...g}
  const cursor=segmentAt(g,now,data.economy.walkSpeed).index
  beginWalk(guest,[[g.x,g.y],...g.path.slice(cursor,-1),target],now,data.economy.walkSpeed)
  return guest
}

function chooseDestination(s:GameState,data:MarketData,r:Resident) {
  const options=data.street.stalls.filter(st=>s.stalls[st.id]).map(st=>({
    id:st.id,size:s.guests.filter(g=>g.stall===st.id && g.phase!=='leaving').length,
  })).filter(o=>o.size<data.economy.queueCapacity)
  const shortest=Math.min(...options.map(o=>o.size))
  return options.find(o=>o.size===shortest&&o.id===r.preferredStall)??options.find(o=>o.size===shortest)
}

function trySpawn(s:GameState,data:MarketData) {
  const level=data.levels.find(row=>row.level===s.marketLevel)!
  if(s.guests.length>=level.guestCap) return
  const pool=level.residents.map(id=>data.residents[id]).filter(r=>r.customer && !s.guests.some(g=>g.id===r.id))
  if(!pool.length) return
  const roll=(Math.imul(s.trafficRng,1664525)+1013904223)>>>0
  const resident=pool[Math.floor(roll/4294967296*pool.length)]
  const destination=chooseDestination(s,data,resident)
  if(!destination) return
  s.trafficRng=roll
  const points=entrance(data,destination.id,destination.size,resident.entry)
  const [x,y]=points[0]
  const g:Guest={id:resident.id,visit:s.nextVisit++,stall:destination.id,x,y,entry:resident.entry,
    direction:resident.entry==='west'?1:-1,phase:'approaching',queueIndex:destination.size,path:[],startedAt:0,endsAt:0}
  beginWalk(g,points,s.streetMs,data.economy.walkSpeed)
  s.guests.push(g)
}

function arrive(s:GameState,data:MarketData,g:Guest) {
  g.phase='waiting'
  g.path=[]
  firstLine(s,data.residents[g.id],'arrival')
  if(g.queueIndex===0 && !s.ordersByStall[g.stall]){
    issueTicket(s,data,g.stall,g.id)
    firstLine(s,data.residents[g.id],'order')
  }
}

export function depart(s:GameState,data:MarketData,stall:string,id:string) {
  const g=s.guests.find(person=>person.id===id && person.stall===stall && person.queueIndex===0 && person.phase==='waiting')!
  firstLine(s,data.residents[id],'serve')
  g.phase='leaving';g.queueIndex=-1
  beginWalk(g,exit(data,g),s.streetMs,data.economy.walkSpeed)
  for(const follower of s.guests.filter(p=>p.stall===stall && p.queueIndex>0)) {
    follower.queueIndex--
    const target=place(data,stall,follower.queueIndex)
    let path=[[follower.x,follower.y],target]
    if(follower.phase==='approaching'){
      // A resident still on the road follows its remaining bends before turning towards the new chair.
      const cursor=segmentAt(follower,s.streetMs,data.economy.walkSpeed).index
      path=[[follower.x,follower.y],...follower.path.slice(cursor,-1),target]
    }
    follower.phase='approaching'
    beginWalk(follower,path,s.streetMs,data.economy.walkSpeed)
  }
}

/** Step directly to arrivals and 3-second admission checks, then interpolate along the active polylines. */
export function advanceGuests(s:GameState,data:MarketData,elapsedMs:number) {
  if(!Number.isFinite(elapsedMs) || elapsedMs<=0) return
  const elapsed=elapsedMs+s.streetFractionMs
  const whole=Math.floor(elapsed)
  s.streetFractionMs=elapsed-whole
  const target=s.streetMs+whole
  const interval=data.economy.guestIntervalMs
  const level=data.levels.find(row=>row.level===s.marketLevel)!
  while(s.streetMs<target) {
    const moving=s.guests.filter(g=>g.phase!=='waiting')
    const capacity=Math.min(level.guestCap,level.residents.filter(id=>data.residents[id].customer).length)
    const canEnter=s.guests.length<capacity && s.guests.filter(g=>g.phase!=='leaving').length<Object.keys(s.stalls).length*data.economy.queueCapacity
    const nextSpawn=canEnter ? (Math.floor(s.streetMs/interval)+1)*interval : Infinity
    s.streetMs=Math.min(target,nextSpawn,...moving.map(g=>g.endsAt))
    for(const g of moving) {
      if(s.streetMs>=g.endsAt){
        const end=g.path[g.path.length-1]
        if(g.path.length>1) g.direction=end[0]<g.path[g.path.length-2][0]?-1:1
        g.x=end[0];g.y=end[1]
        if(g.phase==='approaching') arrive(s,data,g)
        else s.guests.splice(s.guests.indexOf(g),1)
      } else {
        const p=segmentAt(g,s.streetMs,data.economy.walkSpeed)
        g.x=p.x;g.y=p.y;g.direction=p.direction<0?-1:1
      }
    }
    if(s.streetMs%interval===0) trySpawn(s,data)
  }
}
