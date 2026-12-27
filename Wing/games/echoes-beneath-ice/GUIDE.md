# Echoes Beneath the Ice · Egret Wing template

## The step after a parry

Press Guard just before the first sweep and hold through contact. Look at the ice beneath the fighters. Amber chevrons mark the gap. Step toward the keeper until the marks close into a diamond, then tap Light. On the default keyboard the opening sequence is L, D, J. With touch, hold Guard until the parry, move toward the keeper with the stick and tap Light. The cue uses the active sword form, motion on the ice and the hit window. It accepts no input on your behalf.

Tan She’s travelling cape and the first keeper’s woven brim are built in `src/models.ts`. Check their silhouettes from the starting camera and during the parry before changing a costume.

Echoes Beneath the Ice (冰下还声) is a landscape 3D lock-on action duel. The wandering swordsman Tan She crosses a frozen lake and the temple on its island to bring back the six tolls of a silent bell: at each of six shores he fights one keeper spirit, locked on, with light and heavy combos, a dodge with invulnerability frames, a guard whose fresh press just before contact is a perfect parry, and stamina paying for all of it. Parries and heavy strikes fill the keeper's posture until it breaks and an execution cuts the rest of the phase away; hits and parries fill qi for the special art, Crossing Note. Every keeper has two phases sharing one life bar notched at half: when the first is spent the lake's ice breaks, the keeper sinks and rises again with a signature move, and waves start running across the broken ice. After each win the swordsman learns one of three sword forms that change a combo node or the parry. Counted from the files: 6 shores and 6 keepers, each with 6 basic moves in the 6 telegraphed families (sweep, thrust, leap, charge, shot and grab) and one multi-beat signature move (42 boss moves, 12 phases), 6 phase-two floods in 5 shapes, 6 combo nodes plus Crossing Note and the Restore the Echo execution (8 player moves), 18 sword forms offered 3 at a time, 6 instrument echoes, 18 content tables, 15 sliders, 20 model slots (7 articulated characters, 11 scenery and ice slots, 2 optional costumes), 44 picture slots including 7 character sheets, 46 synthesized sounds, 5 scores, 2 voice lines, 133 interface strings in two languages, and the 14 systems of `plan.json`. The stage is 960×540 landscape and plays with keyboard and mouse, gamepad and touch (a stick and four keys).

## The wow moment

The brief in `wing.project.json` names three moments and asks for all of them to be seen in the demo: on a perfect parry time nearly stops, the blade draws a glowing arc on the ice and the ice cracks open underfoot; when a boss enters its second phase the whole sheet of lake ice shatters, the water churns and the boss rises again from below; and on an execution the camera swings round to the side, depth of field blurs the background, and after one cut the ice shards drift slowly down through the light.

- **The parry.** A guard pressed anew within the last 8 frames before a blockable hit lands is a perfect parry: no damage and no stamina, 32 posture to the keeper, its move stopped for 32 frames and a 32-frame riposte window. The game's time drops to 0.06× for 0.22 s of real time. Copper stars burst from the point where the two blades meet, a teal-white arc 2.8 m long is painted along the ice from the swordsman's planted foot, and three jagged cracks with bright ice lips open out from under it and stay for 1.65 s.
- **The broken lake.** Whatever blow takes the keeper to half its life stops exactly there. For 96 frames (1.6 s) the duel stands still while every ice plate of the arena breaks along prepared seams and drifts apart, a cracking web flashes across the lake, splinters fly, a ring-shaped wall of water rises round the keeper, the keeper sinks out of sight, and the waves roll over the plates' edges; then it rises from the water with its wet shoulders first, the music changes to the faster second-phase score, and the plates freeze together again with new teal ice in the cracks.
- **The execution.** With the keeper's posture broken and the swordsman within 2.7 m, heavy starts the Restore the Echo execution. The camera leaves the lock-on view and swings round to the side of the line between the two fighters that has fewer things in the way, pushing in to about 4 m; depth of field keeps the blade's edge sharp and blurs the rest. The cut lands once, on frame 31, and 96 thin pieces of ice fly from it, turn and drift down through the warm lamplight over the next second.

| Piece | Where and when |
| --- | --- |
| The parry window | `heroIntent` (`src/swordplay.ts:133–140`) records `parryPressedFrame` only for a new press on a frame when guarding is possible. `strikeHero` (`swordplay.ts:207–249`) judges a melee hit or a shot in the order invulnerability, perfect parry, guard, damage: a front hit of a blockable move with the guard pressed fewer than `parryWindow` (8) frames ago goes to `openRiposte` |
| The rule effect | `openRiposte` (`src/posture.ts:43–53`) counts `perfectParries`, stores `riposteDamage` (4, plus Returning Reed's 6) as `riposteBonusDamage` until `riposteUntil` (`riposteWindow` 32, plus Folded Echo's 12), refunds Gather Glaze's stamina, sets the keeper `parried` and adds `parryPosture` (32), which may break it. `recoverPosture` (`posture.ts:56–72`) holds the keeper for `parryStun` frames. The first light strike in the window takes the bonus (`takeRiposte`, `drawSword` in `swordplay.ts:27–49`); `collectQi` (`src/qi.ts:13–35`) adds `parryQi` (20, plus Open Resonance's 9) |
| Near-frozen time | In `src/scenes/arena.ts:110–115` a `parry` event sets `g.timeScale` to the slider `parryTimeScale` (0.06) and holds it for `parryHoldSeconds` (0.22 s) of real time (`:92–95`), so the rules keep stepping, about one step every 0.28 s. The blade trails and the water advance at the same rate (`src/world.ts`) and the swordsman holds the `bind` pose (`world.ts`) |
| Sparks | `riposteIce` (`src/riposteIce.ts`): `start` (`:71–85`) places a `ParticleEmitter3D` of 24 additive copper sparks (`:52–55`), an eleven-point copper star (`:56–63`) and a warm lamp (`:64`) at the blade contact that `bladeContact` (`world.ts`) finds between the two rigs' blade segments; sparks run at 0.4× while the hold lasts (`:111`) |
| The arc and the cracks | `world.ts` starts the stroke at `plantedSole`, an anchor on the left shin in `src/rig.ts`. `riposteIce.ts` draws the arc over `parryHoldSeconds`. Each of the three cracks has a dark split, blue walls and a pale rim. They open over 0.5 s and fade by `fractureTime` (1.65 s). The ink stays out of the reflection. |
| Sound and events | `combatSound` (`src/audio.ts:46–63`) plays `parry`; `arena.ts:130–133` adds `fracture` and sends a `hit` event with the keeper's posture |
| The half-life latch | `strikeKeeper` (`swordplay.ts:168–201`) never takes the keeper below `round(maxBossHp × hpFraction)` (`hpFraction` 0.5 in phase one, 0 in phase two of `bossPhases`), and a phase-one execution cuts exactly to it (`src/execution.ts:45–60`). `touchMidpoint` (`src/phase.ts:62–96`) then sets `bossPhase` 2 and `bossStage` `submerged`, clears posture, shots, the riposte, the sword path and the guard, sets `resumePoint` to `submerged/<boss>` and emits `phaseBreak` |
| The 96 frames | While `submerged`, `step` (`src/rules.ts:25–28`) only calls `advanceSubmersion` (`phase.ts:99–118`): the frame counter, stamina, cooldowns and attacks stand still. At `transitionFrames` (96) both fighters return to the arena's start points, the keeper waits its `thinkFrames`, the first wave is held off for the flood's `safeFrames` (60), and `phaseRise` is emitted. `lakeFrame` (`phase.ts:11–14`) maps the progress onto the 96-frame storyboard every view reads |
| The ice | `splitLake` in `src/splitLake.ts` cuts the lake into `ice-plate` pieces using the seeds in `arenas.icePlates`. The plates tip and separate, the seams flash and the nearest pieces sink under the keeper. A broken floe carries Tan She until the gaps refreeze. Wave amplitude starts at 0.029 m, gains 0.062 m as the ice opens and rises briefly with the heave. |
| The churning water | `surgingWaters` (`src/surgingWater.ts:95–164`): 26 flying ice splinters (`iceSplinters`, `:73–93`), a ragged ring wall of water round the keeper and a second wave spreading outwards (`:107–128`), and 30 droplets burst as the keeper breaks the surface on storyboard frame 58 (`:129–131`) |
| The keeper sinks and rises | `world.ts` uses `keeperImmersion` from `phase.ts` to lower and hide the keeper. `sinkReed` gives way to `waterRise` on storyboard frame 57. The keeper keeps a wet sheen in phase two. Tan She balances on the floe (`iceBalance`) as both return to their starting points. The camera pulls back unless reduced motion is on. |
| Music and shake | `phaseBreak` plays `collapse` and shakes the screen by `lakeBreakShake` for `lakeShakeSeconds` (`world.ts`); `phaseRise` plays `rise`, the keeper's `wing.act(… 'idle')` and the `flood-bgm` score (`arena.ts:137–141`); both save the journey |
| The break and its window | `addPosture` (`posture.ts:14–22`) breaks the keeper at its `posture` limit; `recoverPosture` keeps it kneeling for `breakWindow` (150) frames and then stands it up at 40% (`standPostureFactor`) |
| Starting the execution | `canExecute` (`execution.ts:7–10`): broken, no sword in progress, idle or guarding, within `executionRange` (the `range` of the `execution` row of `playerMoves`, 2.7 m). `heroIntent` tries `startExecution` (`execution.ts:12–30`) before anything else on heavy (`swordplay.ts:88`, `:130`); it sets `bossStage` `execution` and `resumePoint` `execution/<boss>` |
| The single cut | `step` hands every frame to `advanceExecution` (`rules.ts:17–24`; `execution.ts:45–60`): on `executionContact` (windup + 1, frame 31) it removes the life down to the phase's floor once and adds it to `executionDamage`; on `executionFrames` (87) it ends with `executeEnd`, and the rules go on to the phase change or the reward. `cutFrame` (`execution.ts:33–37`) maps any timing in the table onto the art's storyboard, whose cut is on frame 31 |
| The side shot | `executionView` (`src/executionView.ts:28–92`): it chooses the side of the fighters' line whose arc of travel stays clearest of the scenery's obstacles (`:35–53`), orbits there over 26 frames, pushes in to `max(4.05, 3.48 + 0.48 × gap)` m and opens the field of view from 45° to 48.5° (`:54–63`); after frame 75 it hands back to the lock-on camera, except after a fatal cut, when it holds (`holdExecutionFall`, `execution.ts:40–43`) |
| Depth of field | `executionView.ts:64–69` turns on the renderer's `dof`, focused halfway between the fighters' centre and the blade edge's depth along the view (`bladeContact`, `world.ts`), with a range that covers both, and a blur of `cutFocusRadius` (5.8 px); `finish` restores the earlier settings |
| The shards | `executionView.ts:77–91`: one `InstancedMesh3D` of 96 faceted shards from frame 31 to 87, thrown out from the keeper and falling, turning and fluttering; a copper-white slash of ice ink crosses the chest on frames 28–42 (`:70–76`). The swordsman lunges in (`world.ts`) through `drawSword` and `finishCut`; the keeper kneels and then plays `severed` (`world.ts`) |
| Sound and events | `execution` plays `execute`, `executeHit` plays `snow` (`audio.ts:57–63`); both save and send a `hit` event (`arena.ts:134`) |
| Reported | `perfectParries`, `riposteBonusDamage`, `bossPosture`, `bossStage`, `bossPhase`, `phaseFrame`, `executionDamage`, `executionFrame` and `resumePoint` through `wing.state` (`report` in `src/state.ts:119–133`) |

