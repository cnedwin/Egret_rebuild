import { H, W } from '../stage.ts';

/**
 * Where the 450 x 800 print stands on the screen it is shown on. A window of 9:16 leaves every place as it was
 * drawn. A taller phone gives most of its extra height to the duel and the rest to the buttons; a wider window keeps
 * the column in the middle.
 */
export interface Box { x:number; y:number; width:number; height:number }
export interface Stand {
  /** All that can be seen, in the game's units. */
  readonly screen:Box;
  /** The upper edge of the status bar, clear of a notch. */
  readonly top:number;
  /** The lower edge the buttons stand on, clear of the home bar. */
  readonly foot:number;
  /** How far the wells, the hand and the board move down. */
  readonly drop:number;
  /** 0 where the duel has the height it was drawn for, 1 where it has all it can use. */
  readonly open:number;
}

const duelGrowth=120;

export function standOn(screen:Box, safe:Box):Stand {
  const foot=safe.y+safe.height;
  const top=Math.max(screen.y,Math.min(safe.y,foot-H));
  const spare=Math.max(0,foot-top-H);
  const grow=Math.min(duelGrowth,spare*.7);
  return {screen,top,foot,drop:top+grow,open:grow/duelGrowth};
}

/** The print as drawn, for a scene that has not been arranged yet. */
export const drawnStand=standOn({x:0,y:0,width:W,height:H},{x:0,y:0,width:W,height:H});

/** The two portraits, the name plates under them and the promise between them. */
export function duelPlaces({top,drop,open}:Stand) {
  const bottom=137+drop;
  const plate={width:102,height:41+17*open,y:bottom-2-(41+17*open)};
  const size=.67+.55*open;
  // The portraits are cut off at the waist, so their lower edge stays behind the plates.
  const waist=plate.y+37-12*open;
  const figure=(x:number)=>({x,y:waist-68*size,size});
  const hero=figure(54+15*open), foe=figure(390-9*open);
  const panel={x:112,width:226,height:96+14*open,y:bottom-(96+14*open)};
  const middle=top+40+(plate.y-top-40)*.5;
  return {
    top:top+40, bottom, plate, panel, hero, foe,
    // The keeper's wick and the open tongs, where a cast leaves and lands.
    lamp:{x:hero.x+45*size,y:hero.y-16*size},
    jaw:{x:foe.x-51*size,y:foe.y-18*size},
    // The foe's five wells, in the last row of the promise.
    wells:panel.y+84+11*open,
    // Between the two, where one element beats the other: above the promise as soon as there is room for it.
    middle:open>.4 ? Math.min(middle,panel.y-37) : middle
  };
}
export type DuelPlaces=ReturnType<typeof duelPlaces>;
