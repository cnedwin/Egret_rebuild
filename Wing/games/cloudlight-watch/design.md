# Cloudlight Watch

## Play

Night falls over the sea of clouds, and three beacon islands lose their lights one after another. The player guards the last lit crystal at the island's heart and builds towers with the sand earned by driving enemies back. The first funds can buy one mortar and one arc coil. A mortar placed on the outside of a bend lets a line of enemies walk into the same landing point; an arc coil placed where two routes meet lets one discharge jump from one column to the other.

**The pace of a run.** Every sortie starts with a full crystal, empty plots and the island's starting sand. On the first sortie, the first wave comes on the player's order. Choosing a site and comparing tower cards does not count as battle time, and the enemies wait outside the gates; once the first tower is successfully built or the player taps "Call wave", the first column enters at once. The on-hold state can be saved and resumed. Later waves, and the first wave of any later sortie, keep a 4-second countdown, and the entrance flashes for 2 seconds before the enemies set out. The panel previews the enemy types, counts and directions. The player can build towers, upgrade and choose branches at any time. Once the wave's spawn queue, the enemies on the road and the split offspring are all cleared, the wave-clear income is paid and any ammunition still in flight is recalled. The next wave counts down 4 seconds, and tapping "Call wave" ends the countdown at once. Clearing the last wave with the crystal still lit is a win; the crystal's health dropping to 0 is an immediate loss, and within the same step the crystal breaking is judged first. The boss reward and the last wave's clear income are both in the victory ledger.

**Hands and camera.** Landscape 960×540. Tap an empty plot to select it, tap a card face to compare range, target types and cost, then tap that card's build button to pay; tap an existing tower to see the next rank's differences and cost, and tap once to confirm the upgrade. Cancel, or tap empty space, to close. Dragging 8 stage pixels with the mouse or one finger enters orbit; each pixel of horizontal movement turns 0.32°, and it can keep turning through 360°; vertical movement adjusts the pitch, limited to 30°–65°. One wheel notch or a 12% change in the distance between two fingers adjusts the camera distance by about 10%, limited to 22–42 world units. A second finger pressing down cancels the pending plot tap, and the next tap is accepted only after both fingers are lifted. Ray hits and plot selection use the same camera. Keyboard: Q/E orbit, +/- zoom, left/right switch plots, up/down switch cards, Enter confirms, Space calls the wave; gamepad: the shoulder buttons cycle plots, the D-pad moves focus, A confirms, B goes back, Start pauses. The touch screen has close, pause and 1/2/3× speed buttons. The first gesture takes over the camera, and the "Reset view" button restores the island's starting view.

**Money and ranks.** Each plot holds one tower, and a tower is usable as soon as it is built. Every paid refit takes effect at once and keeps the existing reload progress; a single command can be charged only once. A tower goes from rank I to II and from II to III; at rank III the player can pay again to choose one crown, the tower stays at rank III, and the choice is locked until the run ends. When sand is short, the button shows how much more is needed, and the same plot stays selected. Sand comes only from the start of the run, kills and wave clears; each wave pays 10 sand in supplies, and it all resets on every restart. The run uses the research snapshot taken when it started.

Each cell in the table below lists ranks I/II/III in order, and prices are build/upgrade to II/upgrade to III. Distances are in world units projected onto the ground, and reloads are in game seconds. The ballista, frost spire and arc coil can hit air; the mortar hits ground only. A tower picks the visible target in range with the shortest remaining path to the crystal, and ties go to the one that spawned first.

|Tower|Price|Damage|Range|Reload|How it fights|
|---|---|---|---|---|---|
|Ballista|40/32/48|12/18/27|4.0/4.4/4.8|0.65/0.60/0.55|Slender bolts home in at 18 units/second; if the target has gone, the bolt is withdrawn|
|Mortar|65/42/65|30/46/68|4.2/4.5/4.9|1.85/1.75/1.65|Predicts where the target will be after moving 0.72 seconds along the road and locks the landing point; on landing it hits every visible ground enemy within radius 1.35/1.55/1.75, and enemies can walk out of the landing point|
|Frost spire|50/36/54|6/9/13|3.6/4.0/4.3|0.95/0.85/0.75|A hit applies a 25%/32%/38% slow lasting 1.6 seconds|
|Arc coil|70/45/66|22/33/48|3.8/4.1/4.4|1.35/1.26/1.18|Hits up to 3/4/5 targets in total, including the first; each jump picks the nearest visible living target within 2.6 units of the previous one, ties go to the one that spawned first, no target is repeated, and damage is multiplied by 0.75 at each jump|
|Signal tower|55/35/52|—|3.8/4.2/4.6|Always on|Attack towers inside the circle fire 12%/18%/24% faster; for the same bonus only the strongest applies. The reveal radius equals the aura radius, and cloaked enemies stay visible for 1 second after leaving|

A crown overrides the matching rank III parameters and inherits the rest. Each tower can take only one column of the table.

|Tower|Left crown and cost|Right crown and cost|
|---|---|---|
|Ballista|Piercing rail · 60, ignores 100% armour|Twin bow · 60, fires one bolt at 85% damage at each of two different targets; fires one when there is only one target|
|Mortar|Meteor gun · 80, damage ×1.65, splash radius 1.45|Bloom mortar · 80, radius rises to 2.45, reload drops to 1.45 seconds|
|Frost spire|Deep frost · 65, 55% slow lasting 2.1 seconds|Mist ring · 65, visible enemies within 1.65 of the hit take the same damage and slow; works on both air and ground|
|Arc coil|Prism coil · 80, total target limit 7, jump range 3.1|Short circuit · 80, total target limit 3, deals double damage to the shield on each hit against a shielded target|
|Signal tower|Far lens · 70, aura and reveal radius rise to 6.0, reveal lingers 2 seconds|Quickbell · 70, the aura's fire-rate bonus rises to 38%|

**Enemies.** Every enemy advances along its entrance polyline by arc length and faces the tangent on bends; flying units travel at height 1.5; an enemy that leaks through leaves the field at once. The table lists base health, movement speed, physical armour, sand per kill and leak damage. Maximum health for ordinary enemies and split offspring is base health × island strength × [1+0.07×(wave number−1)], rounded up. Shields are multiplied only by island strength and rounded up. The boss's health takes its own level value.

|Enemy|Health|Speed|Armour|Sand|Leak|Unique behaviour and readable tell|
|---|---:|---:|---:|---:|---:|---|
|Gale fox · Fast|18|2.10|0%|3|1|Long tail, crouched low; relies on speed to dash past a single gun position|
|Ironback · Armoured|65|0.95|50%|6|2|Its front plates flash white sparks; best met with elemental towers or the Piercing rail|
|Shearwing ray · Winged|28|1.65|0%|4|1|Glides over the mortar zone along the same route; casts a wing-shaped shadow on the ground|
|Rift spider · Splitter|40|1.25|10%|5|1|On death, spawns two gale foxes at 0.65× size on the spot, base health 10, each giving 1 sand and costing 1 health if it leaks. A parent that leaks does not split|
|Stitchmoth · Healer|42|1.10|0%|5|1|Every 2.5 seconds heals 12 health to whichever ally within 2.4, other than itself, has the lowest remaining health fraction, ties going to the one that spawned first; its lamp antennae open 0.4 seconds beforehand|
|Mirrorback · Shielded|48|1.05|15%|6|2|Spawns with a 32-point shield; damage comes off the shield first, and after the shield breaks the rest of that hit is still resolved|
|Veil fox · Cloaked|34|1.65|0%|5|1|Visible for 2 seconds after spawning, then cycles 2 seconds cloaked and 2 seconds visible. Its outline still shows while cloaked, and its eye lights appear when it is revealed|
|Mountainback whale · Boss|Per island|0.68|25%|30|Destroys the crystal|Raises its dorsal fin beyond the island, then pushes along the road; the first time its health drops to half or below, its armour plates flip open, armour becomes 5% and speed becomes 0.95. Slow strength is halved against the boss|

