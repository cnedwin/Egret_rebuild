// SPDX-License-Identifier: Apache-2.0
/**
 * Lets someone watch while games play by themselves. A command that is given a folder keeps in it a small picture of
 * each game as it looks at the moment, and `now.json`: what was pressed last, and how much of the work is done. None of
 * it is needed for the result, so nothing that goes wrong here stops anything.
 */
import fs from 'node:fs';
import path from 'node:path';

/** A new picture so often, in milliseconds, and as wide as this. */
const EVERY = 600,
  WIDTH = 420,
  /** So many frames one game may be ahead of the other. */
  AHEAD = 48;

/** What a step names, by the words that a player sees. The name of a picture or of a field says nothing to anybody. */
export const wordsSeen = what =>
  typeof what === 'string' ? what : String(what?.text ?? what?.has ?? what?.near ?? '').trim();

/** So many frames a steps file takes, about: what it says that it steps, and some for each press and picture. */
export function framesIn(text) {
  const sum = (pattern, least) =>
    [...text.matchAll(pattern)].reduce((all, [, count]) => all + (Number(count) || least), 0);
  return (
    240 +
    sum(/\.step\((\d*)/g, 1) +
    sum(/\.wait\((\d*)/g, 0) * 0.06 +
    sum(/\.shot\(()/g, 44) +
    sum(/\.(?:tapOn|dragOn|press|until|gone)\(()/g, 24)
  );
}

export function createLive(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const now = {},
    looked = new Map();
  let told = 0,
    touches = 0,
    seen = 0,
    /** A new screen has come up. The next picture of it is kept. */
    fresh = false,
    late,
    /** Several ways may be played at the same time. One of them is shown, until it ends. */
    shown;
  /** The ways that are over, and which games of the others have ended. */
  const ended = new Map(),
    games = new Set();
  const isOver = index => ['old', 'new'].every(name => !games.has(name) || ended.get(index)?.has(name)),
    whole = () => [...ended.keys()].filter(isOver).length;
  const put = (name, bytes) => {
    try {
      const file = path.join(folder, name);
      fs.writeFileSync(`${file}.tmp`, bytes);
      fs.renameSync(`${file}.tmp`, file);
    } catch {
      // Somebody reads it at this moment. The next one follows soon.
    }
  };
  const write = () => {
      late = undefined;
      told = Date.now();
      put('now.json', JSON.stringify(now));
    },
    say = more => {
      Object.assign(now, more);
      // Many things of one moment are told once.
      late ??= setTimeout(write, Math.max(0, told + 150 - Date.now()));
      late.unref();
    };
  /** The way that is played: the number of it, of how many, and how many frames it takes, if that is known. */
  return {
    say,
    found() {
      fresh = true;
    },
    way(index, count, frames) {
      /** How far each game is since both showed the same, for the first time or after the page was loaded anew. */
      const since = new Map();
      return {
        met: (name, at) => void since.set(name, { from: at, at: 0, times: (since.get(name)?.times ?? 0) + 1 }),
        /** What was pressed. */
        did(name, what) {
          if (name !== 'again' && shown === index) say({ did: wordsSeen(what) });
        },
        /** Where a finger went down, as a share of the width and the height. */
        touched(name, at) {
          if (name !== 'again' && shown === index)
            say({ [name === 'new' ? 'touchNew' : 'touchOld']: [++touches, ...at] });
        },
        /** A game has gone on to a frame. `devtools` takes its picture, when the last one is old enough. */
        async moved(name, done, devtools, { width, height }, density) {
          if (name !== 'again') {
            if (shown === undefined) {
              shown = index;
              // What was pressed last belongs to another way, and to another picture.
              if (now.did) say({ did: '' });
            }
            games.add(name);
          }
          const own = since.get(name),
            beside = name === 'old' ? 'new' : 'old',
            other = since.get(beside),
            was = other?.at;
          if (own) own.at = done - own.from;
          // The one that is ahead waits a moment for the other. It gives up soon, as the other may have stopped.
          const tooFar = () =>
            shown === index && name !== 'again' && own?.times === other?.times && own?.at - other?.at > AHEAD;
          for (let waited = 0; tooFar() && waited < 2000; waited += 25) await new Promise(go => setTimeout(go, 25));
          if (tooFar() && other.at === was) since.delete(beside);
          if (name === 'again' || shown !== index) return;
          // A new screen is taken right away. A moment later it may be gone.
          if (!fresh && Date.now() - (looked.get(name) ?? 0) < EVERY) return;
          looked.set(name, Date.now());
          if (frames && (name === 'new' || !looked.has('new')))
            say({ part: Math.max(now.part ?? 0, (whole() + Math.min(0.97, done / Math.max(1, frames))) / count) });
          const clip = { x: 0, y: 0, width, height, scale: Math.min(1, WIDTH / (width * density)) };
          await devtools
            .send('Page.captureScreenshot', { format: 'jpeg', quality: 72, optimizeForSpeed: true, clip })
            .then(({ data }) => {
              const bytes = Buffer.from(data, 'base64');
              put(`${name}.jpg`, bytes);
              if (fresh) {
                fresh = false;
                put(`seen-${++seen}.jpg`, bytes);
                say({ seen });
              }
              say({ [name]: Date.now(), size: [width, height] });
            })
            .catch(() => {});
        },
        over(name) {
          since.delete(name);
          // What was found last and is gone by now has no picture. The next page would give it one of its own.
          fresh = false;
          ended.set(index, (ended.get(index) ?? new Set()).add(name));
          if (shown === index && name !== 'again' && isOver(index)) shown = undefined;
        }
      };
    }
  };
}

/**
 * How many seconds several ways take yet, of which some are played at the same time. `loads` says how much each of them
 * is, and nothing where nobody knows. What is over tells how fast this computer is, and a way that goes on counts half.
 */
export function createForecast(loads, clock = Date.now) {
  const sumOf = list => list.reduce((sum, one) => sum + one, 0),
    known = loads.filter(Boolean),
    sizes = loads.map(one => one || (known.length ? sumOf(known) / known.length : 1)),
    whole = sumOf(sizes),
    began = clock(),
    open = new Set();
  let over = 0;
  return {
    /** Nothing before the first way is over. */
    begins(index) {
      const past = over + sumOf([...open].map(one => sizes[one] / 2));
      open.add(index);
      return over ? ((clock() - began) / 1000) * (whole / past - 1) : undefined;
    },
    ends(index) {
      open.delete(index);
      over += sizes[index];
    }
  };
}
