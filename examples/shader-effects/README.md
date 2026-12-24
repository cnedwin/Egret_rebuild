# 2D shader effects

English | [简体中文](README.zh-CN.md)

Thirteen effects for 2D games, each one file in [`effects`](effects) with one `createShader2D`: hit flash, weapon shine, burning, dissolve, water, freeze, moving outline, energy shield, portal, normal map light, wind, UI shine and heat haze. [`effects.json`](effects.json) holds their names in both languages, what each is good for and when to leave it, its cost, and values to start from. How to choose, use and repair them is in the [tutorial](../../knowledge-base/en/docs/shader-effects-2d.md).

## Run

```text
node tools/build.mjs
node tools/serve-canvas.mjs
```

Open `/examples/shader-effects/index.html` on the address the server prints. Click a scene for its parameters. Add `?backend=webgpu` for WebGPU, `?lang=zh` for Chinese and `?effect=water` for one effect alone. The switch at the top takes the shaders away, and the lamp of the normal map scene follows the mouse.

## Check

```text
node tools/shader-2d/check.mjs examples/shader-effects/effects/water.mjs
node examples/shader-effects/verify.mjs <Playwright index.mjs> --output <folder>
```

The first command reads one shader. The second draws all of them at three moments with both backends in headless Edge, measures the pictures and writes `result.json` and sheets into the folder. What it checks is at the top of [`verify.mjs`](verify.mjs).

## Files

| File | What it is |
| --- | --- |
| `effects/*.mjs` | The effects. The same text is valid as `src/shaders/<name>.ts` of a game |
| `effects.json` | The catalog, `egret.shader-effects/1` |
| `thumbs/*.webp` | A small picture of each, written by `verify.mjs --thumbs` |
| `scenes.mjs`, `main.mjs` | The scenes, and the page around them |
| `pictures.mjs` | A normal map worked out from a picture, and painted reeds |

The scenes borrow pictures of the games in `Wing/games`: Five Lanterns, Lantern Bay Market, Thousand Doors, Stitch of Light, Lamplit Verse, Echoes Beneath Ice, Fogharbor Lamplighter and Cloudlight Watch. They are first-party art of this repository, made with AI image generation for those games, under Apache-2.0; `scenes.mjs` lists every file. The normal maps, the reeds and all noise are made by code.
