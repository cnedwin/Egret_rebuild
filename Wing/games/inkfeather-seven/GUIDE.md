# Inkfeather Seven · Egret Wing template

**Feather Riposte.** Watch the charge lane. When it turns jade, dash sideways out of the lane as the attacker lunges. Use Shift or the dash button. A clean dodge turns one attacker's base damage back on it. If you spent your last dash, the current recharge also shortens by up to one second. Dashing along the lane or into a wall does not count.

On a touch device, select Full screen in the standalone title screen. Rotate the phone if the browser cannot lock orientation. Steer with your left thumb, tap Dash or hold Glide with the right, then release to land. Exit from the title screen or use the system back gesture.

Welcome to Egret Wing. Wing is a game studio that runs on your own machine: you describe a game in words, an AI agent designs and builds it on Egret Engine 7, and Wing plays it, tests it and helps you shape it until it is ready to publish. The official templates are whole games made this way and then polished to Wing's template standard, so that you can play them, read how they are made and start your own game from one. This guide is the map of one of them. You do not need to read it from top to bottom: play the game first, then read *The wow moment* and *Play and clone*, and come back to the tables when you want to change something.

Inkfeather Seven (墨羽七斩) is a landscape 3D action roguelite in the "survivors" style, painted in ink wash with one colour of light. An egret swordsman crosses an island for seven minutes while a tide of ink foes grows around it: its arts strike by themselves, and the player chooses where to stand, when to dash through a gap with invulnerability, when to glide over the ground, and which of three cards to learn at each level. Five weapons fit into five rings on its wing; mastered weapons and passives fuse into evolved arts; bosses arrive at minutes three, five and seven, the last of them the Ink Abyss. Every kill leaves ink on the ground, every step leaves a line, and when the Ink Abyss falls the ink rises and becomes the Egret Engine 7 mark in the sky before the run is laid out as a painting. Counted from the files: 2 swordsmen, 2 islands with 10 landmarks, 3 difficulties, 6 weapons in 4 ranks, 8 passives, 4 evolutions, 5 wing nodes, 9 kinds of foe (5 ordinary, 1 elite, 3 bosses) with 7 boss moves, 7 waves, 800 formation seats, 4 unlocks bought with ink crystals, 3 quality tiers, 3 impact bands, 50 synthesized sounds, 4 generated scores, 89 interface strings in two languages, 24 content tables, 8 sliders, 21 model slots built in code with Wing's modelling kit (11 of them rigged), 48 picture slots (8 of them the official Egret Engine 7 logos), 46 sound slots and one music slot, 7 screens with overlays for the pick of three, the recipe book, pause, settings and credits, and the 16 systems of `plan.json`. The stage is 960×540 landscape and plays with keyboard and mouse, gamepad and touch.

## The wow moment

The game's brief asks for one moment above all, and for it to show while the game plays itself: after the final boss falls, the ink the player left on the ground rises and gathers into the official Egret Engine 7 mark in the sky, first as ink, then with its teal neural links and nodes, and last with its teal 7, glowing; then the run is shown from above as an ink painting.

- **The ink of the run.** Every kill prints a blot of ink where the foe fell, and every 0.75 m of the swordsman's path, every dash and every fallen boss is recorded. The blots stay on the ground for the whole run: a player who comes back to an old shore finds the ink still there.
- **The rise.** The moment the Ink Abyss dies, the result is saved, the battle disappears and the camera lifts 4.1 m and pulls back 8.4 m. From 0.7 s every blot of ink peels off the ground where it fell and flies up in one of four streams; from 2.4 s each one lands on its own pixel of the egret and the words EGRET ENGINE; from 3.08 s the printed ink fades in and the teal links and nodes light from left to right; at 3.5 s the teal 7 starts to glow, and at 4.03 s it is fully lit over the complete original mark, crossing the bloom threshold. At 5.8 s a sheet of paper closes over the sky, and at 6.5 s the report opens.
- **The painting.** The report paints the island from above: the map of the island, every blot of ink with its own brush and splashes, every dash as a dry-brush stroke, the route as one continuous line, the bosses' falls as diamonds and the last step as a teal ring. Time, kills, path, best chain and crystals count up beside it. *Clean view* takes the toolbar away so the player can take a screenshot.

| Piece | Where and when |
| --- | --- |
| A blot for every kill | `hit` (`src/arts.ts:62–98`): on a kill it counts the chain (`:76–79`), takes the mark's radius from `rulesets` (`ordinaryInkRadius` 0.36, `eliteInkRadius` 0.85, `bossInkRadius` 1.8 m, `:80`), picks a brush 0–7 from the foe's id and the seed so that it never draws from the director's random numbers (`:82`), and pushes an `InkMark` to `run.marks` (`:83`); a boss kill also adds a `bossFalls` point (`:92–95`). `inkMark` stores millimetres and milliradians (`src/inkRecord.ts:8–10`), and a save packs each mark into four integers (`packMark`, `:11–14`) |
| The route and the dashes | `moveHero` (`src/movement.ts:124–133`) adds a route point at every 0.75 m (`routeSpacing`) of the actual, wall-constrained step; each dash pushes a `from`/`to` pair whose tip follows the swordsman until the dash ends (`:78`, `:134–138`) |
| The ink on the ground | `groundInk` (`src/groundInk.ts:54–99`) gives the eight brushes pages of `InstancedMesh3D` (256 instances; on phones 1024, with each pair of neighbouring brushes drawn in one shape, `:57–65`) sharing one unlit material textured with the `ink-marks` atlas (`:70–77`); `draw` (`:79–95`) writes each new mark once, at its world position just above the ground, and keeps its instance row `{mesh, at}` for the finale (`:93`). `combatView` calls it every frame (`src/combatView.ts:29–32`) |
| The flower at the kill | `inkFlowers.bloom` (`src/inkFlowers.ts:32–62`) restarts a pooled `createGpuParticles3D` burst whose petal texture opens with the chain tier (`petal`, `:9–22`), turned along the cut, 1.6× larger for a boss |
| Loading the mark early | When the first boss arrives, `combatView` starts `prepareSkyMark` (`combatView.ts:48–51`). It reads the four stacked slots through `wing.asset`, decodes them in the browser and keeps them only if all four have the same size (`src/skyMark.ts:46–67`); phones decode them 640 pixels wide (`:34`). A missing or mismatched set falls back to the `brand` string, EGRET ENGINE 7, drawn in ink with a teal 7 (`:14–27`, `:62–64`) |
| The last blow | The Ink Abyss's kill sets `outcome` to `won` (`arts.ts:96`), and `step` stops (`src/rules.ts:18–19`). In the arena, `commitResult` (`src/scenes/arena.ts:132–167`) settles through `finish` (`src/session.ts:85–98`), which writes the receipt, the wallet and `profile.lastPainting` (`settle`, `src/state.ts:232–250`) in one save; a failed save keeps the run settling and retries every 1.5 s (`arena.ts:133–138`). Then the swordsman cheers, the screen flashes once, the battle's interface hides and `skyFinale` starts (`:141–162`) |
| The timeline | `rulesets.finale` holds the cues in seconds: `release` 0.7, `gather` 2.4, `print` 3.08, `inkFade` 3.18, `light` 3.5, `fullLight` 4.03, `paper` 5.8 and `end` 6.5. `finaleFrame` (`src/finaleRules.ts:35–50`) turns the time into the values every layer reads |
| Lifting the camera | `frameCamera` (`src/skyFinale.ts:44–47`) raises the camera 4.1 m and pulls it back 8.4 m over 0–0.7 s, tilting its aim up into the sky |
| Laying out the mark | At 0.7 s `release` (`skyFinale.ts:67–100`) lowers the bloom threshold to 0.51 and the saturation to 0.93 (`:71–75`), plays `finaleBreath`, and lays the brand layers as quads 9 m in front of the frozen camera, sized to fit any landscape aspect (`:77–88`): the ink layer (`:89`), the complete original (`:90`), the teal layer cut into ten vertical strips above the 7's first painted row (`:91–97`), a soft spill of light blurred from the 7 (`:98`), and the 7 itself as an emissive material whose original alpha is its aperture, bright enough to bloom (`:99`, `:58–60`). The spill is made by `lightSpill` (`skyMark.ts:70–86`), and the arena's callback hides the battle but keeps the landscape and the ink pages (`arena.ts:151–156`) |
| The ink rises and gathers | `flightPaths` (`skyFinale.ts:101–119`) gives every recorded mark an end point on an opaque pixel of the ink layer (sampled every 5 pixels where the alpha is over 150) and a gathering point in one of four streams; `lift` (`:121–146`) moves each instance row from the ground up an arc into its stream from 0.7 to 2.4 s (`rise`), then onto its end point from 2.4 to 3.5 s (`join`), turning and thinning each print and fading it from 3.18 s (`wash`) |
| The print and the links | From 3.08 to 3.5 s the ink layer fades in (`print`) and the ten teal strips light from left to right, each starting a little after the one before (`:166–169`); the flying instances are hidden at 3.5 s (`flyInk`, `:159–163`) |
| The teal 7 | At 3.5 s `finaleSeven` sounds (`:173–176`), and from 3.5 to 4.03 s the spill and the 7 brighten (`:170–171`); once fully lit, the complete original replaces the assembled ink and teal, with the glowing 7 kept on top (`holdOriginal`, `:164–166`) |
| Closing the paper | At 5.8 s the *View painting* button appears and `finalePaper` sounds; a paper veil closes until 6.5 s, and the button, Enter, Space or pad A go on at once (`:177–182`); then the arena moves to `end` (`arena.ts:76–79`) |
| The painting | `end` (`src/scenes/screens.ts:210–240`) builds `paintingReport` (`src/paintingReport.ts:10–130`), whose `hangPainting` (`src/paintingView.ts:28–156`) paints one canvas: the island's `map-<id>` picture, fainter the more ink there is (`:30–31`); each dash as a dry-brush cell of the same atlas with a thin teal line (`:69–78`); each mark with its own brush cell and three dry splashes (`:80–95`); the route as one continuous line in two coats, so that repeated passes add no pigment (`:97–110`); bosses' falls as diamond pins moved apart where they would overlap, and the last point as a teal ring (`:111–148`). The canvas becomes one bitmap (`:149–155`). Time, kills, path, best chain and crystals count up from zero (`paintingReport.ts:110–127`) |
| Clean view | `scroll` (`screens.ts:242–276`) shows the same sheet without the toolbar, signed with the horizontal logo and the seed (`paintingReport.ts:24–27`); the whole picture is the button back (`screens.ts:259–266`) |
| Before the first painting | Opening the report or the clean view with no painting saved plays a separate run on the temple with seed 1 on a throw-away profile (`examplePainting`, `src/examplePainting.ts:9–30`), and the report says *Exhibition run* |
| Reported | `main.ts:35–48` reports `phase` as `settling`, `finale`, `mounting` and `results`, and the finale adds `finaleSeconds`, `finaleInkRows`, `finaleCamera`, `finaleGather` and `finaleLight` (`skyFinale.ts:183–184`) |

