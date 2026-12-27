// SPDX-License-Identifier: Apache-2.0
/**
 * Finds the ways through a classic game by itself, and writes each down as a steps file. It presses everything that can
 * be pressed on every screen it comes to, once, and goes back to a screen where something is left. Games run on a clock
 * of their own here, so a way that was found once can be gone again. The steps name things by what a player sees, so
 * they also play the game that is written anew.
 */
import { boxOf, drawn, findOnStage, middleOf } from './find.mjs';
import { findPressable } from './explore-page.mjs';

const OFFICIAL = /^(?:egret|eui|dragonBones|particle|tiled|RES)\./,
  /** So many frames a screen gets after a press, for its motions to end. */
  SETTLE = 40,
  /** So long a screen is watched where nothing is left to press: a round that ends by itself, a story that goes on. */
  WATCH = 1500,
  /** So many presses a screen gets on which things come and go by themselves, as in a round of the game. */
  PLAY = 60,
  /** A way with more presses than this is not gone on with. The rest is reached from the start again. */
  DEEP = 16,
  /** After a round of the game its other screens may hold something new, so they are looked at again, this many times. */
  ROUNDS = 2,
  MOST_SCREENS = 80,
  MOST_FILES = 40;

const plain = text => String(text).replace(/\s+/g, ' ').trim(),
  wordsOf = node => plain(node.text ?? node.label ?? ''),
  /** Numbers change from one visit to the next, and are no name of a thing. */
  steady = text => text.replace(/\d+/g, '#'),
  slug = text =>
    text
      .replace(/([a-z\d])([A-Z])/g, '$1-$2')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 32) || 'screen';

/** Every object of a described stage by its number, with the object that holds it. */
function numbered(told) {
  const all = new Map();
  (function walk(node, holder) {
    all.set(node.n, { node, holder });
    node.children?.forEach(child => walk(child, node));
  })(told.tree, null);
  return all;
}

/** An object and all that it holds, itself first. */
function within(node) {
  return [node, ...(node.children ?? []).flatMap(within)];
}

/**
 * What a player would call the object with the number `n`: its words, its picture, or either beside something that has
 * words of its own. Nothing when only its place tells it from others.
 */
export function nameOnStage(told, n) {
  const all = numbered(told),
    { node } = all.get(n) ?? {};
  if (!node) return null;
  const inside = within(node),
    seen = new Map(drawn(told).map(one => [one.n, one])),
    own = new Set(inside.map(one => one.n)),
    [left, top, right, bottom] = seen.has(n) ? boxOf(seen.get(n)) : [0, 0, 0, 0];
  /** Whether a press on what the name finds lands on the object. */
  const finds = what => {
    const found = findOnStage(told, what);
    if (!found || !own.has(found.n)) return false;
    const [x, y] = middleOf(found);
    return x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1;
  };
  const words = inside.map(wordsOf).filter(text => text && text.length <= 60),
    pictures = inside.map(one => one.picture).filter(name => typeof name === 'string' && !name.startsWith('(')),
    // Words without a number hold on another day, and so does a picture. A price is the last thing to go by.
    names = [
      ...words.filter(text => !/\d/.test(text)).map(text => ({ text })),
      ...pictures.map(picture => ({ picture }))
    ],
    numbers = words.filter(text => /\d/.test(text)).map(text => ({ text }));
  const count = what =>
      drawn(told).filter(one => (what.text ? wordsOf(one) === what.text : one.picture === what.picture)),
    alone = list => {
      const what = list.find(one => finds(one) && count(one).every(other => own.has(other.n)));
      return what?.text ?? what;
    },
    itself = alone(names);
  if (itself) return itself;
  // One of several that look alike, as a button in every row: named by the nearest words that no other row has.
  for (let holder = all.get(n).holder; holder; holder = all.get(holder.n)?.holder) {
    const beside = within(holder)
      .filter(one => !own.has(one.n))
      .map(wordsOf)
      .filter(text => text && text.length <= 60 && !/\d/.test(text) && count({ text }).length === 1);
    for (const near of beside)
      for (const what of [...names, ...numbers]) if (finds({ ...what, near })) return { ...what, near };
  }
  const priced = alone(numbers);
  if (priced) return priced;
  const called = node.id ?? node.name;
  return (called && finds({ name: called }) && { name: called }) || [...names, ...numbers].find(finds) || null;
}

/** The parts of the game itself that make up a screen: its windows and scenes, and not what lies about on them. */
function partsOf(told, presses) {
  const pressed = new Set(presses.map(one => one.n)),
    all = [];
  (function walk(node) {
    const [left, top, right, bottom] = boxOf(node),
      wide = (right - left) * (bottom - top) >= (told.stage[0] * told.stage[1]) / 4;
    // A note that flies by takes no finger, and a coin that falls wears no skin.
    if (!OFFICIAL.test(node.class) && (wide || node.skin) && (wide || within(node).some(one => pressed.has(one.n))))
      all.push(node.class);
    node.children?.forEach(walk);
  })(told.tree);
  return [...new Set(all)];
}

