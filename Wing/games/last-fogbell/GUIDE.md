# The Last Fogbell · Egret Wing template

**From the quay to the last cage**

The brass Egret Engine 7 plate marks the port. Take the punched ticket to begin a shift. When the lamp warns of movement, sweep the right stick toward the approaching guard. Find the eyes and keep the beam on them before you try the drawer again. In the bag, amber corners show the first free space the selected cargo will use. The short gold extension on the load gauge is its added weight. A red end stop warns of overload.

In the last four seconds, a cleared path within three metres of the boarding ring gives you one more choice. Tap **Grab cable** to be pulled in. A heavy load travels more slowly. You still need any required fare and clearance, and you must reach the ring in time.

Follow the lights to the training drawer, search it and pack a gear tooth. Marking a target highlights the upper-left bearing panel and keeps the right thumb area clear.

The Last Fogbell (雾钟末班) is a landscape top-down 3D solo extraction shooter. The player is Foldlamp, a salvager who sails from a hideout into a clockwork city drowned in fog, searches drawers, lockers, strongboxes and fallen guards for parts, packs them into a bag limited by cells and grams, and must step into the light column of a ferry before the shift ends. A ferry that is boarded brings the bag home; a salvager who falls or misses the last ferry keeps only the one item buckled into the secure pocket. At home the parts build the workbench, the guns, the armour and the bag, open the next district, and finally the Mother Pendulum, carried on the back of the foundry's Timekeeper, restarts the clock. Counted from the files: 1 salvager, 3 districts (shifts of 540, 630 and 720 seconds), 12 ferries (4 per district: 6 free, 3 that take a Spindle Key and 3 paid in Lamp Cells or Brass Teeth), 3 guns, 6 enemy kinds (45 guards placed across the three districts), 10 kinds of loot, 5 kinds of container (60 placed), 8 upgrades, 11 content tables with 255 strings in two languages, 9 tuning sliders, 130 asset slots (49 code model slots, 42 pictures, 32 sounds, 7 scores), and the 13 systems and 8 milestones of `plan.json`. The stage is 960×540 landscape and plays with keyboard and mouse, gamepad, or two touch sticks.

## The wow moment

The brief in `wing.project.json` names the moment and asks for it to be seen in the demo: the flashlight's beam cuts through the thick fog, the fog it touches rolls, and the eyes of distant guards light up in the fog; in the last 10 seconds before a ferry leaves, the great bell of the clock tower strikes, every clockwork guard in the city surges toward the exit, and the instant the player runs into the extraction light the camera pulls back and time slows; on the results, the loot brought home drops into the bag's cells one piece at a time.

- **The beam in the fog.** Foldlamp's lamp is a real spot light that casts shadows, aimed with the player and set inside a volumetric fog. A low fog bank covers the paving and clears only where the cone falls, cell by cell of the street; where the beam sweeps, curls of mist lift, roll sideways and fold back into the fog within 0.8 s. A guard outside the beam is hidden by the fog; at up to 20 m with a clear line, only its two red eyes show, and its body comes out of the fog inside 5.5 m or inside the beam. The guard nearest the beam's axis is the lit threat: a ring marks its feet and the crosshair reads its name.
- **The last bell.** When an open ferry has 10 s left, the tower strikes at 10, 6 and 2 s; its hammer swings, ten brass ticks around the ferry go out one per second, a green boarding light rises over the pad, and every living guard drops what it was doing and walks to its own point around that ferry. Their eyes show from 25 m. Boarding is allowed only in the last 4 s, inside the ferry's radius.
- **The lift.** On boarding the rules settle the sortie; the view then runs 1.2 s of real time at 0.28× game speed while the camera rises and draws back, Foldlamp and the ferry are lifted 1.25 units, and the guards still finish their last half step toward the light.
- **The manifest.** On the results the kept items drop into the cells they held in the bag, one every 0.18 s, each with a drop sound pitched by its weight; the secure-pocket item comes last in a cell of its own.

| Piece | Where and when |
| --- | --- |
| The lamp | `dockWeather` (`src/dockfx.ts`): `createVolumetricFog3D` at the `fogDensity` slider (0.036) and `createSpotLight3D` at `lampIntensity` (28), range `lightRange` (18 m) and the half of `lightAngle` (36°), `castShadow: true`; every frame its `update` places it at Foldlamp's hand and aims it along the facing, with an additive beam mesh beside it. The halo at the glass, the lit fog that thins out along the beam and the light where it lands are drawn by `shine` in `street.ts` |
| The fog that clears | `streetFogBank` (`src/fogBank.ts`): a density texture whose samples belong to paving coordinates, so walking or turning cannot drag the cleared patch along; its `update` clears the cells inside the cone, and `localClearance` (`src/sim/mist.ts`) lets them refill over `mistRefill` (0.8 s) |
| The rolling mist | `mistCurl` (`src/sim/mist.ts`): each curl crosses, rises, tilts and fades over `mistRefill`, stronger for a faster sweep; `dockWeather` spawns pairs of curls along the beam's edges and moves them |
| The eyes | `fogSight` (`src/sim/fogSight.ts`) reads `eyeRange` (20), `rallyEyeRange` (25), `nearBody` (5.5) and `fadeMeters` (2.5) from `streetRules`. `createStreet` (`src/street.ts`) fades each guard through its own copy of its materials (`showGuard`), and draws two red eye pools and two alarm cores at the kind's `eyeHeight` and `eyeFront`, wider and brighter when only the eyes show or the guard is rallying; `shine` adds the red halo around them and its reflection on the deck; a wall between hides both |
| The lit threat | `fight` (`src/rules.ts`) picks the living, visible guard inside the cone and range closest to the axis as `litThreatId`; the lock ring, drawn by `update` in `street.ts`, pulses while it winds up; `updateReadout` (`src/scenes/mission.ts`) names it |
| The bell | `tick` (`rules.ts`): `rallyExitId` is set when the open ferry's `end` is within `bellSeconds` (10); a `bell` event at the phases 10, 6 and 2, placed at the map's `tower` wall |
| The rally | `guardStep` (`src/sim/guards.ts`): with a rally ferry every living guard switches to `rally`, cancels its windup and walks to a point 3 m around the ferry (index × 2.4 rad), or to the ferry itself if that point is blocked. When the ferry leaves, rallying guards turn to `search` at the spot they reached |
| Bell, hammer and ticks | `createStreetAudio` (`src/sound.ts`) plays the bell from a long-range positional source at the tower (reference distance 20, up to 190): the `sfx-bell` slot's file, else the packaged `assets/sfx-bell.wav`, with a synthesized bronze bell until a file has loaded; the `bell` score replaces the street music (`mission.ts`); in `street.ts` the `clock-hammer` model swings 47° and settles, ten dial ticks circle the ferry and the green boarding light shows over it |
| The framing | `streetFraming` (`src/sim/framing.ts`): within 18 m of the rally ferry the camera blends over 0.6 s to frame the ferry, Foldlamp and every visible rallying guard within 24 m of it, rising from 13 to up to 26 units, the field of view opening from 53° to 56° |
| Boarding | `tick` (`rules.ts`): inside `radius` (2.4) of the open ferry with no more than `boardSeconds` (4) left, `settle` (`src/sim/settlement.ts`) pays a fare if any and emits `win`; the `lift` sound and the `cheer` clip follow (`effect` in `street.ts`) |
| The lift | `landingCue` (`src/sim/presentation.ts`) gives `lift` (eased over `liftSeconds`, 1.2) and `speed` (`liftSpeed`, 0.28); the mission scene sets `g.timeScale` to it and updates the street with real seconds × speed (`update` in `scenes/mission.ts`); `streetFraming` adds `lift × 8` to the height and `lift × 4` to the distance; Foldlamp and the ferry rise by `lift × 1.25`; rallying guards keep walking at the slowed speed |
| The manifest | `settle` keeps the bag (on a win) and the insured item as `lastManifest`; `manifestLayout` (`src/sim/manifest.ts`) places each item at its own column and row, the secure pocket after all regular cells; the `manifest` scene (`src/scenes/screens.ts`) drops each tile 34 px into place with `cargoCue`, one every `manifestInterval` (0.18 s), with a glint and the `cargoDrop` sound |
| Reported | `remainingSeconds`, `litThreatId`, `guardAlert`, `openExitId`, `rallyExitId`, `lastRecoveredGrams` and `outcome` through `wing.state` (`report` in `src/state.ts`) |

