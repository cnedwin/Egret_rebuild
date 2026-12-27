# Lantern Bay Market · Egret Wing template

## From the bamboo basket to the second customer

Pick up one of Ruo’s parcels. The card above the steamer shows the dish the two parcels actually make. Drag it onto its twin or tap the matching parcel. Put the result on display, make a rice ball and serve the boatman. The counter carries a small Egret Engine 7 maker’s mark.

Return from the receipt. At the starting stall both possible next orders need a leaf parcel. Prepare two rice balls and combine them. Once the customer arrives, follow the missing ingredients on their slip. Keep the portions already promised to the customer. Only a deliberate action spends energy or combines food.

When editing recipes, change the item’s `next`, its picture and its names together. The basket reads this same table. Try changing the two menus so they no longer share a parcel. With no customer waiting the hint should then stay quiet.

## The opening basket and its assets

The 72 editable images include the new entrance, 30 dishes, 7 characters, 9 stall fronts and the ledger art. The separate reference is `assets/style.jpg`. The opening pair comes from the actual board, so reopening never supplies an extra pair.

The three cues adapt the traditional Jasmine Flower melody from the [public-domain Moo-lee-wha score](https://www.gutenberg.org/files/28729/28729-h/images/i_mooleewha.png) in John Barrow, *Travels in China* (1804), p. 316. All instruments were rendered locally without sampling a recording.

For the 7.2.1 edition, headless Edge 158 on Windows covered taps, drag, keyboard, cancellation, delivery, reload and playback continuity. Automated touch on a Galaxy Z Fold7 (Android 17, Chrome 158, 411 × 813 CSS pixels) went from the opening drag to the receipt. After reload and collection the save retained one displayed dish and 8 XP. Its 50 coins comprised 48 for the order, 1 online and 1 offline. This check did not assess listening quality or sustained frame rate.

Lantern Bay Market (灯湾夜市) is a portrait merge and idle-management game. Ruo runs a snack stall on a riverside night market. On a 7×9 board the player drags two identical dishes together to make the next tier, taps a generator (1 energy) for base ingredients, puts a dish of tier three or higher on a stall to earn coins every minute, and serves the neighbours who queue at the stalls for coins and experience. Experience lights the street lamp by lamp and opens new recipes, stalls and decorations, until the Lantern Street Feast. Counted from the files: 1 street, 7 residents (Ruo and 6 customers), 63 board cells, 3 recipe chains of 10 tiers (30 dishes), 3 generators, 3 stalls with 3 grades each (9 fronts), 8 market levels (8 lamps), 18 orders, 3 decorations, 9 daily tasks in 3 groups, 7 check-in pages, a 4-step tutorial, offline earnings for up to 8 hours with an optional double by video, 23 content tables and the 14 systems of `plan.json`. The stage is 450×800 portrait and plays with touch, mouse, keyboard and gamepad.

## The wow moment

`wing.project.json` (`wow`) and `design.md` describe a living street above the board, and fireworks for high-tier dishes.

- **The street grows.** The band above the board is the market itself. Each market level lights one more lamp, and new lamps fade in one after another. The night tint lifts as the street levels up, a stocked stall throws a pool of light, renovated stalls swap their whole front, and the six customers walk in from the bridge or the pier, queue up to three deep and leave with a paper parcel.
- **Fireworks.** Merging a dish of tier five or above (on the first and every later merge) sends a gold star from the board to the rooftops. Flowers bloom in relay along the stalls, the street and river turn warm, and the last flower's light spreads across the water: 2 flowers for tiers 5–6, 3 for 7–8, 4 for 9–10.

| Piece | Where and when |
| --- | --- |
| Trigger | `answer` in `src/feedback.ts`, on a `merge` result; `mergeBlooms` in `src/rules/fireworks.ts` reads the flower count from `tiers.fireworks` |
| Form | `celebrationMode`: `relay`, or `glow` under reduced motion |
| Route | `fireworkRoute` spreads the flowers evenly over the landmarks in `streetLayouts.fireworks`; the reflection sits at `streetLayouts.reflection` |
| Show | `lightTheQuay` in `src/scenes/fireworks.ts`: a 0.04 s hit-stop and small shake, the `rocket` sound, the star's first leg in 0.46 s and each next leg at `fireworkInterval` (0.36 s, `tuning.json`) per beat. Each flower grows in 0.25 s and fades over 0.52 s with a `bloom` sound pitched up per flower. The warm wash rises in 0.22 s on the first flower and fades over 0.64 s after the last; the reflection spreads in 0.26 s and fades over 0.72 s |
| Neighbours look up | `watchFireworks` in `src/scenes/street.ts` makes Ruo and waiting guests `cheer` through `wing.act` |
| Lamps and fronts | `buildStreet` in `src/scenes/street.ts`: lamps from `levels.lamps` at `streetLayouts.lamps`, each new one fading in over 0.58 s, 0.19 s after the last; `revealRenovation` and `revealInstall` for new fronts and decorations |
| Level-up | `apply` in `src/main.ts`: the `lamp` sound, a short flash, the level's music and a popup |
| Reported value | `highestMergedTier` and `marketLevel` through `wing.state` |

**Reduced motion.** With `game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference), `celebrationMode` returns `glow`: the street and its reflection brighten in place (0.26 s up, a 0.36 s hold, 0.45 s down), with no star, flowers, particles, shake or hit-stop. New lamps appear lit at once, walking and swaying are damped, and the level-up flash is skipped.

**In the demo.** When Wing plays by itself, `src/autoplay.ts` shows the first tier-five merge at normal speed: the two tier-four dishes rest 0.7 s, one slides onto the other (`previewDrop`), and play waits until the fireworks end. The first repeat runs at double speed, later ones in batches.

## Play and clone

For a look at the board before the first merge, tap the brass *Open stall* button on a fresh stall. Both Leaf Parcels should still be side by side in row 5. You have all 40 energy left.

Select or drag a dish. A jade frame and a plus mark other dishes you can merge with it. The last tier has no merge targets. The opening pair of leaf parcels sits in row 5, columns 3 and 4. Two taps or one drag produce a tier-three cake. Each cell keeps its own hit area even when its screen reader name is longer than the tile.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Merge or move | drag a dish onto an identical one or an empty cell, or tap one then the other | arrows or WASD move the focus, Enter picks and drops | d-pad, A |
| Display a dish | drag it onto its stall in the street, or select it and press *Display dish* | Enter on the dish ribbon | A |
| Look at a dish | hold it, or select a non-displayable dish and press *Recipe* | | |
| Prep an ingredient | the wide generator button | Space | |
| Change recipe | the arrow beside the generator | G | Y |
| Serve | *Serve* on the order strip | Tab to the strip, Enter | shoulder buttons, A |
| Pages | *Orders*, *Stalls*, *Journal* on the dock; tap a stall front | Tab cycles board, order, generator, stalls, journal, ribbon, recipes; on a page Backspace goes back and Left/Right turn tabs | B, d-pad |
| Pause (not on the title) | the button at the top right | Esc | Start |

On a fresh stall, tap the two Leaf Parcels in turn or drag one onto the other to make a tier-three cake. Select it, choose *Display dish*, prepare rice and serve Uncle Zhou for 48 coins and 8 XP. Arrows or Tab move opening focus and Enter confirms. Space or *Open stall* skips to the board. *Reopen* continues a save and shows any outstanding bill first.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. Because `wing.project.json` sets `"exampleOf": "management"`, Wing gives its agent this template's `src/`, `tests/`, `design.md`, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from the `management` skeleton.

### Direct a handover

Each guest is a single painted figure. In `src/resident-motion.ts`, tune stride and bow around the feet and set the grip relative to them. Animate the parcel separately. On Uncle Zhou’s first order, Ruo leans in with the steamer, Zhou bows to take the parcel and Ruo draws back. Check the exchange at normal speed. Pause about 0.29 seconds after delivery and look for a gap between the parcel and Ruo’s red apron. When Zhou turns left onto the quay, the parcel should stay in the same hand. With reduced motion, check that it appears in his hand at once and the reward is still clear.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` on 450×800, loading, saves (version 6), the twelve scenes, the action entry `apply`, the bill and video flow, the trading clock, autosave, analytics, `wing.state` every frame |
| `src/stage.ts` | `W`, `H` |
| `src/content.ts` | `loadMarket` (tables through `wing.table`, falling back to the packaged `tables.json`), `loadFeel` and `feel` (the four `tuning.json` values) |
| `src/data.ts` | Table types, `loadData` (indexes, derived unlock lists per level, reference checks), `MissingTable` |
| `src/state.ts` | `GameState`, `createState`, `restoreState` (migrations and offline booking), `snapshotForSave`, `recoverEnergy`, `report` |
| `src/rules.ts` | `act`, the single transaction entry: books time with `tick`, applies one action, then `sealFeast` |
| `src/rules/actions.ts` | The `Action` union (14 kinds), `Result`, `reject` |
| `src/rules/board.ts` | `generate`, `drop` (move or merge), `discard`, `countItem` |
| `src/rules/stalls.ts` | `stock`, `unstock` |
| `src/rules/prices.ts` | `stallRate`, `rate`, `accrueSales` (exact fractional coins) |
| `src/rules/clock.ts` | `tick` (guests, energy, sales, day change), `nextEnergySeconds` |
| `src/rules/orders.ts` | `deliver`, `canDeliver`, `focusedTicket` |
| `src/rules/progression.ts` | `issueTicket`, `reconcileStreet` (level and unlocks), `selectChain` |
| `src/rules/renovation.ts` | `renovationOffer`, `renovate`, `stallFacade` |
| `src/rules/guests.ts` | Street traffic: `advanceGuests`, `seatedGuest`, `depart`, `restoreQueuePlace` |
| `src/rules/opening.ts` | `recordOpeningAction`, `nextOpeningAction` (the tutorial's next real action) |
| `src/rules/offline.ts` | `bookOffline`, `claimOffline`, `restoreLedger`, `counterRows` |
| `src/rules/calendar.ts` | `localDay`, `tasksForDay`, `recordDailyEvent`, `claimTask`, `signDay`, `advanceDay` |
| `src/rules/feast.ts` | `feastProgress`, `sealFeast`, `validFeast` |
| `src/rules/fireworks.ts` | `mergeBlooms`, `celebrationMode`, `fireworkRoute` |
| `src/saved-dishes.ts` | `migrateDishReferences`: renamed dishes in old saves |
| `src/market-events.ts` | `trackEntry`, `beforeAction`, `trackAction` (analytics) |
| `src/rewarded-bill.ts` | `createBillVideo`, `hasRewardedPlacement` |
| `src/autoplay.ts` | `createAutoplay`, `marketDecision`: the demo and the balance players' decisions |
| `src/feedback.ts` | `answer` (sound, particles and popups for each result), `flyCoins`, `marketMusic`, `feastMusic`, `prepareSound` |
| `src/scene-art.ts` | `welcomeArt`, `openingArt`, `sceneArt`, `sceneTextures`: which pictures each screen needs, decoded before it shows |
| `src/art-registry.ts` | `artRegistry`: a literal mount for each declared picture slot, written by `tools/prepare-art.mjs` |
| `src/art-references.ts` | `checkArtReferences`: every table picture has a declared slot |
| `src/scenes/theme.ts` | `marketTheme`, the design tokens |
| `src/scenes/room.ts` | `room`, `arrange`, `fit`, `pageLayer`, `overlay`, `skyBar`, `shores`: where the market stands in a window of any shape |
| `src/scenes/pen.ts` | `finePen`: smooth edges for every shape drawn by hand. `plainPen`: without them |
| `src/scenes/stamps.ts` | `cutStamps`, `stamp`, `stampLayer`: the small parts that repeat, painted once into one picture |
| `src/scenes/widgets.ts` | `art` (mounts a slot), `label`, `box`, `plate`, `brass`, `broad`, `buttonArea`, `namedButtonArea`, `fitPicture`, `star` |
| `src/scenes/skin.ts` | `marketUi`: the skin interface of the whole market, how a page opens, the progress bar, the scroll thread and lines that shrink to fit |
| `src/scenes/page.ts` | `openPage`, `paperSheet`, `pageButton`, `counterBehind`: the ground of a page, its paper, its buttons and the blurred counter behind it |
| `src/scenes/counter.ts` | `buildCounter`: resource bar, order strip, dock, generator, guidance, keyboard zones |
| `src/scenes/board.ts` | `buildBoard`: cells, drag, hold, merge pop, readable cell names; `cellCenter` |
| `src/scenes/street.ts` | `buildStreet`, `revealRenovation`, `revealInstall`, `watchFireworks` |
| `src/shaders/` | the four shaders: the water, the light, the steam and the blue-and-white sketch |
| `src/scenes/market-shaders.ts`, `src/scenes/shader-shelf.ts` | get the shaders ready while the title shows; the scenes take them from the shelf, and draw as before while it is empty |
| `src/scenes/fireworks.ts` | `lightTheQuay`, `fireworksPlaying` |
| `src/scenes/ledger.ts` | `buildLedger`: the orders, stalls, receipt, goal, food, recipes and decorations pages |
| `src/scenes/bill.ts` | `buildBill`: the offline bill |
| `src/scenes/calendar.ts` | `buildCalendar`: daily tasks and check-in pages |
| `src/scenes/feast.ts` | `buildFeast` (the portrait), `drawFeastRequirements` |
| `src/scenes/display-dish.ts` | `displayDish`: the swap quote before replacing a stall's dish |
| `src/scenes/voices.ts` | `sayLine`, `greet` |

`game.mjs` only imports `src/main.ts`. Two tools sit beside the code: `tools/prepare-art.mjs` checks the art and regenerates `src/art-registry.ts`, and `tools/check-opening.mjs` plays the opening in a real browser (see *Quality it meets*). Below, modules are named by path from `src/`.

**Screens.** `main.ts` registers `title` (the interactive steamer in `welcome.ts`, with `front` and no pause), `market`, and ten pages: `orders`, `stalls`, `calendar`, `receipt`, `goal`, `food`, `chains`, `decor`, `offline` and `feast`. The title and the market share `buildCounter`; the pages are built by `buildLedger`, which hands the bill, calendar and feast to their own modules. A first merge or *Open stall* goes from the title to the market; a pending bill shows `offline` first. Pages return to the market, `receipt` follows the first delivery after 1.45 s, `feast` opens when the feast is sealed, and *Close for the night* in the pause menu returns to the title. Before each move `go` decodes the next screen's pictures (`sceneArt`).

**State.** One `GameState` (`state.ts`, version 6) holds the board, stalls and grades, wallet, energy and experience, clocks and remainders, pending bills, the calendar, tickets per stall, guests on the street, decorations, the tutorial, the first receipt, the feast snapshot and the counters `report()` sends. Wing saves `snapshotForSave` to slot `auto` (the demo uses `slot3`), after every successful action and at least every `economy.autosaveMs` (10 s) in the foreground; hiding the page saves, and showing it again books the time away.

**Rules and view.** Every input, the demo and the tests go through `act(state, data, action, now)`. It books sales and walks the street up to `now`, applies one action, and returns a `Result` that `answer` turns into sound and motion; sounds and effects never pay. `data.ts`, `state.ts`, `rules.ts`, `rules/*`, `saved-dishes.ts`, `market-events.ts`, `rewarded-bill.ts` and `autoplay.ts` import no engine value, so the tests load them directly.

**Interface.** `marketTheme` in `scenes/theme.ts` holds the tokens of `design.md`'s 界面 section, passed to `wing.ui.theme` at setup.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xf2b360` / `0x38261e` |
| `secondary` / `onSecondary` | `0x35584b` / `0xffedc6` |
| `danger` / `onDanger` | `0x964331` / `0xffedcf` |
| `surface` / `onSurface` / `muted` | `0x253b36` / `0xffedc6` / `0xd4c3a5` |
| `font` | display 34, title 26, body 18, caption 16 |
| `radius`, `height` | 17; primary 64, secondary 52, text 52 |

Each screen has one primary action. On the title it is the 332×69 *Open stall* / *Reopen*; in the market it is the 218×54 generator button, with the recipe arrow, *Orders*, *Stalls*, *Journal*, *Serve* and the selected dish's ribbon (*Display dish* or *Recipe*) around it. On a ledger page the first command without a role becomes the wide primary `wing.ui.button` at the foot (on an empty stall, *Display dish*), and the rest are secondary or danger. The bill's primary is *Collect*, with *Watch video* and *Fold receipt* as secondaries; the calendar's is *Collect* or *Stamp today*; the feast's is *Return to market*. A button with a reason is disabled and says why when pressed: the coins or market level a renovation still needs (`renFunds`, `opensAt`), a decoration or recipe not yet open, a task's progress, a full board, or a video that cannot play. On the orders page a missing dish is a row that returns to the board with its recipe's generator selected. Refused actions toast their `err_` string, and an empty generator shows the countdown to the next energy point (`energyNext`). Tap areas are at least 51×51 (`buttonArea`), and every board cell reads out its row, column, dish, tier and the action available.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 备料与回力, prep and energy (`prepEnergySpent`) | `generate`; `recoverEnergy`, `nextEnergySeconds` | `generators`, `chains`; `economy` energy fields | `preparation.test.ts` |
| 双件合成, merging (`highestMergedTier`) | `drop`; `buildBoard` | `items`, `tiers` | `board.test.ts`, `drops.test.ts`, `progression.test.ts` |
| 招牌摆摊, displaying (`stockedStalls`) | `stock`, `unstock`; `displayDish` | `stalls`, `tiers.displayable` | `stalls.test.ts` |
| 摊位流水, stall sales (`onlineSalesGold`) | `stallRate`, `accrueSales`, `tick` | `stallRates`, `stallGrades`, `economy.salesDenominator` | `sales.test.ts`, `renovation.test.ts` |
| 街坊订单, orders (`deliveredOrders`) | `deliver`, `issueTicket` | `orders` | `orders.test.ts`, `ticket-book.test.ts` |
| 开张引导, opening guide (`openingReceiptValue`) | `recordOpeningAction`, `nextOpeningAction`; the guide in `buildCounter` | `tutorial`, `openingStock`, `economy.firstOrder`, `goals` | `opening.test.ts`, `balance.test.ts` |
| 街级解锁, market levels (`marketLevel`) | `reconcileStreet`, `selectChain`; unlock lists in `loadData` | `levels`; `minLevel` of `chains`, `stalls`, `residents`, `decorations`, `orders` | `progression.test.ts` |
| 铺面翻新, renovation (`renovationGoldSpent`) | `renovationOffer`, `renovate`; `revealRenovation` | `stalls.facades`, `stalls.renovationPrices`, `stallGrades` | `renovation.test.ts` |
| 街坊排队, queues (`waitingGuests`) | `advanceGuests`, `depart`; `buildStreet` | `residents`, `streetLayouts`, `levels.guestCap`, `economy` guest fields | `street-traffic.test.ts` |
| 街饰布置, decorations (`installedDecorCount`) | `installDecor` in `rules.ts`; `revealInstall` | `decorations` | `decor.test.ts` |
| 离线收账, offline bill (`offlineGoldClaimed`) | `bookOffline`, `claimOffline`; `restoreState`; `createBillVideo`; `buildBill` | `economy.offlineCapMs` | `offline.test.ts`, `rewarded-bill.test.ts`, `restore.test.ts` |
| 今日差事, daily tasks (`taskRewardGold`) | `tasksForDay`, `recordDailyEvent`, `claimTask`; `buildCalendar` | `dailyTasks` | `daily-tasks.test.ts` |
| 七日签到, check-in (`signedDays`) | `signDay`, `signable` | `checkInRewards` | `check-in.test.ts` |
| 满街灯宴, the feast (`outcome`) | `feastProgress`, `sealFeast`, `validFeast`; `buildFeast` | `goals` (`feast`) | `feast.test.ts` |

The fireworks are covered by `fireworks.test.ts`. Each check key is sent every frame through `wing.state` (`report()`, plus `scene`); Wing's playtests check that it changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 23 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns |
| --- | ---: | --- | --- |
| `boardLayouts` | 1 | the board | `id`, `columns`, `rows`, `x`, `y`, `cellWidth`, `cellHeight` |
| `openingStock` | 3 | a starting dish (1-based cell) | `id`, `col`, `row`, `item` |
| `economy` | 1 | the market rules | `id`, `initialEnergy`, `initialGold`, `initialXp`, `energyCap`, `recoveryMs`, `salesDenominator`, `offlineCapMs`, `autosaveMs`, `firstOrder`, `firstCustomer`, `chain`, `guestIntervalMs`, `walkSpeed`, `queueCapacity` |
| `chains` | 3 | a recipe chain | `id`, `zh`, `en`, `minLevel`, `generator`, `stall` |
| `tiers` | 10 | a dish tier | `id`, `tier`, `displayable`, `fireworks` |
| `items` | 30 | a dish | `id`, `chain`, `tier`, `zh`, `en`, `slot`, `next` |
| `generators` | 3 | a generator | `id`, `zh`, `en`, `item`, `cost`, `slot`, `sound` |
| `stalls` | 3 | a stall | `id`, `zh`, `en`, `chain`, `minLevel`, `facades`, `renovationPrices` |
| `stallGrades` | 3 | a stall grade | `id`, `zh`, `en`, `grade`, `minLevel`, `multiplier` |
| `stallRates` | 8 | a base price per minute | `id`, `tier`, `perMinute` |
| `levels` | 8 | a market level | `id`, `level`, `xp`, `lamps`, `guestCap`, `music`, `intensity` |
| `orders` | 18 | an order | `id`, `zh`, `en`, `stall`, `minLevel`, `needs` (`item`, `qty`), `gold`, `xp` |
| `residents` | 7 | a character | `id`, `zh`, `en`, `slot`, `minLevel`, `preferredStall`, `customer`, `entry`, `voice` (`id`, `event`, `zh`, `en`, `pitch`, `rate`) |
| `streetLayouts` | 1 | the street (450×124) | `id`, `width`, `height`, `stalls`, `route`, `lamps`, `queue`, `fireworks`, `reflection`, `zh`, `en` |
| `tutorial` | 4 | a guide step | `id`, `action`, `item`, `zh`, `en` |
| `goals` | 2 | the first receipt and the feast | `id`, `zh`, `en`; the feast adds `goalLevel`, `stallIds`, `minGrade`, `signatureTier`, `decorIds`, `copy`, `voiceSlot`, `music`, `intensity` |
| `strings` | 104 | an interface word or line | `id`, `zh`, `en` |
| `credits` | 4 | a credits line | `id`, `role`, `name` |
| `decorations` | 3 | a decoration | `id`, `zh`, `en`, `minLevel`, `slot`, `pictureWidth`, `pictureHeight`, `x`, `y`, `streetWidth`, `streetHeight`, `swaySpeed`, `swayAngle` |
| `dailyTasks` | 9 | a daily task | `id`, `group`, `zh`, `en`, `zhDetail`, `enDetail`, `event`, `target`, `gold`, `energy`, `slot` |
| `checkInRewards` | 7 | a check-in page | `id`, `page`, `gold`, `energy`, `zh`, `en` |
| `sounds` | 22 | a synthesized sound | `id`, `recipe` |
| `music` | 3 | a scene cue | `id`, `mood`, `seed`, `tempo`, `bars`, `volume` |

How the rows connect: an item's `next` names the next tier (left `null`, it is filled by chain and tier). A chain names its generator, whose `item` is the tier-one dish, and its stall. A stall has one facade per grade and one price per step up (`renovationPrices[0]` buys grade two). A dish sells at `stallRates.perMinute` for its tier times the stall grade's `multiplier`. The `minLevel` columns of chains, stalls, residents and decorations become each level's unlock lists. Orders need dishes whose chains are open at their `minLevel`. `levels.music` and the feast's `music` name `music` rows, and `generators.sound` names a `sounds` row. `streetLayouts` positions are street coordinates; the street band starts 50 units down the screen. `loadData` reads all but `strings` and `credits`, which Wing reads for `wing.text` and its credits panel. The credits name the AI and invite the creator to put their own name.

**Recorded music.** A `music` row’s `id` selects the scene track and `volume` sets its playback level. Editing `mood`, `seed`, `tempo`, `bars` or the `intensity` fields in `levels` and `goals` leaves the recorded loop unchanged. To change the music, replace the corresponding `bay-*` audio file.

`loadData` refuses broken content with a message naming the row: a missing reference, a facade or price count that does not match the grades, a displayable tier without a price, levels out of order, a street anchor outside the route, or an open stall with no regular order it can issue.

| `tuning.json` key | Label | Value | Range |
| --- | --- | ---: | --- |
| `mergePop` | 合成回弹幅度 (merge pop) | 1.12 | 1–1.3 |
| `mergeTime` | 合成回弹时长 (merge pop seconds) | 0.18 | 0.1–0.45 |
| `coinFlight` | 铜钱飞行时长 (coin flight seconds) | 0.45 | 0.2–0.8 |
| `fireworkInterval` | 烟花接力间隔 (firework relay seconds) | 0.36 | 0.24–0.6 |

These are feel values only; `feel` reads them live through `wing.tune`. All rules numbers live in `tables.json`.

**Where the data comes from.** `loadMarket` reads every table through `wing.table`; if one is missing, it fetches the packaged `tables.json`, and `loadFeel` does the same with `tuning.json`. The tests read `tables.json` directly through `tests/market-fixture.ts`, so the game and the tests use the same file.

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en`, filling placeholders such as `{n}`; both columns carry the same placeholders. Names and descriptions live on their content rows (`zh`/`en`, `zhDetail`/`enDetail`, the feast's `copy`), chosen by `wing.language`. `release.json` carries the store text in both languages.

## How to

**Move the brass sign.** Move *Open stall* in the layout editor, then try a tall preview. Press Tab until the sign has focus. Its ring and lettering should move with the brass. Tap the new position to open the stall. In `src/scenes/welcome.ts`, keep all three on `start`.

### Add a recipe chain or a tier

1. Chain: add a `chains` row (`minLevel`, `generator`, `stall`), a `generators` row (`item` is the new tier-one dish, `cost`, `slot`, `sound`), ten `items` rows, a `stalls` row with three `facades` and two `renovationPrices`, and an anchor in `streetLayouts.stalls` (its `x` between the route's ends). Give the stall at least one regular `orders` row it can issue at its level.
2. Tier: add a `tiers` row (`displayable`, `fireworks`), a `stallRates` row if it is displayable, and one `items` row per chain; the previous tier's `next` may stay `null`. Raise `goals.feast.signatureTier` if the feast should ask for it.
3. Declare every new picture as a `sprite2d` slot in `wing.game.json` (food, generator, three fronts) and a sound if the generator names a new one.
4. Run the tests and `node tools/prepare-art.mjs --check`. `tests/progression.test.ts` merges 512 base ingredients to tier ten in every chain; `tests/artwork.test.ts` checks the slots.

### Add an order

1. Add an `orders` row: `stall`, `minLevel`, `needs` (`item`, `qty`), `gold`, `xp`. Every need's chain must be open at `minLevel`.
2. `issueTicket` draws from the stall's eligible rows with equal weight and avoids repeating the last one when it can; the opening order (`economy.firstOrder`) is issued only once.
3. Run `tests/ticket-book.test.ts` (every order appears) and the balance tests.

### Add a stall or a renovation grade

1. Stall: as in the chain steps, one `stalls` row and one `streetLayouts.stalls` anchor (`x`, `y`, `width`, `height`); queues use `streetLayouts.queue` offsets from it. The feast counts the stalls listed in `goals.feast.stallIds`.
2. Renovation price: edit `stalls.renovationPrices`.
3. New grade: add a `stallGrades` row (`grade`, `minLevel`, `multiplier`) and give every stall one more facade and one more price; `loadData` rejects a mismatch.
4. Run `tests/renovation.test.ts`, which checks every price, the nine fronts and that every renovation after the first costs more than an eight-hour bill of 5,760 coins.

### Add a decoration

1. Add a `decorations` row: `minLevel`, `slot`, the picture's size, its anchor `x`, `y` on the street, its size there, and `swaySpeed`, `swayAngle`.
2. Declare the picture as a `sprite2d` slot. The decorations page lists it, and installing it is free once unlocked.
3. Add its id to `goals.feast.decorIds` if the feast should need it. Run `tests/decor.test.ts` and `tests/feast.test.ts`.

### Add a daily task or a check-in reward

1. Task: add a `dailyTasks` row with a `group`, an `event` (`generate`, `merge`, `deliver` or `sales`), a `target`, `gold`, `energy`, a picture `slot` and names. Each calendar day takes the group at day number mod the number of groups, so a new group lengthens the rotation.
2. Check-in: add a `checkInRewards` row with the next `page` number (pages run 1, 2, 3… without gaps), `gold`, `energy` and names; the calendar shows seven pages per sheet.
3. Rewards may take energy above the cap. Run `tests/daily-tasks.test.ts`, `tests/check-in.test.ts` and `tests/template-content.test.ts`, which adds a task row and checks it is used.

### Add or replace a picture or a sound

1. Pictures are `sprite2d` slots in `wing.game.json` with a file in `assets/`, named by the tables (`items.slot`, `generators.slot`, `residents.slot`, `decorations.slot`, `dailyTasks.slot`, `stalls.facades`). Wing writes `slots.json`, the list its asset panel and preview read, from these declarations. Replace a file in the asset panel or under the same name.
2. `art` in `scenes/widgets.ts` mounts a slot from `artRegistry`, or from `wing.slots` for a slot added in the editor, so a new dish shows as soon as its row and slot exist. `checkArtReferences` (run by `tests/artwork.test.ts`) names any table row whose slot is undeclared.
3. Check the art with `node tools/prepare-art.mjs --check` (a Node that runs TypeScript, such as Node 26; the script finds the template folder by itself). It confirms that every picture a table names is declared, that every declared file exists inside the template, and that each PNG uses only the chunks Wing's texture loader accepts (`IHDR`, `IDAT`, `IEND`, `sRGB`, `gAMA`, `cHRM`), then prints how many sprite declarations it verified. Run without `--check`, it also rewrites `src/art-registry.ts` from `wing.game.json`, giving a new slot its literal mount. The game shows the new picture without this step (step 2); the literal index is for template catalogues that scan source code.
4. Sounds are recipes in the `sounds` table, and each of the 22 has a slot. A file in an `audio_sfx` slot replaces the sounds its `sounds` list names: for example, `sfx-prep` covers `prep`, `prep-candy` and `prep-tea`, and `sfx-ripples` covers the water that closes the feast music.
5. Levels 1–2 use `bay-opening` (84 BPM), level 3 onward uses `bay-market` (108 BPM) and the finale uses `bay-feast` (120 BPM). A `theme-bgm` override takes priority. A decode failure falls back to the scene cue. Receipts lower the same player to 52% of its previous volume without rewinding.
6. Voices: each resident's `voice` names an `audio_voice` slot holding a bundled Mandarin WAV. `sayLine` plays a replaced recording first, otherwise a local speech voice in the current language, otherwise the bundled file. A neighbour's first arrival or order also shows the line as a caption (`greet`).

### Change a number and check it

1. Rules numbers are in `tables.json`, feel values in `tuning.json`. Wing reads both; the tests read `tables.json` the same way.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, from the Wing folder, `node --test games/lantern-bay-market/tests/*.test.ts` on a Node that runs TypeScript directly (Node 26 here).
3. Read the `balance {...}` lines. Some tests keep today's worked numbers, as `design.md`'s 验收 does: 49 coins and 39 energy after the first receipt in `tests/balance.test.ts`, and a 5,760-coin eight-hour bill in `tests/renovation.test.ts`. A deliberate change updates both. `tests/progression.test.ts` also expects each level's `lamps` to equal its level number, and `streetLayouts.lamps` holds eight positions, so the lamp count stays tied to the market level.

## Quality it meets

**Rule tests.** `tests/` holds 24 test files with 85 tests, two fixtures (`market-fixture.ts`, `calendar-zone-fixture.ts`) and three browser helpers (`capture-first-fireworks.mjs`, `new-dish-preview.mjs`, `phone-counter.mjs`) that the test runner does not pick up; `tools/check-opening.mjs` loads them. At this revision all 85 pass under Node 26.

| Area | Files |
| --- | --- |
| Board, prep and energy | `board.test.ts`, `drops.test.ts`, `preparation.test.ts` |
| Stalls, sales and renovation | `stalls.test.ts`, `sales.test.ts`, `renovation.test.ts` |
| Orders and tickets | `orders.test.ts`, `ticket-book.test.ts` |
| Opening and levels | `opening.test.ts`, `progression.test.ts` |
| Street and decorations | `street-traffic.test.ts`, `decor.test.ts`, `fireworks.test.ts` |
| Offline bill and video | `offline.test.ts`, `rewarded-bill.test.ts` |
| Calendar | `daily-tasks.test.ts` (including time zones), `check-in.test.ts` |
| Feast | `feast.test.ts` |
| Saves | `restore.test.ts`, plus migration cases in other files |
| Content and art | `template-content.test.ts` (counts match `plan.json`, release text, edited rows win), `artwork.test.ts`, `opening-art.test.ts` |
| Whole runs | `balance.test.ts`, `autoplay-campaign.test.ts` |

**Balance tests.** `tests/balance.test.ts` plays twelve seeds three ways, with the demo's own `marketDecision`; `tests/autoplay-campaign.test.ts` runs the demo twelve times.

| Target (`design.md`, 验收) | Asserted | Printed at this revision |
| --- | --- | --- |
| First action and display | first move within 3 s, first display within 10 s | |
| First receipt | within 10–120 s, wallet 49, energy 39 | 13.2 s in all 12 runs, 6 coins a minute |
| Finish | the feast on day 3–7, visiting at 07:00, 15:00 and 23:00 for at most 20 minutes, with 1× and with 2× bills | day 4 in all 24 runs |
| Active time | median 20–55 minutes | 27.55 minutes both ways |
| Feast rate | at least 184 coins a minute | 276 |
| Renovations | six purchases, the first for 48 coins; at least three quotes that need more trading, and three later purchases that each spend at least 40% of the wallet | |
| After the feast | another order can be served | |
| Demo | twelve campaigns reach the feast and seven check-ins with one missed morning | all 12 |

**Browser check.** `tools/check-opening.mjs` serves the template to headless Chromium through Playwright, with the cache disabled and the network held to 2 Mbit/s and 30 ms latency. It waits for the opening pictures and checks their budgets: the blocking opening set under 320,000 bytes, and the title's pictures and the transfer each under 400,000. It then drags the two opening parcels together with real touch events, checks the saved board, and fails on any page error or Wing warning. Three flags load the helpers in `tests/`: `--phone` runs the phone pass in both languages (`tests/phone-counter.mjs`), `--new-dish` checks a newly added dish in Wing's Preview (`tests/new-dish-preview.mjs`), and `--showcase` captures the demo's first fireworks (`tests/capture-first-fireworks.mjs`). It needs `WING_STUDIO_ROOT` (a Wing installation), `WING_RUNTIME_ROOT` (a Wing export with `runtime/` and `vendor/`) and Playwright.

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (104 rows), `zh`/`en` on content rows, `release.json`; the language in Wing's settings |
| Title | the playable opening board, *Open stall* / *Reopen*, *Settings* and *Credits* |
| Pause | `pauseButton` in `wingPlay`, Esc and Start, *Save market* and *Close for the night* through `wing.pause.items` |
| Saves | `wing.progress.configure` at version 6 with migrations from 0–5, a save after every successful action, autosave every 10 s, renamed-dish migration |
| Offline | bills for up to 8 hours, one serial per bill, collect once or double by rewarded video |
| Interface | `marketTheme` through `wing.ui.theme`, one primary per screen, disabled buttons that say why |
| Phone | drag or tap-tap, 51-unit tap areas, 58×51 board cells, readable cell names |
| New player | four guide steps with notes, highlighted cell, ribbon or generator, the first receipt |
| Music and sounds | Three OGG cues with an optional `theme-bgm` override, 22 reworked sounds and 8 retained Mandarin lines |
| Calm | glow instead of fireworks, no shake, instant lamps, damped motion |
| Credits | the `credits` table names the AI and leaves room for the creator |
| Store page | `release.json`: version 1.0.0, name, summary, description, six keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `level_start`, `level_resume` | entering the market | `trackEntry` |
| `level_win`, `level_start` | each level gained; `level_win` again when the feast opens | `trackAction` |
| `tutorial_step`, `tutorial_complete` | guide steps | `trackAction` |
| `upgrade` | a renovation | `trackAction` |
| `action_failed` | any refused action, with its reason | `trackAction` |
| `order_complete` | the first receipt | `main.ts` |
| `offline_claim`, `daily_task_claim`, `calendar_stamp`, `decoration_installed`, `feast_complete` | those moments | `main.ts` |

## New abilities it uses

These come from what engine 7.3 to 7.5 added. Each line says where it is, why it is done so and what to change.

- **It fills a phone's screen** (`fit: 'expand'` and `wholeWindow` in `main.ts`, `arrange` in `scenes/room.ts`): the design stays 450×800. A long phone gives its extra height to the night sky and the street, and the counter moves down to the thumb. The resource bar keeps clear of a notch, and a wide window shows the bay at night on both sides. `reach` in `room.ts` limits how far a page grows at one end. On a plain monitor `sharpness` in `room.ts` works out a `pixelRatio` that draws as many pixels as it shows, so that words and dishes stay sharp in a large window; phones and finer screens have two for each unit anyway. It is not `'screen'`: on a 4K or a very wide monitor that gives an uneven number, with which words that have a shadow are not drawn, and a blur takes more than a frame may hold.
- **The calendar is an album that opens** (`scenes/calendar.ts`, `scenes/skin.ts`): it is made of the windows, tabs, pages, scrolling lists and bars of `createSkinUi`. With more errands or stamp days the list scrolls by itself and makes only the rows in sight. `album.height` says how high the album is, and `opening` how it comes and goes. The skin interface has no keyboard focus, so `update` takes the arrow keys, Enter and a pad.
- **The cover grows by itself** (`slices` in `scenes/skin.ts`): `calendar-paper` is stretched in nine parts, and its knots, tassel and laces keep their shape. For another cover, set the four numbers to the pixels of its edges that may not be stretched.
- **The counter behind goes out of focus** (`counterBehind` in `scenes/page.ts`): while the album opens, the `blurRadius` of `renderEffect` takes the street and the board out of focus, and brings them back as it closes. The radius is a whole number from 0 to 8; here it is 6.
- **A merge is lit from behind** (`shine` in `scenes/board.ts`): only the dish just made gets a `glow`, one at a time, gone in 0.85 seconds. `blur` sets how wide the light is; too much `strength` turns it into a patch with a hard edge.
- **Words on a picture** (`scenes/street.ts`, `scenes/welcome.ts`, `scenes/counter.ts`, `feedback.ts`): the street's name, the title, the numbers and the rising words are one text each with a `stroke`, and the title has a `shadow`. Installed native packages draw the outline alone, so the contrast of the words and their outline has to do by itself.
- **Numbers catch the eye first** (`scenes/counter.ts`, `scenes/calendar.ts`): a serving that an order still lacks is red, and turns green with a tick once it is there. In a row of the calendar the progress is a run of its own, larger and in another colour.
- **Light is a gradient, not a stack of circles** (`scenes/fireworks.ts`, `scenes/steamer.ts`, `scenes/street.ts`): lamps and fireworks use `beginRadialGradientFill` with `blendMode = 'add'`. The colour stops say how the light fades from its middle to its edge.
- **Smooth edges** (`scenes/pen.ts`): `finePen` sets the `smoothing` of shapes drawn by hand, so that round corners and thin lines have no steps. It is 0.7 of a pixel of the screen, and half a unit of the design at least; more makes them look soft. Shapes that fill the screen, fade out by themselves or are a hundred fine strokes turn it off with `broad` in `widgets.ts`: a smooth edge takes several times the triangles, and an installed package draws only so many in a frame. Small things that move all the time (the ferry, steam, petals) and the counter that goes out of focus behind a page use `plainPen`, which has none either.
- **Small parts that repeat share one picture** (`scenes/stamps.ts`): the level badge and the shadow of every dish, the wells of the board, the celadon saucer and the tick of an order are each drawn once. At the start `cutStamps` paints them into one picture, as fine as the canvas (`game.browser.textureFromPixels`), and `Mesh2D` puts them wherever they stand, with four corners to each. When anything on a page moves, the engine sends every corner of the page again, so fewer corners make every frame cheaper. To change a colour or a size, edit the `coats` of that part in `designs`. For a new part, add its name to `Stamp` and describe it in `designs`.
- **The bay on the board is painted once** (`scenes/bay-glaze.ts`): while the title shows, `flattenBay` hands the drawing of the bay to `game.browser.textureFromStaticGraphics`, which makes one picture of it. The board then shows that picture, with four corners in place of some nine thousand, and every thin stroke in it has a smooth edge. Until the picture is ready, and in an installed package, which cannot make one yet, the bay is drawn as before. Both come from `drawBay`, so that is the one place to change the scene.

With *Reduce shaking and flashes* on, the album only fades in, the blur behind it is halved, and neither the light of a merge, the falling seal nor its sparks appear.

### Shaders of its own

The four shaders are in `src/shaders/`, one to a file, and the shader window of Wing has a slider for each number. `src/scenes/market-shaders.ts` gets them ready while the title shows, and the scenes take them from `src/scenes/shader-shelf.ts`. On a device that does not support them, the game is drawn as before and plays the same.

- **The water of the bay moves** (`bayRipple.ts`, a material on the river of `street.ts` and on the picture under the board in `bay-glaze.ts`): one shader, and each picture has its own numbers. `shore` is the height in the picture where the water begins, `sway` how far it moves, `shimmer` how bright the lamps break on it. Keep it faint under the board, so that the dishes stay in front.
- **Lantern light runs over what to tap** (`lanternShine.ts`, a material): the opening button, the prep button, the serve button, the main button of a page and the dishes of the top tiers share this one shader. Each has its own `area`, `strength` and `delay`, so they do not light up together. `period` is the seconds between two passes, `width` the width of the band.
- **A new dish comes out of its steam** (`steamRise.ts`, a material, `steam` in `board.ts`): each dish has its own `progress` and `seed`, so several that are made together do not look the same. The length is set in `steam`, now 0.7 seconds.
- **A stall that is not open yet is a blue-and-white sketch** (`underglaze.ts`, a filter, `ledger.ts` and `street.ts`): it sees the finished group, so the cart and its shadow become one drawing. When a stall opens, `fired` runs from 0 to 1 and the colors come out from the wheels up. `ink` is the color of the line, `paper` that of the porcelain. There is one at a time.

With *Reduce shaking and flashes* on, the water stands still, no light runs, a dish simply appears and a new stall has its colors at once. The sketch on the page does not move anyway and stays.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `wingPlay` (`@egret/wing/runtime`) | stage, a full window, background, pause button, `setup`, `update`, `arrange` | `main.ts`, `scenes/room.ts` |
| `createSkinUi` | the windows, tabs, lists and bars of the calendar | `scenes/skin.ts`, `scenes/calendar.ts` |
| `renderEffect` | the blur behind, the light of a merge | `scenes/page.ts`, `scenes/board.ts` |
| `wing.scenes` | twelve screens, `front` on the title | `main.ts` |
| `wing.table`, `wing.tune` | tables and feel values | `content.ts` |
| `wing.text`, `wing.language` | two languages | scenes, `main.ts` |
| `wing.progress` | versioned saves with migrations | `main.ts`, `scenes/counter.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast` | tokens, buttons by role, reasons | `main.ts`, `scenes/ledger.ts`, `scenes/bill.ts`, `scenes/calendar.ts`, `scenes/feast.ts` |
| `wing.pause`, `wing.settings`, `wing.credits` | pause menu, settings, credits | `main.ts`, `scenes/counter.ts`, `scenes/voices.ts` |
| `wing.slot2d`, `wing.slots`, `wing.asset`, `wing.act` | replaceable pictures and their actions | `art-registry.ts`, `scenes/widgets.ts`, `scene-art.ts`, `scenes/street.ts`, `scenes/feast.ts` |
| `wing.say` | bundled and replaced voice lines | `scenes/voices.ts` |
| `wing.commercial.track`, `wing.commercial.rewardedAd` | analytics, the double bill | `market-events.ts`, `main.ts` |
| `wing.juice.popup`, `wing.emitEvent`, `wing.tag`, `wing.state`, `wing.autoplay` | popups, events, named parts, per-frame values, the demo | `feedback.ts`, `main.ts`, scenes |
| `game.gestures`, `game.onTap`, `game.button`, `game.keys`, `game.hints` | drag and hold, taps, readable buttons, keys, key hints | `scenes/board.ts`, `scenes/widgets.ts`, `scenes/counter.ts` |
| `game.confirm`, `game.toast` | swap and discard quotes, messages | `scenes/display-dish.ts`, `scenes/ledger.ts`, `main.ts`, `feedback.ts` |
| `game.tween`, `after`, `burst`, `shake`, `hitStop`, `flash` | motion and feedback | scenes, `feedback.ts`, `main.ts` |
| `game.sfx`, `bindScore` | action sounds, cue changes and pause | `feedback.ts`, `score.ts`, `main.ts` |
| `game.browser.loadTexture` | decoding a screen's pictures before it shows | `scene-art.ts` |
| `game.browser.textureFromPixels`, `Mesh2D`, `createTexturedGeometry2D`, `createSharedMaterial2D` | the small parts that repeat | `scenes/stamps.ts`, `main.ts` |
| `game.browser.textureFromStaticGraphics`, `Bitmap` | the bay on the board | `scenes/bay-glaze.ts`, `main.ts` |
| `createShader2D`, `createShaderMaterial2D`, `createShaderFilter2D`, `prepareShaders2D` | the water, the light, the steam and the blue-and-white sketch | `src/shaders/`, `scenes/market-shaders.ts`, `scenes/shader-shelf.ts` |
| `game.reducedMotion`, `game.timeScale` | calm play, demo speed | scenes, `main.ts` |
| `game.sprite`, `rect`, `circle`, `text`, Graphics, `clipRect` | drawing | scenes |

## How it was made

**Original edition (7.0.6)**

Lantern Bay Market was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI (`synthesizedBy` in `wing.project.json`), from the written brief kept there as `brief`, on Egret Engine 7.0.6. The agent wrote the design document (`design.md`) and a plan of seven milestones (`plan.json`, all marked done in `wing.project.json`), built each milestone against the rule and balance tests, and checked the game in browser playtests (pictures in `.wing/shots/`). The same agent drew the pictures, starting from the style frame `assets/style.jpg`, wrote the sound and music recipes and synthesized the eight Mandarin voice lines. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