Projectiles, movement, reloads, healing and reveal share one fixed step of 1/30 second. Each step first spawns and moves enemies and handles leaks, then updates reveal/auras and healing, and finally resolves arriving ammunition and tower attacks; battle commands run before that step, in the order they were issued. Arc coil and frost damage is elemental and skips armour; ballista and mortar damage is physical. Against a visible target, the shield is deducted first and then armour is applied. The Short circuit offsets the attack by the raw damage needed to break the shield, and the remainder passes through as usual. Final health damage is rounded to the nearest whole number, effective positive damage is at least 1, and damage statistics record only the amount actually deducted. A bolt already in flight checks visibility again when it hits. Multiple frost slows are timed separately, and the strongest one applies. Reload time is divided by (1+effective fire-rate bonus). Healing cannot exceed full health. Offspring inherit the parent's path and progress, start acting on the next step, and kill income is paid only once.

**Island campaign.** Each level starts with 20 crystal health; a win with 1–7 health left earns one star, 8–14 earns two stars, and 15–20 earns three stars; a loss earns no stars. A clear with any number of stars opens the next island. Each island's first win earns 2 wicks, and each new best-record star earns 1 more wick; replays pay out only the improvement. The three islands give at most 9 stars and 15 wicks, enough to fill the whole upgrade tree. A win on the third island leads to the campaign finale, and the player can return to the chart to earn missing stars. A boss that leaks drops health straight to zero; remaining health cannot buy a clear.

## Content

The rules read the following data tables. Ids stay stable across the three levels and both language editions. The tower panel, the previews and the automatic player all read the same values as battle, so changing one row changes how that content actually plays.

|Table|Rows|Each row records|
|---|---:|---|
|levels|3|One row per island, recording island lighting, lamp positions, camera, crystal, starting sand, strength, boss health and playtest layout; islands unlock in table order, and wave counts are tallied from the waves that belong to each island. The outlines of Broken Tide and the Night Crown are in the terrain field; the Cape of Sails' coast and headland scenery are defined by models.ts and islandTerrain.ts|
|routes|9|One polyline per entrance, shared by movement, facing, previews, shell prediction and the ground road|
|plots|27|7+9+11 named plots, recording the plot id, island id and coordinates. The camera picks first within a radius of 0.72 units and gives a 22-pixel touch tolerance|
|towers|5|Attack category, bilingual name and trait text for each of the ballista, mortar, frost spire, arc coil and signal tower; kit links the shared ranks, crowns, model, card face and firing sound, and accent sets the card colour|
|towerLevels|15|Three ranks for each of the five towers, keyed by tower id and rank, with purchase price, range, damage, reload and tower-specific parameters|
|branches|10|Two rank III crowns per tower, each recording its price, the tower it fits, bilingual names and descriptions, and rank parameter modifiers; the id links the crown model and badge|
|enemies|8|One row each for Fast, Armoured, Winged, Splitter, Healer, Shielded, Cloaked and Boss; the split offspring's values are written in the parent row and use the gale fox model|
|waves|53|15+18+20 rows; each row records the island id, wave number, wave-clear income and ordered spawn groups; the preview is generated from the entrances, enemies and counts in the groups|
|research|12|Three permanent research lines of four nodes each, with prerequisite, price, target, value and bilingual description|
|rulesets|1|The standard campaign's step length, wave interval, three star thresholds, results and gesture parameters; a new battle starts at 1× speed, and the battle button cycles through 1, 2 and 3×|
|strings|83|Shared keys, short interface phrases, hints, the restart confirmation and tower previews, each stored in both Chinese and English; tower cards and the chart page through extra content|
|credits|3|Egret Wing art and adaptation, music by C. Petzold, engine and studio|

**Island shapes and layout.** The coordinates below are ground (x,z), with north at −z. Every polyline finally connects to the island centre (0,0); A/B/C/D are the permanent ids of the island's entrances. Plots are numbered in the order listed and are picked within radius 0.72; roads are 0.9 wide. Plots occupy only the road shoulders, and tower bases, selection rings and road textures all take light from the terrain. Lamps are set in pairs around each island's outer edge, on both sides of the entrances and on the headlands, given by the coordinate array in the level row. The camera distance starts at 32 with a pitch of 46°.

|Island|Campaign parameters|Entrance polylines|Plot centres|
|---|---|---|---|
|1 · Cape of Sails|15 waves, 135 sand, strength 1.00, whale 820 health, 6 lamps; starting azimuth 32°|A West Pier (−10,3)(−6,3)(−4,0)(−2,−2); B North Ridge (3,−9)(3,−6)(−1,−4)(−2,−2), merging at (−2,−2)|(−7,1.5)(−5,4.5)(−4,−2)(−1,−5.6)(1.2,−6.7)(−0.2,−2.3)(1.7,0.9)|
|2 · Broken Tide|18 waves, 145 sand, strength 1.15, whale 1150 health, 8 lamps; starting azimuth −26°|A Western Ring (−11,0)(−7,0)(−6,4)(−2,4); B Eastern Ring (10,1)(6,1)(5,−4)(1,−3); C Northern Arch (−2,−10)(−2,−6)(1,−3); crossfire around two rock caves|(−8,1.8)(−4.6,2)(−3,5.4)(6.8,−1.2)(3.5,−2)(2.2,−5.0)(−3.5,−6.5)(−0.9,−1.7)(1.1,1.5)|
|3 · Night Crown|20 waves, 155 sand, strength 1.30, whale 1520 health, 10 lamps; starting azimuth 42°|A West Crown (−11,1)(−7,1)(−5,−3)(−2,−3); B North Crown (0,−10)(2,−7)(−2,−3); C East Crown (11,−1)(7,−1)(5,3)(2,3); D South Crown (0,10)(−2,7)(2,3); the ends of the two merging pairs face each other|(−8,2.6)(−7.7,−1.8)(−3.5,−4.5)(−0.3,−7.1)(−0.1,−2.8)(8,0.9)(4,0.25)(3.7,4.6)(−0.4,7.2)(0.3,2.8)(−1.7,0.5)|

The shore lamp coordinates of the three islands sit at the height of the ground surface. The six on the Cape of Sails are at (−9,4.5), (−9,1.4), (1.7,−8.8), (4.6,−8.7), (4,2.5), (−2.6,5.4); the eight on Broken Tide are at (−10,1.6), (−10,−1.5), (9,2.6), (9,−0.7), (−3.6,−9), (−0.4,−9), (−5,6), (4.8,−5.7); the ten on the Night Crown are at (−10,2.5), (−10,−0.5), (−1.2,−9), (2,−9.7), (10,0.5), (10,−2.5), (−2,9.7), (1.2,9), (−4.8,5.5), (4.8,−5.5). The island's outline encloses the tower bases and shore lamps, the lower cliffs draw in towards the centre, and the distant scenery is fogged to bring out the roads.

**Wave table draft.** Each cell is one complete wave record, and the numbers are counts; groups of a repeated enemy type are separate. In the regular arrangement, group g of wave w (both counted from 1) takes the entrance at position (w+g−2) modulo the number of entrances in the entrance sequence, counted from 0. Groups start 1.8 seconds apart, and each group sends one enemy every 0.72 seconds. The boss group appears from its assigned entrance after all escort groups and offspring are cleared. When the table is written, the entrance id, start offset, interval, count and boss trigger are spelled out in each row, so that any single wave can be changed on its own. Previews show the actual groups. Above each entrance the same letter A–D as in the preview is marked; as the countdown nears its end and when enemies actually emerge, the gate sign and the matching preview letter pulse together.