**Reduced motion.** With `game.reducedMotion`, the lift is left out (the cue ends at once at normal speed), the framing does not widen at the bell, the hammer does not swing, the pickups fly in 0.12 s, the manifest tiles appear in place without falling or glinting, the lamps and the boarding light do not pulse, shots, hits and the bell do not flash, and shakes and the hit stop are not played. The beam, the eyes, the bell and the dial ticks stay.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `demoInput` (`src/autoplay.ts`) drives the same `Input` as a player, and `demoSpeed` sets how many rule steps run per real second: 3× for the first 3.1 s (two sweeps of the lamp, captured as moments), 1× while the first drawer is opened, 20× in the first 12 s and while the fare page is open, 3× while the first ferry is watched and 1.4× from its bell, and 2200× otherwise; later sorties run at 2400×. On the first sortie `demoWatchGate` watches the Tidecut Quay's `berthWatch` ferry, the Scale Lift, from 4 s before its bell: the Cup Hound `cup-2` changes watch from its far post, the lamp turns to the nearest visible guard across the ferry, to the hound between 12 and 8 s before departure, back across, and to the ferry in the last 4 s; automatic fire is switched off so the guards stay in sight, and Foldlamp steps into the light in the last 4 s. `captureDemoBeat` records the sweeps, the posts, the strike, the closing seconds, the lift and the cargo. The demo saves to its own slot, `demonstration`, and carries on through the workbench, the arcade and the foundry to the pendulum.

## Play and clone

Tap the stub of the *Begin shift* ticket. Your first shift starts with nine minutes on the clock. Follow the arrow to a drawer and wait for the lower-right key to read *Search* before tapping it.

| Action | Touch | Keyboard and mouse | Gamepad |
| --- | --- | --- | --- |
| Move | left stick | WASD or arrow keys | left stick |
| Aim | right stick | point the mouse at the ground | right stick |
| Fire | *Fire*, or in manual mode the right stick pushed past 0.84 | left button, J | RT |
| Single or automatic | *Auto* | V | RB |
| Roll | *Roll* | Space | B |
| Crouch | *Crouch* | C | left stick press |
| Reload | *Reload* | R | X |
| Search, take, board, pay | the primary key at the bottom right, named by the context | E | A |
| Secure pocket, use | from the bag page | I insure, F use | from the bag page |
| Mark bench salvage to follow | *Mark bench salvage* | N | |
| Bag, ferry chart | *Pack*, *Map* | Tab, M | Y, Select |
| In the bag | tap a cell | arrows, Enter or E, R rotate, Delete drop, F use | d-pad, A, LB rotate, X use, RT pocket, L3 drop, B close |
| Pause | the button at the top right | Esc | Start |

