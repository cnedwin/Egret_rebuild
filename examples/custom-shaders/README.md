# Custom 2D shaders

English | [简体中文](README.zh-CN.md)

Fourteen cells, each with one use of `@egret/engine/shader2d`: a tint, a value of each object, alpha, an extra picture, a picture of numbers, positions, coordinates, a filter with padding, a filter that reads beside a pixel, two filters under a fading parent, an Egret 5 `CustomFilter`, time, corners that move, and a source replaced while the page runs.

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

Each case says in `main.mjs` which color a pixel has by plain arithmetic. The check reads 64 points of every cell and compares them within 3 of 255. It also replaces a source with a wrong one, which must change nothing, and with a right one, which must show. On a Host that runs no custom shaders the cells show plain pictures and the check says which of them are wrong.

See the [custom shader reference](../../knowledge-base/en/docs/custom-shaders-2d.md).