**Reduced motion.** Wing's *Reduce shaking and flashes* (`wing.settings.values.calm`) and the system preference (`game.reducedMotion`) each enable this mode. Parry marks appear at once with softer highlights. Sparks, the copper star, the parry lamp, blade trails, hit stops, shakes and white hit flashes are suppressed. The reeds stand still, the camera skips its pullback and the ice plates move less. The heave adds up to 0.08 m of wave amplitude instead of 0.36 m. The water wall is lower and no longer spins, splinters disappear and 8 droplets replace 30. Executions use a fixed side shot, 28 shards and at most 2.6 px of blur. Bloom drops to 42% and the keeper's leap to 0.38 m. Rules, rewards and input windows stay the same.

**In the demo.** When Wing plays by itself (`wing.autoplay`), the title starts a journey after `previewPageSeconds` (0.32 s) with seed 17 (`title` in `src/scenes/screens.ts`; `begin` in `src/journey.ts`). In the duel, `previewBattleClock` (`src/autoplay.ts:66–99`) runs real rule steps by the real seconds that pass, with the input of `previewInput` (`:115–161`), the same `CombatInput` a player sends. `previewRate` (`:34–52`) sets the speed: 64× (`previewCombatRate`) for ordinary exchanges; on the first shore 3× for the opening sweep and the first wave, 4× while qi is full and Crossing Note plays, 1× for the execution, and 1.8× for the sinking with 0.75× for the keeper breaking the surface; there the first parry holds for 0.22 s at 0.06× and later ones for `repeatParryHoldSeconds` (0.08 s); on later shores the sinking runs at 10×, and each beat of a signature is slowed until one has been seen to its last beat. From the third shore the demo waits at middle distance in phase two to watch the signature (`:118–140`). Hit stops play only on the first shore (`world.ts`). On each score page it selects a form with `autoForm` (`autoplay.ts:101–107`) and confirms it after 0.32 s; after the first form it opens the folio, and from then on the lake chart, where it presses *Cross to the next shore* (`chart`, `reward` and `folio` in `screens.ts`). Played by these rules, `tests/preview.test.ts` runs the whole journey, six form choices and five crossings included, in under 18 s of rules and pages at 6, 15 and 60 display frames a second (16.5, 14 and 12.73 s); rendering and loading come on top, and an earlier Wing run of the demo took about 27 s (see *Quality it meets*).

## Play and clone

At White Reed Wharf, drag across the open ice to turn the view. Tap *Step onto the ice* once. When the stick appears at the lower left, use it to close the gap with the Pole Mantle.

| Action | Keyboard and mouse | Gamepad | Touch |
| --- | --- | --- | --- |
| Walk, circle the keeper | WASD or the arrow keys | left stick | the stick at the bottom left (radius 39, dead zone 0.1) |
| Look around | drag the mouse on open ground | right stick | drag across the open centre |
| Light strike | J | X | *Light* |
| Heavy strike, execute | K | Y | *Heavy*; it shows the execute picture when an execution is open |
| Dodge | Space | B | *Dodge* |
| Guard, perfect parry | hold L; a fresh press just before contact parries | hold LB | hold *Guard* |
| Crossing Note at full qi | U | RB | swipe up 28 units from *Heavy* and release |
| Pause | Esc | Start | the button at the top right |
| Menus | ← → to choose, 1–3 to pick a fold, Enter to confirm, Esc to go back | d-pad, A, B | tap |

The look offset swings up to ±65° and the pitch between 12° and 34°; 0.8 s after the last drag the view returns towards the line between the fighters at 90° a second (`inputFeel`). Movement is taken relative to the camera's bearing (`moveFromCamera` in `src/actionBindings.ts:19–22`).

