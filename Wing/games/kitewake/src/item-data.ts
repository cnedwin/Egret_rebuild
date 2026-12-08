/** Wind-box tuning. The editor exposes these rows in the items and raceRules tables. */
export interface ItemRow {
  id:string; zh:string; en:string; art:string; action:string; effect:string; weights:number[];
  speed:number; range:number; duration:number; radius:number; delay:number;
  topFactor:number; extraAccel:number; splashS:number;
}
export function drawItem(rows:ItemRow[],position:number,unit:number,ranks:{frontItemRank:number;middleItemRank:number}) {
  const group=position<=ranks.frontItemRank?0:position<=ranks.middleItemRank?1:2;
  let ticket=Math.min(1-Number.EPSILON,Math.max(0,unit))*rows.reduce((sum,r)=>sum+Math.max(0,r.weights[group]),0);
  return (rows.find(r=>(ticket-=Math.max(0,r.weights[group]))<0)??rows[0]).id;
}
