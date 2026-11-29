# Packaging textured and skinned models

[中文](../../Cns/docs/native-portable-model.md) · [Portable project](native-portable-project.md)

Use one prepared model file for Android GLES3, iOS Metal and HarmonyOS GLES3. The build tool reads a local GLB 2.0 with indexed mesh geometry and embedded base-color PNGs. It decodes the PNGs at build time and writes a new private runtime asset. The original model stays available for editing and browser use.

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input art/gate.glb --out game/gate.egret-model
```

The receipt contains the input and output SHA-256 digests and the output filename. Put the new file in the game's project directory and declare its relative name in `project.json` under `assets`. The geometry, materials, UVs and prepared pixels travel in one file. The same command runs inside the standalone Android build kit with Node 26.7.0.

```js
import { loadPortableGlb, createPortableWorld3D } from '@egret/native-world3d';

const model = scope.use(await loadPortableGlb(host.assets, 'gate.egret-model', {
  firstPage: 1, signal, onProgress(bytesRead, totalBytes) { /* update loading UI */ }
}));
scene.addChild(model.scene);
// Return these fields from openGame alongside capture(), dimensions and close().
const pages = model.pages;
const world3D = createPortableWorld3D(() => ({ scene, camera }));
```

Reserve consecutive page slots starting at `firstPage` (1–255). Combine the model's fixed pages with the other pages returned by the game. Keep the scoped model alive through rendering and reconstruction. Closing the game releases the scope. A canceled load returns the abort reason, publishes no pages and can be retried. Native streams request at most 64 KiB at a time. The progress callback reports completed input bytes.

The compiler accepts one internal binary buffer, uncompressed geometry, no glTF extensions and embedded noninterlaced RGB/RGBA8 PNGs within the content decoder's color profile. To prepare embedded JPEGs, pass a build-time `decodeJpeg(encoded, remainingRgbaBytes)` to `preparePortableGlb` or `preparePortableGlbFile`. The decoder returns `{width, height, rgba}` and must check the dimensions before allocating. Both the input and the prepared container must fit in 8 MiB. External image URIs are unsupported. The 2 MiB bridge limit applies to each draw or geometry packet.

## Playing a skeletal animation

Package a skinned GLB with the same command. Add its scene to World3D and select the first imported clip. Advance the mixer once per game update using elapsed seconds. The returned view accepts both rigid and skinned meshes.

```js
import { AnimationMixer3D } from '@egret/engine/world3d';

