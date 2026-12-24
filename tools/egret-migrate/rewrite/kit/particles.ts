// The particle systems of Egret 5, from the files of its editor: what `particle.GravityParticleSystem` shows, with the
// same numbers for each particle after every frame.
import { Mesh2D, Sprite, createTexturedGeometry2D, type PlayGame, type Rectangle2D } from '@egret/2d';
import { repeat } from './motion.ts';
import { look, type Art, type Look } from './picture.ts';

type Varied =
  | 'lifespan'
  | 'speed'
  | 'emitAngle'
  | `${'start' | 'end'}${'Size' | 'Rotation' | 'Alpha'}`
  | `${'radial' | 'tangential'}Acceleration`;
type Numbers = { [Name in Varied | `${Varied}Variance`]: number };
interface Spot {
  readonly x?: number;
  readonly y?: number;
}
/** A file of the particle editor. What it does not say is 0. */
export interface ParticleFile extends Readonly<Partial<Numbers>> {
  readonly maxParticles?: number;
  readonly emitter?: Spot;
  readonly emitterVariance?: Spot;
  readonly gravity?: Spot;
  /** Nothing is seen outside of `emitterRect`, which lies around the emitter and moves with it. */
  readonly useEmitterRect?: boolean | number;
  readonly emitterRect?: Partial<Rectangle2D>;
  /** 1 adds the particles to what is under them, and 2 cuts them out of it. Words did nothing in Egret 5. */
  readonly blendMode?: number | string;
  /**
   * Which pixel of the picture stands where a particle is, unless its middle does. `egret-migrate rewrite` gives it for
   * a picture that a sheet had cut off its empty borders: Egret 5 took the middle of what was left.
   */
  readonly middle?: Spot;
}
/** Which system, with which picture, and where. */
export interface ParticleOptions extends Look {
  readonly file: ParticleFile;
  readonly art: Art;
  readonly x?: number;
  readonly y?: number;
  /** `game.ui` unless given. */
  readonly layer?: Sprite;
  /** Hears that the time of `start` is over and the last particle is gone. */
  readonly onEnd?: () => void;
  /** Instead of `Math.random`, for what must come out the same each time. */
  readonly random?: () => number;
}
/**
 * A system on the stage. Its numbers go by the names of Egret 5, and what is written to them holds for the particles
 * that are still to come. Times are milliseconds, sizes the width of a particle, and angles degrees.
 */
export interface Particles extends Numbers {
  /** Move, scale and remove this. */
  readonly view: Sprite;
  /** Where the particles come out, inside `view`. Those that are out go on from where they are. */
  emitterX: number;
  emitterY: number;
  emitterXVariance: number;
  emitterYVariance: number;
  /** Pulls at those that are out as well. */
  gravityX: number;
  gravityY: number;
  /** So many at a time. */
  maxParticles: number;
  /** The time from one particle to the next: at first `lifespan / maxParticles`. */
  emissionRate: number;
  art: Art;
  /** How many are out. */
  readonly count: number;
  /** Lets particles out for so many seconds, or until `stop`. */
  start(seconds?: number): void;
  /** Lets no more out. Those that are out live on, unless they are to be cleared. */
  stop(clear?: boolean): void;
}

interface Particle {
  x: number;
  y: number;
  /** Where the emitter was, for what draws a particle to it or around it. */
  readonly home: { readonly x: number; readonly y: number };
  speedX: number;
  speedY: number;
  readonly radial: number;
  readonly tangential: number;
  scale: number;
  rotation: number;
  alpha: number;
  /** How much the scale, the rotation and the opacity change in a second. */
  readonly change: { readonly scale: number; readonly rotation: number; readonly alpha: number };
  age: number;
  readonly life: number;
}
const VARIED: readonly Varied[] = [
    ...(['lifespan', 'speed', 'emitAngle', 'radialAcceleration', 'tangentialAcceleration'] as const),
    ...(['startSize', 'endSize', 'startRotation', 'endRotation', 'startAlpha', 'endAlpha'] as const)
  ],
  BLENDS = ['normal', 'add', 'erase'] as const,
  CORNERS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
  ] as const,
  /** What one mesh takes. */
  MOST = 16384;

