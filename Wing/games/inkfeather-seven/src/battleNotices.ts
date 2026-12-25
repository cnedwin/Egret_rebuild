import type { Game, Wing } from './data.ts';
import { noticeChannel } from './battleReadability.ts';
import { displayFont } from './interface.ts';

/** One inscription in the open space between the left-hand HUD and the pause button. */
export function battleNotices(g: Game, w: Wing) {
  const channel = noticeChannel();
  const holder = g.sprite(undefined, g.ui);
  holder.visible = holder.touchEnabled = false;
  const lines = [0,1].map(() => {
    // The scene behind changes from white paper to black ink. A dark outline and a soft shadow, drawn with the
    // letters themselves, keep them legible on both and take none of the few effects a frame may have.
    return g.text('', {layer:holder, align:'center', baseline:'middle', size:22,
      color:0xf4f0e4, bold:true, fontFamily:displayFont(w.language),
      stroke:5, strokeColor:0x101820, shadow:{color:0x101820,alpha:.5,offsetY:2,blur:9}});
  });
  let last: typeof channel.current;
  let previousWidth = 0;
  function typeset(words:string, size:number, width:number) {
    const [first, second] = lines;
    first.size = second.size = size;
    first.scaleX = second.scaleX = 1;
    first.text = words;
    second.text = '';
    if (first.width > width) {
      const tokens = w.language === 'en' ? words.split(' ') : [...words];
      const join = w.language === 'en' ? ' ' : '';
      let best = 0, shortest = Infinity;
      for (let i=1;i<tokens.length;i++) {
        first.text = tokens.slice(0,i).join(join);
        second.text = tokens.slice(i).join(join);
        const longest = Math.max(first.width,second.width);
        if (longest < shortest) { best = i; shortest = longest; }
      }
      first.text = tokens.slice(0,best).join(join);
      second.text = tokens.slice(best).join(join);
    }
    for (const line of lines) line.scaleX=Math.min(1,width/Math.max(1,line.width));
    second.y = size+4;
  }
  return {
    show: channel.show,
    get active() { return holder.visible; },
    update(dt:number, hidden:boolean, panelText='') {
      channel.advance(dt);
      const entry=channel.current;
      holder.visible=!!entry && !hidden && entry.words!==panelText;
      if (!entry || !holder.visible) return;
      const safe=g.safe;
      // The introductory task reaches x=368. The boss panel ends at y=154.
      const left=safe.x+373, right=safe.x+safe.width-112;
      const width=Math.min(455,right-left);
      holder.x=(left+right)/2;
      holder.y=safe.y+182;
      holder.alpha=Math.min(1,entry.remaining/.18);
      if (entry!==last || previousWidth!==width) {
        for (const line of lines) line.color = entry.kind === 'reward' ? 0x65dcd1 : 0xf4f0e4;
        typeset(entry.words,entry.kind==='boss'?38:22,width);
        previousWidth=width;
        last=entry;
      }
    }
  };
}
