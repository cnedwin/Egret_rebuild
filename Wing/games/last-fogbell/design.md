# The Last Fogbell

## Play

Leadtide lies sunk in sea fog. Every night the old clock tower couples four sets of winches to its main shaft in turn, and the salvager Foldlamp rides these four runs of ferry cages out and back. Tonight she must bring the Mother Pendulum home from the stopped time-signal works and fit it into the clock at her lodgings, which will not run. The player can avoid the guards for the whole game. Every shift asks what to cram into the pack, when to stop, and which ferry can still be caught.

**One night's timetable.** Each of the three districts has its own game clock, with limits of 9:00, 10:30 and 12:00. The first ferry docks at 8:00, 8:30 and 9:00 respectively. The whole night's timetable can be read from the start, and four flags on the landmarks mark the departures by the shape of their notches. Each district's four ferries take over from one another in order, each opening once. In the early part of a window the player can enter the waiting area, check the fare, sort the pack or hold off pursuers. With 10 seconds left the clock tower strikes its first note, and the pendulum on the tower can be seen even outside the crosshair. With 4 seconds left the outer ring opens, and stepping into the beam of light of radius 2.4 m underfoot boards the cage. A player already waiting inside the ring also boards. The fare gate first authorizes this departure's price on interact, and deducts it from the main pack only at the moment of boarding. Missing items, a withdrawn authorization or a change of departure deduct nothing. The first and last ferries of each district are free.

Time windows are closed on the left and open on the right, and at the boundary the old gate closes before the new one opens. Fixed rule steps of 1/30 s record the moment of first crossing the entry ring; within the same instant, damage that has already arrived is settled first, then survival and entering the ring are judged. Health reaching zero, or still being in the district when the last ferry closes, is a loss. Success and failure both freeze this run's list and go to settlement. Going back alive and empty-handed also counts as an extraction. After bringing the Mother Pendulum back from the third district and fitting it into the clock frame at home, the full ending is reached; after that all three places can be revisited freely.

**Walking and aiming.** A fixed north-up oblique top-down camera; on the ground X points east and Z south. WASD / arrow keys or the left stick give the direction of movement; the mouse points at the ground, and the gamepad or touch right stick aims independently. When idle the body turns with the step direction; while aiming, the upper body and flashlight follow the crosshair, and releasing the right stick keeps the last facing. Walking is 4.2 m/s, crouching 1.8, starting acceleration 18 m/s², braking 24. The character capsule has a radius of 0.36 m and a height of 1.7 m. C toggles crouch. Space rolls in the movement direction, or along the facing when not moving; the roll travels at most 2.7 m, takes 0.42 s, and its cooldown is 2.8 s from the start of the roll. From 0.08 to 0.28 s it is invulnerable, and meeting a wall it stops in front of the wall. A roll interrupts searching, reloading and bandaging.

**Lamp and shooting.** The night lamp is always on: a cone of 36° full angle, effective range 18 m, cut short behind walls. When it sweeps the unobstructed guard nearest its axis, the HUD keeps that target and shows its eye-lamps, distance and attack tell; leaving the beam clears the lamp mark. Distant eye-lamps can appear in the fog before the body, and a solid wall hides both completely. In manual mode, holding left mouse button / J / right trigger / touch fire spends the magazine at the interval in the table. In auto mode it fires when the crosshair is within ≤6° and the muzzle can reach the target, keeping the same rate of fire and ammunition use. V or the HUD toggle switches mode; auto is the default. R reloads, and with an empty magazine and reserve rounds left it reloads automatically; only a completed reload moves the missing rounds from the reserve. Each shift takes one unlocked gun, a full magazine and 24 loose rounds besides; the reserve cap is 72. Each Needle Case in the pack can transfer 12 rounds at once, and is used only when there is enough room.

**Damage and supplies.** Starting health is 100, and starting armor reduces damage by 0%. Actual damage is base damage times the armor factor, rounded up; roll invulnerability is checked before health is deducted. A bandage takes 2 s standing still and restores 35 points, up to 100; interrupted by moving, being hurt or rolling, it is not used up. A hit pushes a guard back 0.35 m, the heavily armored Mantle Guard 0.12 m, stopping when blocked. The camera shakes lightly only when the player is hurt or something explodes, and shaking is off with reduced motion. An ordinary hit flashes white at the impact point for 0.08 s, and stagger is shown by the body's posture; when the boss's ground slam catches Foldlamp in its ring, the picture holds for 0.045 s, and not with reduced motion. Firing has a 0.055 s muzzle flash, shells hitting the ground and bullet marks on walls.

**Searching and the pack.** Within 1.7 m of a target, press E / touch to inspect; an obstructed target cannot be opened. Standing still for the container's set seconds reveals its contents; moving, being hurt or rolling cancels progress, and searching again starts from zero. Each container rolls only once per night, and one partially taken keeps the rest when reopened. Cabinets, hulls and guards downed in combat can all be searched. The pack starts at 4 columns × 3 rows with a weight limit of 8 kg; the secure pocket adds a 1×1 cell and counts toward total weight. Every item occupies its own rectangle and may be rotated 90°; even light items cannot overlap. Quick pickup searches row by row from the top for the first position, in the order "original orientation, rotated". A failure shows overweight or how many cells are missing, and the item stays where it was. The pack panel can clip a single-cell item from a nearby opened cabinet straight into an empty secure pocket. When size, total weight and pocket occupancy all pass, the item changes owner once, keeping its original number. The player can also drag and drop or tap source / destination, rotate, use medicine, open a Needle Case, move an item into the secure cell, and drop; dropping needs confirmation, and the item stays at the player's feet to be searched again. The city clock keeps running while the pack or map is open; only a real pause freezes it.

On returning aboard, the manifest keeps each item's instance, orientation, source and cell coordinates. Success brings back all remaining items; failure brings back only the actual item in the secure cell. What is owned permanently is gun blueprints, upgrades and districts opened. The weapons, ammunition belt and armor issued for each run are handed back at settlement or lost with the salvager, and home can prepare them again from the blueprints owned. The warehouse accumulates by item kind with no capacity limit. The manifest weighs every item actually returned to the warehouse (lastRecoveredGrams, including preloaded items coming back); separately, the count and weight of items newly salvaged on this shift and finally returned are computed from each item instance's source shift number. Ending totals and balance targets use the latter, so the same carried key going back and forth counts toward the total only the first time it was salvaged. Medicine, keys or fare can be packed while outfitting, deducted once from stock at the start. Running out of time and dying use the same insurance rules.

**Guards.** At the start each district places its full shift of guards from the table, with patrol routes, sentry posts and side alleys. Unobstructed within view, a standing player is recognized after 0.65 s and a crouching one after 1.3 s; within 4 m both take 0.25 s. Every 1.4 m walked makes a footstep; footstep radius is 9 m standing and 3 m crouching, a roll makes 11 m and opening a cabinet 6 m, and gunshots vary by weapon. Hearing distance is multiplied by the enemy kind's factor, and by 0.5 again through a solid wall. A guard that hears a noise checks its source, and engages only on seeing the player; when it loses the target it goes to the last seen point, searches 3 s at each of two side points, then returns to its post. On spotting the target it calls once to companions within 16 m; the same guard calls at most once every 8 s, and the message carries the last seen coordinates. Companions split between the main road and an adjacent passable side door, and on arriving must still gain line of sight themselves to hit. In the last 10 seconds of each departure all surviving guards reroute to the current ferry, and distant ones really walk along the streets; those already down stay where they fell. They head first for scattered targets at the edge of the ferry, and on the way can attack the player when they have line of sight and range. If a departure is missed, guards restore perception and search at the change of departure, and rally again at the next bell. The boss has its own post and can be avoided.

