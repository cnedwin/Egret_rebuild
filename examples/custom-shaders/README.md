# Custom 2D shaders

English | [简体中文](README.zh-CN.md)

Twenty-nine cells, each with one use of `@egret/engine/shader2d`: a tint, a value of each object, alpha, an extra picture, a picture of numbers, positions, coordinates, a filter with padding, a filter that reads beside a pixel, two filters under a fading parent, an Egret 5 `CustomFilter`, time, corners that move, a source replaced while the page runs, five blend modes, an extra picture between its pixels, a filter at the edge of the canvas, shaders that read what is drawn, a bent picture and a shader with a mistake.

The rest are drawn twice, side by side: plainly on the left, and on the right with a shader that only turns red to green, green to blue and blue to red. They are a turned and trimmed piece of an atlas, nine slices, a mesh, words, shapes, and filters before a blur, in a row and in one another.

## Run

```text
node tools/build.mjs
node tools/serve-canvas.mjs
```

Open `/examples/custom-shaders/index.html` on the host and port the server prints. Add `?backend=webgl2` or `?backend=webgpu` to choose a backend.

## Check

```text
node examples/custom-shaders/verify.mjs <absolute Playwright index.mjs> [webgl2|webgpu|both] [<screenshot folder>]
```

Each case says which color a pixel has: by plain arithmetic, or from the pixel of its left half. The cases are in `main.mjs` and `drawing-cases.mjs`. The check reads 64 points of every cell and compares them within 3 of 255. It also replaces a source with a wrong one, which must change nothing, and with a right one, which must show. The shader with a mistake must be told once, whatever the number of frames. On a Host that runs no custom shaders the cells show plain pictures and the check says which of them are wrong.

See the [custom shader reference](../../knowledge-base/en/docs/custom-shaders-2d.md).
