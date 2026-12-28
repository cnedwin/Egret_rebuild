/**
 * Reads the files of the game, and asks again for what does not come. The network of a phone may be gone for a moment, and
 * a game that gives up then stays at its first screen for ever.
 */
import type { AssetLease, PlayGame, SkinUi, Texture } from '@egret/2d';

/** How many milliseconds it waits each time before it asks again: a quarter of a minute in all. */
const PAUSES = [0, 500, 1500, 3000, 5000, 5000];
/** What a server says when it may do better in a moment. */
const mayCome = (status: number): boolean => status >= 500 || status === 408 || status === 429;
/**
 * Whether it was only for the moment. When the line is cut, `fetch` says so with a `TypeError`. The engine begins its words
 * with what the server answered. Whoever called them hands both on as the cause.
 */
function mayPass(error: any): boolean {
  if (error instanceof TypeError || mayCome(Number(/^(\d{3}) /.exec(error?.message)?.[1]))) return true;
  return [error?.cause, ...(error?.errors ?? [])].some(one => one !== undefined && mayPass(one));
}
/**
 * Whether what does not come at once never will. An installed game has its files with it, and reaches the servers that its
 * package lists: `onLine` says there for good whether it lists any.
 */
const isSettled = (url = ''): boolean =>
  (globalThis as { readonly __WING_NATIVE__?: boolean }).__WING_NATIVE__ === true &&
  !(globalThis.navigator?.onLine && /^https?:/i.test(url));
const wait = (milliseconds: number): Promise<void> => new Promise(next => setTimeout(next, milliseconds));

/** Asks until it comes, a little later each time, as long as what went wrong `isWorth` that. */
async function patiently<Value>(ask: () => Promise<Value>, isWorth: (error: unknown) => boolean = mayPass): Promise<Value> {
  for (const pause of PAUSES) {
    try {
      return await ask();
    } catch (error) {
      if (!isWorth(error)) throw error;
    }
    await wait(pause);
    // As long as the phone itself knows of no network, there is nobody to ask.
    while (globalThis.navigator?.onLine === false && !isSettled()) await wait(500);
  }
  return ask();
}

interface Kinds {
  arrayBuffer: ArrayBuffer;
  json: any;
  text: string;
}
/** A file, read to its end: `await readFile(url, 'json')`. */
export function readFile<As extends keyof Kinds>(url: string, as: As): Promise<Kinds[As]> {
  let status: number | undefined;
  return patiently(
    async () => {
      status = undefined;
      const reply = await fetch(url);
      ({ status } = reply);
      if (!reply.ok) throw new Error(`${url} answers ${status}`);
      return (await reply[as]()) as Kinds[As];
    },
    error => !isSettled(url) && (status === undefined || mayCome(status) || mayPass(error))
  );
}
/** A picture that belongs to a file of the game: the page of a skeleton or of a font. */
export const readPicture = (game: PlayGame, url: string): Promise<AssetLease<Texture>> => patiently(() => game.browser.loadTexture(url), error => !isSettled(url) && mayPass(error));

/**
 * Has `ui.load`, and the pictures that an interface loads by itself, wait as well. The engine asks for each three times
 * more, but all at once, and a moment without a network outlasts that.
 */
export function loadPatiently({ pictures }: SkinUi): void {
  const { load, loadFonts } = pictures;
  pictures.load = (names, came) => {
    const all = [...names];
    return patiently(() => {
      // It tells of every picture the first time, and of those that did not come as well. A loading bar counts them.
      const told = came;
      came = undefined;
      return load.call(pictures, all, told);
    });
  };
  pictures.loadFonts = async (names, came) => {
    const all = [...new Set(names)].map(async name => {
      await patiently(() => loadFonts.call(pictures, [name]));
      came?.();
    });
    await Promise.all(all);
  };
}