**Controls and continuing.** Tab pack, M map, F medicine; on a gamepad the left / right sticks move and aim, RT fires, A interacts, B rolls, pressing the left stick crouches, X reloads, Y opens items, View toggles the map, Start pauses. On the drawer page the gamepad picks cargo with the d-pad, A packs into the main pack, and RT clips the selected single-cell item straight into the empty secure pocket. When the main pack is full the check still uses total weight and pocket occupancy. The gamepad can switch fire mode, use medicine and move items in and out of the secure pocket through the items page; on a phone each thumb has its own stick, and the right side also has roll, crouch, interact, reload and fire zones; long presses and several fingers can act at the same time. The first trip into the city only prompts, in order, walk to the scale drawer, search one item, stow it, look at the ferries; the prompts fade with the actions. The title can switch between Chinese and English or show the credits, and a district can be paused and saved back to the title.

## Content

The tables below are the finished content and its default tuning. Map rows contain columns for layout, obstacle outlines, walkable surfaces, entrances and exits, search points and patrol points. Names, counts, weights, coordinates, times and costs are read from the tables. Rules use the IDs in the tables, and the presentation layer only consumes results. Nine sliders adjust sea-fog density, wick brightness, hurt shake amplitude, the manifest settle interval, how early the final bell rallies, the boarding window, the length of the lift shot, the lift slow-motion speed and the lamp-fog fill-back time, always keeping the shake triggers of hurt / explosion.

**salvagers · Salvager, 1 row.** `foldlamp` Foldlamp, once a timekeeping apprentice in Leadtide, the pack strap wound over her left shoulder and the flashlight in her right hand. The row keeps the health, issue, load, stance, flashlight and roll parameters of the previous section. One player is all a shift needs.

**streetRules · Street watch and strikes, 1 row.** `standard` is the one row of rules the three districts share.

|Use|Setting of the standard row|
|---|---|
|Sight and recognition|With nothing in the way, a target within 2.1 m is sensed from outside the vision cone; a Timekeeper carrying the Mother Pendulum still has a back side that can be approached at a crouch. Recognition takes 0.25 s within 4 m; further away it takes 0.65 s standing and 1.3 s crouching.|
|Noise and calls|Searching a cabinet is heard within 6 m, and through a wall the hearing distance is multiplied by 0.5. A call carries 16 m, and one guard calls at most once every 8 s.|
|Patrol and search|Patrol speed is 0.58 times the enemy kind's base speed, search 0.65 times. After losing sight for more than 1 s a guard goes to where it last saw the target, searches there for 6 s, then returns to its patrol route.|
|Firing and hits|Automatic fire allows an aiming error of 6°, and the hit test treats a guard as a radius of 0.63 m. With both the magazine and the reserve empty, two dry-fire clicks are at least 0.24 s apart.|
|Finding them in the fog|With nothing in the way, eye lamps are visible within 20 m, and within 25 m during the final bell muster. Outside the lamp a guard's body starts to show within 5.5 m; the fade near the player and at the beam's edge both run over 2.5 m.|

**maps · Districts, 3 rows.** Coordinates are percentages of each district's bounds (east, south), converted to metres by width and depth. Each landmark has a fixed street entrance and cabinet positions. Each district has 20 fixed search points. The Quay and the Foundry each have 8 drawers, 5 tool lockers, 3 sealed coffers and 4 old hulls; in the Foundry each of the four landmarks below gets 2 drawers, 1 tool locker and 1 old hull, the first three also get 1 sealed coffer each and the fourth 1 more tool locker. The Arcade is mostly tool lockers: each of its four landmarks gets 2 tool lockers, 1 drawer, 1 sealed coffer and 1 old hull, 4 drawers, 8 tool lockers, 4 sealed coffers and 4 old hulls in all. Guards downed on the spot add searchable remains. The first drawer of the first landmark of the Quay and of the Foundry always holds one Brass Teeth and one bandage, on top of its ordinary draws.

|ID / District|Size, time limit, spawn point|Four landmarks and routes|Starting guards, in the order of the enemy table below|
|---|---|---|---|
|quay Tidecut Quay|240×192 m, 540 s, (17,73)|The Scale Shed (18,71) teaches the search cabinet; the back wall of the Ticket House (42,65) breaks line of sight; the Tide-Gauge Bridge (57,39) is a short, open crossing; from the Old Berth (80,24) the player can loop back along the south levee. The two loops share the Scale Shed street entrance|4/2/1/0/4/0, 11 in all|
|arcade Bentneedle Arcade|264×228 m, 630 s, (13,82)|Lampcloth Hall (21,72), Hollow Arcade (49,62), Flip-Sign Shop (66,38), North Toll Booth (80,18). Two long streets joined by three passages; cloth awnings block long shots, and the toll booth keeps a side door for flanking by sound|4/2/3/1/6/0, 16 in all|
|foundry Pendulum Foundry|288×252 m, 720 s, (15,83)|Coal Kiln (23,69), Crucible Way (43,47), Gauge Hall (66,61), Pendulum Cradle (71,26). The outer loop circles the furnaces and the inner loop passes under the cranes; two side doors lead to the Pendulum Cradle and the exits, each with a way back|4/2/3/2/6/1, 18 in all|

The Quay's teaching scale drawer is anchored at (18,71), about 4.5 m from the spawn point; two steps along open boards enter the 1.7 m interaction ring. The guards' first patrol passes the bridgehead, letting the player learn to take items first and then choose whether to shoot. Each map row keeps each guard's spawn anchor and 3–5 looping path points; Gear Mites move in clusters of 2–3. There are posts both near the ferries and in the far parts of the district, so that at the final bell guards turning back nearby and rerouting far away can be seen at once. The side door from the Gauge Hall to the Pendulum Cradle lets a sneaking player approach the Timekeeper's pendulum clasp from behind. Each shift changes only the search results and the starting phase of patrols; the road network and landmarks stay the same.

**exits · Ferries, 12 rows.** Below are the game seconds of docking; the bell strikes in the last ten seconds and boarding is in the last four. Picking a point on the map shows the departure, notched flag, price and entrance position together.

|District|First ferry · free|Second ferry · one Spindle Key|Third ferry · fare|Last ferry · free|
|---|---|---|---|---|
|Tidecut Quay|q1 Scale Lift (16,58) [480,495)|q2 Ticket Gate (43,23) [495,510)|q3 Lamplight Barge (74,38) [510,525), 1 Lamp Cell|q4 Levee Cage (64,62) [525,540)|
|Bentneedle Arcade|a1 Cloth Barge (17,42) [510,540)|a2 Clasp Lift (54,19) [540,570)|a3 Tally Cart (85,33) [570,600), 2 Brass Teeth|a4 South Seam Hoist (64,81) [600,630)|
|Pendulum Foundry|f1 Ash Basket (16,49) [540,585)|f2 Keyhole Cage (45,17) [585,630)|f3 Oil Rail (78,26) [630,675), 2 Lamp Cells|f4 Still Hoist (73,78) [675,720)|

**weapons · Gun blueprints, 3 rows.** Prices are set by the recipes in upgrades. The values are, in order, damage per shot / seconds between shots / magazine / reload seconds / range in metres / sound radius in metres.

|ID / Gun|Values|Trade-off|
|---|---|---|
|pin Needle Driver|22/0.34/8/1.4/20/18|The starting short gun; quiet enough to slip around in narrow alleys|
|reed Reed Shuttle|15/0.15/16/1.9/18/25|Available after the Twin Spring Seat upgrade; clears Gear Mites off in time|
|dial Index Cannon|48/0.75/5/2.1/28/34|Available after the Index Chamber upgrade; one heavy shot down a long gallery; each shot hurts only the nearest body|

**enemies · Guards, 6 rows.** Each kind records its own sight and hearing values; heavy armor and the boss also have an attack arc, knockback and remains drops. Below, in order: health / speed in m/s, sight range in m / full angle / hearing factor, damage / attack range in m / windup s / attack interval s. The windup counts from the start of the swing, and the interval from this swing's start; a melee hit settles only if the target is still in range, and a ranged ray must be unobstructed.

