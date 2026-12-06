import { applyAction, initialBoard, solve, starsFor, trace } from './rules.ts';
import type { Action, Board, Level, Trace } from './rules.ts';
export type { Level } from './rules.ts';

interface Result {
  stars: number;
  bestByRevision: Record<number,number>;
  /** A pre-migration aggregate that more than one layout could have produced. */
  unattributedBest?: number;
}
interface Draft {history: Action[]}
export interface SavedGame {
  version: 1;
  boardRevisions?: Record<string,number>;
  currentId: string;
  records: Record<string, Result>;
  drafts: Record<string, Draft>;
}
export interface GameState {
  levels: Level[];
  current: number;
  board: Board;
  history: Action[];
  moves: number;
  trace: Trace;
  won: boolean;
  hintAction: Action | null;
  hintCell: number;
  records: Record<string, Result>;
  drafts: Record<string, Draft>;
}
const emptyTrace = (): Trace => ({segments:[],winningSegments:[],received:{},lit:[],won:false,
  forkCells:[],mixedCells:[],activeForks:0,mixedReceivers:0,filterInput:{},filterOutput:{},filteredSpectrum:0,
  activePortalPairs:[],litPortalPairs:0});
export const state: GameState = {
  levels:[], current:0, board:[], history:[], moves:0, trace:emptyTrace(), won:false,
  hintAction:null, hintCell:-1, records:{}, drafts:{}
};
// Snapshots share untouched immutable pieces. Only the action journal is serialized.
let previousBoards: Board[] = [];
// Invitation identities never restart when a save is loaded or a level is reopened.
let nextHintToken = 1;
let pendingHint: {token:number; action:Action} | null = null;

export function currentLevel(): Level {
  return state.levels[state.current];
}

/** Call before presenting the invitation. The unrewarded solution stays private. */
export function beginHint(): number | null {
  pendingHint = null;
  if (!currentLevel() || state.won || state.hintAction) return null;
  const action = solve(currentLevel(),state.board)?.[0];
  if (!action) return null;
  const token = nextHintToken++;
  pendingHint = {token,action};
  return token;
}

export function cancelHint(token:number): boolean {
  if (!pendingHint || pendingHint.token !== token) return false;
  pendingHint = null;
  return true;
}

/** Only the rewarded-ad success callback consumes the matching invitation. */
export function grantHint(token:number): boolean {
  if (!pendingHint || pendingHint.token !== token) return false;
  const action = pendingHint.action;
  pendingHint = null;
  state.hintAction = action;
  state.hintCell = action.to !== undefined && action.to >= 0 ? action.to : state.board[action.piece].cell;
  return true;
}

/** Scene exits call this even when the current board is kept as a draft. */
export function invalidateHint(): void {
  pendingHint = null;
  state.hintAction = null;
  state.hintCell = -1;
}

function inspect(board: Board): void {
  invalidateHint();
  state.board = board;
  state.moves = state.history.length;
  state.trace = trace(currentLevel(),board);
  state.won = state.trace.won;
}

export function layoutRevision(level:Level):number {
  return (level.previousPars?.length ?? 0) + 1;
}

function recordResult(level=currentLevel(), moves=state.moves): void {
  const revision = layoutRevision(level);
  const record = state.records[level.id] ??= {stars:0,bestByRevision:{}};
  record.bestByRevision[revision] = Math.min(moves,record.bestByRevision[revision] ?? Infinity);
  record.stars = Math.max(record.stars,starsFor(moves,level.par));
}

function restoreDraft(draft?: Draft): void {
  state.history = [];
  previousBoards = [];
  inspect(initialBoard(currentLevel()));
  for (const action of draft?.history ?? []) {
    if (state.won) break;
    const board = applyAction(currentLevel(),state.board,action);
    if (!board) break;
    previousBoards.push(state.board);
    state.history.push({...action});
    inspect(board);
  }
  if (state.won) recordResult();
}

