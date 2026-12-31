# Indirect light: rooms that are dark inside and take the colour of their walls

English | [简体中文](../../Cns/docs/world3d-indirect-light.md)

A [World3D scene](world3d.md) lights every shaded surface with the same ambient light, so the inside of a house is as bright as its yard. `scene.indirectLight` replaces that with light that knows its place: probes that tell how much of the sky each corner sees and what the surfaces around it send back, and pictures of rooms that polished surfaces show. A scene without it draws with the same shaders as before.

```js
import { IndirectLight3D, LightProbeVolume3D, ReflectionProbe3D, startLightProbeBake3D } from '@egret/engine/world3d';
import { bakeInBackground3D } from '@egret/engine/webgpu/world3d';

const house = new LightProbeVolume3D({ min: [-5, 0, -3], max: [5, 3, 3], spacing: 0.5 });
const light = new IndirectLight3D();
light.volumes.push(house);
light.reflectionProbes.push(new ReflectionProbe3D({ min: [-5, 0, -3], max: [-0.1, 3, 3] }));
scene.indirectLight = light;
await bakeInBackground3D(startLightProbeBake3D(house, scene, { suns: sunPath }));
```

The light of a baked volume fades in over 20 frames. [The example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/indirect-light.mjs) is a small house with a switch for each part.

## Light probes

A `LightProbeVolume3D` is a box with a grid of probes. Take in the walls and the floor. A `spacing` of about half the width of a doorway works well indoors, and 1.5 to 3 metres outdoors. Where volumes overlap, the first in `light.volumes` is used, so put fine ones first. `yaw` lines a grid up with a building: a house set across its grid needs walls four times as thick to keep light out.

`startLightProbeBake3D` follows rays from each probe. It returns a `BakeTask3D`: `finish()` does all of it at once, `step(milliseconds, now)` a part, and `bakeInBackground3D` 1.6 milliseconds in each frame. Nothing is drawn differently until it is done.

| Option | What it is for |
| --- | --- |
| `suns` | Directions toward the sun to bake for. Give a few along the path the sun really takes; the 15 default directions cover the whole sky, and blending two far apart can put a faint patch of sunlight where none falls |
| `rays` | 128 by default, at most 1,024. The time grows with them. A dim room lit only by a small patch of sunlight shows soft blotches with few rays; use 1,024 for such rooms |
| `filter`, `layerMask` | What to leave out: doors, what moves, thin leaves, and props smaller than the distance between probes. A probe that falls inside a small prop is trusted on one side of it only, which shows as an edge. Skinned and see-through meshes are always left out. A `Lod3D` and a terrain are baked at their finest level, wherever the camera is; `MassInstances3D` with its coarsest model, at each instance |
| `albedo` | The colour a material sends back. The engine reads pixels it holds itself; `pictureAlbedo3D` reads pictures the browser decoded |

`house.toBytes()` gives a file, and `LightProbeVolume3D.fromBytes(bytes)` a volume that needs no bake. A probe takes 136 bytes there and 24 more for each sun direction.

## Day and night

The bake keeps the sky and each sun direction apart, so nothing has to be baked again when they change. The probes take the sky from the scene's environment, ambient and hemisphere lights, and the sun from its directional lights. When these change, `light.probesPerFrame` probes are lit anew each frame, 4,096 by default. A sun that sinks below the horizon takes its light out of the probes, unless a direction down there was baked for. Point and spot lights are not in the probes; they light surfaces directly as always.

The sky must be readable. `light.skyKnown` is `false` when the environment is a picture that only the browser holds; the probes then do without its light. Make the environment as below, or set `light.skyLight`, a `SkyLight3D`.

## A sky brighter than white

`createHdrCubeTexture3D(parseRgbe3D(bytes), { size: 256 })` turns a panorama, here an `.hdr` file, into an environment in half floats, with a level for each roughness already blurred. Reflections then keep the brightness of the sun and of lamps, where eight bits stop at white. When a directional light stands for the sun, pass `maxValue: 8`, or its disc lights the scene a second time. `startHdrCubeTexture3D` does the same in steps. It works in both backends, and it needs no `indirectLight`.

## Reflection probes

A `ReflectionProbe3D` takes a picture of its room from the middle of its box, or from `position`, and bends it to the walls, so that a window is reflected where it stands. Put `min` and `max` on the inner faces of the walls. Up to 16 may be in the list. Where boxes overlap, the higher `priority` goes first, then the smaller box; `fade` is the distance over which one gives way to the next.

The renderer draws one side of one picture in a frame, or `light.facesPerFrame`, and then rests. A picture has six sides. It grows brighter or darker with the light around the probe, but keeps its content: call `probe.touch()` after furniture has moved or when the sun has gone on far enough to matter. The new picture is begun once every light probe has followed the sun, and the old one shows until it is whole; touch it less often than that takes, not every frame. A room that only point or spot lights reach keeps the brightness its picture was taken with. In a room that daylight reaches as well, the light of lamps in the picture fades with the day, so touch the probe at dusk and after a lamp is switched. `light.picturesLeft` tells how many are missing. `layerMask` leaves things out of the picture.

`light.pictureSize` is the edge of a side, 128 by default. A picture then takes 1 MB, and four times as much for each doubling.

## Switching it off and on

`light.enabled = false` draws the scene's plain ambient light and keeps what was baked and taken. The shaders stay the same, so nothing is compiled in either direction. Set `scene.indirectLight` while the scene loads and use `enabled` in play. Taking the light out of the scene brings back the pipelines the scene had without it, and the memory on the graphics card is released after 1,800 further views.

`renderer.info.features.indirectLight` is `active` while it adds light, and `unavailable` in WebGL2, which keeps the plain ambient light. A packaged native game does the same and reports `light-probes-as-ambient`. Bake while packing the game, not in it: `bakeInBackground3D` is not there.

## What it costs

The probes are read in the fragment shader of every lit surface, so the cost follows the number of pixels. On an Apple M4 Pro, the example's red room at 1920 × 1080 takes about 0.5 milliseconds of graphics time with the plain ambient light, 1.0 with probes and 1.1 with reflection probes too; at 2560 × 1440 it is 0.95, 1.8 and 2.0. A laptop's RTX 5090 held to 55 of its 175 watts takes 0.5 there without the probes and 2.5 with both kinds. Drawing with a smaller `postProcess.renderScale` saves the most. `probesPerFrame` and `facesPerFrame` spread the work of a change over more frames; neither changes a picture at rest.

The volume above has 3,105 probes, and its bake is 0.75 seconds of work on an Apple M4 Pro, or 4.0 seconds with 1,024 rays. Lighting 4,096 probes anew takes 0.4 milliseconds there. The first picture lights up to 32,768 probes at once.

## Limits

- Up to 8 volumes and 262,144 probes in a scene. A probe takes 64 bytes on the graphics card, and about 550 in main memory with the 15 suns of a bake without `suns`; `volume.byteLength` tells.
- Light comes through a wall thinner than about a tenth of the spacing, or thinner than 0.4 of it where the wall runs across the grid; there it shows first along the corners of the room. Turn the volume with `yaw`, thicken the wall in a stand-in mesh for the bake, or space the probes closer.
- A probe holds light in broad strokes. Small patches of sunlight do not show at their exact place in what they send back, and a wall close to a brightly lit block can come out too bright over one spacing. Space the probes closer there; for contact shadows use ambient occlusion.
- Surfaces with a light map or without shading keep their own light. `material.environmentIntensity` still scales the sky's part and all reflections.
- `serializeScene3D` leaves it out and says so in `skipped`. Save the volumes with `toBytes()`.