The title is Foldlamp on the lit quay at night, with the game's name and the first goal. Its primary key, *Begin shift*, starts the first sortie on the quay, or with a save *Continue* returns to the saved sortie or to home; walking off the title does the same. With a save, *New run* asks first and then starts again from an empty warehouse. Wing's *Settings* and *Credits* sit in the title's front row. Home is the hideout: the warehouse, the workbench, the district chart and the supplies to carry out. A sortie runs until the district's shift ends; its ferries open one after another near the end of the shift, and the chart page (M) lists each ferry's window, fare and distance.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. Its `wing.project.json` carries `"exampleOf": "shooter3d"`, and it is the first template of that skeleton. A new 3D game whose leading kind is shooter starts from `shooter3d` (`SKELETON_OF_3D` in Wing's `server/game-studio.mjs`), and `copyTemplateExample` then gives Wing's agent this template's `src/`, `tests/`, the design, `plan.json`, `tables.json`, `release.json` and this guide as the worked example.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay3d` on 960×540, with `fit: 'expand'` to fill every screen, `pixelRatio: 'screen'` to draw words at the pixels they are shown with, `placeEdges` as its `arrange`, and the pause button at the top right; once: `bindTuning`, `loadData`, a fresh state, `wing.progress.configure({version: 1})`; then, on every setup (Wing runs it again for each change of screen and of language), the title face for the language (`useLanguage`), the sounds, `ticketTheme`, Wing's shell sheets, the pause item *Save and return to dock*, the screens and `mission`, and `title`. Every frame: `wing.scenes.step` and `wing.state` with `report()`, `phase`, `scene`, `outcome`, `shiftOutcome` and `voyageOutcome` |
| `src/stage.ts` | `W`, `H` (960, 540) |
| `src/edges.ts` | What belongs to the edges: `corner` (a layer in one corner of the safe area), `coverWindow` (a picture over the whole window), `windowPaint` (a plate painted again for each shape of the window), `spare` and `shift` (how far the safe area reaches past the design), `onWindow`; and `place`, which turns a point of the world into design coordinates with `projectToViewport3D` |
| `src/sim/catalog.ts` | `catalog`: the export's inline boot payload, Wing's `boot.json`, or the packaged `tables.json` and `tuning.json` in Node; `feel` (a slider's value), `bindTuning` (`wing.tune` and `wing.onTune`) |
| `src/data.ts` | `content` (the rows of every table, the current district and gun), `loadData` (each table through `wing.table`), `lootKind`, `containerKind`, `enemyKind`, `useDistrictKit` |
| `src/state.ts` | `Spot`, `Item`, `Crate`, `Guard`, `Input`, `SimEvent`, `Receipt`; `createState`, the single serializable `state`; `report` |
| `src/rules.ts` | `FIXED_STEP` (1/30 s); `startRun`, `restoreSave`, `step` (edges kept between display frames), and inside it `tick`: the clock, the ferry and the bell, `move`, `fight`, fares, `packing`, guards, defeat and boarding |
| `src/persistence.ts` | `checkpoint` and `resumeSession` through `wing.progress`, slot `auto` (`demonstration` in the demo) |
| `src/sim/geometry.ts` | `distance`, `angleTo`, `free`, `wallDistance`, `visible`, `slide`, `walkingDistance`, `pathDirection`, `shotRay`, `firingPoint`; `setStreetQueries` lets the engine's queries replace the pure geometry in play |
| `src/sim/guards.ts` | `hear` (noise radius × the kind's `hearing`, halved through walls), `guardStep`: patrol, investigate, search, engage, call, flank, the rally, windups and strikes, the Quill Tripod's retreat, the Gear Mite's flank, the Timekeeper's pulse and inspection pauses |
| `src/sim/strikes.ts` | `strikeOutline` (the warning fan), `strikeReaches`, `damagePlayer` (armour and the roll's immune frames) |
| `src/sim/packing.ts` | `makeCrate` (rolled contents), `pocketDenial`, `nearest`, `interrupt`, `packing`: search, take, arrange, rotate, drop, the secure pocket, using rounds and wraps |
| `src/sim/cargo.ts` | `fits`, `placeFirst`, `cargoWeight`; `stageCargo`, `unstageCargo`, `stagingDenial` for supplies carried out |
| `src/sim/ferries.ts` | `timetable`, `currentFerry`, `atFareDesk`, `authorize`, `payFare`, `validateFare`, `boardSeconds`, `bellSeconds`, `reachableFerry`, the guide targets (`guideTarget`, `introDrawer`, `northSalvage`) |
| `src/sim/settlement.ts` | `settle`: one receipt per sortie, wins and losses, kept items, warehouse delta, routes |
| `src/sim/manifest.ts` | `manifestLayout`: where each kept item lands on the results |
| `src/sim/workbench.ts` | `planStatus`, `installPlan`, `equipment`, `updateRoutes`, `selectFieldKit`, `installHeart`, `benchToInspect` |
| `src/sim/pendulum.ts` | `equipPendulum` (the Mother Pendulum buckled on the Timekeeper's back), `approachingClasp`, `canUnhook`, `releaseClasp`, `weightSource` |
| `src/sim/controls.ts` | `readControls`: keys, sticks and mouse into one `Input`; `AIM_TRIGGER` (0.84); the north-offer key's area |
| `src/sim/fogSight.ts`, `src/sim/mist.ts`, `src/sim/framing.ts`, `src/sim/presentation.ts` | What the fog shows; the mist curl and refill; the camera's framing; the lift and manifest cues. Pure functions, tested in Node |
| `src/street.ts` | `createStreet`: the district in 3D (paving, walls and landmarks, lamps, ferries, containers, guards, the player and gun), the eyes, decals, ragdolls, shells, tracers, the camera; `update`, `effect`, `aimAt`; also the title's backdrop |
| `src/dockfx.ts` | `dockWeather` (volumetric fog, the lamp, the beam, mist curls), `freeDistance`, `poolGeometry` |
| `src/fogBank.ts` | `streetFogBank`: the low fog that the lamp clears |
| `src/nativeStreet.ts` | `connectStreetQueries`: a physics world of the walls, a navigation mesh, character motors and ray casts handed to `sim/geometry.ts` while a district is on screen |
| `src/softLight.ts` | `softLights`: halos, pools of light and reflections on the wet deck, the whole street in one draw |
| `src/rainGear.ts`, `src/softGear.ts` | Foldlamp: `makeFoldlamp` builds the body, the lamp and the pack and poses them; `softGear.ts` is what is soft, the hood `putOnHood`, the scarf `windScarf` with its loose ends `scarfTails`, the straps `buckleStraps`, and the materials `oilskin` and `woollen` |
| `src/softGearCut.ts`, `src/softGearMesh.ts` | The cut of the soft gear, its points, thickness, colours and how fine the mesh is; and the meshes made of it beforehand, written by `tests/soft-gear-mesh.mjs` |
| `src/patrolArt.ts`, `src/bellSpire.ts`, `src/quayForm.ts` | The moving parts of the guards and their poses (`makeWatch`); the clock tower; the shells, joints and piping several models share |
| `src/models.ts` | The quay's models built with the kit: the bodies of four guards, paving, walls, landmarks, ferries, containers, markings, the Needle Driver |
| `src/marketModels.ts` | The arcade's and foundry's models: Mantle Guard, Inverted Timekeeper, the Mother Pendulum, two guns, paving, eight landmarks |
| `src/clockBench.ts` | `drawClockBench`: the inspection bench of the finale, with the pendulum and rod |
| `src/sound.ts` | `installSounds` (the recipes through `game.sfx.define`), `playScore` (local WAV files with scene fades), `createStreetAudio` (a 3D listener on Foldlamp and positional sources) |
| `src/autoplay.ts` | The demo and test policy (`demoInput`, the bot), `demoSpeed`, `demoWatchGate`, `captureDemoBeat`, `demoKit`, `voyageOutcome` |
| `src/scenes/screens.ts` | Registers `title`, `manifest`, `end`, `home`, `supplies` and `finale` |
| `src/scenes/workshop.ts` | Registers `workbench` (blueprints) and `prepare` (district and gun) |
| `src/scenes/mission.ts` | Registers `mission`: the HUD, keys, sticks and mouse, the fixed steps from real time, effects, saves, analytics and the lift |
| `src/scenes/pack.ts` | `notebook`: the bag page (grid, pocket, rotate, drop, use) and the ferry chart page |
| `src/scenes/sticks.ts` | `glassControls`: the two touch sticks and the mouse |
| `src/scenes/field.ts`, `src/scenes/boarding-pass.ts` | `fieldMarks`: the name, distance and direction of a guard, kept clear of the panels; `boardingPass` and `harborMark`: the ticket button and the badge of the title |
| `src/scenes/paper.ts`, `theme.ts`, `shell.ts` | Drawing helpers and pictures by slot (`art`, `pic` with `cover` for maps and paintings, `cargoPic` for square cargo pictures turned with the piece, `label` with the title face of the language, `outlined` for words over the picture, `figures`, `numbers` and `change` for a line with its figures brought out, `grid`, `cargoCard` and `pouch` for the cells of the bag); `ticketTheme`; Wing's pause, settings and credits sheets styled and fitted (each setup wraps the `show` Wing hands it, so a sheet is laid out once), the pause key's `hud-pause` picture |
| `src/kit/model3d.ts` | Wing's model kit: `defineModel`, `ModelBuilder`, `ModelKind`, `worldLook`. It is Wing's, copied into the project; the top of the file is its reference |

`game.mjs` only imports `src/main.ts`. `types/` holds the engine's declarations. Below, modules are named by path from `src/`.

**Screens.** `title` leads to `mission` (a new game's first sortie, or a saved one) or to `home`. `home` is the hideout; from it `prepare` chooses the district and the gun, `supplies` stages items to carry out, and `workbench` installs blueprints. `mission` is the district. A win goes through the lift to `manifest`, a loss to `end` (the loss ticket, the same scene with the lost cargo and the secured item); both lead home or straight back out. With a pendulum in the warehouse and not yet installed, home leads to `finale`, where it is fitted to the clock bench.

**State and rules.** All data lives in `state`, one object: the sortie (position, stance, gun, magazine, guards, crates, bag, pocket, ferry, rally) and the ledger that survives every sortie (warehouse, stock items, installed upgrades, unlocked districts, district wins, the pendulum, records, the last receipt). `startRun` keeps the ledger and rebuilds the rest from the district's rows and a seed. Every input, the demo and the tests go through `step(state, input)`, which runs `tick` at 1/30 s and returns events; the street, the HUD and the sounds only read the state and the events. In play `connectStreetQueries` gives the rules the engine's character motor, navigation mesh and ray casts; in Node the same calls fall back to the pure geometry of the same walls, so the tests import the rules directly.

**Saves.** `checkpoint` writes the whole state to slot `auto` when a container is opened, an item is taken or packed, a fare is paid, a ferry docks, the bell strikes, the sortie ends, every 5 s of play, when the page is hidden and from *Save and return to dock*. `restoreSave` accepts only a complete snapshot of the current shape whose district and gun exist in the tables.

**Interface.** `ticketTheme` in `scenes/theme.ts` is given to `wing.ui.theme`; its colours are taken from Leadtide's work tickets. Titles take SimSun in Chinese and Times New Roman in English (`useLanguage` in `scenes/paper.ts`), other text Microsoft YaHei; each is a CSS family list that goes on to the faces of other systems and the browser's serif or sans face, so a phone without them still shows a face of the same kind.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xff942f` / `0x251b11` |
| `secondary` / `onSecondary` | `0x1f3c57` / `0xf0f6ec` |
| `danger` / `onDanger` | `0xa83931` / `0xfff5e9` |
| `surface` / `onSurface` / `muted` | `0x0b192b` / `0xf8f2dc` / `0xc1ddec` |
| `font` | display 46, title 32, body 24, caption 21 |
| `radius`, `height` | 4; primary buttons 90, secondary buttons 76, text keys 76 |

