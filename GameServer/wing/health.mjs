// SPDX-License-Identifier: Apache-2.0
import { authorEnvironment } from './capabilities.mjs';
import { execFile } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { recordBuild } from '../../Wing/server/game-health.mjs';
import { fingerprintFile, ownerRelativePath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';
import { createGameClient, RoomEvent } from '../client/index.mjs';
import { localEnvironment, QuestBudgetError, startLocalGame } from './preview.mjs';

const execute = promisify(execFile);
const template = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const publicFiles = new Set([
  'public/play/index.html', 'public/play/style.css', 'public/play/main.mjs', 'public/play/board.mjs',
  'public/client/GameClient.mjs', 'public/client/scene.mjs', 'public/client/index.mjs', 'public/client/engine.mjs'
]);

// Only known host diagnostics can cross the stdio boundary. Rule output is private.
const planFailures = new Map([
  ['Expected 2 <= minPlayers <= playerCount <= 16', 'EGS_INVALID_ROOM'],
  ['Two teams require an even playerCount of at least four', 'EGS_INVALID_ROOM'],
  ['Set playerCount before choosing minPlayers or teamCount', 'EGS_INVALID_ROOM'],
  ['No parameter changes', 'EGS_PLAN_UNCHANGED'],
  ['botDelayMs must be lower than questionMs', 'EGS_INVALID_BOT_DELAY'],
  ['This rules package has no supported parameter changes', 'EGS_UNSUPPORTED_PLAN'],
  ['This rules package has no supported quiz parameter changes', 'EGS_UNSUPPORTED_PLAN'],
  ['Project changed since the plan', 'EGS_SOURCE_CHANGED'],
  ['Proposed game failed a rule assertion', 'EGS_RULE_ASSERTION_FAILED'],
  ['Proposed game failed simulation', 'EGS_SIMULATION_FAILED'],
  ['Proposed game failed the two-player scoring check', 'EGS_SCORING_FAILED']
]);

// Both entry points reject common credential markers before creating a file or contacting an author.
const sensitive = /[\0\r\n]|(?:ticket|grant|loginCode|token|secret|password|api[_-]?key)\s*[:=]|bearer\s|EGS_(?:SECRET|ADMIN_KEY|AUTHOR_[A-Z_]+|DATABASE_URL|LOBBY_[A-Z_]+)|(?:p(?:1[0-6]|[1-9])|spectator)\.\d+\.[0-9a-f]{32}\.[0-9a-f]{64}|(?:gh[pousr]_|github_pat_|sk-)\w{10,}/i;

export function creationSource(values) {
  const keys = ['template', 'description', 'design', 'brief'].filter(key => Object.hasOwn(values, key));
  if (keys.length > 1) return null;
  const key = keys[0] ?? 'template';
  if (key === 'template') return ['--template', values.template ?? 'buzzer'];
  const value = values[key];
  if (key === 'design') {
    const source = typeof value === 'string' ? value : JSON.stringify(value);
    if (Buffer.byteLength(source) > 4096) return null;
    try {
      const parsed = JSON.parse(source, (_, field) => {
        if (typeof field === 'string' && sensitive.test(field)) throw new Error('Invalid design field');
        return field;
      });
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    } catch { return null; }
    return ['--design', source];
  }
  const text = value.trim();
  if (!text || text.startsWith('-') || Buffer.byteLength(value) > 2048 || sensitive.test(value)) return null;
  return ['--' + key, text];
}

export class PlanFailure extends Error {}

export async function runEgs({ binary, project }, args) {
  const source = args[0] === 'new' ? args[2] : undefined;
  const env = source === '--description' || source === '--brief' ? authorEnvironment() : localEnvironment();
  try {
    const { stdout } = await execute(binary, ['--project', project, ...args], { env, timeout: source === '--brief' ? 35000 : 30000 });
    return JSON.parse(stdout);
  } catch (error) {
    // Never forward child argv, prompts or full diagnostics into the health record.
    if (error.code === 'ENOENT') throw new Error('EGS binary not found. Set EGS_BIN or pass --egs.');
    const budgetError = QuestBudgetError.fromStderr(error.stderr);
    if (budgetError) throw budgetError;
    if (args[0] === 'plan' || args[0] === 'fork') {
      const code = planFailures.get(error.stderr?.trim().replace(/^Error: /, ''));
      if (code) throw new PlanFailure(code);
    }
    const ruling = error.stderr?.match(/(?:View differs|Ruling differs|State differs|Rejected) at sequence \d+(?: for (?:p(?:1[0-6]|[1-9])|spectator))?/);
    throw new Error(ruling?.[0] ?? 'EGS ' + args[0] + ' failed');
  }
}

/** Check exact public identities and common source, credential and private-rule markers. */
export function verifyPublicBuild(deployment) {
  const root = realpathSync(deployment);
  fingerprintFile(root, 'manifest.json');
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const names = [];
  function visit(dir) {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unexpected public directory');
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const name = ownerRelativePath(root, path);
      if (name === 'public/client' || name === 'public/play') {
        visit(path);
        continue;
      }
      if (!publicFiles.has(name)) throw new Error('Unexpected public file');
      const digest = fingerprintFile(root, name);
      if (manifest.files[name] !== digest.sha256) throw new Error('Public hash mismatch in ' + name);
      const text = readFileSync(path, 'utf8');
      if (/sourceMappingURL\s*=|(?:p(?:1[0-6]|[1-9])|spectator)\.\d+\.[0-9a-f]{32}\.[0-9a-f]{64}/.test(text)
          || /(?:^|\/)rules\/|chooseBuzzerAction|chooseQuestAction|questDesign|lastChoices|botReadyMs|EGS_(?:SECRET|ADMIN_KEY|DATABASE_URL)/.test(text)) {
        throw new Error('Private data marker in ' + name);
      }
      names.push(name);
    }
  }
  visit(join(root, 'public'));
  if (names.length !== publicFiles.size) throw new Error('Missing public file');
  return names.sort();
}

