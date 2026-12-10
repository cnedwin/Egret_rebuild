// SPDX-License-Identifier: Apache-2.0
// Keeping the screen awake while a game is watched more than touched: an idle game, a replay, a long scene. The page
// asks for the screen wake lock. A browser lets the lock go when the page is hidden, so it is asked for again when
// the page is shown. What came of it is read, never thrown: a page without the lock, or a refusal, leaves the game
// running as it was, with a screen that dims as the system decides.
import { EgretError } from '@egret/runtime';

/**
 * What keeping the screen awake has come to. `'off'` while it is not asked for. `'pending'` while the platform has not
 * answered, or, for a page just shown again, has yet to be asked again. `'held'` while the platform keeps the screen
 * awake. `'hidden'` while the page is hidden, where no platform keeps it; it is asked for again when the page is shown.
 * `'denied'` when the platform refused it, or took it back while the page was shown; it is asked for again when the
 * page is shown again or the game asks again. `'unavailable'` where the page has no way to keep the screen awake.
 */
export type BrowserWakeLockStatus = 'off' | 'pending' | 'held' | 'hidden' | 'denied' | 'unavailable';

/** The page whose screen is kept awake. The global `document` and `navigator` unless given, as for another frame. */
export interface BrowserWakeLockOptions {
  /** Whether the page is shown, and the `visibilitychange` events that say when that changes. */
  readonly document?: {
    readonly visibilityState: string;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  };
  /** Its `wakeLock`, as `navigator.wakeLock` gives it. A navigator without one cannot keep the screen awake. */
  readonly navigator?: {
    readonly wakeLock?: {
      request(type: 'screen'): Promise<{
        readonly released: boolean;
        release(): Promise<void>;
        addEventListener(type: 'release', listener: () => void): void;
        removeEventListener(type: 'release', listener: () => void): void;
      }>;
    };
  };
}

/** The screen kept awake while asked: `keepAwake(true)` asks, `keepAwake(false)` lets it go, `dispose` ends it. */
export interface BrowserWakeLock {
  /**
   * Keeps the screen from dimming and locking while `on` is true. The request is made within the call, so a call from
   * a tap is made within the tap. The promise gives `status` once the platform has answered, and is never rejected. A
   * call that changes nothing asks nothing: while the lock is held or asked for, asking again only waits for it.
   */
  keepAwake(on: boolean): Promise<BrowserWakeLockStatus>;
  /** What keeping the screen awake has come to now. */
  readonly status: BrowserWakeLockStatus;
  /** Lets the screen go and stops following the page. Afterwards `status` is `'off'` and `keepAwake` asks nothing. */
  dispose(): void;
}

type WakePage = NonNullable<BrowserWakeLockOptions['document']>;
type WakeHost = NonNullable<NonNullable<BrowserWakeLockOptions['navigator']>['wakeLock']>;
type WakeSentinel = Awaited<ReturnType<WakeHost['request']>>;

const invalid = (why: string): EgretError => new EgretError('OPTIONS_INVALID', { cause: new TypeError(why) });
const isObject = (value: unknown): value is object => value !== null && typeof value === 'object';

/** Lets a lock go. The answer of its release is not waited for: a lock that is already gone is gone. */
function letGo(sentinel: WakeSentinel): void {
  try {
    void Promise.resolve(sentinel.release()).catch(() => undefined);
  } catch {
    // What would not release cannot be held by this page either.
  }
}

/**
 * Keeps a page's screen awake while it is asked to: for an idle game, a replay or a long scene that the player watches
 * without touching. See `keepAwake` of `@egret/engine/play` for a game of `play`.
 */
