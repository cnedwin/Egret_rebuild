# Tidelight · Egret Wing template

## Hold a mirror to try a turn

Turn a mirror with a tap, or hold it for 0.3 seconds. A silver line keeps the previous path visible as the new light reaches the receiver. The lower ribbon counts the crystals the turn would light. Slide off to discard it or release on the mirror to spend one move. A preview never earns a star, changes the save or adds an undo step. With a mirror focused, hold Enter or Space and press Esc to discard. On a controller, hold A and cancel with B.

The folded Egret 7 bird on the first chart is drawn in `src/scenes/paper-wake.ts`. The trial in `src/turn-preview.ts` uses the level’s own mirror rules. After editing a puzzle, compare the projected ray with the committed turn, then undo it.

## The first two puzzles and their artwork

Tap the angled mirror on the water to send light to the crystal. The beacon follows, three stars fly to the counter and a piece of the moon joins the chart. The grid appears in the second puzzle. Turn the lower movable mirror first, then the upper mirror. Undo reverses a turn. Reopening a solved plate offers **View stars** to return to its result.

Paper layers form the coast. Coral mounts mark the mirrors. The first desk hides its backing while keeping the real cell coordinates. For each replacement painting, cut the 480×800 image into three columns and five rows of 160×160 tiles using the panels table. All 60 tiles reassembled into the four decoded paintings pixel for pixel.

