# Lamplit Verse · Egret Wing template

## Read the seal before you commit

Hold a slip under the crane. Its leaves and caption identify the season, rank and word. Tap it to take that word to the desk. The vermilion egret in the upper margin is the Egret Engine 7 signature.

Try both seal orders on the opening trio. Drag the first seal over the second and hold. The proposed line scores 150, short of the 180 target. Release to exchange them. Slide the seal back and you can see the winning 200 before you play. Trying an order costs no play or discard. When the verse unfolds, look for the words you chose under the flying crane.

Open with the first slip (苔), then choose 荷 and 砧. A gold impression marks where each slip lands in hand order. Submit the line to score 200 against the first target of 180. With reduced motion, the selected slips and score remain visible.

The crane and moon frame the first choice. The first seat opens onto morning reeds. The six cues adapt bars 1–4 of [Bach’s Prelude BWV 846](https://imslp.org/wiki/Das_wohltemperierte_Klavier_I%2C_BWV_846-869_(Bach%2C_Johann_Sebastian)) from the 1722 manuscript. Tempo, register and timbre distinguish the scenes. The audio was rendered from the score without third-party recordings.

Lamplit Verse (灯痕诗社) is a portrait roguelike scoring deckbuilder set at a poetry society of old China, with no playing cards and no gambling. The deck is 48 word slips, the four seasons with ranks 1 to 12, each slip a single character. At a seat the player holds eight slips, chooses one to five, orders them into a line and plays it: the line is read as one of twelve original verse forms, each with a base score and a multiplier; every slip adds its rank to the base, and the equipped seals, at most five, then act from left to right on the running base and multiplier, so their order changes the score. A seat allows four plays and two discards; reaching the target wins it, and running out of plays short of it ends the run. A run is eight stops of three seats each (small, middle and large), the large seat hosted with an edict that bends the rules, and the host of each stop writes a sample line of its own from a separate deck. Every won seat pays wen and opens the Poetry Atelier, which sells two of thirty seals, one of three slip finishes and one of twelve form volumes. Counted from the files: 8 stops and 24 seats, 8 hosts with 8 edicts, 8 stop verses, 48 slips, 12 verse forms, 30 seals, 3 finishes, 12 volumes, 5 price classes, 16 tables, 117 picture slots (111 pictures and 6 family fallbacks), 20 sounds, 6 recorded themes, 32 voice slots and the 10 systems of `plan.json`. The stage is 450×800 portrait and plays with touch, mouse, keyboard and gamepad.

## The wow moment

The brief in `wing.project.json` names the moment and asks for it to be seen in the demo too: after a play the slips light up one by one as they score, the equipped seals come down in order and splash red paste, and every trigger bumps the score and raises the pitch one step; when the multiplier climbs very high the ink on the whole desk starts to spread; and the final total burns through the target like fire and leaves a line of verse with burning gold edges on the paper.

The opening hand shows all of it. With *Moss*, *Lotus* and *Fulling Stone* (spring 2, summer 3, autumn 4) and the two starting seals *Vermilion Touch* and *Returning Tide*, the five beats fall at 220, 390, 560, 780 and 1000 ms and the score climbs 36, 42, 50, 100, 200. The last beat takes the multiplier to 8, the first seat's ink threshold, so the desk floods with ink; at 1230 ms the fire starts on the 180-point target, the verse *From mossy stone, a lamp lights the heart of the stream.* is legible at 1830 ms, and the desk is handed back at 3030 ms (`tests/recital.test.ts`).

| Piece | Where and when |
| --- | --- |
| Commit first | `play` in `src/scenes/table.ts` calls `submitSelected` (`src/rules.ts`): `evaluateVerse` (`src/verse.ts`) returns the bill, an ordered list of `ScoreStep`s holding the base and multiplier before and after every slip and seal. The play is spent, the score and any reward are paid and the receipt is written, and the desk saves before the show begins |
| Timeline | `scoreRecital` (`src/recital.ts`) turns the bill into beats: `leadMs` (220 ms) before the first, `cardBeat` (0.17 s) between slips, `sealBeat` (0.22 s) between seals and `capMs` (380 ms) for the *Gather the Soot* cap. A beat gets a note only when it changes the score. `createScoreShow` (`src/scenes/score-show.ts`) plays the beats and rebases after a slow frame, so each beat has a frame of its own |
| Slips light | `strike`: the slip's node takes a gold `glow` render effect (blur 5, strength 2.6), 9 flakes of gold leaf burst from it, `wing.juice.squash` presses it, a gold stroke flies from it to the big number and `+n` rises over it (`wing.juice.popup`); `sfx-glyph` plays |
| Seals stamp | `prepareStamp` brings the seal's picture down from 61 units above, turned −12° and at 1.23×, over the time left to its beat. On the beat it squashes and fades, 23 drops of cinnabar splash, the screen shakes (2.3 for 0.09 s) with a 0.027 s hit-stop, a red square fills the tally and `sfx-seal` plays. A seal whose condition fails only traces a grey ring and reads *Inactive*; one closed by *Shutter the Lamp* reads *Sealed* |
| Bump and pitch | Each scoring beat calls `scoreTone` (`src/sound.ts`): `sfx-step` at `recitalPitch(n)`, the pentatonic D, E, G, A, B from D4, an octave higher every five notes, so every beat sounds higher than the one before. The bitmap number rolls to the new subtotal over 0.11 s while its holder snaps from 1.15× back to 1 in 0.15 s; the `B × M` line under it updates, and `onBeat` moves the desk's score and meter |
| The ink spreads | Each seat's `bloomMultiplier` (8 at the first seat, 14 for the rest of the first stop, 18 at the second stop, 22 at the third to fifth, 24 at the sixth to eighth) marks the first beat whose multiplier reaches it, or the start when the form already does. `startBloom` shows the wash, writes *Ink bloom*, bursts 13 ink dots and plays `sfx-bloom`; over 0.68 s the wash, which is the `fx-ink` picture in one dark colour, grows from the rim of the inkstone beside *Forms* past the farthest corner of the screen |
| Burning through | At `settleAt` (`settleMs`, 230 ms after the last beat), when the seat crosses its target for the first time, `scorch` sets the number to the seat's total, shakes (3 for 0.14 s) with a 0.045 s hit-stop and plays `sfx-burn`. `revealPoem` runs eight tongues of flame from the score to the target slip in 0.31 s while a torn-edged mask eats the target paper away, with embers and gold flecks |
| The gold-edged verse | The stop's verse is set on a strip of `folio` paper whose lettering carries an `outline` render effect in gold (`0xffbd51`). From 0.13 s, a rectangular clip opens over 0.47 s. A separate burnt edge follows it, sparing the landscape and crane a moving polygon mask. Each slip in the line contributes its own illustrated fragment in `src/scenes/poem-scroll.ts`. It is legible `revealMs` (600 ms) after the burn starts, and `poemHoldMs` (1.2 s) is counted from the first fully uncovered frame. The desk then goes to the receipt, which shows the verse again on its folio |
| Reported | `submitSelected` writes `lastInscriptionId` and the scroll's `verseIds`; `lastHandScore`, `sealOrder` and `lastInscriptionId` reach Wing through `wing.state` |

**Reduced motion.** The show's `calm()` is `wing.settings.values.calm || game.reducedMotion` (Wing's *Reduce shaking and flashes*, or the system preference). Seals then appear in place without the drop and fade as they stamp, and no particles, flying strokes, squash, shake or hit-stop play; popups do not rise and the number changes without rolling. The ink wash appears at once and lighter (alpha 0.2 instead of 0.5), the target slip simply disappears, and the verse is uncovered whole. The glow, the order of beats, the numbers and the rising notes stay. The ink page-turn between scenes is skipped.

**In the demo.** When Wing plays by itself (`wing.autoplay`), `src/autoplay.ts` acts through the desk's and the shop's own controls (`tableActions`, `shopActions`) with the policies the balance test uses (`chooseTableTurn`, `chooseWares`). It waits 0.4 s on the title and starts a run. At the first seat the hand is untouched, so `chooseHand` returns the opening trio, which it selects slip by slip and plays at 1×: the whole wow moment on the first hand. The first receipt stays readable, then the first shop is browsed visibly: *Spring Path* is bought and spring 2 *Moss* is gilded at the mounting bench. At the second seat it shows one redraft and carries the winning hand straight to its receipt. From then on it plays one legal hand per tick while the receipt page stays up, shops and moves on, at 8× during the first stop and 14× after; it opens the scroll once, when the second verse is filed, and goes back to the desk at 3× for the first crossing hand of the second half on which all five seals strike (or, failing that, a crossing hand at the last stop).

## Play and clone

For a blank line, tap *Take your seat*. To bring a word with you, tap one of the three slips instead. On a fresh scroll the first seat asks for 180 points either way.

| Action | Touch or mouse | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Take a seat, go on writing, leave the receipt for the shop | the wide button | Enter | A |
| Read the scroll | *Read the scroll* on the receipt or the last page | J, ← → turn its pages | Y, the d-pad turns its pages, B closes it |
| Select or unselect a slip | tap it | arrows move the focus, Space | d-pad, A |
| Reorder | drag a slip onto another slip, or a seal onto another seal; drag a slip onto a poem position to put it in that place in the line | [ and ] move the focused slip or seal | LB, RB |
| Read a slip or seal | hold it for half a second, or tap a seal; with a mouse, hover over it and read the line above the rack | Space on a seal | A on a seal |
| Compose (play) | *Compose · n* | Enter | Y |
| Discard | *Discard · n* | D | X |
| Forms book | *Forms* | G | Back |
| The host's sample | tap the host's strip; *Listen again* | H; R hears it again | Y on the host's page |
| Close a sheet | *Close*, or tap outside it | Esc (G too on the desk and in the forms book) | B |
| Shop | tap a ticket, then the red lacquer button; drag seals along the case; *Next seat* | 1–4 tickets, ← → between them, ↓ into the case and Shift + ← → to move a seal, Enter buys, L ledger, T trial, G forms, N leaves | d-pad, A, B |
| Mounting bench | tap a season, then a slip, then the red lacquer button | Q and E change season, arrows change rank, Enter mounts, Backspace or Esc returns | LB, RB, d-pad, A, B |
| Pause | the button at the top right | Esc | Start |

