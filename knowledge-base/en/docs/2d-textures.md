# How 2D textures are kept

English | [简体中文](../../Cns/docs/2d-textures.md)

A picture takes room twice: its pixels in memory, and a texture on the graphics device. The engine decides which textures the device holds, by the same rules on WebGL2 and WebGPU. This page says when a picture takes graphics memory, how to have it there before it is drawn, how to read the diagnostics, and what you may set. The exact rules are in the [shared render profile](shared-render-profile-contract.md#page-textures).

## When a picture takes graphics memory

| Moment | What happens |
| --- | --- |
| A game loads or makes a texture | A picture of 64 KiB or more is sent ahead, between frames, where there is room to spare. Smaller ones wait for the first frame that draws them |
| A frame draws a picture for the first time | What was not sent ahead is sent with that frame |
| Later frames draw it | Nothing is sent |
| Nothing draws it any more | It stays while the budget has room, and goes first, the oldest of all, when it has not |
| A lease ends | Its texture goes by the same rules; the pixels go with the last thing that holds them |
| The page goes out of view | What was drawn lately stays, and up to 32 MiB; the rest is let go |

A texture of RGBA8 costs four bytes a pixel, a third more with `mipmaps`: 4 MiB for 1024 by 1024, 16 MiB for 2048 by 2048, and 64 MiB for 4096 by 4096, which is the largest picture. A [KTX2 picture](compressed-textures-2d.md) costs a quarter of that.

A picture that a frame draws is never let go, however many there are. When the device has no room, the largest are drawn at half their width and height, and only then are some left out; the game goes on.

## Have a picture there before it is drawn

`game` on this page is what `play` gives; for a game made with `createBrowserGame`, write `game` for `game.browser`.

```js
const board = await game.browser.loadTexture('board.png');
const pieces = await game.browser.loadTexture('pieces.png');
// Behind a loading screen: resolves when both are on the device.
const all = await game.browser.prepareTextures([board, pieces]);
```

`prepareTextures(textures, { mipmaps })` takes textures or their leases. It works between frames in short turns: 4 ms after a frame, 2 ms when the game already runs slower than about 45 frames a second, and 12 ms while nothing is drawn. It resolves to `true` when every picture is on the device, and to `false` when one has no room without letting go of what is in use, or when the game closes. Give `mipmaps: true` for pictures drawn with smaller copies. A prepared picture is kept for about a minute before a frame draws it. A picture drawn before its turn is not sent twice: the frame sends what is missing. An extra picture that a [custom shader](custom-shaders-2d.md) reads as `kind: 'data'` is a texture of its own, which this call does not make: the first frame that reads it sends it.

A picture loaded without this call is sent ahead too, but only into spare room, and not for ten seconds after the system asked for memory.

**A new scene all at once.** When a frame would send more than 64 MiB of new pictures, the game keeps the last frame on the screen and sends them over a few frames, at most 250 ms, then draws. `game.browser.drawFrame()` returns `undefined` for a frame that waits, and the loop asks again by itself. Prepare the pictures of a scene first and there is no wait. A Host made by hand draws every frame at once unless it is told to wait: `host.holdLargeFrames(250)`.

## Change part of a picture

```js
const lease = await game.browser.createWritableTexture(256, 256); // transparent
minimap.texture = lease.value;
lease.value.write({ x: 32, y: 0, width: 16, height: 16 }, pixels); // 16 * 16 * 4 bytes, straight RGBA
```

Use one writable texture for what changes often, such as a minimap or a drawing, instead of a new texture for each change. The next frame sends the written rectangles alone. Writes that lie close together are sent as one, and of more than eight apart the nearest are joined: at most eight rectangles are sent. A texture drawn with smaller copies, or held at half its size, is sent whole. The engine keeps the pixels, so the picture is right after a lost context. A layer drawn once and kept, such as a static layer, does not follow writes: draw the texture outside it. Outside a game, `createWritableTexture(width, height)` of `@egret/engine` gives the same texture, and its owner disposes it.

## Read the diagnostics

`game.browser.host.getTextureStatus?.()` counts each byte in one place:

| Field | What it says |
| --- | --- |
| `bytes.sources` | Pixels in memory of the pictures this game has drawn or prepared and something still holds |
| `bytes.drawn` | Textures the last frame drew from |
| `bytes.uploaded` | What the last frame had to send |
| `bytes.waiting`, `waiting` | Pictures that wait to be sent ahead |
| `bytes.resident` | Textures on the device that frames can draw from, `drawn` among them |
| `bytes.releasing` | Textures kept only until earlier frames finish |
| `bytes.targets`, `bytes.idle` | Render targets in use, and buffers and targets kept for the next frame |
| `budgetBytes`, `deviceLimitBytes` | What the engine lets the textures fill now, and the most the device was found to hold |
| `hits`, `misses`, `hitRate` | How often a drawn picture was there already |
| `evictions`, `returns` | Pictures let go, and those drawn again within 300 frames of it |
| `allocationFailures`, `halved`, `missing` | Refusals of the device, and what the last frame drew at half its size or left out |

| What you see | What to do |
| --- | --- |
| `uploaded` is above 0 in one frame, with a stutter | Prepare the pictures of the scene |
| `uploaded` is above 0 in every frame | A texture is made anew each frame: use a writable texture, or keep it |
| `returns` keeps growing | The pictures of nearby screens do not fit together: make them smaller, or use KTX2 |
| `halved` or `missing` above 0, or the warning `TEXTURE_MEMORY_SHORT` | One frame draws from more than the device holds: draw fewer or smaller pictures, or use KTX2 |
| `bytes.sources` far above `bytes.resident` | Pictures are held that nothing draws: end their leases |

With `onWarning`, `TEXTURE_MEMORY_SHORT` tells that a device ran short, once, and again only after a minute without it.

These are bytes the engine asked for. A browser tells neither what the graphics driver adds nor how much memory is free.

## What you may set

Usually nothing. The budget starts at 64, 128 or 256 MiB by the memory the device names, grows with what the scene draws from, and shrinks when the device refuses.

- `reportMemoryPressure(level)` of `@egret/engine/web/game` is for a wrapper whose platform warns of low memory, such as a mini-game's memory warning. `'moderate'` lets go of textures nothing drew lately; `'critical'` also of idle buffers and targets, and stops sending ahead for ten seconds. What is drawn stays.
- `maxReadyPageBytes` and `maxFramePageBytes` of a Host made by hand are for a fixed limit. They are kept to exactly, and turn the automatic budget off.

## What was checked

Public tests run both Hosts on stand-in devices that refuse, lose their context and count every byte. `examples/large-pictures/verify-textures.mjs` checks prepared pictures, one of 4096 by 4096, partial writes, a lost WebGL2 context, a scene of 192 MiB and resized filters in headless Edge on macOS, on both backends. No phone was used, and no device was made to run out of memory.

The scenes, games and platforms that the change was checked on are in [2D upgrade: what was accepted](2d-upgrade-acceptance.md).