The six cues adapt the [Ode to Joy theme from Beethoven’s Ninth Symphony](https://imslp.org/wiki/Symphony_No.9%2C_Op.125_%28Beethoven%2C_Ludwig_van%29), movement IV, Schott 1826, plate 2322. There are 19 interaction effects. These are public-domain scores. No commercial recording was sampled.

On 2026-12-10 the standalone file for 7.2.1 ran in headless Edge 158 on Windows and with automated touches in Chrome 158 on a Galaxy Z Fold7 running Android 17. Two puzzles yielded six stars and two tiles. Undo restored zero moves in the second puzzle. Reloading preserved the result and allowed entry to puzzle three. Of 392 intervals, the longest was 99.4 ms during the first transition to results. Foreground animation frame callbacks over about 6.8 seconds per run had a p95 of 16.7 ms. This check excludes GPU execution times, full campaigns and listening tests.

## Gameplay

Tidelight (潮光显影) is a portrait light-path puzzle. On a glass worktable the player turns, places and moves silver mirrors and splitting prisms, pushes salt stones along their rails, and sends coloured light through colour filters and paired tide gates until every crystal receives exactly its colour. Red, green and blue mix as bits, so a gold crystal needs red and green and nothing else. When the last crystal lights, the light runs back along the route that fed it, the board develops into a square glass plate, and the plate is filed into its chapter's painting; fifteen plates make a painting and four paintings make the final polyptych. A level has no timer and no lives: a solver proves the shortest solution of every level, and that number is the three-star target. Counted from the files: 4 chapters, 60 levels (15 per chapter), 60 plates, 4 paintings and 4 backdrops, 180 stars, 8 kinds of piece (beacon, crystal, silver mirror, prism, colour filter, tide gate, salt stone, reef wall), 7 light colours, boards of 5×5 to 7×7, 9 content tables and the 12 systems of `plan.json`. The stage is 450×800 portrait and plays with touch, mouse, keyboard and gamepad.

## The wow moment

The brief in `wing.project.json` names the moment: the beam is the star, with a soft glow, refraction and colour mixing; when the last crystal lights, the light flows back along its path, the board lights up as a picture, and each chapter's plates join into one whole painting.

- **The beam.** Each beam has three soft layers: a wide faint glow on the glass, a saturated beam and a pale filament in its middle, in the exact colour of its spectrum. The glass around a mirror or a prism shines where light reaches it. A bright photon runs along every edge, timed by the edge's distance from its lamp, so the direction of the light is always readable. A prism shows two coloured exits; where two primaries meet on one edge, their own lines run side by side for a moment and then merge into the mixed colour.
- **The return and the picture.** On the winning move the board holds still for a beat, then a crest of light runs back from every crystal against the edges that actually fed it, joining at forks and jumping back through the gates. When it reaches the lamps, brass seams trace round the board, the board develops into its glass plate with the winning path left on it like silver leaf, and the plate flies into its cell of the chapter painting.

| Piece | Where and when |
| --- | --- |
| Light | `trace` in `src/rules.ts` follows each primary of each lamp edge by edge (cell and direction), merging colours by bitwise OR, so mirror and gate loops end. It records each edge's colour, its contribution per lamp and its distance from the lamp (`sourceDepth`) |
| Beam drawing | `createLightField` in `src/scenes/beam.ts`: the glow reaches 1.85 × `glowWidth` (14) to each side, the beam 0.36 ×, the filament 0.36 × the beam, over a dark band that keeps the light clear on pale water; each layer of light is one `Mesh2D`, and all of them use the one picture of soft lights that `src/scenes/light.ts` paints; a dyed `beam-ribbon` at each lamp outlet; a photon on every edge at one cell per `pulsePeriod` (0.65 s); a small gap where perpendicular beams cross in an empty cell; beams of different colour sharing a track are drawn 2.4 units apart; a newly mixed edge shows its component colours for `mixDuration` (0.2 s) |
| Events of a move | `createBoard` in `src/scenes/level.ts` compares the new trace with the old: a new fork plays `split`, a new mix `blend`, light stopped by a filter `sieve`, a new gate jump `ferry`, a newly lit crystal `kindle` (pitched by the colour's `hz`) with a burst and the crystal's `cheer` |
| Winning move | `submit` in `src/scenes/desk.ts`: a `crystalStop` (0.035 s) hit-stop and a `crystalShake` (0.75) shake for `shakeDuration` (0.12 s), a star popup, `level_win` |
| Return order | `scheduleReturn` in `src/rules.ts` gives every edge that fed a lit crystal a `returnDepth`, counted back from the crystals: a fork waits for its last returning arm, and a feedback loop is swept once (grouped with Kosaraju's method). Only the components a crystal really used flow back |
| Return drawing | After `returnLead` (0.16 s) the `return-wave` sound plays and the crest runs back over `returnDuration` (0.9 s): the `beam-tip` sprite and a soft light at the head, a gate handoff taking 3.5 beats, finished edges baked once into a separate layer |
| Developing | Over `developDuration` (0.55 s) the steady beam fades, the plate picture fades in under the board, the winning edges stay as a foil in their return colours, and brass seams trace clockwise round the board; the `develop` sound |
| Filing | After `plateHold` (1.08 s) the `result` scene flies the plate into its cell of the chapter painting (0.65 s) and the stars sound in one by one (`star`) |
| The painting | When the chapter's last plate is filed, the `chapter` scene plays the `daybreak` score: the fifteen panes seat in a diagonal sweep from the top left (`paneExposure`) and the seams fade by 1.4 s; each chapter's `paintEffect` adds living lights (`src/scenes/painting-light.ts`: the beacon that sweeps the bay, the morning star on the rigging, glints on the petals, the ferry's lamp); `bind` and `chapter_complete` |
| The polyptych | After level 60 the `end` scene shows the four paintings, at most four to a page, with a sweeping gleam; `landfallChord` resolves the score into a G major triad, and `campaign_complete` is sent |
| Reported | `litCrystals`, `levelSolved` and `albumTiles` through `wing.state` |

On level 19, the first gold mix, `goldExposure` in `src/demo-timing.ts` holds the merged beam in view for at least `mixLead` (1.85 s), and `mixRest` (0.18 s) after the gold reaches the crystal, before the return starts.

**Reduced motion.** With `game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference), there are no photons, crest, shake, hit-stop or bursts; each return depth lights in place, the board develops by brightness with a still frame, and the chapter's panes keep their size and position.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `src/autoplay.ts` drives the same cell taps a player uses, mostly along solver routes. Levels whose `demo` is `first`, `mix`, `portal` or `final` (01, 19, 46 and 60) run slowly enough to follow the light; elsewhere the game runs at 12× and `presentationSeconds` hurries the develop-and-file sequence. Level 2 shows undo and restart, level 3 the video hint (in Wing's preview, skipping once and then accepting), and level 7 a stone push taken back and redone.

## Play and clone

On your first chart, hold *Turn* until the silver path appears. Slide off the key and release. The mirror should stay put. Now tap the same key once. The crystal lights on the title itself, in one move.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Turn a mirror or prism | tap it, or press *Turn* | arrows move the focus, Enter or Space | d-pad, A |
| Place from the tray | tap *Mirror tray* (or a numbered tray item), then a free socket; or drag the item onto the board | Tab to the tray, Enter, then a socket | shoulder buttons, A |
| Move a placed piece | drag to another socket or back to the tray, or select **Move** in the tray and tap the destination | Tab to the tray, select the piece, then confirm the socket | shoulder buttons to the tray, A to select and confirm |
| Push a salt stone | drag it one cell along its rail, or tap it and then the cell | Enter on the stone, then the cell | A |
| Inspect a cell | tap a beacon, crystal, filter or gate to read its colours | Enter on it | A |
| Undo, restart, hint, chart | the four keys at the bottom | Z, R, H, M | X, —, Y, — |
| Choose on the sea chart | swipe, tap a plate or *View painting*; tap a tab for its chapter | arrows, Enter; Page Up and Page Down for a chapter | d-pad, A; L2 and R2 |
| Cancel a selection | | Backspace | B |
| Pause | the button at the top right | Esc | Start |

The title screen is level 1's worktable: tap the mirror, or press *Turn*, and the first move lights the crystal and starts the return. For an unfinished save, choose *Continue* before turning. A solved plate offers *View stars* instead. *Settings* and *Credits* sit at the bottom of the title.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. With `"exampleOf": "levels"` in `wing.project.json`, Wing gives its agent this template's `src/`, `tests/`, `design.md`, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from the `levels` skeleton.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 450×800, filling the window, with a pause button, loading, saves (version 1), the scenes, `wing.state` every frame |
| `src/stage.ts` | `W`, `H` |
| `src/content.ts` | `prepareContent` (tables through `wing.table`, sliders through `wing.tune`, falling back to the boot payload or the packaged `tables.json` and `tuning.json`), `rowsOf`, `setting`, `optic` |
| `src/data.ts` | `loadLevels`: copies each level row, checks the tide gates (at most two pairs, two free in-board ends each) and sorts by chapter order and level order |
| `src/rules.ts` | The puzzle: `Level`, `initialBoard`, `applyAction`, `legalActions`, `stoneDestinations`, `trace` (light), `scheduleReturn`, `solve` (the shortest-path solver), `boardKey`, `starsFor` |
| `src/state.ts` | `GameState`; `perform`, `undo`, `restart`, `openLevel`, `nextLevel`; records and drafts per level, layout revisions, `snapshot`, `initialize` (save loading and migration), the hint invitation (`beginHint`, `grantHint`, `cancelHint`, `invalidateHint`), `galleryReady`, `report` |
| `src/assembly.ts` | Plates and paintings: `chapterPlates`, `paneSlot`, `fitPainting`, `gallerySpread`, `chapterNumeral`, `paneExposure` |
| `src/reveal.ts` | `startsReturn`, `returnFront` |
| `src/spectrum-reading.ts` | `readComponents`: which primaries a crystal has, lacks or has in excess |
| `src/demo-timing.ts` | `goldExposure`, `demonstrationTurn` |
| `src/autoplay.ts` | `autoplay`, `presentationSeconds` |
| `src/audio.ts`, `src/chapter-score.ts`, `src/morning-score.ts`, `src/score-player.ts` | Sounds and scores: `setupAudio`, `music`, `sound`, `landfallChord`; `encodeScore` renders a score's notes to stereo PCM that `startScorePlayer` plays on an engine music bus |
| `src/credits.ts` | `bindCredits`: the credits in the current language |
| `src/scenes/screens.ts` | Registers `title` and `level`; `go`, `playLevel`, `advance` |
| `src/scenes/desk.ts` | `createDesk`: the worktable's header, notices, tray, primary button, the four keys, input, `saveGame` |
| `src/scenes/level.ts` | `createBoard`: glass, sockets, rails, pieces, crystals and their colour badges, readouts, hint marks, the win sequence |
| `src/scenes/beam.ts` | `createLightField`: beams, photons, mixing, the return crest |
| `src/scenes/filter.ts`, `portal.ts`, `spectrum-badge.ts` | Colour filters, tide-gate pairs, colour marks |
| `src/scenes/hint.ts` | `createHintDialog`, `hintInstruction` |
| `src/scenes/chart.ts` | `createChart`: the scrolling sea chart, a window of glass for each chapter |
| `src/scenes/folio.ts` | Registers `map`, `result`, `chapter` and `end`: the sea chart, results, the chapter painting, the polyptych |
| `src/scenes/chrome.ts` | `theme`, `art`, `tablePrint`, `paintPlate`, `boardPlate`, `backdrop`, `label`, `button`, `pageButton`, and the cards, gilt frames, status bars and ribbons (`glass`, `gilt`, `pill`, `ribbon`) |
| `src/scenes/room.ts` | `arrange`, `fit`, `deckLayer`, `headLayer`: where the heading and the worktable stand in the window |
| `src/scenes/light.ts`, `painting-light.ts` | `paintLights`, `createLamp`, `dye`: the picture of soft lights and the layers of light; `paintingLights`: the lights in a finished painting |
| `src/scenes/sheet.ts` | `createSheet`: a sheet that rises and leaves, over a blurred worktable; what is on it is made when it first opens |
| `src/scenes/pen.ts`, `words.ts` | `finePen`, `broad`: the soft edges of drawn shapes; `paragraph`: lines broken by their measured width |
| `src/scenes/art-slots.ts` | `mountArt`: picture slots by literal name, the `plate-` family, or `wing.slots` |
| `src/scenes/presentation.ts`, `pause-inlay.ts` | Scene changes without a blank frame (`holdFrame`, `prepareFrame`); the dressed pause key |

`game.mjs` only imports `src/main.ts`. `scripts/check-release-art.mjs` is a release check that nothing else calls (see *Quality it meets*). Below, modules are named by path from `src/`.

**Screens.** `title` (level 1's worktable or the saved board, with `front` and no pause) and `level` share `createDesk`. A win goes to `result`; the next level follows in the same chapter, or `chapter` after the chapter's last plate; after the last chapter comes `end`. The `map` (the sea chart) opens from the worktable's *Sea chart* key, the pause menu (*Save & open sea chart*) and the results; the chart and the results number the plates through the whole campaign, 1 to 60 (*Mirror Harbor · Plate 1*). Before a change `go` keeps the old frame on screen until the new scene's pictures and text are ready.

**State.** `GameState` holds the level list, the current level, the board (an array of pieces: mirrors and prisms in table order, then the stones), the action history, the move count, the current `trace`, the hint, and per level a record (best stars, best moves per layout revision) and a draft (the actions taken). `wing.progress` saves `snapshot()` to slot `auto` (the demo writes to `preview`) at version 1, after every legal action, undo and restart, when a level opens and when the chart opens; a failed save says so and play goes on. Loading replays each draft, so the light is recomputed rather than stored.

**Rules and view.** Every input, the demo and the tests go through `perform`, `undo`, `restart` and `openLevel` on top of the pure functions in `rules.ts`, which take a level and a board and return a new board or a trace. Apart from `main.ts`, no module at the top of `src/` imports an engine value, so the tests load them directly.

**Interface.** `theme` in `scenes/chrome.ts` holds the tokens of `design.md`'s 界面 section, passed to `wing.ui.theme`.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xffb376` / `0x231e48` |
| `secondary` / `onSecondary` | `0x204775` / `0xfff7df` |
| `danger` / `onDanger` | `0x924937` / `0xfff1df` |
| `surface` / `onSurface` / `muted` | `0x132754` / `0xfff7df` / `0xbfeaff` |
| `font` | display 36, title 26, body 20, caption 17 |
| `radius`, `height` | 12; primary 68, secondary 57, text 62 |

Each screen has one primary action. On the worktable it is the wide button beside the tray, whose words follow the focus: *Turn*, *Place*, *Move*, the stone's *Push stone*, *Mirror tray* or *Inspect cell*, and *Continue* on the title with a save. It is disabled with a reason when the target is illegal (*This piece cannot move there.*) or nothing is selected (*Select a piece or socket first.*); during the return and developing, the keys answer *Wait for the plate to develop*. On the results the primary is *Next plate* or *View painting*, with *Play again* and *Sea chart* beside it.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 银镜布阵, mirror layout (`forwardSlashMirrors`) | `applyAction`, `legalActions`; `pressCell`, `chooseTray`, `movePiece` in `desk.ts` | `levels.mirrors`, `sockets` | `optics.test.ts`, `harbor-design.test.ts` |
| 晶体受光, crystals (`litCrystals`) | `trace`; crystals and badges in `level.ts` | `levels.sources`, `targets`, `spectra` | `optics.test.ts`, `spectrum-reading.test.ts` |
| 撤销与重来, undo and restart (`canUndo`) | `undo`, `restart`; `rewind`, `requestReset` | | `progress.test.ts`, `salt-stone.test.ts` |
| 最短解与星评, shortest solution and stars (`totalStars`) | `solve`, `starsFor`, `recordResult` | `levels.par`, `previousPars`; `twoStarSlack`, `searchLimit` | `campaign.test.ts`, `optics.test.ts` |
| 航图与续玩, chart and continue (`highestOpenLevel`) | `openLevel`, `highestOpenLevel`, `snapshot`, `initialize`; the `map` scene | `chapters` | `progress.test.ts`, `campaign.test.ts` |
| 回流显影, return and developing (`albumTiles`) | `scheduleReturn`, `startsReturn`, `returnFront`; `createLightField`; `result`, `chapter` | `chapters`, `panels`, `levels.panel` | `reveal.test.ts`, `assembly.test.ts`, `gallery-extension.test.ts` |
| 盐石让光, salt stones (`firstStoneCell`) | `stoneDestinations`, `applyAction` (`push`) | `levels.stones`, `rails` | `salt-stone.test.ts` |
| 棱镜分光, prisms (`activeForks`) | `trace` (`kind: 'prism'`) | `levels.mirrors` with `kind`, `prismSockets` | `prism.test.ts`, `dock-design.test.ts` |
| 色光汇流, colour merging (`mixedReceivers`) | `trace` (`mixedCells`); mixing in `beam.ts` | `spectra` | `prism.test.ts`, `dock-design.test.ts` |
| 视频一步提示, one-move video hint (`hintCell`) | `beginHint`, `grantHint`; `createHintDialog`, `hintInstruction` | `strings` (`adOffer`, `watch`, `hintTurn`, `hintMove`, `hintPush`) | `hints.test.ts` |
| 滤窗取色, colour filters (`filteredSpectrum`) | `trace` (`filterInput`, `filterOutput`); `createFilterView` | `levels.filters` | `filter.test.ts`, `salt-garden-design.test.ts` |
| 双门接航, tide gates (`litPortalPairs`) | `trace` (gate jumps); `copyPortals`; `createPortalPair` | `levels.portals` | `portal.test.ts`, `tide-station-design.test.ts`, `station-finale.test.ts` |

Each check key is sent every frame through `wing.state` by `reportForScene` in `state.ts`: `report()`, plus `scene` and `outcome`. `outcome` is `won` only on the `end` scene once every chapter's painting is complete, and `playing` on every other screen, a solved level included. Wing's playtests check that each key changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 9 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns |
| --- | ---: | --- | --- |
| `chapters` | 4 | a chapter and its painting | `id`, `order`, `zh`, `en`, `paintingZh`, `paintingEn`, `verseZh`, `verseEn`, `art`, `backdrop`, `music`, `cols`, `rows`, `headerZh`, `headerEn`, `returnZh`, `returnEn`, `developZh`, `developEn`, `paintEffect`; the last chapter adds `galleryTitleZh`, `galleryTitleEn`, `galleryCaptionZh`, `galleryCaptionEn`, `galleryOpenZh`, `galleryOpenEn` |
| `levels` | 60 | a level | `id`, `chapter`, `order`, `zh`, `en`, `size`, `sources`, `targets`, `mirrors`, `sockets`, `walls`, `par`, `panel`, `tutorial`; optional `prismSockets`, `stones`, `rails`, `filters`, `portals`, `previousPars`, `tutorialZh`, `tutorialEn`, `teaches`, `demo`, `panelSlot` |
| `panels` | 60 | a plate's place | `id`, `level`, `chapter`, `col`, `row`; optional `slot` |
| `optics` | 8 | a kind of piece | `id`, `zh`, `en`, `slot`, and the spoken words of that piece (`darkZh`/`darkEn`, `missingZh`/`missingEn`, `excessZh`/`excessEn`, `fixedZh`/`fixedEn`, `socketZh`/`socketEn`, `risingZh`/`risingEn`, `fallingZh`/`fallingEn`, `passZh`/`passEn`, `inputZh`/`inputEn`, `outputZh`/`outputEn`, `pairZh`/`pairEn`, `exitZh`/`exitEn`, `railZh`/`railEn`, `pushZh`/`pushEn`); `socketSlot` (prism), `shellSlots` (gate) |
| `spectra` | 7 | a light colour | `mask`, `zh`, `en`, `hex`, `marks`, `hz` |
| `strings` | 64 | an interface word or line | `id`, `zh`, `en` |
| `credits` | 4 | a credits line | `role`, `roleEn`, `name`, `nameEn` |
| `sounds` | 19 | a synthesized sound | `id`, `recipe` |
| `music` | 6 | a score | `id`, `play` (`mood`, `seed`, `tempo`, `bars`), `intensity`, `notes` (`beat`, `length`, `midi`, `voice`, `strength`, `pan`), `ending`, `finale`, `fittings` |

**A level row.** Cells are numbered row by row from 0 at the top left, so a cell is `row × size + column`; directions are 0 north, 1 east, 2 south, 3 west; a colour is a mask, red 1, green 2, blue 4.

| Column | Holds |
| --- | --- |
| `size` | the board's side: 5, 6 or 7 |
| `sources` | lamps: `cell`, `dir`, `color` |
| `targets` | crystals: `cell`, `color` (the exact colour needed) |
| `mirrors` | pieces: `cell` (`-1` waits in the tray), `slash` (`true` is `/`), `portable`, optional `fixed` (riveted) and `kind: "prism"` |
| `sockets`, `prismSockets` | free cells a portable mirror, or a portable prism, may be placed in |
| `walls` | reef cells that stop light |
| `stones`, `rails` | salt stones; rail edges `[a, b]` between neighbouring cells, along which a stone moves one cell per push |
| `filters` | `cell`, `color` (the colours it lets through) |
| `portals` | up to two gate pairs `[a, b]` |
| `par` | the fewest moves, from the solver; three stars at `par` |
| `previousPars` | the par of each earlier layout of this row, oldest first |
| `panel`, `panelSlot` | the plate's id (the level `id` when empty) and an optional picture slot |
| `tutorial`, `tutorialZh`, `tutorialEn` | the level's one line: a `strings` id, or its own text in both languages |
| `teaches`, `demo` | the lesson reported by `tutorial_complete`; the demo's special handling (`first`, `undo`, `hint`, `stone`, `mix`, `portal`, `final`) |

How the rows connect: a level's `chapter` names a chapter, and the chapter's `art` and `backdrop` name picture slots and its `music` a `music` row; a `panels` row places a level's plate (`panel`) in its chapter's grid, and without one the plate takes the cell given by its `order` (left to right, top to bottom, `cols` wide). A crystal's badge and spoken colour come from `spectra`, and the tutorial line from `strings`. Wing reads `strings` and `credits` for `wing.text` and its credits panel; `bindCredits` swaps in `roleEn` and `nameEn` in English. The four credits lines (design, programming, artwork, music and sound) name the AI in both languages; a creator replaces `name` and `nameEn` with their own.

**The sliders.** `tuning.json` holds 19 values; `prepareContent` reads them through `wing.tune`.

| Group | Keys (default) |
| --- | --- |
| Light and table | `glowWidth` (14), `pulsePeriod` (0.65), `returnLead` (0.16), `returnDuration` (0.9), `developDuration` (0.55), `plateHold` (1.08), `mixLead` (1.85), `mixRest` (0.18), `mixDuration` (0.2) |
| Pieces | `turnDuration` (0.14), `moveDuration` (0.16), `pushDuration` (0.22), `seatDuration` (0.18) |
| Feedback | `crystalStop` (0.035), `crystalShake` (0.75), `shakeDuration` (0.12), `sfxGain` (0.82) |
| Puzzle rules | `twoStarSlack` (2), `searchLimit` (32,768) |

**Where the data comes from.** `prepareContent` asks `wing.table` and `wing.tune` for every table and slider. If any is missing it reads the export's inline boot payload, Wing's `boot.json`, or the packaged `tables.json` and `tuning.json`, and values the editor did provide still win. The tests read `tables.json` and `tuning.json` directly through `tests/studio-data.ts`.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`. Names, painting titles, verses, piece words and the level lines live on their content rows, chosen by `wing.language`; `release.json` carries the store text in both languages.

## How to

**Resize the Turn key.** In `src/scenes/desk.ts`, keep the `turns.bind` bounds in step with `pageButton` in `src/scenes/chrome.ts`. Try a tall window. Hold near one end of the key to preview, slide off to cancel, then tap the same spot to commit the turn you saw.

### Add a level as a row of data

1. Copy a `levels` row of the chapter and give it a new `id`, the `chapter`, the next `order`, names and its board (see *A level row*). Put each piece on its own cell and keep rails between neighbouring cells.
2. Set `par` to anything and run the tests: the level's `最短解证书` test prints a `certificate` line whose `minimum` is the true par, and fails until `par` equals it. Copy that number in.
3. A plate comes by itself: with no `panels` row the level takes the next cell of its chapter painting, and the chapter grows a row if it needs one. With no picture for the plate, `paintPlate` crops that cell from the chapter's painting.
4. Give it one line: a `tutorial` string id, or `tutorialZh` and `tutorialEn`.
5. Raise `levels` (and `panels`, if you add a row there) in `plan.json`; `tests/release.test.ts` compares the counts with the tables. `tests/gallery-extension.test.ts` adds such a row and checks that it can be entered, solved, filed and unlocked.
6. Changing a shipped layout: append the old `par` to `previousPars`. Saved best scores are kept per layout, and old drafts of that level start afresh.

`tests/campaign.test.ts` checks the shipped levels 01–60 in detail (unique cells, sizes 5–7, 1–3 lamps and 1–4 crystals, a plate grid of three columns and five rows per chapter); a row with another id still gets its certificate and joins the twelve-seed balance run.

### Add a new element, as the chapters did

Each chapter after the first brought one element, and each arrived the same way. The colour filter of chapter 3 is the model:

1. **Data.** A new optional column on the level row (`filters: [{cell, color}]`) and the `Level` type in `rules.ts`; `loadLevels` copies it.
2. **Rules.** `vacant` keeps its cells free of other pieces; `trace` decides what light does there (a filter passes `allowed & primary` straight on and records `filterInput` and `filterOutput`). A piece the player moves also needs `legalActions`, `applyAction` and a place in `boardKey` (as the stones did).
3. **Report.** A field in `report()` for the new system (`filteredSpectrum`) and a system in `plan.json` with that check key.
4. **Look and sound.** An `optics` row with its names and the words for reading it, a picture slot with its file, a literal case in `mountArt` (`scenes/art-slots.ts`), a view module (`scenes/filter.ts`) wired into `createBoard`, a recipe in `sounds` with its `sfx-` slot, and a cue in `createBoard` (`sieve`).
5. **Teaching.** A first level with a single new observation, `teaches` set for the analytics, and its own `tutorialZh` and `tutorialEn`.
6. **Tests.** A rule test for the element (`tests/filter.test.ts`) and a design test for the chapter's levels (`tests/salt-garden-design.test.ts`); the solver certificates cover the rest.

### Use the solver: solvability and the three-star count

1. `solve(level, board)` in `rules.ts` is a breadth-first search in which every legal action costs one move; the first winning board it takes from the queue is therefore a shortest solution. A board's key is the cell and slant of every piece (`boardKey`), so history and animation do not matter. It stops with an error past `searchLimit` (32,768 states).
2. The tests prove each level separately. `verifyBounds` in `tests/campaign.test.ts` enumerates every board reachable from the start, records the first depth that wins (the minimum), and then walks back from all winning boards to check that every reachable board can still be solved: no move leads to a dead end. The certificate test then asserts that `par` equals the minimum, replays `solve`'s path through `applyAction` and checks that the board wins only on the last move, and prints `minimum`, `examined`, `reachable` and the path.
3. The game uses the same `solve` at run time: for the hint (the first move from the current board) and for the demo.
4. Stars: `starsFor` gives three stars at `par` or fewer moves, two up to `par + twoStarSlack` (2), and one beyond. A first clear opens the next level; a replay can only raise the stars.

### Add a chapter and its picture

1. Add a `chapters` row: `id`, the next `order`, names, the painting's `paintingZh`/`paintingEn` and `verseZh`/`verseEn`, `art` (the whole painting's picture slot), `backdrop` (a slot), `music` (a `music` id), the grid `cols` and `rows`, the header and the return and develop lines, and `paintEffect` (`beacon`, `sails`, `petals` or `ferry` for a living light, or none). The last chapter's `galleryTitle…`, `galleryCaption…` and `galleryOpen…` dress the polyptych.
2. Add its levels with that `chapter`. Each plate shows its own picture when one exists (`panels.slot`, `levels.panelSlot`, or a slot named like the plate) and otherwise its cell of the painting, so one painting is enough to start.
3. Declare the painting and backdrop as `sprite2d` slots with their files. A name outside `mountArt`'s literal list is loaded through `wing.slots`.
4. Add a `music` row, or point at an existing one; `tests/release.test.ts` checks that every chapter's `music` exists.
5. The chart, the painting scene and the polyptych read the chapter table, so a fifth chapter appears in all three; the polyptych shows at most four paintings to a page. `tests/gallery-extension.test.ts` adds a fifth chapter of three columns and two rows with five levels to a finished save.
6. Raise `chapters` in `plan.json`. The design test of the first four chapters expects fifteen levels each.

### Change the hint

1. The hint is always the first move of a shortest solution from the current board. `beginHint` in `state.ts` solves it before the offer and keeps it private; `grantHint` publishes it as `hintAction` and `hintCell` only when the matching reward arrives; any board change, restart, level change or load invalidates it. The hint costs no move and changes no stars.
2. The offer and the video are in `scenes/hint.ts`: *Hint* (or H) opens the offer (`adOffer`), *Watch video* calls `wing.commercial.rewardedAd` with the placement `puzzle_hint`, and a skip, a closed video or a missing ad service leaves the board as it was (`adUnavailable`). Each step sends `hint_video` with its status. To give hints without a video, call `grantHint` with the invitation's token instead of starting the ad.
3. The board shows the hint in `drawHint` in `scenes/level.ts`: a double ring on the piece and on the target, an arrow, or the turn mark; the notice line spells it out with `hintTurn`, `hintMove` or `hintPush` and `hintCoord` (row and column). The `guide` sound plays.
4. `tests/hints.test.ts` checks that a reward highlights only one shortest move, that following it shortens the remaining distance by exactly one, and that stale or repeated callbacks never grant a hint.

### Add or replace a picture or a sound

1. Pictures are `sprite2d` slots in `wing.game.json` with their files in `assets/`; Wing writes `slots.json`, the list its asset panel and preview read, from them. Replace a file under the same name or through the asset panel.
2. `mountArt` in `scenes/art-slots.ts` names each fixed slot as a literal and handles the plates as the `plate-` family (with the `plate` slot as the family's default picture), because Wing indexes literal slot names and family prefixes. Any other declared name is loaded from `wing.slots`. `node scripts/check-release-art.mjs` checks that every picture is a PNG, the icon is square, and every `slot2d` call in `src/` names a declared slot or family.
3. `tests/release.test.ts` checks that every backdrop, painting, plate, piece and fixed mark has a declared PNG.
4. Sounds are the 19 recipes in the `sounds` table, each with an `sfx-<id>` slot whose `sounds` list names it; a file there replaces the synthesized sound. A `music` row's `fittings` can give a sound a different recipe while that score plays. `sfxGain` sets their volume.
5. Use the chapter music row for the desk, folio for charts and results, and daybreak for paintings. The default transport plays only stereo PCM from encodeScore. A theme-bgm override replaces the score for the session. Gameplay remains available after a decode failure.

### Change a number and check it

1. Rules and content are in `tables.json`; timing, feedback, `twoStarSlack` and `searchLimit` are in `tuning.json`. Wing reads both; the tests read the same files.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, from the Wing folder, `node --test "<template folder>/tests/*.test.ts"` on a Node that runs TypeScript directly (Node 26 here).
3. Read the `certificate`, `balanceRun` and `balance` lines. A change to a board changes its certificate; `par` must follow, and `design.md`'s 验收 table of pars with it.

## Quality it meets

**Rule tests.** `tests/` holds 22 test files with 169 tests (60 of them the per-level certificates) and the fixture `studio-data.ts`. At this revision all 169 pass under Node 26 in under a second.

| Area | Files |
| --- | --- |
| Light and pieces | `optics.test.ts`, `prism.test.ts`, `filter.test.ts`, `portal.test.ts`, `salt-stone.test.ts`, `spectrum-reading.test.ts` |
| Chapter designs | `harbor-design.test.ts`, `dock-design.test.ts`, `salt-garden-design.test.ts`, `tide-station-design.test.ts`, `station-finale.test.ts` |
| Progress and saves | `progress.test.ts`, `campaign.test.ts` (layout revisions, old saves) |
| Return and painting | `reveal.test.ts`, `assembly.test.ts`, `gallery-extension.test.ts` |
| Hints | `hints.test.ts` |
| Content, release and sound | `content.test.ts`, `release.test.ts`, `foundation.test.ts`, `morning-score.test.ts` |
| Demo | `demonstration.test.ts` |
| Whole game | `campaign.test.ts`: certificates for all 60 levels and the twelve-seed run |

**Certificates.** Every level's minimum equals its `par`, and every reachable board can still be solved. Chapter totals of par are 40, 40, 45 and 52 moves, 177 in all; the largest search is level 60 (384 boards, 8 moves).

**Balance test.** `tests/campaign.test.ts` plays all 60 levels in order twelve times (seeds 1–12) from an empty save, once along shortest routes and once with up to two random moves before finishing by the solver, through the same `perform` entry as a player.

| Target (`design.md`, 验收) | Asserted | Printed at this revision |
| --- | --- | --- |
| Shortest runs | every level at `par`, 180 stars, 60 plates | 12/12: 177 moves, 180 stars |
| Trial-and-error runs | finish all 60, 120–180 stars, every chapter 15 plates | 12/12: 196–216 moves, 157–167 stars |
| Modelled time | 8 s to read a board, 4 s per move, 2.2 s per plate: 18–55 minutes | 23.27–24.60 minutes, median 23.97 |

The `balance` line reports `winRate` (1, that is 12 of 12) beside the counts `optimalWins` and `trialWins`, and the test asserts all three.

**Release check.** `node scripts/check-release-art.mjs` (run from anywhere; it finds the template folder itself) prints *Verified 104 picture slots, including the square store icon.* at this revision. Nothing in the template calls it.

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (63 rows), `zh`/`en` on content rows, English credits, `release.json`; the language in Wing's settings |
| Title | level 1's worktable, or the saved board with *Continue*; *Settings* and *Credits* |
| Pause | `pauseButton` in `wingPlay`, dressed with the `ui-pause` inlay, Esc and Start; *Save & open sea chart* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 1, a save after every action, drafts per level, best moves per layout revision, a message when a save fails |
| Interface | `theme` through `wing.ui.theme`, one primary per screen, disabled buttons that say why, every cell named for screen readers |
| Phone | portrait 450×800, a bay that fills screens of any shape, heading and pause key clear of the notch, thumb-side keys, drag or tap-tap for every move |
| New player | level 1 has one turnable mirror and one line, *Tap the mirror to bend gold light into the crystal.*; each chapter's first level teaches one thing |
| Music and sounds | six rendered arrangements, 19 sounds with a slot each, one `theme-bgm` for a session-wide track |
| Calm | `game.reducedMotion`: no photons, crest, shake, hit-stop or bursts; returns and plates light in place |
| Credits | the `credits` table names the AI in both languages for each role; a creator replaces `name` and `nameEn` |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start` | a worktable opens on an unsolved board, and after a confirmed restart | `screens.ts`, `desk.ts` |
| `level_win` | a level is solved | `submit` in `desk.ts` |
| `tutorial_complete` | the first clear of a level with `teaches` | `submit` |
| `upgrade` | a first clear opens the next level, or a replay earns more stars | `submit` |
| `level_lose` | a confirmed restart | `requestReset` |
| `hint_video` | the hint video is requested, rewarded, skipped or unavailable | `scenes/hint.ts` |
| `chapter_complete`, `campaign_complete` | a painting is unveiled; the polyptych opens | `scenes/folio.ts` |

## New abilities it uses

These use interfaces that came with engine 7.3 to 7.5. Each entry says where it is, why it is done this way and how to tune it.

- **Filling the window** (`main.ts`, `scenes/room.ts`). `fit: 'expand'` lets the bay fill any screen, `wholeWindow: true` gives a mini-game the whole display, and `arrange` places everything again when the window changes. The design is still 450×800, and the board keeps its shape. The height that a long phone adds goes between the heading and the board, the keys stay low under the thumb, and the heading and the pause key keep clear of the notch by `game.safe`. `reach` (150) in `room.ts` is how far each end may move. On a plain monitor `sharpness` in `room.ts` works out a `pixelRatio` that draws as many pixels as it shows, so that words and pictures stay sharp in a large window; phones and finer screens have two for each unit anyway. It is not `'screen'`: on a 4K or a very wide monitor that gives an uneven number, with which words that have a shadow are not drawn, and a blur takes more than a frame may hold.
- **Soft light** (`scenes/light.ts`, `scenes/beam.ts`, `scenes/level.ts`). At the start `game.browser.textureFromPixels` makes one white picture of 512×256 with a round glow, a star, bands, beams and rings. A light is one rectangle of a `Mesh2D` that shows a part of it, with its colour on the corners, so a layer with a hundred lights is still drawn once, and the installed games for computers and phones have room for it. `glowWidth` sets how wide the light is; `strength` in `light.ts` sets how soft its edges are.
- **The flare of a crystal** (`scenes/level.ts`). For 0.6 seconds after it is lit, a crystal has the `glow` of `renderEffect`, and then loses it, so the only filters that stay are those that dye the crystals. Tune `blur` (14) and `strength` (2.4). Without filters the halo and the star still light up.
- **The blur behind a sheet** (`scenes/sheet.ts`). While the hint or restart sheet rises, the `blurRadius` of the worktable grows step by step to 5, and it falls back as the sheet leaves. `blurRadius` takes whole numbers from 0 to 8. The blur is on `game.world`, which a change of page does not make anew, so each page gives its end to `wing.scenes.scope.use`: whoever changes the page, the sheet goes and the world is sharp again first. In a window with more pixels than a frame can blur, `canBlur` leaves the sheet only its dark veil.
- **The scrolling sea chart** (`scenes/chart.ts`). `createSkinUi` puts the sixty plates of four chapters in one list and makes only the rows in sight. The tabs go to a chapter, and the thread of light at the right shows how far the list goes on. The plates, stars and lock are the pictures the template already had, and a new chapter finds its place by itself. `TextRun` makes the numbers of the progress larger. The list knows nothing of keys or screen readers, so `folio.ts` passes the arrow keys on to `move`, `leaf` and `press` of the chart, which stand a white frame on a plate or on *View painting*, and each of these has a transparent button with its name.
- **Glass keys and gilt frames** (`scenes/chrome.ts`, `scenes/pen.ts`). Keys, cards and frames are gradient fills, and `Graphics.smoothing` gives their round corners a soft edge. The bright rim of a key is a plate below its face, not a line, because a line with soft edges takes three times the triangles. Gradients as large as the window and shapes that fade out by themselves use `broad`, without a soft edge.
- **Words on a picture** (`label` in `scenes/chrome.ts`, `scenes/words.ts`). The words of headings and keys have a `stroke` and a `shadow`, and stay clear on light and dark. The width of a stroke is a multiple of a quarter. `breakLines` breaks lines by their measured width, and makes centred ones about as long as one another, so that neither language leaves its card. A long level name is set smaller before it meets the pause key.
- **The finished paintings** (`scenes/painting-light.ts`, `scenes/folio.ts`). The beacon, the morning star, the dew and the ferry's lamp use the same picture of soft lights. On a long phone a painting grows into the height between the heading and the keys.

With *Reduce shaking and flashes* on, the photons rest, a sheet fades in where it stands over a blur of 2, crystals do not flare, and the living lights of the paintings are put away.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay` (`@egret/wing/runtime`) | stage, filling the window (`fit`, `arrange`, `orientation`, `wholeWindow`, `pixelRatio`), pause button, frame timing, `setup`, `update` | `main.ts`, `scenes/room.ts` |
| `wing.scenes` | six screens, `front` on the title | `main.ts`, `scenes/screens.ts`, `scenes/folio.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `content.ts` |
| `wing.text`, `wing.language` | two languages | scenes, `credits.ts` |
| `wing.progress` | versioned saves | `main.ts`, `scenes/desk.ts`, `scenes/screens.ts` |
| `wing.theme`, `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast` | tokens, buttons by role, reasons | `main.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | pause menu, language changes, settings and credits on the title | `scenes/desk.ts`, `credits.ts`, `scenes/screens.ts` |
| `wing.slot2d`, `wing.slots`, `wing.asset`, `wing.act`, `wing.tag` | replaceable pictures, the crystals' `cheer`, named parts | `scenes/art-slots.ts`, `scenes/level.ts`, `scenes/beam.ts` |
| `wing.commercial.track`, `wing.commercial.rewardedAd` | analytics, the hint video | scenes |
| `wing.juice.popup`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | popups, events, per-frame values, the demo | `scenes/desk.ts`, `main.ts`, `autoplay.ts` |
| `game.gestures`, `game.onTap`, `game.button`, `game.keys`, `game.hints` | drags, taps, keys, key hints | `scenes/desk.ts`, `scenes/level.ts`, `scenes/folio.ts` |
| `game.tween`, `after`, `burst`, `shake`, `hitStop` | motion and feedback | scenes |
| `createSkinUi`, `TextRun` | scrolling list, tabs, buttons, scroll bar; a line with letters of two sizes | `scenes/chart.ts` |
| `game.browser.textureFromPixels`, `Mesh2D`, `createTexturedGeometry2D`, `createSharedMaterial2D` | the picture of soft lights, the layers of light that use it, dyed pictures | `scenes/light.ts`, `main.ts` |
| Graphics gradients, `smoothing`, `blendMode`, `clipRect`, `game.mix` | glass keys and gilt frames, soft edges, the light that crosses a painting, cropped plates, colour blends | `scenes/chrome.ts`, `scenes/pen.ts`, `scenes/folio.ts` |
| `renderEffect` with `colorMatrix`, `glow`, `blurRadius` | the colour and the flare of a crystal, the blur behind a sheet | `scenes/level.ts`, `scenes/sheet.ts` |
| `game.sfx`, `game.music`, `createBrowserAudio` | sounds, the creator override, the rendered score on a music bus | `audio.ts`, `score-player.ts` |
| `game.browser.loadTexture`, `game.image` | pictures decoded before a scene shows | `scenes/screens.ts`, `scenes/presentation.ts`, `scenes/art-slots.ts` |
| `game.reducedMotion`, `game.timeScale` | calm play, demo speed | scenes, `autoplay.ts` |
| `game.sprite`, `text`, `rect`, Graphics | drawing | scenes |

## How it was made

The first edition used Egret 7.0.6. The original brief and milestones remain in wing.project.json and plan.json. The 7.2.0 edition combines new illustrations made with OpenAI image generation and programmatically drawn interface elements and effects. Template code, illustrations and arrangements are provided under Apache-2.0.
