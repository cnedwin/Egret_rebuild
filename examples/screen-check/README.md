# Check touch targets and camera space

English | [简体中文](README.zh-CN.md)

After building, run `pnpm example:browser` and open `/examples/screen-check/index.html?inspect=1` on the printed origin. Try `&fixed=1` and press Pause. The diagnostic canvas passes input through and the next report shows the dialog buttons. Set `&minimum=48` to try a different project target in CSS pixels. The default is 44.

Gold outlines the safe area. Blue dashes show a smaller camera frame when the project reserves space. Green boxes pass the local checks. Red calls for review. Narrow labels round down to whole pixels. Read `globalThis.__egretAgent.snapshot` for the original precision. Each target keeps its reported bounds, optional unclipped `authored` bounds, visible rectangle, clipping, safe-area and size flags, overlapping IDs, and any reported `blockedBy` or `coveredBy` evidence. IDs belong to one report. Overlap between bounding boxes alone cannot prove a blocked tap.

## Use in a development build

Install [showHitMap](hit-map.mjs) before creating the World3D overlay. Pass the underlying scene canvas and the depth of the HUD from each safe edge in CSS pixels. Here the top banner and bottom dial are reserved in portrait only.

```js
import { showHitMap } from './hit-map.mjs';

const map = showHitMap({
  minimum: 44,
  scene: sceneCanvas,
  reserve: ({ safe }) => safe.height > safe.width ? { top: 172, bottom: 227 } : {}
});
// After the next report, inspect map.snapshot.frame and map.lastScenePress.
// Call map.dispose() when the scene closes, including failed setup.
```

Derive margins from the current HUD layout. A 411 × 757 safe area with these margins leaves a 411 × 358 strip. An exhausted frame returns `null`. Compare the projected subject against this strip in the same CSS coordinates. The game chooses whether to move the camera or rearrange controls. Tap an empty area and then a button. Compare the last scene press and the button action to check routing. Direct and forwarded scene presses are both observed.

Use only one receiver. If a verifier already owns `__egretAgent`, pass its existing receipt to `measureHitMap(controls, screen, { minimum, viewport, reserve })` instead. The sample checks both visible dimensions without rounding, including partially visible list items. It leaves the rules of `egret verify --screens` unchanged. Run `node --test tests/web/screen-hit-map.test.mjs` for the sample checks.
