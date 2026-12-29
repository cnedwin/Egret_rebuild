// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the game piece by piece, several at once. A piece goes from an agent through the checks and the eyes of
 * another agent into the project. Once every piece that a way through the game needs is there, the way is played in
 * both games, and what differs goes back to an agent. A piece that nobody brings further is set aside with the reason,
 * and the others go on.
 */
import fs from 'node:fs';
import path from 'node:path';
import { rm } from '../files.mjs';
import { json } from '../inspect.mjs';
import { originOf } from '../origins/index.mjs';
import { checkLedger, COURSES, coursesIn, keepCourses } from '../rewrite/review.mjs';
import { saysAll, wantedOf, wishIn } from './alike.mjs';
import { checkPiece, joinPart, LEDGER, lookAtPart, partPlace, readJson, textIn, writePart } from './gates.mjs';
import {
  changedByHand,
  changedFiles,
  closeFolder,
  DESK,
  git,
  giveBack,
  headOf,
  isLean,
  keep,
  openFolder,
  overlookOwn,
  takeOver
} from './git.mjs';
import { remember, usually } from './pace.mjs';
import {
  againText,
  confirmText,
  findingsText,
  jsonIn,
  judgeText,
  linesOf,
  notesText,
  pieceText,
  secondText,
  walkText
} from './prompts.mjs';
import { createTurns } from './turns.mjs';
import { isPiece, mendedOf, NO_WAY, nameOfJob, outdatedIn, toOwner, versionOf } from './words.mjs';

/** So many turns without any progress: then the agent begins anew, another one tries, and the piece is set aside. */
const FRESH = 2,
  OTHER = 3,
  ASIDE = 5,
  MOST_TURNS = 30,
  /** What counts as progress: a picture that comes closer is worth something before it is right. */
  STEP = 0.05,
  /** How often one may try to bring what it mended into the project. */
  MENDS = 5,
  /** So much of an answer to what was found is told to whoever looks next, and so many findings to whoever watches. */
  MOST_REPLY = 4000,
  MOST_SEEN = 12,
  /** So long may the sentence be that tells what was mended. */
  MOST_DID = 200,
  MOST_ANSWER = 500,
  /** How often another agent looks at one piece, and then at whether what it found last is mended. */
  LOOKS = 2,
  CONFIRMS = 2,
  /** How much of what an agent decided has to be in an earlier line, so that it is the same once more. */
  /** What is left when only the owner has said something. */
  ONLY_SAID =
    'Nothing: every check passed. But the owner of the game said something meanwhile, which stands below. Do what it asks of your files. When it has nothing to do with them, change nothing.',
  /** What an agent is told and shown of a comparison. */
  MOST_WORDS = 12_000,
  MOST_PICTURES = 6,
  /** What a page says that the computer kept from working, and not the game. */
  HICCUP = /did not start within|Timeout \d+ms exceeded|Target (?:page|closed)|browser has been closed|crashed/,
  /** What says that a computer draws slowly, or has much else to do. The ways get so many times as long, at most. */
  LATE = /The time ran out/,
  PATIENCE = 9,
  /** What the project showed before there was a game, each used by the one before it alone. */
  GALLERY = ['src/scenes/gallery.ts', 'src/skins/all.ts'];

/** Lets one at a time do something: change the project, or have the browser. */
function createLock() {
  let last = Promise.resolve();
  return run => {
    const mine = last.then(run);
    last = mine.catch(() => {});
    return mine;
  };
}

export { isPiece };
/** Whether a job plays the ways of others once more, in another window or last of all. */
export const isWindow = job => Boolean(job.view || job.whole);
export const isOver = job => job.status === 'done' || job.status === 'aside';
const isIn = job => job.status === 'done' || job.joined === true,
  /** What a window lacks when no way through the game agrees. */
  ANY_WAY = '*',
  /** What makes a difference to a player, among the files of a project. */
  isOfGame = file => !/^(?:docs|tests|design(?!\/steps\/))\/|^[^/]+\.md$/.test(file),
  /** What was changed when the game itself is as it was: the steps that play it, or only what is noted of it. */
  onlyIn = files =>
    files.some(file => isOfGame(file) && !file.startsWith('design/'))
      ? undefined
      : files.some(file => file.startsWith('design/steps/'))
        ? 'steps'
        : 'notes',
  /** Findings as whoever watches reads them. */
  toldOf = findings => findings.slice(0, MOST_SEEN).map(one => toOwner(one.player || one.what).slice(0, 300));

/** The files of the game itself that are otherwise than in an earlier version, or nothing where that is not known. */
export async function gameFilesSince(project, version) {
  const told = version && (await git(project, ['diff', '--name-only', '-z', version, 'HEAD'], { quiet: true }));
  return told?.split('\0').filter(one => one && isOfGame(one));
}

/**
 * Takes in what the owner changed in the project since the tool wrote there last, committed or not, so that nobody takes
 * it for a mistake later. It comes before everything that the tool itself does to the project.
 */
export async function takeByHand(state, project, chinese) {
  await overlookOwn(project);
  const { run } = state,
    isLoose = (await changedByHand(project)) && (await keep(project, versionOf('by-hand', chinese))),
    before = run.keptAt,
    files = (await gameFilesSince(project, before ?? (isLoose ? 'HEAD~1' : undefined))) ?? [];
  await noteKept(state, project);
  if (!isLoose && !files.length) return;
  state.change(() => {
    // Nobody has compared the game since. What is told of its screens is of the version before.
    if (files.length) run.outdated = { since: Date.now(), version: outdatedIn(run)?.version ?? before };
    run.byHand = [...new Set([...(run.byHand ?? []), ...files])];
  });
  state.note('by-hand');
}

/** Remembers how the tool left the project. What is otherwise later was changed by somebody else. */
export async function noteKept(state, project) {
  const head = await headOf(project);
  state.change(() => (state.run.keptAt = head));
}

/**
 * Where the edge between both pictures of a screen lies when somebody lays one over the other, as a part of its width:
 * just before what differs most, so that it is seen whole. Across a change it would show half of each.
 */
export function edgeOf({ regions = [], words = [] }, view = '') {
  const width = Number.parseInt(view, 10),
    told = regions.filter(one => one.at && one.status === 'different'),
    [most] = (told.length ? told : regions.filter(one => one.at)).toSorted(
      (one, other) => other.at[2] * other.at[3] - one.at[2] * one.at[3]
    ),
    [left, , wide = 0] = most?.at ?? words[0]?.at ?? [];
  if (!width || left === undefined || wide > 0.8 * width) return undefined;
  return Math.min(0.9, Math.max(0.06, left / width - 0.04));
}

