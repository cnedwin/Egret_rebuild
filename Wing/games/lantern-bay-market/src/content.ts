import { loadData, MissingTable, type TableDefaults } from './data.ts'
import type { WingContext } from '@egret/wing/runtime'

async function packaged<T>(file:string):Promise<T> {
  const response=await fetch(new URL('../'+file,import.meta.url))
  if(!response.ok) throw new Error('Missing market content: '+file)
  return response.json()
}

export async function loadMarket(wing:Pick<WingContext,'table'>, defaults=()=>packaged<TableDefaults>('tables.json')) {
  try { return loadData(wing) } catch(error) {
    if(!(error instanceof MissingTable)) throw error
    return loadData(wing,await defaults())
  }
}

const feelKeys=['mergePop','mergeTime','coinFlight','fireworkInterval'] as const
type FeelKey=typeof feelKeys[number]
type TuneHost=Pick<WingContext,'tune'>
type ParametersFile={parameters:{key:string;value:number}[]}

function readValue(wing:TuneHost,key:FeelKey,fallback:number) {
  try {
    const live=wing.tune(key,fallback)
    return typeof live==='number' && Number.isFinite(live)?live:fallback
  } catch { return fallback }
}

export async function loadFeel(wing:TuneHost, defaults=()=>packaged<ParametersFile>('tuning.json')) {
  const initial=Object.fromEntries(feelKeys.map(key=>[key,readValue(wing,key,NaN)]))
  if(feelKeys.some(key=>!Number.isFinite(initial[key]))) {
    const rows=(await defaults()).parameters
    for(const key of feelKeys) {
      const row=rows.find(r=>r.key===key)
      if(!row || !Number.isFinite(row.value)) throw new Error('Missing market tuning: '+key)
      initial[key]=row.value
    }
  }
  return (key:FeelKey)=>readValue(wing,key,initial[key])
}

let currentFeel:Awaited<ReturnType<typeof loadFeel>>
export async function configureFeel(wing:TuneHost) { currentFeel=await loadFeel(wing) }
export function feel(key:FeelKey) { return currentFeel(key) }
