# Gameplay and missing art

## From gameplay to poses

Read the game's requirements, the art, any editable layers and reference in the same style. For each clip write down its name as the game will play it, the camera's side, its length, whether it loops, holds or returns to idle, its anticipation, the moment it acts and its recovery. Mark coordinates of feet, hands, held items and joints that must stay hidden, and decide whether movement happens inside the skeleton, on its root, or in the game's scene.

Block the one frame of each clip that is easiest to recognise, side by side with the others at the same camera: arms, body, head, both feet and the item. When the clip reads, add the in-betweens, landings and settles, then check which frames reveal art the illustration does not have.

## Preparing missing art

1. List per clip the time, the missing part, two anchor points on the illustration's seam, the facing, the scale and what covers it.
2. Look for hidden pixels already in layered sources. For the rest, give an image tool available in this environment the illustration and a local reference, asking for one transparent RGBA piece that keeps the character's features, light direction, material, joint outline and facing.
3. Register the result to the seam by its coordinates, direction, width and colour; trim floating edges. Hidden areas go in `underlaps.patch`, other hand shapes, expressions and angles in `variants`. Keep the generated original, the registered piece and the binding apart.
4. Switch the attachment at the time it is needed and check the frames before and after the switch, the extremes, turns and landings.

## Events

Gameplay timing is marked with events: a key's `events` in the brief, or `events` in Spine timelines with top-level definitions. Name them as the game's code expects. `qa/geometry.json` lists the events each clip fires and when; connecting them to hit tests, sound and effects is checked in the game.
