# Automatic ASTC textures for iOS

[简体中文](../../Cns/docs/rsdk-ios-astc.md)

A Wing 3D game can keep its ordinary GLB files and image API. Re-export older projects with the current Wing adapter to include the automatic model declaration. When an iOS project uses the Wing world adapter and the native world page registry, `prepare.mjs --project` on a Mac looks for opaque base-color textures. The build uses the Apple SDK's `AppleTextureEncoder.h` and `libate` to generate ASTC 4×4 sRGB mip chains. No game setting, downloaded compressor or on-device encoder is required.

## Storage and image quality

The game still has its original pixel path for edits, recovery and fallback. The additional cache occupies at most 10 MiB, including a 128 KiB index allowance. Its budget is one quarter of the unique GLB bytes scanned, clamped to 1–10 MiB. A second cap for the compressed chains uses the largest of 1 MiB, one sixteenth of scanned GLB bytes and seven eighths of estimated archive savings. The build compares raw DEFLATE sizes for up to 256 MiB of model and audio inputs and credits each physical replacement once. This estimate excludes signing, the index and other archive overhead. Check the actual exported IPA for delivery size. Preparation inspects up to 256 MiB of staged GLBs, at most 8 MiB each, and up to 128 distinct embedded images. It checks the staged file digest before reading image ranges in the internal binary buffer. External URIs are never fetched.

Only opaque PNG and JPEG inputs in opaque base-color slots qualify. Both dimensions of a candidate base must be at least 128. Multi-material models and smaller encoded inputs have priority. For libraries with more than eight images, each single-material input may add at most 1 MiB of blocks. If an input exceeds its share, smaller bases can still qualify. The cache never forces a reduction in resolution.

Wing can select a smaller base under pressure. Each such base has its own exact RGBA SHA-256. Within a chain, mip generation averages in linear light down to 1×1. The build decodes the blocks and measures RGB root mean square error over the complete chain on a 0–255 scale. A separate chain must score at most 5. A smaller base may reuse a larger chain's tail only at 4 or below. This matters for high contrast. A black and white checkerboard averages to code 128 under Wing's byte rule and about 188 under linear-light filtering. These two bases need distinct data.

## Publication and recovery

The player checks for [Apple GPU family 2 or later](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf). Only the Wing adapter separates its world slots from the HUD and enables this route on an eligible host. A registry page must be used exclusively as an opaque base color. Shared registries keep ordinary RGBA pages. HUDs, text, ordinary 2D pages, environment faces, emissive and material data maps stay on their existing paths. Before a Metal upload, dimensions and pixel bytes must match the cache, and the selected block range must have the exact size and SHA-256. A changed pixel, absent cache, corrupt payload, unsupported device or failed compressed allocation selects the ordinary RGBA path, subject to its existing limits. An unavailable Mac encoder leaves the original game usable.

Metal uploads every matching level directly and charges the selected blocks against the [texture limit of the player](native-texture-memory.md). The CPU image and JS transfer still exist. The optional cache saves GPU payload and per-upload mip generation in exchange for package space. The separate [authored ETC2 path](rsdk-native-compressed-etc2.md) keeps its own admission rules.

## Verification

Run these commands from a built checkout on a Metal-capable Mac.

```bash
node --test runtime-sdk/ios/astc.test.mjs
node runtime-sdk/ios/check-metal-project.mjs
python3 -B -m unittest discover -s runtime-sdk/ios -p test_package_game.py
```

On Apple M4 Pro, macOS 27.2.1 and Xcode 27.2, the 256×256 checkerboard used 87,408 bytes of ASTC payload versus 349,524 bytes for the RGBA mip chain. The 144×96 Metal render matched the RGBA reference within two code values per channel. The center probe is 206 after ACES and sRGB conversion. The checks also cover shared tails, a distinct reduced base, corruption, fallback, HUD exclusion and release.

A local preparation of the [pinned Shanhai game](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai) with 47 original GLBs produced 27 eligible chains in 17 block files before applying the compressed size cap. The index and payload occupied 10,342,945 bytes. Reuse saved 2,742,048 bytes against storing those chains separately. With both caps, the same inputs produced 9 chains in 4 block files. The index and payload occupied 6,391,316 bytes, including 6,389,952 bytes of blocks. Sharing saved 2,015,472 bytes. The development IPA went from 89,510,548 to 85,869,040 bytes. On an iPhone 15 Pro Max, both eligible first-screen pages used ASTC, with 6,291,552 bytes of compressed mip data versus 25,165,808 bytes of equivalent RGBA data. These are payload sizes for this sample. Actual device use depends on the scene, selected dimensions and decoder output. Compare `MetalFrame` counters `astcUploads` and `astcCandidates` for hits, and `astcBytes` and `astcRgbaBytes` for cumulative equivalent payloads on hits. A renderer rebuild starts a new count. Phone memory, temperature and frame time require separate measurements.