|ID / Guard|Health / speed|Sight / hearing|Attack|Moves the player can read|
|---|---|---|---|---|
|ticker Tick Warden|52/2.4|14/85°/1.0|12/1.6/0.55/1.7|Raises its ruler arm, both eye-lamps narrow together, then it slaps down|
|cup Cup Hound|38/3.6|8/70°/2.2|9/1.4/0.35/1.2|Turns its left and right copper ears toward the nearest sound, rushes to the source and stops for half a beat|
|quill Quill Tripod|42/2.1|23/62°/0.9|15/20/0.90/2.8|Fires a quill only after a thin line lights on its shoulder; within 6 m it turns into the nearest side alley to open distance|
|mantle Mantle Guard|120/1.65|12/95°/0.8|24/2.0/1.1/3.0|Lifts its furnace mantle to show a white rim, and as it drops strikes the narrow gap in front of it|
|mite Gear Mite|12/3.3|9/100°/1.1|4/0.9/0.30/1.3|A cluster closes in from different edges, back teeth rising one after another|
|warden Inverted Timekeeper|260/2.0|20/100°/1.2|22/2.8/1.15/3.2|Sweeps with its long pendulum; every third swing strikes the ground instead, showing a ring for 1.5 s, then a gear-steam blast of radius 4 m and 28 points; the cycle then counts again|

**loot · Cargo, 10 rows.** Each item's size is columns × rows, and weight is stored in whole grams. The warehouse shows the count by kind and keeps each physical item's number. Materials of the same kind each take their own cells in the field, and preloading keeps the original items.

|ID / Item|Size / g|Source and use|
|---|---|---|
|teeth Brass Teeth|1×1/350|Common; Arcade fare, benches and gun material|
|spring Coil Spring|1×2/550|Tool lockers, guards; benches and gun bodies|
|plate Blued Shell|2×1/2600|Tool lockers, heavy armor; armor and the second bench tier|
|wick Oilcloth|1×2/300|Drawers, old hulls; sewing armor and packs|
|lens Lunar Lens|1×1/200|Sealed coffers; precision work|
|key Spindle Key|1×1/150|Sealed coffers and assigned cabinets; a single-use key for the second ferry|
|cell Lamp Cell|1×1/450|Tool lockers, remains; third-ferry fare at the Quay and the Foundry|
|rounds Needle Case|1×1/250|Drawers, remains; opened into 12 reserve rounds|
|wrap Dry Wrap|1×1/200|Drawers, old hulls; bandaging restores 35 health|
|heart Mother Pendulum|2×2/2200|Only one per run in the Foundry; bring it back and fit it to complete the game|

**containers · Search templates, 5 rows.** Every percentage below is a weight for one independent draw of one item; both ends of each count range are included and equally likely. The map seed and instance ID decide the first contents. Maps assign guaranteed items by cabinet position; a tool locker can be assigned a Spindle Key, and a sealed coffer a Lunar Lens. Guaranteed items go straight into the instance. The Timekeeper's back clasp carries one Mother Pendulum, and when the Timekeeper falls the original stays with its remains. The Mother Pendulum's uniqueness holds across the main pack, items dropped on the ground, manifest handover and warehouse tracking. It stops being issued while a Mother Pendulum is in the warehouse or installed; one lost in the city can be found again on the Timekeeper on the next shift.

|ID / Container|Seconds / draws|Each draw|
|---|---|---|
|drawer Scale drawer|1.0/2–3|Brass Teeth 45, Oilcloth 20, Needle Case 20, Dry Wrap 15|
|locker Tool locker|1.8/2–4|Coil Spring 35, Blued Shell 25, Lamp Cell 25, Brass Teeth 15|
|strongbox Sealed coffer|2.4/2–3|Lunar Lens 30, Spindle Key 20, Blued Shell 25, Coil Spring 25|
|husk Stranded hull|1.2/1–3|Dry Wrap 35, Oilcloth 30, Brass Teeth 20, Needle Case 15|
|fallen Fallen guard|0.8/1–2|Brass Teeth 40, Coil Spring 20, Lamp Cell 20, Needle Case 20; a Mantle Guard also gives one Blued Shell, the Timekeeper one Lunar Lens, and a Gear Mite always draws only once|

**upgrades · Home upgrades, 8 rows.** Each has one level and is bought once, paid from stock; supplies taken out on a shift do not count toward payment. Two each for the workbench, weapons, armor and pack. Saved together on installation.

|ID / Upgrade|Requires|Cost|Effective value once fitted|
|---|---|---|---|
|bench1 Leveling Feet|Start|2 Brass Teeth + 1 Coil Spring|Workbench 0→1; after one success at the Quay, the Arcade opens|
|bench2 Indexing Table|Feet|2 Blued Shells + 1 Lunar Lens|Workbench 1→2; after one success at the Arcade, the Foundry opens|
|gun1 Twin Spring Seat|Feet|2 Coil Springs + 1 Brass Teeth|Weapon choices 1→2, gains the Reed Shuttle blueprint|
|gun2 Index Chamber|Table, Twin Spring Seat|2 Blued Shells + 1 Lunar Lens|Weapon choices 2→3, gains the Index Cannon blueprint|
|armor1 Canvas Lining|Start|2 Oilcloth + 1 Brass Teeth|Damage reduction 0→12%|
|armor2 Floating Pauldrons|Table, Lining|2 Blued Shells + 1 Coil Spring|Total damage reduction 12→25%|
|bag1 Bellows Gusset|Start|2 Oilcloth + 1 Coil Spring|4×3→4×4, 8→10 kg|
|bag2 Load Rails|Table, Bellows Gusset|2 Blued Shells + 1 Oilcloth|4×4→5×4, 10→13 kg; the secure pocket stays one cell|

**strings · Interface text, 246 rows.** Time, cells, counts, fares and missing-item prompts fill the Chinese and English text through named parameters. District, gun, guard and item names follow the language column of their content rows. The outfitting timetable shows localized ferry names and the four-second boarding windows; the manifest shows the shift number, the actual fare, what was secured and what was lost; the clock frame records ferry service after the chime is restored.

**credits · Credits, 2 rows.** Design and code, art and music are all credited to "Egret Wing studio AI (OpenAI Codex)", one row in Chinese and one in English, both shown in either language. The game is filed under the 3D branch of action combat, `action-3d`.

## Screens

The opening shot keeps the board seams under Foldlamp's feet and the ring of light at the edges of her boots. The back half of the scale house has a narrow roof, with low scale pans left outside. Teal fog covers the outer board seams and the clock dial on the ground; walls cut off the flashlight, and the street it sweeps keeps a brief bright trail where it was, closing in about 0.8 s. Warm colour gathers at the rolling fog edges, the search rings and the guards' eye-lamps. The white crosshair of the right stick and the touch right stick follows the actual bullet path, stopping at the first intersection when something nearby blocks it. A gold corner mark, name and distance in metres follow only the guard the lamp cone has picked out, and fold away when sight is lost behind a wall.

