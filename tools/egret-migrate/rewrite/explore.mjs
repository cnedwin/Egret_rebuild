// SPDX-License-Identifier: Apache-2.0
/**
 * Finds the ways through a classic game by itself, and writes each down as a steps file. It presses everything that can
 * be pressed on every screen it comes to, once, and goes back to a screen where something is left. Games run on a clock
 * of their own here, so a way that was found once can be gone again. The steps name things by what a player sees, so
 * they also play the game that is written anew.
 */
import { boxOf, drawn, findOnStage, middleOf } from './find.mjs';

const OFFICIAL = /^(?:egret|eui|dragonBones|particle|tiled|RES|cc|sp)\./,
  /** So many frames a screen gets after a press, for its motions to end. */
  SETTLE = 40,
  /** So long a game may load before its first screen. */
  LOADS = 1800,
  /** So long a screen is watched where nothing is left to press: a round that ends by itself, a story that goes on. */
  WATCH = 1500,
  /** So many presses a screen gets on which things come and go by themselves, as in a round of the game. */
  PLAY = 60,
  /** A way with more presses than this is not gone on with. The rest is reached from the start again. */
  DEEP = 16,
  /** After a round of the game its other screens may hold something new, so they are looked at again, this many times. */
  ROUNDS = 2,
  MOST_SCREENS = 200,
  MOST_FILES = 60,
  /** So long a page may take for one answer, in milliseconds. */
  ANSWER = 120_000,
  /** So many pages may break one after another before the exploration ends with what it has. */
  BREAKS = 5,
  /** So many may fail to open in the beginning, when there is nothing yet that would be lost. */
  FIRST = 2;

const plain = text => String(text).replace(/\s+/g, ' ').trim(),
  wordsOf = node => plain(node.text ?? node.label ?? ''),
  /** Numbers change from one visit to the next, and are no name of a thing. */
  steady = text => text.replace(/\d+/g, '#'),
  /** Whether words tell a screen: they are short, and the same on every visit. */
  isSign = text => text && !/\d/.test(text) && text.length <= 40,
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
 * words of its own. Nothing when only its place tells it from others. `holds` tells whether the game itself holds some
 * words. A name that chance has put together is another one in the new game, so it comes last. `by` is the way that it
 * will be dragged: a list of Egret 5 stops following a finger that leaves it, so the finger begins where it has room.
 */
export function nameOnStage(told, n, holds, by) {
  const any = () => true;
  for (const way of by ? [by, undefined] : [undefined])
    for (const known of holds ? [holds, any] : [any]) {
      const name = nameWith(told, n, known, way);
      if (name) return name;
    }
  return null;
}

function nameWith(told, n, holds, [byX, byY] = [0, 0]) {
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
    const [x, y] = middleOf(found),
      holdsIt = (x, y) => x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1;
    return holdsIt(x, y) && holdsIt(x + byX, y + byY);
  };
  const words = inside.map(wordsOf).filter(text => text && text.length <= 60 && holds(text)),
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
      .filter(text => text && text.length <= 60 && !/\d/.test(text) && count({ text }).length === 1 && holds(text));
    for (const near of beside)
      for (const what of [...names, ...numbers]) if (finds({ ...what, near })) return { ...what, near };
  }
  const priced = alone(numbers);
  if (priced) return priced;
  const called = node.id ?? node.name;
  return (called && finds({ name: called }) && { name: called }) || [...names, ...numbers].find(finds) || null;
}

