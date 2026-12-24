# Lanterns of the Five

## Play

The lamp keeper Azhao must light the three guiding lanterns along the ferry route before dawn. Every battle is a card duel between two people across one shared bead board. At the start you can push the fire bead in the sixth row up by one cell right away. Three fire beads shatter into red light and fly into the fire mark, and Spark in your hand lights up. Look up at the gatekeeper's next move, then decide which card to save your second swap for.

**One move and one turn**

1. The board is 8×8, one bead per cell. Swap two vertically or horizontally adjacent beads; after the swap, at least one of them must form a horizontal or vertical run of 3 or more of the same color. An invalid swap bounces back the way it came, and moves, cards, energy and the random-number position all keep their original values. A cell where a horizontal and a vertical line cross is collected only once. After a batch is cleared, beads fall by column, and empty cells are refilled from top to bottom with the five colors at equal seeded probability, until the board is stable. When the whole board has no legal swap, it is reshuffled for free until it has no ready-made line of three and has a solution; the reshuffle yields no gains. The opening board meets the same two conditions.
2. Each side holds five energy slots, each starting at 1 with a cap of 9. Each bead cleared gives the acting side 1 energy of the same color; a full slot still counts toward drop progress. Energy carries over between turns. The player goes first; on each of its own turns, each side has **2 valid swaps and at most 2 casts**, which can be interleaved, and may end the turn at any time. Clears caused by board-changing cards go to the user by the same rules, and changing the board does not itself use a swap.
3. Each battle shuffles each side's own deck. 4 cards are dealt each turn, with a hand limit of 6. Ordinary cards go to the discard pile when played or at the end of the turn, and the discards are shuffled back once the draw pile is empty. The foe reveals its intent in advance from the hand already dealt, and the deal happens only once. At the first gate the player's first deal is one each of Spark, Rampart, Shears and Spring, and the remaining cards are shuffled by seed. Each card charges only the cost in its own element shown on its corner. A card you cannot pay for can still be inspected, and stays in hand. When a water card needs beads chosen, it can be confirmed only once the targets are lit, and canceling costs nothing.
4. Each side has a **6-pip imprint**. Each bead cleared carves one pip; at 6 pips it condenses into a "temporary card for this battle", and the remainder carries over. Beads are processed by clear batch, by row first and then by column, and the element of the sixth bead decides which dedicated card drops. A temporary card can be played at once by paying its cost in its own element, and has a hollow mark on its corner. When the hand is full it is shown first, then placed in a separate reserve queue, which fills the next free space first in, first out. At the end of the turn, unused temporary cards disperse together with the reserve queue, and ordinary cards go to the discard pile. Temporary cards never enter the permanent deck. Filling the imprint several times in one battle drops several cards.
5. The two sides' health, ward, energy, hand and statuses are independent. Ward stacks up to 18 and absorbs damage before health; remaining ward is cleared when its holder's next action begins. Counter takes the higher value; when the ward actually blocks a direct hit, the counter is spent and deals the matching fixed damage to the caster, which ward can absorb and which cannot trigger another counter. Chill likewise takes the higher value and lasts until the start of its holder's next turn; it is used up after reducing the next incoming direct hit. Growth caps at 3; at the start of each of its own turns it restores health equal to its layers, and each hit of wood direct damage also adds the layers. All healing is limited by maximum health.
6. Generation is **wood→fire→earth→metal→water→wood**. Each side remembers its last successfully played card, even across turns. If the next card belongs to the following element, its direct damage is multiplied by 1.5. A card without damage likewise takes up the previous chance and leaves its own element for the next card. Overcoming is **wood overcomes earth, earth overcomes water, water overcomes fire, fire overcomes metal, metal overcomes wood**. When an attack card overcomes the target's native element, direct damage is further multiplied by 1.25; other pairings multiply by 1. The target's native element comes from the character table, and overcoming takes part only in this step of the damage calculation.
7. A single card pays first, performs any stated ward stripping, then lands its hits one by one. A single hit's damage is "printed value + wood growth + printed or bond bonus", multiplied in turn by the generation, overcoming and critical factors, rounded down once at the end, then taken from chill, ward and health. A critical is 1.5 times and is triggered only by a condition written on a metal card. Knockouts are judged after a hit and its one counter, and a knockout stops the remaining hits and after-effects at once; when both fall at the same time, the defending side holds against this blow and wins. Example: after Rampart, Shears against a wood target with no ward turns a base 5 into 9; against a wood target with 2 ward, Shears strips the ward exactly, then counts the ward-break critical, for a result of 14. Neither calculation moves the board or the refill random numbers.
8. Bonds look only at two consecutive cards played by the same side in the same turn. For Blade and Ward, play an earth card with the Ward mark first, and the metal card with the Blade mark that immediately follows costs 1 less metal, to a minimum of 1 metal. It can stack with earth generating metal. For Chain, play a water card with the Tide mark first, then a fire card with the Flame mark; if any action this turn has already produced a second batch of clears through falling beads, the fire card's first hit gains 4 base damage. The flag lasts until the end of the turn. When an earth ward lights up, the metal energy still needed appears beside the metal beads; with a Tide card in hand, the player can make a cascade first, or use the water card to set up the second batch by hand. Bonds are not timed by tapping speed.
9. The enemy shares with you the same board, action allowances, shuffling and discarding, drops, costs and resolution functions. After each of its turns the foe draws its hand for the next turn and reveals, in the gatekeeper's priority order, up to two cards and their order; the first reveal happens when the player enters. The reveal marks card names, costs, effects and how much of each color is missing; the estimated damage is refreshed just before a blow lands. When acting, the foe fulfills the first card first and swaps beads only when short of a color, choosing moves by the number of missing-color beads cleared at once, then total beads cleared, then top to bottom and left to right. If the first card cannot be paid in the end, it tries the second; if nothing in the hand can be paid, it may save colors and end its turn. Unannounced temporary cards are never used for a surprise attack. The player can use this to snatch metal beads, raise a ward or strike first. When the foe chooses water-card targets, it computes the first batch of clears from the same visible board and does not peek at the refills.
10. Azhao has a maximum health of 48 and native element wood. After defeating the first and second gatekeepers, she picks one of three openly shown rewards each time, adds it permanently to this run's deck, restores 8 health, then heads to the next gate. Changing gates resets the board, the five energies, the imprint, ward, growth, chill, the last card and both sides' piles; current health and chosen cards are kept. A win at the first or second gate leads to the reward, a win at the third gate lights the ferry lanterns, and the player's health reaching zero leads to the defeat ending. Starting a new run restores the 10 starting cards and full health, and keeps the run count, wins and the most lamps lit.

