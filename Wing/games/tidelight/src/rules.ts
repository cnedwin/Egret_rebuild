/** Board cells are zero-based row-major indices. Directions run N, E, S, W. */
export interface Source {cell: number; dir: number; color: number}
export interface Target {cell: number; color: number}
export interface ColorFilter {cell: number; color: number}
/** Mirrors retain their array indices across saves. Salt stones follow all mirrors. */
export interface Mirror {cell: number; slash: boolean; portable: boolean; fixed?: boolean; kind?: 'stone' | 'prism'}
export interface Level {
  id: string;
  zh: string;
  en: string;
  chapter: string;
  order: number;
  size: number;
  sources: Source[];
  targets: Target[];
  mirrors: Mirror[];
  sockets: number[];
  prismSockets?: number[];
  walls: number[];
  filters?: ColorFilter[];
  portals?: [number,number][];
  stones?: number[];
  rails?: [number,number][];
  par: number;
  /** One former three-star threshold for each superseded board layout, oldest first. */
  previousPars?: number[];
  panel: string;
  panelSlot?:string;
  tutorial: string;
  demo?: string;
  teaches?: string;
  tutorialZh?: string;
  tutorialEn?: string;
}
export type Board = Mirror[];
export type Action = {kind: 'rotate' | 'move' | 'push'; piece: number; to?: number};
export interface Segment {
  from:number; to:number; dir:number; color:number;
  /** A jump connects the entrance to the remote exit; all other edges are local. */
  kind?: 'portal';
  portalIndex?: number;
  sourceDepth:number;
  returnDepth?:number;
  returnColor?:number;
  returnComponents?:number[];
  /** Contribution mask from each light source in stable table order. */
  components:number[];
}
export interface Trace {
  segments: Segment[];
  /** Same edge orientation as segments; ordered from each receiver back to its lamp. */
  winningSegments: Segment[];
  received: Record<number, number>;
  lit: number[];
  forkCells: number[];
  mixedCells: number[];
  activeForks: number;
  mixedReceivers: number;
  filterInput: Record<number,number>;
  filterOutput: Record<number,number>;
  filteredSpectrum: number;
  activePortalPairs: number[];
  litPortalPairs: number;
  won: boolean;
}

let searchLimit = 32768;
let twoStarSlack = 2;
export function configurePuzzleRules(limit:number, slack:number) {
  searchLimit = limit;
  twoStarSlack = slack;
}

export function initialBoard(level: Level): Board {
  const board = level.mirrors.map(mirror => ({...mirror}));
  for (const cell of level.stones ?? []) board.push({cell,kind:'stone',slash:false,portable:false});
  return board;
}

function vacant(level: Level, board: Board, cell: number): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < level.size ** 2 && !level.walls.includes(cell)
    && !level.sources.some(lamp => lamp.cell === cell) && !level.targets.some(crystal => crystal.cell === cell)
    && !level.filters?.some(filter => filter.cell === cell)
    && !level.portals?.some(([a,b]) => a === cell || b === cell)
    && !board.some(piece => piece.cell === cell);
}

/** Each segment is traversable from either end. No player position or chain pushing. */
export function stoneDestinations(level: Level, board: Board, piece: number): number[] {
  const stone = board[piece];
  if (stone?.kind !== 'stone') return [];
  const from = stone.cell, ends = new Set<number>();
  for (const [a,b] of level.rails ?? []) {
    if (a !== from && b !== from) continue;
    const to = a === from ? b : a;
    const distance = Math.abs(from % level.size - to % level.size)
      + Math.abs(Math.floor(from / level.size) - Math.floor(to / level.size));
    if (distance === 1 && vacant(level,board,to)) ends.add(to);
  }
  return [...ends];
}

