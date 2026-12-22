# Mount a character

[简体中文](playback.zh-CN.md) · [Player](../README.md)

In a new game, run `npm install @egret/engine@7.4.0 @egret/bones@7.1.2`. The adapter supports Engine 7.2.6 and later 7.x versions. Compile once per skeleton and atlas. The factory accepts a Map of allowed page names to URLs. Each call returns a promise for a separate actor with its own clock.

If you use the GitHub mirror, [configure the package scope](../README.md) first. Then run `npm install @egret/engine@7.4.0 @cnedwin/egret-bones@7.1.2`. Import the adapter from `@cnedwin/egret-bones/egret` and keep the engine import as `@egret/engine`.

```js
import * as egret from '@egret/engine';
import { prepareBones } from '@egret/bones/egret';

export function createCast(skeleton, atlasText, pageUrls) {
  const mount = prepareBones(skeleton, atlasText);
  return (engine, parent, clip) => mount({
    egret, engine, parent,
    pageUrl(name) {
      const url = pageUrls.get(name);
      if (!url) throw new Error('Unknown page: ' + name);
      return url;
    },
    initialize(player) { player.play(clip); }
  });
}
```

1. Read the clip names from `createBonesRig(skeleton, atlasText).animations` or the export. Call `const actor = await createCast(skeleton, atlasText, pageUrls)(engine, engine.stage, clip)`. For one actor, `mountBones({ ...host, skeleton, atlasText })` combines these steps.
2. Position `actor.node` on the stage. Pose coordinates are Y-up. The adapter flips Y when building meshes. Supply images at the declared page dimensions. Browsers need fetch, image decoding and a readable canvas.
3. In the game loop call `actor.update(dtSeconds)` once before drawing. Consume returned events once, including markers crossed during slow frames. For a single play use `actor.play(clip, { loop: false, restart: true })` and check `actor.complete`. Call `update(0)` to draw a changed state while paused.
4. On failure correct the page mapping or dimensions and retry the mount. A failed mount releases acquired leases. On exit call `actor.dispose()` before releasing the engine. Dispose late arrivals if the scene closed while loading.

For a custom renderer keep the order of `player.pose().draws`. Each draw carries a page index, positions, UVs, triangle indices, color and blend mode. The standalone sample does not include a PNG. For a visible kite supply a 16 × 16 page named `paper.png`.

## Fit a character to its idle pose

An attack can extend far beyond a character's body. To keep the body at a stable size, call `fitIdle(mount, actor, width, height)` once after `const actor = await mount(host)`. Use the same `mount` returned by `prepareBones`. This example centers an unrotated actor in a parent rectangle starting at (0, 0) with positive dimensions.

```js
function fitIdle(mount, actor, width, height) {
  const box = mount.idleBounds();
  if (!box) return;
  const scale = Math.min(width / box.width, height / box.height);
  actor.node.scaleX = actor.node.scaleY = scale;
  actor.node.x = width / 2 - (box.x + box.width / 2) * scale;
  actor.node.y = height / 2 + (box.y + box.height / 2) * scale;
}
```

On the first call, `mount.idleBounds()` selects the first clip in rig order whose name starts with `idle`, `stand`, `wait` or `rest`, ignoring case. It measures the initial skin's draw vertices at time zero. The frozen `{ x, y, width, height }` uses the lower-left corner in Y-up skeleton coordinates. The adapter flips Y for the stage, hence the plus sign in the last line.

If no clip matches (as in the kite example) or the pose has no finite rectangle with positive width and height, the result is `null`. The example leaves the node unchanged. You can also use the exported skeleton dimensions as a fallback. Each prepared mount caches its result, including `null`, independently of playback, skin changes and actor overrides. You can query it before loading any textures. Existing `prepareBones(skeleton, atlasText)(host)` and `mountBones(options)` calls need no changes.

## Reuse exact poses in a custom renderer

Use one cache per compiled rig and pure geometry builder. This example uses the kite's single untinted region. Keep textures, node transforms and event handling separate for each player.

```js
import { createBonesPlayer, createBonesPoseCache, createBonesRig } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';
import { createSharedGeometry2D } from '@egret/engine';

const rig = createBonesRig(skeleton, atlasText);
const cache = createBonesPoseCache(rig, pose => {
  const draw = pose.draws[0];
  const positions = draw.positions.slice();
  for (let i = 1; i < positions.length; i += 2) positions[i] *= -1;
  return createSharedGeometry2D({
    positions, uvs: draw.uvs, indices: draw.triangles,
    lightColors: new Float32Array(draw.vertexCount * 4).fill(1),
    darkColors: new Float32Array(draw.vertexCount * 3)
  });
}, { capacity: 8 });

const players = [createBonesPlayer(rig), createBonesPlayer(rig)];
for (const player of players) {
  player.play('rise');
  const events = player.update(0.5);
  const mesh = cache.sample(player);
  console.log(events, mesh.vertexCount);
}
console.log(cache.stats().hits);
for (const player of players) player.dispose();
cache.clear();
```

Both kites cross the crest marker and the second reuses the first mesh. Advance every player even on a cache hit. Use frozen, immutable geometry. The cache retains up to 32 results by default (capacity 1–32), each with at most 128 KiB of logical data. Fades, attachment overrides, expressions, layers and constraints bypass reuse. `clear()` resets the history and counters.

## Request single-bone bindings

A custom skinning renderer can request bindings from the same rig. Check each draw independently and preserve draw order.

```js
const pose = rig.renderPose({ animation: 'rise', time: 0.5 }, { regionBindings: true });
const draw = pose.draws[0];
if (draw.binding) {
  const { influences, uvs, triangles } = draw.binding.buffers();
  console.log(influences.length, uvs.length, triangles.length);
} else {
  console.log(draw.positions);
}
```

Use the binding identity to reuse static buffers. Each call to `buffers()` returns copies with four influences per vertex. Each influence stores local X, local Y, weight and bone index. A region uses one weight of 1. Supply the current `pose.bones` matrices separately. Unavailable bindings, including rigs above 60 bones, use the CPU arrays. Reading `positions` on a bound draw computes those vertices on demand. This option leaves the mounted adapter unchanged.
