// SPDX-License-Identifier: Apache-2.0
/**
 * Brings the games of a comparison to the same moment of a scene. One of them may load a scene in more frames than the
 * other. From then on everything that moves in it would be some frames apart, however well it was written anew.
 */

/** As long as a screen shows one frame, in milliseconds. */
export const FRAME_MS = 1000 / 60;

/**
 * Runs before the scripts of a page and after `controlPage`. It keeps since which frame each text has been on the stage,
 * in a game of Egret 5 as in one of Egret 7. A list may show other words with the same objects, so it goes by the words.
 *
 * A game of 30 frames a second goes on in every other picture of the screen. What came just before it did is a picture
 * further than what came just after, although both stand there equally long.
 */
export function keepAges() {
  let since = new Map(),
    frame = 0,
    /** How many pictures ago the game went on, by its own clock or by what Egret 5 calls in each of its frames. */
    beat = 0,
    pictures = 1,
    time,
    isOn = false,
    listener;
  const hasGoneOn = game => {
    if (game) {
      const before = time;
      ({ time } = game);
      return time !== before;
    }
    if (!listener && window.egret?.DisplayObject) {
      listener = new window.egret.DisplayObject();
      listener.addEventListener('enterFrame', () => void (isOn = true), null);
    }
    const was = isOn;
    isOn = false;
    return was;
  };
  const childrenOf = node =>
    node.$children ?? Array.from({ length: node.numChildren ?? 0 }, (_, index) => node.getChildAt(index));
  const stageNow = () => {
    const player = document.querySelector('.egret-player')?.['egret-player'],
      stage = player?.stage ?? player?.player?.stage;
    if (stage) return stage;
    let node = window.__wingController?.runtime?.rawGame?.ui;
    while (node?.parent) node = node.parent;
    return node;
  };
  /** The size of the stage, and where it lies in the page: left, top, width and height. */
  const frameNow = () => {
    const game = window.__wingController?.runtime?.rawGame,
      stage = game ? undefined : stageNow(),
      canvas = game?.canvas ?? document.querySelector('.egret-player canvas');
    if (!canvas || !(game ?? stage)) return undefined;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return {
      stage: game ? [game.screen.width, game.screen.height] : [stage.stageWidth, stage.stageHeight],
      view: [left, top, width, height]
    };
  };
  window.__compare.after.push(() => {
    frame++;
    const game = window.__wingController?.runtime?.rawGame,
      now = new Map(),
      stage = stageNow();
    pictures = Math.max(1, Math.round(60 / (game?.frameRate ?? stage?.frameRate ?? 60)));
    beat = hasGoneOn(game) ? 0 : Math.min(beat + 1, pictures - 1);
    const fresh = frame - (pictures - 1 - beat),
      // The stage of Egret 5 itself warns when it is asked whether it is visible.
      nodes = stage ? [...childrenOf(stage)] : [];
    while (nodes.length) {
      const node = nodes.pop();
      if (node.visible === false) continue;
      const { text } = node,
        words = Array.isArray(text) ? text.map(run => run.text).join('') : text;
      if (words !== '' && ['string', 'number'].includes(typeof words))
        now.set(String(words), since.get(String(words)) ?? fresh);
      nodes.push(...childrenOf(node));
    }
    since = now;
  });
  window.__moment = () => ({
    ...{ now: performance.now(), frame: frameNow() },
    ...{ rest: window.__compare.rest, random: window.__compare.random, day: window.__compare.day },
    pictures,
    ages: [...since].map(([words, first]) => [words, frame - first])
  });
}

/** The clock and the chance of a page, its stage, and every text on that with the frames that it has been there. */
export function momentOf() {
  return window.__moment?.() ?? null;
}

/**
 * From here on a page goes on like the one that this is from: its frames last as long, chance gives it the same numbers,
 * and with a `day` it has that time of day. Many a game takes its chance from the time.
 */
export function keepPace({ rest, random, day }) {
  const clock = window.__compare;
  if (day !== undefined) clock.setDay(day);
  if (rest !== undefined) clock.rest = rest;
  if (random !== undefined) clock.random = random;
}

/** So many texts have to agree on how far two games are apart, and at least half of those that came. */
const LEAST = 3,
  /** Whoever is more frames behind than this does something else, and waiting does not help. */
  MOST = 300;

/** Whether a text came to the stage of a game after the last meeting. */
const isFresh = ({ since, known }, words, age) => age < since || !known.has(words);

/**
 * By how many frames `other` is further in its scene than `first`, the original. What came to the stage since they last
 * met tells it, and nothing does where too few texts came or where they do not agree. `ages` are those of `momentOf`,
 * `since` the frames since the last meeting, and `known` the texts that stood on the stage then.
 *
 * A game of 30 frames a second has two `pictures` for each. A row that comes to a list in the first of them is a picture
 * older than one that the original shows with the second. It is not further for that: both went so many frames.
 */
