# A Stitch of Light · Egret Wing template

**Take the high road**

Tap either end of the embroidered strip to change the lead. The little egret on the playbill bows in time with the puppeteer. You can also tap a side figure or use the left and right keys.

In Drying Alley, jump over the first step and keep running. When the gold thread reaches for the shoulder pin below the high curtain, tap Slip (L or the right bumper) while facing right. The line pulls taut, lifts the figure and lets go above the ledge. Keep moving to pick up the wick. Jump or press down to break the pull. The double jump still works on its own. Low openings still lead through the floor.

**From casting to the first fight**

The cutouts, backlit cloth, proscenium and seven stage cues are unchanged. Tap either side figure to change the cast. Its rods follow the figure and the new lead bows. Start the act, hold right and jump. Close the distance to the first opponent and try light, light, heavy. Recovery notices stay above the action so the landing is visible.

The original cutouts define the silhouettes. Reduced motion suppresses motes and the cast-change bow. Paper trails mark air jumps and impacts without changing hit detection. The light is one radial gradient added to the cloth and transparent at its rim, so only that light follows the swinging lamp. Short board taps and paper rustles accompany steps, landings and changes of cast.

A Stitch of Light (一灯缀夜) is a landscape 2D shadow-puppet action platformer. The whole world is a shadow play on a lamp-lit white cloth: the player picks one of the three puppet heroes of the Lampfoot troupe and runs, double-jumps, slips and fights in alternating light and heavy combos across scenes built as fixed tile maps, to lift the curtain tassel at each scene's end; the other two heroes appear only when the lamp is full, for the trio ultimate. Each act ends with a boss who holds the tassel by its strings and changes into a second form at half health while the oil lamp behind the cloth swings. Shuttles, press plates and wind gates stand in the way, a hidden curtain in every scene leads to a third wick, and every clear is rated one to three stars for time, damage and wicks; the troupe's best stars unlock six passive talents. Counted from the files: 3 acts of 3 scenes (tile maps of 62 to 90 columns by 18 rows), 3 heroes with 3 trio ultimates, 6 enemy kinds, 3 bosses with 2 forms and 4 moves each (12 moves), 3 kinds of mechanism (5 shuttles, 5 press plates and 5 wind gates placed), 9 hidden routes, 27 wicks, 27 stars, 6 talents, 20 content tables, 73 picture slots, 7 scores, 24 sounds, 6 voice lines in two languages, and the 15 systems of `plan.json`. The stage is 960×540 landscape and plays with touch, keyboard and gamepad.

## The wow moment

The brief in `wing.project.json` names two moments and asks for both to be seen in the demo: when a boss's health falls past half, the oil lamp behind the curtain is blown by the wind and sways, every shadow stretches, tilts and wobbles with the light, and the boss changes into its second form; and when a hero uses the ultimate, the silhouettes of all three heroes leap in together from outside the curtain for a joint strike, leaving a glowing papercut trail, while the enemies break into paper scraps that drift down.

- **The lamp at half health.** Each act ends in an arena where a boss, the Bellows Warden, the Fold Dyer or the Sky Seamer, ties the tassel with its strings. Whatever blow takes it past half health stops exactly at half. For 0.95 s it cannot be hurt and its warnings and shots vanish, while the lamp hanging behind the cloth swings out on the wind, back, out again, and settles into a small sway. Every shadow on the cloth (the lead, each puppet and its rods, the tassel, the lamp tag, the wicks, the press plates and the long ledges of the tile map) stretches and leans with the lamp; the boss folds edge-on and turns over into its open second form, the second tethered sentry drops beside it, and the music cuts to the second-form score on a silent beat.
- **The trio cut.** With the lamp energy exactly full, the trio key pays 100. The stage darkens, the lead's own puppet disappears from the spot, and three silhouettes, the other two heroes and then the lead, leap in from the left wing, the right wing and the top of the frame, cross along the woven paths of the lead's art and strike three times, at 0.28, 0.49 and 0.70 s, through shields. The lead's papercut trail opens over the strike with an outline and a glow, and each puppet it defeats bursts into paper scraps of its own colour that drift down. The caster cannot be hurt until 0.72 s, and at 1.10 s the lead is back on the spot.

| Piece | Where and when |
| --- | --- |
| Entering the arena | `enterArena` (`src/boss.ts`) starts the fight when the lead crosses the scene's `arena.entryX`: the boss stands at `arena.spawn`, the first tethered Skewer Sentry is released at `firstPeg`, and `bossEntry` brings in the `boss-first` score. The tassel cannot be lifted while the boss lives (`step` in `src/rules.ts`) |
| The half-health latch | `damageBoss` (`src/boss.ts`) is the one entry for swings and trio pulses. In the first form it removes at most `hp − ceil(hp × threshold)`, so any blow stops at half (100 of the Bellows Warden's 200). At half it sets `phase` 2, `intent: 'flip'` and `clock` to `flipTime` (0.95 s), clears the seed shots and wind shots, drops the second sentry `secondPegOffset` away on the lead's side and emits `bossFlip`. During the flip `damageBoss` returns 0 and `advanceAttack` skips the boss; `advanceBoss` then calls `warn` for the first second-form move |
| The swing | `lampMotion` (`src/lamp-motion.ts`) gives one angle from the boss row's `lamp`: keys at 0.16, 0.39, 0.59 and 0.78 of `flipTime` (1, −0.83, 0.57 and −0.38 of `peak`), eased by a cosine, then a residual sway of `residual × sin(5.8 t)`. The shadows' `stretch` and `tilt` follow the angle. The Bellows Warden swings 13° with shadows 1.65× long, 19° of tilt and 3° of residual sway; the Fold Dyer 16°, 1.72×, 22° and 3.5°; the Sky Seamer 18°, 1.85×, 25° and 4° |
| The lamp | `hangLamp` (`src/scenes/lamp.ts`), built only in an arena scene: the `oil-lamp` slot on a hanger at (672, −8) rotates by the angle, its pan counter-rotates by 0.27 of it and the oil's reflection by 0.7; a violet veil over the cloth deepens with the tilt (alpha 0.035 to 0.225); the warm light that is added to the cloth moves with the angle (`lamp.ts:71–72`) |
| Every shadow | `cast` (`lamp.ts`) cuts a silhouette from `shadow-atlas` by the `shadowParts` row of the same slot name and hangs it at a foot sampled every frame: the lead (`src/scenes/level.ts`), every foe, the tethered sentries, both boss forms and their wind shots (`src/scenes/drum.ts`), the goal tassel, the lamp tag, the seam flap, the wicks, the press plates with their rods and the vents (`src/scenes/stage-world.ts`); each exposed run of tiles adds a long dark strip. `update` sets each shadow's vertical scale to 0.80 × `stretch`, its skew to −13° + `tilt` and its alpha to 0.36 + 0.24 × the share of the full tilt |
| The second form | `drumScene` (`src/scenes/drum.ts`) mounts both forms as slot actors (`boss-<id>` and `boss-<id>-open`), each cut into six joints by the boss's `rigs` row. During the flip the puppet folds edge-on (`turn.scaleX`, down to 0.12) and the open form replaces the first at 44% of `flipTime`; the open form carries an `outline` and its turning layer a `glow` (`renderEffect`). The boss bar reads the row's `turnEn` (*The drum unfurls*), then the names of the new moves |
| Sound and music | `feedback` in `src/scenes/level.ts`: on `bossFlip` the `wind` sound, the `boss-second` score (`music` in `src/audio.ts` starts it without a fade, on its silent first beat) and 15 sparks; the milestone `<boss>-flip` through `wing.emitEvent` |
| Paying for the trio | `startUltimate` (`src/ultimate.ts`) acts on a fresh press of the trio key (`ultimateHeld`) only when the lamp energy equals the art's `cost` (100): it pays once, plants the cast at the lead's foot and facing, and sets `lastUltimateId`. While the cast lasts, `step` moves neither the lead nor a swing |
| The three pulses | `advanceUltimate` (`src/ultimate.ts`) at `pulses[].at` (0.28, 0.49 and 0.70 s) hits every living foe and the boss inside `front`, `back` and `height` from the planted foot, with no shield check; `hurt` (`src/rules.ts`) ignores harm until `guardEnd` (0.72 s), and the cast ends at `duration` (1.10 s). Each hit emits `trioHit`, each defeat `trioShred` |
| The leap | `trioScene` (`src/scenes/trio.ts`): a dark veil over the stage and a plaque with the art's name and the lead's trio line. The first two other heroes in table order and then the lead, as posed puppets (`makePuppet`) at 1.22× (the lead 1.42×), start outside the frame at the art's `entries` (left at x −100, right at x 1060, top at y −50) and reach the first point of their `weave.passes` path by `entryEnd` (0.22 s); the lead's own puppet and its shadow hide meanwhile (`level.ts:41`, `:218`) |
| The crossing and the trail | From 0.22 to 0.72 s each silhouette runs the next two points of its path with a lift, playing `jump` and then `attack` on the pulses. The `trail-<seam/seal/goose>` slot grows from 20% across the strike centre, tilted by `weave.tilt`, with an `outline` on the cut paper and a `glow` on its ribbon (`trio.ts:31–32`). From 0.72 s the silhouettes leave and the lead lands back on the foot |
| Paper | On `trioShred`, `shred` (`stage-world.ts:200–212`) bursts a particle emitter on the `confetti` texture tinted by the enemy's `paperInk` (the tethered sentry's for a boss): 18 chips that live 1.04–1.32 s under gravity. The puppet plays `die`, and the `shred` sound plays |
| Voice and hits | `callLine` plays the lead's `voice-<id>-trio` line with the `trio` sound; the damage of each pulse springs up through `leap` (`src/scenes/stage-interface.ts`), and the third adds a shake and a hit-stop |
| Reported | `bossPhase`, `bossHp`, `bossIntent`, `bossMoveId`, `bossPhaseAge`, `lastUltimateId`, `ultimateAge` and `ultimatePulse` through `wing.state` |