|Screen|What happens on screen and what the player does|Where it leads|
|---|---|---|
|Title dock|From the first frame Foldlamp stands by the winch, and moving the mouse or right stick sweeps the fog away. The whole opening is the playable 3D dock; press Begin shift or walk two metres on the dock to set off. The title sits in the top-left column, and a first-time player can walk to the first cabinet in about 3 seconds; with a save, continuing comes first, and New run starts again from an empty warehouse once confirmed|A first play goes straight to the Quay; continuing returns to the saved place; a new run sets off from the Quay again; settings and credits can be opened|
|District patrol|960×540 landscape; the north-facing close top-down camera is 13 m high and 8 m back to the south, leaving 2 m of view ahead for aiming. With a desktop mouse, clicks go to each visible button by its bounds, and the ground showing between the map and the context keys can be aimed at and fired on directly. A press taken by a menu key lasts until release. Interactions currently possible are offered by distance|Open the pack or map in place and walk back to the street; once the exit rule decides, go to the matching manifest|
|Search and pack|A half-width loose-leaf box lid: on the left what is being searched, on the right equal cells, the secure pocket and weight. When an Oilcloth will not fit upright, turning it sideways at once shows where it fits; tap to take it and the icon flies to that cell. Stored goods can also be packed at home|Close to return to where the player was; an item is confirmed on the page before it is dropped|
|Ferry schedule|A hand-drawn district map, keeping world north, shows the current position, landmarks, the order of the four ferries, their windows and fares. After a ferry is tapped, an edge compass and the remaining distance update with the player's position|Fold the map back to the district; choosing a closed ferry shows the next departure|
|Cargo manifest|On boarding the camera pulls up from 13 m to 21 m high, the simulation slows to 0.28×, and for about 1.2 s of real time the guards are seen crowding toward the rising empty platform. It cuts to the opened pack; items drop in by their cells at boarding, left to right and top to bottom, one every 0.18 s by default, adjustable with "Manifest settle interval"; a multi-cell item sounds only once. The first frame already lists the manifest's final net weight brought back, and separately the count of items settled; the secured item drops into the buckled cell, and the cell edge lights locally when it lands. It can be skipped at any time|Go home; this manifest can be reviewed|
|Loss manifest|The empty pack lining keeps faint imprints of the items lost this run. It shows "Foldlamp fell" or "Missed the last ferry" and the stretch of street; the actual item in the secure cell lights up clearly, and one line shows how many items came back and how many were lost|Retry the same district or go home|
|Clockmender's Room|A clock-mending desk, the old clock on the wall stopped, four sets of real drawers along the desk edge. Here the player can check the warehouse, outfit the next run, go to the workbench and install a Mother Pendulum brought back. When the Mother Pendulum is available, the main button turns into "Mount pendulum"|Prepare shift, Search and pack, Workbench, Pendulum chime|
|Prepare shift|Flip left and right through three district map tags; a district not yet open lists exactly what it lacks. The chosen gun and the supplies taken out lie on the shift tray, clearly showing cells, weight and each of the four ferries' four-second boarding windows|Begin the shift in the chosen district, or go home|
|Workbench|Four named drawers hold bench, guns, armor and pack. Only the current blueprint shows "current value → value once fitted", the materials needed and stock; after installing, the desk and the values change together|Stay at the desk for the next blueprint or go home|
|Pendulum chime|Foldlamp clasps the pendulum rod, and the first swing falls below the clock face that was empty. The three districts' marks light in turn, showing the districts opened and the total weight brought back|Sail again or go home|
|Pause|Dims the current picture, the district's time left staying in the dimmed top bar; hands and sound sources stop|Continue, settings, save and return to the dock, back to the title|
|Settings|Music, sound effects, language, reduced shaking and display quality, in that order; changes preview at once, and returning keeps the scene as it was before opening|Back to the title or pause|
|Credits|Wing's credits sheet: the makers in a Chinese row and an English row, then the engine and the studio|Back to the title|

The title is registered as Wing's front entry and offers resume; settings and credits use the same theme. Pause can be opened at any time during a shift, outfitting or upgrades; the title, settlement and chime follow their own leave buttons. The save covers the warehouse, upgrades, routes opened, the unsettled pack, the clock, random state, guard positions / perception / health, ammunition, containers' remaining contents, fare authorizations, the manifest and the ending. Setting off, every item taken or fare paid, handover, installation and leaving from pause save at once, and in the city there is also a save every 5 game seconds. Continuing reads the whole snapshot directly, keeping each item's number, cell and owner. Reading the same snapshot again does not refresh guards, containers or fares. Returning aboard, installation and the ending are each committed idempotently by a unique shift number or recipe ID, and a manifest being played reads only the archived detail.

## Interface

Both the pack and the ferry timetable show health in real time. While pages turn, the city clock and gunfire continue. The locked direction, distance and obstruction of a guard's windup decide whether "Incoming strike" shows, and the final-bell rally uses the same test. After actual damage the health number turns red and "Taking damage" shows for 1.5 s, kept across page turns.

`wing.ui.theme` uses the colours of Leadtide's work tickets. Primary is lamp-honey yellow #FFC977 with burnt-ink text #251B11; secondary is teal-black bronze #25444A with salt-white text #F0F6EC; danger is rust vermilion #A83931 with warm-white text #FFF5E9; panels are night-glaze blue #122329 with fog-white text #EEF3E9. Secondary text #B0C5C1. Extraction uses a slender opening and mint-white light, danger uses saw edges and contracting marks, readable even in greyscale. Display 46, title 32, body 24, caption 21; corner radius 8, primary buttons 90 tall, secondary buttons and text keys 76, all in stage units. Shown proportionally on a 568×320 landscape screen, a 76-unit touch area is about 45 CSS pixels and a 21-unit caption about 12.4 CSS pixels. The top right keeps its own touch area for pause, and the left and right sticks are kept apart from the context keys.

- Title dock: primary go into the city for the first time, or continue with a save; secondary settings, credits, and New run with a save; look first at the door gap Foldlamp's lamp opens, then the shift clasp beside the lit door.
- District patrol: primary follow the current ferry's route into the beam (searching and fare authorization use the right-thumb context key); secondary twin sticks, fire, roll, crouch, reload, pack, map, pause; look first at the street entrance the lamp head points to and enemy tells, then the departure and time left in the top bar.
- Search and pack: primary place the selected item; secondary rotate, secure straight from the cabinet, use, drop, close the pack; look first at the cells free for the item's outline, then the load and the secure clasp.
- Empty pack page: the primary action is closing the pack; look first at the empty cells and the load. When confirming a drop, look first at the item name; the primary action is keeping it, and the red secondary action confirms the drop.
- Ferry schedule: primary guide to the chosen ferry; secondary look at the other departures, fold the map; look first at the notched flag now open or about to open, then distance and fare.
- Cargo manifest: primary go home; secondary skip the settling, replay; look first at the real items dropping cell by cell, then the total weight and the return key.
- Loss manifest: primary sail again; secondary go home; look first at the reason contact was lost, then the one buckled secure pocket.
- Clockmender's Room: primary prepare to sail; when a bench's materials are complete it goes straight to that bench blueprint, and with a Mother Pendulum, mounting it comes first; secondary the other desk entries and back to title; look first at whether the old clock has its pendulum, then the lit handles along the desk edge.
- Prepare shift: primary set off for the chosen district; secondary see route conditions, change gun, pack, go back; look first at the entrance on the chosen district map, then this run's gear and timetable.
- Pack supplies: look first at the chosen stock and the number packed; the primary action is setting off with the current loadout; switching supplies, packing one, unpacking one and going back to Prepare shift are secondary.
- Workbench: primary install the current upgrade; once it is installed and the Arcade is open, it becomes prepare to sail; secondary change drawer, see missing materials, go back; look first at the real values before and after, then the materials to hand over.
- Pendulum chime: without a Mother Pendulum, look first at the empty clock frame, and the primary action is going home; with one, the primary action is mounting it; once it is installed the primary action is sail again, and going home becomes a text key. Look first at the first swing below the clock face, then the three district marks.
- Pause: primary continue the shift or the outfitting; secondary settings, save and return to title; look first at the still hands, then the continue key.
- Settings: primary finish settings; secondary adjust volume, language, motion and quality; look first at the values chosen now, then the way back.
- Credits: primary back to the title; secondary read the credits; look first at the trades, then the credits.

Chinese is the default language, and English can be switched from any settings entry. Buttons press and spring back within 0.1 s, and pages change in 0.22 s. Pause or losing focus releases all pointer ownership, and resuming waits for new input. Every tappable picture is registered with its localized name; an empty cell is read aloud by its column and row, an item by its name, and the secure pocket is registered on its own; time signals and calls have synchronized text / direction marks; a full pack, overweight and missing materials each give a clear reason. Sound starts after the first gesture.

## Art

Low-poly salt-soaked clockwork with hand-registered colour lithography: a wet blue-black distance holds up mid-grey streets, and lamp-honey falls only on Foldlamp's collar, the flashlight and the next place that can be acted on.

Three details are handled for the actual top-down distance. On near wet wood, long and short salt marks follow the grain, and the stone quay separates neighbouring stones with cool and warm greys. The matte folds over Foldlamp's left shoulder are darkened, her hem is asymmetric, and only the brass back clasp catches bright light. Far grey-teal fog layers rise and fall with the street, and under the lamp the wood seams and cabinet edges can still be told apart.

