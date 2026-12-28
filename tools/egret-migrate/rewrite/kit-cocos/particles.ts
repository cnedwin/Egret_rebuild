// Particles as the `ParticleSystem2D` of Cocos Creator 3.8 has them. Of the same chance numbers, each of them stands in every
// frame where it stood there, as large, in the same colour and turned as far:
//
//   const smoke = particles(ui, frame, { in: roof, centerX: 0, top: 0, picture: 'puff', blend: 'add', life: 0.8, speed: 60 });
//   smoke.emissionRate = 30;
//   smoke.resetSystem();
//
// What is filled in has the names of the editor, and means what it means there: `y` is upwards, angles are degrees against
// the clock, times are seconds, and colours have their opacity, as in `'#ff880080'`. All of it can be written at any time.
//
// One thing is not as there: a system fades with what holds it. In Cocos it is as strong as ever until that is gone.
import {
  Mesh2D,
  createTexturedGeometry2D,
  type DisplayObject,
  type SkinBox,
  type SkinPartOptions,
  type SkinUi
} from '@egret/2d';
import type { Frame } from './frame.ts';
import { filterOf, look, type Art, type Look } from './picture.ts';

type Pair = readonly [x: number, y: number];
/** A new system. What an option does not say is as here. */
const NEW = {
  /** The name of its picture, or a loaded one. Without one there is nothing to see. */
  picture: undefined as string | Art | undefined,
  blend: 'normal' as NonNullable<Look['blend']>,
  /** Whether it begins by itself. */
  playOnLoad: true,
  /** Whether it goes away for good when it has let out its last particle, and that is gone. */
  autoRemoveOnFinish: false,
  /** For how long it lets particles out, or -1 without an end. */
  duration: -1,
  /** How many it lets out in a second, while there are fewer than `totalParticles`. */
  emissionRate: 10,
  totalParticles: 150,
  /** How long one lives. What `lifeVar` says is the most that it may be more or less, and so with every other `Var`. */
  life: 1,
  lifeVar: 0,
  /** Where one comes out, counted from the point of its box. */
  sourcePos: [0, 0] as Pair,
  posVar: [0, 0] as Pair,
  /**
   * What one that is out goes along with: 0 nothing, so that it stays behind where the box moves on; 1 what holds the box;
   * and 2 the box itself.
   */
  positionType: 0,
  /** What stands for the world, where those of `positionType` 0 stay: the stage unless given. A map that moves for a camera is one. */
  world: undefined as DisplayObject | undefined,
  angle: 90,
  angleVar: 20,
  startSize: 50,
  startSizeVar: 0,
  /** -1 keeps the size that it has. */
  endSize: 0,
  endSizeVar: 0,
  /** With the clock, unlike the other angles. */
  startSpin: 0,
  startSpinVar: 0,
  endSpin: 0,
  endSpinVar: 0,
  startColor: '#ffffff',
  startColorVar: '#00000000',
  endColor: '#ffffff00',
  endColorVar: '#00000000',
  /** 0 lets them fly, and what follows pulls at them. 1 has them go round, as the numbers after that say. */
  emitterMode: 0,
  gravity: [0, 0] as Pair,
  speed: 180,
  speedVar: 50,
  radialAccel: 0,
  radialAccelVar: 0,
  tangentialAccel: 80,
  tangentialAccelVar: 0,
  /** Whether one is turned to where it flies when it comes out. */
  rotationIsDir: false,
  startRadius: 0,
  startRadiusVar: 0,
  /** -1 keeps the radius that it has. */
  endRadius: 0,
  endRadiusVar: 0,
  rotatePerS: 0,
  rotatePerSVar: 0
};
/** What is filled in for a system. */
export type System = typeof NEW;
/** A system in its box, which stands for the node: the particles come out of its point, or its middle where it has none. */
export type Particles = SkinBox &
  System & {
    /** How many are out. */
    readonly particleCount: number;
    /** Begins anew, without those that are out. */
    resetSystem(): void;
    /** Lets no more out. Those that are out live on. */
    stopSystem(): void;
  };

