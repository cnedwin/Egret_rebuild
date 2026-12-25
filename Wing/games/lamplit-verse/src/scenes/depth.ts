import type { RenderEffect2D, Sprite } from '@egret/2d';

/** How far out of focus the scene goes under a window. A whole number, 8 at the most. */
const softness=5;
const windows=new Set<string>();
const effects=new Map<Sprite,RenderEffect2D>();
interface Behind { readonly layers:readonly Sprite[]; close?():boolean }
let scene:Behind={layers:[]};
let corner:{visible:boolean; isDisposed:boolean} | undefined;

/** What the scene on screen shows behind its windows, and how the one on top is put away. A scene says so in setup. */
export function behindWindows(next:Behind) {
  scene=next;
  windows.clear();
  effects.clear();
}

/**
 * A glow or a blur of the scene itself. It rests while a window has the whole scene out of focus: nobody would see it
 * there, and one effect within another needs a second screen of memory, which a large window does not leave.
 */
export function sceneEffect(node:Sprite, effect?:RenderEffect2D) {
  for(const old of effects.keys()) if(old.isDisposed) effects.delete(old);
  if(effect) effects.set(node,effect); else effects.delete(node);
  node.renderEffect=windows.size ? undefined : effect;
}

/** The pause button, which a sheet would half cover. It steps aside while one is open: the sheet has a button of its own. */
export function stepsAside(button:typeof corner) {
  corner=button;
}

/** The scene goes out of focus while a window is open over it, and comes back when the last one is gone. */
export function softenBehind(window:string, open:boolean) {
  if(open===windows.has(window)) return;
  if(open) windows.add(window); else windows.delete(window);
  const covered=windows.size>0;
  if(corner && !corner.isDisposed) corner.visible=!windows.has('sheet');
  for(const [node,effect] of effects) if(!node.isDisposed) node.renderEffect=covered ? undefined : effect;
  for(const layer of scene.layers) if(!layer.isDisposed) layer.renderEffect=covered ? {blurRadius:softness} : undefined;
}

/** What Escape does first: it puts a window of the scene away. False when none was open. */
export const closeWindow=()=>scene.close?.() ?? false;
