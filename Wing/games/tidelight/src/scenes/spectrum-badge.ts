import { mountArt } from './art-slots.ts';
import { rowsOf, type Spectrum } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { readComponents } from '../spectrum-reading.ts';

/** Inset enamel badges stay legible against the beams, including in grayscale. */
export function spectrumBadge(game: PlayGame, wing: WingContext, layer: Sprite,
  x: number, bottom: number, pitch: number, required: number, initial: number) {
  const spectra=rowsOf<Spectrum>(wing,'spectra');
  const parts = [1, 2, 4].map(bit => {
    const tile = game.sprite(undefined, layer);
    const inscription = game.sprite(undefined,tile);
    return {bit,tile,inscription,slot:'',enamel:undefined as Sprite|undefined};
  });
  let shown = -1;
  function update(received: number) {
    if (received === shown) return;
    shown = received;
    const marks = readComponents(required,received);
    const spectrum=spectra.find(row=>row.mask===(required|received));
    const span = Math.min(24, (pitch - 2) / marks.length);
    for (const part of parts) {
      const i = marks.findIndex(mark => mark.bit === part.bit);
      const mark = marks[i];
      part.tile.visible = Boolean(mark);
      if (!mark) continue;
      const slot=spectrum!.marks[i];
      if(slot!==part.slot) {
        if(part.enamel) game.remove(part.enamel);
        part.enamel=mountArt(game,wing,slot,{width:20,height:20,layer:part.tile,role:'spectrum'});
        part.tile.addChildAt(part.enamel,0);
        part.enamel.alpha=.22;
        part.slot=slot;
      }
      part.tile.x = x + (i - (marks.length - 1) / 2) * span;
      part.tile.y = bottom - span / 2;
      const filled = mark.state === 'received';
      const ink = 0x0b1d28, ivory = 0xfff0c9;
      const fg = filled ? ink : ivory;
      const g = part.tile.graphics.clear();
      const h = span * .50, soft = g.smoothing;
      g.beginFill(ivory).drawRoundRect(-h,-h,span,span,5).endFill();
      // The dark face lies inside its rim, where a soft edge would not show.
      g.smoothing = 0;
      if (!filled) g.beginFill(ink).drawRoundRect(-h+1.35,-h+1.35,span-2.7,span-2.7,2.6).endFill();
      g.smoothing = soft;
      const pen = part.inscription.graphics.clear();
      const r = span * .24;
      if (mark.bit === 1) pen.beginFill(fg).drawCircle(0,0,r*.86).endFill();
      else if (mark.bit === 2) pen.beginFill(fg).drawRect(-r*1.25,-1.5,r*2.5,3).endFill();
      else for (const offset of [-r*.61,r*.61]) pen.beginFill(fg).drawRect(offset-1.25,-r,2.5,r*2).endFill();
      if (mark.state === 'excess') {
        // A crossed tab above the cell remains distinct from the component itself.
        pen.beginFill(ink).drawRect(h-8,-h-5,9,9).endFill();
        pen.lineStyle(1.8,ivory).moveTo(h-7,-h-4).lineTo(h-1,-h+2)
          .moveTo(h-1,-h-4).lineTo(h-7,-h+2).endFill();
      }
    }
  }
  update(initial);
  return update;
}