The title screen is the ferry's lamp desk under *Volume I · Mosslight Ferry*, the title and the goal *Compose with 1–5 slips. Win 24 seats to bind your scroll.*, with the three opening slips laid out under *Three words to begin*. Tapping one starts a run with that slip already selected; *Take your seat*, Enter or Space start one too. *Settings* and *Credits* sit in a row at the foot. With an unfinished run the three slips are the saved hand, the wide button reads *Continue scroll*, and *Start a new scroll* asks before it replaces the run; after a finished run the button reads *Write again*. The title reads a save only once `isRestorable` (`rules.ts`) finds that it holds together with the tables loaded now; a save that does not, such as one written before a clone changed its seats or slips, is not offered, and the line under the slips says *This scroll could not be read. Start a new one.* At the first seat, until the opening line has been played once, the form line under the host's strip reads *Choose Moss, Lotus, Fulling Stone* and the engine's hint at the foot names the selection control for the device in use.

In Egret Wing's project hub a template's card offers 试玩母版 (play the original), 导读 (this guide) and 克隆为我的项目 (clone as my project). Cloning makes a project of your own; the template stays as it is. The game was built on the `tabletop` skeleton (`skeleton` in `wing.project.json`), and with `"exampleOf": "tabletop"` there Wing gives its agent this template's `src/`, `tests/`, design, `plan.json`, `tables.json`, `release.json` and this guide as the worked example when a new game starts from that skeleton.

## Architecture map

