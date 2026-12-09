// The size of the stage, in the game's units. Wing sets it to the stage the creator picked.
export const W = 960;
export const H = 540;

export const phoneMedia = '(pointer: coarse), (max-width: 900px) and (max-height: 500px)';
export function mobilePresentation() {
  return navigator.maxTouchPoints > 0 || matchMedia(phoneMedia).matches;
}
