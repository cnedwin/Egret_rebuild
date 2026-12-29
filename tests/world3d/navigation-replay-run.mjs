// SPDX-License-Identifier: Apache-2.0
// A game's rules played over a tiled navigation mesh in fixed steps, written down number by number. The same script
// runs in Node, in a worker and on a page; only how fast the mesh gets on, given by `pace`, differs between runs.
export function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * Close to a sine, from sums and products alone. `Math.sin` and its kin are not the same to the last bit in every
 * JavaScript engine, not even in Node and a browser of its family, and what the rules put in must be.
 */
const wave = t => {
  const u = t / Math.PI - 2 * Math.floor((t / Math.PI + 1) / 2);
  return 4 * u * (1 - Math.abs(u));
};
const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Everything at once, as on a fast machine. */
export const AT_ONCE = { frames: () => 1, budget: () => Infinity, wait: () => 0 };
/** Frames of every length, some steps with none between them, and now and then a pause. */
export function uneven(seed, budget = random => random() ** 4 * 4) {
  const random = seeded(seed);
  return {
    frames: () => Math.floor(random() * 4),
    budget: () => budget(random),
    wait: () => (random() < 0.2 ? random() * 3 : 0)
  };
}
/** Lets the mesh get on until `done`, as a game does that waits before its next step. */
async function hold(mesh, pace, done) {
  for (let turn = 0; !done(); turn++) {
    if (turn > 60000) throw new Error('the navigation mesh took too long');
    mesh.update(undefined, pace.budget());
    if (turn % 8 === 7 || mesh.stats.mode === 'worker') await nap(pace.wait());
    else await null;
  }
}
async function between(mesh, pace) {
  for (let n = pace.frames(); n > 0; n--) {
    mesh.update(undefined, pace.budget());
    const ms = pace.wait();
    if (ms > 0) await nap(ms);
  }
}

/** Hills with a level middle, a street of houses set out evenly, and jumps of one price side by side. */
function world(W, mesh) {
  const height = (x, z) => 2.5 * Math.min(Math.max((Math.hypot(x, z) - 30) / 30, 0), 1) * wave(x / 11) * wave(z / 9 + 1.5);
  const chunks = [];
  for (let cz = 0; cz < 4; cz++)
    for (let cx = 0; cx < 4; cx++) {
      const position = [cx * 48 - 72, 0, cz * 48 - 72],
        field = W.createHeightField3D({
          columns: 25,
          rows: 25,
          width: 48,
          depth: 48,
          sample: (x, z) => height(x + position[0], z + position[2])
        });
      chunks.push({ field, position, handle: mesh.addHeightField(field, { position }) });
    }
  for (let i = -5; i <= 5; i++)
    for (const z of [-20, 0, 20])
      mesh.addObstacle({ shape: 'box', position: [i * 12, 2, z], size: [7, 5, 5], yaw: i % 2 ? 0 : Math.PI / 4 });
  // A wall across the whole street, passed only by its jumps.
  mesh.addObstacle({ shape: 'box', position: [0, 2, 8], size: [150, 6, 1] });
  const links = [];
  const jump = x => mesh.addLink({ from: [x, 0, 5.5], to: [x, 0, 10.5], type: 'jump', bidirectional: true, cost: 5 });
  for (let i = -7; i <= 7; i++) links.push(jump(i * 8));
  return { height, chunks, links, jump };
}
const numbers = path => (path ? [path.complete, path.beyond, path.cost, path.length, path.points] : 'none');

/**
 * Asks for paths at fixed steps while carts drive, jumps open and close, ground is taken away and put back and the
 * player walks out and back; each answer is read four steps later, waiting where it is not there yet.
 */