## Systems

| System (`plan.json`) | What it does | Where | Checked by |
| --- | --- | --- | --- |
| Sortie and resume (出勤与续航) | A timed district; pause; resume on the same street and shift | `rules.ts` (`startRun`, `tick`, `restoreSave`), `persistence.ts`, `scenes/mission.ts` | `clock.test.ts`, `ferry.test.ts`, `foundry.test.ts`, `loadout.test.ts` |
| Walking and rolling (行走与翻滚) | Move and aim apart; crouch quiets steps; a roll dodges one strike | `move` in `rules.ts`, `nativeStreet.ts`, `sim/strikes.ts`, `sim/controls.ts` | `movement.test.ts`, `controls.test.ts` |
| Reading by lamplight (灯下辨位) | The beam, the rolling fog, the eyes, the lit threat | `fight` in `rules.ts`, `dockfx.ts`, `fogBank.ts`, `sim/mist.ts`, `sim/fogSight.ts`, `street.ts` | `lamp.test.ts`, `combat.test.ts`, `watch.test.ts` |
| Guns and firefights (枪械与交火) | Three guns, manual or automatic fire, reload, cover, knockback | `fight` in `rules.ts`, `shotRay` in `sim/geometry.ts` | `combat.test.ts` |
| Street alert (街巷警戒) | Patrol, listen, search, call and flank | `sim/guards.ts`, `sim/strikes.ts` | `alert.test.ts`, `watch.test.ts` |
| Searching and packing (搜查与装袋) | Open containers and husks; cells, rotation and grams | `sim/packing.ts`, `sim/cargo.ts`, `scenes/pack.ts` | `packing.test.ts`, `cargo-grid.test.ts`, `loadout.test.ts` |
| Insurance (保险保全) | One item in the secure pocket survives a loss | `sim/packing.ts`, `settle` | `insurance.test.ts` |
| Ferry shifts (渡口轮班) | Four ferries per district in turn; free, key or paid | `sim/ferries.ts`, the chart page in `scenes/pack.ts` | `ferry.test.ts`, `foundry.test.ts` |
| The last-bell rally (末钟集结) | In the last 10 s the bell calls every guard to the ferry | `tick` in `rules.ts`, `guardStep` in `sim/guards.ts`, `street.ts`, `sim/framing.ts` | `rally.test.ts`, `watch.test.ts`, `demo.test.ts` |
| Return and settlement (归舱交割) | One receipt per sortie; the manifest drops into its cells | `sim/settlement.ts`, `sim/manifest.ts`, `sim/presentation.ts`, the `manifest` scene | `settlement.test.ts`, `presentation.test.ts` |
| Bench upgrades (工台改造) | Eight blueprints for bench, guns, armour and bag | `sim/workbench.ts`, `scenes/workshop.ts` | `workbench.test.ts` |
| District access (城区通航) | The arcade and the foundry open by bench level and a win | `updateRoutes` in `sim/workbench.ts` | `workbench.test.ts`, `clock.test.ts` |
| Restarting the pendulum (母摆复鸣) | Unhook or recover the Mother Pendulum and fit it at home | `sim/pendulum.ts`, `installHeart`, the `finale` scene, `clockBench.ts` | `foundry.test.ts`, `balance.test.ts` |

