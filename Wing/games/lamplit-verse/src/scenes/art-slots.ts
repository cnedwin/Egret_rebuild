import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

type Placement = Parameters<WingContext['slot2d']>[1];

// Wing indexes literal family prefixes when packaging art. The content row
// selects the individual painting, with the family image as a missing-art fallback.

export function cardArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('card-' + id.slice('card-'.length), placement)
    : wing.slot2d('card', placement);
}

export function sealArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('seal-' + id.slice('seal-'.length), placement)
    : wing.slot2d('seal', placement);
}

export function editArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('edit-' + id.slice('edit-'.length), placement)
    : wing.slot2d('edit', placement);
}

export function bookArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('book-' + id.slice('book-'.length), placement)
    : wing.slot2d('book', placement);
}

/**
 * A picture that stands still: a view, a shop, the desk. What `slot2d` shows breathes as a figure does, and scenery that
 * breathes draws its edges in from the rim of the screen twice in three seconds.
 */
function stillArt(game: PlayGame, wing: WingContext, id: string, url: string | null, placement: Placement) {
  const { x = 0, y = 0, width = 64, height = 64, layer, role, label = id, fallbackDraw } = placement ?? {};
  const node = game.sprite(undefined, layer);
  node.x = x; node.y = y;
  const plain = game.sprite(fallbackDraw, node);
  // The inspector finds the picture by the name of its slot.
  wing.tag(node, { id, label, role });
  if (url) void game.image(url, { width, height, layer: node }).then(() => { plain.visible = false; }).catch(() => {});
  return node;
}

export const deskArt = (game: PlayGame, wing: WingContext, placement: Placement) =>
  stillArt(game, wing, 'table-desk', wing.asset('table-desk'), placement);

/** The picture of a place by its id: a view from the desk, the society's front, or the shop. */
export function viewArt(game: PlayGame, wing: WingContext, id: string, placement: Placement) {
  const url = id === 'front-desk' ? wing.asset('front-desk') : id === 'shop-stall' ? wing.asset('shop-stall')
    : wing.asset('view-' + id.slice('view-'.length));
  return stillArt(game, wing, id, url, placement);
}

export function hostArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('host-' + id.slice('host-'.length), placement)
    : wing.slot2d('host', placement);
}
