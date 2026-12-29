// SPDX-License-Identifier: Apache-2.0
/**
 * Holds a game written anew against its original, twice over. It plays both side by side with the same steps, and says
 * what a player would see, read or hear otherwise. And it goes through the ledger that the rewrite fills in, and names
 * everything that has no place yet. The two games share no code, so they are not held to the same frame: what moves by
 * itself is told apart from what looks different.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isFile, isFolder } from '../classic-project.mjs';
import { createFileNames, createTrail, lookOf, openBrowser, openSide, playerOf, serve, viewOf } from '../compare.mjs';
import { rm } from '../files.mjs';
import { hash, json, refuse } from '../inspect.mjs';
import { LOOKS } from '../origins/looks.mjs';
import { compareShaders, engineOf, gatherLooks } from '../shaders/bench.mjs';
import { keepWorn, wornShaders } from '../shaders/bench-page.mjs';
import { watchShaders } from '../shaders/evidence-page.mjs';
import { askedAnew } from './find.mjs';
import { awaitDevice, gameState, hearRefusals, printsOf, printSounds, turnChance } from './game-page.mjs';
import { createForecast, createLive } from './live.mjs';
import { createCourse, createMeetingPoint, FRAME_MS, keepPace, momentOf } from './moments.mjs';
import { keysUnder } from './resources.mjs';
import {
  compareScreens,
  compareSounds,
  compareWords,
  createEar,
  ficklePaths,
  inChorus,
  madeSounds,
  worstOf
} from './review-judge.mjs';
import { reviewPage, reviewText } from './review-report.mjs';
import {
  abreast,
  controlOf,
  inNewFolder,
  LATER,
  listenTo,
  loadSteps,
  NAMES,
  playSide,
  preparePage,
  queryOf,
  SOUND
} from './study.mjs';

/** The ways of the engine to draw. By itself it takes WebGPU where the browser has it. */
const BACKENDS = { webgpu: 'WebGPU', webgl2: 'WebGL 2' };
/** What an asset is called in a build of Cocos Creator. */
const ASSET_ID = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/;
const hideWebGpu = () =>
  Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => undefined });
/** So many frames later than in the original anyone notices that something takes longer. */
const SLOW = 18,
  /** A second later is no small thing. */
  VERY_SLOW = 60;
/** The second run of the original begins so many frames later. */
const LATE_START = 7;
/** A long way is gone in parts of so many frames, so that each game hears how far the original is. */
const STRIDE = 60;
/** A time of day that nobody noted is a full multiple of this. */
const ROUND_MS = 10_000;
/** So long nothing is said of how far the judge is. */
const SAYS_MS = 15_000;
/** What a project keeps of how it was played: the times of day, and the names that things got since. */
export const PLAY = 'design/play.json';
/** The course that the game took on every way, beside the original. */
export const COURSES = 'design/courses.json';
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export const coursesIn = file => (file && isFile(file) ? readJson(file) : {});

/** Adds courses to those of a file. They are long, so each has one line. */
export function keepCourses(file, courses) {
  const lines = Object.entries({ ...coursesIn(file), ...courses }).map(one =>
    one.map(part => JSON.stringify(part)).join(': ')
  );
  if (lines.length) fs.writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
}

/**
 * What the ledger of a rewrite still lacks. `textOf` gives what a file of the project holds, or nothing for a file
 * that is not there. A thing needs a place and a status; one that was changed or dropped needs a reason.
 */