// Inspect received projections only. Never include a rejected field value in a diagnostic.
function hasPrivateField({ seat, view }) {
  if (view.game === 'quest' && (!Array.isArray(view.choices)
      || (seat === 'spectator' ? view.energy !== null : !Number.isInteger(view.energy))
      || ((view.turn !== seat || view.phase !== 'playing') && view.choices.length))) return true;
  const stack = [view];
  while (stack.length) {
    const object = stack.pop();
    for (const [key, value] of Object.entries(object)) {
      if (['seed', 'answer', 'lastChoices', 'botReadyMs', 'state', 'ticket', 'grant'].includes(key)
          || (view.game === 'quest' && (['scenes', 'next', 'strategy'].includes(key)
            || (object !== view && (key === 'choices' || (seat === 'spectator' && key === 'energy')))))
          || (key === 'lastChoice' && seat === 'spectator')) return true;
      if (value && typeof value === 'object') stack.push(value);
    }
  }
  return false;
}

// Mirror TurnAction::read in src/games.rs. Never accept a command or a payload from a tool caller.
const reserved = new Set(['constructor', 'prototype', 'join', 'system', 'control', 'bot', 'init', 'tick',
  'start', 'move', 'choose', 'light', 'answer', 'buzz', 'seat', 'type', 'payload', 'round']);
const identifier = value => typeof value === 'string' && /^[a-z]{1,24}$/.test(value) && !reserved.has(value);

export function questTurnAction(inspection) {
  if (!Object.hasOwn(inspection, 'turnActionV1')) {
    const actions = inspection.publicContract?.actions;
    if (inspection.game === 'quest' && actions && Object.keys(actions).some(key => !['start', 'choose'].includes(key))) {
      throw new Error('Invalid Quest turn action');
    }
    return;
  }
  const { game, config, publicContract, turnActionV1 } = inspection;
  const { name, field, minimum, maximum } = turnActionV1 ?? {};
  const count = config?.playerCount;
  const minPlayers = config?.minPlayers === undefined ? count : config.minPlayers;
  if (game !== 'quest' || !Number.isInteger(count) || count < 2 || count > 16
      || !Number.isInteger(minPlayers) || minPlayers < 2 || minPlayers > count || typeof config.fullRounds !== 'boolean'
      || !identifier(name) || !identifier(field) || !Number.isInteger(minimum) || !Number.isInteger(maximum)
      || minimum < 0 || minimum >= maximum || maximum > 63
      || !isDeepStrictEqual(turnActionV1, { name, field, minimum, maximum, counter: 'round', tickMs: 100 })
      || !isDeepStrictEqual(publicContract?.actions, {
        start: { seat: 'p1', minPlayers, maxLag: 0, payload: {} },
        [name]: { seat: 'turn', maxLag: 0, choicesFrom: 'view.choices[].choice',
          payload: { [field]: { type: 'integer', minimum, maximum } } }
      })) throw new Error('Invalid Quest turn action');
  return turnActionV1;
}

