import type { MarketData } from '../data.ts'
import type { Result } from './actions.ts'

export function mergeBlooms(data:MarketData, result:Result):number {
  if(!result.ok || result.kind!=='merge' || !result.item) return 0
  const tier=data.items[result.item]?.tier
  return data.tiers.find(row=>row.tier===tier)?.fireworks ?? 0
}

export function celebrationMode(flowers:number, reducedMotion:boolean) {
  if(flowers<1) return 'none'
  return reducedMotion?'glow':'relay'
}

/** Preserve every landmark even when two flowers span three landmarks. */
export function fireworkRoute(landmarks:number[][], flowers:number) {
  if(!landmarks.length || flowers<1 || !Number.isInteger(flowers)) return []
  const last=landmarks.length-1
  if(flowers===1) return [{x:landmarks[0][0],y:landmarks[0][1],beat:0,bloom:0}]
  if(!last) return Array.from({length:flowers},(_,i)=>({x:landmarks[0][0],y:landmarks[0][1],beat:i,bloom:i}))
  const positions=new Set(landmarks.map((_,index)=>index))
  const blooms=new Map<number,number>()
  for(let index=0;index<flowers;index++){
    const position=index*last/(flowers-1)
    positions.add(position)
    blooms.set(position,index)
  }
  return [...positions].sort((a,b)=>a-b).map(position=>{
    const [x,y]=landmarks[Math.floor(position)]
    const [nextX,nextY]=landmarks[Math.ceil(position)]
    const fraction=position-Math.floor(position)
    return {x:x+(nextX-x)*fraction,y:y+(nextY-y)*fraction,
      beat:position*(flowers-1)/last,bloom:blooms.get(position)}
  })
}