export function applyAction(level: Level, board: Board, action: Action): Board | null {
  if (!action || !Number.isInteger(action.piece)) return null;
  const mirror = board[action.piece];
  if (!mirror || mirror.fixed) return null;
  let changed: Mirror;
  if (mirror.kind === 'stone') {
    const to = action.to;
    if (action.kind !== 'push' || to === undefined || !stoneDestinations(level,board,action.piece).includes(to)) return null;
    changed = {...mirror,cell:to};
  } else if (action.kind === 'rotate' && mirror.cell !== -1) {
    changed = {...mirror, slash: !mirror.slash};
  } else if (action.kind === 'move' && mirror.portable) {
    const to = action.to;
    if (to === undefined || !Number.isInteger(to) || to === mirror.cell) return null;
    if (to !== -1 && (!socketsFor(level,mirror).includes(to) || !vacant(level,board,to))) return null;
    changed = {...mirror, cell: to};
  } else return null;
  return board.map((other, index) => index === action.piece ? changed : other);
}

/** A step off the board terminates at -1. Horizontal rays never wrap into another row. */
function neighbor(cell: number, dir: number, size: number): number {
  if (dir === 0) return cell >= size ? cell - size : -1;
  if (dir === 1) return cell % size < size - 1 ? cell + 1 : -1;
  if (dir === 2) return cell + size < size * size ? cell + size : -1;
  return cell % size > 0 ? cell - 1 : -1;
}

interface LampPaths {
  parents: Map<number,Set<number>>;
  terminals: number[];
  color: number;
  lamp: number;
}

type EdgeGraph = Map<number,Set<number>>;

/** Collect only parent connections that carried this lamp into a satisfied receiver. */
function markReturn(edges: Map<number,Segment>, delivery: LampPaths, upstream: EdgeGraph): void {
  const queue = [...delivery.terminals];
  const seen = new Set(queue);
  for (let i=0; i<queue.length; i++) {
    const key = queue[i], edge = edges.get(key)!;
    edge.returnColor = (edge.returnColor ?? 0) | delivery.color;
    const components = edge.returnComponents ??= Array(edge.components.length).fill(0);
    components[delivery.lamp] |= delivery.color;
    const parents = upstream.get(key) ?? new Set<number>();
    upstream.set(key,parents);
    for (const parent of delivery.parents.get(key) ?? []) {
      parents.add(parent);
      if (seen.has(parent)) continue;
      seen.add(parent);
      queue.push(parent);
    }
  }
}

/** Kosaraju's finish order groups feedback loops. The groups are in lamp-to-crystal order. */
function opticalGroups(downstream: EdgeGraph, upstream: EdgeGraph): number[][] {
  const seen = new Set<number>(), finished: number[] = [];
  function finish(key:number) {
    if (seen.has(key)) return;
    seen.add(key);
    for (const child of downstream.get(key)!) finish(child);
    finished.push(key);
  }
  for (const key of downstream.keys()) finish(key);
  seen.clear();
  const groups: number[][] = [];
  function collect(key:number, group:number[]) {
    if (seen.has(key)) return;
    seen.add(key);
    group.push(key);
    for (const parent of upstream.get(key)!) collect(parent,group);
  }
  for (const key of finished.reverse()) {
    if (seen.has(key)) continue;
    const group: number[] = [];
    collect(key,group);
    groups.push(group);
  }
  return groups;
}

/** Each directed edge takes one beat. A fork waits for the last returning arm.
 * Within a feedback loop, enter from its exits and sweep each edge once, then
 * release the external inputs when the whole loop has finished. */
function scheduleReturn(edges: Map<number,Segment>, deliveries: LampPaths[]): void {
  const upstream: EdgeGraph = new Map(), downstream: EdgeGraph = new Map();
  for (const delivery of deliveries) markReturn(edges,delivery,upstream);
  for (const key of upstream.keys()) downstream.set(key,new Set());
  for (const [key,parents] of upstream) for (const parent of parents) downstream.get(parent)!.add(key);

  const groups = opticalGroups(downstream,upstream);
  const owner = new Map<number,number>();
  groups.forEach((members,id)=>members.forEach(key=>owner.set(key,id)));
  const finished: number[] = [];
  for (let id=groups.length-1; id>=0; id--) {
    const queue: number[] = [];
    let start = 0;
    for (const key of groups[id]) {
      const children = downstream.get(key)!;
      let exit = !children.size;
      for (const child of children) {
        const next = owner.get(child)!;
        if (next === id) continue;
        start = Math.max(start,finished[next]);
        exit = true;
      }
      if (exit) queue.push(key);
    }
    // Every contributing component has a path to a crystal, hence at least one exit.
    for (const key of queue) edges.get(key)!.returnDepth = start;
    let end = start;
    for (let i=0; i<queue.length; i++) {
      const key = queue[i], arrival = edges.get(key)!.returnDepth! + 1;
      end = Math.max(end,arrival);
      for (const parent of upstream.get(key)!) {
        const edge = edges.get(parent)!;
        if (owner.get(parent) !== id || edge.returnDepth !== undefined) continue;
        edge.returnDepth = arrival;
        queue.push(parent);
      }
    }
    finished[id] = end;
  }
}