| Module | What it holds |
| --- | --- |
| `src/main.ts` | Entry: `wingPlay` with a page of 450×800, `fit: 'expand'` to fill the screen, `arrange` to place everything again when the window changes, and the pause button at (416, 36); `prepareCatalog`, the session, `fitShellSheets`; `wing.ui.theme`; the scene music and `routeButtonKeys`; the screens and the desk registered; *Save and leave* in the pause menu; the opening shelf's pictures warmed; every frame the seat's seconds, `wing.scenes.step`, `autoplay` and `wing.state` |
| `src/stage.ts` | `W`, `H` |
| `src/data.ts` | Row types; `data`, the loaded catalog; `loadData` (the 14 content tables through `wing.table`); `validateReferences` (15 foreign keys) |
| `src/catalog-setup.ts` | `prepareCatalog`: `loadData`, the sliders, the credits switched by language |
| `src/tuning.ts` | `configureTiming`, `timing`: the eight sliders through `wing.tune` |
| `src/words.ts` | `text`, a wrapper of `wing.text` |
| `src/state.ts` | `ScoreStep`, `Bill`, `Receipt`, `GameState` (version 1), `emptyState`, the single `state`, `report` |
| `src/verse.ts` | The scorer: `evaluateVerse` (the form, word points, finishes, edicts and seals into one bill), `matches`, `sealUnits`, `craftContribution`, `patternStats`, `playLimit`, `legalLines` |
| `src/rules.ts` | The run: `beginRun`, `openEncounter`, `toggleCard`, `moveCard`, `moveSeal`, `preview`, `scoreCards`, `prospectiveScore`, `discardSelected`, `submitSelected`, `enterShop`, `leaveShop`; the player's policy `chooseHand`, `chooseTurn`; `isRestorable` (save validation, which changes nothing) and `restore` |
| `src/host.ts` | `shuffleIds`, `replaceSlips`, `verseContext`, `discardAllowance`, `seatContext`, `chooseHostLine`, `makeHostSample` |
| `src/market.ts` | `stockShelf`, `quoteSeal`, `buySeal`, `quoteMaterial`, `buyMaterial`, `quoteBook`, `buyBook`, `validMarket` |
| `src/recital.ts` | `scoreRecital` (a bill into timed beats, notes, the bloom, the burn and the reading hold), `recitalPitch` |
| `src/impressions.ts` | `recordedImpressions` (each seal of a bill struck, inactive or frozen, with its gain), `onePlaceEarlier` |
| `src/inscriptions.ts` | `inscribedPages`: the scroll's leaves from the receipts |
| `src/turn-policy.ts` | `chooseTableTurn`: `chooseHand` and `chooseTurn`, and at the *Shutter the Lamp* seat every order of the seals rehearsed |
| `src/shop-policy.ts` | `chooseWares`, `multiplyLast` |
| `src/session.ts` | `prepare` (saves and the ink page-turn), `checkpoint`, `recover`, `navigate`, `startRun`, `resume`, `returnToRun`, `visitShop`, `purchaseSeal`, `purchaseMaterial`, `purchaseBook`, `depart`, `finishReceipt`, `tutorialComplete`; the analytics moments |
| `src/autoplay.ts` | `autoplay`: the demo through the displayed controls |
| `src/sound.ts` | `scores` (generated music), `effects` (the 20 sound recipes), `music`, `sfx`, `scoreTone` |
| `src/scene-music.ts` | `prepareSceneMusic`, `playSceneMusic`: the recorded themes on an HTML audio element, `theme-bgm` first, generated music when a file fails |
| `src/button-keys.ts` | `routeButtonKeys`: Enter and Space on a focused button stay with that button across a scene change |
| `src/scenes/table.ts` | Registers `table`: `Desk` (header, host strip, seal case, draft, rack, buttons; tap, hold, drag, hover and keys; the detail sheets and the host's page; `play` into the score show), `tableActions` |
| `src/scenes/score-show.ts` | `createScoreShow`, `prepareScoreShow`: the recital on the desk |
| `src/scenes/desk-art.ts` | The palette; the calligraphy face of a line (`lettering`, `setLetteringLanguage`), the face of a plain line (`setPlainFace`) and the measures that fit a line before it is made (`measure`, `measurePlain`, `squeeze`, `fitted`); `words`, `outlined` (with an outline), `paragraph`, `plate`, `slip`, `seal`, `cardName`, `cardDetail`, `localized` |
| `src/scenes/desk-paper.ts` | `paperSceneScope` (a scope owned by the scene), `paperBacking` (nine-slice borders), `cacheFace` and `Face` (slip faces shared as textures, drawn at one scale both ways) |
| `src/scenes/face-renderer.ts` | `renderFace`: a slip face captured and baked through a retained WebGL2 layer host with readback |
| `src/scenes/art-slots.ts` | `cardArt`, `sealArt`, `editArt`, `bookArt`, `hostArt`: the picture's own slot, or its family's; `viewArt`, `deskArt`: the views and the desk, which stand still |
| `src/scenes/chapter-paper.ts` | `fitLine`, `page` (a backdrop leaf, whose groups share the extra height of a tall screen through `row`), `dusk` (the shade behind a title), `folioStrip` (a strip of the folio as a nine-slice), `gilded` (ink with a gilt edge), `poem` (a verse on it) |
| `src/scenes/window-weather.ts` | `revealWindow`: marks that drift once over a stop's window view |
| `src/scenes/screens.ts` | Registers `title`, `result`, `shop` and `end`: the title, the receipt, the bound scroll and the loss page, `finalMargin` |
| `src/scenes/print-shop.ts` | `Shop` (tickets, the case, the account line, the preview of a new seal), `setupShop`, `updateShop`, `shopActions` |
| `src/scenes/shop-sheets.ts` | `trialSheet`, `ledgerSheet`, `choiceSheet`: the shop's trial ledger, its seat ledger and the choice of a seal to replace |
| `src/scenes/mounting-bench.ts` | `openBench`: the mounting bench, twelve slips a season and the slip before and after side by side |
| `src/scenes/folio.ts` | `openFolio`: the forms book and the seal folio, two lists that scroll, the count of each form and the reversible trial of each seal |
| `src/scenes/windows.ts` | `Windows`: the sheets of paper over a scene: opening and closing, turning a page, buttons, keys and pad |
| `src/scenes/paper-ui.ts` | `paperUi` (`createSkinUi` in the art slots of the game), `inkedLine`, `fitRuns`, `rimmed` (a round card with a line around it), `lacquerButton`, `formRow`, `sealRow` |
| `src/scenes/lacquer.ts` | `lacquer`, `lacquered`: the red and the teal lacquer of a button, over Wing's buttons and the skins' alike |
| `src/scenes/ink-words.ts` | `sumInks`, `inkNumbers`, `tint`: the colours of a sum, a number and a rule |
| `src/scenes/lamp-light.ts` | `lampGlow`, `lampLight` (a light), `rim` (how wide an outline is), `sayPoints` (points that rise) |
| `src/scenes/pen.ts` | `fine`: smooth edges |
| `src/scenes/stand.ts`, `src/scenes/arrange.ts` | `standOn`, `deskPlaces`: how a page stands on each screen; `openStand`, `followStand`, `arrangeScene`: a change of the window handed to the scene in play |
| `src/scenes/backdrop.ts` | `backdrop`: the view that fills the screen, with the same picture out of focus beside the page in a wide window |
| `src/scenes/depth.ts` | `softenBehind`, `sceneEffect`, `behindWindows`, `stepsAside`: the scene out of focus behind a window, its own glows resting, the pause button out of the way |
| `src/scenes/names.ts` | `Names`: what a screen reader is told, put away while a window is open |
| `src/scenes/journal.ts` | Registers `journal`: `BookReader`, `journalActions` |
| `src/scenes/shell-layout.ts` | `fitShellSheets` (Wing's pause, settings and credits views in the theme), `fitQuestions` (`game.confirm` with the safe choice as the primary), `findPauseCorner`, `placePauseCorner`, `pauseAt`, `frontRowY` |

`game.mjs` only imports `src/main.ts`. `types/` holds the engine's declarations that `tsconfig.json` maps the imports to. `tests/catalog.ts` loads `tables.json` and `tuning.json` for the tests, and `tests/visual/` holds two browser checks of a served build (see *Quality it meets*). Below, modules are named by path from `src/`.

**Screens.** Six scenes are registered: `title`, `result` (*Verse accepted*), `shop` (*Poetry Atelier*) and `end` in `scenes/screens.ts`, with the shop's body in `scenes/print-shop.ts`; `table` (*Writing desk*) in `scenes/table.ts`; and `journal` (*Poetry scroll*) in `scenes/journal.ts`. A run goes title → table, then for every won seat result → shop → table; leaving the 24th shop binds the scroll and goes to `end` as a win, and a seat whose last play falls short goes to `end` as a loss once its show has finished. `journal` opens from `result` and `end` and returns there. The forms book and the seal folio (`scenes/folio.ts`), the slip and seal details and the host's page are sheets over the desk; the mounting bench (`scenes/mounting-bench.ts`), the choice of a seal to replace, the trial ledger and the seat ledger (`scenes/shop-sheets.ts`) are sheets over the shop. `scenes/windows.ts` opens and closes all of them, and the scene behind goes out of focus. `title` and `end` cannot be paused. `navigate` (`session.ts`) saves, except on the way to `title` and `journal`, and turns the page with the ink transition; a scene entered directly, as Wing's preview can, restores the saved run first (`recover`).

**State.** All data lives in `state`, one `GameState` (version 1): the seed; the phase, the run's outcome and the seat's; the seat index and its seconds; the host's sample (`HostSample`: its own deck, hand and piles, the clue, its allowances, copies of the player's seals, finishes and levels at entry, and its bill); the receipts (each a seat's score, target, reward, discards and bill, with the context it was scored in); the filed verses; the hand, deck, spent and discarded piles and the selection; the seal order; the finish of each slip (`cardEdits`) and the level of each form (`bookLevels`); the shelf and the purchases; the score, target, plays and discards left, the purse and the last bill; and the record of best hand, games and wins. `checkpoint` (`session.ts`) saves it through `wing.progress` at version 1 to the slot `auto` after each selection, reorder, discard and play, each purchase and departure, and each scene change except to the title and the scroll; the record and the tutorial flag are kept apart with `wing.save` (`poetryRecord`, `learnedOpening`). A play is paid and saved before its show, so a game closed mid-show continues after it without paying twice. `isRestorable` (`rules.ts`) refuses a save that does not hold together, without touching the run in progress, and `restore` loads only a save it accepts: the four piles must make the 48 slips, the receipts must match the seats cleared, the verses and the host's sample must agree with the tables, and `validMarket` (`market.ts`) replays every purchase against the purse, the shelf and the case. Targets and prices are kept as issued, so retuning the tables never changes a run in progress (`tests/volume.test.ts`, `tests/market.test.ts`).

**Rules and view.** Every input, the demo and the tests go through the same rule calls (`toggleCard`, `moveCard`, `moveSeal`, `discardSelected`, `submitSelected`, `enterShop`, `leaveShop`, `buySeal`, `buyMaterial`, `buyBook`). `evaluateVerse` is the one scorer: the desk's preview, the play, the host's sample, the shop's previews and trials, the forms book, the seal folio, the loss page's reorder suggestion and both policies call it, and the scenes replay the bills it returns. The rules modules (`data.ts`, `state.ts`, `verse.ts`, `rules.ts`, `host.ts`, `market.ts`, `recital.ts`, `impressions.ts`, `inscriptions.ts`, `turn-policy.ts`, `shop-policy.ts`, `tuning.ts`) load no engine value, so the tests import them directly.

**Interface.** `main.ts` passes the tokens of the *Interface* section of `design.md` to `wing.ui.theme`; `fitShellSheets` (`scenes/shell-layout.ts`) lays out Wing's pause, settings and credits views with them, each as high as what it holds, with the closing action as the tall primary button at the foot, and `fitQuestions` turns every confirmation into a red lacquer *Cancel* that keeps the current state, with the change above it in the danger colour and the window as high as the question is long. The desk's own colours are in `scenes/desk-art.ts` (`ink`, `paper`, `gold`, `pale`, `muted`, `teal`, `hair`). A line of calligraphy is set in a CSS family list, which the engine draws and `measure` measures alike, each character in the first face of the list the device has: `lettering` gives a line with Latin letters the book serifs (Georgia, Palatino Linotype, Book Antiqua, Palatino, Times New Roman, Noto Serif) and Chinese and numbers the Kai and Song faces (KaiTi, STKaiti, Kaiti SC, KaiTi_GB2312, Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun), each list ending in the browser's serif. Every line that must fit a box is measured as the engine will draw it, a plain line in the game's own font (`setPlainFace`, `measure`), and set smaller or narrowed (`fitLine`, `fitted`, `squeeze`) before it is made. While a sheet is open over the desk or the shop, Escape and a pad's Start close it first, and Wing's pause menu opens only on the bare desk or shop (`back` of `Desk` and `Shop`, given to `wing.pause.back`); a question of the game's own is a modal view, over which Wing's pause menu does not open.

| Token | Value |
| --- | --- |
| `primary` / `onPrimary` | `0xd04c2e` / `0xfff7d7` |
| `secondary` / `onSecondary` | `0x16464a` / `0xf4eee0` |
| `danger` / `onDanger` | `0x913b32` / `0xfff5e7` |
| `surface` / `onSurface` / `muted` | `0x172b2b` / `0xf5ebd7` / `0xbfcac0` |
| `font` | display 46, title 30, body 22, caption 16 |
| `radius`, `height` | 8; primary 68, secondary 56, text 56 |

The desk is laid out in bands: the seat's name, score, target and purse in 0–102, the host's strip and the preview in 102–254, the seal case and *Forms* in 254–340, the five poem positions at y 408, the two rows of the rack at 525 and 620, and *Discard* and *Compose* at 708. These are the places on a page 800 high; on a taller phone `deskPlaces` in `scenes/stand.ts` gives the extra height to the preview, the case, the poem positions and the rack, and the buttons stay on the lower edge of the screen. Each screen has one primary action:

| Screen | Primary | Others |
| --- | --- | --- |
| Title | *Take your seat*; *Continue scroll* with an unfinished run; *Write again* after a finished one | the three slips; *Start a new scroll* (asks first); *Settings*, *Credits* |
| Writing desk | *Compose · n* | *Discard · n*, *Forms*, the host's strip, the slips and seals, pause |
| A slip or a seal | *Close* | *Earlier*, *Later* |
| The host's page | *Close* | *Listen again* |
| Forms | *Close* | *Seal folio · 30*, *Selected line* (*Last hand* in the shop), *Opening trio*, the twelve forms, *Previous*, *Contents*, *Next* |
| A seal's trial | *Reverse the seals* | *Previous*, *Contents*, *Next* |
| Verse accepted | *Visit the atelier* | *Read the scroll* |
| Poetry scroll | *Back to receipt* or *Back to the ending* | *Previous leaf*, *Next leaf* |
| Poetry Atelier | *Buy this seal · n*, *Replace seal · n*, *Choose old seal*, *Choose a slip* or *Study volume · n* | *Next seat* (*Bind scroll* at the last shop), the four tickets, the seal case, the seat ledger, the trial ledger |
| Mounting bench | *Mount slip · n* or *Remount slip · n* | *Back to shop*, the four seasons, the twelve slips |
| Choosing a seal to replace | *Use slot n* | *Cancel* |
| Trial ledger | *Close* | *With purchase* / *Your seal case* |
| Seat ledger | *Close* | |
| A confirmation | *Cancel* | the change, in the danger colour |
| *Eight chapters bound*, *The lamp dims* | *Write again* | *Read the scroll*, *Back to title* |

A disabled button says why, and a refused action toasts its reason with `sfx-no`. *Compose* reads *Choose one to five slips* with nothing selected, *No plays left this seat*, or *Play up to 4 slips here. A larger draft may be discarded.* at the *Short Letter* seat; *Discard* reads *No discards left this seat*; a sixth slip toasts *A line holds up to five slips*. In the shop a purchase short of wen reads *Need n more*, and an item reads *Sold*, *Already applied* or *Fully studied*.

## Systems

Test files are in `tests/`.

| System in `plan.json` (check key) | Code | Data | Tests |
| --- | --- | --- | --- |
| 笺架与换稿, the slip rack and redrafts (`discardsUsed`) | `toggleCard`, `moveCard`, `discardSelected`, `openEncounter`; `replaceSlips`; `select`, `discard`, `move`, `placeDraft` of `Desk` | `runRules` (`handSize`, `maxSelected`, `plays`, `discards`, `openingCards`), `playSlots` | `encounter.test.ts`, `journey.test.ts`, `verse.test.ts` |
| 辨体计分, reading the form and scoring (`lastHandScore`) | `evaluateVerse`, `matches`, `craftContribution`, `patternStats`; `submitSelected`; `scoreRecital`; `createScoreShow` | `patterns`, `cards`, `seasons` | `scoring.test.ts`, `verse.test.ts`, `recital.test.ts`, `template.test.ts` |
| 依次用印, seals in order (`sealOrder`) | the seal loop of `evaluateVerse`, `sealUnits`; `moveSeal`; the seal pieces of `Desk` and the case of `Shop`; `multiplyLast`, `chooseTableTurn` | `seals`; `runRules.maxSeals`, `startingSeals` | `seals.test.ts`, `seal-folio.test.ts`, `impressions.test.ts`, `scoring.test.ts` |
| 八关赴会, eight stops (`clearedEncounters`) | `beginRun`, `openEncounter`, `submitSelected`, `enterShop`, `leaveShop`; `navigate`, `depart`; `scenes/screens.ts` | `stages`, `encounters` | `journey.test.ts`, `encounter.test.ts`, `four-hosts.test.ts`, `volume.test.ts` |
| 对席示句, the host's sample line (`hostSampleScore`) | `makeHostSample`, `chooseHostLine`, `seatContext`; `hostStrip`, `hostPage`, `recite` of `Desk` | `hosts` (`sampleZh`/`sampleEn`, `lineZh`/`lineEn`, `gesture`); `encounters` (`shortLimit`, `shortBonus`, `seasonBonus`); `runRules` (`hostThresholdDivisor`, `hostDiscardBatch`) | `host.test.ts`, `seat-context.test.ts`, `late-edicts.test.ts` |
| 金边留诗, the gold-edged verse (`lastInscriptionId`) | `submitSelected`; `inscribedPages`; `scorch`, `revealPoem`; `poem`; `scenes/journal.ts` | `verses`, `stages.verseId` | `inscriptions.test.ts`, `recital.test.ts`, `journey.test.ts` |
| 小铺润笔, the shop and the purse (`feeBalance`) | `stockShelf`, `quoteSeal`, `buySeal`, `validMarket`; `purchaseSeal`; `Shop`; `chooseWares` | `prices`, `openingStalls`, `encounters.fee`; `runRules` (`startingFee`, `remainingPlayBonusCap`, `shopReserve`) | `market.test.ts`, `atelier-run.test.ts`, `encounter.test.ts` |
| 装池改笺, mounting slips (`modifiedCardCount`) | `quoteMaterial`, `buyMaterial`; `craftContribution`; `openBench` | `edits` | `workshop.test.ts` |
| 诗集研读, studying volumes (`totalBookLevels`) | `quoteBook`, `buyBook`; `patternStats`; `scenes/folio.ts` | `books` | `study.test.ts`, `workshop.test.ts` |
| 主人命题, host edicts (`activeEdictId`) | the edict cases of `evaluateVerse`, `playLimit`, `discardAllowance`, `verseContext`; `report`; `edictCaption` of `Desk` | `hosts` (`edict`, `edictZh`, `edictEn`), `encounters.hasEdict` | `four-hosts.test.ts`, `late-edicts.test.ts`, `host.test.ts`, `journey.test.ts` |

Each check key is sent every frame through `wing.state` by `main.ts`: `report()` in `state.ts`, plus `scene` and `seatOutcome`. `activeEdictId` is the edict's operation while a large seat is open and empty otherwise. `outcome` reads `playing` until the end screen (or the scroll opened from it) is showing, then `won` or `lost`. Wing's playtests check that each key changes or increases as `plan.json` expects.

## Content as data

`tables.json` holds 16 tables, each a `label` and `rows`.

| Table | Rows | A row is | Columns | Read by |
| --- | ---: | --- | --- | --- |
| `seasons` | 4 | a season | `id`, `zh`, `en`, `color` (its name's colour on a slip) | `matches` (*Four Seasons, One Light* counts them), `slip`, `tint`, `openBench`, `edictCaption` |
| `cards` | 48 | a slip | `id`, `slotId`, `season`, `rank`, `zh`, `en` | everything; `evaluateVerse`, `slip` |
| `patterns` | 12 | a verse form | `id`, `zh`, `en`, `priority`, `condition`, `count`, `argument`, `base`, `multiplier`, `descriptionZh`, `descriptionEn`, `exampleIds` | `evaluateVerse`, `patternStats`, the forms book |
| `seals` | 30 | a seal | `id`, `zh`, `en`, `condition`, `operation`, `value`, `priceId`, `slot`, `shortZh`, `shortEn`, `descriptionZh`, `descriptionEn`, `sample` | `evaluateVerse`, `market.ts`, `seal` (`desk-art.ts`), the shop, the seal folio |
| `prices` | 5 | a price class | `id`, `amount` | `stockShelf`, the seal folio |
| `edits` | 3 | a slip finish | `id`, `zh`, `en`, `slot`, `operation`, `value`, `descriptionZh`, `descriptionEn`, `bandColor`, `priceId` | `craftContribution`, `market.ts`, `openBench`, `slip` |
| `books` | 12 | a form volume | `id`, `zh`, `en`, `patternId`, `slot`, `maxLevel`, `basePerLevel`, `multiplierPerLevel`, `priceId` | `patternStats`, `stockShelf`, `quoteBook`, the forms book |
| `openingStalls` | 2 | a fixed shelf | `id`, `encounterId`, `sealIds`, `editId`, `bookId` | `stockShelf`, `chooseWares`, `finishPurchase`, `main.ts` |
| `playSlots` | 5 | a poem position | `id`, `order`, `x`, `y` | `draftAt` of `Desk` |
| `stages` | 8 | a stop | `id`, `zh`, `en`, `hostId`, `verseId`, `view`, `windowLight` (`shape`, `x`, `y`, `dx`, `dy`, `tint`) | `rules.ts`, `host.ts`, `inscriptions.ts`, `Desk`, `scenes/screens.ts`, `revealWindow` |
| `encounters` | 24 | a seat, in play order | `id`, `stageId`, `seat` (`small`, `middle`, `large`), `target`, `fee`, `shortBonus`, `shortLimit`, `seasonBonus`, `hasEdict`, `bloomMultiplier` | `openEncounter`, `submitSelected`, `chooseHostLine`, `discardAllowance`, the score show |
| `hosts` | 8 | a host | `id`, `zh`, `en`, `slot`, `edict` (`operation`, `value`), `edictZh`, `edictEn`, `lineZh`, `lineEn`, `sampleZh`, `sampleEn`, `gesture` (`reach`, `bow`, `lift`) | `verseContext`, `discardAllowance`, `Desk`, the scroll |
| `verses` | 8 | a stop's verse | `id`, `zh`, `en` | the score show, `poem`, `inscribedPages` |
| `runRules` | 1 | the rules of a run | see *The rules row* | everything, as `data.runRules[0]` |
| `strings` | 176 | an interface word or line | `id`, `zh`, `en` | `wing.text` |
| `credits` | 3 | a credits line | `id`, `role`, `name`, `roleEn`, `nameEn` | Wing's credits panel; `prepareCatalog` |

**The rules row.** `runRules` has one row, `standard`.

| Group | Columns (value) |
| --- | --- |
| A seat | `handSize` (8), `maxSelected` (5), `plays` (4), `discards` (2) |
| The case | `maxSeals` (5), `startingSeals` (`s01`, `s02`) |
| The purse | `startingFee` (3), `remainingPlayBonusCap` (2) |
| The first hand | `openingCards` (`spring2`, `summer3`, `autumn4`) |
| The host | `hostThresholdDivisor` (4), `hostDiscardBatch` (3) |
| Policies | `shopReserve` (2), `discardBatch` (3), `alternateHandPeriod` (10) |

**A form row.** `evaluateVerse` takes, among the rows whose `condition` the whole ordered line meets, the one of highest `priority`. `count` is the exact number of slips the form needs (0 for any), and `argument` the condition's number:

| `condition` | Met when | `argument` | Forms |
| --- | --- | --- | --- |
| `any` | always | | *Gathered Words* |
| `pair`, `sameRank` | every slip has the same rank | | *Twin Lanterns*, *Three Mountains Echo* |
| `seasonSum` | one season, ranks summing to the argument | 13 | *Moonfold Fan* |
| `ascending` | each rank the argument more than the one on its left | 1 | *Three Steps Across*, *Five Words on the Shoal* |
| `sumToLast` | the first two ranks sum to the third | | *Stars Cradle the Moon* |
| `twoPairs`, `threeAndTwo` | exactly two ranks, one of them twice | | *Doors Across Water*, *Voices Around a Pillar* |
| `oneSeason` | at least the argument's slips, all one season | 4 | *Courtyard of One Season* |
| `fourSeasons` | the argument's number of seasons | 4 | *A Year at Table* |
| `seasonRun` | `ascending`, with every season present | 1 | *Four Seasons, One Light* |

**A seal row.** A seal acts in its place on the running base and multiplier: `addBase` adds `value` once per unit, `addMultiplier` likewise, and `multiplyMultiplier` multiplies the multiplier by `value` once. `sealUnits` counts the units of its `condition` (0 means it does not trigger); conditions with `minCount` need that many slips. `sample` is the line the seal folio shows, which must fire the seal.

| `condition.type` | Units | Seals |
| --- | --- | --- |
| `always` | 1 | s01, s02 |
| `perSeason` (`season`), `perRank` (`min`, `max`) | one per matching slip | s03–s06, s07, s08 |
| `length` (`count`) | 1 at exactly that many slips | s09–s13 |
| `repeatedRank`, `distinctRanks` | 1 | s14, s15 |
| `sameSeasonEnds`, `differentSeasonEnds`, `sameRankEnds` | 1 | s16, s17, s18 |
| `pairSum` (`sum`), `balancedParity` | 1 | s19, s20 |
| `lastEven`, `firstOdd`, `increasing`, `decreasing` | 1 | s21–s24 |
| `baseAtLeast`, `multiplierAtLeast` (`threshold`) | 1, read from the running base or multiplier | s25, s26 |
| `firstPlay`, `lastPlay`, `usedDiscard` | 1, read from the seat's allowances before this play | s27, s28, s29 |
| `hasEditedSlip` | 1 | s30 |

**An edict.** A host's `edict` acts only at seats with `hasEdict` true, for the player and the host alike; the season it names is the clue's, the season of the host's first slip.

| `operation` (`value`) | Host | What it changes | Where |
| --- | --- | --- | --- |
| `seasonDeduct` (2) | Tao Tinglu | word points of slips in the clue's season, minus the value, to 0 | `evaluateVerse` |
| `firstZero` | Ruan Yiqing | the first slip's word points, to 0 | `evaluateVerse` |
| `maxPlayCards` (4) | Cen Liubai | slips per play; a discard may still take 5 | `playLimit` |
| `duplicateMultiplierDeduct` (1) | Du Lianggui | the starting multiplier when a rank repeats, minus the value, to 1 | `evaluateVerse` |
| `discardLimit` (1) | Qiao Yanchi | discards at the seat, for each side | `discardAllowance` |
| `seasonZero` | Xi Wenhuang | word points of slips in the clue's season, to 0 | `evaluateVerse` |
| `preSealBaseCap` (65) | Ni Dielan | the base after the slips, capped before the first seal | `evaluateVerse`, a silent beat in `scoreRecital` |
| `freezeRightSeal` (1) | Yan Shouwei | the rightmost seal, which does nothing | `evaluateVerse`, the veil in `refreshPieces`, `chooseTableTurn` |

How the rows connect: a slip's `season` names a `seasons` row; a stop's `hostId` and `verseId` name a `hosts` and a `verses` row, and a seat's `stageId` a stop; seals, finishes and volumes name a `prices` row in `priceId`; a volume's `patternId` names a form; a fixed shelf names its seat, two seals, a finish and a volume; a form's `exampleIds` and the rules' `openingCards` name slips, and `startingSeals` seals. `loadData` checks all fifteen of these references. Every `slot` (`slotId` for slips, `view` for stops) names a picture slot of `wing.game.json`, and the hosts' voice slots are `voice-<id>-sample` and `voice-<id>-edict`, each with a `-en` version. Wing reads `strings` for `wing.text` and `credits` for its credits panel. The three credits lines (design and programming, original artwork, music adaptation and sound design) name the AI in both languages; a creator replaces `name` and `nameEn` with their own.

**The sliders.** `tuning.json` holds 8 values; `timing` in `tuning.ts` reads them live through `wing.tune`, and `scoreRecital` turns them into the beats of the show.

| Group | Keys (default) |
| --- | --- |
| Writing (落笔) | `cardBeat` (0.17 s), `leadMs` (220), `capMs` (380), `settleMs` (230), `revealMs` (600), `poemHoldMs` (1200), `restMs` (240) |
| Stamping (落印) | `sealBeat` (0.22 s) |

**Where the data comes from.** `loadData` asks `wing.table` for each of the 14 content tables and stops with *tables.json 缺少内容* when one is missing or empty; `validateReferences` then stops with the table, the one-based row, its id and the field of a reference that names no row. The catalog is replaced only when every table has loaded and checked, so a broken edit leaves the previous content in place (`tests/scoring.test.ts`). In Wing the tables and sliders are those of the project; the tests load `tables.json` and `tuning.json` themselves through `tests/catalog.ts` (`loadTestTables`, and `loadChapterSlice` for tests of the first stops).

**Two languages.** `wing.text(id, params)` returns the `strings` row's `zh` or `en` with placeholders such as `{n}` filled. Names and descriptions sit on their content rows (`zh`/`en`, `descriptionZh`/`descriptionEn`, `shortZh`/`shortEn`, `edictZh`/`edictEn`, `lineZh`/`lineEn`, `sampleZh`/`sampleEn`), chosen by `localized` from `wing.language`. A slip shows its Chinese character in both languages, with the English word under it in English. English lines are measured and fitted (`fitLine`, `paragraph`), and a long English verse is split into two lines at the space nearest its middle. `prepareCatalog` switches each credits line's `role` and `name` when the language changes, and `release.json` carries the store text in both languages.

## How to

**Test the seat button with the keyboard.** `routeButtonKeys` in `src/button-keys.ts` keeps a press with the button that took it. Focus *Take your seat*, hold Enter until you are seated, then release it. The first line should still be empty. On another fresh scroll, focus the same button and try Space. The desk should open only on release.

### Add a verse form

1. Add a `patterns` row with a new `id`, `zh`, `en`, `descriptionZh`, `descriptionEn`, `base`, `multiplier`, a `condition` from *A form row* with its `count` and `argument`, `exampleIds` (slip ids that make the form: the forms book shows them, and `tests/verse.test.ts` scores every row's example) and a `priority`. The matching row of highest priority wins, so a stricter form needs a higher priority than the looser forms it overlaps.
2. A volume for it is a `books` row with `patternId` set to the new id, `slot` `book-cover`, `maxLevel`, `basePerLevel`, `multiplierPerLevel` and `priceId` `book`; from then on the shop can draw it. Without one the form still scores and appears in the forms book (`tests/template.test.ts` adds such a row), but cannot be studied.
3. Raise `patterns` (and `books`) in `plan.json`'s `scale.counts`: `tests/template.test.ts` requires every table's row count to match it. `tests/scoring.test.ts` pins twelve forms; update it with the table.
4. A new kind of condition is code: a member of `Pattern['condition']` (`data.ts`), a case in `matches` (`verse.ts`), and positive and neighbouring negative lines in `tests/verse.test.ts`.

### Add a seal and decide where its order matters

1. Add a `seals` row: `id`, names, `shortZh` and `shortEn` (the stone's caption), `descriptionZh` and `descriptionEn`, `condition` (see *A seal row*), `operation`, `value`, `priceId` (`sealSmall`, `sealMedium` or `sealFar`), `slot` `seal-<id>` and a `sample`: slip ids and a seal order that fire it, with `firstPlay`, `lastPlay`, `usedDiscard` or `cardEdits` when its condition reads them. The seal folio plays the sample, and *Reverse the seals* plays it backwards. From the third seat on, the shop draws it like any seal not owned.
2. Decide where its order matters. Seals resolve from left to right on the running B and M, and the hand scores B × M at the end. An `addBase` seal therefore adds the same points wherever it stands; an `addMultiplier` seal is doubled by every `multiplyMultiplier` seal to its right and not by those to its left (*Vermilion Touch* then *Returning Tide* gives ×8, the other way ×6); and a seal that reads `baseAtLeast` or `multiplierAtLeast` sees only what the seals to its left have added (the *Ink Eye* and *Closed Casement* sample scores 948 in its order and 294 reversed). At the *Shutter the Lamp* seat the rightmost seal does nothing, so the order also chooses which seal is silenced. The demo and the balance policy move the first multiplying seal to the end after a purchase (`multiplyLast`) and rehearse every order at that seat (`chooseTableTurn`).
3. Declare `seal-<id>` as a `sprite2d` slot in `wing.game.json` with its PNG in `assets/`, and add it to the art list of the design. Until it has a picture, `sealArt` (`scenes/art-slots.ts`) shows the family slot `seal`.
4. Raise `seals` in `plan.json`. `tests/scoring.test.ts`, `tests/seals.test.ts` (the ids and price classes) and `tests/seal-folio.test.ts` pin the thirty: update them, and add the seal's cases to `tests/seals.test.ts`.
5. A new condition type is code in `Seal['condition']` (`data.ts`) and `sealUnits` (`verse.ts`); a new operation is a case in the seal loop of `evaluateVerse`.

### Add a host and its edict

1. A host is a `hosts` row: `id`, names, `slot` `host-<id>`, `edict` (`operation` and `value`), `edictZh` and `edictEn` (the edict's name), `lineZh` and `lineEn` (said at the large seat), `sampleZh` and `sampleEn` (said at the other two) and `gesture` (`reach`, `bow`, `lift`: how the portrait leans on entry). A stop names it in `hostId`.
2. Declare its picture slot and its four `audio_voice` slots, `voice-<id>-sample`, `voice-<id>-edict` and their `-en` versions, with the words in `line`. `recite` (`scenes/table.ts`) plays the slot through `wing.say` when it holds a recording, and otherwise falls back to speech or a chime.
3. The edict reuses one of the eight operations of *An edict* with its own `value`, or is new code: a member of `Edict['operation']` (`data.ts`); its effect where it acts (`evaluateVerse` for word points, the starting multiplier, the cap or the seals; `playLimit` for slips per play; `discardAllowance` for discards); its name in the save check `validContext` (`rules.ts`); a `strings` row `desk_edict_<operation>` for the caption under the host (`edictCaption`: `{s}` the clue's season, `{v}` the value, `{d}` the slip limit); and tests beside `tests/late-edicts.test.ts`.
4. Raise `hosts` in `plan.json`; `tests/host.test.ts`, `tests/four-hosts.test.ts` and `tests/volume.test.ts` pin the shipped hosts and edicts.

### Add a stop or a seat

1. A stop is a `stages` row: `id`, names, `hostId`, `verseId` (a new `verses` row with `zh` and `en`), `view` (its `view-<id>` picture, the backdrop of the desk, the receipt and the scroll) and an optional `windowLight` (`shape` one of `ripple`, `rain`, `down`, `petal`, `silver`, `snow`, `smoke` and `ember`, with `x`, `y`, `dx`, `dy` and `tint`).
2. Its seats are `encounters` rows: `stageId`, `seat` (`small`, `middle` or `large`), `target`, `fee`, `hasEdict` (true at the large seat), `bloomMultiplier` (where the ink spreads), and the host's tastes `shortLimit`, `shortBonus` and `seasonBonus`. Seats are played in table order, and the run is won on leaving the shop of the last row. A fixed shelf for a seat is an `openingStalls` row with its `encounterId`.
3. No code changes: the scroll, the receipts and the binding read the stops and seats. The bound scroll lays its leaves out four to a row and was arranged for eight (`boundLeaves` in `scenes/screens.ts`).
4. Tests pin the shipped route: `tests/volume.test.ts` (8 stops, 24 seats, 128 wen of stipends, the last four stops' targets, verses and edicts), `tests/host.test.ts` and `tests/four-hosts.test.ts`, and the balance targets were set for 24 seats. Raise `stages`, `encounters`, `hosts` and `verses` in `plan.json`.

### Change the shop prices

1. The five `prices` rows hold every price: `sealSmall` 5, `sealMedium` 8, `sealFar` 11, `edit` 4 and `book` 5. Seals, finishes and volumes name theirs in `priceId`.
2. `stockShelf` copies the amount onto each offer when a seat opens, so a shelf already issued, and every receipt, keeps its price after a change (`tests/market.test.ts`).
3. What a seat pays is its `fee` plus one wen per play left, at most `remainingPlayBonusCap` (2); the purse starts at `startingFee` (3). The policies keep `shopReserve` (2) wen after a purchase.
4. `tests/seals.test.ts` pins the five classes, and `tests/market.test.ts`, `tests/workshop.test.ts`, `tests/atelier-run.test.ts` and `tests/encounter.test.ts` work through today's purse (3 + 6 = 9, a 5-wen seal and a 4-wen finish). Run the balance test, whose income check (128–176 wen a finished run) follows the stipends.

### Add a slip finish or a volume

1. A finish is an `edits` row: `id`, names, `slot` `edit-<id>`, `operation` (`addPoints`: the rank plus the value; `multiplyRank`: the rank times the value, while the form still reads the printed rank; `addMultiplier`: the value added to the running multiplier as the slip is read), `value`, `descriptionZh` and `descriptionEn`, `bandColor` (the band across the slip that names its finish) and `priceId`. The shop's material stall draws one finish a shelf. Edicts that touch word points apply after the finish.
2. A new operation is code in `Edit['operation']` (`data.ts`), `craftContribution` (`verse.ts`) and the column `quoteMaterial` compares (`market.ts`).
3. A volume: see *Add a verse form*, step 2. All twelve share the `book-cover` picture; the shelf draws only volumes below their `maxLevel`, and when every one is full the stall reads *Fully studied*.
4. Raise `edits` or `books` in `plan.json`. `tests/workshop.test.ts` and `tests/study.test.ts` check the shipped three finishes and twelve volumes.

### Change a number and check it

1. Rules and content are in `tables.json`; the beats of the show are the sliders of `tuning.json`. Wing reads both, and the tests read the same files.
2. Run the tests: Wing runs them with Node's test runner after each milestone; locally, `node --test tests/*.test.ts` in the template folder, on a Node that runs TypeScript directly (Node 26 here).
3. Read the lines the tests print. `tests/volume.test.ts` prints `balance`: the strong and casual wins over seeds 1–60, the losses per seat, the plays left at each seat, and for seeds 1–12 the wins, the mean minutes, the plays and the hands that bloomed. `tests/journey.test.ts`, `tests/four-hosts.test.ts` and `tests/atelier-run.test.ts` print `slice` lines for the first stops. The assertions are listed in *Quality it meets*, and the targets are in the *Acceptance* section of `design.md`.
4. Some tests pin shipped numbers: 200 and 150 for the opening line (`tests/scoring.test.ts`), 248 and 370 with Gold Dust (`tests/workshop.test.ts`) and 310 with one volume (`tests/study.test.ts`), six wen for the first receipt on twelve seeds (`tests/encounter.test.ts`), the beat times and ink thresholds (`tests/recital.test.ts`), the prices (`tests/seals.test.ts`) and the last four stops (`tests/volume.test.ts`). A deliberate change updates them and the design with it.

### Replace a picture or a sound

1. Pictures are the 117 `sprite2d` slots of `wing.game.json`, with their files in `assets/`: PNGs where a picture has transparency, JPEGs (quality 0.86) for the opaque slip faces, the folio and the backdrops; Wing writes `slots.json`, the list its asset panel and preview read, from them. Replace a file under the same name or through the asset panel. The tables name the pictures they use (`cards.slotId`, `seals.slot`, `edits.slot`, `books.slot`, `stages.view`, `hosts.slot`).
2. Six of the slots are family fallbacks (`card`, `seal`, `edit`, `book`, `view`, `host`), declared with the file of one member: `cardArt` and its siblings (`scenes/art-slots.ts`) mount a picture's own slot when it has a file and the family slot otherwise, so a new slip, seal, finish, volume, stop or host shows a picture before its own is drawn.
3. A slip face is cached as a texture (`cacheFace`, `scenes/desk-paper.ts`); when Wing swaps a replaced picture into the mounted slot, the face is captured again. `slip-border` and `panel-border` are cut as nine-slices with 14-pixel corners, and `folio` with 16 by 12 wherever it is shown (`folioStrip`: the receipt and the scroll, the burning verse of the score show and the loss page); keep the corners within those insets. A slot draws its picture stretched to the box it is given, so each picture is stored in its box's shape: the hosts 242×216 for a 121×108 box (the figure centred on clear columns), the backdrops 9:16, the desk top 360×438 for 450×548 (its inkstone at the top right), the fee note 130×87, and pictures at about twice their largest drawn size. A replacement of another shape is stretched.
4. `score-glyphs` is the bitmap font's page: thirteen glyphs of 48×68 in one row, `0123456789+×=` (`frames` in `scenes/score-show.ts`). `fx-ink` is the mask of the page-turn and the ink that spreads itself (`wetInk` takes its shape and gives it one colour); `fx-cinnabar`, `fx-gold`, `fx-ember` and `fx-ink` are the particle textures.
5. Sounds are the 20 recipes of `effects` in `src/sound.ts` (`game.sfx.define`), each with an `audio_sfx` slot `sfx-<name>` whose `sounds` list names it; a file there replaces it. The recipes are keyed by their full names (`'sfx-open'`), because Wing keeps a sound's slot in `slots.json` only when the code names the sound.
6. Music: the six themes are MP3 files (64 kbps mono at 22.05 kHz, a format every browser plays) in `audio_bgm` slots (`theme-front` on the title, `theme-table` at small and middle seats, `theme-host` at large seats, `theme-shop` in the shop, `theme-end` at each receipt and on the bound scroll, `theme-end-loss` on the loss page), played by `scene-music.ts` on a looping HTML audio element that pauses with the game, the page and the music volume. Each file's LAME header records the encoder's delay and padding; Edge trims them and decodes each theme to exactly the samples of its original, so it loops without a gap. A replacement should carry the same header. A file in `theme-bgm` replaces them all, and when a theme fails to load the engine plays a generated score from `scores` in `src/sound.ts` (`game.music.play`).
7. The 32 `audio_voice` slots hold no recording yet. With one, `wing.say` plays it; without, `recite` has a local speech voice of the current language say the host's line and the words of its sample at the voice volume, and where there is none the sample's slips chime by rank. The line is always shown on the desk as well.
8. `assets/style.jpg` is the style frame the pictures were drawn from; no slot uses it.

## Quality it meets

**Rule tests.** `tests/` holds 19 test files with 81 tests and the fixture `tests/catalog.ts`; they import the rules modules and read `tables.json`, `tuning.json` and `plan.json`. At this revision all 81 pass with Wing's runner under Node 26 in about fifteen seconds, most of it the balance run.

| File | Tests | Covers |
| --- | ---: | --- |
| `atelier-run.test.ts` | 1 | six seats on public seeds fund the opening seal and the gilding, then the *Three Steps Across* volume, every purchase surviving a save (a `slice` line) |
| `encounter.test.ts` | 7 | eight unique slips a deal with the opening trio in front, replayable by seed; a discard of five keeps the other positions and never returns used slips; an exact target on the last play wins and one point short loses; four real plays to the loss page; a reload keeps selection, order and resources without paying twice; a save written for other tables (a seat past the last, a slip that no longer exists, no run at all) is refused and the check changes nothing; the first receipt pays six on twelve seeds |
| `four-hosts.test.ts` | 4 | *Short Letter*'s four written and five discarded slips; *Measured Shadows* after study and before finishes and seals; twelve seats, four hosts and four leaves with every seat stamped once (a `slice` line); a loss at the third stop keeps the earlier eight entries |
| `host.test.ts` | 4 | the first four hosts' twelve seats with their targets and fees; a host redraws at most twice and never discards its clue or its chosen words; small and middle tastes change the choice but not the posted score; the first two edicts change word points and keep the form and the seal order |
| `impressions.test.ts` | 1 | the loss page's gains per seal, and the one-place-earlier replay under the same freeze |
| `inscriptions.test.ts` | 2 | the first accepted seat opens one leaf with 200 points, target 180, six wen and *Three Steps Across*; leaves keep their recorded figures through a change of prices or targets |
| `journey.test.ts` | 5 | six seats from a fresh deck, fees kept and each verse filed once (a `slice` line); the host's sample keeps the seal order from entry; large-seat edicts in the preview and the committed entry; choosing a turn reads no hidden slip; the middle-seat redraft |
| `late-edicts.test.ts` | 6 | *Precious Paper*, *Silent Bamboo*, *Gather the Soot* and *Shutter the Lamp* through reorder, preview, purchase comparison and a save; the policy puts its least valuable seal under the frozen one; the late hosts' own racks |
| `market.test.ts` | 4 | the two published opening shelves, then two distinct unowned seals; 3 + 6 wen, a 240 preview and one payment; replacing in a full case through a reload; issued shelves and receipts keep their prices and ids when a later edition reorders the seals |
| `recital.test.ts` | 5 | the opening recital's beats, notes, bloom, burn and reading times; an inactive and a frozen seal take no note; the burn only on the first crossing; an initial bloom and the 380 ms cap; the ink thresholds of the 24 seats |
| `scoring.test.ts` | 6 | 48 slips, 5 positions, 12 forms and 30 seals; five forms' real hands and scores; 200 or 150 by the order of the seals; a base edited in the table changes the preview and the play; missing rows and broken references name the table, row and field and keep the last catalog |
| `seal-folio.test.ts` | 2 | all thirty samples fire their seal; *Ink Eye* and *Closed Casement* give 948 or 294 by order |
| `seals.test.ts` | 18 | every seal's condition, value and edges; the catalog's ids, picture slots (each declared with a file of its own), words and price classes; a five-seal ledger with a skipped seal; thresholds unlocking each other; turn seals reading the acting side's allowances |
| `seat-context.test.ts` | 2 | opening, closing, discard and mended-slip seals read the submitting side's own allowances; the host's first line and redraw keep its entry finishes |
| `study.test.ts` | 1 | each of the twelve volumes raises only its own form; three levels give +18 and +3 |
| `template.test.ts` | 2 | every table's row count equals `plan.json` and its ids are unique; a new form row scores without a volume |
| `verse.test.ts` | 3 | the twelve published examples settle as their forms; one form a line, with additions, runs and seasons; 218 lines from an eight-slip rack, 99 with a pinned first slip |
| `volume.test.ts` | 3 | the balance run (below); a saved last-seat table, win and loss keep their issued target after retuning; the last four stops' targets, verses and edicts |
| `workshop.test.ts` | 5 | the three finishes, applied before host deductions; four separate draws, mastered volumes leaving the pool and an exhausted shelf with nothing to sell; nine wen buy a finish and a volume; the host copies the entry's finishes and levels; three volumes in a row |

`tests/visual/lettering.mjs` and `tests/visual/recital.mjs` drive a served build in Chromium (`WING_GAME_URL`, `WING_BROWSER_EXE`, `PLAYWRIGHT_CORE_PATH`): the slip faces at seats 1, 6, 9 and 12, and the recital with and without calm. Wing's test runner does not run them.

**Balance test.** `tests/volume.test.ts` plays seeds 1–60 from the first seat to the binding or a loss, twice. The strong policy is `chooseTableTurn`: among the visible lines in rack order, sorted, reversed and with the first or last slip moved, the best actual score, with one decision in ten taking the second best; a redraft of up to three low spare slips when that score is below the average still needed per play; and at the *Shutter the Lamp* seat every order of the seals. The casual policy plays the best line in the current rack order, never redrafts and never reorders. Both shop with `chooseWares`, and the strong one also moves its multiplying seal last. After every seat it checks the receipt, the reward and that the purse equals 3 wen plus the fees earned minus the payments, and on the 24th shop that a save restores exactly. Equivalent time counts 8 s a play plus its recital, 3 s a discard, 9 s a shop and 2 s a purchase.

| Target (`design.md`, *Acceptance*) | Asserted | Printed at this revision |
| --- | --- | --- |
| Strategy pays | over seeds 1–60 the strong policy finishes more runs than the casual one | strong 44, casual 12 |
| Losses spread | no seat holds more than 60% of the strong policy's losses | seat 24: 9, seat 21: 5, seat 23: 2, of 16 (56.25% at most) |
| Wins | 4–9 strong wins over seeds 1–12 | 9 |
| Length | a mean of 10–22 equivalent minutes for those wins | 13.83 |
| Ink | some hands bloom, not all | 94 of 594 plays over seeds 1–12 |
| Income | 128–176 wen earned in every finished run | holds |
| Collection | medians in finished runs of at least 3 seals, 2 modified slips and 2 volume levels | holds |

**Wing's check.** Measured by Wing on 2026-12-07, before the release fixes of 2026-12-08; the rule tests were run again after them:

| Check | Result |
| --- | --- |
| Rule tests | 80 passed in 19 files; 81 after the release fixes |
| Commercial readiness | 16 of 16 |
| Systems at work | 10 of 10 seen in the autoplay: the slip rack and redrafts, reading the form and scoring, seals in order, eight stops, the host's sample line, the gold-edged verse, the shop and the purse, mounting slips, studying volumes, host edicts |
| Feedback in autoplay | 219 animations and 68 sounds per minute; 47.5% of the screen changing within half a second |
| Screens | 6 walked, with a clear hierarchy; Esc pauses; no Chinese left after switching to English; a save makes the title offer to continue; 28 controls reachable by a screen reader |
| Phone | 60 fps on a 390×844 viewport with the CPU slowed 4× |
| Balance simulation | seeds 1–60: the strong policy completes the volume in 44 runs, a casual policy in 12 |
| Types | the engine type check passed |

**Foundation.**

| Item | In the game |
| --- | --- |
| Two languages | `strings` (176 rows), `zh`/`en` on content rows, `release.json`, credits in both languages; the language in Wing's settings |
| Title | the ferry's lamp desk with the three opening slips; *Take your seat*, *Continue scroll* or *Write again*; *Start a new scroll* behind a confirmation; *Settings*, *Credits* |
| Pause | `pauseButton` in `wingPlay`, its face enlarged to at least 56 units (`placePauseCorner`), out of the way while a sheet is open; Esc and Start; *Save and leave* through `wing.pause.items`; the score show waits on its beat |
| Saves | `wing.progress.configure` at version 1, the slot `auto` written after every action, checked before the title reads it (`isRestorable`); the record and the tutorial flag through `wing.save`; a save that does not hold together is not offered, and the title says so |
| Interface | the tokens through `wing.ui.theme`, Wing's views and confirmations refitted to them, one primary per screen, disabled buttons that say why |
| Phone | portrait, a page of 450×800 that fills a taller screen without black bars, every action by tap, drag or long press, the main actions in the lower third, primary buttons 68 units tall and others 56 |
| Screen readers | controls named through `game.onTap` and Wing's buttons; `routeButtonKeys` keeps Enter and Space on a focused button |
| New player | the title's three words, *Choose Moss, Lotus, Fulling Stone* under the host's strip and the selection hint (`game.hints`) until the opening line is played; fixed teaching shelves at the first two shops; the forms book and the host's worked page |
| Music and sounds | six recorded themes with generated fallbacks and a `theme-bgm` override, 20 synthesized sounds with a slot each, a pentatonic note rising through every scoring hand, 32 voice slots with speech and chime fallbacks |
| Calm | `wing.settings.values.calm` or `game.reducedMotion`: no drop, particles, strokes, shake, hit-stop or page-turn; the beats, numbers, notes and verse still read in order |
| Credits | the `credits` table names the AI for each role in both languages; a creator replaces `name` and `nameEn` |
| Store page | `release.json`: version 1.0.0, name, summary, description, five keywords per language |
| Analytics | the moments below |

| Moment | When | Where |
| --- | --- | --- |
| `run_start`, `level_start` | a run is dealt | `deal` in `session.ts` |
| `level_start` | the next seat opens after a shop | `depart` |
| `level_win`, `level_lose` | a play decides a seat | `finishReceipt`, from `play` in `scenes/table.ts` |
| `run_lose` | the last play of a seat falls short | `finishReceipt` |
| `run_win` | the 24th shop is left and the scroll bound | `depart` |
| `purchase` | a seal, finish or volume is bought (`shelf`: the fixed shelf's id or `drawn`) | `finishPurchase` |
| `upgrade` | a finish or a volume is bought (`rank`: the form's level) | `finishPurchase` |
| `tutorial_complete` | the opening trio is first played in order | `tutorialComplete`, from `play` |

Every moment carries `eventValues()` from `session.ts`: `ruleset`, `level` (the seat, 1–24), `stage`, `encounterId`, `seat`, `seconds` (time at the desk in play, in real seconds), `score` and `target`. `wing.emitEvent` sends `win` or `fail` when a seat is decided and `milestone` when the scroll is bound.

## New engine features in use

Each of these can be seen in the game, and each can be taken over on its own.

- **The whole screen**: `fit: 'expand'` in `main.ts` leaves no black bars on a tall phone, and `deskPlaces` in `scenes/stand.ts` gives the extra height to the preview, the seal case, the poem positions and the rack, with the buttons on the lower edge of the screen; `seals`, `draft` and `rack` are how far each band moves down, and `fullGrowth` is the extra height at which all of it is used.
- **A sum in three colours**: `sumInks` in `scenes/ink-words.ts` splits `25 × 8 = 200` into `textRuns`: the base is celadon, the multiplier vermilion and the points gold, on the desk, in the score show, on the receipt and at the end alike. `lamplit` is for dark grounds and `onPaper` for paper; change those two lines and the whole game follows.
- **Coloured words in a rule**: `tint` in the same file colours what a seal, a form or a finish says: words that add to the base are celadon, those of the multiplier vermilion, and a season has its colour from the `seasons` table. Another word to bring out is one more line in `kinds`; the sentences in the tables stay as they are.
- **A blurred scene behind a sheet**: `scenes/depth.ts` puts the scene out of focus with the `blurRadius` of `renderEffect`, so that the paper is read first; `softness` sets how far, a whole number from 0 to 8. The scene's own lights rest meanwhile, because an effect within an effect needs the memory of one more screen.
- **Game art as interface skins**: the forms book, the mounting bench, the ledgers and every detail are made with `createSkinUi` (`scenes/paper-ui.ts`). The paper is the asset slot `panel-border`, and `slices` keeps its drawn corners while it is stretched to a sheet of any size, so new art is a new skin.
- **Lists that scroll**: `scenes/folio.ts` shows the twelve forms and the thirty seals in a `ui.list`, which a finger, the wheel and the arrows move, and which makes only the rows in view. What a row looks like is in `formRow` and `sealRow` of `scenes/paper-ui.ts`; its height is the `natural` in there.
- **Sheets that come and go**: `scenes/windows.ts` opens them with the `popups` of the skins. A tap beside the sheet, Esc and B of a pad put it away, and the arrows go through its buttons; `away` holds the scale, the distance and the seconds.
- **One lamp, one gradient**: `lampLight` in `scenes/lamp-light.ts` draws the lamp of the title, the light beside the preview and the flash of a seal with a single radial gradient instead of many faint circles; the radius may be anything, and `strength` sets how bright.
- **Outlined points and titles**: the `stroke` of `game.text` keeps the points readable over paper, wood and the view. `rim` in `scenes/lamp-light.ts` takes the width from the size of the letters: a larger `share` is thicker, and the result stays a multiple of 0.25, as some fractions keep the words from being drawn.
- **Scenery beside the page**: `scenes/backdrop.ts` lays the same view out of focus on both sides of the page, so a window of any width shows no black bars; the gradient of `shade` sets how dark the sides are.
- **Scenery that stands still**: `viewArt` and `deskArt` in `scenes/art-slots.ts` place the views and the desk with `game.image`. A picture of `slot2d` breathes as a figure does, which suits the hosts and the seals, but would show the edges of one that fills the screen.
- **A picture in another colour**: the ink that spreads during the count is the picture `fx-ink`. `wetInk` in `scenes/score-show.ts` takes only its shape, with `createSharedMaterial2D`, and gives it a colour of its own, so its edge stays smooth across the whole screen; `light` is red, green and blue as amounts of light, and less is blacker.
- **Drawn lines without steps**: the crane and its spray beside the preview are given `graphics.smoothing` by `fine` in `scenes/pen.ts`, so that slants and curves are no longer stairs of pixels. `edge` is how wide an edge fades: half a unit is about one pixel of a phone. A smooth edge takes four times the triangles, so petals and sparks that fly by go without.
- **Pictures that stay smooth when they lean or grow**: a `new Bitmap` of your own and bitmap numerals take the nearest pixel unless told otherwise, which shows steps along a tilted or enlarged edge. Give `soft` of `scenes/pen.ts` to their `sharedMaterial`, as the slips and the big bouncing score do. `game.image` is smooth by itself, and pixel art should stay without it.

With `game.reducedMotion` on, sheets only fade, the ink is fainter, points neither jump nor rise, and a seal strikes without a flash.

## Engine features it uses

| API | For | Where |
| --- | --- | --- |
| `NineSliceBitmap` (`@egret/2d`) | stretchable slips: one border texture a scene (`slip-border`, or a 32-pixel sheet drawn on a canvas when the slot is empty), cut with 14-pixel insets (7 for the drawn sheet) and stretched to every slip; every `folio` strip (the receipt and the scroll, the score show's burning verse, the loss page) with 16 by 12 | `paperBacking` in `scenes/desk-paper.ts`; `slip` in `scenes/desk-art.ts`; `folioStrip` in `scenes/chapter-paper.ts` |
| `popups`, `list`, `button`, `label`, `shape` and `picture` of `createSkinUi` (`@egret/2d`) | sheets of paper, lists that scroll, lacquer buttons, words with stretches in colours of their own | `scenes/windows.ts`, `scenes/paper-ui.ts`, `scenes/folio.ts`, `scenes/shop-sheets.ts`, `scenes/mounting-bench.ts` |
| `parseBitmapFont`, `createBitmapText` (`@egret/engine/bitmapfont`) | the big bouncing score: thirteen 48×68 glyphs from `score-glyphs`; each beat sets the string and fits it to 218 units, the number rolls and its holder bounces from 1.15× | `prepareScoreShow` and `setDigits` in `scenes/score-show.ts` |
| `renderEffect` `blurRadius`, `glow`, `outline` | the scene out of focus behind a sheet and beside the page; a gold glow on the slip or seal of the current beat, handed on at the next so one object is lit at a time; the gold edge of the verse. The gilt frame of a selected slip is drawn and takes none of the effects a frame may hold | `scenes/depth.ts`, `scenes/backdrop.ts`; `strike` in `scenes/score-show.ts`; `scenes/poem-scroll.ts`; `frame` in `scenes/table.ts` |
| `game.pointer.over`, the canvas's `pointermove`, `game.tween` | desktop hover: with a mouse or pen over a slip or seal it lifts 8 units and tilts 3° outward, and the line above the rack shows its season, rank and finish, or the seal's effect | `pose`, `describePiece` and `update` in `scenes/table.ts` |
| `game.gestures` (`drag`, `hold`) | dragging a slip onto a slip or a seal onto a seal reorders the hand or the case; dragging a slip onto a poem position places it in the line; holding opens the detail; the shop's case drags the same way | `input` and `placeDraft` in `scenes/table.ts`; `scenes/print-shop.ts`; `moveCard` and `moveSeal` in `rules.ts` |
| `game.engine.captureSharedFrame`, `createSharedWebGL2Host` (`requestReadback`, `renderSharedFrameWithLayers`), `game.browser.textureFromPixels` | render textures caching drawn slips: each face (picture, word, rank, season, finish band) is composed once per key, captured at twice its size beside a copy without lettering, baked through a retained WebGL2 layer host and read back; the texture is used only when every label shows ink against the plain copy, and is then shared by every rack, draft and example view of the slip until a finish, the language or the picture changes | `slip` in `scenes/desk-art.ts`; `cacheFace` in `scenes/desk-paper.ts`; `renderFace` in `scenes/face-renderer.ts` |
| `createParticleEmitter` (`@egret/engine/particles`) | four emitters of up to 100 particles: gold leaf (`fx-gold`) and sparks (`fx-ember`), additive and rising; red paste (`fx-cinnabar`) and ink dots (`fx-ink`), falling. Advanced in the show's update and disposed with it; `game.burst` stands in while their pictures load; nothing under reduced motion | `emitters` and `burst` in `scenes/score-show.ts` |
| `renderEffect.alphaMask`, `mask` | the ink transition: a 40% ink wash over the stage, masked by `fx-ink`, grows from the centre, the scene changes under it, and it shrinks back (0.23 s each way, 0.16 s in the demo); in the score show, the gap the fire eats into the target slip | `navigate` in `session.ts`; `scorch` in `scenes/score-show.ts` |
| `createSharedMaterial2D`, `Bitmap.sharedMaterial` (`@egret/2d`) | the ink that spreads during the count: the shape of `fx-ink` in a dark colour of its own; smooth edges on tilted slips and on the big score | `wetInk` in `scenes/score-show.ts`; `soft` in `scenes/pen.ts` |
| `clipRect` | the eight leaf windows of the bound scroll; the verse uncovered from left to right; what of a view and of the desk lies beyond the screen | `boundLeaves` in `scenes/screens.ts`; `revealPoem` in `scenes/score-show.ts`; `scenes/backdrop.ts`; `stand` in `scenes/table.ts` |
| `@egret/engine/ui/semantics` | not used: controls are named through `game.onTap(…, {name})` and Wing's buttons, and the poem positions are tagged with `wing.tag` | `scenes/names.ts`; `scenes/table.ts` |
| `speechSynthesis` | the host's lines: `wing.say` plays the voice slot when it holds a recording; otherwise a local voice of the current language says the line and the sample's words at the voice volume; without one the sample's slips chime by rank | `recite` in `scenes/table.ts` |
| `wingPlay` (`@egret/wing/runtime`) | stage, filling the screen (`fit`, `wholeWindow`, `orientation`, `pixelRatio`), placing again in `arrange`, background, pause button, `setup`, `update` | `main.ts` |
| `wing.scenes` | six screens, `front` on the title | `scenes/screens.ts`, `scenes/table.ts`, `scenes/journal.ts`, `main.ts` |
| `wing.table`, `wing.tune` | tables and sliders | `data.ts`, `tuning.ts` |
| `wing.text`, `wing.language`, `wing.settings.onChange` | two languages; credits by language | scenes, `words.ts`, `catalog-setup.ts` |
| `wing.progress`, `wing.save` | versioned saves; the record and the tutorial flag | `session.ts`, `scenes/screens.ts`, `scenes/table.ts` |
| `wing.ui.theme`, `wing.ui.button`, `wing.ui.toast`, `wing.ui.tokens`, `game.show`, `game.confirm` | tokens, buttons by role, reasons, Wing's views and confirmations refitted | `main.ts`, `scenes/shell-layout.ts`, scenes |
| `wing.pause`, `wing.settings`, `wing.credits` | the pause menu and *Save and leave*, settings, volumes and calm, credits | `main.ts`, `scenes/screens.ts`, `scene-music.ts`, scenes |
| `wing.slot2d`, `wing.asset`, `wing.act`, `wing.say`, `wing.tag` | replaceable pictures with family fallbacks, the hosts' actions, voice lines, poem positions | `scenes/art-slots.ts`, scenes |
| `wing.juice.popup`, `wing.juice.squash`, `wing.emitEvent`, `wing.state`, `wing.autoplay` | popups, squash, events, per-frame values, the demo | `scenes/score-show.ts`, `scenes/print-shop.ts`, `session.ts`, `main.ts`, `autoplay.ts` |
| `wing.commercial.track` | analytics | `session.ts` |
| `game.keys`, `game.onTap`, `game.hints` | input; the first seat's selection hint | scenes |
| `game.tween`, `after`, `burst`, `shake`, `hitStop`, `flash` | motion and feedback | scenes |
| `game.sfx`, `game.music`, HTML `Audio` | 20 synthesized sounds with pitch; the recorded themes and their generated fallbacks | `sound.ts`, `scene-music.ts` |
| `game.browser.loadTexture`, `textureFromCanvas`, `Bitmap`, `game.engine.createScope`, `game.scope.use` | pictures decoded before a scene mounts, the drawn border sheet, leases owned by the scene, cleanup | `scenes/desk-paper.ts`, `scenes/table.ts`, `scenes/print-shop.ts`, `scenes/score-show.ts`, `main.ts` |
| `game.reducedMotion`, `game.timeScale` | calm play, demo speed | scenes, `autoplay.ts`, `main.ts` |
| `game.sprite`, `text`, `rect`, Graphics | drawing | scenes |

## How it was made

Lamplit Verse was built in Egret Wing's studio by an AI agent, OpenAI Codex CLI running on the local machine (`synthesizedBy` in `wing.project.json`), from a first-party brief kept there as `brief`, on Egret Engine 7.0.6 and the `tabletop` skeleton, in about 220 minutes. The agent wrote the design document in Chinese (`design.zh-CN.md`, with `design.md` its English edition) and a plan of eight milestones (`plan.json`, all marked done in `wing.project.json`). After the milestones Wing checked the code against the engine's declarations, ran the rule tests and played the game in a browser (pictures in `.wing/shots/`), and an independent review round by the same agent followed. At the very end Wing could not move the finished game into place, because a local stage server the agent had started and left running held its folder on Windows; Claude Code (Anthropic) stopped that process and completed the mount from the finished copy, and Wing was then changed so that such a lock no longer fails a finished game. The game was then polished in Wing's studio by the same agent in three passes whose requests were written by Claude Code: curation to the template standard (content driven by data, the store page, the analytics moments, the credits); interface hierarchy (the theme tokens, one primary action per screen, phone sizes), run a second time after the agent's process crashed on the first attempt; and a final pass from an independent review of the code, data, tests and documents (the difficulty curve, the ink-bloom threshold of each seat, the ink transition, wording, the removal of save migrations from development, and checks of the tables' foreign keys). The code, design, tests, store page and pictures were made by the agent, which drew the pictures and synthesized the music and sounds. Claude Code shrank the style frame to a JPEG (`assets/style.jpg`) and wrote this guide and the English edition of the design. Before release Claude Code (Anthropic) made a correction pass from an independent review: the title checks a save before reading it; translated lines are measured before they are drawn, so English no longer overflows the slips, the seal stones and the headers; discarding, the last hand and the volumes each have one name in each language; the slip faces, the folio and the six themes are stored as JPEG and MP3, the other pictures at about twice their drawn size, and the host portraits, the backdrops, the desk top and the folio strips are no longer stretched; `assets/` went from about 18.9 MB to about 8.0 MB. Code, art and text are licensed Apache-2.0 with the rest of Egret Wing.
