# Model library

English | [简体中文](README.zh-CN.md)

Twenty-four models made in code with distance fields, each checked by looking at it from four sides: animals, people, buildings, plants and props. They are starting points. To make a model for a game, copy the nearest one, change its proportions, colours and parts, and look at it again. The comment at the top of each file says what parts it is made of and why.

## Run

Use Node.js 26.7.0 and pnpm 11.25.0 from the repository root:

    pnpm setup:dev
    pnpm example:browser

Open `http://127.0.0.1:4173/examples/models/index.html`. The gallery loads 22 static meshes from one GLB and builds the fox and villager with their live animation rigs. Models are grouped by kind. Drag to turn the view; tick "true sizes" to see them at their real sizes in metres.

## The models

| Kind | Models |
| --- | --- |
| Animals | fox, cat, dog, rabbit, chick, fish |
| People | villager, knight |
| Buildings | cottage, well, watchtower, pagoda |
| Plants | tree, pine, bush, flower, mushroom, cactus |
| Props | barrel, crate, chest, lantern, rock, signpost |

Every model stands on y = 0, faces +z (as a glTF model does), is centred on x and is in metres. Each module exports `about` (`name`, `zh`, `kind`), `meshOptions` for `createSdfGeometry3D`, and a default function that makes the shape from the exports of `@egret/engine/world3d`:

```js
import * as W from '@egret/engine/world3d';
import fox, { meshOptions } from './fox.mjs';

const mesh = new W.Mesh3D(W.createSdfGeometry3D(fox(W), meshOptions), W.createStandardMaterial3D({ vertexColors: true }));
```

In a `play3d` game, pass `Egret` for `W`.

The villager and the fox also export `rig(W)`: the model skinned to bones with `createSdfRig3D`, with clips in `rig.clips` (a walk and an idle; a trot and an idle). The gallery plays the first. Call `rig.play(rig.clips.walk)` and `rig.update(seconds)` each frame.

## Change one and look at it

    node tools/model-preview.mjs <absolute Playwright index.mjs> examples/models/fox.mjs fox.png

draws the model from four sides into `fox.png` and prints its triangles, size and the time it took to make.

## What making them taught

- Paint a gradient on the part it belongs to before joining parts: a belly gradient painted on a whole animal paints its legs too.
- Eyes, noses, buttons and trims go in their own union with a `smooth` of a few millimetres, or they melt into what they sit on and their colour smears.
- A part must be at least two grid cells thick: at the default 64 cells along a 6 m tower a cell is about 10 cm, and a flagpole thinner than that vanishes. Raise `resolution` or thicken the part.
- A rounded lathe, a shell or a rounded box reaches its rounding beyond the shape: start profiles at that height, or the model sinks below the ground.
- Where one coloured part sinks into another, the line where it comes out is ragged: end it above, or let it sit on the surface.
- `edges` lights every place the surface turns sharply: good on boxes, barrels and armour, too much on a displaced rock.
- Every part must touch the next: a tail that floats a centimetre off the back, a door slab loose in its opening, a well whose cut stops short of its lid all make a second piece. The model preview lists the pieces in its `notes`, and the library's test holds every model to one.
- `sharp: true` for things that really are hard (the crate, the chest, the cottage, the signpost): corners stay corners and faces stay flat.

A model that exports `surface` (for example `{ surface: 'wood', strength: 0.4 }`) is drawn with `createSurfaceMaterial3D(surface)`: wood grain, plaster or stone between its vertices. A baked .glb keeps the mesh and its colours, not the surface: give the loaded mesh the same material.

`node tools/bake-models.mjs examples/models <new folder>` writes every model as a .glb, to be loaded in milliseconds. The fox and the villager are written as their rigs, with bones, skin and clips: play `asset.animations` with an `AnimationMixer3D` on `asset.scene`. `lost` in the report names whatever of a model a .glb could not hold.

After changing a static model or its meshing options, run `node tools/bake-models.mjs --gallery` from the repository root and commit the updated `static-models.glb`. The model library tests compare the positions, normals, colours, indices and bounds against the source meshes. The gallery applies each model’s original material. If the pack is unavailable, it builds the meshes from their source modules.