export function createBrowserWakeLock(options: BrowserWakeLockOptions = {}): BrowserWakeLock {
  if (!isObject(options)) throw invalid('the options of a wake lock are an object');
  const page = options.document ?? (globalThis as { readonly document?: WakePage }).document;
  if (
    page !== undefined &&
    (!isObject(page) || typeof page.addEventListener !== 'function' || typeof page.removeEventListener !== 'function')
  )
    throw invalid('document has addEventListener and removeEventListener');
  const navigator =
    options.navigator ?? (globalThis as { readonly navigator?: BrowserWakeLockOptions['navigator'] }).navigator;
  if (navigator !== undefined && !isObject(navigator)) throw invalid('navigator is an object');
  let host: WakeHost | undefined;
  try {
    const found = navigator?.wakeLock;
    host = isObject(found) && typeof found.request === 'function' ? found : undefined;
  } catch {
    host = undefined;
  }
  // A wake lock belongs to a page: without one to follow there is nothing to keep awake.
  if (page === undefined) host = undefined;

  let wanted = false,
    disposed = false,
    following = false,
    // The platform refused the last request, or took the lock back, while the page was shown.
    refused = false,
    held: { readonly sentinel: WakeSentinel; readonly stop: () => void } | undefined,
    asking: Promise<BrowserWakeLockStatus> | undefined;
  const hidden = (): boolean => page?.visibilityState === 'hidden';
  const holding = (): boolean => held !== undefined && held.sentinel.released !== true;
  const status = (): BrowserWakeLockStatus => {
    if (disposed || !wanted) return 'off';
    if (host === undefined) return 'unavailable';
    // Read first: a listener of the page that runs before this lock's own, as the page is hidden, finds the page
    // hidden while the lock it holds is not yet let go.
    if (hidden()) return 'hidden';
    if (holding()) return 'held';
    if (asking !== undefined) return 'pending';
    // A lock still kept here but released was taken back without telling. Otherwise, with nothing refused, the page
    // was hidden and is shown again, and is asked for again by its own `visibilitychange` listener in this same event:
    // a listener of the page that runs before it reads that it is about to be asked, not that it was refused.
    return refused || held !== undefined ? 'denied' : 'pending';
  };
  // A lock forgotten is no longer watched: a release it tells after this is not this page's news.
  const forget = (): WakeSentinel | undefined => {
    const was = held;
    held = undefined;
    was?.stop();
    return was?.sentinel;
  };
  const release = (): void => {
    const sentinel = forget();
    if (sentinel !== undefined) letGo(sentinel);
  };
  const keep = (sentinel: WakeSentinel): void => {
    // Taken back by the platform: by a browser when the page is hidden, or by the system while it is shown.
    const gone = (): void => {
      if (held?.sentinel !== sentinel) return;
      refused = !hidden();
      forget();
    };
    let watched = false;
    try {
      sentinel.addEventListener('release', gone);
      watched = true;
    } catch {
      // A lock that cannot tell of its release is still read through `released`.
    }
    held = {
      sentinel,
      stop: () => {
        if (watched)
          try {
            sentinel.removeEventListener('release', gone);
          } catch {
            // Nothing more is wanted of it.
          }
      }
    };
  };
  const ask = (): Promise<BrowserWakeLockStatus> => {
    if (asking !== undefined) return asking;
    const wake = host;
    if (wake === undefined) return Promise.resolve(status());
    refused = false;
    let answer: Promise<WakeSentinel>;
    try {
      answer = Promise.resolve(wake.request('screen'));
    } catch (cause) {
      answer = Promise.reject(cause);
    }
    const settled = answer.then(
      sentinel => {
        asking = undefined;
        if (!isObject(sentinel) || typeof sentinel.release !== 'function' || sentinel.released === true) {
          // A refusal to a hidden page is not one: it is asked again when the page is shown.
          refused = !hidden();
          return status();
        }
        // Let go at once when it is no longer wanted, or came to a page that is now hidden.
        if (disposed || !wanted || hidden() || holding()) letGo(sentinel);
        else keep(sentinel);
        return status();
      },
      () => {
        asking = undefined;
        refused = !hidden();
        return status();
      }
    );
    asking = settled;
    return settled;
  };
  const visibilityChanged = (): void => {
    if (disposed || !wanted) return;
    if (hidden()) {
      // A hidden page holds no lock, whichever host it is on; it is asked for again when the page is shown.
      refused = false;
      release();
      return;
    }
    if (holding() || asking !== undefined) return;
    forget();
    void ask();
  };
  const follow = (on: boolean): void => {
    if (on === following || page === undefined) return;
    following = on;
    if (on) page.addEventListener('visibilitychange', visibilityChanged);
    else page.removeEventListener('visibilitychange', visibilityChanged);
  };

  return Object.freeze({
    keepAwake(on: boolean): Promise<BrowserWakeLockStatus> {
      if (typeof on !== 'boolean') throw invalid('keepAwake takes true or false');
      if (disposed) return Promise.resolve<BrowserWakeLockStatus>('off');
      wanted = on;
      if (!on || host === undefined) {
        follow(false);
        release();
        return Promise.resolve(status());
      }
      follow(true);
      if (holding()) return Promise.resolve(status());
      if (asking !== undefined) return asking;
      forget();
      if (!hidden()) return ask();
      // Asked for while hidden: asked of the platform when the page is shown.
      refused = false;
      return Promise.resolve(status());
    },
    get status() {
      return status();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      wanted = false;
      follow(false);
      release();
    }
  });
}