The first style sheet `assets/style.jpg` sets salt-stained copper, cotton, eye-lamps in fog, the Tide-Gauge Bridge and a work ticket side by side, fixing the colours of the tickets and the streets. Every world instance takes the model3d slot below by category: characters use rigs, buildings and props use static slots. Fallback models are built from named solid parts, with mirrored paired limbs and shared geometry. Each animated action is also given to the slot's `wing.act`. The lines below are the complete list of models, pictures and ticket icons; generic buttons are text only, and HUD frames, light and fog droplets are drawn by materials and the interface.

- salvager-foldlamp: Foldlamp, a short raincoat, a drawer pack slung crosswise and a yellow collar; the lamp sleeve on her right hand and the salt on her left shoulder stand out, and from the front the two arms are slightly apart.
- enemy-ticker: Tick Warden, thin legs like clock hands, two level red eyes and a square ruler arm.
- enemy-cup: Cup Hound, four ceramic feet and two fan-shaped copper ears, showing teal-white eye-lamps when it lowers its head.
- enemy-quill: Quill Tripod, three thin tall legs, an offset tape-measure shoulder disc and a slit aiming lamp.
- enemy-mantle: Mantle Guard, a low-slung blued-steel furnace mantle, a riveted skirt and two shoulder plates that open and close.
- enemy-mite: Gear Mite, a thumb-shaped ceramic belly, six hooked legs, orange back teeth and needle-point eyes.
- enemy-warden: Inverted Timekeeper, two wide short legs holding up an upside-down clock frame, the pendulum on its chest tracing a readable attack arc.
- ground-quay: a set of continuous wet stone, wooden pier and canal-edge road panels, patches of algae marking the tide line.
- ground-arcade: the arcade floor of long bricks and drainage seams, with faded cloth edges before the doorways.
- ground-foundry: cast iron and coal-ash ground set with crane rails, a ring of bare stone kept around each plinth.
- landmark-scale: the Scale Shed, a counterweight beam and a stone scale base that can hide two people.
- landmark-ticket: the low Ticket House, with a small passable gallery and a back wall that blocks light.
- landmark-gaugebridge: the Tide-Gauge Bridge, a short arch, continuous abutments and segmented water-level marks.
- landmark-berth: the Old Berth bollard house, worn-white cable grooves reaching toward the foot of the levee.
- landmark-cloth: Lampcloth Hall, high and low working eaves hung with faded strips of cloth.
- landmark-arcade: the Hollow Arcade, open stone arches between thick solid walls on both sides.
- landmark-sign: the Flip-Sign Shop, overturned double-sided copper signs and shelves along the wall.
- landmark-tax: the North Toll Booth, a narrow counter and two staggered door frames.
- landmark-coal: the Coal Kiln, a low brick house with a round ticket window.
- landmark-hoist: Crucible Way, a furnace belly set up high and a passable underside of the crane.
- landmark-measure: Gauge Hall, two side doors each set with half a gauge dial.
- landmark-cradle: the Pendulum Cradle, a recessed maintenance cradle, an old workbench and a folded hanger.
- city-belltower: the clock tower seen from all three districts, its open windows showing the pendulum; at the final bell the hammer really swings.
- clock-hammer: a brass ball hammer hung alone on a hinge, swinging back after the strike by the size of its remaining vibration.
- landmark-crane: the old port's riveted truss crane, its crossed open beams, six-spoked wheel and hanging hook together forming the roofline.
- quay-marking: notched flags and graduated brass rails set into the dock paving, telling the player which loading lane they are on.
- quay-lamppost: an arc-armed mast lamp and a riveted base pinning down the stone steps, warm light picking out the low salt mist.
- wall-segment: salt-eroded brick segments that join into long and short street walls, with end caps and corners in the same material.
- cover-spool: a horizontal cable drum used as cover, its hub and wooden spokes readable from above.
- ferry-key: the hoist frame that opens its gate only after checking a Spindle Key.
- ferry-barge: the lamp barge and receiving platform of a fare ferry.
- landmark-yard: the pier cargo yard enclosed by stacked pallets and low walls.
- quay-route-rail: brass inlays riveted into the road along the ring streets.
- shift-flag-1: the first ferry's single-notch flag.
- shift-flag-2: the second ferry's double-notch flag.
- shift-flag-3: the third ferry's triple-notch flag.
- shift-flag-4: the last ferry's four-notch flag.
- clock-rod: the brass pendulum rod that drives the workbench clock.
- ferry-hoist: the lift cage, winch and landing platform shared by all four departures, the notched flag cut by the departure parameter.
- prop-drawer: the scale drawer, a flat wooden body and a copper pull, showing a pale drawer bottom when pulled out.
- prop-locker: a tool locker with double doors and a top frame, its lining lighting up when opened.
- prop-bundle: a low canvas bundle dropped at someone's feet, two brass straps marking where it can be picked up.
- prop-strongbox: the sealed coffer, a thick glazed lid and two reversed clasps.
- prop-husk: an old hull, a scrapped carrier lying by the street, its service hatch marked with a cloth tag.
- gun-pin: Needle Driver, a short ceramic sleeve and a brass finger dial.
- gun-reed: Reed Shuttle, a thin long spring box and a deep-teal grip.
- gun-dial: Index Cannon, a round index dial, a short stock and an enamel body.
- bench-clock: the clock-mending desk and a mantel clock missing its pendulum; the empty seat can take the separate Mother Pendulum model.
- prop-heart: the complete Mother Pendulum, an ivory-white oval bob and forked brass lugs, able to swing once fitted into the clock.
- icon: a square emblem without text, a beam of honey-yellow lamplight passing through a cracked dark clock face.
- portrait-foldlamp: a half-length work-ticket photo of Foldlamp turning her head to listen to the bell, the salt-damp yellow collar hiding half her face.
- bg-front: dock work-ticket artwork, used when the cabin or manifest background is missing. The title shows the walkable 3D street entrance directly.
- bg-home: the wood grain, drawers and blue-white work tickets of the night-shift clock-mending desk, a backing for home and the workbench.
- bg-manifest: dark-grey oilcloth spread out into a buckled manifest, a flattened tide mark left on the left side.
- bg-ending: an old painting of the time-signal works by the window after the lamps go out; three window slits light in turn at the first restored chime.
- map-quay: a hand-drawn north-up map of the Quay, double-loop streets, one short bridge and a retreat along the foot of the levee.
- map-arcade: a hand-drawn north-up map of the Arcade, two long streets, three passages and four waiting berths.
- map-foundry: a banner engraving of the Foundry's four landmarks, the double loop joining the octagonal coal kiln, the crucible hoist, the gauge dials and the empty pendulum cradle; the district tag and the map take its middle at their frame's proportions.
- item-teeth: one fan-shaped piece of brass teeth, notch to the right.
- item-spring: a blue-grey coil spring, its straightened long tail hinting at two cells.
- item-plate: a rectangular blued-steel shell, its narrow edge worn silver-white.
- item-wick: folded oilcloth, its stitching running twice around the long axis.
- item-lens: a thumb-sized Lunar Lens, small white dots for the glint of the glass.
- item-key: a Spindle Key with two steps at the toothed end.
- item-cell: a ceramic Lamp Cell with a honey-coloured window.
- item-rounds: twelve short needles side by side in a paper case.
- item-wrap: a roll of dry bandage, a brass hook pinned to the cloth tail.
- item-heart: the complete two-cell-wide outline of the Mother Pendulum laid flat, with four visible corner marks.
- weapon-pin: side view of the Needle Driver, the short body centred.
- weapon-reed: side view of the Reed Shuttle, the spring box running along the top edge.
- weapon-dial: side view of the Index Cannon, the round dial hiding part of the stock.
- upgrade-bench1: a pair of wedged bench feet.
- upgrade-bench2: an indexing table top with three toothed slots.
- upgrade-gun1: a twin spring seat, coiled side by side.
- upgrade-gun2: a cutaway work ticket of the index chamber.
- upgrade-armor1: a sewn cloth vest with its lining showing.
- upgrade-armor2: floating blue shells covering the shoulder hollows.
- upgrade-bag1: accordion bellows folds opened in the side of the pack.
- upgrade-bag2: two light load rails clamping the straps.
- hud-exit: a hanging ring with an opening, a direction needle able to turn around its outer edge.
- hud-secure: the double-holed brass clasp of a fastened secure pocket.
- hud-roll: the curled silhouette of a rolling figure and a short arc.
- hud-crouch: a silhouette of one high knee joint and one low.
- hud-fire: a lit firing-pin tip and two short lines pointing outward.
- hud-reload: a thin needle case pushed in upward.
- hud-use: a half-open palm holding up a square cabinet clasp.
- hud-bag: the two straps of a square pack.
- hud-chart: a corner of a north-up district map with a fold line.
- hud-pause: two stopped pendulum rods.
- decal-hole: a transparent bullet-hole pattern of cracked copper glaze and a smoke halo.
- decal-step: half the print of a salt-crusted boot sole, mirrored for left and right feet.