In Broken Tide wave 10, mirrorbacks on route A and veil foxes on route B enter together at 0.60-second intervals, and gale foxes on route C follow 4.20 seconds later at 0.32-second intervals. In wave 16, mirrorbacks on route A come one every 1.40 seconds, two stitchmoths follow at 1.00 and 5.20 seconds, and ironbacks on route B pin down the other side, one every 1.50 seconds from 0.60 seconds. In Night Crown wave 12, mirrorbacks on route D lead the way at 1.40-second intervals, and at 2.40 seconds gale foxes on route A and shearwing rays on route B join together, 0.30 and 0.56 seconds apart respectively. In wave 17, ironbacks on route A advance one every 1.80 seconds, with stitchmoths alongside at 1.50, 5.10 and 8.70 seconds; mirrorbacks on route B reinforce one every 1.90 seconds from 1.00 seconds.

|Wave|Cape of Sails|Broken Tide|Night Crown|
|---:|---|---|---|
|1|Fast 6|Fast 6 Armoured 2|Fast 6 Shielded 2|
|2|Fast 5 Fast 4|Armoured 3 Fast 5|Winged 4 Fast 5|
|3|Armoured 2 Fast 6|Winged 4 Fast 5|Armoured 3 Healer 2 Fast 4|
|4|Fast 7 Armoured 3|Splitter 3 Armoured 3|Cloaked 4 Winged 4|
|5|Winged 5 Fast 4|Fast 8 Healer 2|Splitter 4 Armoured 4|
|6|Splitter 3 Fast 6|Shielded 3 Winged 4|Shielded 4 Winged 5 Fast 4|
|7|Armoured 4 Winged 4|Cloaked 4 Fast 6|Fast 7 Fast 6 Healer 2|
|8|Healer 2 Armoured 4 Fast 4|Armoured 5 Healer 2 Fast 4|Armoured 5 Cloaked 4|
|9|Shielded 4 Fast 6|Winged 6 Splitter 3|Winged 7 Healer 2 Fast 4|
|10|Cloaked 4 Armoured 3|Shielded 4 Cloaked 4 Fast 4|Splitter 5 Shielded 4|
|11|Splitter 4 Winged 5|Splitter 5 Healer 2|Cloaked 6 Armoured 4 Healer 2|
|12|Shielded 4 Healer 2 Fast 7|Armoured 5 Winged 6 Healer 2|Shielded 5 Fast 8 Winged 5|
|13|Cloaked 5 Winged 6 Armoured 3|Cloaked 5 Shielded 5|Armoured 6 Splitter 5|
|14|Fast 9 Splitter 4 Healer 2|Fast 9 Splitter 4 Armoured 4|Winged 8 Cloaked 5 Healer 2|
|15|Shielded 3 Winged 3 Boss 1|Winged 7 Cloaked 5 Healer 2|Fast 10 Shielded 5 Splitter 3|
|16|—|Shielded 6 Armoured 5 Healer 2|Cloaked 6 Cloaked 5 Winged 4|
|17|—|Fast 10 Splitter 5 Winged 5|Armoured 6 Shielded 5 Healer 3|
|18|—|Armoured 4 Winged 4 Healer 2 Boss 1|Splitter 6 Winged 6 Cloaked 5|
|19|—|—|Fast 8 Armoured 5 Shielded 4 Healer 3|
|20|—|—|Shielded 4 Cloaked 4 Winged 4 Boss 1|

**Wick research.** Each line runs as a single chain from top to bottom; the previous node on the same line is the only prerequisite, and each row can be bought only once. The three lines can be invested in alternately. After the third island's results, the remaining wicks can still be used to return to the islands and try out a complete build.

|Order/price|Foundry|Watchpost|Lighthouse|
|---|---|---|---|
|1/1 wick|Stockpile: starting sand +15|Bowstring: ballista range +0.35|Resonance: signal tower aura and reveal radius +0.4|
|2/1 wick|Reclaim: 3 more sand at each wave payout|Heavy shot: mortar damage ×1.10|Coolant: slow duration +0.3 seconds|
|3/1 wick|Jigs: every upgrade to II and to III costs 5 sand less|Conductor: the share kept at each chain-lightning jump changes from 0.75 to 0.80|Afterglow: reveal after leaving a signal tower circle lasts 0.5 seconds longer|
|4/2 wicks|Moulds: each crown choice costs 10 sand less|Winch: attack tower base reload time ×0.94|Lens: range of all attack towers +0.35|

Crowns override the base values, research then applies to the result, and the signal tower aura is calculated last; the two range research nodes stack. Research outside a run and sand inside a run are saved separately. The Chinese names, English names and descriptions of campaign content, and the text for crown differences, are stored with their rows.

**Shared strings.** Each id below takes one row, with Chinese as the default and English alongside; sentences with values use named placeholders and are reordered for each language. Tower, enemy, island and research names are taken from the content rows. Wing's built-in settings text follows Wing's own language choice.

- Lobby: title, subtitle, defend, continueRun, chart, workshop, back, close, nextIsland, retry, ending, home, restartRun, restartWarning, abandonTitle, abandonCheckpoint, abandonDestination, abandonSail.
- Battlefield: coreHp, sand, waveOf, firstDeployment, incoming, entryName, groupCount, startWave, speedRate, saveRun, saveFailed, resetView, plotName, emptyPlot.
- Tower cards: build, upgrade, chooseCrown, levelOf, cost, missingSand, range, damage, reload, targetAir, targetGround, supportAura, nextTowerPage, previewTower, maxed, lockedCrown, cancel.
- Chart and workshop: lockedIsland, unlockHint, bestStars, waveTotal, wickBalance, researchBuy, researchOwned, requiresNode, missingWicks, nextRunEffect, nextChartPage.
- Results: won, lost, remainingHp, starsAward, wicksAward, islandLit, allIslandsLit, runTime.
- Hints and actions: hintPlot, hintTower, hintSelectTower, hintOrbit, hintPinch, hintUpgrade, hintSupport, skipFlyover, bossArrives, bossOpens, bossFalls, coreBreach, focusPlot, confirmAction, voyageLog.

## Screens

