export type Action =
  | {type:'drop';from:number;to:number;expected?:string}
  | {type:'stock';from:number;stall?:string;expected?:string;expectedSample?:string|null}
  | {type:'unstock';stall?:string;expectedSample?:string|null}
  | {type:'renovate';stall:string;fromGrade:number;toGrade:number}
  | {type:'installDecor';id:string}
  | {type:'claimOffline';billId:number;multiplier:1|2}
  | {type:'claimTask';id:string;day:number}
  | {type:'signDay';day:number;page:number}
  | {type:'generate';at?:number;chain?:string}
  | {type:'deliver';ticket:number}
  | {type:'selectChain';chain:string}
  | {type:'selectOrder';stall:string}
  | {type:'discard';from:number;expected?:string}
  | {type:'guide';hidden:boolean}
export interface Result {
  ok:boolean;kind:string;reason?:string;from?:number;to?:number;item?:string;gold?:number;energy?:number;xp?:number
  stall?:string;levelsGained?:number[];unlockedChains?:string[];unlockedStalls?:string[];unlockedDecorations?:string[]
  fromGrade?:number;toGrade?:number;price?:number
  decorId?:string;billId?:number;multiplier?:1|2
  served?:{cell:number;item:string}[]
  feastOpened?:true
}
export function reject(reason:string):Result {return {ok:false,kind:'refused',reason}}