export function lagOf(first, other) {
  const its = new Map(other.ages),
    votes = new Map();
  let all = 0;
  for (const [words, age] of first.ages) {
    const own = its.get(words);
    if (own === undefined) continue;
    const [isNew, isNewThere] = [isFresh(first, words, age), isFresh(other, words, own)];
    if (!isNew && !isNewThere) continue;
    // It stood in both games. One of them took it away for a moment and put it back.
    if (isNew !== isNewThere && first.known.has(words) && other.known.has(words)) continue;
    all++;
    votes.set(own - age, (votes.get(own - age) ?? 0) + 1);
  }
  const [lag, count] = [...votes].sort((one, two) => two[1] - one[1])[0] ?? [0, 0],
    went = other.since - first.since;
  if (count < LEAST || count * 2 < all || Math.abs(lag) > MOST) return undefined;
  return Math.abs(lag - went) < (first.pictures ?? 1) ? went : lag;
}

/**
 * How many frames `other` may go before it is further in its scene than `first`. As long as the texts of the scene have
 * not come, it is so many as it certainly takes until most of them are as old as there.
 */
export function wayTo(first, other) {
  const lag = lagOf(first, other);
  if (lag !== undefined) return Math.max(0, -lag);
  const its = new Map(other.ages),
    ways = first.ages
      .filter(one => isFresh(first, ...one))
      .map(([words, age]) => (its.has(words) && isFresh(other, words, its.get(words)) ? age - its.get(words) : age))
      .sort((one, two) => one - two);
  return ways.length < LEAST ? Infinity : Math.max(1, ways[(ways.length - 1) >> 1]);
}

/**
 * The course of a game along a way: how many frames it went from each place of the steps to the next one, and by which
 * time of day and which chance it went on there. A comparison leads the new game beside the original. A later version of
 * it has no original beside it, and goes the noted course once more: otherwise chance would bring something else to where
 * the steps press. Steps that are not `isSame` as then may ask for more frames than the course had. They keep to its time
 * and chance alone.
 *
 * A button may have got another name since. The steps press it by the name that it has in each version, so where the
 * course has the same act at its next place, an earlier version is at that place.
 */
export function createCourse({ places = [], isSame = true } = {}) {
  const known = new Map(places.map((one, n) => [one[0], n])),
    actOf = at => at.split(' ', 1)[0];
  let next = 0,
    from = 0,
    /** Where the course stood before something of another name was taken for its next place. */
    taken,
    /** Whether the game came to where the course never was. Nothing tells how far it is from there to the next place. */
    isAstray = false;
  const wayTo = (n, frames) => (isSame && places[n] ? Math.max(0, from + places[n][1] - frames) : undefined);
  return {
    /** How many frames there are to go until the next place for one that has gone `frames` in all. */
    left: frames => (isAstray ? undefined : wayTo(next, frames)) ?? Infinity,
    /** Comes to a place after `frames` in all. Answers with the frames that it still has to go there. */
    comes(at, frames) {
      if (!known.has(at) && places[next] && actOf(places[next][0]) === actOf(at)) {
        known.set(at, next);
        taken = { next, from };
        // It was something that only this version has: here comes the place itself.
      } else if (taken && at === places[taken.next][0]) ({ next, from } = taken);
      const n = known.get(at) ?? -1;
      isAstray = n < 0;
      if (n < next) return 0;
      const lacks = (n === next && wayTo(n, frames)) || 0;
      next = n + 1;
      from = frames + lacks;
      return lacks;
    },
    /** What a game goes on with at a place, or nothing where the course does not know it. */
    goesOn(at) {
      const [, , day, random] = places[known.get(at)] ?? [];
      return day === undefined ? undefined : { rest: undefined, day, random };
    }
  };
}

/** Nobody waits longer than so many milliseconds for the others, whatever became of them. */
const PATIENCE = 60_000;

/**
 * Where the sides of a comparison meet, the original first in `names`. The original goes its own way, frame by frame as
 * when its steps were found: a game in which things fall by time and chance would be another one after a single frame
 * more. The others are brought to where it is. They go no further than that between two places of the steps, and make up
 * at a place for what they lack.
 *
 * Steps may go another way in one of the games. Then nobody is held up: whoever is behind goes on, and whoever is ahead
 * waits.
 */
