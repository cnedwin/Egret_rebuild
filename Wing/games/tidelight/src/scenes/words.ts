import { wrapPlayWords, type PlayGame, type Sprite } from '@egret/2d';
import { label, type Words } from './chrome.ts';

/** Lines of words within `width`, as many as they need, `leading` apart. They are measured: English letters differ in width. */
export function paragraph(game:PlayGame,layer:Sprite,text:string,x:number,y:number,size:number,width:number,leading:number,words:Words={}) {
  for(let units=Math.ceil(width/size*1.4);;) {
    const lines=wrapPlayWords(text,units);
    // A line does not begin with the mark that ends the one before it.
    for(let i=1;i<lines.length;i++) {
      const hanging=lines[i].match(/^[，。！？、；：）》】〕〉”’」』]+/);
      if(hanging) {lines[i-1]+=hanging[0];lines[i]=lines[i].slice(hanging[0].length);}
    }
    const made=lines.filter(Boolean).map((line,i)=>label(game,layer,line,x,y+i*leading,size,words));
    const widest=Math.max(0,...made.map(line=>line.width));
    if(widest<=width || units<=4) return made;
    for(const line of made) game.remove(line);
    units=Math.max(4,Math.min(units-1,Math.floor(units*width/widest)));
  }
}
