# World3D textures for desktop graphics cards

English | [简体中文](../../Cns/docs/world3d-desktop-textures.md)

Large, realistic open worlds need more texture detail than graphics memory holds. World3D offers three things for it: BC5 normal maps, BC6H light, and textures whose large levels are read while the game runs. Nothing changes for a game that uses none of them.

`parseKtx23D` and `parseKtx2Cube3D` still return RGBA8 or one of the six original `CompressedFormat3D` formats. For a game that already has a table of those six formats, the original readers remain safe. A desktop-only file needs the desktop reader or, for a 2D texture, a transcoder that returns one of the original formats.

The original `COMPRESSED_BLOCK_BYTES_3D` table still enumerates, copies with spread and serializes to JSON with six keys. Its new read-only members `bc5` and `bc6h` are non-enumerable, so a spread copy omits them. Their types are optional. Both names are included in `keyof typeof COMPRESSED_BLOCK_BYTES_3D`, so code assigning that type to `CompressedFormat3D` can fail to compile. Type an exhaustive six-format table as `Record<CompressedFormat3D, number>` and its keys as `CompressedFormat3D`. Use `BLOCK_BYTES_3D` and `BlockFormat3D` for all eight.

The desktop reader unpacks BC5, BC6H and half-float levels directly when the built-in Basis adapter is installed. A custom decoder still takes precedence on supercompressed files. Return one representation per texture, either a block chain or pixel data.

For all eight block formats, including BC5 and BC6H, use `BlockFormat3D`, `BlockPixels3D` and `isBlockPixels3D`. The wider readers return `DesktopKtx2Result3D` and `DesktopKtx2CubeResult3D`. Test for `isHalfFloatPixels3D` before treating uncompressed data as bytes. `loadTexture3D` and the glTF loader already use the wider reader.

## BC5 normal maps

A BC5 file stores the two slopes of a normal map, and the shader works out the third direction. It takes a quarter of the memory of RGBA8. Use it as any normal map:

```js
import { createStandardMaterial3D } from '@egret/engine/world3d';
import { loadTexture3D } from '@egret/engine/webgpu/world3d';

const normalMap = await loadTexture3D('/stone-normal.ktx2', { colorSpace: 'linear' });
const stone = createStandardMaterial3D({ normalMap, normalScale: 0.8 });
```

`normalScale` and `invertNormalMapY` work as before. A glTF file may name a BC5 file as its `normalTexture` through `KHR_texture_basisu`. Basis Universal normal maps are transcoded as before, to BC7 on a desktop card, because the transcoder that ships with the project cannot put red and green into the two halves of a BC5 block.

## BC6H light

BC6H stores light above 1 at one byte a texel. `parseKtx2Desktop3D` reads such a file, and `parseKtx2DesktopCube3D` reads six faces for `CubeTexture3D`, which `scene.background` and `scene.environment` take. A material reads it as `map`, `emissiveMap` or `lightMap`. Textures also take half floats, `{ width, height, data: Uint16Array }` with four values a texel, and KTX2 files that hold them.

BC5, BC6H and half floats hold linear data. Leave `colorSpace` out or give `'linear'`; `'srgb'` is refused.

Where a card has neither format, the renderer decodes the blocks: BC5 to RGBA8, and BC6H to half floats, which keep light above 1. It starts at the level 1024 texels wide, so the texture is softer and never missing. `renderer.supportsBlockFormat?.('bc5')` says which way it goes, and `decodeBlockTexture3D` does the same on request.

Keep `supportsCompressedFormat` for the original six formats. Both built-in renderers provide `supportsBlockFormat` for all eight. A custom renderer can omit it. If it does, do not assume native support for BC5 or BC6H.

## Encode the files

```text
node tools/encode-textures3d.mjs stone-normal.png --format bc5 --flip-y --check
node tools/encode-textures3d.mjs stone.png --format bc7 --flip-y
node tools/encode-textures3d.mjs sky.hdr --format bc6h --cube 512
```

Every file holds all its smaller levels. Normal maps are averaged as directions and brought back to full length, and colours are averaged in linear light. `--check` reads the file back and prints its distance from the picture.

`loadTexture3D` turns a PNG over, and nothing can turn blocks over. Give `--flip-y` for textures on the engine's own shapes, and leave it out for a glTF model.

## Textures that stream

```js
import { createStandardMaterial3D } from '@egret/engine/world3d';
import { loadStreamedTexture3D } from '@egret/engine/webgpu/world3d';

renderer.textureStreaming.budgetBytes = 512 * 1024 * 1024;
const map = await loadStreamedTexture3D('/stone.ktx2', { wrapS: 'repeat', wrapT: 'repeat' });
const wall = createStandardMaterial3D({ map });
```

The texture opens with its levels of 128 texels and smaller. From then on each frame works out how many texels fall on a pixel of the nearest place that shows it, reads the levels that are missing, two at a time, and gives levels back when the budget is needed elsewhere. A new level fades in over `fadeSeconds`.

