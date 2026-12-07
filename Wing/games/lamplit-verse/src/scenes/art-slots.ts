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

export function viewArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('view-' + id.slice('view-'.length), placement)
    : wing.slot2d('view', placement);
}

export function hostArt(wing: WingContext, id: string, placement: Placement) {
  return wing.asset(id)
    ? wing.slot2d('host-' + id.slice('host-'.length), placement)
    : wing.slot2d('host', placement);
}
