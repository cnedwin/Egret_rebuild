// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the game piece by piece, several at once. A piece goes from an agent through the checks and the eyes of
 * another agent into the project. Once every piece that a way through the game needs is there, the way is played in
 * both games, and what differs goes back to an agent. A piece that nobody brings further is set aside with the reason,
 * and the others go on.
 */
import fs from 'node:fs';
import path from 'node:path';
import { json } from '../inspect.mjs';
import { takeTurn } from './agents.mjs';
import { checkPiece, joinPart, LEDGER, partPlace, writePart } from './gates.mjs';
import { changedByHand, closeFolder, DESK, giveBack, keep, openFolder, takeOver } from './git.mjs';
import { againText, findingsText, jsonIn, judgeText, linesOf, pieceText, walkText } from './prompts.mjs';

/** So many turns without any progress: then the agent begins anew, another one tries, and the piece is set aside. */
const FRESH = 2,
  OTHER = 3,
  ASIDE = 5,
  MOST_TURNS = 30,
  /** How often another agent looks at one piece. */
  LOOKS = 2,
  /** What an agent is told and shown of a comparison. */
  MOST_WORDS = 12_000,
  MOST_PICTURES = 6,
  /** What a page says that the computer kept from working, and not the game. */
  HICCUP = /did not start within|Timeout \d+ms exceeded|Target (?:page|closed)|browser has been closed/,
  /** What says that a computer draws slowly, or has much else to do. The ways get so many times as long, at most. */
  LATE = /The time ran out/,
  PATIENCE = 9,
  /** Minutes to wait when an agent cannot work, longer each time. */
  WAITS = { network: [0.5, 1, 2, 5, 10], busy: [1, 3, 5, 10, 15], other: [5, 10, 20, 30, 60] };

/** Lets one at a time do something: change the project, or have the browser. */
function createLock() {
  let last = Promise.resolve();
  return run => {
    const mine = last.then(run);
    last = mine.catch(() => {});
    return mine;
  };
}

export const isPiece = job => job.kind !== 'walk';
const isOver = job => job.status === 'done' || job.status === 'aside',
  isIn = job => job.status === 'done' || job.joined === true;

/** What of a comparison an agent has to mend, each in a few words. An entry of the ledger counts only for the last one. */
export function troublesOf(report, { whole = false } = {}) {
  const { screens, sounds, states = [], failures, errors, ledger } = report;
  return [
    ...failures.new.map(one => `stopped: ${one}`),
    ...errors.new.filter(one => !/^(?:logged )?warning: /.test(one)).map(one => `error: ${one}`),
    ...screens.list
      .filter(one => one.status === 'different' || one.status === 'missing')
      .map(one => `${one.status}: ${one.name}`),
    ...(sounds.status === 'different' ? sounds.notes.map(one => `sound: ${one.sound} ${one.kind}`) : []),
    ...states.filter(one => one.status === 'different' || one.status === 'missing').map(one => `value: ${one.name}`),
    ...(whole ? (ledger.unfinished ?? []).map(one => `ledger: ${one.unit}${one.thing ? ` > ${one.thing}` : ''}`) : [])
  ];
}