**Hands-on controls.** Drag with the mouse or one finger across 23 stage units to swap, or tap two adjacent beads. Tap the original bead again to cancel, or tap a non-adjacent bead to reselect. When horizontal and vertical drag distances are equal, horizontal wins. Tapping a card first shows its enlarged cost and effect; tap the same card again or "Cast" to confirm. Up to 6 cards sit in one row, and hit areas for buttons and bead cells are at least 44×44. Arrow keys move the focus, Enter picks a bead / confirms, number keys 1–6 pick cards, Tab switches between the hand, the board and the buttons, Space ends the turn, and Esc and the on-screen pause button open the same menu; the game can be paused and resumed in place while picking beads, during chain clears or during the foe's action. Ending the turn uses the same touch area as the button and hands over control at any time. The gamepad's d-pad and confirm button work the same way, and Start pauses. Resolution input is locked while beads fall, and the next move is accepted only after the finger is lifted.

## Content

The finished game drives a 450×800 2D stage with Egret Engine 7's `wingPlay` and keeps four scenes: title, battle, reward and ending. All match data is held by one state module. The board, seeds, draws, damage and move choice are independently testable rules, and the screen plays the swap, fall, drop and hit events in order.

| Table | Rows | Rows and purpose |
| --- | ---: | --- |
| `elements` | 5 | Fire "cinnabar flame tip", earth "ochre square seal", metal "ivory diamond blade", water "indigo water drop", wood "green twin leaves". Each row has a color, shape, glyph, bead slot, own-element drop card, generation target and overcoming target. |
| `cards` | 15 | Each school has one standard starting card, one temporary card from clearing beads and one legacy card that can join the deck. Values are in the table below. |
| `starter` | 5 | 2 each of Spark, Rampart, Shears, Spring and Shoot, 10 cards in all. Each row records a card and its number of copies. |
| `actors` | 4 | The lamp keeper Azhao (wood), the Smith (metal), the Mason (earth), the Tidekeeper (water). Each has a native element, portrait slot, actions, name and two short lines. |
| `foes` | 3 | Health, deck and revealed-intent priority for the Smith, the Mason and the Tidekeeper; see the gate table for details. |
| `stages` | 3 | Furnace Bridge, Tile Gate, Moonless Ferry; each row is one crossing, giving in order the opening board, assigned opening hand, backdrop and homecoming picture, gatekeeper, camera anchors, music, entrance voice and subtitle, and reward. A win on the last row sails home; wins on the others lead to a card pick. Every row fills in a reward reference, so the original last gate can give a reward once a gate is appended. |
| `bonds` | 2 | Blade and Ward records the own-element discount for Ward→Blade; Chain records Tide→Flame and the first-hit bonus damage after a second fall. Card faces print the matching emblems directly. |
| `rewards` | 2 | After Furnace Bridge "Flare / Mountain / Springtide", after Tile Gate "Split Cast / Sluice / Flare". Before picking, the full card face, own-element cost and number of same-school cards in this run's deck are shown. |
| `strings` | 83 | Title and menus 10, battle status and resources 19, actions and endings 12, teaching and resolution 16, focus and receipts 8, dialogue subtitles 8, plus 10 selection and disabled hints. Bond names are localized with the bond rows. |
| `credits` | 4 | Designed, written, drawn and composed by the AI of the Egret Wing studio (OpenAI Codex). Creators can change this to their own name. The engine is Egret Engine 7 · Wing. |

The 83 interface strings are delivered under the following row keys; characters, places, card names and rule descriptions are kept separately in Chinese and English columns on each content row. Variable numbers and names are always interpolated, and switching languages redraws open card faces and battle reports.

