// SPDX-License-Identifier: Apache-2.0
/** The part of a frame's time that Egret 7 may take. More leaves a phone too little for the game itself. */
const SHARE = 0.6;
/** Frame rates the time is reckoned for. A page that is busy for longer is slow to answer a touch. */
const LEAST_RATE = 30,
  MOST_RATE = 60;
/** The classic renderer takes over after this many slow frames that took this many milliseconds more than that. */
const FRAMES = 5,
  EXCESS = 200;
/** Frames from one look at the stage to the next. */
const LOOK = 30;
/**
 * Where Egret 7 is slow again within this many frames of going on, it rests twice as long as the last time until the
 * stage is looked at, and this many frames at the most.
 */
const SOON = 600,
  LONGEST = 3600;

/**
 * Tells when the project's own renderer should show the stage because Egret 7 takes too long. A filter over the whole
 * stage in which something moves is read back from the classic renderer in every frame, and a large drawing that
 * changes is painted in every frame. On a phone that may take longer than a frame lasts, while the classic renderer
 * shows the same pixels straight from the graphics card. Now and then the stage is looked at without drawing it, and
 * once it is quiet Egret 7 goes on. `frameRate` gives the frames a second that the game asks for.
 */
export function createPace(frameRate = () => MOST_RATE) {
  let resting = false,
    slow = 0,
    excess = 0,
    spent = 0,
    count = 0,
    since = SOON,
    rest = LOOK,
    left = 0,
    seen = false;
  /** Milliseconds a frame may take. */
  const allowed = () => (SHARE * 1000) / Math.min(Math.max(frameRate() || MOST_RATE, LEAST_RATE), MOST_RATE);

  return {
    /** Whether the classic renderer shows the stage for now. */
    get resting() {
      return resting;
    },
    /** Tells of a frame that Egret 7 showed: the milliseconds it took, and how many pixels were painted or read back. */
    took(ms, pixels) {
      const most = allowed();
      since++;
      excess = Math.max(excess + ms - most, 0);
      if (excess === 0) slow = spent = count = 0;
      if (ms <= most) return;
      slow++;
      spent += ms;
      count += pixels;
      if (slow < FRAMES || excess < EXCESS) return;
      resting = true;
      seen = false;
      left = rest = since < SOON ? Math.min(rest * 2, LONGEST) : LOOK;
    },
    /** Tells of a frame the classic renderer is about to show. Returns whether to look at the stage first. */
    due() {
      return --left <= 0;
    },
    /**
     * Tells what a look found: the milliseconds it took to walk the stage, and how many pixels changed since the last
     * look. It takes two frames that follow each other to see what changes.
     */
    looked(ms, pixels) {
      seen = !seen;
      if (seen) return;
      // To show what was walked takes about as long again.
      if (ms * 2 + (spent / Math.max(count, 1)) * pixels >= allowed()) left = LOOK;
      else {
        resting = false;
        slow = excess = spent = count = since = 0;
      }
    }
  };
}

/** Counts what changes from one look at the stage to the next. */
export function createLook(same) {
  const last = new WeakMap();
  let looking = false,
    changed = 0;
  return {
    get on() {
      return looking;
    },
    begin() {
      looking = true;
      changed = 0;
    },
    /** Ends a look and returns how many pixels are not as they were in the last one. */
    end() {
      looking = false;
      return changed;
    },
    /** Something of that many pixels that is drawn from `now`. */
    see(subject, now, pixels) {
      const before = last.get(subject);
      last.set(subject, now);
      if (before === undefined || !same(before, now)) changed += pixels;
    }
  };
}

/** For so long a frame may wait for the device before it counts as one that Egret 7 could not draw. */
const LONGEST_WAIT_MS = 600;
/**
 * Tells of a frame that the engine did not draw whether it is only late: large pictures are still on their way, or the
 * device has not given earlier frames back. Such a frame is drawn a moment later. One that was refused for what is in it,
 * or for a device that is lost, is not. `before` is what `refusedOf` gave before that frame.
 */
export function createPatience(now = () => performance.now()) {
  let since;
  return {
    refusedOf: game => game.getFrameUsage?.().refusedFrames ?? 0,
    isLate(game, before) {
      const state = game.host.getSessionStatus?.().state ?? 'ready';
      if (state !== 'ready' || this.refusedOf(game) !== before) return false;
      since ??= now();
      return now() - since < LONGEST_WAIT_MS;
    },
    /** A frame was drawn, or given up: the next one may wait as long again. */
    done() {
      since = undefined;
    }
  };
}