The world starts through `wingPlay3d`, and `wing.slot3d` creates each kind of model. UI pictures are shown by the sprite2d slots listed above through `wing.asset` and `game.image`; the last two transparent patterns also give decal materials the same asset. Fallen remains reuse the model and fallen pose of their enemy kind. When a foreground wall hides the player, the upper half of its look fades, and the solid still blocks sight and movement as usual.

**Engine use and handover.** Each engine capability has a Chinese comment at its call site, giving its input coordinates, update time and data ownership. Below are the agreements the modules keep between them.

|Module|How it is wired|What can be observed|
|---|---|---|
|Streets and movement|Street walls are pushed outward by the capsule radius, the remaining rectangles are cut into triangles, and a navigation mesh is generated. Guards use findPath to chase perceived or rally destinations. The character controller returns the foot point after wall sliding at each fixed rule step.|A guard behind a wall goes round by the passage, and a roll stops at a wall.|
|Picking, ballistics and sight|The screen crosshair is projected onto the ground. A physics ray gives the distance to the first street wall, and the bullet path is intersected with guard outlines within that distance, taking the nearest hit. Searching a cabinet separately checks distance and obstruction.|Hiding behind a wall can break pursuit, and a near target can shield a far one.|
|Downing and surfaces|Hits and downings send hit and die to the model. The ragdoll is driven by physics constraints of the torso, head and shoulders, fixing the fallen pose after 1.35 s. Bullet holes and footprints are projected along the normal of the hit surface, keeping the latest 48 and 72 respectively.|A downed guard can still be searched, turns leave footprints, and walls keep bullet holes.|
|Fog and lamp|`createVolumetricFog3D` takes `createSpotLight3D` and occlusion shadows; where the light cone sweeps, two adjacent layers of flowing fog strands are offset in opposite directions around the lamp axis, filling back in 0.8 s. The volumetric fog gives scattering, and local rolling is done by noisy fog strands. Enemy eyes are small self-lit materials. After the night scene is set, the bloom and ssao of `renderer.postProcess` are enabled.|When the lamp turns from a wall to a junction, the bright edge, fog swirl and eye-lamps appear in turn. Eye-lamps are legible, and distant buildings behind the fog stay dark; the low tier reduces the cost of fog strands and contact shadows, keeping the beam, occlusion and the final bell.|
|Pickup and direction|A pickup tweens to its actual pack cell; hit bursts and shells are recycled by a short-lived pool. Hurt and explosions go through the single screen-shake entry. Boarding commits the result first, and separately uses presentation time to drive the camera, time scale, manifest and skippable settling.|A tap has a start and an end point, and the boarding slow motion and the manifest at settlement agree with the warehouse counts.|

## Sound

The score is original, mainly low reeds, wooden wheels and cloth-wrapped metal. Streets, alert, the final bell, the success and loss manifests and the restored chime each have their own looping track; the title and clock-mending desk score is generated by `game.music.play`, and effects sound through `game.sfx` replacement slots or synthesis recipes. World sound goes through `createPositionalAudio3D`, with the listener `createAudioListener3D` following the player and the left and right channels agreeing with the fixed camera; one event plays only once. Footsteps, guns, bells and enemy machines all sound from where they are; interface sounds are centred. On alert the music changes to a faster, lighter rhythm, and at the final bell the accompaniment drops so the bell comes from the direction of the tower. Guards communicate with mechanical sounds, people by gesture, and information is carried by actions and on-screen text.

- theme-bgm: title and home; the engine generates a slow melody for the scene, and after the chime is restored home also has a periodic escapement tick.
- music-streets: sparse seven-beat wooden wheels during a shift, half-beat tide sounds coming back from afar, leaving room for footsteps.
- music-alert: a short metallic tremolo layered in once an enemy has sight; after the search ends it returns to the street music over two seconds.
- music-bell: in the last ten seconds of a departure only a low pulse and the bell's resonance remain; high frequencies are drawn out after boarding.
- music-manifest: a light work-ticket theme for a successful return aboard, with settling sounds for the item-by-item tally.
- music-loss: a low cadence on losing contact, leaving time to read the reason and the secured list.
- music-restored: the first three swings of the restarted Mother Pendulum answered by three pitches, then back to the home theme.
- sfx-step: boots scraping over wet stone when standing, sounding with the player's position and stride.
- sfx-softstep: a light brushing of cloth and salt grains when crouching; the hearing rule also uses the smaller radius.
- sfx-guardstep: heavy mantle treads, the Cup Hound's copper paws and the small steps of Gear Mites, pitched by enemy kind, the source moving with the guard.
- sfx-roll: an oiled coat scraping the ground when rolling, in two beats for the start and the landing.
- sfx-pin: the Needle Driver firing, a crisp single-tooth snap.
- sfx-reedShot: the Reed Shuttle firing, a short spring strike.
- sfx-dialShot: the Index Cannon firing, a deep dial-tongue sound.
- sfx-enemyshot: a Quill Tripod's quill, sounding first on the guard's side and then at the hit point.
- sfx-tell: a short ratchet when an arm rises, a line lights or back teeth rise, its charge length matching the windup.
- sfx-call: a guard confirming a target calls its companions, two pitches for the call and the nearby answer.
- sfx-shell: a shell hitting the ground, fading with the distance to where it lands.
- sfx-impact: an iron-and-porcelain knock when a shot hits a wall or a body, the material setting the timbre.
- sfx-fall: a burst of parts settling after the ragdoll first hits the ground.
- sfx-hurt: a low dull thud when the player actually loses health, silent during invulnerability.
- sfx-pulse: the Timekeeper's gear-steam blast, fading outward from where the pendulum lands.
- sfx-reload: the clasp flicks at the start of a reload; the needle lock is heard only on completion.
- sfx-dry: an empty magazine with no reserve, sounding only once on a further manual pull.
- sfx-opened: the sound of a drawer unlocking when a search finishes.
- sfx-clock-tick: once the missing Mother Pendulum is fitted, a beat every 0.8 seconds.
- sfx-search: the drawer rustle while a search lasts, stopping at once when interrupted.
- sfx-take: getting an item, first a paper edge and then a pack strap pulled tight.
- sfx-pack: cloth clasp sounds of different pitches for moving a cell, rotating, dropping and finishing bandaging.
- sfx-denied: two teeth jamming when space, weight, fare or crafting materials fall short.
- sfx-dock: a winch biting from the new ferry at the change of departure.
- sfx-bell: the great bell struck from the clock tower in the last ten seconds, once each at 10, 6 and 2 seconds left; at the first strike the whole city rallies.
- sfx-lift: on entering the extraction beam, first the rope pulling taut, then the slow lift.
- sfx-settle: each returned item sounding as it lands in its cell, its weight setting the pitch.
- sfx-win: a bright pair of notes on a successful handover, the manifest cell edges lighting as each item arrives.
- sfx-loss: a shutter dropping on losing contact, with one short dark-red flash.
- sfx-rivet: three rivet strikes when installing an upgrade.
- sfx-restored: the first on-the-hour chime after the Mother Pendulum is fitted.
- sfx-click: a short work-ticket clasp sound for button presses, mode switches, and opening and leaving pages.