| Purpose | String row keys |
| --- | --- |
| Title and menus | title, subtitle, start, continue, settings, credits, saveQuit, back, restart, playAgain |
| Battle status and resources | gate, turn, player, foe, hp, shield, growth, counter, chill, swaps, casts, hand, intent, waiting, paid, boardTarget, cost, foeSide, playerSide |
| Actions and endings | endTurn, play, choose, resultButton, reward, won, lost, record, best, clears, deck, closeDeck |
| Teaching and resolution | hintSwap, hintEnd, missing, invalid, reshuffle, drop, reserve, generating, overcoming, critical, armorBreak, hintMove, hintCastNow, hintConfirmNow, hintPassNow, touchSwap |
| Focus and receipts | focusBoard, targetOne, targetPair, cancel, gifted, damage, noTarget, rested |
| Selection and disabled hints | selectReward, selectCard, castsUsed, resolving, restartAsk, pickBead, pushEmber, swapArrow, pickSwap, swapNeighbor |
| Dialogue subtitles | lineKeeperStart, lineKeeperWin, lineSmithStart, lineSmithHit, lineMasonStart, lineMasonShield, lineBoatStart, lineBoatShift |

| Element, mark | Standard card | Temporary card from clears | Legacy card |
| --- | --- | --- | --- |
| Fire · Flame | Spark (3 fire) deals 6 damage. | Twin Embers (3 fire) hits twice for 4 damage each. | Flare (5 fire) deals 13 damage. |
| Earth · Ward | Rampart (3 earth) gains 6 ward and counter 2. | Echo (3 earth) gains 3 ward and counter 5. | Mountain (4 earth) first gains 8 ward, then deals 4 damage. |
| Metal · Blade | Shears (3 metal) first strips 2 ward, then hits for 5; it crits when this strip removes all of the existing positive ward. | Ringing Edge (3 metal) first strips 4 ward, then hits for 6; it likewise crits on a full strip. | Split Cast (5 metal) first strips 6 ward, then hits for 9; it likewise crits on a full strip. |
| Water · Tide | Spring (2 water) deals 3 damage, then turns one chosen non-water bead into water and resolves the clears. | Cold Shoal (3 water) deals 5 damage and gives yourself 3 chill. | Sluice (4 water) turns two chosen adjacent non-water beads in the same row into water, resolves the board once, then gives yourself 6 chill. |
| Wood · Bud | Shoot (3 wood) deals 4 damage, then adds 1 layer of growth. | Tree Rings (3 wood) first adds 1 layer of growth, then deals 4 damage. | Springtide (4 wood) adds 2 layers of growth, restores 5 health and deals 5 damage. |

A water card's legal targets must all be chosen before paying; if no target exists, the button shows the reason. A single card's sub-effects resolve from left to right as printed. "Strip first" removes only ward; a counter triggers only when subsequent damage is absorbed by the ward. Whether a temporary card disperses is judged by how it was obtained; same-named cards that belong to the foe's own deck are discarded and shuffled as usual.

| Gate | Opponent and deck | Play habits and signals for the player to read |
| --- | --- | --- |
| Furnace Bridge | The Smith, metal, 24 health. Shears×3, Spark×2, Rampart×1. | Prefers Spark, Shears, Rampart, filling up to two cards in hand order; the same name may repeat. Sparks on the glove announce the attack in advance; fire overcomes metal, and after the first clear Spark can be played at once. |
| Tile Gate | The Mason, earth, 36 health. Rampart×2, Echo×1, Shears×2, Shoot×2, Mountain×1. | Prefers Rampart→Shears, then fills up by Mountain, Echo, Shoot, Shears, Rampart. The counter value can be read on the ward; wood overcomes earth, and stripping the ward completely gets around the counter. |
| Moonless Ferry | The Tidekeeper, water, 46 health. Spring×2, Twin Embers×2, Cold Shoal×1, Spark×1, Sluice×1, Mountain×1. | Prefers Spring→Twin Embers, then fills up by Sluice, Mountain, Cold Shoal, Twin Embers, Spring, Spark. Blue light falls on the water card first; the player can take the beads the enemy needs, or meet it with an earth card. |

The opening boards are read from above, top to bottom, eight beads per row. Later refills and shuffles use separate random streams that can be saved. At the first gate, swapping (5,6)↔(6,6) clears fire; at the second gate (6,7)↔(7,7) clears metal; at the third gate (7,5)↔(7,6) clears earth. Coordinates are (row, column), counted from 1.