/** The report of a comparison as an agent reads it: without the ledger, which each piece has seen to. */
const wordsOf = text => {
  const told = text.split(/^# Open entries of the ledger/m)[0].replace(/^The ledger .*\n/m, '');
  return told.length > MOST_WORDS ? `${told.slice(0, MOST_WORDS)}\n… and more of the same kind.` : told.trim();
};

/** The steps files that the clock cut off, by what a comparison says of them. With one file it names none. */
export const lateWays = (steps, failures) => {
  const told = Object.values(failures)
    .flat()
    .filter(one => LATE.test(one));
  return steps.filter(one =>
    told.some(text => steps.length === 1 || text.startsWith(`${one.replace(/\.mjs$/, '')}: `))
  );
};
/** The ways of a job that agree with the original so far, with those that were just played, but for some. */
const agreedWith = (job, steps, but = []) => [
  ...new Set([...(job.agreed ?? []), ...steps.filter(one => !but.includes(one))])
];

const median = list => list.toSorted((one, other) => one - other)[Math.floor(list.length / 2)];

/** How many milliseconds something usually takes: by the times of this run, and by experience before there are any. */
function usually({ took = {} }, job, status) {
  const lines = Math.max(80, job.lines ?? 0),
    of = (name, most) => (took[name]?.length ? median(took[name]) : most);
  if (status === 'writing') return Math.round(of('line', 900) * lines + 60_000);
  if (status === 'judged') return of('judged', 150_000);
  if (status === 'mending') return of('mending', 240_000);
  if (status === 'playing')
    return Math.round((job.playTook ?? of('playing', 60_000)) * Math.max(1, (job.now ?? job.steps ?? []).length));
  return 20_000;
}

/** The name of a screen in the album: the way on which it was seen, and what the steps call it. */
export const screenKey = ({ name, steps }) => (!steps || name.startsWith(`${steps}: `) ? name : `${steps}: ${name}`);

/**
 * Works on the jobs in `state` until none can go on. `kit` lends what the run knows: the folders, the ledger that the
 * study wrote, `play(steps, options)` for a comparison, and `rest(minutes)`, which ends early when the run is stopped.
 */
export async function workThrough(state, kit) {
  const { run } = state,
    { project, work, blank, agents, workers, typescript, signal, language, effort } = kit,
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
    notesFor = job => run.notes.filter(one => !one.job || one.job === job.id).map(one => one.text),
    folderOf = job => path.join(work, job.id),
    pieces = run.jobs.filter(isPiece);

  /** Keeps how long something took, for the next of its kind. */
  const took = (name, milliseconds) =>
    state.change(() => {
      const list = ((run.took ??= {})[name] ??= []);
      list.push(Math.round(milliseconds));
      if (list.length > 20) list.shift();
    });

  /** Waits while the user has the migration paused. */
  async function whenGoing() {
    while (run.paused) await kit.rest(0.02);
    signal?.throwIfAborted();
  }

  /** One turn of an agent. What hinders it from outside is waited out, and never counts against the piece. */
  async function turn(job, prompt, { readOnly = false, agent: which } = {}) {
    for (let hindered = 0; ; hindered++) {
      await whenGoing();
      const n = (which ?? job.agent ?? 0) % agents.length,
        agent = agents[n],
        began = Date.now();
      const answer = await takeTurn(agent, {
        ...{ folder: folderOf(job), prompt, readOnly, effort, signal },
        session: readOnly ? undefined : job.session,
        tell: ({ act, what }) => state.live({ job: job.id, act, what })
      });
      state.change(() => {
        const { usage } = run;
        usage.turns++;
        for (const [name, count] of Object.entries(answer.usage ?? {})) usage[name] = (usage[name] ?? 0) + count;
        run.agents[n].turns = (run.agents[n].turns ?? 0) + 1;
        if (!readOnly) job.session = answer.session;
      });
      if (!answer.cause) {
        const spent = Date.now() - began;
        if (readOnly) took('judged', spent);
        else if (isPiece(job)) job.turns || took('line', Math.max(0, spent - 60_000) / Math.max(80, job.lines));
        else took('mending', spent);
        return answer;
      }
      const waits = WAITS[answer.cause] ?? WAITS.other,
        another = agents.length > 1 && ['quota', 'signed-out', 'sandbox'].includes(answer.cause) && hindered === 0;
      if (another) {
        // The other agent does not know this session.
        which = n + 1;
        set(job, readOnly ? {} : { agent: n + 1, session: undefined });
        state.note('other-agent', { job: job.id, agent: agents[(n + 1) % agents.length].name, cause: answer.cause });
        continue;
      }
      const minutes = waits[Math.min(hindered, waits.length - 1)];
      state.note('waits', { job: job.id, agent: agent.name, cause: answer.cause, minutes });
      state.change(
        () => (run.waiting = { cause: answer.cause, agent: agent.name, minutes, since: Date.now(), job: job.id })
      );
      await kit.rest(minutes);
      state.change(() => delete run.waiting);
    }
  }

  /** Notes what an agent asks of the owner or decided, once for each. */
  function hear(job, text) {
    for (const [word, name] of [
      ['QUESTION', 'questions'],
      ['DECISION', 'decisions']
    ])
      for (const line of linesOf(word, text))
        if (!run[name].some(one => one.text === line)) {
          state.change(() => run[name].push({ job: job.id, text: line }));
          state.note(name === 'questions' ? 'question' : 'decision', { job: job.id, text: line });
        }
  }

  /**
   * Takes in how much is left after a turn. True as long as it is worth going on. `job.next` is what the agent hears.
   * A new session knows nothing, so it begins with the whole task.
   */
  function goOn(job, open, next, whole) {
    const better = job.best === undefined || open < job.best,
      idle = better ? 0 : (job.idle ?? 0) + 1;
    set(job, { best: better ? open : job.best, idle });
    if (idle >= ASIDE || job.turns >= MOST_TURNS) return false;
    const fresh = idle === FRESH || idle === OTHER;
    if (fresh) set(job, { session: undefined, ...(idle === OTHER && { agent: (job.agent ?? 0) + 1 }) });
    set(job, { next: job.session ? next : `${whole()}\n\n${next}` });
    if (fresh) state.note('anew', { job: job.id });
    return true;
  }

  const check = job =>
    checkPiece({ ...{ project, folder: folderOf(job), piece: job, pieces, blank, typescript, signal } });

  /** Brings what a piece holds into the project, or says what keeps it out. */
  const join = (job, message) =>
    inProject(async () => {
      const folder = folderOf(job);
      if ((await changedByHand(project)) && (await keep(project, 'Changes made by hand'))) state.note('by-hand');
      const { moved, conflicts } = await takeOver(project, folder);
      if (conflicts.length || moved) {
        const again = await check(job);
        if (conflicts.length || again.counts.types || again.counts.tests) return again;
      }
      joinPart(folder);
      await keep(folder, message);
      set(job, { commit: await giveBack(project, folder, job.id, message), joined: true });
      return undefined;
    });

  async function setAside(job, why) {
    set(job, { status: 'aside', why, ended: Date.now() });
    state.note('aside', { job: job.id, why });
  }

  async function writePiece(job) {
    const folder = await inProject(() => openFolder(project, folderOf(job), job.id));
    writePart(project, folder, job);
    const whole = begun =>
      pieceText(job, { language, begun, screens: kit.screensOf(job), notes: notesFor(job), mend: job.mend });
    if (!job.next) set(job, { next: whole(job.turns > 0 || job.again) });
    for (;;) {
      set(job, { status: 'writing' });
      const answer = await turn(job, job.next);
      hear(job, answer.text);
      set(job, { turns: job.turns + 1, status: 'checking' });
      await keep(folder, `${job.names.slice(0, 4).join(', ')}: turn ${job.turns}`);
      const found = await check(job);
      set(job, { left: found.counts, done: found.ledger.done, does: found.ledger.does });
      state.note('checked', { job: job.id, open: found.open, ...found.counts, turn: job.turns });
      if (found.open) {
        const lines = answer.failure ? [`Your turn ended early: ${answer.failure}`, '', ...found.lines] : found.lines;
        if (goOn(job, found.open, againText(lines, { notes: notesFor(job) }), () => whole(true))) continue;
        // What stands is worth having as soon as the rest of the game works with it.
        if (!found.counts.marks && !found.counts.types && !found.counts.tests)
          await join(job, `${job.names[0]}, in part`);
        return setAside(job, found.lines.slice(0, 12).join('\n'));
      }

      if (job.looks < LOOKS && kit.judge) {
        set(job, { status: 'judged', looks: job.looks + 1 });
        const { text } = await turn(job, judgeText(job, { language }), {
            readOnly: true,
            agent: agents.length > 1 ? (job.agent ?? 0) + 1 : undefined
          }),
          findings = (jsonIn(text)?.findings ?? []).filter(one => one?.what),
          grave = findings.filter(one => one.grave !== false);
        state.note('judged', { job: job.id, grave: grave.length, findings: findings.length });
        if (grave.length) {
          const next = findingsText(findings, { notes: notesFor(job) });
          set(job, { best: undefined, idle: 0, next: job.session ? next : `${whole(true)}\n\n${next}` });
          continue;
        }
      }

      set(job, { status: 'joining' });
      const kept = await join(job, `Write ${job.names.join(', ')} anew`);
      if (!kept) break;
      state.note('collides', { job: job.id });
      if (!goOn(job, kept.open + 1, againText(kept.lines, { notes: notesFor(job) }), () => whole(true)))
        return setAside(job, kept.lines.slice(0, 12).join('\n'));
    }
    set(job, { status: 'done', ended: Date.now(), next: undefined, best: undefined });
    state.note('written', { job: job.id, turns: job.turns });
    await inProject(() => closeFolder(project, folder, job.id));
  }

  /** Lays the report of a comparison on the desk of the one who mends it. */
  function layOut(folder, report) {
    const desk = path.join(folder, DESK, 'review');
    fs.rmSync(desk, { recursive: true, force: true });
    fs.mkdirSync(desk, { recursive: true });
    const text = wordsOf(fs.readFileSync(path.join(report.out, 'review.txt'), 'utf8')),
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
  function settle(job, { screens, out }, late) {
    const folder = path.relative(state.folder, out).split(path.sep).join('/'),
      accepted = (run.accepted ??= {});
    for (const one of screens.list) {
      // What was cut off by the clock says nothing. The next time shows it.
      if (one.status === 'missing' && late.includes(`${one.steps}.mjs`)) continue;
      const key = screenKey(one),
        differs = one.status === 'different' || one.status === 'missing';
      // What the owner asked for is no longer like the original, and is right.
      if (differs && job.asked && job.turns && one.status === 'different') accepted[key] ??= job.asked;
      if (differs && accepted[key]) {
        screens[one.status]--;
        screens.explained++;
        one.status = 'explained';
      }
      state.change(() => {
        const known = ((run.screens ??= {})[key] ??= { way: one.steps, name: key });
        const seen = {
          ...{ status: one.status, share: one.share, job: job.id, report: folder, at: Date.now() },
          ...(one.on !== 'new' && { old: `${folder}/old-${one.file}.png` }),
          ...(one.on !== 'old' && { new: `${folder}/new-${one.file}.png` }),
          mark: one.mark && `${folder}/${one.mark}`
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
   * false when the job was set aside. Otherwise what differs is on the desk, and `job.next` says so.
   */
  async function compare(job, taking) {
    for (;;) {
      set(job, { status: 'queued' });
      const steps = job.now ?? job.steps.filter(one => !job.agreed?.includes(one)),
        report = await inBrowser(async () => {
          await whenGoing();
          set(job, { status: 'playing' });
          const began = Date.now(),
            answer = await kit.play(job, steps, inProject);
          set(job, { playTook: Math.round((Date.now() - began) / steps.length) });
          took('playing', job.playTook);
          return answer;
        });
      const late = lateWays(steps, report.failures);
      settle(job, report, late);
      const troubles = [
          ...(job.asked && !job.turns ? [`the owner asks: ${job.asked}`] : []),
          ...troublesOf(report, { whole: job.whole })
        ],
        { same, close, different, missing, explained, list } = report.screens;
      set(job, {
        found: { same, close, different, missing, explained },
        report: path.relative(state.folder, report.out).split(path.sep).join('/'),
        plays: (job.plays ?? 0) + 1
      });
      const bad = new Set(list.filter(one => /different|missing/.test(one.status)).map(one => one.steps)),
        less = steps.filter(one => bad.has(one.replace(/\.mjs$/, '')) || late.includes(one));
      if (late.length && (run.patience ?? 1) < PATIENCE) {
        state.change(() => (run.patience = (run.patience ?? 1) * 3));
        state.note('slow', { job: job.id, ways: late.length });
        // The others count when nothing speaks against them. Sounds and values are told of all ways together.
        const clear = !troubles.some(one => !/^(?:stopped|different|missing): /.test(one));
        set(job, clear ? { now: less, agreed: agreedWith(job, steps, less) } : { now: undefined, agreed: undefined });
        continue;
      }
      state.note('played', { job: job.id, same: same + close, open: troubles.length, different, missing });
      // A busy computer can keep a page from opening in time. Before an agent looks for a reason, it gets another try.
      if (
        !job.tried &&
        report.failures.new.some(one => HICCUP.test(one)) &&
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
      if (less.length && less.length < steps.length && !report.failures.new.length) set(job, { now: less });

      const folder = await inProject(() => openFolder(project, folderOf(job), job.id));
      await takeOver(project, folder);
      fs.rmSync(path.join(folder, LEDGER), { force: true });
      writePart(project, folder, job);
      const { text, pictures } = layOut(folder, report),
        whole = walkText(
          {
            ...{ pieces: taking, lines: text, pictures, view: job.view, asked: job.asked },
            steps: steps.map(one => `design/steps/${one}`)
          },
          { language, notes: notesFor(job), begun: job.turns > 0 }
        );
      if (!goOn(job, troubles.length, whole, () => whole)) {
        await setAside(job, troubles.slice(0, 12).join('\n'));
        return false;
      }
      // The whole report is news, so nothing else has to be told.
      set(job, { next: whole });
      return undefined;
    }
  }

  /** Has an agent mend what a comparison found, and brings it into the project. False when nobody could. */
  async function mend(job) {
    for (let turns = 0; ; turns++) {
      set(job, { status: 'mending' });
      const answer = await turn(job, job.next);
      hear(job, answer.text);
      set(job, { turns: job.turns + 1, status: 'checking' });
      await keep(folderOf(job), `${job.id}: turn ${job.turns}`);
      let found = await check(job);
      // The ledger of a piece that was set aside may have open entries. They are no reason to keep this out.
      const { marks, types, tests, habits } = found.counts;
      if (!marks && !types && !tests && !habits) {
        set(job, { status: 'joining' });
        found = await join(job, `Mend what differs in ${job.title ?? job.id}`);
        if (!found) {
          // The game is another one now, so nothing that agreed before counts.
          set(job, { next: undefined, agreed: undefined });
          return true;
        }
      }
      set(job, { left: found.counts });
      state.note('checked', { job: job.id, open: found.open, ...found.counts, turn: job.turns });
      if (turns === 4) {
        await setAside(job, found.lines.slice(0, 12).join('\n'));
        return false;
      }
      set(job, { next: againText(found.lines, { notes: notesFor(job) }) });
    }
  }

  async function walk(job) {
    const involved = job.needs.map(jobOf).filter(isPiece),
      taking = involved.length ? involved : pieces;
    // A run that was stopped while something was mended goes on there.
    let begun = Boolean(job.next) && fs.existsSync(path.join(folderOf(job), LEDGER));
    for (;;) {
      if (begun) await openFolder(project, folderOf(job), job.id);
      else {
        const agrees = await compare(job, taking);
        if (agrees === false) return;
        if (agrees) break;
      }
      begun = false;
      if (!(await mend(job))) return;
    }
    set(job, { status: 'done', ended: Date.now(), next: undefined, best: undefined, agreed: undefined });
    state.note('agrees', { job: job.id });
    await inProject(() => closeFolder(project, folderOf(job), job.id));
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

  const active = new Map();
  try {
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
          await setAside(job, `It needs ${lacking.id}, which is not written.`);
          continue;
        }
        if (!needs.every(isPiece(job) ? isIn : one => (isPiece(one) ? isIn(one) : isOver(one)))) continue;
        if (active.size >= workers || run.paused) break;
        set(job, {
          status: isPiece(job) ? 'writing' : 'queued',
          began: job.began ?? Date.now(),
          turns: job.turns ?? 0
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
        if (!run.paused) break;
        await kit.rest(0.02);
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
    nameOf = ({ id }) => id.replace(/-+(\w)/g, (_, letter) => letter.toUpperCase()).replace(/^(?=\d)/, '_');
  return [
    '/** Every part of the game tells the common layer of its screens and windows here, before the first one opens. */',
    ...parts.map(one => `import { register as ${nameOf(one)} } from './${one.id}.ts';`),
    '',
    'export function registerParts(): void {',
    `  for (const register of [${parts.map(nameOf).join(', ')}]) register();`,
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
