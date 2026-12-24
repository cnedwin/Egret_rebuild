# Repairs

## Messages of check.mjs

| Code | Do |
| --- | --- |
| `UNKNOWN_NAME`, `DECLARE_PARAMETER` | Declare the name in `uniforms` or `textures`, or correct its spelling |
| `UNKNOWN_FUNCTION`, `UNSUPPORTED` | The message names what to write. The language has no `textureLod`, `texelFetch` or `isnan` |
| `INT_FOR_FLOAT`, `TYPE_MISMATCH`, `CONSTRUCTOR` | `2.0` for `2`; `vec3(value)` to widen; `.rgb` to narrow |
| `MISSING_RETURN`, `ENTRY` | Every way through the function returns; the function is called `customFragment` or `customVertex` |
| `STAGE` | A vertex function reads no picture, `localPosition` or `screenUv` |
| `LOOP_TOTAL`, `LOOP_FOREVER` | Constant ends, fewer turns, no loop with an open end inside another |
| `MANY_SAMPLES` | A warning. Over 64 reads: fewer directions |
| `DERIVATIVE_BRANCH` | A warning. Take `dFdx` or `fwidth` before the `if` and use the result inside |
| `SHADER2D_INPUT_INVALID` | The field is named. `reach` is needed with `vertex` |
| `PARAMETER_HINTS` | Advice. Add `min`, `max`, `step` and a `label` in two languages |
| `FILE_NOT_READ` | The file fails when it is run. A shader file imports `@egret/engine/shader2d` and does nothing else |
| `NO_SHADER` | Nothing in the file called `createShader2D` |

## Pictures that look wrong

| You see | Do |
| --- | --- |
| No change | `--sweep` the parameter of progress. In the game look whether `node.material` is set and `shader.state` is `ready` |
| A straight cut through flames or a glow | Raise `padding` of the filter |
| A dark line around the figure | Return colors that are not multiplied by alpha: divide by it when you mixed multiplied ones |
| Color where the picture is empty | Multiply your alpha by `color.a`, or return `color.a` |
| Rings or steps in a glow | Bend the steps with a noise, or use more of them |
| Everything white | Mix towards the color, `c + (1.0 - c) * light`, instead of adding |
| Noise like sand | Its cells are smaller than a pixel: divide by a larger number |
| A pattern that breaks at joints | `localPosition` in place of `uv`, material on the container |
| Every part of a figure dissolves or freezes by itself | `uv.y` starts anew in every picture: take the height from `localPosition.y`, or `upward` at 0 |
| Black, or an older picture, where `screen` is read | More than 16 copies of the screen in a frame: draw the readers one right after another |
| A pattern far too large | The node with the material is scaled: put the material on a container that is not |
| A rectangle that shows itself in haze or water | Let the shift fade to zero at the border of `uv` |
| Different edges with WebGPU | `fwidth(uv)` in place of the `fwidth` of a computed value |
| A driver refuses what `check.mjs` accepts | `shader.messages` has a `DRIVER` line. Split the long expression there and report the source to the engine |

In a running game `shader.state` and `shader.messages` say how a shader is, and the game's `onWarning` (`onDiagnostic` of an Engine) is told once of one that was refused. A refused shader never stops the game: its objects are drawn without it.
