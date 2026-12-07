import { Bitmap, type Sprite, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

type Sheet = 'ui-actions' | 'ui-marks' | 'missiles';
type Lease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const cache = new WeakMap<PlayGame['scope'], Map<string, Promise<Lease>>>();

/** Mount one replaceable sheet cell. The engine shares the lease across every
 * button or stage mark in the scene, and releases it when that scene closes. */
export function paperGlyph(game: PlayGame, wing: WingContext, layer: Sprite, sheet: Sheet,
    index: number, x: number, y: number, width: number, height = width) {
  const mount = game.sprite(undefined, layer);
  mount.x=x; mount.y=y;
  const url=sheet === 'missiles' ? wing.asset('missiles') : wing.asset('ui-' + sheet.slice(3));
  if (!url) return mount;
  let sheets=cache.get(game.scope);
  if (!sheets) { sheets=new Map(); cache.set(game.scope,sheets); }
  let loading=sheets.get(url);
  if (!loading) {
    loading=game.browser.loadTexture(url).then(lease=>game.scope.use(lease));
    sheets.set(url,loading);
  }
  void loading.then(lease=>{
    if (!mount.parent) return;
    const columns=sheet==='missiles'?2:3;
    const cellWidth=Math.floor(lease.value.width/columns), cellHeight=Math.floor(lease.value.height/columns);
    const pic=new Bitmap(lease);
    pic.sourceRect={x:index%columns*cellWidth,y:Math.floor(index/columns)*cellHeight,width:cellWidth,height:cellHeight};
    pic.x=-width/2; pic.y=-height/2; pic.scaleX=width/cellWidth; pic.scaleY=height/cellHeight;
    mount.addChild(pic);
  }).catch(()=>{ /* A pending decode can finish after the scene has closed. */ });
  return mount;
}