| Row | Furnace Bridge | Tile Gate | Moonless Ferry |
| ---: | --- | --- | --- |
| 1 | Earth Wood Fire Water Water Metal Water Wood | Earth Fire Water Wood Water Earth Metal Metal | Earth Fire Fire Wood Fire Water Wood Water |
| 2 | Water Earth Fire Fire Water Metal Earth Fire | Fire Fire Water Water Wood Water Earth Metal | Earth Fire Wood Metal Fire Fire Water Water |
| 3 | Wood Earth Metal Metal Fire Wood Metal Metal | Fire Earth Earth Wood Wood Water Earth Fire | Wood Wood Water Earth Earth Fire Wood Wood |
| 4 | Fire Water Fire Fire Earth Water Metal Earth | Metal Fire Water Fire Fire Metal Water Earth | Fire Fire Water Water Fire Metal Wood Wood |
| 5 | Metal Earth Earth Fire Fire Earth Water Earth | Water Metal Metal Earth Fire Earth Fire Metal | Metal Metal Fire Earth Earth Water Metal Earth |
| 6 | Metal Earth Water Metal Wood Fire Metal Water | Water Wood Water Water Earth Metal Wood Metal | Water Earth Fire Fire Earth Metal Metal Wood |
| 7 | Fire Fire Wood Water Water Wood Water Metal | Fire Wood Water Fire Water Metal Metal Fire | Water Water Wood Metal Water Earth Fire Fire |
| 8 | Earth Water Fire Fire Earth Water Fire Earth | Fire Metal Wood Metal Water Earth Earth Metal | Fire Earth Earth Water Fire Wood Fire Metal |

## Screens

Slide the fire bead beneath the lantern upward, tap it and then the earth bead above it, or press ↑. The four beads come from the first live board. After the trails reach the wells, select the first fire card and play it. Fire drops from 4 to 1 and the opponent goes from 24 health to 17. A saved run can be resumed directly.

**Battle.** (0,0) is at the top left. The top shows the gate name, turn and lamp count, and the top right is left for pause. The portraits on both sides sit close to their own health and statuses, and the middle reveals the foe's two moves, their costs and effects, and the foe's energy. Below come, in order, your own energy and imprint, the single row of cards in hand, and the bead board. The title and battle share an eight-by-eight bead board with its top-left corner at (5,230) and 55 per cell, whose bottom edge is at 670; the instructions and buttons have the area below to themselves. After a card is picked, missing colors, generation / bond and expected damage are marked at once, and while water beads are being targeted the explanation takes only the upper half of the screen. While dragging a bead, a hollow outline marks where it will land. The first-battle tutorial reads the board, hand, costs and remaining actions in front of the player. After pushing the fire bead up, the player sees fire credited from 1 to 4 and Spark marked with 3 fire; after a different move or ending the turn first, it points, based on the new board, to a payable card or a legal swap. When the gatekeeper swaps, the player also sees the beads fly to the matching cost corner on the opponent's side.

**Reward.** After the lamps at the first two places are lit, the scene dims, and three cards are stacked vertically in the lower middle within reach of one hand. Each of the three rows has an illustration, cost, effect and the number of same-school cards already owned. Tap / press the arrow keys to switch the preview, and tap "Take" or press Enter to confirm. The new card flies into the deck, the healing is shown, *Run deck* opens the whole deck, and then the game moves on to the next place. Returning to a save where no pick was made still shows the original three cards.

**Ending.** The third lamp lights, the ferry sails home following the line of lamps, and the remaining health, the two legacy cards picked and the best lamp count ever are shown. On defeat, the embers of the wick at that gate go out, and at Moonless Ferry the tide before the boat still rises and falls, or stays still with reduced shaking on; the screen shows this gate's enemy, the last fatal resolution and the number of lamps lit. Both "Play again" and "Title" can be used, and each win or loss is recorded once. The clear count of the old single Furnace Bridge battle is still kept in the old run records.

**Pause and continue.** The title offers settings and credits directly; battle, reward and record keep the phone pause button, and Esc / Start call up the same pause page, which can continue, open settings or save and return. Every complete swap, cast, handover, reward claim or ending is saved automatically at a settled rule boundary; pausing during an animation keeps the current picture, and a continued run picks up from the most recently committed state. The save holds the run number, both sides' areas and temporary-card queues, the board, random-stream positions, drop remainders, intents, action allowances, generation and bond eligibility, rewards and resolution flags. Version migration fills in newly added fields. A finished run shows only its ending and record, and reloading does not grant the reward again. On-screen text defaults to Chinese, and after switching to English the current run keeps it.

## Interface

The gold light of the furnace lamp marks the action that moves the current screen forward. Rice-paper color is used for body text, and the five colors still stand for beads, energy and schools. Font sizes, heights and corner radii are measured on the 450×800 stage. A taller screen gives its extra height to the duel and the buttons; a wider one shows the blurred gate on both sides.

| Token | Color and size |
| --- | --- |
| Primary / text on it | Furnace-lamp gold #FEC557 / charred ink #481F11 |
| Secondary / text on it | Night-water teal #134854 / rice paper #FFEFC7 |
| Warning / text on it | Cinnabar #993D2E / warm white #FFEFDA |
| Background / text on it / caption | Indigo ink #061D29 / rice paper #FFEFC7 / old bronze #F1C780 |
| Display / title / body / caption | 34 / 26 / 19 / 16 |
| Corner radius, button height | Radius 15; primary button 64, secondary and text buttons 56 |

