/**
 * Tells when the player leaves the game and when they are back: a page whose tab is left, or a mini game sent to the
 * background. In a mini game the page is a stand-in that is never hidden; WeChat and Douyin tell it themselves.
 */
import type { Scope } from '@egret/2d';

interface MiniGame {
  onHide?(listener: () => void): void;
  offHide?(listener: () => void): void;
  onShow?(listener: () => void): void;
  offShow?(listener: () => void): void;
}

/**
 * Listens as long as `scope` lasts. With `blur`, the player is also away while another window is in front, where Egret 5
 * held the game too, but not its music.
 */
export function whenAway(scope: Scope, away: () => void, back: () => void = () => {}, { blur = false } = {}): void {
  const { wx, tt } = globalThis as { readonly wx?: MiniGame; readonly tt?: MiniGame },
    host = tt ?? wx;
  let isAway = document.hidden;
  /** Several events may tell of the same thing. */
  const turn = (to: boolean) => (): void => {
      if (isAway === to) return;
      isAway = to;
      (to ? away : back)();
    },
    leave = turn(true),
    come = turn(false),
    changed = (): void => (document.hidden ? leave() : come()),
    ofWindow = Object.entries(blur ? { blur: leave, pagehide: leave, focus: come, pageshow: come } : {});
  document.addEventListener('visibilitychange', changed);
  for (const [type, listener] of ofWindow) window.addEventListener(type, listener);
  host?.onHide?.(leave);
  host?.onShow?.(come);
  scope.use({
    dispose() {
      document.removeEventListener('visibilitychange', changed);
      for (const [type, listener] of ofWindow) window.removeEventListener(type, listener);
      host?.offHide?.(leave);
      host?.offShow?.(come);
    }
  });
}
