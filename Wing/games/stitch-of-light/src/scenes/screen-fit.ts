import type { PlayGame, Sprite } from '@egret/2d';

// What belongs to an edge of the screen says here how it is placed. A change of scene mounts everything anew, so
// `main.ts` empties the list before each setup.
let places: (() => void)[] = [];

export function clearPlaces() { places = []; }

/** Runs `place` now, and again whenever the window changes size, the phone turns or its safe part moves. */
export function onScreen(place: () => void) { places.push(place); place(); }

/** The `arrange` of the game: everything that belongs to an edge goes back to it. */
export function arrangeScreen() { for (const place of places) place(); }

/** The edges of the part of the screen that no notch and no home bar covers, in stage units. */
export function safeEdges(game: PlayGame) {
  const { x, y, width, height } = game.safe;
  return { left: x, top: y, right: x + width, bottom: y + height };
}

/** A sprite that is drawn for the whole screen, edge to edge and with a border that a shake may lay bare. */
export function acrossScreen(game: PlayGame, layer: Sprite,
    draw: (sprite: Sprite, x: number, y: number, width: number, height: number) => void) {
  const sprite = game.sprite(undefined, layer), border = 12;
  onScreen(() => {
    const { x, y, width, height } = game.screen;
    sprite.graphics.clear();
    draw(sprite, x - border, y - border, width + 2 * border, height + 2 * border);
  });
  return sprite;
}
