# Spine bone followers and culling

English | [简体中文](../../Cns/docs/spine-follow-and-cull.md)

Two opt-in additions to the [Spine shared display](spine-content-ingress.md#shared-rendering-display) for engine 7.1.0: a container that follows a bone, for a sword in a hand, an effect on a foot or a name over a head, and culling, which leaves a skeleton that cannot be seen standing still instead of posing and drawing it. Both are methods of the display that `createSpineDisplay` returns; nothing changes for code that does not call them. The page ends with a review of the Spine runtime against classes of defect that another engine's recent releases reported fixed.

## Bone followers

```js
import {createSpineDisplay} from '@egret/spine';
const display = createSpineDisplay(player, scope, {colorProfile: 'egret-shared-linear/1'});
engine.stage.addChild(display.node);

const hand = display.followBone('hand');
hand.addChild(sword);                       // turns, scales and mirrors with the hand

const head = display.followBone('head', {rotation: false, scale: false});
head.addChild(nameLabel);                   // stays upright and at its own size
```

`followBone(bone, options?)` returns a `DisplayObjectContainer` that is a child of `display.node`, drawn above the skeleton, followers in the order they were made. Each time the player commits a drawing — an `advance`, a seek's `commit`, the first drawing of the display — the follower is placed where the bone is in that drawing. A new follower is placed at once from the drawing already made.

**The y axis.** Spine counts y upward; the display flips y once when it converts the geometry, and a follower is placed by the same flip: at `x = worldX`, `y = −worldY`. `getSnapshot().bones` keeps Spine's own convention, so a node placed from the snapshot by hand needs the same negation; a follower needs none. The bone's world matrix `[a b; c d]` becomes, in display terms, an x axis `(a, −c)` and a y axis `(−b, d)`, which set the follower's `rotation`, `scaleX`, `scaleY` and `skewX`. A skeleton mirrored with a negative scale mirrors its followers too, through `scaleY` with the rotation.

| Option | Default | `false` means |
| --- | --- | --- |
| `rotation` | `true` | The follower keeps no turn and no mirror, at the bone's size: for labels and bars that must stay readable. |
| `scale` | `true` | The follower keeps its own size and no shear, but turns and mirrors with the bone. |

With both false the follower takes the bone's place only.

A follower is ended by disposing it; the display then stops placing it. Disposing the display disposes its followers. What the caller added to a follower is disposed with it, as with any container, unless a Scope of the caller's own owns it: such a node is detached and stays the caller's. Removing a follower from `display.node` in any other way is a change of the display's topology, and the next drawing is refused with `SPINE_DISPLAY_TOPOLOGY_CHANGED`, as for the skeleton's own meshes. The follower's `x`, `y`, `rotation`, scale and skew are overwritten at every drawing; place children inside it rather than moving it.

Limits and refusals: at most 32 followers at a time (`SPINE_DISPLAY_FOLLOWER_LIMIT`); a name that is not a bone of the asset is `SPINE_DISPLAY_BONE_INVALID`; options are own boolean data fields only, and a getter, proxy or other key is `SPINE_DISPLAY_OPTIONS_INVALID`; a disposed display refuses with `SPINE_DISPLAY_DISPOSED`. A follower is placed in the same commit as the drawing, so a refused drawing leaves followers where they were. Followers sit above every slot; placing one between two slots of the draw order is not offered. The display a RESET slot makes for a new asset version has no followers of its own.

## Culling

```js
display.setCullView({x: 0, y: 0, width: 640, height: 360}, 64);
engine.clock.onTick(scope, tick => { player.advance(tick); });   // unchanged
display.setCullView(undefined);                                  // culling off again
```

Culling is off until a view is set. The view is a rectangle of the stage in stage units — normally the area the host draws, `{x: 0, y: 0, width, height}` of the frame — and `margin` widens it on every side. With a view set, every `advance` first asks whether the display can be seen. It cannot when:

- `display.node`, or a container above it, has `visible` false;
- the node is not on a Stage; or
- the extent of the last drawing, carried to the stage through every transform above it, misses the widened view. A `Camera2D` places the world container, so a camera that looks away is taken into account without being named.

While the display cannot be seen, an advance with no queued command takes its tick — `tickId` and the clock time move on, so later ticks keep their order — and changes nothing else: animation time stands still, no event is delivered, nothing is drawn and the revision stays. An advance with queued commands applies them with no time, as a paused advance does, and draws, so a `setTransform` that brings the skeleton back is seen and judged at the next tick. When the display can be seen again, playback resumes from where it stood: culling freezes an unseen skeleton and does not catch it up. `getStatus().culled` reports whether the last advance found the display out of view.

Use culling for skeletons whose time does not matter while they are unseen, such as crowds and background loops. Leave it off for one whose events or completion drive the game, since a culled skeleton delivers neither.

The judgement uses the drawing last made. An animation that would carry the skeleton into view by its own motion does not while it is culled: widen the margin by the reach of that motion, or leave culling off. A drawing with nothing in it, every attachment hidden, is never culled, since there is nothing to judge by. What is added to followers is not part of the extent. The extent is measured while the geometry is converted; the test itself transforms four points and walks up to the stage once per advance.

A view must be an object of own data fields `x`, `y`, `width` and `height`, finite, with positive width and height and every value within ±10⁹; `margin` is from 0 to 10⁹. Anything else is `SPINE_DISPLAY_CULL_VIEW_INVALID`; a disposed display refuses with `SPINE_DISPLAY_DISPOSED`.

## Review against defect classes found elsewhere

LayaAir's public release notes for 3.4.0 to 3.4.3 (June to November 2026) list Spine problems fixed in that engine. Each class was checked against this runtime's own code and behaviour; no other engine's source was read. `packages/spine/test/lifecycle-regressions.test.mjs` keeps each handled case as a regression through the public entries, and `packages/spine/test/follow-and-cull.test.mjs` covers the two additions.

| Class of defect | Outcome here | Why |
| --- | --- | --- |
| A skin change, external skins included, loses progress, queued entries, other tracks or mixing; repeats events; waits while paused; disturbs instances sharing a template | Handled | A skin command applies a private Core skin and resets slots to setup before the animation state is evaluated, at the next explicit tick, paused or not; tracks and the event queue are not touched, and setup skins are not modified. Skins from another asset are not supported: `setSkin` and `setSkins` take this asset's names. |
| Changing the source leaves stale renderer references; disposing an instance with no source throws | Handled | An instance is made from one asset and keeps it; a new version goes through the RESET slot, which retires the owned predecessor's display and player. Disposal in any order drops the renderer, materials and bindings, and an instance cannot exist without an asset. |
| A finished non-looping animation does not stay on its last frame | Handled | Core holds the last frame; finite plays keep the final endpoint, as documented. |
| Moving the node does not redraw when nothing plays or after a stop | Handled | The node is part of the retained display tree, so each frame takes its transform; `setTransform` applies at the next tick without an animation. |
| Bounds ignore the template's offsets, so effect regions are wrong | Handled | Bounds are measured from the drawn geometry, which includes the skeleton's place and every bone offset. |
| Zero-opacity slots, premultiplied alpha or rotation are wrong in one render path | Handled | Core leaves transparent slots out; premultiplied pages are drawn from a straight copy; y is flipped once, so a turn looks as it does in Spine. WebGL2 and WebGPU draw the same frame. |
| A node attached to a bone follows it with the wrong y | Was missing | There was no way to attach a node; the snapshot keeps Spine's y-up convention. Bone followers above place nodes with the drawing's flip. |
| Reset leaves render or animation state behind | Handled | The RESET slot starts a fresh player and display; a seek rebuilds playback on a new skeleton and discards the old one. |
| A mix interrupted by a new transition pops | Handled | Core continues an interrupted mix from the pose it reached; the regression checks continuity at each interruption. |
| Animation culling | Was missing | Playback moved only when the caller advanced it, with no test of whether it could be seen. Culling above adds that test. |

## Verification

On 2026-12-09, Windows 11 x64, Node 26.7.0:

- All 253 `packages/spine/test` cases passed, among them 13 follower and culling cases and 8 regression cases, with the strict type consumer covering the new methods and type.
- `node tools/verify-spine-rendering.mjs` with installed Edge 158.0.4370.61 and Playwright 1.62.1 passed 25 positive pixel cases and rejected 11 wrong controls on each of WebGL2 and WebGPU. New cases: a follower on a moved bone, a follower on a turned bone and a culled display; new controls place a follower without the y flip, keep a turned follower upright and expect a culled display to have moved. Pixel tolerance stays at two RGBA code values.
- The Spine example pages' own collectors were run in the same environment; their outcome is recorded in `verification/devices/spine-follow-and-cull-20261209.json`.

Not established: a person playing on a phone or other device, Safari and Firefox, and any measured saving of time from culling. The fixtures remain original programmatic content, not licensed Editor exports. The Spine Core dependency, its licence and its attribution are unchanged.
