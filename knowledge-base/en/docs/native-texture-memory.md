# Pictures and memory in native players

[简体中文](../../Cns/docs/native-texture-memory.md)

A native game can hold more pictures than its graphics card keeps at one time. The player tells the game's scripts how much it keeps, and the scripts decide which pictures those are. This page covers Android, iOS, HarmonyOS and the desktop host.

## What the host reports

| Player | Kept between frames (budget) | Most that one frame may need (limit) |
| --- | --- | --- |
| Android, iOS, HarmonyOS | 1/32 of the device's memory in steps of 16 MiB, from 64 to 256 MiB | 256 MiB |
| Desktop host | 1/32 of the computer's memory in steps of 16 MiB, from 256 to 768 MiB | 1 GiB |
| Player without the report, and the Android WebView route | 64 MiB | 64 MiB |

A phone sold with 4 GB usually reports about 3.7 GB and keeps 112 MiB; one that reports 8 GB keeps 256 MiB. The fraction is a starting value chosen to stay well below the memory at which a phone ends an app; it is not a measurement of a particular phone. The budget grows up to the limit when pictures that just left are needed again, and it shrinks after the graphics card has refused a picture or the system has asked for memory.

`--texture-budget <MiB>` sets the budget of the desktop host for one run, from 64 to 1024.

## Which pictures are on the graphics card

- Every picture that the current frame shows stays, up to the limit.
- Other pictures stay while there is room. The one that was not shown for the longest time goes first, and it is sent again when a frame shows it.
- A new picture that is not shown yet can be sent early, at most 16 MiB in one frame, so that its first frame has less to do.
- When the graphics card has no memory for a picture, the player first gives up the pictures that are not shown. If that is not enough, it leaves the refused picture out, draws the rest of the frame and tries again as soon as a frame needs less, or after 300 frames. A picture for which the device has no memory to decode it again is treated the same way. The game receives one warning with the code `2d-picture-memory`.

A picture has at most 4096 pixels on each side. The image limits of the engine that the game uses apply as well.

## How much one frame can draw

A native player takes at most 4,096 draws of a frame, and 360,472 bytes of them with all of their corners. A page has no such limit of bytes. What `Graphics` draws round, smooth or with an outline has many corners, so a full interface can need more.

- Such a frame is first made smaller in ways that nobody sees: what is beside the stage is left out, one colour is told once for many corners, and shapes that stay as they are become pictures. These pictures take at most eight pages of 1024 by 1024 pixels, or four in a player without the report.
- Where that is not enough, the frame is drawn without the shapes that have the most corners, and the game gets one warning with the code `2d-frame-size`. It tells how many draws the frame has and how many of them are missing. The rest of the frame is always shown.
- A shape that is drawn anew in every frame cannot become a picture. Move, turn, scale or fade it instead of drawing it again, and use a picture of the game for a large drawing with many corners.

## Pictures in the memory of the scripts

Decoded pictures are counted apart from the graphics card. With an engine that can ask for the pixels of an image again, a picture whose pixels take 1 MiB or more, and at least twice its packed size, keeps its packed bytes, gives up its pixels after they were sent and is decoded again when the graphics card needs it. With another engine the pixels stay. Pictures that a game painted itself always keep their pixels, because nothing can make them again.

## What a game can ask for

- `game.browser.prepareTextures(textures)` sends pictures before a frame shows them, at most 16 MiB in one frame. It gives `true` when all of them are on the graphics card, and `false` when some have no room beside what the frame shows. They stay like any other picture that was shown just now. A player without a report says which pictures have a page.
- `game.browser.createWritableTexture(width, height)` gives a texture that the game writes to, as in a page. A player sends the whole picture again after a write, not the changed rectangle alone, so a large one that changes in every frame is expensive. Both the picture and its last state stay in the memory of the scripts.
- `reportMemoryPressure('moderate' | 'critical')` does what a warning of the system does.

## When the system is short of memory

| System | Event | Level for the game |
| --- | --- | --- |
| Android | `onTrimMemory`, `onLowMemory` | `critical` for `RUNNING_CRITICAL`, `COMPLETE` and `onLowMemory`; `moderate` otherwise |
| iOS | `didReceiveMemoryWarning` | `critical` |
| HarmonyOS | `onMemoryLevel` | `critical` for `MEMORY_LEVEL_CRITICAL`; `moderate` otherwise |
| WeChat and Douyin mini-games | `onMemoryWarning` | `critical` from level 15 or without a level; `moderate` below |

Native players then give up the pictures that the frame does not show and the decoded pictures that nothing uses. What else in the scripts registered for the engine's memory pressure hears of the warning too. The desktop host does not listen to the system's memory events. In a mini-game the adapter passes the level to the engine if the engine has an entry for it, and does nothing otherwise. It also sets `navigator.deviceMemory` from the memory that the platform reports, rounded to a power of two and at most 8.

After the app comes back from the background or the graphics device was lost, the player sends the pictures of the current frame again. Of the others, those whose pixels are still in the memory of the scripts follow at up to 16 MiB for each frame, and the rest when they are shown.

## Checking on a real phone

Use a game that shows more pictures of 2048 by 2048 pixels than fit into the budget, one after another.

1. Let every picture appear twice. Each must be complete, and the memory of the app must stop growing after the first round.
2. Send a memory warning while the game runs. On Android: `adb shell am send-trim-memory <package> RUNNING_CRITICAL`. On an iPhone or a HarmonyOS phone, open several large apps until the system reports low memory. The picture on the screen must not change.
3. Put the app in the background for a minute and bring it back. The same picture must return, and the game must go on.
4. Repeat step 3 ten times and compare the memory of the app with the first time: `adb shell dumpsys meminfo <package>` on Android, the memory gauge of Xcode on iOS and the profiler of DevEco Studio on HarmonyOS.
5. Record the model, its memory, the system version and the largest value.

On 2026-12-25 games with 16 pictures of 2048 by 2048 and with six of 4096 by 4096 ran for three minutes each. On a Galaxy Z Fold7 they moved between 467 and 588 MiB and between 437 and 700 MiB without a steady rise; after ten returns from the background the picture was right and the graphics memory the same. On an iPhone 15 Pro Max they settled at about 423 and 565 MiB. For the iPhone the background and the memory warning were checked in the simulator only. The records are `verification/devices/native-custom-shaders-pictures-fold7-20261225.json` and `verification/devices/native-custom-shaders-pictures-iphone-20261225.json`.
