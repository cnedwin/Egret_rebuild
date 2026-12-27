# Lanterns of the Five · Egret Wing template

## The first exchange and cast preview

Look for the folded gold egret above the title. Slide the fire bead up to move the earth bead aside. Release when the three rings light up, or drag out of the column and release to cancel. Tapping the fire bead changes the prompt for the second tap.

Select a card you cannot afford. If a swap remains and a matching move is available, follow its arrow to collect the missing element.

Select Spark to compare fire and enemy health before committing. Its base hit of 6 becomes 7 against the first metal opponent. The preview uses the live board without casting or drawing a refill.

Slide the fire bead beneath the lantern upward, tap it and then the earth bead above it, or press ↑. The four beads come from the first live board. After the trails reach the wells, select the first fire card and play it. Fire drops from 4 to 1 and the opponent goes from 24 health to 17. A saved run can be resumed directly.

The new cover, landscapes, portraits and cards use painted light and enamel details. The actors retain their rig and props. Adjacent matches light up together, trails arc into the wells and falling beads rebound. Reduced motion skips the debris and trails while keeping the same swaps, costs and rewards.

The six cues adapt [Wang Ta-niang](https://upload.wikimedia.org/wikipedia/commons/7/70/Chinese_music_%28IA_cu31924067290001%29.pdf#page=52) from J. A. van Aalst, Chinese Music (1884), printed page 38. The 22 prioritized effects distinguish a chain from the arrival of energy. These are public-domain scores. No commercial recording was sampled.

On 2026-12-10 the standalone file ran in headless Edge 158 on Windows and with automated touches in Chrome 158 on a Galaxy Z Fold7 running Android 17. Swiping, playing a card and reloading preserved 1 fire and 17 enemy health. Two runs of 394 and 397 intervals peaked at 99.4 and 99.5 ms. The second peak spanned the transition into battle. Foreground animation frame callbacks over about 6.8 seconds per run had a p95 of 16.7 ms. This check excludes GPU execution times, full campaigns and listening tests.

## Gameplay

Lanterns of the Five (五行照夜) is a portrait card battle fought over a shared match-3 board. Azhao, a lamp keeper, has to light three ferry lanterns before dawn. At each gate she and a gatekeeper take turns on one 8×8 board: swapping neighbouring beads into a line of three earns energy in the colours cleared, that energy pays for cards of the same element, and every sixth bead a side clears drops a temporary card. The gatekeeper shows the cards it means to play next, so each swap also decides which colours to leave it. Counted from the files: 3 stages, 3 gatekeepers (4 characters with Azhao), 15 cards in 5 elements, a 10-card starting deck, 2 two-card bonds, 2 legacy picks between gates and the 11 systems of `plan.json`. The stage is 450×800 portrait and plays with mouse, touch, keyboard and gamepad.

## The wow moment

`wing.project.json` (`wow`) and `design.md` name two moments.

- **The five-element show.** When a card follows the element that generates it (wood → fire → earth → metal → water → wood), five rings light in turn around the screen, starting from the previous card's element, around a crest with both beads and the word *Generation*. Within 1.04 s the camera leans in on the duel and returns while the hand and the board stay put; a five-note chime plays and the boosted damage numbers rise larger and warmer. A card without damage raises the rings too (Rampart after Spark), but only direct damage takes the ×1.5.
- **The last gate.** When the final hit brings down the gatekeeper of the last stage (the Tidekeeper at Moonless Ferry), the lamps on the top bar light, a river band cut from the stage's `victoryBackdrop` print (`bg-arrival`) fades in with three lantern glows rippling on the water, the words and buttons below it go dark, and both figures move at about half speed as the gatekeeper falls. The end screen follows 1.24 s later.

| Piece | Where |
| --- | --- |
| Trigger | `castCard` in `src/rules.ts` returns `generationFrom`; `quote` in `src/techniques.ts` sets `generating` for the ×1.5 |
| Rings or glow | `generationCue` in `src/light-cue.ts` picks rings for 1.04 s, or the glow for `glowSeconds` (0.32 s) under reduced motion |
| Finale or glow | `lastGateCue` in `src/light-cue.ts`: `ferry-lamps`, or `ferry-glow` under reduced motion, only when a hit leaves the last stage's gatekeeper at 0 HP and the run is won (`isFinalStage`) |
| Sequencing | `showLink` and the `finale` case of `effect` in `src/scenes/battle.ts` |
| Rings, crest, camera, river | `FiveLights.generation`, `lastGate`, `step` in `src/scenes/five-lights.ts`; `createCamera2D` moves the duel layer only |
| Lantern glows | `arrivalLights` in `src/scenes/bridge-light.ts` |
| Slow fall | `Arena.update` steps the actors at 0.53× during the finale |
| Chime | the `generation` recipe in `src/sound.ts` |
| Reported cue | `FiveLights.cue`, sent as `lightCue` through `wing.state` |

**Reduced motion.** `game.reducedMotion` follows the system's reduced-motion preference, and Wing's setting *Reduce shaking and flashes* turns it on. Both moments then become a 0.32 s warm glow whose opacity rises to 0.14 and fades (`glowOpacity`): no rings, camera push, river or slow motion, no bond seal, enlarged numbers or particle bursts for those hits, and `lightCue` reads `generation-glow` or `ferry-glow` instead of `generation-rings` or `ferry-lamps`. Turning the setting on during a show switches it to the glow at once.

## Play and clone

On your first visit the four beads under the lantern come from the first gate’s board. Tap *Begin* or press Enter or Space to take both swaps into battle. Slide the fire bead up instead and you enter with the first swap made and one left.

| Action | Mouse or touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Swap | drag a bead 23 units toward a neighbour, or tap two neighbours | arrows move the focus, Enter picks | d-pad, A |
| Read a card | tap it; the lines under the board show cost, effect, shortage and damage | 1–6 | RB, d-pad |
| Cast | tap it again, or *Cast* | Enter | A |
| Water-card targets | tap the marked beads, or *Pick target* for the focused one; *Cancel* | Backspace or X | B |
| End the turn | *End turn* | Space | Y |
| Move focus (board, hand, buttons) | | Tab | RB |
| Pause (not on the title) | the button at the top right | Esc | Start |

The battle's primary button also leads a new player: it makes the suggested swap, picks a payable card, then casts it (see *Interface*). On the first turn of the first gate, a hint line at the bottom names the swap control for the device in use (Enter, A, or the touch words) and stays until the first swap; it steps aside while a card is selected. With a saved journey the title's primary button is *Continue*, and *New run* asks before it discards the journey; *Settings* and *Credits* sit below the main button. The reward screen takes a tap on a card and then *Take this card*, or arrows/Tab and Enter; *Run deck*, D or Y on a gamepad opens the whole deck, arrows go through it, Enter or Esc puts it away; the end screen offers *Play again* (or *Continue*) and *Title*.

In Egret Wing's project hub the template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. Because `wing.project.json` sets `"exampleOf": "cardbattle"`, Wing also hands its agent this template's `src/`, `tests/`, `design.md`, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from the card-battle skeleton.

### Edit Azhao's lamp gesture

Open a copy in Retro and select `actor-keeper`. The editable Egret Bones rig uses eight pieces from the existing `actor-joints.png` through `keeper.atlas`. Play `attack` and scrub the arm and wrist near 0.24 and 0.28 seconds. Keep the lantern to the right of the face through ignition and let the tassel follow. The clip returns to rest at 0.56 seconds. Compare the opening fire swap and the Spark card at play size. The `ignite` and `settled` markers are presentation cues. Card costs and damage still come from the rules.

The actor export includes the shared atlas page, which also contains other figures. Keep the atlas and its texture together. Other actors still use the jointed prints described below.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 450×800, `loadData(wing)`, saves at version 4 with migrations, `wing.ui.theme`, screens, *Save & return* in the pause menu, each stage's music and entrance line, the title footer controls (`fitShell`), `wing.state` every frame |
| `src/stage.ts` | `W`, `H`; the save slot `journeySlot`; `savedJourney` |
| `src/data.ts` | The `Card` type, `loadData`, the loaded `cards`, `elementRules`, `bondRules`, `starter`, `tuning`, and lookups (`stageAt`, `stageCount`, `isFinalStage`, `foeAt`, `rewardAt`, `actorAt`, `actorAffinity`, `cardOf`) |
| `src/bundled-defaults.ts` | `bundledTables` and `bundledParameters`: a copy of `tables.json` and of the parameters of `tuning.json` |
| `src/state.ts` | `Fighter`, `GameState`, `fresh`, the single `state`, `bondWindow`, the seeded `random` (streams board, deck, policy), `report` |
| `src/board.ts` | The pure board: `adjacent`, `findMatches`, `inspectSwap`, `legalMoves`, `validBoard`, `shuffle`, `playableBoard`, `fall` |
| `src/techniques.ts` | A card's price and resolution: `cardCost`, `quote`, `resolveHits`, `applyChill` |
| `src/rules.ts` | Duel and journey: `startRun`, `swap`, `canPlay`, `castCard`, `endTurn`, `plannedIntent`, `targetOptions`, `validTargets`, `claimReward`, `currentScene`, previews, `snapshot`, `restore`, `migrateSave` |
| `src/light-cue.ts` | `generationCue`, `lastGateCue`, `glowSeconds`, `glowOpacity`: when each show plays, which form it takes, and the glow's curve |
| `src/policy.ts` | One decision-maker for the gatekeeper, the demo and the balance test: `chooseAction`, `chooseReward`, `forecastIntent` |
| `src/tutorial.ts` | `openingGuide`: the next useful swap or card at the first gate, from what is visible |
| `src/autoplay.ts` | `autoplay`: plays the gatekeeper's turns; when Wing plays by itself, the player's too (a scripted opening, then battles at 8× and rewards at 3×) |
| `src/sound.ts` | Effect recipes, the priority mix `cue`, music `startScore`, voice lines `speak` |
| `src/scenes/interface.ts` | The design tokens `lanternTheme`; `lettering`, the serif of English names; `fitMenuViews`, which lays out Wing's menus and the restart question in them; `confirmingJourney` |
| `src/scenes/stand.ts` | `standOn`: what the present screen has beyond 450×800 and who gets it; `duelPlaces`: places and sizes of the portraits, name plates and promise |
| `src/scenes/arrange.ts` | `followStand`: a scene hands in how it places its parts, and is asked again when the window changes |
| `src/scenes/surround.ts` | The blurred scenery and gilt edges beside the column in a wide window |
| `src/scenes/depth.ts` | `behindWindows`, `softenBehind`, `sceneEffect`: the scene goes out of focus behind a window, and its own glows step aside |
| `src/scenes/lantern-ui.ts` | `lanternUi`, the skinned interface; the legacy card `legacyRow`, the deck card `deckRow`, two buttons; `bordered`, a round card with a border made of two fills |
| `src/scenes/deck-book.ts` | `deckBook`: the run deck in a window, by touch and by keys |
| `src/scenes/tinted-words.ts` | `tint`: colours for the amounts, elements and effects in a sentence; `tintBriefly` for a line that keeps changing |
| `src/scenes/lights.ts` | `rim` for outline widths, `glowDisc` and `lightOf` for a light, `glint` for one without a heart, `paintedLight` for one that flies, `sayAmount` for numbers that jump out |
| `src/scenes/shelf.ts` | `Shelf`: words and lights that were taken down wait hidden, and the next ones that are the same are those again |
| `src/scenes/pen.ts` | `fine`: smooth edges for a drawing, for the marks at rest on the ending; `framed`: a round panel with a border, in a quarter of the triangles |
| `src/scenes/gauge.ts` | `Gauge`: a rounded health bar and the part about to be lost |
| `src/scenes/battle.ts` | `Arena`: the title board and battle screen, HUD, hand, intents, buttons, input, the timed replay of rule results, saves, analytics |
| `src/scenes/screens.ts` | Title, reward and end screens: `registerScreens`, `rewardPage`, `endPage`; `LanternPage`, the frame two of them share |
| `src/scenes/board-view.ts` | `Gallery` (pictures from slots, beads by element), board layouts, `BoardView` (bead motion, guide arrow, target rings) |
| `src/scenes/card-readout.ts` | Words for costs, shortages, multipliers and bond hints |
| `src/scenes/five-lights.ts` | `FiveLights`: the generation show and the finale |
| `src/scenes/bridge-light.ts` | `arrivalLights`; `bridgeLight`, the moving backdrop of the reward and end screens |
| `src/scenes/actors.ts` | `makeActors`: slot actors, rigs, poses |
| `src/scenes/portrait-ink.ts` | `bindPortrait` (the shared bones), the path cutter `cut`, Azhao's and the Smith's woodcut parts |
| `src/scenes/gate-ink.ts` | The Mason's and the Tidekeeper's parts |

`game.mjs` only imports `src/main.ts`. Below, modules are named by file name.

**Screens.** `title`, `reward` and `end` are registered in `screens.ts`, `battle` in `battle.ts`. The title prepares the first board (`setupArena` with `title` true) and shows four of its beads on the opening painting (`night-watch.ts`). It uses `front` with pause disabled. `currentScene()` reads the state: `end` once the outcome is decided, `reward` while reward options wait, otherwise `battle`; the arena goes there when its animations and the finale end. A full run is title → battle → reward → battle → reward → battle → end, one battle per `stages` row, and a loss at any gate goes to end. *Play again* starts a new run, *Title* and *Save & return* go back to the title, *Continue* restores the save and goes to `currentScene()`.

**State.** All match data lives in `state`, one `GameState`: the board, both fighters (HP, ward, energy, piles, temporary cards, reserve, drop pips, statuses, last element, bond flags, allowances), turn, intent, stage, legacies, record and the three random streams. `snapshot()` is the save; `restore()` checks a save before taking it.

**Rules and view.** `board.ts`, `data.ts`, `bundled-defaults.ts`, `state.ts`, `techniques.ts`, `rules.ts`, `light-cue.ts`, `policy.ts` and `tutorial.ts` import no engine value, so the tests load them directly. A rule call resolves at once and returns what happened: an `Exchange` of waves (board before and after, cleared cells, drops) or a `CastResult` with ordered effects. The arena replays these as timed segments over a pending copy of the hand, energy and vitals, so the numbers change with the animation. Previews (`previewCard`, `forecastIntent`) work on copies and draw no random number.

**Interface.** `lanternTheme` in `interface.ts` holds the tokens of `design.md`'s 界面 section, and `main.ts` passes it to `wing.ui.theme` at every setup, which also colours Wing's own screens.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xfec557` / `0x481f11` |
| `secondary` / `onSecondary` | `0x134854` / `0xffefc7` |
| `danger` / `onDanger` | `0x993d2e` / `0xffefda` |
| `surface` / `onSurface` / `muted` | `0x061d29` / `0xffefc7` / `0xf1c780` |
| `font` | display 34, title 26, body 19, caption 16 |
| `radius`, `height` | 15; primary 64, secondary 56, text 56 |

The stage background is `palette.surface`, `board-view.ts` derives `ink`, `paper` and `brass` from the palette, and captions never go below `font.caption`. `fitMenuViews` lays out Wing's pause, settings and credits views and the restart question with these tokens, each as high as what it holds, with the closing action as the tall primary button at the foot. Every screen has one primary `wing.ui.button`, the brightest, with a breathing glow:

| Screen | Primary | Secondary |
| --- | --- | --- |
| Title | *Begin*, or *Continue* with a save | *New run* (asks first through `game.confirm`), *Settings*, *Credits*; *Cast* when a card is picked |
| Battle, player's turn | the next step: *Slide the ember up* (`pushEmber`), *Swap along the arrow* (`swapArrow`), *Select a bead* (`pickSwap`), *Select a card* (`selectCard`) once one is payable, then *Cast* (`play`); *End turn* once nothing is payable and no swap is left | *End turn* |
| Water-card targets | *Pick target* (`pickBead`) | *Cancel* |
| Reward | *Take this card* (`resultButton`) | the three cards to pick from, *Run deck* (`deck`) |
| End | *Play again* or *Continue* | *Title* |
| Wing's pause, settings and credits | resume or close | the other items |
| Restart question | stay (*Cancel*) | leave (*New run*, danger) |

A disabled button stays at half opacity; pressed, it clicks low and shows its `why` as a toast. `Arena.castReason` gives *Cast* its reason: the `missing` string ("Need {n} {elem}"), computed from the cost after any bond discount, then `castsUsed` or `noTarget`; while an action resolves every arena button carries `resolving`. Tapping a card that cannot be paid toasts the same reason, and a refused cast also shows it under the board. Unpayable cards keep cost and name and dim their picture. *Take this card* carries `selectReward` until a card is picked.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 五色换珠, five-colour swaps (`swapsLeft`) | `board.ts`; `swap`; `BoardView` | `stages.board`; `swapsPerTurn`, `energyCap` | `board.test.ts`, `intent.test.ts`, `content.test.ts` |
| 本色施牌, paying in kind (`energySpent`) | `canPlay`, `castCard`, `endTurn`; `cardCost` | `cards`, `starter`, `stages.openingHand`; `castsPerTurn` | `cards.test.ts` |
| 敌手预告, foe intent (`foeIntent`) | `plannedIntent`; `chooseAction`, `forecastIntent`; `autoplay`; the intent panel of `Arena` | `foes` (`deck`, `combo`, `priority`) | `intent.test.ts`, `journey.test.ts`, `bonds.test.ts` |
| 消珠落印, imprint drops (`dropPips`) | drop counting in `rules.ts`, `fillFromReserve`; `flyCard` | `elements.dropCard` | `drops.test.ts`, `techniques.test.ts`, `content.test.ts` |
| 五派术式, school techniques (`playerGrowth`) | `resolveHits`, `applyChill`; `targetOptions`, `validTargets` | effect columns of `cards` | `techniques.test.ts` |
| 五行照夜演出, the five-lights show (`lightCue`) | `generationCue`, `lastGateCue`, `glowOpacity`; `FiveLights`, `arrivalLights`, `showLink` | `elements.generates`, `elements.color`; `stages.victoryBackdrop` | `five-lights.test.ts`; the generation trigger also in `elements.test.ts`, `tutorial.test.ts` |
| 五行生克, generation and overcoming (`lastPlayerElement`) | `quote`, `resolveHits`; `generationFrom` | `elements.generates`, `elements.overcomes`, `actors.elem` | `elements.test.ts` |
| 双牌羁绊, two-card bonds (`bondWindow`) | `bondWindow`; `cardCost`, `quote`; `factors`, `bondHint` | `bonds`; `cards.tag` | `bonds.test.ts` |
| 三关渡灯, three gates (`gatesCleared`) | `startRun`, `claimReward`, `currentScene`; `stageAt`, `stageCount`, `isFinalStage`; `endPage` | `stages`, `foes`, `actors`; `playerHp` | `journey.test.ts`, `content.test.ts` |
| 择牌传承, legacy pick (`deckSize`) | `claimReward`; `chooseReward`; `rewardPage` | `rewards`, `stages.reward` | `legacy.test.ts` |
| 渡口战记, ferry record (`finishedRuns`) | `snapshot`, `restore`, `migrateSave`; `journeySlot`; `wing.progress` | saves | `record.test.ts`; save cases in five other files |

Each check key is sent every frame through `wing.state` (`report()`, plus `lightCue` from `main.ts`); Wing's playtests check that it changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds ten tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns |
| --- | ---: | --- | --- |
| `elements` | 5 | an element, its bead and its drop card | `id`, `index`, `zh`, `en`, `shapeZh`, `shapeEn`, `color`, `generates`, `overcomes`, `slot`, `markZh`, `markEn`, `dropCard` |
| `cards` | 15 | a card | `id`, `zh`, `en`, `elem`, `cost`, `value`, `kind`, `hits`, `pierce`, `block`, `counter`, `chill`, `growth`, `heal`, `targets`, `growthFirst`, `descZh`, `descEn`, `slot`, `tag` |
| `starter` | 5 | copies in the starting deck | `id`, `card`, `count` |
| `actors` | 4 | a character, its element and its slot | `id`, `zh`, `en`, `elem`, `slot` |
| `foes` | 3 | a gatekeeper's numbers | `id`, `hp`, `deck`, `combo`, `priority` |
| `stages` | 3 | a gate, in play order | `id`, `zh`, `en`, `foe`, `backdrop`, `reward`, `heroX`, `heroY`, `foeX`, `foeY`, `board`, `music`, `entryVoice`, `entryLine`, `openingHand`, `victoryBackdrop` |
| `bonds` | 2 | a bond | `id`, `zh`, `en`, `from`, `to`, `discount` or `firstHitBonus`, `slot`, `hintZh`, `hintEn`; `chain` adds `waitZh`, `waitEn` |
| `rewards` | 2 | the three legacies after a gate | `id`, `cards`, `heal` |
| `strings` | 83 | an interface word or line | `id`, `zh`, `en` |
| `credits` | 5 | a credits line | `id`, `role`, `name` |

Elements are numbered 0 fire, 1 earth, 2 metal, 3 water, 4 wood in `elem`, `generates`, `overcomes` and the 64 cells of `board`; `dropCard` is the temporary card a sixth bead of that colour drops. A card's `tag` (`ember`, `shield`, `sword`, `tide`, `bud`) is what a bond's `from` and `to` name, `targets` is 0, one bead or two neighbours in a row, and `growthFirst` grows before the hit. A bond's `hintZh` and `hintEn` may carry `{discount}` or `{firstHitBonus}`. A gatekeeper's `foes` row and `actors` row share its `id`; it announces its `combo` when both cards are in hand, otherwise its two cards highest in `priority`. In `stages`, `foe` names that id, `music` a `theme-<music>` slot, `entryVoice` and `entryLine` the entrance voice slot and string, `openingHand` the cards dealt first, and `victoryBackdrop` the print of the finale and the end screen. Every stage but the last must name a `rewards` row; the last row's `reward` is used only once another row follows it. `loadData` reads the first eight tables; Wing reads `strings` for `wing.text` and `credits` for its credits panel, which names the AI and invites the creator to put their own name.

| `tuning.json` key | Label | Value | Range |
| --- | --- | ---: | --- |
| `playerHp` | 阿照生命 (Azhao's HP) | 48 | 24–72 |
| `energyCap` | 单色能量上限 (energy cap per colour) | 9 | 5–15 |
| `swapsPerTurn` | 每回合换珠次数 (swaps per turn) | 2 | 1–4 |
| `castsPerTurn` | 每回合出牌张数 (casts per turn) | 2 | 1–4 |

**Where the data comes from.** `loadData(wing)` takes each table through `wing.table` and each parameter through `wing.tune`, rounded down and at least 1, so in Wing the game plays what `tables.json` and `tuning.json` hold. `src/bundled-defaults.ts` lets the rules load without Wing (`data.ts` calls `loadData()` once on import) and fills in columns an older row lacks, matched by `id`. The tests load `tables.json` and `tuning.json` themselves through `tests/project-data.ts` (`loadProjectData`), so the game and the tests read the same files. The first test of `tests/content.test.ts` asserts that the bundled copy equals both files, so a change to either is copied into `src/bundled-defaults.ts` in the same edit, and the test reports any difference.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en` for the current language, filling placeholders such as `{n}`; an unknown id shows as itself. Content names and descriptions sit on their own rows (`zh`/`en`, `descZh`/`descEn`, `markZh`/`markEn`, `shapeZh`/`shapeEn`, `hintZh`/`hintEn`), bond names included, chosen by `wing.language`. English names use Georgia, amounts and Chinese the face the player's device has (`lettering` in `interface.ts`), and long lines are scaled to fit. `release.json` carries the store text in both languages.

## How to

**Add a pause shortcut.** Follow `onEscape` in `src/main.ts` and remove the key listener through `wing.scenes.scope`. In battle, choose *Save & return*, then *Continue*. With the board clear of pop-ups, press Esc once to open the menu and once more to close it.

### Add a card

1. Add a row to `cards` in `tables.json` with every column; pick `tag` by element (`ember` fire, `shield` earth, `sword` metal, `tide` water, `bud` wood) so the bonds apply, and set `slot` to `card-<id>`.
2. Bring it into play through `starter`, a gatekeeper's `deck` and `priority`, a `rewards` row, or an element's `dropCard`.
3. Add `assets/card-<id>.png` and a `sprite2d` slot `card-<id>` in `wing.game.json`.
4. Effects are the columns `resolveHits` understands; a new kind of effect is new code in `src/techniques.ts`.
5. Copy the row into `src/bundled-defaults.ts` (`tests/content.test.ts` checks the copy), add a case to the first test of `tests/techniques.test.ts`, and run all tests, balance included.

### Add a stage and its gatekeeper

1. For a new gatekeeper add an `actors` row (`id`, `zh`, `en`, `elem`, `slot` `actor-<id>`) and a `foes` row with the same `id` (`hp`, `deck`, `combo`, `priority`).
2. Append a `stages` row: `foe`, `backdrop`, `board` (64 numbers 0–4; `playableBoard` reshuffles one with a ready line or no legal move), `heroX`, `heroY`, `foeX`, `foeY`, `music`, `entryVoice`, `entryLine`, `openingHand` (may be empty), `victoryBackdrop` and `reward`. Rows play in order and the last is the final gate. The current last row already names `gate-gift`, so it gives a reward once yours follows it.
3. Declare what the row names in `wing.game.json` (the `bg-<id>` backdrop, the `actor-<id>` `spine2d` slot, a `theme-<music>` `audio_bgm` slot with its WAV in `assets/`, the `voice-…` slot) and add the `entryLine` row to `strings`.
4. No code changes: lamps, rewards, finale, end screen and tests follow the row count (`stageCount`, `isFinalStage`), and `tests/content.test.ts` plays an appended stage. Until its actor slot holds a picture, a new gatekeeper is drawn with the Smith's woodcut parts, and the first-technique lines in `Arena.cast` exist only for the three bundled gatekeepers.
5. Copy the new rows into `src/bundled-defaults.ts` (`tests/content.test.ts` checks the copy), run the tests, and compare the balance figures with `design.md`'s targets, which were set for three gates.

### Change a balance number and check it

1. Change the value in `tuning.json` (within its range) or the cell in `tables.json`; the game in Wing and the tests both read it. Make the same change in `src/bundled-defaults.ts`, which `tests/content.test.ts` compares with both files.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, `node --test tests/*.test.ts` on a Node that runs TypeScript directly, such as Node 24.
3. Read the `balance {...}` line the balance test prints, and its assertions (see *Quality it meets*); its caps come from `tuning`. The rule tests take hit points and the tuned limits from the data, and `tests/cards.test.ts` and `tests/intent.test.ts` also read the card numbers they check, so these follow such changes. The worked examples that match `design.md` keep their card numbers written out, such as the fifteen printed effects in `tests/techniques.test.ts`, the bond costs and 8 + 4 in `tests/bonds.test.ts` and the 9 and 14 in `tests/elements.test.ts`; a deliberate change to a card updates them and the 验收 section of `design.md`.

### Change a bond

1. In `bonds`, `discount` sets Blade and Ward's saving and `firstHitBonus` Chain's extra first-hit damage; `from` and `to` name the card tags that open and complete each bond.
2. The rules (`bondWindow`, `cardCost`, `quote`, `resolveHits`) and the words (`factors`, `bondHint`) read these columns; `hintZh` and `hintEn` show the numbers through `{discount}` and `{firstHitBonus}`.
3. The self-play in `src/policy.ts` and the metal-shortage line in `Arena.updateHud` still name the tags `shield`, `sword`, `tide` and `ember`; change them too if a bond takes other tags.
4. Copy the change into `src/bundled-defaults.ts`, then update `tests/bonds.test.ts`, which writes today's 1 metal and 8 + 4 out, and run the balance test.

### Replace a picture or a sound

1. Find the slot in `wing.game.json`: pictures are `sprite2d`, characters `spine2d`. Wing writes `slots.json`, the list its asset panel and exporter read, from these declarations. The tables name the pictures they use (`elements.slot`, `cards.slot`, `bonds.slot`, `actors.slot`, `stages.backdrop`, `stages.victoryBackdrop`).
2. Put a new file into the slot in Wing's asset panel, or overwrite `assets/<id>.png` under the same name: `Gallery` asks `wing.asset(id)` first and falls back to that file. In battle a backdrop spans the window, 113 units high and up to 233 on a tall phone; the reward and end screens crop it to 450×286 and enlarge it on a tall screen; the finale crops it to 470×300. Beads are drawn at 40×40, cards at up to 106×106.
3. While an actor slot holds its bundled 450×408 print, the game shows a jointed woodcut rig instead, built from the `actor-joints` atlas (256-pixel tiles, four to a row) and the print's hem. Any other file in the slot (an illustration, a sheet, a Spine skeleton) shows in its place, and `wing.act` passes it `attack`, `block`, `hurt`, `die` and `cheer`.
4. Effects are synthesized from the `sounds` recipes in `src/sound.ts`; a file in an `audio_sfx` slot such as `sfx-hit` replaces the sounds its `sounds` list names.
5. `theme-hearth`, `theme-stone`, `theme-tide`, `theme-choice`, `theme-home` and `theme-ash` hold the WAVs in `assets/`; `startScore` plays the slot's file, then the bundled one. Decode failures leave effects available. A file in `theme-bgm` replaces the whole score.
6. The eight `voice-…` slots hold no file yet: with one, `speak` plays it and lowers the music; without, the line shows as a subtitle.

### Add a line of text in both languages

1. Add `{ "id": "…", "zh": "…", "en": "…" }` to `strings` in `tables.json`, with placeholders such as `{n}`.
2. Show it with `w.text('…', {n: 3})`.
3. Text that belongs to a content row goes on that row as `zh`/`en` columns, chosen by `w.language` as `getName` in `battle.ts` and `LanternPage.name` in `screens.ts` do.
4. A spoken line pairs a `line…` string with a `voice-…` slot; a gate's entrance names both in its `stages` row (`entryLine`, `entryVoice`).

### Change the wow show

1. `generationCue` and `glowOpacity` in `src/light-cue.ts`: 1.04 s for the rings, `glowSeconds` 0.32 and a peak of 0.14 for the glow. `tests/five-lights.test.ts` pins these values; change it with them.
2. `FiveLights.generation`: ring radius 122, 0.12 s between rings, a camera push of 0.049.
3. `FiveLights.lastGate`: 1.24 s and the river band; the lamp positions in `arrivalLights` (`[x, y, radius, waterline]` on the 470×300 print, to move with a new `victoryBackdrop`); the 0.53 factor in `Arena.update`.
4. When it fires: `generationFrom` (from `castCard`) for the rings, `lastGateCue` for the finale; `tests/five-lights.test.ts` checks both. They are played by `showLink` and the `finale` case of `effect`. The chime: `generation` in `sounds` and its entry in `cueMix`.
5. Keep the `FiveLights.cue` values distinct, since `plan.json` checks that `lightCue` changes, and keep the reduced-motion path.

### Add a moment to the analytics

1. Pick where the fact is settled: after a rule call returns in `Arena.cast` or `Arena.action`, or after `claimReward` in `rewardPage`. Track from the scenes; the rules modules stay free of Wing so the tests can load them.
2. Call `w.commercial.track('event_name', {...})` like the existing calls (listed below); gate moments reuse `levelStats()` (`runId`, `level`, `turns`, `seconds`, `score`).
3. On Wing's stage moments go to the studio only. An exported game sends them in batches when `release.json` has an `analyticsUrl`, set in Wing's publish panel (this template has none), keeping up to 20 plain values per moment.

## Quality it meets

**Rule tests.** `tests/` holds 17 test files with 74 tests and two helpers, `tests/project-data.ts` (loads the project's tables) and `tests/journey-fixture.ts`; they import only rules modules and local helpers.

| File | Tests | Covers |
| --- | ---: | --- |
| `tests/balance.test.ts` | 1 | twelve seeded journeys (below) |
| `tests/battle-preview.test.ts` | 7 | First clears, charging an unaffordable card, water targets, lethal hits, previews for all 15 cards and drag reversals |
| `tests/board.test.ts` | 4 | the opening fire swap (fire 1 → 4), illegal swaps change nothing, a cross of five pays once, 100 seeds reshuffle to a playable board |
| `tests/bonds.test.ts` | 9 | Blade and Ward on all nine pairs and its 1-metal floor, Chain only after a second batch (8 + 4), forecasts equal casts, bonds end with the turn, a version-2 save |
| `tests/cards.test.ts` | 4 | Spark pays only its own element and hits the Smith for ×1.25, shared cast limit, ward expiry, piles kept whole, reshuffles only on a deal |
| `tests/content.test.ts` | 3 | the bundled copy equals `tables.json` and `tuning.json`; an appended fourth stage plays through with its board, opening hand and gatekeeper; a changed `dropCard` and changed tuning take effect |
| `tests/drops.test.ts` | 5 | the sixth bead's card, two drops in one move, the reserve of a full hand, temporary cards never enter the deck or fill a promise, a version-1 save |
| `tests/elements.test.ts` | 5 | all 25 overcoming and 25 generation pairs, 9 and 14 for Rampart then Shears, overcoming never moves the board or the random streams |
| `tests/five-lights.test.ts` | 4 | the finale lights only when the last stage is won, not on earlier wins or a loss to a counter; which casts raise the rings; the reduced-motion glow's 0.32 s curve |
| `tests/intent.test.ts` | 3 | the foe's hand dealt once, promises paid in order or dropped, one rule for both sides |
| `tests/journey.test.ts` | 4 | each stage's gatekeeper, board, first move and rewards as the tables give them, intent planning, the final hit and a loss at gate 2, a version-3 save |
| `tests/lanterns.test.ts` | 4 | when each wick lights after a match, cells shared by two lines lit once, at most ten flights, where a cast leaves the hand |
| `tests/legacy.test.ts` | 3 | all nine legacy pairs, a pick taken once with 8 HP healed, a reproducible fair pick |
| `tests/original-print.test.ts` | 4 | the fitted details appear only over the original pictures: replaced, late, missing and animated art stays as it is |
| `tests/record.test.ts` | 2 | Continue reproduces refills, piles and decisions; whole runs with a save round trip after every action |
| `tests/techniques.test.ts` | 7 | the fifteen printed effects, preview equal to result, crits and counters, a double knockout goes to the defender, chill, growth, water targets |
| `tests/tutorial.test.ts` | 5 | the opening guide and what it points to after other moves, on the foe's turn and on a changed board |

**Balance test.** `tests/balance.test.ts` plays seeds 1–12 through every stage with `chooseAction` for both sides and `chooseReward` for the picks. After every action it checks energy within `tuning.energyCap`, allowances within the tuned limits, a hand of at most 6, piles that add up to the deck, drop pips and drops that match the beads cleared, and energy gained plus overflow equal to the beads the player cleared. `design.md` records the figures it prints.

| Target (`design.md`, 验收) | Asserted | Printed at this revision |
| --- | --- | --- |
| Every run ends | within 100 player turns | 12 of 12 |
| First gate | at least 9 of 12 won, median 2–8 turns | 12 won, median 3 |
| Wins | 5–9 of 12 for the player | 8, gatekeepers 4 |
| Winning run | median 10–24 player turns | 11.5 |
| Length | 2.7–6.3 min at 15 s a turn and 8 s a pick | 3.14 |
| Income | 4–15 energy per player turn with a swap | 13.21 |
| A win | every stage cleared, one legacy per reward | final deck 12 in every run |

It also prints 218 temporary cards for the player and 130 points of overflow.

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (82 rows), `zh`/`en` on content rows, `release.json`; the language in Wing's settings |
| Title | *Begin* or *Continue* as the primary button, *New run* behind a confirmation, *Settings* and *Credits* below the main button |
| Pause | `pauseButton` in `wingPlay`, Esc and Start in battle, reward and end, *Save & return* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 4, migrations from 1–3, a save after every settled swap, cast, turn and pick |
| Interface | `lanternTheme` through `wing.ui.theme`, one primary `wing.ui.button` per screen, disabled buttons that say why |
| Phone | swipe or two taps, buttons at least 56 units tall (64 for the primary; 44 while the first-turn hint line shows), arena and page captions at least 16 units; `fit: 'expand'` fills a tall screen, with words and buttons clear of the notch and the home bar |
| New player | the first-turn swap hint line (`game.hints`), the `openingGuide` arrow and lines at the first gate, the guiding primary button, teaching seed 3 for a first run, cost, shortage, bond and generation lines |
| Music and sounds | six themes, 22 synthesized effects with a priority mix, eight voice slots with subtitles |
| Calm | no shakes or hit-stops, the glow instead of the show, still backdrops; the engine keeps flashes faint |
| Credits | the `credits` table names the AI and leaves a line for the creator's name |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Details | Where |
| --- | --- | --- | --- |
| `level_start` | first action at a gate | `levelStats()` | `Arena.startLevel` |
| `level_win`, `level_lose` | a card decides a gate | `levelStats()` | `Arena.cast` |
| `bond_triggered` | a bond applies | plus `actor`, `card`, `bond` | `Arena.cast` |
| `element_generation` | a card follows its generating element | plus `actor`, `card`, `from`, `to`, `damageBoost` | `Arena.cast` |
| `legacy_selected` | a legacy is taken | `runId`, `level`, `card` | `rewardPage` |

## New engine features in use

Each of these can be seen in the game, and each can be taken over on its own.

- **The whole screen**: `fit: 'expand'` in `main.ts` leaves no black bars on a tall phone, and `scenes/stand.ts` gives seven tenths of the extra height to the duel and the rest to the buttons; `duelGrowth` is the most the duel grows by, and what `arrange` places is placed again when the phone turns or the window changes.
- **Scenery beside the column**: `scenes/surround.ts` shows the gate's own picture on both sides of the 450-unit board, blurred with the `blurRadius` of `renderEffect` so that it stays in the background; it takes a whole number from 0 to 8, and less is sharper.
- **A blurred scene behind a window**: `scenes/depth.ts` puts the scene out of focus while the deck, a menu or a question is open, on the title page as well; `softness` sets how far. The scene's own glows rest meanwhile, because an effect within an effect needs the memory of one more screen.
- **Game art as interface skins**: the three legacies and the *Run deck* window are made with `createSkinUi` (`scenes/lantern-ui.ts`, `scenes/deck-book.ts`). Picture names are asset slots, so new art is a new skin; `slices` stretches the gilt edge of the board tray to a window of any size, and the list makes only the rows in view. Row heights and margins are in `legacyRow` and `deckRow`.
- **Coloured amounts in a sentence**: `tint` in `scenes/tinted-words.ts` splits a description into `textRuns`: amounts are gold, elements have their colour from the `elements` table. Another word to bring out is one more line in `kinds`; the sentences in the tables stay as they are. The line under the board changes several times a second and uses `tintBriefly`: the engine draws a picture for every stretch, so there a word and its amount are one stretch, and fewer are drawn.
- **Outlined words on the picture**: titles, amounts and damage use the `stroke` of `game.text` and stay readable on a bright scene. `rim` in `scenes/lights.ts` takes the width from the size of the letters: a larger `share` is thicker, and the result stays a multiple of 0.25, as some fractions keep the words from being drawn.
- **One clean light**: `glowDisc` and `glint` in `scenes/lights.ts` draw the lamps, the furnace and the ring of five with radial gradients instead of many faint circles; `strength` sets how bright, and the radius may be anything.
- **Lights by the dozen**: the lights of a chain, a cast and a hit are a `paintedLight` of the same file, a picture of 64 × 64 dots painted in code and handed to `game.browser.textureFromPixels`, so no art file is needed. Each is two triangles where a gradient takes 176, and a dozen in the air cost little; `fade` and `heart` are the two formulas for how dense it is, and beads cleared in a row share one, stretched to their length.
- **Amounts that never cover each other**: when several jump out of one portrait, `say` in `scenes/battle.ts` lifts the earlier ones above the new one and lets the oldest go where the sky ends; `rise` of `sayAmount` is how high one floats, `seconds` how long it stays and `room` how far to the left and right it may reach.
- **Words and lights that come back are not drawn again**: the hand is laid out anew on every move, and the words of a chain or an advantage and the light of cleared beads return again and again. `Shelf` in `scenes/shelf.ts` keeps what was taken down hidden on the stage and hands it out when the same is needed; the engine keeps the words of a hidden `game.text` drawn, so a card that stood there before has its name at once and a frame costs less. The `room` of `Shelf` is the most it keeps. Amounts such as energy and shield use `retainLastText` of `game.text`: the old number stays until the new one is drawn, so nothing blinks.
- **A glow on what is chosen**: the `glow` of `renderEffect` marks the card about to be cast and the legacy about to be taken; `blur` is how wide it is and `strength` how dense. One card glows at a time, because an installed phone game draws at most 8 such effects in a frame; without it the outline still shows the choice.
- **Round is round**: the gate marks and the focus frame of the ending get `graphics.smoothing` from `fine` in `scenes/pen.ts`; `edge` is how wide an edge fades, and half a unit is about one pixel of a phone. A smooth edge has four times the triangles, and they are sent again in every frame in which anything moves, so the duel goes without.
- **A bar that is drawn once**: `scenes/gauge.ts` draws the rounded gradient bar once, and a hit only moves its `clipRect`; the golden part is what the chosen card will take.

With `game.reducedMotion` on, these lights, flights and bounces are left out or weaker, and windows only fade.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay` (`@egret/wing/runtime`) | stage, filling the screen, placing again in `arrange`, background, pause button, `setup`, `update` | `main.ts` |
| `wing.scenes` | the four screens, `front` on the title | `screens.ts`, `battle.ts`, `main.ts` |
| `wing.table`, `wing.tune` | tables and tuning | `data.ts` |
| `wing.text`, `wing.language` | two languages | scenes, `main.ts` |
| `wing.progress` | versioned saves | `main.ts`, `stage.ts`, `battle.ts`, `screens.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast` | tokens, buttons by role, reasons | `main.ts`, `battle.ts`, `screens.ts` |
| `wing.pause`, `wing.settings`, `wing.credits` | pause menu, settings, volumes, credits | `main.ts`, `sound.ts` |
| `wing.slot2d`, `wing.act` | replaceable characters and their actions | `actors.ts` |
| `wing.asset`, `wing.say` | slot files, voice lines | `board-view.ts`, `actors.ts`, `sound.ts` |
| `wing.juice.popup`, `wing.emitEvent` | floating numbers; hit, miss, milestone, win, fail | `battle.ts`, `screens.ts` |
| `wing.commercial.track` | analytics | `battle.ts`, `screens.ts` |
| `wing.tag`, `wing.state` | named cards, rows, buttons; values for playtests | `battle.ts`, `screens.ts`, `main.ts` |
| `wing.autoplay` | Wing playing by itself | `autoplay.ts`, `main.ts`, `stage.ts`, `battle.ts` |
| `game.show`, `game.confirm` | Wing's menus and the restart question in the game's layout | `interface.ts`, `battle.ts` |
| `game.sprite`, `rect`, `circle`, `text`, `onTap`, `image`, Graphics | drawing and taps | scenes |
| `Bitmap` (`textureLease`, `sourceRect`), `clipRect` | shared pictures, atlas tiles, crops | `board-view.ts`, `actors.ts`, `bridge-light.ts`, `five-lights.ts` |
| `game.browser.textureFromPixels`, `createSharedMaterial2D` | small lights painted in code that brighten what is under them | `lights.ts` |
| `createSkinUi` (`@egret/2d`) | the reward cards, the deck window, coloured words in battle | `lantern-ui.ts`, `deck-book.ts`, `battle.ts` |
| `renderEffect`, `graphics.smoothing`, gradient fills | blur, glow, smooth edges, lights | `depth.ts`, `surround.ts`, `pen.ts`, `lights.ts` |
| `game.tween`, `after`, `burst`, `shake`, `hitStop`, `flash` | motion and feedback | `battle.ts`, `board-view.ts`, `screens.ts` |
| `createCamera2D` (`@egret/2d`) | the push-in | `five-lights.ts` |
| `game.reducedMotion`, `game.timeScale` | calm play, fast demo | scenes, `autoplay.ts`, `battle.ts` |
| `game.keys`, `game.pointer`, `game.hints` | input; the first-turn swap hint | `battle.ts`, `screens.ts` |
| `game.sfx`, `game.music` | effects and music settings | `sound.ts` |
| `game.random`, `game.scope.use`, `wing.scenes.scope.use` | seeds, game and scene cleanup | `screens.ts`, `battle.ts`, `main.ts`, `interface.ts`, `sound.ts`, `five-lights.ts` |

## How it was made

The first edition used Egret 7.0.6. The original brief and milestones remain in wing.project.json and plan.json. The 7.2.0 edition combines new illustrations made with OpenAI image generation and programmatically drawn interface elements and effects. Template code, illustrations and arrangements are provided under Apache-2.0.