export async function playPaths(W, mesh, pace, { steps = 60, seed = 1, quiet = false } = {}) {
  const random = seeded(seed),
    place = world(W, mesh),
    carts = Array.from({ length: 4 }, (_, i) =>
      mesh.addObstacle({ shape: 'box', position: [i * 9 - 14, 1, 14], size: [2, 2, 4] })
    ),
    asked = [],
    log = [];
  const read = async step => {
    while (asked.length > 0 && asked[0].step <= step - 4) {
      const { slot } = asked.shift();
      await hold(mesh, pace, () => slot.done);
      log.push(slot.text);
    }
  };
  for (let step = 0; step < steps; step++) {
    const way = wave((step / 30) * Math.PI) * 60,
      player = [way, 0, 3 * wave(step / 5)];
    mesh.update(player, 0);
    if (quiet) await hold(mesh, pace, () => mesh.settled);
    for (let i = 0; i < 3; i++) {
      const goal = [way + random() * 110 - 55, 0, random() * 60 - 30],
        slot = { done: false, text: '' };
      goal[1] = place.height(goal[0], goal[2]);
      const start = [way + random() * 20 - 10, 0, random() * 20 - 10];
      start[1] = place.height(start[0], start[2]);
      const ways = [...place.links];
      const promise = mesh.requestPath(start, goal, { followSurface: i === 2 });
      void promise.then(path => {
        const used = path?.links.map(({ at, link, reversed }) => [at, link ? ways.indexOf(link) : 'lost', reversed]);
        slot.text = JSON.stringify([step, i, numbers(path), used]);
        slot.done = true;
      });
      asked.push({ step, slot });
    }
    if (quiet) {
      await hold(mesh, pace, () => asked.every(({ slot }) => slot.done));
      await read(Infinity);
    }
    // What the rules change after they asked.
    const cart = carts[step % 4];
    cart.move(way + random() * 30 - 15, 1, 12 + random() * 8, random() * 3);
    const link = place.links[Math.floor(random() * place.links.length)];
    if (step % 3 === 0) link.enabled = !link.enabled;
    if (step % 5 === 0) link.cost = 4 + Math.floor(random() * 3);
    if (step % 7 === 3) {
      const at = place.links.indexOf(link);
      link.remove();
      place.links[at] = place.jump(at * 8 - 56);
    }
    if (step % 9 === 4) {
      const chunk = place.chunks[Math.floor(random() * 16)];
      chunk.handle.remove();
      chunk.handle = mesh.addHeightField(chunk.field, { position: chunk.position });
    }
    await between(mesh, pace);
    await read(step);
  }
  await read(Infinity);
  return log;
}

/** A crowd in fixed steps. The game takes a step only once the mesh has taken in all it was told, answers included. */
export async function playCrowd(W, mesh, pace, { steps = 240, seed = 2, people = 24 } = {}) {
  const random = seeded(seed),
    place = world(W, mesh),
    crowd = W.createTiledNavCrowd3D(mesh),
    cart = mesh.addObstacle({ shape: 'box', position: [0, 1, 14], size: [2, 2, 5] }),
    log = [];
  const ready = () => hold(mesh, pace, () => mesh.settled && mesh.pendingPaths === 0);
  mesh.update([0, 0, 0], 0);
  await ready();
  const spot = () => {
    const x = random() * 50 - 25,
      z = random() * 50 - 25;
    return [x, place.height(x, z), z];
  };
  for (let i = 0; i < people; i++) crowd.addAgent({ position: spot(), speed: 3 + random() * 2, turnSpeed: 8 });
  for (let step = 0; step < steps; step++) {
    await ready();
    if (step % 10 === 0) {
      mesh.update([wave(step / 90) * 40, 0, 0], 0);
      cart.move(wave(step / 40) * 20, 1, 14, step / 50);
    }
    // Some goals lie over ground that is not loaded.
    for (const agent of crowd.agents)
      if (agent.arrived && random() < 0.3) {
        const goal = spot();
        if (random() < 0.3) goal[0] *= 3;
        agent.setTarget(goal);
      }
    if (step % 40 === 20) place.links[7].enabled = !place.links[7].enabled;
    crowd.update(1 / 30);
    if (step % 5 === 4) log.push(JSON.stringify([step, crowd.agents.map(a => [a.position, a.velocity, a.heading])]));
    await between(mesh, pace);
  }
  crowd.dispose();
  return log;
}
/** One number for a whole record, to compare runs that cannot see each other. */
export function digest(log) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (const line of log)
    for (let i = 0; i < line.length; i++) {
      a = Math.imul(a ^ line.charCodeAt(i), 0x01000193);
      b = Math.imul(b ^ line.charCodeAt(i), 0x85ebca6b);
      b ^= b >>> 13;
    }
  return ((a >>> 0) * 0x200000 + ((b >>> 0) & 0x1fffff)).toString(16);
}