**Reduced motion.** With `game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference), `lampMotion` holds the lamp at its peak angle for the whole flip, so half health reads as one fixed long shadow, and the pan and its reflection stay still; the boss does not fold edge-on, the rolling drum does not spin and the wings do not flutter. In the trio the three prints stand at fixed points of their paths and change only their pose, the trail shows at full size at once, the veil is lighter (0.52 instead of 0.93), and six slow-falling chips replace eighteen (`trioMotion` in `src/ultimate.ts`). Sparks and puffs, shakes, hit-stops, the flash at the end of a scene, the camera push and the white hit flash are left out; tells, numbers and outlines stay.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `driveMenus` (`src/menu-autoplay.ts`) presses the same controls as a player through `menuControl`: from the title to the playbill after 0.55 s, and into the next open scene after 0.30 s. After the first clear it reads the talents page once, and from then on it changes the lead with the playbill's cast button before every scene, so the three heroes take turns. On stage `steer` (`src/autoplay.ts`) gives the same `Input` as the keys, one action a tick, and `previewPacing(…, true)` sets the playback speed of the fixed-step loop in `src/scenes/level.ts`: 32× until the first boss flip and 84× after it, 1× for a feature seen for the first time (the first air jump of Drying Alley, the first Notchwing and Crackle Tassel warnings, the first slip on Flower Bridge, the trio and its shreds), 0.25× through the first trio's entrance and 0.5× through the first lamp swing and the first shuttle ride. In Drying Alley Tassel Needle fills the lamp and calls the trio on a living puppet; at Bellydrum Gate `steer` drives the Warden past half with combos, lets the Twin wingbeats finish, walks to the second tethered sentry and casts the trio there. Played by these rules, `tests/trio-showcase.test.ts` prints for the first act: the first trio at 1.77 s of shown time, its entrance on screen for 0.87 s, the first flip at 8.0 s with 1.9 s of lamp swing, and the whole act in 10.4 s. The demo saves to the `preview` slot and carries on to the curtain call.

## Play and clone

Choose a side figure and wait for it to take centre stage. Tap the lettering on *Raise the curtain*. On a first visit to Drying Alley, the puppet you picked should make the first jump.

| Action | Touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Run, turn | the stick at the bottom left (dead zone 0.18) | A D or ← → | left stick or d-pad |
| Jump, double jump | *Jump*, the large gold key at the bottom right; release and press again in the air | W, ↑ or Space | A |
| Drop through a plank | the stick down with *Jump* | S or ↓ with jump | down with A |
| Light, heavy strike | *Light*, *Heavy* | J, K | X, Y |
| Slip | *Slip* | L or Shift | RB |
| Trio | *Trio*, which shows the lamp's percentage until it is full | I or U | LB |
| Pause | *Pause* at the top right | Esc | Start |
| Menus | tap a puppet, a scene or a button | ← → (and ↑ ↓ on the playbill) to choose, Enter or Space to confirm, Esc or Backspace to go back, Tab to step along the buttons at the foot | d-pad, A, B; RB and LB step along the buttons |
| Shortcuts | | M playbill, G settings, C credits on the title; T talents, H change lead on the playbill; R replay, T talents on the results | Y playbill, Start settings, X credits on the title; Y talents, X change lead on the playbill; X replay, Y talents on the results |

The title is the casting stage: the three puppets wait on the lit cloth, the selected one in front with its vitality, speed, trio art and entrance line, and the first scene's name and goal (*Act I · Drying Alley*, *Run right and lift the tassel*) on the left. *Raise the curtain* opens Drying Alley with the selected hero; when a save exists and its lead is the one selected, the button reads *Continue* and returns to the saved scene, or to its results. *Playbill*, *Settings* and *Credits* sit in the bar at the foot.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `levels` skeleton (`skeleton` in `wing.project.json`), and with `"exampleOf": "levels"` there Wing gives its agent this template's `src/`, `tests/`, both editions of the design, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from that skeleton and its brief reads closest to this game's kind. Several templates are examples of the `levels` skeleton, and Wing chooses among them by the kinds it reads in the new game's brief, set against each template's own kind (`gameGenre`, here `side-scroller`, and the kinds read from its brief): a platformer reads this one, a physics launcher reads A Thousand Doors, and a puzzle reads Tidelight.

## New abilities in use

Every item below can be carried into a game of your own. Change a value in it and the screen shows the difference at once.

- **The whole of a long screen.** `src/main.ts` says `fit: 'expand'`: the 960 × 540 design stays in the middle and the stage takes the room beside it as well. What belongs to an edge is placed from `safeEdges` inside `onScreen(() => …)` (`src/scenes/screen-fit.ts`), so it returns to its edge after a turn of the phone or a change of the window; change the margins in those callbacks.
- **A backdrop that steps back.** `src/scenes/stage-world.ts` gives the whole group of far scenery one `blurRadius`, and the puppets and platforms stand out from it. `farBlur` is 2; it takes whole numbers from 0 to 8, and a larger one looks farther away.
- **Light at the edges of the puppets.** The lamp stands behind the cloth, so light leaks around the leather: `rim` in `src/scenes/chrome.ts` is one `glow` on the sprite that holds all the puppets, and a layer counts as one filter. `blur` is how wide the light is, `strength` how bright.
- **Light as a gradient, not as stacked discs.** `lampLight` in `chrome.ts` draws one radial gradient and adds it to the cloth with `blendMode = 'add'`, so what it falls on really grows brighter. The lamp of the title, every wick and the trio key of a full lamp use it; `across` and `down` are half its width and height, `strength` the brightness of its middle. The cloth is pale yellow and yellow light would turn it lemon, so the lamp behind a whole cloth has the redder `lampColor`, and its middle comes out a warm white.
- **Words with a dark edge.** `edgeOf` in `chrome.ts` outlines light words, which then read on any picture. A native app draws an outline but no shadow, so nothing relies on `shadow`. The edge is 8% of the type size, held between 2 and 4 and rounded to half a unit.
- **Damage numbers that spring.** `leap` in `src/scenes/stage-interface.ts` lets an outlined number jump, grow and fade. `size` and `rise` set its type and its height; with reduced motion it only rises.
- **Only the number that matters is lit.** `told` in `chrome.ts` uses `textRuns` to colour what fills `{n}` in a line of the word table, so neither language has to be cut into pieces; the new value of a talent, `12 → 14`, is vermilion and set at 30 as well (`src/scenes/screens.ts`).
- **A playbill that scrolls.** `src/scenes/scene-cards.ts` builds the cards and the scrolling area with `createSkinUi`. It makes cards only for the scenes in sight, and a chosen, a pressed and a closed one each have a look. A new scene needs only a row in `levels`; `wide`, `high` and `columns` at the head of the file set the cards.
- **Large pictures take turns.** A native app keeps at most 48 MiB of pictures at once, at 4 bytes a pixel. `changeSet` in `src/scenes/curtain-art.ts` takes down the last scenery before it fetches the next. `smallPrint` reads the nine pictures of the playbill one at a time, makes each as small as its card and lets the whole one go, about 3 MiB together. `smallWide` and `smallHigh` are the pixels of a small one: more are sharper and take more memory.
- **A stage out of focus behind a sheet.** `soften` in `src/scenes/shell-layout.ts` gives the stage and the readouts `blurRadius: 5` while a sheet is open and takes it away when it closes; `lacquer` in the same file holds the colours of buttons, switches and panels.
- **Boards and bars.** `board` in `chrome.ts` draws a lacquered board with a gradient, `gauge` uncovers a bar with `mask` so that its round ends keep their shape, and `notice` is a short message as wide as its words that leaves by itself. A readout that changes says `retainLastText: true` and never blinks between two numbers.
- **Spend filters with care.** A native app draws at most 8 nodes with a filter a frame, a web page 32. This game uses 2 most of the time, 4 while a boss enters or a special move plays, and never more than 5. Put a filter on a layer rather than on each puppet, and keep the picture sound without it.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 960×540 with a pause button, hardware WebGL2 sampling and single-page batching; `fitShellControls` and `wing.ui.theme`; once: `prepareContent`, `loadData`, the title and hero prints decoded (`prepareCurtain`), `wing.progress.configure({version: 1})`, the `auto` save restored (not in the demo); then `setupAudio`, the scenes and `title`, with the stage pictures warmed in the background. Every frame: `wing.scenes.step`, the demo's menu driver, and `wing.state` with `report()`, `scene`, `phase` and `outcome` |
| `src/stage.ts` | `W`, `H` (960, 540) |
| `src/content.ts` | `prepareContent` (the export's inline boot payload, Wing's `boot.json` in its live preview, or the packaged `tables.json` and `tuning.json`; each table registered with `wing.table` as a fallback), `rows`, `tune` |
| `src/data.ts` | Row types; `content`; `loadTables` (the tables indexed, ratings and secrets taken from the scene rows, jump speeds; boss choreography, ultimate timing, act scenery, rating targets, grids, foes, wicks, secrets and mechanisms checked); `loadData`; the lookups `actOf`, `actLabel`, `heroOf`, `bossOf`, `bossMoveOf`, `ultimateOf`, `enemyOf`, `strikeOf`; `gridQuery` |
| `src/state.ts` | `GameState`: the troupe's ledger and the attempt on stage in one object; `startRun`, `selectHero`, `currentLevel`, `snapshot`, `restore` (save validation; an old `revision` restarts the scene), `report` |
| `src/rules.ts` | `step(state, input, query)`, one fixed tick: the trio, movement, swings, safe footing, falls, the farthest column, the arena, attacks (`advanceAttack`), trio pulses, foes (`advanceFoe`), seed shots, the boss, presses, vent teeth, pickups and the hidden route (`collect`), the lamp tag and the goal; `hurt`; `Input`, `FrameEvent` |
| `src/movement.ts` | `DT` (1/60 s); `movePlayer` (acceleration, coyote time, buffer, double jump, drop-through, slip, shuttle carry and landing, the stage inset), `moveBody` (swept collision of a foot-anchored box against the tiles), `floorAhead`, `shuttleAt`, `toward` |
| `src/opponents.ts` | `mothTactics`, `tasselTactics`, `seedTactics`, `foldTactics`, `meetsShield`, `advanceProjectiles` |
| `src/boss.ts` | `enterArena`, `damageBoss` (the half-health latch), `advanceBoss` (warning, active, recovery and the second beat of double moves), wind shots and the returning silk, `validBossSnapshot` |
| `src/ultimate.ts` | `startUltimate`, `advanceUltimate`, `trioMotion` |
| `src/press.ts` | `pressAt`: a press plate's phase and height from the scene clock |
| `src/wind.ts` | `ventAt`, `inVent`, `ventDrift`: a wind gate's phase, corridor and push |
| `src/lamp-motion.ts` | `lampMotion`: the lamp's angle and the shadows' stretch and tilt |
| `src/ratings.ts` | `recordVictory`, `bestStarsTotal`, `ResultRating` |
| `src/talents.ts` | `talentStats`, `unlockedTalentCount` |
| `src/action-edges.ts` | `actionEdges`: presses and releases kept in order between display frames and 60 Hz rule ticks |
| `src/autoplay.ts` | `steer` (the policy of the demo and the tests), `previewPacing` (the demo's playback speed) |
| `src/menu-autoplay.ts` | `driveMenus`: the demo's presses on the menus through `menuControl` |
| `src/audio.ts` | `setupAudio` (sound recipes, the engine mixer with music and voice buses, suspension while paused), `music`, `stageSounds`, `callLine` (the bundled takes on the voice bus), `entranceCaption` |
| `src/voice.ts` | `callLine` (a recording in the voice slot, a local device voice or the bundled take; the caption always), `cutLine`, `checkVoiceVolume` |
| `src/credits.ts` | `bindCredits`: credits roles and names in the current language |
| `src/scenes/screens.ts` | Registers `title`, `map`, `talents`, `result` and `end`; `saveGame`, `setupPause`, `menuControl`, `finaleVisible`, `openRun`, `resume`, `actionStrip` (Tab and shoulder focus on the buttons at the foot) |
| `src/scenes/level.ts` | Registers `level`: `openLevel` builds the stage, HUD, inputs, puppets, boss and trio views, runs fixed steps from an accumulator at the demo's playback speed, turns events into feedback, analytics and saves (`feedback`) and draws (`draw`) |
| `src/scenes/stage-world.ts` | `warmStage`; `hangStage`: the cloth, the softened backdrop, the lamp's warm light, the light at the edges of the puppets, the camera, the tile map, the seam flap, shuttles, presses, goal, lamp tag, wicks, vents, the particle emitters (paper, sparks, shreds), `query`, `update` |
| `src/scenes/stage-interface.ts` | `stageInputs` (touch stick, five touch keys, keys and pad merged through `actionEdges`, disabled reasons; mounted anew at the edges when the screen changes), `leap` (a number that springs up), `stageHud` (lead, vitality, lamp, scene name and wicks, the teaching line, each at an edge of the screen) |
| `src/scenes/puppets.ts` | `makePuppet`: a slot actor with rods, a drawn shadow and a windup mark; `pose` |
| `src/scenes/puppet-rig.ts` | `rigActor`: the joint tree and its plates from `rig-parts` |
| `src/scenes/dye-puppets.ts` | `dyePuppet`: Notchwing and Crackle Tassel hinged from their own pictures, with the dive line and the blast ring |
| `src/scenes/drum.ts` | `drumScene`: the three bosses with two forms each, the tethered sentries, the boss bar, the move marks (`silkMarks`, `seamerMarks`) and the wind shots |
| `src/scenes/lamp.ts` | `hangLamp`: the oil lamp, the veil, the shadow layer and `cast` |
| `src/scenes/trio.ts` | `trioScene`: the trio's veil, plaque, silhouettes and trail |
| `src/scenes/vent.ts` | `hangVent`: a wind gate's arrows, gust lines, leaves and scraps |
| `src/scenes/city.ts` | `morningCity`: the curtain call |
| `src/scenes/chrome.ts` | `theme`, the colours; words: `label`, `passage` (which breaks its lines), `told` (which lights what is filled in), `edgeOf` (outlines), `troupeName`; boards: `board`, `band`, `gauge`, `notice`, `line`, `box`, `button`, `sidebar`; light: `rim`, `lampLight`; the picture: `page` (the layer with the words and buttons of a scene), `house`, `stage`, `puppet` |
| `src/scenes/screen-fit.ts` | `onScreen`, `arrangeScreen`, `safeEdges`, `acrossScreen`: how what belongs to an edge follows the screen |
| `src/scenes/paper-ui.ts` | `paperUi`: the one `createSkinUi` of the game and the look of its scroll bar |
| `src/scenes/scene-cards.ts` | `sceneCards`: the cards of the playbill and their scrolling list |
| `src/scenes/seals.ts` | `sealRow` (star seals, stamped one by one on the results) |
| `src/scenes/paper-glyph.ts` | `paperGlyph`: one cell of `ui-actions`, `ui-marks` or `missiles` |
| `src/scenes/curtain-art.ts` | `prepareCurtain`, `changeSet` (takes down the last scenery), `curtainPrint` (the decoded print drawn until its slot attaches), `hangPrint` (hangs a large picture), `smallPrint` (a small one for the playbill), `preparedPrint`, `printUrl`, `puppetTextureUrl` |
| `src/scenes/shell-layout.ts` | `fitShellControls`, `fitShellSheet`: Wing's pause, settings and credits sheets sized to the theme on lacquered boards, with the stage behind them out of focus |

`game.mjs` only imports `src/main.ts`. `tools/render-score.mjs` writes the seven score WAVs in `assets/` from the `music` rows, `tools/render-calls.mjs` writes the twelve offline voice takes from the `voices` rows, and `tools/verify-release.mjs` is a release check that nothing else calls (see *Quality it meets*). `types/` holds the engine's declarations that `tsconfig.json` maps the imports to, and `store/` the store banner and the three store screenshots, which `release.json` names and the game never loads. Below, modules are named by path from `src/`.

**Screens.** `title` (the casting stage, with `front` and its `resume`, no pause) leads to `level` through *Raise the curtain* or *Continue*, and to `map` (the playbill). The playbill enters the selected scene in `level`, opens `talents`, goes back to the title, and offers `end` (the curtain call) once all nine scenes are cleared. A won or lost scene goes to `result` after 0.75 s; there *Next scene* returns to the playbill with the next scene selected, the ninth scene's button opens `end`, and *Replay*, *Playbill* and *Talents* sit beside it. `talents` returns to where it was opened from. *Save and exit* in the pause menu saves and returns to the title. A scene with a boss is still `level`; the boss, the lamp and the trio are views inside it.

**State.** All data lives in `state`, one `GameState`. Its ledger belongs to the troupe and survives every attempt: `clearedIds`, `discoveredIds` (the hidden routes found), `bestStars` per scene, `wickBook` (the wick IDs ever brought home per scene) and `attempt`. The rest is the attempt on stage: the lead (`player`: position, velocity, vitality, lamp energy, the jump, slip, swing and invulnerability timers, the last safe footing), `foes` with their intents and clocks, the seed shots (`projectiles`), the `boss` and its `windShots`, the trio cast (`ultimate`), the clock (`ticks`, `elapsed`), `pickedIds`, `savedAnchorId`, `damageTaken`, `farthestColumn`, the combo, `runStars` (the best total frozen when the attempt starts, which sets the talents) and `outcome`. `startRun` keeps the ledger and resets the rest. `saveGame` (`scenes/screens.ts`) writes `snapshot()`, `{version: 1, run}`, through `wing.progress` to the slot `auto` (`preview` in the demo) when a scene starts, at the lamp tag, on a win or a loss and on *Save and exit*; a failed save shows *Could not save*. `restore` checks every field (the ledger's stars and wicks against the tables, the lead, foes, shots, trio, vent cycles and `validBossSnapshot`) and refuses a save that does not hold together; a save from an older `revision` of its scene keeps the ledger and restarts that scene from its start.

**Rules and view.** Every input, the demo and the tests go through `step(state, input, query)` in `rules.ts`, one fixed tick of 1/60 s that returns the frame's events. `stageInputs` turns keys, pad and touch into an `Input` through `actionEdges`, so a tap that begins and ends between two ticks still counts once; the demo's `steer` returns the same `Input`. In play the tile query comes from the engine's tile map (`tileAt`, read once into `query` in `scenes/stage-world.ts`); the tests read the same rows through `gridQuery` (`data.ts`). Scenes read the state to pose the puppets and turn the events into sound, particles, numbers, saves and analytics (`feedback` in `scenes/level.ts`). Apart from `main.ts`, `audio.ts` (which creates the engine's browser mixer) and `menu-autoplay.ts` (which drives the scenes' controls), the modules at the top of `src/` load no engine value, so the tests import them directly.

**Interface.** `theme` in `scenes/chrome.ts` holds the tokens of the *Interface* section of `design.md`. `main.ts` passes it to `wing.ui.theme`, and `fitShellControls` (`scenes/shell-layout.ts`) wraps `game.show` so that Wing's pause, settings and credits sheets are laid out with it: captions of at least 21, rows 76 tall and the closing action as the 96-unit primary. `label` and `passage` never set type below the caption size.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xf5c468` / `0x281b16` |
| `secondary` / `onSecondary` | `0x722f25` / `0xfff1d4` |
| `danger` / `onDanger` | `0x963f37` / `0xfff5e2` |
| `surface` / `onSurface` / `muted` | `0x251f25` / `0xfaedd2` / `0xc7b9a7` |
| `font` | display 48, title 32, body 24, caption 21 |
| `radius`, `height` | 8; primary 96, secondary 76, text 76 |