The title is the ferry landing: White Reed Wharf live, with Tan She and the Pole Mantle facing each other across the ice, or the shore the saved journey has reached. Its primary key is *Step onto the ice*, or *Continue journey* with a save; beside it are *Lake chart* and *Sword folds*, *Settings* and *Credits*, and *Start anew* behind a confirmation when a journey exists. A first step, strike, dodge or guard from the keyboard or a gamepad on the title also starts the journey and is handed to the swordsman as his first input (`begin` and `takeFirstInput` in `journey.ts`); on a touch screen *Step onto the ice* starts it, and a drag across the open ice turns the view. The touch stick and the four action keys belong to the duel: the title creates its controls with `front` (`createControls` in `controls.ts`), which neither shows nor takes them.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `action3d` skeleton (`skeleton` in `wing.project.json`), and with `"exampleOf": "action3d"` there Wing gives its agent this template's `src/`, `tests/`, both editions of the design, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from that skeleton and its brief reads closest to this game's kind. Two templates are examples of the `action3d` skeleton, and Wing chooses between them by the kinds it reads in the new game's brief (`classifyGenres`), taking the template whose own kinds come first in that list (`templateFit` and `copyTemplateExample` in Wing's `server/game-studio.mjs`). This template's own kinds are its `gameGenre`, `action-3d`, and the kinds its brief reads as: action, exploration and timing. Cloudlight Watch's are `tower-defence` and tower defence, RPG, exploration, action and platformer. So a brief whose first kind is timing (reactions, prediction, the right moment) reads this one, and a brief whose first kind is tower defence, RPG or platformer reads Cloudlight Watch. Action and exploration are kinds of both: when one of them comes first the two templates fit equally, and Wing then takes the first by id, Cloudlight Watch, as it does for a brief that shares no kind with either.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay3d` on 960×540, reaching to every edge of the window with `fit: 'expand'`, with a pause button at (910, 48); once: `loadData`, `reset`, `wing.progress.configure({version: SAVE_VERSION})`; then `wing.ui.theme(phoneTheme(…))`, `fitWingMenus`, `prepareAudio`, the screens and `title`. Every frame: `wing.scenes.step` and `wing.state` with `scene`, `report()`, `phase` and `outcome`; a language change reloads the current screen |
| `src/stage.ts` | `W`, `H` (960, 540) |
| `src/authored.ts` | `authored`: the published tables and slider defaults, from the export's inline boot payload, Wing's `boot.json` in its live stage, or `tables.json` and `tuning.json` under Node |
| `src/tuning.ts` | `tuneDefault`, `tune`: the sliders through `wing.tune`, with `tuning.json` as the fallback |
| `src/data.ts` | `catalog` (every table through `wing.table`, plus what is derived: each node's `nextLight`/`nextHeavy` from `after`, the execution's range, length and contact frame, the forms' `{value}`, each phase's move pool from `fromPhase`, each reward's forms and next boss); `loadData`, `offeredForms`, `sword`, `openingSword`, `enemyMove`, `phaseFor`, `windupFor`, `chargeBeatFrames`, `bossFor`, `arenaFor`, `floodForBoss`, `rewardFor` |
| `src/state.ts` | `GameState` (`fresh`), the one `state`, `SAVE_VERSION`, `reset`, `snapshot`, `restore` (with `validJourney` and `validCombat`), `report` |
| `src/duelInput.ts` | `CombatInput` (the intent of one step) and `CombatEvent` (what a step reports) |
| `src/rules.ts` | `step(state, input)`: the one 1/60 s entry of the rules |
| `src/footwork.ts` | `direction`, `moveHero`, `constrain` (circle, ellipse and rectangle arenas, the two bodies' overlap), `coastingPosition` |
| `src/swordplay.ts` | `heroIntent` (guard, dodge, sword paths, Crossing Note, execution priority), `drawSword`, `heroContact`, `strikeKeeper`, `strikeHero`, `invincible`, `breathe`, `canBlockAt`, `committedSwing`, `fighterYaw` |
| `src/posture.ts` | `addPosture`, `openRiposte`, `takeRiposte`, `closeRiposte`, `riposteFraction`, `recoverPosture`, `decayPosture` |
| `src/execution.ts` | `canExecute`, `startExecution`, `advanceExecution`, `cutFrame`, `holdExecutionFall` |
| `src/qi.ts` | `spendFullQi`, `collectQi` |
| `src/forms.ts` | `formValue` (the sum of the learned forms for one effect and node), `learnedEffect` |
| `src/keeper.ts` | The keepers: `advanceKeeper` (choosing a move, windup, active, recovery, beats), `insideKeeperStrike`, `keeperContact`, `keeperDamage`, `advanceShot`, `crossedRuler`, `cupLanding` |
| `src/phase.ts` | `touchMidpoint`, `advanceSubmersion`, `advanceFlood`, `floodFor`, `floodBounds`, `floodGeometry`, `floodPush`, `clearFlood`, `lakeFrame`, `keeperImmersion` |
| `src/campaign.ts` | `clearChapter`, `formChoices`, `chooseForm`, `enterNextDuel`, `retryDuel`, `beginPractice` |
| `src/journey.ts` | The way between screens and the saves: `go`, `enter`, `persist`, `begin`, `resume`, `retry`, `fightNext`, `learnAndSave`, `rewardCheckpoint`, `rewardPauseItems`, `duelPauseItems`, `readPage`, `noteFirstDefense`, `trackBattleResult`, `shoreCount` |
| `src/autoplay.ts` | `chooseInput` (the policy of the demo and the balance tests), `previewInput`, `previewRate`, `previewBattleClock`, `previewOutro`, `autoForm` |
| `src/actionBindings.ts` | `moveFromCamera`, `projectGuide`, `dodgePrompt`, `ultimateInput`, `formButtons`, `recoveryPrompt` |
| `src/duelGuide.ts` | `primaryAction` (the one action to light), `guidedStep` (the safe step), `guardCue`, `shotArrival`, `guideDevice`, `compactLandscape` |
| `src/controls.ts` | `createControls`: keys, gamepad, the touch stick and four keys, the look drag, held guard, the heavy-key swipe, the reasons a key cannot act, the lit primary; `watchPageInput` |
| `src/hud.ts` | `createHud`: the keeper's plate with its notched life bar and posture (labelled *Poise*), the swordsman's life, stamina and qi, the telegraph banner and its clock, the opportunity bar for the riposte, the break and the sinking, the wave cue, the teaching hints |
| `src/hudArt.ts` | `installArt`: a slot picture through `wing.asset`, or the bundled file `slotFile` names: `assets/<slot>.jpg` for the twelve JPEG slots (the five opaque pictures and the seven model sheets), `assets/<slot>.png` for the rest |
| `src/presentation.ts` | `Game`, `Wing`, `stageScale`, `words` (text with an outline), `counted` (words whose numbers stand out), `shade`, `backdrop` (a picture that covers the screen), `screenEdges`, `hold` and `onScreen` (places against the edges of the screen, again when the window changes), `command` (a themed `wing.ui.button` with the tap sound) |
| `src/interfaceLayout.ts` | `theme`, `phoneTheme` (minimum CSS sizes for the real screen), `duelButtonSize`, `shoreLabelWidth`, `wrapText` (line breaks for both languages) |
| `src/arenaLayout.ts` | `compactDuelLayout`: the HUD on a small landscape screen |
| `src/shellLayout.ts` | `fitWingMenus` (Wing's pause, settings and credits sheets and the confirmation laid out with the theme), `fitNativeButtons`, `choosingDeparture`, `frontRowY` |
| `src/audio.ts` | `prepareAudio`, `combatSound`, `playEcho`, `returnEchoes`, `score` |
| `src/world.ts` | `setupWorld`: an arena's 3D scene (look, shadows, post-processing, water, ice, scenery, the two fighters, trails, lights) and its `sync` every frame: positions, poses, `wing.act`, effects, the camera, reflections |
| `src/models.ts` | Tan She and the Pole Mantle, their bind positions (`pivots`, `polePivots`), shared `parentBone` hierarchy, `travellerHinges` and named parts in `carving` |
| `src/guardians.ts` | The five other keepers, their `skeletons` and extra `hinges`. The final shore's bell frame uses `hollowBell`. |
| `src/strands.ts` | `hangStrands`: ribbons, locks of hair and the cape. `models.ts` and `guardians.ts` write down their curves, widths and colours; this shapes them, skins them and moves them every frame. |
| `src/rig.ts` | `figureBones` and `makeFighter` build a `Bone3D` tree, group meshes by joint and surface, and attach the hand and foot anchors. `paintFigure` applies the character sheet to selected surfaces. |
| `src/travellerMotion.ts`, `src/guardianMotion.ts` | Strides and secondary motion, from a trailing sash to the rocking bell yoke |
| `src/shoreline.ts` | Dock, mooring post, bell hall, snowy rock banks, pines and flowering plums |
| `src/scenery.ts` | `landmarkModels` collects the nine landmarks. `shoreLayout` places them, lights the shore and animates the reed tips. Near posts fade and each tree hides with its bank to keep the duel visible. |
| `src/sightlines.ts` | `landingRadius`, `postObscuresDuel`, `postOpacity` |
| `src/lockCamera.ts` | `lockCamera` (the follow camera), `hallBearing`, `leapHeight` |
| `src/splitLake.ts` | `splitLake`: the ice plates, the broken floe, the refrozen ice, the web of seams |
| `src/surgingWater.ts` | `surgingWaters`: the wall of water, splinters, droplets, the flood marks and the running wave |
| `src/riposteIce.ts` | `riposteIce`: the parry's arc, cracks, sparks and light |
| `src/swordLight.ts` | `crossingNote` (Crossing Note's half-moon blade), `contactInk` (the fighters' contact shadows) |
| `src/executionView.ts` | `executionView`: the execution's camera, depth of field, slash and shards |
| `src/guardianSigns.ts` | `keeperSigns`: every move's danger edge and timing teeth on the ice, the charge's three marks, the flying shot and its trail, the signatures' marks |
| `src/lake.ts` | `winterAir` gives each shore its own palette from moonlight to dawn, with stars, mist, three mountain ranges and marks in the ice. |
| `src/lakeInk.ts` | `iceInk` (ribbons laid on the ice that reveal along their length), `dangerEdge`, `bow` |
| `src/woodcut.ts` | `printPlate` (the cut-print textures of ice, cloth, reed and mountain), `landscapePigment` (the mountains coloured from `lake-chart`), `groundPrintUVs` |
| `src/scenes/arena.ts` | Registers `arena`: the duel's fixed steps from an accumulator, the parry hold, events to sounds, analytics and saves, the reward save and its retry |
| `src/scenes/screens.ts` | Registers `title`, `chart`, `reward`, `folio` and `end` |
| `src/kit/model3d.ts` | Wing's modeling kit v4, including `defineModel`, the part builder, `worldLook` and sheet projection with `kind.paint` |

`game.mjs` only imports `src/main.ts`. `types/` holds the engine's declarations that `tsconfig.json` maps the imports to. Below, modules are named by path from `src/`.

**Screens.** Six: `title`, `arena`, `chart`, `reward`, `folio` and `end`. The title starts or continues the journey in `arena`, or opens the chart or the folio. A won duel saves the shore seal and opens `reward` (the three folds); confirming a form goes to `chart` (the lake chart, where *Cross to the next shore* enters the next `arena`), or to `end` after the sixth form. A lost duel goes to `end` as the sunken-ice page, where *Try the crossing again* restarts the shore. `end` is also the bell-listening page opened on the way, and the practice result. The pause menu offers *Save and return* (or *Leave practice* in practice) and *Lake chart*.

**State.** All data lives in `state`, one `GameState` (`fresh` in `state.ts:6–36`): the journey (`seed`, the random cursor `rng`, `chapterRng` and `chapterQi` for retries, `campaignStage` of `duel`, `reward`, `travel` or `ending`, `pendingReward`, `defeatedBossIds`, `learnedForms`, `practice`, the counters `defenseCount`, `perfectParries` and `executionDamage`, `totalFrames`) and the duel on the ice (both fighters' positions, velocities and headings, life, stamina, qi, the sword path and its buffer, guard and dodge timers, the keeper's stage, move, beat and aim, the flying shot, posture, the riposte, the phase, the flood, `outcome` and `resumePoint`). `journey.ts` saves `snapshot(state)` through `wing.progress` to the slot `auto` (version 1): at a new journey, at the start of each shore and each retry, after the reward and each form, at the first defence, the sinking, the rise, the execution, a win and a loss, and from the pause; practice is never saved over the journey. `restore` checks every field against a fresh state and the tables (`validJourney`, `validCombat`) and refuses a save that does not hold together, including one whose maxima no longer match the tables; the title then offers a new journey. `resume` returns to the duel, the score page, the chart or the ending from `campaignStage`.

**Rules and view.** Every input, the demo and the tests go through `step(state, input)` (`rules.ts:13–83`), one fixed tick of 1/60 s that returns the tick's `CombatEvent`s. In order: an execution or the sinking takes the whole tick; otherwise the frame advances, `heroIntent` acts on the input, `moveHero` moves, a parried or broken keeper recovers or `advanceKeeper` runs, both fighters' contacts are collected and then settled together (`strikeKeeper`, `strikeHero` for the melee and the shot), then floods, qi, stamina and posture decay, and finally a loss, the half-life latch or the win. `controls.take` turns keys, pad and touch into a `CombatInput` once per tick, the demo's `previewInput` returns the same, and the tests call `step` directly. `scenes/arena.ts` runs the ticks from an accumulator (`:96–116`) and turns their events into sound, analytics and saves; `world.ts` and the HUD only read the state and the events. The rule modules load no engine value (the engine is imported for its values only by `main.ts`, `world.ts`, `rig.ts` and the effect and scenery modules), so the tests import them directly.

**Interface.** `theme` in `interfaceLayout.ts` holds the tokens of the *Interface* section of `design.md`; `phoneTheme` raises them on a small screen so that captions stay at least 12 CSS pixels, body text 14, and touch targets 44, and `main.ts` passes the result to `wing.ui.theme`. `fitWingMenus` (`shellLayout.ts`) wraps `game.show` and `game.confirm` so that Wing's pause, settings and credits sheets and every confirmation are laid out across the lake in the theme.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xf3bc72` / `0x241a12` |
| `secondary` / `onSecondary` | `0x284356` / `0xf1f6f5` |
| `danger` / `onDanger` | `0x8b383c` / `0xfff6ed` |
| `surface` / `onSurface` / `muted` | `0x10232e` / `0xecf4f1` / `0xb3c7ca` |
| `font` | display 46, title 32, body 24, caption 21 |
| `radius`, `height` | 8; primary 92, secondary 76, text 76 |

Each screen has one primary action:

