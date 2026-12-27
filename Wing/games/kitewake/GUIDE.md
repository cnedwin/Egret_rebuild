# Kitewake · Egret Wing template

## Read the wind

The car club’s flag lists the next races. Choose the garage to change the driver or kite before starting. A saved round uses the same gold ribbon to resume. Three egrets cross the sunset above the Egret Engine 7 pennant unless reduced motion is on.

On a phone, steer with one thumb and hold Drift with the other. Trim the turn by sliding back a little. On a keyboard, hold a steering key and Space. As the sparks build, aim for the low timber ramp and release Drift on the approach. Lift off under boost and put the wheels back on the course for a tailwind. The final lap still opens the long flight over the lake.

The turn adjustment runs on player input before recording. A thumb close to the guardrail yields to the edge correction. When tuning the course, check the approach at racing speed as well as the landing.

Kitewake (霞渡放鸢) is a landscape 3D kart racer. Each kart carries a paper kite on its back; the player picks one of eight craftspeople from the lakeside of Mirror Silk Lake and races the other seven, driven by the computer, over three laps of mountain, lake and old-town circuits. Holding drift through a bend charges sparks in three tiers that pay out a boost on release; low bank ramps and, on the last lap, a great ramp raised over the lake open the kite and carry the kart through the air. Item boxes on the road hand out eight original craft items, the rivals use them too, and a rival who falls behind gets a capped catch-up drive. Six circuits form two cups of three stages; cup placings award ribbons that can be tied to the kart, and every circuit keeps a best time per difficulty. Counted from the files: 8 drivers, 2 kart frames and 3 parts, 7 rival habits, 3 difficulties, 6 tracks (two lake, two hill, two town) of 3 laps through 8 timing gates each, 2 cups, 8 items, 3 drift tiers, 8 placing-point rows, 6 cup ribbons, 20 content tables, 6 sliders, 179 interface strings in two languages, 83 model slots built in code with Wing's modeling kit (8 driver slots marked `rig: true`), 47 picture slots, 43 synthesized sounds with 40 sound slots (the three looped sounds have none), 18 recorded track stems (three per track) with a slot each, 3 generated menu scores, 7 screens and the 13 systems of `plan.json`. The stage is 960×540 landscape and plays with keyboard, gamepad and touch.

## The wow moment

The brief in `wing.project.json` names three moments and asks for all of them in the demo: on the last lap the kart flies off a great ramp over the lake, its kite opens, the camera follows it low over the water and the lake reflects the whole sunset and the pack; on a tier-three drift boost the tail throws coloured sparks, the field of view widens and the scenery on both sides streaks into speed lines; and at the finish a sky full of kites rises.

- **The lake flight.** When the first kart legally starts the last lap, the lake ramp, its landing pier and the reed flags rise to road height over 1.15 s. A kart on the final lap is routed onto the lake lane, driven up the ramp at no less than 16 m/s with the throttle held, and leaves the lip only when its suspension has actually unloaded. In the air the kite unfolds over 0.22 s, the steering shifts the landing sideways at up to 2.5 m/s, a hollow diamond on the pier marks where the kart will land, and the horizontal metres flown are counted until two wheels touch the boards. The camera swings out to the waterside, rises, opens its field of view to 68° and frames the pilot's kite and the pier nose together, while the water re-renders its reflection every frame.
- **The tier-three boost.** Held drift above 12 m/s with at least a quarter turn charges for 0.55, 1.15 and 1.85 s to reach tiers one, two and three (red, gold and reed green). Releasing on the ground pays the earned tier: tier three lasts 1.6 s with 1.36× top speed and 11 m/s² extra push. While it lasts, both rear wheels spread a fan of the three colours along the line actually driven, the camera pulls back another 0.72 m and widens by 5.2°, and fourteen speed lines sweep across both edges of the screen.
- **The kite festival.** When the player's third lap is recorded, 36 released kites in the drivers' own patterns rise from both banks in batches, leaving a gap over the road for the finish banner, while the camera holds a fixed shot of the finish for 2.8 s and then hands back to the kart coasting into its bay.

| Piece | Where and when |
| --- | --- |
| Raising the lake ramp | `crossGate` (`src/rules.ts:23–52`) records `race.rampRaisedAtS` the first time any car completes the second-to-last lap. `render` in `src/world.ts` eases a 0–1 lift over 1.15 s into `landscape.raiseRamp` (`src/landscape.ts`) and shows the lake flags |
| The lake lane and run-up | `updateCourseTriggers` (`src/race-features.ts:51–115`): on the final lap, from 28 m before the lip, a car joins the lake route (`:65–68`) and, throttle held, is lifted to `glideRampMin` (16 m/s) at the ramp toe (`:69–71`). The lane is a separate collision layer in the physics adapter (`src/physics.ts:36–39`, `:76–78`) |
| Take-off | `updateCourseTriggers` arms a launch from the measured contact-to-air edge at the lip (`:76–83`) and starts `gliding` with `launchY`, `launchSpeed` and a fresh `glideDistanceM` (`:85–89`); `ordinaryGlideMin` is 12 m/s |
| The flight | `airborneStep` (`src/race-features.ts:189–228`): `wingOpen` grows over `glideUnfoldS`, speed falls slowly but never below 0.9 of the launch speed, `glideSideMps` steers across, height follows `glideKick` and `glideGravity`, `glideDistanceM` adds the horizontal travel, and two supported tyres end the flight with a `deck` landing; dropping too low over the lake is a `water` landing that `advanceVehicle` turns into a rescue (`src/rules.ts:103–108`) |
| The landing sight | `predictLakeLanding` (`src/race-features.ts:230–238`) replays the fixed steps on a copy with the current steering; `scenes/road.ts` calls it every frame and `world.ts` draws the hollow diamond on the boards |
| The open kite | `createKart` (`src/world.ts`) swaps the folded `kite-folded-<art>` slot for the open `kite-open-<art>` slot while `spread` exceeds 0.01 and scales it by `0.31 + 0.69 × spread`; the driver plays `wing.act(…, 'jump')` at take-off |
| The lake camera | `world.ts`: `lakeFraming` eases in on the final-lap approach and holds in the air; the camera turns towards the pier bearing, swings out by a shore arm, rises to 7.4 m above the kart and lengthens its boom; the field of view blends to 68°; `framePair` (`src/sightline.ts:38–43`) gives the near pilot and the far pier nose equal weight, and in flight the pitch keeps the reflected kite above the touch controls (`world.ts`) |
| The reflection | `createLandscape` (`src/landscape.ts`) lays a 460 m `createWater3D` plane with a 768 px reflection and a custom fragment shader that keeps the sun's broken gold to a corridor towards the painted sunset. `update` re-renders the planar reflection every frame while `lakeFraming` is above 0.1 and every fifth frame otherwise, and strengthens it during the shot. `world.ts` synchronizes the native camera before the reflection pass, shows every rival solid to the mirror and turns bloom down while the lake is framed |
| Spray | The rear GPU spray emitters switch to the lake surface while a kart skims within 3.2 m of the water (`world.ts`) |
| Sound and events | `scenes/road.ts` plays `silk-glide` and sends `milestone` `lake-glide`; `:211–213` sends `lake-kite-open` when the kite is fully open; `:214–217` loops `silk-airflow`; `:218–221` plays `silk-land` and `silk-spray`. The track's three-stem score fades in its whistle stem on the final lap and mutes its beat over the water (`src/course-music.ts:50–54`, `score.mix` in `scenes/road.ts`) |
| Charging the drift | `driftStep` (`src/race-features.ts:12–32`) charges `chargeS` while drift is held on the ground above `driftMinSpeed` with steering beyond `driftSteer`, resets on a change of side or after `driftGraceS`, sets `driftTier` from the `driftTiers` thresholds, and on release stores `lastTier`, `driftBoostS` and `driftReleased`. While charging, the rear tyres hold `driftRearGrip` (`physics.ts:114–118`, `rules.ts:121–122`) and the body leans up to 8° (`world.ts`) |
| The boost | `boostEnvelope` (`src/race-features.ts:6–11`) takes the largest of the drift tier, the wind strip and the Reed Bellows item for both the top-speed factor and the push; `advanceVehicle` applies it (`rules.ts:110–118`) |
| The coloured tail | `world.ts` makes one `createTrail3D` per tier per rear wheel (six). While charging or boosting, the trail of the current tier follows each wheel; in the tier-three showcase (`raceShowcase`, `src/showcase.ts:4–12`) all three colours fan out from each tyre along the poses `createSilkWake` records (`src/silk-wake.ts`, `world.ts`), a burst marks ignition and small sparks pulse every 0.12 s |
| Wider view and speed lines | The base chase view uses 56° and a 5.1 m boom. As speed rises, `world.ts` adds up to 10.5° and 0.48 m times the speed ratio. A full drift release adds another 5.2° and 0.72 m. The chase view stays within 48–72°. `createHud` draws the 14 speed lines (`rays`), spread over the width of the screen and under the readings and the keys. |
| Drift sound and events | `update` in `scenes/road.ts`: the `silk-drift` loop while charging, a rising cue per tier, `silk-boost` and a `milestone` `drift` event on release, and the first release tracked as `tutorial_step` |
| The finish | `crossGate` records `finishMs` on the third lap (`rules.ts:47–51`); `scenes/road.ts` calls `world.finish(0)` |
| The festival | `finish` (`world.ts`) places 36 `festival-sail-<art>` kites in four rows on both banks plus a crest of four, coloured after the field's drivers, each with its own delay and rise; `render` lifts them at the `festivalLift` slider's rate with a sway and the driver plays `cheer`. Each trails a long tail with paper bows, which hangs back as the kite climbs and then swings out on the evening breeze (`festivalTails`) |
| The finish shot | `world.ts` holds the fixed finish camera at 58° for `finishShotS` (2.8 s) and blends back to the chase camera over 1.2 s; `showingFinish` keeps the result button waiting meanwhile |
| Reported | `lakeGlide`, `lakeAirS`, `openKites`, `glidePhase`, `glideDistanceM`, `lakeRampRaised`, `landings`, `driftTier`, `lastReleasedTier`, `driftChargeS`, `driftBoostS` and `finishMs` through `wing.state` (`reportRace` in `src/state.ts:124–136`) |

