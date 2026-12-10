# 2D particles

English | [简体中文](../../Cns/docs/particles.md)

`@egret/engine/particles` makes streams of particles — fire, smoke, sparks, falling petals, dust — each drawn as one mesh over one texture on the shared renderer. It keeps no clock: the game calls `update(seconds)` once a frame. It is an optional entry: a game that does not import it loads nothing of it.

**What is checked and what is not.** Emitters are checked in Node on a real Engine with a leased texture, and the [example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/particles/README.md) in headless Chromium with software WebGL2, where colours are read from the canvas. No hardware GPU or phone was run, and no frame rate was measured. See [What was run](#what-was-run).

## Use

```js
import { createParticleEmitter } from '@egret/engine/particles';

const fire = scope.use(createParticleEmitter({
  texture: dotLease, rate: 90, lifetime: [0.6, 1.1], speed: [30, 70], angle: [250, 290],
  gravity: { x: 0, y: -40 }, size: 18, endScale: 0.2, startColor: 0xffd34d, endColor: 0xd23a1e, endAlpha: 0,
  shape: { kind: 'rectangle', width: 44, height: 6 },
}));
world.addChild(fire.display);
fire.x = 140; fire.y = 182;

function frame(seconds) { fire.update(seconds); engine.renderSharedFrame(frameOptions); }
```

A range is a number, or two numbers between which each particle picks evenly.

| Option | Meaning | Default |
| --- | --- | --- |
| `texture` | A leased texture: the whole of it is the image of each particle | — |
| `maxParticles` | The most alive at once, up to 16,384; more are counted as refused | 512 |
| `rate`, `running`, `duration` | Particles born each second while it runs; whether it starts running; seconds after which it stops by itself | 50, true, none |
| `lifetime`, `speed`, `angle` | Seconds a particle lives; units a second; degrees it sets off in, 0 right and 90 down | 1, 100, 0 to 360 |
| `gravity`, `drag` | Units a second, every second; the share of its speed it loses each second, the same whatever the steps | none, 0 |
| `radialAcceleration`, `tangentialAcceleration` | Units a second, every second, out from the particle's centre (a negative value pulls it in), and across that way toward a greater angle, clockwise on the screen. See [Forces about a centre](#forces-about-a-centre) | none, none |
| `vortex` | `{ strength, radius }`: turns each particle, and its velocity, about its centre by `strength` degrees a second toward a greater angle; with a `radius`, by less the farther out and not at all from the radius on | none |
| `size`, `startScale`, `endScale` | Its width and height at the scale of 1; the scale it is born and dies with | 8, 1, 1 |
| `startAlpha`, `endAlpha`, `startColor`, `endColor` | Its alpha and tint, born and dying | 1, 0, white, white |
| `rotation`, `spin` | Degrees it is born turned by, and turns by each second | 0, 0 |
| `alignToDirection` | Whether each particle is born turned to the way it sets off, the direction of its first velocity, with `rotation` added as an offset: a streak or an arrow drawn pointing right then points along its path. A negative speed faces back along `angle`; `spin` still turns it from there | false |
| `shape` | Where it is born around the emitter: a `point`, a `rectangle` of a width and height, or a `circle` of a radius, over its area or on its `edge` | point |
| `seed` | The same seed gives the same particles for the same updates | 1 |
| `blendMode` | How the particles are combined with what is under them: `'normal'`, `'add'` (glows, sparks, fire), `'multiply'`, `'screen'` or `'erase'`, as `DisplayObject.blendMode`. The same as setting `emitter.display.blendMode` | `'normal'` |

`x` and `y` are the place of the emitter inside its display; a particle stays where it was born when the emitter moves. `start()`, `stop()` (those alive live out their lives), `burst(count)`, `burstAtMany(sites)`, `clear()`, `alive`, `snapshot()` and `particles()` (each particle alive, for checks and tools).

### When and where a particle is born

A running emitter owes `rate` particles a second, and an update emits those that fall due during its step, each at its own moment: the k-th particle of the run is due k / `rate` seconds after it began, whatever the steps. A particle due part way through a step is born then, and at the end of the step it is as old as the time left of the step and has moved, under its speed, gravity, drag and the forces about its centre, for that time; one whose lifetime is shorter than that is counted as born and is never alive. A long step at a low frame rate therefore leaves the same spread of ages as many short ones, not a clump of particles of one age at one place. Because the moments follow from the rate and the time alone, the same seed gives the same particles in the same order at 10 and at 60 updates a second; with no gravity or drag their ages and places are the same. Gravity, drag and the accelerations about a centre are still applied once an update, so under them places depend a little on the length of the steps, as they do for every particle already alive. Past `maxParticles`, those of a step born first are kept and the rest refused. With a `duration`, only the part of a step before it ends emits.

An emitter moved between updates lays the particles of a step along the straight way from where it was at the previous update to where it is now, each where the emitter was at its moment, so a fast-moving emitter leaves an even stream rather than a clump at each place it was updated. The first update after the emitter is made, started from stopped or cleared has no previous place and lays them around where the emitter is: to move a running emitter somewhere without a stream between, clear it, or stop it, move it and start it. `burst(count)` and `burstAtMany(sites)` make their particles at once, new, at the places given.

The emitter keeps the arrays it builds its mesh from between updates and writes them again at each update; they grow, up to `maxParticles`, when more particles are alive than they hold. The mesh's geometry is copied from them, so a geometry published earlier keeps its values. A trail keeps its arrays the same way.

`burstAtMany([{ x, y, count }, ...])` is useful when several effects reach the same emitter in one update, such as a group of characters disappearing together. For a valid batch it emits in array order exactly as setting `x`, `y` and calling `burst(count)` at each site, including the seeded random sequence, the active-particle limit and the number refused. It validates and snapshots all sites before changing the emitter; the list may hold up to 16,384 sites and request up to 1,048,576 particles in total. Coordinates must be finite and each count a nonnegative safe integer. An invalid batch raises `PARTICLE_OPTIONS_INVALID`. An empty list on an active emitter has no effect; a valid list on a disposed emitter raises `PARTICLE_CLOSED`. A zero-count site still sets the position. After a successful nonempty call the last position and the completed mesh are available immediately: it builds the mesh only once, without waiting for an update.

An emitter takes the seconds it is given. To slow down and hold with the rest of the game under the Engine clock's [time scale](game-clock-contract.md#time-scale), update it from a clock handler: `engine.clock.onTick(scope, tick => { fire.update(tick.deltaSeconds); return undefined; })`.

The colour and alpha of a particle are the colour of its vertices, which the renderer multiplies with the texture. Colours are given as they are seen and turned into the renderer's linear light, so a white texture shows the colour given. With the ordinary blending overlapping flames are as bright as the brightest; with `blendMode: 'add'` they add up and grow brighter where they overlap, as fire and sparks should.

### Forces about a centre

`radialAcceleration`, `tangentialAcceleration` and `vortex` act about the centre of each particle: the place of the emitter at the particle's moment of birth, before its `shape` placed it. For a burst it is where the emitter was then, for a site of `burstAtMany` that site, and for a particle emitted during an update the point of the emitter's way through the step at its moment. The centre stays where it was when the emitter moves, as the particle does, so moving the emitter changes nothing already alive, and each site of a batch pushes or turns its own particles.

A particle's way out is the direction from its centre to it at the start of each step. `radialAcceleration` pushes along it; a negative value pulls toward the centre. `tangentialAcceleration` pushes across it toward a greater angle: from right toward down, which with y down is clockwise on the screen, the way `angle`, `rotation` and `spin` count; a negative value pushes the other way. Content made where y points up counts the other way and needs these signs changed, as it needs its angles and gravity changed. At its centre a particle has no direction from it, so there its way out is the way it moves, the way it leaves the centre: a particle born at a `point` is pushed along the way it sets off, and one pulled back through its centre is pulled on through it. A particle at rest at its centre has no way out, and neither acceleration moves it; no value becomes not a number.

`vortex: { strength, radius }` turns each particle about its centre by `strength` degrees a second, toward a greater angle when positive, and turns its velocity by the same angle, so the whole of its motion turns: a particle that moves out from its centre leaves a spiral, and one at rest circles. With a `radius` it turns at `strength × (1 − distance / radius)`, by less the farther it is from its centre and not at all at the radius and beyond; without one, at the same rate at any distance. `vx` and `vy` of `particles()` are the particle's velocity as the vortex has turned it; the vortex's carry about the centre is not part of them.

Each of the three is a range, picked once for each particle. They pick from a sequence of their own, started by the same `seed`, so adding them or changing their ranges leaves every other pick of every particle as it was: the same places, speeds, lifetimes, scales, tints and turns at birth, and the same moments of birth and death. Without them, or with all three of nothing, an emitter gives exactly what it gave before they existed.

They act in the same step as gravity and drag, and on a particle born inside a step for the rest of it: the accelerations for the place where the particle is at the start of the step change its speed, drag takes its share, it moves, and the vortex turns it at the rate for its distance then. A vortex without a radius, alone, gives the same places and velocities at any age whatever the steps. The accelerations, like gravity, are applied once a step, so where they turn a particle's way quickly — near its centre, or strongly across it — its place depends on the length of the steps; at 10 and at 60 updates a second each particle has the same age and the places are spread alike.

## Trails

`createTrail2D` makes a ribbon that follows a moving point: the streak behind a blade, a comet or a dash. Like an emitter it keeps no clock, and `update(seconds)` ages its points and draws it.

```js
import { createTrail2D } from '@egret/engine/particles';

const streak = scope.use(createTrail2D({
  texture: glowLease, lifetime: 0.35, startWidth: 18, endWidth: 0, startAlpha: 0.9, endAlpha: 0,
  startColor: 0xbfe8ff, endColor: 0x3a6cff, blendMode: 'add', target: blade,
}));
world.addChild(streak.display);

function frame(seconds) { streak.update(seconds); engine.renderSharedFrame(frameOptions); }
```

| Option | Meaning | Default |
| --- | --- | --- |
| `texture` | A leased texture laid along the ribbon, stretched once from the head to the tail, its height across the ribbon. Without one the ribbon is plain shapes in its tint | none |
| `lifetime` | Seconds a point of the ribbon lives | 0.5 |
| `startWidth`, `endWidth` | Its width where a point was just laid and where one is about to die | 16, 0 |
| `startAlpha`, `endAlpha`, `startColor`, `endColor` | Its alpha and tint there | 1, 0, white, white |
| `minDistance` | How far the head moves from the last point before another is laid | 4 |
| `maxPoints` | The most points kept, 2 to 4,096; laying another lets the oldest go | 256 |
| `target` | A display object whose origin the head follows at each update, in the coordinates of `display`. A target that is disposed is no longer followed | none |
| `emitting` | Whether it starts laying points | true |
| `blendMode` | As for an emitter | `'normal'` |

Without a target, `moveTo(x, y)` moves the head; `x` and `y` read it. While the trail lays points, a point is laid where the head is once it is `minDistance` from the newest. Width, alpha and tint run from the head to the tail by age: a point just laid has the start values and one at the end of its life the end values, so a trail that stops thins and fades as its points die. The head itself is drawn where it is, between laid points. `stop()` lays no more points and lets those laid live out their lives; `start()` lays them again; `clear()` takes them all away. `points()` gives each point from the newest to the oldest with its age from 0 to 1, and `snapshot()` the count kept, the count laid, whether it lays points and its time.

With a texture the ribbon is one `Mesh2D` over that texture, built again at each update from two vertices a point; its vertex colours are the tint in the renderer's linear light and the alpha as given, as for particles. The edges run across the direction of the ribbon at each point, without mitres, so a sharp turn narrows it. Without a texture the ribbon is a `Sprite` whose graphics fill one quadrilateral between each two points, in the tint and alpha of its middle. With fewer than two points either is hidden and kept.

The trail borrows the texture lease and never releases it: dispose the trail first, then release the lease. `dispose()` takes the mesh or sprite and the display away, and the trail then refuses everything but `stop()` and `dispose()` with `PARTICLE_CLOSED`. A trail raises the same codes as an emitter.

## Errors

| Code | When |
| --- | --- |
| `PARTICLE_OPTIONS_INVALID` | An option or an argument is not what it may be |
| `PARTICLE_CLOSED` | The emitter was disposed |
| `PARTICLE_CLEANUP_FAILED` | Letting go of the mesh failed |

## What was run

| What | Where | Result |
| --- | --- | --- |
| Emission by rate across updates, lifetimes, the most alive, motion under gravity and drag at any step, what a particle is born and dies with, the mesh corner by corner, shapes, seeds, durations, disposal, edges of options, a strict TypeScript consumer with five refused misuses, and the exports | Node, [`tests/gameplay/particles.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/particles.test.mjs) | 13 cases |
| Batch emission: 48 sites with existing particles and a cap, one synchronous mesh publication with all geometry channels equal, later motion and emission, invalid input and boundaries; two new strict type refusals | Node, `tests/gameplay/particles.test.mjs` | 3 new cases; 17 particle cases passed in that revision |
| Engine 7.1.0 `alignToDirection`: the turn of a particle sent down, back and spinning, 64 seeded particles each facing its own velocity with the same places and speeds as without it, the quad drawn turned, and a value that is not a boolean refused | Node, `tests/gameplay/particles.test.mjs` | 1 new case; 18 particle cases pass |
| Engine 7.1.1 emission inside a step: the ages and places of a seeded emitter at 10 and at 60 updates a second, one by one against the due moments; under gravity and drag the same ages and the same spread of distances from the emitter, with no gap between rings; a moving emitter laying particles along its way at both rates, and the first update after it is made, cleared or started laying none along a way; a particle due inside a step equal to one burst then and updated for the rest; lives that end inside the step, a duration that ends inside it and the most alive | Node, `tests/gameplay/particles.test.mjs` | 4 new cases, which failed on the earlier emitter; 23 particle cases pass |
| Engine 7.1.1 kept arrays: over 40 updates whose counts rise to the most alive and fall to none, the mesh at each update quad by quad against `particles()`, and a geometry published earlier unchanged afterwards; the same for a trail over 260 updates against `points()` and its head. These show the output is unchanged; that arrays are no longer made at each update is read from the source, and no time, allocation or memory was measured | Node, `tests/gameplay/particles.test.mjs`, `tests/gameplay/trail2d.test.mjs` | 1 new case each, which also passed on the earlier code; 10 trail cases pass |
| Engine 7.2 forces about a centre: the speed and place a radial acceleration gives over five steps, a ring pulled in along its radii, ranges picked between their ends, and centres left where the emitter was at a burst, after it moved and at each site of a batch; the tangential push across the way out, its size and its side at each step, and five steps of several lengths under all accelerations, gravity and drag against the documented step; a vortex a quarter turn on, back, half as fast halfway to its radius and still from it on, a moving particle carried round with its velocity at 10 and at 60 updates a second, and strengths picked between their ends; at 10 and at 60 updates a second a vortex exactly the same seed's particles turned by their age, a radial acceleration with exact speeds and places within half the acceleration times the age times the step, and all forces with the same ages and alike distances, and a particle due inside a step equal to one burst then; forces of nothing equal to none to the last value of the mesh, ranged forces that change no pick at birth nor any birth or death, seeds, and refused and allowed values; a particle at rest at its centre, one pulled back through it in exact steps, and many born there under all forces with every value a number; one more strict type refusal | Node, `tests/gameplay/particles.test.mjs` | 6 new cases, which failed on the earlier emitter, and the strict consumer extended; 29 particle cases pass |
| Six changes to the built module made one at a time: the side the tangential push takes, the way out at the centre, the centre, the velocity under the vortex, the sequence the forces pick from and the vortex's radius | Node | 6 changes, 6 caught |
| Every comparison, boolean and logical operator of the built module changed one at a time (earlier implementation, before the batch API) | Node | 122 changes, 122 caught |
| The example: the first frame, a brazier that burns the same way for the same steps, petals that fall, sparks where a press is, the fire put out and lit again, real time, a tap on a phone profile | Headless Chromium 153, software WebGL2 | 7 scenarios |
| Trails: points laid by distance, their ages and deaths, the oldest making way, the mesh vertex by vertex at the head and the tail, the image along the ribbon, the plain ribbon, a display object followed, disposal and the lease, refused options, a frame captured through the public Engine, and a strict TypeScript consumer with five refused misuses | Node, [`tests/gameplay/trail2d.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/trail2d.test.mjs) | 9 cases |
| A hardware GPU, a real phone, the cost of thousands of particles a frame, the time or memory an update takes, emission inside a step in a browser, forces about a centre in a browser, a trail in a browser | — | Not run |

## Not in this slice

- Frames of a sprite sheet over a particle's life; particles that collide; emitters that follow a path.
- Forces about any centre but where each particle was born: a point that attracts and moves, or fields placed in the scene.
- A trail whose image repeats along its length; mitred or rounded joins; a trail drawn from a curve between its points.
