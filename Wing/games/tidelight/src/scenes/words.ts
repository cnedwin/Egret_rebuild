import { wrapPlayWords, type PlayGame, type Sprite } from '@egret/2d';
import { label, type Words } from './chrome.ts';

/** Lines of up to `units` ems. None begins with the mark that ends the one before it. */
function wrap(text:string,units:number):string[] {
  const lines=wrapPlayWords(text,units);
  for(let i=1;i<lines.length;i++) {
    const hanging=lines[i].match(/^[，。！？、；：）》】〕〉”’」』]+/);
    if(hanging) {lines[i-1]+=hanging[0];lines[i]=lines[i].slice(hanging[0].length);}
  }
  return lines.filter(Boolean);
}
/**
 * Breaks a text of `size` into as many lines as it needs to stay within `width`. `measure` says how wide a line is drawn:
 * English letters differ in width, and a count of them breaks a line far too early. `even` lines are about as long as one
 * another, for words around a middle: no single word is left for the last one.
 */
export function breakLines(text:string,size:number,width:number,measure:(line:string)=>number,even=false):string[] {
  for(let units=Math.ceil(width/size*1.4);;) {
    let lines=wrap(text,units);
    const widest=Math.max(0,...lines.map(measure));
    if(widest>width && units>4) {
      units=Math.max(4,Math.min(units-1,Math.floor(units*width/widest)));
      continue;
    }
    for(let less=units-1;even && lines.length>1 && less>4;less--) {
      const shorter=wrap(text,less);
      if(shorter.length>lines.length) break;
      lines=shorter;
    }
    return lines;
  }
}

/** Lines of words within `width`, as many as they need, `leading` apart. */
export function paragraph(game:PlayGame,layer:Sprite,text:string,x:number,y:number,size:number,width:number,leading:number,words:Words={}) {
  const ruler=label(game,layer,'',x,y,size,words);
  const lines=breakLines(text,size,width,line=>{ruler.text=line;return ruler.width;},words.align==='center');
  game.remove(ruler);
  return lines.map((line,i)=>label(game,layer,line,x,y+i*leading,size,words));
}
