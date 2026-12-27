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
import { closeFolder, DESK, giveBack, keep, openFolder, takeOver } from './git.mjs';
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
  const [told] = text.split(/^# (?:Open entries of the ledger|台账里还没有着落的)/m);
  return told.length > MOST_WORDS ? `${told.slice(0, MOST_WORDS)}\n… and more of the same kind.` : told.trim();
};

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
    set = (job, more) => state.change(() => Object.assign(job, more)),
    notesFor = job => run.notes.filter(one => !one.job || one.job === job.id).map(one => one.text),
    folderOf = job => path.join(work, job.id),
    pieces = run.jobs.filter(isPiece);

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
        agent = agents[n];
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
      if (!answer.cause) return answer;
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
      state.change(() => (run.waiting = { cause: answer.cause, agent: agent.name, minutes, since: Date.now() }));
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
      if (await keep(project, 'Changes made by hand')) state.note('by-hand');
      const { moved, conflicts } = await takeOver(project, folder);
      if (conflicts.length || moved) {
        const again = await check(job);
        if (conflicts.length || again.counts.types || again.counts.tests) return again;
      }
      joinPart(folder);
      await keep(folder, message);
      set(job, { commit: await giveBack(project, job.id), joined: true });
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
        if (!found.counts.marks && !found.counts.types && !found.counts.tests) await join(job, `${job.names[0]}, in part`);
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

  /** Plays one way through both games, or all of them in another window, and has mended what differs. */
  async function walk(job) {
    const involved = job.needs.map(jobOf).filter(isPiece),
      taking = involved.length ? involved : pieces;
    for (;;) {
      set(job, { status: 'playing' });
      const steps = job.now ?? job.steps,
        report = await inBrowser(async () => {
          await whenGoing();
          return kit.play(job, steps);
        });
      const troubles = troublesOf(report, { whole: job.whole }),
        { same, close, different, missing, explained } = report.screens;
      set(job, {
        found: { same, close, different, missing, explained },
        report: path.relative(state.folder, report.out).split(path.sep).join('/'),
        plays: (job.plays ?? 0) + 1
      });
      state.note('played', { job: job.id, same: same + close, open: troubles.length, different, missing });
      if (report.failures.old.length)
        return setAside(job, `The steps stop in the original: ${report.failures.old[0]}`);
      if (!troubles.length) {
        // Only those that failed were played again. All of them once more, as what mended one may have broken another.
        if (steps.length < job.steps.length) {
          set(job, { now: undefined, best: undefined, idle: 0 });
          continue;
        }
        break;
      }
      if (steps.length > 1) {
        const bad = new Set(report.screens.list.filter(one => /different|missing/.test(one.status)).map(one => one.steps));
        const less = steps.filter(one => bad.has(one.replace(/\.mjs$/, '')));
        if (less.length && less.length < steps.length && !report.failures.new.length) set(job, { now: less });
      }

      const folder = await inProject(() => openFolder(project, folderOf(job), job.id));
      await takeOver(project, folder);
      fs.rmSync(path.join(folder, LEDGER), { force: true });
      writePart(project, folder, job);
      const { text, pictures } = layOut(folder, report),
        whole = walkText(
          {
            ...{ pieces: taking, lines: text, pictures, view: job.view },
            steps: steps.map(one => `design/steps/${one}`)
          },
          { language, notes: notesFor(job), begun: job.turns > 0 }
        );
      if (!goOn(job, troubles.length, whole, () => whole)) return setAside(job, troubles.slice(0, 12).join('\n'));
      // The whole report is news, so nothing else has to be told.
      set(job, { next: whole });

      for (let turns = 0; ; turns++) {
        set(job, { status: 'mending' });
        const answer = await turn(job, job.next);
        hear(job, answer.text);
        set(job, { turns: job.turns + 1, status: 'checking' });
        await keep(folder, `${job.id}: turn ${job.turns}`);
        let found = await check(job);
        if (!found.open || (!found.counts.marks && !found.counts.types && !found.counts.tests && !found.counts.habits)) {
          set(job, { status: 'joining' });
          found = await join(job, `Mend what differs in ${job.title ?? job.id}`);
          if (!found) break;
        }
        set(job, { left: found.counts });
        state.note('checked', { job: job.id, open: found.open, ...found.counts, turn: job.turns });
        if (turns === 4) return setAside(job, found.lines.slice(0, 12).join('\n'));
        set(job, { next: againText(found.lines, { notes: notesFor(job) }) });
      }
    }
    set(job, { status: 'done', ended: Date.now(), next: undefined, best: undefined });
    state.note('agrees', { job: job.id });
    await inProject(() => closeFolder(project, folderOf(job), job.id));
  }

  const active = new Map();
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
      set(job, { status: isPiece(job) ? 'writing' : 'playing', began: job.began ?? Date.now(), turns: job.turns ?? 0 });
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
  fs.writeFileSync(path.join(project, 'design/pieces.json'), json(pieces.map(({ id, kind, names, files, places, needs, opens }) => ({ id, kind, names, files, places, needs, opens }))));
}
