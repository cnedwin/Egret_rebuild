import { Bitmap, type Graphics, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';

export function puppetTextureUrl(wing: WingContext, id: string) {
  return id.startsWith('hero-') ? wing.asset('hero-' + id.slice(5)) : wing.asset('foe-' + id.slice(4));
}

/** The file of a print or an emblem, by the name of its slot. */
export function printUrl(wing: WingContext, id: string) {
  if (id === 'title-stage') return wing.asset('title-stage');
  if (id === 'stage-back') return wing.asset('stage-back');
  if (id === 'ending-city') return wing.asset('ending-city');
  if (id === 'cloth') return wing.asset('cloth');
  if (id === 'back-alley') return wing.asset('back-alley');
  if (id === 'back-sky') return wing.asset('back-sky');
  if (id === 'proscenium') return wing.asset('proscenium');
  if (id === 'star-seal') return wing.asset('star-seal');
  if (id === 'wick') return wing.asset('wick');
  if (id.startsWith('place-')) return wing.asset('place-' + id.slice(6));
  return puppetTextureUrl(wing, id);
}

type Lease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const images = new Map<string, { ready: Promise<void>; lease?: Lease }>();

/** Draw the decoded print from the first frame, while Wing attaches the replaceable slot texture. */
export function prepareCurtain(game: PlayGame, wing: WingContext, id: string): Promise<void> {
  const url = printUrl(wing, id);
  if (!url) return Promise.resolve();
  const previous = images.get(url);
  if (previous) return previous.ready;
  const entry: {ready: Promise<void>; lease?: Lease} = {
    ready: game.browser.loadTexture(url).then(lease => { entry.lease = game.scope.use(lease); })
  };
  images.set(url, entry);
  entry.ready.catch(() => images.delete(url));
  return entry.ready;
}

export function curtainPrint(wing: WingContext, id: string, width = W, height = H) {
  const url = printUrl(wing, id), art = url && images.get(url)?.lease;
  return (g: Graphics) => {
    if (!art) return;
    const matrix = { a: width / art.value.width, d: height / art.value.height, b: 0, c: 0, tx: -width/2, ty: -height/2 };
    g.beginBitmapFill(art, matrix, false).drawRect(-width/2, -height/2, width, height).endFill();
  };
}

/** A picture of the set, `width` by `height` about the middle of its mount. A picture that `wing.slot2d` shows breathes as
 * an actor does; a cloth and a carved frame hang still, so they are plain bitmaps of the slot's file. */
export function hangPrint(game: PlayGame, wing: WingContext, id: string, layer: Sprite, width = W, height = H) {
  const mount = game.sprite(undefined, layer), url = printUrl(wing, id);
  const show = () => {
    const art = url && images.get(url)?.lease;
    if (!art || mount.isDisposed) return;
    const print = new Bitmap(art);
    print.scaleX = width / art.value.width; print.scaleY = height / art.value.height;
    print.x = -width / 2; print.y = -height / 2;
    mount.addChild(print);
  };
  if (url && images.get(url)?.lease) show();
  else void prepareCurtain(game, wing, id).then(show);
  return mount;
}