/**
 * What is meant to be otherwise on a screen, by its key: what the owner takes as it is, or wants. A wish that could not be
 * done stands for nothing, and what held before it holds again.
 */
export function acceptedIn({ accepted = {}, jobs = [] }) {
  const held = { ...accepted };
  for (const one of jobs.toReversed())
    if (one.screen && one.status === 'aside' && !one.met && held[one.screen] === one.asked) held[one.screen] = one.was;
  return Object.fromEntries(Object.entries(held).filter(([, why]) => why));
}

/** What a job begins anew with once it was set aside. The turns that it took stay counted. */
export const afresh = job => ({
  ...{ status: 'waiting', again: true, why: undefined, idle: 0, best: undefined, looks: 0 },
  ...{ now: undefined, agreed: undefined, next: undefined, session: undefined, reasons: undefined },
  ...{ isSecond: undefined, checks: undefined, confirms: undefined },
  ...{ lost: undefined, tried: undefined, unchecked: undefined, lacks: undefined, leftOut: undefined },
  ...{ signs: undefined, behind: undefined },
  most: (job.turns ?? 0) + MOST_TURNS
});

/** How a job goes on that stood somewhere when its run ended. */
export function takeUp(job) {
  if (job.status === 'waiting' || job.status === 'done') return {};
  // What was set aside gets another chance, with what the owner said since.
  if (job.status === 'aside') return afresh(job);
  return {
    ...{ status: 'waiting', again: true, idle: 0 },
    // A turn that had ended is not taken again. Only what follows it is still to be done.
    ...(['checking', 'judged', 'joining'].includes(job.status) && { unchecked: true }),
    // Without its session the agent needs the whole task. That of a comparison is whole already.
    ...(isPiece(job) && !job.session && { next: undefined })
  };
}

/**
 * Whether a comparison looks at every shader by itself as well: the first one that plays both games does, and the last
 * look at the whole game. In between nobody has to hear of the same thing again.
 */
export const mindsShaders = (job, jobs) => Boolean(job.whole) || jobs.find(one => one.kind === 'walk')?.id === job.id;

/**
 * What of a comparison an agent has to mend, each in a few words. The ledger takes more than one way to judge, so it
 * counts only for the last look at the whole game.
 */
export function troublesOf(report, { whole = false } = {}) {
  const { screens, sounds, states = [], shaders = [], failures, errors, ledger } = report;
  return [
    ...failures.new.map(one => `stopped: ${one}`),
    ...errors.new
      .filter(one => !/^(?:logged )?warning: /.test(one) && !errors.old?.includes(one))
      .map(one => `error: ${one}`),
    ...screens.list
      .filter(one => one.status === 'different' || one.status === 'missing')
      .map(one => `${one.status}: ${one.name}`),
    ...(sounds.status === 'different' ? sounds.notes.map(one => `sound: ${one.sound} ${one.kind}`) : []),
    ...states.filter(one => one.status === 'different' || one.status === 'missing').map(one => `value: ${one.name}`),
    ...shaders.filter(one => one.status === 'different').map(one => `shader: ${one.name}`),
    ...(whole ? (ledger.unfinished ?? []).map(openEntry) : [])
  ];
}
/**
 * What tells the troubles of a comparison from each other, whichever way through the game met them: what stopped the steps,
 * what is shown at a place that differs, and each sound, value and shader.
 */
export function signsOf(report) {
  const about = text =>
      text
        .replace(/^[\w-]+: (?=(?:\w*Error|page)\b)/, '')
        .split(/\s*(?:\||\n)\s*at /)[0]
        .trim(),
    seen = report.screens.list
      .filter(one => one.status === 'different')
      .flatMap(({ regions = [], words = [] }) => [
        ...regions.filter(one => one.status === 'different').map(one => (one.old?.length ? one.old : one.new)?.join()),
        ...words.filter(one => one.status === 'different').map(one => one.object && `${one.kind} ${one.object}`)
      ]);
  return [
    ...new Set([
      ...[...report.failures.new, ...report.errors.new].map(about),
      ...seen.filter(Boolean),
      ...troublesOf(report).filter(one => /^(?:sound|value|shader): /.test(one))
    ])
  ];
}
/** What the owner wants of a job, until an agent did it, or found that nothing is to be done. */
const wishOf = ({ asked, met, heard }) => (asked && !met && !heard ? [`the owner asks: ${asked}`] : []),
  openEntry = ({ unit, thing }) => `ledger: ${unit}${thing ? ` > ${thing}` : ''}`,
  isOfLedger = trouble => trouble.startsWith('ledger: ');

const LEDGER_PART =
  /^# (?:Open entries of the ledger|Changed or dropped|Entries that the original does not know|Reasons for a difference)/;

