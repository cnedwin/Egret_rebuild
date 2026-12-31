# Navigation for large worlds

English | [简体中文](../../Cns/docs/world3d-navigation-tiles.md)

`createTiledNavMesh3D` keeps the walkable ground of a large, realistic open world as square tiles. Tiles are built around the players and let go behind them. An obstacle put down, moved or taken away rebuilds only the tiles it touches, and paths go around it. The work runs in a worker, or in short slices each frame where there is none, with the same results.

Use `createNavMesh3D` instead for a small level that never changes and whose walkable faces are modelled by hand: it uses those faces as they are and builds nothing.

## Smallest use

```js
import { createTiledNavMesh3D, createTiledNavCrowd3D } from '@egret/engine/world3d';

const navMesh = createTiledNavMesh3D({ agentRadius: 0.4, agentHeight: 1.8, loadRadius: 100 });
navMesh.addHeightField(heightField);                   // terrain
navMesh.addObject(village);                            // every mesh below a node, where it stands now
navMesh.addObject(trees, { walkable: false });         // only in the way

const crowd = createTiledNavCrowd3D(navMesh);
const guard = crowd.addAgent({ position: [0, 0, 0], speed: 2, node: guardNode, turnSpeed: 8 });
guard.setTarget([40, 0, 12]);

app.show(scene, camera, {
  onUpdate: dt => {
    navMesh.update(player.position);                   // once a frame, with the place tiles are held around
    crowd.update(dt);
  }
});
```

Behind a loading screen, call `navMesh.update(player.position, 16)` each frame until `navMesh.settled` is true, or await `navMesh.whenLoaded()` while the updates go on.

`findNearest` uses a default search distance of `min(2, 2 * tileSize)` in world units. `findPath` and `requestPath` use the same default for `snapDistance`. An explicit distance must be positive and at most two tile widths.

## The worker

With a bundler the worker's whole script is two lines:

```js
import { serveNavigation3D } from '@egret/engine/world3d';
serveNavigation3D(self);
```

```js
const worker = new Worker(new URL('./navigation-worker.js', import.meta.url), { type: 'module' });
const navMesh = createTiledNavMesh3D({ port: worker, loadRadius: 100 });
```

An import map does not reach into a worker. Without a bundler, as in a game with a copy of the engine in `vendor/`, the page looks the address up and writes the script itself:

```js
const engine = import.meta.resolve('@egret/engine/world3d');
const script = `import { serveNavigation3D } from '${engine}'; serveNavigation3D(self);`;
const address = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
const worker = new Worker(address, { type: 'module' });
```

A page with a content security policy has to allow `worker-src blob:` for it.

The page never waits for the worker. `findPath`, `findNearest`, `isWalkable`, `raycast` and `moveAlong` answer at once from the tiles the page holds; `requestPath` and the crowd search in the worker. If the worker gives no first answer within `portTimeoutMs` (5,000), as where a page's policy refuses it, the mesh does the work itself, tells `onError`, and `stats.mode` changes from `'worker'` to `'main'`. Ending the worker is the caller's: `navMesh.dispose(); worker.terminate()`. A worker serves one mesh at a time; a second mesh at the same time needs a worker of its own, and after `dispose` the worker can be given to the next.

Without a worker the work still takes no more than its half millisecond a frame, but an obstacle takes longer to be in place: 0.3 seconds at the median and 0.8 at most in the 2 km example, against 17 and 44 milliseconds with a worker. Raise `frameBudgetMs` where that is too long.

## Obstacles and changes

```js
const cart = navMesh.addObstacle({ shape: 'box', position: [4, 1, 0], size: [2, 2, 4], yaw: 0.3 });
cart.move(6, 1, 0, 0.3);
cart.remove();

const rock = navMesh.addGeometry(rockGeometry, { matrix: rockNode.matrixWorld, walkable: false });
rock.remove();
```

A path asked for with `requestPath` after a change answers for that change. `findPath` answers for the tiles as they are now; await `whenChangesApplied()` first when it must see one. A path already in hand is checked with `isPathClear(path)`. Agents of a crowd ask again by themselves when a tile their path crosses changes, and one that an obstacle landed on walks to the nearest ground.