function validTurnView({ seat, view }, action) {
  if (view.game !== 'quest' || view.seat !== seat || !['waiting', 'playing', 'finished'].includes(view.phase)
      || !Number.isSafeInteger(view.round) || view.round < 0 || !Array.isArray(view.choices)) return false;
  // A bot-controlled seat still needs its own choices to make a move.
  const active = seat !== 'spectator' && view.phase === 'playing' && view.turn === seat;
  const start = view.phase === 'waiting' && seat === 'p1';
  if (!isDeepStrictEqual(view.actions, active ? [action.name] : start ? ['start'] : [])) return false;
  if (!active) return view.choices.length === 0;
  const choices = view.choices.map(option => option?.choice);
  return choices.length > 0 && new Set(choices).size === choices.length
    && choices.every(value => Number.isInteger(value) && value >= action.minimum && value <= action.maximum);
}

async function exerciseSessions(options, inspection = {}) {
  const { config, turnBudget } = inspection;
  const action = questTurnAction(inspection);
  const host = await startLocalGame(options);
  const { roomId, game, port, tickets } = host.room;
  const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
  try {
    const count = host.room.room?.playerCount ?? 2;
    if (!Number.isInteger(count) || count < 2 || count > 16) throw new Error('Invalid player count');
    if (action && (game !== 'quest' || config.playerCount !== count)) throw new Error('Unexpected Quest room');
    const seats = [...Array.from({ length: count }, (_, i) => 'p' + (i + 1)), 'spectator'];
    const rooms = await Promise.all(seats.map(seat => client.joinRoom({ roomId, game, ticket: tickets[seat] })));
    const owner = rooms[0], guest = rooms[count - 1], observer = rooms[count];
    // A legacy rule can supply its own default. Inspect only knows the template fallback.
    const ruleDefault = turnBudget?.mode === 'legacy' && config?.turnLimit === undefined;
    const expectedLimit = ruleDefault ? owner.snapshot.view.turnLimit : turnBudget?.turnLimit;
    if (game === 'quest' && (!Number.isInteger(expectedLimit) || turnBudget.perSeat?.length !== count)) {
      throw new Error('Missing or invalid Quest turn budget');
    }
    let leaked = false;
    let budgetMismatch = false;
    let invalidTurn = false;
    function observe(snapshot) {
      leaked ||= hasPrivateField(snapshot);
      invalidTurn ||= Boolean(action) && !validTurnView(snapshot, action);
      budgetMismatch ||= game === 'quest' && snapshot.view.turnLimit !== expectedLimit;
    }
    for (const room of rooms) {
      observe(room.snapshot);
      room.on(RoomEvent.CHANGE, event => observe(event.payload));
    }
    if (action && (invalidTurn || leaked || rooms.some((room, i) => room.snapshot.seat !== seats[i]
        || room.snapshot.view.phase !== 'waiting'))) throw new Error('Invalid Quest opening views');
    const before = guest.snapshot;
    const receipt = await owner.sendCommand('start');
    if (!receipt.accepted) throw new Error('Opening command was rejected');
    if (action) {
      const turn = owner.snapshot.view.turn;
      const current = rooms[seats.indexOf(turn)];
      for (let attempt = 0; current && current.snapshot.view.phase === 'waiting' && attempt < 100; attempt++) await wait(20);
      if (invalidTurn || leaked || !current || turn === 'spectator' || current.snapshot.seat !== turn
          || current.snapshot.view.phase !== 'playing' || current.snapshot.view.turn !== turn
          || !validTurnView(current.snapshot, action)) {
        throw new Error('Invalid Quest turn view');
      }
      const value = current.snapshot.view.choices[0].choice;
      if (!(await current.sendCommand(action.name, { [action.field]: value })).accepted) {
        throw new Error('Quest turn action was rejected');
      }
    } else if (game === 'quest') {
      const choice = owner.snapshot.view.choices?.[0]?.choice;
      if (!Number.isInteger(choice) || !owner.snapshot.view.actions.includes('choose')
          || !(await owner.sendCommand('choose', { choice })).accepted) throw new Error('Quest choice was rejected');
    }
    guest.disconnect();
    await guest.reconnect();
    for (let attempt = 0; attempt < 100 && observer.snapshot.view.phase === 'waiting'; attempt++) await wait(20);
    const after = guest.snapshot;
    const newConnection = Boolean(before.connectionId && after.connectionId && before.connectionId !== after.connectionId);
    const sameMatch = before.matchId === after.matchId;
    if (!newConnection || !sameMatch || after.view.bots?.includes(seats[count - 1])) {
      throw new Error('The returning player did not recover the original seat');
    }
    if (leaked) throw new Error('A session exposed a private field');
    if (invalidTurn) throw new Error('Invalid Quest turn view');
    if (budgetMismatch) throw new Error('Inconsistent Quest turn budget in live views');
    for (const [index, room] of rooms.entries()) {
      const { seat, view, matchId } = room.snapshot;
      if (seat !== seats[index] || view.seat !== seat || matchId !== owner.snapshot.matchId
          || view.phase === 'waiting') {
        throw new Error('The server returned an unexpected view');
      }
    }
    const visible = observer.snapshot.view;
    if (!Array.isArray(visible.actions) || visible.actions.length) throw new Error('Unexpected spectator privilege');
    if (game === 'buzzer' && !host.room.room && !['p3', 'p4'].every(seat => visible.bots.includes(seat))) {
      throw new Error('Missing buzzer bot');
    }
    if (host.room.room && (visible.bots.length || Object.keys(visible.scores).length !== count)) {
      throw new Error('Unexpected multiplayer roster');
    }
    const sessions = { players: count, spectators: 1, newConnection, sameMatch };
    return turnBudget && turnBudget.turnLimit === expectedLimit ? { sessions, turnBudget } : { sessions };
  } finally {
    try { client.dispose(); } finally { await host.dispose(); }
  }
}

