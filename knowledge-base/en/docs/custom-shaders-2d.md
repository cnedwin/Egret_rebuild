# Custom 2D shaders

English | [简体中文](../../Cns/docs/custom-shaders-2d.md)

`@egret/engine/shader2d` gives 2D objects materials and filters of your own, written as one function in the [2D shader language](shader-language-2d.md). It is an optional entry: a game that does not import it loads none of it, and the part that reads and translates a source loads with the first source that needs it.

```js
import { createShader2D, createShaderMaterial2D } from '@egret/engine/shader2d';

const dissolve = createShader2D({
  name: 'dissolve',
  uniforms: { progress: { type: 'float', value: 0, min: 0, max: 1 } },
  textures: { noise: { kind: 'data', wrap: 'repeat' } },
  fragment: `vec4 customFragment(vec4 color, vec2 uv) {
    return texture(noise, uv).r < progress ? vec4(0.0) : color;
  }`
});
enemy.material = createShaderMaterial2D(scope, { shader: dissolve, textures: { noise: noiseLease } });
enemy.setShaderParameter('progress', 0.4);
```

Thirteen finished effects, a table of when a shader is right, and repairs are in [2D shader effects](shader-effects-2d.md).

## Which one to use

| | Runs on | Costs |
| --- | --- | --- |
| `DisplayObject.material` | Every picture, shape and text in the object, as it is drawn | No group. Neighbours with the same material and page share a draw call, whatever values each has |
| `DisplayObject.filters` | The finished picture of the object with its children, up to four in order | One effect group, unless a single simple filter is on a single picture |
| `CustomFilter` in `filters` | The same, with a source written for Egret 5 | The same |

A filter runs before `renderEffect` of the same object. The object's `alpha` fades what the filters made.

## Shaders

`createShader2D(options)` checks the declarations at once and throws an `EgretError` with `SHADER2D_INPUT_INVALID`, whose `cause.field` names the field. The source is read a moment later. Until it is ready, and if it has a mistake, objects are drawn without the shader.

| Field | Meaning |
| --- | --- |
| `name` | A name for messages, 1 to 64 characters |
| `fragment`, `vertex` | `customFragment`, `customVertex`, or both |
| `uniforms` | Up to 16 slots of four numbers: `{ type, value, min?, max?, step?, label? }`. Types are `float`, `vec2`, `vec3`, `vec4` and `color` |
| `textures` | Up to four extra pictures: `{ kind, wrap, filter }`. `kind: 'color'`, the default, is a picture; `kind: 'data'` holds numbers such as noise or normals and is read as it is stored |
| `alpha` | `'straight'`, the default, or `'premultiplied'` |
| `reach` | With `vertex`, required: how far in units of the object a corner moves at most, 0 to 4096 |
| `grid` | With `vertex`: columns and rows a picture is divided into, 1 to 64 each. `[1, 1]` moves its four corners alone |
| `compiled` | Texts that `compileShader2D` made when the game was built |

The result has `state` (`compiling`, `ready`, `failed`), `ready`, a promise that never rejects and gives a report, and `messages`. Each message has `part`, `line`, `column`, `length`, `code`, `text` and `fix`, in the language of `setErrorLanguage`. A refusal by a driver has the code `DRIVER` and the line of your source. The first frame that needs a failed shader also tells `SHADER2D_COMPILE_FAILED`, once: to `onWarning` of a game made by `play` or `createBrowserGame`, with the name, the line, the column and the fix in its `message`, and to `onDiagnostic` of an Engine made by `createEngine`.

`replaceSource({ fragment, vertex })` changes the functions while the game runs. The old program stays until every Host that drew it has compiled the new one, and stays for good when the new one fails. When several are asked for in a row, the newest that is right is used. Declarations cannot change this way.

`compileShader2D(options)` gives plain data that can be written as JSON. `createShader2D({ ...options, compiled })` is then ready at once and loads no translator. Data of another source is left aside.

## Materials and filters

`createShaderMaterial2D(scope, { shader, uniforms, textures })` and `createShaderFilter2D(scope, { shader, uniforms, textures, padding })` end with their scope, or with `dispose()`.

- `uniforms` holds the values, read and written by name. A value of a wrong type or an unknown name throws `SHADER2D_PARAMETER_INVALID`.
- `setTexture(name, picture)` changes an extra picture. It takes a lease, a texture or image data, always a whole picture and not a part of an atlas. When the lease of the picture ends, or the material does, its objects are drawn without the shader.
- `padding` of a filter is 0 to 256 units of the object by which the picture is larger on each side. Give it when the filter draws outside the object, as a glow or a wave does.

**Where a value comes from.** An object is drawn with the nearest material on the way up. The values are those of the material, then those that `setShaderParameter` gave to each object from the one with the material down to this one, the nearest last. `setShaderParameter(name, undefined)` takes a value back. A name the material does not have is refused while the object is under a material, and otherwise left aside.

Changing a value redraws the frame and nothing else: no geometry is computed again. A row of values takes 16 bytes for each slot, and rows of a draw call fit in 16 KiB: 1,000 sprites of one atlas with one `vec4` each are one draw call, with four each four.

A game drawn on demand goes on drawing while its clock runs and an object that reads `time` is on the stage, or while a field of a `CustomFilter` changes. A paused game holds its clock: the picture stays the same, and nothing is drawn until something changes. Engine 7.6.0 and earlier went on drawing in a pause as well.

