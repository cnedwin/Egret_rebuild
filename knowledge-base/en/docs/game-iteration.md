# Improving a game between releases

English | [简体中文](../../Cns/docs/game-iteration.md)

A tower gets a taller model. Can a player still select it by tapping its roof? Does it do the same damage? What does it cost to draw on the busiest wave? Each question needs a different comparison.

This guide draws on the [26 showcase games](https://github.com/cnedwin/PortedGamesEgret/), 13 in 2D and 13 in 3D, through [#363](https://github.com/cnedwin/PortedGamesEgret/pull/363) on 2026-12-15. The catalogue used Egret 7.2.6. Earlier measurements below belong to the builds in the linked reports. Treat them as worked examples, never as targets for a different device. Start with a [replay from a similar game](#replays-for-26-games) or search the engine checkout with `node tools/egret-guide.mjs "compare game builds"`.

## Decide what must stay the same

Write one sentence about the player's next action. For a visual change, keep the seed, inputs, rules and camera fixed. For a balance change, name the outcomes that should move and test both sides of the boundary. For an engine upgrade, first rebuild the unchanged game against the new engine. Compare that build with the edited game to isolate the game change.

[CanalWatch #361](https://github.com/cnedwin/PortedGamesEgret/pull/361) made four kinds of tower easier to distinguish at three levels. Its [checks](https://github.com/cnedwin/PortedGamesEgret/blob/main/CanalWatch/QUALITY.md) answer the opening questions independently.

- **Picking.** Recompute the target from the visible tower and badge after pan, zoom or rotation. On Edge 159 with Metal, simulated touch at 430 × 775 and 775 × 430 hit 45 of 45 samples at `plot-5`. Of those, 42 lay outside the old target. Try blank ground and an actual drag too.
- **Rules.** Compare the ordered event stream and settlement for 3 chapters × 2 difficulties × 4 strategies × 4 seeds. Only two newly added fields on `hit`, `level` and `from`, were excluded. All 127,510 events and the 96 results matched. A victory alone could hide a change in timing or payment.
- **Cost.** Keep the regression visible. On an M4 Pro with Edge and Metal, the isolated WebGL2 river pass in wave 4 rose from 1.421 to 1.605 ms of GPU time and from 67 to 76 draws per frame. Five sets of 64 frames used ten towers, no gong posts, a 793 × 1430 buffer and 4× MSAA. Measure a whole phone match separately.

For a deliberate rule change, run the same strategies on both builds. Record the first diverging event, cost, time to the next decision and reason for defeat. Include an inexpensive winning route and a losing control. [Wulin #23](https://github.com/cnedwin/PortedGamesEgret/pull/23) limits relief to one eligible siege, even if the player wins. Check a second siege and a different difficulty before changing the reward.

## Find the expensive part of a frame

1. Mark title input, first movement, first use of an effect, a crowded stretch and restart. Run the route cold, warm and after reload. Record the actual backend, quality changes, viewport and buffer dimensions. Use the [frame loop](frame-loop.md) and `frame-budget` card to separate rules, UI, submission, GPU timing where available and display intervals.
2. Sum frame counts and elapsed time for throughput. Pool the original intervals for p95. Report sample count, slowest frame and count over the chosen budget. Alternate build order and keep captures out of timing runs. [NezhaSea](https://github.com/cnedwin/PortedGamesEgret/blob/main/NezhaSea/QUALITY.md) compared doing nothing with a screenshot at the same point. A trace implicated capture in one boss encounter. The cause of both earlier spikes remains an inference.
3. Check the time series alongside the picture. In the [FPS HUD comparison](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/QUALITY.md) on engine `1c41ce58`, an iPhone 15 Pro Max ran Safari over LAN at 932 × 320, high quality, seed 7. Each version ran three 22-second scripted routes in one tab. Pooled p95 fell from 113 to 87 ms and throughput rose from 11.58 to 14.82 FPS. **Zero of 979** candidate frames met 33.33 ms. The candidate ran first and early and traced runs varied. Keep the missed 30 FPS goal on the report.

### Fewer instances can mean more draws

For static foliage, partition by space, expand bounds by the maximum deformation and keep geometry and materials shared. Check a close view, the widest camera, a tile crossing and shadows cast from outside the camera. Compare sorted transforms and tints to detect missing plants.

[SnowTemple on 7.2.5](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/QUALITY.md) allowed 1.05 m for wind and contact. At high detail with a 36° field of view and 932 × 430 aspect, the forward view dropped from 15,100 to 4,878 tufts and went from one draw to four. The title still showed all 15,100 and grew from one draw to twelve. These are render-list counts. Benchmark the dominant camera before choosing the cell size. [NineProvinces #323](https://github.com/cnedwin/PortedGamesEgret/pull/323) also tests the distance and shadow boundaries.

## Budget startup and the second visit

- Draw a timeline from navigation through usable title, first action and complete scenery. Load the selected quality tier early. Defer other rooms behind placeholders. Limit work started per frame. A scheduler cannot interrupt a synchronous decode already in progress. Prepare shader variants separately from uploads and keep simulation time still during warmup.
- [TeaHorseRoad #360](https://github.com/cnedwin/PortedGamesEgret/pull/360) reduced initial requests from 406 to 40. [Readiness](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/QUALITY.md) moved from 12.171 s in one earlier run to 5.219–5.513 s in two later runs on the same iPhone 15 Pro Max, Safari, LAN, landscape, automatic quality. This includes rotation and automation. The garden, ford and snow samples started at fixed distances. Replay continuously to learn about heat or memory growth.
- Record [texture residency](world3d-residency.md), pending uploads, geometry, CPU arrays and process memory separately. On non-persisted `pagehide`, [FPS #349](https://github.com/cnedwin/PortedGamesEgret/pull/349) and [#352](https://github.com/cnedwin/PortedGamesEgret/pull/352) addressed jobs and old scene data. Cancel work, close the scene, then reclaim only owned backing stores, counting shared views once. Keep a page saved for back navigation alive. A [diagnostic run](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/QUALITY.md) released 355 buffers totalling 257,876,588 bytes. This does not measure a drop in process memory. Interrupt loading, restart twice and test a missing optional asset.

## Trace the input from finger to rule

Capture the browser target, signed `pointerId`, [engine contact](multi-pointer-input.md), mapped position, control owner and resulting rule change. If the page receives a press but the engine sees no contact, check the bundled adapter before moving the button. Keep the ID unchanged through capture, cancellation and release. Browser ID `-1` is reserved for events without a pointing device.

- [TeaHorseRoad note 33](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/ENGINE-NOTES.md) records a trusted negative ID dropped by `82561d63`. After the [engine fix](https://github.com/cnedwin/Egret_rebuild/commit/af03b682886e407a87964d663ba1aec5f21f50b3), the same Safari session could start, skip and accelerate. [#325](https://github.com/cnedwin/PortedGamesEgret/pull/325) and [#326](https://github.com/cnedwin/PortedGamesEgret/pull/326) carried the change into games. After rotation, wait for stable canvas bounds, hold the pedal, check distance and release to zero.
- When the contact arrives but the modal never opens, inspect the [safe rectangle](screen-fit.md). [StarBanner #337](https://github.com/cnedwin/PortedGamesEgret/pull/337) replanned overflowing landscape content before mounting, preserving 48-unit controls. Test 932 × 320 with browser chrome, then deploy, cancel and reopen. Measure physical targets in CSS pixels separately.
- When a beat jumps on resume, distinguish the live chart from a delayed stroke. [OperaDrums #359](https://github.com/cnedwin/PortedGamesEgret/pull/359) rejects pre-resume output timestamps, falls back to latency and bounds the estimate by the resumed and submitted positions. Only the live chart must advance monotonically. In [iPhone 15 Pro Max Safari](https://github.com/cnedwin/PortedGamesEgret/blob/main/OperaDrums/QUALITY.md), 1.928 s jumped to 3.234 s and fell to 1.936 s within 64 ms. After the fix, 214 samples across two resumes never reversed. Speaker delay requires a separate measurement.

## Check the art, host and deployed build

Review the silhouette, foot contact, direction, readable text and timing at the same camera before and after an edit. Save the source licence, transforms, rig and export settings. Compare anticipation, contact and recovery, including a miss. Reducing movement should preserve the warning. Check the screen during play with all effects together. A passing asset preview can still leave the battle unreadable.

If a character appears twice or terrain changes colour, isolate one layer at a time.

1. **Asset.** Freeze one pose and inspect a single model on a plain background. Check transforms, skin weights and material slots. Then reintroduce the scene.
2. **Lifetime.** Log which scene owns each visible instance. Leave during decode, return immediately and force the old result to arrive last. [Shanhai's tests](https://github.com/cnedwin/PortedGamesEgret/blob/main/Shanhai/test/creatures.test.mjs) check that late assets are discarded and retired meshes and maps released. A doubled outline alone cannot establish a duplicate attachment.
3. **Rendering.** With one instance confirmed, compare the main pass, shadows and post-processing separately. For a native colour mismatch, compare one vertex before packing and after decoding. Shanhai encodes its terrain RGB tags in the range 0–16 by dividing by 16, then restores the scale in the [GLSL](rsdk-native-glsl-hooks.md) and [Metal](rsdk-native-metal-hooks.md) paths. [Test the same shared material twice](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/project/shanhai-surfaces.test.mjs) to catch repeated gain. This encoding is specific to that adapter.
4. **Cost.** Give a new effect a bounded lifetime. [TeaHorseRoad](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/src/play/wake.mjs) shares one wake mesh and one circular pool across the convoy. Pool capacity equals the truck count × 4 tracks × 24 slots. [Check](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/test/wake.test.mjs) that foam spreads, fades at rest, works in reverse and clears on recovery. Count submissions and time the same ford separately.

[SnowTemple #330](https://github.com/cnedwin/PortedGamesEgret/pull/330) separates browser page, asset and audio adapters from the game and records a [native source lock](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/native/source-lock.json). Share rules and data. For a [portable native entry](native-portable-project.md), verify target support for the materials, audio and save bridge. Compare the same checkpoints on browser, offline web shell and native runtime as applicable. Name each tested host. Engine-drawn UI in Safari is still a browser test.

Before release, test the default bundle from a fresh context. Check its manifest, engine pin, deferred assets and worker URLs. [JY #363](https://github.com/cnedwin/PortedGamesEgret/pull/363) failed on the enhanced 2D opening in the reported comparison. The premultiplied output required compatible glow blending. Try [both visual modes](https://github.com/cnedwin/PortedGamesEgret/blob/main/JY/QUALITY.md), reach scene 70 and advance dialogue. Repeat from the public URL after deployment and compare served bytes. Keep local, LAN and published results separate.

Record the build, device, route, first divergence, unresolved failures and rollback condition. Save evidence before closing test pages and terminating temporary apps, restore orientation and check cleanup. Preserve unrelated apps and saves. When several titles need the same workaround, compare the [engine notes by topic](https://github.com/cnedwin/PortedGamesEgret/blob/main/docs/ENGINE-GAPS.md), reduce the failure to one public API example and retest it after updating the pinned copy. A documented workaround may still be needed.

## Replays for 26 games

In a fresh [games checkout](https://github.com/cnedwin/PortedGamesEgret/), restore the shared engine files once. Run the test linked in a row from the repository root. For example, compare event timing with touch routing.

```sh
node tools/engine-files.mjs hydrate
node --test --test-concurrency=1 OperaDrums/test/audio-host.test.mjs TeaHorseRoad/test/input-compat.test.mjs
```

The test links follow the current source. The PRs identify the decisions behind them. A Node check exercises the named logic. Repeat the visible interaction in the shipping build. For a recorded route through first action, restart and another action, see [agent playtests](agent-guide.md#run-a-playtest-and-retry-a-project-edit).

### Rules, balance and saves

| Game and test | Change | What to replay |
| --- | --- | --- |
| [`CanalWatch/test/campaign.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/CanalWatch/test/campaign.test.mjs) | [#361](https://github.com/cnedwin/PortedGamesEgret/pull/361) | Close a sluice across both lanes. Open early to spare grain and keep the cooldown. A wave choice freezes the clocks and applies once. |
| [`Wulin/test/first-defense.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Wulin/test/first-defense.test.mjs) | [#23](https://github.com/cnedwin/PortedGamesEgret/pull/23) | Try both outcomes of the first eligible siege. Either consumes the one reprieve. Defeat still costs troops and resources. |
| [`LubanBridge/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LubanBridge/test/rules.test.mjs) | [#247](https://github.com/cnedwin/PortedGamesEgret/pull/247) | For every one of 25 puzzles, run a solution within budget and an unsupported deck. Require every cart across in the first and failure in the second. |
| [`SnowTemple/test/balance.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/test/balance.test.mjs) | [#78](https://github.com/cnedwin/PortedGamesEgret/pull/78) | Let a careful bot climb tiers 2, 3, 4, 5 and 7. In the endless yard it must survive to at least wave 3 and eventually fall. |
| [`NightWardens/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NightWardens/test/rules.test.mjs) | [#147](https://github.com/cnedwin/PortedGamesEgret/pull/147) | Replay a seed through an upgrade. Offer three distinct choices and stop movement until selection. |
| [`SandScroll/test/unpaint.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/SandScroll/test/unpaint.test.mjs) | [#195](https://github.com/cnedwin/PortedGamesEgret/pull/195) | Count sand by pigment before each deal. Three equal colours free two belt slots when merged. Reject a tap on a full belt. |
| [`PeachCreek/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/PeachCreek/test/rules.test.mjs) | [#148](https://github.com/cnedwin/PortedGamesEgret/pull/148) | Return after a long absence. Limit earnings to the offline cap, raise it with a granary and distinguish pending taxes from collected funds. |
| [`Shanhai/test/origin-level.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Shanhai/test/origin-level.test.mjs) | [#344](https://github.com/cnedwin/PortedGamesEgret/pull/344) | Discard a trial and its mirrored profile. Keep a genuine level 45 campaign playable even with a missing or damaged run. |
| [`LoveElective/test/memory-scenes.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LoveElective/test/memory-scenes.test.mjs) | [#189](https://github.com/cnedwin/PortedGamesEgret/pull/189) | Replay a memory without mutating the saved branch. Key read history by scene, step and dialogue variant. |
| [`OneScroll/test/album.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/OneScroll/test/album.test.mjs) | [#338](https://github.com/cnedwin/PortedGamesEgret/pull/338) | Reload the seal collection and best rank. Corrupt the stored album or deny storage and check the empty fallback. |

### Touch, layout and clocks

| Game and test | Change | What to replay |
| --- | --- | --- |
| [`TeaHorseRoad/test/input-compat.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/test/input-compat.test.mjs) | [#325](https://github.com/cnedwin/PortedGamesEgret/pull/325) · [#303](https://github.com/cnedwin/PortedGamesEgret/pull/303) | Press and release a control with the same signed ID. Remove the optional Gamepad API and check touch and keys. |
| [`Rally/test/input.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Rally/test/input.test.mjs) | [#284](https://github.com/cnedwin/PortedGamesEgret/pull/284) | Hold steering while drifting outside the button. Lose capture for just one finger and check the other control. |
| [`LanternShadows/test/joystick.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LanternShadows/test/joystick.test.mjs) | [#260](https://github.com/cnedwin/PortedGamesEgret/pull/260) | Test the dead zone, full travel and a competing finger. Release, cancellation and forced reset each free the stick. |
| [`NezhaSea/test/hud-stick.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NezhaSea/test/hud-stick.test.mjs) | [#272](https://github.com/cnedwin/PortedGamesEgret/pull/272) | Resize while holding a floating stick, even at unchanged radius. Retire its old owner and remap pause to field coordinates. |
| [`StarBanner/test/input.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/StarBanner/test/input.test.mjs) | [#276](https://github.com/cnedwin/PortedGamesEgret/pull/276) · [#239](https://github.com/cnedwin/PortedGamesEgret/pull/239) | Press through the overlay, drag the camera and release off board. Keep capture on the original surface and separate selection from drag. |
| [`TaiwanMahjong/test/display.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/TaiwanMahjong/test/display.test.mjs) | [#273](https://github.com/cnedwin/PortedGamesEgret/pull/273) | Rotate only the table on a narrow portrait phone. Test an upright tablet, then check the hand and melds on a phone with a display notch. |
| [`MechanismCity/test/trajectory.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/MechanismCity/test/trajectory.test.mjs) | [#97](https://github.com/cnedwin/PortedGamesEgret/pull/97) | Compare the predicted first contact with the simulation. Only the initiating finger can commit, at its release position. |
| [`OperaDrums/test/audio-host.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/OperaDrums/test/audio-host.test.mjs) | [#359](https://github.com/cnedwin/PortedGamesEgret/pull/359) | Replay a stale audio sample, a late strike, absent timestamps and a new song. Check event time separately from chart progression. |

### Art, motion and rendering

| Game and test | Change | What to replay |
| --- | --- | --- |
| [`FengshenChronicle/test/tide-guide.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FengshenChronicle/test/tide-guide.test.mjs) | [#166](https://github.com/cnedwin/PortedGamesEgret/pull/166) | Stand on the bank. Guide the player onto reachable land and take the inner escape when the outer route exceeds the warning time. |
| [`FivePhases/test/board-view.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FivePhases/test/board-view.test.mjs) | [#90](https://github.com/cnedwin/PortedGamesEgret/pull/90) | Replay deep cascades in event order. Omit nearly zero geometry and make a pooled sprite visible on reuse. |
| [`InquestScrolls/test/fonts.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/InquestScrolls/test/fonts.test.mjs) | [#243](https://github.com/cnedwin/PortedGamesEgret/pull/243) | Scan the actual script against the body font and match its manifest to disk before inspecting the clue layout. |
| [`jelly-pandas/test/panda.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/jelly-pandas/test/panda.test.mjs) | [#30](https://github.com/cnedwin/PortedGamesEgret/pull/30) · [#285](https://github.com/cnedwin/PortedGamesEgret/pull/285) | Compare anticipation, squash and recovery. Repeat the hit and check for accumulated deformation or displacement of the simulation root. |
| [`FiveRegiments/test/neutral-stop-transition.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FiveRegiments/test/neutral-stop-transition.test.mjs) | [#324](https://github.com/cnedwin/PortedGamesEgret/pull/324) | Compare the first pose delta and the largest delta over the entire stop. Split time steps and require the same final idle. |
| [`JY/test/dream-interior.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/JY/test/dream-interior.test.mjs) | [#357](https://github.com/cnedwin/PortedGamesEgret/pull/357) | Enter the inn, leave and fail during startup. Check furniture replacement and disposal, then verify portrait framing returns outdoors. |
| [`FPS/test/station-rooms.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/test/station-rooms.test.mjs) | [#347](https://github.com/cnedwin/PortedGamesEgret/pull/347) | Interrupt a partial room load. Free its temporary geometry, keep shared materials alive and replace each placeholder once on success. |
| [`NineProvinces/test/flora-spatial.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NineProvinces/test/flora-spatial.test.mjs) | [#323](https://github.com/cnedwin/PortedGamesEgret/pull/323) | Cross a tile and LOD boundary. Preserve transforms, colours and off-camera shadow casters. Invalidate cached visibility on changes. |