**Reduced motion.** With `game.reducedMotion`, the speed lines and the three-colour fan are left out and only the current tier's short trail remains, the field of view and boom no longer grow with speed or the boost, the lake camera does not take over, the ramp appears at once, the look offset is reduced, and the finish shows six still kites instead of the rising festival (`showcase.ts:10–11`; `world.ts`). Streamers and kite tails move about a fifth as far (`src/streamers.ts`). The design's *Acceptance* section states the same; rules and timings are unchanged.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `autoplay` (`src/autoplay.ts:57–106`) tours the title, the course atlas and the ribbon book, steps the garage through three drivers, a frame, a part and the difficulty, turns the test wheel both ways and starts the cup. In the race the player's kart is driven by `selfDrive` (`:9–21`), the rivals' own `driveAI` with fixed demonstration settings, holding the first full charge through the bend and lining up for the first low ramp at Silkshine Ferry. The field can still knock the kart off this line. The demo runs ordinary stretches at 8× and slows to 2.8× for the first charge and the first fork, 0.48× for the first tier-three exit, 1× near the lake lip, the final-lap line, the landing and the first item, 0.75× on the short jump, 0.38× in the lake flight and 0.9× for the finish shot (`:76–81`); `selfPlayStepTime` runs the same fixed steps faster (`:53–56`), and `scenes/road.ts` stops a batch exactly on these moments. Later stages of the cup run at 8× throughout.

## Play and clone

Tap *Start round 1* on the gold ribbon. Wait for the signal, steer into the first bend with one thumb and hold Drift with the other. Release Drift when the sparks change colour.

Find your kart by the pale paper panel and dark stamp on its folded kite. At the start the music softens for the countdown and returns to your chosen level after the signal. If you shorten the chase distance or narrow the field of view, the camera adjusts its pitch to keep the rear wheels clear of the control hints. The lake and finish shots keep their own framing.

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Steer | A / D or ← / → | left stick | hold the left or right half of the screen; dragging more than 10 units adds to the turn (`thumbSteer`) |
| Throttle | W or ↑ | right trigger | automatic by default; with automatic throttle off, the gas key at the bottom |
| Brake | S or ↓ | left trigger | the brake key at the bottom right |
| Drift | hold Space | hold RB | hold the drift key |
| Use an item | E | X | the item key |
| Look around | Q / R | right stick | drag across the timer at the top right |
| Pause | Esc | Start | the pause button at the top right (917, 34) |

The touch regions are set in `down` (`src/controls.ts`) in the units of the 960×540 design. The keys stand in the corners of the screen, so `shiftOf` (`src/screen.ts`) first turns the place of a finger back into the design. The touch keys appear on touch hardware or a small landscape window until a driving key is pressed, and come back at a touch. Automatic throttle is saved as `touch-auto` and switched from the pause menu, which also offers saving and leaving the race (`menu` in `scenes/road.ts`). An idle paired gamepad leaves the touch layout in charge until it is actually used (`DrivingSource` in `src/touch-driving.ts`). Menus move with the arrow keys or the d-pad between buttons in rows (`nextMenuTarget`, `src/menu-navigation.ts`).

