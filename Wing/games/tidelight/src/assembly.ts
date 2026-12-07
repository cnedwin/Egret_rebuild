export interface PaneArt { id:string; slot?:string }
export function paneSlot(pane:PaneArt):string { return pane.slot || pane.id; }

export interface Plate extends PaneArt {chapter:string;level:string;col:number;row:number}
export interface ChapterGrid {id:string;art:string;cols:number;rows:number}
export function chapterPlates(ch:ChapterGrid, levels:ReadonlyArray<{id:string;chapter:string;order:number;panel:string;panelSlot?:string}>, overrides:Plate[]) {
  const byId=new Map(overrides.filter(p=>p.chapter===ch.id).map(p=>[p.id,p]));
  return levels.filter(level=>level.chapter===ch.id).map(level=>{
    const found=byId.get(level.panel);
    if(found && found.level===level.id) return found;
    const index=level.order-1;
    return {id:level.panel,level:level.id,chapter:ch.id,col:index%ch.cols,row:Math.floor(index/ch.cols),
      slot:level.panelSlot || level.panel};
  });
}

export function fitPainting(chapter:{rows:number;cols:number},width:number,height:number) {
  const cell=Math.min(width/chapter.cols,height/chapter.rows);
  return {width:chapter.cols*cell,height:chapter.rows*cell,cell};
}

/** Four touch-sized leaves fit across the portrait stage; selection turns the page. */
export function gallerySpread(total:number,selection:number) {
  const capacity=4,first=Math.floor(selection/capacity)*capacity;
  const count=Math.min(total-first,capacity),width=398,leaf=width/count;
  return {first,count,leaf,width,left:(450-width)/2};
}

export function chapterNumeral(order:number):string {
  if(order<1 || order>3999 || !Number.isInteger(order)) return String(order);
  const symbols:[number,string][]=[[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
    [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
  let label='';
  for(const [value,symbol] of symbols) {
    while(order>=value) {label+=symbol;order-=value;}
  }
  return label;
}

/** A diagonal sweep seats the panes in the frame, starting at the upper left. */
export function paneExposure(row:number,col:number,seconds:number,reducedMotion:boolean) {
  const start=row*.095+col*.074;
  const fraction=Math.max(0,Math.min(1,(seconds-start)/.68));
  const gap=(1-fraction)**2;
  return {
    scale:reducedMotion ? 1 : 1-.065*gap,
    opacity:1-.32*gap,
    seam:gap,
  };
}