interface Particle {
  /** How long it still lives. */
  left: number;
  x: number;
  y: number;
  /** Where the point of the box was when it came out. */
  readonly from: { readonly x: number; readonly y: number };
  /** Red, green, blue and alpha in whole numbers, as there: what changes by less than half of one in a frame stays. */
  readonly color: Uint8ClampedArray;
  /** How much each number changes in a second. */
  readonly change: { readonly color: readonly number[]; readonly size: number; readonly spin: number };
  size: number;
  spin: number;
  /** For one that flies: how fast, and how strongly it is pulled outwards and to the side. */
  speedX: number;
  speedY: number;
  readonly radial: number;
  readonly tangential: number;
  /** For one that goes round, in radians. */
  angle: number;
  readonly turn: number;
  radius: number;
  readonly widening: number;
}
const RADIANS = Math.PI / 180,
  CORNERS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
  ] as const,
  /** The numbers of light that stand for the 256 of a colour. */
  LIGHT = Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4)),
  channelsOf = (color: string): number[] =>
    [1, 3, 5, 7].map(at => Number.parseInt(color.slice(at, at + 2) || 'ff', 16)),
  /** A number from -1 to 1. */
  swing = (): number => (Math.random() - 0.5) * 2;

/** Puts a system in a box. The frame moves it on, and it rests while it is not shown. */
export function particles(ui: SkinUi, frame: Frame, options: Partial<System> & SkinPartOptions): Particles {
  const given = Object.entries(NEW).map(([name, value]) => [name, options[name as keyof System] ?? value]),
    box = Object.assign(ui.box(options), Object.fromEntries(given) as System),
    /** Longer than two frames is no time for it. */
    longest = 2 / (ui.game.frameRate ?? 60);
  let out: Particle[] = [],
    state: 'new' | 'going' | 'stopped' = box.playOnLoad ? 'going' : 'new',
    elapsed = 0,
    /** The time that no particle stands for yet. */
    owed = 0,
    mesh: Mesh2D | undefined,
    wanted: string | undefined;

  /** What the particles go along with. */
  const spaceOf = (): DisplayObject => [box.world ?? ui.game.browser.stage, box.parent!, box][box.positionType]!,
    /** Where the point of the box is there, with `y` upwards. */
    pointIn = (space: DisplayObject): Particle['from'] => {
      const { spot, area } = box,
        [x, y] = spot.anchor ?? [area.width / 2, area.height / 2],
        { x: stageX, y: stageY } = box.localToGlobal(x, y),
        at = space.globalToLocal(stageX, stageY);
      return { x: at.x, y: -at.y };
    },
    /** How far the box is turned there, against the clock. */
    turnIn = (space: DisplayObject): number => {
      let turn = 0;
      for (let one: DisplayObject | undefined = box; one !== undefined && one !== space; one = one.parent)
        turn -= one.rotation;
      return turn;
    };

  /** The order in which the chance numbers are drawn is that of Cocos. */
  function letOut(from: Particle['from'], turn: number): void {
    const vary = (value: number, most: number): number => value + most * swing(),
      colorOf = (color: string, most: string): number[] =>
        channelsOf(color).map((value, i) => Math.max(0, Math.min(255, vary(value, channelsOf(most)[i]!)))),
      left = Math.max(0, vary(box.life, box.lifeVar)),
      [x, y] = [0, 1].map(i => vary(box.sourcePos[i]!, box.posVar[i]!)) as [number, number],
      first = colorOf(box.startColor, box.startColorVar),
      last = colorOf(box.endColor, box.endColorVar),
      size = Math.max(0, vary(box.startSize, box.startSizeVar)),
      endSize = box.endSize === -1 ? size : Math.max(0, vary(box.endSize, box.endSizeVar)),
      spin = vary(box.startSpin, box.startSpinVar),
      endSpin = vary(box.endSpin, box.endSpinVar),
      angle = vary(box.angle + turn, box.angleVar) * RADIANS,
      flies = box.emitterMode === 0,
      speed = flies ? vary(box.speed, box.speedVar) : 0,
      [speedX, speedY] = [Math.cos(angle) * speed, Math.sin(angle) * speed],
      radial = flies ? vary(box.radialAccel, box.radialAccelVar) : 0,
      tangential = flies ? vary(box.tangentialAccel, box.tangentialAccelVar) : 0,
      radius = flies ? 0 : vary(box.startRadius, box.startRadiusVar),
      endRadius = flies ? 0 : vary(box.endRadius, box.endRadiusVar);
    out.push({
      ...{ left, x, y, from, size, speedX, speedY, radial, tangential, angle, radius },
      color: Uint8ClampedArray.from(first),
      change: {
        color: last.map((value, i) => (value - first[i]!) / left),
        size: (endSize - size) / left,
        spin: (endSpin - spin) / left
      },
      spin: flies && box.rotationIsDir ? -Math.atan2(speedY, speedX) / RADIANS : spin,
      turn: flies ? 0 : vary(box.rotatePerS, box.rotatePerSVar) * RADIANS,
      widening: box.endRadius === -1 ? 0 : (endRadius - radius) / left
    });
  }

  function move(one: Particle, seconds: number): void {
    const { change } = one;
    if (box.emitterMode === 0) {
      // Where it came out itself, nothing is outwards.
      const far = Math.hypot(one.x, one.y) || 1,
        [x, y] = [one.x / far, one.y / far];
      one.speedX += (x * one.radial - y * one.tangential + box.gravity[0]) * seconds;
      one.speedY += (y * one.radial + x * one.tangential + box.gravity[1]) * seconds;
      one.x += one.speedX * seconds;
      one.y += one.speedY * seconds;
    } else {
      one.angle += one.turn * seconds;
      one.radius += one.widening * seconds;
      one.x = -Math.cos(one.angle) * one.radius;
      one.y = -Math.sin(one.angle) * one.radius;
    }
    for (const [i, by] of change.color.entries()) one.color[i]! += by * seconds;
    one.size = Math.max(0, one.size + change.size * seconds);
    one.spin += change.spin * seconds;
  }

  function step(passed: number): void {
    const seconds = Math.min(passed, longest),
      space = spaceOf();
    if (state === 'going' && box.emissionRate !== 0) {
      const each = 1 / box.emissionRate,
        [from, turn] = [pointIn(space), turnIn(space)];
      if (out.length < box.totalParticles) owed += seconds;
      for (; out.length < box.totalParticles && owed > each; owed -= each) letOut(from, turn);
      elapsed += seconds;
      if (box.duration !== -1 && box.duration < elapsed) state = 'stopped';
    }
    for (let i = 0; i < out.length; ) {
      const one = out[i]!;
      one.left -= seconds;
      if (one.left > 0) {
        move(one, seconds);
        i++;
        continue;
      }
      // The last one comes to the place of one that goes.
      const last = out.pop()!;
      if (last !== one) out[i] = last;
    }
    draw(space);
    if (out.length === 0 && state === 'stopped' && box.autoRemoveOnFinish) frame.discard(box);
  }

  function draw(space: DisplayObject): void {
    const { picture } = box,
      art = typeof picture === 'string' ? ui.pictures.art(picture) : picture,
      count = art === undefined ? 0 : out.length;
    if (typeof picture === 'string' && art === undefined && picture !== wanted) {
      wanted = picture;
      void ui.pictures.load([picture]).catch(ui.onError);
    }
    if (mesh !== undefined) mesh.visible = count > 0;
    if (art === undefined || count === 0) return;
    const [start, across, down] = [
        [0, 0],
        [1, 0],
        [0, 1]
      ].map(([x, y]) => {
        const at = space.localToGlobal(x!, y!);
        return box.globalToLocal(at.x, at.y);
      }) as [Particle['from'], Particle['from'], Particle['from']],
      [ax, ay, cx, cy] = [across.x - start.x, across.y - start.y, down.x - start.x, down.y - start.y],
      ratio = art.value.width / art.value.height,
      positions = new Float64Array(count * 8),
      uvs = new Float64Array(count * 8),
      lightColors = new Float64Array(count * 16),
      indices = new Uint32Array(count * 6);
    for (const [i, { x, y, from, size, spin, color }] of out.entries()) {
      const [width, height] = ratio > 1 ? [size, size / ratio] : [size * ratio, size],
        [cos, sin] = [Math.cos(-spin * RADIANS), Math.sin(-spin * RADIANS)],
        [middleX, middleY] = [x + from.x, y + from.y],
        light = [LIGHT[color[0]!]!, LIGHT[color[1]!]!, LIGHT[color[2]!]!, color[3]! / 255];
      for (const [corner, [u, v]] of CORNERS.entries()) {
        const at = i * 4 + corner,
          [right, up] = [(u - 0.5) * width, (0.5 - v) * height],
          [toX, toY] = [right * cos - up * sin + middleX, -(right * sin + up * cos + middleY)];
        positions.set([start.x + toX * ax + toY * cx, start.y + toX * ay + toY * cy], at * 2);
        uvs.set([u, v], at * 2);
        lightColors.set(light, at * 4);
      }
      indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const geometry = createTexturedGeometry2D({ positions, uvs, lightColors, indices });
    if (mesh === undefined) box.addChildAt((mesh = new Mesh2D(art, geometry)), 0);
    else mesh.setContent(art, geometry);
    mesh.sharedMaterial = look({ blend: box.blend }, filterOf(picture));
  }

  frame.add({ lateUpdate: step }, box);
  return Object.defineProperties(box, {
    particleCount: { get: () => out.length },
    resetSystem: {
      value: () => {
        state = 'going';
        elapsed = owed = 0;
        out = [];
      }
    },
    stopSystem: { value: () => void (state = 'stopped') }
  }) as Particles;
}

/**
 * What the `.plist` file of a particle editor fills in: `particles(ui, frame, { in: roof, ...fromPlist(SMOKE), picture: 'puff' })`.
 * Cocos 3.8 takes the blend in such a file, which is told in the numbers of OpenGL, for numbers of its own, and draws black
 * boxes or nothing at all. Here light is added where the file says so.
 */
export function fromPlist(text: string): Partial<System> {
  const told = new Map(
      Array.from(
        text.matchAll(/<key>\s*(\w+)\s*<\/key>\s*<(\w+)\s*\/?>([^<]*)/g),
        ([, name, kind, value]) => [name!, value!.trim() || kind!] as const
      )
    ),
    number = (name: string): number => Number.parseFloat(told.get(name) ?? '') || 0,
    color = (name: string): string => {
      const all = Uint8ClampedArray.from(['Red', 'Green', 'Blue', 'Alpha'], channel => number(name + channel) * 255);
      return `#${Array.from(all, value => value.toString(16).padStart(2, '0')).join('')}`;
    },
    [life, totalParticles] = [number('particleLifespan'), Math.trunc(number('maxParticles'))];
  return {
    blend: number('blendFuncDestination') === 1 ? 'add' : 'normal',
    duration: number('duration'),
    emissionRate: number('emissionRate') || Math.min(totalParticles / life, Number.MAX_VALUE),
    totalParticles,
    life,
    lifeVar: number('particleLifespanVariance'),
    posVar: [number('sourcePositionVariancex'), number('sourcePositionVariancey')],
    positionType: number('positionType'),
    angle: number('angle'),
    angleVar: number('angleVariance'),
    startSize: number('startParticleSize'),
    startSizeVar: number('startParticleSizeVariance'),
    endSize: number('finishParticleSize'),
    endSizeVar: number('finishParticleSizeVariance'),
    startSpin: number('rotationStart'),
    startSpinVar: number('rotationStartVariance'),
    endSpin: number('rotationEnd'),
    endSpinVar: number('rotationEndVariance'),
    startColor: color('startColor'),
    startColorVar: color('startColorVariance'),
    endColor: color('finishColor'),
    endColorVar: color('finishColorVariance'),
    emitterMode: Math.trunc(number('emitterType')),
    gravity: [number('gravityx'), number('gravityy')],
    speed: number('speed'),
    speedVar: number('speedVariance'),
    radialAccel: number('radialAcceleration'),
    radialAccelVar: number('radialAccelVariance'),
    tangentialAccel: number('tangentialAcceleration'),
    tangentialAccelVar: number('tangentialAccelVariance'),
    rotationIsDir: /^(?:true|1)$/i.test(told.get('rotationIsDir') ?? ''),
    startRadius: number('maxRadius'),
    startRadiusVar: number('maxRadiusVariance'),
    endRadius: number('minRadius'),
    endRadiusVar: number('minRadiusVariance'),
    rotatePerS: number('rotatePerSecond'),
    rotatePerSVar: number('rotatePerSecondVariance')
  };
}
