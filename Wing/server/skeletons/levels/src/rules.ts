// The rules: what a pickup is worth, what a hit costs, what reaching the goal does, and how a level goes on from moment
// to moment: the walk, the walls, the patrols and what the player touches. They measure in tiles and ask nothing of
// the engine, so a rule test plays whole levels with `startLevel` and `step`, once as a fair player (`steer` in
// autoplay.ts) and once as a lazy one, who holds one direction and does not get through the first level.
import { currentLevel, type Spot, state, type Thing } from './state.ts';

/** What came of a step, for the scene to show and sound. */
export interface Happened {
  picked: Thing[];
  hurt: boolean;
  goal: boolean;
}

export function pickUp(worth = 10): void {
  state.picked += 1;
  state.score += worth;
}

/** A hit costs a life; the last one ends the game. */
export function hurt(): void {
  state.lives = Math.max(0, state.lives - 1);
  if (state.lives === 0) state.outcome = 'lost';
}

/** Reaching the goal opens the next level, or wins the game after the last. */
export function reachGoal(): void {
  state.score += 50;
  if (state.level + 1 >= state.levels.length) state.outcome = 'won';
  else state.level += 1;
}

/** Sets the current level out as its map draws it: everything in its place, and the player safe for a second. */
export function startLevel(): void {
  const map = currentLevel()?.map ?? [];
  const placed = (character: string, half: number): Thing[] =>
    map.flatMap((row, r) =>
      [...row].flatMap((cell, c) => (cell === character ? [{ x: c + 0.5, y: r + 0.5, half }] : []))
    );
  const player = placed('P', 0.3)[0] ?? { x: 0.5, y: 0.5, half: 0.3 };
  state.board = {
    map,
    player,
    start: { x: player.x, y: player.y },
    pickups: placed('o', 0.2),
    hazards: placed('x', 0.35),
    enemies: placed('e', 0.3).map(enemy => ({ ...enemy, way: 1 })),
    goal: placed('G', 0.4)[0] ?? null,
    safeFor: 1
  };
}

/**
 * The level goes on for `seconds`, the player heading `move`, a direction of length 1 at most. A long frame is taken in
 * short steps, none longer than a quarter of a tile, so that nothing passes through a wall or past a hazard in one.
 */
export function step(seconds: number, move: Spot): Happened {
  const happened: Happened = { picked: [], hurt: false, goal: false };
  const steps = Math.max(1, Math.ceil((state.speed * seconds) / 0.25));
  for (let i = 0; i < steps && state.outcome === 'playing' && !happened.goal; i++) {
    advance(seconds / steps, move, happened);
  }
  return happened;
}

function advance(seconds: number, move: Spot, happened: Happened): void {
  const { board, speed } = state;
  const { player } = board;
  // Across, then down, each by itself: a wall ahead leaves the way along it open.
  player.x += move.x * speed * seconds;
  pushOut(player);
  player.y += move.y * speed * seconds;
  pushOut(player);

  // An enemy goes at half the player's speed and turns at a wall.
  for (const enemy of board.enemies) {
    enemy.x += enemy.way * speed * 0.5 * seconds;
    if (pushOut(enemy).x) enemy.way = -enemy.way;
  }

  board.pickups = board.pickups.filter(pickup => {
    if (!touch(player, pickup)) return true;
    pickUp();
    happened.picked.push(pickup);
    return false;
  });

  board.safeFor -= seconds;
  if (board.safeFor <= 0 && [...board.hazards, ...board.enemies].some(thing => touch(player, thing))) {
    // Back to the start, and safe there for a second.
    Object.assign(player, board.start);
    board.safeFor = 1;
    hurt();
    happened.hurt = true;
  } else if (board.goal && touch(player, board.goal)) {
    board.goal = null;
    reachGoal();
    happened.goal = true;
  }
}

/** How far two things reach into each other, across and down: they touch where both are above 0. */
function depth(a: Thing, b: Thing): Spot {
  const reach = a.half + b.half;
  return { x: reach - Math.abs(a.x - b.x), y: reach - Math.abs(a.y - b.y) };
}

function touch(a: Thing, b: Thing): boolean {
  const { x, y } = depth(a, b);
  return x > 0 && y > 0;
}

/** The tiles of wall that a thing has moved into. */
function wallsIn(thing: Thing): Thing[] {
  const walls: Thing[] = [];
  for (let r = Math.floor(thing.y - thing.half); r < thing.y + thing.half; r++) {
    for (let c = Math.floor(thing.x - thing.half); c < thing.x + thing.half; c++) {
      if (state.board.map[r]?.[c] === '#') walls.push({ x: c + 0.5, y: r + 0.5, half: 0.5 });
    }
  }
  return walls;
}

/**
 * Pushes a thing out of the walls, as the engine's `tiles.pushOut` does: out of the tile it is deepest in first, and by
 * the shorter way, so that it slips past a corner it only brushes. Returns how far; a `y` below 0 is a thing that has
 * come down on a wall, which a game with a jump and gravity asks for.
 */
function pushOut(thing: Thing): Spot {
  const pushed = { x: 0, y: 0 };
  const covered = (wall: Thing) => depth(thing, wall).x * depth(thing, wall).y;
  // A thing smaller than a tile is in four at most.
  for (let tries = 0; tries < 4; tries++) {
    const wall = wallsIn(thing).sort((a, b) => covered(b) - covered(a))[0];
    if (!wall) break;
    const into = depth(thing, wall);
    const axis = into.x < into.y ? 'x' : 'y';
    const out = thing[axis] < wall[axis] ? -into[axis] : into[axis];
    thing[axis] += out;
    pushed[axis] += out;
  }
  return pushed;
}
