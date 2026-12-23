# Port an Egret 5 game

English | [简体中文](PORT.zh-CN.md)

`egret-migrate port` moves a classic Egret 5 web game to Egret 7 without rewriting it. The game's TypeScript, EXML skins, resources and saves stay as they are, and so do the Egret 5 modules it was written against. Egret 7 takes the canvas of the page and draws what the stage shows, through WebGL 2 or WebGPU.

`egret-migrate compare` then plays the original and the port side by side under one controlled clock and reports, picture by picture, whether they look the same.

Use `port` for a game that has to look and play as before. Use [`convert`](README.md#the-convert-route) for a small project you want to rewrite onto Egret 7 display objects. Error codes are explained in [Diagnostics](DIAGNOSTICS.md).

## Quick start

```sh
npm install --save-dev @egret/migrate @egret/2d@7.4.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate port --source ./old-game --out ./ported
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared
```

`./ported/web` is the finished web game. Put it on any static web server. `./compared/index.html` shows the pictures of both sides.

A release build is a second run with `--release` and a new output folder. It uses the minified classic modules, compiles with `DEBUG` off and `RELEASE` on, and minifies the renderer. With esbuild installed it also minifies the game's own scripts.

## What you need

| Item | Where it comes from |
| --- | --- |
| Node.js 26 or newer | [nodejs.org](https://nodejs.org) |
| Egret 7.4.0 browser bundle | `@egret/2d@7.4.0`, or `--engine <egret2d.mjs>` |
| Egret 5 modules, 5.1.0 to 5.4.1 | `libs/modules` of the project. If the folder is missing, run `egret build -e` once or pass `--classic-modules <folder of an Egret 5 release>` |
| TypeScript 5 | `typescript@5.9.3`, or `--typescript <module>`. Without it, the scripts in `bin-debug` from the last classic build are used, and the report says so |
| esbuild | Optional, to minify the game's scripts in a release |
| `playwright-core` and Chrome or Edge | Only for `compare`. `--executable` names another Chromium browser |

The classic compiler and the Egret launcher are not needed. `--source` takes a project folder or a published web build (the folder that `egret publish` wrote).

`port` never writes to the source folder. It lists everything that stands in the way in one go, and writes nothing until all of it is settled.

## What a port contains

| Path | Content |
| --- | --- |
| `web/index.html`, `web/manifest.json` | The project's own page and script list, with one more script after `egret.web.js` |
| `web/js/egret7-classic.js` | Hands the stage to Egret 7 |
| `web/js/egret7-engine.js` | The Egret 7 browser bundle you selected |
| `web/libs` and `web/bin-debug`, or `web/js` in a release | The classic modules and the game's scripts |
| `web/resource` | Resources, as the project has them |
| `port.json` | Versions, options, notes, the classic modules that were kept with their sizes, and a SHA-256 for every file |

Edit the project, not the port. Run `port` again after each change; `compare` tells you when the project is newer than the port.

## What stays and what Egret 7 does

| Part | Runs on |
| --- | --- |
| Game code, skins, saves, network code, third-party libraries | The project's own files |
| Display tree, layout, EUI, tweens, resource loading, DragonBones, movie clips, timers, events | The project's Egret 5 modules |
| Sound, touch input, text fields, HTTP and WebSocket | The project's `egret.web.js` |
| Canvas, drawing, blending, clipping, text and vector pictures on the page | Egret 7 |

Some things are still painted by the classic renderer, on a canvas the page never shows, and then drawn by Egret 7: filters, masks other than rectangles, `RenderTexture`, `cacheAsBitmap`, and images or drawings that alone would fill what a frame may hold. Hit tests that read pixels also use it. That is why these look the same down to the pixel.

### When the classic renderer shows the stage

The project's own renderer still puts frames on the screen in four cases. It shows the same pixels, so a player does not notice the change:

1. while Egret 7 loads, usually for the first few frames;
2. in a browser without WebGL 2 and WebGPU;
3. for a frame with more than 64 MiB of pictures, and for a second or more while the graphics device is restored or after a frame Egret 7 could not draw;
4. while Egret 7 needs much longer than a frame. A filter over the whole screen with something moving below it is the usual reason on a phone. Egret 7 goes on once the stage is quiet.

A browser can take the graphics device away, for example from a page in the background. An original game stays blank from then on. The port makes its pictures again once the device is back, and the game goes on.

Read `window.egret7.status` in the browser console: `shown` is `egret7` or `classic`, `frames` counts the frames Egret 7 drew, `covered` the ones the classic renderer showed, and `rests` how often case 4 happened.

## Options of `port`

| Option | Meaning |
| --- | --- |
| `--release` | Release build, see above |
| `--page <index.html>` | The page to use when the project has several. By default `template/web/index.html` for a release and `index.html` otherwise |
| `--classic-modules <folder>` | Egret 5 modules from a release folder. Also the way to move a 5.0 project onto 5.1 to 5.4 modules |
| `--backend webgl2\|webgpu\|auto` | `webgl2` by default: on the same device it fills exactly the pixels the classic renderer fills. The address `?egret7-backend=webgpu` tries another one without a new port |
| `--engine`, `--typescript`, `--esbuild` | Paths of the tools when they are not in `node_modules` |

The build steps of `scripts/config.ts` are not run. If the project has steps of its own there, the report names them in the note `PORT_BUILD_STEPS`: run them yourself and check their result.

## Compare both games

```sh
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared \
  --steps ./play.mjs --view 720x1280 --query fresh=1
```

`--old` is the folder of the original game that runs in a browser. Use a build of the same kind as the port, debug with debug and release with release, because a minified game starts a few frames earlier. Without `--old`, the same port runs once on its classic renderer and once on Egret 7.

Both sides get the same clock, random numbers, input and loading order. Time moves only when the script moves it, so a tween is at the same place in both pictures. The game runs offline unless you pass `--online`.

Without `--steps`, `compare` explores the game by itself: it taps what can be tapped, takes 25 pictures and compares them. That finds a game that does not start, but it does not reach every screen. Write the steps for the screens that matter:

```js
// play.mjs: both games are played with the same steps
export default async player => {
  await player.wait(3000);
  await player.shot('title');
  await player.tap(360, 1100);
  await player.step(30);
  await player.shot('lobby');
  await player.state('coins', () => window.game.coins);
};
```

| Step | What it does |
| --- | --- |
| `step(frames)`, `wait(ms)` | Moves the game on |
| `shot(name)` | Takes a picture on both sides |
| `tap(x, y, frames)`, `drag(x, y, toX, toY, frames)` | Input in page coordinates |
| `press(find, frames)` | Taps the display object that a function in the page returns |
| `resize(width, height)` | Gives the window another size, as when a phone is turned |
| `state(name, read)` | Compares a value that the page returns |
| `evaluate(run, value)` | Runs a function in the page |
| `part(name, run)` | Runs steps that may fail without stopping the others |

To check movement, take a picture every frame or two while something moves.

### Read the result

`compare` writes `compare.json` and `index.html` and ends with an error unless the result is `same` or `close`.

| Status | Meaning |
| --- | --- |
| `same` | No colour value differs by more than 4 of 255 |
| `close` | At most 1 pixel in 2,000 differs by more than 16 |
| `different` | More than that differs, or a size does |
| `unsteady` | The original does not look the same twice, so the picture says nothing. Something in it does not follow the clock |
| `covered` | The classic renderer showed the stage at that moment. The player sees the right picture, but Egret 7 was not checked |
| `incomplete` | A side did not start, a step failed, pictures were covered, or the project changed after the port |

The report also lists values from `state` that differ, new console errors, sounds that differ, and requests that failed on one side.

Run the comparison at the window sizes you ship. `--view 390x844 --density 3` is a phone. `--raster cpu` compares on the software raster of the browser's 2D canvas, as on a computer without a graphics card.

## Publish

`web/` is an ordinary static site. Serve it over HTTP or HTTPS; WebGPU needs HTTPS or localhost. A WebView that loads web games over HTTP(S) opens it like a browser does; test it on your devices. Keep the three files `index.html`, `manifest.json` and `js/egret7-*.js` from the same port together, and let browsers revalidate them.

A save stays readable when the game keeps its address, because `localStorage` belongs to the scheme, host and port. Test this with a copy of a real save before you replace a live game.

## Limits

- The result is a web game. Egret 7's native players, its desktop host and mini-game packages have no web page to run it in. WeChat mini-game projects without a web build cannot be ported.
- The game keeps the size of its classic modules, and Egret 7 comes on top. `port.json` lists both.
- 5.0 projects need 5.1 to 5.4 modules. 4.x and older are not supported.
- WebGPU rounds an edge that lies exactly on the middle of a pixel row in another way, so single pixels can differ from the original. WebGL 2 does not.
- A page with `renderMode: "canvas"` looks the same to a player, but not down to the pixel. Soft edges differ by a few values of 255, more where a picture is shrunk or turned, and in Safari some letters by part of a pixel. Two things look different: the classic canvas renderer draws a mesh that is only moved in the wrong place, so it is mostly not seen, and an object whose position is not a number where the one before it was. Egret 7 draws the first where it belongs and leaves the second out.
- After a lost graphics device, a `RenderTexture` that was only ever shown inside a filter or a mask is empty until the game draws it again. One that was shown on the stage itself comes back.
- Pixel equality was measured on an Apple computer, in Microsoft Edge and in the WebKit engine of macOS. Phones and Windows were not measured. Run `compare` on the computers you support, and play the port on your phones.