With "Reduce motion" on, the lamp beam still opens the fog and walls still hide eye-lamps. Fog strands, the hammer swing and the extraction camera pull-back are off; boarding hands over directly, and the cargo appears in its original cells all at once.

The names in the credits can be changed to the creator's own in the credits table.

## Acceptance

The keys after each item are owned by the matching rules, and the main loop hands them and `outcome` to `wing.state` every frame. The game starts as playing, a run ends with won or lost, and outside a run the latest manifest stays on show. Engine events, release statistics and presentation objects are kept separately.

|System|What the player does to check, and what to expect|State key and exact values|
|---|---|---|
|Shifts and continuing|Walk for five seconds at the Quay, then pause, save back to the title and continue: the spawn point, cabinet stock, clock and guards all carry on; closing the game does not spend this run's time in the background.|remainingSeconds falls from 540 to 535, and the first frame after pause and after resume is identical.|
|Walking and rolling|Aim while crouching through the scale base, graze a wall at an angle, then roll through a blow on a given frame. Hold both touch sticks and lift one finger; the other finger still works.|stance changes among walk, crouch and roll; hurt at 0.07 s, invulnerable at 0.08 and 0.27 s, hurt again at 0.28 s.|
|Reading under the lamp|Turn the flashlight by the first cabinet: first the curling fog, then the two eyes of a distant guard; let a solid wall block lamp and target, and the mark disappears.|litThreatId changes from empty to the ID of the lit entity, then clears with occlusion; the HUD and the auto-aim hint read this value.|
|Guns and firefights|Fire once each in manual and auto; the guard before the wall flashes white and is pushed back, and the guard behind the wall keeps its health; roll while reloading, and the rounds are conserved. After a downing, the body is seen falling and can be searched.|magazineRounds for the starting Needle Driver goes 8→7→6, and returns to 8 only when the reload completes; bullet marks and fallen positions follow the actual hits.|
|Street alert|Take one step near the Cup Hound, then crouch round a corner, and watch it turn an ear to check the sound, call on seeing the player, flank through the side door and return to post after losing the target.|guardAlert is the real behaviour state of the first fixed sentry, going from patrol to investigate, engage or search; behind a wall the hearing distance of the same sound is halved.|
|Searching and packing|Take one Brass Teeth, try placing a rotated Coil Spring, then try out of bounds and overweight; reopen the same cabinet, and what is left is as before.|carriedGrams goes from 0 to 350 and then 900, and a failed placement adds no weight; the secure cell included, it is conserved in whole grams.|
|Insurance|Put a Lunar Lens in the secure pocket and die; the lens appears in the manifest and the warehouse, and materials in the main pack show as lost.|insuredItemId changes from empty to the lens's unique ID; replays and loading a save do not issue another.|
|Ferry rotation|At the Quay, look at the first ferry at 494.999 s and the second at 495 s, try to board at the key gate empty-handed, then confirm with a key and board.|openExitId goes from empty to q1, then q2, and at 525 s to the free q4; a missing key or lateness charges nothing, and success takes exactly one key.|
|Final-bell rally|Hear the great bell in the last ten seconds and watch guards by the street and in the far parts of the district set off at once from where they were; in the last four seconds dash into the beam, and the camera slowly rises.|rallyExitId at the Quay changes from empty to q1 at 485 s and to q4 for the last ferry at 530 s; on that step all surviving guards get that ferry as their target, and dead ones do not move.|
|Return handover|Bring one Brass Teeth and one Coil Spring back to port and see them drop, one by one, into the three cells they held. Leave during the presentation and come back: the warehouse increases exactly once; coming back empty-handed also succeeds.|lastRecoveredGrams goes from 0 to 900; on failure it equals only the weight of the item actually secured.|
|Workbench upgrades|Hand over 2 Brass Teeth and 1 Coil Spring for the Leveling Feet; clicking an installed recipe again does not charge again; gun choice, damage reduction and pack capacity take effect with their upgrades.|installedUpgradeCount goes from 0 to 1, and 8 when all are installed; 12 incoming damage through the first-tier vest takes 11, and through the second tier 9.|
|District routes|With only the feet installed, see what the Arcade lacks; after the first Quay win, look at the door plate again. Install the Indexing Table and come back from the Arcade, and the Foundry map tag lights.|accessibleDistrictCount goes from 1 to 2 and then 3; extracting first and installing later also opens the route when both conditions are first met together.|
|Pendulum chime|Take the Mother Pendulum in the Foundry; after losing it, it can be found again on the next run; once it is brought back, install it beside the clock frame, and on re-entering home the clock can still be heard running.|heartInstalled goes from false to true, one Mother Pendulum is deducted from the warehouse, and the ending transition plays only once; after that shifts are free.|

**Load limits.** The starting pack holds 3 Blued Shells weighing 7800 g with 6 ordinary cells still free, and the next 350 g Brass Teeth must stay in the cabinet. With the Bellows Gusset, 3 shells and 4 springs make exactly 10000 g, with room for a single-cell item but no more weight; with the Load Rails, 5 shells make exactly 13000 g, with 10 ordinary cells left. Each of the three tiers must separately verify being exactly full, an over-limit placement and the secure cell counting toward weight.

**Template organization.** One state module holds the shift, permanent progress and the manifest. Districts, timetables, gear, street alert and loot all follow the content tables; the final bell, boarding window, lift slow motion, lamp-fog fill-back and settle interval can be tuned in the feel parameters. At runtime Wing's current values are read first, with fallbacks from the same project data. New content can reuse existing pictures or models by filling the matching slot into a new row's cardArt or model. Pure rules are split into clock/timetable, movement/combat, perception, search/packing, handover and progression, and can run alone in Node; the scene drives rendering, controllers, sound and menus. Rules take visibility, collision and navigation queries for the same instant; the browser adapts the actual engine, and pure tests adapt the walkable surface and wall blocking of the same map. The automatic player sends only inputs a person could send. Each system has its own rule tests, and there are tests for bilingual interpolation, a full snapshot round trip, an interrupted handover, payment and overweight failures and touch cancellation. Runs and results report level_start, level_win and level_lose, with the district index, game seconds and weight of cargo brought back; completing the first prompts and installing an upgrade record tutorial and upgrade events respectively.

**Visible beats of the autoplay.** From a new save, it first waits by the first cabinet for eye-lamps to enter the junction, sweeps the beam at the same turning speed as a player, searches out a Brass Teeth and uses the secure pocket; meeting guards, it aims, shoots or crouches away, and by the known timetable it stands outside the waiting ring early. It chooses routes and gathers upgrade materials from visible information, and unrevealed cabinets still take their time to search. Pure rules advance at a fixed step; travel and waiting can be sped up by `game.timeScale` or a multi-step rule clock, and the real game and pure tests follow the same rules. The first run starts with real cabinet searches and pickups, fast-forwards the wait for the ferry, slows down in the final-bell stretch to show the pursuers, and in the last 4 seconds the automatic player moves into the beam itself; the slow motion and item-by-item settling stay at a watchable speed. Later runs compress repeated travel and keep the key actions, going on to install the bench from what was really gained and opening the way to the Foundry. The first-run demonstration uses an extractable seed chosen by balance tests and fast-forwards long travel; the sentry shot after the first ferry docks plays at triple speed, and after the first final bell the camera follows the guards and Foldlamp into the ring continuously at 1.4× speed. The first lift shot lasts about 1.2 s, and once all seven items have dropped the full cell layout stays to be read. The autoplay goes on to retrieve the Mother Pendulum at the Foundry, put it into the warehouse through the return manifest, mount it for the chime, and then outfit and set off again from the separate autoplay save just written. Other seeds may fail; a failure settles normally and the run is outfitted again.