Each system names a value of `wing.state` that Wing watches in its playtests: `remainingSeconds`, `stance`, `litThreatId`, `magazineRounds`, `guardAlert`, `carriedGrams`, `insuredItemId`, `openExitId`, `rallyExitId`, `lastRecoveredGrams`, `installedUpgradeCount`, `accessibleDistrictCount` and `heartInstalled`. `demo.test.ts` plays the demo's policy, `balance.test.ts` plays the districts by seed, `catalog.test.ts` checks the tables, and `art-profile.test.ts` the picture slots, their packaged files and their formats.

## Content as data

`tables.json` holds eleven tables; each row is read through `wing.table` in `loadData` (`data.ts`), so Wing's table editor can change them. `tuning.json` holds nine sliders read through `feel` (`sim/catalog.ts`).

| Table | Rows | Columns | Read by |
| --- | --- | --- | --- |
| `salvagers` | 1: Foldlamp | `hp` 100; `walk` 4.2, `crouch` 1.8, `accel`, `brake`, `radius`; `roll` 2.7 m in `rollSeconds` 0.42, `rollCooldown` 2.8, immune from `immuneStart` 0.08 to `immuneEnd` 0.28 s; `lightRange` 18, `lightAngle` 36; the bag `cols` 4 × `rows` 3 and `capacity` 8000 g; `interactRange`; `stepMeters` and the noise radii `stepNoise` 9, `crouchNoise` 3, `rollNoise` 11; `supply` 24 rounds, `reserveLimit` 72; `cardArt`, `model` | `rules.ts`, `state.ts`, `sim/packing.ts`, `sim/strikes.ts`, `sim/workbench.ts`, `street.ts` |
| `maps` | 3: Tidecut Quay, Bentneedle Arcade, Pendulum Foundry | `seconds` (540, 630, 720), `spawn`, `bounds`; `walls` (21, 17, 8 boxes with a `kind` that picks the landmark model; one `tower` holds the bell); `crates` (20 each, with `guaranteed` items); `patrols` (11, 16, 18 guards with a `kind` and a `route`); `sideDoors` (flank points); `streets` (the brass route rails); `requireUpgrade`, `requireWin`; the quay's `berthWatch` and `lamps`; `clockWindow` (the chart's clock), `cardArt`, `model` (the paving) | `rules.ts`, `street.ts`, `nativeStreet.ts`, `sim/guards.ts`, `sim/workbench.ts`, `scenes/screens.ts`, `autoplay.ts` |
| `exits` | 12 ferries | `district`, `shift` 1–4, `x`, `z`, `radius` 2.4; the window `start`–`end` in seconds of the shift (15 s each on the quay from 480, 30 s on the arcade from 510, 45 s on the foundry from 540); `fee` (empty, `key`, `cell` or `teeth`) and `quantity` | `sim/ferries.ts`, `rules.ts`, `street.ts`, `scenes/pack.ts` |
| `weapons` | 3: Needle Driver, Reed Shuttle, Index Cannon | `damage` (22, 15, 48), `interval`, `clip` (8, 16, 5), `reload`, `range` (20, 18, 28), `noise`, `shotSound`, `cardArt`, `model` | `fight` in `rules.ts`, `sound.ts`, `street.ts`, `sim/workbench.ts` |
| `enemies` | 6: Tick Warden, Cup Hound, Quill Tripod, Gear Mite, Mantle Guard, Inverted Timekeeper | `hp`, `speed`, `sight`, `fov`, `hearing`, `damage`, `range`, `windup`, `cooldown`, `knockback`, `eyeHeight`, `eyeFront`, `model`; per kind: `listenPause` and `stepSound` (hound), `retreatDistance` and `aimWidth` (tripod), `flankDistance` and `salvageCount` (mite), `salvage` and `strikeArc` (mantle, Timekeeper), `pulseEvery`, `pulseRange`, `pulseDamage`, `pulseTell`, `rearCargo`, `rearArc`, `inspectionPause` (Timekeeper) | `sim/guards.ts`, `sim/strikes.ts`, `sim/pendulum.ts`, `rules.ts`, `street.ts`, `sound.ts` |
| `loot` | 10: Brass Teeth, Coil Spring, Blued Shell, Oilcloth, Lamp Cell, Needle Case, Dry Wrap, Lunar Lens, Spindle Key, Mother Pendulum | `w`, `h` (cells), `grams`, `cardArt`; `rounds` (Needle Case, 12), `healing` and `useSeconds` (Dry Wrap, 35 in 2 s) | `sim/packing.ts`, `sim/cargo.ts`, `scenes/pack.ts`, `scenes/screens.ts` |
| `containers` | 5: drawer, locker, husk, fallen, strongbox | `seconds` to search, `min`–`max` items, `weights` by loot id | `makeCrate` in `sim/packing.ts` |
| `upgrades` | 8: two bench levels, two gun blueprints, two armour, two bag | `group`, `requires`, `cost` (loot id → count), and the effect: `bench`, `weapon`, `armor`, or `cols`, `rows`, `capacity`; `cardArt` | `sim/workbench.ts`, `scenes/workshop.ts` |
| `streetRules` | 1: `standard` | `callInterval` 8, `callRange` 16; `nearSight`, `nearNoticeRange`, `nearNotice`, `walkNotice` 0.65, `crouchNotice` 1.3; `occludedHearing` 0.5; `searchSeconds`, `patrolFactor`, `searchFactor`, `lostSightSeconds`; `hitRadius`, `searchNoise`, `triggerDegrees` 6, `drySeconds`; `eyeRange`, `rallyEyeRange`, `nearBody`, `fadeMeters` | `sim/guards.ts`, `rules.ts`, `sim/fogSight.ts`, `sim/geometry.ts` |
| `strings` | 255 | `id`, `zh`, `en` | `wing.text` everywhere |
| `credits` | 1: the makers, in Chinese with `roleEn` and `nameEn` in English | `role`, `name`, `roleEn`, `nameEn` | Wing's credits sheet, in the player's language |

| Slider (`tuning.json`) | Value | Read by |
| --- | --- | --- |
| `fogDensity`, `lampIntensity` | 0.036, 28 | `dockWeather` |
| `hurtShake` | 0.12 | the `hurt` effect in `street.ts` |
| `manifestInterval` | 0.18 s | the `manifest` scene |
| `bellSeconds`, `boardSeconds` | 10, 4 | `sim/ferries.ts`, so the rules, the ticks and the framing |
| `liftSeconds`, `liftSpeed` | 1.2 s, 0.28 | `landingCue`, `street.ts` |
| `mistRefill` | 0.8 s | `sim/mist.ts` |