export function trace(level: Level, board: Board): Trace {
  const optics = new Map(board.filter(piece => piece.cell >= 0 && piece.kind !== 'stone').map(piece => [piece.cell,piece]));
  const barriers = new Set([...level.walls,...level.sources.map(lamp => lamp.cell)]);
  for (const piece of board) if (piece.kind === 'stone') barriers.add(piece.cell);
  const received: Record<number,number> = {};
  const inputByLamp = new Map<number,number[]>();
  for (const target of level.targets) {
    received[target.cell] = 0;
    inputByLamp.set(target.cell,Array(level.sources.length).fill(0));
  }
  const edges = new Map<number,Segment>();
  const gates = new Map<number,{exit:number; pair:number}>();
  for (const [pair,[a,b]] of (level.portals ?? []).entries()) {
    gates.set(a,{exit:b,pair});
    gates.set(b,{exit:a,pair});
  }
  const litPairs = new Set<number>();
  // A cell can both emit an ordinary ray and be entered by another ray from that
  // same direction. Its jump and its physical out-edge must have distinct keys.
  const jumpBase = level.size*level.size*4;
  const filters = new Map((level.filters ?? []).map(filter=>[filter.cell,filter.color]));
  const filterInput: Record<number,number> = {}, filterOutput: Record<number,number> = {};
  for (const cell of filters.keys()) { filterInput[cell] = 0; filterOutput[cell] = 0; }
  const forkCells = new Set<number>();
  const deliveries: LampPaths[] = [];

  // Each primary has its own predecessor graph; a filtered-out color cannot
  // borrow a surviving component's path when branches later meet or form a loop.
  function shine(lamp:Source, lampIndex:number, primary:number) {
    const parents = new Map<number,Set<number>>();
    const terminals: number[] = [];
    const queue: {key:number; depth:number}[] = [];
    function emit(cell:number, dir:number, depth:number, parent?:number, jump=false) {
      const key = cell*4 + dir + (jump ? jumpBase : 0);
      let incoming = parents.get(key);
      if (!incoming) {
        incoming = new Set();
        parents.set(key,incoming);
        queue.push({key,depth});
      }
      if (parent !== undefined) incoming.add(parent);
    }
    emit(lamp.cell,lamp.dir,0);
    for (let i=0; i<queue.length; i++) {
      const {key,depth} = queue[i];
      const cell = Math.floor((key%jumpBase)/4), dir = key%4;
      const gate = key >= jumpBase ? gates.get(cell)! : undefined;
      const next = gate ? gate.exit : neighbor(cell,dir,level.size);
      let edge = edges.get(key);
      if (!edge) {
        edge = {from:cell,to:next,dir,color:0,components:Array(level.sources.length).fill(0),sourceDepth:depth};
        if (gate) {
          edge.kind = 'portal';
          edge.portalIndex = gate.pair;
          litPairs.add(gate.pair);
        }
        edges.set(key,edge);
      }
      edge.components[lampIndex] |= primary;
      edge.color |= primary;
      edge.sourceDepth = Math.min(edge.sourceDepth,depth);
      if (gate) {
        // Emission starts at the exit, so only its next neighbor can accept light.
        emit(next,dir,depth+1,key);
        continue;
      }
      if (next < 0 || barriers.has(next)) continue;
      if (gates.has(next)) {
        emit(next,dir,depth+1,key,true);
        continue;
      }

      const receiver = inputByLamp.get(next);
      if (receiver) {
        received[next] |= primary;
        receiver[lampIndex] |= primary;
        terminals.push(key);
        continue;
      }
      const allowed = filters.get(next);
      if (allowed !== undefined) {
        filterInput[next] |= primary;
        if (allowed & primary) {
          filterOutput[next] |= primary;
          emit(next,dir,depth+1,key);
        }
        continue;
      }
      const optic = optics.get(next);
      if (!optic || optic.kind === 'prism') emit(next,dir,depth+1,key);
      if (optic) {
        emit(next,dir ^ (optic.slash ? 1 : 3),depth+1,key);
        if (optic.kind === 'prism') forkCells.add(next);
      }
    }
    deliveries.push({parents,terminals,color:primary,lamp:lampIndex});
  }
  level.sources.forEach((lamp,lampIndex) => {
    for (const primary of [1,2,4]) if (lamp.color & primary) shine(lamp,lampIndex,primary);
  });

  const lit = level.targets.filter(target => received[target.cell] === target.color).map(target => target.cell);
  const mixedCells = lit.filter(cell => inputByLamp.get(cell)!.every(input => input !== received[cell]));
  const won = level.targets.length > 0 && lit.length === level.targets.length;
  if (won) scheduleReturn(edges,deliveries);
  const segments = [...edges.values()];
  const winningSegments = segments.filter(edge => edge.returnDepth !== undefined)
    .sort((a,b) => a.returnDepth! - b.returnDepth!);
  return {segments,winningSegments,received,lit,won,forkCells:[...forkCells],mixedCells,
    activeForks:forkCells.size,mixedReceivers:mixedCells.length,filterInput,filterOutput,
    filteredSpectrum:Object.values(filterOutput).reduce((all,color)=>all|color,0),
    activePortalPairs:[...litPairs].sort((a,b)=>a-b),litPortalPairs:litPairs.size};
}

