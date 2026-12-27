import { Bitmap, copyImageData2DPixels, type Graphics, type PlayGame, type Sprite } from '@egret/2d';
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
export class LeftStage extends Error {}
export class MissingStageTexture extends Error {}

/** A texture used by one level. The browser owns the lease, so the scene only releases it. */
export async function stageTexture(game: PlayGame, wing: WingContext, url: string | null) {
  if (url === null || url === '') throw new MissingStageTexture('舞台所需的素材槽未绑定文件');
  const scene = wing.scenes.scope;
  const lease = await game.browser.loadTexture(url);
  if (scene.signal.aborted || wing.scenes.current !== 'level') {
    lease.release();
    throw new LeftStage();
  }
  scene.use({ dispose: () => lease.release() });
  return lease;
}

interface Print { ready: Promise<void>; lease?: Lease; scenery: boolean }
const images = new Map<string, Print>();

/** The painted cloths that one scene alone hangs: its place, what lies behind it, and the city of the ending. */
const scenery = (id: string) => id.startsWith('place-') || ['stage-back', 'back-sky', 'back-alley', 'ending-city'].includes(id);

/** Draw the decoded print from the first frame, while Wing attaches the replaceable slot texture. */
export function prepareCurtain(game: PlayGame, wing: WingContext, id: string): Promise<void> {
  const url = printUrl(wing, id);
  if (!url) return Promise.resolve();
  const previous = images.get(url);
  if (previous) return previous.ready;
  const entry: Print = {
    scenery: scenery(id), ready: game.browser.loadTexture(url).then(lease => { entry.lease = game.scope.use(lease); })
  };
  images.set(url, entry);
  entry.ready.catch(() => images.delete(url));
  return entry.ready;
}

/** Takes down the cloths of the last scene and prepares the next. Together they are 32 MiB of pixels, and all the
 * pictures of an installed game may hold 48 MiB at once, so no more than one scene keeps its own. */
export function changeSet(game: PlayGame, wing: WingContext, id: string): Promise<void> {
  const next = printUrl(wing, id);
  for (const [url, entry] of [...images]) {
    if (!entry.scenery || url === next) continue;
    images.delete(url);
    void entry.ready.then(() => entry.lease?.release(), () => {});
  }
  return prepareCurtain(game, wing, id);
}

/** A print that has been prepared. */
export function preparedPrint(wing: WingContext, id: string) {
  const url = printUrl(wing, id);
  return url ? images.get(url)?.lease : undefined;
}

/** The size of a print on the playbill, in pixels: twice its card, for the finest screens. */
const smallWide = 400, smallHigh = 225, small = new Map<string, Promise<Lease>>();
let lastSmall: Promise<unknown> = Promise.resolve();

/** A print of a scene for the playbill. Nine places are on view there at once, so each is read, made small and let go,
 * one after another: they take 3 MiB in place of 27. */
export function smallPrint(game: PlayGame, wing: WingContext, id: string): Promise<Lease | undefined> {
  const url = printUrl(wing, id);
  if (!url) return Promise.resolve(undefined);
  let print = small.get(url);
  if (!print) {
    const shrink = () => makeSmall(game, url);
    print = lastSmall.then(shrink, shrink);
    small.set(url, print);
    lastSmall = print;
    print.catch(() => small.delete(url));
  }
  return print;
}

async function makeSmall(game: PlayGame, url: string): Promise<Lease> {
  const whole = await game.browser.loadTexture(url), { width, height } = whole.value;
  // A compressed picture has no pixels to read, and is small in memory as it is.
  if (whole.value.compressedImageData) return game.scope.use(whole);
  try {
    const from = copyImageData2DPixels(whole.value.imageData), to = new Uint8Array(smallWide * smallHigh * 4);
    // Each pixel is the mean of four points, spread over the part of the picture that it covers.
    const column = Array.from({ length: 2 * smallWide }, (_, i) => Math.floor((i + .5) * width / 2 / smallWide) * 4);
    const row = Array.from({ length: 2 * smallHigh }, (_, i) => Math.floor((i + .5) * height / 2 / smallHigh) * width * 4);
    for (let y = 0, at = 0; y < smallHigh; y++) {
      const upper = row[2 * y], lower = row[2 * y + 1];
      for (let x = 0; x < smallWide; x++) {
        const left = column[2 * x], right = column[2 * x + 1];
        for (let c = 0; c < 4; c++) {
          to[at++] = (from[upper + left + c] + from[upper + right + c] + from[lower + left + c] + from[lower + right + c]) / 4;
        }
      }
    }
    return game.scope.use(await game.browser.textureFromPixels(smallWide, smallHigh, to));
  } finally {
    whole.release();
  }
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
  // A picture that cannot be read leaves its place empty, and the scene goes on.
  else void prepareCurtain(game, wing, id).then(show, () => {});
  return mount;
}