function saveHealth(project, passed, failure) {
  // Never modify the checkout template or follow a symlink into another project's health record.
  if (samePhysicalPath(project, template) || lstatSync(join(project, 'manifest.json'), { throwIfNoEntry: false })) return;
  const folder = lstatSync(join(project, '.wing'), { throwIfNoEntry: false });
  if (folder && !folder.isDirectory()) throw new Error('Invalid Wing directory');
  const file = lstatSync(join(project, '.wing/health.json'), { throwIfNoEntry: false });
  if (file && (!file.isFile() || file.nlink !== 1)) throw new Error('Invalid Wing record');
  const tests = { files: ['game.json', 'rules/index.ts'], passed: passed.length, failed: failure ? [{ name: failure }] : [] };
  recordBuild(project, { engineUsed: 'EGS', kind: 'check', outcome: { tests, worked: passed } });
}

export async function checkWingProject({ binary, project, record }) {
  project = realpathSync(project);
  // A misspelled project path must never create metadata in an unrelated directory.
  for (const file of ['game.json', 'rules/index.ts', 'worker.mjs']) fingerprintFile(project, file);
  const work = mkdtempSync(join(realpathSync(tmpdir()), 'egs-health-'));
  const recording = record ?? join(work, 'private.egs');
  const output = join(work, 'dist');
  const passed = [];
  let step;
  try {
    const options = { binary, project };
    step = 'simulation';
    const simulation = await runEgs(options, ['test', '--record', recording]);
    passed.push(step);
    step = 'replay';
    const replay = await runEgs(options, ['replay', recording]);
    if (!replay.winner || replay.steps !== simulation.steps) throw new Error('Replay did not reach the same result');
    passed.push(step);
    step = 'public files';
    const { buildHash, game } = await runEgs(options, ['build', '--output', output]);
    const files = verifyPublicBuild(output);
    passed.push(step);
    step = 'local sessions';
    const deployment = { binary, project: output };
    const inspection = game === 'quest' ? await runEgs(deployment, ['inspect']) : undefined;
    const live = await exerciseSessions(deployment, inspection);
    let results = { simulation, replay };
    if (inspection?.turnActionV1) {
      // The external rules supply the winner. Only report a real seat and the public totals.
      const { winner, steps, hash } = replay;
      if (!Array.from({ length: live.sessions.players }, (_, i) => 'p' + (i + 1)).includes(winner)
          || simulation.games !== 1 || simulation.wins?.[winner] !== 1) throw new Error('Invalid Quest result');
      results = { simulation: { games: 1, steps, wins: { [winner]: 1 } }, replay: { winner, steps, hash } };
    }
    passed.push(step);
    step = undefined;
    return { game, buildHash, ...results, files, passed, ...live };
  } finally {
    try { saveHealth(project, passed, step); }
    finally { rmSync(work, { recursive: true, force: true }); }
  }
}