/** The report of a comparison as an agent reads it: without the ledger, and without the screens that are `settled`. */
const wordsOf = (text, settled = []) => {
  const told = text
    .replace(/^The ledger .*\n/m, '')
    .split(/\n(?=# )/)
    .filter(part => !LEDGER_PART.test(part) && !settled.some(name => part.startsWith(`# ${name}: `)))
    .join('\n');
  return told.length > MOST_WORDS ? `${told.slice(0, MOST_WORDS)}\n… and more of the same kind.` : told.trim();
};

export const isLate = failure => LATE.test(failure);
/** Whether the computer kept a page from working. It says nothing of the game, and may go well the next time. */
export const isHiccup = failure => HICCUP.test(failure);
/** The steps files that something is told of, by what a comparison says. With one file it names none. */
export const waysTold = (steps, told) =>
  steps.filter(one => told.some(text => steps.length === 1 || text.startsWith(`${one.replace(/\.mjs$/, '')}: `)));
/** Those that the clock cut off. */
export const lateWays = (steps, failures) => waysTold(steps, Object.values(failures).flat().filter(isLate));
/** The ways of a job that agree with the original so far, with those that were just played, but for some. */
const agreedWith = (job, steps, but = []) => [
  ...new Set([...(job.agreed ?? []), ...steps.filter(one => !but.includes(one))])
];

/** The name of a screen in the album: the way on which it was seen, and what the steps call it. */
export const screenKey = ({ name, steps }) => (!steps || name.startsWith(`${steps}: `) ? name : `${steps}: ${name}`);

/**
 * Works on the jobs in `state` until none can go on. `kit` lends what the run knows: the folders, the ledger that the
 * study wrote, `play(steps, options)` for a comparison, and `rest(minutes)`, which ends early when the run is stopped.
 */
export async function workThrough(state, kit) {
  const { run } = state,
    { project, work, blank, agents, workers, typescript, signal, language } = kit,
    chinese = language === 'Chinese',
    origin = originOf(run),
    turns = createTurns(state, kit),
    inProject = createLock(),
    inBrowser = createLock(),
    jobOf = id => run.jobs.find(one => one.id === id),
    set = (job, more) =>
      state.change(() => {
        // Since when it is so, and how long that takes by what was seen before: the page shows time as it passes.
        if (more.status && more.status !== job.status)
          Object.assign(job, { since: Date.now(), expect: usually(run, job, more.status) });
        Object.assign(job, more);
      }),
    notesFor = job => [
      ...run.notes.filter(one => !one.job || one.job === job.id).map(one => one.text),
      ...run.jobs
        .filter(one => one.met && !one.back && one.id !== job.id)
        .map(one => {
          const back = run.decisions
            .filter(({ job: from, undone }) => undone && from === one.id)
            .map(({ text }) => text);
          return `This was changed on my wish, and stays so although the original has it otherwise: ${one.asked}${back.length ? ` But this part of it is to be as in the original again: ${back.join(' ')}` : ''}`;
        }),
      ...(run.byHand?.length
        ? [
            `I changed these files myself. What I changed in them stays, whatever the original does: ${run.byHand.join(', ')}`
          ]
        : [])
    ],
    folderOf = job => path.join(work, job.id),
    pieces = run.jobs.filter(isPiece);

  const took = (job, name, milliseconds) => state.change(() => remember(run, job, name, milliseconds));

  /** Who mended what by now, and how, by its sign. */
  const cures = new Map();
  /**
   * Whether an agent mends most of what a comparison found already, because another way through the game had it as well.
   * Two of them at one thing only get into each other's way, so this one makes room and is played again after that. It
   * does not for one that has to wait itself: a window waits until every way is over, and this one may be such a way.
   */
  function standsBack(job, signs) {
    const isMost = ({ id, signs: theirs = [] }) =>
        id !== job.id && signs.filter(one => theirs.includes(one)).length * 2 >= signs.length,
      goesOn = one => active.has(one.id) || canBegin(one),
      ahead = !job.asked && signs.length > 0 && run.jobs.find(one => isMost(one) && goesOn(one));
    if (!ahead) return false;
    set(job, { status: 'waiting', behind: ahead.id, tried: undefined });
    state.note('stands-back', { job: job.id, by: [false, true].map(zh => nameOfJob(ahead, zh, 2)) });
    return true;
  }

  /** What the owner said since whoever works on a job was told anything. */
  const unheard = job =>
    run.notes
      .slice(job.told ?? 0)
      .filter(one => !one.job || one.job === job.id)
      .map(one => one.text);

  /** One turn on a job. Whoever takes it goes on with the job, unless it only looks. */
  async function turn(job, text, { whole, readOnly = false, isShort = false, agent = job.agent } = {}) {
    // The owner may have said something since these words were put together.
    const late = readOnly ? [] : unheard(job).filter(one => !text.includes(one)),
      prompt = late.length ? `${text}\n${notesText(late)}` : text;
    if (!readOnly) set(job, { told: run.notes.length });
    const { spent, ...answer } = await turns.turn({
      ...{ job: job.id, folder: folderOf(job), agent, prompt, whole, readOnly },
      session: readOnly ? undefined : job.session,
      tell: ({ act, what, lines }) => state.live({ job: job.id, act, what, lines })
    });
    if (isShort) return answer;
    if (readOnly) took(job, 'looks', spent);
    else {
      if (!isPiece(job)) took(job, 'mends', spent);
      else if (!job.turns) took(job, 'turns', spent);
      set(job, { agent: answer.agent, session: answer.session });
    }
    return answer;
  }

  /** Whether what an agent says that it decided is what the owner had asked for. */
  const isYours = (job, line) => wishIn(line, wantedOf(run), job.back ? undefined : job.asked).yours;

  /** Notes what an agent asks of the owner or decided, once for each, and the name that the game is to have. */
  function hear(job, text) {
    const title = linesOf('TITLE', text).at(-1)?.slice(0, 80);
    if (title) {
      // The name stands in no file of the game that an agent could change, so this is all that is to be seen of it.
      if (job.asked && title !== run.title) set(job, { met: true });
      state.change(() => (run.title = run.renamed = title));
    }
    for (const line of linesOf('QUESTION', text).map(toOwner))
      if (!run.questions.some(one => one.text === line)) {
        state.change(() => run.questions.push({ job: job.id, text: line }));
        state.note('question', { job: job.id, text: line });
      }
    for (const line of linesOf('DECISION', text).map(toOwner)) {
      // Two that sound alike may be two changes, so only one that says nothing new is left out. One that held no longer
      // may hold again, unless its owner took it back while this was written.
      const isKnown = run.decisions.some(
        one => saysAll(one.text, line) && (one.undone ? unheard(job).length > 0 : !run.told?.[toOwner(one.text)]?.gone)
      );
      if (isKnown) continue;
      const yours = isYours(job, line);
      state.change(() => {
        if (run.told) delete run.told[line];
        run.decisions.push({ job: job.id, text: line, ...(yours && { yours }) });
      });
      if (!yours) state.note('decision', { job: job.id, text: line });
    }
    for (const line of job.maybe ? linesOf('ANSWERED', text) : []) {
      const question = run.questions[Number.parseInt(line, 10) - 1];
      if (question && !question.answer) state.change(() => (question.answer = job.asked));
    }
  }

  /**
   * Takes in how much is left after a turn. True as long as it is worth going on. `job.next` is what the agent hears.
   * A new session knows nothing, so it begins with the whole task. Without `open` something hid how much is left.
   */
  function goOn(job, open, next, whole) {
    const known = job.best !== undefined,
      better = open !== undefined && (!known || open <= job.best - STEP),
      idle = better ? 0 : (job.idle ?? 0) + 1;
    set(job, { best: better || open === undefined ? open : job.best, idle });
    if (idle >= ASIDE || job.turns >= (job.most ?? MOST_TURNS)) return false;
    const fresh = idle === FRESH || idle === OTHER;
    if (fresh) set(job, { session: undefined, ...(idle === OTHER && { agent: (job.agent ?? 0) + 1 }) });
    const told =
      known && idle ? `${next}\nAs much was left before your last turn. Take another way now, a simpler one.\n` : next;
    set(job, { next: job.session ? told : `${whole()}\n\n${told}`.trim() });
    if (fresh) {
      const isOther = idle === OTHER && agents.length > 1;
      state.note('anew', { job: job.id, ...(isOther && { agent: agents[job.agent % agents.length].name }) });
    }
    return true;
  }

  const check = job =>
    checkPiece({
      ...{ project, folder: folderOf(job), piece: job, pieces, blank, typescript, signal },
      habits: origin.habits
    });

  /** Brings what a piece holds into the project, or says what keeps it out. */
  const join = (job, message) =>
    inProject(async () => {
      const folder = folderOf(job);
      await takeByHand(state, project, chinese);
      const { moved, conflicts } = await takeOver(project, folder);
      if (conflicts.length || moved) {
        const again = await check(job);
        // Some hold no marks: one side deleted the file, or it is no text.
        if (conflicts.length)
          again.lines.unshift(
            'What you wrote and what others finished in the meantime collide in these files. Settle it so that both hold:',
            ...conflicts.map(one => `- ${one}`),
            ''
          );
        if (conflicts.length || again.counts.types || again.counts.tests) return again;
      }
      joinPart(folder);
      await keep(folder, message);
      set(job, { commit: await giveBack(project, folder, job.id, message), joined: true });
      await noteKept(state, project);
      return undefined;
    });

  async function setAside(job, why, lacks) {
    set(job, { status: 'aside', why, lacks, ended: Date.now(), signs: undefined });
    // What was otherwise on that screen went by this wish until now.
    const screen = run.screens?.[job.screen];
    if (screen?.found && !acceptedIn(run)[job.screen])
      state.change(() => Object.assign(screen, { status: screen.found, found: undefined }));
    state.note('aside', { job: job.id, why });
  }

  /** What could not begin without a piece begins once that is there after all. */
  function callBack(id) {
    for (const job of run.jobs)
      if (job.status === 'aside' && (job.lacks === id || job.lacks === ANY_WAY)) set(job, afresh(job));
  }

  /** The ways that a window shows: those that agree in the first one, and can be played in this one. */
  function waysOf({ steps, all = steps, leftOut = [] }) {
    const held = run.jobs
      .filter(one => one.status === 'aside' && !isPiece(one) && !isWindow(one) && !one.asked)
      .flatMap(one => one.steps);
    return all.filter(one => !held.includes(one) && !leftOut.includes(one));
  }

  /** What was changed after the last look at the whole game has to show that it broke nothing. */
  async function looksAgain() {
    const last = run.jobs.find(one => one.whole);
    if (last?.status !== 'done') return false;
    const isNew = waysOf(last).some(one => !last.steps.includes(one)),
      seen = last.playedAt;
    // Nobody knows which version a run of an earlier tool looked at, or one of versions that were begun anew since.
    if (!isNew && (await gameFilesSince(project, seen))?.length === 0) return false;
    set(last, afresh(last));
    state.note('looks-again', { job: last.id });
    return true;
  }

  /** What another agent finds when it compares a piece with the original. Nothing when it gives no answer to go by. */
  async function lookedAt(job) {
    for (let tries = 0; tries < 2; tries++) {
      const { text, failure } = await turn(job, judgeText(job, { language, origin }), {
          readOnly: true,
          agent: agents.length > 1 ? (job.agent ?? 0) + 1 : undefined
        }),
        findings = failure ? undefined : jsonIn(text)?.findings;
      if (Array.isArray(findings)) return findings.filter(one => one?.what);
    }
    return undefined;
  }

  /** What of the findings that another agent told last is still so. Nothing when it gives no answer to go by. */
  async function stillSo(job) {
    const { text, failure } = await turn(job, confirmText(job, job.checks, origin), {
        ...{ readOnly: true, isShort: true },
        agent: agents.length > 1 ? (job.agent ?? 0) + 1 : undefined
      }),
      still = failure ? undefined : jsonIn(text)?.still;
    return Array.isArray(still)
      ? job.checks.flatMap((one, n) => {
          const told = still.find(other => Number(other?.number ?? other) === n + 1);
          return told ? { ...one, ...(told.why && { why: String(told.why) }) } : [];
        })
      : undefined;
  }

  /** Takes the gallery out once the game no longer opens it. Not every agent can delete a file. */
  function dropGallery(folder) {
    const code = fs
      .readdirSync(path.join(folder, 'src'), { recursive: true })
      .map(one => `src/${one.split(path.sep).join('/')}`)
      .filter(one => /\.ts$/.test(one));
    for (const file of GALLERY) {
      const isUsed = code.some(
        one =>
          !GALLERY.includes(one) &&
          fs.readFileSync(path.join(folder, one), 'utf8').includes(`/${path.posix.basename(file, '.ts')}.ts'`)
      );
      if (isUsed) return;
      rm(path.join(folder, file));
    }
  }

  async function writePiece(job) {
    const folder = await inProject(() => openFolder(project, folderOf(job), job.id));
    writePart(project, folder, job);
    const lean = await isLean(folder),
      whole = begun =>
        pieceText(job, {
          language,
          origin,
          begun,
          lean,
          screens: kit.screensOf(job),
          notes: notesFor(job),
          ...{ mend: job.mend, change: job.change }
        });
    if (!job.next) set(job, { next: whole(job.turns > 0 || job.again) });
    for (;;) {
      let answer = {};
      // A turn that had ended when the run was stopped has only to be checked.
      if (job.unchecked) set(job, { unchecked: undefined, status: 'checking' });
      else {
        set(job, { status: 'writing' });
        answer = await turn(job, job.next, { whole: () => `${whole(true)}\n\n${job.next}` });
        hear(job, answer.text);
        // The next look hears what became of the last one.
        const reply = job.found && `${job.reply ?? ''}\n${answer.text ?? ''}`.trim().slice(-MOST_REPLY);
        set(job, { turns: job.turns + 1, status: 'checking', reply });
      }
      await keep(folder, `${job.names.slice(0, 4).join(', ')}: turn ${job.turns}`);
      const found = await check(job);
      set(job, { left: found.counts, done: found.ledger.done, does: found.ledger.does });
      state.note('checked', { job: job.id, open: found.open, ...found.counts, turn: job.turns });
      if (found.open) {
        const lines = answer.failure ? [`Your turn ended early: ${answer.failure}`, '', ...found.lines] : found.lines,
          // Where two versions collide nothing else was looked at yet.
          open = found.counts.marks ? undefined : found.open;
        if (goOn(job, open, againText(lines, { notes: notesFor(job) }), () => whole(true))) continue;
        // What stands is worth having as soon as the rest of the game works with it.
        if (found.ledger.done && !found.counts.marks && !found.counts.types && !found.counts.tests)
          await join(job, versionOf('in-part', chinese, job));
        return setAside(job, found.lines.slice(0, 12).join('\n'));
      }

      if (job.looks < LOOKS && kit.judge) {
        set(job, { status: 'judged' });
        const findings = await lookedAt(job),
          grave = findings?.filter(one => one.grave !== false) ?? [],
          before = job.found;
        set(job, {
          ...{ looks: job.looks + 1, unread: job.unread !== false && !findings },
          // Nobody looks at all of it once more, but at what became of these.
          ...(grave.length && job.looks + 1 === LOOKS
            ? { doubts: toldOf(grave), checks: grave, confirms: undefined }
            : { doubts: undefined, checks: undefined })
        });
        if (findings) {
          set(job, { found: findings.map(one => String(one.what)), reply: undefined });
          state.note('judged', {
            ...{ job: job.id, grave: grave.length, findings: findings.length },
            ...(before?.length && { still: findings.filter(one => one.again === true).length }),
            seen: toldOf(findings)
          });
        } else state.note('not-judged', { job: job.id });
        if (grave.length) {
          const next = findingsText(findings, { notes: notesFor(job) });
          set(job, { best: undefined, idle: 0, next: job.session ? next : `${whole(true)}\n\n${next}` });
          continue;
        }
      } else if (job.checks?.length && kit.judge) {
        set(job, { status: 'judged' });
        const all = job.checks,
          left = await stillSo(job),
          // Where nobody gave an answer to go by, nobody has looked since the last turn.
          confirms = left ? (job.confirms ?? 0) + 1 : undefined,
          isLast = !left?.length || confirms === CONFIRMS;
        set(job, {
          ...{ confirms, checks: isLast ? undefined : left },
          doubts: left ? (left.length ? toldOf(left) : undefined) : job.doubts
        });
        if (left)
          state.note('confirmed', { job: job.id, findings: all.length, still: left.length, seen: toldOf(left) });
        if (!isLast) {
          const next = findingsText(left, { notes: notesFor(job) });
          set(job, { best: undefined, idle: 0, next: job.session ? next : `${whole(true)}\n\n${next}` });
          continue;
        }
      }

      if (unheard(job).length) {
        set(job, { next: againText([ONLY_SAID], { notes: notesFor(job) }) });
        continue;
      }
      set(job, { status: 'joining' });
      if (job.id === pieces[0].id) dropGallery(folder);
      const kept = await join(job, versionOf('written', chinese, job));
      if (!kept && !unheard(job).length) break;
      if (!kept) {
        set(job, { next: againText([ONLY_SAID], { notes: notesFor(job) }) });
        continue;
      }
      state.note('collides', { job: job.id });
      if (!goOn(job, undefined, againText(kept.lines, { notes: notesFor(job) }), () => whole(true)))
        return setAside(job, kept.lines.slice(0, 12).join('\n'));
    }
    set(job, {
      ...{ status: 'done', ended: Date.now(), next: undefined, best: undefined },
      ...{ found: undefined, reply: undefined }
    });
    state.note('written', { job: job.id, turns: job.turns });
    callBack(job.id);
    await inProject(() => closeFolder(project, folder));
  }

  /** Lays the report of a comparison on the desk of the one who mends it. */
  function layOut(folder, report, troubles) {
    const desk = path.join(folder, DESK, 'review');
    rm(desk);
    fs.mkdirSync(desk, { recursive: true });
    // What is close enough, or right as the owner has it, would only invite changes.
    const settled = report.screens.list.filter(one => one.status === 'close' || one.status === 'explained'),
      open = troubles.filter(isOfLedger).map(one => one.slice('ledger: '.length)),
      text = [
        wordsOf(
          fs.readFileSync(path.join(report.out, 'review.txt'), 'utf8'),
          settled.map(one => one.name)
        ),
        ...(open.length ? [`# Entries of \`${LEDGER}\` that are not settled`, ...open.map(one => `- ${one}`)] : [])
      ].join('\n'),
      pictures = [];
    fs.writeFileSync(path.join(desk, 'review.txt'), text);
    for (const one of report.screens.list.filter(({ status }) => status === 'different').slice(0, MOST_PICTURES))
      for (const side of ['old', 'new']) {
        const name = `${side}-${one.file ?? one.name}.png`,
          from = path.join(report.out, name);
        if (!fs.existsSync(from)) continue;
        fs.copyFileSync(from, path.join(desk, name));
        pictures.push(`${DESK}/review/${name}`);
      }
    return { text, pictures };
  }

  /**
   * Takes what the owner has accepted out of a report, and puts its pictures into the album: each screen of the original
   * beside what became of it.
   */
  function settle(job, { screens, out, view, starts = [] }, late) {
    const folder = path.relative(state.folder, out).split(path.sep).join('/'),
      accepted = acceptedIn(run);
    // A game may take its chance from the time of day. `guard` has no original to ask for it.
    if (!job.view) {
      state.change(() => {
        for (const { name, days } of starts) if (days) (run.days ??= {})[name] = days;
      });
      const courses = path.basename(COURSES);
      keepCourses(path.join(state.folder, courses), coursesIn(path.join(out, courses)));
    }
    for (const one of screens.list) {
      // What was cut off by the clock says nothing. The next time shows it.
      if (one.status === 'missing' && late.includes(`${one.steps}.mjs`)) continue;
      const key = screenKey(one),
        differs = one.status === 'different' || one.status === 'missing',
        found = differs && accepted[key] ? one.status : undefined;
      if (found) {
        screens[found]--;
        screens.explained++;
        one.status = 'explained';
      }
      state.change(() => {
        const known = ((run.screens ??= {})[key] ??= { way: one.steps, name: key });
        const seen = {
          ...{ status: one.status, found, share: one.share, job: job.id, report: folder, at: Date.now() },
          ...(one.on !== 'new' && { old: `${folder}/old-${one.file}.png` }),
          ...(one.on !== 'old' && { new: `${folder}/new-${one.file}.png` }),
          ...{ mark: one.mark && `${folder}/${one.mark}`, edge: edgeOf(one, view) }
        };
        // Another window has pictures of another size. Only what is wrong there is shown.
        if (!job.view) Object.assign(known, seen);
        else if (one.status === 'different' || one.status === 'missing') known.elsewhere = { ...seen, view: job.view };
        else delete known.elsewhere;
      });
    }
  }

  /**
   * Plays one way through both games, or all of them in another window. True when a player would find no difference, and
   * false when the job was set aside or waits for another one. Otherwise what differs is on the desk, and `job.next` says
   * so.
   */
  async function compare(job, taking) {
    for (;;) {
      set(job, { status: 'queued' });
      const steps = job.now ?? job.steps.filter(one => !job.agreed?.includes(one));
      if (!steps.length) {
        // Every way agrees, or a wish belongs to none. What is left takes no playing.
        const left = [...wishOf(job), ...openEntries(job)];
        return left.length ? giveOut(job, taking, [], left) : true;
      }
      const report = await playBoth(job, steps);
      if (report.broken) {
        // What hinders the tool is no work for an agent, so it gets another try first.
        if (job.tried)
          return standsBack(job, [report.broken])
            ? false
            : giveOut(job, taking, steps, [`stopped: ${report.broken}`], { broken: report.broken });
        set(job, { tried: true });
        continue;
      }
      // What agreed in another version of the game has to show it again.
      if (job.playedAt !== report.version) set(job, { agreed: undefined, playedAt: report.version });
      if (report.shaders)
        state.change(() => (run.shaders = report.shaders.map(({ name, status }) => ({ name, status }))));
      const late = lateWays(steps, report.failures);
      settle(job, report, late);
      report.ledger.unfinished = report.ledger.unfinished?.filter(isOurs);
      const troubles = [...wishOf(job), ...troublesOf(report, { whole: job.whole })],
        { same, close, different, missing, explained, list } = report.screens;
      set(job, {
        found: { same, close, different, missing, explained },
        report: path.relative(state.folder, report.out).split(path.sep).join('/'),
        plays: (job.plays ?? 0) + 1,
        drew: report.backend
      });
      const bad = new Set(list.filter(one => /different|missing/.test(one.status)).map(one => one.steps)),
        // Steps may press a place in the page, and in another window something else lies there.
        lost = job.view
          ? waysTold(
              steps,
              report.failures.old.filter(one => !isLate(one) && (job.tried || !isHiccup(one)))
            )
          : [],
        less = steps.filter(one => bad.has(one.replace(/\.mjs$/, '')) || late.includes(one)),
        // The others count when nothing speaks against them. Sounds and values are told of all ways together.
        clear = !troubles.some(one => !/^(?:stopped|different|missing): /.test(one));
      // A window that lies as the game begins may keep everybody from its first screen. Upright from the start it shows
      // what it has always shown, and the report says that no window was turned.
      if (lost.length && job.turned && job.steps.every(one => lost.includes(one))) {
        state.note('stands', { job: job.id });
        const all = [...(job.leftOut ?? []), ...job.steps];
        set(job, { turned: undefined, leftOut: undefined, now: undefined, agreed: undefined, steps: all });
        continue;
      }
      if (lost.length) {
        state.note('left-out', { job: job.id, ways: lost.length });
        const now = less.filter(one => !lost.includes(one));
        set(job, {
          ...{ steps: job.steps.filter(one => !lost.includes(one)), leftOut: [...(job.leftOut ?? []), ...lost] },
          ...(clear ? { now: now.length ? now : undefined } : { now: undefined }),
          agreed: clear ? agreedWith(job, steps, [...less, ...lost]) : undefined
        });
        // Where none is left nobody can do anything about it, and the report says what was left out.
        if (job.steps.every(one => job.agreed?.includes(one))) return true;
        continue;
      }
      if (late.length && (run.patience ?? 1) < PATIENCE) {
        state.change(() => (run.patience = (run.patience ?? 1) * 3));
        state.note('slow', { job: job.id, ways: late.length });
        set(job, clear ? { now: less, agreed: agreedWith(job, steps, less) } : { now: undefined, agreed: undefined });
        continue;
      }
      // What the owner wants is no difference that both games showed.
      state.note('played', {
        ...{ job: job.id, open: troubles.length - wishOf(job).length },
        ...{ same, close, meant: explained, different, missing }
      });
      // A busy computer can keep a page from opening in time. Before an agent looks for a reason, it gets another try.
      if (
        !job.tried &&
        [report.failures.new, report.failures.old].flat().some(isHiccup) &&
        !troubles.some(one => /^error/.test(one))
      ) {
        set(job, { tried: true });
        continue;
      }
      set(job, { tried: undefined });
      // Steps that stop in the original say nothing of the new game. Whoever changed them mends them.
      set(job, { lost: report.failures.old.length ? (job.lost ?? 0) + 1 : undefined });
      if (job.lost > 2) {
        await setAside(job, `The steps stop in the original: ${report.failures.old[0]}`);
        return false;
      }
      troubles.unshift(...report.failures.old.map(one => `steps: ${one}`));
      if (!troubles.length) {
        // Those that failed were played first. What mended one may have broken another, so the rest follows.
        set(job, { now: undefined, agreed: agreedWith(job, steps), best: undefined, idle: 0 });
        if (job.steps.every(one => job.agreed.includes(one))) return true;
        continue;
      }
      if (troubles.every(isOfLedger)) set(job, { now: undefined, agreed: agreedWith(job, steps) });
      else if (less.length && less.length < steps.length && !report.failures.new.length) set(job, { now: less });
      return standsBack(job, signsOf(report)) ? false : giveOut(job, taking, steps, troubles, { report });
    }
  }

  /** Nobody can settle in a comparison what belongs to a piece that was set aside. */
  const isOurs = ({ unit }) => !pieces.some(one => one.status === 'aside' && one.units.includes(unit));
  /** The entries of the ledger that the last look at the whole game still finds open. */
  const openEntries = job =>
    job.whole
      ? checkLedger(blank.units, readJson(path.join(project, 'design/ledger.json')), textIn(project))
          .unfinished.filter(isOurs)
          .map(openEntry)
      : [];

  /** Plays the ways of a job in both games. `broken` says why the tool could not. */
  const playBoth = (job, steps) =>
    inBrowser(async () => {
      await turns.whenGoing();
      set(job, { status: 'playing' });
      const began = Date.now();
      try {
        const report = await kit.play(job, steps, inProject);
        took({ ...job, now: steps }, 'plays', Date.now() - began);
        return report;
      } catch (error) {
        signal?.throwIfAborted();
        return { broken: error.message };
      }
    });

  /** Lays what went wrong on the desk of an agent. False when that was done often enough. */
  async function giveOut(job, taking, steps, troubles, { report, broken } = {}) {
    const signs = broken ? [broken] : report ? signsOf(report) : [];
    set(job, { signs });
    const folder = await inProject(() => openFolder(project, folderOf(job), job.id));
    await takeOver(project, folder);
    rm(path.join(folder, LEDGER));
    writePart(project, folder, job);
    // What the ledger lacks from here on was brought about by whoever mends this.
    set(job, { tried: undefined, gaps: lookAtPart(folder, job, blank).open.length });
    const { text, pictures } = report
        ? layOut(folder, report, troubles)
        : {
            text: broken
              ? `The games could not be played: ${broken}`
              : troubles
                  .filter(isOfLedger)
                  .map(one => `- Not settled in \`${LEDGER}\`: ${one.slice('ledger: '.length)}`)
                  .join('\n'),
            pictures: []
          },
      whole = walkText(
        {
          ...{ pieces: taking, lines: text, pictures, view: job.view, turned: job.turned, drew: report?.backend },
          ...{ asked: job.asked, question: job.question, maybe: job.maybe },
          // What the owner says of their own accord may answer what somebody asked before.
          ...(job.maybe &&
            !job.question && {
              open: run.questions.map((one, n) => ({ ...one, number: n + 1 })).filter(one => !one.answer)
            }),
          steps: steps.map(one => `design/steps/${one}`),
          cures: [...new Set(signs.map(one => cures.get(one)))].filter(one => one && one.job !== job.id).slice(-3)
        },
        { language, origin, notes: notesFor(job), begun: job.turns > 0, lean: await isLean(folder) }
      ),
      far =
        report?.screens.list.reduce((sum, one) => sum + (one.status === 'different' ? (one.share ?? 0) : 0), 0) ?? 0;
    if (!goOn(job, troubles.length + far, whole, () => '')) {
      await setAside(job, [...(job.reasons ?? []), ...troubles.slice(0, 12)].join('\n'));
      return false;
    }
    // Whoever begins anew needs no more than this, as the report tells everything.
    set(job, {
      task: whole,
      shown: report?.screens.list.filter(one => /different|missing/.test(one.status)).map(screenKey)
    });
    return undefined;
  }

  /**
   * Has an agent mend what a comparison found, and brings it into the project. False when nobody could, or when two
   * agents say why it cannot be done.
   */
  async function mend(job) {
    const ledgerOf = one => fs.readFileSync(path.join(folderOf(one), LEDGER), 'utf8');
    for (let tries = 1, still = 0; ; tries++) {
      const before = ledgerOf(job),
        taken = Object.keys(acceptedIn(run)).length,
        wasEnded = job.unchecked;
      let answer = {};
      if (wasEnded) set(job, { unchecked: undefined, status: 'checking' });
      else {
        set(job, { status: 'mending' });
        answer = await turn(job, job.next, { whole: () => `${job.task ?? ''}\n\n${job.next}`.trim() });
        hear(job, answer.text);
        set(job, { turns: job.turns + 1, status: 'checking' });
      }
      const did = linesOf('MENDED', answer.text).at(-1);
      // What the owner asked for is answered to the owner, who may want to know more than that it is done.
      if (did && job.asked) set(job, { answer: toOwner(did).slice(0, MOST_ANSWER) });
      // The owner took as it is what this was to mend. So it stays as it was, and the rest is seen in the next comparison.
      const isLeft = async () => {
        const accepted = acceptedIn(run);
        if (!job.shown?.some(key => accepted[key])) return false;
        await inProject(() => closeFolder(project, folderOf(job), { drop: job.id }));
        set(job, { next: undefined, session: undefined, shown: undefined });
        return true;
      };
      if (await isLeft()) return true;
      const kept = await keep(folderOf(job), `${job.id}: turn ${job.turns}`),
        changed = kept || wasEnded || ledgerOf(job) !== before,
        reasons = linesOf('UNFIXABLE', answer.text),
        // The next one to look at it is another one, and hears the task from its beginning.
        askAnother = text =>
          set(job, {
            ...{ session: undefined, agent: (job.agent ?? 0) + 1 },
            next: `${job.task ?? ''}\n\n${text}`.trim()
          });
      if (!changed) {
        // The owner may have taken what differs as it is in the meantime. Otherwise both games would show the same again.
        if (Object.keys(acceptedIn(run)).length !== taken) {
          set(job, { next: undefined });
          return true;
        }
        // Not everything that the owner says asks for a change. What was begun for it, and what was put back, says that this does.
        const isBegun = !job.met && (job.vain || (await changedFiles(project, folderOf(job))).length > 0);
        if ((job.maybe || job.met) && !job.heard && !answer.failure && !reasons.length && !isBegun) {
          set(job, { next: undefined, heard: true });
          return true;
        }
        state.note('unchanged', { job: job.id, turn: job.turns });
        if ((reasons.length && job.isSecond) || ++still === OTHER || job.turns >= (job.most ?? MOST_TURNS)) {
          await setAside(
            job,
            [...(reasons.length ? reasons : (job.reasons ?? ['No turn changed anything.']))].join('\n')
          );
          return false;
        }
        askAnother(answer.failure ? '' : secondText(reasons));
        // Whoever comes next hears the reasons. When it gives some as well, that is a second opinion.
        if (reasons.length) set(job, { reasons, isSecond: true });
        continue;
      }
      still = 0;
      if (reasons.length) set(job, { reasons });
      if (did) set(job, { did: toOwner(did).slice(0, MOST_DID) });
      let found = await check(job);
      if (await isLeft()) return true;
      // The ledger may have had open entries before. They are no reason to keep this out.
      const { marks, types, tests, habits, ledger } = found.counts,
        { changed: own, back, lines } = found;
      if (!marks && !types && !tests && !habits && ledger <= (job.gaps ?? 0)) {
        const seen = job.playedAt;
        set(job, { status: 'joining' });
        found = await join(job, mendedOf(job, chinese));
        if (!found) {
          // What was put back is not in the game, whatever the agent says of it.
          if (job.asked && !answer.failure && own.some(isOfGame)) set(job, { met: true });
          if (job.asked && back.length && !job.vain) {
            // Whoever changed it does not know that it is gone, and hears so once.
            const next = againText(lines, { notes: notesFor(job) });
            set(job, { vain: true, next: job.session ? next : `${job.task ?? ''}\n\n${next}`.trim() });
            continue;
          }
          // What agreed counts no longer once the game is another one. The ledger alone changes nothing in it.
          const isSame = (await gameFilesSince(project, seen))?.length === 0;
          // Where an earlier turn did it in the game, one that only notes it does not make that untrue.
          state.note('mended', { job: job.id, text: job.did, only: job.met ? undefined : onlyIn(own) });
          if (job.did) {
            const cure = { job: job.id, did: job.did, steps: waysOf(job).map(one => `design/steps/${one}`) };
            for (const sign of job.signs ?? []) cures.set(sign, cure);
          }
          set(job, { next: undefined, did: undefined, ...(isSame ? { playedAt: job.commit } : { agreed: undefined }) });
          return true;
        }
      }
      set(job, { left: found.counts });
      state.note('checked', { job: job.id, open: found.open, ...found.counts, turn: job.turns });
      if (tries === MENDS) {
        await setAside(job, found.lines.slice(0, 12).join('\n'));
        return false;
      }
      const next = againText(found.lines, { notes: notesFor(job) });
      set(job, { next: job.session ? next : `${job.task ?? ''}\n\n${next}`.trim() });
    }
  }

  async function walk(job) {
    const involved = job.needs.map(jobOf).filter(isPiece),
      taking = involved.length ? involved : pieces;
    if (isWindow(job)) {
      set(job, { all: job.all ?? job.steps, steps: waysOf(job) });
      if (!job.steps.length) return setAside(job, NO_WAY, ANY_WAY);
    }
    // A run that was stopped while something was mended goes on there.
    let begun = Boolean(job.next) && fs.existsSync(path.join(folderOf(job), LEDGER));
    for (;;) {
      if (begun) await openFolder(project, folderOf(job), job.id);
      else {
        set(job, { signs: undefined });
        const agrees = await compare(job, taking);
        if (agrees === false) return;
        if (agrees) break;
      }
      begun = false;
      if (!(await mend(job))) return;
    }
    set(job, { status: 'done', ended: Date.now(), next: undefined, best: undefined, agreed: undefined });
    // What the owner wanted otherwise does not look like the original any more.
    const ways = waysOf(job).map(one => one.replace(/\.mjs$/, '')),
      seen = Object.values(run.screens ?? {}).filter(one => ways.includes(one.way)),
      [meant, close] = ['explained', 'close'].map(status => seen.filter(one => one.status === status).length);
    if (!isWindow(job) || job.steps.length)
      state.note(job.met ? 'met' : job.asked ? 'as-it-is' : 'agrees', {
        ...{ job: job.id, same: seen.length - meant - close, close, meant }
      });
    if (!isWindow(job)) callBack(job.id);
    await inProject(() => closeFolder(project, folderOf(job)));
  }

  /** Tells how much of the pieces that are written now is there: so many lines, beside those of the old files. */
  function tellWritten() {
    for (const job of run.jobs) {
      if (job.status !== 'writing' || !isPiece(job)) continue;
      let written = 0;
      for (const place of job.places)
        try {
          written += fs.readFileSync(path.join(folderOf(job), place), 'utf8').split('\n').length;
        } catch {
          // Not begun yet.
        }
      if (written !== job.written) set(job, { written });
    }
  }
  const telling = setInterval(tellWritten, 4000);
  telling.unref();

  /** Whether all that a job needs is there, or for a window over, and nobody is at work on what hindered it. */
  const canBegin = job =>
    !jobOf(job.behind)?.signs &&
    job.needs.map(jobOf).every(isPiece(job) ? isIn : one => (isPiece(one) ? isIn(one) : isOver(one)));

  const active = new Map();
  try {
    await inProject(() => takeByHand(state, project, chinese));
    await goThrough();
  } finally {
    clearInterval(telling);
  }

  async function goThrough() {
    for (;;) {
      signal?.throwIfAborted();
      for (const job of run.jobs) {
        if (job.status !== 'waiting' || active.has(job.id)) continue;
        const needs = job.needs.map(jobOf);
        // What needs a piece that is not there and will not come cannot begin.
        const lacking = needs.find(one => isOver(one) && !isIn(one) && isPiece(one));
        if (lacking) {
          await setAside(job, `It needs ${lacking.id}, which is not written.`, lacking.id);
          continue;
        }
        if (!canBegin(job)) continue;
        if (active.size >= workers || run.paused) break;
        set(job, {
          status: isPiece(job) ? 'writing' : 'queued',
          began: job.began ?? Date.now(),
          turns: job.turns ?? 0,
          behind: undefined
        });
        state.note('begins', { job: job.id });
        active.set(
          job.id,
          (isPiece(job) ? writePiece(job) : walk(job))
            .catch(error => {
              if (signal?.aborted) throw error;
              return setAside(job, error.message);
            })
            .finally(() => active.delete(job.id))
        );
      }
      if (!active.size) {
        if (run.paused) await kit.rest(0.02);
        // Something may have been called back, or asked for, since the list was gone through.
        else if (!run.jobs.some(one => one.status === 'waiting' && canBegin(one))) {
          // Whoever made room for one that cannot go on either would wait for ever.
          const held = run.jobs.filter(one => one.status === 'waiting' && one.behind);
          for (const one of held) set(one, { behind: undefined });
          if (!held.length && !(await looksAgain())) break;
        }
        continue;
      }
      // A piece that is done may let others begin. Someone may also have paused or gone on in the meantime.
      await Promise.race([...active.values(), kit.rest(0.05)]);
    }
  }
}

/** The module that calls `register()` of every part of the game. The tool writes it, so that no two agents have to. */
export function partsText(pieces) {
  const parts = pieces.filter(one => one.kind === 'feature'),
    // An old file may be called `Package` or `Register`, which mean something else here.
    nameOf = ({ id }) => `part_${id.replaceAll('-', '_')}`;
  return [
    '/** Every part of the game tells the common layer of its screens and windows here, before the first one opens. */',
    ...parts.map(one => `import { register as ${nameOf(one)} } from './${one.id}.ts';`),
    '',
    'export function registerParts(): void {',
    `  for (const tell of [${parts.map(nameOf).join(', ')}]) tell();`,
    '}',
    ''
  ].join('\n');
}

export const emptyPart = ({ names }) =>
  `/** ${names.join(', ')}: what this part tells the common layer. */\nexport function register(): void {}\n`;

/** Writes the modules of all parts, empty, so that the common layer can already call them. */
export function writeParts(project, pieces) {
  fs.mkdirSync(path.join(project, 'src/parts'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src/parts/index.ts'), partsText(pieces));
  for (const piece of pieces.filter(one => one.kind === 'feature')) {
    const file = path.join(project, partPlace(piece));
    if (!fs.existsSync(file)) fs.writeFileSync(file, emptyPart(piece));
  }
  fs.writeFileSync(
    path.join(project, 'design/pieces.json'),
    json(
      pieces.map(({ id, kind, names, files, places, needs, opens }) => ({
        id,
        kind,
        names,
        files,
        places,
        needs,
        opens
      }))
    )
  );
}