/** The parts of the game itself that make up a screen: its windows and scenes, and not what lies about on them. */
export function partsOf(told, presses) {
  if (told.tree.class === 'cc.Scene') return windowsOf(told, presses);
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

/**
 * The same for a game of Cocos, where any node may be a window. It is told by the script that it wears or else by its
 * name, and may be smaller than what it holds. Those count in which a finger can press something now: what lies under a
 * window is no part of the screen until that closes.
 */
function windowsOf(told, presses) {
  const pressed = new Set(presses.map(one => one.n)),
    all = [];
  const walk = node => {
    const nth = all.push(undefined) - 1,
      inner = (node.children ?? []).map(walk),
      boxes = [boxOf(node), ...inner.map(one => one.box)].filter(box => box && box[2] > box[0] && box[3] > box[1]),
      box = boxes.length ? [0, 1, 2, 3].map(n => Math[n < 2 ? 'min' : 'max'](...boxes.map(one => one[n]))) : undefined,
      isPressed = pressed.has(node.n) || inner.some(one => one.isPressed),
      wide = box && (box[2] - box[0]) * (box[3] - box[1]) >= (told.stage[0] * told.stage[1]) / 4;
    if (isPressed && (wide || node.skin)) all[nth] = OFFICIAL.test(node.class) ? steady(node.name ?? '') : node.class;
    return { box, isPressed };
  };
  told.tree.children?.forEach(walk);
  return [...new Set(all.filter(Boolean))];
}

/** Has a side give up on a page that no longer answers, as when a loop of the game never ends. */
function guarded(side, patience, trouble) {
  for (const name of ['step', 'scene', 'evaluate', 'tapOn', 'dragOn']) {
    const ask = side[name];
    side[name] = async (...given) => {
      let alarm;
      const late = new Promise((_, reject) => {
        alarm = setTimeout(async () => {
          await side.breakOff();
          trouble.push('The page no longer answered, as when a loop of the game never ends. It was broken off.');
          reject(new Error(trouble.at(-1)));
        }, patience);
      });
      try {
        return await Promise.race([ask(...given), late]);
      } finally {
        clearTimeout(alarm);
      }
    };
  }
  return side;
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
 * `milliseconds`. `pause` is how many frames a picture takes when the steps are played: they go by here as well, or a
 * battle would stand somewhere else. `holds` tells whether the game itself holds some words, and `answer` is how long a
 * page may take for one answer.
 */
export async function exploreGame({ open, milliseconds, pause, holds, answer = ANSWER, tell = () => {}, live }) {
  const until = Date.now() + milliseconds,
    screens = new Map(),
    runs = [],
    trouble = [];
  let side,
    start,
    run,
    here,
    now = [],
    nameless = [],
    shown = '',
    round = 0,
    breaks = 0,
    isOpen = false;
  /** Ways that got long before the game had gone on by itself to where the next thing can be pressed. */
  const later = [];
  // What was pressed in a round of the game does not count: its end is where the next things are.
  const presses = () => run.path.slice(run.since).filter(one => one.kind !== 'watch').length,
    due = one => !one.tried || (one.round < round && one.to && !one.stays);

  /** The way so far, for somebody who takes no pictures on it. */
  const way = () => run.path.map(({ shot, ...one }) => one);
  const shoot = async name => {
    run.shots.push({ at: run.path.length, name });
    await side.step(pause);
    run.path.push({ kind: 'watch', frames: pause, shot: true });
  };
  /** What can be pressed on a described stage, by its names. What has none is told, and left alone. */
  const pressable = async told => {
    const found = [];
    nameless = [];
    for (const one of await side.pressable()) {
      const what = one.kind !== 'input' && nameOnStage(told, one.n, holds, one.by);
      if (!what) {
        const { node } = numbered(told).get(one.n);
        nameless.push([`${one.kind} ${node.class}`, middleOf(node).map(Math.round).join(',')]);
        continue;
      }
      const key = `${one.kind} ${steady(JSON.stringify(what))}`;
      if (!found.some(other => other.key === key)) found.push({ ...one, what, key });
    }
    return found;
  };
  /** Looks at the stage: which screen it is, and what can be pressed there. */
  const look = async () => {
    const told = await side.scene();
    if (!told) return undefined;
    now = await pressable(told);
    const parts = partsOf(told, now),
      key = parts.join(' '),
      words = drawn(told).map(wordsOf).filter(Boolean);
    let screen = screens.get(key);
    const isNew = !screen;
    if (isNew) {
      const fresh = here ? parts.filter(name => !here.parts.includes(name)) : [];
      screen = {
        ...{ key, parts, title: slug((fresh[0] ?? parts.at(-1) ?? 'start').split('.').pop()), words },
        ...{ order: screens.size, path: way(), presses: new Map(), nameless: new Map(), watched: false }
      };
      screens.set(key, screen);
      tell(`${screens.size} screens, now ${screen.title}`);
      live?.found();
      run.finds.push(screen.title);
    }
    // A thing to press belongs to the way on which it was first seen: a reward is there only after a round.
    for (const one of now)
      if (!screen.presses.has(one.key)) screen.presses.set(one.key, { ...one, path: way(), tried: false, round });
    for (const [kind, at] of nameless) if (!screen.nameless.has(kind)) screen.nameless.set(kind, at);
    shown = [...words, ...drawn(told).map(one => one.picture ?? one.state ?? '')].join(' ');
    if (!isNew) return screen;
    await shoot(screen.title);
    // What moves by itself may have gone on meanwhile.
    return look();
  };
  /** What the first screen after the loading screen can be told by: something to press, or else its words. */
  const findStart = async () => {
    let told;
    for (let waited = 0; waited < 900; waited += 30) {
      await side.step(30);
      told = await side.scene();
      const [first] = told ? await pressable(told) : [];
      if (first) return first.what;
    }
    return told && drawn(told).map(wordsOf).find(isSign);
  };
  /** Comes to the first screen just as the steps that are written down do, so that chance and time are the same. */
  const begin = async () => {
    await side?.close();
    side = guarded(await open(), answer, trouble);
    run = { path: [], shots: [], finds: [], fresh: 0, since: 0, waited: new Set() };
    runs.push(run);
    here = undefined;
    now = [];
    if (start) await side.until(start, { within: LOADS }).catch(error => trouble.push(error.message.split('\n')[0]));
    // The first screen may still be coming in.
    await side.step(SETTLE);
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
      run.waited.clear();
      await side.step(SETTLE);
      run.path.push({ kind: 'watch', frames: SETTLE });
    }
    return look();
  };
  /** Waits on a screen where nothing is left to press. Where things come and go by themselves it plays along. */
  const watch = async screen => {
    screen.watched = true;
    const known = new Set(now.map(one => one.key)),
      said = new Set([steady(shown)]),
      /** Nothing here has led anywhere yet: a talk goes on with each press on one place. */
      isStuck = ![...screen.presses.values()].some(one => one.to && !one.stays),
      /** What showed nothing new when it was pressed once more. */
      spent = new Set();
    let comes = false,
      waited = 0;
    for (let turn = 0; turn < PLAY && Date.now() < until; turn++) {
      const fresh = now.filter(one => !known.has(one.key)).at(-1),
        target = fresh ?? now.find(one => isStuck && screen.presses.get(one.key)?.turns && !spent.has(one.key)),
        turned = Boolean(target && !fresh);
      comes ||= Boolean(fresh);
      if (!comes && !target && waited >= WATCH) {
        // Nothing to press, and nothing comes: this is an end, and no curtain between two screens.
        screen.ends = !now.length;
        return;
      }
      if (!target) waited += 90;
      try {
        here = await act(target ?? { kind: 'watch', frames: comes ? 30 : 90 });
        if (target) screen.presses.get(target.key).tried = true;
        // For as long as each press shows something that was not there before.
        if (turned && said.has(steady(shown))) spent.add(target.key);
        said.add(steady(shown));
      } catch {
        if (turned) spent.add(target.key);
        here = await look();
      }
      if (here === screen) continue;
      // A round has ended. Behind a curtain, where nothing could be pressed, there was none.
      if (round < ROUNDS && screen.presses.size && !turned) round++;
      run.since = run.path.length;
      return;
    }
  };

  /** Does one thing more, on this way or on another. False when nothing is left. */
  const goOn = async () => {
    const next = here && presses() < DEEP && now.map(one => here.presses.get(one.key)).find(due);
    if (next) {
      const from = here,
        looked = shown;
      if (!next.tried) run.fresh++;
      Object.assign(next, { tried: true, round });
      try {
        next.to = here = await act(next);
        next.stays = here === from;
        next.turns = next.stays && shown !== looked;
        // What changed on the same screen is worth a picture: a tab, a switch, a row that is chosen.
        if (next.stays && shown !== looked) {
          await shoot(`${here.title}-changed`);
          here = await look();
        }
      } catch {
        // It went away, or something lies over it now.
        here = await look();
      }
      return true;
    }
    // Where nothing can be pressed yet, something may come each time, as behind the curtain between two scenes. Once
    // between two presses is enough: a game that shows itself goes round for ever.
    const mayGoOn = here && !now.length && !here.ends && !run.waited.has(here);
    if (here && (!here.watched || mayGoOn) && presses() < DEEP) {
      run.waited.add(here);
      if (!here.watched) run.fresh++;
      await watch(here);
      return true;
    }
    if (mayGoOn) later.push({ path: way() });
    // The next thing is on another way, and the shortest one comes first.
    const all = [...screens.values()],
      goal = all
        .flatMap(screen => [...screen.presses.values()].filter(one => !one.tried))
        .concat(
          all.filter(screen => !screen.watched).map(screen => ({ path: screen.path, screen })),
          later
        )
        .sort((a, b) => a.path.length - b.path.length)[0];
    if (!goal) return false;
    if (later.includes(goal)) later.splice(later.indexOf(goal), 1);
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
      // Its way may have broken the page. It is not gone again.
      if (goal.screen) goal.screen.watched = true;
      else goal.tried = true;
      here = await look();
    }
    // What lies here is new, so it gets as many presses as the start.
    run.since = run.path.length;
    // One try for each: where its way does not lead there again, chance has a part in it.
    if (goal.screen) goal.screen.watched ||= here !== goal.screen;
    else if (!now.some(one => here?.presses.get(one.key) === goal)) goal.tried = true;
    return true;
  };
  /** Opens the game once to see what tells its first screen, and once more to begin there. */
  const openFirst = async () => {
    await side?.close().catch(() => {});
    side = guarded(await open(), answer, trouble);
    start = await findStart();
    await begin();
    isOpen = true;
  };
  try {
    while (Date.now() < until && screens.size < MOST_SCREENS)
      try {
        if (!isOpen) await openFirst();
        else if (!(await goOn())) break;
        breaks = 0;
      } catch (error) {
        // A page that does not open or that crashed: what was found still counts, and a new one looks for the rest.
        trouble.push(error.message.split('\n')[0]);
        if (++breaks > (isOpen ? BREAKS : FIRST)) {
          if (!runs.some(one => one.fresh)) throw error;
          break;
        }
        here = undefined;
        now = [];
      }
  } finally {
    await side?.close().catch(() => {});
  }
  const all = [...screens.values()];
  return {
    screens: all,
    left: all.flatMap(({ title, presses, nameless }) => [
      ...[...presses.values()].filter(one => !one.tried).map(one => `${title}: ${JSON.stringify(one.what)}`),
      ...[...nameless].map(([kind, at]) => `${title}: ${kind} at ${at}, without words or a picture`)
    ]),
    trouble: [...new Set(trouble)],
    dropped: Math.max(0, runs.filter(isWay).length - MOST_FILES),
    files: stepsOf(runs, all, start)
  };
}

