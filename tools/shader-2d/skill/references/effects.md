# Which effect to start from

All are in `examples/shader-effects/effects` beside the tool's own folder tree, one file each. `effects.json` has their parameters to start from. "Reads" counts pictures read for one pixel, the object's own among them.

| Take | For | Put it on | Reads |
| --- | --- | --- | --- |
| `hit-flash` | Hits, a heal, a warning | Material on the container of all enemies | 1 |
| `weapon-shine` | Rare weapons, a charge | Material on the weapon | 1 |
| `ui-shine` | The button to press, a reward | Material on the control's container, with `size` | 1 |
| `dissolve` | Defeat, teleport, a used card | Material; `upward` 0 on a figure of several pictures | 1 |
| `freeze` | Ice; with other colors also stone or gold | Material | 5 |
| `energy-shield` | Shields, barriers | Material on a white square | 1 |
| `portal` | Doors, summoning, a magic mirror | Material on a white square, texture `beyond` | 2 |
| `normal-light` | A torch, a lamp that moves | Material, texture `normals` | 2 |
| `wind` | Plants; hanging lamps with `hang` at 1 | Material on the container of the plants | 1 |
| `burning` | Fire on an object | Filter, `padding` over `tall` | 13 |
| `outline` | The chosen or legendary figure | Filter, `padding` over `width` + `glow` | 37 |
| `water` | Ponds, rivers, the sea from the side | Material on a white rectangle, drawn late | 3, with the screen |
| `heat-haze` | Forges, lava, engines, explosions | Material on a white rectangle, drawn late | 2, with the screen |

What to change for something near:

- **Poison, curse**: `burning` with a green `tone`, a pale `core`, `char` at 0 and `speed` at 0.5.
- **Gold or stone**: `freeze` with brown or grey colors, `shine` low, `rim` at 0.
- **Appearing**: `dissolve` with `progress` from 1 to 0.
- **Rage**: `outline` in red with a faster `speed`, or `hit-flash` with a red `tone` held at 0.3.
- **A splash or shock wave**: the `drop` and `ring` part of `water`, on a material that reads `screen`.
- **Hologram**: `energy-shield` lines from `localPosition.y` and a small shift of `uv.x` by `time`.

Two effects at once: put a material on the figure and a filter on its container, or write one function that does both. Up to four filters may stand in a row, each a pass of its own.
