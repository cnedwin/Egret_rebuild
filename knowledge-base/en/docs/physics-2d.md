# 2D collision and simple physics

English | [简体中文](../../Cns/docs/physics-2d.md)

`@egret/engine/physics2d` is a small world of 2D bodies: circles, boxes and convex polygons that fall, bounce, slide and come to rest, push each other by their masses, tell when they begin and stop touching, and can be asked what is at a point, in a rectangle or along a ray. A character can be moved by `moveAndSlide` so that it slides along walls instead of passing through them, and the solid cells of a tile map become a few static boxes. It keeps no clock: the game calls `step(seconds)` once a frame, and the world takes as many fixed steps as that time holds. It is an optional entry: a game that does not import it loads nothing of it.

**What is checked and what is not.** The world is checked in Node, and the [example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/physics-2d/README.md) in headless Chromium with software WebGL2, where colours are read from the canvas. No hardware GPU or phone was run, and no frame rate was measured. See [What was run](#what-was-run).

## Use

```js
import { createPhysicsWorld } from '@egret/engine/physics2d';

const world = scope.use(createPhysicsWorld({ gravity: { x: 0, y: 600 } }));
world.addTileColliders({ columns: 32, rows: 18, tileWidth: 16, tileHeight: 16, solid: (column, row) => map.solidAt(column, row) });
const stone = world.addBody({ shape: { kind: 'circle', radius: 8 }, x: 200, y: 40, restitution: 0.4, display: stoneView });
const hero = world.addBody({ kind: 'kinematic', shape: { kind: 'box', width: 16, height: 16 }, x: 60, y: 200, display: heroView });
const pond = world.addBody({ kind: 'static', shape: { kind: 'box', width: 90, height: 30 }, x: 120, y: 240, sensor: true });
world.onContact(contact => { if (contact.sensor) splash(contact.type); });

function frame(seconds) {
  world.moveAndSlide(hero, input.x * 140 * seconds, input.y * 140 * seconds);
  world.step(seconds);
  engine.renderSharedFrame(frameOptions);
}
```

| World option | Meaning | Default |
| --- | --- | --- |
| `gravity` | Units a second, every second, for dynamic bodies | `{ x: 0, y: 0 }` |
| `fixedStep`, `maxSteps` | Seconds of one step, up to 1; the most steps one `step` takes, up to 120 — what is left beyond them is let go, and counted | 1/60, 8 |
| `iterations` | Rounds of the speeds of the contacts each step, 1 to 64: more lets a stack settle sooner | 8 |
| `bounceThreshold` | Bodies that meet slower than this, in units a second, do not bounce, so that what rests stays at rest | twice what gravity gives in one step, at least 1 |
| `cellSize`, `maxBodies` | The cell of the grid that finds the pairs that may meet; the most bodies, up to 65,536 | 64, 4,096 |
| `interpolate` | Shows each display between where its body was at the start of the last step and where it is now, so that motion is smooth at any refresh rate, one step behind; see [Smooth motion on a fast screen](#smooth-motion-on-a-fast-screen) | false |

| Body option | Meaning | Default |
| --- | --- | --- |
| `kind` | `dynamic` (moved by gravity, forces and contacts), `kinematic` (moved by its speed alone, pushes dynamic bodies) or `static` | `dynamic` |
| `shape` | `{ kind: 'circle', radius }`, `{ kind: 'box', width, height }` or `{ kind: 'polygon', points }` — 3 to 64 points of a convex polygon, around its place, in either turning | — |
| `x`, `y`, `angle`, `vx`, `vy` | Its place (the middle of a circle or box), degrees it is turned by, its speed | 0 |
| `density` | Its mass is its area times this | 1 |
| `restitution`, `friction` | 0 to 1: how much it comes back from a contact, the bouncier of the two deciding; 0 and up: friction, the two together `sqrt(a × b)` | 0, 0.3 |
| `gravityScale`, `layer`, `mask` | How much gravity moves it; two bodies meet when the layer of each is in the mask of the other | 1, 1, all |
| `sensor`, `display`, `data` | A sensor is told of contacts and pushes nothing; a display object set to its place and angle, in the units of its parent, when the body is added and after each step — disposing it removes the body; anything of the game's | false |

A body has `x`, `y`, `angle`, `vx`, `vy`, `restitution`, `friction`, `gravityScale`, `layer` and `mask` to read and set, `applyImpulse(x, y)`, `applyForce(x, y)` (for the next step), `bounds()`, `mass`, `state` and `data`. The world has `addBody`, `removeBody` (its contacts end and are told), `addTileColliders(grid)` (runs of solid cells merged across and then down, returned as static boxes), `step(seconds)` (returns the steps taken), `onContact(listener)` (returns a function that stops it), `queryPoint(x, y, mask?)`, `queryRect(rect, mask?)`, `raycast(from, to, mask?)` (the first solid body on the segment, with its point, normal and fraction; sensors are left out, and a ray that starts inside a body does not meet it), `moveAndSlide(body, dx, dy)` (across and then down, pushed back out of each static or kinematic body it enters, in parts no longer than half the body, with the normals it slid along), `snapshot()` and `dispose()` (every contact in progress ends and is told). Contacts are told after each step, begin and end, in the order of the ids of the two bodies; edges touch, so two boxes side by side are in contact.

**Where bodies touch.** Engine 7.1.0 adds where a contact touches. `contact.pointCount` is 1, or 2 where an edge of one body lies along an edge of the other, and `contact.points` gives the points in world units, each halfway through the overlap along the normal, at the same moment as the normal. A box resting on the ground touches at its two bottom corners, a ball at one point; an end contact tells where the two last touched. `queryPointHits(x, y, mask?)` and `queryRectHits(rect, mask?)` find the bodies `queryPoint` and `queryRect` find, in the same order, and give for each its `body`, its `shape`, a `point` and the shortest way out of the shape: a unit `normal` and a `depth`. For a point, `point` is the point given and the way out is the point's; for a rectangle, `point` is where it touches the shape, halfway through their overlap, and the way out is the rectangle's. `queryPoint`, `queryRect` and `raycast` give what they gave before.

The world takes the seconds it is given. To slow down and hold with the rest of the game under the Engine clock's [time scale](game-clock-contract.md#time-scale), step it from a clock handler: `engine.clock.onTick(scope, tick => { world.step(tick.deltaSeconds); return undefined; })`. A fast-forwarded tick is never longer than `maxDeltaSeconds`, but `maxSteps` still lets go of what one `step` cannot take.

Bodies do not turn by themselves: a contact pushes along its normal and there is no spin, so a box knocked at its corner slides instead of tipping over. Turn a body by setting its `angle`. The pairs are found on a grid, then by separating axes; a fast small body can pass through a thin wall in one step, so keep speeds under the size of the thinnest wall each step, or move it by `moveAndSlide`.

**Changing kind.** `body.setKind('dynamic')` lets a body that was held — a weight on a rope, a crate on a shelf — fall from where it is, keeping its contacts, its joints and its `data`; `setKind('static')` stops one where it is, and `'kinematic'` leaves it to its speed. A body made dynamic takes the mass of the density it was added with.

**Joints.** `world.addJoint({ kind, a, b })` joins two bodies; with `point` instead of `b` it holds `a` to a place in the world. A `'distance'` joint keeps its anchors at one `length`, as a rod; `'rope'` keeps them no further apart than that and lets them come closer. The length defaults to the distance when the joint is added, and can be set later, as a rope that is wound in. `anchorA` and `anchorB` place the joint away from a body's centre, turned with its `angle`; `stiffness` below 1 makes a distance joint soft. A distance joint of length 0 is a pin. `joint.distance()` is how far apart the anchors are now; `world.removeJoint(joint)` cuts it, and removing either body removes it.

```js
const weight = world.addBody({ shape: { kind: 'circle', radius: 12 }, x: 400, y: 160 });
const rope = world.addJoint({ kind: 'rope', a: weight, point: { x: 400, y: 40 } });
// The pellet's path crossed the rope:
world.removeJoint(rope);
```

Joints pull bodies along a line and do not turn them: a pendulum's bob swings, but a plank on a pin does not tip.

**What a contact listener may do.** Contacts are told once their step is done. A listener may add and remove bodies and joints, push bodies and change their kind; what it changes takes effect from the next step, and a body it removes tells the end of its contacts at once. It may not call `step`, which is refused with `PHYSICS_STEP_REENTRANT`. One `step` may take several fixed steps, and the contacts of each are told before the next is taken.

**Every begin has its end.** A listener that keeps something for each contact, such as what stands on a platform, is told the end of every contact it was told began: when the two bodies part, when either is removed, when the display of either is disposed, and when the world is disposed. Engine 7.1.1 adds the last two, and the rules below for what ends while it is being told.

- `dispose()` tells the end of each contact in progress, in the order of the ids of its two bodies, to the listeners there are; each end tells where the two last touched. The world is closed while they are told: `state` is `'closed'`, its bodies and joints are removed, and `step`, `addBody` and `onContact` are refused with `PHYSICS_CLOSED`. Then the listeners are let go, and nothing more is told. A scope disposes what it owns in the reverse of the order it took it, so a world taken before its displays is disposed after them: a listener told these ends should not draw on displays the same scope has already disposed.
- A listener that disposes the world tells no begin after it: the listeners after it are not told the contact it was being told, and the contacts still to begin do not begin. The ends that telling still had to tell are told to every listener, then the ends of the contacts in progress, once the telling it was called from is done.
- A contact that ends while its begin is being told — a listener removes one of its bodies, as when a coin is taken as soon as it is touched — is not told as beginning to the listeners after that one, and its end is told only to the listeners that were told it began.
- A listener added while a contact goes on is told its end without its begin: an end for a pair it holds nothing for is to be let pass.

**A display that is disposed.** When a body's display object is disposed — by itself, with the container it is in, or with its scope — the body is removed with its joints, and the end of its contacts is told as `removeBody` tells it. The world looks at the displays of its bodies when it steps: before each fixed step, and once more before `step` places the displays. A display disposed between updates takes its body out at the start of the next `step`, even one that takes no fixed step; one disposed by a contact listener, before the update's next fixed step. Until then the body is still in the world, and queries still find it. A display object tells no one when it is disposed, so the world reads its `isDisposed`.

**A listener that throws.** What a contact listener throws stops nothing: the other listeners are told, every fixed step of the update is taken, and the displays are placed; then `step` throws `PHYSICS_LISTENER_FAILED`, with the first failure as its `cause` and the others, in the order they were thrown, as its `cleanupErrors`. `removeBody` and `dispose` throw it the same way once the body or the world is gone. Before Engine 7.1.1 a listener that threw ended the update after its step and left the displays where they were.

**Displays and the world's units.** A body sets its display's `x`, `y` and `rotation` to its own place and angle, which are in the coordinates of the display's parent: the world's units are those of the parent. Keep the displays of one world in one container, or in containers placed alike. A container that is scaled, turned or moved — as a [2D camera](camera-2d.md) does with the container of its world — shows the whole world scaled, turned or moved, and the bodies still agree with one another. Displays under parents placed differently show bodies where the world does not have them. A parent scaled unequally across and down stretches what is drawn but not the shapes, and a display's own `scaleX` and `scaleY` do not change the shape of its body. Queries and rays take the world's units: bring a point on the stage into the container first, with `container.globalToLocal(x, y)`. The world neither refuses nor reports a scaled parent: a parent's transform can change after the body is added, and a parent scaled alike across and down, as a camera's zoom does, is what a game is expected to have.

## Smooth motion on a fast screen

The world steps at a fixed rate, 60 times a second by default. On a screen that refreshes 90, 120 or 144 times a second, some frames take no step and others take one, so a display placed at the last step stands still on one frame and jumps on the next.

```js
const world = scope.use(createPhysicsWorld({ gravity: { x: 0, y: 600 }, interpolate: true }));
```

With `interpolate: true`, every `step`, even one that takes no fixed step, places each display between where its body was at the start of the last step and where it is now, by the share of a step left over, `pending / fixedStep` of the snapshot. What is shown then moves on every frame, one step behind the simulation.

- **Only the displays are blended.** A body's `x`, `y` and `angle`, contact listeners, queries, rays and `moveAndSlide` keep the places the steps gave, exactly as without it.
- **A place that is set is shown at once.** Setting `x`, `y` or `angle` puts the body there, as a teleport needs: its display is shown at the new value from the next `step`, not blended from the old one, and goes on from there. The values not set are still blended. `moveAndSlide` puts the body where it ends in the same way, so a character moved on each frame is shown where it is on each frame.
- **A body added is shown where it is,** whether it was added between updates or by a contact listener during a step, until a step moves it.
- **The angle** is blended the shorter way round. Bodies do not turn in a step, so today a display always shows the angle as it was set.

It is off by default, and a world without it places its displays as before.

**Time that is let go.** One `step` takes at most `maxSteps` fixed steps and keeps at most one step of what is left for the next update; the rest is let go, so that a slow frame does not make the next one slower. `snapshot()` counts it: `dropped` is the seconds let go since the world was made, and `droppedSteps` the whole fixed steps they held, the steps the world would have taken without `maxSteps`, beyond the one it kept. `pending` is the seconds given and not yet stepped.

## Errors

| Code | When |
| --- | --- |
| `PHYSICS_OPTIONS_INVALID` | An option or an argument is not what it may be |
| `PHYSICS_BODY_LIMIT` | `maxBodies` bodies are already in the world |
| `PHYSICS_BODY_INVALID` | A body is not of this world, or was removed |
| `PHYSICS_JOINT_INVALID` | A joint is not of this world, or was removed |
| `PHYSICS_STEP_REENTRANT` | `step` was called from a contact listener, inside a step |
| `PHYSICS_LISTENER_FAILED` | A contact listener threw, in `step`, `removeBody` or `dispose`; the others were told first, the work was finished, the first failure is its cause and the rest its `cleanupErrors` |
| `PHYSICS_CLOSED` | The world was disposed |

## What was run

| What | Where | Result |
| --- | --- | --- |
| Options, fixed steps under uneven updates, falling and resting, bouncing and coming to rest below the threshold, momentum between masses, friction on slopes, shapes turned and polygons, rays at edges and ends, contacts begun and ended and their order, layers and masks, sensors, kinematic bodies, sliding along walls, grid colliders merged, displays following bodies, a stack that settles, listeners that throw, disposal, a strict TypeScript consumer with five refused misuses, the exports, a pendulum on a pin, a rope that falls slack and holds taut, is wound in and cut, a chain of rods, anchors turned with their body, a change of kind that keeps contacts, and a listener that removes a body, pushes another and is refused a step | Node, [`tests/gameplay/physics-2d.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/physics-2d.test.mjs) | 26 cases |
| Engine 7.1.0: the contact points of a box on the ground in world units far from the origin, a ball, a box standing on its corner, two circles, a sensor and an end contact; point and rectangle hits with their shapes, points, normals and depths, masks, refusals and the old query results unchanged; a listener that disposes the world during a step and during `removeBody` | Node, `tests/gameplay/physics-2d.test.mjs` | 3 new cases; 29 cases pass |
| Engine 7.1.1: the ends `dispose` tells, their order, a closed world while they are told, nothing after, and a listener that throws at them; a coin removed as soon as it is touched, ended only for the listener told it began; a world disposed during a step and during `removeBody`, with the ends still owed; bodies whose display is disposed, alone, with their container and by a listener during an update of three steps, with their joints; a listener that throws in two of three steps, with every step taken, the display placed and both failures thrown; a display under a parent scaled twice, and a query from the stage | Node, `tests/gameplay/physics-2d.test.mjs` | 5 new cases and 2 changed (PH15 and PH29 now expect the ends at disposal); 34 cases pass; the 4 cases of the fixes and the 2 changed fail on the code before them |
| Every comparison, boolean, logical and arithmetic operator of the two built modules changed one at a time, before joints and changes of kind were added | Node | 452 changes, 397 caught; the rest change nothing that can be seen — a bound one way or the other where the two sides are equal, one more round of a loop that settles, a check made twice |
| The example: the hall made from its grid, the ray, a disciple moved by keys who stops at walls and slides along the ledge, a stone resting on the ledge, one sliding down the slope, one bouncing in the pond that lights it, stones dropped by a click and by the button that settle without passing into each other, the keyboard in real time, a tap on a phone profile | Headless Chromium 153, software WebGL2 | 7 scenarios |
| Interpolation and the time let go: a body moving across and falling, at 144 frames a second against steps of 60, shown one step behind on every frame after the first step, by the same distance across on each frame and by no less down, where a world without it stands still on 167 of 287 frames and moves a whole step on the others; worlds with and without it stepping bodies and telling contacts, queries and rays alike to the last bit; places set, characters moved by `moveAndSlide` and bodies added between updates and by a contact listener, shown where they are; the seconds and whole steps let go beyond `maxSteps`, kept, added up and counted though the sums leave them a rounding error short; refused options; the strict consumer extended | Node, `tests/gameplay/physics-2d.test.mjs` | 4 new cases; 38 cases pass. Each of the reset of a place that is set, the place kept at the start of a step, the reset by `moveAndSlide`, the share of a step and the count of whole steps, changed in the built module, fails at least one case |
| A hardware GPU, a real phone, a real screen faster than 60 Hz, the cost of thousands of bodies a frame | — | Not run |

## Not in this slice

- Bodies that turn by themselves (angular speed, torque, inertia), and so hinges that turn what they hold, such as a seesaw; joints are distance and rope only; continuous collision for fast bodies; concave shapes other than as several bodies; slopes and one-way platforms in `moveAndSlide`.
