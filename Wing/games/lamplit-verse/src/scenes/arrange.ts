import { drawnStand, type Stand } from './stand.ts';

/**
 * `main.ts` hands every change of the window to the scene on screen through here. A scene makes its nodes in setup and
 * gives `followStand` the function that places them; it is called at once, and again whenever the window changes.
 */
let now=drawnStand;
let place:((stand:Stand)=>void) | undefined;

/** Before a scene is made: its nodes start where this window wants them, and those of the last scene are let go. */
export function openStand(stand:Stand) {
  now=stand;
  place=undefined;
}
export function followStand(next:(stand:Stand)=>void) {
  place=next;
  next(now);
}
export function arrangeScene(stand:Stand) {
  now=stand;
  place?.(stand);
}
export const standNow=()=>now;