1. **The title is the dock.** The 960×540 first screen is a live panorama of the Cape of Sails. The crystal right of centre lights an empty tower site, the whale illustration on the left sits above the island and wave count, and the main button reads "Defend Cape of Sails". The player can drag to look at the island first, tap the main button to enter battle, or tap the glowing site directly to start the battle with that same plot already selected. The title registers the Wing lobby's continue, settings and credits entries. When the selected island still has an unfinished run, the main button shows "Continue"; tapping the lit site, the main button, the lobby's continue or that island's defend button on the chart all restore the exact position within the wave. Only tapping "Restart" on its own and confirming resets this run. When the player sets out for another island while an unfinished defence remains, the original island's name, the current wave and the destination are shown first; tapping "Cancel" keeps the original run, and only "Abandon and sail" replaces the save. Empty sites carry floating sign plates on short leader lines; while rotating or zooming, taps are cast towards the brass rings along the current camera. Settings include music, sound effects, Simplified Chinese/English and "Reduce shaking and flashes". The title and results screens turn off the common pause.
2. **Campaign chart.** Entered from the title, the workshop or the results. Three island maps are linked along a sea route, marked with entrances and merge points in the true orientation of each level. Lit sea lamps, earned stars and the next level's unlock condition are shown side by side, and the player selects an island by touch or focus and sets out. Restarting within a level resets only the current run. Before leaving an unfinished battle the player can save and go back, and the continue entry always points to that run.
3. **Defence.** The top bar shows, from left to right, health, sand, wave number and the next wave's direction; pause is in the top right. The bottom right holds speed, "Call wave" and "Reset view". The first-voyage preview shows "Wave on hold", prompting the player to build a tower or call the wave, and the road lights up a site that covers both approach routes at once. While choosing a site, the stretch of road within range lights up; five cards rise from the bottom. Tapping any card face switches the range circle on the ground, and the panel shows that tower's targets, price and values; payment happens only on tapping the priced build button in the bottom right. Only the selected card has the brass-patterned backing plate. Even while images are still loading, prices, names and build buttons remain usable. Once a tower is built, the card area lists the current values, the next rank's values and the price instead. At rank III it shows the front silhouettes and values of the two crowns. After a purchase the panel closes and the battlefield returns to full width. The first build, the first call of a wave and the first upgrade each teach one action in turn, and the guidance can be skipped. Narrow screens give priority to the central crystal, the enemy approach directions and the command buttons.
4. **Final wave.** Once the escorts are cleared, the entrance lanterns blink twice in a row and the mountainback whale's dorsal fin crests the island's edge first. A 2.4-second camera move pulls up and away from the crystal, sweeps under the island past the road shoulder on the far side, then films the whale's back from above and to the side of the boss's actual route, and finally returns to the player's original bearing and distance. During the camera sequence the rules clock is held, pending shells and reloads are kept, and dragging or tapping "Return to battle" takes over at once. With "Reduce shaking and flashes" on, a fixed whole-island shot and the entrance outline are used instead. When the boss drops past half health, its armour flips open to show lamp holes. The final blow enters 0.22× slow motion lasting 1.1 seconds of real time; the camera frames from road height looking up and to the side, with the whale's back and fins set against the night sky and the glowing stripes on its belly turning as the body rolls. The whale's body slides back along its route by at most 4.8 world units, landing on a stretch of road where its outline can be seen clearly. The camera holds until the roll settles, then widens from the same side; the shore lamps light up together, and after a 0.8-second whole-island close the results follow. The automatic playtest keeps these two real-time windows on the first island and replays them at 12× on the last two islands; after the sequence, the marching speed is restored.
5. **Defence results and campaign finale.** On a win, all of the island's lit lamps can be seen in the distance, stars fall one by one from the crystal to the panel, and the panel shows remaining health, time taken, best stars, wicks gained this time and the next island. On a loss the crystal goes out, the camera points at the last entrance that leaked, and "Defend again" and "Back to the chart" are shown. After a win on either of the first two islands, the ship puts into port for supplies; the player can take this run's wicks into the workshop or sail at once for the next island. The finale after the third island's win lists each island's best stars over a dawn panorama, and the player can view the final battle's defence report, return to the chart for missing stars or enter the Wick workshop. Score reporting uses the stars earned in the run, and timing uses the battle seconds elapsed in the game.
6. **Wick workshop.** Entered from the chart or the results. Three columns of research lines have four nodes each; selecting a node shows its prerequisite, current value, value after research and wick price, and once it is lit the connecting line is powered. Node buttons show a learned mark and the line's progress, and the preview on the right uses the values of the currently selected island. Purchases are saved immediately, and a save already at sea keeps using the research snapshot from the start of its run. Leaving returns to the original entry point. The full tree can be viewed even with no wicks. From the first phase on, islands and research lines not yet open show silhouettes and opening notes at these entries.
7. **Pause and resume.** In battle, Esc, Start or the touch pause button freezes movement, projectiles, the music sequence and the camera. The panel offers continue, settings, and "Save and leave". The game saves automatically at the end of a wave, at results and after buying research; a manual save can happen in the middle of any wave. The save holds the island id, wave number, random state, spawn cursor, enemy path progress and status timers, towers and reloads, projectiles, the crystal, both currencies, pending results, the camera, best stars and research; a version number and per-version migrations fill in new fields. When a slow-motion sequence or results screen is restored, the same run's stars, wicks and wave-clear income are paid out only once. A failed write keeps the current game and shows a prompt that allows a retry.

**Template structure.** The main entry uses wingPlay3d; a central state holds the run, the camera and the profile. Scenes only submit intents such as choosing a site, starting a battle, refitting and research. Pathing, economy, targeting and damage, enemy abilities, campaign and research are each handled by pure rules; they can run in Node with the same set of tables. The rules produce one-off presentation events, which the views consume to update plots, enemies, ammunition and panels. The automatic player goes through the same command entry. Every frame reports the island result islandOutcome and the campaign result outcome; the campaign is still in progress while refitting between islands, and the voyage ends only on a loss or a win on all three islands. Building and finishing the first tutorial, each island's start and win/loss, and tower or research upgrades record the matching business events; level events include the level number, seconds and the run's stars. The optional genes are three-acts, telegraphs, level-progression and upgrade-shop, used to describe the existing pacing, warnings, sea route and growth outside the run.

The timing parameters for level cameras, lamp lighting and shells have feel sliders labelled in Chinese, read through wing.tune. Orbit sensitivity ranges over 0.16–0.64°/pixel, shell arc height 1.8–4.0, trail 0.12–0.36 seconds, boss flyover 1.6–3.2 seconds and slow-motion rate 0.15–0.40. The defaults take the values listed under Play and Art; projectile flight time in the rules is independent of the arc's visual height. The island centre, towers, entrances and the boss are marked as objects with wing.tag, and preview signs and actual spawns use the same entrance ids. Touch interaction uses named game.onTap handlers and equivalent semantic buttons, confirmed together when the gesture ends.

## Interface

Colours are taken from the night sea, the brass rings and the crystal. The primary colour is crystal-lamp gold `#F1BC68`, with dark ink text `#19272D` on it. Secondary buttons are teal stone `#284651` with ivory `#F7EDD7`. Warnings are enemy-banner copper red `#974737` with warm white `#FFF2E2`. Panels use night-sea blue `#112530`, body text uses ivory, and notes use mist teal `#B5CBCB`. Pause, settings and credits share this theme.

On the 960 × 540 stage: large title 44, title 30, body 24, notes 21, corner radius 10. Main buttons are 88 high, and secondary and text buttons are 76 high. In landscape the main actions sit in the bottom right, and the top right in battle is kept for pause. Options show focus with a brass border; confirm buttons show the action about to be taken and its cost. When sand, wicks or prerequisites are lacking, the button dims, and tapping it shows the reason.

| Screen or state | What to see first | Single main action | Secondary actions |
| --- | --- | --- | --- |
| Dock | Island name, crystal and current wave | Defend the selected island; Continue when there is an unfinished run | Orbit the island, pick a site to start directly, chart, workshop, Restart, settings, credits |
| Sortie confirmation | The run to be replaced and the destination | Cancel, keeping the run | Confirm Restart or Abandon and sail |
| Campaign chart | The selected island's entrances, wave count and best stars | Set out for the selected island | Choose an island, view conditions for locked routes, return to port, workshop, view the unlocked finale |
| Preparing | Crystal health, sand and enemy approach directions | Call wave | Choose a site, reset view, change speed, pause |
| On the march | Enemy approach directions and crystal health | Choose a site to deploy | Orbit the island, reset view, change speed, pause |
| Open site | The selected tower's range, targets and sand price | Build the selected tower | Preview other towers, close |
| Tower upgrade | Current values, next rank's values and price | Upgrade to the next rank | Close |
| Rank III crowns | The effect of each of the two crowns | Fit the selected crown; close the details once locked | Compare the two crowns, close before choosing |
| Final-wave flyover | Entrance, whale's back and boss health bar | Return to battle | Drag to take over, pause; results follow automatically after the whalefall lights the lamps |
| Defence won/in port | Stars earned this time, wicks gained and remaining health | Sail for the next island; on the last island, view the finale | Chart, workshop, Defend again |
| Defence lost | The extinguished crystal and the last entrance that fell | Defend again | Chart, workshop |
| Campaign finale | The lights of the three islands and each island's best stars | Return to the chart for missing stars | Workshop, final battle's defence report |
| Wick workshop | The selected research's prerequisite, current value and value after research | Learn the selected research | Browse research lines, back |
| Pause | The current game is paused | Continue | Settings, Save and leave |
| Settings | Current language, volume and the "Reduce shaking and flashes" option | Done and back | Switch language, adjust volume and motion effects |
| Credits | Roles and credits | Back | Read the list |