| Screen | Primary | Others |
| --- | --- | --- |
| Title (the landing) | *Step onto the ice*, or *Continue journey* with a save | *Lake chart*, *Sword folds*, *Settings*, *Credits*; *Start anew* with a save |
| Duel | the one key or the stick that `primaryAction` lights for the moment | the other keys, the look drag, *Pause* |
| Shore seal not saved | *Retry save & choose a form* | *Save and return* in the pause menu, which writes the seal first |
| Three folds | *Learn this form*, disabled until a fold is chosen (*Select a sword fold first*) | the three folds, *Back to shore* |
| Lake chart | *Cross to the next shore* on the way, otherwise *Return* | the six shores; *Back to shore* and *Sword folds* on the way |
| Folio | *Return* | *Previous*, *Next* |
| Listening on the way | *Continue journey* | |
| Ending | *Skip echoes to closing verse* while the shores answer, then *Sheathe and return* | *Try the final form*, *Sword folds* |
| Sunken ice | *Try the crossing again* | *Back to shore* |
| Practice result | *Back to shore* after a win, *Retry practice* after a loss | the other of the two |
| Pause (Wing's sheet) | Wing's resume button | *Save and return* or *Leave practice*, *Lake chart*, Wing's settings; while a shore seal is not saved, Wing's settings and *Save and return* alone, which writes the seal before it leaves and in place of Wing's *Title screen*, which would leave without it |

A key that cannot act says why: *Wait for the ice to settle.*, *Regain your footing first.*, *Let this swing finish.*, *Let your guard reset.*, *Your dodge is recovering.*, *Low stamina · Rest* or *Release guard to strike.* (`unavailable` in `controls.ts`); a Crossing Note short of qi shows *Note needs 100 Qi*, and a failed save *Save unavailable. Your duel is still open.*

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 锁敌步法, lock-on footwork (`heroX`) | `moveHero`, `constrain`, `direction`; `moveFromCamera`; `controls.take`; `lockCamera` | `playerStats` (speed, acceleration, deceleration, radius, guard speed), `arenas` (shape, radius, `halfX`, `halfZ`), `inputFeel` | `footwork.test.ts`, `actionBindings.test.ts`, `sightlines.test.ts` |
| 轻重剑路, light and heavy sword paths (`comboNode`) | `heroIntent`, `drawSword`, `heroContact`, `strikeKeeper` | `playerMoves` (`after`, `kind`), `duelRules` (`comboBuffer`, `comboGrace`, `dodgeCancel`) | `swordplay.test.ts`, `content.test.ts` |
| 体力调息, stamina and breath (`stamina`) | `pay`, `breathe`, `canBlockAt` in `swordplay.ts`; the low-stamina notices in `hud.ts` | `playerStats` (`stamina`, `regenDelay`, `regenPerSecond`, `guardRegenFactor`), the moves' `cost` | `stamina.test.ts`, `input-guide.test.ts` |
| 格挡与闪避, guard and dodge (`defenseCount`) | `heroIntent`, `dodge`, `strikeHero`, `invincible` | `playerStats` (guard and dodge columns) | `defense.test.ts` |
| 守关者择招, how keepers choose moves (`bossMoveId`) | `advanceKeeper` and its `prepare`, `insideKeeperStrike`, `keeperDamage`, `advanceShot`; `keeperSigns` | `bosses`, `bossMoves`, `moveFamilies`, `bossPhases`; `duelRules` (weights, `aimLock`, `firstSweepDistance`, `openingDelay`) | `keeper.test.ts`, `charge.test.ts`, `crossmark.test.ts`, `cable-court.test.ts`, `eaves-hall.test.ts` |
| 完美弹反, perfect parry (`perfectParries`) | `strikeHero`, `openRiposte`, `takeRiposte`, `riposteFraction`; `riposteIce`; the hold in `scenes/arena.ts` | `duelRules` (`parryWindow`, `parryStun`, `parryPosture`, `riposteWindow`, `riposteDamage`, `parryQi`); `parryHoldSeconds`, `parryTimeScale` | `parry.test.ts`, `duel-moments.test.ts` |
| 架势与破防, posture and guard break (`bossPosture`) | `addPosture`, `recoverPosture`, `decayPosture` | `bosses.posture`, `playerMoves.posture`, `duelRules` (`breakWindow`, `standPostureFactor`, `postureDecayDelay`, `postureDecayPerSecond`) | `posture.test.ts` |
| 破势处决, execution after a break (`executionDamage`) | `canExecute`, `startExecution`, `advanceExecution`, `cutFrame`; `executionView` | the `execution` row of `playerMoves`, `bosses.executionChestHeight`, `cutFocusRadius` | `execution.test.ts`, `duel-moments.test.ts` |
| 沉湖换相, the lake-sinking phase change (`bossPhase`) | `touchMidpoint`, `advanceSubmersion`, `lakeFrame`, `keeperImmersion`; `splitLake`, `surgingWaters` | `bossPhases` (`hpFraction`, `transitionFrames`), `arenas.icePlates` | `phase.test.ts`, `duel-moments.test.ts` |
| 裂冰水势, floods through the broken ice (`activeFloodZone`) | `advanceFlood`, `floodGeometry`, `floodPush`; the marks and wave in `surgingWater.ts`; the wave cue in `hud.ts` | `floods`, `bossPhases.floodId` | `flood.test.ts`, `input-guide.test.ts` |
| 蓄气渡音, qi and the Crossing Note (`qi`) | `collectQi`, `spendFullQi`, `drawSword('ultimate')`; `ultimateInput`; `crossingNote` | `playerStats.qi`, `duelRules` (`lightQi`, `heavyQi`, `blockQi`, `parryQi`, `ultimateInvFrames`, `carryQi`), the `ultimate` row, `inputFeel.swipeDistance` | `ultimate.test.ts`, `actionBindings.test.ts` |
| 三折习剑, learning from three folds (`learnedFormCount`) | `formChoices`, `chooseForm`, `offeredForms`, `formValue`; `learnAndSave`; the `reward` and `folio` screens | `swordForms`, `rewards`, `choicePositions` | `forms.test.ts`, `campaign.test.ts`, `content.test.ts` |
| 六关还声, six shores, six echoes (`clearedBosses`) | `clearChapter`, `enterNextDuel`, `retryDuel`, `beginPractice`; `returnEchoes`, `playEcho`; the `chart` and `end` screens | the order of `bosses`, `rewards`, `arenas` | `campaign.test.ts`, `journey.test.ts`, `eaves-hall.test.ts`, `echoes.test.ts`, `balance.test.ts` |
| 行程续接, resuming the journey (`resumePoint`) | `snapshot`, `restore`; `persist`, `resume`, `rewardCheckpoint`, `rewardPauseItems`, `duelPauseItems` | (the save, version 1) | `save.test.ts`, `journey.test.ts`, `crossmark.test.ts` |

Each check key is sent every frame through `wing.state` by `update` in `main.ts`: `report()` in `state.ts` (which also carries `playerHp`, `bossHp`, `bossId`, `bossStage`, `campaignStage`, `learnedForms` and the shore's and journey's seconds), plus `scene`, `phase` and `outcome`. `outcome` is `playing` while the duel is on screen and while a score or a crossing waits; on the pages that follow it is `won` once the sixth form is chosen and `lost` after a defeat. `phase` is the screen's name, except on `end`, where it reads `journey` for the listening page on the way and `results` for the ending, defeat and practice pages. Wing's playtests check that each key changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 18 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `playerStats` | 1 | the swordsman | `id`, `nameZh`, `nameEn`, `hp`, `stamina`, `qi`, `speed`, `acceleration`, `deceleration`, `radius`, `guardSpeed`, `guardArc`, `blockCost`, `guardRelease`, `dodgeCost`, `dodgeFrames`, `dodgeDistance`, `dodgeInvStart`, `dodgeInvEnd`, `dodgeCooldown`, `regenDelay`, `regenPerSecond`, `guardRegenFactor`, `hurtFrames`, `wakeProtection`, `guardBreak` | `fresh`, `footwork.ts`, `swordplay.ts`, `qi.ts`, `restore`, the HUD, the guidance |
| `duelRules` | 1 | the duel's rules | `fps`, `comboBuffer`, `comboGrace`, `dodgeCancel`, `lightPush`, `heavyPush`, `hurtPush`, `aimLock`, `firstSweepDistance`, `openingDelay`, `defaultWeight`, `preferredWeight`, `parryWindow`, `parryStun`, `parryPosture`, `riposteWindow`, `riposteDamage`, `breakWindow`, `standPostureFactor`, `postureDecayDelay`, `postureDecayPerSecond`, `lightQi`, `heavyQi`, `blockQi`, `parryQi`, `ultimateInvFrames`, `carryQi`, `guardBreakDamageFactor` | every rule module |
| `playerMoves` | 8 | a sword node | `id` (`L1`, `L2`, `L3`, `H`, `LH`, `LLH`, `ultimate`, `execution`), `nameZh`, `nameEn`, `windup`, `active`, `recovery`, `range`, `arc`, `damage`, `posture`, `cost`, `kind`, `after`, `pose` | `swordplay.ts`, `execution.ts` (through `data.ts`), `formButtons`, `crossingNote`, the rig's pose |
| `bosses` | 6 | a keeper, in the order of the shores | `id`, `nameZh`, `nameEn`, `hp`, `posture`, `stamina`, `regen`, `speed`, `radius`, `hurtFrames`, `damageFactor`, `windupOffset`, `preferred`, `arenaId`, `slot`, `modelKind`, `modelScale`, `contactRadius`, `executionChestHeight` | `keeper.ts`, `fresh`, `setupWorld`, the HUD, the chart and the ending |
| `moveFamilies` | 6 | a family | `id` (`sweep`, `thrust`, `leap`, `charge`, `shot`, `grab`), `shape` (`fan`, `line`, `circle`, `projectile`, `hook`), `cueZh`, `cueEn` | `insideKeeperStrike`, `keeperSigns`, the HUD's banner, the stick's caption |
| `bossMoves` | 42 | a keeper's move | `id`, `bossId`, `family`, `nameZh`, `nameEn`, `windup`, `active`, `recovery`, `range`, `arc`, `width`, `minDistance`, `maxDistance`, `damage`, `cost`, `speed`, `fromPhase`; on signatures `cooldown`, `weight`, `motion`, `scaleBeatDamage`, `strikeSounds` and `beats` (`frame`, `damage`, `yawOffsetDeg`, `shape`, `range`, `width`, `arc`, `lateral`, `blockable`, and `cueKey` or `cueZh`/`cueEn`) | `keeper.ts`, `windupFor`, `keeperSigns`, `combatSound`, `world.ts`, the HUD, the guidance, `chooseInput` |
| `bossPhases` | 12 | a keeper's phase | `id`, `bossId`, `phase`, `thinkFrames`, `windupDelta`, `hpFraction`, `transitionFrames`, `floodId` | `phaseFor` (with each phase's move pool), `keeper.ts`, `phase.ts`, the HUD's notch |
| `arenas` | 6 | a shore | `id`, `nameZh`, `nameEn`, `noteZh`, `noteEn`, `radius`, `heroX`, `heroZ`, `bossX`, `bossZ`, `landmarks` (`slot`, `x`, `z`, `scale`), `icePlates`, `bossId`, `shape` (`circle`, `ellipse`, `rect`), `halfX`, `halfZ`, `chartMarker` | `fresh`, `constrain`, `advanceSubmersion`, `splitLake`, `shoreLayout`, the chart |
| `floods` | 6 | a phase-two flood | `id`, `width`, `period`, `warning`, `active`, `damage`, `push`, `safeFrames`, `zones`, `bossId`, `shape` (`edge`, `lineX`, `ring`, `corners`, `cross`), `offset`, `radius`, `centers`, `hintKey`, `rightHintKey` | `phase.ts`, `surgingWaters`, the HUD's wave cue, the chart's inset |
| `swordForms` | 18 | a sword form | `id`, `nameZh`, `nameEn`, `effect`, `node`, `value`, `descZh`, `descEn`, `bossId`, `art`; `echoPitch` (the last shore's three) | `formValue`, `learnedEffect`, `offeredForms`, the score and folio pages, the ending's pitch |
| `choicePositions` | 3 | a fold | `id`, `index`, `x` | `offeredForms` (how many), the score page (where) |
| `rewards` | 6 | a shore's echo | `id`, `bossId`, `echoSound`, `instrumentZh`, `instrumentEn` | `playEcho`, `returnEchoes`, `rewardFor` (with the shore's forms and the next keeper) |
| `inputFeel` | 1 | the feel of the controls | `stickRadius`, `stickDeadzone`, `swipeDistance`, `assistFrames`, `dragYaw`, `dragPitch`, `padYaw`, `padPitch`, `maxYaw`, `minPitch`, `maxPitch`, `restPitch`, `returnDelay`, `returnSpeed` | `createControls`, `scenes/arena.ts` |
| `touchButtons` | 4 | a touch key | `id` (`light`, `heavy`, `dodge`, `guard`), `text` (a `strings` id), `x`, `y`, `r` | `createControls` |
| `music` | 5 | a score | `id` (the `audio_bgm` slot), `mood`, `seed`, `tempo`, `bars`, `intensity` | `score` in `audio.ts` checks the `id`. The other fields describe the score. To change the recorded loop, replace the audio in its `*-bgm` slot. |
| `soundCues` | 46 | a synthesized sound | `id`, `recipe` (`wave`, `from`, `to`, `seconds`, `volume`, `noise`; a list for layered sounds) | `prepareAudio` |
| `strings` | 133 | an interface word or line | `id`, `zh`, `en` | `wing.text` |
| `credits` | 3 | a credits line | `id`, `role`, `name`, `roleZh`, `roleEn`, `nameZh`, `nameEn` | Wing's credits panel, the ending |

**A keeper and its shore.** The six rows of `bosses` are the shores in order: the next keeper is the next row (`rewardFor(…).nextBossId`), and the first one opens with the taught sweep (`openingSweep` in `fresh`). `preferred` names two families that weigh `preferredWeight` (3) instead of `defaultWeight` (1); `windupOffset` is added to every basic windup and `damageFactor` multiplies basic damage (`windupFor`, `keeperDamage`). `arenaId` names the `arenas` row, `slot` the keeper's model slot, `modelKind` the kit model and skeleton it is built from (`pole`, `heron`, `winch`, `cup`, `eave` or `bell`), `modelScale` its size, `contactRadius` its contact shadow and `executionChestHeight` where the execution camera aims.