/** One press as a line of a steps file. */
const lineOf = one =>
  one.kind === 'watch'
    ? `await player.step(${one.frames});`
    : one.kind === 'drag'
      ? `await player.dragOn(${JSON.stringify(one.what)}, ${JSON.stringify(one.by)});`
      : `await player.tapOn(${JSON.stringify(one.what)});`;

/**
 * Explores a game. `open()` gives a fresh side of `compare.mjs` with the original in it, as a new player finds it, and
 * is asked again whenever something can only be reached from the start. Ends when nothing is left to press, or after
 * `milliseconds`.
 */
export async function exploreGame({ open, milliseconds, tell = () => {}, live }) {
  const until = Date.now() + milliseconds,
    screens = new Map(),
    runs = [],
    trouble = [];
  let side,
    run,
    here,
    now = [],
    shown = '',
    round = 0;
  // What was pressed in a round of the game does not count: its end is where the next things are.
  const presses = () => run.path.slice(run.since).filter(one => one.kind !== 'watch').length,
    due = one => !one.tried || (one.round < round && one.to && !one.stays);

  /** Looks at the stage: which screen it is, and what can be pressed there. */
  const look = async () => {
    const told = await side.scene();
    if (!told) return undefined;
    now = [];
    for (const one of await side.evaluate(findPressable)) {
      const what = one.kind !== 'input' && nameOnStage(told, one.n);
      if (!what) continue;
      const key = `${one.kind} ${steady(JSON.stringify(what))}`;
      if (!now.some(other => other.key === key)) now.push({ ...one, what, key });
    }
    const parts = partsOf(told, now),
      key = parts.join(' '),
      words = drawn(told).map(wordsOf).filter(Boolean);
    let screen = screens.get(key);
    if (!screen) {
      const fresh = here ? parts.filter(name => !here.parts.includes(name)) : [];
      screen = {
        ...{ key, parts, title: slug((fresh[0] ?? parts.at(-1) ?? 'start').split('.').pop()), words },
        ...{ order: screens.size, path: [...run.path], presses: new Map(), watched: false }
      };
      screens.set(key, screen);
      tell(`${screens.size} screens, now ${screen.title}`);
      live?.found();
      run.finds.push(screen.title);
      run.shots.push({ at: run.path.length, name: screen.title });
    }
    // A thing to press belongs to the way on which it was first seen: a reward is there only after a round.
    for (const one of now)
      if (!screen.presses.has(one.key))
        screen.presses.set(one.key, { ...one, path: [...run.path], tried: false, round });
    shown = [...words, ...drawn(told).map(one => one.picture ?? one.state ?? '')].join(' ');
    return screen;
  };
  const begin = async () => {
    await side?.close();
    side = await open();
    run = { path: [], shots: [], finds: [], fresh: 0, since: 0 };
    runs.push(run);
    here = undefined;
    now = [];
    // The loading screen goes by, as long as it takes.
    for (let waited = 0; waited < 900 && !now.length; waited += 30) {
      await side.step(30);
      here = await look();
    }
    // The first screen may still be coming in.
    await side.step(SETTLE);
    run.path = [];
    here = await look();
  };
  /** Does one thing. The frames that went by are noted even when it could not be done, or the way would not hold. */
  const act = async one => {
    const before = side.frames;
    live?.say({ part: Math.min(0.99, 1 - (until - Date.now()) / milliseconds) });
    try {
      if (one.kind === 'watch') await side.step(one.frames);
      else if (one.kind === 'drag') await side.dragOn(one.what, one.by, { within: 30 });
      else await side.tapOn(one.what, { within: 30 });
    } catch (error) {
      run.path.push({ kind: 'watch', frames: side.frames - before });
      throw error;
    }
    run.path.push({
      kind: one.kind,
      ...(one.what !== undefined && { what: one.what }),
      ...(one.by && { by: one.by }),
      ...(one.frames && { frames: one.frames })
    });
    if (one.kind !== 'watch') {
      await side.step(SETTLE);
      run.path.push({ kind: 'watch', frames: SETTLE });
    }
    return look();
  };
  /** Waits on a screen where nothing is left to press. Where things come and go by themselves it plays along. */
  const watch = async screen => {
    screen.watched = true;
    const known = new Set(now.map(one => one.key));
    let comes = false;
    for (let turn = 0; turn < PLAY && Date.now() < until; turn++) {
      const target = now.filter(one => !known.has(one.key)).at(-1);
      comes ||= Boolean(target);
      if (!comes && turn * 90 >= WATCH) return;
      try {
        here = await act(target ?? { kind: 'watch', frames: comes ? 30 : 90 });
        if (target) screen.presses.get(target.key).tried = true;
      } catch {
        here = await look();
      }
      if (here === screen) continue;
      // A round has ended.
      if (round < ROUNDS) round++;
      run.since = run.path.length;
      return;
    }
  };

  try {
    await begin();
    while (Date.now() < until && screens.size < MOST_SCREENS) {
      const next = here && presses() < DEEP && now.map(one => here.presses.get(one.key)).find(due);
      if (next) {
        const from = here,
          looked = shown;
        if (!next.tried) run.fresh++;
        Object.assign(next, { tried: true, round });
        try {
          next.to = here = await act(next);
          next.stays = here === from;
          // What changed on the same screen is worth a picture: a tab, a switch, a row that is chosen.
          if (next.stays && shown !== looked) run.shots.push({ at: run.path.length, name: `${here.title}-changed` });
        } catch {
          // It went away, or something lies over it now.
          here = await look();
        }
        continue;
      }
      if (here && !here.watched && presses() < DEEP) {
        run.fresh++;
        await watch(here);
        continue;
      }
      // The next thing is on another way, and the shortest one comes first.
      const all = [...screens.values()],
        goal = all
          .flatMap(screen => [...screen.presses.values()].filter(one => !one.tried))
          .concat(all.filter(screen => !screen.watched).map(screen => ({ path: screen.path, screen })))
          .sort((a, b) => a.path.length - b.path.length)[0];
      if (!goal) break;
      const again = [...goal.path];
      await begin();
      try {
        for (const one of again) {
          if (one.kind !== 'watch')
            await side[one.kind === 'drag' ? 'dragOn' : 'tapOn'](one.what, ...(one.by ? [one.by] : []));
          else await side.step(one.frames);
          run.path.push(one);
        }
        here = await look();
      } catch (error) {
        trouble.push(error.message.split('\n')[0]);
        here = await look();
      }
      // One try for each: where its way does not lead there again, chance has a part in it.
      if (goal.screen) goal.screen.watched ||= here !== goal.screen;
      else if (!now.some(one => one.key === goal.key)) goal.tried = true;
    }
  } finally {
    await side?.close().catch(() => {});
  }
  const all = [...screens.values()];
  return {
    screens: all,
    left: all.flatMap(screen =>
      [...screen.presses.values()].filter(one => !one.tried).map(one => `${screen.title}: ${JSON.stringify(one.what)}`)
    ),
    trouble: [...new Set(trouble)],
    files: stepsOf(runs, all)
  };
}