## How to

**Move the search key.** Adjust its position in the `hudButton` call in `src/scenes/mission.ts`. The same rectangle takes taps and keeps the stick out. On a wide touch screen, tap *Search* at the new position. Watch for the search percentage and check that the right stick stays centred.

### Add a district or map

1. Add a `maps` row: a new `id`, names, `seconds`, `spawn` and `bounds`. Draw `walls` as boxes (`x`, `z`, `w`, `d`, `kind`); the kind picks the model in `createStreet` (`street.ts`): `tower` is the bell tower (one per map, the bell sounds from it), `wall`, `spool`, `shed`, `gauge`, `ticket` and `berth` use the quay's models, `cloth`, `arcade`, `sign` and `tax` the arcade's, `coal`, `hoist`, `measure` and `cradle` the foundry's, and anything else the weigh house.
2. Add `crates` with a container `kind` and optional `guaranteed` items, and `patrols` with an enemy `kind` and a `route` of at least two points; `sideDoors` are the points a second responder takes to flank. Lay `streets` as polylines for the brass route rails.
3. Gate it with `requireUpgrade` (an upgrade id) and `requireWin` (a district id); `updateRoutes` opens it after a settlement or an install.
4. Add its four `exits` rows with the new `district`, shifts 1–4, windows inside `seconds`, and fees.
5. Art: a `map-` picture for `cardArt` and a paving model for `model` (see *Replace a model, picture or sound*). `clockWindow` places the chart's clock on that picture.
6. Tests: `tests/catalog.test.ts` checks the tables, `ferry.test.ts` the timetables, and `balance.test.ts` plays every district with twelve seeds; raise `maps` and `exits` in `plan.json`'s counts.

### Add a weapon

1. Add a `weapons` row: `damage`, `interval`, `clip`, `reload`, `range`, `noise`, a `shotSound`, `cardArt` and `model`.
2. Give it an upgrade: a `gun` row in `upgrades` with `weapon` set to the new id; `equipment` adds it to the guns `prepare` offers.
3. The model: `createStreet` picks the gun's builder by slot (`gun` in `street.ts`); add a model with `defineModel` beside `reedGun` in `marketModels.ts` and a branch there.
4. The sound: add a recipe named by `shotSound` to `recipes` in `sound.ts` and an `sfx-` slot for it.
5. `combat.test.ts` checks the magazine, reload and first ray hit; add a case for the new rates.

### Add an enemy kind

1. Add an `enemies` row with the base columns. The optional columns give it a behaviour that already exists in `guardStep`: `listenPause`, `retreatDistance` and `aimWidth` (a ranged shot with a visible line), `flankDistance`, `strikeArc` (a fan warning), the `pulse` columns, `rearCargo`. A new behaviour needs a branch in `sim/guards.ts`.
2. `salvage` lists loot it always drops and `salvageCount` caps its `fallen` container.
3. Place it in a map's `patrols`.
4. The model: `makeWatch` in `patrolArt.ts` looks the body up in `cases` by the part of `model` after `enemy-`, and uses the Tick Warden's for a name it does not know; add a `defineModel` in `models.ts` and the key there, and a branch in `makeWatch` if it has moving parts. Set `eyeHeight` and `eyeFront` to where its eyes are on the model, so the eye pools sit on them in the fog.
5. `alert.test.ts`, `watch.test.ts` and `rally.test.ts` cover hearing, calls, flanking and the rally; `balance.test.ts` reports the encounters by kind.

### Add loot and its value

1. Add a `loot` row: `w`, `h`, `grams`, a `cardArt` picture (`item-` + id). `rounds`, `healing` and `useSeconds` make it usable from the bag.
2. Put it in `containers` `weights`, in a crate's `guaranteed`, or in an enemy's `salvage`.
3. Its value is what it builds: name it in an upgrade's `cost`, or as a ferry `fee` with a `quantity`. The warehouse counts it by id, and `settle` adds it on a win or in the pocket.
4. `cargo-grid.test.ts` and `packing.test.ts` check cells, rotation and weight.

### Change extraction rules and the timer

1. The shift is the map's `seconds`; the ferries are `exits` rows: move `start`, `end`, `radius`, `fee` and `quantity`. `currentFerry` takes the one whose window holds the clock.
2. The bell and the boarding window are the sliders `bellSeconds` and `boardSeconds`. The bell's strikes at 10, 6 and 2 s are written in `tick` (`rules.ts`); the dial ticks follow `bellSeconds`.
3. The rally points are set in `guardStep` (`sim/guards.ts`); `berthWatch` makes one guard change posts ahead of a ferry (`lead` seconds).
4. What a loss keeps is in `settle`: the pocket only.
5. The lift: `liftSeconds` and `liftSpeed`; the camera's rise in `streetFraming`.
6. `ferry.test.ts`, `rally.test.ts`, `clock.test.ts`, `settlement.test.ts` and `insurance.test.ts` pin these rules.

### Add a base upgrade

1. Add an `upgrades` row: `group` (`bench`, `gun`, `armor`, `bag`), `requires`, `cost`, `cardArt` (`upgrade-` + id), and the effect columns. `equipment` takes the largest `bench`, `armor`, `cols`, `rows` and `capacity` among installed rows and adds each `weapon`.
2. A new kind of effect needs code in `equipment` and its use in the rules (as `armor` in `damagePlayer`), and its line in `workshop.ts`.
3. `workbench.test.ts` checks costs, prerequisites and effects; raise `upgrades` in `plan.json`.

### Change difficulty and check with the balance tests

1. Rules and content are in `tables.json`, the feel in `tuning.json`; Wing and the tests read the same files.
2. Guards: `hp`, `damage`, `windup`, `sight`, `fov`, `hearing` per kind, and `streetRules` for notice, calls and searching. The player: `hp`, `supply`, the bag. Time: `seconds` and the ferry windows.
3. Run the tests with Node's test runner: `node --test "tests/*.test.ts"` from the template folder on a Node that runs TypeScript directly. `balance.test.ts` plays each district with seeds 1–12 using the starting Needle Driver and asserts the wins, the net cargo and the return times named in its test; it prints its results and the encounters by kind.
4. Update the acceptance tables of `design.zh-CN.md` and its English edition `design.md` with what changed.

### Replace a model, picture or sound

