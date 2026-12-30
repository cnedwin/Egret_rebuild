# World3D characters: skin, hair, eyes and silk

English | [简体中文](../../Cns/docs/world3d-characters.md)

[World3D](world3d.md) has four materials for people seen from near by: skin that light goes into, hair of cards, eyes under a cornea, and silk. Each goes from a look lit as in life to a painted one by one number, `stylization`. They suit the main characters of large, realistic open worlds; a figure of a few pixels does as well with a standard material. Nothing changes in scenes that use none of them.

## In short

```js
import {
  createCharacterHead3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createSilkMaterial3D,
  createSkinMaterial3D
} from '@egret/engine/world3d';

const face = createSkinMaterial3D({ map: skin, normalMap: pores, roughness: 0.48, thickness: 0.04, curvature: 200, thicknessMap, faceShadowMap });
const hair = createHairMaterial3D({ map: strands, strandMap });
const eyes = createEyeMaterial3D({ map: iris });
const robe = createSilkMaterial3D({ map: pattern, side: 'double' });

const head = createCharacterHead3D(bones.head, { materials: [face, hair, eyes] });
// `mixers` of `show` would move the head after this, so advance the animation here.
app.show(scene, camera, {
  onUpdate: dt => {
    mixer.update(dt);
    head.update(); // after the animation, before the scene is drawn
  }
});

for (const material of [face, hair, eyes, robe]) material.stylization = 0.6;
```

A material goes on a `Mesh3D` like any other, with skeletons, morph targets and shadows. All fields of a standard material work: `color`, `map`, `normalMap`, `roughness`, `occlusionMap` and the rest. What is special to a kind is given to its factory and changed by `material.set(name, value)`, read by `material.get(name)`, and swapped by `material.setMap(name, texture)`. `set` makes no garbage, so it may run every frame. A wrong name or a value out of range throws `WORLD3D_INPUT_INVALID` and says what is allowed.

## From life to painted

`stylization` is 0 unless given. In between, both looks blend without a jump. At 1 the light falls in two tones, the shade takes a tint, a thin line is drawn where the surface turns away, and the lit edge glows.

| Name | What it does | Default for skin |
| --- | --- | --- |
| `shadowColor` | Tint of the shade | `[1, 0.8, 0.8]` |
| `shadowEdge` | How much light a spot needs to count as lit | 0.42 |
| `shadowSoftness` | Half the width of the border between the tones | 0.06 |
| `contour`, `contourColor` | The drawn line | 0.35 |
| `rim`, `rimWidth`, `rimColor` | The light along the edge | 0.35, 0.3 |

None of these shows at `stylization: 0`. Give all materials of a person the same number, or a painted face will sit on a lifelike neck.

## Skin

Light spreads `scatterDistance` metres under the surface, red the farthest, which softens the border of the shade where the surface is bent. `curvature` is 1 over the radius of the surface in metres: about 10 for a chest, 60 for an arm, 130 for a finger. `thickness` in metres lets light from behind through ears and fingers; 0, the default, lets none. One `thicknessMap` varies both: red times `thickness`, green times `curvature`. All lengths are in metres, so scale them if your scene uses another unit.

`faceShadowMap` replaces the drawn shade of a face by one an artist controls. Red holds, for each spot, how far a level light may go round toward the head's own +X before the spot is dark, as (1 − cos angle) / 2; green is the same toward −X; blue is where the map holds. It takes over as `stylization` grows and needs a `createCharacterHead3D`. A light straight above or below the head comes from no side, and there the map gives way to the drawn shade.

## Hair

Hair is made of cards with strands on them, cut by the alpha of `map`. The strands run along v of the texture coordinates, or as `directionMap` says. **Give the geometry tangents**, or the triangles show in the highlights. There are two highlights, one white and one in the colour of the hair, whose strength is `secondary`: the 0.3 it starts with is that of real strands. Light from behind makes the rim glow.

`strandMap` breaks up the highlights: red moves them from strand to strand, 0.5 leaving them, and green is how open a strand lies. `flatten` lights the whole head as one ball, which hides the cards; it needs a `createCharacterHead3D`.

The edges are thinned in one of two ways, chosen by itself:

- Without temporal anti-aliasing, the alpha is spread over the four samples of each pixel. Keep `antialias` or `postProcess.msaa` on.
- With temporal anti-aliasing, a fine grain that changes with every frame takes the edge pixels, and the gathered frames turn it into soft hair. `dither: true` draws a still grain without it, which is only of use with a filter of your own.