/** The ways that were gone, each from a new player's start, as steps files. One that showed nothing new is left out. */
export function stepsOf(runs, screens) {
  const waits = screens.find(one => one.order === 0)?.words.find(text => !/\d/.test(text) && text.length <= 40),
    names = new Map(),
    numberedName = (taken, name) => {
      const count = (taken.get(name) ?? 0) + 1;
      taken.set(name, count);
      return count > 1 ? `${name}-${count}` : name;
    };
  return runs
    .filter(run => run.fresh > 0 && run.path.length > 0)
    .slice(0, MOST_FILES)
    .map((run, index) => {
      const lines = [],
        shots = new Map(),
        shootAt = at => {
          for (const one of run.shots.filter(shot => shot.at === at))
            lines.push(`await player.shot(${JSON.stringify(numberedName(shots, one.name))});`);
        };
      let rest = 0;
      const wait = () => {
        if (rest) lines.push(`await player.step(${rest});`);
        rest = 0;
      };
      shootAt(0);
      run.path.forEach((one, i) => {
        if (one.kind === 'watch') rest += one.frames;
        else {
          wait();
          lines.push(lineOf(one));
        }
        if (run.shots.some(shot => shot.at === i + 1)) {
          wait();
          shootAt(i + 1);
        }
      });
      wait();
      const title = run.finds.at(-1) ?? 'more';
      if (!run.shots.some(shot => shot.at === run.path.length)) lines.push(`await player.shot('end');`);
      return {
        name: `${String(index + 1).padStart(2, '0')}-${numberedName(names, title)}`,
        screens: [...new Set(run.finds)],
        text: [
          '// Found by `egret-migrate study --explore`. The same steps play the original and the new game.',
          'export default async player => {',
          ...[
            ...(waits ? [`await player.until(${JSON.stringify(waits)}, { within: 1800 });`] : []),
            `await player.step(${SETTLE});`,
            ...lines
          ].map(line => `  ${line}`),
          '};',
          ''
        ].join('\n')
      };
    });
}
