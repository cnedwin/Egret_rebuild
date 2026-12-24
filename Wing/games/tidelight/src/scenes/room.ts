import type { DisplayObject, PlayButton, PlayGame } from '@egret/2d';
import { H, W } from '../stage.ts';

interface Area {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
const design:Area={x:0,y:0,width:W,height:H};
/** The most that one end of the workbench moves. A window longer than that shows more of the bay instead. */
const reach=150;

/** Where the workbench stands in the window, in the game's units. The design is always the column from 0 to W. */
export const room={
  screen:design,
  safe:design,
  /** Where a heading starts: above the design on a long phone, below a notch. */
  top:0,
  /** How far the board and its tools move down, so that they stay under the thumb. */
  drop:0,
  /** What a long phone has between a heading and the board, more than the design has. */
  spare:0,
  /** One pixel of the canvas: how far the edge of a drawn shape fades. */
  pixel:.5,
};

const laid=new Set<{node:DisplayObject;lay:()=>void}>();
let pause:PlayButton|undefined;
/** The pixels for a unit of the stage. They stay as they were at the start, and the canvas takes a new size only with the next frame. */
let fine=0;

function measure(game:PlayGame) {
  const screen=game.screen??design,safe=game.safe??screen;
  room.screen=screen;room.safe=safe;
  if(game.canvas)fine=Math.max(fine,Math.min(game.canvas.width/screen.width,game.canvas.height/screen.height));
  room.top=Math.max(-reach,Math.min(24,safe.y));
  room.drop=Math.max(0,Math.min(reach,safe.y+safe.height-H));
  room.spare=Math.max(0,room.drop-room.top);
  room.pixel=Math.max(.3,Math.min(1,screen.width/Math.max(1,game.canvas?.width??screen.width*2)));
  // The board and all that bursts over it are in the world, which moves down. The rest hangs in `deckLayer`.
  if(game.view)game.view.y=-room.drop;
}

/**
 * The most pixels a canvas may have for the bay to go out of focus behind a sheet. A blur takes twelve bytes for each of
 * them, the dye of the crystals in it about four more, and one frame has 64 MiB for its effects: a frame that needs more is
 * not drawn, and the game seems to stop.
 */
const blurred=4.3e6;
/** Whether the window has few enough pixels for what stands behind a page to go out of focus. */
export const canBlur=()=>room.screen.width*room.screen.height*fine*fine<=blurred;

/**
 * The pixels for a unit of the stage on a plain monitor: as many as its window shows, rounded up, so that words stay sharp
 * in a large one, and no more than a blur has room for, also when the window later fills the screen. A window that gets
 * fewer has them in steps of a quarter: the canvas of a browser casts the shadow of a word in no finer ones.
 */
export function sharpness() {
  const {innerWidth,innerHeight,devicePixelRatio,screen}=globalThis;
  // Finer screens have two for each unit anyway, and an installed game asks its own window.
  if(!screen || devicePixelRatio>=2)return undefined;
  const unit=(width:number,height:number)=>Math.min(width/W,height/H);
  const most=(width:number,height:number)=>Math.floor(4*Math.sqrt(blurred/(width*height))*unit(width,height))/4;
  const shown=Math.ceil(unit(innerWidth,innerHeight)*devicePixelRatio-1e-6);
  return Math.max(.5,Math.min(shown,most(innerWidth,innerHeight),most(screen.width,screen.height)));
}

/** Lays a part of a page out now and whenever the window changes, for as long as `node` lives. */
export function fit(game:PlayGame,node:DisplayObject,lay:()=>void) {
  measure(game);
  laid.add({node,lay});
  lay();
}

/** The `arrange` of the game: after each page is set up, and whenever the window changes size or a phone turns. */
export function arrange(game:PlayGame) {
  measure(game);
  for(const one of laid) {
    if(one.node.isDisposed)laid.delete(one);
    else one.lay();
  }
  // Wing puts its pause button where the design has it. It belongs to the heading, wherever that went.
  for(let i=0;i<game.ui.numChildren;i++) {
    const node=game.ui.getChildAt(i) as PlayButton;
    if(node.x===414 && node.y===36 && node.label?.text==='II')pause=node;
  }
  if(pause && !pause.isDisposed) {
    pause.x=Math.min(W,room.safe.x+room.safe.width)-36;
    pause.y=room.top+36;
  }
}
/** The pause button of the page that is open, wherever it stands. */
export const pauseButton=()=>pause && !pause.isDisposed ? pause : undefined;

/** What stands under the board on the `ui` layer: it moves down with it, and keeps the numbers of the design. */
export function deckLayer(game:PlayGame) {
  const deck=game.sprite(undefined,game.ui);
  fit(game,deck,()=>{deck.y=room.drop;});
  return deck;
}
/** What belongs to the top of the window, such as a title. */
export function headLayer(game:PlayGame) {
  const head=game.sprite(undefined,game.ui);
  fit(game,head,()=>{head.y=room.top;});
  return head;
}