Each screen has one primary action:

| Screen | Primary | Others |
| --- | --- | --- |
| Title (casting) | *Raise the curtain*, or *Continue* with a save for the selected lead | the three puppets, *Playbill*, *Settings*, *Credits* |
| On stage | *Jump* | the stick, *Light*, *Heavy*, *Slip*, *Trio*, *Pause* |
| Playbill | *Enter scene*, or *Replay* on a cleared scene | the nine scenes, *Lead · {name}*, *Talents*, *Back*; *Curtain call* once all nine are cleared |
| Talents | *Back* | the three heroes; *Previous* and *Next* when a hero has more than two talents |
| Results | *Next scene*, *Curtain call* after the ninth scene, or *Replay* after a loss | *Playbill*, *Replay* after a win, *Talents* |
| Curtain call | *Playbill* | *Backstage* |
| Pause (Wing's sheet) | Wing's resume button | *Save and exit*, Wing's settings |

A disabled button says why. On the playbill *Enter scene* is disabled on a locked scene with *Clear the previous scene first*, or *Defeat the previous act's boss first* at the first scene of a new act. On stage a key that cannot act at the moment dims and, when pressed, shows its reason: *Gain {n} more lamp energy for the trio*, *Slip is recovering*, *Land to slip again*, *Wait for this strike to finish* or *Wait for the trio to finish*.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 挑偶登台, casting the lead (`heroId`) | `title` in `scenes/screens.ts` (`choose`, `begin`), `openRun`; `startRun`, `selectHero`; `talentStats` | `heroes`, `ultimates`, `talents` | `casting.test.ts`, `routes-arena.test.ts` |
| 踏布行走, walking the cloth (`farthestColumn`) | `movePlayer`, `moveBody`; `step`; the tile map and `query` in `scenes/stage-world.ts`; the camera | `ruleSets.motion`, `levels.map`; the `cameraLead`, `cameraTurn` and dead-zone sliders | `movement.test.ts`, `routes-campaign.test.ts` |
| 借线二跳, the double jump (`jumpsRemaining`) | the jump branch of `movePlayer`; `actionEdges`, `stageInputs` | `jumps`; `coyote`, `jumpBuffer`, `dropTime` in `ruleSets.motion` | `silk-lift.test.ts` | 5 | Three leads, high and low curtains, release and interruption, in-flight saves and autonomous play through the secret route |
| `acrobatic-movement.test.ts`, `input-edges.test.ts` |
| 轻重合拍, light and heavy combos (`comboStep`) | `advanceAttack`, `hurt`; `feedback` in `scenes/level.ts` | `strikes`; `comboWindow`, `comboLimit`, `finisherScale`, `finisherPush` in `ruleSets.combat`; `heroes.light`, `heavy`; the hit sliders | `combat.test.ts` |
| 敌偶攻防, enemy puppets (`foeIntent`) | `advanceFoe`; `opponents.ts`; `makePuppet`, `dyePuppet` | `enemies`, `levels.foes` | `opponents.test.ts`, `combat-projectiles-and-shields.test.ts`, `combat-flight-and-fuses.test.ts` |
| 挑穗接幕, lifting the tassel (`clearedLevels`) | the goal in `step`; `openRun`, `advanceResult` and the playbill's `availability` in `scenes/screens.ts` | `levels.goal`, `levels.arena`, `ruleSets.stage.goalRadius` | `curtain.test.ts`, `routes-campaign.test.ts`, `routes-arena.test.ts` |
| 灯签续演, checkpoints (`savedAnchorId`) | the lamp tag in `step`; `snapshot`, `restore`, `validBossSnapshot`; `saveGame`, `resume`, `setupPause` | `levels.anchor`, `levels.revision` | `checkpoint.test.ts`, `ratings.test.ts`, `combat-projectiles-and-shields.test.ts` |
| 折袖闪身, the slip (`dodgeCooldown`) | the slip in `movePlayer`; the guard in `hurt` | `ruleSets.dodge`; String Reed's *Folded Sleeve* | `acrobatic-movement.test.ts`, `talents.test.ts`, `hazards-wind.test.ts` |
| 机关借道, riding the mechanisms (`ridingMechanismId`) | `shuttleAt` and the shuttle landing in `movePlayer`; `pressAt`, `advancePress`; `ventAt`, `ventDrift`, `advanceVentTeeth`; `hangVent` and the views in `hangStage` | `hazards`; `levels.shuttles`, `presses`, `vents` | `routes-shuttle.test.ts`, `hazards-press.test.ts`, `hazards-wind.test.ts` |
| 帘里藏路, hidden routes (`secretRouteId`) | `collect`; the seam flap in `hangStage`; the hints in `stageHud` | `levels.secret` | `routes-shuttle.test.ts`, `routes-campaign.test.ts`, `ratings.test.ts` |
| 拾芯聚灯, gathering wicks (`wicksHeld`) | `collect`; the `wickBook` in `recordVictory`; the three wicks at the top right of `stageHud` | `pickups`, `levels.wicks` | `wicks.test.ts`, `ratings.test.ts` |
| 三影合剪, the trio cut (`lastUltimateId`) | `startUltimate`, `advanceUltimate`, `trioMotion`; `trioScene`; `shred` | `ultimates`, `heroes.ultimateId`, the trio `voices` | `ultimate.test.ts`, `trio-showcase.test.ts` |
| 半灯翻相, the half-health turn (`bossPhase`) | `enterArena`, `damageBoss`, `advanceBoss`, `warn`; `lampMotion`; `hangLamp`; `drumScene` | `bosses`, `bossMoves`, the boss `rigs`, `shadowParts`, `levels.arena` | `bosses-drum.test.ts`, `bosses-dyer.test.ts`, `bosses-seamer.test.ts`, `lamp-motion.test.ts` |
| 幕尾评星, stars at the curtain (`bestStarsTotal`) | `recordVictory`, `bestStarsTotal`; the `result` scene; `sealRow` | `levels.rating` | `ratings.test.ts`, `campaign-balance.test.ts` |
| 星纹入骨, threading talents (`unlockedTalentCount`) | `talentStats`, `unlockedTalentCount`; the `talents` scene | `talents` | `talents.test.ts`, `routes-campaign.test.ts`, `routes-dye.test.ts` |

Each check key is sent every frame through `wing.state` by `main.ts`: `report()` in `state.ts`, plus `scene`, `phase` and `outcome`. `levelResult` carries the scene's own `playing`, `won` or `lost`. `outcome` is `lost` when the lead falls, and otherwise `playing`, a won scene included, until the curtain call is on screen with all nine scenes cleared (`finaleVisible`), when it becomes `won`. Wing's playtests check that each key changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 20 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `acts` | 3 | an act | `id`, `tagZh`, `tagEn`, `tiles`, `music` | `actOf`, `actLabel`; `hangStage` (the atlas), `openLevel` (the score), the playbill, the curtain call |
| `heroes` | 3 | a hero | `id`, `nameZh`, `nameEn`, `slot`, `ultimateId`, `hp`, `speed`, `light`, `heavy`; `shadowWidth` (String Reed) | `talentStats`, `startRun`, the title, `trioScene`, the HUD, the lamp shadows |
| `jumps` | 2 | a jump | `id` (`ground`, `air`), `speed` | `loadTables`, `movePlayer` |
| `strikes` | 2 | a strike | `id` (`light`, `heavy`), `windup`, `active`, `recovery`, `reach`, `height`, `push`, `energy` | `advanceAttack`, `talentStats`, the puppets' attack pose |
| `ultimates` | 3 | a trio art | `id`, `nameZh`, `nameEn`, `cost`, `front`, `back`, `height`, `entryEnd`, `guardEnd`, `duration`, `pulses` (`at`, `damage`), `entries`, `trail`, `confetti`, `weave` (`size`, `tilt`, `passes`) | `startUltimate`, `advanceUltimate`, `hurt`, `trioScene`, `hangStage` |
| `enemies` | 6 | an enemy kind | `id`, `slot`, `nameZh`, `nameEn`, `behavior`, `hp`, `speed`, `range`, `reach`, `windup`, `recovery`, `damage`, `patrol`, `alert`, `leash`, `width`, `height`, `lunge`, `paperInk`; `retreatRange`, `shotSpeed`, `shotHeight`, `shotRadius`, `shotSlot` (Seed Bowler); `guardBreak` (Foldgate Guard); `hoverAmplitude`, `hoverPeriod`, `diveTime` (Notchwing); `hintZh`, `hintEn` (Notchwing, Crackle Tassel) | `advanceFoe`, `opponents.ts`, `startRun`, `makePuppet`, `shred`, `stageHud` |
| `bosses` | 3 | a boss | `id`, `nameZh`, `nameEn`, `slot`, `hp`, `threshold`, `flipTime`, `width`, `height`, `pushScale`, `minionKind`, `phases` (`moves`, `recovery`), `lamp` (`peak`, `stretch`, `tilt`, `residual`), `turnZh`, `turnEn`, `fallenZh`, `fallenEn` | `boss.ts`, `lampMotion`, `hangLamp`, `drumScene` |
| `bossMoves` | 12 | a boss move | `id`, `nameZh`, `nameEn`, `kind`, `windup`, `active`, `damage`, `reach`, `height`, `speed`, `distance`, `gap`, `hintZh`, `hintEn`; `slot` (Returning silk), `highLine` (Draw the warp) | `boss.ts`, `drumScene`, `stageHud`, `steer`, the balance policies |
| `hazards` | 3 | a kind of mechanism | `shuttle`: `width`, `distance`, `travel`, `rest`; `press`: `width`, `height`, `clearance`, `warn`, `drop`, `hold`, `rise`, `rest`, `damage`; `vent`: `closed`, `warn`, `blow`, `speed`, `damage`, `length`, `height`, `toothDepth`, `toothHeight` | `shuttleAt`, `pressAt`, `ventAt`, `inVent`, `ventDrift`, `hangStage`, `hangVent`, `steer` |
| `levels` | 9 | a scene | see *A scene row* | `startRun`, `step` and the rule modules, `loadTables`, `hangStage`, `hangLamp`, `drumScene`, `stageHud`, the playbill, the results, `steer` |
| `pickups` | 1 | the wick | `id`, `energy`, `radius`, `nameZh`, `nameEn` | `collect`, the wicks' screen-reader names |
| `talents` | 6 | a talent | `id`, `heroId`, `nameZh`, `nameEn`, `statZh`, `statEn`, `stat`, `from`, `to`, `stars`, `slot` | `talentStats`, `unlockedTalentCount`, the talents page, the results, `talent_unlock` |
| `ruleSets` | 4 | a group of rules | see *The rule rows* | everything, as `content.rules` |
| `rigs` | 12 | a puppet's joints | seven jointed puppets (the heroes and the four ground foes): `id`, `sourceSignature`, `style`, `width`, `height`, `artScale`, `breathSeconds`, `breathPixels`, `hip`, `flashOffset`, `motion`, `bones` (`name`, `parent`, `pivot`, `offset`, `frame`); Notchwing and Crackle Tassel: `id`, `width`, `height`, `pieces` (`name`, `rect`, `pivot`); the bosses: `id`, `style`, `forms` (`slot`, `width`, `height`, `pieces`), `facing` (two of them) | `rigActor`, `makePuppet`, `dyePuppet`, `drumScene` |
| `shadowParts` | 27 | a silhouette on `shadow-atlas` | `id` (the slot it projects), `x`, `y`, `width`, `height` | `cast` in `hangLamp` |
| `strings` | 85 | an interface word or line | `id`, `zh`, `en` | `wing.text` |
| `credits` | 4 | a credits line | `id`, `role`, `roleEn`, `name`, `nameEn` | Wing's credits panel; `bindCredits` |
| `music` | 7 | a score | `id`, `play` (`mood`, `seed`, `tempo`, `bars`), `intensity`, `slot`, `parts` (`instrument`, `gain`, and `notes`, or `pattern` with `hz`, `decay`, `restBeats`) | `music` in `audio.ts`; `tools/render-score.mjs` |
| `sounds` | 24 | a synthesized sound | `id`, `recipe` (`wave`, `from`, `to`, `seconds`, `volume`, `decay`; a list for layered sounds) | `setupAudio` |
| `voices` | 6 | a hero's line | `id`, `zh`, `en`, `phrasing` (`zh`, `en`), `delivery` (`hz`, `tract`, `speed`) | `callLine` in `voice.ts`, the title's quote, the trio plaque; `tools/render-calls.mjs` |

**A scene row.** A point is in world pixels, with `y` at the foot; tile column c covers x from 32c to 32c + 32, and the shipped floors stand at y 448 (row 14).

| Column | Holds |
| --- | --- |
| `id`, `nameZh`, `nameEn`, `act`, `place` | the scene, its act (an `acts` id) and its picture `place-<name>`, the backdrop and the playbill print (Drying Alley's backdrop is `stage-back`) |
| `revision` | the layout's version; a save from another revision restarts the scene |
| `tileSize`, `map` | 32; 18 strings of equal length: `#` solid, `=` one-way plank, `.` empty |
| `start`, `goal`, `anchor` | the lead's foot at the start, the tassel, and the lamp tag (crossing its x saves) |
| `wicks` | three `{id, x, y}`; the one named by `secret.wickId` is hidden |
| `foes` | `{id, kind, x, y, facing}`, `kind` an `enemies` id |
| `shuttles`, `presses`, `vents` | mechanisms `{id, kind, x, y}`, with `direction` (shuttle), `offset` in seconds (press plate, wind gate) and `dir` (wind gate) |
| `arena` | a boss scene: `bossId`, `entryX`, `spawn`, `firstPeg`, `secondPegOffset` |
| `rating` | `seconds`, `damage`, `twoGoals`, `threeGoals` |
| `secret` | `id`, `wickId`, `entry` (`x`, `y`, `width`, `height`), `exit`; optional `slot` (`seam-<name>`), `hintZh`, `hintEn` |
| `clearZh`, `clearEn`, `lossZh`, `lossEn` | the line on the results after a clear or a loss |
| `showOpening`, `showDodge` | the demo's slow showing of the first air jump (Drying Alley) and the first slip (Flower Bridge) |

`loadTables` stops with an error on a map with other characters or rows of unequal length, a foe of an unknown kind, duplicated wick IDs, a secret whose wick is not in the scene, a mechanism of an unknown `kind`, a wind gate with a bad `dir` or `offset`, an unknown boss, a missing act atlas or score, and out-of-range rating targets.

**The rule rows.** `ruleSets` has four rows, read as `content.rules.<id>`.

| Row | Columns (value) |
| --- | --- |
| `motion` | `width` 24, `height` 48, `gravity` 1560, `maxFall` 820, `accel` 1850, `brake` 2300, `airControl` 0.65, `dropTime` 0.18, `coyote` 0.1, `jumpBuffer` 0.12, `stageInset` 55 |
| `combat` | `openingEnergy` 36, `maxEnergy` 100, `comboWindow` 0.58, `finisherScale` 1.5, `finisherPush` 66, `invulnerable` 0.7, `fallDamage` 18, `enemyActive` 0.12, `knockTime` 0.12, `contactHeight` 46, `comboLimit` 3, `hurtPush` 22 |
| `stage` | `goalRadius` 28, `safeInset` 12 |
| `dodge` | `dodgeSpeed` 510, `dodgeTime` 0.22, `dodgeGuard` 0.16, `dodgeCooldown` 0.84 |

How the rows connect: a hero's `ultimateId` names an `ultimates` row, whose `trail` names a picture slot and `confetti` the chips' texture; a `talents` row's `heroId` names a hero and its `slot` a `thread-` emblem. A scene's `act` names an `acts` row, whose `tiles` names the atlas `tiles-<tiles>` and `music` a `music` row; a scene's `foes[].kind` and a boss's `minionKind` name `enemies` rows; `arena.bossId` names a `bosses` row, whose `phases[].moves` name `bossMoves` rows. `rigs` and `shadowParts` rows are keyed by the slot they cut (`hero-needle`, `foe-moth`, `boss-drum-open`, `wick` and so on). A `music` row's `slot` is its `audio_bgm` slot; each `sounds` id is listed by an `audio_sfx` slot `sfx-<id>`; each `voices` id, `voice-<hero>-enter` or `voice-<hero>-trio`, has the slots `voice-…`, `voice-…-en`, `call-…-zh` and `call-…-en`. Wing reads `strings` for `wing.text` and `credits` for its credits panel. The four credits lines (game design, programming, puppet and stage artwork, music composition and sound) name the AI in both languages; a creator replaces `name` and `nameEn` with their own.

**The sliders.** `tuning.json` holds 18 values; `tune` in `content.ts` reads them through `wing.tune` when a scene opens or a hit lands.

| Group | Keys (default) |
| --- | --- |
| Hit feedback (打击反馈) | `hitPause` (0.035), `hitShake` (2), `heavyPauseRatio` (1.857, so a heavy hit pauses 0.065 s), `heavyShakeRatio` (2), `hurtPauseRatio` (0.8), `hitShakeSeconds` (0.13), `hurtShakeSeconds` (0.15), `hitFlashSeconds` (0.09) |
| Stage camera (舞台镜头) | `cameraLead` (108), `cameraTurn` (0.22), `cameraSmoothing` (0.18), `cameraDeadWidth` (96), `cameraDeadHeight` (54), `cameraHeavyZoom` (1.045), `cameraLightZoom` (1.019), `cameraZoomIn` (0.07), `cameraZoomHold` (0.11), `cameraZoomOut` (0.16) |

**Where the data comes from.** `prepareContent` takes the tables and sliders from the export's inline boot payload, from Wing's `boot.json` when the game runs in Wing's live preview, or from the packaged `tables.json` and `tuning.json`, and registers every table with `wing.table` so that Wing's own string and credits panels have its rows. `rows(wing, name)` then asks `wing.table` with those rows as the fallback, and `tune` asks `wing.tune` likewise, so values the editor provides win; a slider without a default stops with an error. `loadTables` indexes the rows and checks them as described above. The tests install `tables.json` directly through `tests/fixture.ts`, and `tests/table-content.test.ts` checks that edited rows win, that a zero value or an empty table is kept, and that missing ones fall back.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`, `{m}`, `{name}`, `{best}` and `{gain}`; `tests/production.test.ts` checks that every row has both languages with the same placeholders. Names and lines sit on their content rows as `…Zh` and `…En` pairs (`nameZh`/`nameEn`, `statZh`/`statEn`, `tagZh`/`tagEn`, `hintZh`/`hintEn`, `clearZh`/`clearEn`, `lossZh`/`lossEn`, `turnZh`/`turnEn`, `fallenZh`/`fallenEn`), chosen by `wing.language`; the voice lines carry `zh` and `en` and are captioned in the current language. `bindCredits` swaps each credits line's `role` and `name` for `roleEn` and `nameEn` in English and back again, and `release.json` carries the store text in both languages.

## How to

**Change just the first act.** Leave `theme-bgm` empty and replace `score-alley`. Switch leads on the title, then raise the curtain. The title should keep `score-overture`. Listen for the new cue as Drying Alley opens, with no overture underneath.

### Add a scene as tile-map rows

1. Copy a `levels` row of the act and give it a new `id`, `nameZh`, `nameEn`, `revision: 1` and a `place` picture (`place-<name>`, the scene's backdrop and its playbill print).
2. Draw `map` as 18 strings of equal length, one character per 32-unit tile: `#` is solid (drawn as the top edge where the cell above is open and as soil beneath it), `=` a one-way plank that can be jumped up through, stood on and dropped through with down and jump, and `.` empty. The shipped floors are row 14, so a foot on them stands at y 448. The design keeps the main path within a gap of 3 tiles and a rise of 2 tiles for the slowest hero, Ink Anvil, without talents.
3. Place, in world pixels: `start`, `goal` (the tassel, reached within `goalRadius` 28), `anchor` (the lamp tag; crossing its x saves), three `wicks` with stable IDs, the `foes` and any `shuttles`, `presses`, `vents` and `arena`.
4. Give it a `secret`: the `wickId` of the hidden wick, the `entry` rectangle that reveals it, the `exit` the lead comes back to, and optionally a `seam-<name>` flap picture and a hint line in both languages. Give it a `rating` (see *Change the star thresholds*) and the `clearZh`/`clearEn` and `lossZh`/`lossEn` lines for the results.
5. Scenes open in table order, each after the one before it is cleared. A new act is an `acts` row with `tagZh`, `tagEn`, a `tiles` atlas (a `tiles-<id>` picture of three 32×32 cells: top edge, soil, plank) and a `music` id; `tests/production.test.ts` expects three scenes in each act.
6. Raise `levels` in `plan.json`'s `scale.counts` (`tests/production.test.ts` compares every count with its table) and add the `place-` picture to the art list of the design (`tools/verify-release.mjs` checks it). `tests/table-content.test.ts` appends a copy of Drying Alley with a new enemy row and plays it to the tassel, the rating and the record.
7. Every scene must be passable: `tests/routes-campaign.test.ts` drives the three heroes, without talents, along both the main path and the hidden route of every scene with `steer`, the demo's policy, which reads the same tiles; it pins nine scenes, and the balance targets were set for nine, so update both with the table. Watch the new scene in Wing's demo too.
8. Changing a shipped scene: raise its `revision`. A save made inside the old layout then restarts at the scene's start and keeps the stars and the wick record (`restore` in `state.ts`, checked by `tests/checkpoint.test.ts`).

### Add an enemy kind

1. Copy an `enemies` row with the behaviour you want and give it a new `id`, names, `slot` (`foe-<name>`), numbers and `paperInk` (the colour of its paper scraps). `behavior` is one of `patrol` (walks `patrol` either side of its spawn), `chase` (follows within `alert`, returns beyond `leash`), `ranged` (keeps between `retreatRange` and `range`, fires `shotSlot` at `shotSpeed`), `shield` (blocks light strikes from the front until a heavy strike breaks it for `guardBreak` seconds), `fly` (perches, sights for `windup`, dives `reach` in `diveTime`) and `burst` (rolls in, lights a `windup` fuse, bursts within `reach`). `hintZh` and `hintEn` give it its own teaching line.
2. Place it in a scene's `foes` with that `kind`. `tests/table-content.test.ts` adds an enemy row this way and plays the scene.
3. Picture: declare the `sprite2d` slot `foe-<name>` with its PNG in `assets/`. A `fly` or `burst` enemy needs a `rigs` row with `pieces` cut from its own picture by fractions, among them the `left` and `right` pieces that flap (the shipped ones add a `core`); for the other behaviours a `rigs` row is optional: with `bones` cut from `rig-parts` the puppet is jointed (the row's `sourceSignature` must match the picture's bytes), and without one the whole picture acts. A `shadowParts` row for the slot gives it a lamp shadow in boss scenes.
4. A new behaviour is code: the union in `Enemy.behavior` (`data.ts`), its starting intent in `startRun` and new intents in `Intent` (`state.ts`), a tactics function in `opponents.ts` called from `advanceFoe` (`rules.ts`), its pose in `draw` (`scenes/level.ts`), how `steer` (`autoplay.ts`) answers it, its teaching line in `stageHud`, and tests like `tests/combat-flight-and-fuses.test.ts`.
5. Raise `enemies` (and `rigs`, `shadowParts`) in `plan.json` and add the picture to the design's art list.

### Add a boss move and its second form

1. A move is a `bossMoves` row of one of twelve `kind`s: `tap` (a strike within `reach` in front), `roll` (the boss travels `distance` at `speed`), `double` (two beats `gap` apart within `reach` on both sides), `wind` (a low shot of `speed`, `distance` and `height`), `drop` (a marked column 2 × `reach` wide falls from the top), `twist` (a forward sweep), `register` (two marks `distance` and `gap` apart), `ribbon` (a silk that flies out `distance` and back), `measure` (a charge of `distance` at `speed`), `pins` (three marks `distance` apart), `weft` (a low line, then a line `highLine` higher, swept over `distance`) and `close` (a safe hole 2 × `reach` wide, everything outside it hurts). `windup`, `active` and `damage` apply to all; `hintZh` and `hintEn` are the teaching line during its windup, and `slot` the picture of a ribbon.
2. Put its id in the boss's `phases[0].moves` (the first form) or `phases[1].moves` (the second form). Moves rotate in order, each followed by the phase's `recovery`; `loadTables` refuses a boss without exactly two phases or with an unknown move.
3. The second form is data on the boss row: `threshold` (0.5 of `hp`), `flipTime` (0.95 s), `lamp` (`peak`, `stretch`, `tilt`, `residual`) for the swing, and `turnZh`/`turnEn` and `fallenZh`/`fallenEn` for the bar. Its picture is the boss's `rigs` row: `forms`, two `{slot, width, height, pieces}`, the slots `boss-<id>` and `boss-<id>-open`, each cut by fractions into the six joints `drumScene` turns: `head`, `belly`, `left`, `right`, `nearLeg` and `farLeg`. `style` picks the marks: `stencil` draws the silk marks and sash of the Fold Dyer, `sky-wheel` the pins, threads and jaws of the Sky Seamer. Add `shadowParts` rows for both forms.
4. A new boss is a `bosses` row placed by a scene's `arena`: `bossId`, `entryX` (crossing it starts the fight), `spawn`, `firstPeg` and `secondPegOffset` for the two tethered `minionKind` puppets.
5. A new kind of move is code: the union in `BossMove.kind` (`data.ts`), its marks in `warn` and its hit test in `advanceBoss` (`boss.ts`), the mark count in `validBossSnapshot`, its drawing in `scenes/drum.ts`, its teaching key in `stageHud` (jump, move or slip), how `steer` and `campaignControls` in `tests/fixture.ts` avoid it, and a test like `tests/bosses-seamer.test.ts`.
6. `tests/bosses-*.test.ts` pin the shipped windups, distances and gaps and `tests/lamp-motion.test.ts` the Bellows Warden's swing; the route tests beat every boss with every hero. Raise `bossMoves` or `bosses` in `plan.json` and update the move table in the design's *Play*.

### Add a hero and their ultimate

1. A hero is a `heroes` row: `id`, names, `slot` (`hero-<id>`), `ultimateId`, `hp`, `speed`, `light`, `heavy`, and optionally `shadowWidth` for the lamp shadow.
2. Its art is an `ultimates` row. `cost` must equal `ruleSets.combat.maxEnergy` (100), and `loadTables` refuses an art whose three `pulses` are not in increasing order between `entryEnd` and `guardEnd`, or whose `guardEnd` is not before `duration`. `front`, `back` and `height` are the hit box from the planted foot; `entries` are the three silhouettes' sides (`left`, `right`, `top`) in cast order: the first two other heroes in table order, then the lead; `weave.passes` are their three paths of three points from the strike centre, `weave.size` and `tilt` the trail picture's size and slant, and `trail` its slot (`trail-<name>`).
3. Add the hero's two `talents` rows (see below) and two `voices` rows, `voice-<id>-enter` and `voice-<id>-trio`, with `zh`, `en`, `phrasing` and `delivery`. Declare their `audio_voice` slots in `wing.game.json` (`voice-<id>-<cue>`, `voice-<id>-<cue>-en`, `call-<id>-<cue>-zh` and `call-<id>-<cue>-en`) and run `node tools/render-calls.mjs` to write the offline takes; `tests/score.test.ts` requires both lines, their captions and their slots for every hero.
4. Pictures: `hero-<id>`, the trail, and the `thread-` emblems. For a jointed puppet add a `rigs` row with `bones` cut from `rig-parts`; without one the whole picture acts. Add a `shadowParts` row for the lamp.
5. The title shows three heroes at a time and turns with ← →; the talents page divides 579 units between the heroes' tabs; the trio always shows three silhouettes, so with a fourth hero the lead is joined by the first two others in table order. `tests/ultimate.test.ts` runs every hero's art and pins the pulses at frames 17, 30 and 42 of the shipped timing; `tests/casting.test.ts` starts every hero.
6. Raise `heroes`, `ultimates`, `talents` and `voices` in `plan.json`, and add the pictures and lines to the design's art and sound lists.

### Add a talent

1. A talent is a `talents` row: `id`, `heroId`, names, `statZh` and `statEn` (the label on the card), `stat`, `from` (shown), `to` (the value once unlocked), `stars` (the troupe's best total that unlocks it) and `slot` (a `thread-` emblem).
2. `stat` is one of `light`, `heavy`, `heavyEnergy`, `hp`, `speed` and `dodgeCooldown`. `talentStats` (`talents.ts`) starts from the hero's row, the heavy strike's `energy` and the slip's cooldown, and sets each unlocked row's `stat` to its `to`, so a later row for the same stat wins. The total is frozen in `runStars` when an attempt starts, so a talent unlocked by a clear takes effect from the next attempt.
3. The talents page lists two talents a sheet, with *Previous* and *Next* when a hero has more; the results name the newly threaded ones, and `talent_unlock` is tracked by itself. `unlockedTalentCount` counts the rows reached.
4. A new stat is code: the union `TalentStat` (`data.ts`), a base value in `talentStats`, and the rule that reads it.
5. `tests/talents.test.ts` pins every shipped talent, and `tests/trio-showcase.test.ts` expects the count to reach 6 in the whole play. Raise `talents` in `plan.json`.

### Change the star thresholds and check them with the balance tests

1. A scene's `rating` holds `seconds` (the time limit, in rule time: pauses, menus and results do not count), `damage` (the vitality actually lost) and the stars for goals met: reaching the tassel is one star, `twoGoals` goals give two and `threeGoals` give three. The wick goal is always all of the scene's wicks. `recordVictory` (`ratings.ts`) rates a clear, keeps the best per scene and adds only the difference to the total.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, `node --test tests/*.test.ts` in the template folder, on a Node that runs TypeScript directly (Node 26 here).
3. Read the two `balance` lines, one per policy: `winRate`, `completions`, `timeRate`, `medianMinutes`, `medianStars`, `medianWicks`, the counts by hero, and per scene the wins, losses, median seconds and damage and how often the time and damage goals were met. `tests/campaign-balance.test.ts` asserts the targets of the design's *Acceptance* (see *Quality it meets*); the skilled policy's time-star rate must stay within 40–90%, and every scene's damage goal must be met at least once.
4. The table in the design's *Content* lists each scene's three-star seconds and damage, and `tests/ratings.test.ts` pins the rule that two of three goals give two stars; a deliberate change updates them and the design with it.

### Add a mechanism or a hidden route

1. Another shuttle, press plate or wind gate is data: an entry in the scene's `shuttles` (`{id, kind: 'shuttle', x, y, direction}`, `y` the deck), `presses` (`{id, kind: 'press', x, y, offset}`) or `vents` (`{id, kind: 'vent', x, y, offset, dir}`). Its timing comes from the `hazards` row named by `kind`, and one clock function (`shuttleAt`, `pressAt`, `ventAt`) serves both collision and drawing, so a save resumes it from the scene clock alone. A second tuning of the same type is a new `hazards` row with the same columns, used as `kind`.
2. What each does is rule code: a shuttle carries the lead who lands on its deck and sets `ridingMechanismId` (`movePlayer`); a press plate hurts on overlap while it drops and holds (`advancePress`); a wind gate pushes along its corridor while it blows (`ventDrift`) and its teeth hurt once a gust (`advanceVentTeeth`).
3. A new type is code: a clock module like `press.ts`, a call in `step`, a column on `Level` with its check in `loadTables` (`data.ts`), the view in `scenes/stage-world.ts` or a module like `scenes/vent.ts` with its picture slot, a lamp `cast` with a `shadowParts` row, its warning sound and teaching line, how `steer` and the balance controls handle it, and a test like `tests/hazards-press.test.ts`.
4. A hidden route is shaped in `map` (a loft behind planks, a niche below the floor) and named by the scene's `secret`: entering the `entry` rectangle sets `secretRouteId`, records the route in `discoveredIds` (the playbill shows *Route found*) and makes the hidden wick visible and collectable; the flap (`seam` or `seam-<name>`) folds open. Near the entry the HUD teaches it with the secret's hint line. `steer` heads for the middle of the entry when the next wick is the hidden one.
5. `tests/routes-shuttle.test.ts` checks the shuttle's timing and that the hidden wick cannot be taken from behind, and the route tests play every scene's hidden route with every hero.

### Replace a picture or a sound

1. Pictures are the 73 `sprite2d` slots of `wing.game.json`, with their PNG or JPEG files in `assets/`; Wing writes `slots.json`, the list its asset panel and preview read, from them. Replace a file under the same name or through the asset panel. Each slot keeps the `prompt` it was drawn from.
2. `prepareCurtain` and `warmStage` decode the pictures before a scene shows, and `curtainPrint` draws a decoded print in place of a slot until it attaches.
3. The heroes and the four ground enemies are drawn as jointed plates from `rig-parts` only while their picture's bytes match the rig's `sourceSignature` (its size and FNV-1a hash, checked every 0.3 s); a replaced picture is shown whole and still acts through `wing.act`. The check is of bytes, not pixels: a picture stored again, even with the same pixels, needs its new signature, which `tests/rig-signatures.test.ts` computes. The pictures were made smaller on 2026-12-08 without their signatures, and the seven puppets lost their joints and hit flash until the signatures were refreshed. Notchwing, Crackle Tassel and both forms of each boss are cut from their own pictures by fractional rectangles, so a replacement with the same layout stays jointed.
4. Atlases keep their cells: `tiles-<act>` has three 32×32 cells (top edge, soil, plank), `ui-actions` and `ui-marks` are 3×3 grids, `missiles` a 2×2 grid, and `shadow-atlas` and `rig-parts` are cut by the rectangles in `shadowParts` and `rigs`.
5. Sounds are the 24 recipes of the `sounds` table (`game.sfx.define`). Each has an `audio_sfx` slot `sfx-<id>`, with no file shipped, whose `sounds` list names it; a file there replaces the synthesized sound.
6. Music: each of the seven `music` rows has an `audio_bgm` slot `score-<id>` with a WAV rendered from the row's `parts` by `tools/render-score.mjs`. `music` in `audio.ts` decodes it and plays it on the engine mixer's music bus with a 0.2 s crossfade (`boss-second` starts at once, on its silent first beat); without the mixer or the file, `game.music.play` generates a song from the row's `play`. The title, playbill, talents and a lost scene's results play `overture`, a scene its act's score, a boss `boss-first` and then `boss-second`, and a won scene's results and the curtain call `curtain`. With `theme-bgm` filled, the game stops its local recording and calls `game.music.play` so Wing can play the replacement across scenes. To change a score, edit `parts` and run `node tools/render-score.mjs`.
7. Voices: the six lines in two languages. The `voice-<id>` and `voice-<id>-en` slots hold no recording; a file there plays through `wing.say`. Otherwise a local voice of the device reads the line (never a remote service), and otherwise the bundled `call-<id>-<lang>` take plays on the voice bus. The caption shows in every case, also with the voice volume at zero. `node tools/render-calls.mjs` writes the twelve takes from `phrasing` and `delivery`.
8. `assets/style.jpg` is the style picture the art was drawn from; no slot uses it.

### Run `tools/verify-release.mjs`

1. From the template folder run `node --test tools/verify-release.mjs` on Node 26. It is a release check: Wing's test runner, which runs `tests/`, does not run it.
2. It runs four checks. The store pictures named by `release.json` are PNGs, the icon square and the banner and screenshots at least 960 wide at 16:9. Every PNG, JPEG and WAV in `assets/` is registered in both `wing.game.json` and `slots.json` and the style picture (`style.jpg`, or the `style.png` of a studio game) is not; every slot's file exists; every picture slot is named in the art list of the Chinese design (`design.zh-CN.md` in the template, `design.md` in a game cloned from it) and every score, sound and line in its sound list. The seven score WAVs re-render byte for byte from their `music` rows, with the first beat of `boss-second` silent. The twelve offline takes re-render byte for byte from their `voices` rows.
3. After changing a `music` or `voices` row, run the matching `tools/render-*.mjs` before the check; after adding a picture, declare its slot in both manifests and list it in the design. At this revision all four checks pass.

## Quality it meets

**Rule tests.** `tests/` holds 32 test files with 96 tests and the fixture `tests/fixture.ts`, which installs `tables.json` and holds the balance policies. The tests import the rule modules and the data files, and `voice.ts` and `content.ts`. At this revision `node --test` in the template folder passes all 96 under Node 26. Wing's runner works on a copy without `assets/`, so it passes 95 and skips `rig-signatures.test.ts`, which reads the pictures.

| File | Tests | Covers |
| --- | ---: | --- |
| `acrobatic-movement.test.ts` | 5 | coyote time for six steps after a ledge, then only the air jump; the two jumps at 575 and 470, no repeat while held, a third does nothing, both restored on landing; a jump buffered six steps before landing, expired at ten; the slip's 0.16 s guard, 0.22 s slide and 0.84 s cooldown; one air slip until landing, a wall stopping the slide |
| `balance.test.ts` | 1 | twelve seeds of Drying Alley with `steer`: every run reaches the tassel with three wicks and a three-hit combo, all three heroes survive; prints `slice` |
| `bosses-drum.test.ts` | 3 | Bellydrum Gate: the first sentry on entry, damage past half stopped at 100, tells and shots cancelled, the next move after 57 frames; Drum strike's 82, Rolling hoop's 178, Twin wingbeats 18 frames apart, the gust 265 long and 26 high; reloading mid-flip and mid-gust |
| `bosses-dyer.test.ts` | 3 | Silk drop's 64-wide spot for 39 frames and Cloth wring's 104 for 14; the Fold Dyer turning at 135 over 57 frames, Offset print's two 72-wide spots 0.34 s apart, the tassel freed only when she falls; Returning silk's two legs of 208 at 215, reloaded mid-return |
| `bosses-seamer.test.ts` | 5 | Measure the sky's 0.54 s stamp and 196 charge, 17 once; Pin the corners' three 42-wide marks; Draw the warp's low and 80-high lines over 240, 0.42 s apart; Close the cloth's 88-wide hole and 22 outside; the three heroes from the terrace entrance to the tassel |
| `campaign-balance.test.ts` | 1 | the whole play for both policies (below); prints two `balance` lines |
| `casting.test.ts` | 1 | each hero starts with full vitality and 36 lamp energy |
| `checkpoint.test.ts` | 2 | a save at the column-30 lamp tag resumes step for step (foes, pickups, swings, velocity, clock); a changed revision keeps the cleared scenes and restarts the scene |
| `combat-flight-and-fuses.test.ts` | 4 | Notchwing's perch, 0.48 s sighting, 118 dive and 0.80 s return; the dive hurts 8 once and a save mid-sighting replays the same; Crackle Tassel's 160 chase, 0.70 s fuse and 74 radius; a heavy strike in the fuse defuses it |
| `combat-projectiles-and-shields.test.ts` | 6 | Seed Bowler's distances, 0.55 s aim, shots of 205 for 10, 1.35 s apart; seeds break on walls, pass planks, can be jumped, fly 320; Foldgate Guard's advance and slam; light blocked once a swing, heavy deals 22 and breaks the guard for 1 s, the back open; a checkpoint keeps shots and a broken guard; one swing over a shield and an open foe gains energy once |
| `combat.test.ts` | 2 | light-heavy-light from 1 to 3, one damage and one energy gain per swing, the third ×1.5; a miss sends `miss` and changes nothing |
| `curtain.test.ts` | 1 | an ordinary scene's tassel at column 59, reachable with foes alive, recorded once on replays |
| `hazards-press.test.ts` | 2 | the press plate's 0.55/0.18/0.35/0.60/0.90 s cycle; 15 only on real overlap, once a cycle |
| `hazards-wind.test.ts` | 4 | the wind gate's 1.10/0.45/0.80 s cycle, staggered; the 160 push only in its corridor, not through walls; the teeth's 12 once a gust, kept through a checkpoint; a slip into the wind uses the existing guard |
| `input-edges.test.ts` | 2 | short presses across display frames, two jump keys making one jump; a touch tap between two rule steps, held strikes not repeating |
| `lamp-motion.test.ts` | 2 | the Bellows Warden's swing changes direction twice, with a 13° peak, shadows 1.65× long and 19° of tilt; reduced motion keeps a fixed long shadow |
| `movement.test.ts` | 2 | on Drying Alley's 62×18 map the hero stops at the low stack in column 7 and can jump onto it; drop-through, and a fall costs 18 and returns to safe footing |
| `opponents.test.ts` | 2 | Sheartail Hound's chase within 220, 0.35 s tell and 11 damage; Skewer Sentry's patrol, damage counted as actually removed, a fallen hero stopping the clock |
| `production.test.ts` | 6 | each act's three scenes and its tile atlas slot; every table's row count equals `plan.json` with unique IDs, every string in both languages with the same placeholders; the store page, its icon from the `icon` slot and its banner and screenshots in `store/`, outside every slot; every picture slot and every score slot naming a file that exists, every sound with an `audio_sfx` slot |
| `ratings.test.ts` | 5 | replaying Drying Alley through the hidden curtain adds one seal; the eight combinations of three goals; only differences are added; the hidden wick counts only after entering; a revision change keeps seals and wicks |
| `rig-signatures.test.ts` | 1 | each of the seven jointed puppets' pictures has the size and FNV-1a hash of its rig's `sourceSignature` (skipped without `assets/`) |
| `routes-arena.test.ts` | 2 | six routes through Bellydrum Gate (three heroes, both routes) past the flip, the trio on the second sentry and the Warden's fall; the first act with the heroes in turn |
| `routes-campaign.test.ts` | 3 | 54 routes: three heroes without talents on both routes of all nine scenes, all three bosses beaten; the whole play with 27 distinct wicks; three stars everywhere gives 27 stars and six talents |
| `routes-dye.test.ts` | 2 | the Dye Loft's routes for every hero, the hidden shuttle and the Fold Dyer; six scenes from an empty book open the second talent tier |
| `routes-shuttle.test.ts` | 3 | the first two scenes on both routes for every hero; the shuttle's 0.25 s rests and 1.20 s travel of 96 over a 2.90 s period; the hidden wick not collectable from behind |
| `score.test.ts` | 2 | every score has its WAV slot and its parts fill its bars; every line has captions, a recording slot and an offline take, and the caption shows with the voice muted |
| `table-content.test.ts` | 2 | editor rows win, zero values and empty tables are kept, missing ones fall back; a new enemy row and a new scene row play to the tassel, the rating and the record |
| `talents.test.ts` | 4 | one thread per hero at 2 and at 12 stars, in effect from the next entry; Tight Stitch and Splice; Deep Pleat's 136 not refilled on continuing, Emboss 28 → 34; Tailwind Hem, and Folded Sleeve's 0.66 s with the 0.16 s guard kept |
| `trio-showcase.test.ts` | 5 | the whole play with the heroes in turn: all fifteen check keys change, three flips, a shuttle ride within 30 s for at least 2 s; Drying Alley's second jump at normal speed; the first minute's trio entrance (at least 2/3 s) and shreds and the drum lamp beyond +12° and −9°; every hero fills the lamp and shreds a foe in the first scene; Flower Bridge's ride, slip and trio on a broken guard |
| `ultimate.test.ts` | 7 | nothing below 100, a held key not spending a just-filled lamp, one payment; each art's three pulses at frames 17, 30 and 42 inside its own box, through shields; the 0.72 s guard and the return at 1.10 s; continuing between pulses repeats nothing; reduced motion |
| `wicks.test.ts` | 1 | a wick of radius 22 taken once, 14 energy capped at 100, reset on a replay |

**Balance test.** `tests/campaign-balance.test.ts` plays the whole play twelve times for each policy (`playCampaign` in `tests/fixture.ts`): seeds 1–12 from an empty save, the heroes in turn (four productions each), every scene in order with at most three attempts, each attempt through the real `step` with the actions of `steer` delayed by the policy's reactions. The skilled policy reacts in 0.10–0.26 s, misses 8–16% of its slips and takes the hidden routes of each act's first and third scenes; the casual policy reacts in 0.20–0.40 s, misses 25–40%, waits twice as long on one strike in five and keeps to the open path. Both walk open ground at a seeded pace. Every lamp tag reached and every finished attempt is saved and loaded back, so the balance runs through the save format too.

| Target (`design.md`, *Acceptance*) | Asserted | Printed at this revision |
| --- | --- | --- |
| Attempt win rate | skilled 0.70–0.95, casual 0.45–0.80, at least 0.15 apart | skilled 0.877 (100 clears, 14 losses), casual 0.714 (70, 28) |
| Reaching the curtain call | skilled in at least 9 of 12 | skilled 10, casual 4 |
| Length | a skilled median of 3–8 minutes per completed play | skilled 4.40, casual 4.21 |
| Stars | a skilled median of 16–24, each completed play 9–27 | skilled 18.5, casual 10.5 |
| Wicks | a skilled median of 2–3 per clear | skilled 3, casual 2 |
| Time stars | 40–90% of skilled clears | skilled 82%, casual 74% |
| Damage stars | every scene's damage goal met by the skilled policy at least once | from 2 (Bellydrum Gate) to 12 of a scene's skilled clears |
| Ordinary scenes | a skilled loss in at least one scene without a boss | Windwalk, 4 |

By hero, the skilled policy cleared 36 attempts and lost 4 with Tassel Needle, 36 and 0 with Ink Anvil and 28 and 10 with String Reed (4, 4 and 2 completed plays); the casual policy 23 and 15, 36 and 0, and 11 and 13 (0, 4 and 0). The skilled policy's scenes, against their targets:

| Scene | Target seconds / damage | Median seconds / damage | Time / damage goals met | Losses |
| --- | --- | --- | --- | ---: |
| Drying Alley | 21 / 20 | 17.5 / 24.5 | 11, 6 of 12 | 0 |
| Flower Bridge | 26 / 24 | 19.4 / 23 | 9, 12 of 12 | 0 |
| Bellydrum Gate | 37 / 64 | 30.4 / 74.5 | 11, 2 of 12 | 1 |
| Clamp-Dye Gallery | 24 / 22 | 19.7 / 21 | 9, 8 of 12 | 0 |
| Threadwell | 28 / 28 | 21.2 / 28 | 11, 12 of 12 | 0 |
| Register Hall | 54 / 60 | 39.0 / 61.5 | 10, 5 of 10 | 7 |
| Star Eaves | 21 / 38 | 19.9 / 44 | 5, 4 of 10 | 0 |
| Windwalk | 32 / 38 | 27.5 / 60 | 9, 4 of 10 | 4 |
| Sky Terrace | 48 / 62 | 43.7 / 63 | 7, 5 of 10 | 2 |

`tests/balance.test.ts` prints the `slice` line: twelve seeds of Drying Alley with `steer`, all won, a mean of 11.73 s, three wicks each, six runs with damage taken and a three-hit combo.

**Release check.** `node --test tools/verify-release.mjs` (see *How to*) checks the store pictures, the manifests against `assets/` and the design's lists, and that the seven scores and the twelve offline takes re-render byte for byte. At this revision all four checks pass. Wing's test runner does not run it.

**Wing's check.** Measured by Wing on 2026-12-08 on this build:

| Check | Result |
| --- | --- |
| Rule tests | 90 passed in 31 files (`rig-signatures.test.ts` skipped: Wing's copy holds no `assets/`) |
| Commercial readiness | 17 of 17 |
| Systems at work | 15 of 15 seen in autoplay: casting the lead, walking the cloth, the double jump, light and heavy combos, enemy puppets, lifting the tassel, checkpoints, the slip, riding the mechanisms, hidden routes, gathering wicks, the trio cut, the half-health turn, stars at the curtain, threading talents |
| Autoplay | 28 seconds reaching the ending with no errors; 1,641 feedback effects and 677 sounds per minute |
| Art | the 29 picture slots that appeared in the playtest all showed their pictures |
| Screens | 6 walked, with a clear hierarchy; Esc pauses; no Chinese left after switching to English; a save makes the title offer *Continue*; 49 controls reachable by a screen reader |
| Phone | 60 fps on a 390×844 phone held in landscape (844×390) with the CPU slowed 4× |
| Balance simulation | skilled policy: 12 productions, 10 completed, attempt win rate 0.88, time stars 82%; casual policy: 12 productions, 4 completed, attempt win rate 0.71, time stars 74% |
| Types | the engine type check passed |

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (85 rows), `…Zh`/`…En` on content rows, captions for every line, credits in both languages, `release.json`; the language in Wing's settings |
| Title | the casting stage with the three puppets, the selected hero's numbers, trio and line, and the first scene and goal; *Raise the curtain*, or *Continue* with a save; *Playbill*, *Settings*, *Credits* |
| Pause | `pauseButton` in `wingPlay`, relabelled *Pause* and scaled to 76 units (`setupPause`), Esc and Start; *Save and exit* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 1; the whole state saved when a scene starts, at the lamp tag, on a win or a loss and on *Save and exit*; every field checked on loading; a message when a save fails; the demo saves to `preview` |
| Interface | `theme` through `wing.ui.theme`, Wing's sheets fitted to it, one primary per screen, disabled buttons that say why |
| Phone | 960×540 landscape; a touch stick and five touch keys that can be held together; caption type at least 21 units, buttons 76 and 96 tall |
| Screen readers | every tap target named through `game.onTap`: puppets, scenes with their state and record, buttons, the touch keys, the stick's halves as *Run left* and *Run right* toggles and its foot as *Drop through platform*; tagged actors and wicks (`wing.tag`) |
| New player | one teaching line at a time in the HUD (`stageHud`), chosen by the situation: a low step, a gap, a wick, a fight, a seed, a shield, the hidden curtain, a vent, a shuttle, the air jump, the full lamp, a boss move's hint and the tassel; printed with the current device's control |
| Music and sounds | seven recorded scores (re-renderable from the tables), 24 synthesized sounds with a slot each, six lines in two languages with captions, a local voice or twelve offline takes |
| Calm | `game.reducedMotion`: a fixed long shadow at half health, still trio prints, six chips, no sparks, shake, hit-stop, flash, camera push or hit flash |
| Credits | the `credits` table names the AI for each of four roles in both languages; a creator replaces `name` and `nameEn` |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language, the icon (`assets/icon.png`), and the banner and three screenshots in `store/` |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start` | a scene is entered from the title or the playbill, or replayed | `openRun` in `scenes/screens.ts` |
| `level_win`, `level_lose` | the tassel is lifted, or the lead's vitality runs out | `feedback` in `scenes/level.ts` |
| `talent_unlock` | a clear whose new best total crosses a talent's threshold | `feedback` in `scenes/level.ts` |
| `tutorial_complete` | the first clear of Drying Alley | `feedback` in `scenes/level.ts` |

Every moment carries `level` (the scene's number), `levelId`, `hero`, `seconds` and `score` (the stars, 0 for a loss); a win or a loss adds `wicks`, and `talent_unlock` adds `talentHero`, `talent` and `stars`. `wing.emitEvent` sends `hit`, `miss` (a swing into the air or an injury), `milestone` (a boss's entry, flip and fall, the trio, a ride, a hidden route, a wick, the lamp tag), `win` and `fail`.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `importTiledMap` (`@egret/2d`) | a scene's rows turned into one orthogonal tile layer, `stage`, over a three-tile `paper` tileset whose tiles carry a `material` property (`#` as top edge or soil, `=` as plank) | `src/scenes/stage-world.ts:3`, `:24–33` |
| `createTileMap`, `tileAt`, `cull` | the act's `tiles-<id>` atlas as the tileset's texture in 16-tile chunks, culled to the camera's view every frame; the materials read once through `tileAt` into the `query` the rules sweep | `src/scenes/stage-world.ts:117–121`, `:127`, `:223–226`, `:243` |
| Tile collision | `moveBody` sweeps a foot-anchored box column by column and row by row against `#`, and against `=` when falling; `step` gets the engine's `query` in play and `gridQuery` over the same rows in the tests | `src/movement.ts:104–141`; `src/scenes/level.ts:264`; `src/data.ts:228–230` |
| `createCamera2D` | follows a point 108 ahead of the lead (`cameraLead`), shifted over 0.22 s on a turn (`cameraTurn`), with smoothing 0.18 and a 96×54 dead zone, bounded by the map | `src/scenes/stage-world.ts:97–115`, `:239–241` |
| `camera.zoomTo`, `camera.worldToScreen` | the hit push (1.045 heavy, 1.019 light, in 0.07 s, held 0.11 s, back in 0.16 s); damage numbers and the trio's screen-space entrances placed from world points | `src/scenes/stage-world.ts:105–107`; `src/scenes/level.ts:58`, `:194`, `:276`; `src/scenes/trio.ts:51–52` |
| Puppet rig built in code | `rigActor` builds a joint tree from a `rigs` row (the hip, then every bone under its parent at its pivot) and mounts each plate as a `Bitmap` with a `sourceRect` of `rig-parts`; a hit switches every plate to the ivory bank (`flashOffset`) | `src/scenes/puppet-rig.ts:74–103`, `:130–148`, `:175–179` |
| Puppet poses | `pose` turns the hip, torso, head, arm, forearm, hand and each leg's thigh, calf and foot from breath, gait, jump tuck, landing, attack draw and release, recoil, guard and slip; the hound walks on four legs | `src/scenes/puppets.ts:74–143` |
| Hinged and two-form puppets | Notchwing and Crackle Tassel cut into `left`, `right` and `core` from their own pictures; each boss's two forms cut into six joints and posed per move | `src/scenes/dye-puppets.ts:37–57`, `:85–88`; `src/scenes/drum.ts:21–41`, `:202–234` |
| `wing.act` | attack, jump, hit, die, cheer and dodge dispatched to the slot actors | `src/scenes/puppets.ts:83`; `src/scenes/dye-puppets.ts:62`; `src/scenes/drum.ts:201`, `:293` |
| `createParticleEmitter` (`@egret/2d`) | paper bits under gravity (120), additive sparks on the `spark` texture (120), the trio's shreds (one emitter per enemy kind on `confetti`, tinted by `paperInk`, 18 or 6 chips) and the wind gates' scraps (20); bursts at the events, updated with the scene, released with its scope | `src/scenes/stage-world.ts:191–199`, `:202–220`, `:290`; `src/scenes/vent.ts:28` |
| `renderEffect` with `outline` and `glow` | the trio's papercut trail (outline) and its ribbon (glow); the boss's second form (outline) and its turning layer (glow); a lit Crackle Tassel (glow); the light at the edges of all puppets (`rim`) | `src/scenes/trio.ts:31–32`; `src/scenes/drum.ts:165`, `:167`, `:213`; `src/scenes/dye-puppets.ts:60`, `:89–91`; `src/scenes/chrome.ts:140`; `src/scenes/stage-world.ts:173` |
| `renderEffect` with `colorMatrix` | the ivory hit flash of the bosses and the hinged puppets | `src/scenes/drum.ts:164`, `:166`, `:258–259`; `src/scenes/dye-puppets.ts:59`, `:89–91` |
| `beginRadialGradientFill`, `beginLinearGradientFill`, `blendMode` | the lamplight added to the cloth, the light of the wicks, the shading of boards and keys | `lampLight`, `board` and `gauge` in `scenes/chrome.ts`, `scenes/stage-interface.ts`, `scenes/stage-world.ts` |
| `game.touchStick`, `game.touchButton` | the stick (radius 42) and the five keys bound to `space`, `j`, `k`, `l` and `i`, dressed with `ui-actions` cells; their axis and presses arrive in `game.keys` with the keyboard and pad | `src/scenes/stage-interface.ts:25–62`, `:90`, `:101–112` |
| `createBrowserAudio` (`@egret/engine/web/audio`) | the engine mixer with `music` and `voice` buses and a limiter: decoded score WAVs with crossfades, the bundled voice takes, volumes from Wing's settings, suspended while paused | `src/audio.ts:2`, `:31–53`, `:91–111`, `:124–150` |
| `game.sfx`, `game.music` | the 24 recipes defined and played (footsteps alternating in pitch, the star seals rising); the engine's generated song when a score cannot play | `src/audio.ts:78`, `:83`, `:136–141`; `src/scenes/seals.ts:38` |
| `game.hitStop`, `game.shake`, `game.flash`, `game.burst`, `game.tween` | the hit feel: 0.035 or 0.065 s pauses, 2 or 4 px shakes, the end-of-scene flash, sparks, damage numbers | `src/scenes/level.ts:59–73`, `:192–194`, `:230`; `src/scenes/stage-interface.ts:154` |
| `wingPlay` (`@egret/wing/runtime`) | a stage that fills the screen (`fit`, `orientation`, `wholeWindow`, `arrange`), background, pause button, WebGL2 sampling and batching, `setup`, `update` | `src/main.ts:17–25`, `:45` |
| `wing.scenes` | six scenes, `front` with `resume` on the title | `scenes/screens.ts`, `scenes/level.ts`, `main.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `content.ts` |
| `wing.text`, `wing.language` | two languages | scenes, `credits.ts`, `voice.ts` |
| `wing.progress` | versioned saves | `main.ts`, `scenes/screens.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast`, `game.show` | tokens, buttons by role, the notice of a failed save, Wing's sheets fitted | `main.ts`, `scenes/chrome.ts`, `scenes/shell-layout.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | the pause item, settings and credits from the title, volumes and language changes | `scenes/screens.ts`, `audio.ts`, `credits.ts` |
| `wing.slot2d`, `wing.asset`, `wing.say`, `wing.tag` | replaceable pictures and lines, named actors and pickups | scenes, `audio.ts`, `voice.ts` |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | analytics, events, per-frame values, the demo | `scenes/level.ts`, `scenes/screens.ts`, `main.ts`, `menu-autoplay.ts` |
| `game.keys`, `game.onTap`, `game.hints` | keys and pad, named tap targets, the key hints | `scenes/stage-interface.ts`, `scenes/screens.ts`, `scenes/chrome.ts` |
| `game.tween`, `game.after` | motion and timing | scenes |
| `game.browser.loadTexture`, `Bitmap`, `beginBitmapFill`, `game.scope.use` | pictures decoded before a scene shows and shared as leases, atlas cells, printed fallbacks, cleanup | `scenes/curtain-art.ts`, `scenes/paper-glyph.ts`, `scenes/puppet-rig.ts`, `scenes/stage-world.ts`, `scenes/lamp.ts`, `scenes/city.ts` |
| `game.reducedMotion` | calm play | scenes |
| `game.sprite`, `text`, Graphics | drawing | scenes |
| `createSkinUi`, `textRuns` | the scrolling list of the playbill, passages that break into lines, figures of another colour in a sentence, plates as wide as their words | `scenes/paper-ui.ts`, `scenes/scene-cards.ts`, `scenes/chrome.ts` |
| `copyImageData2DPixels`, `game.browser.textureFromPixels` | small copies of the scenery for the cards of the playbill | `scenes/curtain-art.ts` |
| `game.safe`, `game.screen` | readouts and keys at the edges clear of a notch and the bar at the foot, backgrounds that fill the screen | `scenes/screen-fit.ts`, `house` and `band` in `scenes/chrome.ts` |

## How it was made

A Stitch of Light was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), with the model gpt-6.2-astra. It worked from a first-party brief, kept in `wing.project.json` as `brief`, on Egret Engine 7.0.6. The agent wrote the design document in Chinese (`design.zh-CN.md`, with `design.md` its English edition) and a plan of eight milestones (`plan.json`), and built all eight (all marked done in `wing.project.json`). The build then hung after its last milestone: at the end of that turn Wing read the agent's 604 MB session log in one go and never settled, which Wing has since fixed. Claude Code (Anthropic) mounted the finished studio folder as a project, and the game was polished in Wing's studio by the same agent in passes whose requests Claude Code wrote: curation to the template standard; interface hierarchy, which a broken Codex sandbox interrupted and which also left the act tile atlases unreachable; a repair of the atlases (Wing has since kept the picture slots that a table names); a final consistency pass from an independent review, which removed the save-version ladder, balanced the whole game for a skilled and a casual policy with tightened time stars, corrected the documentation and moved constants into `tuning.json`; and a last pass that restored the mechanism ride in the demo. Wing's playtest pictures are in `.wing/shots/`. The code, design, tests, store page and pictures were made by the agent, which drew the pictures and synthesized the music and sounds. Claude Code shrank the style picture to a JPEG (`assets/style.jpg`), made `tools/verify-release.mjs` accept the template's file names (`style.jpg`, `design.zh-CN.md`), corrected three statements of the design to match the code (what the HUD shows, that the boss forms are cut in `rigs`, and which rigs carry poses), and wrote this guide and the English edition of the design. On 2026-12-08 Claude Code made the pictures smaller without changing a pixel, which cost the seven jointed puppets their joints until their rig signatures were refreshed (see *Replace a picture or a sound*). A release review the same day led to a further pass by Claude Code: the four backdrops whose only transparency was a ring of edge pixels became JPEGs, and `ui-marks` was drawn at half size; the store banner, a picture that showed String Reed with a bow and shipped in `assets/` to every player, was replaced by `store/banner.png`, composed from the game's own pictures, and the three store screenshots were taken in Edge from the game and its demo; Wing's pause and settings sheets no longer have the touch keys over them; the English title, playbill, talents and curtain call fit their boxes; and the slip, the trio and the wick have one name in each language. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
