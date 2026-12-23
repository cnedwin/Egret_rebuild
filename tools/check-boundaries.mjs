// SPDX-License-Identifier: Apache-2.0
// The boundary check of the workspace packages: their dependency direction, the entries and imports each may have,
// a DOM- and Node-free core, and the reviewed import closures. Its rules and their checks are in tools/boundaries/,
// one module for each area, run one after another in the order below; the first refusal ends the run. The helpers
// the areas share are in tools/boundaries/common.mjs, and the public entries are tools/boundaries/entry-points.json.
await import('./boundaries/named-imports.mjs');
await import('./boundaries/packages.mjs');
await import('./boundaries/spine.mjs');
await import('./boundaries/rendering.mjs');
await import('./boundaries/text.mjs');
await import('./boundaries/clock.mjs');
await import('./boundaries/tween.mjs');
await import('./boundaries/byte-reader.mjs');
await import('./boundaries/canvas-text.mjs');
await import('./boundaries/hit-test.mjs');
await import('./boundaries/asset-group.mjs');
await import('./boundaries/webgl2.mjs');
await import('./boundaries/closures.mjs');
await import('./boundaries/layers.mjs');
await import('./boundaries/mouse-input.mjs');
await import('./boundaries/byte-writer.mjs');
await import('./boundaries/nine-slice.mjs');
await import('./boundaries/resource-recovery.mjs');
await import('./boundaries/ui.mjs');
await import('./boundaries/sequence.mjs');
await import('./boundaries/keyboard.mjs');
await import('./boundaries/text-input.mjs');
await import('./boundaries/hover.mjs');
await import('./boundaries/camera.mjs');
await import('./boundaries/tilemap.mjs');
await import('./boundaries/particles.mjs');
await import('./boundaries/loop.mjs');
await import('./boundaries/game.mjs');
await import('./boundaries/physics2d.mjs');
await import('./boundaries/bitmapfont.mjs');
await import('./boundaries/video.mjs');
await import('./boundaries/gamepad.mjs');
await import('./boundaries/audio.mjs');
await import('./boundaries/semantics.mjs');
await import('./boundaries/editing.mjs');
await import('./boundaries/skin.mjs');
await import('./boundaries/engine-layers.mjs');