| Keeper (`id`) | Shore | Life / posture | Factor, offset | Preferred | Signature (cooldown) |
| --- | --- | --- | --- | --- | --- |
| Pole Mantle (`pole`) | White Reed Wharf | 200 / 72 | 0.80, +6 | sweep, thrust | Twin Ferry Tap (300) |
| Gauge Heron (`heron`) | Gauge Terrace | 232 / 80 | 0.88, +3 | thrust, shot | Crossed Measures (300) |
| Cable Claw (`winch`) | Sunken Cable Islet | 264 / 88 | 0.96, +4 | grab, charge | Empty Haul (480) |
| Cup-Swallow Crone (`cup`) | Glaze Court | 296 / 94 | 1.00, 0 | shot, leap | Shattered Glaze (300) |
| Twin Eaves (`eave`) | Twin Eaves Walk | 328 / 102 | 1.04, −1 | sweep, leap | Parted Eaves (300) |
| Bell-Back Lord (`bell`) | Hollow Bell Hall | 330 / 110 | 1.00, −2 | charge, thrust | Returning Echoes (480) |

**A move row.** A basic move gives its family, timing, area (`range`, `arc` for fans, `width` for lines and grabs), the distances at which the keeper may start it, `damage`, the stamina `cost` it pays from the keeper's 100 and, for shots, `speed`. `fromPhase` puts it in phase one's pool (and so in both) or in phase two's only. A signature adds `cooldown` (frames before it can be drawn again), `weight`, `beats` (one entry per strike: the contact `frame` counted from the start, `damage`, the strike's own `shape`, `range`, `width`, `arc`, a turn `yawOffsetDeg` or a sideways `lateral`, whether it is `blockable`, and its banner text), `motion` (how the keeper moves between beats: `pairedThrust`, `crossedThrust`, `retreatSweep`, `fixedLandings`, `opposedSweeps` or `mixedStrikes`), `scaleBeatDamage` (whether the keeper's factor applies) and `strikeSounds` (the sound of each beat's landing).

**A shore row.** `heroX`, `heroZ`, `bossX` and `bossZ` are the starting points, to which the sinking also returns the fighters. `shape` with `radius`, `halfX` and `halfZ` bounds the ice. `landmarks` places kit models by slot name (`dock`, `reed-post`, `gauge-post`, `capstan`, `basin`, `gate`, `gallery`, `bell-frame`, `bell-hall`); `icePlates` are the seed points the ice is cut into plates from; `noteZh` and `noteEn` are the hint on the chart, and `chartMarker` the pin and the label's position on the `lake-chart` picture (stage units).

**The rule rows.** `playerStats`: life 110, stamina 100, qi 100, speed 4.6, acceleration 22, deceleration 30, radius 0.38, guard speed 1.8, guard arc 140°, block cost 14, guard release 12 frames, dodge cost 18, dodge 24 frames over 2.3 m, invulnerable on frames 4–14, dodge cooldown 34, regeneration 24 a second after 30 frames, halved while guarding, hurt 14 frames, wake protection 12, guard break 28. `duelRules`: 60 steps a second, combo buffer 8 and grace 10, dodge cancel 6, pushes 0.12, 0.32 and 0.24 m, aim lock 10, first sweep within 2.8 m after 30 frames, weights 1 and 3, parry window 8, parry stun 32, parry posture 32, riposte window 32 and damage 4, break 150 frames, standing back at 40%, posture decay after 150 frames at 6 a second, qi 4, 7, 3 and 20, Crossing Note invulnerable 16 frames, 40 qi carried between shores, half damage through a broken guard.

How the rows connect: a keeper's `arenaId` and an arena's `bossId` name each other; a phase's `floodId` names a `floods` row; a move's `bossId` and `family` name a keeper and a family; a form's `bossId` places it on that keeper's score, its `node` is a `playerMoves` id or `riposte` or `parry`, and its `art` a picture slot; a reward's `echoSound` names a `soundCues` row and the slot `sfx-<echoSound>`; a touch key's `text`, a beat's `cueKey` and a flood's `hintKey` name `strings` rows; a `music` id is its `audio_bgm` slot; a landmark's `slot` is a model slot. Wing reads `strings` for `wing.text` and `credits` for its credits panel; the three credits lines (design and programming, pictures from the slot prompts, the engine's audio synthesis) name the AI and the engine in both languages, and a creator replaces them with their own.

**The sliders.** `tuning.json` holds 15 values, read through `tune` (`tuning.ts`); they change the presentation and the demo, never a rule.

| Group | Keys (default) | Read in |
| --- | --- | --- |
| Camera (镜头) | `followDamping` (0.14), `cutFocusRadius` (5.8) | `world.ts` |
| Strike (打击) | `lightHitStop` (0.025), `heavyHitStop` (0.08), `hitShake` (0.08), `hitShakeSeconds` (0.105), `lakeBreakShake` (0.13), `lakeShakeSeconds` (0.15), `parryHoldSeconds` (0.22), `parryTimeScale` (0.06), `repeatParryHoldSeconds` (0.08) | `world.ts`, `scenes/arena.ts`, `autoplay.ts` |
| Ice (冰面) | `bladeGlow` (0.45), `iceReflection` (0.36) | `world.ts`, `splitLake.ts` |
| Autoplay (自动试玩) | `previewCombatRate` (64), `previewPageSeconds` (0.32) | `scenes/arena.ts:60`; `pageSeconds` in `scenes/screens.ts` |

**Where the data comes from.** `authored.ts` takes the tables and slider defaults from the export's inline boot payload, from Wing's `boot.json` when the game runs on Wing's live stage, or, under Node, from `tables.json` and `tuning.json`. `loadData(wing)` (`setup` in `main.ts`) rebuilds `catalog` asking `wing.table` for each table with those rows as the fallback, so rows edited in Wing win, and `tune` asks `wing.tune` likewise. The tests read the same files through the same modules; `tests/content.test.ts` checks that every count in `plan.json` equals its table and that every slider uses its published default, and adds rows to check that a new sword node, a phase-two move and a form take effect.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`, `{name}`, `{place}` and `{button}`. Names and lines sit on their content rows as pairs (`nameZh`/`nameEn`, `noteZh`/`noteEn`, `descZh`/`descEn`, `cueZh`/`cueEn`, `instrumentZh`/`instrumentEn`, and the credits' `roleZh`/`roleEn` and `nameZh`/`nameEn`), chosen by `wing.language`; a language change reloads the current screen (`update` in `main.ts`). `release.json` carries the store text in both languages.

## How to

**Give the duel its own cue.** Put a distinctive loop in `duel-bgm` and keep `"playback": "game"` on the music slots in `slots.json`. Start a fresh journey. The wharf uses `theme-bgm`, the opening exchange uses your loop and the second phase switches to `flood-bgm`.

### Add a boss and its two phases

