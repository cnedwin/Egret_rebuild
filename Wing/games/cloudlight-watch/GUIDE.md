# Cloudlight Watch · Egret Wing template

Tap the glowing ring or its pennant on the title island. Confirm an arrow tower to start the first wave. The whale above the harbour is decorative. Drag to orbit the island.

Cloudlight Watch (云灯守望) is a landscape 3D tower defence on floating islands above a sea of clouds. The player turns the island freely, builds towers on brass sites beside its stone roads, and holds the crystal at the island's heart against enemies that march in from several entrances. Every island ends with the mountainback whale: the camera sweeps round the island as it lands, and when it falls the battle slows and every lamp on the shore lights at once. Counted from the files: 3 islands (Cape of Sails, Broken Tide, Night Crown), 9 entrances, 27 tower sites, 53 waves (15, 18 and 20), 5 towers of 3 ranks each with a choice of 2 crowns at rank III (15 rank rows, 10 crowns), 8 kinds of enemy including the whale, 12 research nodes in three lines of four, one to three stars per island by the crystal's remaining health, 12 content tables, 5 sliders and the 15 systems of `plan.json`. All 37 model slots use built-in models by default. The stage is 960×540 landscape and plays with touch, mouse, keyboard and gamepad.

## Read the air routes

Turn the island. The compass on the Egret Engine 7 pennant follows the heading. Tap a site and try two different towers before paying. Lit stretches trace the part of the road a tower can reach for this wave. A mortar skips flying targets. A support tower shows allies it can strengthen and routes where it can reveal a cloaked enemy.

A lit road promises a chance to target a foe. It cannot predict splash damage, a chain jumping to a second lane or a kill. Compare the mortar with the arrow tower on wave five of Cape of Sails. No crystal sand is spent until you confirm.

## The wow moment

The brief in `wing.project.json` asks for five things, and the demo must show them too: a 3D floating-island battlefield the player can turn freely; the arc coil's chain lightning jumping through the enemy group; shells drawing arcs with trails; on the last wave, the camera sweeping over the whole island as the boss arrives; and slow motion as the boss falls, with the island's lamps lighting together.

- **The battlefield.** The island, the crystal, the sites, the gates and the shore lamps are kit models over a cloud sea. The camera orbits a point of the island at any heading, between 30° and 65° of pitch and 22 to 42 units away.
- **The lightning.** An arc coil locks a chain from its first target to the nearest visible enemy within its jump range, hop by hop, then discharges along it 0.07 s apart. Each hop is a jagged violet bolt and keeps three quarters of the damage of the hop before.
- **The shells.** A mortar lobs its shell at the point where its target will be, and the shell climbs and falls along a parabola with a short tail, over a ring of marks that shows where it will burst.
- **The whale.** When the last wave's escorts are gone, the mountainback whale lands. The battle stops while the camera flies round the island to its entrance and back. When it dies the game slows to about a fifth of its speed, the camera holds the whale side-on as it rolls back down its road, then pulls back to the whole island, and the shore lamps light together.