1. **Models.** Without an imported model, `makeFoldlamp` in `src/rainGear.ts` fills the `salvager-foldlamp` slot and the tower of `src/bellSpire.ts` the `city-belltower` slot. The game controls the bell hammer. To replace a model, keep +Y up and +Z forward and match the file in both manifests. The [earlier Tripo P1 meshes](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L5277-L5415) are no longer bundled.
2. **Pictures.** The 42 `sprite2d` slots have files in `assets/`; `art` in `scenes/paper.ts` asks `wing.asset` and falls back to the packaged file the slot names. The opaque families, `bg-`, `map-`, `upgrade-` and `weapon-`, are baseline JPEGs and the rest 8-bit non-interlaced PNGs: `packagedArt` in `data.ts` builds the file name, and `tests/art-profile.test.ts` holds the slots to it and checks the formats with the assets present. Families named by the tables: `item-`, `weapon-`, `upgrade-`, `map-`, `portrait-`; fixed: `hud-*`, `bg-*`, `decal-step`, `decal-hole`, `icon`. Maps and the ending painting are cut to their frame about the centre (`pic` with `cover`), so a replacement of another shape is not stretched. `assets/style.jpg` is the style picture the art was drawn from; it has no slot.
3. **Sounds.** The 32 `audio_sfx` slots map to recipes in `sound.ts`; a file in a slot replaces the synthesized sound, and in the street it plays from its place through the 3D listener. The bell and the lift fall back to the packaged `assets/sfx-bell.wav` and `assets/sfx-lift.wav`.
4. **Music** Six loops adapt the opening of Grieg’s In the Hall of the Mountain King, [Peer Gynt, Op. 46, IV](https://imslp.org/wiki/Peer_Gynt_Suite_No.1_Op.46_%28Grieg%2C_Edvard%29) (1888). The title and street share low plucked tones. The hideout and manifest share a glass timbre. Alert, last bell, loss and restoration each have their own treatment. These are local renders of a public-domain score. No external recording is included.

### Add a control binding

1. Keys and pad buttons are read in the `mission` scene's `update` (`scenes/mission.ts`) through `g.keys.pressed(...)`, which take a keyboard name and a `pad:` name together; held movement, aim and fire go through `readControls` (`sim/controls.ts`).
2. For a new action, add a field to `Input` (`state.ts`), queue it from the key, list it in the edge-kept keys of `step` (`rules.ts`) if it is a press, and read it in the rules.
3. For touch, add a key with `actionKey` in the mission scene and a `hud-` picture; the sticks are in `scenes/sticks.ts`.
4. Update `keyLegend` in `strings`, the `controls` line of `wing.project.json`, and `tests/controls.test.ts`.

## Quality it meets

Wing measured on 2026-12-08: 90 rule tests pass in 21 files (91 after the release pass, when its copy without `assets/` leaves out the picture-format check); readiness 17/17; all 13 systems of the plan seen at work while the game played itself for about 32 seconds and reached its end; 9 screens with clear hierarchy, Esc pause, no Chinese left in English, Continue on the title page with a save, and 35 controls reachable by a screen reader; 60 fps on an 844×390 landscape phone viewport at 4× CPU slowdown; and 29 art slots seen showing pictures or models. Balance over the whole game, 12 seeded saves for each policy: a strong policy brought its cargo home on 52 of 70 sorties (0.74) and a casual policy on 45 of 82 (0.55), in 7.3 and 5.67 median minutes.

## Engine features it uses

| Feature | For | Where |
| --- | --- | --- |
| Models built in code with the kit (`defineModel`, `worldLook`) | the salvager, six guards, three guns, paving, landmarks, ferries, containers and the clock bench | `src/kit/model3d.ts`; `src/models.ts`; `src/marketModels.ts`; `src/rainGear.ts`; `src/patrolArt.ts`; `src/bellSpire.ts`; `src/clockBench.ts` |
| Shapes carved from fields (`sdfSweep`, `sdfTorus`, `sdfLathe`, `sdfSubtract`, `createSdfRig3D`) | the hood, scarf and straps of Foldlamp, and the ends of the scarf that lift as it runs | `src/softGear.ts` |
| Surface materials that move with a part (`createSurfaceMaterial3D`) | the weave of oilskin and wool | `oilskin` and `woollen` in `src/softGear.ts` |
| `InstancedMesh3D` | halos, pools of light and reflections in one draw | `src/softLight.ts` |
| `wing.slot3d`, `wing.act`, `wing.tag` | replaceable models with the kit's model as fallback; attack, hit, die, jump and cheer clips; named landmarks | `src/street.ts` |
| Camera | a top-down follow with look-ahead, the bell's framing, the lift; the title's view; the bench | `src/street.ts`; `src/sim/framing.ts`; `src/clockBench.ts` |
| `game.look` (sun, sky, fog colour) and `createPointLight3D` | the night key light; lamp-post lights and the green boarding light | `src/street.ts` |
| `createSpotLight3D` with `castShadow` | the flashlight, aimed every frame | `src/dockfx.ts` |
| `createVolumetricFog3D` | the fog the beam lights | `src/dockfx.ts` |
| Fog bank and mist curls (unlit meshes and textures) | the fog the lamp clears and the curls it lifts | `src/fogBank.ts`; `src/sim/mist.ts`; `src/dockfx.ts` |
| Post-processing (`renderer.postProcess`, `worldLook`) | bloom, ambient occlusion (SSAO, off on low quality), FXAA, exposure, vignette, contrast | `src/street.ts`; `src/clockBench.ts` |
| `createNavMesh3D`, `findPath` | guards' routes, flanks and the rally around walls | `src/nativeStreet.ts`; `src/sim/geometry.ts`; `src/sim/guards.ts` |
| `createPhysicsWorld3D`, `world.raycast` | sight lines and the shot's first hit against walls | `src/nativeStreet.ts`; `src/sim/geometry.ts` |
| `Raycaster3D` | pointer aiming onto the ground; footprints and bullet holes on the hit mesh | `src/street.ts` |
| `createCharacterMotor3D` | the player's and guards' collision and wall sliding | `src/nativeStreet.ts`; `src/sim/geometry.ts` |
| `createRagdoll3D` | a defeated guard falls along the shot | `src/street.ts` |
| `createDecal3D` | boot prints (up to 72) and bullet holes (up to 48), with the `decal-step` and `decal-hole` pictures | `src/street.ts` |
| `game.burst` (particles) | muzzle sparks, wall chips, hit sparks, enemy shots, calls | `src/street.ts` |
| Hit feel | muzzle flash and tracer, six ejected shells, white hit flash, knockback, shakes only on harm and the Timekeeper's pulse, a 0.045 s hit stop (`game.hitStop`) when that pulse reaches Foldlamp, the red hurt flash, pickups flying into the bag | `src/street.ts`; `src/rules.ts`; `src/scenes/mission.ts` |
| `g.timeScale` | the slow motion of the lift | `src/scenes/mission.ts` |
| `createAudioListener3D`, `createPositionalAudio3D` | footsteps, shots and the bell heard from where they happen | `src/sound.ts` |
| `game.sfx`, `game.music`, `createBrowserAudio` | synthesized sounds; scores with local WAV playback | `src/sound.ts` |
| Two touch sticks | move and aim apart on a phone | `src/scenes/sticks.ts`; `src/scenes/mission.ts` |
| `wingPlay3d` (`@egret/wing/runtime`) | stage, background, pause button, `setup`, `update` | `src/main.ts` |
| `wing.scenes`, `wing.table`, `wing.tune`, `wing.text`, `wing.progress`, `wing.pause`, `wing.ui.theme`, `wing.ui.toast` | nine screens, tables and sliders, two languages, versioned saves, the pause item, tokens and messages | `src/main.ts`, `src/data.ts`, `src/sim/catalog.ts`, `src/persistence.ts`, scenes |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | analytics (`level_win`, `level_lose`, `tutorial_step`, `tutorial_complete`), events, per-frame values, the demo | `src/scenes/mission.ts`; `src/main.ts`; `src/autoplay.ts` |

## New abilities it uses

- **Fills every screen.** `src/main.ts` has `fit: 'expand'` and `pixelRatio: 'screen'`: no bars on a phone or a wide monitor, and words drawn at the pixels they are shown with. Coordinates stay those of 960 × 540 and the field of play keeps its shape.
- **Controls at the edges.** Put a new control into a group such as `corner(g, 'right', 'bottom')` of `src/edges.ts` and it stays in that corner of the safe area, clear of a notch. End `corner` with `'screen'` for a picture that comes in from the edge, such as the portrait of the title page: it then keeps to the real edge of the window. `coverWindow` is for a picture as large as the window. The two touch sticks hang on the lower corners as well, and where a finger is pressed is counted from there (`src/scenes/sticks.ts`).
- **Aim over the whole window.** The camera fills the window, so `aimAt` in `src/street.ts` counts the pointer from `game.screen`, and the parts a phone shows beyond the design aim as well as the middle.
- **Outlined words over the picture.** `outlined` in `src/scenes/paper.ts` draws the outline into the letters with `stroke`. It costs no filter and reads the same in the browser and in a packaged game. Use it for names, titles and hints over the street. `button` outlines a text button by itself, such as Auto and New run, because it has no plate; words on a plate need none.
- **The figures that matter.** `game.text` draws a string in one look, so `figures` sets several texts in a row: `numbers(words, colour)` enlarges and lights every figure of a line, and `change('Bench 1', 'Bench 2')` only what is new. How much larger is set in `figures`.
- **Readouts that never blink.** `retainLastText: true` keeps the last words on screen until the new ones are drawn. Leave it off words on a button. Until then `width` is that of the last words too, so what is placed by a width is measured again at `text.ready`, as `figures` does.
- **The cells of the bag and the manifest.** `cargoCard` draws the picture, name, weight and ground of an item together; lost cargo is hatched and rimmed in red, and `pouch` draws the secure pocket. A cell less than 56 on its short side leaves out the weight.
- **Hood, scarf and straps.** Their points, thickness and colours are in `src/softGearCut.ts`, and `src/softGear.ts` shapes each as one body: the hood of ellipsoids, a turned skirt and an opening cut for the face, the scarf of two rings, and the straps swept along a curve with `sdfSweep`, so that no bend shows a joint.
- **Shapes made beforehand.** Turning a shape into a mesh takes less than a second in a browser and several in a packaged native game, so the meshes are kept in `src/softGearMesh.ts` and only read when the game starts. Change `softGearCut.ts` and the game shapes the piece anew by itself, so the change shows at once; when it is right, run `node tests/soft-gear-mesh.mjs` in the template's folder to write the meshes down again. `tests/soft-gear.test.ts` reminds you if you forget.
- **A scarf that flies.** Each loose end has three or four bones, and `createSdfRig3D` finds out which of them every point of the cloth follows. `scarfTails` hangs the ends on the knot, and `src/rainGear.ts` bends them every frame with `flow(time, lift, lag, flutter)`. The faster the run, the higher they lift; with shake and flashes reduced they do not flutter.
- **A weave that stays on the cloth.** `oilskin` and `woollen` use `space: 'object'`, so the pattern lies in the part's own coordinates and does not slide when Foldlamp turns or rolls. `scale` sets how fine it is, `strength` how strong and `clearcoat` how wet. A packaged native game shows the colour and gloss without the weave.
- **Light that falls off.** `src/softLight.ts` draws one small picture in code, bright in the middle and nothing at the rim. The light of the street lamps, the hand lamp, the eyes and the boarding signal are instances of it, drawn at once. Size, colour and strength are in `shine` of `src/street.ts`: `halo` is the glow around a lamp, `pool` the light on the ground, `sheen` the long reflection on the wet deck and `flash` a light that is gone at once.
- **Light and fog cast no shadow.** A mesh casts a shadow unless told not to, and so does a transparent sheet of fog. `shadowless` in `src/dockfx.ts` turns it off; do the same for a new glowing or transparent mesh, or hard-edged discs appear on the ground.
- **Tall windows keep the street.** `game.camera.keepWidthBelow` in `src/street.ts` lets a squarer screen, as a tablet's, see more above and below instead of cutting the sides.

## How it was made

The Last Fogbell was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine with the model gpt-6.2-astra, from a first-party brief kept in `wing.project.json` as `brief`, on Egret Engine 7. The agent wrote the design document in Chinese (`design.zh-CN.md`) and a plan of eight milestones (`plan.json`), and all eight were built. The build was interrupted on 2026-12-07 when the machine's Codex sandbox broke; on 2026-12-08 Wing adopted the studio folder as a project and resumed it, and the last milestone was built with a 继续搭建 (continue building) request. Two curation passes followed, one to the template standard and one for the interface hierarchy, whose requests Claude Code (Anthropic) wrote, and a short last pass fixed three findings of Wing's checks. The code, design, tests, store page, pictures and models were made by the agent. Claude Code shrank the style picture to a JPEG (`assets/style.jpg`) and wrote the guides and the English edition of the design. On 2026-12-08 the official templates were made smaller without changing a picture (opaque blueprints and maps became JPEGs), and a release pass, again by Claude Code, followed a review of the template: the credits sheet, the colours of the pendulum frame, the English titles and names, the fare-short line, the store page and these guides were corrected, the near-opaque backgrounds, the quay map and the gun plates became JPEGs, the HUD icons were drawn at the size they are shown, and the title gained *New run*. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