| Screen | What to see first | The one primary action | Secondary actions |
| --- | --- | --- | --- |
| Title · Furnace Bridge | The game's name, the two people on the bridge and the fire beads of the first clear | "Begin" at the bottom, replaced by "Continue" when there is a save | Settings, credits; with a journey in progress, confirm a new run, or start directly on the board |
| Battle · three crossings | The gatekeeper's upcoming cards and both sides' health, then the own-element costs of the hand | At the start, "Slide the ember up" performs the swap the arrow shows; when a card is payable, the primary button guides the card pick, then turns into "Cast" in place. With no payable card and no swaps left, it shows "End turn" | Tap a card for details, drag a bead or tap two beads to swap, end the turn early; pause at the top right |
| Water-card targeting | Beads that can change color, targets already chosen and the number needed | Light up the target beads, or confirm the current focus with "Pick target" | Cancel the bead pick and return to the hand |
| Legacy between gates | The effects, costs and same-school counts of three equally weighted candidates | After tapping a pick, "Take this card" below | Switch candidates to view details |
| Homecoming / fallen | Win or loss and the lamps lit; on a loss, then the fatal blow | "Play again" at the bottom | Return to the title, view the record |
| Pause | The pause title and the way back into battle | Continue the match | Settings, save and return, return to the title |
| Settings | Current values of volume, language and reduced shaking | Close when adjustments are done | Each adjustment and toggle |
| Credits | The list of makers and the engine attribution | Close the list | Read the attribution |
| Restart confirmation | The current journey will be abandoned | Cancel and keep the journey | Confirm a new run |

When a card in hand cannot be afforded, its illustration is dimmed while its cost and name stay. Pressing the card or the dimmed Cast button states the missing element and amount, with the cost taken as the actual price after any bond discount. A missing legal target, used-up casts and a reward not yet picked each state their reason too. The control area, bead board and hand each use their own touch area.

## Art

The new cover, landscapes, portraits and cards use painted light and enamel details. The actors retain their rig and props. Adjacent matches light up together, trails arc into the wells and falling beads rebound. Reduced motion skips the debris and trails while keeping the same swaps, costs and rewards.

The four characters first have their attachments drawn separately in code from paper-cut silhouettes, and `wing.slot2d` creates `spine2d` actor slots. All other images are declared as `sprite2d`. The shared skeleton is root→hip→chest→head, left and right upper arm→forearm→hand, held item and hem. From back to front: back sleeve, back leg, hem, torso, head, front sleeve, hand, prop and front rim light. The soles of the feet are the origin, and grip points, hit points and facing are fixed. At idle the chest rises and falls every 1.6 seconds, with the hem lagging 0.12 seconds. A swing uses a 0.12-second windup, a 0.16-second strike and a 0.22-second recovery. Attack, hurt, fall and celebration are triggered with `wing.act`, and Spine art swapped into the same slot can reuse all actions and positions.

- bg-furnace: Furnace Bridge's brick arches, bellows and the furnace lamp at the center of the bridge; warm on the left and dark on the right, and the title reuses the same scene.
- bg-tilegate: Tile Gate's curved tile wall and half-open stone sluice gate, with shield silhouettes set against a gray-violet sky.
- bg-ferry: Moonless Ferry's black-awning boat, mooring post and white wave lines across the water.
- bg-arrival: A long view of the far crossing where, on victory, the three lamps are reflected one by one in the water.
- actor-keeper: Azhao, in a short coarse jacket with wide sleeves, carrying a bronze lamp on a pole; the front wrist and the lamp tassel can swing independently.
- actor-smith: The Smith, with white eyebrows and a black apron, tongs in the right hand, the back sleeve billowing in the furnace wind.
- actor-joints: The transparent skeleton attachment atlas for the four characters, with faces, sleeves, hands and sashes rigged independently; the lamp tassel, iron tongs, tile shield and oar each swing around their grip point.
- actor-mason: The Mason, with a gray bun and an ochre padded jacket, holding a tile shield on her left arm; the forearm can block crosswise on its own.
- actor-boatman: The Tidekeeper, with a low bamboo hat, a straw-cape shoulder and an oar with blue cord; motions start at the oar tip.
- tile-fire: A vermilion lacquer bead shaped like a tongue of flame, with a flame core cut through it; also serves as the fire cost and the Flame mark.
- tile-earth: A golden-ochre square seal carved with horizontal layers and four corners; also serves as the earth cost and the school mark of Ward cards.
- tile-metal: An ivory-white diamond-shaped blade, catching light on both faces; also serves as the metal cost and the Blade mark.
- tile-water: An indigo pointed water drop with curved wave lines carved inside; also serves as the water cost and the Tide mark.
- tile-wood: A blue-green twin-leaf shape with branching veins; also serves as the wood cost and the Bud mark.
- board-tray: A single coal-black elm board tray with pale bronze cell openings and a frame without lettering, keeping the inside of the cells dark.
- card-back: An ink-blue rice-paper card back with a bronze-lamp water pattern across the middle, used for drawing and shuffling.
- card-spark: Spark, a small spark bursting from a lamp wick.
- card-embers: Twin Embers, two live coals bouncing out one after the other.
- card-flare: Flare, a beam of furnace flame running through a bridge arch.
- card-rampart: Rampart, three layers of curved tiles bracing against the back of a blade.
- card-echo: Echo, a tile shield sending back a striking wave.
- card-mountain: Mountain, a stone figure carrying an entire flying eave on its shoulders.
- card-shear: Shears, a pair of bright blades cutting through a thin armor clasp.
- card-edge: Ringing Edge, a sword guard at a notch ringing out three white lines.
- card-cleave: Split Cast, a thick iron casting mold split in two.
- card-spring: Spring, a bamboo channel leading water into a bead socket.
- card-shoal: Cold Shoal, a blue-gray stone on a low shoal edged with frost.
- card-sluice: Sluice, two water beads locked together by the same sluice gate.
- card-shoot: Shoot, a tender sprout pushing out of a crack in an old ferry post.
- card-rings: Tree Rings, new leaves emerging from half a ring of wood grain.
- card-return: Springtide, a withered branch turning green again beside the lamplight.
- icon-lamp: A small navigation lamp standing on a lamp base, shared between its dark and lit tints, marking progress through the three gates.
- icon-shield: A thick tile shield face, used for ward and defensive intents.
- icon-counter: A bronze arrow returning along the tile's edge, marking the counter value.
- icon-chill: White lines around a blue water bead, marking the damage reduction on the next hit.
- icon-growth: A fresh green twig of three segments, paired with the growth layer count.
- icon-drop: A bronze ring of six notches with a paper corner, marking temporary cards and drop progress.
- icon-origin: An overlapping shield face and diamond sword, marking Blade and Ward.
- icon-chain: A wave and a flame core interlocked as two rings, marking Chain.
- icon-intent: A half-open bronze tally clip holding the card the gatekeeper has announced.

