import { mountPrint } from './prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { state } from '../state.ts';
import { uiFont } from './street.ts';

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
    const chip=game.sprite(undefined,game.ui);
    chip.x=225+(i-(ids.length-1)/2)*width; chip.y=761;
    const name=tubeName(w,id);
    // The icon sits in the corner above the words, the grade pins below them.
    mountPrint(game,w,def.slot,{x:-width/2+14,y:-23,width:12,height:16,layer:chip,role:'tube-icon'});
    const lines=rackLines(w.language==='en'?def.enShort??def.en:def.zh,w.language==='en');
    lines.forEach((line,i)=>game.text(line,{x:0,y:3+(i-(lines.length-1)/2)*18,layer:chip,
      align:'center',baseline:'middle',color:0xffebc5,bold:true,size:18,fontFamily:uiFont}));
    game.onTap(chip,()=>{const why=blocked(id);if(why) w.ui.toast(why);else select(id);},{name});
    return {id,chip};
  });
  let stamp='';
  return ()=>{
    const key=ids.map(blocked).join('/')+'/'+state.selectedTube+'/'+w.language;
    if(key===stamp) return;
    stamp=key;
    for(const {id,chip} of chips) {
      const active=id===state.selectedTube;
      chip.alpha=blocked(id) ? .62 : 1;
      const g=chip.graphics;
      g.clear().lineStyle(active?2:1,active?0xffcf79:0x92684d)
        .beginFill(active?0x643a30:0x20283a,.97)
        .drawRoundRect(-width/2+3,-32,width-6,64,7).endFill();
      // Three copper pinholes identify the grade, even on a full phone-width rack.
      for(let n=0;n<content.rules.maxTubeLevel;n++){
        const cx=(n-(content.rules.maxTubeLevel-1)/2)*8;
        g.lineStyle(.8,0xd7a560).beginFill(n<state.inventory[id]?0xffcb72:0x302b30)
          .drawCircle(cx,25,2.2).endFill();
      }
    }
  };
}
