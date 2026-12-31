// SPDX-License-Identifier: Apache-2.0
// Bodies walking on a tiled navigation mesh. Paths come from the mesh's worker and
// are asked for again when a tile they cross changes; at a jump, ladder or teleport
// the game may take a body over, play its action, and hand it back at the far end.
import { World3DError, requireFinite3D, requirePositive3D } from './core3D.js';
import { NAVIGATION3D_LIMITS, type NavAgentOptions3D, type NavPoint3D } from './Navigation3D.js';
import { TiledNavMesh3D, type NavLink3D, type NavTrackedPath3D } from './NavigationTiles3D.js';
import type { Object3D } from './Object3D.js';

/** An agent to add to a tiled crowd: as for `NavCrowd3D`, and the connections it can use. */
export interface NavTileAgentOptions3D extends NavAgentOptions3D {
  /** Abilities it has, matched with each connection's. Every connection when left out; none for an empty list. */
  readonly abilities?: readonly string[];
}
/** A connection an agent is on: which one, from where to where. */
export interface NavLinkUse3D {
  readonly link: NavLink3D;
  readonly from: Readonly<NavPoint3D>;
  readonly to: Readonly<NavPoint3D>;
  /** True when it is taken from its `to` end to its `from` end. */
  readonly reversed: boolean;
}

/** Paths asked for in one update; the rest wait their turn, so a change under a large crowd is not one long frame. */
const ASKS = 16;

/** A body of a tiled crowd: give it a target, or stop it. */
export class NavTileAgent3D {
  readonly position: NavPoint3D = [0, 0, 0];
  readonly velocity: NavPoint3D = [0, 0, 0];
  radius: number;
  speed: number;
  acceleration: number;
  node: Object3D | undefined;
  /** Radians per second the node turns to face the way it walks; undefined leaves its turning to the game. */
  turnSpeed: number | undefined;
  /** The angle about the vertical axis the node faces, in radians, 0 facing -Z; kept while `turnSpeed` is set. */
  heading = 0;
  userData: unknown;
  /** Abilities it has; a change is used from the next path on. */
  abilities: readonly string[] | undefined;
  /** True once it has reached its target, or has none. */
  arrived = true;
  /** False when the last path could not reach the target. */
  reachable = true;
  /** False while there is no loaded ground under it; it stands still until there is. */
  grounded = true;
  /** @internal */ target: NavPoint3D | undefined;
  /** @internal */ path: NavTrackedPath3D | undefined;
  /** @internal The next point of the path, and the next connection. */ next = 0;
  /** @internal */ nextLink = 0;
  /** @internal */ stale = false;
  /** @internal The target changed since the path under way was asked for. */ moved = false;
  /** @internal */ request = 0;
  /** @internal */ revision = -1;
  /** @internal */ use: NavLinkUse3D | undefined;
  /** @internal */ taken = false;
  /** @internal */ along = 0;
  /** @internal */ stalled = 0;
  /** @internal Seconds it has been held back by an edge. */ stuck = 0;
  /** @internal Seconds since it last came nearer to the next point of its path, */ held = 0;
  /** @internal and how near that was. */ near = Infinity;
  /** @internal Seconds left in which it walks through others. */ ghost = 0;
  /** @internal */ closest = Infinity;
  /** @internal Where, and at which state of the mesh, no ground was found for it. */ lostX = NaN;
  /** @internal */ lostZ = NaN;
  /** @internal */ lostAt = -1;
  /** @internal */ cellX = 0;
  /** @internal */ cellZ = 0;
  /** @internal */ readonly answer: (path: NavTrackedPath3D | undefined) => void;

