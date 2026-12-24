# Compressed 2D textures (KTX2)

English | [简体中文](../../Cns/docs/compressed-textures-2d.md)

A 2D page loaded from a KTX2 file stays block-compressed on the device: ASTC 4x4, BC7 or ETC2 RGBA8, one byte a pixel, a quarter of the four bytes an RGBA8 page takes. A 2048 by 2048 picture takes 4 MiB instead of 16 MiB, so the same frame and residency budgets hold four times the pages. The files hold UASTC 4x4 from [Basis Universal](https://github.com/BinomialLLC/basis_universal) 2.50, which a transcoder turns into the format the device samples when the picture loads. A device with none of the three formats gets RGBA8 from the same file, and the game runs as with PNG.

The gain is GPU memory, not download size. A KTX2 file is usually smaller than the PNG it replaces and larger than a WebP or JPEG of the same picture, and the transcoder adds about 1.1 MB to the first load (465 KB with gzip).

The engine does not bundle the transcoder. The game serves the official `basis_transcoder.js` and `basis_transcoder.wasm` and names them; an engine copy that `tools/vendor-game.mjs` makes with `@egret/engine/web/ktx2` brings them under `vendor/basis/` with their LICENSE and NOTICE.

## Public use

`play`, `createBrowserGame` and the World3D `play3d` and `play3dAttached` take a `ktx2` option, a `BrowserKtx2Options`. With it, `game.image(url)` and `game.browser.loadTexture(url)` load a KTX2 file as they load a PNG:

```js
import { play } from '@egret/engine/play';

await play({
  width: 960, height: 540,
  ktx2: {
    transcoderUrl: new URL('vendor/basis/basis_transcoder.js', import.meta.url).href,
    wasmUrl: new URL('vendor/basis/basis_transcoder.wasm', import.meta.url).href
  },
  async setup(game) {
    await game.image(new URL('assets/hall.ktx2', import.meta.url).href, { layer: 'world' });
  }
});
```

The file is told by its first 12 bytes, not by its name. With `transcoderUrl` and `wasmUrl`, the game makes its transcoder when the first KTX2 file loads, resolving the two addresses against the page then, and closes it when the game ends; a game that loads none loads no transcoder. An address that cannot be resolved fails that load with `ASSET_LOAD_FAILED`, its cause `KTX2_INVALID`, and a transcoder that could not be made is made again by the next KTX2 file. `ktx2: { transcoder }` lends the game a transcoder made with `@egret/engine/web/ktx2` instead, which the game does not close:

| Name | What it does |
| --- | --- |
| `createBasisWorkerTranscoder2D({ transcoderUrl, wasmUrl, workers })` | Transcodes in 1 to 4 Workers, 1 when `workers` is left out. The two addresses are read against the page. |
| `createBasisTranscoder2D(module)` | Transcodes on the calling thread with a Basis module the game loaded and initialized. |
| `decodeKtx2Image2D(bytes, { transcoder, formats }, signal)` | Checks a file and transcodes it to the first supported format in the order ASTC 4×4, BC7, ETC2 RGBA8, or to RGBA8 with straight alpha when `formats` is empty. Gives `{ image, width, height }`. |
| `inspectKtx2Image2D(bytes)` | Checks a file without transcoding it and gives its `width`, `height` and `hasAlpha`. |

`play` and `createBrowserGame` transcode each picture for the `compressedPageFormats` their Host lists as it is decoded, the first of ASTC 4x4, BC7 and ETC2 RGBA8: a picture decoded while the context or device is lost is RGBA8, and one already decoded keeps its format. The other loaders take a `Ktx2TextureOptions2D`, `{ transcoder, formats }`, whose transcoder they borrow and never close: the kit's `decodeBrowserImage(bytes, { ktx2 })` and `createBrowserImageTextureProvider({ readBytes, ktx2 })`, and `createManifestContentLoader(engine, manifest, options)`, whose `ManifestContentLoaderOptions` add `ktx2` to those of its byte source. `formats` is a list, read as each picture is decoded, or a function called then; a game that makes its Host with `createSharedWebGL2Host` or `createSharedWebGPUHost` gives `() => host.compressedPageFormats ?? []`. An option of another shape is refused with `KTX2_INVALID` when the loader takes it.

A manifest entry that the content build makes for a KTX2 picture is an `image` entry with importer `egret.ktx2-uastc` 1.0.0, artifact format `ktx2-uastc/1` and media type `image/ktx2`; atlases and sequences depend on it as on a PNG entry. A manifest with such an entry needs the `ktx2` option when its loader is made, or the loader is refused with `CONTENT_KTX2_TRANSCODER_REQUIRED` before anything loads. Its KTX2 entries are checked for length and SHA-256 as its PNG entries are, and share their two decode permits and their deadline; `getStatus().ktx2` counts their jobs and bytes. Closing the loader cancels them and waits for transcodes already started.

The built-in loader always provides these counters and reports zeros for a manifest without KTX2 images. Older custom loaders can omit this field. Use `loader.getStatus().ktx2?.current.jobs ?? 0` to read the job count with either implementation.

The workers run from a script the engine makes as a `blob:` address. A page with a content security policy allows `worker-src blob:`, the transcoder's address in `script-src` and `connect-src`, and, where the browser asks for it, `'wasm-unsafe-eval'`.

## The files a 2D page takes

| Field | Value |
| --- | --- |
| Payload | UASTC LDR 4x4: vkFormat 0, colour model 166, one sample of RGB or RGBA |
| Transfer function | sRGB |
| Alpha | Premultiplied by the [page rule](shared-render-profile-contract.md), with the premultiplied flag set, when the file stores alpha |
| Supercompression | Zstandard or none |
| Levels, layers, faces, depth | One level of one 2D picture |
| Size | At most 4096 on a side and 4,194,304 pixels, rounded up to whole blocks; the file at most 8 MiB |

A file that differs in any of these is refused with `KTX2_INVALID`, its cause naming the check. Nothing is guessed: a file with straight alpha, or another Basis payload such as ETC1S, is not shown with wrong colours. World3D reads such files through its own [KTX2 reader](world3d.md).

The sides need not be multiples of 4. The file holds whole 4 by 4 blocks, its last row and column of blocks padded by the encoder, and its header holds the size of the picture. A compressed page is uploaded with the padded size, and the texture is the crop of the picture's own size at the top left of the blocks: its `width`, `height` and `sourceRect`, its hit area and its repeat period are those of the picture, and sprite sheets, atlases and sequences read their frames within it. The encoder fills the padding by repeating the edge pixels, so linear filtering brings no fringe in at the right and bottom edges. A picture whose padded size passes 4,194,304 pixels, 2047 by 2049 for one, is refused.

## On the device

| Host | ASTC 4x4 | BC7 | ETC2 RGBA8 |
| --- | --- | --- | --- |
| WebGL2, `sampling: 'exact'` | `WEBGL_compressed_texture_astc` with the `ldr` profile, UNORM | `EXT_texture_compression_bptc`, UNORM | `WEBGL_compressed_texture_etc`, UNORM |
| WebGL2, `sampling: 'hardware'` | the same extension, sRGB | the same extension, sRGB | the same extension, sRGB |
| WebGPU | `texture-compression-astc`, `astc-4x4-unorm-srgb` | `texture-compression-bc`, `bc7-rgba-unorm-srgb` | `texture-compression-etc2`, `etc2-rgba8unorm-srgb` |

A WebGL2 Host asks for the three extensions for each context, again after a restored context, and lists formats only while it is active; see the [WebGL2 executor](webgl2-executor-contract.md). A WebGPU Host that requests its own device asks the adapter for the features it offers, as `createBrowserGame` does when it chooses the backend; a borrowed device keeps the features it has. `host.compressedPageFormats` lists what the Host samples now, and is empty before it is ready, while it is lost or recovering, and once it is stopped or closed. The shaders are those of RGBA8 pages: in exact mode the shader reads the sRGB codes and decodes them, in hardware mode and on WebGPU the sampler does.

A frame that draws a compressed page in a format its Host does not list is refused with `WEBGL2_FRAME_PROFILE_UNSUPPORTED` or `WEBGPU_FRAME_PROFILE_UNSUPPORTED`. A compressed page is charged the bytes of its blocks, in the frame and in the [budget of page textures](shared-render-profile-contract.md#page-textures). After a lost context or device, the Host uploads it again from the blocks the Engine keeps.

## Limits

- **One level.** `play` draws a compressed picture with linear filtering from its one level, where it draws a PNG from smaller copies too, so a picture drawn far below its size can shimmer. A material with `mipmapFilter: 'linear'` that draws a compressed page refuses the frame with the profile code. Keep such pictures as PNG.
- **Custom Hosts.** Read `page.compressedSource ?? page.source`. A block page has no straight pixels. Reading its RGBA-only `source` or `sourceRepresentation` throws `TEXTURE_IMAGE_COMPRESSED`. Both fields keep their original types for existing games.
- **No pixels on the CPU.** `texture.imageData` of a compressed texture throws `TEXTURE_IMAGE_COMPRESSED`; `texture.compressedImageData` gives the blocks. Masks and hit tests by pixel need a PNG. The kit's `maxPixels` and `maxEdge` do not apply: a KTX2 picture is never scaled.
- **Spine pages and native replay stay PNG.** The Spine loader refuses a KTX2 page with `SPINE_PAGE_PROFILE_FAILED` when it is made. The native players of the runtime SDK replay RGBA pages: their project frames refuse a compressed page, and their play sessions check the `ktx2` option without using it.
- **Fonts and pixel art.** A 4 by 4 block shows at glyph edges and at the hard edges of pixel art; keep those as PNG.
- **Neighbouring regions.** Two regions of one atlas in the same 4 by 4 block share its error. Give regions sizes and gaps in multiples of 4.
- **A replaced WebGPU device.** A picture is transcoded for the formats of the device it loads on. If WebGPU replaces a lost device with one that lacks that format, frames that draw the picture are refused until it is loaded again.

## Without a compressed format

When `formats` is empty, the transcoder decodes the file to RGBA8 and the loader returns the picture to straight alpha, so the page is made and drawn as a PNG page is. A colour of the page rule premultiplies back to itself, so that page holds the bytes the transcoder returned. When the game loads a KTX2 file with no `ktx2` option, the load is refused with `KTX2_TRANSCODER_REQUIRED`. A worker that cannot start or cannot load the transcoder refuses what waits with `KTX2_TRANSCODE_FAILED`, the cause attached, and the next load starts a new one; a closed transcoder refuses with `KTX2_TRANSCODER_CLOSED`.

A load that is cancelled while it waits for a worker is taken out of the queue. One that a worker already started finishes there, and its result is dropped.

## Making KTX2 files

The content build encodes a picture with the importer `egret.ktx2-uastc` (see the [content build](content-build-pipeline.md)). It premultiplies the picture with `premultiplyImageData2D`, the function the engine uses for PNG pages, encodes UASTC 4x4 at quality 100 without rate-distortion optimisation, compresses it with Zstandard and sets the premultiplied flag. It decodes the result again and reports the PSNR of colour and alpha and of the worst 32 by 32 tile; below 34 dB it warns with `KTX2_LOW_PSNR` and suggests keeping the PNG. The encoder is Basis Universal 2.50 under `third-party/basis-universal-2.50`, run in Node; it is never part of a game.

Measured on 2026-12-19 on 16 pictures of the games repository with these settings: the eight PNG originals, 3,739 KB in all, became 1,353 KB; six of them took 33 to 54 percent of their PNG bytes, a soft mist 6 percent and a light beam 77 percent. On ASTC their pages came out at 34 to 57 dB, a bitmap font and pixel art near 34 dB. The eight pictures stored as WebP or JPEG became 1.0 to 2.9 times larger as KTX2. On an Apple M4 Pro, transcoding a 1.6 megapixel picture took 8 to 14 ms in Node.

## Moving a 7.x game

`tools/migrate-ktx2.mjs` moves the PNG pictures of a game made with 7.x to KTX2:

```bash
node tools/migrate-ktx2.mjs ../MyGame
```

```bash
node tools/migrate-ktx2.mjs ../MyGame --write
```

Without `--write` it prints what it would do and writes nothing. For each PNG it decides one of three things:

- **Move.** Every address of the picture in the game's code is given straight to `loadTexture` or `image`, through a constant or through a one-parameter helper such as `art('hero.png')`, and the encoded file keeps at least 34 dB (`--min-psnr`). With `--write` the tool writes `<name>.ktx2` beside the PNG and changes those addresses.
- **Change by hand.** An address is built at run time, kept in a list, or named in a data file. The tool names the file and line. `--convert-manual` writes the KTX2 file for such a picture as well.
- **Stay PNG.** A Spine atlas or a font names it, a World3D loader reads it, only pages and style sheets name it, its name says it is a font or pixel art, it is larger than the limits, the encoded file falls below the quality limit, or no address of it was found.

With `--write` it also adds the `ktx2` option to the object given to `play`, `createBrowserGame`, `play3d` or `play3dAttached`, and refreshes the engine copy from this checkout with the entries it had and `@egret/engine/web/ktx2`. The tool keeps the original PNGs. Check dynamic references before removing any flagged file. If the engine copy cannot be refreshed, the game keeps its original image paths. Identical KTX2 files are reused. A different file, link or directory at a target path stops the operation before any pictures or addresses change. `--skip <path>` keeps a picture as PNG, and `--json <file>` writes the whole report.

The refresh brings the engine of this checkout. When the copy was made before 7.3.0 the tool says so: read `node vendor/egret.mjs guide changed-in-7-3` and check the screen stack after the refresh. Run the game's own checks and look at the moved pictures before publishing.

## What was checked

On 2026-12-19, on an Apple M4 Pro with Node 26.7.0:

- In Node, with no GPU: the reader and checks of the files (`tests/web/ktx2-images.test.mjs`); the workers, with stand-in `self`, `importScripts` and `fetch` (`tests/rendering/ktx2-basis-worker-unit.test.mjs`); the WebGL2 and WebGPU Hosts with test-owned GL and GPU ports, for their extensions and features, uploads by whole rows of blocks, budgets, refusals and uploads again after a lost context (`tests/rendering/shared-webgl2-compressed.test.mjs`, `tests/rendering/shared-webgpu-compressed.test.mjs`); and that the engine's page premultiply equals `premultiplyImageData2D` for all 65,536 pairs of colour and alpha (`tests/rendering/shared-page-premultiply.test.mjs`).
- With the official encoder and transcoder 2.50 in Node: the content build importer and its PSNR (`tests/content/content-ktx2-encoder.test.mjs`, `tests/content/content-ktx2-build.test.mjs`); a built manifest loaded from a local HTTP server with Node's `fetch` and transcoded to ASTC 4x4, BC7, ETC2 RGBA8 and RGBA8 (`tests/resources/manifest-ktx2-content.test.mjs`); and the files the migration writes, decoded at their own size over padded blocks (`tests/repository/migrate-ktx2.test.mjs`).
- Games, `play` and the kit with stand-in pages and transcoders (`tests/web/ktx2-loading.test.mjs`), and the refusals of compressed pages by native project frames and of KTX2 pages by the Spine loader.
- In headless Edge 159 with Playwright 1.63.0, the `shared-webgl2` and `shared-webgpu` browser gates pass with the changed Hosts. Their cases draw RGBA pages: they show the PNG path unchanged, not compressed pages.
- A dry run of the migration over a copy of a 7.x card game of the games repository with 41 PNG pictures: one moves (768 by 512, 365 KiB to 144 KiB, 38.0 dB, GPU memory 1,536 KiB to 384 KiB); five are to change by hand, their addresses built at run time by the UI; 35 stay PNG, named by a Spine atlas.
- With `--write` on another copy, the migrated game ran in headless Edge 159: it loaded `tiles.ktx2`, the official transcoder and its WebAssembly, and wrote nothing to the console. On WebGL2 (`sampling: 'exact'`) the Host made the 768 by 512 page ASTC 4x4 (`0x93B0`) and wrote it with `compressedTexSubImage2D`; the same pieces on screen came out at 45.0 and 45.6 dB against the PNG game. With the game's backend changed to WebGPU, the device had the three compression features and the page was `astc-4x4-unorm-srgb`.

Not checked: BC7, ETC2 RGBA8 and the RGBA8 fallback in a browser, phones, Safari and Firefox.

## Open

- The quality of ETC2 RGBA8 was not measured; it is the format of older phones without ASTC.
- Transcoding time on phones was not measured.
- Mipmaps from the file, Spine pages and the atlas baking of Wing are planned for later releases.
