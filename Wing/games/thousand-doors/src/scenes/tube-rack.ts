import { mountPrint } from './prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { state } from '../state.ts';
import { notice } from './paper-ui.ts';
import { foot } from './screen-fit.ts';
import { label, plate } from './street.ts';

export function tubeName(w:WingContext,id=state.selectedTube) {
  const def=content.tubes[id]??content.tube;
  return w.language==='en'?def.en:def.zh;
}

/** A sleeve holds two lines: an English name word by word (its `enShort` where the
 * full name is longer), more words shared out between the two; a Chinese name whole. */
function rackLines(name:string,en:boolean):string[] {
  const words=en?name.split(' '):[name];
  if(words.length<=2) return words;
  const half=Math.ceil(words.length/2);
  return [words.slice(0,half).join(' '),words.slice(half).join(' ')];
}

/** The stall fixes the contents of the rack before entering a wave. Each sleeve
 * is a single named touch target; its gold border follows the actual selection. */
export function mountTubeRack(game:PlayGame,w:WingContext,select:(id:string)=>void, blocked:(id:string)=>string) {
  const ids=Object.keys(state.inventory);
  if(ids.length<2) return ()=>{};
  const width=Math.min(144,Math.floor(416/ids.length));
  const chips=ids.map((id,i)=>{
    const def=content.tubes[id];
    const chip=game.sprite(undefined,foot(game));
    chip.x=225+(i-(ids.length-1)/2)*width; chip.y=761;
    const name=tubeName(w,id);
    // The print of the tube stands beside its name, over the pins that count its rank.
    mountPrint(game,w,def.slot,{x:-width/2+20,y:-5,width:28,height:36,layer:chip,role:'tube-icon'});
    const lines=rackLines(w.language==='en'?def.enShort??def.en:def.zh,w.language==='en'),room=width-46;
    lines.forEach((line,i)=>{
      const words=label(game,line,15,-5+(i-(lines.length-1)/2)*18,18,0xffebc5,true,chip);
      words.scaleX=Math.min(1,room/Math.max(1,words.width));
    });
    game.onTap(chip,()=>{
      const why=blocked(id);
      if(!game.reducedMotion) w.juice.squash(chip,.94,.94,.12);
      if(why) notice(game,w,why);else select(id);
    },{name});
    return {id,chip};
  });
  let stamp='';
  return ()=>{
    const key=ids.map(blocked).join('/')+'/'+state.selectedTube+'/'+w.language;
    if(key===stamp) return;
    stamp=key;
    for(const {id,chip} of chips) {
      const active=id===state.selectedTube;
      // The loaded tube cannot be chosen again, but it is the one to look at.
      chip.alpha=blocked(id) && !active ? .62 : 1;
      const g=plate(chip.graphics.clear(),active?'chosen':'lacquer',-width/2+3,-32,width-6,64,14);
      // Three copper pinholes identify the grade, even on a full phone-width rack.
      for(let n=0;n<content.rules.maxTubeLevel;n++){
        const cx=(n-(content.rules.maxTubeLevel-1)/2)*8;
        g.lineStyle(.8,0xd7a560).beginFill(n<state.inventory[id]?0xffcb72:0x302b30)
          .drawCircle(cx,25,2.2).endFill();
      }
    }
  };
}