## Art

The Cape of Sails opens on bright clouds. Blue route markers and the gold crystal identify the path and the goal. The other islands retain their own lighting.

First make the style sheet assets/style.png, drawing the crystal, the whale, a mortar, a road shoulder, a card face and the dark sky in one frame, as the colour reference for the whole art set. World models are built in code with Wing's defineModel. wing.slot3d displays the models made of these named parts directly, and the production flow exports no .glb. A slot's file field is left for models that creators substitute or that an external 3D service delivers. Creatures have rig set to true; towers, islands, fixtures and ammunition have false. Each rank adds one solid brass band, and the two rank III branches change the crown silhouette. Building takes 0.28 seconds, rising into place section by section from the base; towers recoil when firing, frost patterns spread around the feet when an ice needle hits, and death fragments fall towards the sea of clouds. Actions trigger wing.act's attack, hit, die and so on, and the whole slot instance is removed when it is recycled.

Trees are made of a pine trunk and two layers of canopy, dark and light; rubble is made of rock ridges and low stones; grass tufts are rows of three-edged blades. Piers keep their wooden posts, mooring pins and railings, and harbour flags keep their mast step, mast and flag cloth. Roads are laid along the march lines, each segment a dark road bed carrying a row of light stone slabs. Identical trees, grass tufts and roadside stones share geometry and are placed by position, facing and size. Distant reefs keep their upper and lower rock layers and lookout posts.

Models face local +Z as their front. The front cell of the four-view sheet and the separate front picture are taken from +Z, so enemies' faces, the whale's snout, arrowheads and muzzles can be recognised. Each of the five towers uses one fixed tower foot carrying a separate turntable. The turntable, upgrade bands and crown use the position of the same plot and settle into place with building, upgrading and aiming. The mountainback whale's pectoral fins, back armour and the furnace patterns on its belly each move with the whale's body.

- island-cape: The Cape of Sails is shaped like a folded triangular sail, with a hanging pier on the west side, slate on the north side and a signal mast standing on each of its two headlands; rock ridges hanging beneath the island make rotation easy to see.
- island-ring: Broken Tide is a rock ring with a gap; its two holes can be seen through from an oblique side, and a narrow ridge joins the island centre; the bends are paved with light grey stone.
- island-crown: The Night Crown is enclosed by four petal-shaped cliffs, with staggered high terraces to the south and north and a small warmly lit platform in the middle.
- crystal: A hexagonal amber core hangs between three dark brass claws, and the outer edge of a ten-sided stone base is set with a ring of brass trim.
- crystal-broken: The shattered brass base that replaces the crystal at the island centre when the island falls.
- plot: An octagonal stone base with a brass rim, and a light cross mark on a dark inset panel.
- gate: Two ribbed gate posts leaning towards the island, topped with double-sided warning lamps that can be recognised from behind.
- beacon: A three-sided storm lantern on a short sea-cliff post; when unlit it still keeps a glint on its glass, and at the end of the game they all light at once with glowing faces.
- tower-arrow: A grey-green stone column with braces on both sides and a flag hanging at the back; a brass turntable carries a narrow bow, its string and a bolt rail with an arrowhead.
- tower-cannon: A low, wide black-iron mortar bowl sits on two brass trunnions, and its elevation shows a bright orange bore.
- tower-ice: A blue-white ice needle hangs between the three leaves of a cold-teal bracket, its tip pointing at the target.
- tower-tesla: A deep indigo insulating platform carries two forked electrodes, with a white core at the arc gap.
- tower-support: A pierced rotating mirror lamp is fixed on a tripod, its yellow-green fan-shaped windows shining towards neighbouring towers.
- tower-band: A riveted brass band. A rank II tower gains one, a rank III tower gains another, and they can be counted from every side while orbiting.
- crown-piercer: The Piercing rail becomes a long single-rail heavy crossbow with thick, straight arms and a whitish bolt groove.
- crown-twin: The Twin bow sets two narrow bows apart on the brass tower top, with the left and right bolt magazines staggered.
- crown-meteor: The Meteor gun mounts a single short, thick heavy barrel sleeved with a ridged counterweight ring.
- crown-bloom: The Bloom mortar is set apart from the heavy gun by a petal-shaped flared muzzle and a slotted firebox.
- crown-deep: Deep frost is a long vertical ice spike with three deep blue guard fins fitted to its lower end.
- crown-mist: The Mist ring fits a ring of horizontal translucent fins around a short ice core, which flip outwards when it fires.
- crown-prism: The Prism coil adds three light-splitting prism faces above the electrodes, its outline opening towards the sky.
- crown-short: The Short circuit encloses a small arc between two thick grounding prongs facing each other, with a compact top.
- crown-scope: The Far lens's long-barrel searchlight projects from the tower body, its long hood pointing at the reveal zone.
- crown-bell: The Quickbell is a brass bell hung between twin frames with a small external hammer; boost pulses go out from the bell's mouth.
- enemy-runner: The gale fox leans its body forward on long hind legs, with a pair of yellow eyes and two red ears on its head and a long tail with a pale tip behind it; offspring reuse the shape, scaled down.
- enemy-armor: The ironback keeps its head low, heavy at the shoulders and low at the hips, with three overlapping steel plates around a short horn and four thick legs.
- enemy-flier: The shearwing ray has flat scissor-shaped wings, dark red wingtips and a long thin tail, and its shadow keeps a gap from its body.
- enemy-splitter: The rift spider has four pairs of short splayed legs, and the two purple halves of its back shell spring open along a bright crack.
- enemy-healer: The stitchmoth walks with its thin wings folded, and a pair of long emerald lamp antennae on its forehead rise before it heals.
- enemy-shield: The mirrorback carries a segmented mirrored dome shell, with brass clasps on its rim echoing the outer hexagonal shield.
- enemy-cloak: The veil fox has two zigzag tails; while cloaked, a translucent dark purple silhouette alternates with white eye lights.
- enemy-boss: The mountainback whale swims low over the road, pectoral fins spread, with three basalt armour plates on its back that can flip open; its belly lights echo the colour of the island centre.
- whale-ridge: One snow-streaked basalt back plate of the mountainback whale, joined to its back by a brass-clad hinge mount; the three are staggered, and each flips outwards at half health.
- whale-fin: The mountainback whale's long pectoral fin, with hard teal-blue facets and brass-coloured fin lines, rising and falling as it swims.
- shot-arrow: A pale gold straight shaft tipped with a bright white faceted arrowhead, whose point stays visible as it flies past dark stone.
- shot-shell: A fist-shaped black-iron shell with an orange band around its belly, still clearly solid as it flies across the blue distance.
- shot-ice: A short ice needle with blue-white facets that leaves a six-petal frost pattern under the target's feet on a hit.

Sky fog colour, range circles, frost patterns, lightning zigzags, shell trails and fragments are drawn by the engine. A shell moves linearly between its launch and landing points with a height of 4h·u·(1−u) added, base arc height h=2.8 and progress u from 0 to 1, and its trail keeps the last 0.22 seconds of its path. When the landing point is locked, a ring lights on the ground first, and the shell bursts only on landing. Each chain-lightning jump shows its line 0.07 seconds later, an ordinary arc stays for 0.19 seconds, and the positions are those of the enemies the rules chose. The real moment of each hit lines up with its jump segment; a single shot locks its chain first, a segment whose target is gone fades at that target's last known position, and the later locked segments still check life and visibility independently. A single oblique key light casts the shadows of towers, enemies and bridges, and a cool hemisphere light fills the dark sides; distant lamps use emissive materials, and point lights with a range are added only near the island centre. Building dust, hit rims, burst debris, heavy-hit pauses and shaking are all driven by actual events; with "Reduce shaking and flashes" turned on, chain lightning marks each real hit with a single straight segment, and shells keep the landing ring but drop spinning, bright trails and shaking. The boss's entrance and the whalefall use a fixed panorama, the killing blow shows the settled pose directly, the shore lamps light steadily together, and sound effects and the timing of the results are unchanged.