| Piece | Where and when |
| --- | --- |
| The battlefield | `makeWorld` in `src/world.ts` builds the island (slot `island-` + the level's `landscape`, model `island` in `src/models.ts`), the crystal, the sites, the gates, the shore lamps (slot `beacon`) and the roads; `src/sky.ts` lays the `cloud-sea` picture under it. `cameraFrame` in `src/camera.ts` orbits the level's `lens` centre; drags, pinches, the wheel and keys reach it through `controls` in `src/interface.ts` |
| Lightning, rules | `lockChain` in `src/weapons.ts` adds, from the first target, the nearest visible enemy within `jumpRange` not yet in the chain, until `links` targets. `discharge` hits them in order, `hopDelay` apart, for `damage` × `retention` to the power of the hop, ignoring armour. Damage after the first hop is counted in `secondaryShockDamage` |
| Lightning, drawing | `src/weaponView.ts` draws each hop as five bends (each offset up to the smaller of 0.30 and 0.13 × the hop's length) in a white core and a violet light round it that fades to both sides (`ribbon` in `src/softLight.ts`), with a flash at each end and a burst where it lands. `combatFrames` in `src/combatFrames.ts` shows hops at least 0.085 s apart, so that a fast-forwarded frame still shows every contact in order. The `link` sound rises by 0.18 in pitch at each hop, and a chain that jumps from one road to another sends a `milestone` |
| Shells, rules | `fireTowers` aims a mortar at where its target will be after `flight` (0.72 s), slows included, and never at an airborne enemy. On landing (`impact`), every visible ground enemy within `splash` takes the damage |
| Shells, drawing | `shellPosition(shell, age, height)`: 2.12 high at the muzzle and 0.18 at the end, plus 4 × height × u × (1 − u) on the way. The slider `shellArc` (2.8) sets that height for the picture only. A ball with a seven-piece tail over the last `shellTrail` (0.22 s), and twelve marks round the landing circle that brighten as the shell comes down |
| The whale arrives | Each island's last wave ends with a `boss` group marked `afterEscorts`, which spawns once the other groups have all spawned and none of their enemies remain. `bossArrival`, `bossPhase` 1: the battle stops, the music turns `tense`, the `boss` sound plays, and `arrivalCamera` carries the eye on a ring round the island, from the player's view to the whale's entrance and back, over `bossSweep` (2.4 s of display time). *Return to battle*, Enter, Space, A, B or a drag skips it |
| The armour opens | At or below `openFraction` (half) of its health: `bossPhase` 3, `bossRupture`; its armour drops from 0.25 to `openedArmor` (0.05) and its speed rises from 0.68 to `openedSpeed` (0.95). The `rupture` sound takes the foreground |
| The fall | At zero health: `bossPhase` 4, `bossDown`, and `litLamps` becomes the island's lamp count. For `fallSeconds` (1.1 s of display time) the game runs at `bossSlow` (0.22) and the music stops. `whaleBearing` picks a side view with no tower in the way, `whaleCamera` follows the whale as `whaleFallPosition` rolls it 4.8 units back along its road, and `finaleCamera` then blends to a wide shot over 0.40 s |
| The lamps | `lightDelay` (1.46 s) into the fall, every shore lamp lights at once with the `lights` chord. After a further `coastHold` the wave settles (`settleWave`, at 1.9 s); after the last island the `finale` scene follows |
| If the whale gets through | It reaches the crystal: `bossPhase` 5, `bossBreach`, and the crystal loses all its health |
| Reported | `shellsInFlight`, `secondaryShockDamage`, `bossPhase`, `litLamps` and `orbitYaw` through `wing.state` every frame |

**Reduced motion.** With Wing's *Reduce shaking and flashes* setting (`wing.settings.values.calm`) or the system preference (`game.reducedMotion`), `battleMotion` in `src/motion.ts` draws each hop as one straight segment, drops the shell tail, plays the fall at normal speed, and lights the lamps at once; the arrival and the fall use one fixed wide shot (yaw 24, pitch 46, distance 34) and the demo's side-on volley shots are off. Rewards and timings of the rules are the same (`tests/reduced-motion.test.ts`).

**In the demo.** When Wing plays by itself (`wing.autoplay`), `src/autoplay.ts` sails from the title and plays the first island through the player's own commands. `chooseOrder` reads the level's `battery` (a mortar on site 3 at 0.2 s and an arc coil on site 7 at 0.65 s), then its `mixedDefence`, adding `finalDefence` for the whale's wave, with sites swapped by seed through `formations`. `demoCamera` circles the island for the first 9 s. The first mortar shell and the first chain of two or more targets run slowed (×0.43 and ×0.19) and are framed side-on by `volleyCamera`; the first frost, split, heal, broken shield, reveal, crown and road-to-road chain each slow the game briefly; ordinary marching is fast-forwarded (`voyageRate`). Islands 2 and 3 are played by `advanceFleet` at high speed, with their arrival and fall at 12× (`tourCutRate`), and the demo ends with the finale and the battle report. After the first island, `workshopTour` opens the workshop and buys every node it can afford with the ordinary *Learn* key.

## Play and clone

On your first visit, tap either compass on *Defend Cape of Sails*. The crystal starts with 20 health and the tower sites are empty. Drag over the island to line up two roads before you place your first tower.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Orbit the island | drag | Q, E | |
| Zoom | pinch, or the mouse wheel | + and − | |
| Reset the view | *Reset view* | | |
| Choose a site | tap a brass site beside a road, or *Cycle site* | ← → | LB, RB, d-pad ← → |
| Choose a card | tap a tower card (it shows its range) | ↑ ↓ | d-pad ↑ ↓ |
| Build, upgrade, crown | the card's key: *Build …*, *Upgrade to …*, a crown card | Enter | A |
| Deselect | tap open ground | | B |
| Call the next wave | *Call wave* | Space | |
| Game speed | *Speed ×1/×2/×3* | | |
| Skip the whale's arrival | *Return to battle*, or drag | Enter, Space | A, B |
| Pause | the button at the top right | Esc | Start |

The title screen is the selected island itself, live and turnable, with a panel of its name and wave count. Its primary key is *Defend …* (or *Continue* with a battle in progress), beside *Island chart*, *Wick workshop* and, with a battle in progress, *Restart* behind a confirmation. Tapping a site on the title's island sails there with that site selected; Enter, Space or A sails. Wing's own *Settings* and *Credits* sit on the title's front row (`front` in `src/scenes/screens.ts`).

The first battle of the first island holds its first wave until the player builds a tower or presses *Call wave*, so the five cards can be compared at leisure.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. With `"exampleOf": "action3d"` in `wing.project.json`, Wing gives its agent this template's `src/`, `tests/`, `design.md`, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from the `action3d` skeleton.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay3d` on 960×540 with a pause button; loads the project's data, the cloud sea, the sounds, the theme and the screens; sends `wing.state` every frame, with the island's and the campaign's outcomes combined |
| `src/settings.ts` | `Tuning`, `tableRows`, `projectDefaults`: the inline boot payload, Wing's `boot.json`, or the packaged `tables.json` and `tuning.json` |
| `src/stage.ts` | `W`, `H` |
| `src/content.ts` | The table types; `compile` (one island: its routes with their lengths, sites, waves in order, enemies by id, the ranks and crowns of each tower, its ruleset and the research lines), `effectiveRank`, `topRank`, `location` |
| `src/data.ts` | `loadData` (tables through `wing.table`, sliders, saves through `wing.progress`), `beginIsland`, `restartIsland`, `selectIsland`, `departureConflict`, `buyResearch`, `save`, `resume`, `battleMetrics` |
| `src/state.ts` | `Run` (one battle), `newRun`, `snapshot`, `restore`, `report` (the values sent every frame), `SAVE_VERSION` |
| `src/campaign.ts` | `Campaign` (best stars, wicks, learned research), `islandOpen`, `researchEligibility`, `purchaseResearch`, `startSortie`, `settleSortie`, `campaignStats`, `recoverCampaign`, `resultScene` |
| `src/research.ts` | `makeResearchSnapshot`, `startingSand`, `waveReward`, `rankPrice`, `crownPrice`, `researchPreview` |
| `src/rules.ts` | `build`, `upgrade`, `selectCrown`, `callWave`, `step` (one rule step: spawning, marching, fields, healing, weapons, splits, the end of a wave), `advance` (fixed steps) |
| `src/weapons.ts` | `fireTowers`, `advanceWeapons`, damage, `lockChain`, `shellPosition`, `visible` |
| `src/fields.ts`, `src/healing.ts` | `refreshFields` (signal tower haste, reveals, cloaks), `travelTime` (slows); `advanceHealing` |
| `src/boss.ts`, `src/settleWave.ts` | The whale's phases (`advanceBossCinematic`, `skipBossArrival`, `resolveBossHit`, `marchSpeed`, `whaleFallPosition`, `whalefallStep`, `cinematicClock`); `settleWave` |
| `src/camera.ts` | `orbit`, `zoom`, `cameraFrame`, `arrivalCamera`, `volleyCamera`, `whaleBearing`, `whaleCamera`, `finaleCamera`, `screenPoint`, `pickPlot`, `openingPlot` |
| `src/motion.ts` | `battleMotion`: the full or the calm presentation |
| `src/world.ts` | `makeWorld`: an island's 3D scene and its `draw` each frame, which places towers, crowns, rank bands, enemies, bolts and the whale and chooses the camera |
| `src/models.ts`, `src/crownModels.ts`, `src/whaleModels.ts`, `src/specialists.ts`, `src/carving.ts`, `src/islandTerrain.ts` | The models, built with the kit: islands and scenery, towers, crowns, creatures, the whale; `carved`, `forwardModel` and their helpers; coastlines |
| `src/kit/model3d.ts` | Wing's modeling kit |
| `src/weaponView.ts`, `src/combatFrames.ts`, `src/modelEffects.ts`, `src/specialistView.ts`, `src/whaleView.ts`, `src/sky.ts` | Drawing: shots, lightning, frost, haste links, shadows and range marks, the special enemies' tells, the whale and its shore lights, the cloud sea |
| `src/audio.ts` | 30 synthesized sounds (`cues`), five music moods (`music`), `combatMix` |
| `src/interface.ts`, `src/uiTheme.ts` | `controls` (gestures, wheel, keys), `panel`, `label`, `action`, `art`, `arenaArt`, `bundled`; `interfaceTheme` |
| `src/buildPalette.ts`, `src/crownPalette.ts`, `src/bossHud.ts`, `src/gateLabels.ts`, `src/gateSignals.ts` | Tower cards, crown cards, the whale's bar and *Return to battle*, the entrance plates and their warning |
| `src/departure.ts`, `src/workshopTour.ts`, `src/autoplay.ts` | Sailing between screens; the demo |
| `src/scenes/screens.ts` | Registers `title`, then the chart, workshop and ending scenes |
| `src/scenes/arena.ts` | The battle screen |
| `src/scenes/chart.ts`, `src/scenes/workshop.ts`, `src/scenes/ending.ts` | The island chart; research; `landfall`, `end` (the battle report) and `finale` |

`game.mjs` only imports `src/main.ts`. Below, modules are named by path from `src/`.

**Screens.** Seven: `title`, `arena`, `chart`, `workshop`, `landfall`, `end` and `finale`. A battle won goes to `landfall` (sail on, or back to the chart), a battle lost to `end`, and the last island to `finale` (*Lights across the sea*). The chart shows three islands to a page, with *Turn page* beyond three. Sailing to another island with a battle in progress elsewhere asks first (`departureConflict`, *Abandon and sail*).

**State.** A `Run` holds one battle: the island, wave, phase and spawn cursor, health, sand and its ledger, towers, enemies with their slows and ability clocks, arrows, shells, chains, the camera, the selected site, the speed and the whale's phase. A `Campaign` holds the best stars per island, the wicks, the learned research and the selected island. `wing.progress` saves both to slot `auto` at version 9, with migrations from every earlier version (version 9 turns the headings saved before the models faced +z): after each purchase, the first call, each whale event, each wave clear, the end of a battle, leaving, *Save and leave* in the pause menu and each research purchase. A failed save plays the `deny` sound and says *Save failed. Try again.*, and play goes on. A resumed battle continues exactly, shells, chains and cloaks included.

**Rules and view.** Every input, the demo and the tests go through `build`, `upgrade`, `selectCrown`, `callWave` and `advance`, which run `step` in fixed steps of the ruleset's `step` (1/30 s) at ×1, ×2 or ×3. The rule modules import no engine value, so the tests load them directly. `world.ts` and the drawing modules only read the `Run` and the events (`Fact`) that `step` returns.

**Interface.** `interfaceTheme` in `uiTheme.ts` holds the tokens passed to `wing.ui.theme`.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xf1bc68` / `0x19272d` |
| `secondary` / `onSecondary` | `0x284651` / `0xf7edd7` |
| `danger` / `onDanger` | `0x974737` / `0xfff2e2` |
| `surface` / `onSurface` / `muted` | `0x112530` / `0xf7edd7` / `0xb5cbcb` |
| `font` | display 44, title 30, body 24, caption 21 |
| `radius`, `height` | 10; primary 88, secondary 76, text 76 |

Each screen has one primary action: *Defend …* on the title, *Call wave* (then *Cycle site*) in battle, *Learn* in the workshop, and *Next island* or *Defend again* after a battle. A card that cannot be bought says why (*Need … more sand*, *Max rank*, *Crown locked*).

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 波次与行军, waves and marching (`waveNumber`) | `step`, `settleWave`; the forecast in `scenes/arena.ts` | `waves`, `routes` | `march.test.ts`, `archipelago-waves.test.ts` |
| 路肩建造, building on the shoulders (`occupiedPlots`) | `build`; `buildPalette.ts` | `plots`, `towerLevels` | `construction.test.ts` |
| 晶砂补给, sand supply (`earnedSand`) | bounties in `weapons.ts`, `settleWave`, `waveReward` | `enemies.bounty`, `waves.reward`, `levels.sand` | `income.test.ts` |
| 晶核守卫, the crystal (`crystalHp`) | leaks in `step` | `levels.hp`, `enemies.leak` | `crystal.test.ts` |
| 环岛指挥, orbit command (`orbitYaw`) | `orbit`, `zoom`, `controls`, `pickPlot` | `levels` view and `lens`, `rulesets` limits, `orbitSensitivity` | `orbit.test.ts`, `combat-camera.test.ts` |
| 抛射炮击, lobbed shells (`shellsInFlight`) | `fireTowers`, `advanceWeapons`, `shellPosition` | `flight`, `splash` | `artillery.test.ts`, `battery.test.ts` |
| 跳弧雷链, chain lightning (`secondaryShockDamage`) | `lockChain`, `discharge` | `links`, `jumpRange`, `retention`, `hopDelay` | `lightning.test.ts` |
| 冰霜控速, frost (`strongestSlow`) | frost in `fireTowers`, `travelTime` | `slow`, `duration`, `slowResistance` | `frost.test.ts` |
| 支援灯域, the signal tower's field (`boostedTowerCount`) | `refreshFields` | `boost`, `reveal`, `range` | `support.test.ts` |
| 防塔升阶, tower ranks (`highestTowerLevel`) | `upgrade`, `rankPrice` | `towerLevels` | `upgrade.test.ts` |
| 三级双冠, two crowns at rank III (`crownedTowerCount`) | `selectCrown`, `effectiveRank`; `crownPalette.ts` | `branches` | `crowns.test.ts` |
| 异种协同, mixed enemies (`splitChildren`) | splits in `step`, `advanceHealing`, cloaks in `refreshFields`, shields in damage | the kind columns of `enemies` | `species.test.ts`, `mixed-enemies.test.ts`, `fourteen-waves.test.ts` |
| 负山鲸决战, the whale (`bossPhase`) | `boss.ts`, `settleWave`; `whaleView.ts`, the cameras | the `boss` row, `levels.bossHp`, `lamps`, `fallSeconds`, `coastHold`, `lightDelay`; `bossSweep`, `bossSlow` | `boss.test.ts`, `cape-balance.test.ts`, `reduced-motion.test.ts` |
| 战役航图与评星, chart and stars (`campaignStars`) | `islandOpen`, `settleSortie`, `campaignStats`; the `chart` scene | `starHp`, `firstWinWicks`, `wicksPerNewStar` | `campaign.test.ts`, `campaign-voyage.test.ts`, `save.test.ts` |
| 灯芯研究, wick research (`learnedNodes`) | `purchaseResearch`, `research.ts`, `effectiveRank`; the `workshop` scene | `research` | `research-effects.test.ts`, `research-profile.test.ts` |

Each check key is sent every frame through `wing.state` (`report` and `campaignReport`, plus `scene` and `outcome`); Wing's playtests check that it changes as `plan.json` expects. `outcome` stays `playing` after a won island while the campaign is incomplete, and the island's own result is sent as `islandOutcome`.

## Content as data

`tables.json` holds 12 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns |
| --- | ---: | --- | --- |
| `levels` | 3 | an island | `id`, `zh`, `en`, `sand`, `hp`, `strength`, `bossHp`, `yaw`, `pitch`, `distance`, `lens`, `light`, `landscape`, `terrain` (ring and crown), `lamps`, `ruleset`; for the demo `battery`, `mixedDefence`, `formations`, `finalDefence`, `defence`, `openings` |
| `routes` | 9 | an entrance and its road | `id`, `level`, `zh`, `en`, `points`; `gate` |
| `plots` | 27 | a tower site | `id`, `level`, `x`, `z` |
| `waves` | 53 | a wave | `id`, `level`, `number`, `reward`, `groups` (`enemy`, `route`, `count`, `at`, `interval`; `afterEscorts`) |
| `enemies` | 8 | a kind of enemy | `id`, `zh`, `en`, `hp`, `speed`, `armor`, `bounty`, `leak`, `skin`, and the columns of its kind |
| `towers` | 5 | a tower | `id`, `zh`, `en`, `attack`, `kit`, `accent`, `traitZh`, `traitEn` |
| `towerLevels` | 15 | a rank of a tower | `id`, `tower`, `level`, `price`, `damage`, `range`, `reload`, and the columns of its attack |
| `branches` | 10 | a crown | `id`, `tower`, `zh`, `en`, `price`, `modifiers`, `descriptionZh`, `descriptionEn` |
| `research` | 12 | a research node | `id`, `zh`, `en`, `descriptionZh`, `descriptionEn`, `line`, `lineZh`, `lineEn`, `rank`, `cost`, `requires`, `effect`, `value` |
| `rulesets` | 1 | the campaign's rules | `step`, `prepare`, `warning`, `waveGrowth`, `tapSlop`, `minPitch`, `maxPitch`, `minDistance`, `maxDistance`, `starHp`, `firstWinWicks`, `wicksPerNewStar`, `fallSeconds`, `coastHold`, `lightDelay`, `scoutDelays` |
| `strings` | 83 | an interface word or line | `id`, `zh`, `en` |
| `credits` | 3 | a credits line | `id`, `role`, `name` |

**An island row.**

| Column | Holds |
| --- | --- |
| `sand`, `hp`, `strength`, `bossHp` | starting sand (135, 145, 155); the crystal's health (20); the factor on enemy health and shields (1, 1.15, 1.3); the whale's health here (820, 1150, 1520) |
| `yaw`, `pitch`, `distance` | the camera at the start of a battle, and after *Reset view* |
| `lens` | `cx`, `cz` (the point the camera orbits), `fov`, `frontShift` and `frontDistance` (the title's view, moved aside for its panel), `finalDistance` (the wide shot after the whale falls) |
| `light` | background, sky and ground colours, ambient light, the sun's colour, direction and strength, fog |
| `landscape` | the island's look: names the `island-` model slot and the `map-` picture, and picks the ring's or the crown's details |
| `terrain` | `coast` (a clockwise outline in x, z), `windows` (holes through the rock), `center`, `depth`, and the `turf`, `rim` and `rock` colours; an island without it gets the cape's built-in model |
| `lamps` | the shore lamps, `[x, z]`, which light when the whale falls |
| `ruleset` | a `rulesets` id |
| `battery`, `mixedDefence`, `finalDefence`, `formations`, `defence`, `openings` | the demo's orders: timed first builds; the layout it builds towards, ranks and crowns included; extra orders for the whale's wave; site swaps per seed; the layout for shortened islands of four to seven waves, and a scout order, which only the tests' shortened islands use |

**Waves.** A group sends `count` enemies of one kind along one entrance, the first `at` seconds into the wave and then every `interval` seconds; a group marked `afterEscorts` waits until every other group has spawned and their enemies are gone. An enemy's health is its `hp` × the island's `strength` × (1 + `waveGrowth` × the wave's index), rounded up; the whale's is the island's `bossHp`. Between waves the game waits `prepare` (4 s); the entrances that will send enemies light `warning` (2 s) before they do.

**Enemy columns.** `airborne` and `height` (the shearwing ray: mortars cannot hit it); `split` (the rift spider: `count` children of `type` with their own `hp`, `scale`, `bounty` and `leak`); `healInterval`, `healAmount`, `healRange`, `healWindup` (the stitchmoth); `shield` (the mirrorback, scaled by the island's `strength`); `visibleTime`, `hiddenTime` (the veil fox); `boss`, `openFraction`, `openedArmor`, `openedSpeed`, `slowResistance` (the whale). The whale's row has no `hp` and no `leak`: its health is each island's `bossHp`, and if it reaches the crystal the crystal loses all its health.

**Towers, ranks and crowns.** A tower's `attack` is one of `arrow`, `shell`, `chain`, `frost` and `aura`, which choose its rules and its model; its `kit` joins it to its rank and crown rows (their `tower` column holds the `kit`), its card picture `card-` + kit, its model slot `tower-` + kit and its firing sound. Rank columns by attack: `shotSpeed`; `flight`, `splash`; `links`, `jumpRange`, `retention`, `hopDelay`; `slow`, `duration`; `boost`, `reveal`. A crown's `modifiers` replace rank values (`range`, `splash`, `links` …) or add `armorPierce`, `targets`, `area` or `shieldMultiplier`; `damageMultiplier` multiplies. Arrows and shells meet armour; lightning and frost ignore it. A signal tower (`aura`) gives the strongest `boost` in its `range` to every other tower's fire rate, and reveals veiled enemies for `reveal` seconds.

**Research.** Each node has one `effect` among `startSand`, `waveReward`, `rankDiscount`, `crownDiscount`, `arrowRange`, `cannonDamage`, `chainRetention`, `reloadFactor`, `auraRange`, `slowDuration`, `revealDuration` and `towerRange`, a `value`, a `cost` in wicks and an optional `requires`. A battle takes the learned values when it starts, so a purchase changes the next battle. Stars come from the crystal's health at the end (`starHp`: 1, 8 and 15); a first win pays `firstWinWicks` (2) and each new star `wicksPerNewStar` (1), so nine stars pay 15 wicks, the price of all twelve nodes.

How the rows connect: an island's routes, sites and waves name it in `level`; a wave group names an `enemies` row and an entrance by its `gate` (or its `id` when it has none); a tower's ranks and crowns name its `kit`; an enemy's `skin` names its model slot `enemy-` + skin and its portrait `portrait-` + skin. Wing reads `strings` and `credits` for `wing.text` and its credits panel; the credits name the AI, and the table's label invites the creator to put their own name.

**The sliders.** `tuning.json` holds 5 values; they change only the picture and the feel, never a rule.

| Key | Default | Range | Changes |
| --- | --- | --- | --- |
| `orbitSensitivity` | 0.32 | 0.16–0.64 | degrees of yaw per pixel dragged |
| `shellArc` | 2.8 | 1.8–4 | the height of a shell's arc |
| `shellTrail` | 0.22 | 0.12–0.36 | the seconds of path a shell's tail shows |
| `bossSweep` | 2.4 | 1.6–3.2 | the seconds of the whale's arrival flight |
| `bossSlow` | 0.22 | 0.15–0.4 | the game's speed while the whale falls |

**Where the data comes from.** `projectDefaults` reads the export's inline boot payload, Wing's `boot.json` or the packaged `tables.json` and `tuning.json`; `loadData` then asks `wing.table` for each table, falling back to those rows, so rows edited in Wing win. The camera, arc, trail, sweep and slow-motion values are also read live through `wing.tune`. The tests read the two files through `tests/project.ts`.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{name}`. Names, traits, crown and research descriptions live on their content rows, chosen by `wing.language`; changing the language reloads the current screen. `release.json` carries the store text in both languages.

## How to

**Redraw the compass.** In `src/harbourArt.ts`, keep the ornaments inside `voyageKey` and leave `touchChildren` off. Widen the window and try the lettering and the compass on separate starts. Both should take you to the same island. Tap along the button’s horizontal centre line, four units past either end. You should stay in port.

### Add a tower, its ranks and its crowns

1. Add a `towers` row: a new `id`, `zh`, `en`, `traitZh`, `traitEn`, an `accent` colour for its card, a `kit` name, and an `attack` among the five. The attack decides how it fires (`fireTowers` in `weapons.ts`) and which model it starts from (`towerModels` in `world.ts`); a sixth kind of attack needs code in both.
2. Add its `towerLevels` rows with `tower` set to the new `kit` and `level` 1, 2, 3, each with `price` (rank I is the build price), `damage`, `range`, `reload` and the columns of its attack. More rows give more ranks: crowns open at the highest rank (`topRank`), and each rank above I adds a brass band to the model.
3. Add its `branches` rows with `tower` set to the `kit`: a `price`, `modifiers`, names, and descriptions whose placeholders (`{armor}`, `{targets}`, `{percent}` …) the crown card fills. The crown card shows two crowns to a page.
4. Give it art: a `card-` + kit picture, a `badge-` + crown picture for each crown, a model (step 5) and a firing sound. The `shoot` event plays the sound named by the `kit`: add a recipe of that name to `cues` in `audio.ts` and an `sfx-` slot for it.
5. Its model: `world.ts` shows it in the slot `tower-` + kit, built by the attack's model until that slot holds a file; for a look of its own, add a function beside `ballista` in `models.ts` (see *Build or change a model with the kit*) and use it for this tower. A crown's model is `crown(g, id)` in `crownModels.ts`, shown in the slot `crown-` + crown id; add a branch for the new crown there, as it otherwise has only the socket.
6. The build card holds five towers to a page; a sixth adds *More towers*. The demo does not build it until a level's `battery` or `mixedDefence` names it.
7. Raise `towers`, `towerLevels` and `branches` in `plan.json`'s counts: `tests/template.test.ts` compares them with the tables, and `upgrade.test.ts` (15 ranks) and `crowns.test.ts` (10 crowns) count the shipped rows. `template.test.ts` also adds a tower `harbour` that shares the arrow's ranks and crowns, and checks that it can be built, ranked up and crowned.

### Add an enemy kind

1. Add an `enemies` row: `id`, `zh`, `en`, `hp`, `speed`, `armor` (0 to 1), `bounty`, `leak` and a `skin`, plus the columns of any ability it shares (see *Enemy columns*). An ability of its own needs a rule: splits in `step`, healing in `healing.ts`, cloaks in `refreshFields`, shields in the damage function of `weapons.ts`.
2. Put it in waves: a group `{ "enemy": "<id>", "route": "A", "count": 4, "at": 0, "interval": 0.72 }`.
3. Its model is the slot `enemy-` + skin. Without a file, `creature` in `models.ts` builds it: `flier` and `splitter` have shapes of their own, `armor` is the heavy one, and any other skin gets the fox's shape as a kind of its own; the skins `healer`, `shield` and `cloak` use `specialist` and show their tells through `specialistView.ts`. Add a branch in `creature` for a shape of its own. Rows with `boss` are drawn as the whale by `whaleView.ts`, and take no `hp` or `leak` (the `Species` type forbids them).
4. Its portrait for the incoming list is `portrait-` + skin. Declare it as a picture slot with its file.
5. Raise `enemies` in `plan.json`. A test like `species.test.ts` or `mixed-enemies.test.ts` (death, leak, bounty, the ability) keeps it honest.

### Add a wave or an island

**A wave.** Add a `waves` row with a new `id`, the island's `level`, the next `number` (numbers run from 1 without a gap), a `reward` and its `groups`. Keep the whale's group last in the island's last wave: `tests/archipelago-waves.test.ts` checks that only the whale's group carries `afterEscorts`, and pins 53 waves, 15, 18 and 20 per island and the balance of the two later islands. Change those numbers, and `waves` in `plan.json`, with the wave. `template.test.ts` adds a wave after the whale and checks that it spawns and settles.

**An island.**

1. Add a `levels` row (see *An island row*). Copy the ring or the crown, give it a new `id` and a new `landscape`, and draw its `terrain` outline. Islands open in table order: each needs a star on the one before it.
2. Add its `routes`: each `points` list runs from the entrance to `[0, 0]`, the crystal; give each a `gate` letter for the waves and the gate plate, and a unique `id`.
3. Add its `plots` beside the roads, and its `lamps`, all on the island's ground.
4. Add its waves, ending with the whale's group (`afterEscorts`), and set `bossHp`.
5. Art: a `map-` + landscape picture for the chart and the report, and an `island-` + landscape model slot.
6. The demo: give it a `battery` and a `mixedDefence` (and a `finalDefence` if the whale needs more), or it builds nothing; the demo's speed rules look for the first island by its id, `cape`, in `voyageRate`.
7. Tests: add its id to the list in `tests/islands.test.ts`, which checks that roads, lamps and sites stand on the island's ground and that every site can be tapped from the first view, and to `campaigns` in `archipelago-waves.test.ts` for a twelve-seed balance run. Raise `levels`, `routes`, `plots` and `waves` in `plan.json`. The chart pages three islands at a time; the finale spreads every island across one row.

### Add a research node

1. Add a `research` row: `id`, names, `line` (`forge`, `watch` or `light`, with its `lineZh` and `lineEn`), the next `rank` in that line, a `cost` in wicks, `requires` (the node before it, or `null`), an `effect` from the twelve and a `value`. `descriptionZh` and `descriptionEn` hold two lines: what it does, and the measure the workshop shows before and after.
2. The values: `startSand`, `waveReward`, `arrowRange`, `auraRange`, `slowDuration`, `revealDuration` and `towerRange` add; `rankDiscount` comes off the price of ranks II and up, and `crownDiscount` off every crown; `cannonDamage` and `reloadFactor` multiply; `chainRetention` replaces the arc coil's retention. Two learned nodes with the same effect do not add up: the later row in the table wins (`makeResearchSnapshot`).
3. A new kind of effect needs code: its name in `ResearchEffect` in `content.ts`, its use in `effectiveRank` (or in `startingSand`, `waveReward`, `rankPrice` or `crownPrice` in `research.ts`), and its measure in `researchPreview`.
4. The workshop lays out one column per line, three of them beside the detail card, and spaces a column's nodes to fit; a fourth line needs a new layout. A new line also needs a `research-` + line picture.
5. Mind the economy: all twelve nodes cost 15 wicks, which is what nine stars pay. Raise `research` in `plan.json`; `tests/campaign-voyage.test.ts` and `research-profile.test.ts` count twelve nodes and fifteen wicks.

### Build or change a model with the kit

Every model is built in code with `defineModel` from `src/kit/model3d.ts`, Wing's modeling kit; the top of that file is its reference, with two worked examples. `carved(id, make, options)` in `carving.ts` wraps it with the helpers this game's models use (`pair`, `box`, `drum`, `gem`, `beam`, `facet`, and `jewel` and `spar`). `forwardModel` builds a model the same way and then turns it half a turn, for profiles laid out nose towards −z.

1. **Find the model.** Islands, scenery, the crystal, sites, gates, lamps, bolts, towers and creatures are in `models.ts`; crowns in `crownModels.ts`; the whale's hull, ridges, fins and pleats in `whaleModels.ts`; the stitchmoth, mirrorback and veil fox in `specialists.ts`. `world.ts` and `whaleView.ts` show each one in its slot: `w.slot3d('<slot>', { id, label, width, height, depth, fallback: () => model(g) })`. The fallback is the model; the slot's box is where a model file would be fitted.
2. **Read a model.** `mortar` builds a tower in two kinds through `battery`: `tower-cannon-foot`, which stands still, and `tower-cannon-turntable`, which `aimTower` turns towards the target. Parts stand against each other: `.ground()` on y = 0, `.on(base)` on a part's top, `.beside(cheek, 'right')` at its side, `.sink(.12)` pressed in so that no crack shows, `m.mirror('x', cheek, pin)` for the other side, `m.group(tube, rim, bore, ember).turn(-39).at(…)` to aim the barrel as one. Every part has a name (`.name('炮管')`).
3. **The rules.** Y is up, a model stands on y = 0 at its middle, and its front faces +z. The creatures, the whale, the ice shard and the gun turntables were laid out nose towards −z, and `forwardModel` turns each finished model half a turn so that it faces +z; `world.ts` then turns them along their road or towards their target. A model that flies or hangs takes `{ floats: true }` (the shearwing ray, the bolts, the turntables, the islands). A part that moves on its own is a kind of its own (the turntables, the whale's ridges and fins). Small things repeated many times are one kind placed with `m.instance(kind, position, scale, yaw)`: the cape's piers, grass, pines and crags are drawn once each. A model may have 3000 triangles unless it gives a `budget`.
4. **A new kind.** For example, a shape of its own for a new enemy skin, inside `creature`:

   ```ts
   if (id === 'wisp') return carved('enemy-wisp', p => {
       const body = p.gem([0, .55, 0], [.34, .38, .62], 0x8fb7c9).name('body');
       jewel(p.m, [.2, .16, .22], 0xd9f2ff).beside(body, 'front').sink(.08).name('head');
       p.pair(() => p.facet([.2, .6, -.2], [.9, .75, .1], [.25, .55, .35], 0xb8d4e6).name('fin'));
   }, { floats: true }).add(g);
   ```

   The kind's name is built once, and every enemy of that skin shares its mesh.
5. **Wing's check.** After each playtest Wing reads the first model of every slot on the stage, part by part by the names the kit gave, and reports what is wrong, naming the part and the fix: `FLOATING` (a part more than 3% of the model's size away from the rest), `CRACK` (a gap smaller than that but visible), `HIDDEN` (a part inside another that no side shows, or drawn twice), `NOT_GROUNDED` (a model without `floats` that does not stand on y = 0, within 2% of its height), `OVER_BUDGET` and, for models not built with the kit, `MANY_MESHES` (more than 8 meshes), both as advice. Mark a part meant to float, as a spark or a halo, with `.apart()`. On the first island the check names small parts of `island-cape`, `crystal`, `enemy-boss` and `whale-ridge` that no side shows: they cost a few triangles and change no picture. The heaviest model there is `enemy-boss`, 3,240 triangles with all that hangs on it.
6. **The sheet.** Wing draws the models in one picture, `6-models.png` among the playtest's pictures (this template keeps its last ones in `.wing/shots/`): up to twelve models, the one with the most triangles to spend first, then those with problems, then those with the most things on the stage. That first model is also saved alone and larger, as `views/<slot>-large.png`. Each cell is titled with the slot and its count (`tower-band ×14`), followed in red by the number of problems if any, and shows the model on its own ground at y = 0 from four sides: the front (top left), the front right from above (top right), the right side (bottom left) and the back left from above (bottom right). Read it for proportions at the game's distance, parts that float, and colours that merge; the front cell shows the enemies' faces, the whale's snout, the arrowheads and the muzzles. The front and back views are also saved, as `views/<slot>-front.png` and `views/<slot>-back.png`, for a 3D service that the creator may ask, from the art panel, to make the slot's model.
7. **Check the feel.** The models have to keep the moment: tower rank bands and crowns seat on the tower (`world.ts` lowers it and sets the crown at 1.08 or 1.38), and the whale's hull, ridges and fins are separate kinds that `whaleView.ts` moves. Run the tests and play the whale's wave once in Wing.

### Change the camera

1. **Limits and feel.** In `rulesets`: `minPitch` (30), `maxPitch` (65), `minDistance` (22), `maxDistance` (42). The slider `orbitSensitivity` (0.32) turns 100 pixels of drag into 32° of yaw; a vertical drag tilts 0.16° per pixel (`orbit` in `camera.ts`). Q and E turn at 160 × the sensitivity in degrees per second; the wheel and + and − zoom by a factor of 1.1; a pinch sets the distance to its starting value divided by the pinch scale to the power 0.86 (`controls` in `interface.ts`).
2. **Per island.** `yaw`, `pitch` and `distance` set the opening view, and *Reset view* returns to it (`initialCamera`). `lens` sets the point it orbits (`cx`, `cz`), the field of view, the title's shifted view and the wide shot after the fall.
3. **The shots of the moment.** `world.ts` chooses, each frame: the arrival flight (`arrivalCamera`), the fall (`finaleCamera` over `whaleCamera`), the whale up close (`whaleCamera`, side chosen once by `whaleBearing`), the demo's volleys (`volleyCamera`), and otherwise the player's orbit. In calm mode the flight and the fall use the fixed wide shot. `bossSweep` sets the flight's length.
4. **Picking.** A tap is cast onto the sites' surface at y = 0.34: a hit within 0.72 units of a site's centre wins, and otherwise the nearest site within 22 pixels on screen, a 44-pixel touch target (`pickPlot`). In battle, touches count only between the incoming list and the command bar, and above the cards while a site is selected; `tapSlop` (8 pixels) separates a tap from a drag.
5. **Tests.** `orbit.test.ts` checks 32° per 100 pixels, the limits, and that every site of all three islands is hit after orbiting and zooming; `combat-camera.test.ts` checks that the volley shots hold the muzzle, the top of the arc, the landing point and every hop inside the battle area, and that the wide shot holds 0.40 s before the results; `islands.test.ts` checks that every site's centre is on screen in the first view.

### Add or replace a picture, a model file or a sound

1. **Pictures** are 42 `sprite2d` slots in `wing.game.json` and `slots.json`, with their files in `assets/`. The code asks `w.asset(id)` for the slot's file and falls back to the packaged `assets/<id>.png` (`bundled`). Families built from the data: `card-` + kit, `badge-` + crown, `portrait-` + skin, `map-` + landscape, `research-` + line; fixed: `hud-life`, `hud-sand`, `hud-star`, `hud-wick`, `chart-back`, `workshop-back`, `front-plate`, `card-back`, `voyage-dawn`, `result-dawn`, `result-dark`, `cloud-sea` and `icon`. Replace a file under the same name or through Wing's asset panel. `assets/style.jpg` is the style frame the pictures were drawn from; it has no slot.
2. **Models.** Edit the mountainback whale in `src/whaleModels.ts` and the crystal in `src/models.ts`. Both work offline with empty file slots. To import your own model, use +Y up and +Z forward. Keep `slots.json` and `wing.game.json` in sync. Clearing a replacement restores the built-in model.
3. **Sounds** are the 30 recipes in `cues` in `audio.ts`, defined with `game.sfx.define`; 29 of them have an `audio_sfx` slot `sfx-<id>` whose `sounds` list names it, and a file there replaces the synthesized sound. `button`, which every key, card and research node now plays, has no slot at this revision. In battle `combatMix` chooses what plays: each event has a priority and a minimum spacing, at most three sounds play at once at falling volume, and the whale's arrival, armour and fall (priority 19 and up) play alone and quiet the lesser sounds for 0.48 s.
4. **Music** Three loops adapt the first strain of Christian Petzold’s Minuet in G, [BWV Anh. 114](https://imslp.org/wiki/Minuet_in_G_Major_%28Pezold%2C_Christian%29), from the 1725 Anna Magdalena notebook. The harbour and defeat use music-harbor, combat and the whale use music-vigil, and victory uses music-beacon. The score stops for the whale fall. The five legacy override slots remain available. These are local renders of a public-domain score. No external recording is included.

### Change a number and check it

1. Rules and content are in `tables.json`; the camera feel, the arc, the trail, the sweep and the slow motion are in `tuning.json`. Wing reads both; the tests read the same files.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, from the Wing folder, `node --test "<template folder>/tests/*.test.ts"` on a Node that runs TypeScript directly (Node 26 here).
3. Read the `balance` lines (wins of twelve seeds, median minutes, income and spending ranges, the peak count of enemies and shots), the `voyage` line and the camera lines. Many tests pin exact numbers from the tables, such as the first wave's 18 sand of bounties or the lightning's 22, 17 and 12: a changed price, health or damage will name the test to update, and `design.md`'s 验收 tables with it.

## Quality it meets

**Rule tests.** `tests/` holds tests for the campaign, combat, camera and site preview, plus the helpers `project.ts` (the tables and sliders) and `fixture.ts` (the first island cut to 3, 7 and 14 waves, as the early milestones were).

| Area | Files |
| --- | --- |
| Waves, roads and the crystal | `march.test.ts`, `crystal.test.ts`, `income.test.ts`, `archipelago-waves.test.ts`, `islands.test.ts` |
| Towers | `construction.test.ts`, `upgrade.test.ts`, `crowns.test.ts`, `artillery.test.ts`, `lightning.test.ts`, `frost.test.ts`, `support.test.ts` |
| Enemies | `species.test.ts`, `mixed-enemies.test.ts` |
| The whale | `boss.test.ts`, `reduced-motion.test.ts`, `combat-camera.test.ts` |
| Camera | `orbit.test.ts`, `combat-camera.test.ts` |
| Campaign, research and saves | `campaign.test.ts`, `campaign-voyage.test.ts`, `research-effects.test.ts`, `research-profile.test.ts`, `save.test.ts` |
| Balance | `balance.test.ts`, `battery.test.ts`, `seven-waves.test.ts`, `fourteen-waves.test.ts`, `cape-balance.test.ts`, `archipelago-waves.test.ts` |
| Template and data | `template.test.ts` |

**Balance.** Each island is played twelve times (seeds 1–12) by the demo's orders through the same commands as a player, and twelve times with no tower at all.

| Island (`design.md`, 验收) | Asserted | Printed at this revision |
| --- | --- | --- |
| Cape of Sails: 9–12 wins, 3–6 minutes | at least 9 wins, median 180–360 s, income 75–100% of 796, 12 undefended losses (`cape-balance.test.ts`) | 12 wins, median 4.39 minutes |
| Broken Tide: 7–11 wins, 4–8 minutes | 7–11 wins, median 4–8 minutes, every win at wave 18 with 8 lamps lit, 12 undefended losses (`archipelago-waves.test.ts`) | 8 wins, median 5.54 minutes |
| Night Crown: 6–10 wins, 5–9 minutes | 6–10 wins, median 5–9 minutes, every win at wave 20 with 10 lamps lit, 12 undefended losses | 8 wins, median 6.18 minutes |

The shortened first islands of the early milestones are checked too: 3 waves in `balance.test.ts` (0.67 minutes), 7 waves in `seven-waves.test.ts` (117 s) and 14 waves in `fourteen-waves.test.ts` (3.90 minutes), each winning all twelve seeds. Every `balance` line gives `wins` as a count of the twelve runs and `winRate` as a share (1 = 12 of 12).

**Wing's checks.** After its models were rebuilt with the kit, Wing's model check reported no problem, the self-play reached the ending, the walk went through all seven screens with Esc pausing, the English screens showed no Chinese, and a phone-sized screen held 60 frames a second with the processor slowed four times. Wing's release readiness counts 15 of 16 items: it still counts the 22 code-built models on the stage as unfinished art.

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (83 rows), `zh`/`en` on content rows, `release.json`; the language in Wing's settings, which reloads the screen |
| Title | the island itself, turnable; *Defend …* or *Continue*, *Island chart*, *Wick workshop*, *Restart*; Wing's *Settings* and *Credits* |
| Pause | `pauseButton` in `wingPlay3d`, Esc and Start; *Save and leave* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 9 with migrations; battles resume exactly; the `deny` sound and a message when a save fails |
| Interface | `interfaceTheme` through `wing.ui.theme`, one primary per screen, cards that say what is missing, named sites, towers, entrances, cards, crowns, crystal and whale (`wing.tag`) |
| Phone | landscape, filling screens from 16:9 to 20:9 with the controls at the edges of the safe area (`src/edges.ts`); one-finger orbit, two-finger zoom, 44-pixel touch targets |
| New player | the first wave waits for the first tower; a key hint shows how to choose a site; on the title a label names a site to tap |
| Music and sounds | Three loops, five legacy overrides and 30 effects |
| Calm | `calm` or `game.reducedMotion`: straight lightning, no shell tail, no slow motion, lamps lit at once, fixed wide shots |
| Credits | the `credits` table names the AI in both languages and leaves room for the creator |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start` | a battle starts on an island | `data.ts` |
| `tutorial_step`, `tutorial_complete` | the first tower is built; once per profile | `scenes/arena.ts`, `data.ts` |
| `upgrade` | a build, a rank, a crown or a research purchase (`type`) | `scenes/arena.ts`, `data.ts` |
| `level_win`, `level_lose` | a battle ends; after the last island the finale sends the win once the coast is lit | `scenes/arena.ts`, `scenes/ending.ts` |

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay3d` (`@egret/wing/runtime`) | stage, background, pause button, `fit`, `pixelRatio`, `arrange`, `setup`, `update` | `main.ts`, `edges.ts` |
| `wing.scenes` | seven screens, `front` on the title | `scenes/*` |
| `wing.table`, `wing.tune` | tables and sliders, the sliders also read live | `data.ts`, `interface.ts`, `world.ts`, `weaponView.ts`, `scenes/arena.ts` |
| `wing.text`, `wing.language` | two languages | everywhere |
| `wing.progress` | versioned saves | `data.ts` |
| `wing.ui.theme`, `wing.ui.toast`, `wing.ui.tokens` | tokens, buttons by role, reasons | `main.ts`, `interface.ts`, scenes |
| `wing.pause`, `wing.settings` | pause menu, calm mode | `scenes/arena.ts`, `world.ts` |
| `wing.slot3d`, `wing.asset`, `wing.act`, `wing.tag` | replaceable models and pictures, clips, named things | `world.ts`, `whaleView.ts`, `specialistView.ts`, `buildPalette.ts`, `crownPalette.ts`, scenes |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | analytics, events, per-frame values, the demo | `data.ts`, `scenes/arena.ts`, `main.ts`, `autoplay.ts` |
| `createGestures` (`@egret/3d`), `game.pointer`, `game.keys`, `game.hints`, `game.confirm`, `game.button` | tap, drag and pinch; wheel; keys; key hints; confirmation | `interface.ts`, `scenes/arena.ts`, `scenes/screens.ts` |
| `Object3D`, `Mesh3D`, `InstancedMesh3D`, `createGeometry3D`, `createStandardMaterial3D`, `createSurfaceMaterial3D`, `createUnlitMaterial3D`, `Texture3D`, `loadTexture3D` (`@egret/3d`) | the kit's meshes with their stone, wood and bark, instanced scenery and effects, soft light, the cloud sea | `kit/model3d.ts`, `softLight.ts`, `modelEffects.ts`, `weaponView.ts`, `whaleView.ts`, `sky.ts` |
| `game.look`, `game.sun`, `game.lamp`, `game.camera` | light, shadows, lamps, the field of view | `world.ts`, `whaleView.ts` |
| `game.tween`, `burst`, `shake`, `hitStop`, `flash`, `timeScale`, `reducedMotion` | motion and feedback, slow motion, calm play | `world.ts`, `weaponView.ts`, `scenes/arena.ts` |
| `game.sfx`, `createBrowserAudio` | Synthesized effects and scene loops | `audio.ts` |

## New abilities it uses

- **Fills every screen.** `src/main.ts` has `fit: 'expand'` and `pixelRatio: 'screen'`: no bars on a phone or a wide monitor, and words drawn at the pixels they are shown with. Coordinates stay those of 960 × 540 and the field of play keeps its shape.
- **Controls at the edges.** Put a new control into a group such as `corner(g, 'right', 'bottom')` of `src/edges.ts` and it stays in that corner of the safe area; `acrossWindow` is for a bar and `coverWindow` for a picture as large as the window. `arrange: placeEdges` places them again when the window changes.
- **Gestures in design coordinates.** `createGestures` reports stage coordinates, so `controls` in `src/interface.ts` passes them through `g.fromStage(x, y)` before it looks for the plot under a finger.
- **Outlined words over the picture.** `label(…, { stroke: 4 })` draws the outline into the letters. It costs no filter and reads the same in the browser and in a packaged game. Use 4 for small words and 7 to 8 for titles; words on a plate need none.
- **The figure that matters.** `game.text` draws a string in one look, so `figures` in `src/interface.ts` sets several texts in a row, and `change('Damage {n}', '18', '27', amber)` makes the new figure larger and brighter. It is enlarged by the 1.34 in `figures`.
- **Damage figures and wave titles.** Both are in `src/battleWords.ts`: `life` is how many seconds a figure stays, `fan` is how the figures of one shell spread over a crowd, and the colour follows the weapon. The last argument of `tell` is how long a title stays.
- **Readouts that never blink.** `retainLastText: true` keeps the last words on screen until the new ones are drawn. Leave it off words on a button. Until then `width` is that of the last words too, so what is placed or narrowed by a width is measured again at `text.ready`, as `figures` and `fit` do.
- **Stone, wood and turf.** `m.prism(…).surface('brick')`, or `{ surface: 'bark' }` for a whole model, gives a part a grain that lies in the model's own coordinates, so the planks of a turntable turn with it. The cliffs of an island are ribbed with `bark`; its ground wears the softer `plaster`, so that roads, towers and enemies stand out on it (`weathered` in `src/models.ts`). How coarse, strong and deep each one is stands in the `GRAIN` table of `src/kit/model3d.ts`; raise `scale` for a closer camera. Two or three to a model are enough: each is one draw more.
- **Light that falls off.** `src/softLight.ts` draws one small picture in code, bright in the middle and nothing at the rim. The light of the shore lanterns, the crystal, the towers, the gate lamps and every hit are instances of it, drawn at once. The size, colour and strength of the light on a tower are in `towerLights` of `src/world.ts`. With shake and flashes reduced the light no longer pulses and hits do not flash. A phone starts without post-processing, where light added to screen colours is several times as bright, so only a share of it is used there: change `ON_SCREEN` if lights look too strong or too weak on a phone.
- **Tall windows keep the island.** `g.camera.keepWidthBelow` in `src/world.ts` lets a squarer screen, as a tablet's, see more sky above and below instead of cutting the sides of the island.

## How it was made

Cloudlight Watch was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), from the written brief kept there as `brief`, on Egret Engine 7.0.6 and the `action3d` skeleton. The agent wrote the design document (`design.md`) and a plan of eight milestones (`plan.json`, all marked done in `wing.project.json`), built each milestone against the rule tests, and checked the game in browser playtests (the last pictures in `.wing/shots/`). The models were later rebuilt with Wing's modeling kit, keeping their shapes, colours and proportions; the night-crown island was brought under its triangle budget. The [earlier Tripo P1 whale and crystal](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L181-L187) are no longer bundled. The same agent drew the pictures from the style frame `assets/style.jpg` and wrote the sound recipes. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
