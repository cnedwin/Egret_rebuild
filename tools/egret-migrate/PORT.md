# Port an Egret 5 game

English | [简体中文](PORT.zh-CN.md)

**A port is still an Egret 5 project.** It gets an old game running again soon, but it is not made to be maintained for years: to change the game, you edit the old sources and port them again. Wing, the Egret 7 guides and the exports to mini-games, native apps and the desktop do not work on it. To go on developing the game, [rewrite it for Egret 7](REWRITE.md). A port can serve your players until the rewrite is done.

`egret-migrate port` moves a classic Egret 5 web game to Egret 7 without rewriting it. The game's TypeScript, EXML skins, resources and saves stay as they are, and so do the Egret 5 modules it was written against. Egret 7 takes the canvas of the page and draws what the stage shows, through WebGL 2 or WebGPU.

`egret-migrate compare` then plays the original and the port side by side under one controlled clock and reports, picture by picture, whether they look the same.

Use `port` for a game that has to run again as it was and will hardly change, or when only its published build is left. All three routes are compared in the [README](README.md#choose-a-route). Error codes are explained in [Diagnostics](DIAGNOSTICS.md).

Migrate 1.7.1 targets Engine 7.7.0 by default. Run `egret-migrate doctor` to check which local build it found. To select a different build, pass `--engine ./egret2d.mjs` to `doctor`, `inspect`, `convert`, `port`, `study` or `review`. Omit this option on `rewrite`.

## Quick start

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate port --source ./old-game --out ./ported
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared
```

`./ported/web` is the finished web game. Put it on any static web server. `./compared/index.html` shows the pictures of both sides.

A release build is a second run with `--release` and a new output folder. It uses the minified classic modules, compiles with `DEBUG` off and `RELEASE` on, and minifies the renderer. With esbuild installed it also minifies the game's own scripts. Minifying keeps the language version that `tsconfig.json` sets.

## What you need

| Item | Where it comes from |
| --- | --- |
| Node.js 26 or newer | [nodejs.org](https://nodejs.org) |
| Egret 7.7.0 browser bundle | `@egret/2d@7.7.0`, or `--engine <egret2d.mjs>` |
| Egret 5 modules, 5.1.0 to 5.4.1 | `libs/modules` of the project. If the folder is missing, run `egret build -e` once or pass `--classic-modules <folder of an Egret 5 release>` |
| TypeScript 5 | `typescript@5.9.3`, or `--typescript <module>`. Without it, the scripts in `bin-debug` from the last classic build are used, and the report says so |
| esbuild | Optional, to minify the game's scripts in a release |
| `playwright-core` and Chrome or Edge | Only for `compare`, on a computer with a graphics device. `--executable` names another Chromium browser |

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

A link in the project becomes a copy of the file it leads to. Sources outside of the project folder that `tsconfig.json` includes, such as `../shared`, are compiled with the others, and so are JavaScript sources with `allowJs`. Files in `libs/` that the page or the code names are taken along. Type errors do not stop a port: `game.typeErrors` in `port.json` counts them, and `game.firstTypeErrors` lists the first 20.

## What stays and what Egret 7 does

| Part | Runs on |
| --- | --- |
| Game code, skins, saves, network code, third-party libraries | The project's own files |
| Display tree, layout, EUI, tweens, resource loading, DragonBones, movie clips, timers, events | The project's Egret 5 modules |
| Sound, touch input, text fields, HTTP and WebSocket | The project's `egret.web.js` |
| Canvas, drawing, blending, clipping, text and vector pictures on the page | Egret 7 |

Some things are still painted by the classic renderer, on a canvas the page never shows, and then drawn by Egret 7: filters, masks other than rectangles, `RenderTexture`, `cacheAsBitmap`, and images or drawings that alone would fill what a frame may hold. Hit tests that read pixels also use it. That is why these look the same down to the pixel.

### When the classic renderer shows the stage

Sometimes the project's own renderer still puts a frame on the screen. It shows the same pixels, so a player does not notice the change. `window.egret7.status.reasons` counts these frames by cause:

| Cause | When it happens |
| --- | --- |
| `loading` | Egret 7 is loading, usually for the first few frames. In Safari also for a moment after the canvas got another size |
| `unsupported` | The browser has neither WebGL 2 nor WebGPU, or Egret 7 does not start on this device |
| `canvas-size` | The canvas has more than 16,777,216 pixels. This happens on a phone when the page has no `viewport` tag |
| `pictures` | The pictures of one frame take more than 1 GiB, or more than 64 MiB with an Egret 7 before 7.5.0 |
| `failed` | Egret 7 could not draw a frame, for example because the graphics device was taken away. It tries again after a second, and waits longer each time it fails again |
| `slow` | For a while, Egret 7 took more than 60% of the time a frame has: 10 ms at 60 frames a second, 20 ms at 30. The usual cause on a phone is a filter or a mask over much of the screen with something moving in it. Egret 7 goes on once the stage is quiet |

A browser can take the graphics device away, for example from a page in the background. An original game stays blank from then on. The port makes its pictures again once the device is back, and the game goes on.

Read `window.egret7.status` in the browser console:

- `shown` is `egret7` or `classic`, and `backend` is `webgl2` or `webgpu`.
- `frames` counts the frames Egret 7 drew. A stage that looks as before is not drawn again, so a still screen adds almost none.
- `covered` counts the frames the classic renderer showed, and `reasons` splits them by cause.
- `rests` counts how often `slow` began, and `errors` the errors of the renderer.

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

`--old` is a folder of the original game that runs in a browser as it is, so build the project first. Use a build of the same kind as the port, debug with debug and release with release, because a minified game starts a few frames earlier. Without `--old`, the old side is the same port on the project's own renderer. That checks what Egret 7 draws, but not what the port itself changed, such as scripts that were compiled anew. `against` in the report says which one it was: `build` or `port`.

Both sides get the same clock, random numbers, input and loading order. Time moves only when the script moves it, so a tween is at the same place in both pictures.

| Option | Meaning |
| --- | --- |
| `--steps <file>` | A script that plays the game, see below. Run only scripts you trust |
| `--turns <24>` | How many times the tool taps by itself when there is no script |
| `--view <720x1280>`, `--density <1>` | Size of the window, and pixels of the screen for each of its pixels. By default the size that the page of the project names |
| `--seconds <300>` | Real time that one run may take. What was seen until then is still compared |
| `--query <a=b>` | Goes into the address of the page. Repeat it for more |
| `--storage <file>` | JSON with the `localStorage` both games start with, as `{ "key": "value" }` |
| `--language <zh-CN>`, `--seed <7>` | Language of the browser, and the start of the random numbers |
| `--raster cpu` | Paints text and shapes in memory, as on a computer without a graphics card |
| `--backend webgpu` | Checks WebGPU instead of WebGL 2 |
| `--online` | Lets the games reach the network. By default they run offline |
| `--headed` | Shows the browser |

Compare on a computer with a graphics device. Without one, Chrome draws with the processor, and the time runs out before much was seen. Heavy programs beside it slow it down as well.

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
| `down(x, y)`, `move(x, y)`, `up()` | The same by hand, for example to take a picture while a button is held |
| `press(find, frames)` | Taps the display object that a function in the page returns |
| `resize(width, height)` | Gives the window another size, as when a phone is turned |
| `reload()` | Loads the page again, as when a player closes the game and comes back. The save stays and the clock goes on |
| `state(name, read)` | Compares a value that the page returns |
| `evaluate(run, value)` | Runs a function in the page |
| `part(name, run)` | Runs steps that may fail without stopping the others |
| `name`, `page` | `old` or `new`, and the Playwright page for anything else |

Put `await` in front of every call. A picture or value whose name was used before gets a number. To check movement, take a picture every frame or two while something moves.

### A game that needs its server

Without its server a game often stops at the login. Let the steps open the screens themselves: with `evaluate`, call the functions of the game that open them, and hand it the data its server would send. Put each screen in a `part` of its own, and say in your report that the data were made up. `--online` lets both games reach a test server, but its answers differ from run to run, and pictures that show them become `unsteady`.

### Read the result

`compare` writes `compare.json` and `index.html` and ends with an error unless the result is `same` or `close`.

Every picture has one of these results:

| Status | Meaning |
| --- | --- |
| `same` | No colour value differs by more than 4 of 255 |
| `close` | Only single pixels at edges differ. At most 1 pixel in 100 differs by more than 4 and 1 in 2,000 by more than 16, and no square of 16 × 16 pixels has more than 48 of the latter |
| `different` | More than that differs, the sizes differ, or only one side took the picture |
| `unsteady` | The original does not look the same twice, so the picture says nothing. Something in it does not follow the clock. `elsewhere` marks where the port differs although the original is steady |
| `covered` | The classic renderer showed the stage at that moment. The player sees the right picture, but Egret 7 was not checked |

The whole run is `different` when a picture, a value from `state`, the sounds or the errors in the console differ. It is `incomplete` when it leaves something open: a side showed nothing of the game, a step failed, the time ran out, nothing could be tapped, something was `covered` or `unsteady`, or the project changed after the port. `notes` says what it was.

The report also lists all values from `state`, new console errors, sounds that differ, and files that one side did not get. Of a sound it compares when it starts, its file, loop and volume. When it stops, and later changes of its volume, are not compared.

Run the comparison at the window sizes you ship. `--view 390x844 --density 3` is a phone. On many phones the density is not a whole number, so check one such size too: `--view 411x757 --density 2.625`.

## Publish

Before publishing, check `renderer.diagnostics` in `compare.json`. The running port also exposes `window.egret7.status.diagnostics`. In a converted game import both `launchLegacyWeb` and `renderDiagnosticsOf` from the same `./legacy-web.mjs` in the startup code. Pass the returned host to `renderDiagnosticsOf(host)`. A custom host can import both from one instance of `@egret/migrate/web`. Normal play samples periodically. Comparisons sample each submitted frame and retain peaks across page loads.

- `peakMissing` and `peakHalved` count missing and half-size pages in the worst observed frames. If `textureSamples` is zero, there is no texture measurement.
- `warnings` counts memory, shader budget and compilation warnings. A degraded frame or such a warning prevents a passing comparison even if later frames match.
- `peakUploadBytes` is the largest upload in a sampled frame. `returns` counts pages uploaded again within 300 frames of eviction. Repeated uploads alone call for investigation. Check consecutive scenes and redraw after two memory warnings.

`web/` is an ordinary static site. Serve it over HTTP or HTTPS; WebGPU needs HTTPS or localhost. A WebView that loads web games over HTTP(S) opens it like a browser does; test it on your devices. Keep the three files `index.html`, `manifest.json` and `js/egret7-*.js` from the same port together, and let browsers revalidate them.

A save stays readable when the game keeps its address, because `localStorage` belongs to the scheme, host and port. Test this with a copy of a real save before you replace a live game.

## Limits

- The result is a web game. Egret 7's native players, its desktop host and mini-game packages have no web page to run it in. WeChat mini-game projects without a web build cannot be ported.
- The game keeps the size of its classic modules, and Egret 7 comes on top. `port.json` lists both.
- With `auto`, a WebGPU device limit can make 7.6 or later start on WebGL2. For `BACKEND_FALLBACK`, check the actual backend and verify WebGPU separately.
- A port uses page memory and graphics memory. Egret 7.5.0 reclaims idle texture pages. The automatic budget for ready pages starts at 128 MiB when device memory is unknown. It can start lower or higher on other devices and change during play. Pages in use can exceed this figure. Test on the target device.
- 5.0 projects need 5.1 to 5.4 modules. 4.x and older are not supported.
- WebGPU rounds an edge that lies exactly on the middle of a pixel row in another way, so single pixels can differ from the original. WebGL 2 does not.
- A page with `renderMode: "canvas"` looks the same to a player, but not down to the pixel. Soft edges differ by a few values of 255, more where a picture is shrunk or turned, and in Safari some letters by part of a pixel. Two things look different: the classic canvas renderer draws a mesh that is only moved in the wrong place, so it is mostly not seen, and an object whose position is not a number where the one before it was. Egret 7 draws the first where it belongs and leaves the second out. Shapes that are added to a bright ground (`BlendMode.ADD`) differ by up to about 50 of 255 on the outermost pixels of a soft edge. The canvas of the page belongs to WebGL then: `toDataURL` and `toBlob` still give the picture, but a script of the page that asks it for a 2D context or copies it with `drawImage` gets nothing.
- A long picture that is turned and reaches in from far outside of the screen can differ in single pixels along its edge. How a graphics device rounds the corners of a picture was measured on Apple devices only, so on others the same can happen along any slanting edge.
- While a panel of many parts fades in or out, a few pixels can differ by up to 7 of 255. The original rounds the colour and the alpha of a part in two ways, and the steps of parts that lie on each other add up.
- A `tint` that stays looks the same. One that changes in every frame, and more than eight tints of one picture at a time, can differ by up to 8 of 255 in shades that are neither dark nor bright.
- After a lost graphics device, a `RenderTexture` that was only ever shown inside a filter or a mask is empty until the game draws it again. One that was shown on the stage itself comes back.
- Pixel equality was measured on an Apple computer, in Microsoft Edge and in the WebKit engine of macOS, and on Windows 11 with an NVIDIA graphics card, in Chrome and Edge. Two phones were tried with small projects: a Samsung phone in Chrome and a HarmonyOS phone in its own browser. Run `compare` on the computers you support, and play the port on your phones.
- Egret 7.4.0 does not start in the browser of that HarmonyOS phone, which has a Maleoon 910 graphics chip. The project's own renderer shows the game there (`unsupported`), and it plays as before. Egret 7.5.0 starts there. A port with it was not tried on that phone.
