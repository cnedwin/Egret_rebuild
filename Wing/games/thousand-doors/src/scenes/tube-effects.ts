import type { Graphics, Sprite } from '@egret/2d';
import { content, type Point } from '../data.ts';

export interface WeaponMark {
  tube:string; stage:'impact'|'echo'; origin:Point; points:Point[];
  face?:Point; angle?:number; armor?:number; bounces?:number; continues?:boolean;
}

// Paper-print inks are paired with an ivory edge. Geometry carries the same
// information in reduced motion and on screens with little colour contrast.
export const trailInk:Record<string,number>={
  twin:0xfa8243,whistle:0x63ccbb,bloom:0xf292a2,snap:0xff685b,bead:0xecc367,
  spool:0x87c9db,rattle:0xd5a47b,seal:0xe97168,tassel:0xde9acc,wick:0xa5d48e,
  canopy:0xffa94e,needle:0xffedac,tally:0xffc54e,bell:0xff9173,curtain:0xffb960,braid:0xffc58c
};
const paper=0xffe6b1;

function diamond(g:Graphics,x:number,y:number,r:number){
  g.moveTo(x,y-r).lineTo(x+r,y).lineTo(x,y+r).lineTo(x-r,y).lineTo(x,y-r);
}

export function beadsForFlight(tube:string,bounces:number) {
  const row=content.tubes[tube];
  return row?.bouncesPerBead?Math.min(row.maxBeads??0,Math.floor(bounces/row.bouncesPerBead)):0;
}

/** World-space stamps are drawn once at actual contacts. Only their opacity
 * changes. A chain visits its ordered hits, tassels each start at the root,
 * and the second drum beat remains at the cell where the first shell landed. */
