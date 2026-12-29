# 2D shader effects

English | [简体中文](../../Cns/docs/shader-effects-2d.md)

This page helps you decide whether an effect needs a shader, gives you thirteen that are ready to use, and shows how to write, check and repair your own. The interface is described in [Custom 2D shaders](custom-shaders-2d.md) and the language in [The 2D shader language](shader-language-2d.md).

## Does it need a shader?

Start here. A shader costs nothing on the parts of a game that do not use it, but a tint or a particle system is less to write and to look after.

| You want | Use | Why |
| --- | --- | --- |
| A figure flashes white when hit | Shader, material: `hit-flash` | It fades and keeps the drawn lines, and a thousand figures share two draw calls. For a flat color that is only on or off, a [two-color tint](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/render/two-colour-tints.txt) needs no source. |
| Light runs along a weapon | Shader, material: `weapon-shine` | One picture and one function. A sequence of frames would repeat the whole weapon in every frame. |
| Something burns | Shader, filter: `burning`; particles for sparks and smoke | The flames follow the outline of whatever burns. Sparks fly away from it, and that is what particles do. |
| A figure freezes | Shader, material: `freeze` | The ice grows over any figure in any pose, without a second set of art. |
| A figure dissolves | Shader, material: `dissolve` | The edge glows while it eats the picture. For a plain fade, tween `alpha`. |
| A still outline, glow or drop shadow | `renderEffect` with `outline` or `glow` | It is built in and costs less. |
| An outline that flows or changes color | Shader, filter: `outline` | The built-in one has a single color. |
| Ripples on water | Shader, material: `water` | Moving pixels on the CPU every frame uploads the whole picture again. |
| Water that bends and mirrors the scene | Shader, material that reads `screen`: `water` | Only a shader sees what is already drawn. |
| Heat haze | Shader, material that reads `screen`: `heat-haze` | The same reason. |
| An energy shield | Shader, material: `energy-shield` | The place of a hit and the wave from it are two parameters. |
| A portal | Shader, material: `portal` | It shows a second picture through a moving ring. |
| A torch or a lamp in the dark | Shader, material with a normal map: `normal-light`; blend mode `add` for a plain pool of light | A bright spot drawn with `add` is flat. With a normal map the light has a direction. |
| Grass and trees in the wind | Shader, vertex function: `wind` | The device moves the corners. Hundreds of plants cost no JavaScript. |
| A button that asks to be pressed | Shader, material: `ui-shine` | One band crosses the frame, the icon and the words together. |
| Grey, darker or tinted pictures | `renderEffect.colorMatrix`, a tint | No source to write. |
| Brighter where things overlap | `blendMode = 'add'` or `'screen'` | A blend mode is one line. |
| A new pose or face | Bones, a mesh or a sequence | A shader changes colors and corners. It does not draw what the artist did not. |

Do not make these effects from a long sequence of large pictures, from a copy of the art for each state, or by writing pixels every frame. All three cost memory and uploads that a shader does not.

## The library

The thirteen effects are in [`examples/shader-effects/effects`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/shader-effects/README.md), one file each with one `export const`. Copy a file into your game, as `.mjs` or as `src/shaders/<name>.ts`; the text is the same. [`effects.json`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/shader-effects/effects.json) says for each what it is good for, when to leave it, what it costs and which values to start from.

```js
import { createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { hitFlash } from './shaders/hit-flash.mjs';

const flash = createShaderMaterial2D(scope, { shader: hitFlash });
await prepareShaders2D(game, [flash]);          // compile before the fight begins
enemies.material = flash;                       // the container: all of them share it
enemy.setShaderParameter('amount', 1);          // this one, now; bring it back to 0 in 0.15 s
```

`game` is a game of `createBrowserGame` or of `play`, and `scope` is `game.scope`. With `play`, `loadTexture` and `textureFromPixels` below are in `game.browser`.