/** Puts a particle system on the stage. It lets nothing out before `start`. */
export function particles(game: PlayGame, options: ParticleOptions): Particles {
  const { file, x = 0, y = 0, layer = game.ui, onEnd, random = Math.random, ...looks } = options,
    { emitter = {}, emitterVariance = {}, gravity = {}, emitterRect, maxParticles = 0 } = file,
    view = layer.addChild(new Sprite()),
    numbers = Object.fromEntries(
      VARIED.flatMap(name => [name, `${name}Variance` as const]).map(name => [name, file[name] ?? 0])
    ) as Numbers;
  numbers.lifespan = Math.max(0.01, numbers.lifespan);
  let { art } = options,
    out: Particle[] = [],
    mesh: Mesh2D | undefined,
    // Undefined while nothing moves. `left` is how long more are let out, and `owed` the time that none stands for yet.
    halt: (() => void) | undefined,
    left = 0,
    owed = 0,
    at = 0;
  const now = (): number => Math.floor(game.engine.clock.elapsedSeconds * 1000 + 0.001),
    swing = (): number => random() * 2 - 1,
    vary = (name: Varied): number => all[name] + all[`${name}Variance`] * swing();

  /** The order in which the numbers are drawn is that of Egret 5. */
  function letOut(): void {
    const life = vary('lifespan');
    if (life <= 0) return;
    const home = { x: all.emitterX, y: all.emitterY },
      x = home.x + all.emitterXVariance * swing(),
      y = home.y + all.emitterYVariance * swing(),
      angle = (vary('emitAngle') * Math.PI) / 180,
      speed = vary('speed'),
      radial = vary('radialAcceleration'),
      tangential = vary('tangentialAcceleration'),
      size = Math.max(0.1, vary('startSize')),
      lastSize = Math.max(0.1, vary('endSize')),
      rotation = vary('startRotation'),
      lastRotation = vary('endRotation'),
      alpha = vary('startAlpha'),
      lastAlpha = vary('endAlpha'),
      { width } = art.value;
    out.push({
      ...{ x, y, home, radial, tangential, rotation, alpha, life },
      age: 0,
      speedX: speed * Math.cos(angle),
      speedY: speed * Math.sin(angle),
      scale: size / width,
      change: {
        scale: ((lastSize - size) / width / life) * 1000,
        rotation: ((lastRotation - rotation) / life) * 1000,
        alpha: ((lastAlpha - alpha) / life) * 1000
      }
    });
  }
  function move(one: Particle, passed: number): void {
    const { home, radial, tangential, change } = one,
      // Egret 5 moves a particle on by no more seconds than it has milliseconds left, and counts these seconds to its
      // age as well: one with next to nothing left is held back, and all live a thousandth less than they should.
      seconds = Math.min(passed / 1000, one.life - one.age),
      [dx, dy] = [one.x - home.x, one.y - home.y],
      away = Math.max(0.01, Math.hypot(dx, dy));
    one.speedX += seconds * (all.gravityX + (dx * radial - dy * tangential) / away);
    one.speedY += seconds * (all.gravityY + (dy * radial + dx * tangential) / away);
    one.x += one.speedX * seconds;
    one.y += one.speedY * seconds;
    one.scale = Math.max(0, one.scale + change.scale * seconds);
    one.rotation += change.rotation * seconds;
    one.alpha += change.alpha * seconds;
    one.age += passed + seconds;
  }
  function draw(): void {
    if (view.isDisposed) return;
    if (Number(file.useEmitterRect) === 1) {
      const { x = 0, y = 0, width = 0, height = 0 } = emitterRect ?? {};
      view.clipRect = { x: all.emitterX + x, y: all.emitterY + y, width, height };
    }
    const count = Math.min(MOST, out.length),
      { width, height } = art.value,
      { x: middleX = width / 2, y: middleY = height / 2 } = (art === options.art && file.middle) || {},
      positions = new Float64Array(count * 8),
      uvs = new Float64Array(count * 8),
      lightColors = new Float64Array(count * 16).fill(1),
      indices = new Uint32Array(count * 6);
    if (mesh !== undefined) mesh.visible = count > 0;
    if (count === 0) return;
    for (let i = 0; i < count; i++) {
      const { x, y, scale, rotation, alpha } = out[i]!,
        turn = (rotation * Math.PI) / 180,
        cos = Math.cos(turn) * scale,
        sin = Math.sin(turn) * scale;
      CORNERS.forEach(([across, down], corner) => {
        const at = i * 4 + corner,
          u = across * width - middleX,
          v = down * height - middleY;
        positions.set([x + u * cos - v * sin, y + u * sin + v * cos], at * 2);
        uvs.set([across, down], at * 2);
        // In its last frame a particle may be past its end, with an opacity below 0. Then it is not seen.
        lightColors[at * 4 + 3] = Math.min(1, Math.max(0, alpha));
      });
      indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const geometry = createTexturedGeometry2D({ positions, uvs, lightColors, indices });
    if (mesh === undefined) mesh = view.addChild(new Mesh2D(art, geometry));
    else mesh.setContent(art, geometry);
  }
  function step(): void {
    const time = now(),
      passed = time - at;
    at = time;
    if (left > 0) {
      for (owed += passed; owed > 0; owed -= all.emissionRate) if (out.length < all.maxParticles) letOut();
      left = Math.max(0, left - passed);
    }
    // One whose time is over was seen past its end once, and goes in the next frame.
    out = out.filter(one => one.age < one.life);
    for (const one of out) move(one, passed);
    draw();
    if (out.length > 0 || left > 0) return;
    halt?.();
    halt = undefined;
    onEnd?.();
  }

  const all: Particles = {
    ...numbers,
    view,
    maxParticles,
    emissionRate: numbers.lifespan / maxParticles,
    emitterX: emitter.x ?? 0,
    emitterY: emitter.y ?? 0,
    emitterXVariance: emitterVariance.x ?? 0,
    emitterYVariance: emitterVariance.y ?? 0,
    gravityX: gravity.x ?? 0,
    gravityY: gravity.y ?? 0,
    get art() {
      return art;
    },
    set art(value) {
      art = value;
      draw();
    },
    get count() {
      return out.length;
    },
    start(seconds = -1) {
      if (!(all.emissionRate > 0)) return;
      left = seconds < 0 ? Infinity : seconds * 1000;
      at = now();
      // Asked for anew each time: `game.restart` calls off what runs, also for a layer that outlives it.
      halt?.();
      halt = repeat(game, { seconds: 0, owner: view, call: step });
    },
    stop(clear = false) {
      left = 0;
      if (!clear) return;
      out = [];
      halt?.();
      halt = undefined;
      draw();
    }
  };
  view.x = x;
  view.y = y;
  view.touchEnabled = view.touchChildren = false;
  view.sharedMaterial = look({ blend: BLENDS[Number(file.blendMode)] ?? 'normal', ...looks });
  return all;
}
