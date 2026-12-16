# Mount a character

[简体中文](playback.zh-CN.md) · [Player](../README.md)

Install both packages. Compile once per skeleton and atlas. The factory accepts a Map of allowed page names to URLs. Each call returns a promise for a separate actor with its own clock.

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