## Sound

The six cues adapt [Wang Ta-niang](https://upload.wikimedia.org/wikipedia/commons/7/70/Chinese_music_%28IA_cu31924067290001%29.pdf#page=52) from J. A. van Aalst, Chinese Music (1884), printed page 38. The 22 prioritized effects distinguish a chain from the arrival of energy. These are public-domain scores. No commercial recording was sampled. Music starts after the first valid input, and its voices make way for dialogue and cues. Every sound effect has a replaceable audio_sfx slot, and music uses audio_bgm slots. Each of the eight dialogue lines has an audio_voice slot, and Chinese and English subtitles switch with the language. With a recording set up, the music ducks while a line plays; without one, the subtitle carries the line.

- theme-hearth: Title and Furnace Bridge; slow plucked strings with light taps on a lamp shade, with short beats joining once the duel begins.
- theme-stone: Tile Gate; tiles and a low drum in call and response, leaving room for the sound of ward breaking.
- theme-tide: Moonless Ferry; a xiao flute and an intermittent water drum signaling the handover between the two sides.
- theme-choice: At the reward, the drumbeat drops out and only three harmonics remain while the player reads the cards.
- theme-home: As the three lamps light, the xiao rises, and once the ferry reaches the shore it returns to a sustained low note.
- theme-ash: On defeat, plucked strings descend, leaving one distant sound of water.
- sfx-select: Tapping a bead, picking a card, confirming a button or opening pause; a short wooden-tally click.
- sfx-return: An illegal swap, missing energy or a canceled target; two descending notes, distinct from the placement sound.
- sfx-swap: A legal swap settling; two lacquer beads tapping lightly.
- sfx-match: A chord for each batch of clears, rising in pitch from the second batch, sounding only once per batch.
- sfx-energy: A short bell when the same-color light reaches the energy slot.
- sfx-shuffle: A board reshuffle or discards shuffled back; three light brushes in a row.
- sfx-card: The sound of turning paper when dealing cards or taking a reward.
- sfx-drop: When the imprint fills six pips and a temporary card flies into the hand or the reserve area, a paper-turning sound and a rising bell play, and the energy bell on the same beat gives way.
- sfx-cast: A whoosh when a card is cast and its cost successfully paid.
- sfx-guard: A dull tile sound when gaining ward or chill.
- sfx-grow: A bamboo-tube sound when growth increases or health is actually restored.
- sfx-shift: A short sliding water sound when a water card changes a color.
- sfx-hit: A low hit when health is lost, with the floating number of the actual health lost.
- sfx-break: The metallic crack of stripping ward sounds only once, and the critical marker lights up right after; the low hit of health loss comes in on the next beat.
- sfx-counter: An echoing strike when a counter pays out.
- sfx-link: A two-string harmonic when overcoming or a bond takes effect.
- sfx-generation: A generation link rings the five-note generation chime, its last note lingering; the bond harmonic of the same cast gives way.
- sfx-turn: One knock when handing over to the opponent, two knocks when control returns to the player.
- sfx-win: A clear bell when the lamp of a place is lit, with a long tail at the final gate.
- sfx-loss: Furnace ash falling into water when the player falls, as the ending music comes in.
- voice-keeper-start: On her first bead push, Azhao says "Lend me a spark." Young, with a steady tone.
- voice-keeper-win: As the third lamp lights, Azhao says softly, "I can see the shore."
- voice-smith-start: The Smith raises his tongs and says "Just the right heat." Hoarse, with a smile.
- voice-smith-hit: The first time the Smith is overcome, he says "Now that's a spark!"
- voice-mason-start: The Mason enters saying "Watch this layer." A full, solid voice.
- voice-mason-shield: The first time the Mason raises a ward, she says "Tile must lock in tile."
- voice-boat-start: The Tidekeeper pushes the mooring rope aside and says "Follow the water." Slow and low.
- voice-boat-shift: The first time the Tidekeeper changes the board, the line is "The current has turned."

## Acceptance

- 【起手】At Furnace Bridge, push the fire bead at (6,6) up one cell. Three flames reach the well. Fire rises from 1 to 4 and Spark lifts in red lacquer. Track it through the drops.
- 【回应】Tap Spark. Check 3 fire and gold from 24 to 17 on the Smith’s bar. Cast. Fire drops to 1. Spark folds into its mark, the gap closes and Azhao swings her lamp.
- 【余韵】Gold recedes when the Smith and tongs recoil. Check 17/24 HP, 1 fire and one cast left. Reduced motion keeps the colors and totals without lifting or folding.

| System | Repeatable player actions and visible results | Actual match values reported every frame; rule test cases in parentheses |
| --- | --- | --- |
| Five-color swaps | At Furnace Bridge, push (6,6) up. The first batch has exactly 3 fire, the fire slot jumps from 1 to 4, and later falls play batch by batch. Another, illegal swap bounces back into place. | `swapsLeft` goes from 2 to 1. An invalid move keeps the allowance, a cross of five beads is collected only five times, and after settling all 64 cells hold beads and a move is available. |
| Paying in kind | After the first clear, play Spark; it takes only 3 fire. Against the metal-type Smith, the first card deals 7, and the health bar goes from 24 to 17; tapping the same old card a second time does not charge again. | `energySpent` is the energy the player has actually paid in total this run, going from 0 to 3. Gathering other colors cannot pay instead, and more than two cards per turn is blocked. |
| Foe intent | Read the two cards the enemy has prepared, keep or snatch the colors it needs, then end the turn. You can see it compete for colors, actually pay, play the promised cards or give up for lack of a color. | `foeIntent` is the ordered ID string of the remaining promised cards, used for announcing and executing. The first card is removed once executed and refilled after the next draw. Test that both sides use the same swap, cost and damage functions for the same input position. |
| Imprint drops | Make two match-3s in a row with no falling chain clears; when the last bead of both batches is metal, the second one pops out Ringing Edge. With a full hand of six, it shows as reserve and fills in after a card is played. | `dropPips` is the number of pips filled toward the player's next temporary card, 0→3→0; clearing 8 beads at once from 5 pips deals 2 cards and leaves 1 pip. At the end of the turn, temporary cards do not go to the discard pile. |
| School techniques | Separately have Twin Embers hit twice in a row, block and counter with Rampart, strip ward for a critical with Shears, recolor a tapped bead with Spring, and plant growth with Shoot. Leave a turn for growth to see the healing. | `playerGrowth` rises from 0 to 1 by a wood card, heals 1 the next turn, and stacks to a cap of 3. Test separately two hits of 4 each, 6 ward with counter 2, a critical on fully stripping positive ward, and a legal recolor triggering a drop. Also test both sides falling at once, overflow past caps and target cancellation. |
| Generation and overcoming | Rampart first, then Shears: against a wood target, compare the two positions with no ward and with 2 ward already there, reading 9 and 14 respectively. Switching to Shears alone against a target whose native element is metal, the bare damage is 5. | `lastPlayerElement` changes from no card played to earth, then to metal; it is kept between turns and cleared between gates. Go through all 25 element pairs and check both relation tables; when only the target's native element changes, the board, random numbers, costs and drop remainder are the same. |
| Two-card bonds | Play Rampart first in the same turn, and the metal card's cost drops from 3 to 2, and it can be played with only 2 metal. After making a second batch of clears, follow with Spring→Twin Embers: the first hit's base is 8 and the second stays 4. | `bondWindow` is the next-card condition that can be fulfilled right now, taking none, sword or ember; the interface and resolution read it alike. After an ordinary single-batch clear, water then fire gives no bonus damage, and it is cleared between turns. |
| Three gates | Clear Furnace Bridge, Tile Gate and Moonless Ferry in a row, and the lamp markers on the map light up in turn. Changing gates keeps the health after damage and the healing between gates, and resets temporary battle resources. The third win goes straight to the shore-landing screen. | `gatesCleared` rises one step at a time from 0 to 3 in a run. On a loss at the second gate it stays 1. A win at the third gate is `outcome=won`, falling at any gate is `lost`, and otherwise it is `playing`. |
| Legacy pick | After each of the first two gates, view three cards and pick one; the new card can be drawn at the next gate. Refreshing the reward page and quickly double-tapping the same reward are both collected only once. | `deckSize` is the length of the player's permanent deck, 10→11→12 on the winning route. The candidates are the same before and after quitting, and neither drops nor shuffles change it. |
| Ferry record | Save and continue separately after a swap, at the intent area and on the reward page, then finish one winning run and one losing run. A new run can read the previous best lamp count, and the ending can return to the title. | `finishedRuns` is the number of runs this player has finished, adding at most 1 per run number. Reloading a finished run keeps the same count. After reading back the board, hand, both sides' energy, intents and random streams, making the same move must give the same result. |

The first run uses teaching seed 3. Swaps and casts are both saved when resolution settles; once a reward is confirmed, the new legacy and the actual amount healed are saved at once. The records of the old single Furnace Bridge battle can still be viewed, and wins from the old version are kept separately.

**Presentation checks.** Both portraits also breathe on their own at idle: across four consecutive frames 1/6 second apart, the shoulder line, prop or hem moves visibly. A swap takes 0.12 seconds, an illegal move's round trip 0.18 seconds, and clears, falls and energy flying in use ease-out tweens batch by batch; a hit has debris, a sound effect and a floating number, and direct damage of 10 or more holds the frame for 0.05 seconds with a short shake. With reduced shaking on, an outline flash keeps the warning. Win and loss each have their own short flash and sound phrase. The normal-speed sound-and-picture acceptance at Furnace Bridge keeps two recordings with sound: the first runs from the opening swap to Spark's payment, hit and recovery; the second uses a save from a normal match just before a Sunder to check the ward stripping and the actual damage. Both are sampled from the battle scene, recording sound-effect timings and playback levels at the same time. In both languages and on narrow screens, the six cards in hand, the five cost numbers, the enemy's next move, the four corners of the board and the phone pause can all be recognized and tapped.

**Full-journey balance acceptance.** Every version that can already resolve runs seeds 1–12 through the pure rules in Node, using that version's decks, gate count and starting resources. The fair player reads only the hand, the foe's public intent and the board in front of it, and prefers lethal damage, a ward that can block the announced attack, a bond that can be fulfilled and growth in the first two turns, then picks the card with the highest expected actual damage. It enumerates legal swaps, preferring to fill the missing colors of the card it wants to play right now, then more clears. In the pick of three it first fills the school with the fewest cards in the permanent deck, and breaks ties by card order. Self-play and the player use the same turn limit, card costs and decision rules. The demo first plays through the slide-up, the drop, paying for and playing Spark, the opponent being hit and the recovery at normal speed in the Furnace Bridge match, then advances battles at 8× speed with shorter pauses between actions; title and ending run at normal speed, rewards at 3× speed, and the three candidates are shown before confirming. A complete losing run can also serve as a demo result.

- Policy deviation is decided independently each time: each decision has a 1/8 chance of taking the second-ranked option, and takes the first when there is only one legal action. The seed controls the separate random streams for refills, shuffles and the policy; the player pausing, animation durations and language do not change the result.
- The first version's single battle should win at least 9 of the 12 seeds, with fixed low-health / incoming-attack scenarios covering defeat. The median target is 2–8 player turns. Once multi-gate content opens, all 12 runs of the finished game end, with the player winning 5–9 and the gatekeepers 3–7. The median of winning runs that go the whole way is 10–24 player turns.
- Winning runs of the finished game are estimated at 15 seconds per player turn and 8 seconds per reward pick, with a target median length of 2.7–6.3 minutes. The pure rules assert only this estimate; playtests record the actual time separately. Each of the 12 runs runs at most 100 player turns, and going over fails the balance test.
- Resource growth is counted over player turns that actually made a swap, with a target average gross income of 4–15 points per turn; waste from full slots is listed separately. Each run checks "credited + overflow = beads the player actually cleared" and each color within 0–9; in each battle, every 6 beads filled produce one temporary card, with 0–5 pips left at the end of the battle. A run that goes the whole way must collect two permanent rewards. The test outputs the seed count, both sides' wins, median turns, estimated minutes, average income, overflow, the temporary card count and the final deck length.
- Reproduce the bonds, techniques and save boundaries in the table one by one with fixed positions, then verify on refilled boards for at least 100 seeds that there are no initial clears and that a legal move always exists after settling. The rules and the move policy do not import the engine; the actual scene reports every value in the table and outcome every frame.

In the twelve-seed retest every run resolved: Azhao won 8 runs and the gatekeepers won 4. Winning runs had a median of 11.5 turns, about 3.14 minutes by the measure above; the twelve runs dropped 218 temporary cards in all, each swapping turn produced 13.21 energy on average, 130 points overflowed in total, and every final deck had 12 cards.

**Generation and homecoming.** When either side successfully plays the element generated by the previous card, five rings of light light up along the generation order starting from the previous element, with a five-note chime. The camera pushes in gently and returns within 1.04 seconds, while the hand and board stay in place throughout. Only the direct damage numbers that card actually deals are enlarged. Following a fire card with an earth ward also raises the rings, and the ward amount is still resolved as printed. Autoplay at Furnace Bridge first plays Spark with energy earned from real bead clears, then Rampart, and speeds up after showing the first round of rings in full.

When the last blow lands at Moonless Ferry, the gatekeeper slowly falls, the three ferry lanterns light the ripples at the same time, and the victory screen follows 1.24 seconds later. With reduced motion, both shows become a 0.32-second soft warm glow, leaving out the camera push, enlargement and slow motion.

The workbench's two gameplay genes are the pick of three legacies between gates and foe intent.
