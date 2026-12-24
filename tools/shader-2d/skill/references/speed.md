# Speed

What costs, from most to least:

1. **Pixels times reads.** An effect over the whole screen with ten reads costs a hundred times one on a figure. Draw it only where it shows, and count the reads: a loop of twelve with three reads is thirty-six.
2. **Passes.** A filter draws the object into a picture of its own first. A frame holds 32 groups of filters, glows and masks together, and 8 in the native players. Put one filter on a container instead of one on each child.
3. **Copies of the screen.** The first shader in a frame that reads `screen` copies what is drawn so far; later ones copy what was added. Draw such objects next to each other: they share a copy. After 16 copies in a frame the rest read the last one, which may be black where nothing was drawn yet.
4. **Draw calls.** Neighbours with one material and one page of an atlas are one draw call, up to the number `check.mjs` prints. Another material, another page or another blend mode between them starts a new one.
5. **Parameters.** `setShaderParameter` costs little. A shader with four vectors fits a quarter as many objects into a draw call as one with a single vector. `localPosition` or a vertex function takes two more for each object.

Ways to save:

- `hit-flash` on a thousand figures, each at its own moment, takes two draw calls. Do the same: one material on the container, values on the children.
- Pack what is drawn together into one atlas.
- Replace three octaves of `noise` by a small repeating picture of noise, `kind: 'data'`, when it covers much of the screen of a phone.
- Work out what is the same for all pixels in JavaScript and pass it in.
- Move the work to `customVertex` when the corners are enough.
- Take the material away when nothing is seen of it: `amount` at 0 still runs the shader.
- `prepareShaders2D` while loading. A program compiles once for a source and blend mode, however many materials use it.
- For a finished game, `compileShader2D(options)` in the build gives `compiled`, and the game loads no translator.

Measure on the weakest phone the game is for, with the effect at its largest. A desktop says nothing about it. If it is too slow: smaller, then fewer reads, then fewer octaves, then the effect only for the main figure.
