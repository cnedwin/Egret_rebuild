---
name: shader-2d
description: Use when a 2D Egret game needs a visual effect on pictures, text or UI — hit flash, weapon shine, fire, dissolve, freeze, moving outline, shield, portal, water, heat haze, normal map light, wind, UI shine — or when a custom 2D shader fails or looks wrong. Decides whether a shader is right, then writes, checks, previews, repairs and speeds it up. 适用于 2D 游戏的着色器效果：判断、编写、检查、预览、修复和优化。
---

# 2D shaders for Egret

Work in this order: decide, write, check, preview, look, repair, make it cheap. The commands need Node and `@egret/engine` 7.5 or newer. The preview also needs an installed browser and Playwright; it downloads nothing.

`<tool>` below is the folder above this one: `tools/shader-2d` in the engine's repository and `.egret/tools/shader-2d` in a game made with `create-egret`. Run the commands from the root of the project.

## 1. Decide

| The game wants | Use |
| --- | --- |
| Grey, darker, tinted; a flat flash that is on or off | `renderEffect.colorMatrix`, a tint, a two-color `sharedMaterial` |
| A still outline, glow or drop shadow | `renderEffect` with `outline` or `glow` |
| Brighter where things overlap | `blendMode` `'add'` or `'screen'` |
| A plain fade | Tween `alpha` |
| Sparks, smoke, leaves, anything that flies away | Particles |
| Another pose or face | Bones, a mesh or a sequence |
| A flash that fades, shine, dissolve, freeze, shield, portal, normal map light, UI shine | A shader as a **material** |
| Something drawn around the figure: flames, an outline that flows | A shader as a **filter** |
| Water that bends or mirrors, heat haze | A material that reads `screen`, few of them |
| Grass, trees, hanging lamps in the wind | A **vertex** function |

Never make these from a sequence of large pictures, a copy of the art for each state, or pixels written every frame.

## 2. Start from the nearest effect

Thirteen finished effects are in `<tool>/../../examples/shader-effects`. Read `effects.json` first: what each is good for, when to leave it, its cost and values to start from. Copy the file of the nearest one to `src/shaders/<name>.ts` or `.mjs` and change that. The [guide to the library](references/effects.md) says which to take.

## 3. Write

Write one file with one `export const`, without type annotations:

```js
import { createShader2D } from '@egret/engine/shader2d';

export const flash = createShader2D({
  name: 'flash',
  uniforms: {
    amount: { type: 'float', value: 0, min: 0, max: 1, step: 0.01, label: 'Amount / 强度' },
    tone: { type: 'color', value: 0xffffff, label: 'Color / 颜色' }
  },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(mix(color.rgb, tone, amount), color.a);
}`
});
```

- Read [the language](references/language.md) before writing: it is a part of GLSL ES 3.00 with names of its own.
- Return the color as it looks and `alpha` beside it. Do not multiply them. Keep `color.a` in a material.
- Three to seven parameters, each with a good default, a range, a step and a label in both languages.
- One value of time: `time`. No random numbers from JavaScript, so that every frame can be drawn again.
- Patterns on a figure of several parts come from `localPosition`, with the material on its container.

## 4. Check

```text
node <tool>/check.mjs src/shaders/flash.ts
```

It translates the shader for WebGL2, WebGPU and Metal. A mistake is told as `file:line:column`, with its code and what to write instead. The exit code is 0 when all are right. `--json` gives the same for a program, `--lang zh` in Chinese. Repair the first mistake first; later ones often follow from it. See [repairs](references/repairs.md).

## 5. Preview and look

```text
node <tool>/check.mjs src/shaders/flash.ts --preview out/shaders --sweep amount --picture assets/hero.png
```

This draws `flash-webgl2.png`: the picture without the shader and then three moments. **Open the picture and look at it.** The command only measures; it cannot see that an effect is ugly.

- `--sweep amount` moves a parameter from its `min` up: a third of the way, two thirds, and its `max`. An effect with a progress needs it.
- `--set tone=0xff8800 --set width=4` sets others. `--at 0.2,0.8,2` chooses the moments.
- `--as filter --padding 48` for a filter. `--picture white` for a shader that paints everything itself.
- `--texture normals=assets/hero-normal.png` gives an extra picture; without it soft noise is used.
- `--backend both` draws it with WebGPU too. Do this once before the end.

Ask of the picture:

1. Can a player tell in half a second what it means?
2. Is the figure still recognizable at the strongest moment?
3. Is there a hard line where it ends, a dark edge, a color on empty places?
4. Do the three moments differ, and does the last one lead back to the first where it repeats?
5. Does it fit the art: its colors, the size of its strokes?

Change one thing, draw again, compare. Three rounds usually suffice.

## 6. Put it into the game

```js
const material = createShaderMaterial2D(scope, { shader: flash });
await prepareShaders2D(game, [material]);       // while loading; rejects when the Host runs no custom shaders
enemies.material = material;                    // one material for all of them
enemy.setShaderParameter('amount', 1);          // one of them
boss.filters = [createShaderFilter2D(scope, { shader: burning, padding: 56 })];
gate.material = createShaderMaterial2D(scope, { shader: portal, textures: { beyond: await game.loadTexture(url) } });
```

`game` is a game of `createBrowserGame` or `play`, and `scope` is `game.scope`; with `play`, write `game.browser.loadTexture`. Filters need `effects: true`, which `play` has set. A mistake in a shader comes once to the game's `onWarning`.

Play the moment the effect belongs to, in the real game: the first use, the next one, after a restart. Take the material away with `null` when it is over.

## 7. Make it cheap

Read [speed](references/speed.md) when the effect is on many objects, covers much of the screen, or the game is for phones. In short: a material before a filter, one material for all, one atlas, few places that read `screen`, and as few reads as the picture allows.

## Done

Report the file, what it is put on, which parameters the game moves, what `check.mjs` printed, and which picture you looked at. Say which devices were not tried.