The file is plain KTX2 without supercompression, so the server needs only range requests. A server that sends whole files works, and the whole file then stays in memory. `createStreamedTexture3D` takes a function in place of an address, for packages and generated pictures.

| `renderer.textureStreaming` | Meaning | Default |
| --- | --- | --- |
| `budgetBytes` | Memory for all streamed textures, replacements under way included | 256 MiB |
| `uploadBytesPerFrame` | Most bytes handed to the card in one frame, but at least one row of 4 x 4 blocks | 4 MiB |
| `uploadMsPerFrame` | Uploading stops for the frame after this time | 1 |
| `maxReads` | Textures reading finer levels or waiting to upload them | 4 |
| `readTimeoutMs` | Streaming time allowed for one range of levels, in milliseconds. Set to 0 to disable | 30000 |
| `fadeSeconds` | How long a level takes to come in | 0.3 |
| `detailBias` | Levels coarser, or finer when below 0 | 0 |

`detailScale` on a texture asks for more or less detail for it alone.

The renderer checks `readTimeoutMs` only when streaming advances. Each update counts at most 100 ms, even after a long pause. The limit covers reads the renderer starts after opening the texture. It excludes the initial load, direct calls to `readLevels`, upload time and GPU fences. Set a separate network timeout in your reader and honour its cancellation signal.

At the limit, the renderer asks the reader to stop, keeps the current levels and frees the replacement budget. If the view still needs the data, the first retry can start after one second. Late replies cannot replace a newer result. Readers that ignore cancellation still count until they settle. Two outstanding reads for one texture hold up further reads for it. Across textures, the renderer stops starting reads for finer levels at `maxReads + 2` outstanding calls, including cancelled ones.

`renderer.info.textureStreaming` says what happens. `residentBytes` and `pendingBytes` are the memory held and on its way. `budgetBias` is above 0 while the budget is too small for the view, and every texture is then that many levels coarser. `unsupported` counts BC textures that the card cannot read: their small levels are decoded and they stay at those. An ETC2 or ASTC file on a card without its format stops the render with an error, as any texture in that format does. Give `supports: renderer.supportsCompressedFormat.bind(renderer)` to have either refused at loading. `failures` and `lastError` describe reads that failed; they are tried again after a pause that grows to 30 seconds. Read the counters from `renderer.info` each time, because a restored WebGL2 context brings new ones.

`readLevels(first, end, signal)` reads whole mip levels from `first` up to but excluding `end`. Cancelling the request or disposing the texture before the read completes rejects the promise, even if the reader still returns bytes.

## Limits

- The small levels are never given up. A texture that comes into sight brings them at once, so many at a time can pass the budget for some frames.
- WebGPU copies the levels it has into the larger texture. WebGL2 cannot copy blocks, and reads and uploads every level of the new texture.
- Work moves on only in frames that are drawn.
- GPU particles and materials with `screenSpace` say nothing about their size: their textures are read in full, as the budget allows. A mesh that a custom shader moves is measured where its geometry and matrices put it; raise `detailScale` when the shader brings it closer.
- Up to 8192 instances are measured in a frame, shared among the instanced meshes in view. Larger crowds take several frames, so a texture can be asked for a little later.
- A streamed texture is saved in a scene only by its key: give `textureKey` to `serializeScene3D`. Its pixels cannot be replaced, and `flipY` is refused.
- Sides that are powers of two stream. A file with other sides opens only when it is small.
- Signed BC5 and BC6H files are refused.
- Native players take textures of eight bits a color with readable pixels. They leave out textures of compressed blocks, of half floats and of `loadStreamedTexture3D`: the surface keeps its color without that picture, and `game.adaptations` holds `image-left-out`. Give a native build PNG or JPEG pictures, chosen where the game loads them. `renderer.textureStreaming` can be set there and does nothing.

## Measured

An Apple M4 Pro with Microsoft Edge 159, headless, at 1920 x 1080, on 2026-12-30, while other work ran on the machine. The scene `examples/open-world/textures.mjs` walks for 45 seconds past forty 4096 x 4096 textures, 640 MiB in all, with a budget of 512 MiB. Two runs on each backend agreed.

| | WebGPU | WebGL2 |
| --- | --- | --- |
| Most memory held, replacements included | 510 MiB | 510 MiB |
| Longest CPU time of one frame's uploads | 1.1 ms | 0.8 ms |
| Most bytes in one frame | 4 MiB | 4 MiB |
| Longest time from frame to frame | 16.8 ms | 16.8 ms |

The times hold while the display paces the frames. With the browser's frame limit switched off, uploads wait for the card and took up to 99 ms in one run.

A 1024 x 1024 cobble map drawn at 1280 x 720 from RGBA8 and from BC5 differed by 0.65 of 255 on average. 1.9% of the values differed by more than 8, at the edges of stones. The two took 5,592,404 and 1,398,128 bytes.

Windows with a graphics card of its own, Safari and Firefox were not tried.
