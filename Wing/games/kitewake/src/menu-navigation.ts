/** Vertical movement chooses the nearest button in the next row. Horizontal movement stays in its row. */
export function nextMenuTarget(targets:readonly {x:number;y:number}[],current:number,dx:number,dy:number){
  const at=targets[current];
  let selected=current,nearestRow=Infinity,nearestX=Infinity;
  for(const [index,target] of targets.entries()){
    const x=target.x-at.x,y=target.y-at.y;
    if(dy?y*dy<=0:y!==0||x*dx<=0)continue;
    if(Math.abs(y)<nearestRow||(Math.abs(y)===nearestRow&&Math.abs(x)<nearestX)){
      selected=index;nearestRow=Math.abs(y);nearestX=Math.abs(x);
    }
  }
  return selected;
}