1. A keeper is a `bosses` row, and its place in the table is its place in the journey: the shore after it is the next row. Give it an `id`, names, `hp`, `posture`, `stamina` and `regen` (100 and 28 for the shipped six), `speed`, `radius`, `hurtFrames`, `damageFactor`, `windupOffset`, two `preferred` families, `slot` (`boss-<id>`), `modelKind`, `modelScale`, `contactRadius` and `executionChestHeight`.
2. Give it a shore: an `arenas` row with `bossId` and the keeper's `arenaId` pointing at each other, names and a chart note in both languages, the starting points, `shape` and its size, `landmarks`, about fifteen `icePlates` seed points spread over the ice, and a `chartMarker` (pin x, y, label x, y) on the `lake-chart` picture; a new place on the map needs the picture redrawn.
3. Give it two `bossPhases` rows: phase 1 with `hpFraction` 0.5, `thinkFrames` 30, `windupDelta` 0, `transitionFrames` 96 and no flood; phase 2 with `hpFraction` 0, `thinkFrames` 19, `windupDelta` −3 and a `floodId` (see *Change a shore's phase-two flood*). `hpFraction` is the notch: the HUD draws it and `strikeKeeper`, the execution and `touchMidpoint` all read it.
4. Give it its moves: six basic `bossMoves` rows, one of each family, with `fromPhase` 1, and a signature with `fromPhase` 2 (see the next recipe). `data.ts` builds each phase's pool from `fromPhase`; `keeper.test.ts` draws every move of every pool at real distances and fails if one can never be chosen.
5. Give it a reward: a `rewards` row with `bossId`, an `echoSound` with its `soundCues` recipe, the instrument's names, and three `swordForms` rows with that `bossId` (see *Add a sword form*). The six shipped echoes also have an `audio_sfx` slot `sfx-echo-<id>` with a stereo WAV in `assets/`; `playEcho` plays the slot's file and falls back to the recipe.
6. Add a `portrait-<id>` slot, a `boss-<modelKind>-sheet` and the forms' art. Reuse `pole` in `models.ts` or a model from `guardianModels` in `guardians.ts`. For a new body, register a builder in `makers`, define `skeletons` and any extra `hinges`, then place the grip and `weaponTip` in `rig.ts`. Check `guardianPose` in `world.ts` and add any secondary motion in `guardianMotion.ts`.
7. Fixed sixes: the `echoes` string reads "/ 6" in both languages, the ending lays the shores out six to a page, and `campaign.test.ts`, `eaves-hall.test.ts` and `media.test.ts` walk or count six shores. Update them, raise `bosses`, `bossMoves`, `bossPhases`, `arenas`, `floods`, `swordForms`, `rewards` and `soundCues` in `plan.json` (`content.test.ts` compares them), add the pictures to the design's art list, and rerun the balance test, whose ranges were set for six shores.

### Add a boss move with its telegraph

1. Copy a `bossMoves` row of the family you want and give it a new `id`, the keeper's `bossId`, names and numbers. The family sets most of the telegraph: the shape judged and drawn on the ice (`moveFamilies.shape`), the danger edge with its timing teeth (five for a sweep, eight round a leap's ring, a cross arrow for a thrust, three carved marks for a charge, a dashed line for a shot, red hooks for a grab: `familyInk` in `guardianSigns.ts:31–105`), the banner text (`cueZh`/`cueEn` of the family), the windup sound (the family's name, through `combatSound`; a charge starts silent and knocks three times at `chargeBeatFrames`, the third inside the parry window) and the keeper's windup and strike poses (`guardianWind` and `guardianAttack`, `world.ts`).
2. Timing: the real windup is `windup` + the keeper's `windupOffset` + the phase's `windupDelta` (`windupFor`, `data.ts:84–93`), and the attack's axis locks `aimLock` (10) frames before contact. The keeper draws only moves whose `minDistance`–`maxDistance` holds the current distance and whose `cost` it can pay, never the previous move, weighted by `weight` or by its preferences (`prepare`, `keeper.ts:28–67`).
3. A multi-beat move is a signature: set `family` `signature`, `fromPhase` 2, a `cooldown`, a `weight` and `beats`. The first beat's windup is its `frame` − 1, each later one the gap between frames minus `active`; a parry or a break cuts the beats that remain. Each beat chooses its own `shape` (`fan`, `line`, `circle`, `grab`), a turn or a `lateral` offset, `blockable` (an unblockable beat is drawn red), and a banner: a `cueKey` naming a `strings` row, or `cueZh` and `cueEn`. `strikeSounds` names the landing sound of each beat.
4. An existing `motion` is data: `crossedThrust` turns the second thrust about the first mark's midpoint, `retreatSweep` steps back half a body after the grab, `fixedLandings` keeps the circles on the first locked axis, `opposedSweeps` sweeps the two halves of one seam. A new motion is code: its movement in `advanceKeeper` and its hit test in `insideKeeperStrike` (`keeper.ts`), its marks in `guardianSigns.ts`, its poses in `guardianPose`, the guidance in `guidedStep` and `primaryAction` (`duelGuide.ts`), how `chooseInput` and `previewInput` (`autoplay.ts`) meet it, and a test like `tests/cable-court.test.ts`.
5. The tests pin the shipped moves (`keeper.test.ts`, `charge.test.ts`, `crossmark.test.ts`, `cable-court.test.ts`, `eaves-hall.test.ts`); raise `bossMoves` in `plan.json` and update the move tables in the design's *Play* and *Content*.

### Change a shore's phase-two flood

1. The break itself is the same on every shore: 96 frames (`transitionFrames` of the phase-one row) of breaking plates cut from the shore's `icePlates`, the wall of water and the rise. Move the seed points to change where the cracks run; `splitLake` cuts the plates so that neighbours share their edges.
2. What follows is the shore's flood, the `floods` row named by the phase-two `floodId`: `shape`, `width`, `period` (frames from one wave to the next), `warning` (48), `active` (24), `damage` (8), `push` (0.5 m), `safeFrames` (60 before the first wave), and `zones`, the danger zones the waves take in turn. `edge` floods a band of `width` along the left and right banks; `lineX` two lines at ±`offset`; `ring` a ring of `radius`; `corners` circles of `radius` at `centers`; `cross` a band along the axis and one across it. `hintKey` (and `rightHintKey` for the right bank) name the HUD's wave cue.
3. `advanceFlood` (`phase.ts:120–153`) runs the cycle, and `floodGeometry` and `floodPush` (`:29–53`) give the one geometry that the damage, the push towards still ice, the marks and the running wave (`surgingWater.ts`), the stick's guidance and the chart's inset (`inspect` of `chart` in `scenes/screens.ts`) all read. A wave hurts only once, and never during a dodge's invulnerable frames.
4. A new shape is code in each of those readers, and `flood.test.ts` checks that every shore's flood has a place where the wave hits and a place that stays safe. Update the shore's row in the design's table of places.

### Add a sword form

1. A form is a `swordForms` row: `id`, names, `effect`, `node`, `value`, `descZh` and `descEn` (where `{value}` shows the value without its sign), the `bossId` whose score offers it, and `art` (a picture slot, `form-<id>`). A row for the last keeper may give `echoPitch`, the pitch of the final toll when it is the sixth form.
2. `effect` and `node` say what it changes, summed over every learned form with the same pair (`formValue`, `forms.ts`): `damage`, `posture`, `range`, `arc`, `cost`, `recovery`, `grace`, `refund` or `hitQi` on a sword node (`L1` … `LLH`), read in `swordplay.ts` and `qi.ts`; `damage`, `posture` or `advance` on `riposte`; `window`, `refund` or `gainQi` on `parry`, read in `posture.ts` and `qi.ts`. Costs and recoveries never go below zero or below windup plus active.
3. Each keeper's score shows three folds (`choicePositions`); with more forms for one keeper, `offeredForms` deals three in a row starting from a place set by the journey's seed, so a resumed save shows the same hand. The fold lists the move's controls for the current device from the sword path (`formButtons`).
4. `tests/forms.test.ts` makes one test per row and measures the effect through the real rules, so a new row is checked by itself; a new kind of effect is code where it is read and in `measure` there. `art.test.ts` requires the picture's slot and file. Raise `swordForms` in `plan.json` and add the picture to the design's art list.

### Tune parry windows, posture and execution

1. The parry is `duelRules`: `parryWindow` (8 frames before contact for a fresh press), `parryStun` (how long the keeper is held), `parryPosture`, `riposteWindow` and `riposteDamage`, and `parryQi`. The guard's own numbers are in `playerStats`: `blockCost`, `guardRelease`, `guardArc`, `guardBreak` and `guardBreakDamageFactor` in `duelRules`. `guardCue` and the charge's third knock follow `parryWindow`.
2. Posture: each keeper's limit is `bosses.posture`; each strike adds its `playerMoves.posture`; `breakWindow` is how long a broken keeper kneels, `standPostureFactor` where it stands back up, `postureDecayDelay` and `postureDecayPerSecond` how it drains.
3. The execution is the `execution` row of `playerMoves`: `range` (2.7 m), `windup` (30, so the cut lands on frame 31), `active` 1 and `recovery` 56 (87 frames in all). `cutFrame` keeps the art's storyboard on the cut whatever the timing.
4. The presentation is in the sliders: `parryHoldSeconds` and `parryTimeScale` for the near-freeze, `repeatParryHoldSeconds` for the demo's later parries, `cutFocusRadius` for the execution's blur.
5. `parry.test.ts`, `posture.test.ts`, `execution.test.ts`, `defense.test.ts` and `duel-moments.test.ts` pin the shipped numbers (the 0–7 window, 32 and 44 frames, 32/64/72 posture, 29 after standing, frame 31 and 87); a deliberate change updates them, the design's *Acceptance* table and the balance.

### Change the player's stats

1. The swordsman is the one `playerStats` row (see *The rule rows*); his strikes are the `playerMoves` rows, and his qi gains and carried qi are in `duelRules`.
2. Saves carry the maxima: `restore` refuses a save whose life, stamina or the keeper's life and posture limits differ from the tables, and the title then offers a new journey. A shipped change to these numbers makes earlier journeys start again.
3. Tests pin the shipped values: `stamina.test.ts` (100 → 82 on a dodge, 12 back in half a second), `defense.test.ts` (14 per guard, dodge frames 3/4/14/15), `footwork.test.ts` (4.6 m/s), `swordplay.test.ts` (43 damage and 38 stamina for light, light, heavy), `ultimate.test.ts`; then rerun the balance.

### Change difficulty and check it with the balance tests

1. The levers are the keepers' `hp`, `posture`, `damageFactor`, `windupOffset` and `preferred`, the phases' `thinkFrames` and `windupDelta`, the moves' `windup`, `damage`, `cooldown` and `weight`, the floods' `period` and `damage`, and the swordsman's numbers. The last balancing pass, for example, lengthened the cooldowns of Empty Haul and Returning Echoes (480 frames, against 300 for the other signatures) and lowered the Bell-Back Lord's life and damage.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, `node --test tests/*.test.ts` in the template folder, on a Node that runs TypeScript directly (Node 26 here). The design names `node --test tests/balance.test.ts` for the balance alone.
3. Two policies play the whole journey from an empty save with seeds 1–12, learning a form on every shore and counting the first attempt of each journey (`measureCampaign` in `tests/balance.test.ts`). The strong policy calls `chooseInput(s)` every frame: it buffers combos and parries at the last moment, but from the second shore it may misread an unfamiliar move (`readingRoll`). The casual policy decides once every five frames, holds its direction and guard in between, and presses the next strike only after the sword has come back. Both go through the real `step`.
4. Read the two `balance` lines: `firstAttemptClears`, `wins` and `losses`, `combatMedianMinutes` (rule time of the winning journeys), `estimatedJourneyMedianMinutes` (with the presentation, a modelled reader at four characters a second, three seconds a card and 1.5 s a map action), `failures` by keeper, `formSelections` by shore, and per seed the outcome, where it was lost, the seconds of each part, the forms learned and how often qi filled, Crossing Note played and an execution landed. The test asserts 10–12 strong clears and 6–9 casual, strong above casual, a combat median of 2.5–6.5 minutes and a journey median of 5–9; that every winning journey fills qi, uses Crossing Note and executes at least once; that the first shore's three forms are each chosen four times; and for the strong policy that every form is sampled.
5. The `slice` line plays White Reed Wharf alone twelve times and asserts twelve wins, twelve losses for a swordsman who stands still, a median of 8–35 s and some blocks and dodges. A last test beats every keeper with the fully skilled `chooseInput(s, true)`, the reading the demo uses from the third shore.

### Replace a model, picture or sound

1. **Whole models.** All 20 `model3d` slots start without an external file. Wing builds the seven fighters, nine landmarks, shore and ice in TypeScript. To replace a fighter, assign a model to `hero` or its `boss-<modelKind>` slot and map its clips for `wing.act`. The `bell-hall` slot also controls the west shrine at White Reed Wharf. `bell-frame` replaces the frame and hanging bell together. A custom `shore` supplies its own vegetation.
2. **Optional costumes.** For a body-only glTF or GLB replacement, leave `hero` or `boss-pole` empty and fill `traveller-skin` or `keeper-skin` respectively. Match the 13 body joints and bind positions in `pivots` or `polePivots`. Prefix each joint name with `traveller-skin-` or `keeper-skin-`. The loader checks names, then copies joint rotations and root translation. The built-in sword or oar stays attached. A failed load or missing joint leaves the built-in body in use.

   **Editing the built-in models.** Edit `models.ts`, `guardians.ts`, `shoreline.ts` or `scenery.ts`. Name character parts `joint/label` and mark held objects `.held()`. Check the model overview in `.wing/shots/6-models.png` and the front, left and back silhouettes in `.wing/shots/7-sheets.png` after a Wing playtest.
3. **Pictures.** The 44 `sprite2d` slots in `wing.game.json` and `slots.json` use 32 PNGs and 12 JPEGs in `assets/`. The JPEGs are `front-wash`, `lake-chart`, `score-paper`, `fallen-water`, `thawed-hall` and seven character sheets (`hero-sheet` and `boss-<modelKind>-sheet`). Keep the front, left and back views at equal height with level soles, on light grey, without held items. `paintFigure` adds detail to selected surfaces. The model keeps its own colours and materials if the sheet fails to load. `installArt` uses `wing.asset` with a `slotFile` fallback. When a format changes, update `hudArt.ts`, both slot files and `art.test.ts`. The style reference `assets/style.jpg` has no slot.
4. **Sounds** are the 46 recipes of `soundCues`, defined with `game.sfx.define`; 45 `audio_sfx` slots list them (`sfx-surge` holds both `surge` and `crest`), and a file in a slot replaces the synthesized sound. The six echoes are stereo WAV files in their slots, played by `playEcho` through the page's audio at the form's pitch, with the recipe of the same name if the file fails or does not start within 2.4 s.
5. **Music.** Five local MP3 loops use material from movements I and III of Beethoven’s Piano Sonata Op. 27 No. 2, based on the [1802 edition](https://www.bu.edu/beethovencenter/catalogue-of-first-editions/). Each scene checks its `*-bgm` override first and otherwise uses the matching `ice-*` slot. The scene player decodes each URL once per session and drops superseded requests. Heavy contact layers a low `iceThump` over the impact sound.
6. **Voice** is the two `audio_voice` slots, `voice-hero-shore` and `voice-hero-home`, spoken through `wing.say` with a caption.

### Add a control binding

1. Keys and buttons are read in `poll` (`controls.ts`): `j`/`pad:x` light, `k`/`pad:y` heavy, `space`/`pad:b` dodge, `u` and `pad:r1` Crossing Note, `l`/`pad:l1` held for guard; movement is `game.keys.axis()` and looking `game.keys.look()`. Add a key to the matching `pressed` or `down` call, and to the device detection beside it. Pause is `escape`/`pad:start` in `scenes/arena.ts:24` and `:77`; the menus' keys are in `scenes/screens.ts`.
2. The game prints its controls in several places; keep them in step: `formButtons` (`actionBindings.ts:42–59`, J/K/L and X/Y/LB), the hints of `lessons` in `hud.ts`, the `strings` rows that name keys (`sideDodgeKeys`, `exitDodgeKeys`, `sideDodgePad`, `exitDodgePad`, `artKey`, `artPad`, `closeWithKeys`, `stepKeyboard`, `stepGamepad`), `controls` in `wing.project.json` and `wing.game.json`, and the design's control table.
3. Touch keys are the `touchButtons` rows: `x` and `y` are measured from the bottom right corner of a 960×540 stage and follow the safe area, `r` is the radius (a key is never smaller than Wing's secondary height), `text` names a `strings` row, and each has a `key-<id>` picture. The four actions are the `Action` type of `controls.ts`; a fifth needs code there, a field in `CombatInput` (`duelInput.ts`) and its rule. The swipe for Crossing Note is `inputFeel.swipeDistance`.
4. `actionBindings.test.ts`, `input-guide.test.ts` and `interface.test.ts` check the prompts per device and that the four keys stay separately tappable.

## Quality it meets

**Rule tests.** Node 26 ran 162 tests across 32 files. Try `node --test "tests/*.test.ts"` here. To check the feel, press light again just after the first hit, then heavy after the second. A confirmed hit accepts the next valid input immediately. On a miss, the original eight-frame recovery window still applies. A ring shows the queued action on touch screens. The shoulders anticipate it during recovery, but the next stroke starts only when recovery ends. Footstep cues follow alternating foot plants.

| File | Tests | Covers |
| --- | ---: | --- |
| `riposte-guide.test.ts` | 8 | Hold through contact, step into range, time the riposte and check input prompts and sound cues |
| `actionBindings.test.ts` | 7 | the side-dodge prompt following the lock-on camera on all three devices; Twin Ferry Tap's second beat and the last ring's prompts; U, RB and the swipe at 99 and 100 qi; the folds' controls by device; the recovery prompt choosing light or heavy by reach |
| `art.test.ts` | 2 | every picture the landing, the keepers, the keys and the eighteen forms need has its slot and file; the fallback of every picture slot is its own file |
| `balance.test.ts` | 4 | White Reed Wharf for twelve seeds (prints `slice`); the first shore through parry, riposte, break, rise, sinking, Twin Ferry Tap and the first echo; the whole journey for both policies (prints two `balance` lines); every keeper beaten alone |
| `cable-court.test.ts` | 8 | Empty Haul through a guard and its sweep on frame 79; Shattered Glaze's three circles on one axis, safe gaps, reloading; guidance into and inside the gaps; Loose Knot and Towline after a reload; a parry on the middle cup cutting the rest |
| `campaign.test.ts` | 2 | six wins, six scores of three, one form each, 40 qi carried; the first echo's snapshot resuming to its score |
| `charge.test.ts` | 1 | every charge on six shores in both phases knocks three times, the third in the parry window |
| `content.test.ts` | 2 | `plan.json` counts equal the tables and the sliders their defaults; new rows extend a sword path, a phase-two pool and the folds |
| `crossmark.test.ts` | 3 | Crossed Measures on frames 36 and 62, crossing 35°; two shores with saves around the score; resuming mid-thrust |
| `defense.test.ts` | 7 | `defenseCount`; a guard costing 14, or 7 life and 28 frames when short; dodge frames 3/4/14/15; 12 frames to guard again; a held guard not parrying; hooks passing a guard; a shot from behind |
| `duel-moments.test.ts` | 1 | all six keepers: parry and break on contact frames, execution, one sinking and one rise |
| `eaves-hall.test.ts` | 3 | Parted Eaves on frames 39 and 67; twelve seeds home with all six forms, retries and practice keeping the seed; Returning Echoes' three shapes and 52-frame opening |
| `echoes.test.ts` | 2 | the six recovered sounds once each in order; the homecoming line waiting for the bell |
| `execution.test.ts` | 4 | an execution from a held guard on frame 31; 2.7 m, priority, 87 frames; 2.71 m and other refusals; the fatal cut's held fall |
| `flood.test.ts` | 5 | 48 frames of warning and 24 of wave, 8 damage and 0.5 m; banks alternating every 300 frames; a dodge through the crest; every shore's shape; a fatal wave as cause of defeat |
| `footwork.test.ts` | 2 | equal speed on diagonals, braking, the edge; ellipse and rectangle bounds and pushing |
| `forms.test.ts` | 22 | each of the 18 forms through the real rules; a new form row; two forms adding up; Reed Pith's notice and its record |
| `input-guide.test.ts` | 11 | the lit primary and the stick's arrow against sweeps, charges, thrusts, Twin Ferry Tap, floods and low stamina; device detection |
| `interface.test.ts` | 3 | landscape type sizes in CSS pixels; shore labels and the four keys separately tappable; wrapped lines within their width, no Chinese line opening with a closing mark and no last line of one or two characters |
| `journey.test.ts` | 8 | seeds 1–12 in turn; saving from the pause; practice keeping the ending; failed saves at the win, the score and the crossing; the pause menu's one way back while the seal is unsaved; two segments before a seal; a double knockout lost |
| `keeper.test.ts` | 15 | the taught sweep; every family's area and timing; choosing, paying and cooldowns; the flying shot; Twin Ferry Tap's beats, parry and resume; all 42 moves drawable |
| `media.test.ts` | 2 | every picture slot a decodable PNG or JPEG; the six echoes stereo 44.1 kHz WAVs, the bell over two seconds |
| `parry.test.ts` | 5 | the riposte bar over 32 and 44 frames; frames 0 and 7 parry, 8 blocks; the riposte from a held or released guard; the window's edges; no second parry from one press |
| `phase.test.ts` | 2 | the half-life latch and what the sinking clears; 96 frames standing still and a save under water |
| `posture.test.ts` | 4 | 32, 64, 72 and the break; decay after 150 frames; 150 frames kneeling, 29 on standing; a held guard after resuming |
| `preview.test.ts` | 3 | the demo's clock at 6, 15 and 60 Hz: the whole journey under 18 s with the three moments shown; later shores still played by input; no input while paused |
| `save.test.ts` | 3 | saving at a windup, continuing from the title, 60 identical frames; a resumed duel matching frame for frame; broken saves refused |
| `sightlines.test.ts` | 6 | the bell hall's camera on desktop and phone; the HUD on 844×390; gauge posts fading when they hide the landing of a dodge |
| `stamina.test.ts` | 3 | 100 → 82, 30 frames, 12 in half a second, refused below 18; the right refusal reason; half recovery while guarding |
| `swordplay.test.ts` | 8 | early buffering on hit and the default window on a miss, the heavy slash's direction; light, light, heavy for 43 and 38; no guard during a heavy; four sword paths paying and hitting once |
| `tracking.test.ts` | 1 | analytics at the real moments, never twice |
| `ultimate.test.ts` | 2 | 99 and 100 qi, 36 damage and 26 posture on frame 11, 16 invulnerable frames; priorities against dodge and guard |

**Balance.** Printed by `tests/balance.test.ts` at this revision, with Wing's runner:

| Target (`design.md`, *Acceptance*) | Asserted | Printed |
| --- | --- | --- |
| First-attempt clears of 12 journeys | strong 10–12, casual 6–9, strong above casual | strong 11 (lost at Glaze Court once), casual 7 (lost at Sunken Cable Islet, Glaze Court and Twin Eaves Walk once each and at Hollow Bell Hall twice) |
| Rule time of a winning journey | median 2.5–6.5 minutes | strong 2.60, casual 3.14 |
| Estimated journey with presentation and reading | median 5–9 minutes | strong 5.16, casual 5.73 |
| Forms chosen | each of the first shore's three four times; for the strong policy every form at least once | strong 4/4/4 on the first three shores, 3–4 on the last three |
| White Reed Wharf alone (`slice`) | 12 wins, 12 losses standing still, median 8–35 s | 12 and 12, median 16.4 s (14.1–18.8), 6 blocks and 22 dodges |

**Earlier browser and phone checks, before the model rebuild.** In Edge 158 the automatic route reached the sixth shore and won. Five consecutive full heavy wind-ups reached the same apex. In Chrome 158 on a Galaxy Z Fold7, 404 foreground frame intervals over 6.80 s of automated touch play averaged 59.4 fps, with a 16.7 ms p95 and a 49.7 ms maximum. The phone check covers the opening fight only. These intervals do not measure GPU time.

**Earlier Wing check (2026-12-08).** The figures below refer to the earlier build.

| Check | Result |
| --- | --- |
| Rule tests | 162 passed in 32 files |
| Commercial readiness | 17 of 17 |
| Systems at work | 14 of 14 seen in autoplay: lock-on footwork, light and heavy sword paths, stamina, guard and dodge, the keepers' move choice, perfect parry, posture and guard break, execution, the lake-sinking phase change, floods, Crossing Note, learning from three folds, six shores, resuming the journey |
| Autoplay | about 27 seconds, reaching the ending with no errors |
| Art | the 9 art slots that appeared in the playtest all showed their pictures or models; 12 models checked, with no problems |
| Screens | 6 walked, each with a clear hierarchy; Esc pauses; no Chinese left after switching to English; a save makes the title offer *Continue journey*; 24 controls reachable by a screen reader |
| Phone | 60 fps on an 844×390 landscape viewport with the CPU slowed 4× |
| Balance simulation | strong policy 11 of 12 journeys won, casual 7 of 12; median combat minutes 2.6 and 3.14; estimated journey medians 5.16 and 5.73 minutes |
| Types | the engine type check passed |

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (133 rows), Zh/En pairs on content rows, credits in both languages, `release.json`; the language in Wing's settings, which reloads the screen |
| Title | the landing itself, live; *Step onto the ice* or *Continue journey*, *Lake chart*, *Sword folds*, *Settings*, *Credits*, *Start anew* behind a confirmation |
| Pause | `pauseButton` in `wingPlay3d`, Esc and Start; *Save and return* or *Leave practice* and *Lake chart* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 1; the whole state saved at every gate of the journey and at the moments of a duel; every field checked on loading; a duel resumes frame for frame; a failed save says so and keeps the player where they are |
| Interface | `theme` through `wing.ui.theme`, raised to the real screen; Wing's sheets fitted; one primary per screen; keys that say why they cannot act |
| Phone | 960×540 landscape that fills a long screen, with the meters, the stick and the keys against the edges of the safe area; a stick and four keys that can be held together, fixed touch areas of at least 44 CSS pixels, a compact HUD on small screens |
| Screen readers | every button, shore label and touch key is a `wing.ui.button` with its name; the swordsman, the keeper and the ice are tagged (`wing.tag`) |
| New player | the first keeper's taught sweep; one lit action at a time, chosen by distance, stamina, cooldown and the move coming; prompts in the controls of the device used last |
| Music and effects | Five scene loops, five optional overrides, 46 cue recipes, a heavy impact layer, six recorded echoes and two subtitled voices |
| Calm | reduced motion: still arc without sparks, no trails, shakes or hit stops, smaller waves, a fixed execution shot with fewer shards |
| Credits | The bilingual `credits` table names the original creators, Wing models, engine and score source. Keep the relevant credits when adding your own. |
| Store page | `release.json`: version 1.0.0, name, summary, description and six keywords in each language; the `icon` slot |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start` | a new journey, the next shore, a retry | `begin`, `fightNext`, `retry` in `journey.ts` |
| `level_win`, `level_lose` | a duel won or lost (`practice_result` in practice) | `trackBattleResult` in `journey.ts`, from `scenes/arena.ts` |
| `tutorial_step` | the first guard, dodge or parry on the first shore (`first_defense`); the first form (`first_form`) | `noteFirstDefense`, `learnAndSave` |
| `tutorial_complete` | the first form learned | `learnAndSave` |
| `upgrade` | every form learned | `learnAndSave` |

Every moment carries `level` (the shore's number), `boss`, `seconds` and `score` (the shores cleared); `upgrade` adds `form` and `forms`. `wing.emitEvent` sends `hit` (a landed strike, a wound, a parry, an execution, a wave), `miss`, `milestone` (Crossing Note, a broken posture, the lake breaking and the keeper rising, a shore won), `fail` and `win`.

## New engine features it uses

- **Ribbons, hair and a cape that move.** `src/strands.ts` shapes one plain ribbon and one plain lock with `sdfSweep` and `createSdfGeometry3D`, then draws them out along the curves that `src/models.ts` and `src/guardians.ts` write down, so a turn, a run or a stroke of the sword carries them along. In `KIND`, `thick` sets how thick they are, `twist` how far they turn over and `links` how softly they bend; `WIND` sets the wind; each one's own `loose` runs from 0 (close to the body) to 1 (free in the wind). With *Less shaking and flashing* on, they swing about a third as far.
- **Weave and grain that stay on the body.** `GRAIN` in `src/rig.ts` chooses what each figure is made of, and `space: 'object'` of `createSurfaceMaterial3D` keeps the pattern on its part, so it does not slide when a sleeve swings. A larger `scale` is finer, `strength` sets how dark the pattern is and `bump` how deep.
- **Hair with a sheen.** `src/rig.ts` lights the locks with `createMaterialPreset3D('hair')`. A larger `sheen` is brighter, a larger `roughness` softer.
- **The whole screen.** `src/main.ts` says `fit: 'expand'`, so a long phone has no bars at its sides while the design stays 960×540. In `src/presentation.ts`, `hold` keeps a group of controls against an edge of the screen, `backdrop` makes a picture cover it and `screenEdges` gives the four edges clear of a notch.
- **The same width of view on a tablet.** `src/world.ts` sets `game.camera.keepWidthBelow`, so a screen narrower than 16:9 sees more above and below instead of less at the sides.
- **Outlined words.** `words` in `src/presentation.ts` and `src/hud.ts` use `stroke` and `strokeColor` of `game.text`, so life, damage and the telegraphs read over ice and snow. `outline` sets the colour, and `strokeOf` the width from the size of the letters, in quarters of a unit.
- **Numbers that stand out.** `counted` in `src/presentation.ts` splits a sentence into several texts and gives its numbers a warm yellow, so what each of the three forms adds is read at a glance. `accent` changes the colour.
- **Readings that never blink.** `retainLastText` in `src/hud.ts` keeps the old figure until the new one is drawn. Use it for readings only, not for the words of a button.
- **A pause button that keeps its corner.** `src/shellLayout.ts` holds it at the top right with `game.pin`; `right` and `top` are its distances from the edges of the safe area, and the engine places it again when the window changes.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `Bone3D`, `Mesh3D`, `loadGltfFromUrl3D` | Each fighter has an independent pose and shares its model's geometry. Only optional costumes use the glTF loader here. | `src/rig.ts`, `src/models.ts`, `src/guardians.ts` |
| `AnimationMixer3D`, `createAnimationStateMachine3D`, `createAnimationClip3D` | The state machine blends 41 pose clips. Combat frames set strike timing. After sampling the clip, the rig adds footwork and secondary motion. Whole-model replacements receive `wing.act` events. | `src/rig.ts`, `src/world.ts`, `src/travellerMotion.ts`, `src/guardianMotion.ts` |
| `createTrail3D` | Trails on the scene root follow the world position of `weaponTip` on the right hand or the heron's head. The second sweep of the Twin Eaves uses `sleeveTip` on the left hand. A separate trail follows the shot. | `src/world.ts`, `src/rig.ts`, `src/guardianSigns.ts` |
| `ParticleEmitter3D` | Parry sparks: 24 additive copper sparks burst in world space at the blades' contact; also the droplets of the keeper's rise | `src/riposteIce.ts:52–55`, `:77–78`, `:111`; `src/surgingWater.ts:99–101`, `:129–131` |
| `createWater3D`, `reflection` | Water spans 106 × 106 m at a resting height of −0.32 m. The ice at 0 m has a separate reflection controlled by `iceReflection`. The surface moves between reflection updates. | `src/world.ts`, `src/splitLake.ts` |
| `game.sun.shadow` with `cascades` | Warm side light casts shadows with two 2048 px cascades. Low quality uses one 1024 px map. The scene restores prior settings on exit. | `src/world.ts`, `src/rig.ts` |
| `renderer.postProcess` (`bloom`, `dof`) | `worldLook` adds a cool rim and colour grade. Bloom uses a 0.84 threshold and `bladeGlow` intensity. Execution focus follows the blade and fighters. | `src/world.ts`, `src/executionView.ts` |
| The lock-on follow camera | `lockCamera` follows the midpoint of the two fighters in polar coordinates with `followDamping`, its distance growing with their separation and the keeper's leap, pulling back for the sinking, a flood or the Gauge Heron's second phase; the bell hall picks a bearing that shows the hammer hand and both fighters; the player's drag or right stick offsets yaw and pitch and returns; the execution takes over with a side shot | `src/lockCamera.ts:12–57`, `:65–104`; `src/world.ts`; `src/controls.ts`; `src/executionView.ts:35–63` |
| `game.hitStop`, `game.shake`, `game.burst`, `g.timeScale` | Contact stops for 25 or 80 ms. A local glint and splinters mark the blow while the struck body recoils. | `src/world.ts`, `src/rig.ts`, `src/scenes/arena.ts` |
| `game.sfx`, `createBrowserAudio`, `wing.say`, `Audio` | Scene loops, timed swing and contact cues, recorded shore echoes and voices | `src/audio.ts`, `src/scenes/arena.ts` |
| `InstancedMesh3D` | the execution's 96 shards in one draw | `src/executionView.ts:18`, `:77–91` |
| `createGeometry3D`, `createUnlitMaterial3D`, `createStandardMaterial3D`, `Texture3D` | Ice marks, sky, mountains, water, contact shadows and woodcut textures | `src/lakeInk.ts`, `src/lake.ts`, `src/surgingWater.ts`, `src/swordLight.ts`, `src/woodcut.ts` |
| `game.look`, `game.lamp` | Cool skylight, warm side light, fog, shore lamps and the parry flash | `src/world.ts`, `src/scenery.ts`, `src/riposteIce.ts` |
| `wingPlay3d` (`@egret/wing/runtime`) | stage, background, pause button, `setup`, `update` | `src/main.ts` |
| `wing.scenes` | six screens, `front` with `resume` on the title | `src/scenes/screens.ts`, `src/scenes/arena.ts`, `src/journey.ts` |
| `wing.slot3d`, `wing.act`, `wing.tag`, `wing.asset` | replaceable models, clips, named things, replaceable pictures and sounds | `world.ts`, `scenery.ts`, `splitLake.ts`, `hudArt.ts`, `audio.ts`, `controls.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `data.ts`, `tuning.ts` |
| `wing.text`, `wing.language` | two languages | everywhere |
| `wing.progress` | versioned saves | `main.ts`, `journey.ts`, `scenes/screens.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast`, `wing.ui.tokens`, `game.show`, `game.confirm` | tokens, buttons by role, reasons, Wing's sheets and confirmations fitted | `main.ts`, `presentation.ts`, `controls.ts`, `shellLayout.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | the pause items, settings and credits from the title, calm mode | `journey.ts`, `scenes/`, `world.ts` |
| `wing.commercial.track`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | analytics, events, per-frame values, the demo | `journey.ts`, `scenes/arena.ts`, `main.ts`, `autoplay.ts` |
| `game.keys`, `game.browser.pointer`, `game.hints`, `game.safe` | keys and pad, multi-touch contacts, key hints, the safe area | `controls.ts`, `hud.ts` |
| `game.tween`, `game.reducedMotion` | motion, calm play | scenes, `world.ts`, `controls.ts` |

## How it was made

Egret Wing's first-party game began with the `brief` in `wing.project.json`, Egret Engine 7.0.6 and the `action3d` template. The original eight milestones in `plan.json` were completed on 7–8 December 2026 with OpenAI Codex CLI (the tool recorded under `synthesizedBy`) and `gpt-6.2-astra`. This work included the design, code, tests, store page and art. Claude Code (Anthropic) reviewed and refined the template, processed images and wrote the original guide and English design edition.

An earlier version used four [Tripo P1 models](https://github.com/cnedwin/Egret_rebuild/blob/4d067147bcb2a400b3bf28b5f3db7e0d18922bc1/contributions/egret-wing.json#L681-L891) for `traveller-skin`, `keeper-skin`, `bell-hall` and `bell-frame`, with local rigging, hat geometry and motion. That version used Tripo credits and recorded [section 5.2 of its terms](https://www.tripo3d.ai/terms) for redistribution. Those GLBs are no longer bundled or selected. The current first-party TypeScript models, animation and lake scenery were made with assistance from Astra 6.3 Ultra using Wing's modeling kit v4 and the project's `assets/style.jpg`, portraits and seven character sheets.

The first-party work ships with Egret Wing under Apache-2.0. The game includes six instrument echoes as WAV files in `assets/`. The engine synthesizes the effects. Five local MP3 loops draw on Beethoven's public-domain Piano Sonata Op. 27 No. 2 and use no third-party recording.
