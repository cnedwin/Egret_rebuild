import { createSkinUi, type PlayGame, type Skin, type SkinScrollParts, type SkinUi } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { printUrl } from './curtain-art.ts';

/** A thread along the right edge of a list, with a bead that shows where the list is. */
const Thread: Skin<SkinScrollParts> = (ui, root) => ({
  barY: ui.scrollBar({
    in: root, vertical: true, stays: true, right: 0, top: 6, bottom: 6, width: 6,
    skin(ui, root) {
      ui.shape({ in: root, width: '100%', height: '100%', color: 0x3a1612, opacity: .28, radius: 3 });
      return { thumb: ui.shape({ in: root, width: 6, height: 90, color: 0xa52a1c, radius: 3 }) };
    }
  })
});

let kit: SkinUi | undefined;
/** The kit behind the playbill's list and every passage of words: it scrolls, keeps rows only for what is in sight and
 * breaks lines. One serves all scenes. Its pictures are the slots of the template, by their names. */
export const paperUi = (game: PlayGame, wing: WingContext) => kit ??= createSkinUi(game, {
  picture: name => printUrl(wing, name) ?? undefined, skins: { scroll: Thread }
});
