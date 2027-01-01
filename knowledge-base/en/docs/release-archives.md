# Egret Engine release notes and installation

English | [简体中文](../../Cns/docs/release-archives.md)

Egret Engine [7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) adds [tiled navigation](world3d-navigation-tiles.md), [character assembly](world3d-assembly.md), [cutscenes](world3d-cutscene.md) and tools to prepare the next interaction.

The links below pin the editable starter, browser files and modular archives to 7.7.0. These links work once their tags and assets are published. Wing and the other tools have their own [release dates](https://github.com/cnedwin/Egret_rebuild/releases). [RSDK build toolkit](rsdk-developer-preview.md) · [Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md) · [Egret Wing](https://github.com/cnedwin/Egret_rebuild/blob/main/Wing/README.md) · [Egret Bones](https://github.com/cnedwin/Egret_rebuild/blob/bones-v7.1.2/Bones/README.md) · [Egret Game Server](https://github.com/cnedwin/Egret_rebuild/blob/main/GameServer/release/README.md)

When using the Bones mirror, set only `@cnedwin:registry=https://npm.pkg.github.com` in your npm configuration. Keep the public registry for `@egret/engine`. For the standalone player, install `@egret/bones` from public npm.

| Use case | Download |
| --- | --- |
| Start with an editable 2D game | [Starter project](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-first-game.zip) |
| Add the engine to a web page | [Browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-browser.zip). For 2D, choose [`egret2d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret2d.js) or [`egret2d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret2d.mjs). For World3D, choose [`egret3d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret3d.js) or [`egret3d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret3d.mjs). |
| Import modules into an npm project | Versioned archives: [`@egret/engine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-engine-7.7.0.tgz), [`@egret/contracts`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-contracts-7.7.0.tgz), [`@egret/runtime`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-runtime-7.7.0.tgz), [`@egret/project`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-project-7.7.0.tgz), [`@egret/spine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-spine-7.7.0.tgz) |
| Create a game or query the guide offline | [`create-egret`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/npm-create-egret-7.7.0.tgz) · [`@egret/guide`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/npm-egret-guide-7.7.0.tgz) |

The [release manifest](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/release.json) lists the source commit, file sizes and SHA-256 digests. Serve downloaded browser files from your own game directory or site. Include the licence notices from the browser archive when redistributing them.

The previous stable releases [7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0), [7.5.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.5.0), [7.4.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0), [7.3.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2), [7.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.1), [7.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.0), [7.2.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.7), [7.2.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.6), [7.2.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.5), [7.2.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.4), [7.2.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.3), [7.2.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.2), [7.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.1), [7.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.0), [7.0.8](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.8), [7.0.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.7), [7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6), [7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5), [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4), [7.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.3) and [7.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.2) remain available. The previous candidate, [7.0.1-rc.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.1-rc.3), remains available from GitHub and by exact version on npm.

On November 22, 2026, GitHub returned 404 for the tags and release downloads of two earlier versions. For historical builds, use the [7.0.1-rc.2 source](https://github.com/cnedwin/Egret_rebuild/tree/859bd0eecdc039ffc34e89c55d5de0986bafb67c), [0.1.0-preview.1 source](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) or [7.0.1-rc.1 browser-build record](https://github.com/cnedwin/Egret_rebuild/pull/367).

**Before upgrading a native project**, check the [release list](https://github.com/cnedwin/Egret_rebuild/releases) for matching tools. Keep Engine 7.4.0 when packaging with Wing 1.7.0 and RSDK 1.2.1. Keep Engine 7.5.0 when packaging with Wing 1.8.1 and RSDK 1.3.0.

The 12 templates in [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) use the standard Studio build of Engine 7.6.0, which omits the optional `display` module. Existing projects keep their pinned version. For native mobile builds with 7.6.0, use [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1) and verify that `engineVersion` in the platform kit’s `kit.json` is `7.6.0`.

## What's new in 7.7.0

The [Wing 1.10.0 source tree](wing-mobile-builds.md) uses the standard Studio build of Engine 7.7.0 for all 12 offline templates. Check your Wing release channel before upgrading. The full Windows installer bundles EGS 0.8.5. An in-app update keeps the original offline host. For the unsigned PC prototype, use Desktop Player 0.3.0.

Use [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1) for native mobile projects on Engine 7.7.0. Check both `version` (`1.4.1`) and `engineVersion` (`7.7.0`) in the target platform’s `kit.json`. If you used an original 1.4.0 kit, keep that export and export again from the Wing project to a new directory. The old export contains its own adapter.

Migrate 1.7.1 uses Engine 7.7.0 for new projects. `rebuild` keeps the original engine version. Use `upgrade` to write the upgraded project to a new directory, then verify saved progress on the same origin.

For an existing game, check the matching tools and engine versions before upgrading. Import the 3D APIs below from `@egret/engine/world3d`.

- **Large maps** Build navigation tiles near the player with `createTiledNavMesh3D`. Moving an obstacle rebuilds only the affected tiles. Keep `createNavMesh3D` for small fixed levels. Use [rivers and wakes](world3d-water.md) to simulate currents and foam behind a boat. Model the banks separately.
- **Characters and cutscenes** Change outfits and props with `createCharacterAssembly3D` while the walk cycle continues. Validate a scene with `parseCutscene3D`, then use `createCutscenePlayer3D` to play the shots, expressions, sound and subtitles.
- **Textures and lighting** Choose [texture streaming](world3d-desktop-textures.md) and [baked indirect lighting](world3d-baking.md) for the target GPU. The [desktop WebGPU prototype](world3d-pc-webgpu.md) requires a matching player and explicit opt-in.
- **KTX2 readers** Keep `parseKtx23D` and `parseKtx2Cube3D` for RGBA8 and the six original block formats. For BC5, BC6H or RGBA16F files, use `parseKtx2Desktop3D` or `parseKtx2DesktopCube3D`. The keys of `COMPRESSED_BLOCK_BYTES_3D` still match `CompressedFormat3D`. Use `BLOCK_BYTES_3D` for all eight.
- **Existing projects** When releasing [layered terrain](world3d-terrain-layers.md), use `disposeSubtreeWithArrays3D` to inspect `textureArrays`. The existing `disposeSubtree3D` still returns the four original lists. In [WebGPU timing reports](world3d-webgpu-timing.md), use `frame.allPasses ?? frame.passes` to include compute passes. Existing stage tables can keep using `frame.passes`. The three keys of `MESH3D_LIMITS` are unchanged. Read [the morph target limit](world3d-morph-influences.md) from `MAX_MORPH_INFLUENCES_3D`.
- **Interaction** Import `createPreparationQueue` from `@egret/engine/preparation` to schedule work ahead of use. Use `createPreparationWorkers` for parallel computation and `createFrameStallMonitor` to compare the first interaction with a repeat visit.

## What's new in 7.6.0

Migrate 1.7.0 targets Engine 7.6.0 for new projects. Use `doctor` to check whether the selected build includes the optional `display` module. `rebuild` keeps the recorded engine version. Run `upgrade` in a new directory and check saved progress on the same origin.

Import the features you need from `@egret/engine/display`. Existing projects keep their display order and geometric hit tests by default. When building a single file, pass `--with display` or `--with studio,display` to `tools/pack-single-file.mjs` and use that same engine for all imports.

- [Snapshots and caches](display-textures-76.md) · Use `createRenderTexture2D` to capture a subtree at a particular moment. Apply `cacheAsBitmap` to a static panel. The original objects still handle input, and the panel draws directly when caching is unavailable.
- [Picking and sorting](display-picking-76.md) · Use `enablePixelHit` on an irregular button so clicks pass through its transparent areas. Use `setSortableChildren` on the parent and `setZIndex` on its children to change draw and pick order without changing logical indices.
- [Display lifecycle](display-lifecycle-76.md) · Use `observeDisplay` to distinguish a change of parent, a stage transition and final disposal. An object that leaves the stage can return.

With the default `auto` backend, a 2D browser game tries WebGL2 on the same canvas if WebGPU device limits fall short of the 2D requirements. Read `BACKEND_FALLBACK` for the cause. An explicit `webgpu` request still fails in that case. See [browser startup](browser-game.md).

## What's new in 7.5.0

- **[Screens from a design](skin-ui.md).** `createSkinUi` builds a game's screens the way an artist draws them. A skin is a function with named parts and states, and its parts keep to edges, centres, percentages, rows, columns and grids. Buttons, switches, sliders, progress bars, lists, tabs, popups, toasts and text fields are ready to use. A list makes only the rows in view. Presses, drags, throws and bounces feel the way they did in Egret 5.
- **[Custom 2D shaders](custom-shaders-2d.md).** Import `@egret/engine/shader2d` to apply a material to individual objects or a filter to the combined image. Try [13 effects including dissolve and water ripples](shader-effects-2d.md).
- **[Large images and texture diagnostics](2d-textures.md).** When memory runs low, WebGL2 and WebGPU reduce large images to half size before skipping any that still do not fit. Use `game.browser.host.getTextureStatus?.()` to check the last frame.
- **Words and pictures.** `game.text` takes `stroke`, `strokeColor` and `shadow`. `game.image` shows every kind of PNG, with a palette, 16 bits a channel or a colour profile as well. A character of an Egret 5 bitmap font states its own height.
- **Gradients, effects and shapes.** A gradient is right wherever it lies in its shape and takes far fewer triangles. A frame holds up to 32 effects and masks with a shape, and four times as many triangles inside clips as before. A frame that asks for more is left out with a warning, and the game goes on. Curves with a soft edge are finer.
- **Orientation and frame rate.** `orientation: 'portrait'` or `'landscape'` turns the picture by a right angle when a phone is held the other way. `frameRate` limits the frames of a second, and `game.frameRate` changes it while the game runs.
- **Phones and windows.** 2D games on WebGL2 start on a phone with a Maleoon 910, where the browser refused their shaders. A game goes on when its player comes back after minutes in another app. A stage that fills its window leaves no line of the page at its edges, also when the page is zoomed.
- **Corrections.** A timer that lasts whole frames rings on its frame instead of the next one. A mistake in a listener for touches or hovering reaches the error handler of the page. Large titles that follow one another keep appearing; they used to stop once 16 MiB of them had been drawn. A text field keeps what its own listener writes into it. Shapes that are gone leave their pictures, and what is remembered of shapes has a limit.
- **Upgrade existing games.** If you gave a turned gradient box its width and height the wrong way round, put them right. A damaged PNG is now refused with `WEB_PNG_STRUCTURE_INVALID`. A frame over a budget no longer stops the game: give `onWarning` while you test, and stop there if you want the old behaviour.

The [7.5 guide](https://github.com/cnedwin/Egret_rebuild/blob/v7.5.0/guide/cards/changes/changed-in-7-5.txt) lists the new APIs. The [7.4.0 downloads](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0) remain available for projects pinned to that version. [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0) and [Egret Desktop Player 0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) show the screens of `createSkinUi` in apps for phones and computers. Both Wing 1.8.0 and 1.8.1 use Engine 7.5.0 and RSDK 1.3.0. [Wing 1.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.7.0) ships with Engine 7.4.0 and pairs with RSDK 1.2.1. Wing 1.7.0 can select Engine 7.5.0, but its native exporter omits modules required by the new kits. For native builds, upgrade Wing and the matching mobile or desktop tools together.

Migrate 1.5.0 selects Engine 7.5.0 for new projects. Rebuilds keep the recorded engine. To change it, use `upgrade` in a new directory and check saved progress on the same origin.

## What's new in 7.4.0

- **[Model a character](world3d-character-shapes.md).** Use `sdfSweep` for a curved tail or horn and `sdfField` for your own distance function. Run `checkSdfGeometry3D` to find details too thin for the grid. Surface patterns stay in world coordinates by default. Set `space: 'object'` to make them follow the model on WebGL2 and WebGPU.
- **[Save a model](world3d.md).** Pass animation clips to `exportGlb3D` in `animations`. The file can retain skins, morph targets, textures and lights. Use `keepImageBytes` when loading source images you want to reuse. Check `onLoss` for unsupported features such as custom shaders and particles.
- **Upgrade existing scenes.** Remove compensating rotations for glTF textures, double-sided workarounds for mirrored instances and manual flips for WebGPU render targets. If an older saved scene shows inverted relief on a mesh without tangents, reload the original glTF. The new loader corrects the normal map when it reads the file.

The [7.4 guide](https://github.com/cnedwin/Egret_rebuild/blob/v7.4.0/guide/cards/changes/changed-in-7-4.txt) lists the new APIs. The [7.3.2 downloads](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2) remain available for projects pinned to that version.

## What's new in 7.3.2

**One-time versioning exception.** The [version policy](version-and-deprecation-policy.md) normally reserves new public APIs for minor releases. This patch adds the `@egret/engine/web/ktx2` entry, compressed image types and functions, and optional `ktx2` settings. It removes or deprecates no public names from 7.3.1. The policy remains in effect for future releases.

- **[Compressed 2D textures](compressed-textures-2d.md).** Serve Basis Universal 2.50’s `basis_transcoder.js` and `basis_transcoder.wasm` with your game and keep their LICENSE and NOTICE. Pass the transcoder URLs to `play` or `createBrowserGame` to load UASTC 4×4 images. Devices use ASTC 4×4, BC7 or ETC2 RGBA8 where supported and fall back to RGBA8 otherwise. PNG games need no transcoder. Spine and native project frame pages still use RGBA.
- **Custom hosts and loaders.** Check `SharedPage2D.compressedSource` first. Reading `source` or `sourceRepresentation` on a compressed page throws `TEXTURE_IMAGE_COMPRESSED`. Existing loaders can still return just `source` and `provider`. The built-in loader also reports counters at `getStatus().ktx2`.
- **Desktop controls.** Play starts with keyboard hints when a native host reports a fine pointer. Browser input detection stays the same.

Migrate 1.4.0 targets 7.3.2 for new Web conversions and preserves supported standalone KTX2 images declared in RES. Rebuilds keep the recorded engine. Use the skill bundled with Migrate 1.4.0 for these steps. The guide released with Engine 7.3.2 describes Migrate 1.3.1.

## What's new in 7.3.1

Built from [bf18c6c9b](https://github.com/cnedwin/Egret_rebuild/commit/bf18c6c9b9b22cc5eebf40cf86c96a97e4b4b9d8). All 19 handles for translation, rotation and scaling now stay out of shadow passes. Selecting an object no longer leaves the control’s shadow on the ground. The [release installer check](https://github.com/cnedwin/Egret_rebuild/pull/897) waits until npm serves each archive before testing a clean install.

Wing 1.5.1, RSDK 1.1.1 and the EGS 0.8.0 sample client use 7.3.1. Migrate 1.3.1 selects it for new conversions and preserves the engine recorded by an earlier conversion. The guide released with Engine 7.3.1 describes Migrate 1.3.0.

## What's new in 7.3.0

7.3.0 is a minor release. Under the [version policy](version-and-deprecation-policy.md), a minor release changes documented behaviour only where that behaviour can leave a game stuck, and keeps the earlier behaviour behind an option. The list below gives the changes a 7.2 game may notice, with that option where there is one. In a project with the guide, ask `what changed` for the changed defaults and new names, each with the card to read.

### Behaviour a 7.2 game may notice

- **Screen stack.** Calls of `createUiScreenStack` take effect at once, in the order made, and none waits for a screen's own `open`. `open(Game)` followed at once by `close(Loading)` no longer keeps Loading until Game is ready, and screens asked for in one turn are made side by side. `createUiScreenStack({ calls: 'in-turn' })` keeps the order of 7.2. To keep a loading screen until the next page is shown, close it from that page's `show`, which works in either order. [Screen stack](ui-screen-stack.md)
- **Saves.** Every write is checked as the next launch would read it, including `save()` without an argument, `reset()`, `import(text)` and the write-back of a migrated save. A save that would not load, such as one holding `NaN` or a `Set`, which JSON stores as `null` and `{}`, is not stored and is reported as `invalid`, with a cause such as `coins: NaN is stored as null`. `shapeOf` no longer takes a `Set`, `Map` or `Date` for a table of fields. The bytes of every save that loads are unchanged. [Saves](game-kit.md#saves)
- **Random numbers.** For a given seed, `normal()` gives the value of 7.2 on its first call and other values from its second call on, as does every number drawn after them, `game.random` of Play included. A game that never calls `normal()` gets the numbers it got before. Record again a replay made on 7.2, or a test that pins numbers drawn after a second `normal()`; no option gives the numbers of 7.2. A state saved with `random.state()` after `normal()` now continues the run.
- **Pointer and hover input.** Without `maxNodes`, a pick visits up to 65,536 display nodes, the most a frame can draw, instead of 4,096. Pass `maxNodes: 4096`, or `inputMaxNodes: 4096` to a browser game, `play` or `play3d`, to keep the budget of 7.2. A pick over the budget refuses one sample and the input stays `active`, where 7.2 closed the input. An input whose canvas has no box, is taken out of the page or comes under CSS it cannot map waits instead of closing: contacts are cancelled with `viewport`, and the next down, movement, resize or scroll resumes it. A released contact is no longer cancelled when a node it passes over leaves the scene. The guides give the measured cost of a pick. [Multi-pointer input](multi-pointer-input.md) · [Hover and wheel](pointer-hover.md)
- **A lost GPU context.** A browser game goes on after its WebGL2 context or WebGPU device is restored, where a game with retained layers stopped at its first frame and, on WebGL2, every tap and hover stayed dead. Pointer and hover input resume once the game has drawn its first frame on the restored WebGL2 context. A stale retained layer is dropped at the next frame and `staticLayers.revision` changes: bake and place it again, for example when the new `game.onContextChange(listener)` tells `'restored'`; it also tells `'lost'`. The hover adapter no longer suspends its input for a loss, so an input suspended with `setInteractive(false)` stays suspended. An on-demand Play game draws one frame once its WebGPU device is made again. [Browser game](browser-game.md#a-lost-context-or-device)
- **Sizes and the engine's own picks.** Reading or setting `width` or `height` measures up to 65,536 nodes and 262,144 primitives instead of throwing `BOUNDS_TREE_LIMIT` above 4,095 descendants or `BOUNDS_CONTENT_LIMIT` above about 65,000 triangles. Each read walks the whole tree under the object, so keep the value of a large container rather than read it every frame. The engine's own picks and measures, such as World3D markers, `semanticBoundsOf`, `game.padHitArea`, drop targets and the hit areas of Play, use the same budgets and no longer throw on a larger stage. `hitTest` and `getBounds` called by a game keep their documented defaults.
- **World3D.** A material with `depthTest: false` neither tests nor writes depth on WebGPU, as on WebGL2, so later draws are no longer hidden behind it; on WebGL2 it now casts its shadow, as on WebGPU. Instanced meshes with non-uniform scale are lit as the same meshes drawn one by one, also when the renderers fold eight or more meshes into one instanced draw. An `InstancedMesh3D` whose `count` is above its `capacity` draws `capacity` instances on every backend, where WebGPU lost the whole frame. [World3D](world3d.md)
- **Spine and video.** A binary Spine skeleton is admitted by the rules of its JSON twin: an attachment has at most 32,768 vertices, and a float that is not finite or a draw-order key whose slots do not increase is refused, with `SPINE_BINARY_LIMIT_FAILED` as before; a slot moved towards the front loads as it does from JSON. A video whose files all fail becomes failed, and `play()` is refused with `VIDEO_PLAY_REFUSED` instead of waiting for good.
- **Input actions and sequences.** `rebind(action, binding, { index })` of a control already in the same slot replaces the control at `index`: with `['Key:Space', 'Key:KeyW', 'Key:ArrowUp']`, `rebind('jump', 'Key:Space', { index: 1 })` gives `['Key:Space', 'Key:ArrowUp']`, where 7.2 gave `['Key:KeyW', 'Key:Space']`. A RESET ticket whose running predecessor holds a command for the next tick refuses `capture()` with `SEQUENCE_RESET_CONTROLLER_PENDING` and stays `ready`. [Sequence RESET](sequence-reset.md)
- **Play.** A loop asked for with `game.sfx.loop` before `game.sfx.define` has made its effect starts when the effect is made. A touch button or stick removed under a finger lets its key go. A picture lets go of its texture when the sprite that holds it ends, however it ends. [Play](play.md)
- **Engine copies and the WeChat export.** `tools/vendor-game.mjs` records the files it writes in `vendor/egret-copy.json` and replaces or removes only those, so a refresh keeps a game's own files under `vendor/`. A path held by a file it never wrote, or a record it cannot read, refuses the run before anything is written, and `--dry-run` prints the plan; commit the record with `vendor/`. The WeChat export lists what it leaves out of the package, with the reason, in `left` and `leftCounts`, and stops before writing when two files would land on one path, also when their names differ only in case. With `--playwright`, a WebP picture written again as a JPEG or PNG keeps its whole name, as `hero.webp.jpg`. [Engine copies](game-kit.md#copying-the-engine-into-a-game) · [WeChat mini game](wechat-minigame.md)
- **The `egret` command.** `egret check --json` prints one result object, with `EGRET_CLI_FAILED` for an error it did not expect. `egret dev` withholds only text that looks like a host path, URL or percent-escape, so `inspect` shows errors such as `Uncaught TypeError` and state such as `Score: 120`.

### New

- `calls` of `createUiScreenStack`, described above.
- `guard` and `merge` of `createSaveStore`, both optional and off by default. With `guard: true` the store keeps a backup of the save it loaded and never writes over a save that another page stored meanwhile: that write returns `false` and is reported as `write-failed` with the cause `SAVE_STORE_CONFLICT`, unless `merge(theirs, mine)` gives the data to keep. [Saves](game-kit.md#saves)
- `scope.size` and `scope.forget(value)`. A Scope now stops holding a display object when it is disposed, an asset lease when it is released or revoked, and a clock subscription or tween when it is retired, so one scope for a whole game no longer keeps everything the session made. [Scope](scope-private-ownership.md)
- `engine.assets.unregister(type)` and the error `ASSET_TYPE_UNREGISTERED`. Content, font and Spine loaders and videos unregister their types when disposed, and painted textures, video pictures and atlas labels reuse the asset IDs of ended textures, so making a loader for each level, or showing many pictures, no longer leaves a record of each until the Engine closes.
- `inputMaxNodes` of `createBrowserGame`, `play` and `play3d`, and `game.onContextChange(listener)`. [Browser game](browser-game.md)

### Fixes

- A second pinch is measured from where both fingers are. An asset bundle opens over byte ranges from another origin, and an empty entry needs no request.
- Sequence controllers recover from a command queued before they started and keep the order of events when a clock advances inside a listener, and an `'infinite'` controller plays past 1,000,000 plays. A finite Spine animation interrupted twice in quick succession no longer faults with `SPINE_INSTANCE_PLAYBACK_STEP_LIMIT`.
- World3D bounds follow morph targets set later, contact events stay paired when a listener removes a body, and wireframes follow index edits made in place after `touch()`.
- `egret new` run from an engine copy makes a game in any folder outside the copy, `egret verify` on Windows serves a page on another drive from its own folder, and the vendor tool copies `@egret/project`.

### For coding agents

The guide has a card on what 7.3 changed, its changed defaults first and then its new names, and `llms.txt` opens with a Changed in 7.3 list. The instructions that `create-egret` and `guide init` write name the engine the game uses, the `AGENTS.md` of `egret new` names its engine copy, and both tell the agent to search an API in the guide before relying on a remembered one. [Agent guide](agent-guide.md)

New conversions with Egret Migrate 1.3.0 target 7.3.0. DragonBones slot flashes and tints follow the Egret 5 transform and easing curves play every segment; a game converted earlier keeps its colours and curves until it is converted again. [Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.3.0/tools/egret-migrate/README.md)

## What's new in 7.2.7

[7.2.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.7) was built from [`f670961f`](https://github.com/cnedwin/Egret_rebuild/commit/f670961f39832a38852c8fa17fc77df96bc6492a).

- **Backgrounds.** Import `@egret/engine/web/background` for a [separate background layer](background-layer.md). A worker can prepare the next frame and discard stale results. The same painter can run on the main thread. For custom single-file builds select `--with background`.
- **Rendering.** World3D skips redundant iterations for isolated settled contacts and reuses compatible WebGL2 depth. Shared 2D overlays reuse geometry and triangle vertices within the existing budgets.
- **Migration.** Browser WebGL2 and WebGPU support the optional `linear-srgb` filter for interpolation of premultiplied sRGB values. Defaults are unchanged. Choose a supported filter for each native host.

## What's new in 7.2.6

[7.2.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.6) was built from [`ae9cdef4`](https://github.com/cnedwin/Egret_rebuild/commit/ae9cdef4c91847a6694d1d07277a66910f3e0c0b). The release has 19 attachments. See the [npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) installation check and the browser collection check on [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355922173).

- **Offline guide.** Use `npm create egret@7.2.6 my-game` for a paddle game or `npm create egret@7.2.6 my-game -- --3d` for a rolling ball. For an existing game, run `npm install --save-dev --save-exact --ignore-scripts @egret/guide@7.2.6`. See the [project instructions](agent-guide.md#offline-projects-without-wing) for local queries and optional setup.
- **Browser textures.** `game.loadTexture(url)` and `game.image(url)` accept otherwise supported PNGs with a single nonempty `caBX` chunk before the first `IDAT`. The loader checks every chunk’s CRC and removes the credential block only from the display copy. The original file and strict manifest decoder stay unchanged. The loader does not authenticate the credentials.

The `agentTools` entries in `release.json` identify the two additional npm archives. Check their SHA-256 values before local installation. npm identifies GitHub Actions as the trusted publisher for [`@egret/guide`](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) and [`create-egret`](https://github.com/cnedwin/Egret_rebuild/actions/runs/49355899892) at 7.2.6. Both registry archives match the SHA-256 values in `release.json`.

## What's new in 7.2.5

The [7.2.5 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.5) was built from [`621de691`](https://github.com/cnedwin/Egret_rebuild/commit/621de6912fe15ab8b1f11d34c89b8bc71210e73e). All 17 attachments were checked against their SHA-256 digests. The seven [npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114332142) packages and the browser archive on [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114340098) are available.

Egret Engine 7.2.5 adjusts World3D detail to the work a device is doing. Existing games using automatic quality need no new settings.

- [Automatic quality](world3d-app.md) chooses its starting tier independently of canvas dimensions. During play, it separates slow game updates from rendering pressure and reverses ineffective trials. Explicit choices still take priority.
- Nearby objects, tap targets and followed subjects keep their detail. Small mirrors can reuse an image until relevant scene changes require a refresh. Sustained post-processing pressure can reduce effects independently.
- [WebGL2 and WebGPU](world3d-residency.md) can share compatible static vertex data and reserve loading space for nearby regions. Under memory pressure, eligible compressed textures can use a smaller allocation and recover when needed.
- The separate RSDK 1.0.8 [portable model builder](world3d-offline-lod.md) can prepare a smaller index buffer for distant static GLB models. Games keep the original mesh if the model or comparison checks fail.

## What's new in 7.2.4

Egret Engine 7.2.4 improves touch controls, streaming, character rendering and game verification. [7.2.4 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.4) · [Tagged source](https://github.com/cnedwin/Egret_rebuild/commit/cd18d281cc5167af27f341c060a6b001edb7a5da)

The release contains 17 assets. GitHub Packages verified the browser collection in a clean project. The npm run tracks publication and installation of all seven packages. [Release build](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016387706) · [GitHub Packages install](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016540011) · [Public npm install](https://github.com/cnedwin/Egret_rebuild/actions/runs/49016543068)

- Play supports stick handoff, dragging after a pinch, holding direction across asset waits and replaying recorded input.
- World3D prefetches along the path of travel, delays retries and supports local fallback models. Frame traces correlate HUD rebuilds, batches and available GPU timings.
- Instanced contact shadows and skin, hair, cloth and wet ground presets complement motion layers, event markers, bone sockets and foot IK.
- Verification scripts check resource retries, screenshot differences, real frame intervals and JavaScript heap growth in a continuous document.

## What's new in 7.2.3

Egret Engine 7.2.3 fixes scroll thumb dragging, multitouch camera controls and particle timing. [7.2.3 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.3) · [Tagged source](https://github.com/cnedwin/Egret_rebuild/commit/93a54abf3f71eff4d2aaa33be1959139d93105f6)

The release contains 17 assets. GitHub Packages verified the browser collection in a clean project. The npm run tracks publication and installation of all seven packages. [Release build](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007663400) · [GitHub Packages install](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007882645) · [Public npm install](https://github.com/cnedwin/Egret_rebuild/actions/runs/49007887171)

- Scroll thumb movement respects the local coordinates of a scaled or rotated track.
- Orbit controls ignore motion with more than two contacts and restore the original touch action on disposal.
- The World3D view advances visible GPU emitters automatically. Play rain and snow follow the game clock and stop on pause. Set `updateParticles` to `false` if the game advances every emitter itself.

## What's new in 7.2.2

Egret Engine 7.2.2 fixes selection geometry in justified Canvas paragraphs and resource cleanup for skinned instanced meshes. [7.2.2 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.2) · [Source changes](https://github.com/cnedwin/Egret_rebuild/pull/788) · [Tagged source](https://github.com/cnedwin/Egret_rebuild/commit/a435f715473fed83d0d019b8b3e79f7bc1b3fb33)

The GitHub release contains 17 assets. The GitHub Packages workflow installed `@cnedwin/egret-browser@7.2.2` in an empty project. [Release build](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884057518) · [GitHub Packages install](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884376092) · [Public npm workflow](https://github.com/cnedwin/Egret_rebuild/actions/runs/48884422531)

- **Canvas paragraphs.** With `textAlign: 'justify'`, the selection geometry includes expanded word spaces and spacing between CJK characters. A multi-word or CJK link on one justified line has a continuous selection rectangle.
- **World3D.** `disposeSubtree3D` releases animation tables used only by `SkinnedInstancedMesh3D` nodes inside the subtree. Read `result.animations` to see which `AnimationTexture3D` objects were disposed. Pass a table in `keep` when retaining it separately. Tables still used outside the subtree in the same tree are preserved.

## What's new in 7.2.1

The 7.2.1 GitHub release has 17 attachments. Its GitHub Packages browser collection passed a clean install. [7.2.1 source](https://github.com/cnedwin/Egret_rebuild/commit/34e9fa8378aec88e5e8ca83a875cad48564562c9) · [Release verification](https://github.com/cnedwin/Egret_rebuild/actions/runs/48608902146) · [GitHub Packages verification](https://github.com/cnedwin/Egret_rebuild/actions/runs/48609345757) · [npm publication](https://github.com/cnedwin/Egret_rebuild/actions/runs/48609350529)

RSDK 1.0.5, Egret Migrate 1.0.4 and Egret Wing 0.9 were released from that same source commit.

- [Shared 2D effects](shared-ui-effects.md) size intermediate targets from visible coverage and filter reach. The submission and pending color limits stay at 64 and 128 MiB. [Structured errors](shared-render-profile-contract.md) expose measured requests and limits. The WebGL2 lifetime check covers state, depth, loss, restoration and close.
- [World3D](world3d.md) can update changed WebGPU vertex streams and instance fields separately. [Prepare scene pipelines](world3d-webgpu-pipeline-warmup.md) before interaction. Inspect [per-pass timestamps](world3d-webgpu-timing.md) where supported and [logical allocation estimates](world3d-webgpu-memory.md) on the renderer. Equal timestamp ticks are inconclusive. Logical allocations exclude driver overhead.
- In a checkout, [CLI and Wing MCP](engine-command-line.md) describe the same export routes. Query [public signatures](egret-api.md) from the build or an installed game package, run a [local browser session](egret-dev.md) and advance scripted time on demand. The CLI runs outside the game. These tools do not add a compiler or browser driver to the player.

## What's new in 7.2.0

- **2D and the clock.** `engine.clock.setTimeScale(scale)` slows, holds and speeds up tweens, motions, timers and sequences together. Sequence controllers play a range and can stop while unseen. Particles can face their way, are spread over a long step and take radial and tangential accelerations and a vortex. 2D physics reports where bodies touch and ends every contact it began.
- **Text and UI.** Paragraph links activate on a tap, paragraphs and labels cast shadows, and text too large for one raster is drawn at a lower density instead of going blank. Scroll views and managed lists pan with a finger and glide on after release.
- **Rendering.** Each 2D frame uploads its rows and blocks with one write each, and atlas regions can repeat in a fill without slowing a cold start. Atlas pages can be WebP.
- **World3D.** Each light has its own shadow tile, post-processing can be multisampled, a lost WebGPU device is replaced, cut-out edges are smooth, metals keep their shine without an environment map, and LOD can follow size on screen.
- **Games on phones and tools.** `game.keepAwake(true)` keeps the screen on, checked on Android Chrome and the HarmonyOS browser. One `egret` command serves, builds, exports and checks a game. Public API removals now require a deprecation first ([policy](version-and-deprecation-policy.md)).
- **Verification.** The shared WebGPU browser suite passed on Edge 158 for every rendering change. The resource-recovery suite completed four of seven cases; the other three missed its 5,000 ms cold first-interaction target by up to 531 ms, as 7.0.8 measured on the same machine also did.

## What's new in 7.0.8

- **2D masks and timers.** Disposing a masked node gives its mask back, and disposing a mask still in use removes it from the effects that hold it instead of failing the frame. A repeating Play timer fires once each time it falls due, at any time scale and after a long frame.
- **Tile maps and labels.** `camera.snapshot().visible` is the area the camera really shows, rotation and shake included, and `tiles.cull(rect, { space })` culls by it. Labels that fit their box are no longer clipped, so they batch together.
- **Browser start-up.** With `backend: 'auto'`, a game falls back to WebGL2 with a `BACKEND_FALLBACK` warning when WebGPU is present but cannot be used. WebGPU games recover from a lost device, the frame loop survives a lost WebGL2 context, and a hidden holder no longer shrinks the canvas to 0×0.
- **World3D.** A cloned skinned character moves on its own bones, a bare character controller stands still on walkable slopes, and an sRGB compressed texture gets a format the WebGL2 device supports. The shared WebGPU browser suite passed on Edge 158; the resource-recovery suite was not run for this release. [Release notes](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.8)

## What's new in 7.0.7

- **Browser text and input.** Text accepts CSS font-family lists and is measured at creation. Hidden text can reuse its raster within a shared budget. Modal views release and suspend virtual touch controls. Browser audio frees retired samples after the last voice ends.
- **WebGL2 and World3D.** Shared WebGL2 reduces shader preparation during a cold browser start. World3D checks fog density and lighting strength.
- **Resource recovery.** The Windows suite can opt in to headless mode with hardware GPU checks. The recorded headless run completed six of seven cases. One WebGL2 cold start took 5.395 seconds against a 5-second target. [Release notes](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.7) · [Resource-recovery record](resource-recovery-contract.md#headless-launch)

## What's new in 7.0.6

Egret Engine 7.0.6, RSDK 1.0.3 and Migrate 1.0.2 shipped on 2 December 2026 (UTC) with verification of 17, 10 and 5 release attachments respectively. Migrate 1.0.2 followed 1.0.1 and included a portable skill. The four corresponding GitHub Packages passed clean installation. [Engine and RSDK source](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12) · [Migrate source](https://github.com/cnedwin/Egret_rebuild/commit/9379ddcfbb54a6c8b7335bb48af120e3ff6fe2ae) · [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) · [Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.2) · [Migrate 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.1)

- **2D, Spine and WebGL2 performance & opt-in hardware sampling.** `SharedFrame2D` capture, Spine mesh publication and `WebGL2Host` hot paths eliminate per-frame JavaScript object churn, ordinal-cascade invalidations on sleeping subtrees, and batch breaks across static/animated attachments ([#667](https://github.com/cnedwin/Egret_rebuild/pull/667)). `SharedGeometry2D` now uses monomorphic TypedArray storage with lazy frozen `Array` materialization and zero-allocation internal TypedArray views, alongside an opt-in WebGL2 `'hardware'` sampling policy (`SRGB8_ALPHA8` page textures and GPU texture-unit filtering/wrapping) while preserving `'exact'` software-matched sampling by default ([#670](https://github.com/cnedwin/Egret_rebuild/pull/670)). Animation outfit previews also recover cleanly after graphics context loss ([#664](https://github.com/cnedwin/Egret_rebuild/pull/664)).
- **Complete browser bundle TypeScript declarations and archive hygiene.** `@egret/2d`, `@egret/3d`, `egret-browser.zip` and `@cnedwin/egret-browser` now ship self-contained `.d.ts` and `.ambient.d.ts` declaration files (`egret2d.d.ts`, `egret3d.d.ts`), and packed modular archives strip dangling `sourceMappingURL` trailers ([#666](https://github.com/cnedwin/Egret_rebuild/pull/666)).
- **Mini-game export, contributor onboarding and independent toolkits.** Fixes WeChat Mini Game starter export script paths, touch adapter wiring and legacy migration sound/WebSocket/tween edge cases ([#665](https://github.com/cnedwin/Egret_rebuild/pull/665)); migrates knowledge-base validation to pure Node and allows minor/patch Node 26.x and pnpm 11.x compatibility in local development while keeping exact pins in CI ([#671](https://github.com/cnedwin/Egret_rebuild/pull/671)). Independently versioned [RSDK 1.0.3](rsdk-developer-preview.md) (`rsdk-v1.0.3`) and [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md) (`migrate-v1.0.2`, following `migrate-v1.0.1`, unified CLI + AI coding-agent skill & experience synthesis suite for Codex, Claude Code and WorkBuddy) are released alongside 7.0.6.

## What's new in 7.0.5

Egret Engine 7.0.5 verified all 17 release attachments, the seven public npm packages and the GitHub Packages browser collection on 1 December 2026 (UTC). RSDK 1.0.2 also verified on GitHub Releases, public npm and GitHub Packages. [7.0.5 source](https://github.com/cnedwin/Egret_rebuild/commit/539382742202f4dabbf30e9400e1a7e5d63469eb) · [RSDK 1.0.2 source](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) · [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) · [RSDK 1.0.1](https://www.npmjs.com/package/@egret/rsdk/v/1.0.1)

- **Shared UI and input.** Browser Play and explicit portable native hosts reuse the declarative view session, painter, clipping and activation/focus logic. Existing browser entry points remain, with new public core view/session entries and shared drag-and-drop runtime. Confirming, cancelling, scrolling, reopening and reusing a drag ghost use the same ownership rules. [Play guide](play.md) · [Native declarative views](rsdk-native-declarative-views.md)
- **World3D.** Directional cascade and point-shadow planning use the shared DOM-free planner. Custom shader and post descriptors can explicitly carry native Metal source; this does not enable Metal hooks on browsers or implicitly translate GLSL/WGSL. The built-in water material has a source identity check for the typed native renderer. Browser WebGPU and WebGL2 continue the existing render paths. [World3D guide](world3d.md) · [Shadow atlas](rsdk-native-shadow-atlas-contract.md) · [Explicit Metal hooks](rsdk-native-metal-hooks.md)
- **Native platform distribution remains separate.** The independently versioned 1.0.2 RSDK source toolkit includes the accepted native runtime profiles, bounded host services and Android adaptive rendering. The browser archives alone do not package native applications; use the [RSDK build guide](rsdk-developer-preview.md) and each host's capability report. Device results and visual/performance limitations stay separate from source-kit admission.

**Focused Windows hardware check:** installed Edge 158 on RTX 5090 Laptop completed three shared/original UI routes (8 market, 9 confirmation, 8 cached drag/cancel/merge states per backend). Six existing World3D shadow/material image comparisons were within the existing pixel limits on WebGL2 and WebGPU, with directional 1–4 cascade receiver, automatic instancing and oblique post-depth checks passing. The original World3D verifier import-map failure is retained; its explicit Play dependencies and exact six-file predicate allowlist were repaired without changing engine behavior. This is not a physical-input or frame-time qualification. [Scoped result](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/engine-705-browser-smoke-20261201.json)

## What's new in 7.0.4

- **Browser UI and rendering.** Play and World3D share more native-display controls, transformed clipping and focus verification, retained marker placement, paragraph and counter text, and opt-in frame diagnostics. WebGPU supports retained shared layers; mobile Apple WebKit can keep the displayed WebGL2 canvas stable through adaptive scene resizing. [Browser feature and hardware evidence](november-29-claude-hardware.md) · [Play guide](play.md)
- **Cross-platform native games.** The RSDK source includes Android, iOS Metal and HarmonyOS GLES3 players for the portable game contract, with skinned GLB models, retained meshes and native input, storage and bounded audio. Device coverage includes SnowTemple on iPhone and Pura 70 Ultra, and SnowTemple plus Lantern Shadows on Fold7 and Pura 70 Ultra. These are adapted game/project routes, not general browser-game binary compatibility or an exhaustive platform matrix. [Portable contract](native-portable-project.md) · [RSDK status](runtime-sdk.md) · [Android qualification](runtime-sdk-android-parity.md)
- **Android advanced World3D.** Opt-in v8 Standard alpha blending, v9 declared custom fragment hooks and v10 single planar reflection use the existing native streamed geometry path. Each has targeted physical Fold7 evidence. Arbitrary browser shaders, full Water3D, general instancing and complete post-processing are not provided by these profiles; the v8–10 opt-ins are not yet qualified on iOS or HarmonyOS. [Portable World3D](native-portable-project.md) · [Fragment profile](runtime-sdk-native-custom-fragment.md) · [Reflection](runtime-sdk-native-planar-reflection.md)
- **Native platform services.** Android's bounded native network profile adds HTTP methods and an explicit strict WSS redirect policy with local TLS and Fold7 evidence. HarmonyOS rejects strict WSS rather than silently accepting a redirect. A human on Fold7 checked native Chinese text entry and in-game listening; that evidence does not imply a complete keyboard or audio device matrix. [Network contract](native-network-production.md) · [Device and human checks](runtime-sdk-android-parity.md)

The separately versioned [RSDK 1.0.1 build toolkit](https://github.com/cnedwin/Egret_rebuild/blob/d8de6278bc4409427182c6eb4474c6d8e738221c/knowledge-base/en/docs/rsdk-developer-preview.md) is available on npm as [the SDK](https://www.npmjs.com/package/@egret/rsdk/v/1.0.1) and [build tools](https://www.npmjs.com/package/@egret/rsdk-build-tools/v/1.0.1). Installing the browser packages below alone does not package an Android, iOS or HarmonyOS application. [Native packaging guide](rsdk-developer-preview.md)

## What's new in 7.0.3

- **In-game UI.** Declarative views support scrolling and keyboard focus. Clipping and parent transforms affect hit testing and the published control bounds. Static screens can request redraws on demand. [Play guide](play.md)
- **World3D.** WebGL2 scenes can prepare standard and custom shader programs, including automatic instancing variants, before the first interactive draw. Games can restart the display loop after a long stop. [World3D guide](world3d.md)
- **Egret 5 migration.** The EraserSanGuoSha import keeps the original EUI code, EXML and Socket.IO. Two desktop clients verified five turns, settlement and the next deal against the original server. The migration guide lists the supported profiles and server limitations. [Migration guide](legacy-project-migration.md)
- **Android Runtime SDK.** The Egret 7 project player and original-engine compatibility route use separate launch profiles. On a Fold7 the original Egret 5.3.10 fixture restored its Chinese text, images and saved counter. Compatibility coverage is recorded per original module version and scenario. Build the native player from the tagged source. [Runtime SDK](runtime-sdk.md) · [Device coverage](original5-atlas-verification.md)

## What's new in 7.0.2

- **Browser 2D and Play.** Consecutive WebGPU frames can share an immutable atlas once its upload is submitted. Both shared rendering backends report actual draw calls. Games with their own mixer can pass `audio: false` to `play` or `play3d` to skip the built-in audio context and preset loading.
- **Spine content builds.** The build tools can emit a runtime manifest for Spine 4.3 JSON or binary skeletons, an atlas and its named PNG pages. Export and redistribution remain subject to the relevant licences. [Spine formats and acceptance](spine-content-ingress.md)
- **World3D.** Authors can build models from signed distance fields, apply surface materials and animate rigs. The example gallery ships 22 static meshes and keeps two live rigs. Its first interactive picture took a median of 1.68 seconds on both WebGL2 and WebGPU in low-quality, USB-served runs on one Galaxy Z Fold7. [Hardware measurements](november-browser-hardware.md)
- **Native and mini-game targets.** The Android Runtime SDK in the source tree builds signed APKs and AABs locally. Its trimmed V8/GLES3 player has Fold7 evidence for a textured racing level, 210-frame driving replay and device recovery. The WeChat exporter was exercised with a simulated `wx` environment. WeChat DevTools, a physical WeChat client and uploading still need separate verification. The Android and WeChat tools ship in the source tree. [Android SDK](https://github.com/cnedwin/Egret_rebuild/tree/v7.0.2/runtime-sdk) · [WeChat export guide](wechat-minigame.md)

## Run and edit the starter

1. Extract the [starter ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.3.1/egret-first-game.zip) into a new folder. Its `package.json` pins the engine archive from this release and esbuild 0.28.2.
2. With Node.js 26.7.0 and npm, run `npm install`, then `npm start`. Open `http://127.0.0.1:8000`. Click the amber square or press Space. It moves 32 stage units per action.
3. In `main.mjs`, change `STEP` from `32` to `64`, save and reload the page. The square now moves twice as far. Press Ctrl+C in the terminal to stop the local server.

## Install with npm

On npm, `latest` selects the stable release. A newer preview can take precedence on `next`. Pin an exact version when reproducing a build.

```sh
npm view @egret/engine dist-tags.latest
npm install --save-exact @egret/engine@7.3.1
```

`@egret/engine` brings `@egret/contracts` and `@egret/runtime` of the same version. Add `@egret/project` for the project format or `@egret/spine` for Spine. `npm install @egret/engine@next` installs the newest release, which is a candidate when one is newer than the stable release. To pin a version listed on public npm, use `--save-exact` and specify the version in the install command.

The same packages also install from GitHub Releases by archive address, without the registry for Egret's own packages:

```sh
npm install https://github.com/cnedwin/Egret_rebuild/releases/download/v7.3.1/egret-engine-7.3.1.tgz
```

npm then fetches `@egret/contracts` and `@egret/runtime` from the same release. To add project format or Spine support, run `npm install` with the corresponding `.tgz` URL in the table.

## Install the prebuilt browser scripts from npm

The five modular packages provide feature-specific imports. Two additional npm packages distribute the prebuilt browser scripts from their corresponding GitHub release. Use `@egret/2d@7.3.1` or `@egret/3d@7.3.1` to pin this release.

| Game | Install | Module entry | Script to copy |
| --- | --- | --- | --- |
| 2D game | `npm install @egret/2d` | `import { play } from '@egret/2d'` | `egret2d.js` |
| World3D scene and 2D UI | `npm install @egret/3d` | `import { play3d } from '@egret/3d'` | `egret3d.js` |

The 3D bundle includes the 2D game entry. Choose one bundle per game and keep engine objects and resource lifetimes within that instance. [HTML and ES module examples](single-file.md)

## Use one browser collection from GitHub Packages

For projects that consume GitHub Packages, `@cnedwin/egret-browser` combines the four released browser scripts in one dependency. Add `@cnedwin:registry=https://npm.pkg.github.com` to the project's `.npmrc`. This routes only the `@cnedwin` scope to GitHub. The `@egret` modules and separate browser packages keep their normal npm configuration.

```sh
npm login --scope=@cnedwin --registry=https://npm.pkg.github.com --auth-type=legacy
npm install --save-exact @cnedwin/egret-browser@7.3.1
```

GitHub requires authentication for npm downloads even when the package is public. At the password prompt, use a classic personal access token with `read:packages` from an account with access to the package. Import `play` from `@cnedwin/egret-browser` or its `/2d` entry, or import `play3d` from `@cnedwin/egret-browser/3d`. For a plain HTML page, copy one classic script from the package. [GitHub Packages installation and browser examples](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/github-browser-distribution/README.md)

## What an archive holds

Each of the five modular npm archives contains the built `dist` directory, both package READMEs, `LICENSE` and `NOTICE`. The private workspace uses version `0.0.0`. Each packed manifest carries the release version, lists its distributable files and names a licence; a package whose source manifest names none is Apache-2.0. Public entries and third-party dependencies come from the source manifest.

Each modular package is packed twice. `egret-<name>-<version>.tgz` pins its dependencies on other Egret packages to URLs in the same release. `npm-egret-<name>-<version>.tgz`, the archive published to the registry, names them by the same version. The two hold the same files; only `package.json` differs. `release.json` records the size and SHA-256 of both, and the tag used when first publishing the registry archives.

## Make a release

Before tagging the engine, fetch the full history and tags, run `pnpm build`, then run `node tools/check-agent-names.mjs --release vX.Y.Z` with the intended tag. The workflow repeats this [guide check](version-and-deprecation-policy.md#names-an-agent-can-learn) before packing. It checks the installed guide, pinned `llms.txt` links and cards in fresh 2D and 3D projects before publishing.

For the engine, create and push a `v<version>` tag on a commit in `main`; the release workflow refuses a tag on any other commit. For a `wing-vX.Y.Z` tag, follow [the stable Wing procedure](#publish-a-stable-wing-release-to-npm). The release workflow reads that tag, builds the tagged commit, and uses the same version for the browser files, package archives and starter. GitHub marks versions with a prerelease suffix as prereleases, and a stable version as the latest release only when it is the highest stable engine version.

Once the GitHub release is published, download `release.json` and the five module archives listed in `release.json.registry` into a new directory, and run `node tools/publish-registry.mjs --release <directory>` with an npm login that may publish to `@egret`. It holds each archive to `release.json`, publishes the packages in dependency order under `next`, or `latest` for a version without a prerelease suffix, and reads each package's integrity back from the registry. The command skips packages with identical bytes. If npm accepted an upload before an interruption or a `REGISTRY_READBACK` error, wait until `npm view <package>@<version> dist.integrity` and the public tarball are both available. Check every accepted package against the original archive’s SHA-512 integrity value before resuming. If a read returns 404, keep checking without publishing again. Stop on any mismatch. `--dry-run` shows what npm would send. For `7.0.1-rc.3`, the `latest` tag was moved separately after publication.

The [npm workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/npm-publish.yml) uses npm Trusted Publisher. Configure each package for GitHub Actions, repository `cnedwin/Egret_rebuild`, workflow `npm-publish.yml` and environment `npm`. Start the workflow from `main` with the release `tag`, its 40-character `source_commit` and the 64-character `manifest_sha256` from the GitHub asset record for `release.json`.

The engine workflow checks the release tag, source and manifest. It prepares the five modules and both browser packages. With `EGRET_AGENT_PACKAGES=true` and an `agentTools` record, the job adds `@egret/guide` and `create-egret` by passing `--agent-tools` to `tools/publish-registry.mjs`. An independent job without OIDC permission installs by name, checks both CLI versions and creates a 3D sample.

RSDK and Egret Migrate releases reach npm the same way, and only that way. `@egret/rsdk`, `@egret/rsdk-build-tools` and `@egret/migrate` each name the same repository, workflow file and environment as their trusted publisher. Run the npm workflow with the `rsdk-v<version>` or `migrate-v<version>` tag, its `source_commit`, and the `manifest_sha256` of `rsdk-release.json` or `migrate-release.json` from the GitHub asset record. A stable tag must be the newest stable release of that product, not of the repository. The workflow takes only the archives the release record lists for npm, runs `node tools/publish-registry.mjs --trusted --product rsdk|migrate --release <directory>`, which holds each archive to the record, publishes and reads it back, and then installs the packages by name and checks their version.

For EGS, use `egs-v<version>` with `egs-release.json`. The workflow verifies `@egret/egs` and `@egret/egs-client` and plays two games in an empty consumer. Follow the [first publication and recovery procedure](https://github.com/cnedwin/Egret_rebuild/blob/main/GameServer/release/README.md) before enabling trusted updates. Wing uses a separate workflow.

For [Egret Bones](https://github.com/cnedwin/Egret_rebuild/blob/main/Bones/README.md), push a stable `bones-vX.Y.Z` tag matching `Bones/manifest.json` on a commit in `main`. After verifying the GitHub assets, `bones-release.yml` sends the tag, source commit and SHA-256 of `bones-release.json` to `npm-publish.yml` on `main`. The release waits for that exact run. It publishes the checked archive under `latest`, tests an unversioned install and the kite example in an empty project, then advances a missing or older `next` and confirms both tags. A newer preview stays on `next`.

If interrupted, open the linked npm run in the release summary before retrying. Rerun the failed job or dispatch the npm workflow with the same three values. Matching archives are skipped. A different archive for the same version stops publication. Use `tags_only` only when the archive is already live and `latest` is correct.

For all fifteen packages in this workflow (nine engine, two RSDK, one Migrate, two EGS and one Bones), enable **Allow npm dist-tag** alongside **Allow npm publish** on the existing [trusted publisher](https://docs.npmjs.com/trusted-publishers/#managing-dist-tags-with-trusted-publishing) for `cnedwin/Egret_rebuild`, `npm-publish.yml`, environment `npm`. The tag synchronization job verifies and uses npm CLI 11.21.0 with OIDC. No stored npm token or change to the project's Node version is needed.

The workflow checks tags before publishing. Stable releases publish to `latest`. After integrity and installation checks, the job fills missing or older `next` tags and keeps newer previews. For example, publishing 7.3.0 keeps `next` at 7.4.0-rc.1. A prerelease publishes only to `next` and must exceed `latest` and not trail an existing preview. The five products have independent versions. An outdated dispatch, unreadable tags or failed readback fails the job.

Inspect with `EGRET_AGENT_PACKAGES=true node tools/check-npm-next.mjs --plan v7.3.1` or supply an `rsdk-v`, `egs-v`, `bones-v` or `migrate-v` tag. To repair tags only, run the same workflow on `main` with the same three release inputs and select `tags_only`. Every npm archive must already match its recorded integrity. For stable releases, `latest` must match the release. This mode never publishes or changes `latest`. Sequential writes can partially succeed. Check the summary, fix any permission errors and rerun. The job rechecks before each retry, skips current tags and confirms the whole product from the public registry. Use this workflow as the only tag writer. Its concurrency group serializes runs, but npm has no conditional tag update to guard against an external write between a read and a write.

For staged publishing, select the files in the `registry` array, in order. Never select by filename pattern. Include `agentTools` only after explicitly authorizing both tool packages and checking ownership. The publication script requires `--agent-tools` for that choice. Verify each selected archive against the manifest, then run `npm stage publish <archive> --tag latest --access public` for each selected file. After approval on npm, read back `dist.integrity` and `dist-tags` for every public package and install by name in an empty project. Use `--tag next` when staging a candidate.

Use an unpublished version to rehearse the five modules and two agent tools. For an extracted source tree without Git metadata, append `--source-commit <full-sha>` to both the pack and verify commands. Use the original 40-character commit ID. In a checkout it must match HEAD.

```sh
node tools/build.mjs
node tools/pack-release.mjs --version 0.0.0-check.1 --out ../release
node tools/verify-release.mjs --version 0.0.0-check.1 --archives ../release
node tools/publish-registry.mjs --release ../release --dry-run
```

The install check uses a second set of archives with local file URLs so it can run before publication. A second project installs all five registry modules and both agent tools together, checks version resolution and exercises the offline guide and both game starters. npm downloads third-party dependencies, and the check compares the package payloads against the release archives.

## Publish a stable Wing release to npm

Use this procedure with a revision of `wing.yml` that includes both the public npm publish job and its install check.

**One-time setup.** In the npmjs.com settings for `@egret/wing` only, add a GitHub Actions trusted publisher for repository `cnedwin/Egret_rebuild`, workflow filename `wing.yml` and environment `npm`. Enable **Allow npm publish** for direct publishing and leave **Allow npm dist-tag** disabled. The publish command sets `latest` when it uploads the tarball. [npm trusted publisher settings](https://docs.npmjs.com/trusted-publishers/)

1. A stable `wing-vX.Y.Z` tag triggers `wing.yml` directly. Once the GitHub Release contains the Windows installer and `SHA256SUMS.txt`, the workflow calls `wing-packages.yml` with the tag and its exact source commit.
2. The reusable workflow builds both registry tarballs from that commit, tests each on Linux, Windows and macOS, then publishes and verifies `@cnedwin/egret-wing` on GitHub Packages. The public npm job in `wing.yml` takes the tested `@egret/wing` tarball from the same immutable workflow artifact and checks its integrity against the packaging receipt.
3. The publish job runs in the `npm` environment and uses OIDC to publish those exact bytes to public npm with `--tag latest`. A separate job with no registry credentials or publish permission runs `npm install @egret/wing` in an empty project. It launches the installed `egret-wing --no-open --port=0` and checks that `/api/health` returns HTTP 200 with `appVersion` equal to the tagged version.

**Recovery.** If the version is missing from public npm, rerun the failed jobs in the original stable tag run, or dispatch `wing.yml` with that exact release tag selected as the workflow ref and leave both inputs empty. Only a run on the release tag can upload a new npm version. This ensures npm provenance identifies the tagged commit SHA.

For recovery from `main`, dispatch `wing.yml` with the existing stable release tag as `tag` and its full 40-character commit SHA as `source_commit`. This run can resume a missing GitHub Packages publication. On public npm it can verify an already-published version while that version still holds the `latest` tag. It checks the tarball against the tested archive, runs `npm install @egret/wing` anonymously in an empty project, then starts the installed CLI and checks `/api/health`.

Keep Wing release and recovery runs serialized through the final CLI health check so a later run cannot move `latest` during verification. [Wing workflow runs](https://github.com/cnedwin/Egret_rebuild/actions/workflows/wing.yml)

## Package the browser distributions from release assets

Maintainers download the assets from the matching GitHub release into one directory and read the SHA-256 of `release.json` from its GitHub asset record. The following command verifies the released scripts and notices and writes two npm archives. Supply a new output directory.

    node tools/pack-browser-npm.mjs --release <downloaded-release-directory> --manifest-sha256 <sha256-from-github> --out <new-directory>

The [GitHub Packages workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/publish-github-browser.yml) runs from `main`. Enter the published stable `tag`, its 40-character `source_commit` and the 64-character `manifest_sha256` from the GitHub asset record for `release.json`. The workflow verifies the tag, commit and manifest, adds a missing version to the repository’s package, and checks the integrity of an existing version on retry. Starting with 7.0.3, both the packer and the package guides come from that verified tag. It builds the combined archive with `--target github`, then installs the published package in an empty project. The run summary reports package visibility. Use the package settings to grant community access if the result is `private`. [Package access and visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

## Earlier engineering preview evidence

- `tests/repository/pack-release.test.mjs`: versions and addresses, the manifest, refusals, and the contents of the module and agent tool archives.
- On Linux with Node 26.7.0 and npm, the archives of `0.1.0-preview.1` were installed into a clean project outside the repository, and `@egret/engine`, `@egret/engine/web/game`, `@egret/project` and `@egret/spine` were imported there.

A pre-release rehearsal installed the engine from locally addressed archives in a new Windows project. Headless Edge 157 rendered the square, advanced it by 32 stage units on a click, then by 64 on Space after editing and reloading. The archive-install check uses npm. Independent newcomer, display timing and other package managers have separate acceptance. [Handoff status](https://github.com/cnedwin/Egret_rebuild/issues/93)

[Preview.1](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) was built from commit `51b12255`. The seven public downloads matched their GitHub SHA-256 digests. A fresh npm project installed the starter's engine, runtime and contracts from the release URLs. A separate installation imported the project and Spine entries and matched all five Egret packages against their tarballs. Windows Edge and Galaxy Z Fold7 Chrome rendered the same game bundles through WebGPU and WebGL2. Changing `STEP` from 32 to 64 doubled the distance observed on each device. The [handoff record](https://github.com/cnedwin/Egret_rebuild/issues/93#issuecomment-6967204747) gives the bundle sizes and the time from navigation to the observed movement, including automated input and pixel capture. Independent newcomer and network startup acceptance remain open.

## Limits

- A release cannot be changed once its tag is used: make a new version.
- An address is longer than a package name and does not take a version range; install from the registry for both. `7.0.1-rc.3` was the first version published to npm.
- `@egret/spine` needs `@esotericsoftware/spine-core` 4.3.13, which has its own licence; see the package's README.
