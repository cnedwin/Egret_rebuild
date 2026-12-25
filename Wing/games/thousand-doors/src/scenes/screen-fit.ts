import type { PlayGame, Sprite } from '@egret/2d';
import { H } from '../stage.ts';

// What belongs to an edge of the screen says here how it is placed. A change of scene mounts everything anew, so
// `main.ts` empties the list before each setup.
let places:(()=>void)[]=[];

export function clearPlaces() {places=[];}

/** Runs `place` now, and again whenever the window changes size or its safe part moves. */
export function onScreen(place:()=>void) {places.push(place);place();}

/** The `arrange` of the game: everything that belongs to an edge goes back to it. */
export function arrangeScreen() {for(const place of places) place();}

interface Sheets {page:Sprite;head:Sprite;foot:Sprite}
let sheets:Sheets|undefined;
function mounted(game:PlayGame):Sheets {
  if(sheets && !sheets.page.isDisposed) return sheets;
  const page=game.sprite(undefined,game.ui);
  const made=sheets={page,head:game.sprite(undefined,page),foot:game.sprite(undefined,page)};
  onScreen(()=>{
    const {y,height}=game.safe;
    made.head.y=Math.min(24,y);
    made.foot.y=Math.max(-24,y+height-H);
  });
  return made;
}

/** The sheet of the interface. As one sprite it is softened as a whole while a panel is open over it (`shell.ts`). */
export const page=(game:PlayGame)=>mounted(game).page;
/** What hangs from the upper edge of the screen, in the places it has on the 450 by 800 stage. A longer screen carries
 * it up, to the part that no notch covers. */
export const head=(game:PlayGame)=>mounted(game).head;
/** What stands on the lower edge: a longer screen carries it down, to where a thumb rests. */
export const foot=(game:PlayGame)=>mounted(game).foot;

/** How far the upper sheet and the lower one are from their places on the stage, for what is not drawn in them. */
export const shifts=()=>sheets && !sheets.page.isDisposed?{head:sheets.head.y,foot:sheets.foot.y}:{head:0,foot:0};

/** A sprite that is drawn for the whole screen, edge to edge and with a border that a shake may lay bare. */
export function acrossScreen(game:PlayGame,layer:Sprite,
    draw:(sprite:Sprite,x:number,y:number,width:number,height:number)=>void) {
  const sprite=game.sprite(undefined,layer),border=12;
  onScreen(()=>{
    const {x,y,width,height}=game.screen;
    sprite.graphics.clear();
    draw(sprite,x-border,y-border,width+2*border,height+2*border);
  });
  return sprite;
}