**The guidance and handover as built.** After the first item is taken, if the warehouse, main pack and secure pocket together still lack materials for the first bench tier, the north-shore scale drawer (−5, −19) can be marked; it always holds 2 Brass Teeth and 1 Coil Spring. When the first item is successfully stowed in the carried pack or the secure pocket, the pickup tutorial is permanently recorded as complete. Before that, even after losing contact empty-handed, the next trip into the Quay still points to the teaching scale drawer. Tapping the north-shore supply button changes only the waymark, and pressing and dragging off the button does not fire into the street. Tapping a ferry changes course at any time. When a manifest first completes a recipe it lists the three materials needed; home installs the feet first, and prepares to sail once the Arcade is open; when the Indexing Table's materials are complete and the Foundry is not yet open, the main button goes straight to that blueprint and lists the Arcade return still needed. After returning aboard, the autoplay pays for the feet and the Twin Spring Seat in full, and goes through district choice and supplies into the Bentneedle Arcade to search cabinets.

**Guidance on the move.** The movement prompt lists WASD and the arrow keys, and the arrow turns toward the next passable street entrance. The district's time left and the chosen ferry's countdown are shown on the same screen. While following the teaching cabinet, the north-shore cabinet or the Mother Pendulum waymark, the departures are still timed separately. The Quay's first ferry can be boarded at 08:11 and leaves at 08:15. Near a ferry, the arrow, the metres to the edge of the ring and the boarding countdown all stay. While packing, the top shows health and the time left to the last ferry, with the chosen ferry's name and its own boarding countdown side by side. When another ferry strikes its final bell, that ferry's name and departure countdown are announced separately; being hit and guard windups are also flagged in the pack's top bar. A fare ferry checks the fare in the main pack step by step, and when dropping it or moving it into the secure pocket leaves it short, it withdraws the authorization at once and lists the missing items and counts.

**Final bell and warnings.** Approaching the ferry being called, the player sees the distance to the edge of the ring and this departure's countdown to the ring opening, and inside the ring is told to wait in place. The four-second boarding window, fare authorization and the map still follow the timetable rules. The camera keeps both the berth and the real pursuers visible from the street corner; with clear line of sight a guard first shows its vermilion eyes within twenty metres, and during the final-bell rally they can be seen at twenty-five metres. Beyond five and a half metres outside the lamp beam, bodies are hidden by fog; only coming close or sweeping them with the flashlight reveals the torso, and a wall cuts off even the eye-lamps. The opening shows the walkable Quay directly. The oilcloth folds of Foldlamp's rain cape, her warm yellow collar, the crane's dark iron winch and its polished brass wheel rim catch light in the same beam. Beside the Foundry's clock-checking station are a fixed calibration dial and side lamp, and the nearby furnace plates, service grates and crane rails are laid in eight-metre tiles. Thin fog in the far streets turns with local currents, and under the lamp rivets and wet stone joints can still be read. The flashlight's edge fades; as it sweeps, the near fog on both sides curls outward and then fills back over the street the beam passed, gold cargo marks lie flat on the ground, and the teal ferry beams rise and fall vertically. Once a Mantle Guard locks its facing it shows a ground sector of 45° half-angle reaching at most 2.24 m, and the same sector clipped by walls settles 24 base damage.

Before the first ferry docks, the Cup Hound on the east changes post from a far station along the street, while the Tick Warden on the west patrols its usual route; the final bell sends both toward the Scale Lift from wherever they are. The camera frames the span of the surviving pursuers and the Scale Lift, and the eye-lamps light with vermilion wicks. On a touch screen the street shows the metres to the ring and the local countdown, the left-stick arrow points along the next walkable stretch, and inside the ring it changes to a hold-the-ring and stay prompt. The tap receipt of a marked cabinet and the street waymark share the cabinet name, an eight-way bearing and the live distance.

The autoplay's Arcade trial spans two shifts. The first run's result is recorded separately; after a success it watches the settling on the mid-way manifest, pays for two blueprints, chooses the district, outfits, and then opens an Arcade tool locker with the Reed Shuttle; the locker's cargo page also marks the gun carried. The second run settles the trial's result by the real timetable.

**Foundry delivery.** The Inverted Timekeeper patrols the fourth landmark carrying the one Mother Pendulum on its back, pausing 2.8 s at each patrol point. When it is not engaged, crouch into the 110° sector behind it, no more than 1.7 m away and unobstructed, and press interact to unhook the clasp. While crouching and aiming at an unengaged Timekeeper's back clasp, the default auto trigger holds fire; after unhooking, as long as the player keeps crouching, even if the Timekeeper turns, aiming at it while getting away will not fire by mistake. Standing up or rolling ends the held fire, and firing on purpose always works. On the map the Mother Pendulum marker or "Track the pendulum" can be tapped; the back clasp, the remains and a dropped Mother Pendulum share this guidance, which points back to the previously chosen ferry once the pendulum is packed. The Timekeeper can also be downed and its remains searched for 0.8 s to take out the same Mother Pendulum. It takes 2×2 cells and weighs 2200 g; if the pack has no room it stays where it is. Dropped in the street it can be picked up again, and after losing contact it can be retaken on the next shift. After handover, clasp the pendulum rod at the clock-mending desk; the three districts' marks light in turn, and the old clock ticks every 0.8 s. The chime is saved permanently, and shifts can go on in all three districts.

**Measured consecutive shifts.** Fixed seeds 1–12, from an empty warehouse: the skilled strategy returned aboard 52 times in 70 shifts, the novice strategy 45 times in 82. All 12 saves of each group paid off both bench tiers within their first three successful returns. The skilled strategy restored the chime on shifts 4–9, the novice strategy on shifts 4–11. In the per-district minimum-gear trials, the Quay, Arcade and Foundry returned aboard 8, 8 and 6 times, with median net cargo of successful runs of 7 items and 2850 g, 7 items and 4775 g, and 4 items and 4300 g. The combined median length of successful runs in the three districts was 536.7 s.

**Balance targets per district.** Fixed seeds 1–12, 12 runs per district, 36 in all. Each district uses the minimum gear that just unlocked it and the same movement and search strategy; changing the seed changes only the drops and patrol phases in the tables. Each district succeeds in 5–9 runs and loses contact or times out in 3–7. Successful runs end within 8:00–9:00, 8:30–10:30 and 9:00–12:00 respectively, and the combined median of the three groups' successful runs is 8:30–10:45. Deaths record the actual moment of falling, reporting the length separately rather than forcing a full eight minutes. In each district the median net cargo of successful runs is 3–8 items and 1.2–5.5 kg (fares paid deducted); main-pack recovery on death is 0, and secured recovery 0–1 item. Separately, from 12 empty saves, shifts continue until the Mother Pendulum is in place or for at most 15 runs, always putting the bench first; at least 8 saves pay off both workbench tiers within their first 3 successful extractions, and at least 8 restore the chime within 15 runs. Output each district's wins and losses, lengths, net cargo weight and count, bench spending and the run of the chime. Separately, edge cases verify death in the first minute, the last ferry closing and re-choosing after a missed departure, and dedicated encounter seeds verify for each of the six guards that it can be avoided or downed.

**Camera and sound acceptance.** Take four segments, lamp sweep, bell, dash and settling, sampling four consecutive frames from each at intervals of 1/6 s. Check the fog strands curling back, eye-lamps hidden by walls, each post turning and moving, the hammer swinging, the cage rising and cargo dropping by cell; check bearing with sound sources actually moving left and right. With keyboard and mouse, a gamepad and two fingers in landscape, complete one search and extraction each; pause and resume leave no stuck keys, the low tier keeps the signature shots, and long English words do not cover targets. The store page has Chinese and English summaries and play instructions; the release version is 1.0.0, and the square icon uses the textless clock-face emblem.

Each autoplay shift reports its result by the actual handover record. The first shift fully shows the lamp sweep, final bell, lift and settling, and afterwards repeated travel and waiting are sped up. Mounting the Mother Pendulum back on the clock-check table reports a win for the whole run. After the chime is restored it takes the far-cabinet route once more, the loss ticket stops on the secured list, and the player can set off again on their own. The title page's Continue first brings back the player's own progress, and picks up from the autoplay's break point only when the only save is the autoplay's; New run, once confirmed, clears the progress and starts again from an empty warehouse.