The title is the starting shed. From it the player starts or continues the selected cup, or opens the garage, the course atlas (where any track can also be raced alone) or the ribbon book. For a cup in progress, *Resume round {n}* takes you back to the saved round and lap. After a finish the same ribbon opens the results or the podium.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `driving3d` skeleton (`skeleton` in `wing.project.json`), and its `wing.project.json` carries `"exampleOf": "driving3d"`. Wing chooses the skeleton of a new 3D game from the leading kind it reads in the brief: `SKELETON_OF_3D` in Wing's `server/game-studio.mjs` sends a game whose first kind is driving to `driving3d`. `copyTemplateExample` then gives the agent the template that is the example of that skeleton: its `src/`, `tests/`, both editions of this guide and of the design, `plan.json`, `tables.json` and `release.json`, but not its art. Kitewake is the first template of `driving3d`, so every new 3D game whose leading kind is driving reads it; when another template of the same skeleton is added, Wing will choose between them by how far down the new brief's kinds each template's own kinds come (`templateFit`).

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay3d` on 960×540, filling the window with `fit: 'expand'` and placing the interface again through `arrange` when the window changes, with a pause button at (917, 34); on every setup Wing runs (each change of screen restarts the game); once: `initialize` with the tables from `readRacePackage`; then `applyRaceTheme`, `configureAudio`, the screens and the race scene, and `title`. Every frame: `wing.scenes.step`, `autoplay`, and `wing.state` with the scene, `reportRace`, `gridMassKg` in the garage and on the title, and `reportChampionship` |
| `src/stage.ts` | `W`, `H` (960, 540) |
| `src/screen.ts` | The layout of a full screen: `screenEdges` (the four edges clear of a notch), `corner` (a layer that keeps to an edge or a corner), `cover` (a picture over the whole screen), `onScreen` and `arrangeScreen` (placing again when the window changes), `edged` (outlined words), `pinPause` (the pause button in its corner) |
| `src/data.ts` | `readRacePackage` (the export's inline boot payload or Wing's `boot.json`), `loadData` (every table through `wing.table`, merging edited rows over the packaged ones by `id`, and each cup's tracks from `tracks.cupId`) |
| `src/defaults.ts` | The row types of every table and `RaceData` |
| `src/item-data.ts` | `ItemRow` and `drawItem`, the weighted draw by the three position groups |
| `src/state.ts` | `Loadout`, `resolveLoadout`, `getStats` (driver + frame + part), `CarState`, `RaceState`, `randomValue`, `gridLoadouts`, `createRace`, `serializeRace`, `resumeCourse`, `restoreRace`, `lastPlayerGate`, `cutoffWarning`, `reportRace` |
| `src/session.ts` | The one `session` (data, loadout, course, race, cup run, profile, stage); `initialize`, `startNew`, `resumeSaved`, `saveRace`, `settleRace`, `nextRound`, `setLoadout`, `equipRibbon`, `recordLessons`, `reportChampionship`; the analytics calls |
| `src/championship.ts` | `settleRound`, `standings`, `compareTie` (four tie rules), `grantCup`, `recordRace`, `recordKey`, `ribbonNeighbour`, `raceClock`, `emptyProfile` |
| `src/course.ts` | `buildCourse` (a closed Catmull-Rom road through the track's anchors, resampled every metre with tangent, normal, yaw and curvature), `sampleCourse`, `projectCourse`, `curvatureAt`, `wrap`, `clamp`, `angleDelta` |
| `src/course-features.ts` | `featuresFor` (the shortcut, the ramp and landing, the bank ramp, the wind strips and the three barriers from a track row), `sampleBranch`, `sampleLake`, `sampleBank`, `sampleRoute`, `projectRoute`, `wetSurface`, `tyreFootprint`, `reedBarriersAhead`, `FeatureState`, `newFeatures` |
| `src/rules.ts` | `stepRace(race, course, data, drive, dt, contact)`: the one fixed-step entry of the race; `advanceVehicle`, `crossGate`, `carContacts`, `rankCars`, `rescue`, `coastAfterRace`, `roadGrip` |
| `src/physics.ts` | `createVehicleContactProvider`: one engine physics world and four-wheel vehicle per car over triangle-mesh road surfaces; `tyreRay` |
| `src/race-features.ts` | `driftStep`, `boostEnvelope`, `updateCourseTriggers` (shortcut, lake lane, launches, wind strips), `resolvePackObstacles`, `airborneStep`, `predictLakeLanding`, `tyreHeights`, `wallVelocity` |
| `src/ai.ts` | `driveAI` (the rivals and the demo driver), `rivalDriveFactor`, `maxYawRate`, the braking chart |
| `src/items.ts` | Item boxes and the items in flight: `itemBoxLayout`, `ensureItems`, `stepItems`, `itemDecision`, `itemLane`, `frontTarget`, `rearPursuer`, `itemPosition` |
| `src/lessons.ts` | `lessonFor` (the next driving lesson), `finishedLessons` |
| `src/showcase.ts` | `raceShowcase`: which of the three moments is on |
| `src/sightline.ts` | `packClearance`, `underKart`, `obscures`, `framePair` |
| `src/silk-wake.ts` | `createSilkWake`: recent chassis poses for the coloured tail |
| `src/touch-driving.ts` | `thumbSteer`, `DrivingSource` |
| `src/menu-navigation.ts` | `nextMenuTarget` |
| `src/controls.ts` | `createControls`: keys, gamepad, touch regions measured from the corner of the screen they stand in, the look drag, automatic throttle, the learned actions |
| `src/hud.ts` | `createHud`, whose readings keep to the corners of the screen: speed, laps, position, the drift fire gauge, the shortcut notice, speed lines, the minimap, threat markers, touch keys, lessons through `game.hints`, the flight meter |
| `src/audio.ts` | `configureAudio` (the `sounds` table into `game.sfx`), `playMood` |
| `src/course-music.ts` | `startCourseMusic`: the track's three recorded stems on one clock, with a generated fallback, ended with the race's screen |
| `src/art.ts` | `picture`: a picture slot's file or the bundled one in `assets/` (a JPEG for the four backdrops and the six maps, a PNG otherwise). A screen asks for its pictures with `game.image` and keeps the signal of `wing.scenes.scope`: Wing places a picture that arrives after its screen has gone on no layer, and the signal tells the screen it has gone |
| `src/autoplay.ts` | `selfDrive`, the demo's pace and its walk through the screens |
| `src/streamers.ts` | `createStreamers`: a group of bands of silk or kite tails that stream in the wind; `knotOf` and `placeOf` find the knot on a model that a band hangs from |
| `src/world.ts` | `createKart` (the slotted kart, driver, livery, kites, part and ribbon tail, posed on the chassis; fading when a kart hides the player), `hangKartSilk` (the silk of the karts), `kiteTail` (the tail of a kite in the sky) and `createRaceWorld` (look, gates, landmarks, trees, reeds, barriers, flags, trails, GPU particles, contact patches, the landing sight, the chase and lake cameras, the festival) |
| `src/landscape.ts` | `createLandscape`: the painted sky, the road and lake-ramp meshes, the water and the terrain |
| `src/shoreline.ts` | `shoreHeightSampler` (the island's heights, with an open channel under the lake flight), `lakeLevelY` |
| `src/banks.ts` | `createBanks` places the groves and spectators. One robe batch and two upper-body poses share the same per-person transforms. |
| `src/models.ts` | Shared exports for the garage, quay and race |
| `src/drivers.ts` | Eight seated riders with individual faces, hairstyles and work clothes |
| `src/karts.ts` | Both chassis, front and rear wheels, three fittings, `personalLivery`, `wheelTally` and `foldedSail`; `kartGrain`, the grain of the wood |
| `src/riverside.ts` | Willow, fir, ferry house, drying shed and three timing gates |
| `src/festival-models.ts` | `paperCuts`, the weave `silkGrain`, `openSail`, `releasedKite`, `barrierModel`, `forkFlag`, `prizeTail` and `reedClump` |
| `src/dusk-landmarks.ts` | The Duskward Cup's three gates and three landmarks |
| `src/item-view.ts` | `createItemWorld`: item boxes, the eight item models in flight and their marks on the road |
| `src/scenes/screens.ts` | Registers `title` and `end` (the results); `applyRaceTheme`; starting, continuing and retrying |
| `src/scenes/road.ts` | Registers `road`: fixed steps from an accumulator, events to sounds, shakes, toasts, analytics and saves, the result hand-off. The race is given to the screen's scope (`wing.scenes.scope`), which Wing ends when the screen changes or is set up again: it disposes the meshes, water, trails and particles the race added to the scene itself, its music, loops and listeners, and Wing's restart takes them out of the scene |
| `src/scenes/garage.ts` | Registers `garage`: driver, frame, part, difficulty and ribbon, the four stats, the test wheel |
| `src/scenes/cups.ts` | Registers `courses` (the course atlas), `awards` (the ribbon book) and `podium` |
| `src/scenes/menu-focus.ts` | `createMenuFocus`: keyboard and pad focus over a screen's buttons; its frame follows a button that keeps to an edge of the screen |
| `src/kit/model3d.ts` | Wing kit v4 with a 46.5° smoothing angle on solids. Lofts keep separate cap normals. The `grain` option of `defineModel` gives a model a wood grain or a weave that rides with it. |

`game.mjs` only imports `src/main.ts`. `types/` holds the engine's declarations that `tsconfig.json` maps the imports to. Below, modules are named by path from `src/`.

**Screens.** Seven: `title`, `garage`, `courses`, `awards`, `road`, `end` and `podium`. A race ends on `end`, which shows the eight classifications, the record against the earlier best and, in a cup, the standings; it then starts the cup's next stage, or after the third stage goes to `podium`, which ranks the cup, names the tie rule that separated equal points and awards the ribbons.

**State.** The race is one `RaceState` (`state.ts:38–47`): the track, difficulty, seed and random state, the clock, the countdown, the phase and outcome, the route layout and broken barriers, the item world, and eight `CarState`s with their position, heading, speed, steering, lane, legal distance, laps, next gate, finish time, wheels, suspension checkpoint, counters and the `FeatureState` of drift, shortcut, lake and flight. `session.ts` saves a `RaceSave` (stage, race, cup run, event choice and earlier best) through `wing.progress` to the slot `auto` (version 1): at the start of each stage, on every completed lap, at the result and at the podium, and from the pause. `restoreRace` checks every car and the route against the tables and refuses a save that does not hold together; `resumeSaved` also checks the cup run against the cup's stages. The profile of records and ribbons is kept apart under `ferry-almanac`, the loadout under `garage-loadout`.

**Rules and view.** Every input, the demo and the tests go through `stepRace` (`rules.ts:233–268`), one fixed step of 1/60 s. In order: the countdown; each car's catch-up factor; the rivals' `driveAI`; `stepItems`; for each car `advanceVehicle` (steering, `driftStep`, flight, grip, speed, the physics contact, walls, rescue) and `updateCourseTriggers`; the barriers; the contacts between cars; the gates; ranking; and the finish when all eight are home or the time limit passes. A car on the podium (third or better) wins (`podiumRank`). `scenes/road.ts` runs the steps from an accumulator with the physics adapter as `contact`; the tests call `stepRace` without it and use the same rules on the road geometry. `world.ts`, `item-view.ts` and the HUD only read the state. The rule modules load no engine value, so the tests import them directly.

## Systems

Test files are in `tests/`; `tests/content.ts` loads the tables for them.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 四轮驾驶, four-wheel driving (`speedMps`) | `createVehicleContactProvider` (`physics.ts`); `advanceVehicle`, `roadGrip`, `carContacts` (`rules.ts`); `wallVelocity`; `controls.ts` | `raceRules` (grip, `wetGrip`, `grassGrip`, `brake`, `coast`, springs, `wheelbase`, `restitution`, `wallRetention`, yaw columns), the stats of `drivers`, `vehicles`, `parts`, `tracks.wetZones` | `driving.test.ts`, `road-contact.test.ts` |
| 三圈竞速, three-lap race (`completedLaps`) | `crossGate`, `rankCars`, `stepRace`; `cutoffWarning` | `tracks` (`gates`, `laps`, `timeLimitS`), `raceRules.podiumRank`, `cutoffWarningS` | `race.test.ts` |
| 七车循线, seven rivals on the line (`rivalAimStationM`) | `driveAI`, `brakingLimit`, `maxYawRate` (`ai.ts`); `rescue` | `rivals`, `raceRules` (`aimLookaheadM`, `reactionS`, `avoidanceM`, `paceBase`, `paceRange`, `laneJitterM`) | `rivals.test.ts`, `balance.test.ts` |
| 比赛续存, race save (`savedRaceDistanceM`) | `serializeRace`, `restoreRace`, `resumeCourse`; `saveRace`, `resumeSaved`, `settleRace`; the suspension checkpoint in `physics.ts` | (the save, version 1) | `save.test.ts`, `championship.test.ts` |
| 发车整备, the starting garage (`gridMassKg`) | `resolveLoadout`, `getStats`, `gridLoadouts`; `scenes/garage.ts`; `setLoadout` | `drivers`, `vehicles`, `parts`, `difficulties` | `loadout.test.ts` |
| 难度与追赶, difficulty and catch-up (`rivalDriveFactor`) | `rivalDriveFactor` (`ai.ts:13–16`), applied in `stepRace` (`rules.ts:245–249`); `driveAI`; `itemDecision` | `difficulties`, `raceRules` (`catchupStartM`, `catchupFullM`, `cornerPace`) | `difficulty.test.ts`, `cup-balance.test.ts` |
| 漂移蓄势, drift charge (`driftTier`) | `driftStep`, `boostEnvelope`; the trails in `world.ts`; the fire gauge and speed lines in `hud.ts`; `raceShowcase` | `driftTiers`, `raceRules` (`driftMinSpeed`, `driftSteer`, `driftGraceS`, `driftRearGrip`, `driftSlide`) | `race-features.test.ts`, `road-contact.test.ts`, `showcase.test.ts`, `silk-wake.test.ts` |
| 岔路与路面, forks and road surface (`intactObstacles`) | `featuresFor`, `wetSurface`; `updateCourseTriggers` (shortcut, wind strips); `resolvePackObstacles` | `tracks` (`branch`, `branchBarriers`, `barrierKinds`, `wetZones`, `wetBranch`, `shortcutName`, `shortcutRisk`), `raceRules` (`branchWidthM`, `strip*`, `breakMinSpeed`, `breakRetention`) | `race-features.test.ts`, `road-contact.test.ts`, `race.test.ts` |
| 风匣道具, wind-box items (`heldItemId`) | `items.ts`; `drawItem`; `item-view.ts`; the warnings in `hud.ts` | `items`, `raceRules` (`box*`, `item*`, `seekerLateralMps`, `frontItemRank`, `middleItemRank`), `difficulties.itemIntervalS` | `items.test.ts`, `lessons.test.ts` |
| 开鸢滑翔, kite glide (`glideDistanceM`) | `updateCourseTriggers`, `airborneStep`, `predictLakeLanding`; `createKart`, the lake camera | `raceRules` (`glide*`, `ordinaryGlideMin`), `tracks` (`ramp`, `bankRamp`, `lakeReachM`) | `glide.test.ts`, `race-features.test.ts`, `course-tour.test.ts`, `showcase.test.ts` |
| 双杯巡回, the two-cup tour (`cupPoints`) | `settleRound`, `standings`, `compareTie`; `startRound`, `settleRace`, `nextRound`; `scenes/cups.ts` | `cups`, `tracks.cupId`, `placingPoints` | `championship.test.ts`, `cup-balance.test.ts` |
| 杯赛授色, cup ribbons (`ownedRibbonCount`) | `grantCup`, `equipRibbon`, `ribbonNeighbour`; the ribbon tail in `createKart`; `awards` and `podium` | `cupRewards` | `championship.test.ts` |
| 赛道纪录, track records (`bestTrackMs`) | `recordRace`, `recordKey`; the record line on `end` and in the course atlas | (the profile `ferry-almanac`) | `championship.test.ts` |

Each check key is sent every frame by `update` in `main.ts`: `reportRace` (`state.ts:124–136`) carries `speedMps`, `completedLaps`, `rivalAimStationM`, `savedRaceDistanceM`, `driftTier`, `intactObstacles`, `heldItemId`, `glideDistanceM`, `gridMassKg` and `rivalDriveFactor` with the race's position, lap, gates, times and showcase values, and `reportChampionship` (`session.ts:201–211`) adds `cupPoints`, `ownedRibbonCount`, `bestTrackMs`, the cup, the settled rounds, `phase` and `outcome`. `outcome` stays `playing` while a cup is under way and becomes `won` or `lost` on the podium, or on the result of a single race. Wing's playtests check that each key changes, increases or decreases as `plan.json` expects.

## Content as data

`tables.json` holds 20 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `drivers` | 8 | a craftsperson | `id`, `zh`, `en`, `top` (m/s), `accel` (m/s²), `turn` (°), `mass` (kg), `art` | `getStats`, `gridLoadouts`, `createKart`, the garage, results and podium |
| `rivals` | 7 | a computer driver's habit, by grid seat | `id`, `lane`, `braking`, `takeShortcut` | `driveAI` |
| `tracks` | 6 | a circuit | `id`, `zh`, `en`, `lengthM`, `widthM`, `laps`, `timeLimitS`, `theme` (`lake`, `hill`, `town`), `gateModel`, `gates`, `anchors` (x, elevation, z), `wetZones`, `wetBranch`, `branch`, `branchBarriers`, `branchSurface`, `barrierKinds`, `bankRamp`, `ramp`, `lakeReachM`, `shortcutName`, `shortcutRisk`, `tempo`, `art`, `cupId` | `buildCourse`, `featuresFor`, `createRace`, `crossGate`, `createRaceWorld`, `startCourseMusic`, the atlas |
| `raceRules` | 1 | the league's rules | `id` and 86 more columns: item boxes and items, drift, wind strips, barriers, glide, the step and countdown, brakes, springs, grip, walls, rescue, the rivals' aim and pace, catch-up, the grid and field, yaw and physics, `finishShotS` | every rule module |
| `shoreScenery` | 8 | a shed or dock house on the Wind Relay Cup's shores | `id`, `site`, `station`, `side`, `offset`, `angle`, `size` | `createRaceWorld` |
| `vehicles` | 2 | a kart frame | `id`, `zh`, `en`, `top`, `accel`, `turn`, `mass`, `art` | `getStats`, `createKart`, the garage |
| `parts` | 3 | a fitting | the same columns | `getStats`, `createKart`, the garage |
| `difficulties` | 3 | a field strength | `id`, `zh`, `en`, `aim`, `cornerPace`, `aimErrorM`, `itemIntervalS`, `catchupMax` | `driveAI`, `itemDecision`, `stepRace`, the garage |
| `strings` | 178 | an interface word or line | `id`, `zh`, `en` | `wing.text` |
| `credits` | 1 | the makers: their roles and name in Chinese, `roleEn` and `nameEn` in English | `id`, `role`, `name`, `roleEn`, `nameEn` | Wing's credits panel, in the player's language |
| `driftTiers` | 3 | a spark tier | `id`, `tier`, `thresholdS`, `color`, `durationS`, `topFactor`, `extraAccel` | `driftStep`, `boostEnvelope`, the trails, the fire gauge |
| `items` | 8 | a wind-box item | `id`, `zh`, `en`, `effect`, `weights` (front, middle, back), `speed`, `range`, `duration`, `radius`, `delay`, `topFactor`, `extraAccel`, `splashS`, `art`, `action` (a `strings` id) | `items.ts`, `drawItem`, `boostEnvelope`, `item-view.ts`, the HUD and lessons |
| `cups` | 2 | a cup | `id`, `zh`, `en`, `crest` | `loadData` (its tracks), the session, atlas and podium |
| `placingPoints` | 8 | a placing | `id`, `rank`, `points` | `settleRound` |
| `cupRewards` | 6 | a ribbon | `id`, `cupId`, `zh`, `en`, `maxRank`, `rounds`, `minFinishes`, `color`, `art`, `condition` | `grantCup`, the ribbon book, `createKart` |
| `banks` | 35 | a row of spectators or a grove | `id`, `at`, `offset`, `count`, `trees`, `track` (absent for the shared rows) | `createBanks` |
| `duskSites` | 15 | a Duskward Cup landmark | `id`, `track`, `site`, `station`, `offset`, `angle`, `size` | `createRaceWorld` |
| `groves` | 19 | a tree position on the Wind Relay Cup's shores | `id`, `station`, `bank` | `createRaceWorld` |
| `sounds` | 43 | a synthesized sound | `id`, `notes` (one recipe or a list) | `configureAudio` |
| `menuMusic` | 3 | a generated score | `id`, `mood`, `seed`, `tempo`, `intensity`, `bars` | `playMood` |

| Track (`id`) | Cup | Theme | Length × width | Shortcut | Ramp (fraction, water m) |
| --- | --- | --- | --- | --- | --- |
| Silkshine Ferry (`silk`) | Wind Relay | lake | 450 × 10 m | Reed Channel | 0.72, 34 |
| Fir Bend (`fir`) | Wind Relay | hill | 490 × 9 m | Fir Root Cut | 0.77, 36 |
| Lantern Quay (`lamp`) | Wind Relay | town | 465 × 8 m | Dyers' Alley | 0.81, 32 |
| Tile Rain Lane (`tile`) | Duskward | town | 505 × 8 m | Kiln Passage | 0.74, 35 |
| Shuttle Ridge (`shuttle`) | Duskward | hill | 530 × 9 m | Shuttle Cut | 0.82, 38 |
| Dusk Inlet (`cloud`) | Duskward | lake | 550 × 11 m | Sandbar Spine | 0.76, 40 |

Every track runs 3 laps through 8 gates within 150 s.

**A track row.** `anchors` are the knots of the closed road, x, elevation in metres and z; `buildCourse` scales the horizontal plan to `lengthM`. `gates` are the timing gates as fractions of a lap, the last at 1 (the finish). `branch` is the shortcut's entry and exit fractions and the metres it saves on the inside; `branchBarriers` places two breakable barriers on it (fraction along, lateral offset), and `barrierKinds` names the models of those two and of the third barrier on the main road (`fence`, `rack`, `basket`). `wetZones` and `wetBranch` mark wet stone with lower grip, `branchSurface` the shortcut's paving. `ramp` is the lake ramp's fraction and its water crossing; the same station holds the low bank ramp of the ordinary laps (`bankRamp`: lateral fraction, width, approach length and lip height). `gateModel` is the gate's model slot, `art` names the track's map picture and its three music stems, and `cupId` puts it in a cup.

**The rule rows.** The drivers range from 25 to 29 m/s, 7 to 9 m/s², 25° to 35° and 145 to 190 kg; the Ferry frame adds 1 m/s, −0.35 m/s², −1° and 12 kg, the Folded fins 1.2, −0.25, −1 and 4, the Spring brace −0.8, 0.45, 2 and −5. The difficulties Tailwind, Steady wind and Headwind aim 7, 10 and 13 m ahead, corner at 0.896, 0.925 and 0.946 of the safe speed, err by 0.9, 0.55 and 0.25 m, reconsider items every 1.4, 1 and 0.65 s, and allow catch-up of 5%, 9% and 11.5%; Steady wind is the default. Catch-up starts 10 m behind the leader and is full at 55 m. Placings score 12, 9, 7, 5, 4, 3, 2 and 1; a car that does not finish scores 0.

**The items.** Each `weights` column sums to 100 for one position group: places 1–2, 3–5 and 6–8 (`frontItemRank`, `middleItemRank`).

| Item (`id`) | `effect` | What it does |
| --- | --- | --- |
| Clapper Pin (`crackle`) | `straight` | flies straight ahead at 32 m/s for 36 m |
| Rain Inkstone (`ink`) | `ink` | spreads a 2.3 m ink patch behind for 4 s |
| Twist Spindle (`whorl`) | `lane` | runs along the lane at 18 m/s for 2 s |
| Folded Ward (`seal`) | `shield` | blocks one hit for 4 s |
| Wayfinding Kite (`seeker`) | `homing` | homes on the next car ahead within 45 m |
| Reed Bellows (`reed`) | `boost` | 1.15× top speed and 6 m/s² for 1.2 s |
| Shadow Shuttle (`bobbin`) | `tripwire` | lays a tripwire 3 m behind, live after 0.45 s for 4 s |
| Echo Clasps (`bell`) | `decoy` | takes a Wayfinding Kite before the ward does, for 1.6 s |

A hit spins the kart for 0.75 s at 55% of its speed (80% in the air) and gives 1.2 s of immunity; every threat is announced 0.35 s ahead with its side.

How the rows connect: a track's `cupId` names a cup and its place among that cup's tracks is its stage; a ribbon's `cupId` names a cup; a driver's `art` names its model, livery, kite, festival sail and portrait slots; a frame's and part's `art` choose their model and card or badge; an item's `art` names its model slot `tool-<art>`, its picture `item-<art>` and its sound `silk-<art>`; a ribbon's `art` names `ribbon-tail-<art>` and `swatch-<art>`; a track's `art` names `map-<art>` and the stems `music-`, `beat-` and `whistle-<art>`; a cup's `crest` is a picture slot; an item's `action` and a ribbon's `condition` are `strings` ids; `banks` and `duskSites` rows with a `track` belong to that track.

**The sliders.** `tuning.json` holds 6 values, read with `wing.tune`; they change the feel and the presentation, never a rule.

| Group | Key (default) | Read in |
| --- | --- | --- |
| Driving (驾驶) | `steerResponse` (9.5) | `input` in `controls.ts` |
| Camera (镜头) | `impactShake` (0.2), `chaseFov` (56), `cameraDistance` (5.1) | `scenes/road.ts`; `world.ts` |
| Camera (镜头) | `lakeBloom` (0.30), labelled 路面泛光: the bloom on every course, turned down while the lake is framed | `world.ts`; `scenes/road.ts` |
| Kite festival (放鸢礼) | `festivalLift` (2.8) | `world.ts` |

**Where the data comes from.** `readRacePackage` (`data.ts:10–21`) takes the tables and slider defaults from the export's inline boot payload, or from Wing's `boot.json` when the game runs on Wing's live stage. `loadData` (`data.ts:23–40`) asks `wing.table` for each table with those rows as the fallback and merges edited rows over the packaged ones by `id`, so rows edited in Wing win. The tests build the same `RaceData` from `tables.json` (`tests/content.ts`).

**Two languages.** `wing.text(id, params)` returns a `strings` row's `zh` or `en`. Names sit on their content rows as `zh`/`en` pairs (drivers, frames, parts, difficulties, tracks and their shortcuts, items, cups, ribbons), chosen by `wing.language`. `release.json` carries the store text in both languages.

## How to

**Lengthen a race caption.** In `src/scenes/screens.ts`, `ribbon` fits the words inside the slanted ends. Change `cup.startRound` in `tables.json`, then widen the preview. Tap along the ribbon’s horizontal centre line, four units past either end, then tap the words. Only the second tap should start the countdown.

### Add a track

1. Add a `tracks` row. Draw the road as `anchors` (x, elevation, z; about 13–17 knots for the shipped tracks), set `lengthM`, `widthM`, `laps`, `timeLimitS`, eight or so increasing `gates` ending at 1, and the features: `branch`, `branchBarriers`, `barrierKinds`, `wetZones`, `ramp`, `bankRamp`, `lakeReachM`, `shortcutName` and `shortcutRisk` in both languages, `theme`, `tempo` and `art`. `featuresFor` derives the shortcut, the ramp and landing, the wind strips (`[branchEnd + 5, ramp − 11]`) and the three barriers from these; the lake channel under the flight is carved by `shoreHeightSampler` (`shoreline.ts`).
2. Give it a cup with `cupId`; without one it is a single race in the atlas. `tests/loadout.test.ts` adds a track row and starts it.
3. Gate and scenery: `gateModel` names an existing gate slot, or a new model added to `gates` in `world.ts`. Spectator rows in `banks` with this `track`, otherwise the shared rows are used; landmark rows in `duskSites` with this `track` replace the shared `shoreScenery` sheds and the outer `groves` (`world.ts`); the inner willows of `groves` stand on every track.
4. Art and sound: a `map-<art>` picture, and three WAV stems `music-<art>`, `beat-<art>` and `whistle-<art>` in `assets/` and in `audio_bgm` slots; without them `startCourseMusic` falls back to generated music at the track's `tempo`.
5. Run `tests/course-tour.test.ts`, which drives every track's atlas, crowd and real last-lap flight, then `tests/race-features.test.ts`, `tests/glide.test.ts` and the balance test; raise `tracks` in `plan.json` (`scale.counts`) and add the track to the design's place table.

### Add a cup and its stages

1. Add a `cups` row (`id`, names, `crest`, a picture slot such as `crest-first`).
2. Set `cupId` on the tracks of its stages; their order in `tracks` is the stage order (`loadData`, `data.ts:31–32`). The next stage's grid is the reverse of the last stage's finish (`createRace`, `state.ts:66–67`).
3. Add its ribbons to `cupRewards`: the shipped pattern is three per cup, for any placing (`maxRank` 8), the podium (3) and the win (1), each needing `rounds` stages run and `minFinishes` finishes, with a `color`, an `art` (a `ribbon-tail-<art>` model, made by `prizeTail` if no file is given, and a `swatch-<art>` picture) and a `condition` string.
4. Points come from `placingPoints`; ties are broken by wins, total time, last-stage rank and grid (`compareTie`, `championship.ts:67–81`).
5. `tests/championship.test.ts` walks both cups through the real entries; `tests/cup-balance.test.ts` races every cup. Raise `cups` and `cupRewards` in `plan.json`.

### Add a kart or driver

1. Add a `drivers` row with an `id`, both names, four stats and an `art` key. Match that key in `driverModel` in `drivers.ts` for the face, hair and clothes and in `paperCuts` in `festival-models.ts` for the patterns and colours. The livery, folded sail, open sail and festival kite use that same paper cut. Supply a `portrait-<art>` picture.
2. The field is `raceRules.fieldSize` (8): `gridLoadouts` (`state.ts:54–59`) puts the player first and fills the field with the other drivers in table order, giving them frames and parts in turn; the `rivals` rows give the computer seats their habits by seat. A ninth driver joins the garage and is left out of a race only when the field is full.
3. A `vehicles` or `parts` row adds its stats to the driver's in `getStats`. Add new shapes in `karts.ts`, export them from `models.ts` and select their slots by `art` in `createKart` in `world.ts`. The frames use `ferry` or bamboo. The fittings use `fin`, `brace` or the plain binding. Supply a `card-<art>` or `badge-<art>` picture for the garage.
4. `tests/loadout.test.ts` checks the sums and the merged rows; saves keep the stats of each car, so a changed row applies to new races.

### Add an item

1. Add an `items` row with one of the eight `effect`s, its `weights` for the three position groups (keep each column at 100, which `tests/items.test.ts` checks), the numbers it uses (`speed`, `range`, `duration`, `radius`, `delay`, `topFactor`, `extraAccel`, `splashS`), `art` and `action`, a `strings` row with its how-to line.
2. Its model is the `tool-<art>` entry of `models` and `sizes` in `item-view.ts:23–80`, its picture `item-<art>`, and its cast sound a `silk-<art>` row in `sounds` with an `audio_sfx` slot listing it (`scenes/road.ts`).
3. A new kind of effect is code: its use in `useItem` (`items.ts:109–128`), its motion and hit in `stepTool` (`:152–209`) and `applyHit` (`:129–138`), the computer's choice in `itemDecision` (`:69–92`), the warning in `expose` and the HUD, and its view in `createItemWorld`.
4. `tests/items.test.ts` covers the draw, pickups, every hit, warnings, blocks and the computer's use; raise `items` in `plan.json` and the design's item table.

### Tune drifting and boost

1. The tiers are the `driftTiers` rows: `thresholdS` (0.55, 1.15, 1.85), `durationS` (0.6, 1, 1.6), `topFactor` (1.12, 1.22, 1.36), `extraAccel` (5, 8, 11) and the trail `color`.
2. Charging is in `raceRules`: `driftMinSpeed` (12 m/s), `driftSteer` (0.25), `driftGraceS` (0.18 s for a partial charge, up to 0.54 s for an earned tier while straightening or correcting at the rail, with no new charge during correction), `driftRearGrip` (0.68) and `driftSlide` (0.13). The other boosts sharing `boostEnvelope` are the wind strips (`stripTop` 1.18, `stripAccel` 7, `stripDurationS` 0.9) and Reed Bellows.
3. The presentation follows: the camera's growth in `world.ts`, the speed lines in `rays` of `hud.ts`, and the demo's slow motion in `autoplay.ts`.
4. `tests/race-features.test.ts` pins the thresholds and the three boost sources, `tests/road-contact.test.ts` the charge through a real bend, `tests/showcase.test.ts` when the tail and lines show; update them and the design's *Acceptance* line together.

### Tune the AI rivals and catch-up

1. Strength is the `difficulties` rows: `aim` (look-ahead), `cornerPace`, `aimErrorM`, `itemIntervalS` and `catchupMax`. Each seat's habit is a `rivals` row: `lane`, `braking` (above 1 brakes earlier) and `takeShortcut`.
2. The shared driving is in `raceRules`: `reactionS`, `avoidanceM`, `paceBase` and `paceRange` (each car's own pace from the seed), `laneJitterM`, and for the demo driver `aimLookaheadM`, `aimErrorM`, `cornerPace` and `demonstrationPace`, which stay the same in every field.
3. Catch-up: `rivalDriveFactor` (`ai.ts:13–16`) raises a rival's engine force from 1 at `catchupStartM` (10 m) behind the leader to `1 + catchupMax` at `catchupFullM` (55 m). The player never gets it.
4. `driveAI` (`ai.ts:45–119`) holds the steering, braking chart, overtaking, shortcut choice, the lake run-up and drift; it drives through the same `Drive` input as the player. `tests/difficulty.test.ts` pins the aim distances, item intervals and catch-up factors, `tests/rivals.test.ts` the aim points and yielding.

### Change difficulty and check it with the balance tests

1. The levers are the `difficulties` rows, the drivers', frames' and parts' stats, `cornerPace`, the items' weights and the catch-up range.
2. Run the tests in the template folder with Node's test runner, on a Node that runs TypeScript directly: `node --test tests/*.test.ts`, or one file such as `node --test tests/cup-balance.test.ts`.
3. `tests/cup-balance.test.ts` races both cups for seeds 1–12 on each difficulty with two policies, rotating the drivers, frames and parts: the strong policy is `driveAI`; the casual policy never drifts and takes 65% throttle when steering beyond 55%. It settles every stage through `settleRound` and `grantCup` and prints the podiums, wins and median times per difficulty. `tests/balance.test.ts` races Silkshine Ferry alone for twelve seeds and asserts a median of 52–90 s and four to eight podiums.
4. Compare the printed lines with the balance table in the design's *Acceptance* section and update that table with the new numbers.

### Replace a model, picture or sound

1. **Models** are 83 `model3d` slots with no file: the code's model is the slot's stand-in (the `fallback` of each `wing.slot3d` call in `world.ts`, `banks.ts` and `item-view.ts`). A `.glb` or `.gltf` placed in a slot replaces it, scaled uniformly to the fallback bounds. A model with animation clips matches the fallback height. The eight `driver-<art>` slots are marked `rig: true` and receive `wing.act` with `jump`, `attack`, `hit` and `cheer` (`world.ts`). `stand-bank` and `grove-bank` replace a whole row of instanced spectators or trees. A folded, open or finish kite of your own keeps its own look; for bands to stream from it, give the model two empty nodes named `tail-left` and `tail-right`, or one named `tail` for a finish kite. The slot `kite-folded`, with no driver in its name, is the kind of the eight `kite-folded-<art>` slots: a model placed in it stands for the folded kite of every driver whose own slot is empty.
2. Edit a model in the file listed above. Use the named parts of `kit/model3d.ts` to place a sleeve on an arm or shape a hull across loft sections. Keep the wheel centres and grip points aligned in both frames. Switch riders in the garage and check the folded kite from behind before opening it over the lake. Wing draws the playtest models in `.wing/shots/6-models.png`.
3. **Pictures** are 47 `sprite2d` slots in `wing.game.json` and `slots.json`, with their files in `assets/`: JPEGs for the four backdrops (`back-grid`, `back-atlas`, `back-ledger`, `back-podium`) and the six course maps, PNGs cut out on a clear background for the rest, each stored at about twice the largest size it is shown. `picture` (`art.ts:9–11`) shows the slot's file through `wing.asset` and falls back to the packaged file. `assets/style.jpg` is the style picture the art was drawn from; no slot uses it and the game never loads it.
4. **Sounds** are the 43 recipes of `sounds`, defined with `game.sfx.define`; each of the 40 `audio_sfx` slots lists the sounds it replaces in `sounds`, and a file in the slot replaces the synthesized sound, whether the game plays it once (`game.sfx.play`) or loops it (`game.sfx.loop`). The three loops, the engine hum `silk-motor`, the drift slide `silk-drift` and the wind in flight `silk-airflow`, have no slot: they are changed in their `sounds` rows, or made replaceable by an `audio_sfx` slot that lists them.
5. **Music** on the road is the track's three stems (`music-`, `beat-` and `whistle-<art>`, 18 `audio_bgm` slots with WAVs in `assets/`), played in step through the page's audio by `startCourseMusic`; the menus use the engine's generated music from `menuMusic`. There is no theme slot (`…-bgm`): a file in one would play where the game plays its own music (`game.music.play`), in place of the menus' generated music, and stop on the road, where the stems play.

### Add a control binding

1. Keys and buttons are read in `input` (`controls.ts`): `w`/`up` and the right trigger for throttle, `s`/`down` and the left trigger for brake, `a`/`d` and the arrows or the left stick for steering, `space` and pad button 5 (RB) for drift, `e` and pad button 2 (X) for the item, `q`/`r` and the right stick for looking. Add a key to the matching `down` or `pressed` call.
2. Touch regions are the `role` test in `down` (`controls.ts`); the HUD draws the keys at the same places (`hud.ts`).
3. A new action needs a field in `Drive` (`rules.ts:9`), its rule, and a line in `driveAI` if the rivals use it.
4. The controls are also written in `controls` in `wing.project.json` and `wing.game.json`, in the lesson strings and in the design's control table; keep them in step. `tests/touch-driving.test.ts`, `tests/road-contact.test.ts` and `tests/lessons.test.ts` check the touch steering, the pad hand-over and the lessons.

## Quality it meets

Measured by Wing on 2026-12-08:

| Check | Result |
| --- | --- |
| Rule tests | 98 pass in 20 files |
| Systems at work | all 13 systems of the plan seen at work while the game played itself for about 32 seconds and reached its end |
| Screens | 7, each with a clear hierarchy; Esc pauses; no Chinese left in English; with a save the title offers Continue; 41 controls reachable by a screen reader |
| Phone | 60 fps on an 844×390 landscape viewport at 4× CPU slowdown |
| Art | 56 art slots seen showing pictures or models |
| Balance | over 12 seeds, two cups each: a strong policy won 0.88 of its runs on the draft difficulty and 0.50 on the steady one; a casual policy won 0.42 on the draft difficulty |

## New engine features it uses

- **Silk that streams.** `src/streamers.ts` shapes one straight band and one paper bow with `sdfSweep` and `sdfUnion`, draws them out to the length, width and colours of each streamer, and ties them to the corners of the kite on a kart, to a scarf, to a cup ribbon and behind the kites in the sky. When a kart turns or takes off its knot moves first and the rest follows link by link. Lengths and widths are in `ties` and `kiteTail` in `src/world.ts`, where a larger `weight` hangs lower; a driver's colour is `band` in `paperCuts` (`src/festival-models.ts`); the wind is `BREEZE` in `src/world.ts`, and `draught` and `bow` in `src/scenes/garage.ts` for the garage, where `bow` meets each kart head on. A group is drawn at once, the thirty-six tails of the finish too.
- **Wood, lacquer and silk that ride with the kart.** `kartGrain` in `src/karts.ts` and `silkGrain` in `src/festival-models.ts` choose the material, and `src/kit/model3d.ts` draws it with `space: 'object'` of `createSurfaceMaterial3D`, so the pattern stays on its plank or sail at any speed. A larger `scale` is finer, `strength` sets how dark the pattern is, `bump` how deep, and `along: 'z'` runs the grain from bow to stern. Smooth lacquer has a clear coat as well (`clearcoat`), which catches the low sun. Parts that are finished alike share one material in every model, so that a field of eight karts takes less work to draw. To change it on one model alone, give its meshes a `clone()` of the material, as `ghostMaterial` in `src/world.ts` does.
- **The whole screen.** `src/main.ts` says `fit: 'expand'`, so a long phone has no bars at its sides while the design stays 960×540. In `src/screen.ts`, `corner` gives a layer that keeps to an edge or a corner, in which things are placed as on the design; `cover` makes a picture fill the screen, and `screenEdges` gives the four edges clear of a notch. Plain grounds run on past the design by `beyond`, so that a phone held upright shows no edge of them.
- **The same width of view on a tablet.** `src/main.ts` sets `game.camera.keepWidthBelow`, so a screen narrower than 16:9 sees more above and below instead of less at the sides.
- **Outlined words.** `edged` in `src/screen.ts` uses `stroke` and `strokeColor` of `game.text`, so the place, the speed and the laps read over sand and sunset. `outline` sets the colour, and `strokeOf` the width from the size of the letters, in quarters of a unit.
- **A title written once.** The title in `src/scenes/screens.ts` is one text: `stroke` draws its vermilion edge and `shadow` the shadow it casts, where the same words would otherwise lie on each other three times. A version installed on a computer draws the edge without the shadow.
- **Readings that never blink.** `retainLastText` keeps the old figure until the new one is drawn. Use it for readings only, not for the words of a button.
- **A pause button that keeps its corner.** `pinPause` in `src/screen.ts` holds it at the top right with `game.pin`, and the engine places it again when the window changes; `dressPause` in `src/hud.ts` gives it the bamboo mark.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `defineModel`, `wing.slot3d` | The kit builds the default models for the replaceable slots. The rear wheels follow the chosen frame. | `src/drivers.ts`, `src/karts.ts`, `src/riverside.ts`, `src/festival-models.ts`, `src/dusk-landmarks.ts`, `src/item-view.ts`, `src/banks.ts`, `src/world.ts` |
| `PhysicsWorld3D`, `TriangleMeshShape3D`, `createVehicle3D` | The driving model: per car, a physics world with the road, shortcut and lake surfaces as triangle meshes on separate collision layers, a box chassis and four suspension rays (front wheels steered, rear driven) with per-tyre grip from the road surface; `world.raycast` for tyre heights in flight | `src/physics.ts:10–41`, `:48–143` |
| Rule-side contacts | Wall rebound keeping 78% of tangent speed and reversing 28% of the normal, mass-weighted impulses between karts, breakable barriers | `src/rules.ts:160–170`, `:187–225`; `src/race-features.ts:140–170`, `:240–243` |
| `HeightField3D`, `createTerrain3D` | The rolling island and hill slopes around the road, coloured by height and slope | `src/landscape.ts`; `src/shoreline.ts:8–27` |
| `createWater3D`, `renderReflection`, a material `shader` | The lake surface and its planar reflection, with a custom fragment shader for the sunset's gold corridor | `src/landscape.ts`; `src/world.ts` |
| The chase camera | Follows behind at `cameraDistance`, rising and lengthening with speed and in traffic (`packClearance`), lifting over banks, with the field of view widening with speed; the lake framing and the finish shot take over; scenery and nearby karts fade when they hide the player | `src/world.ts`; `src/sightline.ts:5–43`; `src/banks.ts` |
| `game.look`, `worldLook`, shadows | A low warm sun and fog; the kit's grade with bloom, occlusion and vignette; kit meshes cast and receive shadows, the road and banks receive them, and soft contact patches sit under every kart | `src/world.ts`; `src/kit/model3d.ts`; `src/landscape.ts`; `src/banks.ts` |
| `renderer.postProcess` (bloom) | Bloom at `lakeBloom`, turned down during the lake shot | `src/scenes/road.ts`; `src/world.ts` |
| `createGpuParticles3D` | Dust from wheels off the road, spray from wheels on wet stone and over the water | `src/world.ts` |
| `createTrail3D` | The coloured drift tails, one per tier and rear wheel | `src/world.ts` |
| `game.burst`, `game.shake`, `game.hitStop` | Drift ignition and spark pulses, splinters from broken barriers, impact sparks; shakes on impacts and item hits; a short stop on a wall hit | `src/world.ts`; `src/scenes/road.ts` |
| `InstancedMesh3D` | Each spectator row uses three batches for robes and two cheering poses. Each grove uses one. | `src/banks.ts` |
| `Raycaster3D`, material clones | Fading a kart that hides the player or the road | `src/world.ts` |
| `createGeometry3D`, `createUnlitMaterial3D`, `createStandardMaterial3D` | The painted sky, the road and ramp meshes, the landing sight, ink and tripwire marks | `src/landscape.ts`; `src/world.ts`; `src/item-view.ts:91–125` |
| `game.sfx`, `game.music`, `createBrowserAudio` | 43 recipes defined from `sounds`, engine and drift loops, panned item sounds; generated menu scores; the tracks' three stems on one sample clock with a generated fallback | `src/audio.ts:4–14`; `src/course-music.ts:7–66`; `src/scenes/road.ts` |
| `wingPlay3d` (`@egret/wing/runtime`) | stage, background, the full screen, pause button, `setup`, `update`, and `arrange` when the window changes | `src/main.ts` |
| `wing.scenes`, `wing.progress`, `wing.save` | seven screens; versioned race saves; profile, loadout and lesson records | `src/scenes/`, `src/session.ts` |
| `wing.table`, `wing.tune`, `wing.text`, `wing.language` | tables, sliders, two languages | `src/data.ts`, `src/world.ts`, `src/controls.ts`, everywhere |
| `wing.act`, `wing.tag`, `wing.asset` | driver actions, the tagged player kart, replaceable pictures and stems | `src/world.ts`; `src/art.ts`; `src/course-music.ts:24` |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | `level_start`, `level_win`/`level_lose`, `tutorial_step`, `tutorial_complete`, `upgrade`, `cup_finish`; events; per-frame values; the demo | `src/session.ts:37`, `:94`, `:170–198`; `src/scenes/road.ts`; `src/main.ts`; `src/autoplay.ts` |
| `game.keys`, `game.hints`, `wing.pause`, `wing.ui` | keys and pad, the lesson bar, the pause menu, toasts and buttons | `src/controls.ts`, `src/hud.ts`, `src/scenes/road.ts` |

## How it was made

Kitewake was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), with the model gpt-6.2-astra. It worked from a first-party brief, kept in `wing.project.json` as `brief`, on Egret Engine 7.0.6 at creation time (see `wing.project.json` for the current engine version) and the `driving3d` skeleton. The agent wrote the design document in Chinese (`design.zh-CN.md`, with `design.md` its English edition) and a plan of eight milestones (`plan.json`), and built all eight. The build stopped after the second milestone on 2026-12-07, when the machine's Codex sandbox broke; milestones 3 to 8 were built on 2026-12-08 with 继续搭建 (continue building) requests in Codex's unelevated sandbox, and the later ones used the headless browser Wing lends the agent outside its sandbox. One curation pass to the template standard followed, whose request Claude Code (Anthropic) wrote; to ship the template on the day, it took no interface pass and no independent review. The agent made the code, design, tests, store page, pictures and models; Wing's playtest pictures are in `.wing/shots/`. Claude Code shrank the style picture to a JPEG (`assets/style.jpg`) and wrote this guide and the English edition of the design.

Before release, a read-only review by Claude Code on 2026-12-08 listed the template's defects, and Claude Code fixed them the same day, checking each screen in a browser in both languages and at a phone's size: the race's world left under the next screen after a restart (the garage showed the race's ground) and drawn twice when the race was set up again; pictures that arrived after their screen had gone, left as grey boxes; English that overlapped or overflowed on the garage, the ribbon book, the podium and the race HUD; HUD plates shown empty before their words; credits in Chinese only; the garage's card and badge pictures with a half-transparent white background, cut out again; the touch keys kept in a small window on a computer; sound slots Wing cannot honour; and names, numbers and references in the documents. The pictures are now stored at about twice the size they are shown, and the two paper backdrops are JPEGs. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.

A later pass used OpenAI Astra 6.3 Ultra to rebuild the riders, karts, trees, buildings, barriers and crowds with Wing's modelling kit. It used this game's portraits, colours and paper patterns as references. The template keeps editable TypeScript geometry and its existing replacement slots.
