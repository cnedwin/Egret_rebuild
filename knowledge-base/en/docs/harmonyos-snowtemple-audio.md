# Prepare SnowTemple dialogue for the HarmonyOS native audio host

[简体中文](../../Cns/docs/harmonyos-snowtemple-audio.md)

The portable SnowTemple campaign uses the original music, ambient sounds, Foley cue offsets and eight Chinese dialogue clips. The HarmonyOS PCM16 mixer can play the game's existing 22,050 Hz mono WAV banks directly. It does not decode MP3. The optional local preparation step converts only the eight authenticated original 24 kHz mono dialogue clips to 24 kHz mono PCM16 RIFF. The shared game selects a prepared dialogue path if the catalog provides it and keeps its original MP3 path otherwise. Android/iOS preparations need not change.

Install the supported Node version and the normal SnowTemple preparation/build prerequisites. Supply the original [SnowTemple source](https://github.com/cnedwin/PortedGamesEgret/tree/main/SnowTemple), local Playwright and a local Chromium executable that can decode the original MP3 files. The source lock identifies the input checkout; its game-asset terms and original attribution continue to apply. Chromium uses an offline audio context without opening a website or sending the media to an external service. No Chromium, Playwright or new codec is included in the delivered RSDK runtime.

Run from the engine checkout into new, separate local output directories:

```sh
node runtime-sdk/examples/snowtemple/lock-full-source.mjs /path/to/SnowTemple > work/snowtemple-source-lock.json
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs /path/to/SnowTemple work/snowtemple-full --full --source-lock work/snowtemple-source-lock.json
node runtime-sdk/examples/snowtemple/prepare-harmony-audio.mjs work/snowtemple-full work/snowtemple-harmony-audio \
  --playwright /path/to/node_modules/playwright --browser /path/to/chrome
node runtime-sdk/harmonyos/prepare.mjs --project work/snowtemple-harmony-audio \
  --esbuild /path/to/esbuild --out work/snowtemple-harmony
```

Build the exported Stage application with the [HarmonyOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md). The conversion refuses to derive a missing or changed original relative to the source lock, a stale prepared driver, an existing destination or an output within the input. Regenerate the full project using the same engine checkout before conversion. It preserves the input's production or diagnostic entry, all original MP3 files, all existing WAV banks and the original Foley cue offsets. It adds WAV files and a derived catalog with SHA-256 receipts at `dialogue/pcm-provenance.json`. Keep the original licensing files with the game. No derived media is checked into Egret.

Re-run the isolated regression:

```sh
node --test runtime-sdk/examples/snowtemple/prepare-harmony-audio.test.mjs
```

On 2026-11-30 Chromium 157.0.8103.6 decoded all eight actual source-lock clips. Each result was non-silent, 24 kHz mono PCM16; the eight output WAVs total 945,536 bytes. Normal and diagnostic preparations produced the same derived fingerprints. A Node check called the actual prepared audio facade and confirmed eight WAV dialogue selections; an unchanged original catalog still selects MP3. This validates preparation and path selection, not acoustic playback, audio latency, a full-device campaign or a general native MP3 decoder. [Conversion receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-snowtemple-dialogue-preparation.json)
