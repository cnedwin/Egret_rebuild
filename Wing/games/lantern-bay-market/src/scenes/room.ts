import type { DisplayObject, PlayButton, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';
import { art, broad } from './widgets.ts';

interface Area {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
const design:Area={x:0,y:0,width:W,height:H};
/** The most a page grows at one end. A window longer than that shows more of the night instead. */
const reach=150;
/** The size of the painted bay, whose shape it keeps in a wide window. */
const bay={width:1170,height:370};

/** Where the market stands in the window, in the game's units. The design is always the column from 0 to W. */
export const room={
  screen:design,
  safe:design,
  /** The top of the resource bar: above the design on a long phone, below a notch. */
  top:0,
  /** How far counter and pages move down, so that their buttons stay under the thumb. */
  drop:0,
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
  room.pixel=Math.max(.3,Math.min(1,screen.width/Math.max(1,game.canvas?.width??screen.width*2)));
  // The world, with everything that bursts in it, moves down. Pages on the `ui` layer hang in `pageLayer`.
  if(game.view)game.view.y=-room.drop;
}

/** How many pixels of the canvas a unit of the design has. */
export function density(game:PlayGame) {measure(game);return 1/room.pixel;}

/**
 * The most pixels a canvas may have for the counter to go out of focus behind a page. A blur takes twelve bytes for each of
 * them, and one frame has 64 MiB for its effects: a frame that needs more is not drawn, and the game seems to stop.
 */
const blurred=5.4e6;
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

/** Lays a part of a screen out now and whenever the window changes, for as long as `node` lives. */
export function fit(game:PlayGame,node:DisplayObject,lay:()=>void) {
  measure(game);
  laid.add({node,lay});
  lay();
}

/** The `arrange` of the game: after each screen is set up, and whenever the window changes size or a phone turns. */
export function arrange(game:PlayGame) {
  measure(game);
  for(const one of laid) {
    if(one.node.isDisposed)laid.delete(one);
    else one.lay();
  }
  // Wing puts its pause button where the design has it. It belongs to the resource bar, wherever that went.
  for(let i=0;i<game.ui.numChildren;i++) {
    const node=game.ui.getChildAt(i) as PlayButton;
    if(node.x!==424 || node.y!==26 || !node.label)continue;
    pause=node;
    node.scaleX=node.scaleY=52/48;
    node.hitArea={x:-24,y:-24,width:48,height:48};
    // Two bars on a lacquer coin, in the look of the purse beside it.
    const g=node.graphics;
    g.clear();g.smoothing=Math.max(.5,room.pixel*.7);
    g.beginFill(0xc79a5b).drawCircle(0,-2,17.4).endFill().beginFill(0x08282f).drawCircle(0,-2,16.2).endFill();
    for(const x of [-5.6,1.8])g.beginFill(0xffe9bd).drawRoundRect(x,-8.6,3.8,13.2,2.4).endFill();
    node.label.visible=false;
  }
  if(pause && !pause.isDisposed){pause.x=Math.min(W,room.safe.x+room.safe.width)-26;pause.y=room.top+26;}
}

/** What a page on the `ui` layer hangs in: it moves down with the counter. */
export function pageLayer(game:PlayGame) {
  const page=game.sprite(undefined,game.ui);
  fit(game,page,()=>{page.y=room.drop;});
  return page;
}

const fronts=new WeakMap<PlayGame,Sprite>();
/** Over everything on the `ui` layer, and in step with the counter: coins on their way, plates and fireworks. */
export function overlay(game:PlayGame) {
  let front=fronts.get(game);
  if(!front || front.isDisposed || !front.parent) {
    front=pageLayer(game);
    front.touchEnabled=false;
    fronts.set(game,front);
  }
  return front;
}

/** The top and the bottom of the window as the counter and the pages see them, which have moved down. */
export const above=()=>room.screen.y-room.drop;
export const below=()=>room.screen.y+room.screen.height-room.drop;

/** Lacquer behind the resource bar: solid at the top of the window, gone where the sky begins. `root` goes to the top with it. */
export function skyBar(game:PlayGame,root:Sprite) {
  const shade=game.sprite(undefined,root);
  fit(game,root,()=>{
    root.y=room.top-room.drop;
    const top=room.screen.y-room.top,height=66-top;
    broad(shade.graphics.clear()).beginLinearGradientFill(0,top,0,66,[
      {offset:0,color:0x03141a,alpha:.97},{offset:(40-top)/height,color:0x072129,alpha:.86},{offset:1,color:0x072129,alpha:0},
    ]).drawRect(0,top,W,height).endFill();
  });
}

/** The bay at night, on both sides of the column where the window is wide, and lamplight along its edges. */
export function shores(game:PlayGame,wing:WingContext,layer:Sprite) {
  const root=game.sprite(undefined,layer);
  const water=game.sprite(undefined,root),veil=game.sprite(undefined,root);
  fit(game,root,()=>{
    const {x,width,height}=room.screen,y=above();
    root.visible=width>W+2;
    if(!root.visible)return;
    if(!water.numChildren)art(wing,water,'bay-skyline',0,0,bay.width,bay.height);
    water.scaleX=water.scaleY=Math.max(width/bay.width,height/bay.height);
    water.x=x+width/2;water.y=y+height/2;
    const g=broad(veil.graphics.clear());
    const night=0x06202a;
    for(const [from,to] of [[x,0],[x+width,W]]) {
      const left=Math.min(from,to),wide=Math.abs(to-from);
      g.beginLinearGradientFill(from,0,to,0,[
        {offset:0,color:night,alpha:.5},{offset:.62,color:night,alpha:.62},{offset:1,color:0x020d12,alpha:.95},
      ]).drawRect(left,y,wide,height).endFill();
      g.beginLinearGradientFill(0,y,0,y+height,[
        {offset:0,color:0x03121a,alpha:.62},{offset:.34,color:night,alpha:0},
        {offset:.7,color:night,alpha:.1},{offset:1,color:0x020d12,alpha:.8},
      ]).drawRect(left,y,wide,height).endFill();
    }
  });
  return root;
}