export function showWeaponMark(mark:Sprite,m:WeaponMark) {
  const g=mark.graphics;g.clear();
  const style=content.tubes[m.tube].inkPattern??m.tube;
  if(['twin','whistle','bloom'].includes(style)) return;
  const {x,y}=m.origin,ink=trailInk[style]??paper;
  {
    g.lineStyle(2,ink,1);
    switch(style){
      case 'canopy': {
        for(let i=0;i<4;i++){
          const a=i*Math.PI/2,dx=Math.cos(a),dy=Math.sin(a);
          g.moveTo(x,y).curveTo(x+dx*21-dy*10,y+dy*21+dx*10,x+dx*26,y+dy*26)
            .curveTo(x+dx*10+dy*7,y+dy*10-dx*7,x,y);
        }
        break;
      }
      case 'needle': {
        const a=m.angle??0,dx=Math.cos(a)*23,dy=Math.sin(a)*23;
        g.moveTo(x-dx,y-dy).lineTo(x+dx,y+dy);
        diamond(g,x+dx*.6,y+dy*.6,4);
        break;
      }
      case 'tally': {
        const n=beadsForFlight(m.tube,m.bounces??0);
        g.drawRoundRect(x-20,y-15,40,18,4).moveTo(x-18,y-6).lineTo(x+18,y-6);
        for(let i=0;i<=n;i++) diamond(g,x+(i-n/2)*4.5,y-6,3.3);
        break;
      }
      case 'bell': {
        const r=content.tubes[m.tube].echoRadius!;
        g.lineStyle(m.stage==='echo'?3:1.4,ink,.9).drawCircle(x,y,r)
          .lineStyle(1,paper,.8).drawCircle(x,y,r-5);
        if(m.stage==='impact') diamond(g,x,y,18);
        break;
      }
      case 'curtain': {
        const xs=[...new Set(m.points.map(p=>p.x))];
        for(const cx of xs){
          const tips=m.points.filter(p=>p.x===cx);
          const top=Math.min(y-25,...tips.map(p=>p.y-19));
          const bottom=Math.max(...tips.map(p=>p.y));
          g.lineStyle(5,ink,.65).moveTo(cx,top).lineTo(cx,bottom)
            .lineStyle(1.4,paper,.95).moveTo(cx+3,top).lineTo(cx+3,bottom);
          for(const p of tips) diamond(g,p.x,p.y,7);
        }
        break;
      }
      case 'braid': {
        const a=m.angle??0;
        for(const side of [-1,1]){
          const dx=Math.cos(a+side*.65),dy=Math.sin(a+side*.65);
          g.moveTo(x,y).curveTo(x+dx*12+dy*8*side,y+dy*12-dx*8*side,x+dx*22,y+dy*22);
          diamond(g,x+dx*22,y+dy*22,4);
        }
        break;
      }
      case 'snap': {
        const face=m.face??m.origin;
        for(let i=0;i<5;i++){
          const a=i*Math.PI*2/5+(m.angle??0);
          diamond(g,face.x+Math.cos(a)*10,face.y+Math.sin(a)*10,3);
        }
        break;
      }
      case 'bead': {
        const count=beadsForFlight(m.tube,m.bounces??0);
        g.moveTo(x-16,y-20).lineTo(x+16,y-20);
        for(let i=0;i<=count;i++){
          const px=x+6*(i-count/2);
          g.beginFill(paper,.98).drawEllipse(px-2.5,y-24,5,8).endFill();
        }
        break;
      }
      case 'spool': {
        const face=m.face??m.origin,a=m.angle??0,dx=Math.cos(a),dy=Math.sin(a);
        const to=(along:number,side:number):Point=>({x:face.x+dx*along-dy*side,y:face.y+dy*along+dx*side});
        if(!m.continues){
          diamond(g,face.x,face.y,12);
          diamond(g,face.x,face.y,6);
          break;
        }
        const from=to(-19,-8),bend=to(14,-7),tip=to(0,7),end=to(-20,7),wing=to(-13,1);
        g.moveTo(from.x,from.y).curveTo(bend.x,bend.y,tip.x,tip.y).lineTo(end.x,end.y)
          .lineTo(wing.x,wing.y);
        break;
      }
      case 'rattle': {
        if(m.stage==='impact') {
          g.drawCircle(x,y,18).lineStyle(1,paper,.9).drawCircle(x,y,14);
        } else {
          const r=content.rules, col=r.columnX.indexOf(x),reach=content.tubes.rattle.echoColumns??1;
          const left=r.columnX[Math.max(0,col-reach)],right=r.columnX[Math.min(r.columnX.length-1,col+reach)];
          g.lineStyle(7,0x302033,.94).moveTo(left,y).lineTo(right,y)
            .lineStyle(3,ink,.95).moveTo(left,y).lineTo(right,y);
          for(let c=Math.max(0,col-reach);c<=Math.min(r.columnX.length-1,col+reach);c++){
            const at=r.columnX[c];
            g.lineStyle(4.6,0x302033,.94).drawEllipse(at-14,y-8,28,16)
              .lineStyle(1.9,paper,.98).drawEllipse(at-14,y-8,28,16);
          }
        }
        break;
      }
      case 'seal': {
        g.lineStyle(2.8,ink).drawRect(x-14,y-14,28,28);
        g.lineStyle(1.4,paper).moveTo(x-8,y-7).lineTo(x+8,y-7).moveTo(x,y-7)
          .lineTo(x,y+7).moveTo(x-8,y+7).lineTo(x+8,y+7);
        if(m.armor) {
          g.lineStyle(2.8,0xbbf0df).moveTo(x+5,y-21).lineTo(x-2,y-12).lineTo(x+2,y-8).lineTo(x-6,y+2);
        }
        break;
      }
      case 'tassel': {
        const tips=m.points.length?m.points:[{x:x-7,y:y+27},{x:x+7,y:y+27}];
        for(const [i,p] of tips.entries()){
          const bend=i%2?11:-11;
          g.lineStyle(5.6,0x34233c,.94).moveTo(x,y).curveTo(x+bend*2,(p.y+y)/2,p.x,p.y);
          g.lineStyle(2.8,ink,.96).moveTo(x,y).curveTo(x+bend*2,(p.y+y)/2,p.x,p.y);
          g.lineStyle(1.4,paper).moveTo(p.x-4,p.y-6).lineTo(p.x,p.y).lineTo(p.x+4,p.y-6);
        }
        break;
      }
      case 'wick': {
        let from=m.origin;
        for(const p of m.points){
          const dx=p.x-from.x,dy=p.y-from.y,len=Math.max(1,Math.hypot(dx,dy));
          const mx=(from.x+p.x)/2+dy/len*11,my=(from.y+p.y)/2-dx/len*11;
          g.lineStyle(7,0x172a32,.98).moveTo(from.x,from.y).lineTo(mx,my).lineTo(p.x,p.y);
          g.lineStyle(4,ink,.8).moveTo(from.x,from.y).lineTo(mx,my).lineTo(p.x,p.y);
          g.lineStyle(1,paper).moveTo(from.x,from.y).lineTo(mx,my).lineTo(p.x,p.y);
          diamond(g,p.x,p.y,6);
          from=p;
        }
        if(!m.points.length) diamond(g,x,y,12);
        break;
      }
    }
  }
}