export function legalActions(level: Level, board: Board): Action[] {
  const actions: Action[] = [];
  board.forEach((mirror, piece) => {
    if (mirror.fixed) return;
    if (mirror.kind === 'stone') {
      for (const to of stoneDestinations(level,board,piece)) actions.push({kind:'push',piece,to});
      return;
    }
    if (mirror.cell >= 0) actions.push({kind:'rotate', piece});
    if (!mirror.portable) return;
    if (mirror.cell >= 0) actions.push({kind:'move', piece, to:-1});
    for (const to of socketsFor(level,mirror)) {
      if (vacant(level,board,to)) actions.push({kind:'move', piece, to});
    }
  });
  return actions;
}

function socketsFor(level: Level, piece: Mirror): number[] {
  return piece.kind === 'prism' ? (level.prismSockets ?? []) : level.sockets;
}

export function boardKey(board: Board): string {
  // The level fixes each array slot's identity. A stone contributes its cell just like a mirror.
  return board.map(mirror => (mirror.cell + 1) * 2 + Number(mirror.slash)).join(',');
}

/** Every edge costs exactly one action. The first goal dequeued is minimal. */
export function solve(level: Level, start: Board): Action[] | null {
  const queue: {board: Board; parent: number; action?: Action}[] = [{board:start,parent:-1}];
  const seen = new Set([boardKey(start)]);
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    if (trace(level,node.board).won) {
      const path: Action[] = [];
      for (let p = i; queue[p].parent !== -1; p = queue[p].parent) path.push(queue[p].action!);
      return path.reverse();
    }
    for (const action of legalActions(level,node.board)) {
      const board = applyAction(level,node.board,action)!;
      const key = boardKey(board);
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > searchLimit) throw new Error('Puzzle search exceeds '+searchLimit+' states: ' + level.id);
      queue.push({board, parent:i, action});
    }
  }
  return null;
}

export function starsFor(moves: number, par: number): number {
  return moves <= par ? 3 : moves <= par + twoStarSlack ? 2 : 1;
}
