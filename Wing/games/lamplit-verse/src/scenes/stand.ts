import { H, W } from '../stage.ts';

/**
 * Where the 450 x 800 page stands in the window it is read in. A window of 9:16 leaves every line where it was set. A
 * taller phone gives its extra height to the score, the slips and the buttons. A wider window keeps the page in the
 * middle, with the scene's own picture out of focus on both sides.
 */
export interface Box { x:number; y:number; width:number; height:number }
export interface Stand {
  /** All that can be seen, in the game's units. */
  readonly screen:Box;
  /** The upper edge of the page, clear of a notch. */
  readonly top:number;
  /** The lower edge the buttons stand on, clear of the home bar. */
  readonly foot:number;
  /** How much higher than the page as drawn the window is. */
  readonly spare:number;
}

export function standOn(screen:Box, safe:Box):Stand {
  const foot=safe.y+safe.height;
  const top=Math.max(screen.y,Math.min(safe.y,foot-H));
  return {screen,top,foot,spare:Math.max(0,foot-top-H)};
}

/** The page as drawn, for a scene that has not been arranged yet. */
export const drawnStand=standOn({x:0,y:0,width:W,height:H},{x:0,y:0,width:W,height:H});

/** The extra height of a 9:19.5 phone. What a still higher one has stays between the slips and the buttons. */
const fullGrowth=174;

/**
 * The rows of the writing desk, counted from the top of the page. `open` is 0 on the page as drawn and 1 where every
 * row has all the height it can use. Most of it goes to the two lines the player reads before each hand: the form
 * that was found, and what it is worth.
 */
export function deskPlaces({top,foot,spare,screen}:Stand) {
  const open=Math.min(1.1,spare/fullGrowth);
  const seals=111*open, draft=119*open, rack=127*open;
  return {
    open,
    strip:{y:145+12*open,height:74+24*open,width:308-16*open},
    /** As large as it can be with its hat below the gold rule of the score, and the mark at the end of it. */
    host:{x:379-9*open,y:152+13*open,size:1+.2*open},
    caption:{y:193+25.5*open,height:23+3*open},
    band:{top:204.5+27*open,bottom:253.5+111*open},
    form:{y:217+44*open,size:22+8*open},
    sum:{y:241.5+80.5*open,size:23+19*open},
    crane:{y:244+44*open,size:.94+.42*open},
    // From here down each row keeps the numbers it was drawn with and moves as a whole.
    seals,draft,rack,
    /** The first row of slips is clear of its caption even while one of them is raised. */
    slip:{y:525+rack+8*open,height:86+10*open,pitch:95+11*open},
    /** The buttons and the hint stand on the lower edge of the screen. */
    buttons:foot-top-H,
    desk:{top:253+seals,bottom:screen.y+screen.height-top}
  };
}
export type DeskPlaces=ReturnType<typeof deskPlaces>;