| Effect | Put it on | What the game moves |
| --- | --- | --- |
| `hit-flash` | The figure or its container | `amount`: 1 on the hit, 0 after 0.1 to 0.2 s |
| `weapon-shine` | The weapon | Nothing. Turn `angle` along the blade |
| `burning` | A filter on the object, `padding` at least `tall` + 10 | `amount` from 0 to 1 to ignite |
| `dissolve` | The figure; `upward` 0 when it has several pictures | `progress` from 0 to 1 in 0.6 to 1.5 s |
| `water` | An unturned white rectangle whose top edge is the shore, drawn after what it bends | `drop` and `ring` for a splash |
| `freeze` | The figure | `amount` from 0 to 1 in 0.3 to 1 s; stop its animation |
| `outline` | A filter on the figure, `padding` at least `width` + `glow` + 2 | Nothing |
| `energy-shield` | A white square as large as the ball | `hit`, then `impact` from 0 to 1 |
| `portal` | A white picture a third larger than the opening, with the texture `beyond` | `open` from 0 to 1 |
| `normal-light` | The picture, with the texture `normals` | `lamp`, by `node.globalToLocal(x, y)` |
| `wind` | The container of the plants | Nothing. Give every plant its own `phase`; `hang` is 1 for what hangs from its top |
| `ui-shine` | The container of the control; `size` is its width and height | Nothing |
| `heat-haze` | A white picture over the hot place, drawn after what it bends | Nothing |

**A white rectangle.** Four effects paint everything themselves. Give them a small white picture, stretched, inside a container that is not stretched, and set the material on the container:

```js
const white = await game.textureFromPixels(4, 4, new Uint8Array(64).fill(255));
const pond = scope.use(new Sprite()), sheet = scope.use(new Bitmap(white));
sheet.scaleX = 320 / 4;
sheet.scaleY = 110 / 4;
pond.addChild(sheet);
pond.material = createShaderMaterial2D(scope, { shader: water });
```

`localPosition` counts in the units of the node that has the material. On the stretched picture itself the pond would be four units wide, and every wave would be torn apart.

**A filter, and an extra picture.** A filter goes into `filters`, with its padding, and the game needs `effects: true`, which `play` has set. An extra picture is given by the name in `textures`, always a whole picture and never a part of an atlas:

```js
boss.filters = [createShaderFilter2D(scope, { shader: burning, padding: 56 })];
gate.material = createShaderMaterial2D(scope, {
  shader: portal,
  textures: { beyond: await game.loadTexture('assets/garden.jpg') }
});
```

## Declaring parameters

```js
uniforms: {
  strength: { type: 'float', value: 1, min: 0, max: 2, step: 0.05, label: 'Strength / 强度' },
  tone: { type: 'color', value: 0x35c8ff, label: 'Color / 颜色' }
}
```

- The default gives a good picture by itself. A parameter for progress, such as `amount`, starts at the value without an effect.
- `min`, `max` and `step` tell an editor which slider to show. The engine does not clamp to them: write `clamp` in the shader where a value outside would break it.
- `label` holds both languages with ` / ` between them, up to 64 characters.
- Name things by what a designer sees: `edge`, `speed`, `tone`. Lengths are in the units of the object, times in seconds, angles in radians.
- `min`, `max` and `step` of a `vec2`, `vec3` or `vec4` are single numbers that count for each of its parts.
- A `float` and a `color` fit in one vector of parameters. Three to seven parameters are usually enough.

## Checking and drawing one

```text
node tools/shader-2d/check.mjs src/shaders/dissolve.ts
node tools/shader-2d/check.mjs src/shaders/dissolve.ts --preview out --sweep progress --picture assets/hero.png
```

The first translates the shader for WebGL2, WebGPU and Metal and tells every mistake at the line of your file. The second also draws it at three moments in a headless browser. In a game made with `create-egret` both are in `.egret/tools/shader-2d/`. The [skill](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/shader-2d/skill/SKILL.md) beside the command leads an agent through the whole work.

## When something is wrong

