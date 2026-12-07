export type BillAdState='ready'|'watching'|'unavailable'
type VideoCallbacks={onReward:()=>void;onSkip:()=>void}

/** A provider may call back twice or after the player has already taken the ordinary amount. */
export function createBillVideo(){
  let ticket=0, attempt=0, status:BillAdState='ready'
  function reset(){
    attempt++
    ticket=0
    status='ready'
  }
  function watch(id:number,show:(callbacks:VideoCallbacks)=>void,reward:()=>void){
    if(ticket===id && status==='watching')return
    const request=++attempt
    ticket=id
    status='watching'
    const current=()=>attempt===request && status==='watching'
    const onSkip=()=>{if(current())status='unavailable'}
    try{
      show({onSkip,onReward:()=>{
        if(!current())return
        reset()
        reward()
      }})
    }catch{onSkip()}
  }
  return {watch,reset,state:(id:number):BillAdState=>ticket===id?status:'ready'}
}

/** Standalone exports without an ad provider have no completed video to settle. */
export interface RewardedHost {
  __WING_INLINE_BOOT__?:unknown
  __WING_REWARDED_AD__?:unknown
  __WING_WEAPP_REWARDED_AD__?:unknown
}
export function hasRewardedPlacement(host:RewardedHost):boolean{
  return !host.__WING_INLINE_BOOT__ || typeof host.__WING_REWARDED_AD__==='function' || typeof host.__WING_WEAPP_REWARDED_AD__==='function'
}