export function createMeetingPoint(names, patience = PATIENCE) {
  const [original] = names,
    here = new Map(),
    gone = new Set(),
    last = new Map(names.map(name => [name, { frames: -Infinity, known: new Set(), passed: new Set() }]));
  /** The frames of the original so far, and those who wait for news of it. */
  let went = 0,
    waiting = [];
  const stir = () => {
    const all = waiting;
    waiting = [];
    for (const go of all) go();
  };
  const news = () =>
    new Promise(go => {
      const alarm = setTimeout(go, patience, false);
      alarm.unref?.();
      waiting.push(() => {
        clearTimeout(alarm);
        go(true);
      });
    });
  const sceneOf = ({ name, ages, frames, pictures }) => ({
    ...{ ages, pictures },
    since: frames - last.get(name).frames,
    known: last.get(name).known
  });
  /** The frames since the last meeting. */
  const goneBy = ({ name, frames }) => frames - Math.max(0, last.get(name).frames);
  const letGo = (sides, lags = []) => {
    const waits = sides.map((_, n) => Math.max(0, -(lags[n] ?? 0))),
      clocks = sides.map(({ now }, n) => now + waits[n] * FRAME_MS);
    sides.forEach(({ name, at, frames, ages, alarm, go }, n) => {
      const { passed } = last.get(name);
      clearTimeout(alarm);
      here.delete(name);
      last.set(name, {
        ...{ frames: frames + waits[n], known: new Set(ages.map(([words]) => words)), passed: passed.add(at) }
      });
      go({
        ...{ wait: waits[n], lag: lags[n], frame: sides[0].frame },
        ...{ rest: sides[0].rest, random: sides[0].random, day: sides[0].day },
        ahead: clocks.map(clock => Math.round((clock - clocks[n]) / FRAME_MS))
      });
    });
  };
  const look = () => {
    const sides = names.filter(name => !gone.has(name)).map(name => here.get(name));
    if (!sides.length || sides.includes(undefined)) return;
    const [lead] = sides,
      elsewhere = sides.filter(one => one.at !== lead.at),
      behind = elsewhere.filter(one => last.get(lead.name).passed.has(one.at));
    if (behind.length) return letGo(behind);
    const together = sides.filter(one => one.at === lead.at),
      [first, ...others] = together.map(sceneOf);
    // Where too few texts tell it, the others lack what the original went beyond its steps.
    const lagIn = one => Math.max(-Math.max(0, lead.more ?? 0), Math.min(0, goneBy(one) - goneBy(lead))) || undefined;
    letGo(together, [0, ...others.map((other, n) => lagOf(first, other) ?? lagIn(together[n + 1]))]);
    letGo(elsewhere.filter(one => !last.get(one.name).passed.has(lead.at)));
  };
  return {
    /**
     * `at` says which place of the steps this is, and `taken` how many frames the steps have been busy with it. Answers
     * with the frames that this side has to `wait`, what it takes over after that (the `rest` of the clock, the `random`
     * numbers and the time of `day`), the `frame` in which the original shows its stage, and by how many frames the clock
     * of each side that is here is then `ahead` of its own, in the order of `names`. `lag` tells how far it was from the
     * original: one that is further can only go less from here on.
     */
    meet: (name, given) =>
      new Promise(go => {
        const alarm = setTimeout(() => letGo([here.get(name)]), patience);
        alarm.unref?.();
        here.set(name, { name, ...given, alarm, go });
        look();
        stir();
      }),
    /** The original has gone so many frames in all. */
    goes(frames) {
      went = frames;
      stir();
    },
    /** Whether the original waits at this place of the steps. */
    isAt: at => here.get(original)?.at === at,
    /**
     * How many frames `name`, which has gone `frames` in all, may go on. Where the original is at its next place, that is
     * until it is as far in the scene as the original was when its steps came there, or with `isThere` as it is now. Until
     * then the others stay well behind it. `tell` gives the ages of the texts on the stage of `name`.
     */
    async wayOf(name, frames, tell, isThere = false) {
      for (;;) {
        const first = here.get(original),
          own = last.get(name);
        if (gone.has(original) || own.passed.has(first?.at)) return Infinity;
        if (first) {
          const { ages, since, known, pictures } = sceneOf(first),
            taken = isThere ? 0 : (first.taken ?? 0),
            before = ages.filter(([, age]) => age >= taken).map(([words, age]) => [words, age - taken]);
          const way = wayTo(
            { ages: before, since: since - taken, known, pictures },
            sceneOf({ name, frames, ages: await tell() })
          );
          // Where too few texts tell it, the others leave out what the original left out of its steps.
          return way === Infinity && first.more < 0 ? Math.max(0, goneBy(first) - goneBy({ name, frames })) : way;
        }
        const [its, mine] = [last.get(original), own].map(one => Math.max(0, one.frames)),
          free = went - its - (frames - mine) - MOST;
        if (free > 0 && !isThere) return free;
        if (!(await news())) return Infinity;
      }
    },
    /** Its steps have ended, and nobody waits for it any longer. */
    leave(name) {
      clearTimeout(here.get(name)?.alarm);
      here.delete(name);
      gone.add(name);
      look();
      stir();
    }
  };
}