| What you see or read | Cause | Repair |
| --- | --- | --- |
| `UNKNOWN_NAME`: Nothing is named "noise" here | It is not declared | Add it to `uniforms` or `textures` |
| `INT_FOR_FLOAT` | `2` where a number with a point is needed | Write `2.0` |
| `UNSUPPORTED`: texture2D | An older GLSL, or a name of another tool | `texture(name, uv)`, `screenUv`, `time`; the [table](shader-language-2d.md) has the rest |
| `LOOP_TOTAL` | Loops inside loops may run more than 4,096 times | Give both a constant end, and fewer turns |
| `MANY_SAMPLES` | More than 64 reads for one pixel | Fewer directions, or a smaller loop |
| `SHADER2D_INPUT_INVALID` | A field of `createShader2D`, a material or a filter | `error.cause.field` names it |
| `SHADER2D_PARAMETER_INVALID` | A name the shader does not have, or a value of another type | Compare with `uniforms` |
| `SHADER2D_COMPILE_FAILED` once in the game's `onWarning` | The source was refused; the object is drawn without it | `shader.messages` has lines and repairs |
| `SHADER2D_UNSUPPORTED` | `prepareShaders2D` found a Host that runs no custom shaders | Catch it: the game goes on, drawn without them |
| `FRAME_EFFECT_BUDGET` | More than 32 filters, glows and masks in a frame; the native players take 8 | One filter on a container, or a material |
| Nothing changes | The parameter rests at the value without an effect, or the material is on another node | `check.mjs --sweep <name>`; look at `node.material` |
| The glow is cut off in a straight line | A filter draws outside its picture | Raise `padding` |
| A material cannot draw around the figure | It only paints where the picture is | Use a filter |
| A dark line around the figure | Colors were multiplied by alpha | Return the color as it looks and `alpha` beside it |
| The pattern jumps at the joints of a figure | It is made from `uv`, which starts anew in every part | Make it from `localPosition` with the material on the container |
| A figure of several pictures dissolves or freezes in every part at once | `uv.y` starts anew in every picture | `dissolve` with `upward` at 0; or draw the height from `localPosition.y` |
| A pond or a haze is black, or shows an older picture | More than 16 copies of the screen in the frame: the rest read the last copy | Draw what reads `screen` one right after another, or fewer of them |
| The pattern is far too large or torn | `localPosition` is in the units of a scaled node | Set the material on a container that is not scaled |
| Small steps on a picture drawn smaller | Pictures are read without blending by default | `node.sharedMaterial = createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' })` |
| WebGL2 and WebGPU differ at edges | `fwidth` of a noise differs from pixel to pixel | Take `fwidth(uv)` or `fwidth(localPosition)`, which are flat |
| Different noise on another phone | `fract(sin(x) * 43758.5)` | The `random` function of the library, or a picture of noise |
| The effect grows coarse after hours | Large values of `time` | `fract(time * speed)` where the pattern repeats |
| The normal map is lit from below | Its green channel points down | Turn the sign of `normal.y` |
| The first use stutters | It was compiled then | `await prepareShaders2D(game, [material])` while loading |

## Making it cheap

- **Prefer a material to a filter.** A material is drawn with the object. A filter draws the object apart first, changes it, and puts it back.
- **Share one material.** Neighbours with the same material and the same page of an atlas are one draw call, whatever values each has. A thousand figures that flash at different moments take two draw calls: `hit-flash` has two vectors of parameters, and a draw call holds 1,023. A shader with `localPosition` or a vertex function needs two more vectors for each object. `check.mjs` prints how many objects fit.
- **Keep the pictures in one atlas.** A draw call of a custom shader reads one page, so pictures of different pages in turn break it up.
- **Few places read `screen`.** The first in a frame copies what is drawn so far. One pond or one haze is fine, a haze on every torch is not. Neighbours that read the screen share a copy. A frame makes at most 16, and what comes after reads the last one.
- **Count the reads.** One to five for something on many objects; `outline` with 37 is for one or a few. Every read counts for every pixel the object covers, so a full screen on a phone is the worst case.
- **On a phone** try the largest effect at full size first. Draw it smaller, drop an octave of noise, or lower the turns of a loop before anything else. No phone has been measured with this library yet.
- **At rest, spend nothing.** Set `node.material = null` when a flash or a freeze is over. A shader that reads `time` keeps a game that draws on demand drawing until it is paused.

## What was checked

`node examples/shader-effects/verify.mjs <Playwright index.mjs>` draws every effect at three moments with WebGL2 and WebGPU in headless Edge. It checks that each compiles without a message, changes the picture, moves with time and stands still without it, moves by its own clock and not only by the game's tweens, changes nothing outside its place or far from its object, tints no empty pixel, leaves no dark edge, and is the same on both backends. How it looks was judged by eye. Phones, the native players, Safari and Firefox were not part of it.