**The official logos.** `assets/brand/` holds the official Egret Engine 7 logos, copied unchanged from Wing's `public/brand/png/` (Visual Identity v1.0); the table below says what each file is. They must not be redrawn, recoloured, outlined, cropped or imitated; they are only scaled with their proportions kept. The game reads each through its own `sprite2d` slot, so the slot holds the original file:

| Slot | File | Used by |
| --- | --- | --- |
| `egret7-horizontal-zh`, `egret7-horizontal-en` | the horizontal logo for light grounds | `horizontalBrand` (`src/brand.ts:6–48`), chosen by language: the title (300×112 box, `screens.ts:62`), the island chart and Wing arts (184×52, `:160`, `:172`), and the clean view's signature (204×64, `paintingReport.ts:24`) |
| `egret7-horizontal-zh-reverse`, `egret7-horizontal-en-reverse` | the horizontal logo for dark grounds | the Crystal Case (`screens.ts:183`) |
| `egret7-stacked-en-ink` | the ink of the stacked mark: the egret and the words | where the flying ink lands, and the printed ink layer (`skyFinale.ts:89`, `:102–106`) |
| `egret7-stacked-en-teal` | the teal of the stacked mark: the links, the five nodes and the 7 | the ten strips that light after the ink lands; the rows of the 7 are left to the next layer (`:91–97`) |
| `egret7-stacked-en-seven` | the 7 alone | the last, brightest layer and its spill of light (`:98–99`) |
| `egret7-stacked-en` | the complete stacked mark | shown whole once the 7 is fully lit (`:90`, `:164–166`) |

The three layers are the same size as the complete mark (1600 × 1444) and line up with it pixel for pixel, which is why `prepareSkyMark` refuses a set whose sizes differ; a creator who replaces one replaces the whole set from the same version. `horizontalBrand` decodes the PNG with the browser's own decoder at the screen's density, so the small logo stays sharp (`brand.ts:16–39`), and without the file it writes EGRET ENGINE 7 in text (`:44–47`).

**Reduced motion.** With Wing's *Reduce shaking and flashes* setting (`wing.settings.values.calm`) or the system preference (`game.reducedMotion`), the camera stays where the battle left it, no ink flies (the ground ink is hidden at release), the ink print fades in from 0.7 to 2.4 s, all ten teal strips light together and the 7 lights at the same time as before (`finaleRules.ts:37–43`; `skyFinale.ts:152–155`, `:169`); the last blow does not flash (`arena.ts:142`). The design's *Acceptance* section asks for the same.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `menuPilot` walks the title, the island chart, the Wing arts and back, chooses Snowridge Temple and sets out (`src/autoplay.ts:257–282`; `roster.ts:143–144`), with seed 1 (`session.ts:67`). In battle the swordsman is driven by `steer` (`autoplay.ts:190–231`), the same stick, dash, glide and card input a player sends, and the battle runs at 320× speed, with at most 4 ms of steps in a frame (`arena.ts:187–194`, `:223`), except where `previewHold` (`src/previewHold.ts:7–43`) slows it for a moment: each boss's entrance at a third of its length, 0.16 s for its first telegraph, 1.3 s for the first crystal recharge of minute five and of minute six, 0.32 s for the first stroke of each evolution, 0.18 s for the first hound, 0.10 s for the first elite, Seventh Stroke, dash and lift-off, and 0.22 s when the Ink Abyss is down to 13% of its health. The first hand of cards stays readable for 1 s (`choiceView.ts:198–200`); later hands are chosen without being shown (`arena.ts:206–209`). The finale plays at double speed, 3.25 s (`arena.ts:160`). Afterwards the demo opens the clean view, comes back, opens the Crystal Case, buys whatever the run's crystals afford, and returns to the report (`autoplay.ts:257–260`; `buyFirstAvailable`, `src/crystalCase.ts:103–109`).

## Play and clone

On your first visit, tap *Enter the island* on the ink stroke. At Bamboo Ink Lake, steer with your left thumb and hold Glide with your right. Release Glide alone. Moyu should land and keep moving.

**Cast study.** Check the trailing jade ties, wing rings and red ant eyes in the opening rear view. The head leads a turn and the ties follow. Look for clear space beside the mask when the Abyss raises both hands. Keep the camera, speed and collision fixed.

The models in `src/moyu.ts` and `src/ink-beasts.ts` use `src/ink-surface.ts` and a local extension to `src/kit/model3d.ts`. Keep the two files together. The hero and boss share a generated 256×128 brush texture. Touch play retains the full boss and batches simplified ants. On dense displays extra sampling is capped at 1.5× and 700,000 pixels. If six or more of 36 active frame intervals exceed the quality drop threshold, this arena drops the extra sampling. The cap only applies to the extra samples.

**Moyu in motion.** Steer with WASD, change direction, then tap Shift to tuck the legs and sweep the wings back. Hold Space to rise and release it to land. Starting from rest takes five 60 Hz steps. Releasing the stick at full speed stops Moyu in four. A sweep turns the upper body while the feet keep their heading. On contact a short ivory stroke marks the target, with a directional thump. Reduce motion hides that stroke and the impact recoil.

A dash pressed in the final 100 ms of a lock or recharge fires on the first legal combat tick. Holding the key does not repeat the dash. A menu, an upgrade choice or a loss of window focus clears the press. The jade bar shows current health. The fading red stroke marks the last loss and disappears immediately with reduced motion.

| Action | Keyboard and mouse | Gamepad | Touch |
| --- | --- | --- | --- |
| Move | WASD or the arrow keys | left stick | the stick at the bottom left |
| Dash (two charges) | Shift or the right mouse button | RB | the *Dash* key at the bottom right |
| Glide | hold Space | hold A | hold the *Glide* key beside *Dash* |
| Attack | automatic | automatic | automatic |
| Choose a card | 1 / 2 / 3, ← → or Tab, Enter to learn; Q opens the recipe book | d-pad, A; Y opens the recipe book | tap a card, then *Learn this art* |
| Menus | arrows or Tab to move, Enter or Space to use, Esc or Backspace to go back | d-pad, A, B | tap |
| Pause, save and leave | Esc | Start | the pause button at the top right |

The arena reads the keys in `readControls` (`src/scenes/arena.ts:168–183`): the stick, the gamepad's left stick and the touch stick all arrive as one axis through `game.keys.axis()`; a dash is a single press kept for exactly one fixed step, so a click shorter than a step still counts (`:92–94`, `:198–199`). The touch stick and the two keys are made in `arenaHud` (`src/arenaHud.ts:262–286`); they press the same `shift` and `space` keys, and each touch has its own pointer owner. They show on a touch screen or a phone-sized window and switch with the last input used (`:288–315`). The lesson bar at the bottom moves from moving to dashing to gliding (`:455–471`). The pick of three reads its keys in `choiceView` (`src/choiceView.ts:202–206`) and the menus in `menuKeys` (`src/interface.ts:183–196`).

