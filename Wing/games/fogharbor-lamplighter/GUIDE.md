# Fogharbor Lamplighter · Egret Wing template

## Borrow a light

A white egret flies from Cen’s lamp to the brass mark on the pier. Drag from the lamp on a fresh voyage and keep the same finger down to steer. Collect a salt star, then pass close to an unlit beacon. That light buys 1.6 seconds of protection without costing any experience. You can carry one spark at a time. Light the third beacon to escort the ferry through the fog under 4.8 seconds of protection. The beacons stay lit when you resume the voyage.

## At the pier

Choose Set sail, or drag from the left on a fresh save. Steer with WASD, arrows or a drag and watch Cen raise the lamp near the first moth. Tap Cen in the camp roster for a 2.3-second preview. A standalone touch browser with fullscreen support offers landscape mode in the space reserved for New voyage.

The illustrated pier, tidal compass floor and portrait use `front-pier`, `bank-floor` and `hero-cen`. The built-in Cen uses a hierarchical 2D rig in battle. Knees, cape, reel and lantern follow each stride. A replacement portrait uses the creator’s picture with the original motion path. The other two keepers retain their own art and actions.

Combat advances 30 times per second. The rig interpolates the last completed stride at display cadence. Drifting fog, shafts, ripples and foreground rain occupy separate layers. Contact sparks follow hit events. Ordinary contact can freeze play for 18 ms, spaced over 420 ms apart. Reduced motion suppresses those stops, sparks and weather drift.

