import type { Graphics, PlayGame } from '@egret/2d';

export const soot=0x20182a, lake=0x16344a, cinnabar=0xce3520, cutRed=0x801c24;
export const ochre=0xd57a27, gilt=0xffc654, rice=0xffefc0, celadon=0x64d4bd;

// 每张剪片在进场时落墨一次。各张纸的局部原点就是穿线孔。
export function pin(game:PlayGame,parent:Parameters<PlayGame['sprite']>[1],x:number,y:number,draw?:(g:Graphics)=>void){
  const paper=game.sprite(draw,parent);
  paper.x=x;paper.y=y;
  return paper;
}

export function cut(g:Graphics,fill:number,path:number[],edge=soot,width=1.35){
  g.lineStyle(width,edge).beginFill(fill).moveTo(path[0],path[1]);
  for(let i=2;i<path.length;i+=2)g.lineTo(path[i],path[i+1]);
  g.lineTo(path[0],path[1]).endFill();
}

export function rosette(g:Graphics,x:number,y:number,r:number,c:number,centre:number){
  g.lineStyle(0).beginFill(c);
  for(let i=0;i<5;i++){
    const a=(i*.4-.5)*Math.PI;
    g.drawCircle(x+Math.cos(a)*r*.6,y+Math.sin(a)*r*.6,r*.39);
  }
  g.endFill().beginFill(centre).drawCircle(x,y,r*.3).endFill();
}