  /** @internal */
  constructor(options: NavTileAgentOptions3D) {
    this.radius = requirePositive3D(options.radius ?? 0.35, 'agent radius');
    this.speed = requirePositive3D(options.speed ?? 3.5, 'agent speed');
    this.acceleration = requirePositive3D(options.acceleration ?? 20, 'agent acceleration');
    this.node = options.node;
    if (options.turnSpeed !== undefined)
      this.turnSpeed =
        options.turnSpeed === Infinity ? Infinity : requirePositive3D(options.turnSpeed, 'agent turn speed');
    if (options.abilities !== undefined) this.abilities = [...options.abilities];
    this.userData = options.userData;
    for (let i = 0; i < 3; i++) this.position[i] = requireFinite3D(options.position?.[i], 'agent position');
    this.answer = path => {
      this.request = 0;
      if (!this.target) return;
      // It left the ground meanwhile: a path from where it was then would lead back. It asks again where it lands.
      if (this.use) {
        this.stale = true;
        return;
      }
      this.reachable = path?.complete === true || path?.beyond === true;
      this.path = path;
      this.next = 1;
      this.nextLink = 0;
      this.stalled = 0;
      this.closest = this.near = Infinity;
      if (!path) this.end();
    };
  }
  /** Walk to a place. The path is asked for in the next update and followed as soon as it arrives. */
  setTarget(point: ArrayLike<number>): void {
    const target: NavPoint3D = [
      requireFinite3D(point[0], 'target'),
      requireFinite3D(point[1], 'target'),
      requireFinite3D(point[2], 'target')
    ];
    this.target = target;
    this.stale = this.moved = true;
    this.arrived = false;
  }
  /** Stop where it stands; on a connection, once it has landed. */
  stop(): void {
    this.end();
  }
  /** @internal */ end(): void {
    this.target = undefined;
    this.path = undefined;
    this.stale = false;
    this.arrived = true;
  }
  /** The connection it is on, from its start until it lands. */
  get link(): NavLinkUse3D | undefined {
    return this.use;
  }
  /** Points still ahead of it, the next one first. */
  get remaining(): readonly NavPoint3D[] {
    return this.path ? this.path.points.slice(this.next) : [];
  }
  /** Hand an agent the game took over back to its crowd: it stands at the far end and walks on. */
  finishLink(): void {
    const use = this.use;
    if (!use) return;
    this.use = undefined;
    this.taken = false;
    for (let i = 0; i < 3; i++) {
      this.position[i] = use.to[i]!;
      this.velocity[i] = 0;
    }
  }
}