function retainDraft(): void {
  const level = currentLevel();
  if (level) state.drafts[level.id] = {history:state.history.map(action => ({...action}))};
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isAction(value: unknown): value is Action {
  return isObject(value) && (value.kind === 'rotate' || value.kind === 'move' || value.kind === 'push')
    && typeof value.piece === 'number' && Number.isInteger(value.piece)
    && (value.kind === 'rotate' || (typeof value.to === 'number' && Number.isInteger(value.to)));
}

function loadResult(value:unknown, pars:number[]):Result | undefined {
  if (!isObject(value)) return;
  const earned = typeof value.stars === 'number' && Number.isInteger(value.stars)
    && value.stars >= 1 && value.stars <= 3 ? value.stars : 0;
  const result:Result = {stars:earned,bestByRevision:{}};
  if (isObject(value.bestByRevision)) {
    for (const [index,par] of pars.entries()) {
      const moves = value.bestByRevision[index+1];
      if (typeof moves === 'number' && Number.isSafeInteger(moves) && moves >= par) {
        result.bestByRevision[index+1] = moves;
        result.stars = Math.max(result.stars,starsFor(moves,par));
      }
    }
    const uncertain = value.unattributedBest;
    if (typeof uncertain === 'number' && Number.isSafeInteger(uncertain) && uncertain >= Math.min(...pars)) {
      result.unattributedBest = uncertain;
    }
    if (Object.keys(result.bestByRevision).length || (result.unattributedBest !== undefined && result.stars)) return result;
    return;
  }
  const moves = value.best;
  if (typeof moves !== 'number' || !Number.isSafeInteger(moves)) return;
  // Older builds saved the minimum across layouts. Attribute that number only
  // when exactly one edition could have earned it with the saved star total.
  const candidates = pars.map((par,i) => ({par,revision:i+1})).filter(({par}) =>
    moves >= par && (!earned || starsFor(moves,par) <= earned));
  if (!candidates.length) return;
  if (candidates.length === 1) result.bestByRevision[candidates[0].revision] = moves;
  else result.unattributedBest = moves;
  result.stars ||= Math.max(...candidates.map(({par}) => starsFor(moves,par)));
  return result;
}

/** A winning journal is independent evidence of a result on its recorded layout. */
function recoverJournalResult(level:Level, draft:Draft):void {
  let board = initialBoard(level);
  for (const [index,action] of draft.history.entries()) {
    const next = applyAction(level,board,action);
    if (!next) return;
    board = next;
    if (trace(level,board).won) {
      recordResult(level,index+1);
      return;
    }
  }
}

export function initialize(levels: Level[], saved?: unknown): void {
  invalidateHint();
  Object.assign(state,{levels,current:0,records:{},drafts:{},board:[],moves:0,history:[],trace:emptyTrace(),won:false});
  previousBoards = [];
  if (!levels.length) return;
  if (isObject(saved) && (saved.version === 1 || saved.version === undefined)) {
    for (const level of levels) {
      const pars = [...(level.previousPars ?? []),level.par];
      const savedRevision = isObject(saved.boardRevisions) ? saved.boardRevisions[level.id] ?? 1 : 1;
      if (typeof savedRevision !== 'number' || !Number.isInteger(savedRevision)
        || savedRevision < 1 || savedRevision > pars.length) continue;
      const result = isObject(saved.records) ? saved.records[level.id] : undefined;
      const restored = loadResult(result,pars.slice(0,savedRevision));
      if (restored) state.records[level.id] = restored;
      const draft = isObject(saved.drafts) ? saved.drafts[level.id] : undefined;
      if (savedRevision === pars.length && isObject(draft) && Array.isArray(draft.history) && draft.history.every(isAction)) {
        state.drafts[level.id] = {history:draft.history.map(action => ({...action}))};
        if (savedRevision > 1 && isObject(result) && !isObject(result.bestByRevision)) {
          recoverJournalResult(level,state.drafts[level.id]);
        }
      }
    }
    const index = levels.findIndex(level => level.id === saved.currentId);
    if (index >= 0 && index < highestOpenLevel()) state.current = index;
  }
  restoreDraft(state.drafts[currentLevel().id]);
}

export function highestOpenLevel(): number {
  const firstUnsolved = state.levels.findIndex(level => !state.records[level.id]);
  return firstUnsolved < 0 ? state.levels.length : firstUnsolved + 1;
}

/** Only playable levels require records. A chapter painting may contain decorative areas. */
export function chapterFinished(chapterId: string, expected?: number): boolean {
  const chapter = state.levels.filter(level => level.chapter === chapterId);
  return chapter.length > 0 && (expected === undefined || chapter.length === expected)
    && chapter.every(level => !!state.records[level.id]);
}

export function campaignFinished(): boolean {
  return state.levels.length > 0 && state.levels.every(level => !!state.records[level.id]);
}

export function galleryReady(chapters:ReadonlyArray<{id:string}>): boolean {
  return chapters.length > 0 && campaignFinished()
    && chapters.every(chapter => chapterFinished(chapter.id));
}

export function openLevel(index: number, replay = false): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= highestOpenLevel()) return false;
  retainDraft();
  state.current = index;
  restoreDraft(replay ? undefined : state.drafts[currentLevel().id]);
  retainDraft();
  return true;
}

export function nextLevel(): boolean {
  return openLevel(state.current + 1);
}

export function perform(action: Action): boolean {
  if (!currentLevel() || state.won) return false;
  const board = applyAction(currentLevel(),state.board,action);
  if (!board) return false;
  previousBoards.push(state.board);
  state.history.push({...action});
  inspect(board);
  if (state.won) recordResult();
  return true;
}

export function undo(): boolean {
  const previous = previousBoards.pop();
  if (!previous) return false;
  state.history.pop();
  inspect(previous);
  return true;
}

export function restart(): void {
  if (currentLevel()) restoreDraft();
}

export function snapshot(): SavedGame {
  retainDraft();
  // Isolate the save from future actions, resets and result improvements.
  const boardRevisions = Object.fromEntries(state.levels.filter(level => level.previousPars?.length)
    .map(level => [level.id,layoutRevision(level)]));
  return JSON.parse(JSON.stringify({version:1,currentId:currentLevel()?.id ?? '',boardRevisions,
    records:state.records,drafts:state.drafts}));
}

export function report() {
  const records = Object.values(state.records);
  const albumTiles = new Set(state.levels.filter(level => state.records[level.id]).map(level => level.panel)).size;
  return {
    level:state.current + 1, levels:state.levels.length, levelId:currentLevel()?.id ?? '',
    moves:state.moves, levelSolved:Number(state.won),
    forwardSlashMirrors:state.board.filter(mirror => !mirror.kind && mirror.cell >= 0 && mirror.slash).length,
    activeForks:state.trace.activeForks, mixedReceivers:state.trace.mixedReceivers, hintCell:state.hintCell,
    filteredSpectrum:state.trace.filteredSpectrum,
    litPortalPairs:state.trace.litPortalPairs,
    firstStoneCell:state.board.find(piece => piece.kind === 'stone')?.cell ?? -1,
    litCrystals:state.trace.lit.length, canUndo:Number(!state.won && state.history.length > 0),
    totalStars:records.reduce((sum,record) => sum + record.stars,0),
    highestOpenLevel:highestOpenLevel(), albumTiles
  };
}

export function reportForScene(scene: string | null, chapters: ReadonlyArray<{id:string}>) {
  return {...report(), scene, outcome: scene === 'end' && galleryReady(chapters) ? 'won' : 'playing'};
}
