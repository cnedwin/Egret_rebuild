# Native offscreen painting and game audio transport

[简体中文](../../Cns/docs/rsdk-native-offscreen-canvas.md)

Some authored browser games produce maps, character atlases and interface artwork with procedural Canvas2D code. Native GPU presentation does not imply that every texture must be drawn by a GPU. Android offers the optional `host.canvas2d` v1 asset-preparation service: the embedded script records bounded drawing commands, the Android software bitmap rasterizer produces immutable straight sRGB RGBA tiles, and the existing native resource owner publishes those textures to GLES3. No WebView, DOM, second presentation surface or GPU context is created by this service. Pre-bake static original artwork when possible; redraw dynamic regions only when their authored state changes.

## Host contract

Require `host.canvas2d` in the project manifest. The running Android AAR must expose the exact version and the actual raster operations. Other source exporters refuse this capability until their own implementations exist.

```js
const canvas = host.raster.canvas;
const id = canvas.create(64, 64);
try {
  canvas.append(id, [
    ['set', 'fillStyle', '#004488'],
    ['fillRect', 0, 0, 64, 64],
    ['createLinearGradient', 1, 0, 0, 64, 0],
    ['addColorStop', 1, 0, '#ff0000'],
    ['addColorStop', 1, 1, '#0000ff'],
    ['set', 'fillStyle', {gradient: 1}],
    ['fillRect', 0, 0, 64, 32]
  ]);
  const pixels = canvas.readTile(id, 0, 0, 64, 64);
  // Bind pixels through the existing ImageData2D / texture asset owner.
} finally {
  canvas.release(id);
}
```

The command array preserves state and order across batches. Supported authored operations include save/restore, affine transforms, paths, arcs/ellipses, Bézier/quadratic curves, rounded rectangles, fill/stroke, rectangles, text, line dashes, linear/concentric radial gradients, and declared packaged or owned-surface images. The initial profile covers normal source-over, destination-in, lighter and the admitted blur filter. Unsupported commands, styles, malformed data and undeclared assets refuse rather than silently omit pixels. This is not a general browser Canvas API. A failed append retires that surface; a subsequent game publication must create and finish a new surface before replacing an existing visible texture.

Surface dimensions are at most 4096 pixels on each axis and 8 Mi pixels per surface; the native owner bounds aggregate bitmaps and retires them on script closure. Each tile is at most 1 Mi pixels. Batches are bounded to 4096 operations and 120,000 JSON code units by the script adapter. This is a preparation path, not a per-frame high-frequency pixel upload API.

## Independent game audio pause

The optional Android `audio.gamePause` profile supports the core mixer's game suspension reasons independently of the application's foreground lifecycle. A paused game remains silent when the Activity becomes active, and resuming the game while backgrounded cannot make audio audible. Existing native voices retain their transport position; game suspension is not implemented by destroying and restarting a loop. On older hosts the previous explicit refusal remains. Use the original `mixer.suspend('game')` / `mixer.resume('game')` calls. Dynamic playback rate and arbitrary PCM uploads are not introduced; exact prepared source cue variants may use their own admitted sample rates.

## Acceptance boundaries

Source/host regressions cover version negotiation, bounded ordered batches, tile dimensions and retired handles, plus independent nested game/host transport. Android real bitmap pixels and playback transport must be checked separately from the JavaScript tests; visual/fidelity and actual audio listening for any complete game are game-level acceptance.

Large authored map views may opt into `createNativeUiHost({maxSemanticNodes:1024,...})`; the default remains 256 and the existing core limit of 1024 is enforced. This changes no native OS accessibility qualification.

The scoped [physical Android ART raster receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-offscreen-canvas-fold7-20261201.json) records actual transformed and masked pixels, gradient and image controls, blur and invalidation on a Fold7. It does not by itself qualify an installed game's GPU presentation or audible output.

An independently signed QA APK using the trimmed V8 15.8.62.52 and GLES3 was installed and its digest read back on the same Fold7. The native script checked procedural red/blue and green/yellow gradient pixels, pending and live PCM pause/resume and voice retirement at frame 130. Ordinary background/return created context 2, republished one resident page, and produced an identical complete screenshot. Screenshots were inspected; audio listening, original game operation and GPU presentation timing remain outside this scoped result.