const mixer = new AnimationMixer3D(model.scene);
const action = mixer.clipAction(model.animations[0]).play();
const world3D = createPortableWorld3D(() => ({ scene, camera }), { skinning: true, residentGeometry: true });
// In the game update: mixer.update(elapsedSeconds).
// On close: action.stop() and release the model's scope.
```

Each skeleton supports up to 56 bones with four joint indices and weights per vertex. The complete-frame E3D5 profile draws opaque base-color materials with repeat wrapping, linear filtering and mipmaps, basic lighting and a transparent EGR2 HUD. Each packet includes geometry, joint palettes and draw order so it can reconstruct the frame after a surface loss. The streamed profile below also supports the material channels used in the duel.

With `residentGeometry: true`, the first frame supplies all current meshes. After a successful draw, subsequent frames on that surface reference unchanged meshes by ID. The encoder checks attribute versions when deciding which definitions to send. Moving the camera or posing the skeleton still sends transforms, palettes and draw order. After editing vertices in place, call the attribute’s `touch()` to upload the changed mesh. A missing predecessor requests the complete frame for the same game tick. A new surface republishes its texture pages and starts from a complete frame. Closing releases the mesh buffers and texture pages.

For the two-bone pennant the full packet is 1,416 bytes, with 776 bytes of geometry definitions. Camera-only and pose-only updates each use 644 bytes with zero geometry. Editing the rigid backdrop sends one 308-byte definition in a 952-byte packet. These counts cover frame traffic across the host bridge. Texture publication and frame time are measured separately. [Fold7 full-frame comparison](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-resident-geometry-fold7.json) · [Desktop GLES and package evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json)

`node runtime-sdk/examples/portable-skin/prepare.mjs <new-project-directory>` creates a playable two-bone pennant. A tap raises or lowers the pennant using the original GLB clip. A fixed colored background exposes the pixels previously covered by the moving tip. Run `node --test runtime-sdk/project/portable-skin.test.mjs` to compare the poses on the wire.

## Validation of resident geometry

The same 2,468-byte pennant was used at implementation commit `909e97e7`.

| Environment | Observation |
| --- | --- |
| Physical Galaxy Z Fold7, trimmed V8 and GLES3 | The full-frame and resident APKs matched pixel for pixel on all six 1,099 × 824 surfaces, including after background recovery and close/reopen. Each close released its page. [Bridge trace and surface hashes](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-resident-geometry-fold7.json) |
| iPhone 16 simulator, iOS 26.2, Metal | Two launches matched the complete-frame renderer at every tested step. Camera and pose changes each uploaded zero mesh bytes to Metal. Editing the backdrop uploaded 296 bytes. A rejected delta recovered from the complete 1,416-byte packet at the same tick. Closing released the page with zero outstanding asset reads. [CI and both receipts](https://github.com/cnedwin/Egret_rebuild/actions/runs/46225244254) |
| Windows GPU, shared Harmony GLES3 renderer | Five offscreen images matched their complete-frame controls. A new EGL context refused the old delta and restored the image from a complete frame. Removing the world released its 752 bytes of mesh storage. [GPU evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json) |
| Device builds | The unsigned arm64 pennant `.xcarchive.zip` download is 362,882 bytes. The public OpenHarmony API 20 build produced a 3,274,361-byte unsigned arm64 Release HAP. Signed installation, device GPU performance and OS lifecycle on a physical iPhone and a commercial HarmonyOS handset remain unverified. |

## Static model reference

For two fighters whose combined geometry exceeds one draw packet, see [streaming the Fodder Yard duel](#streaming-the-fodder-yard-duel).

Generate the reference project with the following command. Its original 9,409-vertex, 55,296-index gate uses one embedded PNG. The fixture cancels during opening, loads the same model again, draws a transparent HUD and moves the nearer gate on touch. The platform packagers accept the generated project directory.

```sh
node runtime-sdk/examples/portable-model/prepare.mjs <new-project-directory>
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs
```

On a Galaxy Z Fold7 running Android 17, the trimmed V8 Release APK canceled at 131,072 bytes, then loaded all 413,028 bytes in seven chunks. Moving the front panel exposed the rear panel. The 1,099 × 824 game surface matched pixel for pixel after Android recreated its EGL context. Closing released the single texture page and reopening restored the initial view. [Physical device results](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-streamed-model-fold7.json)

## Streaming the Fodder Yard duel

Load each fighter with `loadPortableGlb(assets, name, {firstPage, streamGeometry: true})`. Give each model its own page range. Create the world with `createPortableWorld3D(view, {skinning: true, residentGeometry: true, streamGeometry: true})`. The model loader publishes base color as sRGB and normal and metallic/roughness maps as linear data. The draw also carries vertex color and emissive values for the weapons. The HUD has its own page.

The first E3D7 draw requests ordered E3G1 batches. Each batch and draw fits in 2 MiB. A complete mesh definition must fit in one batch. The draw becomes eligible for presentation after all its definitions validate. Subsequent draws in the same generation reference acknowledged geometry, including a weapon that was briefly culled. The retained table is bounded to 64 definitions and 16 MiB. When it no longer fits, the encoder sends a complete reset for the current visible set. Recovery can request that same complete set and the HUD at the same game tick. Closing releases the pages and retained buffers.

Prepare a fresh project using Node 26.7.0, JDK 17 and the [pinned game source](https://github.com/cnedwin/PortedGamesEgret/tree/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple). The preparer verifies the source hashes and keeps the original license notices. Pass the output to either platform's regular packager with `--project`.

```sh
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs ../PortedGamesEgret/SnowTemple ./work/fodder-yard-duel
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs runtime-sdk/project/portable-stream.test.mjs
```

The fixture uses Lin Chong's 47 joints, the swordsman's 19 joints and four weapon pieces. Holding thrust closes the gap and delivers six hits. A first draw of 9,296 bytes references eight definitions across two packets of 2,001,236 and 1,540,608 bytes. In a Windows execution of the packaged scene, every one of the next 305 draws sent zero geometry bytes, including the spear edge's return at ticks 159 and 255. The swordsman's HP reached zero at tick 258 and the fall animation settled at tick 303. The checks compare a recovered frame against a complete draw at the same tick.

On Windows, the shared Harmony GLES3 renderer and the Android GLES3 entry drew the same 304 frames at 768 × 432 on an RTX 5090 Laptop GPU. Retaining the spear edge removed two uploads. All 304 frames matched the visible-set-only baseline pixel for pixel. Twelve frames retained an extra 192,416 bytes of mesh payload. Peak mesh payload stayed at 3,541,700 bytes. Creating a fresh EGL context restored the victory image; removing the world released the mesh buffers. The public OpenHarmony API 20 toolchain produced a 9,886,379-byte unsigned arm64 Release HAP. A signed installation and OS background/foreground test on a commercial HarmonyOS handset remain open. [GLES control, recovery and build receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-stream-duel.json)

On a physical Galaxy Z Fold7 (Android 17, trimmed V8, GLES3), holding thrust won at game tick 303 with 120 HP remaining. A separate single-thrust run lost at tick 2,081 after eleven counterattacks. Across 2,649 win-path draws and 2,587 loss-path draws after the initial upload, the phone received no geometry batches. The 1,465 × 824 victory image matched exactly after Android recreated the surface. Closing each game released all seven native pages; reopening restored the initial image. Touches were injected into the installed app. The run measured bridge traffic and pixels. [Fold7 device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-stream-duel-fold7.json)

The Apple workflow runs the packaged duel twice on the iPhone 16 simulator. It compares complete and incremental Metal output, checks the two fighters separately in the final composed window, replaces the renderer and counts the seven native pages and eight meshes before and after close. Its device build verifies the arm64 archive and publishes a hash manifest. The simulator receipts and archive manifest are separate artifacts. A signed physical iPhone run remains open. [Apple and platform CI results](https://github.com/cnedwin/Egret_rebuild/pull/608/checks)

In the recorded Metal run, the first draw uploaded 3,541,700 bytes of mesh data to the GPU. All 303 combat draws reused this geometry. The victory pixels matched after both a rejected predecessor and a renderer replacement. Closing reduced seven pages and eight meshes to zero, with no outstanding asset reads. The final thrust dealt 26 damage at 2 remaining HP. The original game clamps HP to zero. [Simulator measurements and device build identity](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/portable-stream-duel-ios.json)

## Carrying a fight into the second party

Prepare the same pinned game with `--encounters` to play both Fodder Yard parties. Tap **Fight party** through the first fight, choose a lesson, then use **Single thrust** or **Fight party** again. **Restart** begins a fresh round. The original chapter advances the encounter and owns Lin Chong's HP, selected lesson, inventory, drops and gates. A slow shield read holds the game clock at the choice. A failed read leaves the lesson available for retry. A successful read during suspension applies the choice on resume. Restart and close discard outstanding work.

```sh
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs ../PortedGamesEgret/SnowTemple ./work/fodder-yard-parties --encounters
npm install --prefix ./work/yard-tools --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/examples/snowtemple/check-portable-encounters.mjs ./work/fodder-yard-parties ./work/yard-tools/node_modules/esbuild
```

### Play from the checkpoint

On the lower right, tap **Fight party** to advance through the first encounter. At the lesson choice, tap **Parry breath** on the left. When **Party 2** appears, the game saves the start of that fight in the app’s private storage. The HUD shows the equipped lesson and Lin Chong’s HP. Closing and reopening the same installed app restores that checkpoint with the same lesson, health and opponents. At **TAP A COMMAND**, the fight waits while you read the screen. Tap **Fight party**, **Stand** or **Single thrust** to start the second fight moving again. Returning from the Home Screen resumes the live game when the operating system keeps its process.

Tap **Fight party** at the start of the second fight. The fight can end directly in **Yard cleared**. If another lesson choice appears, select the lesson on the left. **Single thrust** attacks once, leaving the player exposed to counterattacks. Victory and defeat both keep the second-party checkpoint for another launch. Tap **Restart** at the top to erase it and begin with 120 HP. [Build the development IPA](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#build-a-playable-development-ipa) · [iPhone package and play record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-game-package-20261129.json)

The first party uses ten pages for the HUD, hero, swordsmen and archers. Fallen opponents leave the render scene after their death animation and sinking finish. Their gameplay records remain in the chapter. The next party shares the existing sword and bow resources and adds the shield model, three pages and its weapons. Restart releases the shield's pages and exclusive geometry. On device recreation, the host rebuilds the current party using its live page set and bounded geometry batches.

On the reference route Lin Chong enters the lesson at tick 1,060 with 104 HP, chooses `parryBreath` and meets one shield bearer, one swordsman and two archers at tick 1,124. His next thrust reduces an opponent from 58 HP to 45 at tick 1,132. He takes 12 damage at tick 1,272. The source regression also exercises a cancelled shield read, a retry and closing with an outstanding read.

On an uninterrupted run the second party adds two geometry batches of 2,064,444 and 984,652 bytes. The route that also requests complete recovery snapshots sends three batches at entry. The Windows RTX 5090 Laptop GPU rendered 2,455 frames with the shared GLES3 renderer. Thirteen fresh-context comparisons restored the checkpoint pixels exactly. Mesh payload went from 1,850,992 to 7,798,688 bytes and returned to 1,850,992 on restart. The OpenHarmony API 20 arm64 Release HAP was built and checked locally. An Android trimmed-V8 Release APK was also built; the Fold7 was disconnected. The Apple workflow records the iPhone 16 simulator's system background/foreground cycle and the unsigned arm64 archive separately. Signed installations on physical iPhone and commercial HarmonyOS hardware were still pending in that run. [OpenHarmony build and desktop GPU measurements](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-yard-chain.json) · [Android build and device availability](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-encounters-fold7.json)

On the iPhone 16 simulator (iOS 26.2), Settings took the foreground during the second fight. Returning to the same process restored tick 1,272 and the exact combat image. The shield was visible in the composed window. Native page/mesh counts were 10/5 at open, 13/19 in party two, 0/0 in the background, 13/19 on return, 10/5 after restart and 0/0 at close. The run recorded 1,443 draws with no new mesh upload. The unsigned device archive contains the playable project and excludes the simulator observer. [Simulator result and device archive identity](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/portable-yard-chain-ios.json)

On November 30, 2026, the commercial HarmonyOS 26.0.1.120 Beta1 SDK built a development-signed, 14,988,222-byte arm64 HAP from engine commit 74bb9f5f. A Pura 70 Ultra on HarmonyOS 7.0.0.111 (API 26) installed and launched it. System-injected taps started both parties, selected lessons, reached defeat, restarted, and reached Yard cleared (Lin HP 104, foe HP 0). At the first lesson screen, a four-second Home/return cycle preserved the same process and all 893,340 game-region pixels. This run does not quantify phone GPU timing or native allocation counts. [Device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json).

## Playing the complete SnowTemple chapter on Android and iOS

The SDK reference command below uses the retained fixture. To build a current SnowTemple checkout, pass its reviewed `native/source-lock.json` to `prepare-portable-duel.mjs` with `--full --source-lock`. Use JDK 17 to prepare the textures. Pass the resulting project to the [Android app generator](android-project-player.md) with a matching V8 AAR or the [iOS packager](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#play-the-complete-snowtemple-chapter).

Choose **开始上山** (start the climb) on the title screen. Move with the left stick. Aim with the right stick, or release it to aim along the movement direction. Tap **出枪** to attack and chain cuts, hold it to charge, and raise **格挡** as a blow lands to parry. **闪避** dodges, **踏雪** glides, **寒星** throws stars, **枪雨** spends a full resolve bar and **饮酒** uses the gourd. Walk over drops to collect them. A spear manual pauses the fight until you choose a lesson. **行囊** opens the inventory and **暂停** opens the menu. The same prepared project runs in the Android V8 player and the iOS player. It uses the locked chapter rules and draws its landscape HUD with the host’s system font service. [Original game and controls](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/README.md)

| Mode | Route and outcome |
| --- | --- |
| Chapter | Defeat both parties in the yard, pass the open gate and travel north to the temple. Lu Qian changes to his second attack phase at half health. Defeating him finishes the chapter. A fall during the chapter returns Lin Chong to the last brazier under the original revival rules. |
| Higher tiers and temple rematch | A counted clear opens the next tier. The result sheet shows this run’s grade, based on time, falls, hits taken, parries and ripostes. The title screen retains the best grade for each tier. **再上一重** starts the next tier with its additional rules. **再战陆谦** starts at the temple entrance with the earned loadout. Only a full chapter clear earns a grade and unlocks the next tier. |
| Hold the yard | Choose **守草料场**. The stand uses first-tier rules regardless of the selected chapter tier. The waves grow stronger, a leader appears from wave three and clearing an even-numbered wave drops a page and medicine. Falling ends the stand and records the highest wave reached. Play continues beyond wave eight while Lin Chong survives. |

On a fresh launch, choose **继续上回** to return to the latest saved fight. The game writes checkpoints at the start of a run, at encounter transitions, on learning a boon, at a brazier or revival, and when paused or suspended. Moving to the Home Screen releases held controls. A cold restore rebuilds the actual combatants, projectile owners, hero targets, equipment, lessons and random sequence. Completing a run clears its active checkpoint and keeps earned progress. New player runs draw a fresh seed. [Original campaign and survival rules](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/src/rules/game.mjs) · [Original grading and unlocks](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/src/progress.mjs)

### Reproduce the campaign checks

Run the commands from the repository root after building the workspace. Set `SNOW_SOURCE` to the pinned SnowTemple directory, `ESBUILD_MODULE` to the installed esbuild 0.28.2 module directory, and `GAME_PROJECT` and `QA_PROJECT` to two new local directories. The preparer also needs JDK 17. Pass `GAME_PROJECT` to the iOS packager for the player build. [Build a signed development IPA](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#build-a-playable-development-ipa)

```bash
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs "$SNOW_SOURCE" "$GAME_PROJECT" --full
node runtime-sdk/examples/snowtemple/check-full-project.mjs "$GAME_PROJECT" "$SNOW_SOURCE"
node runtime-sdk/examples/snowtemple/check-full-game.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$ESBUILD_MODULE"
node runtime-sdk/examples/snowtemple/check-full-checkpoint.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$ESBUILD_MODULE"
node runtime-sdk/examples/snowtemple/prepare-full-playtest.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$QA_PROJECT"
```

The first gameplay check drives both sticks and the drawn buttons through two chapter clears, a temple rematch, revival and a survival result. The checkpoint check compares the restored simulation to uninterrupted play and exercises damaged records and touch cancellation. The separate QA project uses seed 4 and the original test player to send logical touch events through the production input and scene. Build and run that project to collect the app-private `snow-temple-device-playtest` JSON receipt. Its milestones cover both boss phases on each of the first two tiers, a separate ungraded temple rematch using the earned loadout, and at least eight survival waves. Its save keys are isolated from player progress. Verify the copied receipt with `node runtime-sdk/examples/snowtemple/check-full-playtest.mjs <receipt-file>`. This checks game state and touch accounting. System screenshots, physical UIKit input and audio output each require their own observation.
