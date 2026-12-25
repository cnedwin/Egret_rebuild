import { createBitmapText, projectToViewport3D, type BrowserGameGlyphFont, type BitmapText } from '@egret/3d';
import type { Game, Wing } from './data.ts';
import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';
import { arenaQualityTier } from './arenaQuality.ts';
import { damageSize, numberPosition } from './battleReadability.ts';

/** All floating numbers share one outlined glyph atlas, including the minus sign. */
export function damageInk(g: Game, w: Wing, c: Content) {
  let atlas: BrowserGameGlyphFont | undefined;
  const group = g.sprite(undefined,g.ui);
  group.touchEnabled = false;
  const scope = w.scenes.scope;
  // In the font's own size, 56: a number shown at 24 has an outline of 4, wide enough for white paper and for black ink.
  const outline = 10;
  const pool: BitmapText[] = [];
  const live: {label:BitmapText; x:number; y:number; half:number; age:number; target:number; hurt:boolean; amount:number}[] = [];
  void g.browser.createGlyphFont({characters:'0123456789−',fontFamily:'Georgia, "Times New Roman", serif',
    fontWeight:700, italic:true, fontSize:56, strokeWidth:outline, strokeColor:0x101820}).then(font => {
    if (scope.signal.aborted) font.dispose(); else atlas = font;
  });
  scope.use({dispose() {
    for (const label of [...pool,...live.map(n => n.label)]) label.dispose();
    atlas?.dispose();
  }});
  function retire(i: number) {
    const {label} = live.splice(i,1)[0];
    label.display.visible = false;
    pool.push(label);
  }
  return {
    get count() { return live.length; },
    hide(hidden:boolean) { group.visible = !hidden; },
    advance(dt:number) {
      const cap = arenaQualityTier(g,c).damageLabels;
      while (live.length > cap) retire(0);
      for (let i=live.length-1; i>=0; i--) {
        const n=live[i];
        n.age += dt;
        if (n.age >= .55) { retire(i); continue; }
        n.label.display.y = n.y - 23*(1-(1-n.age/.55)**2);
        n.label.display.alpha = Math.min(1,(.55-n.age)/.24);
      }
    },
    show(e:CombatEvent,hurt:boolean) {
      if (!atlas) return;
      const cap = arenaQualityTier(g,c).damageLabels;
      const previous=live.find(n=>n.target===e.id && n.hurt===hurt && n.age<.19);
      if (!previous && live.length >= cap) return;
      const screen=g.screen;
      const p=projectToViewport3D(g.camera.node,[e.x,hurt?2.7:1.65,e.z],screen.width,screen.height);
      if (!p.onScreen) return;
      const amount=e.amount+(previous?.amount ?? 0);
      const label=pool.pop() ?? createBitmapText({font:atlas.font,pages:atlas.pages,letterSpacing:-2*outline-2});
      label.text=(hurt?'−':'')+Math.round(amount);
      const size=damageSize(amount,c.impacts);
      const half=label.width*size/112;
      const slot=numberPosition(previous?.x ?? screen.x+p.x, previous?.y ?? screen.y+p.y-size, half+4,
        screen,previous ? live.filter(n=>n!==previous) : live,cap);
      // Keep the rising glyphs clear of the left status column and top battle clock.
      const safe = g.safe;
      if (!slot || slot.x-slot.half < safe.x+266 && slot.y < safe.y+245 ||
          Math.abs(slot.x-safe.x-safe.width/2) < 167+slot.half && slot.y < safe.y+180) {
        pool.push(label);
        return;
      }
      if (previous) retire(live.indexOf(previous));
      if (!label.display.parent) group.addChild(label.display);
      label.color=hurt?0xfffbf0:size>=c.impacts[c.impacts.length-1].fontSize?0x91fff0:0xe6eee3;
      label.display.scaleX=label.display.scaleY=size/56;
      label.display.x=slot.x-half;
      label.display.y=slot.y;
      label.display.alpha=1;
      label.display.visible=true;
      live.push({...slot,label,age:0,target:e.id,hurt,amount});
    }
  };
}