The six loops are new instrumental arrangements of the traditional shanty *Drunken Sailor*, rendered from the [public-domain score](https://www.gutenberg.org/files/20774/20774-h/20774-h.htm) in R. R. Terry’s *The Shanty Book*, part I (1921), no. 14, pp. 30–31. No modern recording was sampled.

Fogharbor Lamplighter (雾港借火人) is a landscape survivors-like. Fog has swallowed the harbor bells, and the last ferry can only count lights. The player carries the harbor's last living lamp onto the seabed left by the ebb and, for ten minutes, leads a growing horde of fog creatures away from it. The keeper only walks; the tools attack by themselves. Defeated foes drop salt stars, and every level offers three blueprints: a new weapon, a higher rank of one already carried, a passive item, or a supply. A weapon at its top rank that meets its paired passive evolves. An elite arrives every two minutes, the Silent Bellwhale surfaces at 09:00, and the ferry docks at 10:00 only if the lamp is still lit and the whale has fallen. Coins picked up on the voyage go back to the lamp shed for permanent upgrades, two more keepers and a second harbor. Counted from the files: 3 keepers, 2 harbors with 5 landmarks each, 5 rings of seabed, 10 one-minute waves, 6 ordinary enemies, 4 elites and a boss, 7 surges of 240 placed foes, 8 weapons with 5 ranks, 8 passives with 3 ranks, 8 evolutions, 3 supplies, 6 kinds of pickup, 8 camp stations with 5 ranks, 20 content tables and the 17 systems of `plan.json`. The stage is 960×540 landscape; a long phone or a tablet shows more of the sea instead of dark bars. It plays with keyboard, gamepad, touch and mouse.

## The wow moment

`wing.project.json` (`wow`) names two moments, and the demo shows both.

- **The evolution.** When a weapon at its top rank meets its paired passive, the battle slows, the camera leans in, the pictures of the two tools close together into a copper seal, and as the camera pulls back the evolved weapon's first strike sends a tide across the whole view.
- **The discharge and the river of stars.** With two hundred or more fog creatures on screen, a charged Harbor Grid (万灯通电) or Harbor Echo (满港回声) sweeps the whole formation, and every experience stone streams to the lamp along curving lines of light.

| Piece | Where and when |
| --- | --- |
| Recipe | `checkRecipes` in `src/evolutions.ts`, called by `chooseCard` when a weapon reaches its top rank or its paired passive its first rank, in either order. The weapon joins `evolutionQueue`; its outgoing projectiles are removed |
| Start | `beginPresentation` opens `evolutionScene` on the next tick. The `evolutionStart` event plays the `fuse` sound and the keeper's `-fuse` voice line, makes the keeper `cheer` and sends `weapon_evolved` |
| Slow time | `tick` in `src/rules.ts` multiplies combat time by `evolutionSlow` (0.18) while the scene lasts; the scene runs on display time until `evolutionEnd` (1.45 s) |
| Camera | `evolutionCamera`: the zoom eases to `evolutionZoom` (1.28) over `evolutionZoomAt` (0.32 s), holds, and eases back during the 0.24 s before `evolutionReleaseAt` (0.70 s). `scenes/evolutionView.ts` keeps the keeper under the seal |
| Seal | `makeEvolutionView`: the `evolve-print` sheet darkens the screen, the weapon's and the passive's pictures slide together and straighten (0.04–0.38 s), the `super-` seal fades in (0.29–0.43 s), and a banner gives the name and the pairing (for example 引雷梭 V × 铜辫) with the keeper's line as a caption. `src/music.ts` mutes a music file for the last 0.18 s before the strike |
| First strike | At 0.70 s `advanceEvolution` casts a pulse: every active foe in view (for the wave kinds, those within `pressureRadius`, 600, of the camera centre) takes `firstDamage` (220), elites and the whale `strongDamage` (90), spread over `chargeSweep` (0.35 s). Then `releaseEvolvedFirst` fires the evolved weapon's own first attack |
| Safety | `receiveHits` deals no damage during the scene; hazards and shots keep moving |
| Charge | Harbor Grid and Harbor Echo have `chargeSeconds` 18. The charge fills in combat seconds from the first strike and, once full, waits for at least `chargeThreshold` (200) active ordinary foes in view, or an elite or the whale within `chargeStrongRange` (100) |
| Windup | `chargeWindup` (0.30 s): a gold ring grows round the keeper and small marks sit on up to 32 real targets, leaving the formation's lanes visible |
| Sweep | `targets`: for a chain weapon, every active foe in view in nearest-next order from the keeper, ties broken by id; for the others, outward from the camera centre. 220 per foe, 90 per strong foe, over 0.35 s; the `discharge` sound, a small shake and a pale flash. `scenes/dischargeTrace.ts` draws the whole network as one mesh, dims older branches and fades it 0.20 s after the last hit |
| River of stars | `release` starts a `galaxy`. Experience dropped by the cast and every star already in view take a `flight` (`markStar`): each lands within the rest of `galaxySeconds` (1.4 s), staggered, along a smooth curve bowed up to 68 units to alternate sides (`flyStar`), and is credited on arrival. `scenes/starRiver.ts` draws a light for each star and up to 66 tails; `star-land` sounds as the last one lands |
| Cards wait | `blocksDraft`: a level-up card waits until the scene, the cast and the river are over, so the stars are counted before the next choice |
| Reported | `evolvedWeapons` and `bestDischargeKills` through `wing.state` |

In the balance test, seed 1 evolves at 122.66 s, the first surge shows 200 or more active foes at 199.13 s, and the first sweep of 200 or more ends at 199.80 s with 230 kills.

**Reduced motion.** With `game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference), the camera stays still, the seal and its name show at once without the darkened print, and the discharge lines, sweep rings, the glow and tails of flying stars and kill popups are left out. The windup ring and target marks remain, and combat is identical.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `voyagePlaybackSpeed` in `src/autoplay.ts` runs the first evolution, the first sweep of 200 or more and its river of stars at normal speed and the first surge's arrival at double speed, and `followDischarge` stops the catch-up on the frame where that sweep begins. The demo's first voyage uses seed 40 (`runRules.tourSeed`).

## Play and clone

On a wide screen, tap *Set sail* on the right. Once you reach the seabed, drag from the far left edge and lift your thumb to stop Cen. Steer again and try pausing with your other thumb.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Walk | put a finger down on the left half and drag (a floating stick, radius 48, dead zone 12%); a mouse drags the same way | WASD or arrows | left stick or d-pad |
| Attack | automatic | | |
| Choose a blueprint | tap a card, then *Take blueprint* | 1, 2 or 3 takes a card; Left/Right (A/D) move; Enter or Space takes | d-pad, A |
| Relight or settle | *Watch to relight* or *Settle voyage* | 1 watches, 2 settles; arrows switch; Enter | d-pad, A |
| Menus | tap | arrows, WASD or Tab move the focus; Enter or Space | d-pad, A; B goes back in the shed and offices |
| Pause | the button at the top right | Esc | Start |

The title stands the keeper on the pier. With no save, the first move of the keys or stick, or a drag that starts on the left above the buttons, sets sail at once, and the same finger keeps steering on the seabed. With a voyage or save waiting, *Continue* takes the place of *Set sail*. The bottom row includes *Lamp shed*, *Settings* and *Credits*. *New voyage* appears when there is a run to replace and no unpaid receipt.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. Because `wing.project.json` sets `"exampleOf": "survivors"`, Wing gives its agent this template's `src/`, `tests/`, `design.md`, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from the `survivors` skeleton.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 960×540, loading, the pause item *Save voyage*, saving when the page hides or the game pauses, the seven scenes, `wing.state` every frame |
| `src/stage.ts`, `src/random.ts` | `W`, `H`; `random`, the voyage's seeded number stream |
| `src/catalog.ts` | `projectCatalog`: the packaged tables and sliders, from the export or from Wing's `boot.json` |
| `src/data.ts` | Table types, `loadData` (tables through `wing.table`, sliders through `wing.tune`, indexes and reference checks), `bindVoyage`, `weaponLevel`, `maxWeaponLevel`, `pairedItem`, `evolutionFor`, `supplyDescription` |
| `src/state.ts` | `Run`, `Career`, `GameState`; `snapshot`, `restore` (fills fields that older saves lack), `migrateCareer`, `report` |
| `src/rules.ts` | `createVoyage`, `startRun`, `xpNeeded`, and `step`, the single entry that advances a voyage in 1/30 s ticks: walk, encounters, spawns, foes, evolutions, weapons, hits, pickups, levels, end |
| `src/combat.ts` | The eight attack behaviours, projectiles and their swept hits, orbit lamps, nets, `evolvedProfile`, `releaseEvolvedFirst`, `fire` |
| `src/enemies.ts` | `makeFoe` and `recycleFoe` (the foe pool), the six ordinary behaviours, `resolvePosts` (landmark collision), `receiveHits` |
| `src/tides.ts` | `cameraCenter`, rings (`updateTide`), waves and surges (`spawnTide`, `fillFormation`), `countVisible` |
| `src/spatial.ts` | The horde index: `buildIndex`, `reindexMove`, `nearby`, `queryFoes` |
| `src/encounters.ts` | Elites and the whale: arrival, the seven hazard shapes, `hazardContains`, `specialHit`, `defeatedStrong` |
| `src/evolutions.ts` | `checkRecipes`, the evolution scene, charges and pulses, the star river (`markStar`, `flyStar`, `finishGalaxy`), `evolutionCamera` |
| `src/drafting.ts` | `draft` (three seats), `chooseCard`, `draftBatchSize` (one supply choice for several levels) |
| `src/loot.ts` | `dropExperience` (30, 6, 1), `dropMoney`, `rollCoin`, the drop pool and merging under the cap |
| `src/stats.ts` | `campBonuses`, `runStats` (keeper talent, passives and camp ranks into the voyage's numbers) |
| `src/economy.ts`, `src/receipt.ts` | `closeVoyage`, `settleVoyage`, `receiptCareer` (banking once per voyage); `passageReceipt` (the three endings and the number of elites) |
| `src/workshop.ts`, `src/roster.ts` | `previewUpgrade`, `purchaseUpgrade`; `unlockContent`, `selectContent` |
| `src/rescue.ts`, `src/rescueSession.ts` | `grantRevive`, `declineRescue`; `rescueSession` (the relight video and its callbacks) |
| `src/session.ts` | Saving (`saveGame`, `launch`, `finishGame`, `buyAtCamp`, `outfit`, `takeDraftCard`), loading (`loadSession`), `goto`, analytics context |
| `src/autoplay.ts` | The demo and the balance players: `steer`, `chooseAutoplayCard`, `autoplayRescue`, `voyagePlaybackSpeed`, `followDischarge` |
| `src/input.ts` | Keys, pads and the floating stick (`bindStick`, `movement`) |
| `src/audio.ts`, `src/music.ts` | `prepareAudio`, `sfx`, `speakKeeper`; `playScore` plays a scene or global slot |
| `src/artSlot.ts`, `src/actorArt.ts` | Pictures by family (`wing.asset`) and actors (`wing.slot2d`) |
| `src/scenes/screens.ts` | Registers `title`, `replace`, `camp`, `roster`, `chart` and `end` |
| `src/scenes/field.ts` | Registers `field`: the fixed-step loop, events into sound and motion, painting, the demo's speed |
| `src/scenes/swarm.ts` | `makeSwarm` and `spriteSheetBatch`: the batched horde |
| `src/shaders/` | the four shaders: the sea, the hit, the mist and the rim |
| `src/scenes/lampShaders.ts` | gets the shaders ready while the title shows; the scenes take them from here |
| `src/scenes/fieldHud.ts`, `draft.ts`, `rescueView.ts` | The instrument panel, the blueprint bench, the relight panel |
| `src/scenes/evolutionView.ts`, `dischargeTrace.ts`, `starRiver.ts` | The seal, the discharge network, the flying stars |
| `src/scenes/encounterView.ts`, `tideSignals.ts`, `shore.ts`, `weaponEffects.ts` | Elites, hazards and the whale's bar; arrival cracks, warnings, the minimap and announcements; the seabed, edges and landmarks; projectiles, lamps, marks and nets |
| `src/scenes/workshop.ts`, `harborOffice.ts`, `receiptOutfit.ts` | The lamp shed, the keeper roster and harbor charts, the receipt's *Outfit next voyage* panel |
| `src/scenes/softLight.ts` | The lights, shadows and night of the fight: small pictures without an edge (`softSpot`, `nightfall`) |
| `src/scenes/view.ts`, `sight.ts` | Backgrounds out to the edges of the window (`backdrop`, `coverArt`), layers that keep to the safe area (`edgeLayer`), the shaded head and foot of a page; the part of the sea that the window shows (`sightOf`, `inSight`) |
| `src/scenes/harborUi.ts`, `damageFigures.ts`, `readings.ts` | A row of the list, its scroll bar, the slip of a purchase and lines with marked figures; the damage numbers on the field; the readings that change all the time |
| `src/scenes/paper.ts`, `shellViews.ts`, `gearArt.ts`, `effectTexture.ts` | Theme, text, buttons and keyboard navigation; Wing's dialogs in stage units; shared equipment pictures; baked effect textures |

`game.mjs` only imports `src/main.ts`. Beside the code, `checks/` holds a media check, two browser checks and a frame-rate profiler (see *Quality it meets*). Below, modules are named by path from `src/`.

**Screens.** `title` (with `front` and no pause) leads to `field` and to the `camp` shed, which opens the `roster` and the `chart`. A new voyage while one is underway goes through `replace`, which keeps *Continue* and offers *Retry save* if the new start cannot be saved. Inside `field`, the blueprint bench, the relight panel and the evolution are overlays; `main.ts` reports them to Wing as the scenes `draft`, `rescue` and `evolution`. Every ending opens `end`, the passage receipt.

**State.** One `GameState` holds the voyage (`Run`: position and speed, foes, stars and purses, projectiles, owned weapons and passives with their cooldowns, the offered cards, surges, elites, the evolution scene, charges, the pulse and the river, the random cursors, the wallet and its sources, the rescue) and the career (wallet, banked total, camp ranks, unlocked and selected keepers and harbors, records, the last settlement). `wing.progress` saves it to slot `auto` at version 8 (migrations from 0–7) before each voyage, at each wave and elite arrival, after each card, on pause, when the page hides, at the rescue and after every purchase. `finishGame` writes the receipt first to a separate key, `harborReceipt`, then to `auto`, and banks a voyage only once.

**Rules and view.** Every input, the demo and the tests go through `step(seconds, move)`, `chooseCard`, `grantRevive`, `declineRescue`, `purchaseUpgrade`, `unlockContent` and `selectContent`. `step` returns events that `field.ts` turns into sound, actions and effects. Apart from `main.ts`, the modules at the top of `src/` import only types from the engine, so the tests load them directly.

**Interface.** `harborTheme` in `scenes/paper.ts` holds the tokens of `design.md`'s 界面 section, passed to `wing.ui.theme`; `fitShellViews` lays Wing's settings, pause and credits dialogs out in stage units with the same tokens.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xffc25c` / `0x0b2331` |
| `secondary` / `onSecondary` | `0x113642` / `0xfff2ce` |
| `danger` / `onDanger` | `0x994b3b` / `0xfff3dd` |
| `surface` / `onSurface` / `muted` | `0x0b2331` / `0xfff2ce` / `0xa7d5cf` |
| `font` | display 50, title 32, body 22, caption 21 |
| `radius`, `height` | 6; primary 88, secondary 76, text 76 |

Each screen has one primary action: *Set sail* or *Continue* on the title, *Take blueprint* on the bench, *Watch to relight* on the relight panel, the station's *Upgrade · price* in the shed, *Hire*, *Buy chart* or *Select* in the offices, and *Lamp shed* on the receipt. A button that cannot act is disabled and says why when pressed: the coins still needed, a full station, an already selected keeper, or a video that is unavailable. On the field, experience runs along the whole top edge. The portrait and health are top left, the brass clock with the wave and the encounter ticks in the middle, lamp level and experience top right with the minimap below. At the foot are the harbor and kills on the left, one row of equipment in the middle (weapons, then fittings, each with its rank in the corner) and the coins on the right.

### Keeping hundreds of foes smooth

The rules allow 320 ordinary foes and 5 strong ones (`runRules.foeCap`, `strongCap`), and 320 drops on the ground (`gemCap`). A surge puts 240 bodies on screen at once. The code keeps this affordable on both sides.

| Technique | Where |
| --- | --- |
| Fixed steps | `step` runs 1/30 s ticks. `field.ts` paints only when combat time has moved (`paintedAt`), so a fast display does not redraw the crowd more often than it moves. At demo speed `advance` stops sub-stepping once a frame has spent 9 ms and caps the backlog |
| Spatial lookup | `spatial.ts` puts each living foe in a 64-unit cell. Cells live in a `Map`; foes in a cell are linked through one reused `Int32Array`, and a generation number marks old cells stale instead of clearing them. `buildIndex` runs each tick from 24 foes up (with fewer, lookups scan the list), `reindexMove` follows a foe knocked across a cell edge, and targeting, contact damage, projectile sweeps, orbit lamps, rings, nets and the plumb's densest cell ask `nearby` or `queryFoes` |
| Foe pool | `recycleFoe` keeps dead foes per species (up to 320 per voyage) and `makeFoe` reuses one, resetting every per-life field: target, dash, timers, rank, hazard, formation place |
| Drop pool and merging | `recycleDrop` keeps spent star and coin records. At the cap a new drop adds its value to the nearest drop of the same kind in its own 64-unit cell, and `makeRoom` folds a duplicate pile so each denomination and each flying cohort keeps a place; the balance test checks that every coin is conserved |
| In-place lists | Foes, stars, purses, shots and projectiles are compacted with a write index instead of new arrays |
| Surge placement | `fillFormation` indexes landed bodies in 32-unit cells, so each of the 240 places tests only its neighbours |
| One mesh per species | `makeSwarm` draws each ordinary species as one `Mesh2D` of up to 320 quads (`spriteSheetBatch`), plus a second mesh with a shared light material for foes flashing white; the vertex arrays are allocated once and reused |
| Only what is visible | Foes are submitted only inside the window plus 32 units; drops plus 34; projectiles plus their radius and 48; elites plus 100; floor tiles, landmarks and arrival cracks are hidden outside the window (`sight.ts` goes by the window's real shape, so a long phone sees farther), and the seabed's `clipRect` is set only near an edge |
| Few real actors | Three pooled `wing.slot2d` actors per species play `attack`, `hit` and `die` for the foes nearest the keeper; every other foe is a quad in its species' mesh, at its true position, facing and breathing pose |
| Shared effects | Arrival cracks, target marks, the discharge network and the star river are each one mesh on a texture baked once (`effectTexture`), and the cracks keep their mesh while they wait; weapon tokens, nets and equipment pictures are pooled or decoded once (`weaponEffects.ts`, `gearArt.ts`), and `warmHarbor` decodes the main screens' pictures at start |
| Crowded mode | When 160 foes or 100 flying stars meet a paint that took over 42 ms, `paint` uses one actor per species and 34 star tails for 1.15 s, and leaves out the beams of the beacons |
| Feedback limits | Damage numbers at most every 65 ms, bursts every 55 ms, each sound its own minimum interval, actor actions every 35 ms, at most 30 bolts and 18 rings |

`design.md`'s 验收 records the measurements: in its last round (Windows Chrome 158, WebGPU, 960×540, CPU throttled 4×), six 30-second windows that include the first strike, a 219-foe sweep and 269 returning stars kept every whole second at 33 frames or more. The test on a 2–3 GB Android phone is recorded there as still to be done; `checks/profile-android.mjs` is the script for it.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 巡灯走位, walking (`distanceWalked`) | `walk` in `rules.ts`, `input.ts`, `resolvePosts` | `runRules` (`accelSeconds`, `brakeSeconds`, `heroRadius`), `walkSpeed`, stick sliders, `landmarks.radius` | `movement.test.ts`, `draft-interaction.test.ts` |
| 自动迎敌, auto combat (`kills`) | `fire` and `release` in `combat.ts`, `strike`, `advanceFoes`, `receiveHits` | `weapons`, `weaponLevels`, `enemies` | `combat.test.ts`, `combat-ordnance.test.ts`, `enemies.test.ts` |
| 渡船结算, the verdict (`outcome`) | `finish`, `closeVoyage`, `passageReceipt`, `finishGame` | `runRules.duration`, `winBonus`, the boss encounter | `settlement.test.ts`, `receipt.test.ts`, `voyage.test.ts` |
| 续航存档, saved voyages (`savedRunSecond`) | `session.ts`, `restore` | | `persistence.test.ts`, `voyage-checkpoints.test.ts` |
| 拾星选牌, stars and cards (`level`) | `collect`, `xpNeeded`, `draft`, `chooseCard`, `dropExperience` | `runRules` (`levelBase`, `levelStep`, `lateLevelStart`, `lateLevelStep`), `pickups`, `upgrades` | `draft.test.ts`, `loot.test.ts` |
| 被动装配, passives (`passiveRanks`) | `runStats`, `canEquip` | `passives` | `passives.test.ts` |
| 潮线扩张, the ebbing tide (`walkableWidth`) | `updateTide`, `makeShore` | `maps` (`expandEvery`, `expandWidth`, `expandHeight`, `rings`), `landmarks.ring` | `tides.test.ts`, `maps.test.ts` |
| 环潮列阵, surges (`peakVisibleFoes`) | `spawnTide`, `fillFormation`, `countVisible` | `waves`, `formationSlots`, `runRules` formation fields | `tides.test.ts` |
| 潮钟精英, elites (`eliteKills`) | `scheduleEncounters`, `advanceStrong`, `hazardContains`, `defeatedStrong`; `makeEncounterView` | `encounters`, elite `enemies`, `purse-elite` | `elites.test.ts` |
| 钟鲸末航, the whale (`bossHp`) | the same, with the exposed belly | the boss encounter, `bossEnrageFraction` | `whale.test.ts` |
| 配对进化, evolution (`evolvedWeapons`) | `checkRecipes`, `advanceEvolution`, `releaseEvolvedFirst`; `makeEvolutionView` | `evolutions`, `runRules` evolution fields | `evolutions.test.ts`, `evolved-combat.test.ts` |
| 全港放电, the discharge (`bestDischargeKills`) | `advanceEvolution`, `markStar`, `flyStar`; `dischargeTrace`, `starRiver` | `evolutions.chargeSeconds`, `runRules` charge fields, `galaxySeconds` | `discharge.test.ts` |
| 拾金入库, coins banked (`careerGoldBanked`) | `rollCoin`, `dropMoney`, `collect`, `receiptCareer`, `finishGame` | `pickups`, `runRules.coinChance`, `winBonus` | `gold.test.ts`, `receipt.test.ts` |
| 营地工位, camp stations (`campRanks`) | `previewUpgrade`, `purchaseUpgrade`, `buyAtCamp`; `makeWorkshop` | `metaUpgrades` | `camp.test.ts` |
| 借火人名册, keepers (`unlockedCharacters`) | `unlockContent`, `selectContent`, `outfit`; `harborOffice` | `characters` | `roster.test.ts`, `harbor-voyages.test.ts` |
| 港图出航, harbors (`unlockedMaps`) | the same, `bindVoyage` | `maps`, `landmarks` | `maps.test.ts`, `harbor-voyages.test.ts` |
| 一次续灯, one relight (`reviveUsed`) | `grantRevive`, `declineRescue`, `rescueSession`; `openRescue` | `runRules` (`reviveHpFraction`, `reviveProtection`, `reviveRadius`) | `rescue.test.ts`, `rescue-session.test.ts` |

Each check key is sent every frame through `wing.state` (`report()`, plus `scene`); Wing's playtests check that it changes, increases or decreases as `plan.json` expects.

## Content as data

`tables.json` holds 20 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns |
| --- | ---: | --- | --- |
| `runRules` | 1 | the voyage rules | `id` and 58 columns, grouped below |
| `maps` | 2 | a harbor | `id`, `zh`, `en`, `width`, `height`, `sky`, `floor`, `expandEvery`, `expandWidth`, `expandHeight`, `rings`, `price`, `chart`, `music`, `spawnRotation`, `routeZh`, `routeEn`, `leadingSides`, `stepSound`, `washColor`, `washAlpha`; optional `atTicketDesk`, `tourReturn` |
| `landmarks` | 10 | a landmark | `id`, `zh`, `en`, `map`, `x`, `y`, `radius`, `slot`, `ring`, `chartPin`, `artWidth`, `artOffsetY` |
| `enemies` | 11 | a foe | `id`, `zh`, `en`, `hp`, `speed`, `damage`, `xp`, `radius`, `telegraph`, `slot`, `rank`, `artWidth`; ordinary foes add `behaviorId` and its own columns (`flankDegrees`, `closeRange`, `interval`, `windup`, `dashSpeed`, `dashDuration`, `shellSeconds`, `amplitude`, `period`, `shotSpeed`, `shotRange`, `shotRadius`) |
| `characters` | 3 | a keeper | `id`, `zh`, `en`, `starter`, `slot`, `price`, `bonusJump`, `bonusArea`, `movingBonus`, `movingDelay`, `roleZh`, `roleEn`, `talentZh`, `talentEn`; optional `atTicketDesk`, `tourReturn` |
| `weapons` | 8 | a weapon | `id`, `zh`, `en`, `kind`, `range`, `jumpRange`, `slot`, `behaviorZh`, `behaviorEn`, `countZh`, `countEn`, `draftPriority`, `sound`; by kind `speed`, `radius`, `turnsPerSecond`, `spreadDegrees`, `delay`, `cellSize`, `duration`, `interval` |
| `weaponLevels` | 40 | a weapon rank | `id`, `weapon`, `level`, `damage`, `cooldown`, `targets`, `extraRadius` |
| `upgrades` | 3 | a supply card | `id`, `zh`, `en`, `kind`, `amount`, `slot`, `effectZh`, `effectEn`; `seconds` for oil |
| `waves` | 10 | a wave | `id`, `zh`, `en`, `start`, `rate`, `cap`, `pattern`; `formationAt` for a surge |
| `pickups` | 6 | a star, coin or purse | `id`, `zh`, `en`, `value`, `slot`, `kind`, `size` |
| `strings` | 101 | an interface word or line | `id`, `zh`, `en` |
| `credits` | 4 | a credits line | `id`, `role`, `name` |
| `voiceLines` | 6 | a keeper's line | `id`, `zh`, `en`, `slot` |
| `passives` | 8 | a passive item | `id`, `zh`, `en`, `slot`, `stat`, `amount`, `maxRank`, `unit`, `attributeZh`, `attributeEn`, `draftPriority` |
| `formationSlots` | 240 | a surge place | `id`, `x`, `y`, `enemy`, `facing` |
| `encounters` | 5 | an elite or the whale | `id`, `enemy`, `rank`, `zh`, `en`, `at`, `warningAt`, `spawnAngle`, `spawnDistance`, `appearance`, `bagId`, `interval`, `enragedInterval`, `weakMultiplier`, `hintZh`, `hintEn`, `fallZh`, `fallEn`, `moves` (`id`, `kind`, `zh`, `en`, `hintZh`, `hintEn`, `windup`, `active`, `distance`, `width`, `gap`, `angle`, `radius`, `startRadius`, `recover`) |
| `evolutions` | 8 | an evolved weapon | `id`, `weapon`, `passive`, `zh`, `en`, `slot`, `damage`, `cooldown`, `range`, `targets`, `pierce`, `radius`, `secondRadius`, `interval`, `duration`, `lanes`, `laneSpacing`, `firstDamage`, `strongDamage`, `chargeSeconds` |
| `metaUpgrades` | 8 | a camp station | `id`, `zh`, `en`, `slot`, `stat`, `amount`, `basePrice`, `maxRank`, `unit`, `statZh`, `statEn`; optional `atTicketDesk` |
| `soundEffects` | 46 | a synthesized sound | `id`, `recipe` |
| `scores` | 9 | a scene cue | `id`, `mood`, `tempo`, `seed`, `intensity`; `slot` |

`runRules` groups its columns by purpose: the clock and body (`duration`, `hp`, `accelSeconds`, `brakeSeconds`, `heroRadius`, `contactGrace`, `hitFlash`, `knockback`, `eliteKnockback`, `bossKnockback`, `maxWalkSpeed`, `minCooldownFactor`), stars and levels (`absorbRadius`, `gemStartSpeed`, `gemTopSpeed`, `gemAcceleration`, `gemCap`, `levelBase`, `levelStep`, `lateLevelStart`, `lateLevelStep`, `slowSeconds`, `slowFactor`, `weaponSlots`, `passiveSlots`), the crowd (`foeCap`, `strongCap`, `spawnMargin`, `openingEnemy`, `openingX`, `openingY`, `formationReserveSeconds`, `formationTelegraph`, `formationSafeRadius`, `formationLaneHalfWidth`, `formationSpacing`, `netSpacing`, `bossEnrageFraction`), the evolution and discharge (`evolutionZoomAt`, `evolutionZoom`, `evolutionSlow`, `evolutionReleaseAt`, `evolutionEnd`, `chargeThreshold`, `chargeStrongRange`, `chargeWindup`, `chargeSweep`, `pressureRadius`, `galaxySeconds`), money and rescue (`winBonus`, `coinChance`, `dropCellSize`, `reviveHpFraction`, `reviveProtection`, `reviveRadius`) and the opening and demo (`tutorialDistance`, `tourSeed`, `returnSeed`). Experience to the next level is `levelBase + levelStep × (L − 1) + lateLevelStep × max(0, L − lateLevelStart)²`, that is 6, 10, 14… up to level 22, then growing faster.

How the rows connect: a keeper's `starter` names a weapon; a weapon's ranks are its `weaponLevels` rows; an evolution names one weapon and one passive; `waves.pattern`, `formationSlots.enemy`, `encounters.enemy` and `runRules.openingEnemy` name enemies; an encounter's `bagId` names a coin pickup; a landmark's `map` names a harbor; a harbor's `music` names a `scores` row and its `stepSound`, like a weapon's `sound`, a `soundEffects` row; every `slot`, `sky`, `floor` and `chart` names a picture slot, a score's `slot` a music slot and a voice line's `slot` a voice slot. Each weapon and each passive becomes a card of its own; `upgrades` holds only the three supplies. Wing reads `strings` and `credits` for `wing.text` and its credits panel. The credits name the AI and invite the creator to put their own name.

`loadData` refuses broken content with a message naming the row: an empty table, an unknown enemy in a wave or surge, a duplicate surge place, an evolution whose weapon or passive is missing or a second evolution for one weapon, experience values without a 1 or not whole, a coin chance outside 0–1, an encounter whose enemy rank differs or whose purse is not coins, duplicate card ids across weapons, passives and supplies, fewer than three supplies, weapon ranks with gaps, an unknown starter weapon, a landmark outside its harbor's rings, a spawn rotation other than a quarter turn, an unknown tide side, or duplicate ids or bad prices among keepers and harbors.

| `tuning.json` key | Label | Value | Range |
| --- | --- | ---: | --- |
| `walkSpeed` | 走位速度 (walking speed) | 175 | 100–240 |
| `pickRadius` | 盐星吸附距离 (star pickup distance) | 56 | 32–96 |
| `stickRadius` | 摇杆半径 (stick radius) | 48 | 32–72 |
| `stickDeadZone` | 摇杆死区 (stick dead zone) | 0.12 | 0.04–0.28 |

`loadData` reads the four sliders through `wing.tune`. The game listens for edits to the project’s sliders and tables, keeping the selected keeper and harbor. To check a change to `runRules.hp`, start a new voyage. Continuing a save uses the health recorded in that save.

**Recorded music.** `scores.slot` selects a scene track when there is no global override. The player uses `intensity` for the whale cue. The `mood`, `tempo` and `seed` fields describe the score. Editing them leaves the recorded loop unchanged.

**Where the data comes from.** `projectCatalog` takes the tables and sliders embedded in an export, or Wing's `boot.json` for the project in the studio. `loadData` then asks `wing.table` and `wing.tune` for each one, using that catalog when Wing has no edited value. The tests read `tables.json` and `tuning.json` directly through `tests/fixtures.ts`.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`; `tests/release.test.ts` checks that both columns carry the same placeholders. Names, descriptions, talents, routes, hints and fall lines live on their content rows, chosen by `wing.language`; `release.json` carries the store text in both languages.

## How to

**Use one tune for the whole voyage.** Put a loop in `theme-bgm` and keep `"playback": "game"` in `slots.json`. Sail from the pier to Survey Bank. Only the new tune should play. Clear the slot and listen for the change from `bgm-berth` to `bgm-bank`.

### Add a weapon and its five ranks

1. Add a `weapons` row. `kind` chooses one of the eight attack behaviours in `combat.ts`: `chain`, `ring`, `return`, `orbit`, `pierce`, `fan`, `mark` or `net`. Copy the row of a weapon with the behaviour you want, so its own columns come along (`jumpRange` for chains; `speed` and `radius` for thrown and fired kinds; `spreadDegrees` for fans; `turnsPerSecond` and `radius` for orbits; `delay` and `cellSize` for marks; `duration`, `interval` and `radius` for nets). Give it an `id` no passive or supply uses, names, `behaviorZh`/`behaviorEn` for the card, `countZh`/`countEn` for what its `targets` means, `draftPriority` for the demo's choices and `sound`, a `soundEffects` id.
2. Add five `weaponLevels` rows with `level` 1 to 5 and no gaps: `damage`, `cooldown`, `targets` (jumps, pierce, shards, lamps or nets, by kind) and `extraRadius` (added ring radius for `ring`, impact radius for `mark`). The number of rows is the weapon's top rank, and its evolution waits for that rank.
3. Declare a `sprite2d` slot `gear-<name>` with its file in `assets/`. The same picture serves the card, the belt and the tokens on the field.
4. The weapon joins the draft by itself. To give it to a keeper at the start, set `characters.starter`.
5. Raise `weapons` and `weaponLevels` in `plan.json`'s counts; `tests/release.test.ts` compares them with the tables. `tests/draft.test.ts` keeps today's roster: each weapon has five ranks whose cooldown falls 5% a rank and whose damage rises, and a paired passive with three ranks, among exactly eight distinct pairs; seat three shows fourteen other cards. A ninth weapon therefore needs its own evolution and passive, and those two numbers updated.

### Add an evolution pairing

1. Add an `evolutions` row naming `weapon` and `passive` (one recipe per weapon), names, a `slot` (`super-<name>`) and the evolved numbers. `evolvedProfile` builds a weapon of the same kind from `range`, `damage`, `cooldown` and `targets`; the other columns matter by kind: `pierce` for thrown and fired kinds, `lanes` (2 throws fore and aft, or fires two parallel bolts `laneSpacing` apart), `radius` for marks and nets, `interval` for the second ring and nets, `secondRadius` for the outer lamp track, `duration` for nets. Copy the row of a weapon of the same kind; `tests/evolved-combat.test.ts` states what each of the eight does.
2. `firstDamage` and `strongDamage` are the first strike against ordinary and strong foes (220 and 90 for all eight). `chargeSeconds` above 0 gives the evolved weapon the repeating discharge: a chain for a `chain` weapon, a wave for every other kind.
3. The `super-` picture is the seal in the evolution show, the belt icon and the evolved weapon's token on the field; the show places the weapon's and the passive's own pictures around it. The keeper's `-fuse` line plays for any evolution.
4. In the draft, seat two prefers a passive that pairs with a carried weapon, and a card that would complete a recipe shows the seal, with the evolved name at its foot.
5. Raise `evolutions` in `plan.json`. `tests/evolutions.test.ts` evolves every recipe in both orders.

### Add a passive item

1. Add a `passives` row: an `id` unused by weapons and supplies, names, `slot` (`part-<name>`), `stat` (one of `range`, `area`, `speed`, `regen`, `armor`, `damage`, `cooldown`, `pickup`, which `runStats` sums; another stat needs code there), `amount` per rank (a fraction for percent stats, negative to shorten cooldowns), `maxRank`, `unit` (`percent`, `flat` or `perSecond`, for the card), `attributeZh`/`attributeEn` and `draftPriority`.
2. It becomes a card at once (`tests/catalog.test.ts` adds one and checks); a voyage holds `runRules.passiveSlots` (4) passives.
3. Name it in an `evolutions` row to make it a recipe partner. `tests/draft.test.ts` counts fourteen seat-three cards today, so a new item raises that number.
4. Declare the `part-` picture and raise `passives` in `plan.json`.

### Add an enemy

1. Declare a `sprite2d` slot in the `foe-` family with its file in `assets/` (transparent PNG). `design.md` describes the same steps under 敌人.
2. Copy an ordinary `enemies` row and give it a new `id`, names, `hp`, `speed`, `damage`, `xp`, `radius`, `telegraph` (seconds of entrance warning), `artWidth` and the full `slot` name. `behaviorId` reuses a behaviour with its own columns: `moth` (straight chase), `crab` (`flankDegrees`, `closeRange`), `gull` (`interval`, `windup`, `dashSpeed`, `dashDuration`), `snail` (`shellSeconds`), `fish` (`amplitude`, `period`) or `jelly` (`closeRange`, `interval`, `windup`, `shotSpeed`, `shotRange`, `shotRadius`). `tests/catalog.test.ts` copies the crab and checks that the copy flanks.
3. Add its `id` to `waves.pattern`, and to `formationSlots.enemy` if it should stand in surges.
4. Its `xp` drops as stars of 30, 6 and 1, and ordinary foes roll the 10% coin. `makeSwarm` builds its batch from the slot when the field opens.
5. Raise `enemies` in `plan.json`, then run `tests/enemies.test.ts` and the balance test. `checks/enemy-extension.mjs` adds two test enemies the same way and checks in a real preview that they are drawn both near the keeper and far off.

### Add a wave, an elite or a boss moment

1. Wave: add a `waves` row with `start` (seconds), `rate` (spawns per second), `cap` (ordinary foes alive, never above 320), `pattern` (cycled) and, for a surge, `formationAt`: the 240 `formationSlots` are laid around the camera centre with a cross of open lanes, after ordinary spawning has paused for `formationReserveSeconds` (10 s). The first spawns of each wave come from `maps.leadingSides`, turned by `spawnRotation`. Waves after `runRules.duration` (600 s) never start.
2. Elite: add an `enemies` row with `rank` `elite` and an `elite-` picture, and an `encounters` row with `rank` `elite`: `at`, `warningAt` (equal to `at` for no warning), `spawnAngle` and `spawnDistance` from the keeper (reflected at the seabed's edge), `appearance` (seconds before it acts), `bagId` (`purse-elite`), `interval`, `enragedInterval`, `weakMultiplier`, hint and fall lines, and `moves`. Each move is one of seven shapes: `claw` (a sector of `angle` and `radius`), `ram` (a charge of `distance` and `width`, then `recover`), `hollow` (a ring of `radius` and band `width`), `lanes` (two lanes of `width` either side of a `gap`), `sweep` (a line of `distance` and `width`), `breath` (a ring growing from `startRadius` to `radius`) and `roll` (a charge whose `recover` exposes the body). `windup` is the warning and `active` the strike; moves take turns.
3. The receipt's elite line (`elite.kills`, "Elites repelled {n} / {total}") counts the elite rows of `encounters` (`eliteTotal` in `receipt.ts`), so a new elite joins it. Two things are still written for today's four: `emblem` in `scenes/encounterView.ts` draws a mark per encounter id (an unknown id gets the ray's), and `tests/elites.test.ts` expects four. At most `strongCap` (5) strong foes are alive at once.
4. Boss: the encounter with `rank` `boss` (the code uses the first). Its `warningAt` (537 s) brings the `whale` sound and music; it arrives at `at` with a health bar across the top; below `bossEnrageFraction` (0.5) of its health it attacks every `enragedInterval`; after a `roll` it shows the `boss-whale-belly` picture and takes `weakMultiplier` (×1.5). The ferry docks only if it has fallen; without a boss encounter every surviving voyage docks.
5. Raise the counts in `plan.json`; run `tests/tides.test.ts`, `tests/elites.test.ts`, `tests/whale.test.ts` and the balance test.

### Add a camp upgrade

1. Add a `metaUpgrades` row: `id`, names, `slot` (`bench-<name>`), `stat` (one of `hp`, `speed`, `damage`, `cooldown`, `armor`, `pickup`, `xp`, `regen`, summed by `campBonuses`), `amount` per rank, `basePrice` (the next rank costs `basePrice × (rank + 1)`), `maxRank`, `unit`, `statZh`/`statEn`, and `atTicketDesk` to offer it on the receipt's *Outfit next voyage* panel.
2. The stations of the shed are a list of two columns that a finger can drag. New rows follow the others, and the screen needs no change. A purchase saves the debit and the rank in one snapshot, and the new value applies from the next voyage.
3. Raise `metaUpgrades` in `plan.json`; `tests/camp.test.ts` buys the eight stations to rank five and checks forty ranks.

### Add a keeper

1. Add a `characters` row: `id`, names, `slot` (`hero-<name>`, which serves the field actor, the roster and the HUD portrait), `starter`, `price` (the first free keeper is the default), `roleZh`/`roleEn`, `talentZh`/`talentEn`, and the talent numbers `bonusJump` (chain jump distance), `bonusArea` (area radius), `movingBonus` with `movingDelay` (speed after moving that long). Another talent needs code in `runStats`. `atTicketDesk` offers the hire on the receipt.
2. Add two `voiceLines` rows, `<id>-out` and `<id>-fuse`, with `slot` `voice-<id>-out` and `voice-<id>-fuse`, and four `audio_voice` slots: those two and their `-en` versions, each with a WAV and a `line` equal to the row's text. `tests/release.test.ts` checks them.
3. The roster shows three keepers a page. Raise `characters` and `voiceLines` in `plan.json`.

### Add a harbor

1. Add a `maps` row: `id`, names, `width` and `height` of the inner ring, `expandEvery`, `expandWidth`, `expandHeight`, `rings`, `price`, the pictures `sky` (the far background), `floor` (tiled and mirrored) and `chart` (its page in the chart office), `music` (a `scores` id), `spawnRotation` (0, 90, 180 or 270), `leadingSides`, `stepSound`, `washColor`, `washAlpha`, `routeZh`/`routeEn`, and optionally `atTicketDesk`.
2. Add its `landmarks`: `map`, `x`, `y` from the centre, `radius` (0 to walk through, otherwise a solid circle for the keeper and every foe), `ring` (when the tide reveals it), `slot` (`mark-<name>`), `chartPin` (its place on the chart, in a 950×540 frame), `artWidth`, `artOffsetY`. Surge places avoid solid landmarks.
3. The pale starting plate that brightens as the keeper walks away is tied to the slots `mark-station` and `mark-track` in `scenes/shore.ts`. The chart office shows two harbors a page.
4. For each new cue in `scores`, set `slot` to an `audio_bgm` file slot named `bgm-<name>`.
5. Raise `maps` and `landmarks` in `plan.json`; `tests/maps.test.ts` shows the checks for the dock.

### Add or replace a picture or a sound

1. Pictures are `sprite2d` slots, declared alike in `wing.game.json` and `slots.json` (143 slots; `slots.json` adds the preview `url`), with their files in `assets/`. Replace a file under the same name or through Wing's asset panel. `assets/style.jpg` is the style frame and is not a slot.
2. Code reaches pictures through `wing.asset`, `wing.slot2d` and `game.image`. `artSlot.ts` and `actorArt.ts` spell each family's prefix as a literal, because Wing reads these families when it exports an editable template: `gear-`, `part-`, `super-`, `supply-`, `bench-`, `chart-`, `bank-`, `dock-`, `gem-`, `mark-`, and for actors `hero-`, `foe-`, `elite-`, `boss-`, `purse-`. Other names still load through the last branch; name a new picture in its family where one fits.
3. `tests/release.test.ts` checks that every table `slot` and each harbor's `sky`, `floor` and `chart` is a declared `sprite2d`, and that the icon is a PNG. `node checks/release-media.mjs` checks the shipped files themselves: a 512×512 icon, twelve WAV voices and six OGG loops.
4. Sounds are the 46 recipes in `soundEffects`, defined with `game.sfx.define`. Each has one `audio_sfx` slot whose `sounds` list names it (`sfx-wire` covers `chain`, `sfx-step` covers `bank`, `sfx-dock-step` covers `dock`); a file there replaces the synthesized sound. The test checks that every recipe is covered.
5. Music: each moment plays a `scores` row: `front` on the title, `camp` in the shed and offices, the harbor's own score on the seabed, `surge` while an elite is alive, `whale` from the whale's warning, `lost` on the relight panel, and `won`, `missing` or `lost` on the receipt. Nine states share six OGG loops. A global `theme-bgm` takes priority. Failed overrides fall back to the scene loop. If neither loads, effects remain available. All 46 sound recipes were retuned. The twelve bilingual voice clips are unchanged.
6. Voices: twelve `audio_voice` WAVs in Mandarin and English. `speakKeeper` plays `voice-<keeper>-out` at departure and `-fuse` at each evolution, with `-en` in English, unless the voice volume is zero.

### Change a number and check it

1. Rules numbers are in `tables.json`, the four sliders in `tuning.json`. Wing reads both; the tests read the same files.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, from the Wing folder, `node --test "games/fogharbor-lamplighter/tests/*.test.ts"` on a Node that runs TypeScript directly (Node 26 here).
3. Read the printed `balance`, `wharf`, `rescue` and `idle` lines. Several tests keep worked numbers, as `design.md`'s 验收 does: the experience needed at levels 1, 21, 22, 23, 27 and 32 (6, 86, 90, 100, 260, 730) in `tests/draft.test.ts`, 140 health and the other rank-five camp values in `tests/camp.test.ts`, and the balance windows below. A deliberate change updates the test and `design.md` together.

## Quality it meets

**Rule tests.** `tests/` holds 31 test files with 134 tests and the fixture `fixtures.ts`. At this revision all 134 pass under Node 26 in about 4 seconds.

| Area | Files |
| --- | --- |
| Walking and combat | `movement.test.ts`, `combat.test.ts`, `combat-ordnance.test.ts`, `enemies.test.ts`, `passives.test.ts` |
| Stars and cards | `draft.test.ts`, `draft-interaction.test.ts` (the stick finger during a choice, failed saves), `loot.test.ts` |
| Tides and surges | `tides.test.ts`, `maps.test.ts` |
| Elites, the whale and the verdict | `elites.test.ts`, `whale.test.ts`, `settlement.test.ts` |
| Evolution and discharge | `evolutions.test.ts`, `evolved-combat.test.ts`, `discharge.test.ts` |
| Money, camp and keepers | `gold.test.ts`, `receipt.test.ts`, `camp.test.ts`, `roster.test.ts`, `harbor-voyages.test.ts` |
| Relight | `rescue.test.ts`, `rescue-session.test.ts` |
| Saves | `persistence.test.ts`, `voyage-checkpoints.test.ts`, plus older-save cases in other files |
| Content and release | `catalog.test.ts` (edited rows win, new rows work), `release.test.ts` (counts match `plan.json`, store text, the whale's and the seventh wave's English names, the elite tally, slots, credits) |
| Whole voyages and the demo | `balance.test.ts`, `voyage.test.ts`, `autoplay-pacing.test.ts` |

**Balance test.** `tests/balance.test.ts` sails twelve fresh voyages (seeds 1–12, Cen Deng on Survey Bank, no camp ranks, no video) to their end, steering with the demo's own `steer` and `chooseAutoplayCard`.

| Target (`design.md`, 验收) | Asserted | Printed at this revision |
| --- | --- | --- |
| Wins | 5–9 of 12, each at exactly 600 s with the whale defeated | 9 (two lost courses, one lamp out) |
| Length | median 480–600 s, no loss before 120 s | median 600 s, earliest loss 146 s |
| First level | within 25 s in at least 9 | all 12, at 11–18 s |
| First evolution | within 300 s in at least 8 | all 12, at 57–155 s |
| Income | median 400–750 coins, at least 9 can buy the 24-coin first station; every coin conserved from drop to bank | median 539 |
| Surge | at least 200 active foes in view at 199–201 s in at least 9 | 11 |
| Seed 1 | a sweep of 200 or more ending at 199–201 s; first all-supply hand at 405–480 s; at most 40 blueprint benches, no run longer than 5, and single benches after 6:00 | 230 kills at 199.80 s; 407.64 s; 35 benches, longest run 5 |
| Late game | median at most 6 all-supply hands after 6:00, at least 30 s apart | 4, 44.5 s apart |
| Crowd | at most 320 ordinary and 5 strong foes alive | at most 272 and 1 |

Other prints: `wharf` (seed 1 banks 538 coins, buys both keepers and the dock for 370; on Inverted Bell Dock Qi Chui docks on seed 2 and loses course on seed 6, Xiao Lu docks on seed 89 and goes out at 204 s on seed 15), `rescue` (seed 5 falls at 146.2 s with 42 coins; settling banks 42, relighting at 50 health sails on to 600 s and banks 455) and `idle` (a keeper who never moves falls at 43.1 s on seed 1 and 160.8 s on seed 6).

**Checks outside the test runner.** `checks/` holds scripts for what the rule tests cannot see; run them from the template folder.

| Script | What it checks | Needs |
| --- | --- | --- |
| `release-media.mjs` | the icon is a 512×512 PNG, each keeper's two lines are complete WAV files in both languages, and the six music loops are OGG | the template's `assets/` |
| `enemy-extension.mjs` | copies the template to a temporary folder, adds two test enemies to the first wave (one in the `foe-` family, one named outside it), serves the copy through Wing's preview, and checks the pixels of each new enemy near the keeper, as a real actor, and far off, in the batch, with no page errors | a Wing source folder as its argument, with `playwright-core`; `WING_BROWSER_EXE` can name a local Chromium-family browser |
| `two-thumb-draft.mjs` | in a touch browser it finds each button by its caption in the current language and taps *Set sail*; one thumb holds the stick while the check deals a blueprint offer, puts a crab in contact and refuses the first save. A second finger taps the Storm Shuttle card (still rank one), *Take blueprint* (rank two, the clock frozen) and *Retry save*; the saved rank must be two, the held thumb must walk on and take contact damage, and the stick must reset when the thumb lifts | a running Wing preview URL and the Wing source folder; Chrome, or `WING_BROWSER_EXE` |
| `profile-android.mjs` | the frame-rate target of `design.md`'s 验收, below | Node 22.18 or newer, `adb`, a USB-authorized 2 or 3 GB Android phone in landscape with Chrome open, a local Wing preview |
| `frame-window.mjs` | the frame statistics the profiler uses: frames in each whole second, the slowest sliding second, the 95th-percentile frame interval, and frame rates for the evolution, first strike, crowd, sweep and river | |

At this revision all three pass: `node checks/release-media.mjs`, and, with `WING_BROWSER_EXE` set to an installed Chromium, `node checks/enemy-extension.mjs <Wing folder>` and `two-thumb-draft.mjs` against a Wing preview of the template.

**Frame rate.** `node checks/profile-android.mjs --stage=<local Wing preview URL> --ram-gb=2` (3 for a 3 GB phone) measures the low-end target. It confirms that the phone is a physical USB device whose usable memory matches the stated size, plays seed 83 with the rules to its first evolution after 174 s, loads that save into the preview on the phone, and records a warm-up and three 30-second windows from the start of the evolution, answering cards with the demo's choice. Each frame records the combat phase, whether a WebGPU or WebGL draw was submitted, and the swarm's counts from `profileSwarm` (foes drawn, real actors, batched quads, actor reassignments). Pass `--surface` with Chrome's exact SurfaceFlinger layer name (`adb shell dumpsys SurfaceFlinger --list`) to record when frames reached the screen; without it the physical frame rate stays unverified. The results go to `--out` (by default `fogharbor-frames-<time>` in the system's temporary folder) as JSON for each run and a summary, which reports the target reached only when every run draws at least 200 foes, sweeps 200 or more, credits every returning star, and keeps both submitted and presented frames at 30 or more in every sliding second with a 95th-percentile interval of at most 33.3 ms. `--serial` and `--adb` choose the phone and the tool; `--desktop-port=<port>` runs the same warm-up and three 30-second rounds at 4× CPU throttling against a landscape Chromium started with its own user folder and remote debugging on that port, for regression; `--help` prints both forms. `design.md` records the desktop runs summarized under *Keeping hundreds of foes smooth*; the phone measurement is still to be done.

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (101 rows), `zh`/`en` on content rows, `release.json`; the language in Wing's settings |
| Title | the keeper on the pier, set sail by moving, *Set sail* / *Continue*, *Lamp shed*, *New voyage*, *Settings* and *Credits* |
| Pause | `pauseButton` in `wingPlay`, enlarged to 76 units, Esc and Start, *Save voyage* through `wing.pause.items`; the field saves when paused |
| Saves | `wing.progress.configure` at version 8 with migrations from 0–7, a receipt archive under `harborReceipt`, saves at every wave, card and purchase |
| Interface | `harborTheme` through `wing.ui.theme`, Wing's dialogs re-laid by `fitShellViews`, one primary per screen, disabled buttons that say why |
| Phone | floating stick on the left half, a second finger free to pause, 76-unit secondary buttons; landscape, out to the edges of a long phone, with readings and buttons clear of a notch |
| New player | movement key hints until the keeper walks 12 units or 9 s pass; along the bottom, the keeper's departure line, then short lines on automatic attacks and on picking up stars |
| Music and sounds | 9 cues, 6 shanty arrangements, 46 replaceable effects and 12 voice lines |
| Calm | `game.reducedMotion`, from Wing's setting or the system preference: a still camera, a static seal, no discharge lines, rings, tails or kill counts, no beams from the beacons, damage numbers that do not bounce, no shakes or hit-stops |
| Credits | the `credits` table names the AI and leaves room for the creator |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start` | a voyage sets sail, with its seed | `launch` in `session.ts` |
| `tutorial_step`, `tutorial_complete` | the keeper first walks 12 units | `completeMovementTutorial` |
| `upgrade` | a blueprint is saved | `retryDraftSave` |
| `weapon_evolved` | an evolution starts | `scenes/field.ts` |
| `encounter_defeated` | an elite or the whale falls | `scenes/field.ts` |
| `level_win`, `level_lose` | the receipt is issued: docked, or lost course or lamp out | `finishGame` |
| `purchase`, `loadout_selected` | a station, keeper or chart is bought; a keeper or chart is chosen | `buyAtCamp`, `outfit` |

All but `weapon_evolved` and `encounter_defeated`, which carry their id and the voyage seconds, report the wave, the voyage seconds, the kills, the harbor and the keeper. The relight video uses `wing.commercial.rewardedAd` with the placement `voyage_relight`, and milestones such as a 200-foe sweep reach Wing through `wing.emitEvent`.

## New engine features it uses

These are the newer engine features the game relies on. Each entry names the file, the reason for using it and the numbers to change.

- **The lamp really lights the seabed.** `src/scenes/softLight.ts` makes two small pictures without an edge through `game.browser.textureFromPixels`. `softSpot` is a soft light, added to the stones with `blendMode = 'add'`; in a dark colour and without `light` it is a shadow. `nightfall` is the night, clear in the middle and darker the farther out. `src/scenes/field.ts` lays them on the ground, where they follow the keeper below the foes and the salt stars and hide nothing the player has to see. The two numbers of `softSpot` are how wide and how high the light reaches, and `strength` is how bright its middle is; the 130 and 700 of `nightfall` are where it begins to darken and where it is darkest. A picture has four corners however large it is shown, and an installed app draws only so many corners in a frame. So the lights that a fight shows many times are pictures, and a light that stands alone (the title, a card, the seal) is a gradient shape.
- **A lit beacon casts beams.** In `src/scenes/beaconView.ts`, `pool` is the warm ring at its foot and `beams` are two shafts that sweep slowly over the water: each is one gradient shape from bright to nothing, and `smoothing = 8` softens its edges. The 21 in `r.time*21` is the turn in degrees a second. With *Reduce shaking and flashes*, or when a crowd is hard work for a phone, only the ring stays. The arcs of the lightning are no longer lines one by one either: `field.ts` draws all of them as one mesh through `dischargeTrace`, a white core in a soft teal glow, and 17 is its width with the glow.
- **Words with their own outline.** The last argument of `type` in `src/scenes/paper.ts` is the width of the outline; the readings on the field (`label` in `fieldHud.ts`) and the title (`face` in `screens.ts`) set `stroke` as well. An outline is drawn into the same picture as the letters and takes none of the few filters a frame may have. With words that read by themselves, the plates behind them can fade out towards the sea instead of being solid boxes.
- **Damage numbers are drawn once and used again.** `src/scenes/damageFigures.ts` makes one picture of 0 to 9, `×` and `+` with a dark outline through `createGlyphFont`, so dozens of numbers can jump at once without setting any type. The two calls of `numbers.show` in `field.ts` choose size and colour: the harder the hit, the larger and the more yellow, and a sweep such as "×230" is the largest. Health, salt stars, kills, coins and the health of the whale change with almost every blow, so `src/scenes/readings.ts` does the same for them: `readings.add` places a reading, and from then on only its `text` is set. The word is one picture, the number beside it a few corners, and jumping numbers do not slow a modest phone.
- **The new value stands out in a sentence.** `figures` in `src/scenes/harborUi.ts` uses `textRuns` to set numbers larger, bold and in amber; in an upgrade such as "Damage 18 → 26" only the value after the arrow. The cards, the roster, the charts and the relight panel write such lines with `marked`. Words in the tables can carry marks of their own: write `<b>` or `<font color="#a7d5cf">`.
- **The lamp shed is a real list.** `src/scenes/workshop.ts` uses `ui.list` of `createSkinUi`: a finger can drag it, only the rows in sight are made, a pressed row gives way and the chosen one has a golden rim. `benchRow` in `harborUi.ts` is the look of a row, `cord` the scroll bar and `slip` the note after a purchase. The skin interface does not handle keys, so arrows, Tab and the pad stay in `update`, which brings the chosen row to the middle with `scrollToItem`.
- **The field stands behind frosted glass during a choice.** `frostOver` in `field.ts` gives the whole sea `renderEffect = { blurRadius }`, which rises to `frostRadius` (now 6, at most 8) in 0.16 s and ends with the choice, so ordinary play uses no filter. A dark sheet lies over it, and the words stay clear when an installed app has too many filters in a frame and leaves the blur out.
- **The seal of an evolution glows by itself.** `seal` in `src/scenes/evolutionView.ts` uses `renderEffect.glow`, which follows the real outline of the picture, and `dawn` behind it is a warm gradient. `blur` is the width of the glow (at most 16) and `strength` its brightness.
- **Any shape of screen is filled.** `src/main.ts` sets `fit: 'expand'`: the 960×540 picture is shown whole, a long phone shows more sea at both sides and a tablet more above and below. Where foes appear and how far the keeper can walk do not change, and graded fog covers the extra strips. On a new screen, draw the background to the edges of the window with `backdrop` or `coverArt` of `src/scenes/view.ts`, and put readings and buttons that belong to an edge into an `edgeLayer`, which follows `game.safe` and stays clear of a notch. To tell whether something on the field can be seen, use `inSight` of `sight.ts` rather than 960 and 540.

### Shaders of its own

The four shaders are in `src/shaders/`, one to a file, and the shader window of Wing has a slider for each number. `src/scenes/lampShaders.ts` gets them ready while the title shows. On a device that does not support them, the game is drawn as before and plays the same.

- **The sea moves** (`seaRipple.ts`, a material on the seabed picture of `shore.ts`): the stones sway a little and light breaks on the water in patches. `sway` is how far, `shimmer` how bright, `pace` how fast.
- **A hit flashes and you still see who was hit** (`hitFlash.ts`, a material, `swarm.ts`): every enemy nearby shares this one shader, and each has its own `amount` for how bright it flashes. More `lines` keeps the dark lines of the drawing clearer.
- **Beaten enemies dissolve into the mist** (`mistFade.ts`, a material, `fall` in `swarm.ts` and `encounterView.ts`): each fallen figure has its own `progress` and `seed`, so those that fall together do not look the same. `grain` is the size of the puffs. At most 26 show at a time, 14 in a crowd.
- **Lamplight draws a rim** (`lampRim.ts`, a filter, `field.ts` and `encounterView.ts`): gold around the keeper for a moment when a beacon takes it in (`rimSeconds` in `field.ts`, now 1.1 seconds), red around a strong enemy that winds up, brighter as the blow comes nearer. It sees the finished group, so the figure and its lamp have one outline. `width` is the solid line, `glow` the soft light outside it. A filter is drawn in a pass of its own, so it is used for the moments that matter.

With reduced motion on, the sea stands still, beaten enemies simply vanish and the rims do not pulse.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay` (`@egret/wing/runtime`) | stage, background, UI scale, pause button, `setup`, `update` | `main.ts` |
| `wing.scenes` | seven screens, `front` on the title | `main.ts`, `scenes/screens.ts`, `scenes/field.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `data.ts` |
| `wing.text`, `wing.language` | two languages | scenes |
| `wing.progress`, `wing.save` | versioned checkpoints, the receipt archive | `session.ts`, `rescueSession.ts`, `scenes/screens.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast` | tokens, buttons by role, reasons | `main.ts`, `scenes/paper.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | pause menu, volumes, settings and credits from the title | `main.ts`, `audio.ts`, `music.ts`, `scenes/screens.ts` |
| `wing.slot2d`, `wing.asset`, `wing.act`, `wing.tag` | replaceable actors and pictures, their actions, named landmarks | `actorArt.ts`, `artSlot.ts`, scenes |
| `wing.say` | voice lines | `audio.ts` |
| `wing.commercial.track`, `wing.commercial.rewardedAd` | analytics, the relight video | `session.ts`, `rescueSession.ts`, `scenes/field.ts` |
| `wing.emitEvent`, `wing.state`, `wing.autoplay` | events, per-frame values, the demo | `scenes/field.ts`, `main.ts`, `session.ts` |
| `Mesh2D`, `createTexturedGeometry2D`, `createSharedMaterial2D` | batched crowds, drops, cracks, lines and stars; the white-flash material | `scenes/swarm.ts`, `scenes/dischargeTrace.ts`, `scenes/starRiver.ts`, `scenes/encounterView.ts` |
| `createShader2D`, `createShaderMaterial2D`, `createShaderFilter2D`, `prepareShaders2D` | the sea, the hit, the mist and the rim | `src/shaders/`, `scenes/lampShaders.ts`, `scenes/swarm.ts`, `scenes/shore.ts`, `scenes/encounterView.ts`, `scenes/field.ts` |
| `game.browser.loadTexture`, `game.browser.textureFromCanvas`, `Bitmap`, `game.image` | decoded pictures, baked effect textures | scenes |
| `game.browser.pointer`, `game.keys`, `game.pointer`, `game.onTap`, `game.hints` | a stick that never claims taps, keys and pads, taps, key hints | `input.ts`, scenes, `scenes/fieldHud.ts` |
| `game.view`, `game.world`, `game.ui`, `clipRect` | the camera, world and interface layers, the seabed's edge | `scenes/field.ts`, `scenes/shore.ts` |
| `game.tween`, `burst`, `shake`, `hitStop`, `flash`, `toast` | motion and feedback | scenes |
| `game.sfx`, `game.music` | effects and music volume | `audio.ts`, `music.ts` |
| `game.timeScale`, `game.random`, `game.reducedMotion` | demo speed, a new voyage's seed, calm play | `scenes/field.ts`, `session.ts` |
| `game.show` | Wing's dialogs in stage units | `scenes/shellViews.ts` |
| `createSkinUi`, `textRuns` | the list and slips of the lamp shed, lines with marked figures | `scenes/harborUi.ts`, `scenes/workshop.ts`, `scenes/draft.ts`, `scenes/harborOffice.ts`, `scenes/rescueView.ts` |
| `createGlyphFont` | the damage numbers on the field and the readings that change all the time | `scenes/damageFigures.ts`, `scenes/readings.ts` |
| `textureFromPixels`, `blendMode` | the soft pictures of the lamp, the beacons and the shadows | `scenes/softLight.ts` |
| `beginRadialGradientFill`, `beginLinearGradientFill`, `smoothing` | the light of the title and the seal, the beams, moonlight, the fog at the edges, plates that fade out | `scenes/screens.ts`, `scenes/field.ts`, `scenes/beaconView.ts`, `scenes/harborAir.ts`, `scenes/view.ts`, `scenes/fieldHud.ts` |
| `renderEffect` (`blurRadius`, `glow`) | the frosted field behind a choice, the glow of the chosen card and of the seal | `scenes/field.ts`, `scenes/draft.ts`, `scenes/evolutionView.ts` |
| `fit: 'expand'`, `game.screen`, `game.safe`, `onScreenChange` | a picture that fills the window and stays clear of a notch | `main.ts`, `scenes/view.ts`, `scenes/sight.ts` |
| `game.sprite`, `text`, `rect`, Graphics | drawing | scenes |

## How it was made

Original edition. Fogharbor Lamplighter was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), from the written brief kept there as `brief`, on Egret Engine 7.0.6. The agent wrote the design document (`design.md`) and a plan of nine milestones (`plan.json`, all marked done in `wing.project.json`), built each against the rule and balance tests, and checked the game in browser playtests (pictures in `.wing/shots/`). `design.md`'s 验收 keeps a dated record of each milestone's measurements, including those still open, and `checks/` keeps the media, browser and device checks it describes. The same agent drew the pictures from the style frame `assets/style.jpg`, wrote the original release’s sound and music recipes, and synthesized the twelve voice lines in Mandarin and English. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