The icon is for the store and exports, the sea of clouds is a world texture, and the other sprite2d images are for the interface. Images have no text baked in. There is no human commander in the world and there are no dialogue portraits; each of the eight enemies has one preview portrait facing the same way as its model.

- icon: A square emblem with no text: three brass claws holding a glowing amber crystal on a deep blue ground.
- cloud-sea: An indigo sea of clouds seen from above on the island, the clouds tinged teal only on their lit edges. It is the texture for the distant plane below the island and forms parallax with the hanging rock while orbiting.
- front-plate: A matte brass plate for the title, with the crystal's reflection on the left and its right edge fading out to reveal the live island view.
- chart-back: The chart background: a few wisps of thin cloud on blue-black nautical paper, leaving space for the three island maps and the sea route.
- research-forge: Brass tongs and warm gold sparks, marking the Foundry line.
- research-watch: A brass sight and teal fletching, marking the Watchpost line.
- research-light: A navigation lamp inside a teal glass lens, marking the Lighthouse line.
- workshop-back: The Wick workshop's dark teal repair bench, with brass wires leading to the three research columns and no tool clutter in the reading area.
- card-back: The deep blue backing plate of the selected build card in battle, with a brass line engraved along its short edge.
- voyage-dawn: The finale's panorama of the three islands, the shore lamps of the Cape of Sails, Broken Tide and the Night Crown linked along a golden sea route, with dawn light rising from between the clouds.
- result-dawn: A band of dawn cloud for a defence win, with three warm streaks of skyline light, leaving room for the real lit island.
- result-dark: An extinguished lamp shade around the edge of the defeat panel, left open in the middle so the fallen entrance can be seen.
- map-cape: A hand-drawn top view of the Cape of Sails, with the signal masts on its two headlands and the two stone roads onto the island in their true positions.
- map-ring: A hand-drawn top view of Broken Tide, with the two dark rock caves and the three gate posts clearly separated.
- map-crown: A hand-drawn top view of the Night Crown, with the four petal terraces and the facing merge points surrounding the lamp heart.
- card-arrow: Warm light from above and to the side lights a long bow and brass fletching; the recognisable silhouette is tall.
- card-cannon: A black-iron muzzle and a shell with an orange band; the silhouette is low.
- card-ice: A cold-teal bracket holding a slender ice needle, with a white facet at the tip.
- card-tesla: A purple-white zigzag between two indigo forked electrodes.
- card-support: Yellow-green fan windows and a rotating mirror on a tripod, the window light falling to the edge of the picture.
- badge-piercer: A cross-section of the piercing rail and a single white bolt piercing folded armour.
- badge-twin: Two narrow bows crossed, with two bolts pointing at different places.
- badge-meteor: A concentrated bright white landing point beneath a heavy shell.
- badge-bloom: A petal-shaped muzzle and a spreading orange blast ring.
- badge-deep: A long deep blue needle driven into the centre of a hexagonal frost pattern.
- badge-mist: Flat-lying ring fins and three layers of pale teal mist bands.
- badge-prism: Thin lightning zigzagging continuously above a three-sided prism cap.
- badge-short: Two thick prongs gripping a shield plate that is cracking open.
- badge-scope: An extended long lens barrel and a thin, narrow yellow-green beam.
- badge-bell: A swinging hammer striking the bell's mouth, with two golden echo ripples on the rim.
- portrait-runner: The red-eared gale fox's profile and its swept-back long tail form a diagonal.
- portrait-armor: The ironback's brow armour fills the upper half of the picture, with an eye showing below the short horn.
- portrait-flier: The shearwing ray seen from the front, spreading its thin wings, their tips stained red.
- portrait-splitter: Two purple shell halves open outwards, revealing two glints of offspring eyes.
- portrait-healer: Emerald lamp antennae frame the moth's face, and the wing edges keep soft bright facets.
- portrait-shield: The turtle's head pokes out from under the hexagonal mirror shield, with a brass clasp as a scale reference.
- portrait-cloak: Half of the veil fox's dark face and one white eye.
- portrait-boss: The mountainback whale from the front, its three rock plates like mountain peaks, with a golden seam of belly light showing.
- hud-life: A small silhouette of the three-clawed core, for the health bar.
- hud-sand: Three grains of brass-gold crystal sand with light and dark facets, shared by prices and the balance.
- hud-wick: A short coiled glowing wick, distinct from the faceted sand.
- hud-star: A five-pointed brass star with a concave centre; earned and empty slots use the same image at different brightness.

## Sound