Shadows keep a clean cut in both.

## Eyes

The material expects an eyeball, a sphere of its own for each eye, with the iris on `map` at `irisX`, `irisY` with the radius `irisRadius`, in texture coordinates. The cornea bends the view onto an iris that lies deeper, so the pupil moves as the head turns. `pupil` widens it, `limbus` is the dark ring, `caustic` the light gathered across from the lamp, `lidShadow` the shade of the lid, and `catchlight` two small mirrored windows that keep an eye alive in dim places.

## Silk

Highlights are drawn out across the threads by `anisotropy`, at the angle `threadAngle`, on top of a soft `sheen`. `secondColor` with `changeable` gives cloth of two colours that shifts with the view. `luster` is how strongly the threads mirror, and `translucency` lets light through gauze. `threadMap` turns the threads by its red and green, and its blue scales the sheen and the luster, so embroidery can shine by itself. Geometry without tangents works as well.

## One head for each person

`createCharacterHead3D(object, { materials, center, forward, up })` tells the materials where the head is and how it faces. `object` is the head's bone or mesh; `center` is the middle of the head and `forward` where the face looks, both in the space of `object`. Call `update()` once per frame after the pose. A material belongs to one head, so call `material.clone()` for the next person. Clones share textures and programs.

## Switching off, and where it is missing

`material.enabled = false` draws the standard material beneath and keeps every setting. The first change makes another program: call `renderer.preparePipelines(scene, camera)` in each state while loading to avoid a hitch.

The shading itself runs on WebGPU. WebGL2, and packaged games that draw natively, show the standard material beneath with the same colours, maps, roughness and sheen, without scattering, painted looks or light through hair. Look at `renderer.info.features` after a frame: `characterSkin`, `characterHair`, `characterEye` and `characterSilk` say `active` or `unavailable`. Games that must look alike everywhere can use [toon materials](world3d.md#stylized-and-custom-materials), which both backends draw.

`disposeSubtree3D` frees the textures in `material.maps` along with the others. Saved scenes do not store what is special to these materials; make them again in code after loading.

## Shadows from close by

A shadow map's `bias` is a share of its depth. With a sun set up for hundreds of metres, that share is thicker than a head, and light from behind comes out at the forehead. For a close-up, bring `shadow.far` down to a few metres and `shadow.cascadeDistance` to what the camera sees:

```js
Object.assign(sun.shadow, { far: 3, cascadeDistance: 2.5, bias: 0.0004, normalBias: 0.003 });
```

## Cost

GPU time of all passes together on an Apple M4 Pro, WebGPU, the scene drawn at the canvas size, medians of 40 to 60 frames, two or three runs. Compare the columns; as passes overlap, they are not the time of a frame.

| Scene of the example | Canvas | Standard materials | Character materials | Difference |
| --- | --- | --- | --- | --- |
| One person, half the screen | 2560 × 1440 | 2.2 to 2.4 ms | 2.8 to 2.9 ms | 0.5 to 0.7 ms |
| Twelve people | 2560 × 1440 | 3.0 ms | 3.5 ms | 0.5 ms |
| One person, half the screen | 1920 × 1080 | 2.0 ms | 2.4 ms | 0.4 to 0.5 ms |
| Twelve people | 1920 × 1080 | 2.6 to 2.7 ms | 3.0 ms | 0.3 to 0.4 ms |

Switched on alone for one person at 2560 × 1440, skin adds about 0.3 ms, hair and silk 0.2 ms each and the eyes 0.1 ms, with an error of 0.07 ms; together they add less than that sum. The painted look costs the same as the lifelike one. The more of the screen people cover, the more it takes.

Skin with `thickness`, and hair, look at the sun's shadow a second time where they are in shade. Cards of hair lie over each other, so people farther away need fewer of them.

## See it

`examples/open-world/characters.mjs` has one person who fills half the screen and a scene of twelve, each with 256 bones and four of them for a point. Its switches turn the materials on and off, paint them, put the light behind, and show five steps of `stylization` side by side. All its shapes and textures are made in code.

## What it was not checked on

The numbers above come from one Apple M4 Pro with Microsoft Edge. Windows graphics cards, phones, Safari and Firefox were not tried. The bend of the view in the eye was not compared with a ray-traced picture.