/** Whether something was done for the first time on a way that was gone. */
const isWay = run => run.fresh > 0 && run.path.length > 0;

/**
 * The ways that were gone, each from a new player's start, as steps files. One that showed nothing new is left out, and
 * where there are too many, those that found no screen and pressed little. `start` is what they wait for before anything
 * else.
 */
export function stepsOf(runs, screens, start = screens.find(one => one.order === 0)?.words.find(isSign)) {
  const names = new Map(),
    numberedName = (taken, name) => {
      const count = (taken.get(name) ?? 0) + 1;
      taken.set(name, count);
      return count > 1 ? `${name}-${count}` : name;
    };
  const best = runs.filter(isWay).toSorted((a, b) => b.finds.length - a.finds.length || b.fresh - a.fresh),
    kept = new Set(best.slice(0, MOST_FILES));
  return runs
    .filter(run => kept.has(run))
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
        // The frames of a picture go by when it is taken.
        if (one.kind === 'watch') rest += one.shot ? 0 : one.frames;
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
      if (!run.path.at(-1).shot && !run.shots.some(shot => shot.at === run.path.length))
        lines.push(`await player.shot('end');`);
      return {
        name: `${String(index + 1).padStart(2, '0')}-${numberedName(names, title)}`,
        screens: [...new Set(run.finds)],
        text: [
          '// Found by `egret-migrate study --explore`. The same steps play the original and the new game.',
          'export default async player => {',
          ...[
            ...(start ? [`await player.until(${JSON.stringify(start)}, { within: ${LOADS} });`] : []),
            `await player.step(${SETTLE});`,
            ...lines
          ].map(line => `  ${line}`),
          '};',
          ''
        ].join('\n')
      };
    });
}