An obstacle no higher than `stepHeight` above the ground is walked over, not around, even with `walkable: false`. Make a low thing that must be avoided higher here than it looks.

Instances are not read from a scene: add them one by one, with the same geometry and each one's matrix. The geometry is sent and stored once.

## Jumps, ladders and teleports

```js
const gap = navMesh.addLink({ from: [3, 0, 0], to: [7, 0, 0], type: 'jump', cost: 6 });
navMesh.addLink({ from: [10, 0, 2], to: [10, 5, 1], type: 'ladder', bidirectional: true });

const path = navMesh.findPath(start, end, { abilities: ['jump'] });
for (const { at, link, reversed } of path.links) console.log(link.type, path.points[at], path.points[at + 1]);
gap.enabled = false;
```

- `cost` is in units of walking distance and defaults to the length. A cheap teleport is used even when it first leads away from the goal.
- `abilities` lists what a body can do. Without it every connection is open; an empty list closes them all. `ability` on a connection defaults to its `type`.
- `attached` is false while an end has no loaded ground near it, or an obstacle covers it. It is found again by itself. `snapDistance` says how far an end may be from the ground, two tiles at most.

A crowd walks an agent to the connection and calls `onLinkStart`. Return true to take the agent over:

```js
crowd.onLinkStart = (agent, use) => {
  if (use.link.type !== 'jump') return false;          // the crowd moves it straight across
  playJump(agent.node, use.from, use.to, () => agent.finishLink());
  return true;
};
```

Until `finishLink` the crowd leaves the agent and its node alone; then it stands at `use.to` and walks on. An agent the crowd moved across is reported to `onLinkEnd`. Across a `'teleport'` it goes at once.

## Two kilometres and more

Every source of the world can be added at the start: a source costs a small record until a tile near it is built. `update` holds the tiles within `loadRadius` of each focus, up to `maxTiles`, nearest first, and keeps one a tile's width longer so that walking along a border does not build it again and again.

A goal over ground that is not loaded gives a path with `beyond: true` to the edge of what is, on the way there. An agent bound for it walks on as more ground is loaded. `beyond` is false when no way leads out of the loaded ground, as on an island; the agent then goes as near as it can and `reachable` is false. While any way does lead out, the mesh cannot tell that a goal lies past the end of the world. For a route across the whole map, make a second mesh with coarse cells, such as `cellSize: 1, tileSize: 64, agentHeight: 2.4, maxTiles: 2048`, and use its corners as targets. Over 2 km by 2 km of hills it held 1,156 tiles in 52 MB, and a path of 2 km took 5 ms.

Coordinates are plain world units. The ground is worked out from whole cell numbers, so a tile is the same whatever was loaded before it, and a rebuilt tile is the same as in a mesh built at once. A tile stores places as cell numbers and heights in single precision, so nothing gets coarser far from the origin.

## The same ways in every run

Rules that play in fixed steps, for a replay, a saved game or a test, need the same path every time, though a worker is sometimes quick and sometimes slow. Make the mesh with `replayable: true`:

```js
const navMesh = createTiledNavMesh3D({ port: worker, loadRadius: 100, replayable: true });

// In a fixed step of the rules:
navMesh.update(player.position, 0);                    // the focus moves with the rules, not with the picture
const ticket = { due: step + 6, done: false, path: undefined };
navMesh.requestPath(from, to).then(path => { ticket.path = path; ticket.done = true; });

// In every frame: navMesh.update();  and at step ticket.due, wait while ticket.done is false.
```

Each `requestPath` is then answered from the changes, connections and focus given before it and none given after it, and only once all the ground near the focus is built. Points, cost and connections come out the same to the last bit with a worker, in slices on the page at any `frameBudgetMs`, and in Node. What is held depends only on the tile each focus is in, so a mesh made anew for a saved game, given the same ground, obstacles and connections in the same order, finds the same ways as one that has been played on for hours.

`settled` says whether every change made so far is in the mesh, with the ground near the focus built. It works with and without the option; `whenChangesApplied()` does not wait for new ground. `pendingPaths` counts the paths that have not come back. `findPath`, `raycast`, `moveAlong` and a crowd read the tiles in place, so ask them in a fixed step only when it may go on:

```js
if (!navMesh.settled || navMesh.pendingPaths > 0) return; // wait: call navMesh.update() and look again next frame
crowd.update(1 / 30);
```

It holds for the same build of the engine, the same options, the same calls in the same order, and the focus given at the same steps. It does not hold:

- where the numbers put in differ. `Math.sin`, `Math.cos` and `Math.atan2` gave other last digits in Node 26 than in Edge 159; `Math.sqrt` and `Math.hypot` gave the same;
- between browsers with different JavaScript engines. The engine of Safari gave other last digits, and a last digit can decide between two ways of nearly one length;
- for a crowd that is stepped without waiting, with steps of varying length, or while `stats.skippedTiles` is above 0;
- without the option while anything still changes. A mesh that waits until it is `settled` before each request, and changes nothing until the answer is there, gave the same paths without it.

The price is waiting. Riding 12 metres a second across the 2 km world with a worker, a path took 17 milliseconds at the median either way, and 34 instead of 18 at the 95th percentile; 69 tiles were held instead of 57. In slices of half a millisecond on the page the work could not keep up at that speed, and paths came seconds late. Use a worker, or call `navMesh.update(undefined, Infinity)` in the step that has to wait, which finishes everything at once.

## Options and limits

| Option | Default | Meaning |
| --- | --- | --- |
| `tileSize` | 32 | Side of a tile, a whole number of cells; at most 256 cells |
| `cellSize` | 0.25 | Smallest detail kept. Half of it costs four times the work |
| `agentRadius`, `agentHeight` | 0.4, 1.8 | The body the ground is made for. Make one mesh for each clearly different size |
| `stepHeight` | 0.4 | Highest step up or down; `agentHeight` must be more than twice it |
| `slopeLimit` | 45 degrees | Steepest walkable slope, in radians |
| `loadRadius` | Infinity | Distance around a focus within which tiles are held |
| `maxTiles` | 1024 | Most tiles held at once; `stats.skippedTiles` counts those left out |
| `frameBudgetMs` | 0.5 | Time `update` may take |
| `replayable` | false | Paths alike in every run; see above |

- Detail smaller than a cell is lost: a gap narrower than the body and two cells may be closed. With the defaults the ground beside boxes set at random angles began 0.51 to 1.06 from them, for a radius of 0.4; at other sizes it may come up to about a tenth of the radius nearer than the radius.
- Ground costs, such as avoiding mud, are not part of it. Neither are connections found automatically, nor tiles built beforehand and saved to a file.
- A height field that is changed must be removed and added again.
- Skinned meshes and instances are skipped by `addObject`.
- `NAV_TILES3D_LIMITS` holds the hard limits.

## Seeing it and measuring it

`createDebugGeometry(center, radius, 'lines')` gives the outlines of the ground's rectangles and `'triangles'` its surface. It is for looking, not for every frame: 100 around a place takes some tens of milliseconds. `stats` counts tiles, bytes, waiting work, the time of the last `update` and the milliseconds from the last change until it was in place.

`examples/open-world/navigation.mjs` is a village with a ditch, a bridge, jumps and a barricade. `examples/open-world/navigation-world.mjs` rides across 2 km of hills with 30,000 trees and rocks while boulders land ahead. `examples/open-world/navigation-replay.mjs` plays one crowd twice, in a worker and on the page, and shows how far apart they get with and without `replayable`.

`tests/world3d/world3d-navigation-tiles.test.mjs` compares ground rebuilt after random changes with meshes built at once at other tile sizes and in another order, cell by cell, and paths with a search over single cells. It also checks obstacles, connections, moving tiles, the worker and the crowd. `tests/world3d/world3d-navigation-replay.test.mjs` plays the same rules at different speeds, with late answers and in a worker, and compares every number.

The ground is found by the published method of the Recast library: solids sampled in columns, walkable tops with headroom, ledges taken away, and the rest drawn in by the body's radius. Paths are pulled tight with the simple stupid funnel algorithm. Both are by Mikko Mononen; no code of theirs is used.