`prepareShaders2D(game, [material, filter])` has the Host compile before a scene is shown, and settles with a report for each. A material is then ready for every blend mode. Give it all shaders of a scene in one call: on WebGL2 the driver gets several at once while something waits for them, which takes less time than one after another. On WebGL2 each new program is also drawn with once where nobody sees it before it counts as ready, because many drivers finish a program only at its first draw: on one Mac, 24 programs held the first frame of a scene for a second and a half before, and the same scene now takes about 0.14 seconds for it. The work itself remains, so show the scene only once `prepareShaders2D` has settled. Without it, a shader is compiled for what the first frame with it draws, and its objects are plain until that is done. A Host without custom shaders rejects it with `SHADER2D_UNSUPPORTED`.

**What `screen` holds.** A shader that reads `screen` sees everything drawn before its object, in the same group: the frame, or the picture of the innermost group with an effect around it. A filter sees what is behind its own group. A 2D overlay of World3D is a canvas of its own: its shaders see the overlay and not the 3D picture. The Host copies what was drawn only for such shaders, and only the part drawn since the last copy. Objects that read `screen` one right after another share a copy, so one does not see the next through itself. A frame makes at most 16 copies; after that an object reads the last copy of its group, and what it shows may lack something or be black. The frame is still drawn, and `onWarning` is told of it once, as `FRAME_SHADER_BUDGET` (a Host used by itself tells `onDiagnostic`). Put the objects that read `screen` one right after another, with nothing else drawn between them, or draw them under one filter. `game.host.getSharedStatus?.().resources.shaders` tells how many copies there were (`screenCopies`) and how often an older one was read (`screenCopiesSkipped`), with the counts of compiled programs, of those being compiled and of refused shaders.

## Egret 5 filters

`new CustomFilter(vertexSource, fragmentSource, uniforms)` takes the sources of Egret 5: `precision`, `varying`, `texture2D`, `gl_FragColor`, `vTextureCoord`, `uSampler`, `vColor` and `uTextureSize`. The vertex source may be empty. One that moves corners is refused, with a message that shows the way to `customVertex`.

`uniforms` stays the object you gave. Its values are read for every frame, also fields deep inside, so tweens on `filter.uniforms.center` work as before. A uniform with no value or a wrong one is 0.

What the source sees follows Egret 5:

- One bitmap alone, with one filter and no `padding`, is coloured as it is drawn. `vTextureCoord` then counts over the whole image, downwards, and `uTextureSize` is the size of that image. For a piece of an atlas, 0 to 1 is the atlas and not the piece. A `createTextureView`, as packers make, counts as an image of its own.
- Anything else, a container, a shape, several filters or `padding`, becomes one picture first. `vTextureCoord` runs from 0 to 1 over that picture, upwards.
- Past an edge the last pixels go on. Between pixels the stored colours are mixed, not light. A material with `filter: 'nearest'` keeps hard dots.

Text and meshes on their own count from 0 to 1 over their own picture. The language guide lists [what cannot come over](shader-language-2d.md).

## Limits

- A frame has at most 1,024 combinations of a shader and its extra pictures. A game does not draw a frame with more, tells `FRAME_SHADER_BUDGET` to `onWarning` once and goes on.
- Filters are effect groups: at most 32 in a frame and four deep, and the Host needs `effects: true`.
- What a filter made is put on what is behind it the ordinary way. The `blendMode` of the object and of what is in it works inside the group: `add` adds nothing to what is behind, and an object with `multiply` or `erase` alone in its group shows nothing.
- A filter reads the picture of its object with the `padding`. Give a `padding` also when it reads beyond the edge of the canvas.
- In a game that mixes colors as light (`linear-srgb`), a premultiplied color above its alpha is not kept from one filter to the next.
- A layer that is kept, such as a static layer, takes no shader that reads `time` or `screen`, and no filter group. It is drawn once, so `update` waits until the shaders are compiled and, after a lost context or device, until each that may be the cause has been tried. A frame captured while a source was still being read is refused with `WEBGL2_LAYER_NOT_READY` or `WEBGPU_LAYER_NOT_READY`: await `shader.ready`, then capture.
- Corners that move are not found by touch: hit testing uses the object without its shader.

## Frames and Hosts

This part is for writers of Hosts. A captured frame has `shaders`, `shaderUses` and `shaderRows` together, or none of them, and `time` when a shader reads it. `shadersReading` says that something is in the frame without its shader, whose source was still being read.

- `shaders[i]` is a `SharedShader2D`: `text(target, part)` gives the program for `glsl`, `wgsl` or `msl`, `report(host, finding)` takes a refusal and `compiled(host)` a success.
- `shaderUses[u]` is a shader with the pages of its extra pictures. A page with `encoding: 'data'` is not decoded.
- A shader with `replaces` takes the place of the one with that `id`, and is compiled for the same kinds of draws before it is used.
- A draw has `shader: { use, row, local }`: the first of its vectors in `shaderRows`, and the way from a unit of the frame to the node with the material.
- An effect has `shaders`: filters in order, each also with its `padding`.

A Host that does not know these fields draws the frame without them. One that does implements `prepareShaders2D(shaders)`, and draws an object the ordinary way while its program is compiled or after it was refused. It never compiles within a frame, compiles again after its device was lost and restored, and turns off a shader that loses the device with its first frame. When several drew for the first time it tries them one after another. A browser also takes a context for reasons of its own, sometimes twice in a row, so one loss is enough only when the frame had held the device for a second and a half, as a loop without an end does. Otherwise the shader is turned off when it is the only possible cause for the second time, and a first frame that was done in between clears it. A device lost within two seconds of a first frame counts in the same way. On WebGL2 a device lost while several were being compiled gets them one at a time, and one of them is turned off by the same rule.
