import type {GameState} from '../state.ts';

/** The seal pocket has its own (0,0). It is presented after all regular cells. */
export function manifestLayout(s:GameState){
  const insured=s.lastReceipt?.insuredId??s.insured?.id ?? '';
  const cols=s.lastReceipt?.cols??s.fieldGear.cols,rows=s.lastReceipt?.rows??s.fieldGear.rows;
  const cell=Math.min(67,Math.floor(276/cols),Math.floor(202/rows));
  const items=[...s.lastManifest].sort((a,b)=>
    Number(a.id===insured)-Number(b.id===insured)||a.row-b.row||a.col-b.col
  );
  return {cols,rows,cell,items:items.map(item=>{
    const secure=item.id===insured || item.col<0 || item.row<0;
    return {item,secure,x:secure?803:471+(item.col+item.w/2)*cell,
      y:secure?171:139+(item.row+item.h/2)*cell,
      width:(secure?65:item.w*cell)-4,height:(secure?65:item.h*cell)-4};
  })};
}