Three loops adapt the first strain of Christian Petzold’s Minuet in G, [BWV Anh. 114](https://imslp.org/wiki/Minuet_in_G_Major_%28Pezold%2C_Christian%29), from the 1725 Anna Magdalena notebook. The harbour and defeat use music-harbor, combat and the whale use music-vigil, and victory uses music-beacon. The score stops for the whale fall. The five legacy override slots remain available. These are local renders of a public-domain score. No external recording is included.

- theme-bgm · Legacy project-wide override.
- battle-bgm · Legacy project-wide override.
- boss-bgm · Legacy project-wide override.
- dawn-bgm · Legacy project-wide override.
- dusk-bgm · Legacy project-wide override.
- sfx-focus: A light brass tap when a plot, card or research node is selected.
- sfx-button: A short pluck when in-game buttons such as confirm, back, speed, tower cards and research nodes are pressed.
- sfx-deny: A muffled clunk when the balance is short, a prerequisite is unmet or a locked crown is selected.
- sfx-build: After payment succeeds, three sounds rising from low to high as a stone base locks into its joints.
- sfx-upgrade: The upgrade band closes, followed by one short rising note.
- sfx-crown: The crown locks: two metal pieces clasp together, leaving one long ring.
- sfx-wave: Two signal pips, distinguishable by distance, as the entrance lamps flash; the tail is shortened when the wave is called early.
- sfx-arrow: A fine snap as the bowstring leaves the catch.
- sfx-cannon: A low hollow drum as the shell leaves the barrel, with a light whistle at the end of its trail through the air.
- sfx-ice: Two thin panes of glass flicking lightly as the ice needle leaves its bracket.
- sfx-tesla: A short electrical hiss like a sharp intake of breath as the electrodes strike an arc.
- sfx-link: The pitch rises one small step after each real jump hit, lined up with where the arc lands.
- sfx-aura: A short harmony swept out by the lens when a neighbouring tower first enters the haste circle.
- sfx-hit: A crisp stone-chip sound for ordinary hits; identical sounds within 0.06 seconds are merged.
- sfx-impact: One low drum hit plus gravel as a shell lands; heavy hits add a slight shake and a pause of no more than 0.05 seconds.
- sfx-slow: A click when frost first takes hold or a slow deepens; refreshing at the same strength only updates the frost pattern.
- sfx-shield: A short muffled thud when the shield plates absorb damage, with the tail brightening when the shield breaks.
- sfx-reveal: A rising glass tone when a cloaked enemy is revealed.
- sfx-heal: Two soft glass tones as the lamp antennae close and the target actually regains health.
- sfx-split: One crack and two taps as the parent shell splits and two offspring land.
- sfx-death: An ordinary enemy falls, with the pitch of the dull thud changing with its size.
- sfx-gain: A metallic roll when sand arrives and for wave-clear supplies, with the number rolling to its new value along with the sound.
- sfx-leak: When a leaking enemy costs health, the crystal gives a low scraping groan and the health bar flashes briefly.
- sfx-boss: A long whale call from far away as the dorsal fin crosses the entrance.
- sfx-rupture: The three rock plates slide one after another as the boss's armour opens at half health.
- sfx-lights: When the whale falls the drums stop abruptly, and all the shore lamps share one low bell and a run of bright overtones.
- sfx-win: A three-note rise for the victory flash and the falling stars, resolving according to the number of stars earned.
- sfx-fail: A short crack and a low closing note as the crystal shatters and the screen darkens.
- sfx-research: After research is bought the brass wire powers up, rising one note along the current research line.
- sfx-save: A light click when a save succeeds; a failure uses the deny sound and shows text.

## Acceptance

- 【起手】With no research on the Cape of Sails, build one rank I mortar on plot 3. As the first Gale fox approaches from A, watch the carriage turn and lift on its fixed foot.
- 【回应】The orange-banded shell leaves the recoiling muzzle. Copper marks hold the aim point for 0.72 s. The first fox tumbles on impact and the next runs on.
- 【余韵】Watch the gun settle and the marks fade. The first hit raises sand from 70 to 73. Leave the gun alone. Shot three drops two foxes and takes sand from 76 to 82.

Each system's observed values are taken from the same running game state. The table below gives the acceptance conditions for the later phases.

|System|Player action and visible result|State change to observe|
|---|---|---|
|Waves and marching|On the first sortie the player can freely compare the five towers, and the first enemies appear only after a tower is built or "Call wave" is tapped; the wave can be called only after the last offspring from both entrances has gone. On island 2, a single wave can send enemies staggered from three gates.|waveNumber rises from 1 to 15, 18 and 20 on the respective islands, and the current wave number holds while active enemies or pending spawn groups remain.|
|Shoulder building|On the first island, use 135 sand to build a mortar and an arc coil on two empty plots, leaving balances of 70 and then 0; tapping the same plot again charges no more sand.|occupiedPlots goes from 0 to 1 to 2, and occupied positions equal the number of towers.|
|Sand supply|Kill all 6 gale foxes of the first wave and clear it; the floating income text flies from the road to the balance; enemies that leak give no bounty.|earnedSand rises from 0 to 28, and the unspent first-island balance is 163; income includes actual kills and wave-clear supplies, excluding the starting sand.|
|Crystal guard|Let one gale fox and then one ironback leak through; health goes to 19, then 17; leaving the defence empty allows a retry, and holding to the last wave allows the voyage home.|crystalHp falls from 20 to 19 and 17; outcome is lost on the step health reaches zero, won when the last wave is cleared with positive health, and playing otherwise.|
|Orbit command|Drag from the side round to the back to see the hanging rock and the far side of the enemies; after zooming, the same numbered plot can still be tapped. Lifting two fingers causes no purchase.|orbitYaw changes with dragging, differing by 32° per 100 pixels of horizontal movement; the camera distance stays within 22–42, and reset view restores the initial value from the island table.|
|Lobbed mortar fire|Place a mortar outside a bend; the orange-banded shell clears the front rank and bursts inside the previewed circle; gale foxes that walked out of the circle and shearwing rays overhead keep their health.|shellsInFlight is the number of live shells in the rules, 0→1 on firing and back to 0 after 0.72 seconds; a rank I mortar landing deals 30 damage to each unarmoured ground enemy.|
|Jumping arc chain|Let three visible unshielded enemies pass an arc coil at the same time, and watch the zigzag touch three different targets segment by segment; a fourth is safe from a rank I chain.|Against a group of unarmoured targets at full health, rank I deals 22, 17 and 12 health damage, and secondaryShockDamage rises from 0 to 29, counting only the actual health lost after the first jump.|
|Frost slowing|On a straight road, hit a gale fox with a rank I ice needle; frost forms under its feet, its speed drops from 2.10 to 1.575 and recovers when the duration ends; equal strengths do not multiply together.|strongestSlow takes the largest slow fraction actually in effect on the field, going from 0 to 0.25, and returns to 0 after the last slow expires.|
|Signal-tower field|Build a rank I signal tower next to a rank I ballista; the ballista's reload changes from 0.65 seconds to 0.65/1.12 seconds; a veil fox inside the circle lights up and returns to its own state 1 second after leaving.|boostedTowerCount goes from 0 to 1, and is still 1 when two identical signal towers cover the same ballista.|
|Tower upgrades|Pay 32 and then 48 sand for a ballista, and see two new brass bands and the panel's damage go 12→18→27.|highestTowerLevel is the highest rank among built towers, rising from 1 to 3; when 1 sand short, the balance, rank and reload all stay unchanged.|
|Twin rank III crowns|Pay 60 sand to choose the Piercing rail for a rank III ballista; it deals 27 to a target with 50% armour, and its other branch can no longer be bought. The other nine crowns are each checked against their matching targets, radius, duration or fire rate.|crownedTowerCount goes from 0 to 1, is still 1 when the same tower confirms again, and records the single crown id.|
|Mixed-enemy synergy|Watch shearwing rays cross the mortar circle and a parent spider split into two on the spot. In later mixed groups, a stitchmoth heals 12 points, a veil fox is revealed in the searchlight, and a mirrorback takes the first hit.|splitChildren records the offspring actually born in the run; in wave 6, breaking three parent spiders raises it from 0 to 6, and the wave cannot change before the offspring are cleared. Once mirrorbacks are open, absorbedByShield is also checked going from 0 to 22, a 32 shield leaving 10, with health unchanged.|
|Mountainback whale showdown|After the final wave's escorts are cleared, see the whole-island flyover and the armour breaking, then verify the whale crossing the line and the whale falling separately. In the victory shot, all the headland lamps that were dark before can be seen at once.|bossPhase moves through 0 waiting, 1 entering the island, 2 advancing, 3 armour open, 4 fallen, 5 breached. On the first island, the armour opens the first time the 820 health drops to 410, and 4 and 5 are mutually exclusive. On falling, the island's 6/8/10 shore lamps light at once.|
|Campaign chart and star rating|Hold the same island with 7, 8 and then 15 health, earning 1, 2 and 3 stars, then replay with 14 health; back on the chart, the best record is still three stars.|campaignStars sums each island's best stars, 1→2→3→3 in the example; the wicks gained each time are 3, 1, 1, 0. Full stars on all three islands is 9.|
|Wick research|With the first win's earnings, buy Stockpile first and then Reclaim; restarting the first island shows 150 starting sand and 3 more for each wave clear. The same node cannot be bought a second time.|learnedNodes goes from 0 to 1, then 2; the prerequisite for the Foundry line's next tier is met, at a total cost of 2 wicks. Buying all 12 nodes costs 15 wicks in total.|

**Phase-by-phase acceptance.** Every phase can be played from the title through to that phase's win or loss results. The temporary hold targets for phases one to four are 3, 3, 7 and 14 waves, taken as prefixes of the same first-island wave table. The results clearly mark the phase target; phase records are kept in playtest saves tagged with the content version, and first wins and wicks on the real islands count only for a complete clear. Later migrations keep verified runs and settings, and saves whose old phase has ended set out again from the first island. Phase one already covers building with one finger and with the keyboard, switching language while paused, saving mid-run and continuing, three-wave wins and losses, and the main audio-visual feedback. Every interactive icon, plot and tower card has semantic names in both languages, and touch buttons are at least 44×44 stage units. On both desktop and phone, tapping, dragging and zooming are each verified once from any oblique rear angle.

Phase two's trial voyage goes from the port through the chart and the workshop and back to the chart to set out. The automatic defender first spends 65 sand to set up a mortar on site 3, then spends 70 sand to set up an arc coil on site 7. The first wave checks shell flight and landing points, and the second wave's two columns check lightning jumping between columns. The test records actual hits across entrances and the number of shell landings. The player can change the order of tower purchases and the sites chosen. At the end of a wave, shells already fired land and chains already released run their course before the wave-clear supplies are paid.

Phase three ends with results after holding through wave 7. The automatic defender sets a frost spire on the fourth site and a signal tower on the sixth, then picks the ballista position by seed and upgrades the frost spire to rank III. The total spend with all five towers in place and the frost spire fully upgraded is 370 sand. Wiping out all seven waves, including the six offspring and the supplies after each wave, gives an income cap of 295. Over twelve seeds the standard defence must win at least nine, with winning runs taking 90–150 game seconds and income reaching 75%–100% of the cap. Separately, twelve undefended runs must all be lost. In the battle view, frost patterns identify controlled enemies, gold-green lamp rings identify boosted neighbouring towers, and brass bands identify tower ranks.

Phase four starts from the same 135 sand and opens the complete waves 8 to 14 in order. Tapping a rank III tower shows two crown cards side by side with their effects, costs and shortfalls; after payment the card face and the tower top both change to the chosen crown. Each tower is limited to one crown per run. From wave 8 the stitchmoth can be seen raising its antennae and then sending healing light to a wounded ally; wave 9 reads the mirror armour shattering, and wave 10 reads the fox's shadow moving in and out of the signal-tower field. The automatic defender adds a frost spire and a signal tower at the merge point and saves kill and wave-clear income to finalise its main damage tower; the first choice leaves time for comparison, ordinary marching is fast-forwarded, and attacks and casualties are still resolved at thirty rule steps per second. The income cap for wiping out fourteen waves is 726 sand; over twelve seeds the standard defence wins at least nine, winning runs reach 75%–100% of the cap and hold the island for 180–300 game seconds, and twelve undefended runs are all lost. Measured runs should show crownedTowerCount from real payments, health restored healedHp, shield absorption absorbedByShield and the cloak clock. Battles in progress from the old version keep tower positions, projectiles and waves, and old saves that have completed seven waves can start the fourteen-wave voyage.

**Rule regression.** Node rule tests are split by system and import only pure state, rules and the engine-free content adapter layer. With fixed stepping and the same random seed, saving and reloading must match continuous play in wave number, balance, projectiles in flight, enemy ability clocks, the ending and rewards; the tests cut off separately while a shell is rising to the top of its arc and while a split is under way. When zero health and clearing the last wave happen in the same frame, the loss takes precedence. Double-tap purchases, entering results twice, migrations and reloading a save that has already paid out may each settle only once. Each tower type is tested at I/II/III and with its two mutually exclusive branches, and each enemy type is tested for death and leaking. When one row's tower price, entrance, enemy speed, group count or research value is changed, the same commands should produce the corresponding change.

**Balance targets.** With fixed seeds 1–12, each island runs 12 games using the automatic playtest's public strategy, starting from empty sites and the island's standard start, first with a zero-research snapshot as a comparable baseline. The three official islands carry out, in turn, the fixed defence orders in the level table: first building by battery, then building, upgrading and choosing crowns by mixedDefence; on a wave that contains the trigger for the boss's escorts, finalDefence is added. The seed selects the formation substitutions and alternative plots; opening orders that have a formation add a 0.2–1.2-second wait by seed once the clock starts. When sand is short, the strategy waits for income. All spending goes through the player's commands, and all casualties and leaks are kept as they happen.

|Test target|Cape of Sails|Broken Tide|Night Crown|
|---|---:|---:|---:|
|Median time of winning runs at normal 1× speed, including preparation between waves, excluding pauses|3–6 minutes|4–8 minutes|5–9 minutes|
|Standard strategy wins/12|9–12|7–11|6–10|
|Matching enemy wins/12|0–3|1–5|2–6|
|Cumulative new sand with no research and every enemy killed, first five waves/whole level|196/796|217/1119|239/1436|

On each island at least one seed wins through to the last wave, all 12 seeds reach a clear win or loss, and the undefended strategy loses all 12 games on each island. The median cumulative new sand in the standard strategy's cleared runs should be 75%–100% of each island's wipe-out cap, and the balance at every point is starting sand + cumulative income − cumulative spending and is never negative. Phase one also tests a three-wave stage separately: wiping out the first island with zero research can bring in 105 sand, with a target of 0.4–1.5 minutes; that phase checks wins and losses with two strategies, holding and building no towers at all; letting all three waves leak totals 25 points of damage, and an undefended run must fall on wave 3. Each phase outputs the number of games, the seeds, each island's wins and losses, time percentiles, sand earned and spent, and the peak count of units on the field/projectiles in flight at once in the densest wave. In the release version's zero-research recheck, the Cape of Sails had twelve wins, Broken Tide and the Night Crown eight wins each, and the median times of winning runs were 4.39, 5.54 and 6.18 minutes respectively. Undefended runs lost twelve times on each of the three islands.

**Visible automatic playtest.** From a brand-new profile it automatically taps the site on the first screen, orbits the island and zooms, and with 135 sand picks the mortar and the arc coil first; the first mortar shot is framed with a side camera that takes in the muzzle, the top of the arc and the landing point, and the burst point is kept after landing; the first multi-target chain is framed from above, taking in the firing tower and every locked end point, and play resumes after the last jump. Both cameras follow the real projectile path or discharge resolution. When the ordinary waves of the three islands are fast-forwarded they use the same set of 53 waves and the same rules for costs, hits and leaks; in human play, the boss flyovers and whalefalls on all three islands play in real time; the automatic demonstration plays these two sequences in real time on the first island and at 12× speed on the second and third islands. The first island's showcase seed is fixed from among the seeds measured above to win, and within about one minute it shows building, the five towers working together, upgrading, choosing a crown, the eight kinds of enemy, the boss flyover, the slow-motion lighting of the lamps, the star rating and buying the first research; it then continues through the other two islands to the finale. Separately, an undefended start goes from the title straight to defeat. Every frame reports the actual values in the system table, and key points emit hit/miss/win/fail/milestone. When four consecutive frames about 1/6 second apart are checked, a projectile crossing the top of its arc, enemies advancing or lightning stepping between different targets should be recognisable. Simulation time, showcase time, volume and the "Reduce shaking and flashes" setting are independent of each other.

Phase five opens the complete fifteen waves of the Cape of Sails. In the final wave, three mirrorbacks come first from the West Pier and three shearwing rays from the North Ridge, and once the escorts are cleared the mountainback whale enters the island from the West Pier. The entrance, the armour opening and the whalefall each leave a battle save that can be continued; resuming midway keeps shells, reloads, the player's view and the progress of the sequence. When the whale falls, the kill and 30 sand are recorded, the six lamps light in the same frame, and after the wide shot finishes the 10 sand of wave-clear supplies are recorded. When the whale crosses the line the crystal drops to zero at once, and the results mark the one that broke through. Over twelve seeds the standard defence must win at least nine, undefended runs all lose, the median winning time is 3–6 game minutes, and income is 75%–100% of the wipe-out cap of 796.

Phase six opens all nine entrances, twenty-seven tower sites and fifty-three waves, and the chart overprints the actual approach routes, merge points and crystal on the island pictures. After a clear the player can sail straight to the next island or return to the chart to choose an island already opened; after the third island's results comes the "Lights across the sea" voyage finale. Verifiable fifteen-wave whalefall results in old saves move into the campaign star book. The battle in progress and the island selected on the chart are saved separately, and reloading does not pay out result wicks again. In high-speed playtests, neighbouring hit sounds and projectile flashes are merged to the rhythm of the picture, while actual damage, supplies, lamp lighting and star ratings are settled one by one.