/** Bodies on a tiled navigation mesh that follow their paths and keep apart. */
export class TiledNavCrowd3D {
  readonly navMesh: TiledNavMesh3D;
  readonly agents: NavTileAgent3D[] = [];
  /** How strongly agents push apart when they come close; 0 lets them pass through each other. */
  separation = 1;
  /**
   * Called when an agent reaches a connection. Return true to take the agent over: move it and play its action, then
   * call `agent.finishLink()`. Otherwise the crowd moves it straight across at its own speed, and at once across a
   * 'teleport'.
   */
  onLinkStart: ((agent: NavTileAgent3D, use: NavLinkUse3D) => boolean | void) | undefined;
  /** Called when an agent has landed at the far end of a connection the crowd moved it across. */
  onLinkEnd: ((agent: NavTileAgent3D, use: NavLinkUse3D) => void) | undefined;
  #heads = new Int32Array(64);
  #chain = new Int32Array(64);
  #turn = 0;
  readonly #moved: NavPoint3D = [0, 0, 0];
  readonly #watch = (key: number): void => {
    for (const agent of this.agents) if (agent.path && agent.path.tiles.includes(key)) agent.stale = true;
  };

  constructor(navMesh: TiledNavMesh3D) {
    if (!(navMesh instanceof TiledNavMesh3D))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'a tiled crowd needs a TiledNavMesh3D');
    this.navMesh = navMesh;
    navMesh.watchers.add(this.#watch);
  }
  /** Add an agent. Where the ground is not loaded yet it waits. */
  addAgent(options: NavTileAgentOptions3D): NavTileAgent3D {
    if (this.agents.length >= NAVIGATION3D_LIMITS.maxAgents) throw new World3DError('WORLD3D_BUDGET', 'agents');
    const agent = new NavTileAgent3D(options),
      place = this.navMesh.findNearest(agent.position);
    if (place) for (let i = 0; i < 3; i++) agent.position[i] = place[i]!;
    agent.grounded = place !== undefined;
    this.agents.push(agent);
    this.#sync(agent, 0);
    return agent;
  }
  removeAgent(agent: NavTileAgent3D): void {
    const index = this.agents.indexOf(agent);
    if (index < 0) return;
    this.agents.splice(index, 1);
    // The spatial buckets keep their original indices until the next update.
    const slot = this.#sorted.indexOf(agent, index);
    if (slot >= 0) this.#sorted[slot] = undefined;
    if (agent.request) this.navMesh.cancel(agent.request);
    agent.request = 0;
  }
  /** Let go of the mesh. */
  dispose(): void {
    this.navMesh.watchers.delete(this.#watch);
    while (this.agents.length > 0) this.removeAgent(this.agents[this.agents.length - 1]!);
  }

  #sync(agent: NavTileAgent3D, dt: number): void {
    const node = agent.node;
    if (!node) return;
    node.position.set(agent.position);
    const turn = agent.turnSpeed,
      vx = agent.velocity[0],
      vz = agent.velocity[2];
    // Standing still, or nearly, keeps the way it faced.
    if (turn !== undefined && dt > 0 && vx * vx + vz * vz > 1e-4) {
      let delta = Math.atan2(-vx, -vz) - agent.heading;
      delta -= Math.round(delta / (2 * Math.PI)) * 2 * Math.PI;
      const most = turn * dt;
      agent.heading += Math.abs(delta) <= most ? delta : Math.sign(delta) * most;
      agent.heading -= Math.round(agent.heading / (2 * Math.PI)) * 2 * Math.PI;
      node.setQuaternion(0, Math.sin(agent.heading / 2), 0, Math.cos(agent.heading / 2));
    }
    node.markTransformDirty();
  }
  #ask(agent: NavTileAgent3D): void {
    const mesh = this.navMesh;
    if (agent.request) mesh.cancel(agent.request);
    agent.stale = agent.moved = false;
    agent.revision = mesh.era;
    agent.request = mesh.ask(
      agent.position,
      agent.target!,
      agent.abilities ? { abilities: agent.abilities } : {},
      agent.answer
    );
  }

  /**
   * Advance every agent by `deltaSeconds`. Call the mesh's own `update` as well.
   * Removal during a link callback takes effect at once. New agents first move on the next update.
   */
  update(deltaSeconds: number): void {
    const dt = requireFinite3D(deltaSeconds, 'deltaSeconds'),
      agents = this.agents,
      count = agents.length;
    if (!(dt > 0) || count === 0) return;
    // Start each round of requests where the last one stopped, so nobody waits for ever.
    for (let i = 0, asks = 0; i < count && asks < ASKS; i++) {
      const agent = agents[(this.#turn + i) % count]!;
      if (!agent.stale || !agent.target || agent.use || !agent.grounded) continue;
      // Ground that changes every frame must not keep calling back a path that is almost here.
      if (agent.request && !agent.moved) continue;
      this.#ask(agent);
      if (++asks === ASKS) this.#turn = (this.#turn + i + 1) % count;
    }
    this.#sort();
    // Use the same slots for walking and neighbour queries, even when a link callback changes membership.
    const step = this.#sorted;
    for (let i = 0; i < count; i++) {
      const agent = step[i];
      if (!agent) continue;
      if (agent.use) {
        if (!agent.taken) this.#cross(agent, dt);
        continue;
      }
      this.#walk(agent, i, dt);
    }
    if (this.separation > 0) {
      for (let i = 0; i < count; i++) {
        const agent = step[i];
        if (agent && !agent.use) this.#part(agent);
      }
    }
    // The game moves the nodes of the agents it took over.
    for (let i = 0; i < count; i++) {
      const agent = step[i];
      if (agent && !agent.taken) this.#sync(agent, dt);
    }
  }
  readonly #sorted: (NavTileAgent3D | undefined)[] = [];
  /** Sort agents into squares wide enough that neighbors lie in the nine around each. */
  #sort(): void {
    const agents = this.agents;
    this.#sorted.length = agents.length;
    let reach = 0;
    for (let i = 0; i < agents.length; i++) reach = Math.max(reach, agents[i]!.radius);
    const cell = Math.max(reach * 4, 0.5);
    if (this.#chain.length < agents.length) {
      const size = 1 << Math.ceil(Math.log2(agents.length));
      this.#chain = new Int32Array(size);
      this.#heads = new Int32Array(size * 2);
    }
    this.#heads.fill(-1);
    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i]!;
      this.#sorted[i] = agent;
      agent.cellX = Math.floor(agent.position[0] / cell);
      agent.cellZ = Math.floor(agent.position[2] / cell);
      const at = this.#bucket(agent.cellX, agent.cellZ);
      this.#chain[i] = this.#heads[at]!;
      this.#heads[at] = i;
    }
  }
  #bucket(x: number, z: number): number {
    return ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) >>> 0) & (this.#heads.length - 1);
  }
  /** Move an agent the game left to the crowd along its connection. */
  #cross(agent: NavTileAgent3D, dt: number): void {
    const use = agent.use!,
      { from, to } = use,
      length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    agent.along = use.link.type === 'teleport' || length < 1e-6 ? 1 : agent.along + (agent.speed * dt) / length;
    if (agent.along >= 1) {
      agent.finishLink();
      this.onLinkEnd?.(agent, use);
      return;
    }
    for (let i = 0; i < 3; i++) {
      agent.position[i] = from[i]! + (to[i]! - from[i]!) * agent.along;
      agent.velocity[i] = ((to[i]! - from[i]!) / length) * agent.speed;
    }
  }
  #startLink(agent: NavTileAgent3D): void {
    const path = agent.path!,
      { at, link, reversed } = path.links[agent.nextLink]!;
    agent.nextLink++;
    agent.next = at + 2;
    // Closed, or its ground changed, since the path was found: go another way.
    if (!link.enabled || !link.attached) {
      agent.path = undefined;
      agent.stale = true;
      return;
    }
    const from = path.points[at]!,
      to = path.points[at + 1]!,
      use: NavLinkUse3D = { link, from, to, reversed };
    agent.use = use;
    agent.along = 0;
    for (let i = 0; i < 3; i++) agent.velocity[i] = 0;
    // Taken over before the call, so the game may finish the connection inside it.
    agent.taken = true;
    let keep = false;
    try {
      keep = this.onLinkStart?.(agent, use) === true;
    } finally {
      if (!keep) agent.taken = false;
    }
  }
  #walk(agent: NavTileAgent3D, index: number, dt: number): void {
    const mesh = this.navMesh,
      p = agent.position,
      v = agent.velocity;
    let wx = 0,
      wz = 0,
      remaining = Infinity;
    const path = agent.path;
    if (path) {
      // A connection that leaves from where the agent already stands, at the start or right after another.
      if (path.links[agent.nextLink]?.at === agent.next - 1) {
        this.#startLink(agent);
        return;
      }
      while (agent.next < path.points.length) {
        const corner = path.points[agent.next]!,
          dx = corner[0] - p[0],
          dz = corner[2] - p[2],
          distance = Math.hypot(dx, dz),
          last = agent.next === path.points.length - 1,
          leaves = path.links[agent.nextLink]?.at === agent.next;
        // A corner may be cut only where the way on from here is open; otherwise it must be rounded. A connection is
        // walked up to, though the ground be open all the way to its far end.
        const near = last || leaves ? Math.max(agent.radius * 0.25, 0.05) : 2e-3,
          after = leaves ? undefined : path.points[agent.next + 1];
        if (distance < near || (distance < agent.radius * 4 && after && mesh.raycast(p, after[0], after[2]) >= 1)) {
          if (leaves) {
            this.#startLink(agent);
            return;
          }
          agent.next++;
          agent.near = Infinity;
          continue;
        }
        if (distance < agent.near - 0.05) {
          agent.near = distance;
          agent.held = 0;
        }
        const speed = Math.min(
          last || leaves ? Math.min(agent.speed, Math.sqrt(2 * agent.acceleration * distance)) : agent.speed,
          distance / dt
        );
        wx = (dx / distance) * speed;
        wz = (dz / distance) * speed;
        if (last) remaining = distance;
        break;
      }
      // The way leads on into ground that was not loaded; look again when more of it is.
      if (path.beyond && !agent.stale && !agent.request && agent.revision !== mesh.era) {
        const left = path.points.length - agent.next;
        agent.stalled += dt;
        if (left < 2 || agent.stalled > 1) {
          agent.stale = true;
          agent.stalled = 0;
        }
      } else if (!path.beyond) {
        // In a crowd the exact spot may be taken: standing still close to it counts as arriving.
        if (remaining < agent.closest - 0.05) {
          agent.closest = remaining;
          agent.stalled = 0;
        } else if (remaining < agent.radius * 20) {
          agent.stalled += dt;
          if (agent.stalled > (remaining < agent.radius * 6 ? 0.75 : 2)) {
            agent.next = path.points.length;
            wx = 0;
            wz = 0;
          }
        }
        if (agent.next >= path.points.length && !agent.stale && !agent.request) agent.end();
      }
    }
    if (this.separation > 0 && agent.ghost <= 0) {
      let ox = 0,
        oz = 0;
      for (let cx = -1; cx <= 1; cx++)
        for (let cz = -1; cz <= 1; cz++) {
          const x = agent.cellX + cx,
            z = agent.cellZ + cz;
          for (let i = this.#heads[this.#bucket(x, z)]!; i >= 0; i = this.#chain[i]!) {
            const other = this.#sorted[i];
            if (!other || other === agent || other.cellX !== x || other.cellZ !== z || other.use || other.ghost > 0)
              continue;
            const dx = p[0] - other.position[0],
              dz = p[2] - other.position[2],
              distance = Math.hypot(dx, dz),
              room = (agent.radius + other.radius) * 1.5;
            if (distance >= room || Math.abs(p[1] - other.position[1]) > 2) continue;
            // Agents on the same spot part along a direction of their own.
            const ax = distance > 1e-6 ? dx / distance : Math.cos(index),
              az = distance > 1e-6 ? dz / distance : Math.sin(index),
              push = ((room - distance) / room) * agent.speed * this.separation * 1.5;
            ox += ax * push;
            oz += az * push;
          }
        }
      // Neighbors may slow an agent that has somewhere to go but not hold it: pushed harder than it walks, a group in
      // a corner would keep itself there for ever.
      const force = Math.hypot(ox, oz),
        most = wx !== 0 || wz !== 0 ? Math.hypot(wx, wz) * 0.75 : agent.speed,
        share = force > most ? most / force : 1;
      wx += ox * share;
      wz += oz * share;
    }
    const ax = wx - v[0],
      az = wz - v[2],
      change = Math.hypot(ax, az),
      most = agent.acceleration * dt;
    if (change <= most) {
      v[0] = wx;
      v[2] = wz;
    } else {
      v[0] += (ax / change) * most;
      v[2] += (az / change) * most;
    }
    // Standing still still asks, so an agent notices when the ground under it goes, or an obstacle lands on it.
    const moved = mesh.moveAlong(p, p[0] + v[0] * dt, p[2] + v[2] * dt, this.#moved);
    if (!moved) {
      this.#recover(agent, dt);
      return;
    }
    agent.grounded = true;
    // Pushed off its path into a corner, the straight way to the next point may be closed: find a way from here.
    const made = Math.hypot(moved[0] - p[0], moved[2] - p[2]),
      busy =
        path !== undefined && agent.path === path && agent.next < path.points.length && remaining > agent.radius * 6;
    agent.stuck = busy && mesh.blocked && made < agent.speed * dt * 0.2 ? agent.stuck + dt : 0;
    agent.ghost -= dt;
    // Agents that want the same corner from opposite sides can push each other back and forth for ever; one that has
    // come no nearer for a while walks through the others for a moment.
    if (busy && (agent.held += dt) > 1.5) {
      agent.held = 0;
      agent.near = Infinity;
      agent.ghost = 1;
      agent.stale = true;
    }
    if (agent.stuck > 0.25 && !agent.request) {
      agent.stuck = 0;
      agent.stale = true;
    }
    // Report the speed really made, so an agent pressed against an edge reads as slow.
    for (let i = 0; i < 3; i++) {
      v[i] = (moved[i]! - p[i]!) / dt;
      p[i] = moved[i]!;
    }
  }
  /** Walk straight back to the nearest ground, as after an obstacle was put down on the agent; wait if there is none. */
  #recover(agent: NavTileAgent3D, dt: number): void {
    const p = agent.position,
      { revision } = this.navMesh;
    if (agent.lostAt === revision && agent.lostX === p[0] && agent.lostZ === p[2]) return;
    const place = this.navMesh.findNearest(p, Math.min(8, this.navMesh.tileSize));
    agent.grounded = place !== undefined;
    if (!place) {
      agent.lostAt = revision;
      agent.lostX = p[0];
      agent.lostZ = p[2];
      for (let i = 0; i < 3; i++) agent.velocity[i] = 0;
      return;
    }
    const distance = Math.hypot(place[0] - p[0], place[1] - p[1], place[2] - p[2]),
      share = Math.min((agent.speed * dt) / Math.max(distance, 1e-9), 1);
    for (let i = 0; i < 3; i++) {
      const step = (place[i]! - p[i]!) * share;
      p[i]! += step;
      agent.velocity[i] = step / dt;
    }
    if (share === 1 && agent.target) agent.stale = true;
  }
  /** Move an agent that still overlaps others half of each overlap away, staying on the mesh. */
  #part(agent: NavTileAgent3D): void {
    if (!agent.grounded || agent.ghost > 0) return;
    const p = agent.position;
    for (let cx = -1; cx <= 1; cx++)
      for (let cz = -1; cz <= 1; cz++) {
        const x = agent.cellX + cx,
          z = agent.cellZ + cz;
        for (let i = this.#heads[this.#bucket(x, z)]!; i >= 0; i = this.#chain[i]!) {
          const other = this.#sorted[i];
          if (!other || other === agent || other.cellX !== x || other.cellZ !== z || other.use || other.ghost > 0)
            continue;
          if (Math.abs(p[1] - other.position[1]) > 2) continue;
          const dx = p[0] - other.position[0],
            dz = p[2] - other.position[2],
            distance = Math.hypot(dx, dz),
            overlap = agent.radius + other.radius - distance;
          if (overlap <= 0 || distance < 1e-6) continue;
          const share = (overlap * 0.5) / distance,
            moved = this.navMesh.moveAlong(p, p[0] + dx * share, p[2] + dz * share, this.#moved);
          if (moved) for (let k = 0; k < 3; k++) p[k] = moved[k]!;
        }
      }
  }
}
/** Makes a crowd on a tiled navigation mesh. */
export function createTiledNavCrowd3D(navMesh: TiledNavMesh3D): TiledNavCrowd3D {
  return new TiledNavCrowd3D(navMesh);
}