export function checkLedger(units, filled, textOf) {
  const unfinished = [],
    reasons = [],
    counts = { units: 0, does: 0, done: 0, changed: 0, dropped: 0 };
  const placeTrouble = at => {
    const places = [at ?? []]
      .flat()
      .flatMap(one =>
        String(one)
          // A comma may also stand in the words that say where in a file something is, or between two lines.
          .split(/[,，、](?=\s*[^\s,，、#]+\.\w+\s*(?:[#:,，、]|$))/)
          .map(part => part.trim())
      )
      .filter(Boolean);
    if (!places.length) return { why: 'no place' };
    for (const place of places) {
      const [, file, words, at] = /^(.*?)(?:#(.+)|:([\d\s,，、-]+))?$/.exec(place.replace(/^\.\//, '')),
        numbers = at?.match(/\d+/g)?.map(Number) ?? [1];
      if (/^design(?:\/|\.md$)/.test(file)) return { why: 'plan', place };
      const text = textOf(file);
      if (text === undefined) return { why: 'no file', place: file };
      if (words !== undefined && !text.includes(words)) return { why: 'no words', place: file, words };
      const lines = text.split('\n').length;
      if (Math.max(...numbers) > lines || numbers.includes(0)) return { why: 'no line', place, lines };
    }
    return undefined;
  };
  /** Counts an entry by what it says of itself, or tells what it lacks. */
  const look = (entry, where, what) => {
    const { at, status, note } = entry ?? {},
      lacks = trouble => void unfinished.push({ ...where, ...(what && { what }), ...trouble });
    if (!status) return lacks({ why: 'empty' });
    if (!['done', 'changed', 'dropped'].includes(status)) return lacks({ why: 'status', status });
    if (status !== 'done') {
      if (!String(note ?? '').trim()) return lacks({ why: 'no reason', status });
      reasons.push({ ...where, ...(what && { what }), status, note });
    }
    const trouble = status === 'dropped' ? undefined : placeTrouble(at);
    if (trouble) return lacks(trouble);
    counts[status]++;
  };
  const known = new Map(units.filter(unit => unit.kind !== 'adapter').map(unit => [unit.id, unit]));
  for (const [id, unit] of known) {
    const entry = filled?.units?.[id];
    counts.units++;
    counts.does += unit.does.length;
    look(entry, { unit: id });
    // A unit that is left out takes everything in it along.
    if (entry?.status === 'dropped') {
      counts.dropped += unit.does.length;
      continue;
    }
    for (const one of unit.does) look(entry?.does?.[one.id], { unit: id, thing: one.id }, one.what);
  }
  const others = Object.entries(filled?.units ?? {}).flatMap(([id, entry]) =>
    known.has(id)
      ? Object.keys(entry?.does ?? {})
          .filter(thing => !known.get(id).does.some(one => one.id === thing))
          .map(thing => `${id} > ${thing}`)
      : [id]
  );
  return { status: unfinished.length ? 'incomplete' : 'complete', ...counts, unfinished, reasons, others };
}

/** Why something differs: a text, or the note of an entry like the others of the ledger. */
const reasonIn = given => String((typeof given === 'object' ? given?.note : given) ?? '').trim();
/**
 * Marks what the ledger gives a reason for: `differences` holds, by the names of the report, the screens, sounds and
 * values that are not those of the original on purpose. They stay in the report, and are no mistake. Several steps files
 * put their names before those of their screens, one alone does not: a reason counts either way. Gives back the names that
 * nothing needs, but for those of steps that were not played.
 */
export function explain({ screens, sounds, states, shaders = [], steps = [] }, differences = {}) {
  const idle = new Set(Object.keys(differences)),
    named = ({ name, steps: from }) =>
      from === undefined
        ? [name]
        : name.startsWith(`${from}: `)
          ? [name, name.slice(from.length + 2)]
          : [name, `${from}: ${name}`],
    reasonOf = names => {
      const name = names.find(one => reasonIn(differences[one]));
      idle.delete(name);
      return name && reasonIn(differences[name]);
    };
  const variants = Map.groupBy(shaders, one => one.name);
  const shaderReasons = one => {
    // A rendering backend is a condition of the review, never an intentional change to the game.
    if (one.reasons?.some(reason => reason.code === 'SHADER_BACKEND_MISMATCH')) return [];
    const name = `shader ${one.name}`;
    return variants.get(one.name).length > 1 ? [`${name} ${one.way}`] : [name, one.name];
  };
  for (const [list, names] of [
    [screens, named],
    [states, named],
    [shaders, shaderReasons],
    // Music that is another one has a name on each side.
    [sounds.notes, one => [one.sound, ...(one.kind === 'music' ? [...one.old, ...one.new] : [])]]
  ])
    for (const one of list) {
      if (!['different', 'missing', 'not compared'].includes(one.status)) continue;
      const purpose = reasonOf(names(one));
      if (purpose) Object.assign(one, { status: 'explained', purpose });
    }
  sounds.status = worstOf(sounds.notes.map(note => mildly(note.status)));
  const played = name => !steps.length || !/^[^:]+: /.test(name) || steps.some(one => name.startsWith(`${one}: `));
  return [...idle].filter(played);
}
/** What a finding counts for in the end. */
const mildly = status => ({ explained: 'close', missing: 'different', 'not compared': 'different' })[status] ?? status;

/** The ledger of a project, checked against its files. */
function readLedger(units, project) {
  const file = path.join(project, 'design', 'ledger.json');
  if (!isFile(file)) return { ...checkLedger(units, undefined, () => undefined), missing: file };
  let filled;
  try {
    filled = readJson(file);
  } catch (error) {
    refuse('REVIEW_LEDGER', `${file} holds no JSON: ${error.message}`);
  }
  // By the names as they are written: a disk that takes A for a would hide a file that is missing elsewhere.
  const files = new Set(keysUnder(project).filter(key => !/^(?:node_modules|dist)\//.test(key))),
    texts = new Map();
  const checked = checkLedger(units, filled, key => {
    if (!files.has(key)) return undefined;
    if (!texts.has(key)) texts.set(key, fs.readFileSync(path.join(project, key), 'utf8'));
    return texts.get(key);
  });
  return { ...checked, differences: filled.differences ?? {} };
}

/** Where the pages of the game and its project are. A project may hold its pages in a folder of its own. */
function findGame(options) {
  const game = path.resolve(options.game),
    holds = name => isFile(path.join(game, name));
  if (!isFolder(game)) refuse('REVIEW_INPUT', `There is no folder ${game}.`);
  const project = options.project
    ? path.resolve(options.project)
    : holds('wing.project.json') || holds('design/ledger.json')
      ? game
      : undefined;
  if (project && !isFolder(project)) refuse('REVIEW_INPUT', `There is no folder ${project}.`);
  if (holds('index.html')) return { web: game, project };
  const pages = keysUnder(game)
    .filter(key => /^(?!node_modules|design|src|assets|tests)[^/]+(?:\/[^/]+)?\/index\.html$/.test(key))
    .map(key => path.dirname(path.join(game, key)))
    // Other pages, such as the report of a review, may lie in the project as well.
    .filter(folder => isFile(path.join(folder, 'game.mjs')))
    .sort(
      (one, other) =>
        fs.statSync(path.join(other, 'index.html')).mtimeMs - fs.statSync(path.join(one, 'index.html')).mtimeMs
    );
  if (!pages.length && !project)
    refuse('REVIEW_INPUT', '--game is the folder of a Wing project, or of the web pages that Wing exported from it.');
  return { web: pages[0], project };
}

/** Whether a game draws as finely as it can in every shape of its window. On a large screen that is less than all of it. */
function settlesSharpness(folders) {
  const file = folders
    .filter(Boolean)
    .map(folder => path.join(folder, 'src/main.ts'))
    .find(isFile);
  return Boolean(file) && /\bpixelRatio:[^\n]*\bsharpness\(/.test(fs.readFileSync(file, 'utf8'));
}

/** What a file holds. Wing writes data anew when it exports a game, so the spaces and lines in it do not count. */
function contentOf(file) {
  const bytes = fs.readFileSync(file);
  try {
    return file.endsWith('.json') ? JSON.stringify(JSON.parse(bytes)) : hash(bytes);
  } catch {
    return hash(bytes);
  }
}
/**
 * Whether a project has changed since its pages were made. Wing puts a copy of it beside them, in which the files of
 * skeletons and sheets have other addresses.
 */
function isStale(web, project) {
  if (!project || ![project, web].every(folder => isFolder(path.join(folder, 'src')))) return false;
  const under = name =>
      isFolder(path.join(project, name)) ? keysUnder(path.join(project, name)).map(key => `${name}/${key}`) : [],
    changed = key => {
      const [own, copy] = [project, web].map(folder => path.join(folder, key));
      if (!isFile(copy)) return key.startsWith('src/');
      return contentOf(own) !== contentOf(copy);
    };
  return [
    ...under('src'),
    ...['tables.json', 'layout.json', 'tuning.json', 'slots.json'].filter(name => isFile(path.join(project, name))),
    ...under('assets').filter(key => !key.endsWith('.json'))
  ].some(changed);
}

/**
 * Which sound of the original each sound file of the new game was made of, by the hash of the file: the slots of the
 * project name their files, and design/assets.json says of what each slot was made.
 */
export function soundRecords(folders, resources) {
  const read = name =>
      folders
        .map(folder => path.join(folder, name))
        .filter(isFile)
        .map(readJson)[0],
    slots = read('slots.json')?.slots ?? [],
    origins = read('design/assets.json') ?? {},
    byFile = new Map(resources.map(one => [one.file, one.name])),
    made = new Map();
  for (const { id, file } of slots) {
    const name = byFile.get(origins[id]?.from) ?? (resources.some(one => one.name === id) ? id : undefined),
      at = file && folders.map(folder => path.join(folder, file)).find(isFile);
    if (name && at && SOUND.test(file)) made.set(hash(fs.readFileSync(at)), name);
  }
  return made;
}

/** Lets a game of Wing's runtime begin, which it does once its modules are there. */
async function begin(page) {
  const from = Date.now();
  let state;
  while (Date.now() - from < 30000) {
    state = await page.evaluate(gameState);
    if (state.failed) throw new Error(`The game did not start: ${state.failed}`);
    if (state.ready) return;
    // Modules come in real time. If frames went by meanwhile, two runs would not be alike.
    if (state.made || Date.now() - from > 5000) await page.evaluate(() => window.__compare.step(1));
    else await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`The game did not start within 30 seconds. ${state?.errors?.join(' ') ?? ''}`);
}

/** The sources of the shaders that the original drew with so far. */
const drewShaders = () => [...(window.__studyShaders?.filters.values() ?? [])].map(one => one.fragment);

/** What steps do that only waits. With all else they look at a game or touch it. */
const WAITS = new Set(['step', 'wait', 'until', 'gone']),
  /** So many frames until a game has seen to its new window. Egret 5 hears of one after 300 milliseconds. */
  SETTLES = 24;

/**
 * The window that is turned to `view` later. The original settles anew how finely it draws whenever its window changes, and
 * a game of Egret 7 only as it begins. So a unit of the stage takes up as much of this window as of the other: letters
 * that one side alone draws finer would look like a mistake. `page` is what the page of the original asked for.
 */
export function onItsSide({ width, height }, page = {}) {
  const [across, down] = [Number(page['content-width']) || 640, Number(page['content-height']) || 1136],
    mode = page['scale-mode'] ?? 'showAll',
    unitIn = (wide, high, mode) => {
      const [x, y] = [wide / across, high / down];
      if (mode === 'fixedWidth') return x;
      if (mode === 'fixedHeight') return y;
      return mode === 'fixedWide' || mode === 'noBorder' ? Math.max(x, y) : Math.min(x, y);
    },
    // A page that wants to be upright shows the stage whole in a window that is not.
    isFixed = /^(?:portrait|landscape)/.test(page.orientation?.trim() ?? ''),
    times = unitIn(width, height, mode) / unitIn(height, width, isFixed ? 'showAll' : mode);
  return { width: Math.round(height * times), height: Math.round(width * times) };
}

/**
 * Has the window of a game, which was opened on its side, turned once the first screen is there. What a game settles for
 * good as it begins shows then, as on a phone that is turned while somebody plays. Steps wait after most of what they do,
 * and the frames that the turn takes are taken from there, so that all goes on as without it.
 */
export function turnedOnce(player, { turn, step, frames }) {
  let isTurned = false,
    owed = 0;
  const turnNow = async () => {
    isTurned = true;
    await turn();
    owed = SETTLES;
  };
  const turning =
    (name, call) =>
    async (...given) => {
      // Steps bring something about in the page with it, often before all else. Later it may ask where something is.
      if (name === 'evaluate' && !isTurned) return call(...given);
      if (!WAITS.has(name)) {
        if (!isTurned) await turnNow();
        const left = owed;
        owed = 0;
        if (left) await step(left);
      }
      let from = frames(),
        answer;
      try {
        answer = await call(...given);
      } catch (error) {
        // A game may show nothing of its own until somebody turns the phone.
        if (isTurned) throw error;
        await turnNow();
        from = frames();
        answer = await call(...given);
      }
      if (isTurned) owed = Math.max(0, owed - (frames() - from));
      else await turnNow();
      return answer;
    };
  for (const [name, call] of Object.entries(player)) {
    if (typeof call !== 'function' || name === 'part') continue;
    const run = turning(name, call);
    player[name] = (...given) => {
      const result = run(...given);
      // As with the player itself, a call that nobody waits for must not end the command.
      result.catch(() => {});
      return result;
    };
  }
  return player;
}

/** Opens a side that keeps, with every picture, what a judge needs: later ones, the described stage and what is heard. */
async function openPlayer(browser, name, shared) {
  const { view, turned } = shared,
    side = await openSide(browser, name, {
      ...shared,
      ...(turned && { view: turned }),
      async before(page) {
        await preparePage(page);
        await page.addInitScript(lookOf(shared).ages);
        await shared.before?.(page);
      }
    });
  Object.assign(side, {
    screens: new Map(),
    presses: [],
    looks: [],
    drew: new Set(),
    heard: listenTo(side, shared.known)
  });
  let loads = 0;
  /** What shaders this page wore so far: on the stage of the new game, or in the drawing of the original. */
  const lookAtShaders = async () => {
    if (name === 'new')
      side.looks[loads] = ((await side.evaluate(wornShaders)) ?? []).map(one => ({ ...one, id: `${loads}.${one.id}` }));
    else for (const one of (await side.evaluate(drewShaders)) ?? []) side.drew.add(one);
  };
  const { point } = shared,
    { step, shot, down, tapOn, dragOn, press } = side,
    course = shared.course && createCourse(shared.course),
    isFirst = name === 'old',
    calls = new Map(),
    ages = async () => (await side.evaluate(momentOf))?.ages ?? [],
    /** How many frames this game may go on: the first one as its course says, and the others beside it. */
    way = isThere =>
      isFirst ? (course?.left(side.frames) ?? Infinity) : point.wayOf(name, side.frames, ages, isThere);
  /** By how many frames this game is further in its scene than the original was where they met, and what it left out. */
  let early = 0,
    skipped = 0,
    last = 0;
  side.places = [];
  if (isFirst)
    side.step = async (frames = 1) => {
      for (let rest = frames; rest > 0; rest -= STRIDE) {
        await step(Math.min(rest, STRIDE));
        point.goes(side.frames);
      }
    };
  /** The steps come to a press, a picture or a value. */
  side.comes = async call => {
    const nth = (calls.get(call) ?? 0) + 1,
      at = `${call} ${nth}`;
    calls.set(call, nth);
    // What was left out on the way was meant for another place, to which only the original comes.
    if (skipped && !isFirst && !point.isAt(at)) await side.step(skipped);
    const less = isFirst ? skipped : 0;
    skipped = 0;
    return { at, from: side.frames, less };
  };
  /**
   * Waits for the other games, and then until what came to the stage has been there as long as in the original. Tells how
   * long that was, and by how many frames the clock of each game is ahead of its own now.
   */
  side.align = async ({ at, from, less = 0 }) => {
    const lacks = (isFirst && course?.comes(at, side.frames)) || 0;
    if (lacks) await side.step(lacks);
    const moment = (await side.evaluate(momentOf)) ?? { ages: [], now: 0, rest: 0 },
      met = await point.meet(name, {
        at,
        ...moment,
        taken: side.frames - from,
        frames: side.frames,
        more: lacks - less
      });
    if (met.wait) await side.step(met.wait);
    if (met.lag !== undefined) early = Math.max(0, met.lag);
    if (met.day !== undefined) {
      side.places.push([at, side.frames - last, Number(met.day.toFixed(4)), met.random]);
      last = side.frames;
    }
    const noted = course?.goesOn(at),
      // The second run of the original has a time of its own, so that it shows what goes by that.
      isTimed = name === 'new' || (isFirst && noted);
    await side.evaluate(keepPace, { ...met, ...noted, ...(!isTimed && { rest: met.rest, day: undefined }) });
    side.aim = met.frame;
    return { ...met, wait: met.wait + lacks };
  };
  if (!isFirst || course)
    side.stride = async () => {
      const left = await way(true);
      if (left !== Infinity) return Math.min(2, left);
      const spared = Math.min(2, early);
      early -= spared;
      return 2 - spared;
    };
  /** So many frames as the steps say, but no more than until this game is as far as the original at its next place. */
  const go = async (frames = 1) => {
    if (isFirst && !course) return side.step(frames);
    const spared = Math.min(frames, early);
    early -= spared;
    for (let rest = frames - spared; rest > 0; ) {
      const part = Math.min(rest, STRIDE, await way());
      if (part === 0) {
        skipped += rest;
        return;
      }
      await side.step(part);
      rest -= part;
    }
  };
  /** What the steps play with: all that they do to a game or ask of it comes at the same moment in every game. */
  side.asked = () => {
    const meets = (call, words = () => call) => ({
      [call]: async (...given) => {
        await side.align(await side.comes(words(...given)));
        return side[call](...given);
      }
    });
    const player = playerOf({
      ...{ ...side, step: go, wait: milliseconds => go(Math.max(1, Math.round((milliseconds * 60) / 1000))) },
      ...{ ...meets('tap'), ...meets('drag'), ...meets('press'), ...meets('down') },
      ...{ ...meets('state', given => `state ${given}`), ...meets('shows', what => `shows ${JSON.stringify(what)}`) }
    });
    if (!turned) return player;
    // A button of a tall game may stand below the edge of a window that lies. The first screen is there all the same, so
    // what the steps wait for is looked for on as much of the stage as the window shows once it is turned. A unit of the
    // stage is as large in both.
    const sizes = [view.width / turned.width, view.height / turned.height];
    side.sees = async () => {
      const told = await side.scene();
      return told && { ...told, stage: told.stage.map((size, n) => size * Math.max(1, sizes[n])) };
    };
    return turnedOnce(player, {
      turn() {
        side.sees = undefined;
        return side.resize(view.width, view.height);
      },
      ...{ step: go, frames: () => side.frames }
    });
  };
  let what;
  const naming = (call, words) =>
    async function (asked, ...rest) {
      what = words(asked);
      try {
        return await call(asked, ...rest);
      } finally {
        what = undefined;
      }
    };
  side.tapOn = naming(tapOn, asked =>
    typeof asked === 'string'
      ? asked
      : Object.values(asked)
          .filter(one => typeof one === 'string')
          .join(' ')
  );
  side.dragOn = naming(dragOn, asked =>
    typeof asked === 'string'
      ? asked
      : Object.values(asked)
          .filter(one => typeof one === 'string')
          .join(' ')
  );
  side.press = naming(press, String);
  side.down = async (x, y) => {
    side.presses.push(what ?? 'a place');
    await down(x, y);
  };
  // Wing's runtime catches what the game throws and shows it over the stage. The page itself hears nothing of it.
  let heardErrors = 0,
    heardUndrawn = 0;
  const caught = async () => {
    const { errors = [], failed, backend, fineness, undrawn = 0, refusals = [] } = await side.evaluate(gameState),
      fresh = [...errors.slice(heardErrors), ...(failed ? [failed] : [])];
    if (backend) side.backend = backend;
    if (fineness) side.fineness = Math.min(side.fineness ?? fineness, fineness);
    // A page that is loaded anew counts from nothing.
    side.undrawn = (side.undrawn ?? 0) + Math.max(0, undrawn - heardUndrawn);
    heardUndrawn = undrawn;
    side.refusals = [...new Set([...(side.refusals ?? []), ...refusals])];
    heardErrors = Math.max(heardErrors, errors.length);
    for (const one of fresh) side.note('exception', one);
    return [...new Set(fresh)];
  };
  const { reload, close } = side;
  side.reload = async to => {
    await caught();
    await lookAtShaders();
    await reload(to);
    heardErrors = heardUndrawn = 0;
    loads++;
  };
  side.close = async () => {
    // A page that is gone has nothing more to say.
    await caught().catch(() => {});
    await lookAtShaders().catch(() => {});
    await close();
  };
  let since = 0;
  side.shot = async given => {
    const { ahead } = await side.align(await side.comes(`shot ${given}`));
    await shot(given);
    const [label, picture] = [...side.pictures].at(-1),
      screen = {
        picture,
        density: shared.density,
        told: await side.scene(),
        took: side.frames - since,
        later: [],
        on: await side.hear()
      };
    // An island that floats and a light that runs over a title go by the clock of the page, and not by when their scene
    // came. So this game is seen as well when its clock tells what that of the other game tells in one of its pictures.
    const own = ahead[isFirst ? 1 : 0] ?? 0,
      ends = LATER.map((_, n) => LATER.slice(0, n + 1).reduce((sum, more) => sum + more)),
      alike = [0, ...ends].map(at => at + own).filter(at => at > 0 && at < ends.at(-1));
    screen.ahead = own;
    screen.moments = [[0, picture]];
    for (const at of [...new Set([...ends, ...alike])].sort((one, two) => one - two)) {
      await side.step(at - screen.moments.at(-1)[0]);
      await shot(`${label} +${at}`);
      const [later, file] = [...side.pictures].at(-1);
      side.pictures.delete(later);
      screen.moments.push([at, file]);
      if (ends.includes(at)) screen.later.push(file);
    }
    screen.late = await side.scene();
    screen.after = await side.hear();
    const errors = await caught();
    if (errors.length) screen.errors = errors.map(one => one.split('\n')[0].slice(0, 300));
    side.screens.set(label, screen);
    since = side.frames;
  };
  return side;
}

/**
 * Where the games agree on the time of day, once for every time that their pages were loaded: a game may take its chance
 * from it. The new one goes by that of the original, whose own clock counts by the day and has to run on. Two versions of
 * one game have no original beside them, so both go by the times at which it was played before, which `noted` holds. For
 * one that nobody noted a full ten seconds will do, as a page never takes quite as long to load. After `over` nobody waits
 * any longer.
 */
export function createMeetings(noted) {
  const days = [],
    told = [];
  let isOver = false;
  const at = nth => {
    const day = (days[nth] ??= Promise.withResolvers());
    if (isOver) day.resolve();
    return day.promise;
  };
  return {
    told,
    /** The time that `name` has to go on from, or nothing where its own is right. */
    async dayOf(name, { nth, day }) {
      if (name === 'old') {
        const right = noted ? (noted[nth - 1] ?? Math.ceil(day / ROUND_MS) * ROUND_MS) : day;
        at(nth);
        days[nth].resolve(right);
        told[nth - 1] = right;
        return noted && right;
      }
      if (name === 'new') return at(nth);
      const heard = noted && (await at(nth));
      return heard && heard + LATE_START * FRAME_MS;
    },
    over() {
      isOver = true;
      days.forEach(day => day.resolve());
    }
  };
}

/**
 * Plays one steps file on every side at once. Each side is a player who comes for the first time. `change` is there when
 * all of them are versions of one game: `days` holds the times at which it was played before, and `course` the way that it
 * went then. Answers with both as they were now.
 */
export async function playSides(browser, plans, { run, storage }, { control, change, ...shared }, milliseconds) {
  const meetings = createMeetings(change?.days),
    trail = change && createTrail(),
    point = createMeetingPoint(plans.map(({ name }) => name));
  // All of them open before any plays: a game that already runs takes the time in which another one has to start.
  const sides = await Promise.all(
    plans.map(({ name, ...plan }) =>
      openPlayer(browser, name, {
        ...{ ...shared, meetings, trail, point, milliseconds, course: change?.course },
        ...{ control: control(storage), ...plan }
      })
    )
  );
  await Promise.all(
    sides.map(async (side, n) => {
      if (!side.failures.length) await playSide(side, () => run(side.asked()), milliseconds);
      point.leave(plans[n].name);
      // The new game waits no longer for one that never came so far.
      if (plans[n].name === 'old') {
        meetings.over();
        trail?.over();
      }
      // Where the original shows nothing, two games are alike whatever the new one does. Nobody knows whether the stage
      // of a game of Egret 7 is empty.
      const shows = [...side.screens.keys()].some(label => !plans[n].classic || !side.blank.has(label)),
        isAsked = plans[n].name === 'old' || (change && plans[n].name === 'new');
      if (isAsked && !shows && !side.states.size && !side.failures.length)
        side.failures.push(
          side.screens.size ? 'The stage was empty in every picture.' : 'They took no picture. Is an `await` missing?'
        );
    })
  );
  await Promise.all(sides.map(side => side.close()));
  return Object.assign(sides, { days: meetings.told, places: sides[1]?.places ?? [] });
}

/**
 * Tells whether the files of the original hold some words. A game may put them together with numbers and marks, or give
 * a part of them another colour with tags.
 */
export function wordsUnder(root) {
  const files = keysUnder(root).filter(key => /\.(?:js|json|txt|csv|xml|exml|html?)$/i.test(key)),
    text = files
      .map(key => fs.readFileSync(path.join(root, key), 'utf8'))
      .join('\n')
      .replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
      .replace(/\\n|\s+/g, ''),
    bare = text.replace(/<[^<>]{1,99}>/g, '');
  return words => words.split(/[\d\p{P}\p{S}\s]+/u).every(piece => text.includes(piece) || bare.includes(piece));
}

/**
 * Judges one screen that both sides showed. `chance` holds `again`, the screen of the original's second run, `fickle`, the
 * objects whose words chance picks, and `holds`, which knows the words of the original.
 */
export function judgeScreen(old, next, out, { again, ...chance } = {}) {
  const { seen, apart, ...looks } = compareScreens(old, next, { again, ...chance, out }),
    words = compareWords(old, next, { seen, again: apart ? undefined : again, ...chance }),
    slower = next.took - old.took,
    // Where the original itself takes longer one time than the other, chance decides.
    isLuck = Math.abs((again?.took ?? old.took) - old.took) > SLOW,
    // What an earlier version of the game reported as well is not new.
    errors = (next.errors ?? []).filter(one => !old.errors?.includes(one));
  return {
    ...looks,
    status: errors.length
      ? 'different'
      : worstOf([
          looks.status,
          ...words.map(note => note.status),
          slower > VERY_SLOW && !isLuck ? 'different' : slower > SLOW ? 'close' : 'same'
        ]),
    words,
    ...(errors.length && { errors }),
    ...(apart && { apart }),
    ...(Math.abs(slower) > SLOW && { slower: Math.round(slower / 6) / 10 })
  };
}

/** What a script threw, by its message. The engine catches what a press throws and only logs it. */
const THROWN = /^(?:(?:logged )?exception|error(?=: \w*Error\b.*\| +at )): (?:\w*Error: )?(.*?)(?: \| |$)/,
  /** The engine logs its own findings too, such as a picture that it was not given. They stop nothing. */
  FOUND = /^error: (?:Aggregate)?Error\b[^|]*\| +at [^|]*\/vendor\//;
/** What a game threw, each message once, and the files that it lacks. */
export const troublesOf = list => [
  ...new Set(
    list
      .filter(one => !FOUND.test(one))
      .flatMap(one => THROWN.exec(one)?.[1] ?? (one.startsWith('missing file') ? one : []))
  )
];
/** Whether the new game has trouble that the original has not: something else was thrown, or more files are missing. */
export function breaks({ old, new: next }) {
  const lacks = list => list.filter(one => one.startsWith('missing file')).length,
    [before, after] = [old, next].map(list =>
      list.filter(one => !FOUND.test(one)).flatMap(one => THROWN.exec(one)?.[1] ?? [])
    );
  return lacks(next) > lacks(old) || after.some(one => !before.includes(one));
}

/** A save that is still text holds what is written in it. */
function readValue(value) {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
/**
 * Whether a value of the new game is that of the original wherever two runs of the original agree. Only what differs
 * between those two, such as a time in a save, is left to chance.
 */
export function agrees(old, again, next) {
  const [one, other, own] = [old, again, next].map(readValue),
    holds = value => value !== null && typeof value === 'object',
    names = value => Object.keys(value).sort();
  if (isDeepStrictEqual(one, other)) return isDeepStrictEqual(one, own);
  if (!holds(one) || !holds(other)) return true;
  if (!holds(own) || Array.isArray(one) !== Array.isArray(own)) return false;
  // How long a list is may be chance as well, and so may be a name, such as the number of an order. Where chance picks
  // the entries of a list, some of them are alike by chance.
  const isFixed = isDeepStrictEqual(names(one), names(other)),
    isPicked = () => one.some((value, n) => !holds(value) && value !== other[n]);
  if (Array.isArray(one) && (!isFixed || isPicked())) return true;
  if (isFixed && !isDeepStrictEqual(names(one), names(own))) return false;
  return names(one).every(
    name => !Object.hasOwn(other, name) || (Object.hasOwn(own, name) && agrees(one[name], other[name], own[name]))
  );
}

/** Says how the sounds of the original sound, for those of the new game that no file and no record explains. */
async function printOriginals(browser, root, files) {
  const server = await serve(root, true),
    page = await browser.newPage();
  try {
    await page.route(server.url + 'blank', route => route.fulfill({ contentType: 'text/html', body: '' }));
    await page.addInitScript(printSounds);
    await page.goto(server.url + 'blank');
    return await page.evaluate(printsOf, files.map(encodeURI));
  } finally {
    await page.close();
    server.close();
  }
}

/**
 * Plays the original and the new game with every steps file, and judges what both showed and played. The original plays
 * once more beside them with its random numbers turned over and some frames later: where it is not like itself, chance or
 * time decides, and the new game is not held to it.
 */
async function playAll(options, steps, { ledger, study, before, web, project, earlier, out }) {
  const { days = {}, origin: noted } = notesOf(project),
    { old: oldLook, next: nextLook } = LOOKS[ledger.origin ?? noted ?? 'egret5'],
    courses = coursesIn(project && path.join(project, COURSES)),
    view = viewOf(options.view, ledger.page),
    density = options.density ?? 1,
    milliseconds = (options.seconds ?? 300) * 1000,
    oldRoot = before ?? (options.old ? path.resolve(options.old) : path.join(study, 'original', 'web')),
    resources = ledger.resources.filter(one => one.file),
    // A build of Cocos Creator calls its files by the ids of the assets.
    keys = !before && isFile(path.join(study, NAMES)) ? readJson(path.join(study, NAMES)) : undefined,
    images = ledger.resources.flatMap(item =>
      item.type === 'image' ? [item.name] : item.holds === 'sheet' ? (item.parts ?? []) : []
    ),
    originals = keysUnder(oldRoot)
      .filter(key => SOUND.test(key))
      .map(file => ({
        file,
        name: resources.find(one => one.file === file)?.name ?? keys?.[ASSET_ID.exec(file)?.[0]] ?? file,
        sha256: hash(fs.readFileSync(path.join(oldRoot, file)))
      })),
    known = originals.map(one => one.sha256),
    servers = [],
    several = steps.length > 1,
    shown = [],
    screens = [],
    played = [],
    states = [],
    lists = { errors: { old: [], new: [] }, failures: { old: [], new: [], again: [] } },
    unanswered = { old: new Set(), new: new Set() },
    looks = [],
    drew = new Set(),
    backends = new Set(),
    finenesses = [],
    undrawn = { frames: 0, why: new Set() },
    fileOf = createFileNames(),
    browser = await openBrowser(options, 'gpu');
  const rewrite = {
      ...{ classic: false, look: nextLook, ready: begin, names: namesIn(project), keys: callsIn(project, images) },
      async before(page) {
        if (options.backend === 'webgl2') await page.addInitScript(hideWebGpu);
        await page.addInitScript(awaitDevice);
        await page.addInitScript(hearRefusals);
        if (study && isFile(path.join(study, 'shaders.json'))) await page.addInitScript(keepWorn);
      }
    },
    // What it is held against: the original, or an earlier version of the rewrite.
    first = before
      ? { ...rewrite, names: namesIn(earlier ?? project), keys: callsIn(earlier ?? project, images) }
      : {
          ...{ classic: true, look: oldLook, before: page => page.addInitScript(watchShaders), keys: keys ?? images }
        };
  const plans = [
    { ...first, name: 'old', root: oldRoot },
    { ...rewrite, name: 'new', root: web },
    {
      ...{ ...first, name: 'again', root: oldRoot, out: path.join(out, 'again') },
      async before(page) {
        if (before) await rewrite.before(page);
        await page.addInitScript(turnChance);
      },
      async ready(page) {
        await first.ready?.(page);
        await page.evaluate(frames => window.__compare.step(frames), LATE_START);
      }
    }
  ];
  fs.mkdirSync(path.join(out, 'again'));
  try {
    const live = options.live && createLive(options.live),
      forecast = createForecast(
        steps.map(one => courses[one.name]?.places.reduce((sum, [, frames]) => sum + frames, 0))
      ),
      runs = await abreast(steps, async (one, index) => {
        const [en, zh] = options.called?.[one.name] ?? [one.name, one.name];
        options.tell?.(
          `Playing ${en} (${index + 1} of ${steps.length})`,
          `两边同玩 ${zh}（第 ${index + 1} 条，共 ${steps.length} 条）`,
          forecast.begins(index)
        );
        const shared = {
          live: live?.way(index, steps.length, one.frames),
          ...{ view, density, language: options.language ?? 'zh-CN', query: queryOf(options, one.query) },
          ...(options.turned && {
            turned: nextLook.isTurned ? { width: view.height, height: view.width } : onItsSide(view, ledger.page)
          }),
          ...{ out, servers, known, control: storage => controlOf(options, storage) },
          ...(before && {
            change: {
              days: days[one.name] ?? [],
              ...(courses[one.name] && {
                course: { places: courses[one.name].places, isSame: courses[one.name].steps === one.print }
              })
            }
          }),
          // `level` may have a picture `2-start`, and `level-2` one called `start`.
          fileOf: label => fileOf(several ? `${one.name}: ${label}` : label)
        };
        const sides = await playSides(browser, plans, one, shared, milliseconds);
        forecast.ends(index);
        return { ...one, fileOf: shared.fileOf, sides };
      });
    for (const one of runs) {
      const [old, next, again] = one.sides,
        within = text => (several ? `${one.name}: ${text}` : text);
      for (const label of new Set([...old.screens.keys(), ...next.screens.keys()]))
        shown.push({
          name: within(label),
          steps: one.name,
          file: one.fileOf(label),
          sides: one.sides.map(side => side.screens.get(label))
        });
      for (const name of old.states.keys())
        if (next.states.has(name)) {
          const values = { old: old.states.get(name), new: next.states.get(name) },
            holds = again.states.has(name) && agrees(values.old, again.states.get(name), values.new);
          states.push({
            name: within(name),
            steps: one.name,
            ...values,
            status: isDeepStrictEqual(values.old, values.new) ? 'same' : holds ? 'close' : 'different'
          });
        }
      for (const [name, side] of Object.entries({ old, new: next })) {
        lists.errors[name].push(...side.errors.values());
        for (const address of side.unanswered) unanswered[name].add(address);
      }
      if (next.backend) backends.add(next.backend);
      if (next.fineness) finenesses.push(next.fineness);
      undrawn.frames += next.undrawn ?? 0;
      for (const one of next.refusals ?? []) undrawn.why.add(one);
      if (options.backend && next.backend && next.backend !== options.backend)
        next.failures.push(`It drew with ${BACKENDS[next.backend]}, not with ${BACKENDS[options.backend]}.`);
      for (const [name, side] of Object.entries({ old, new: next, again }))
        lists.failures[name].push(...side.failures.map(within));
      // Every steps file has a page, and counts its objects from the beginning.
      looks.push(next.looks.flat().map(look => ({ ...look, id: `${one.name} ${look.id}` })));
      for (const source of old.drew) drew.add(source);
      played.push({ name: one.name, old, new: next, again, days: one.sides.days });
    }
    // A version that is held against an earlier one goes the course of the migration, which had the original beside it.
    if (!before)
      keepCourses(
        path.join(out, path.basename(COURSES)),
        Object.fromEntries(
          runs
            .filter(one => one.sides.places.length)
            .map(one => [one.name, { steps: one.print, places: one.sides.places }])
        )
      );
    const strange = played.flatMap(part => part.new.heard).some(one => !known.includes(one.sha256));
    if (strange && originals.length) {
      const prints = await printOriginals(
        browser,
        oldRoot,
        originals.map(one => one.file)
      );
      for (const one of originals) Object.assign(one, prints[encodeURI(one.file)]);
    }
  } finally {
    for (const server of await Promise.all(servers)) server.close();
    await browser.close().catch(() => {});
  }
  const judged = createForecast(shown.map(() => 1));
  let said = -Infinity;
  const chance = {
    fickle: ficklePaths(
      shown.map(({ sides: [old, , again] }) => [old?.told, again?.told]).filter(pair => pair.every(Boolean))
    ),
    holds: wordsUnder(oldRoot),
    isChange: Boolean(before)
  };
  for (const [n, { name, steps, file, sides }] of shown.entries()) {
    const [old, next, again] = sides,
      left = judged.begins(n);
    judged.ends(n);
    if (Date.now() - said > SAYS_MS) {
      options.tell?.(
        `Judging the pictures (${n + 1} of ${shown.length})`,
        `对照画面（第 ${n + 1} 幅，共 ${shown.length} 幅）`,
        left
      );
      // Nothing gets out while pictures are judged.
      await new Promise(go => setImmediate(go));
      said = Date.now();
    }
    if (!old || !next) {
      screens.push({ name, steps, status: 'missing', on: old ? 'old' : 'new', file });
      continue;
    }
    const mark = `diff-${file}.png`;
    screens.push({
      name,
      steps,
      ...judgeScreen(old, next, path.join(out, mark), { ...chance, again }),
      file,
      ...(isFile(path.join(out, mark)) && { mark })
    });
    // What came some frames later was for the judge alone. Where they differ somebody may still want to see why.
    if (screens.at(-1).status !== 'different')
      for (const { moments = [] } of [old, next]) for (const [, later] of moments.slice(1)) rm(later);
    for (const [side, { told }] of Object.entries({ old, new: next }))
      fs.writeFileSync(path.join(out, `${side}-${file}.json`), JSON.stringify(told));
  }
  rm(path.join(out, 'again'));
  const coded = madeSounds(played.flatMap(part => [...part.old.heard, ...part.again.heard])),
    ear = createEar({
      originals: [...originals, ...coded],
      made: soundRecords([project, web].filter(Boolean), resources)
    }),
    named = side =>
      inChorus(side.heard, coded).map(sound => {
        if (!sound) return undefined;
        const { loud, high, tones, ...one } = sound,
          { scale = 1, ...found } = ear(sound);
        return { ...one, ...found, scale, volume: one.volume * scale };
      }),
    parts = played.map(part => ({
      name: part.name,
      ...Object.fromEntries(
        // A second run that stopped on its way says nothing of what comes after that.
        ['old', 'new', ...(part.again.failures.length ? [] : ['again'])].map(name => {
          const side = part[name],
            sounds = named(side);
          const [on, after] = ['on', 'after'].map(
            when =>
              new Map(
                [...side.screens].map(([label, screen]) => [
                  several ? `${part.name}: ${label}` : label,
                  screen[when].flatMap(({ index, volume }) =>
                    sounds[index] ? [{ ...sounds[index], volume: volume * sounds[index].scale }] : []
                  )
                ])
              )
          );
          return [name, { sounds: sounds.filter(Boolean), presses: side.presses, on, after }];
        })
      )
    })),
    sounds = compareSounds(parts),
    all = name =>
      parts.flatMap(part =>
        part[name].sounds.map(({ name: file, at, loop, volume, resource, by }) => ({
          ...(several && { steps: part.name }),
          at,
          name: file,
          loop,
          volume,
          resource,
          by
        }))
      );
  return {
    view: `${view.width}x${view.height}@${density}`,
    ...(options.turned && { turned: true }),
    ...(backends.size && { backend: [...backends].map(one => BACKENDS[one] ?? one).join(', ') }),
    ...(finenesses.length &&
      !settlesSharpness([project, web]) && { fineness: Math.round(Math.min(...finenesses) * 100) / 100 }),
    ...(undrawn.frames && { undrawn: { frames: undrawn.frames, why: [...undrawn.why] } }),
    ...((unanswered.old.size || unanswered.new.size) && {
      unanswered: { old: [...unanswered.old], new: [...unanswered.new] }
    }),
    steps: played.map(part => part.name),
    // Parameters by their names alone: one may be a key that opens an account.
    starts: steps.map(({ name, storage, query }, n) => ({
      name,
      saved: Object.keys(controlOf(options, storage).storage ?? {}).length,
      parameters: [...new Set(new URLSearchParams(queryOf(options, query)).keys())],
      ...(played[n].days.length && { days: played[n].days })
    })),
    renamed: played.flatMap(part =>
      [...part.new.renamed.values()].map(({ what, before: was, now }) => {
        const anew = askedAnew(what, was, now);
        return {
          steps: part.name,
          what,
          now: anew.what,
          names: anew.names,
          ...(was.by !== undefined && { was: was.by })
        };
      })
    ),
    screens,
    states,
    shaders: { seen: gatherLooks(looks), wasWorn: [...drew] },
    ...lists,
    sounds: { ...sounds, old: all('old'), new: all('new') }
  };
}

export const reviewRewrite = options => inNewFolder(options.out, 'REVIEW_OUTPUT', out => reviewInto(out, options));

/**
 * Holds the web pages of a rewrite against those of an earlier version of it, with the same steps. Nothing of the
 * original is needed for this. `page` gives the size of the stage.
 */
export const reviewChange = ({ before, game, page, project, earlier, ...options }) =>
  inNewFolder(options.out, 'REVIEW_OUTPUT', async out => {
    const began = Date.now(),
      steps = await loadSteps(options.steps, 'REVIEW_INPUT', options.confined);
    if (!steps.length) refuse('REVIEW_INPUT', 'There are no steps to play.');
    fs.mkdirSync(out, { recursive: true });
    const seen = await playAll(options, steps, {
        ...{ ledger: { page, resources: picturesOf(project), units: [] }, before, web: game, project, earlier, out }
      }),
      account = { ...checkLedger([], {}, () => undefined) };
    return finish(out, {
      ...{ seen, shaders: [], account, web: game, project, began },
      change: options.change ?? { from: ['', ''] }
    });
  });

/** What a project holds of how it was played before. Its owner may have made it without this tool. */
export function notesOf(project) {
  const file = project && path.join(project, PLAY);
  return file && isFile(file) ? readJson(file) : {};
}

/** Under which names the steps of a project find each thing by now. One that stands in several places may have several. */
const namesIn = project =>
  Object.fromEntries(
    [...Map.groupBy(notesOf(project).names ?? [], ([what]) => JSON.stringify(what))].map(([what, list]) => [
      what,
      list.map(([, now]) => now)
    ])
  );

/**
 * What the original calls the pictures of a project, by their slots. One that it shows with its empty edges as well as
 * without them has two slots, and only one name there.
 */
export function callsIn(project, names) {
  const file = path.join(project ?? '', 'design/assets.json'),
    origins = project && isFile(file) ? readJson(file) : {},
    calls = Object.fromEntries(names.map(name => [name, name]));
  for (const [slot, { from }] of Object.entries(origins)) {
    const own = slot.replace(/-whole$/, '');
    if (own !== slot && origins[own]?.from === from) calls[slot] = own;
  }
  return calls;
}

/** The pictures of a project by the names of their slots. */
function picturesOf(project) {
  const file = path.join(project, 'slots.json'),
    { slots = [] } = isFile(file) ? readJson(file) : {};
  return slots
    .filter(one => /\.(?:png|jpe?g|webp|svg)$/i.test(one.file ?? ''))
    .map(({ id }) => ({ name: id, type: 'image' }));
}

/** Holds the shaders against those of the original, once the pages of both games are there. */
async function drawShaders(options, { study, web, project, out, seen }) {
  if (options['no-shaders'] || !isFile(path.join(study, 'shaders.json')) || !(web || seen || options.engine)) return [];
  const browser = await openBrowser(options, 'gpu');
  try {
    return await compareShaders({
      ...{ study, project: project ?? web, out, browser, tell: options.tell, ...seen?.shaders },
      root: options.old ? path.resolve(options.old) : path.join(study, 'original', 'web'),
      engine: options.engine ? path.resolve(options.engine) : engineOf(web),
      backend: options.backend
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

async function reviewInto(out, options) {
  const study = path.resolve(options.study),
    began = Date.now();
  if (!isFile(path.join(study, 'ledger.json')))
    refuse('REVIEW_INPUT', '--study is a folder that `egret-migrate study` wrote.');
  if (options.backend !== undefined && !Object.hasOwn(BACKENDS, options.backend))
    refuse('REVIEW_INPUT', '--backend is webgpu or webgl2.');
  const { web, project } = findGame(options),
    steps = await loadSteps(options.steps, 'REVIEW_INPUT', options.confined),
    ledger = readJson(path.join(study, 'ledger.json'));
  if (steps.length && !web)
    refuse(
      'REVIEW_INPUT',
      'The project holds no web pages to play. Export the game for the web in Wing, and pass that folder as --game and the project as --project.'
    );
  fs.mkdirSync(out, { recursive: true });
  const { differences, ...account } = readLedger(ledger.units, project ?? web),
    seen = steps.length ? await playAll(options, steps, { ledger, study, web, project, out }) : undefined,
    shaders = await drawShaders(options, { study, web, project, out, seen }),
    idle = explain(
      { screens: [], sounds: { notes: [] }, states: [], ...seen, shaders },
      seen
        ? differences
        : Object.fromEntries(Object.entries(differences ?? {}).filter(([name]) => /^shader /.test(name)))
    );
  return finish(out, {
    ...{ seen, shaders, web, project, began, idle },
    account: { ...account, blank: path.join(study, 'design', 'ledger.json') }
  });
}

/**
 * Where the steps stopped, way by way: in `both` versions at the same place, in the one before a change alone, or in the
 * one after it. Each line of `failures` begins with the way when there are several of them.
 */
export function stopsOf({ steps = [], failures }) {
  const linesOf = (side, name) =>
    failures[side]
      .filter(line => steps.length < 2 || line.startsWith(`${name}: `))
      .map(line => (steps.length < 2 ? line : line.slice(name.length + 2)));
  return steps
    .map(name => {
      const [before, after] = ['old', 'new'].map(side => linesOf(side, name));
      return {
        name,
        both: before.filter(line => after.includes(line)),
        old: before.filter(line => !after.includes(line)),
        new: after.filter(line => !before.includes(line))
      };
    })
    .filter(({ both, old, new: now }) => both.length + old.length + now.length > 0);
}

/** Writes the report of what was seen, and what it comes to. */
function finish(out, { seen, shaders, account, idle, web, project, began, change }) {
  const count = status => seen?.screens.filter(one => one.status === status).length ?? 0;
  const {
      screens = [],
      view,
      turned,
      backend,
      fineness,
      undrawn,
      starts = [],
      unanswered,
      states = [],
      steps = [],
      renamed: others = [],
      sounds = { status: 'same', notes: [], old: [], new: [] }
    } = seen ?? {},
    { errors, failures } = seen ?? { errors: { old: [], new: [] }, failures: { old: [], new: [], again: [] } };
  const stops = change ? stopsOf({ steps, failures }) : [],
    // Two versions of one game call a file the same, so that another one that is missing is new trouble.
    [known, now] = [errors.old, errors.new].map(troublesOf),
    fresh = now.filter(one => !known.includes(one)),
    broken = change
      ? stops.some(one => one.old.length + one.new.length > 0) || others.length > 0 || fresh.length > 0
      : failures.old.length > 0 || failures.new.length > 0 || breaks(errors),
    found =
      seen &&
      worstOf([
        ...shaders.map(one => mildly(one.status)),
        ...screens.map(one => mildly(one.status)),
        sounds.status,
        ...states.map(one => mildly(one.status)),
        broken ? 'different' : 'same'
      ]),
    result = {
      schemaVersion: 1,
      status: seen
        ? // Where both versions stop at the same place, the change is not to blame, and nobody has seen the rest.
          stops.length && found !== 'different'
          ? 'incomplete'
          : found
        : shaders.some(one => mildly(one.status) === 'different')
          ? 'different'
          : 'not compared',
      ...(shaders.length && { shaders }),
      ...(view && { view }),
      ...(turned && { turned }),
      ...(backend && { backend }),
      ...(fineness && { fineness }),
      ...(undrawn && { undrawn }),
      ...(starts.length && { starts }),
      ...(unanswered && { unanswered }),
      ledger: { ...account, ...(idle?.length && { idle }) },
      ...(change && { change, steps, stops }),
      ...(others.length && { renamed: others }),
      screens: {
        same: count('same'),
        close: count('close'),
        explained: count('explained'),
        different: count('different'),
        missing: count('missing'),
        list: screens
      },
      ...{ sounds, states, errors, failures },
      ...(web && isStale(web, project) && { stale: true }),
      ...{ game: web ?? null, project: project ?? null, out },
      seconds: Math.round((Date.now() - began) / 100) / 10
    };
  fs.writeFileSync(path.join(out, 'review.json'), json(result));
  fs.writeFileSync(path.join(out, 'review.txt'), reviewText(result));
  fs.writeFileSync(path.join(out, 'index.html'), reviewPage(result));
  return result;
}
