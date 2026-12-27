# A Thousand Doors · Egret Wing template

## Play the second half of the volley

Send the first shot along the gold guide. Chimes 16–31 turn the fire button into a drum. Tap it once, press Space or Enter again, or press A to send the 32nd chime to the row nearest your gate. Skipping the beat preserves normal targeting. The first wave lets you practise on one row. In wave two, compare saving the gate against clearing the larger rear row.

At the stall, tap a tube slip to see the ranks still needed with each partner after taking it. A full rack and an existing fusion get separate marks. You can inspect all three before committing.

**Follow the first bounce**

Fire once at the opening angle. Follow the first bounce and clear the wave to choose a slip. A dark backing separates paper spirits from the lanterns. A diamond marks the first projected contact. Rosettes require a real defeat or salvo. Reduced motion keeps the marker still.

Lantern Alley and the snowy bridge have distinct night prints. The three loops adapt the opening of the third movement of [Mozart’s K.331](https://imslp.org/wiki/Piano_Sonata_No.11_in_A_major%2C_K.331_(Mozart%2C_Wolfgang_Amadeus)) from the public-domain 1784 edition. They were rendered from the score without third-party recordings. Paper snaps and low impacts distinguish launches, bounces, breaks and salvos.

A Thousand Doors (一响千门) is a portrait physics-launcher roguelite set at a temple fair on Chinese New Year's Eve. Rows of paper imps press down the street toward the gate; at the foot of the screen the player drags out a gold aim line and releases a firecracker, which bounces between wish lanterns, wood posts, a pinned pinwheel and a resonant arch before it bursts on the imps. A turn has three shots; when they are spent, every surviving imp steps one row closer, and an imp that crosses the gate line costs gate fire. After each wave the player keeps one of three slips: a new firecracker, a level for one already held, or a charm. Two firecrackers at the top level can be fused into an evolved one, whose first shot lights every lantern of the fair. A night is fifteen waves, with an armored boss on waves 5, 10 and 15, and the coins a run earns, won or lost, buy keepers, venues and permanent crafts in the workshop. Counted from the files: 15 waves, 6 kinds of imp, 3 bosses, 10 base firecrackers, 6 recipes and 6 evolved firecrackers, 26 slips (20 for firecrackers, 6 for charms) and 6 charms, 3 keepers, 2 venues with 4 kinds of mechanism and 12 temple lanterns each, 4 crafts of 2 ranks, 20 content tables, 62 picture slots and the 13 systems of `plan.json`. The stage is 450×800 portrait and plays with touch, mouse, keyboard and gamepad.

## The wow moment

The brief in `wing.project.json` names two moments and asks for both to be seen in the demo: one firecracker bounces dozens of times around the field, each bounce higher in pitch and with bigger sparks, and finally bursts into fireworks that throw a whole row of imps into the air; and when two firecrackers are fused the screen darkens, two flames twist in the air into a new evolved firecracker, and its first launch lights every lantern of the fair at once.

- **Thirty-two chimes.** Each venue has a chime corridor beside its arch: two vertical rails 56 units apart, with a reed tongue across their foot. A shell sent up through the 32-unit mouth is turned once by the tongue and then zigzags up between the rails, 44 units per crossing, each contact a chime one step higher than the last. On the 32nd chime a gold line runs from the contact along the nearest occupied row, the whole row is thrown up together, and six chrysanthemum fireworks open over the street. Every run starts aimed at the mouth, so the first shot of wave 1 (*The Opening Knock*, six Corner Imps in one row) can clear the wave alone.
- **Twin-flame binding.** When both materials of a recipe reach level 3, the slip stall opens the binding. The stage goes dark, two flames rise from the two materials' places, wind a turn and a half around a vertical axis and lock into the new firecracker, which shows its name and ability. The creation is marked as waiting for its first shot; the moment it is fired, all twelve temple lanterns of the venue turn gold in the same frame, in the creation's own lamp colour, and stay warm for the rest of the run.

| Piece | Where and when |
| --- | --- |
| Aim at the mouth | `initializeFront` in `src/rules.ts` starts each run aimed by `corridorAimAngle` (`src/mechanisms.ts`). While the corridor is open and the aim line enters it, `makeCorridorView` in `src/scenes/corridor-view.ts` lights all 32 notches on the rails as a preview, and the hint reads *Follow the gold line · Release or tap Fire* |
| Entering the corridor | The mouth is a sensor body in `src/scenes/physics.ts`. `corridorCrossing` and `enterCorridor` (`src/mechanisms.ts`) take only an unsplit parent shell crossing upward while `corridorReady`, give it the slope `corridorSlope` (0.19) and close the mouth for `corridorCooldown` (3) turns |
| Counting chimes | In `tick` of `src/scenes/physics.ts` a contact `begin` is a chime only if the shell has left that solid since (`touchingSolids`), and the two faces of a corner in one step count once; `noteBounce` (`src/projectiles.ts`) raises the shell's count and `longestRicochet` |
| Pitch and sparks | `bounce` in `src/scenes/fight-view.ts` plays `bounce` at pitch 2^((n−1)/`bouncePitchSteps`), with `bouncePitchSteps` 24, panned by the contact's x. `contactInk` (`src/impact-frame.ts`) gives chime n a spark tier (one per four chimes), 2 + n sparks up to the tier's cap and a core from 3 to 10 units wide. The rails light one notch per contact, and the plate below reads *{n} chimes* |
| The 32nd chime | `resolveSalvo` (`src/projectiles.ts`): the front row on a drum strike or otherwise the occupied row nearest in height to the shell, the row nearer the gate on a tie, takes the shell's damage + `salvoBonus` (12) in one pass. Any shell on any route that reaches `maxBounces` (32) does the same |
| The salute | `salute` and `drawShow` in `src/scenes/fight-effects.ts` draw the gold line from the contact along the row over `signature.sweep` (0.3 s) under a brief ink wash, and open the six `saluteBlooms` from `signature.firstCrown` (0.84 s). `salvoPose` (`src/signature-timing.ts`) lifts each puppet as the line reaches it (`rise` 0.23 s, held to `apexUntil` 0.82 s, `fall` 0.34 s). The `salvo` sound, a heavy hit-stop and shake (`heavyHitStop` 0.055 s, `heavyHitShake` 3), the music ducked for 0.46 s (`sound` in `src/audio.ts`); the line reads *32 chimes · Sky in bloom*, and the stall opens after `saluteHold` (1.28 s) |
| Binding | `exchangeMaterials` (`src/fusion.ts`) removes both materials, equips the result and adds it to `pendingIgnitionIds`; the save is written before the ceremony begins |
| The weave | `mountWeave` in `src/scenes/fusion.ts`: a dark veil, the two material pictures flying along `flamePoint` (opposite phases, a turn and a half) over `signature.weave` (1.2 s), the result revealed over `reveal` (0.4 s) and held for `display` (0.76 s); the `weave` sound and the keeper's binding line. *Skip ceremony* ends it |
| First shot | `launch` in `src/rules.ts` calls `takeIgnition` (`src/fusion.ts`), which marks the shot with `ignitionId` and sets `lanternLit`. `makeLaneLights` in `src/scenes/lane-lights.ts` turns all twelve wicks in the same frame to the creation's `lampColor`, holds the full light for `signature.fullWicks` (1.12 s) even when a close hit ends the shot at once, and plays `kindle` at three pitches |
| Last imp | The `hit` hook in `src/scenes/level.ts` sets `game.timeScale` to `slowScale` (0.28) for `slowTime` (0.36 s) of real time |
| Reported | `longestRicochet`, `evolvedTubeCount`, `pendingIgnitionIds` and `lanternLit` through `wing.state` |

**Reduced motion.** With `game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference), the salute's row does not lift: the puppets fade where they stand (`salvoPose`), the gold line appears whole at once, and no fireworks open. The binding's two paths stay still and change only in opacity (`weaveFrame`), and the twelve lanterns still change in one frame, without growing. There are no sparks or paper scraps (the emitters are cleared), no hit-stop, shake, flash or last-imp slow motion, and damage numbers do not rise.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `src/autoplay.ts` uses the same controls as a player: the street's aim and fire (`battleControls`), the stall's displayed buttons and the workshop counter. It waits 1.2 s on the title, visits the workshop to buy the `opening` rows of `previewOrders` (Zhuihe, Lantern Stitch Lane and rank 1 of the Tile Measure), and fires its first shot along the gold line, so the thirty-two chimes come in the first seconds. `keeperSlip` (`src/keeper-policy.ts`) pursues the keeper's own recipe, Twin Skip with Brocade Bloom, so the binding opens after the wave-5 slip and the first Hundred-Petal Canopy lights the lanterns on wave 6. The opening salute runs at 2.2× and the first shot of a creation at 1×; ordinary volleys are stepped to their end within one frame on the same fixed-step physics, with the clock at 24×. After a lost night it buys rank 1 of Layered Gate Paper and starts again. After daybreak it buys the `dawn` rows (rank 1 of Layered Gate Paper, Wenbang, Blossom Quay, then rank 2), plays the next night at the quay banking shots off a post, and shows each blast it has not yet shown at a readable pace (`firstFlightPace` in `src/preview-flight.ts`).

## Play and clone

Start a fresh night by tapping *Fire* once. Check the counter while the firecracker is in flight. Two shots remain. When the drum appears, strike the same spot to send the 32nd chime to the nearest row without spending another shot.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Aim | drag in the lower half of the field: a short slide steers the line, a long drag points along the finger; or tap above the launcher to aim at that point; or tap the gold arrows, 2° a tap | ← → or A D, 2° a press, 70° a second held | left stick |
| Fire | release a drag of at least 12 units, tap the launcher, or press *Fire* | Space or Enter | A |
| Cancel an aim | drag back to within 12 units of the start | | |
| Switch firecracker | tap it in the rack at the foot | 1–4 | LB, RB |
| Choose a slip | tap a slip, then *Keep slip & continue* | 1–3 or ← →, then Enter | d-pad, A |
| Bind or keep | *Bind and equip* or *Keep both*; *Previous* and *Next* page the pairs | ← → pages, ↑ ↓ or Tab moves the focus, Enter | d-pad, A |
| Shop | the *Keepers*, *Venues* and *Crafts* tabs; drag the list, tap a row to choose it, then the primary button | 1–3 tabs, ↑ ↓ or Tab focus, ↑ ↓ or ← → from row to row on the list, Enter | d-pad, A |
| Pause | the seal at the top right | Esc | Start |

The title screen is the street of wave 1 under the title plaque, with the six Corner Imps in place, the venue and the goal (*Lantern Stitch Lane · Hold 15 waves*) and the aim already on the corridor mouth: the first drag and release, or *Fire*, is a live shot that starts the run. *Workshop*, *Settings* and *Credits* sit in a row at the foot. While a night is unfinished the wide button reads *Continue* and goes back to where it was left; a night already won or lost is not continued, and *Fire* opens the next one.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `levels` skeleton (`skeleton` in `wing.project.json`), and with `"exampleOf": "levels"` there Wing gives its agent this template's `src/`, `tests/`, design, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from that skeleton and its brief reads closest to this game's kind (Wing compares the kinds it reads in the two briefs; a puzzle reads Tidelight instead).

## New abilities in use

Every item below can be carried into a game of your own. Change a value in it and the screen shows the difference at once.

- **The whole of a long screen.** `src/main.ts` says `fit: 'expand'`: the 450 × 800 street stays in the middle with every coordinate of the rules where it was, and mirror images of the picture and the dusk go on around it (`hangStreet` and `dusk` in `src/scenes/street.ts`). The plaque and the readouts are drawn on `head(game)`, the buttons on `foot(game)`; `src/scenes/screen-fit.ts` keeps each of the two at its edge of `game.safe`.
- **One picture for all the light.** As the game opens, `src/scenes/light.ts` works out one soft dot of 128 × 128 pixels. It is coloured, stretched to its size and added to the street, so the paving under it grows brighter. `lampLight` is a lamp, `ember` a drifting spark, `aura` the light around a plate and `makeBand` a burning fuse. `across` and `down` are half the width and height, `strength` the brightness of the middle and `color` its colour. The more gate fire is left, the brighter it is about the keeper's feet (`hearth` in `src/scenes/fight-view.ts`).
- **Many lights: a picture, not gradients.** An added gradient is cut into hundreds of triangles, a picture is two. A web page draws at most 65,536 triangles in a frame, and a native app sends at most about 350 KB of shapes; dozens of lamps made of gradients are more than that, and the screen then stays at the frame before. Keep gradients for the dusk over the whole screen and for plates (`dusk` and `board` in `street.ts`).
- **Fireworks that are drawn, not baked.** `fireFlower` in `src/scenes/fight-effects.ts` paints three strokes along every spoke, sharp at any size. The strokes are drawn once, and a bloom only changes its size and transparency; a lamp behind them lights the street. `petals` is the number of spokes and `radius` the size; the table `saluteBlooms` holds the places and colours of the six. A stroke with its own `beginFill` and `endFill` costs two or three triangles; many strokes in one fill are cut against each other into thousands.
- **Numbers with a dark edge.** `edgeOf` in `street.ts` outlines light words; damage numbers have an edge of 4 units and read over lanterns and paper beasts (`numbers` in `fight-view.ts`). A native app draws an outline but no shadow, so nothing relies on `shadow`. The width is a whole number of half units.
- **The first one hit is traced in gold.** `aimedAt` in `fight-view.ts` is one `outline`, on the single puppet that the gold line would strike first; `width` is how wide it is.
- **A shop list that scrolls.** `src/scenes/shop-counter.ts` builds the list with `createSkinUi`, which makes parts only for the rows in sight and gives a chosen and a pressed row a look of their own. A row more in `heroes`, `arenas` or `permanentUpgrades` is one thing more for sale; `wide` and `high` at the head of the file set the size of a row. The kit leaves the keyboard alone, so arrow keys and gamepads still go through `update` in `src/scenes/workshop.ts`.
- **Before and after at a glance.** `6 → 7` in the list is three runs of text, and the last of them is green and a size larger (`wareOf` in `src/scenes/workshop.ts`). `figures` in `src/scenes/paper-ui.ts` turns the numbers of a description gold with `textRuns`, and of a comparison only the one after the arrow.
- **A firework for a purchase.** `celebrate` in `shop-counter.ts` opens a card with `ui.popups`: `enter` and `leave` hold its motion, `seconds` how long it stays, and a tap or a key sends it away.
- **A street out of focus behind a sheet.** `soften` in `src/scenes/shell.ts` gives the street and the readouts `blurRadius: 5` while a sheet is open and takes it away when it closes. The street behind the stall, the binding and the ledger has `blurRadius: 6` (`hangBackdrop` in `street.ts`). It takes whole numbers from 0 to 8.
- **Few filters.** A native app draws at most 8 nodes with a filter in a frame, a web page 32; the lane uses 1 here, and an open sheet at most 3. Give a filter to a whole layer, and make sure that the picture still stands without it.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 450×800 (`fit: 'expand'`, `orientation: 'portrait'`) with the pause button at the top right and the semantics tree `reading`; `loadData`, the session, `wing.theme` and `wing.ui.theme`, the refitted dialogs, credits and audio, the scenes; rebuilds the current scene when the language changes; `wing.state` every frame |
| `src/stage.ts` | `W`, `H` |
| `src/data.ts` | Row types; `loadData` (the 20 tables through `wing.table`, falling back to the inline boot payload, Wing's `boot.json` or the packaged `tables.json` and `tuning.json`); `installTables` (indexes the rows, checks ids, wave numbers, formations, recipes, prices and lantern positions, and generates the missing *New*, *Level up* and charm slips); `gameRows`, `feel` (the live sliders), `countWord` (Chinese numerals), `countText` (English singulars) |
| `src/state.ts` | `GameState` (version 3): the run, the profile (purse, permits, craft ranks) and the shot in flight in one object; `report` |
| `src/rules.ts` | The run: `initializeFront`, `beginPlay`, `newRun`, `setAim`, `nudgeAim`, `selectTube`, `fireShot`, `fireEncore`, `settleShot`, `claimUpgrade`, `chooseFusion`, `snapshotGame`, `restoreGame` (save validation and migration); the aim line `trajectoryInfo`; the expert policy `chooseShotAngle`; `simulateShot`, the fixed-step solver of the balance tests |
| `src/mechanisms.ts` | The chime corridor (`corridorReady`, `corridorAimAngle`, `corridorCrossing`, `enterCorridor`), the pinwheel's turn (`advanceRotor`, `strikeRotor`, `predictedRotorAngle`), and `nextSurface`, a ray against the walls, trough, lanterns, posts, rails, eave, blade and imps |
| `src/projectiles.ts` | Damage and the blasts: `impactEnemy` (one resolver for every contact), `split`, `chainedHits`, `detonatePetal`, `resolveEchoes`, `steerProjectile`, `noteBounce`, `resolveSalvo` |
| `src/enemy-turn.ts` | `markIntents` (the actions announced a turn ahead) and `advanceEnemies` (the row advance and breaches, then the announced steps, guards, heals, summons and wards) |
| `src/rewards.ts` | Slips and charms: `dealOffers`, `legalUpgrade`, `applyUpgrade`, `slipDetails`, `previewUpgrade`, `partnersOf`, `passiveValue`, `turnCapacity`, `consumeEffect`, `finishBlessings` |
| `src/fusion.ts` | `eligibleRecipes`, `exchangeMaterials`, `takeIgnition` |
| `src/workshop.ts` | The profile's ledger: `purchase` and the counter's `reserveFor` and `shortfall`, `equip`, `openStarterPermits`, `craftBonus` with `gateCapacity`, `baseDamageBonus`, `aimLength` and `clearReward`, `bindStreet`, `validWorkshopSave` |
| `src/persistence.ts` | `initializeSession`, `save`, `resume`, `unfinishedSave` (whether the title offers *Continue*): the slot `auto` (`preview` in the demo) at version 1 |
| `src/telemetry.ts` | `moment` (the fields of every analytics moment), `afterReward` |
| `src/keeper-policy.ts` | One policy for the demo and the balance test: `keeperSlip`, `keeperTube`, `keeperAngle`, and the novice's `noviceGuides` and `noviceAngle` |
| `src/autoplay.ts` | `autoplay`: the demo through the displayed controls and the workshop orders; `releasePreviewFollowup` |
| `src/audio.ts` | `setupAudio` (sound recipes and scores), `sound` (pitch, pan, ducking), `stepAudio`, `music`, the keepers' lines (`keeperLine`, `speakKeeper`), `localizeCredits` |
| `src/formation-sight.ts` | `formationAtRest` (no shot until the ranks stand on their cells), `thumbBearing` (drag steering) |
| `src/impact-frame.ts` | `impactFrame` (hits on one beast in one frame summed), `inkLimits` (the fixed capacities), `contactInk` (sparks per chime) |
| `src/preview-flight.ts` | `firstFlightPace`, `shownPatterns`: the demo's readable first showing of each blast |
| `src/signature-timing.ts` | `signatureTiming`, `wickBeat`, `salvoPose`, `weaveFrame`, `wickFrame`: the beats of the two signature moments |
| `src/scenes/level.ts` | Registers `title` and `level`: the street, input, *Fire* and the aim arrows, the rack, the pause items, the last-imp slow motion, the demo's speed, and the saves and analytics of a shot |
| `src/scenes/physics.ts` | `makeStreetPhysics`: the engine physics world, its bodies and the pinwheel joint, contact counting, corridor entry |
| `src/scenes/fight-view.ts` | `makeFightView`: the status bar, imps and their motion, the aim line and the gold outline of its target, trails, damage numbers, bounce sounds, thrown puppets |
| `src/scenes/fight-effects.ts` | `fireFlower` (one firework); `makeFightEffects`: particle emitters for sparks and paper, the flash of a contact, blast rosettes, the salute's line and fireworks |
| `src/scenes/corridor-view.ts` | `makeCorridorView`: the arch, rails and pinwheel pictures, the 32 notches, the corridor plate |
| `src/scenes/lane-lights.ts` | `makeLaneLights`: the twelve temple lanterns and their first-shot lighting |
| `src/scenes/enemy-signs.ts` | `hangWaveCord` (the fifteen studs above the field), `makeEnemySigns` (intent marks on the ground, the boss nameplate), `markEnemy` |
| `src/scenes/tube-effects.ts` | `trailInk` (a trail colour per blast), `showWeaponMark` (the stamp each blast leaves), `beadsForFlight` |
| `src/scenes/tube-rack.ts` | `mountTubeRack`, `tubeName` |
| `src/scenes/first-watch-guide.ts` | `firstWatchGuide`: the drag-start band and the last-shot lesson |
| `src/scenes/screens.ts` | Registers `draft`, `fusion`, `workshop`, `win` and `loss`: their buttons, focus and keys |
| `src/scenes/draft.ts` | `mountSlips` |
| `src/scenes/fusion.ts` | `mountRecipeBook`, `mountWeave` |
| `src/scenes/workshop.ts` | `mountWorkshop`: the three counters, purchases and focus |
| `src/scenes/shop-counter.ts` | `counterList` (the list), `counterWindows` (the card that opens with a purchase) |
| `src/scenes/dawn.ts` | `dawnGate`: the opening doors and fifteen studs at daybreak |
| `src/scenes/street.ts` | `theme`; words and plates: `label`, `edgeOf`, `board`, `plate`, `cartouche`; backdrops: `drawStreet`, `hangBackdrop`, `hangSign` |
| `src/scenes/light.ts` | `lampLight`, `ember`, `aura`, `makeLight`, `makeBand`: every light, coloured from one soft dot |
| `src/scenes/paper-ui.ts` | `paperUi` (one set of parts from `createSkinUi`), `passage` (words that break into lines), `figures`, `mainButton`, `notice`, `leap` |
| `src/scenes/screen-fit.ts` | `arrangeScreen`, `onScreen`; the layers `page`, `head` and `foot`; `acrossScreen` |
| `src/scenes/prints.ts`, `print-bindings.ts` | `mountPrint`, `mountCounterPrint`, `warmPrints`; the generated `indexedPrint` and `playRecordedLine` |
| `src/scenes/still-prints.ts` | `hangPicture`, `hangSeal`: pictures that do not breathe (backdrops, the shop, the plaque, gates, seals) |
| `src/scenes/reading.ts` | `reading` (the semantics tree), `readScene`, `readAimButton`, `readerHasFocus` |
| `src/scenes/shell.ts` | `fitWingDialogs` (Wing's pause, settings and credits cards in the theme), `soften`, `mountPauseSeal` |

`game.mjs` only imports `src/main.ts`. `scripts/generate-prints.mjs` writes `src/scenes/print-bindings.ts` from `wing.game.json`, and `scripts/verify-art.mjs` is a release check that nothing else calls (see *Quality it meets*). `types/` holds the engine's declarations that `tsconfig.json` maps the imports to. Below, modules are named by path from `src/`.

**Screens.** `title` (the street of wave 1, with `front` and no pause) and `level` share `enterStreet` in `scenes/level.ts`. A cleared wave goes to `draft`; claiming a slip goes on to `fusion` when a recipe is ready, otherwise to the next wave in `level`, and after the last wave to `win`; a fallen gate goes to `loss`. The stall's *Inspect the binding seal* opens `fusion` as the recipe book. `workshop` opens from the title, the pause menu and the loss screen, and after the daybreak salute; *Take the watch* there starts a run. When the last wave's binding leaves a creation waiting for its first shot, the daybreak salute goes back to the cleared street for that one shot.

**State.** All data lives in `state`, one `GameState`: the seed, wave, turn, gate fire and shots; the imps with their announced intents; the shot in flight (each projectile's position, velocity, bounces and struck targets, and pending echoes); the pinwheel's phase; the pouch (`inventory`), the charms (`passives`), the three slips on offer, the selected recipe and `pendingIgnitionIds`; the run's coins and outcome; and the profile's purse, owned keepers and venues, craft ranks and last settled run. `persistence.ts` saves `{game: snapshotGame(), screen}` through `wing.progress` at version 1 after every shot, settled shot, tube switch, slip selection and claim, binding and purchase, and on scene changes. `restoreGame` migrates the inner state from versions 1 and 2 and refuses a save that does not hold together, keeping the current run. A save taken mid-flight rebuilds the physics bodies from the saved projectiles and continues the same shot.

**Rules and view.** Every input, the demo and the tests go through the same rule calls (`fireShot`, `selectTube`, `claimUpgrade`, `chooseFusion`, `purchase`). In play, `scenes/physics.ts` moves the shells with the engine's physics world and hands each contact to the pure rules (`impactEnemy`, `noteBounce`, `resolveSalvo`, `enterCorridor`); the balance tests run the same rules through `simulateShot`, which traces the same shapes with `nextSurface` at the same fixed step, and the aim line uses that tracer too. Apart from `main.ts` and `autoplay.ts`, which drives the scenes' controls, the modules at the top of `src/` load no engine value, directly or through the scenes, so the tests import them directly.

**Interface.** `theme` in `scenes/street.ts` holds the tokens of the *Interface* section of `design.md`. `main.ts` passes it to `wing.ui.theme`, and `fitWingDialogs` (`scenes/shell.ts`) lays out Wing's pause, settings and credits cards with it, the closing action as the tall primary button. `label` never sets type below the caption size. Every label the game draws, and the words of the Wing cards it refits, are set in the one face `uiFont` (Microsoft YaHei); the title on the plaque has a display face, and the buttons of `wing.ui.button` keep Wing's own. `mainButton` (`scenes/paper-ui.ts`) draws the primary button of a screen as a gold plate; it still is a `wing.ui.button`, which gives it its press, its sound and its name for a screen reader. `uiFont` lists Microsoft YaHei first, then PingFang SC, Noto Sans CJK SC and the system's sans face, so a device without Microsoft YaHei still shows a sans face.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xffc441` / `0x491407` |
| `secondary` / `onSecondary` | `0x284055` / `0xfff0cf` |
| `danger` / `onDanger` | `0xa92c38` / `0xfff5de` |
| `surface` / `onSurface` / `muted` | `0x172235` / `0xfff0cf` / `0xc8b99f` |
| `font` | display 40, title 30, body 21, caption 18 |
| `radius`, `height` | 9; primary 76, secondary 64, text 64 |

Each screen has one primary action:

| Screen | Primary | Others |
| --- | --- | --- |
| Title | *Fire*, or *Continue* while a night is unfinished | *Workshop*, *Settings*, *Credits* |
| The watch | *Fire* | the gold arrows, the firecracker rack, pause |
| Fortune Slips | *Keep slip & continue* (*Keep the closing slip* on the last wave) | the three slips; *Inspect the binding seal* |
| Twin-flame Binding | *Bind and equip*; *Skip ceremony* during the weave | *Keep both*, *Previous*, *Next* |
| The recipe book | *Back to the slips*, *Back to the lane*, *Back to the ledger* or *Back to title* | *Next recipe* |
| Lamplight Workshop | *Buy · {price}*, or *Owned · Equip for next watch* | *Keepers*, *Venues*, *Crafts*, the list, *Take the watch* (*Continue* during a run), *Back to title* |
| Daybreak at the Gates | *Send up a salute* | *Back to title* |
| The gate went dark | *Stand watch again* | *Workshop*, *Back to title* |

A disabled button says why. *Fire* reads *In flight*, *Resolving wave* or *Foes moving* while the ranks walk to their cells; *Keep slip & continue* reads *Choose a slip* until a slip is picked; a purchase short of coins reads *Short by {n} coins*, counting the coins the first watch still owes its keeper and venue, and tapping it then says *Keep {n} coins for your first watch*; an item already held reads *Equipped for next watch* or *Mastered*. Tapping a disabled button, or the tube already loaded, toasts the reason, such as *Already loaded*.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 掌火瞄射, aim and fire (`ammoSpent`) | `setAim`, `nudgeAim`, `fireShot`, `trajectoryInfo`; `controls` in `scenes/level.ts`; `thumbBearing` | `runRules` (launch, aiming and `ammo` columns) | `aim.test.ts`, `formation-sight.test.ts` |
| 门线守夜, the gate line (`breachDamageTaken`) | `settleShot`; `advanceEnemies`; `turnCapacity` | `runRules.gateHp`, `gateRow`; `enemies.breach`, `bosses.breach`, `returnRow`; the Lantern Knot | `gate.test.ts`, `outcome.test.ts`, `night-watch.test.ts` |
| 岁序布阵, wave formations (`wavesCleared`) | `spawnWave`, `finishWave`; `markIntents`, `advanceEnemies`; `scenes/enemy-signs.ts` | `waves`, `enemies` | `night-watch.test.ts`, `first-watch.test.ts`, `formation.test.ts` |
| 守岁结局, the night's end (`outcome`) | `settleShot`, `advanceAfterClaim`, `settleLedger`; the `win` and `loss` screens; `dawnGate` | `runRules.victoryReward` | `night-watch.test.ts`, `gate.test.ts`, `outcome.test.ts` |
| 坊间机巧, street mechanisms (`corridorReadyTurn`) | `mechanisms.ts`; `scenes/physics.ts`; `scenes/corridor-view.ts` | `arenas` (`obstacles`, `rotor`, `arch`, `corridor`), `mechanisms`; `corridorSlope`, `corridorCooldown` | `mechanisms.test.ts`, `salvo.test.ts` |
| 三十二响, thirty-two chimes (`longestRicochet`) | `noteBounce`, `resolveSalvo`; the counting in `scenes/physics.ts`; `salute` in `scenes/fight-effects.ts`; `salvoPose` | `maxBounces`, `salvoBonus`, `bouncePitchSteps`, `signature`; `saluteBlooms` | `salvo.test.ts`, `impact-frame.test.ts`, `signature-timing.test.ts` |
| 十筒爆法, ten firecrackers (`secondaryDamageDealt`) | `impactEnemy`, `split`, `chainedHits`, `detonatePetal`, `resolveEchoes`, `steerProjectile`; `showWeaponMark` | `firecrackers`, `evolvedFirecrackers` | `projectiles.test.ts`, `evolved-projectiles.test.ts`, `flower-stall.test.ts` |
| 花签选三, pick of three (`claimedThroughWave`) | `dealOffers`, `legalUpgrade`, `applyUpgrade`, `slipDetails`; `claimUpgrade`; `mountSlips` | `upgrades`, `passives`; `draftSize`, `limitTubes`, `maxTubeLevel`, `levelDamage` | `flower-stall.test.ts`, `first-watch.test.ts` |
| 双芯合花, twin-flame binding (`evolvedTubeCount`) | `eligibleRecipes`, `exchangeMaterials`, `takeIgnition`; `chooseFusion`; `mountRecipeBook`, `mountWeave`; `makeLaneLights` | `recipes`, `evolvedFirecrackers.lampColor`, `arenas.lights`; `signature` | `fusion.test.ts`, `signature-timing.test.ts` |
| 岁兽甲阵, armored year beasts (`bossArmorStripped`) | armor in `hurt` (`projectiles.ts`); `markIntents`, `advanceEnemies`; `makeEnemySigns` | `bosses`, `waves.boss` | `night-watch.test.ts`, `first-watch.test.ts` |
| 赏钱归账, banking the coins (`earningsBanked`) | bounties in `hurt`, `finishWave`, `settleLedger`; `clearReward` | `bounty` of `enemies` and `bosses`; `waveReward`, `victoryReward`, `openingPurse` | `ledger.test.ts`, `balance.test.ts`, `outcome.test.ts` |
| 花坊开埠, workshop permits (`ownedPermitCount`) | `purchase`, `equip`, `openStarterPermits`, `bindStreet`; `mountWorkshop` | `heroes`, `arenas` (`price`); `defaultHero`, `defaultArena` | `permits.test.ts`, `formation.test.ts` |
| 手艺传家, lasting crafts (`permanentRanks`) | `purchase`, `craftBonus`, `gateCapacity`, `baseDamageBonus`, `aimLength`, `clearReward` | `permanentUpgrades` | `crafts.test.ts`, `permits.test.ts`, `content-extension.test.ts` |

Each check key is sent every frame through `wing.state` by `main.ts`: `report()` in `state.ts`, plus `scene`. `outcome` is `playing` until the gate falls (`lost`) or the last wave's slip is claimed and any binding settled (`won`). Wing's playtests check that each key changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 20 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `runRules` | 1 | the rules of a night | see *The rules row* | everything, as `content.rules` |
| `arenas` | 2 | a venue | `id`, `zh`, `en`, `slot`, `price`, `left`, `right`, `top`, `drain`, `lights` (12 points), `rotor` (`x`, `y`, `width`, `height`, `baseDegPerSecond`, `initialAngle`), `arch` (`x`, `y`, `width`, `height`, `angle`), `corridor` (`left`, `right`, `top`, `bottom`, `entryX`, `entryY`, `entryWidth`, `direction`, `wallThickness`), `obstacles` (`id`, `kind`, `x`, `y`), `descriptionZh`, `descriptionEn` | `bindStreet`, `mechanisms.ts`, `scenes/physics.ts`, `corridor-view.ts`, `lane-lights.ts`, `street.ts`, the workshop |
| `mechanisms` | 4 | a kind of mechanism | `id`, `zh`, `en`, `speedScale`; `radius` (lantern, post); `boostDegPerSecond`, `decaySeconds` (rotor) | `nextSurface`, `advanceRotor`, `scenes/physics.ts` |
| `heroes` | 3 | a keeper | `id`, `zh`, `en`, `price`, `tube`, `slot` | `bindStreet`, `workshop.ts`, the workshop, `keeperVoiceId` |
| `firecrackers` | 10 | a base firecracker at level 1 | `id`, `zh`, `en`, `slot`, `damage`, `children`, `inkPattern`, and the columns of its blast (see *A firecracker row*) | `projectiles.ts`, `rewards.ts`, `fight-view.ts`, `tube-effects.ts` |
| `evolvedFirecrackers` | 6 | an evolved firecracker | the same, plus `lampColor`, `descriptionZh`, `descriptionEn`; `enShort` (four rows), the shorter English name the rack prints | the same; `lane-lights.ts`, `scenes/fusion.ts`, `tube-rack.ts` |
| `recipes` | 6 | a fusion | `id`, `a`, `b`, `result`, `zh`, `en` | `fusion.ts`, `partnersOf`, `keeperSlip`, the recipe book |
| `enemies` | 6 | an imp | `id` (its letter in formations), `zh`, `en`, `slot`, `hp`, `armor`, `breach`, `bounty`; `action`, `period` (X, G, L); `armorGift`, `armorLimit` (G); `healAmount`, `healRange` (L); `foldReduction` (T); `hideFullHealth` (J) | `spawnWave`, `projectiles.ts`, `enemy-turn.ts`, `enemy-signs.ts` |
| `bosses` | 3 | an armored year beast | `id`, `zh`, `en`, `slot`, `hp`, `armor`, `breach`, `bounty`, `action`, `period`, `returnRow`; `exposedDamage` (B5); `summonKind`, `summonCount`, `summonRow` (B10); `wardCount`, `armorGift`, `reforgeAt`, `reforgeArmor` (B15); the nameplate words `omenZh`/`omenEn`, `castZh`/`castEn`, `brokenZh`/`brokenEn`, `reforgeZh`/`reforgeEn`, `reforgedZh`/`reforgedEn` | as `enemies`, with which they are indexed |
| `waves` | 15 | a wave | `id`, `number`, `zh`, `en`, `frontRow`, `healthBonus`, `formation`; `boss` (waves 5, 10, 15) | `spawnWave`, `advanceAfterClaim`, `hangWaveCord`, `dawnGate`, the music in `scenes/level.ts` |
| `passives` | 6 | a charm | `id`, `zh`, `en`, `slot`, `effect`, `value`; `cap` (Wide Barrel, Carved Ruler, Lantern Knot); `repeat` (Incense Paper, Red Powder, Gate Patch); `heal` (Gate Patch) | `rewards.ts`, `projectiles.ts`, `enemy-turn.ts` |
| `upgrades` | 26 | a slip | `id`, `kind` (`new`, `level`, `passive`), `target`, `zh`, `en`, `descriptionZh`, `descriptionEn` | `dealOffers`, `slipDetails`, `mountSlips` |
| `strings` | 98 | an interface word or line | `id`, `zh`, `en`; some rows carry variants (see *Two languages*) | `wing.text`; `gameRows` for the variants |
| `sounds` | 21 | a synthesized sound | `id`, `recipe` (`wave`, `from`, `to`, `seconds`, `volume`, `decay`); `tail` (10 rows), further notes | `setupAudio` |
| `music` | 6 | a score | `id`, `play` (`mood`, `seed`, `tempo`, `bars`), `intensity` | `setupAudio`, `music` |
| `voices` | 6 | a keeper's line | `id`, `zh`, `en`, `preferredVoice`, `rate`, `pitch` | `keeperLine`, `speakKeeper` |
| `credits` | 3 | a credits line | `id`, `role`, `roleZh`, `roleEn`, `name` | Wing's credits panel; `localizeCredits` |
| `permanentUpgrades` | 4 | a craft | `id`, `zh`, `en`, `slot`, `prices`, `values`, `descriptionZh`, `descriptionEn`, `effect` | `workshop.ts`, the workshop |
| `previewOrders` | 7 | a demo purchase | `id`, `visit` (`opening`, `dawn`), `kind`, `item`, `rank` | `autoplay.ts` |
| `saluteBlooms` | 6 | a salute firework | `id`, `x`, `y`, `r`, `t`, `color` | `scenes/fight-effects.ts` |

**The rules row.** `runRules` has one row, `eve`. The night's length is not in it: `installTables` sets `fullNight` to the number of `waves` rows.

| Group | Columns (value) |
| --- | --- |
| Stage and grid | `originX`, `originY` (225, 690), `columnX` (105, 153, 201, 249, 297, 345), `rowY` (152), `rowPitch` (54), `gateRow` (9), `enemyRadius` (19) |
| A shot | `speed` (680), `maxSpeed` (840), `radius` (6), `maxAngle` (68), `shotSeconds` (5), `step` (1/120), `maxBounces` (32), `bouncePitchSteps` (24) |
| Aiming | `keyAngle` (2), `heldAnglePerSecond` (70), `dragThreshold` (12), `thumbAnchor` (64), `thumbStart` (4), `thumbLearnAngle` (0.5), `previewReflections` (2), `aimLength` (360) |
| A turn and the pouch | `ammo` (3), `gateHp` (6), `draftSize` (3), `limitTubes` (4), `maxTubeLevel` (3), `levelDamage` (1) |
| The corridor | `corridorSlope` (0.19), `corridorCooldown` (3), `salvoBonus` (12) |
| Coins | `openingPurse` (30), `waveReward` (3), `victoryReward` (15) |
| The start | `defaultHero` (`he`), `defaultArena` (`lane`) |
| Beats | `signature`: `sweep` 0.3, `rise` 0.23, `apexUntil` 0.82, `fall` 0.34, `firstCrown` 0.84, `saluteEnd` 1.8, `fullWicks` 1.12, `weave` 1.2, `reveal` 0.4, `display` 0.76 |
| Policies | `aimErrorPeriod` (4), `aimErrorDegrees` (6), `noviceTargets` (3) |

**A formation.** A `waves` row's `formation` lists its rows from the front back, one character per column: `.` is empty, a letter is an `enemies` id, `B` is the wave's `boss`. The front row stands on row `frontRow`, the next on `frontRow − 1`; ordinary imps and their summons add `healthBonus` to their HP, bosses do not. A cell's centre is x = `columnX[col]`, y = `rowY` + row × `rowPitch`, and row `gateRow` is the gate line.

**A firecracker row.** The blast comes from the columns a row has, read by `impactEnemy` and `steerProjectile` in `projectiles.ts`:

| Columns | Blast | In |
| --- | --- | --- |
| `children`, `childAngle`, `childDamageScale` | split into petals on the first hit | Twin Skip |
| `seekRadius`, `turnDegrees` | seek the nearest imp (base firecrackers after a bounce) | Eaves Whistle, Golden Eave Thread |
| `blastRadius` | damage every imp within the radius | Brocade Bloom, New Year Bell |
| `pierceTargets` | pass through up to n different imps | Garnet Snap, Golden Eave Thread |
| `bouncesPerBead`, `maxBeads` | +1 damage per n bounces | Abacus Strand, Counting Jade |
| `returns` | reverse once after a hit | Shuttle Spool, Counting Jade |
| `echoDelay`, `echoDamage`, and `echoColumns` or `echoRadius` | a second hit after a delay, in a row of cells or a circle | Hollow Drum, New Year Bell |
| `stripArmor`, `bareBonus` | strip armor first; extra damage on bare imps | Cinnabar Seal, New Year Bell |
| `falls`, `fallScale` | tassels on the nearest imps below in the column | Tassel Star |
| `chainRadius`, `chainScale`, `chainJumps` | leap to the nearest new imp | Lantern Wick |
| `childDamage`, `childBlastRadius` | petals that burst on their own | Hundred-Petal Canopy |
| `fallColumns`, `fallTargetsPerColumn`, `fallDamage` | rain on the imps nearest the gate in three columns | Thousand-Strand Falls |
| `forkRadius`, `forkDamage` | petals that each seek a different neighbour | Braided Stars |

`inkPattern` picks the trail colour and the stamp (`trailInk`, `showWeaponMark`) and is what the demo records as a blast shown.

How the rows connect: a keeper's `tube` and a recipe's `a` and `b` name `firecrackers` rows, and a recipe's `result` an `evolvedFirecrackers` row; an `upgrades` row's `target` names a base firecracker (`new`, `level`) or a `passives` row (`passive`); a wave's `boss` names a `bosses` row and its formation's letters `enemies` rows; a summon's `summonKind` is an `enemies` id; a `previewOrders` row's `item` names a keeper, venue or craft. Every `slot` names a picture slot of `wing.game.json`, and `voices` ids are the keepers' `voice-<id>-start` and `voice-<id>-fuse`. Wing reads `strings` for `wing.text` and `credits` for its credits panel. The three credits lines (design and programming, paper-cut illustration, composition and sound design) name the AI in both languages; a creator replaces `name` with their own.

**The sliders.** `tuning.json` holds 10 values; `feel` in `data.ts` reads them live through `wing.tune`.

| Group | Keys (default) |
| --- | --- |
| Trail (火迹) | `trailLife` (0.14) |
| Hits (命中) | `hitStop` (0.028), `hitShake` (1.5), `heavyHitStop` (0.055), `heavyHitShake` (3), `hitShakeTime` (0.12) |
| Finish (收尾) | `finishHold` (0.46), `slowScale` (0.28), `slowTime` (0.36), `saluteHold` (1.28) |

**Where the data comes from.** `loadData` asks `wing.table` for each of the 20 tables, with the rows of the export's inline boot payload, Wing's `boot.json` (in Wing's preview) or the packaged `tables.json` and `tuning.json` as the fallback, so rows the editor provides win. `installTables` then indexes the rows and stops with an error on a missing or duplicated id, a broken formation, a recipe without its parts, a keeper with an unknown tube or a craft whose prices and values differ in length. The tests install `tables.json` directly through `tests/fixture.ts`, and `tests/content-extension.test.ts` checks that edited and missing tables and sliders mix as described.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`; counts in Chinese are written as numerals by `countWord` (三十二). A few `strings` rows carry more than `zh` and `en`: short forms for the slip cards (`zhShort`/`enShort` on six `draft…` rows), `zhMaster`/`enMaster` and `zhPaid`/`enPaid` on `shopEquipped`, the title's goal (`goalZh`/`goalEn` on `start`), the pause seal's name (`pauseZh`/`pauseEn` on `resume`), the aim arrows' and the first-night lessons' words on `hintDrag`, the workshop's short name (`shortZh`/`shortEn`) the headings of the example ledgers (`previewZh`/`previewEn` on `win` and `loss`), and the English for a count of one (`enOne` on six rows, such as *1 coin* and *1 shot left*, chosen by `countText` in `data.ts`). Names and descriptions sit on their content rows, chosen by `wing.language`; a slip's description is filled from the live run by `slipDetails`. When the language changes outside the settings dialog, `main.ts` rebuilds the current scene. `localizeCredits` sets each credits line's `role` from `roleZh` or `roleEn`, `fitWingDialogs` heads the credits card with the title in the language in play, and `release.json` carries the store text in both languages.

## How to

**Resize the drum.** In `src/scenes/salute-drum.ts`, change `firePad` and the transparent pad drawn over the drum together. In a taller window, tap near the end of the *Fire* key. When the drum takes its place, the same spot should still answer.

### Add a firecracker

1. Copy the `firecrackers` row whose blast you want and give it a new `id`, `zh`, `en`, `slot` (`tube-<id>`) and `damage`; keep its blast columns and `inkPattern`, or combine columns from *A firecracker row*.
2. Slips come by themselves: for a firecracker without `upgrades` rows of its own, `installTables` adds `new-<id>` and `level-<id>` with the wording of `draftDirect` (*Direct damage {a} → {b}*). `upgrades` rows of kind `new` or `level` for it take their place with your own words.
3. Declare a `sprite2d` slot with its PNG in `assets/` (a JPEG serves for an opaque picture) in `wing.game.json`, then run `node scripts/generate-prints.mjs` to add the slot's literal `wing.slot2d` case to `src/scenes/print-bindings.ts`, which Wing's static inspector reads. Until then `mountPrint` loads the picture through `wing.slots`.
4. A new `inkPattern` needs a colour in `trailInk` and a stamp in `showWeaponMark` (`scenes/tube-effects.ts`); an existing pattern needs nothing.
5. Raise `firecrackers` in `plan.json`'s `scale.counts` and add the picture to the art list of the design. `tests/content-extension.test.ts` appends a copy of Brocade Bloom with its own slot and checks that it is offered, claimed, fired and bursts on its neighbours.
6. A blast of a new kind is code: a column on `TubeRow` (`data.ts`), its effect in `impactEnemy` (`projectiles.ts`), a case in `firstFlightPace` (`preview-flight.ts`) so that the demo knows when it has been shown, and a test in `tests/projectiles.test.ts`.

### Add a fusion

1. Add an `evolvedFirecrackers` row: `id`, names, `slot` (`evo-<id>`), `damage`, `children`, its blast columns, `lampColor` (the colour the twelve lanterns take on its first shot), `descriptionZh` and `descriptionEn` (shown in the recipe book and the weave) and `inkPattern`.
2. Add a `recipes` row: `a` and `b` two different base firecrackers, `result` the new row, `zh` and `en`. `installTables` refuses a recipe whose parts are missing or the same.
3. The binding opens when `a` and `b` are both at `maxTubeLevel` (3) and the result is not already held (`eligibleRecipes`). `dealOffers` offers the missing partner of the selected tube on odd waves and prefers a pack for the lower-level material, taking recipes in table order.
4. Picture, trail colour and stamp as for a firecracker. `tests/fusion.test.ts` plays every row of `recipes` from the starting Twin Skip through live shots and ordinary slips to its binding and first shot, and checks that the first shot lights the lanterns once.

### Add a wave, an imp or a boss

1. A wave is a `waves` row with the next `number` (numbers must run 1, 2, 3 and on), `frontRow`, `healthBonus` and a `formation` (see *A formation*). The night lengthens by itself: `fullNight`, the victory reward, the cord of studs above the field and the daybreak studs follow the row count, and `tests/content-extension.test.ts` adds a sixteenth wave. `tests/night-watch.test.ts` pins the shipped fifteen waves and their bosses, and the balance targets were set for fifteen, so update both with the table.
2. An imp is an `enemies` row with a one-letter `id` other than `B`, used in formations. Its behaviour is one of the existing actions or none: `step` (sideways every `period` turns), `guard` (`armorGift`, up to `armorLimit`, to the nearest ally in its row) or `heal` (`healAmount` to the most injured ally within `healRange`). `foldReduction` gives it the Doorprint Child's door boards, and `hideFullHealth` hides its bar while it is unhurt. Add its `imp-<id>` picture.
3. A boss is a `bosses` row named by a wave's `boss` and placed with `B` in its formation. It returns to `returnRow` after a breach and acts with `step` (and `exposedDamage`), `summon` (`summonKind`, `summonCount`, `summonRow`) or `ward` (`wardCount`, `armorGift`, `reforgeAt`, `reforgeArmor`); its nameplate words are its `omen…`, `cast…`, `broken…`, `reforge…` and `reforged…` columns. A wave with a boss plays the `boss` music.
4. A new action is code: the `Intent` type (`state.ts`), `markIntents` and `advanceEnemies` (`enemy-turn.ts`), the save check `validEnemyAction` (`rules.ts`), its ground mark in `groundMarks` and its plate in `markEnemy` (`scenes/enemy-signs.ts`).
5. Raise `waves`, `enemies` or `bosses` in `plan.json`.

### Add a mechanism to the physics world

A venue's mechanisms live in two solvers that must agree: the engine world built in `makeStreetPhysics` (`scenes/physics.ts`), which moves the shells in play, and `nextSurface` (`mechanisms.ts`), which draws the aim line and runs the balance tests' `simulateShot`.

1. Another lantern or post is data only: an `obstacles` entry `{id, kind, x, y}` in the `arenas` row. Both solvers loop over `obstacles` as circles of the kind's `radius` that multiply the shell's speed by its `speedScale`, and `fight-view.ts` mounts its picture. A lantern at the coordinates of one of the venue's `lights` also carries a larger wick.
2. A new kind of solid needs a `mechanisms` row (`speedScale`, and `radius` for a circle); a static body in `makeStreetPhysics` through `solid(role, id, x, y, shape, angle)` with a new `Role`; the same shape in `nextSurface` (`circle`, or `box`, which inflates the outline by the shell's radius as the engine's contact does); and its picture through `wing.slot2d`.
3. A moving part follows the pinwheel: a `dynamic` body pinned at its centre by a zero-length `distance` joint (`world.addJoint`), its angle set from the rules at each fixed step (`advanceRotor`, then `blade.angle`), and the same angle passed to `nextSurface` (`predictedRotorAngle` for the preview). The preview draws the route beyond a moving part dotted (`dynamicFrom`).
4. `tests/mechanisms.test.ts` checks the mechanism table, the pinwheel and the reed tongue, and `tests/salvo.test.ts` fires the corridor shot in every venue and checks its 32 rail contacts. Check the first contacts in the live game too: the *Acceptance* section of `design.md` allows a static mechanism's first contact to lie at most 7 units from the preview's.

### Add a keeper, a venue or a craft

1. A keeper is a `heroes` row: `id`, names, `price`, `tube` (a base firecracker) and `slot` (`hero-<id>`). Add the two `voices` rows `voice-<id>-start` and `voice-<id>-fuse` and their `audio_voice` slots, with `line`, in `wing.game.json`; `tests/soundscape.test.ts` requires both for every keeper. Run `node scripts/generate-prints.mjs` to add them to `playRecordedLine`.
2. A venue is an `arenas` row: `slot` (`bg-<id>`), `price`, the field's `left`, `right`, `top` and `drain`, the `lights` (the first-shot line counts them), the `rotor`, the `arch`, the `corridor` (`direction` 1 enters on the left and guides to the right, −1 is the mirror) and the `obstacles`. The columns and the gate line come from `runRules` and are shared by every venue, so keep them clear. `drawStreet` (`scenes/street.ts`) names `bg-alley` and `bg-quay` literally and loads any other backdrop through `wing.slots`.
3. A craft is a `permanentUpgrades` row: `effect` one of `gateHp`, `damage`, `aimLength` and `waveReward`, with one price and one value per rank (`prices`, `values`). A new effect is code in `craftBonus` and its readers (`workshop.ts`). `tests/content-extension.test.ts` adds a second gate craft.
4. The workshop lists every row of `heroes`, `arenas` and `permanentUpgrades`, so the new keeper, venue or craft is on sale at once. The default keeper and venue are paid from the welcome purse the first time a run starts (`openStarterPermits`), and other purchases keep that amount in reserve until then.
5. `tests/salvo.test.ts` buys and equips every venue and checks that its corridor shot makes 32 rail contacts and clears wave 1. Raise `heroes`, `arenas`, `permanentUpgrades` or `voices` in `plan.json`; for the demo, add `previewOrders` rows.

### Change a number and check it

1. Rules and content are in `tables.json` (the `runRules` row and the content rows); the hit feel, the trail and the finishing beats are in `tuning.json`. Wing reads both; the tests read the same `tables.json` and `tuning.json`.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, `node --test tests/*.test.ts` in the template folder, on a Node that runs TypeScript directly (Node 26 here).
3. Read the lines the tests print: `balance` for the novice and the expert (wins, median winning minutes, median coins, breach damage on waves 10–12, and each expert run), `first_wave`, `first_five_waves`, `fusion` (the slips each recipe took) and the corridor shots of `lane` and `quay`. The balance test asserts 5–9 wins in 12, a median winning run of 4–8 equivalent minutes, median coins of 55–190 and 135–240 coins for each expert win; the targets are in the *Acceptance* section of `design.md`.
4. Some tests pin shipped numbers, such as the 32 contacts and 9 coins of the wave-1 corridor shot in `tests/salvo.test.ts`, the bosses' armor in `tests/night-watch.test.ts`, the evolved blasts in `tests/evolved-projectiles.test.ts`, the first craft ranks in `tests/crafts.test.ts` and the tempos in `tests/soundscape.test.ts`. A deliberate change updates them and the design with it.

### Replace a picture or a sound

1. Pictures are the 62 `sprite2d` slots of `wing.game.json`, with their files in `assets/`: PNGs, and JPEGs for the five opaque scenes (`bg-alley`, `bg-quay`, `bg-workshop`, `dawn-gates`, `torn-gates`); Wing writes `slots.json`, the list its asset panel and preview read, from them. Replace a file under the same name or through the asset panel. The tables name the pictures they use (`slot` on keepers, venues, firecrackers, imps, bosses, charms and crafts).
2. Every picture is mounted by its literal name through `indexedPrint` in `scenes/print-bindings.ts`, which `scripts/generate-prints.mjs` writes from `wing.game.json`, because Wing indexes literal slot names; a slot missing from it still loads through `wing.slots`. While a replacement decodes, imps, keepers and firecrackers show a drawn paper silhouette (`fallbackDraw`).
3. `hangPicture` in `scenes/still-prints.ts` hangs the venue backdrops (`bg-alley`, `bg-quay`), the shop, the plaque and the gates of the ledger as still bitmaps, with the night ink as a gradient over them. On a long screen mirror images of a backdrop go on around it, so a replacement had better have no words near its edges.
4. Sounds are the 21 recipes of the `sounds` table (`game.sfx.define`). Each has an `audio_sfx` slot `sfx-<id>` whose `sounds` list names it, and a file there replaces it.
5. Opening and dawn use `festival-front`. Battles use `festival-lane`. The shop and loss share `festival-stall`. A creator can override the score with `theme-bgm`. Missing or unreadable files fall back to the six `music` rows.
6. The six `audio_voice` slots hold no recording yet. With one, `wing.say` plays it (`playRecordedLine`); without, `speakKeeper` uses a local speech voice of the device (`preferredVoice`, `rate`, `pitch`) at the voice volume, and the line shows on screen as a subtitle.
7. `assets/style.jpg` is the style frame the pictures were drawn from; no slot uses it.

## Quality it meets

**Rule tests.** `tests/` holds 26 test files with 94 tests and the fixture `tests/fixture.ts`; they import the rules modules and the data files, and `tests/content-extension.test.ts` also `scenes/prints.ts`. Run the test files under Node 26.

| File | Tests | Covers |
| --- | ---: | --- |
| `aim.test.ts` | 2 | the gold arrows turn 2° a tap, and direct fire and a continued save keep the same line and shots; the preview and the live shell share their start and the 68° limit, and repeated presses and petals spend no extra shot |
| `balance.test.ts` | 4 | the novice tries only the three front targets and the mouth, within the visible line; twelve seeds for each policy (below); three nights in one workshop pay the opening permits once; twelve seeds clear the first row with the coins conserved |
| `content-extension.test.ts` | 3 | an eleventh firecracker added as one row and one slot is offered, fired and bursts; a sixteenth wave and a second gate craft need no other change; editor rows win and missing tables and sliders fall back |
| `crafts.test.ts` | 2 | four crafts of two ranks, where a stale price or a coin short charges nothing and ranks apply from the next run; rank 1 gives 7 gate fire, +1 base damage, a 430 aim line and 4 coins a wave, and a saved shell keeps its damage |
| `evolved-projectiles.test.ts` | 6 | each of the six evolved blasts |
| `first-watch.test.ts` | 9 | the seeded three slips, reloads and a single claim; Eaves Whistle's seeking; the demo's corridor shot and Brocade Bloom; Fallen Plaque's step, exposure and breach; Crooked Scout and Clapper Belly; charms with a full pouch; old saves; packs and charms; twelve seeds through the first five waves |
| `flower-stall.test.ts` | 5 | a New and a Level up slip for every tube; all ten tubes reached over eight seeds; three distinct legal slips in every pouch state; a claimed slip survives a reload once; the six charms' limits |
| `formation-sight.test.ts` | 3 | no follow-up shot until the ranks, and a boss's sidestep, stand on their cells; drag steering |
| `formation.test.ts` | 1 | wave 1 on row 3; the opening permits paid 8 and 4 coins once |
| `foundation.test.ts` | 2 | the first pictures and the store icon declared as PNG or JPEG files; strings in both languages, six scores, valid sound recipes, three credits |
| `fusion.test.ts` | 5 | both venues from the corridor shot to the wave-6 lanterns; each of the six recipes through ordinary slips, binding and first shot; level-2 materials, overlapping recipes and keeping; Thread Mender's heal; old five-wave saves |
| `gate.test.ts` | 2 | eighteen misses lose on simultaneous breaches with no wave reward; a loss through real trajectories |
| `drum.test.ts` | 4 | Strike timing, front row, saved shots and default targeting |
| `slip-pairings.test.ts` | 2 | Pair forecasts, full pouch and crafted tubes |
| `impact-frame.test.ts` | 2 | hits on one beast summed per frame; spark tiers and the 10-unit core at the 32nd chime |
| `ledger.test.ts` | 1 | six defeats and a cleared wave bank 9 coins once |
| `mechanisms.test.ts` | 4 | the four mechanisms from the table; the pinwheel's speed, boost and decay and the dotted preview behind it; the reed tongue and its 3-turn cooldown; a save inside the corridor |
| `night-watch.test.ts` | 7 | the fifteen formations and three bosses; Doorprint Child; Hundredfold Year; Ringkeeper Year; a boss breach; the final slip and the victory reward banked once; old six-wave saves |
| `outcome.test.ts` | 1 | a night held with 1 gate fire; no bounty for imps that escape |
| `permits.test.ts` | 4 | the welcome purse shared by the counter and the street, and the shortfall the counter shows while it is held back; the demo's opening purchases; saving up to hire and open the quay, then the full chime from the right; old saves migrated once |
| `preview-flight.test.ts` | 3 | when the demo counts a blast as shown |
| `projectiles.test.ts` | 11 | the ten base blasts, levels and secondary damage, saves mid-pierce and mid-echo |
| `salvo.test.ts` | 2 | the corridor shot in every venue: 32 rail contacts, then six imps cleared at once; the full chime on an ordinary route, the row nearer the gate, armor first |
| `save.test.ts` | 3 | a save mid-split continues the shot; settled or out-of-range saves refused; only an unfinished night, or a creation still owed its curtain call, is offered as *Continue* |
| `signature-timing.test.ts` | 3 | the salute's sweep and lift before the fireworks; the 1.12 s lantern light after a close hit; reduced motion |
| `soundscape.test.ts` | 3 | layered drum cue,  six scores by scene and tempo, 21 sounds and six lines with their slots; panning by contact and ducking at the full chime |

**Balance test.** `tests/balance.test.ts` plays seeds 1–12 through the whole night with Zhuihe, Lantern Stitch Lane and no crafts, once with the novice policy (`noviceAngle`: the three nearest front targets and the open mouth, within the visible gold line) and once with the expert (`keeperAngle`: the corridor when it can be entered, otherwise a sweep in 2° steps), both with a seeded ±6° error on every fourth shot and `keeperSlip` for the slips. It checks every deal of slips and, after each run, the ledger and the purse. Equivalent time counts 2.4 s of aiming per shot, the flight, 3 s per slip and the shows.

| Target (`design.md`, *Acceptance*) | Asserted | Printed at this revision |
| --- | --- | --- |
| Wins | 5–9 of 12 for each policy | novice 6, expert 6 |
| Length | a median winning run of 4–8 equivalent minutes | novice 6.789, expert 5.9635 |
| Coins | a median of 55–190 per run; 135–240 for each expert win | a median of 190 for both; expert wins 203–205 |
| Late waves | every run that survives a wave reaches the next | waves 10–12: all 12 runs reach and survive for both; breach damage 0, 6, 3 (novice) and 0, 6, 6 (expert) |

**Release check.** `node scripts/verify-art.mjs` (it finds the template folder itself) checks that slot names are unique, regenerates `print-bindings.ts`, checks that every `slot2d`, `asset` and `say` call names a declared slot of the right kind and every picture slot is mounted, that the design's art and sound lists match the slots and the `music`, `sounds` and `voices` tables, that every table's row count equals `plan.json`'s `scale.counts`, that the store page's name matches the title, and that every picture is a whole PNG or JPEG with a size and the icon a square PNG. At this revision it prints *画作 62 幅，内容 20 表，中英商店页 1.0.0* (62 pictures, 20 content tables, store page 1.0.0). Wing's test runner does not run it.

**Wing's check.** Measured by Wing on 2026-12-07, and again on 2026-12-08 after the release fixes with Wing's playtest (`server/playtest.mjs`), the rule tests and the engine type check; commercial readiness is the 12-07 figure:

| Check | Result |
| --- | --- |
| Rule tests before the drum and pairing changes | 87 passed in 24 files |
| Rule tests with the drum and pairings | 94 passed in 26 files |
| Commercial readiness | 16 of 16 |
| Systems at work | 13 of 13 seen in a 23-second autoplay: aim and fire, the gate line, wave formations, the night's end, street mechanisms, thirty-two chimes, ten firecrackers, pick of three, twin-flame binding, armored year beasts, banking the coins, workshop permits, lasting crafts |
| Feedback in autoplay | 450 animations and 500 sounds per minute |
| Screens | 7 walked, with a clear hierarchy; Esc pauses; no Chinese left after switching to English; a save makes the title offer *Continue*; 28 controls reachable by a screen reader |
| Phone | 60 fps on a 390×844 viewport with the CPU slowed 4× |
| Balance simulation | novice policy: 12 runs, 6 wins, median win 6.79 min; expert policy: 12 runs, 6 wins, median win 5.96 min |
| Types | the engine type check passed |

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (98 rows), `zh`/`en` on content rows, `release.json`, credits roles in both languages; the language in Wing's settings, the scene rebuilt when it changes |
| Title | the street of wave 1 under the plaque, with the venue and the fifteen-wave goal; *Fire*, or *Continue* while a night is unfinished; *Workshop*, *Settings*, *Credits* |
| Pause | `pauseButton` in `wingPlay`, dressed with the `ui-pause` seal (`mountPauseSeal`), Esc and Start; *Save progress*, *Lamplight Workshop* and *Save & go to title* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 1 around a version-3 game state with migrations; a save after every shot, settled shot, slip, binding and purchase, mid-flight included; a message when a save fails; the demo saves to `preview` |
| Interface | `theme` through `wing.ui.theme`, Wing's dialogs refitted to it, one primary per screen, disabled buttons that say why |
| Phone | portrait 450×800 with `fit: 'expand'`, which fills a long screen and keeps clear of a notch, one-thumb aiming by drag, tap or arrows, controls at least 64 units tall (76 for the primary), captions at least 18 units |
| Screen readers | the `@egret/engine/ui/semantics` tree: a status line per screen, the aim arrows as buttons, named slips, tubes and buttons |
| New player | the first shot aimed at the corridor with one line, *Follow the gold line · Release or tap Fire*; the drag-start band until the player has steered; the last-shot lesson that marks the next row; Wing's key hints on the first turn on a desktop |
| Music and sounds | three scene recordings and six fallback score presets, 21 synthesized sounds with a slot each, six keeper lines with slots and local speech, the music ducked at the big moments |
| Calm | `game.reducedMotion`: no lift, fireworks, sparks, paper, shake, hit-stop, flash or slow motion; the salute, the binding and the lanterns still read |
| Credits | the `credits` table names the AI for each role in both languages; a creator replaces `name` |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `run_start`, `level_start` | the first shot of a run | `fire` in `scenes/level.ts` |
| `level_start` | a new wave after a slip or a binding | `afterReward` in `telemetry.ts` |
| `level_win` | a wave is cleared | `settled` in `scenes/level.ts` |
| `level_lose`, `run_lose` | the gate falls | `settled` in `scenes/level.ts` |
| `run_win` | the night is won with the last slip or binding | `afterReward` |
| `upgrade` | a slip is claimed (`kind` `new`, `level` or `passive`) or a pair is bound (`kind` `fusion`) | `scenes/screens.ts` |
| `purchase` | a keeper, venue or craft rank is bought | `scenes/workshop.ts` |
| `tutorial_step`, `tutorial_complete` | the player steers by drag, then sees the advance after a last shot | `scenes/first-watch-guide.ts` |

Every moment carries `moment()` from `telemetry.ts`: `run`, `level` (the wave), `turn`, `kills`, `seconds`, `score` (the run's coins) and `shots`. `wing.emitEvent` sends `hit`, `miss`, `milestone` (the first shot, a cleared wave, a binding) and `fail`.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `createPhysicsWorld` (`@egret/engine/physics2d`) | the street's world: no gravity, a fixed step of 1/120 s, one step per tick | `src/scenes/physics.ts:1`, `:28` |
| `world.addBody` | static walls, roof, lanterns, posts, rails and eave with `restitution` 1 and no friction; the corridor mouth and the imps as sensors; each shell as a dynamic circle | `src/scenes/physics.ts:40–45`, `:98`, `:105` |
| `world.addJoint` (`distance`, `length: 0`) | pins the pinwheel's dynamic blade at its axle; the rules set its angle at each step | `src/scenes/physics.ts:68–71`, `:113–114` |
| `world.onContact`, `world.step`, `world.removeBody`, `world.dispose` | contacts queued and handed to the rules, one chime per separation; fixed steps from an accumulator; bodies removed with their shells and imps; cleanup | `src/scenes/physics.ts:72–81`, `:141–204`; `:128`, `:238–241`; `:86`; `:242` |
| The aim trajectory | the gold line traced by `trajectoryInfo` with the same launch point, radius, outlines and reflection as the bodies, bounded by `aimLength` and dotted beyond the blade | `src/rules.ts:304–349`; `src/mechanisms.ts:58`, `:83`; `src/scenes/fight-view.ts:241–287` |
| The flight trail | positions sampled at each fixed step for `trailLife` (0.14 s), drawn as two layers with each blast's glyphs | `src/scenes/fight-view.ts:289–306`, `:307–346` |
| `createParticleEmitter` (`@egret/engine/particles`) | eight additive spark emitters (4 to 14 sparks, 66 in all) and one paper emitter (36), fired with `burstAtMany` at the real contacts and cleared under reduced motion | `src/scenes/fight-effects.ts:3`, `:139–142`, `:145–152`, `:168`, `:182`, `:247–249` |
| `fit: 'expand'`, `arrange`, `game.screen`, `game.safe` | the street fills the whole screen, and the readouts and buttons keep to the edges of the safe area | `src/main.ts:22`; `src/scenes/screen-fit.ts` |
| `createSkinUi`, `ui.scroll`, `ui.list`, `ui.popups` | the list of the shop and the card of a purchase; words that break into lines | `src/scenes/paper-ui.ts:23`; `src/scenes/shop-counter.ts:102`, `:130` |
| `textRuns`, `stroke`, `strokeColor`, `retainLastText` | only the figures of a sentence lit, light words with a dark edge, readouts that never blink | `src/scenes/paper-ui.ts:80`; `src/scenes/street.ts:29` |
| `renderEffect` (`blurRadius`, `outline`) | the street out of focus behind sheets and pages; the puppet aimed at traced in gold | `src/scenes/shell.ts:69`; `src/scenes/street.ts:134`; `src/scenes/fight-view.ts:60` |
| `game.browser.textureFromPixels`, `createSharedMaterial2D`, `NineSliceBitmap` | lamps, sparks, the light around a plate and the fuse: one soft dot, coloured and added to the street | `src/scenes/light.ts:20`, `:39`, `:84` |
| `beginLinearGradientFill`, `beginRadialGradientFill` | the dusk and the plates; the strokes of a firework are drawn in plain colours | `src/scenes/street.ts`; `src/scenes/fight-effects.ts:45` |
| `Bitmap` | the still backdrops, the shop, the plaque and the gates | `src/scenes/still-prints.ts` |
| `game.timeScale` | the last-imp slow motion (`slowScale` 0.28 for `slowTime` 0.36 s of real time) and the demo's speed | `src/scenes/level.ts:170–184`, `:365`, `:375–378` |
| `createUiSemantics` (`@egret/engine/ui/semantics`) | the semantics tree passed to `wingPlay`: a status line per screen and the two aim arrows as buttons | `src/scenes/reading.ts:2`, `:9`, `:19–27`, `:29–33`; `src/main.ts:20` |
| `wingPlay` (`@egret/wing/runtime`) | stage, fit, background, pause button, semantics, `setup`, `update` | `main.ts` |
| `wing.scenes` | seven screens, `front` on the title | `scenes/level.ts`, `scenes/screens.ts`, `main.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `data.ts` |
| `wing.text`, `wing.language` | two languages | scenes, `main.ts`, `audio.ts` |
| `wing.progress`, `wing.save` | versioned saves; the tutorial flags | `persistence.ts`, `scenes/level.ts`; `scenes/first-watch-guide.ts` |
| `wing.theme`, `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast`, `game.show` | tokens, buttons by role, the notice of a failed save, Wing's dialogs refitted | `main.ts`, `scenes/shell.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | pause menu, settings and the voice volume, credits | scenes, `audio.ts` |
| `wing.slot2d`, `wing.slots`, `wing.asset`, `wing.say`, `wing.act`, `wing.tag` | replaceable pictures and lines, puppet actions, named parts | `scenes/prints.ts`, `scenes/print-bindings.ts`, `scenes/fight-view.ts`, scenes |
| `wing.juice.squash`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | squashed props, events, per-frame values, the demo | `scenes/level.ts`, `scenes/fight-view.ts`, `scenes/workshop.ts`, `main.ts`, `autoplay.ts` |
| `wing.commercial.track` | analytics | `scenes/level.ts`, `scenes/screens.ts`, `scenes/workshop.ts`, `scenes/first-watch-guide.ts`, `telemetry.ts` |
| `game.keys`, `game.pointer`, `game.onTap`, `game.hints` | input; the first-turn key hints | `scenes/level.ts`, `scenes/screens.ts`, `scenes/workshop.ts`, `scenes/draft.ts`, `scenes/tube-rack.ts` |
| `game.tween`, `after`, `burst`, `shake`, `hitStop`, `flash` | motion and feedback | scenes |
| `game.sfx`, `game.music` | synthesized sounds with pitch and pan; generated scores and their intensity | `audio.ts` |
| `game.browser.loadTexture`, `game.image`, `game.scope.use` | pictures warmed and decoded, particle textures, cleanup | `scenes/prints.ts`, `scenes/still-prints.ts`, `scenes/fight-effects.ts` |
| `game.reducedMotion` | calm play | scenes |
| `game.sprite`, `text`, Graphics | drawing | scenes |

## How it was made

A Thousand Doors was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), with the model gpt-6.2-astra: reasoning effort xhigh for planning, high for building over 10 turns and medium for revising over 3 turns. It worked from a first-party brief, kept in `wing.project.json` as `brief`, on Egret Engine 7.0.6, and took 227 minutes. The agent wrote the design document in Chinese (`design.zh-CN.md`, with `design.md` its English edition) and a plan of eight milestones (`plan.json`, all marked done in `wing.project.json`). After the milestones Wing checked the code against the engine's declarations, ran the rule tests and played the game in a browser (pictures in `.wing/shots/`), and an independent review round by the same agent followed. The game was then polished in Wing's studio by the same agent in three passes whose requests were written by Claude Code (Anthropic): curation to the template standard (content driven by data, the store page, the analytics moments, the credits), interface hierarchy (the theme tokens, one primary action per screen, phone sizes), and a final consistency pass from an independent review of the code, data, tests and documents. The code, design, tests, store page and pictures were made by the agent, which drew the pictures and synthesized the music and sounds. Claude Code shrank the style frame to a JPEG (`assets/style.jpg`), later stored the five opaque scenes as JPEGs, and wrote this guide and the English edition of the design. Before release Claude Code made a correctness pass from a release review: the title no longer offers to continue a night already won or lost; the workshop counts the coins kept for the first watch in what a purchase is short of, and says so; English counts of one are singular; gate fire, the firecrackers and the slips each keep one name in each language; the rack fits English names; every game label uses one face; and 23 pictures stored far larger than they are drawn were scaled to about twice their largest drawn size. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
