/** Shared points on the existing 450 x 800 print. No rule state is changed by the score. */
export type Point={x:number;y:number};
export interface BoardLayout { x:number; y:number; pitch:number }
export const battleLayout={x:17,y:247,pitch:52};
export const wellX=(element:number)=>33+44*element;
export function energyWell(element:number,foe:boolean,foeY=125) {
  return foe ? {x:148+38*element,y:foeY} : {x:wellX(element),y:151};
}
export function cellPoint(i:number,{x,y,pitch}:BoardLayout=battleLayout) {
  return {x:x+(i%8+.5)*pitch,y:y+(Math.floor(i/8)+.5)*pitch};
}
export function handSlot(count:number,index:number) {
  const step=Math.min(88,420/Math.max(count,1));
  return {x:225+step*(index-(count-1)/2),width:Math.min(80,step-6)};
}
export function paidAt(count:number,index:number) {
  const {x,width}=handSlot(count,index);
  return {x:x-width/2+14,y:183};
}

type CardFace = Point & {scaleX:number;scaleY:number;alpha:number};

/** Fold the actual print around its fee corner. A reserve can keep the row at six. */
export function turnHand(tiles:CardFace[], index:number, after:number) {
  const paid=tiles[index], count=tiles.length;
  const {x,width}=handSlot(count,index);
  const rest=tiles.filter(tile=>tile!==paid).map((tile,i)=>({
    tile,from:tile.x,to:handSlot(after,i)
  }));
  return (t:number)=>{
    const press=Math.sin(Math.PI*unit(t/.18));
    const fold=unit((t-.14)/.32);
    paid.scaleY=1-.1*press-.94*fold;
    paid.scaleX=1+.035*press-.84*fold*fold;
    paid.x=x+(14-width/2)*(1-paid.scaleX);
    paid.y=15*(1-paid.scaleY);
    paid.alpha=unit((.46-t)/.14);
    const slide=1-(1-unit((t-.46)/.54))**3;
    for(const {tile,from,to} of rest) {
      tile.x=from+(to.x-from)*slide;
      tile.scaleX=1+(to.width/width-1)*slide;
    }
  };
}

export const unit=(v:number)=>Math.max(0,Math.min(1,v));
export const kindle=(j:number)=>Math.min(.044,j*.022);
// First contact, collapse, then a common arrival beat just before .151 + .133.
export function flight(age:number,j:number) {
  const start=.062+kindle(j);
  const t=unit((age-start)/(.245+Math.min(j,3)*.012-start));
  return t*t*(2-t);
}

/** Begin at the inserted bead. Walk same-colour edges once, leaving scoring order intact. */
export function burstPlan(cells:readonly number[],board:readonly number[],seeds:readonly number[]=[],
  gains?:ReadonlyMap<number,number>) {
  const all=[...new Set(cells)].sort((a,b)=>a-b);
  const remaining=new Set(all),hits:number[]=[],matches:number[][]=[],lines:[number,number][]=[];
  function visit(a:number){
    if(remaining.delete(a))hits.push(a);
  }
  for(const first of [...seeds,...all]){
    if(!remaining.has(first))continue;
    const start=hits.length;
    visit(first);
    for(let j=start;j<hits.length;j++){
      const a=hits[j];
      for(const b of [a-8,a-1,a+1,a+8]){
        if(Math.abs(b%8-a%8)>1 || !remaining.has(b) || board[a]!==board[b])continue;
        lines.push([a,b]);
        visit(b);
      }
    }
    matches.push(hits.slice(start));
  }
  // Preserve one arrival per credited colour even for an edited full-board clear.
  const counts=new Map<number,number>(),flying:number[]=[],extra:number[]=[];
  for(const a of hits){
    const elem=board[a],n=counts.get(elem)??0;
    if(gains && n>=(gains.get(elem)??0))continue;
    (n?extra:flying).push(a);
    counts.set(elem,n+1);
  }
  flying.push(...extra.slice(0,Math.max(0,10-flying.length)));
  const chosen=new Set(flying);
  return {hits,matches,lines,flying:hits.filter(a=>chosen.has(a))};
}