The title is the lakeshore. *Enter the island* starts a run with the saved swordsman, island and difficulty, or *Resume run* continues an unfinished one; beside it are the *Island chart* (choose island, swordsman and difficulty, and browse the Wing arts and the recipe book), the *Crystal Case*, *New run* behind a confirmation when a run is unfinished, the latest painting once there is one, and Wing's settings and credits. A run ends on the ink-wash report, which offers *Start a new run*, *Clean view*, the case and the title.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `action3d` skeleton (`skeleton` in `wing.project.json`), and its kind is `survivors` (`gameGenre`). As an official template, `exampleOf` in its `wing.project.json` names the skeleton it is the example of. When a new game starts from that skeleton, Wing gives its agent this template's `src/`, `tests/`, both editions of the design and of this guide, `plan.json`, `tables.json` and `release.json` as the worked example, but not its art; where several templates are examples of one skeleton, it takes the one whose own kinds come first among the kinds it reads in the new brief (`templateFit` and `copyTemplateExample` in Wing's `server/game-studio.mjs`).

### Animate the built-in egret

`src/models.ts` builds the ink and snow coats with independent `pinion-left` and `pinion-right` pivots. `src/wingMotionView.ts` turns the wings and projects their contact shadow. Check a turn, dash, landing and hit with both coats, then with reduced motion. The movement offsets leave collision and damage unchanged. A replacement with a named `moyu-rig` can still use its own clips and sockets.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay3d` on 960×540 with a pause button and a paper background. Once: `initialize` (tables and save), the synthesized voices, the interface theme, the shell layout, and the screens. Every frame: `wing.scenes.step`, a rebuild on a change of language, and `wing.state` with the render and quality figures, `report`, the scene, the phase and the selected map, character and difficulty (`:42–49`) |
| `src/stage.ts` | `W`, `H` (960, 540), `phoneMedia` and `mobilePresentation`: a touch screen or a window up to 900×500 |
| `src/data.ts` | `loadContent` (every table through `wing.table`), `artUrl` (a slot's file or the packaged one, JPEG for the paper sheets, maps, cards and portraits), `groundWashUrl`, `headlandsUrl`, `localName` |
| `src/content.ts` | The row types of every table and `Content`; `compileContent` (validation, unlock links, card texts, sorted waves and bosses, boss aliases, wave pools by behaviour, maps with their landmarks); `forExpedition`, which binds one run's map and difficulty |
| `src/behaviorColumns.ts` | `validateBehaviorColumns`: the columns each weapon, enemy, boss and evolution behaviour needs, checked while the tables load |
| `src/state.ts` | The `Run`, `Profile`, `Painting` and `Save` models; `newProfile`, `newRun`, `buyUnlock`, `canSelectCharacter`, `settle` (crystals, receipt and painting), `snapshot`, `restore` (each part checked on its own), `report` (the values sent to Wing) |
| `src/session.ts` | The one `session` (content, run, profile); `initialize`, `save`, `finish` (settlement saved before it is published), `beginRun`, `start`, `resume`, `purchaseUnlock`, `selectCharacter`, `selectExpedition`, `completeTutorial`; the analytics calls |
| `src/runMoments.ts` | `runMetrics` (the fields of every analytics event) and `learnedControls` (the tutorial's four actions) |
| `src/rules.ts` | `step(run, content, input)`: the one fixed step of a battle, used by the arena, the demo and the tests |
| `src/movement.ts` | `moveHero` (running, dash, glide, landing, route samples), `constrain` and `displace` (shore, lake and walls) |
| `src/navigation.ts` | `walkable`, `excludeWalls`, `crossesWall`, `clearSegment` (sight and passage) and `waypoint` (a shared visibility graph round walls and the lake) |
| `src/combat.ts` | `CombatEvent` and `makeEvent`: the facts the rules emit for the views, sounds and reports |
| `src/tides.ts` | `tide`: boss entrances, the minute's wave, the opening rush, elites, held seats, the first hound and fractional spawning |
| `src/formation.ts` | `claimSeat`: a free formation seat for each arrival, rebuilt from the living roster |
| `src/hordeGrid.ts` | The 3 m spatial grid: `nearbyFoes`, `separateCrowd`, and the siege: `musterSurround`, `holdSurroundSeat` |
| `src/hunt.ts` | Ordinary foes: `actEnemy`, `hunt` (chase, tells, rush, slam, bow, elite lines), `armHazard`, `advanceHazards` (shots and bursts) |
| `src/enemyContact.ts` | `chase` (round the lake and walls, front-row contact points in a siege) and `wound` (dash and glide invulnerability by attack height, hurt protection) |
| `src/bosses.ts` | `actBoss` (two phases, move order, tells, strikes, recoveries), `bossGroundContains` (the same footprint for collision, painting and the demo) |
| `src/arts.ts` | The six weapons: `advanceArts`, `nearest`, `hit` (damage, kills, chain, ink, feathers, bosses, victory), fans, darts, chain, vortex, Seventh Stroke and `sevenStroke`, evolved return sweeps, pierces, pulls and splashes |
| `src/artStats.ts` | `passive` (a passive effect summed over its rows and ranks), `rawPower` |
| `src/growth.ts` | `dropFeather`, `advanceGrowth` (pickup, level-ups, condensed crystals and their recharge), `xpNeeded`, `rank`, `evolutionProgress`, `choose` |
| `src/inkRecord.ts` | `inkMark`, `packMark`, `unpackMark`: ink marks in integers |
| `src/finaleRules.ts` | `FinaleTiming`, `advanceFinale`, `shouldShowFinale`, `finaleFrame`, `smooth` |
| `src/combatFeel.ts` | `impactFor`, `strikeWindows` (hits grouped per 0.1 s), `battleLayers` (music intensity), `adaptiveTier` (quality by frame time) |
| `src/battleReadability.ts` | `noticeChannel` (one inscription at a time, by priority), `damageSize`, `numberPosition` |
| `src/brushRules.ts` | `brushBudget` (afterimages per tier), `nibPressure`, `trailClock`, `foeTone`, `foeSize` |
| `src/autoplay.ts` | `pickArt` and `steer` (the two pilots), `previewActions` (in fast-forward, ordinary hits, kills, pickups, vortex pulses, chain splashes and pierces at most once every 90 ms each, other actions at most two of a kind a frame, every boss cue kept), `menuPilot` (the demo's walk through the screens) |
| `src/previewHold.ts` | `previewHold`: where the demo slows down |
| `src/examplePainting.ts` | `examplePainting`: an exhibition run for a report before the first real one |
| `src/scenes/screens.ts` | Registers `title`, `chart`, `arts`, `case`, `end` and `scroll` |
| `src/scenes/arena.ts` | Registers `arena`: the island, the fixed steps from an accumulator, input, impact, slow motion, notices, saves, analytics, settlement and the finale; `arenaRenderSnapshot` |
| `src/world.ts` | `makeHero`, `makeFoe`, `makeFeather` (model slots), `makeIsland`; the lake: terrain, water, reflected bamboo ripples, scenery and its instancing on phones |
| `src/templeWorld.ts` | `makeTemple`: the temple's terrain, plinths, gate, galleries, bell pavilion, steps and the fading of buildings that block the view: over 0.42 s each way, from the opacity they have, with their `temple-feet` column bases left solid (`templeWorld.ts:175–205`) |
| `src/models.ts` | The kit models of the swordsmen, the nine foes, the feather, rock, bamboo, reeds and the lake's headlands |
| `src/templeModels.ts` | The kit models of the gate, gallery, bell pavilion, broken steps and temple plinth; the column bases are a part named `temple-feet` (`:9–12`, `:61–62`) |
| `src/kit/model3d.ts` | Wing's modelling kit: `defineModel`, the builder of parts, `worldLook`; Wing writes it into its 3D games |
| `src/shorePainting.ts` | `weatheredStone`, `paintRidges` (the distant scroll and its foothills), `paintShingle`, `paintGroundStrokes`, `bankMist` |
| `src/paintedHeadlands.ts` | Three layered ink ranges cut from one transparent painting, registered in metres |
| `src/landPigment.ts` | `groundWash` (pigment fixed to world metres), `mountainWashes`, `paperRepeat` (18 m on the lake, 21 m on the snow) |
| `src/terrainPaper.ts` | `terrainPaper` (a procedural rice paper ready at once) and `loadPaintedPaper` (the painted ground replacing it) |
| `src/shoreCamera.ts` | `shoreCamera` (50°, 6.7 m up, 13.45 m back, looking 1.89 m up) and `groundCenterZ`, where Seventh Stroke is centred |
| `src/combatView.ts` | `combatView`: joins the views below, routes events to them, the impact feedback and the early loading of the mark |
| `src/crowdView.ts` | `crowdView`: every foe's pose (walk, tell, recoil, lean), drawn by its kind's `slotField` |
| `src/slotField.ts` | `slotField`: a kind's built-in model drawn as instanced pages of 256, or, when its slot holds a replacement model, one actor per foe |
| `src/instanceRows.ts` | `InstanceRows`: this frame's instance row for each visible id |
| `src/bossPose.ts` | `poseBoss`: moving a boss model's named pivots during tells and recoveries |
| `src/threatView.ts` | `threatView`: every telegraph on the ground (rush arrows, slams, archer lines, envoy lanes, boss rails, tiles, breakers, inkstones), shots, bursts and their sounds |
| `src/weaponView.ts` | `weaponView`: the brush strokes of the six arts and their evolutions, dart tails, chain bolts and their sounds |
| `src/wingMotionView.ts` | `wingMotionView`: wing poses, the three trails of the blade and the wing tips, the shadow, dash, glide and landing bursts and the wind loop |
| `src/growthView.ts` | `growthView`: feathers (by slot), the five rings on the wing, the rising pickup notes and the glints of crystals |
| `src/groundInk.ts` | `groundInk`: the instanced ink on the ground |
| `src/inkFlowers.ts` | `inkFlowers` (the GPU bursts of ink at kills, by chain tier) and `featherGlints` |
| `src/damageInk.ts` | `damageInk`: the floating numbers |
| `src/battleNotices.ts` | `battleNotices`: the one inscription between the HUD and the pause button |
| `src/bossPresentation.ts` | `closestBoss`, `bossPresentation`: boss music and intensity, entrance shots, the ink margin, boss sounds |
| `src/bossEntrance.ts` | `shotFor`, `presentationShot`, `entranceFrame`: the boss entrance's push-in, hold and release |
| `src/arenaHud.ts` | `arenaHud`: health, wing slots, XP, the wave clock, the chain, the boss panel with its move hint, dash charges, touch controls and the lesson bar |
| `src/arenaQuality.ts` | `arenaQuality`: the quality tier, its pixel ratio, shadows, bloom and water, changed by measured frame time; `arenaQualityTier`, `arenaQualitySnapshot` |
| `src/skyFinale.ts` | `skyFinale`: the rise of the ink into the mark |
| `src/skyMark.ts` | `prepareSkyMark`, `lightSpill`, `firstPaintedRow` |
| `src/brand.ts` | `horizontalBrand`: the horizontal logo at the screen's density |
| `src/paintingReport.ts` | `paintingReport`: the report and the clean view's sheet |
| `src/paintingView.ts` | `hangPainting`: the top-down painting |
| `src/choiceView.ts` | `choiceView`: the pick of three |
| `src/recipeBook.ts` | `recipeBook`: the recipe book over the Wing arts or the pick of three |
| `src/roster.ts` | `roster`: the island chart (island, landmarks, swordsman, difficulty, setting out) |
| `src/artGallery.ts` | `prepareGallery`, `artGallery`: the Wing arts |
| `src/galleryPage.ts` | `galleryPage`: a page replaced only when its pictures are ready |
| `src/illustration.ts` | `galleryIllustrations`, `illustration`: picture tiles sharing one decoded texture |
| `src/crystalCase.ts` | `crystalCase`: the Crystal Case, with `buyFirstAvailable` for the demo |
| `src/interface.ts` | The palette and `theme`, `block`, `words`, `placeArt`, `action`, `confirmNewRun`, `menuKeys` |
| `src/shellLayout.ts` | `fitShell`: Wing's pause, settings and credits cards laid out on the game's grid |
| `src/sound.ts` | `voices` (the `sounds` table into `game.sfx`), `music` (a `music` row into `game.music`) |

`game.mjs` only imports `src/main.ts`. `types/` holds the engine's declarations that `tsconfig.json` maps the imports to. Below, modules are named by their path from `src/`.

**Screens.** Seven scenes: `title`, `chart` (the island chart), `arts` (the Wing arts), `case` (the Crystal Case), `arena`, `end` (the report) and `scroll` (the clean view). The pick of three and the recipe book are overlays of the arena and the Wing arts; pause, settings and credits are Wing's, laid out by `fitShell`.

**State.** A run is one `Run` (`state.ts:102–146`): map, difficulty, character, unlocks owned at departure, seed and random state, the step counter, health, position and velocity, the dash and glide state, level, XP, feathers, the hand of cards, weapons and their ranks, passives, evolutions, the weapons in flight, the foes and hazards, the wave, seats and siege, chain, counters, and the painting record (`route`, `marks`, `dashes`, `bossFalls`). The `Profile` holds the wallet, lifetime crystals, unlocks, the choices for the next run, receipts by run id and `lastPainting`. `session.ts` saves both through `wing.progress` to the slot `auto` (version 1): at departure, every 15 battle seconds, when a hand is dealt, at a boss's entrance, phase and fall, on *Save and return*, at settlement and on a purchase (`arena.ts:61–72`, `:210–213`, `:390–404`; `session.ts:25–34`). `restore` reads the profile, the last painting and the run separately, so that a broken run or painting loses only itself (`state.ts:318–346`).

**Rules and view.** Every input, the demo and the tests go through `step` (`rules.ts:15–39`), one fixed step of 1/60 s: a dealt hand waits for a pick; otherwise the chain timer, `moveHero`, `tide`, the siege, every foe's `actEnemy`, crowd spacing, hazards, `advanceArts`, defeat when health is gone, and `advanceGrowth`. The rule modules load no engine value, so the tests import them directly. The views only read the run and the events of the step: the arena runs steps from an accumulator (`arena.ts:184–228`) and hands the events to `combatView`.

## Systems

Test files are in `tests/`; `tests/fixture.ts` compiles the content from `tables.json` for them.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 行走与生还, walking and survival (`travelMeters`) | `moveHero`, `constrain` (`movement.ts`); `wound` (`enemyContact.ts`); `readControls` (`scenes/arena.ts`); saves in `session.ts` | `characters` (`speed`, `accelSeconds`, `brakeSeconds`, `hp`), `rulesets` (`heroRadius`, `protection`), `maps` | `movement-survival.test.ts`, `settlement.test.ts` |
| 自动剑招, automatic arts (`weaponDamage`) | `advanceArts`, `nearest`, `hit`, `fan` (`arts.ts`); `rawPower` | `weapons`, `weaponRanks` | `auto-sweep.test.ts`, `arts.test.ts`, `chain.test.ts` |
| 战果结算, battle settlement (`lifetimeCrystalsEarned`) | `settle`, `crystalReward` (`state.ts:224–250`); `finish` (`session.ts`); `commitResult` (`scenes/arena.ts`) | `rulesets` (`antsPerCrystal`, `eliteCrystals`, `bossCrystals`, `victoryCrystals`), `difficulties.reward` | `settlement.test.ts`, `painting.test.ts` |
| 双蓄羽闪, the two-charge dash (`dashCharges`) | `moveHero` (`movement.ts:55–58`, `:77–87`); `canReceiveHit` (`enemyContact.ts:33–36`); `wingMotionView`; the charge ticks in `arenaHud` | `mobility` (`chargeCount`, `dashMeters`, `dashSeconds`, `dashImmuneSeconds`, `rechargeSeconds`), the `recharge` passive | `wing-motion.test.ts` |
| 展翅滑翔, the wing glide (`glideMeters`) | `moveHero` (`movement.ts:60–98`); `canReceiveHit` (ground attacks miss, high shots hit) | `mobility` (`holdSeconds`, `glideSeconds`, `glideHeight`, `glideSpeed`, `landingCooldown`, `liftSeconds`, `settleSeconds`) | `wing-motion.test.ts` |
| 七分钟墨潮, the seven-minute tide (`pressurePerMinute`) | `tide`, `spawn` (`tides.ts`); `claimSeat` | `waves`, `openingRush`, `formationSeats`, `difficulties.spawn`, `rulesets` (`spawnInner`, `spawnOuter`, `formation*`, `spawnClearance`) | `seven-tides.test.ts`, `movement-survival.test.ts` |
| 墨魇围猎, hunting the ink foes (`incomingDamage`) | `actEnemy`, `hunt`, `armHazard`, `advanceHazards` (`hunt.ts`); `chase`, `wound`; `threatView` | `enemies`, `difficulties.damage` | `ink-hunt.test.ts` |
| 吸羽成长, feather growth (`xpCollected`) | `dropFeather`, `advanceGrowth`, `xpNeeded` (`growth.ts`); `growthView` | `enemies.xp`, `rulesets` (`xpBase`, `xpStep`, `maxLevel`, `pickupRadius`, `pickupSpeed`, `bundleThreshold`, `bundleCell`, `overflowXpPerCrystal`, `overflowChargeSeconds`, `pickupMusic`) | `growth.test.ts` |
| 五节点择艺, the five-node pick (`occupiedNodes`) | `offerNext`, `eligible`, `choose` (`growth.ts:47–105`); `choiceView`; the rings in `growthView`; the sockets in `arenaHud` | `wingNodes`, `weapons`, `passives`, `rulesets.pickCount` | `growth.test.ts`, `template-content.test.ts` |
| 墨晶解锁, crystal unlocks (`ownedUnlocks`) | `buyUnlock`, `canSelectCharacter`, the stances in `newRun` (`state.ts:185–207`); `purchaseUnlock`; `crystalCase`; `roster` | `unlocks`, `characters` | `unlocks.test.ts` |
| 合笔进化, fused evolutions (`evolvedWeapons`) | `evolutionProgress`, `readyRecipes`, `choose` (`growth.ts`); the evolved paths in `arts.ts`; `recipeBook`; `weaponView` | `evolutions` | `evolutions.test.ts`, `evolved-arts.test.ts`, `evolution-pilot.test.ts` |
| 三关首领, three bosses (`bossesDefeated`) | boss entrances in `tide` (`tides.ts:57–68`); `actBoss`, `bossGroundContains` (`bosses.ts`); `bossPresentation`, `bossEntrance`, `bossPose` | `bosses`, `bossMoves`, the `reed`, `eave` and `abyss` rows of `enemies` | `three-bosses.test.ts`, `finale.test.ts` |
| 双岛出征, two islands (`activeMapId`) | `forExpedition` (`content.ts:451–461`), `selectExpedition`, `newRun`; `roster`; `makeIsland`, `makeTemple`; `navigation.ts` | `maps`, `landmarks`, `difficulties` | `islands.test.ts`, `land-pigment.test.ts` |
| 百敌同阵, a hundred foes in formation (`peakHordeSize`) | the caps in `tide`; `claimSeat`; `hordeGrid.ts`; `crowdView`, `slotField`, `InstanceRows`; `arenaQuality` | `waves` (`cap`, `desktopCap`), `formationSeats`, `qualityTiers`, `rulesets` (`crowd*`, `surround*`, `attackSeats`, `attackRelaySeconds`) | `formation.test.ts`, `instance-rows.test.ts`, `brush-presentation.test.ts` |
| 连斩留墨, chains leave ink (`bestCombo`) | the chain and the marks in `hit` (`arts.ts:74–86`); `groundInk`, `inkFlowers`; `combatFeel` | `rulesets` (`comboSeconds`, `comboThresholds`, `*InkRadius`, `comboSounds`), `impacts` | `combo-ink.test.ts`, `combat-feel.test.ts`, `battle-readability.test.ts` |
| 战迹成画, the battle becomes a painting (`lastPaintingId`) | `settle`, `snapshot`, `restore` (`state.ts`); `skyFinale`, `skyMark`; `paintingReport`, `paintingView`; `examplePainting` | `rulesets` (`finale`, `routeSpacing`), `maps.chart` | `painting.test.ts`, `finale.test.ts` |

Every check key is sent every frame by `main.ts:42–49`: `report` (`state.ts:347–367`) carries `travelMeters`, `weaponDamage`, `lifetimeCrystalsEarned`, `dashCharges`, `glideMeters`, `pressurePerMinute`, `incomingDamage`, `xpCollected`, `occupiedNodes`, `ownedUnlocks`, `evolvedWeapons`, `bossesDefeated`, `activeMapId`, `peakHordeSize`, `bestCombo` and `lastPaintingId`, with the outcome, level, health, wallet, foes, hazards, chain and dash state; `main.ts` adds the scene, the `phase` and the render and quality figures. `outcome` stays `playing` until the battle is decided, and while a settlement is still unsaved. Wing's playtests check that each key changes or increases as `plan.json` expects. Two cross-cutting tests stand beside the systems: `behavior-columns.test.ts` (a missing column is named at load) and `gallery-page.test.ts` (the Wing arts keep their page while pictures load).

## Content as data

`tables.json` holds 24 tables, each a `label` and `rows`. `loadContent` (`data.ts:23–25`) asks `wing.table` for each and `compileContent` (`content.ts:365–447`) builds the `Content` every module reads; rows edited in Wing are what `wing.table` returns. The tests build the same `Content` from `tables.json` (`tests/fixture.ts:4–5`).

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `characters` | 2 | a swordsman | `id`, `zh`, `en`, `model`, `portrait`, `hp`, `speed`, `accelSeconds`, `brakeSeconds`, `weapon` | `newRun`, `moveHero`, `makeHero`, `roster`, the report, the crystal recharge |
| `unlocks` | 4 | an item of the Crystal Case | `id`, `zh`, `en`, `descriptionZh`, `descriptionEn` (with `{amount}`, `{hp}`, `{speed}`), `price`, `kind` (`weapon`, `passive`, `character`), `target`, `icon` | `compileContent` (links and texts), `buyUnlock`, `newRun`, `eligible`, `crystalCase`, `roster` |
| `maps` | 2 | an island | `id`, `zh`, `en`, `terrain` (`lake`, `temple`), `halfWidth`, `halfDepth`, `waterX`, `waterZ`, `startX`, `startZ`, `chart`, `firstAnt`, `entrances`, `obstacles`, `routes`, `pilotRoute` | `forExpedition`, `movement.ts`, `navigation.ts`, `tides.ts`, `makeIsland`, `autoplay.ts`, `hangPainting`, `roster` |
| `landmarks` | 10 | a named place | `id`, `map`, `x`, `z`, `zh`, `en`, `scenery` | `compileContent` (onto its map), the lake's scenery (`world.ts:235–268`), the temple's buildings (`templeWorld.ts:136–161`), the bell (`arena.ts:86`), the chart's pins |
| `difficulties` | 3 | an ink strength | `id`, `zh`, `en`, `hp`, `damage`, `spawn`, `reward` | `forExpedition` → `spawn` (health), `wound` (damage), `tide` (rate), `crystalReward` (yield); `roster` |
| `weapons` | 6 | an automatic art | `id`, `zh`, `en`, `icon`, `descriptionZh`, `descriptionEn`, `behavior`, `damage`, `range`, `cooldown`, `minLevel`, `strongPriority`, `casualPriority`, and by behaviour `arc`, `shots`, `speed`, `lifetime`, `radius`, `interval`, `ticks`, `jumps`, `jumpRange`, `retention`, `knockback`, `segmentSeconds`, `strokeWidth`, `path` | `advanceArts`, `rawPower`, `eligible`, `pickArt`, `choiceView`, `artGallery`, the report |
| `evolutions` | 4 | a fusion recipe | `id`, `zh`, `en`, `icon`, `main`, `support`, `passive`, `descriptionZh`, `descriptionEn`, `detailZh`, `detailEn`, `params` | `readyRecipes`, `choose`, `advanceArts`, `recipeBook`, `choiceView`, the report |
| `weaponRanks` | 4 | a rank | `id`, `rank`, `multiplier` | `rawPower`, `eligible` and `evolutionProgress` (the top rank), `choiceView` |
| `passives` | 8 | a passive | `id`, `zh`, `en`, `icon`, `descriptionZh`, `descriptionEn`, `effect`, `amount`, `maxRank`, `unit`, `strongPriority`, `casualPriority` | `passive` (`artStats.ts:5–9`), `eligible`, `choose`, `choiceView`, `artGallery` |
| `wingNodes` | 5 | a ring on the wing | `id`, `order`, `x`, `y`, `z`, `hudX`, `hudY` | `eligible` (the number of slots), the rings in `growthView`, the sockets in `arenaHud`, the card's flight in `choiceView` |
| `mobility` | 1 | the wings | `id`, `chargeCount`, `dashMeters`, `dashSeconds`, `dashImmuneSeconds`, `rechargeSeconds`, `holdSeconds`, `glideSeconds`, `glideHeight`, `glideSpeed`, `landingCooldown`, `liftSeconds`, `settleSeconds` | `moveHero`, `newRun`, `arenaHud`, `wingMotionView` |
| `openingRush` | 4 | a foe of the first file | `id`, `enemy`, `offsetX`, `offsetZ`, and for the outrider `rush`, `tellSeconds`, `reach`, `speed` | `tide` on the first step (`tides.ts:75–87`) |
| `enemies` | 9 | a kind of foe | `id`, `zh`, `en`, `model`, `behavior`, `hp`, `speed`, `damage`, `xp`, and by behaviour `reach`, `castRange`, `tell`, `range`, `rushSpeed`, `recovery`, `attackEvery`, `armor`, `rearArc`, `pushFactor`, `projectileRadius`, `projectileSpeed`, `keepAway`, `width`, `offset`, `defeatLine` | `hunt.ts`, `enemyContact.ts`, `bosses.ts`, `tides.ts`, `hit`, `crowdView`, `threatView`, the report |
| `bosses` | 3 | a boss's entrance | `id`, `enemy`, `second`, `final`, `phaseAt`, `tell`, `secondaryTell`, `fanTell`, `attackEvery`, `recovery`, `castRange`, `length`, `width`, `radius`, `gap`, `spread`, `fanShots`, `projectileSpeed`, `projectileRadius`, `shot`, `arrival`, `change`, `score` | `tide`, `actBoss`, `bossPresentation`, `bossEntrance`, `arenaHud`, `previewHold` |
| `waves` | 7 | a minute of the tide | `id`, `zh`, `en`, `second`, `rate`, `cap`, `desktopCap`, `weights` (by behaviour), `elites`, and in the first wave `openingEnemy`, `introEnemy`, `introSecond` | `tide`, `claimSeat` (the last wave's caps), `holdSurroundSeat`, the wave clock |
| `formationSeats` | 800 | a seat in the horde | `id`, `direction`, `entryX`, `entryZ`, `denseX`, `denseZ` | `claimSeat`, `spawn`, `separateCrowd`, `holdSurroundSeat`, `crowdView` |
| `rulesets` | 1 | the rules | `id` and 60 more: the step, the home map, difficulty and character, the pilots, XP and levels, condensed crystals, picks, pickup, hurt protection, crystal yields, spawning, chains and ink, quality thresholds, crowd and siege, the finale's cues, the tutorial, hit windows, calm limits, music, checkpoints | every rule module, the views and the demo |
| `strings` | 89 | an interface word or line | `id`, `zh`, `en` | `wing.text` |
| `credits` | 3 | a credit | `id`, `role`, `roleZh`, `roleEn`, `nameZh`, `nameEn` | Wing's credits panel; a creator can put their own name here |
| `bossMoves` | 7 | a boss move's hint | `id`, `zh`, `en` | the boss panel's move hint (`arenaHud.ts:195`) |
| `qualityTiers` | 3 | a quality tier | `id`, `pixelRatio`, `reflectionSize`, `reflectionInterval`, `particles`, `damageLabels`, `shadow`, and for the low tier `phone`, the values a phone uses instead (`arenaQuality.ts:43`) | `arenaQuality`, `inkFlowers`, `damageInk`, the lake's water |
| `impacts` | 3 | a band of damage | `id`, `damage`, `shake`, `freeze`, `fontSize` | `impactFor`, `damageSize`, `damageInk` |
| `sounds` | 50 | a synthesized voice | `id`, `patch` (one recipe or a list of layers) | `voices` (`sound.ts:4–6`) |
| `music` | 4 | a generated score | `id`, `mood`, `seed`, `tempo`, `bars`, `intensity`, `highIntensity`, `choiceIntensity` | `music` (`sound.ts:8–12`), `bossPresentation`, the arena's card choice |

| Weapon (`id`, `behavior`) | Rank I | Cooldown | Notes |
| --- | --- | --- | --- |
| Brushstroke Sweep (`brush`) | 19 in a 150° fan of 3.4 m | 0.78 s | Moyu's first art; visible foes only |
| Seeking Darts (`dart`) | two darts of 11, 16 m/s, 12 m | 0.88 s | Jiling's first art; one retarget; walls stop them |
| Ink Vortex (`vortex`) | 8 every 0.4 s, 6 pulses, 2.4 m | 3.6 s | dropped on the densest group within 8 m |
| Jade Chain (`chain`) | 24, up to 4 foes, 3.4 m hops, ×0.8 | 1.7 s | locked until the Thunder Scroll is bought |
| Wing Gust (`gust`) | 13 in a 100° fan of 5 m, push 2.6 m | 2.2 s | wardens half, bosses not pushed (`pushFactor`) |
| Seventh Stroke (`seven`) | 70, two 2 m strokes of 0.16 s | 8 s | from level 5; a 7 written across the ground |

The ranks multiply damage by 1, 1.35, 1.7 and 2.1. Inkstone Bone adds 10% damage a rank, Returning Edge −6% cooldown, Deep Inkwell +10% area, Tide Sense +12% reach and chain hops, Light Pinion +6% speed, Quill Call +0.8 m pickup, Paper Ward +15 health, Lingering Breeze −0.35 s recharge; each has three ranks. Light Ink, Normal and Dense Ink multiply foes' health by 0.8, 1 and 1.25, their damage by 0.75, 1 and 1.25, the spawn rate by 0.85, 1 and 1.2 and the crystals by 0.85, 1 and 1.25. The Thunder Scroll costs 4 crystals, the Quill Call stance 90, the Paper Ward stance 150 and Jiling 212.

**How the rows connect.** A character's `weapon` names its first weapon, `model` its model slot and `portrait` its picture slot. An unlock's `target` names a weapon, passive or character by its `kind`; `compileContent` writes the unlock's id onto that weapon or character (`content.ts:375–380`). An evolution's `main`, `support` and `passive` name rows of `weapons` and `passives`; its `params` are read by the behaviour of its main weapon. An enemy's `behavior` chooses its rules, its built-in model and the wave weight it shares: a wave's weight for a behaviour is split equally between the enemies of that behaviour (`content.ts:405–413`). A boss row's `enemy` names an enemy row; a boss row with an id of its own reuses that enemy under a new name (`:398–402`), and exactly one boss row is `final` (`:403–404`). A wave's `elites` name an enemy and a second. A landmark's `map` names its island and its `scenery` the buildings or rocks placed there. A map's `chart` names its picture slot and `pilotRoute` one of its `routes`. Weapon, passive, evolution and unlock rows name their `icon` picture slot. Card texts fill `{amount}`, `{hp}`, `{speed}` and the `params` from the same rows (`describeCard`, `content.ts:356–363`).

**The sliders.** `tuning.json` holds 8 values, read with `wing.tune`; they change feel and presentation, never a rule. The swordsman is tagged with `impactStrength`, `brushTrailSeconds` and `featherTrailSeconds`, so Wing offers these three when it is selected (`arena.ts:29`).

| Group | Key (default) | Read in |
| --- | --- | --- |
| Brush (笔锋) | `impactStrength` (1), `impactShakeSeconds` (0.1) | `combatView.ts:20`, `:55` |
| Brush (笔锋) | `brushTrailSeconds` (0.3) | `weaponView.ts:369` |
| Brush (笔锋) | `killTimeScale` (0.55), `bossSlowSeconds` (0.42), `eliteSlowSeconds` (0.24) | `scenes/arena.ts:275–279` |
| Dash (羽闪) | `featherTrailSeconds` (0.31) | `wingMotionView.ts:57`, `:73–76` |
| Pick (择艺) | `choiceTimeScale` (0.72) | `scenes/arena.ts:267` |

**Two languages.** `wing.text(id, params)` returns a `strings` row's `zh` or `en`. Names sit on their content rows as `zh`/`en` pairs (characters, maps, landmarks, difficulties, weapons, passives, evolutions, unlocks, enemies, waves, boss moves, and the bosses' `arrival` and `change` hints), chosen by `localName` (`data.ts:13–15`). A change of language rebuilds the current screen and keeps the battle (`main.ts:27–32`). `release.json` and `store/` carry the store text in both languages; `template-content.test.ts` checks that each store page is the name, summary and description of `release.json`, word for word.

## How it feels

The feel is made of short, readable reactions to real events of the rules, all on the presentation clock, so they never change a result.

- **Hit stop and shake.** The strongest hit on the first contact frame selects the impact. The three `impacts` bands (under 20, 20–49 and 50+) set shake to 0.035, 0.09 or 0.18 m and stop play for 12, 28 or 45 ms. `impactStrength` scales the shake and `impactShakeSeconds` sets its duration. Further hits inside `hitWindowSeconds` (100 ms) still count toward each target’s damage number without delaying the first impact or adding another stop.
- **Slow motion.** The killing blow on an elite or a boss slows the scene to 0.55× for 0.24 or 0.42 s of real time (`arena.ts:272–280`, `:356–359`). While a hand of cards unfolds the scene eases to 0.72× (`:265–271`); the rules themselves stand still until a card is chosen.
- **Ink splashes.** Every kill bursts a cloud of GPU ink petals along the cut, 28, 16 or 8 of them by quality tier and 5 on phones, larger for bosses (`inkFlowers.ts:32–62`), and leaves its blot on the ground for the rest of the run (`groundInk.ts`). The petal changes with the chain: a round spatter, a split nib, then a long dry-brush petal (`inkFlowers.ts:9–22`). Foes recoil when hit and lean into their attacks (`crowdView.ts:78–87`).
- **Chain.** A kill within 1.8 s of the last raises the chain (`arts.ts:76–79`). The HUD shows it from four seconds into the run with a bar for the time left, turning paper-white from 24 and pulsing at each new tier (`arenaHud.ts:105–130`). Chains of 8, 24 and 64 change the kill sound from `splash` to `splashPaper`, `splashRim` and `splashDrum`, each recipe the previous one with a layer added (`inkFlowers.ts:70–74`; `rulesets.comboSounds`).
- **Rising pickup notes.** Each feather that arrives plays `featherChime` one step higher on a ten-step scale (0, 2, 4, 7, 9, 12, 14, 16, 19 and 21 semitones); feathers arriving within 0.06 s of each other play a chord of the root, fifth and octave; after 0.6 s without a pickup the scale starts again (`growthView.ts:114–126`, `:164–174`; `rulesets.pickupMusic`). A new weapon lights its ring with `ringAwake` and a glint (`:131–135`).
- **Damage numbers.** Numbers are drawn from one italic glyph atlas with a dark outline (`damageInk.ts:18–21`), merged per target (`:48–53`), sized 20, 26 or 34 by the bands of `impacts`, capped at 4, 7 or 10 on screen by quality tier and 3 on phones, rising 23 pixels over 0.55 s and kept clear of the HUD (`:35–66`). They hide while an inscription or a hand of cards is shown (`arena.ts:348`, `:380`).
- **One voice at a time.** Lessons, evolutions, rewards, boss names and system notices share one inscription; a higher priority replaces a lower one and an outdated tell is dropped, never queued (`battleReadability.ts:3–19`; `battleNotices.ts`).
- **Telegraphs.** Every attack is announced on the ground in paper white with dark edges before it lands, and the boss's ground shape is the same function the collision uses (`threatView.ts`; `bosses.ts:12–21`). Tells are heard too, quieter with distance (`threatView.ts:218–224`).
- **Boss entrances.** A boss arrives with a camera push from its side, a wash of ink bleeding in from the screen's edges and its name in the inscription (`bossEntrance.ts`; `bossPresentation.ts:29–50`, `:78–82`). Its own score takes over the music (`:53–59`).
- **Music that follows the fight.** The battle score opens its drums and melody when 20 foes are within 10 m or the chain reaches 24, and settles again after 2 quiet seconds (`combatFeel.ts:42–54`; `bossPresentation.ts:63–74`).
- **Reduced motion.** With *Reduce shaking and flashes* or the system preference there is no shake and every hit stop is 0.008 s (`combatFeel.ts:6`); the killing blow slows to no less than 0.94× for at most 0.1 s and the card choice to no less than 0.95× (`arena.ts:268`, `:276–279`); there is no flash at the end; ink flowers use at most five petals at 0.64 scale (`inkFlowers.ts:39`, `:57–59`); the arts use the lowest budget of afterimages (`brushRules.ts:8–10`); trails are fainter (`wingMotionView.ts:101`); boss entrances keep the name and a lighter ink without moving the camera (`bossEntrance.ts:26–31`); cards appear in place (`choiceView.ts:168–172`); HUD pulses are left out (`arenaHud.ts:84`, `:119`); and the title's illustration stands still (`screens.ts:151`).

## How to

**Reletter the opening stroke.** `brushAction` in `src/frontispiece.ts` reserves 90 units of the primary button’s width for the brushwork. Try a longer English caption. Check that it clears the three slashes on the right and that tapping a slash still enters the island.

### Add a weapon

1. Add a `weapons` row with one of the six `behavior`s and the columns that behaviour needs: `arc` for `brush`; `shots`, `speed`, `lifetime` for `dart`; `radius`, `interval`, `ticks` for `vortex`; `jumps`, `jumpRange`, `retention` for `chain`; `arc`, `knockback` for `gust`; `segmentSeconds`, `strokeWidth` and a three-point `path` for `seven`. Every row also needs `damage`, `range`, `cooldown`, `minLevel` and the two pilots' priorities. A missing column stops the load with the table, row and column named (`behaviorColumns.ts:37–66`).
2. Give it names, descriptions and an `icon`: a new `art-<id>` picture slot in `wing.game.json` and `slots.json`, with its JPEG in `assets/` (`artUrl`, `data.ts:17–21`), or an existing icon.
3. It enters the pool at once for levels from `minLevel` (`eligible`, `growth.ts:47–54`) and takes a ring when learned; there are as many weapon slots as `wingNodes` rows. To sell it in the Crystal Case, add an `unlocks` row of `kind` `weapon` with its id as `target`.
4. Its strokes and cast sound come from its behaviour (`weaponView.ts:263–305`). A new behaviour is code: the type in `content.ts:49`, its columns in `behaviorColumns.ts`, its branch in `advanceArts` (`arts.ts:308–320`), its strokes and sound in `weaponView.ts`.
5. Raise `weapons` in `plan.json` (`scale.counts`): `template-content.test.ts` checks every count against `tables.json`, and it also adds a weapon of an existing kind, draws it, equips it and checks its damage. Add it to the design's weapon table. A save holding a weapon id the tables no longer have is set aside (`restore`, `state.ts:309–316`).

### Add a passive

1. Add a `passives` row with one of the eight `effect`s (`damage`, `cooldown`, `area`, `range`, `speed`, `pickup`, `health`, `recharge`), an `amount` per rank, `maxRank`, a `unit` (`percent`, `meters`, `seconds`, `hp`) for the card's before → after text (`choiceView.ts:44–51`), priorities, an `icon` and descriptions with `{amount}` or `{amount%}`.
2. Rows of the same effect add up (`passive`, `artStats.ts:5–9`), so a new row of an existing effect needs no code. A new effect is code: the type in `content.ts:100` and a `passive(r, c, '<effect>')` where it should act; `health` is also applied on the pick (`growth.ts:93–97`).
3. A starting stance is an `unlocks` row of `kind` `passive`: the run starts with it at rank I (`state.ts:205–207`).
4. Raise `passives` in `plan.json`; `template-content.test.ts` adds a passive row and checks its card text and effect.

### Add an evolution

1. Add an `evolutions` row: `main`, `support` (two different weapons), `passive`, names, `icon`, descriptions, `detailZh`/`detailEn` with `{param}` or `{param%}`, and `params` by the main weapon's behaviour: `arc`, `returnDelay`, `returnFactor` for `brush`; `shots`, `pierces`, `pierceFactor` for `dart`; `radiusFactor`, `ticks`, `pull` for `vortex`; `jumps`, `retention`, `splashRadius`, `splashFactor` for `chain` (`behaviorColumns.ts:23–26`). A `gust` or `seven` evolution needs code.
2. It is offered when the main and support weapons are at the top rank, the passive at its `maxRank` and none is locked (`evolutionProgress`, `growth.ts:16–27`); a recipe just completed is offered first (`:66–70`, `:99–101`); choosing it records the main weapon as evolved and keeps its ring (`:86–88`). `advanceArts` then reads its `params` (`arts.ts:297`, `:309–319`).
3. Its strokes and sounds (`returnBrush`, `pierceWhistle`, `tideDraw`, `cloudThunder`) come from `weaponView.ts` by behaviour; give it an `art-<id>` picture.
4. `evolutions.test.ts` tests every recipe of the table, one rank short on each part, locked parts and a repeated pick; add an `evolved-arts.test.ts` case for its new behaviour, raise `evolutions` in `plan.json` and add it to the design.

### Add an enemy

1. Add an `enemies` row with one of the behaviours `ant`, `hound`, `guard`, `archer`, `burst` or `elite`, its numbers and the columns of its behaviour (`behaviorColumns.ts:12–17`), names, an optional `defeatLine`, and a `model` slot id.
2. It joins every wave that gives weight to its behaviour, sharing that weight with the others of the same behaviour (`content.ts:405–413`); an `elite` comes only when a wave's `elites` name it. `seven-tides.test.ts` adds an archer row and checks it spawns, aims and hurts with its own numbers.
3. Its built-in model is its behaviour's kit model (`foeKinds`, `world.ts:33–44`). A new `model3d` slot with that id in `wing.game.json` and `slots.json` lets a creator give it a model of its own.
4. A new behaviour is code: `FoeBehavior` (`content.ts:121`), its columns, its branch in `hunt` (`hunt.ts:47–123`), its pose in `crowdView`, its telegraph in `threatView`, its kit model in `models.ts` and `foeKinds`, and a lesson string in `arena.ts:82–85`.
5. Raise `enemies` in `plan.json` and add it to the design's enemy table.

### Add or change a wave

1. A `waves` row is a minute: `second`, `rate` (foes per second), `cap` and `desktopCap`, `weights` by behaviour, and `elites`. Rows are sorted by `second` (`content.ts:384`), and spawning stops at the final boss's second (`tides.ts:65–68`).
2. The last row's caps set how many formation seats are used (`claimSeat`, `formation.ts:9–10`): `formationSeats` has 800 rows, twenty bearings of 40 seats, ordered so that the first 300 take 15 from every bearing. Raising the desktop cap above 800 needs more seat rows.
3. The HUD's wave clock draws one cell per row (`arenaHud.ts:92–99`); the wave's `zh`/`en` name shows in it.
4. `seven-tides.test.ts` checks the quotas, caps and held seats, `movement-survival.test.ts` the minutes. Update `plan.json`, the design's wave table and the balance (below).

### Add a boss

1. Add a `bosses` row whose `enemy` names a row of behaviour `reed`, `eave` or `abyss`; its `second`; `phaseAt`; the timing and shape of its moves (`behaviorColumns.ts:19–22`); `shot` for its entrance (`seconds`, `focus`, `side`, `fov`, `ink`); `arrival` and `change` hints; and `score` for its music. Its moves come from its enemy's behaviour (`bosses.ts:85–87`), and each move's hint is a `bossMoves` row.
2. Exactly one row is `final`: its kill wins the run and starts the finale (`content.ts:403–404`; `arts.ts:96`). A seat is held for every boss still to come (`tides.ts:98–100`). `three-bosses.test.ts` adds a boss row that reuses an existing boss and checks that only the final one wins.
3. A new body is an `enemies` row with its own `model` slot, a kit model in `models.ts` and a branch in `foeKinds`; a new move set is code in `bosses.ts`, `threatView.ts`, `bossPresentation.ts`, `bossPose.ts` and `autoplay.ts` (`fanDanger`), with new `bossMoves` rows.
4. The boss entrance times are pinned in `three-bosses.test.ts` (10800, 18000 and 25200 steps) and in the design; update them together, and raise `bosses` in `plan.json`.

### Add a map

1. Add a `maps` row with `terrain` `lake` (a shore round an elliptical lake, `waterX`/`waterZ`) or `temple` (walls in `obstacles` and gates in `entrances`), its size, start, first ant, `routes` (two closed loops; a lake loop with an `orbit` is the demo's track) and `pilotRoute` for a temple, and `chart`, a `map-<id>` picture slot with its top-down painting.
2. Add its five `landmarks`, each with a `scenery` the island's builder knows: `west-shore`, `north-gate`, `east-stone`, `south-shallows`, `southwest-reeds` on a lake (`world.ts:235–268`), `temple-gate`, `west-gallery`, `upper-court`, `east-bell`, `broken-steps` on a temple (`templeWorld.ts:136–161`); `east-bell` also rings the bell (`arena.ts:86`, `:283–290`). A new kind of terrain or scenery is code in `world.ts` or `templeWorld.ts`.
3. The island chart lists it (`roster.ts`), the report paints on its chart with the same axes (`paintingView.ts:46–48`), and its index is the `level` of the analytics (`runMetrics`).
4. `islands.test.ts` pins two maps with five landmarks and two walkable loops each and chases every boss between all landmarks; update it, raise `maps` and `landmarks` in `plan.json`, and the balance test will run every map.

### Add a character

1. Add a `characters` row: `model` (a `model3d` slot, rigged), `portrait` (a picture slot), `hp`, `speed`, `accelSeconds`, `brakeSeconds` and a first `weapon`.
2. If no file loads, the fallback is Jiling's for `hero-jiling` and Moyu's for any other slot, with longer flight feathers on Snowridge Temple (`makeHero`, `world.ts:29–32`; `snowHeroModel`, `models.ts:114`); a model of its own is a `defineModel` in `models.ts` and a branch there. The rings follow `moyu-pinion-right` on the bundled rig or `pinion-right` on the kit model.
3. To sell it, add an `unlocks` row of `kind` `character` with `{hp}` and `{speed}` in its description; it is locked until bought (`canSelectCharacter`, `state.ts:195–199`), and the chart sends the player to the case (`roster.ts:130–133`).
4. The balance test runs every character (`balance.test.ts:20`). Raise `characters` in `plan.json`; `unlocks.test.ts` pins the four purchases and their 456 crystals.

### Add an unlock

1. Add an `unlocks` row: `kind` `weapon`, `passive` or `character`, `target`, `price`, `icon` and descriptions with placeholders. It is listed in the Crystal Case (`crystalCase.ts`), bought with `buyUnlock` (`state.ts:185–194`), saved before the wallet is shown (`purchaseUnlock`, `session.ts:42–50`), and applies from the next run, which copies the owned unlocks at departure (`state.ts:213`).
2. `unlocks.test.ts` pins the prices and their total; the design's prices and the balance's crystals (`victoryCrystals`, `antsPerCrystal`) go with them.

### Change difficulty and check it with the balance tests

1. The levers are the `difficulties` multipliers, the `enemies` numbers, the `waves` rates and caps, the weapons and passives, the XP curve and the crystal yields in `rulesets`.
2. Run the tests in the template folder with Node's test runner, on a Node that runs TypeScript directly (Node 26): `node --test tests/*.test.ts`, or one file such as `node --test tests/balance.test.ts`.
3. `balance.test.ts` first plays a whole run with the skilled pilot and checks it wins and earns at least 48 crystals. Then the skilled and the novice pilots each play seeds 1–12 at Normal, spread evenly over the two islands and two swordsmen, to a real win or loss (`balance-runs.ts`), and one skilled run each at Light and Dense Ink on every island and swordsman. It asserts 9–12 skilled and 2–7 novice wins with more for the skilled pilot, a median duel of 8–35 s, a median end level of 18–30, at least 48 crystals, rising late pressure, the first level-up within 25 s of a win, wins between 420 and 465 s, and that Light Ink wins at least as often as Dense Ink, which wins at least once. It prints one `balance` line per pilot.
4. With `INKFEATHER_FULL_BALANCE=1` it plays every island, swordsman, difficulty and pilot on seeds 1–12, 288 runs in worker threads, with the same assertions per group at Normal and Light ≥ Normal ≥ Dense overall. Compare the printed lines with the design's *Acceptance* tables and update them with the new numbers.

### Replace a model, picture or sound

The five rings attach in the game. Keep them separate when changing the model. The [earlier Tripo P1 model](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L2637) and its local skin and clips are part of the previous edition only.

1. **Models.** All 21 `model3d` slots use the models built by `models.ts` or `templeModels.ts`. A `.glb` or `.gltf` placed in a slot replaces it, fitted to the slot's box. The two swordsmen and the nine foes are marked `rig: true` and receive `wing.act` with `attack`, `hit`, `die`, `idle` and `cheer`. Foes of a kind are drawn as instanced pages of the built-in model; once a slot holds a file, or its family slot does (`foe` for `foe-ant`), each foe of that kind becomes its own actor (`slotField.ts:28–30`, `:51–55`). On phones the built-in foes, the feathers and the lake's scenery use their simpler variants (`world.ts:42`, `:47`, `:197`).
2. To change a model in code, edit it in `models.ts` or `templeModels.ts`; parts are placed against each other with the kit (`.on`, `.beside`, `.sink`, `m.mirror`) and named. The kit's reference is the top of `kit/model3d.ts`.
3. **Pictures** are 48 `sprite2d` slots in `wing.game.json` and `slots.json`, with their files in `assets/`: JPEGs for the paper sheets, maps, portraits and cards, PNGs for the icons, the HUD and the ink atlas (`artUrl`, `data.ts:17–21`). `assets/style.jpg` is the style picture the art was drawn from; no slot uses it. The eight `egret7-` slots hold the official logos (see *The wow moment*); replace them only with official files.
4. **Sounds** are the 50 recipes of `sounds`, defined with `game.sfx.define` (`sound.ts:4–6`). Each of the 46 `audio_sfx` slots lists the recipes it replaces; a file in a slot replaces all of them. The glide's sustained `wind` is the engine's own loop, listed in `sfx-glide`.
5. **Music** is generated by the engine from `music` and the bosses' `score`; a file in the `theme-bgm` slot plays in its place.

### Add a control binding

1. Keys and buttons are read in `readControls` (`scenes/arena.ts:168–183`): `shift`, `pad:r1` and the right mouse button for the dash, `space` and `pad:a` held for the glide; movement is `game.keys.axis()`. Add a key to the matching `pressed` or `down` call.
2. The touch keys press `shift` and `space` (`arenaHud.ts:283–286`); a new touch key is another `wingKey` there.
3. Cards use `choiceView.ts:202–206`, menus `menuKeys` (`interface.ts:183–196`), the clean view `screens.ts:268`.
4. The controls are also written in the `arenaKeys`, `arenaPad`, `arenaTouch`, `dashKey`, `glideKey` and `padKey` strings, in `controls` of `wing.project.json` and `wing.game.json`, in `release.json`, the store pages and the design's *Play*; keep them in step.

## Quality it meets

| Check | Result |
| --- | --- |
| Rule tests | 120 pass in 28 files, run by `scripts/templates/check-template.mjs` on 2026-12-09; two `balance` lines, one per pilot |
| Full balance | With `INKFEATHER_FULL_BALANCE=1` the balance test adds a subtest for each of 24 configurations, 288 runs; the design records 144 passing tests and, of the 96 runs of each difficulty, 94 wins at Light Ink, 58 at Normal and 40 at Dense Ink, with the skilled pilot winning 45 of 48 at Normal and the novice 13 |
| Template standard | `release.json` complete in both languages, a drawn icon, a picture of play for its card, 89 strings in both languages, every slot used by the code and every drawn picture with a slot, no path of a machine, no wrong use of the engine's types |
| Wing's playtest (2026-12-09, last pass) | Readiness 18 of 18; the demo reached its end with no errors; pause holds the battle; the 16 models it drew checked without a problem. Wing's own phone check, two seconds counted just after the island opens on an 844×390 landscape viewport at 4× CPU slowdown, saw 39 fps while other work ran on the machine; run four more times the same day, comparing this version with the one before the last pass, it saw 60 fps every time. The check counts frames under a slowed CPU, so other work on the machine lowers it |
| Crowds (the design's measurements) | On an emulated phone (844×390, 4× CPU slowdown, the phone tier), standing at the peak of the tide from 6:05 with 299–300 foes and sampling 60 s that include the last boss's entrance, two rounds averaged 124.5 and 130.1 fps with a frame-time P95 of 16.3 and 15.6 ms, within the 18.5 ms target; the desktop picture at 6:30 stayed the same to the pixel. Fixed formations of 800 foes on desktop and 300 on a phone were drawn earlier. Physical phones and other GPUs are not measured |

What the tests check, file by file:

| Area | Files |
| --- | --- |
| Movement, dash and glide | `movement-survival.test.ts` (acceleration, the shore, hurt protection, the minutes and the three entrances), `wing-motion.test.ts` (two charges, serial recharge, invulnerable steps, the glide's height and length, landing recovery, saves mid-dash; the demo's menu walk) |
| Arts | `auto-sweep.test.ts`, `arts.test.ts` (darts, vortex, gust, Seventh Stroke, stacking, passives), `chain.test.ts`, `evolved-arts.test.ts`, `evolutions.test.ts`, `evolution-pilot.test.ts` |
| Foes, waves and bosses | `ink-hunt.test.ts` (hound, warden, archer, burst, envoy), `seven-tides.test.ts` (quotas, caps, held seats, the opening, a new enemy row), `three-bosses.test.ts` (entrances, moves, phases, reloads, a new boss row), `formation.test.ts` (seats, spacing, the siege), `islands.test.ts` (walls, paths, difficulties) |
| Growth, crystals and saves | `growth.test.ts`, `unlocks.test.ts`, `settlement.test.ts` (simultaneous deaths, replay after a save, failed saves, broken hands), `painting.test.ts`, `combo-ink.test.ts` |
| Presentation rules | `finale.test.ts` (when the finale starts, its 6.5 s, its reduced-motion form, boss entrance shots), `combat-feel.test.ts`, `battle-readability.test.ts`, `brush-presentation.test.ts`, `instance-rows.test.ts`, `land-pigment.test.ts`, `gallery-page.test.ts` |
| Content and balance | `template-content.test.ts` (Wing's tables, counts in `plan.json`, the store pages against `release.json`, new weapon and passive rows, card texts, the tutorial), `behavior-columns.test.ts`, `balance.test.ts` (with `balance-runs.ts`; also a replay of a whole run step by step) |

`store/screenshots.test.mjs` checks that both store pages show the screenshots `release.json` names, as 960×540 PNGs; it is not under `tests/` and Wing does not run it with the rule tests.

## New engine features it uses

These are the newer engine features the game relies on. Each entry names the file, the reason for using it and the numbers to change.

- **The head and neck are one stroke.** `head` in `src/moyu.ts` sweeps the neck along a curve with `sdfSweep` and melts the head and the root of the bill into it with `sdfUnion`, so no seam shows from the breast to the crown. For a thinner or more curved neck, change the list of radii and points; for a rounder outline, raise `resolution` and `triangles`, which also adds triangles.
- **One coat from white to ink.** In the same file `mantle` colours the body with the `gradient` of `sdfPattern`: paper white at the breast, ink below the waist. The heights `from` and `to` move the line between them.
- **The feathers are written.** `bristle` in `src/ink-surface.ts` is one press of a brush: a few hairs start together, part on the way and run dry one after another. `bristles` is the number of hairs, `part` how far they separate, `dry` where they begin to run dry and `spread` how wide the end opens.
- **Light and dark within one stroke.** `sheet` in `src/weaponView.ts` gives every vertex four colour numbers, the fourth being its opacity. A blade of light is therefore a single layer: a white core that turns to teal and ends in a line of ink. The tables `blade`, `wet`, `thread` and `swirl` list the colour and cover from one side to the other; edit a table for another edge.
- **Words with their own outline and shadow.** The status panels (`label` in `src/arenaHud.ts`) and the battle inscriptions (`src/battleNotices.ts`) use `stroke`, `strokeColor` and `shadow` of `game.text`. These are drawn into the same picture as the letters and take none of the few filters a frame may have, so the panels can be thin enough to show the battle. `stroke` is the width. An installed app draws the outline and leaves out the shadow, so rely on the outline for legibility.
- **The number stands out in a sentence.** `figures` in `src/interface.ts` sets the numbers of a sentence larger, bold and in another colour; in an upgrade such as "19 → 26" only the value after the arrow. The cards, the recipe book, the chart and the arts page use it. `grow` is the enlargement and `accent` the colour.
- **Any shape of screen is filled.** `src/main.ts` sets `fit: 'expand'`: the 960×540 picture is shown whole, a long phone shows more at both sides and a tablet more above and below. On a new page, draw the background out to the edges of `game.screen` with `backdrop` or `coverArt`, and put buttons that belong to an edge into an `edgeLayer`, which follows `game.safe` and stays clear of a notch. On a long phone `coverPainting` in `src/frontispiece.ts` continues the title picture with the same picture turned over.
- **Ink seeps in from the edge of the paper.** The dark sides at a boss's entrance are drawn by `src/bossPresentation.ts` with `beginLinearGradientFill`: one wash fades to nothing, the other leaves a faint tide line. `alpha` sets how dark they are and the two factors, 1.5 and 0.8, how far they reach.
- **Smooth slanted edges and curves.** The brush panels, the charge marks, the touch keys and the title's buttons set `graphics.smoothing = .5` before drawing. The number is the width over which an edge fades; a larger one is softer.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay3d` (`@egret/wing/runtime`) | stage, background, pause button, `setup`, `update` | `main.ts:14–51` |
| `defineModel` (Wing's kit), `wing.slot3d` | the swordsmen, foes, feather, rocks, bamboo, reeds, headlands and temple buildings, each the stand-in of a replaceable slot | `models.ts`, `templeModels.ts`; `world.ts:25–49`, `:195–222`; `templeWorld.ts:110–123` |
| `InstancedMesh3D` | crowds drawn in pages of 256 per material (`slotField.ts:93–125`), the ground ink (`groundInk.ts:79–95`), repeated scenery on phones (`world.ts:275–296`), strokes, telegraphs and rings (`weaponView.ts:177`, `threatView.ts:194`, `growthView.ts:47`) | as listed |
| `frustumIntersectsSphere`, `mat4Compose`, `quatFromEuler` | culling foes before they take an instance row, composing their matrices | `slotField.ts:59–64`, `:88–91` |
| `createGpuParticles3D` | ink flowers at kills and the glints of feathers and crystals | `inkFlowers.ts:43–48`, `:89–92` |
| `createTrail3D` | the trails of the blade tip and the two wing tips in dashes and glides | `wingMotionView.ts:59–72` |
| `renderer.postProcess` (bloom, levels, SSAO, threshold, saturation), an emissive material | bloom by quality tier; the finale's lower threshold and the glowing 7 | `arenaQuality.ts:51–55`; `skyFinale.ts:58–60`, `:71–75` |
| `game.look`, `worldLook` | paper-white light and fog; the kit's grade with bloom, occlusion, vignette, saturation and contrast | `world.ts:303–305`; `templeWorld.ts:70–74` |
| `createHeightField3D`, `createTerrain3D` | the lake's shore and the temple's terraces, with chunked levels of detail (one chunk at one level on phones), vertex colour from `groundWash` and the painted paper | `world.ts:74–97`; `templeWorld.ts:77–95`; `terrainPaper.ts` |
| `createWater3D`, `renderReflection` | the ink lake with ripples and a planar reflection of the bamboo, its size and interval set by the quality tier (every 24 frames on phones) | `world.ts:103–119`, `:320–335` |
| `game.follow`, the camera | the follow camera, its pan towards the nearest boss, entrance shots, and the finale's lift | `scenes/arena.ts:33–41`, `:229–262`; `skyFinale.ts:15–19`, `:44–47` |
| `game.app.setQuality`, `renderer.resizeToDisplaySize`, shadows | device quality tiers changed by measured frame time: pixel ratio, shadows, bloom, water | `arenaQuality.ts:17–93`; `combatFeel.ts:59–75` |
| `game.shake`, `game.hitStop`, `game.timeScale`, `game.flash`, `game.burst` | impact, slow motion, the last flash, small bursts of ink and light | `combatView.ts:53–57`; `scenes/arena.ts:142`, `:263–281`; `threatView.ts`, `weaponView.ts`, `wingMotionView.ts:120–133` |
| `createBitmapText`, `browser.createGlyphFont`, `projectToViewport3D` | the floating damage numbers | `damageInk.ts:18–21`, `:51–54` |
| `browser.textureFromCanvas`, `Bitmap`, `loadTexture3D`, `browser.loadTexture` | the logos at screen density, the painting, the ink atlas and the painted ground | `brand.ts:31–33`; `paintingView.ts:13`, `:149–155`; `groundInk.ts:72`; `terrainPaper.ts:9` |
| `createGeometry3D`, `createUnlitMaterial3D`, `createStandardMaterial3D`, `Mesh3D` | the brand quads, ridges, mist, ripples, shadows and strokes | `skyFinale.ts:52–66`; `paintedHeadlands.ts`; `world.ts:179–186` |
| `game.sfx`, `game.music` | 50 recipes from `sounds`, the wind loop, generated scores and their intensity | `sound.ts`; `wingMotionView.ts:139–143`; `bossPresentation.ts:53–74` |
| `game.touchStick`, `game.touchButton`, `game.hints`, `game.keys`, `game.pointer` | touch controls, the lesson bar, keys, pad and the right mouse button | `arenaHud.ts:263–292`; `scenes/arena.ts:168–183` |
| `wing.scenes`, `wing.progress`, `wing.pause`, `wing.ui`, `game.show` | seven screens; the versioned save; the pause menu's save item; theme, buttons and toasts; Wing's cards laid out by the game | `scenes/`; `session.ts:13–34`; `scenes/arena.ts:67–72`; `main.ts:19`; `shellLayout.ts` |
| `wing.table`, `wing.tune`, `wing.text`, `wing.language`, `wing.asset` | tables, sliders, two languages, replaceable pictures | `data.ts`; `combatView.ts:20`; everywhere |
| `wing.act`, `wing.tag` | actions of the swordsman and replaced models; the tagged swordsman | `combatView.ts:65–84`; `slotField.ts:73`, `:158`; `scenes/arena.ts:29`, `:141` |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay`, `wing.settings`, `wing.credits` | `level_start`, `level_win`/`level_lose`, `wave_start`, `tutorial_step`, `tutorial_complete`, `upgrade`, `purchase`; `hit`, `miss`, `milestone`, `win`, `fail`; per-frame values; the demo; reduced motion; the credits | `session.ts`; `scenes/arena.ts:297–337`; `main.ts:42–49`; `autoplay.ts` |

## Credits

The `credits` table credits design, code, art and music to the AI of the Egret Wing studio (OpenAI Codex), the engine to Egret Engine 7 and the studio to Egret Wing; a creator who clones the game can put their own name there. The logos in `assets/brand/` are the official Egret Engine 7 marks, used unchanged.
