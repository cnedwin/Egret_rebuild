# Egret Wing — AI-Native Game Creation Studio for Egret Engine 7

> Cross-platform (Windows / macOS / Web) AI-Native All-in-One game creation theater powered by **Egret Engine 7.7.0 (`egret2d` & `egret3d` World3D)**.

Wing is a theater. The **stage** in the middle plays the game. On the right is the **co-director's desk**, with the co-director's suggestions, the game's health, feel and tables, art and sound, and memory. At its foot is the **director's desk**, where the creator says what to change.

**New in 1.10.0.** All 12 offline templates use Egret Engine 7.7.0. In a World3D game, the scene and its 2D controls share one engine in preview and export.

The default engine setting only downloads a newer compatible release. If a project is pinned to an older release, Wing keeps that choice and uses the bundled engine while the download is unavailable. After a failed download, open the engine menu on your own project and choose **重试下载** next to the pinned version when back online.

The full Windows installer includes EGS 0.8.5. Open **More → Multiplayer service** and choose **连接本地服务** if disconnected. Select **双人试玩** to try the quiz offline. An in-app update keeps your existing host, including EGS 0.8.4 from Wing 1.9.0 and EGS 0.8.3 from Wing 1.8.1.

**New in 1.8.0.** Bring a game made with Egret 5 into Wing with **更多 → 导入白鹭 5 项目**. Wing plays the old game, converts its pictures, sounds, screens and tables into an Egret 7 project, and compares the version your agent writes with the original screen by screen. Make menus, lists and pop-ups from your own pictures with [`createSkinUi`](../knowledge-base/en/docs/skin-ui.md), then move, reword and recolour their parts on the stage. They also work in native mobile apps and PC packages. WeChat and Douyin mini-games can show the ranking of friends, and mobile apps can vibrate, sense tilt, read the location and reach your own servers. All 12 templates have new light and screens that fill a phone.

Selections, drags and automatic playtests now land on the part you see, however deeply it is nested. With `wholeWindow: true` a 2D game fills the whole window of a WeChat or Douyin mini-game. When the stage reports an error, Wing leaves the entry file of a game written in modules alone and shows you the error.

**Matching tools for Engine 7.7.0.** Migrate 1.7.1 targets this engine for new imports. Use RSDK 1.4.1 for native mobile exports and Desktop Player 0.3.0 for the PC prototype.

**Try the twelve templates.** Start a fresh copy. In Echoes Beneath Ice, parry the oar and check the copper marks before you strike back. In Kitewake, follow the shore into a turn and watch the ribbons as you release a drift. At the night market, serve the dishes on the marked saucers. The first three orders light up the boat, pagoda and bridge. Your existing projects and saves stay in place.

If the harbor fails to load in Fogharbor Lamplighter, choose **Retry** to keep the same voyage or **Back to title** to leave. A Stitch of Light returns to the title if the stage cannot load. Select **Continue** when a save is available. If Inkfeather Seven cannot create the battle report bitmap, a sketch still shows your route, defeated bosses and final position.

[Try a gameplay gene](docs/GAMEPLAY-GENES.md) to compare one rule change on a copy, or save a pattern from your game for another project.

[Build mobile games](../knowledge-base/en/docs/wing-mobile-builds.md) from the publish panel or an IDE task. Android, iOS and HarmonyOS use a matching native RSDK kit by default. Select **H5 快速打包** for offline games that require browser APIs. Keep signing material outside the project.

An in-app update leaves the installed CLI in place. If its version differs from the running workbench, the mobile panel hides the copyable command to avoid packaging with the wrong engine. Use **本机构建** in the panel or install the full matching version of Wing before using the CLI.

**PC export prototype.** In the desktop app, choose **发布与测试 → PC 版** or use the CLI to build an unsigned game for the current system. For Desktop Player 0.3.0, set `EGRET_RSDK_ROOT` to a full checkout with Studio 7.7.0 and `runtime-sdk/desktop`. Run `node runtime-sdk/desktop/release.mjs source` from its root and compare the version and source digest with `desktop-host.json`. The player tag alone still bundles Studio 7.6.0. Mobile kits omit the desktop tools.

For 3D, build from your Wing project with the desktop tools to produce composable World3D packets (`E3DB`). A mobile `game.mjs` may use a different packet format and fail at startup. GL compatibility mode supports 2D only. The Steam tool stages files locally. Upload them separately with SteamCMD.

### Control the desktop player from a checkout

Use a trusted, prepared desktop scene and the matching **development player with control support**. In a full engine checkout, `egret-wing player` calls the same [player command](../runtime-sdk/desktop/control.mjs) as an agent at the terminal. It does not start the editor. From the repository root, run the following command with your own paths. The parent of the new output folder must exist.

```sh
node Wing/bin/egret-wing.mjs player --host <player> --scene <scene> --out <new-folder> --fixed-step --audio
```

Wait for the ready reply, then send one JSON object per line on standard input. For example, send `{"op":"advance","frames":10}`, `{"op":"screenshot"}`, `{"op":"inspect"}` and `{"op":"stop"}`. Run `egret-wing player --help` for window mode and further inputs. The command controls only the process it launches. Use `--fixed-step` and `--audio` in headless mode only.

For editor controls, set these variables in the terminal that starts Wing. Use absolute paths. Run `npm run build` in `Wing` after source changes, then start `node bin/egret-wing.mjs` there.

- `EGRET_WING_PLAYER_PROJECT` selects the ID of an existing local project at launch. To find the ID, run `node bin/wing-wechat.mjs --list` from `Wing` while the editor is running, then quit Wing before setting the variables.
- `EGRET_WING_PLAYER_SCENE` selects the prepared folder containing `desktop-scene.json` and `scene.js`.
- `EGRET_DESKTOP_HOST` selects the player executable. Set `EGRET_DESKTOP_DXC_DIR` if the host needs its DXC libraries.

Open **发布与测试 → PC 版 → 桌面播放器调试** in that project and choose **启动无头调试**. Wing runs one headless session at a time. It pauses after the first frame of the prepared snapshot. The panel cannot select another executable, switch scenes or attach to a running game. Repack the scene and restart Wing after edits.

- Choose **继续** to run and **暂停** to pause. While paused, advance 1, 10 or 30 frames at a time.
- Select a key and use **按下** and **松开**, or enter coordinates and choose **点按**. Use stage coordinates for classic scenes and CSS pixels from the top left of the window for WebGPU. While paused, advance one frame for a key change and at least three for a complete tap. **释放输入** clears held inputs.
- Choose **截图** to save a PNG. Open files larger than 16 MiB from the output folder. Use **采样指标** twice with a few frames in between to see simulation progress per second. This rate does not measure display refresh. Missing CPU or GPU data appears as a dash.

For a recording, pause, choose **录制画面**, advance one or more frames, then **结束录制**. Allow space for an uncompressed AVI that plays at 30 fps. A truncated recording is marked **已截断**. The separate WAV captures the native mix across the session and cannot verify speaker output. **停止并保存** finishes `report.json` and `mix.wav`. Look in `capture/` for screenshots and videos. Files stay in the displayed folder under Wing's `player-reports`. Keep recordings private. Closing the panel or leaving the session idle for two minutes ends it. No installed release, MCP or game page gains a process launcher from this integration.

## Edit a game directly in Retro

Choose **复古** to the right of **简洁** and **专业**. The four tabs cover UI layout, skeletal animation, source code and shaders. All work without a model account. The first save of a built-in template opens a personal copy. Wing prompts before leaving unsaved work when switching projects, modes or editors. Playtests use isolated temporary saves.

The palette has nine widgets including popups, buttons, labels, panels, progress bars, currency bars, Skin containers, scroll containers and lists. The bundled Engine 7.7.0 supports editing their hierarchy and adding text outlines and shadows. Moving an exposed Skin part from game code keeps its anchors. Use the shader tab for 2D materials and filters.

### Build a scrolling quest card

1. In **UI 布局**, add a Skin container. Select it under **添加到** and add a list. Enter one item per line, choose a row height and initial offset, then drag the list in **试玩**. With **发送 UI 事件**, tapping a row reports its zero-based index and text. For mixed controls, add a scroll container, set its content height and add children to it.
2. Drag a layer onto a panel, Skin container or scroll container in the same scene. Use **父容器** to return it to the root. Nest up to eight levels. A child's coordinates are relative to its parent's centre. Popups stay at the root. Duplicating a container copies its children. Layer groups only organise the editor.
3. Shift-, Ctrl- or ⌘-click siblings or turn on **多选**. Move, align or copy the selection together. Select at least three siblings for equal spacing. **吸附** snaps drags to an eight-pixel grid. Ctrl/⌘+Z undoes a gesture and Ctrl/⌘+Shift+Z redoes it. Save and reopen to verify the hierarchy, scroll range and text effects.

### Check the 7.6 display features

Select a widget you created and inspect **显示与层级**. Wing ships the standard Studio preset of Engine 7.7.0, which omits the optional `@egret/engine/display` entry. When the selected engine lacks this module, Wing shows a notice, saves your preferences and draws widgets in depth order. A higher depth draws in front. Move up and down to reorder siblings with the same depth.

With the display module, inspect the offscreen snapshot, bitmap cache hits and rebuilds, display events and actual ordering. The render texture shows a snapshot at mount time. Complex content may draw directly. Static buttons, progress bars and currency bars can test the backing art's pixels, allowing taps through transparent corners. Check the reported status, then tap the centre and a transparent corner in play mode.

### Make an event popup that opens in the game

1. In **UI 布局**, choose a live scene and drag **活动弹窗** onto the stage. Set the title, body and button text, choose **关闭弹窗** and enable **运行时默认隐藏**. Add a button, choose **打开弹窗** and select the popup by name. Use **试玩** to open and close it. The sample reward action changes the in-game coin balance.
2. Find controls in the display list. Use arrow keys to nudge and Ctrl/Cmd+D to duplicate. Align, dock to safe areas and copy styles in the inspector. Groups, locks, layer visibility and reusable components last for the current layout session. Saving writes controls and runtime properties to `layout.json`. Both 2D and 3D projects can edit their 2D interface.
3. Bind text to a state, save or tuning key and put `{value}` where the number belongs. Buttons can also switch scenes or send a UI event. Save, choose **前往源码**, review the `wing.onUiEvent` listener and choose where to insert it. Check inferred source locations. Give existing controls a stable ID with `wing.tag`. Some dynamic or transformed nodes are read-only.

### Choose motion for a new game

In the new-game window, open **更多设置（不选就由 AI 定）**, leave **主角怎么动** at **由 AI 定** and describe what the player should see. “Wave while running” calls for separate upper and lower body motion. An icon that pulses needs only a transform. A hand-drawn loop can use frames. A character with many moves, or one who changes clothes or expressions, suits **能换装、换表情**. A manual 2D choice takes priority over the brief. Specify Spine 4.3 explicitly to create a new Spine character; the window offers it as a choice only in Professional mode. Existing Spine characters keep their separate player. See the [runtime terms](../third-party/spine-core-4.3.13.LICENSE) before distribution. A native RSDK build with Spine needs a separate game entry.

- **2D.** For one playable lead called through `wing.slot2d`, the writer can put `"motion":"bones"` or `"motion":"static"` on the slot and request extra clips such as `"actions":["wave","jump"]`. Automatic binding uses a local, front-facing transparent humanoid PNG. Without artwork Wing can produce a replaceable sample figure. If the image cannot be bound, keep it and check the artwork in Retro. Automatic binding skips approved portraits, uploaded references and ambiguous leads. Read `.wing/studio/engine/bones.guide.json` and `types/egret7-wing.d.ts` before naming joints or assigning masks.
- **3D.** For a local GLB or glTF, check `.wing/studio/engine/models.guide.json` at edit start. It lists up to 16 slots, prioritising model links, and at most 64 names per model. Remote links count towards the limit and remain unknown. Check omitted counts. A skin can have no clips. Move a `wing.slot3d` actor for automatic locomotion. Call `wing.act` once for another action using its actual clip name. Use `idle` to clear a fall. A static model needs articulated movement or authored clips.
- **Animate a 3D stand-in.** In `wing.slot3d`, create the figure with `fallback`. Pass `clips` as an array or a function that takes the stand-in and returns its clips. While the model loads, Wing switches between idle and walk. Use `wing.act` for a single action. The loaded model then uses its own clips.
- **Check in play.** Start an action once. Review anticipation, contact, follow-through, foot drift and the loop seam at the gameplay camera. Compare frame times for one actor and a crowd on the target device. Preserve contact events and readable silhouettes when reducing distant detail. A clip list alone cannot establish playback or performance.

### Pose a character and use it in a scene

In **复古 → 骨骼动画**, choose **新建 / 导入**. Choose **单张原画** for a single front-facing, standing character on a transparent PNG. Keep the neck visible and the feet apart. When sleeves touch the torso or a tunic covers the hips, check the proposed boundaries. Drag the control points on the yellow lines along the inner edges of the arms. Move the centre handle of the dashed line to the hem. Choose **确认分界并检查关节**. Changing a boundary requires another confirmation. Drag the ten joint markers or nudge them with the arrow keys. Check the neck, shoulders and hips before creating the rig. Wing extends nearby texture under opaque overlapping parts. For crossed limbs, a long cloak or hidden detail, supply separate layers.

For a curved sleeve Wing adds handles along continuous edges. Select a point and use **增加折点** or **删除折点** to keep three to nine points per side. **预览切层** checks that the cut parts reconstruct the visible source, then shows the individual layers with hidden areas filled in. Select an image to enlarge it. Inspect the belt, elbow pads and cuffs. A correct rest pose can still hide a poor cut.

When a sleeve touches the body, choose **AI 检查分界** to see the exact review sheet and recipient. Only after confirmation does Wing send that sheet, source dimensions, placement and seam coordinates to the selected assistant. Local Codex can use an online model. Wing cuts the proposed lines again and verifies reconstruction locally. Compare both versions, accept or revert, then confirm the boundaries before creating a character. Neither preview writes to the project. Replay a gesture at game size to check shoulder and elbow motion.

In **复古 → 骨骼动画 → ＋ 新建 / 导入 → 生成角色**, local mode offers a human, western dragon, wolf or phoenix. Try “an ice phoenix with rainbow feathers” for a local study. A fire phoenix uses a warm palette. An empty prompt starts with a human. Manual selections persist when you edit the description. **设计龙骨角色** carries the description over from the art panel and keeps occupied slots intact.

Describe the subject, material and signature motion in one sentence, for example “Ice phoenix with rainbow wings, tail feathers folding in sequence during a dive, at least 30 bones.” Typing previews local art only. An explicit click on either AI option sends only the description to the selected model or CLI. Project files stay local.

- **AI 编导** uses an existing rig. Direct a phoenix’s feather count, sweep and palette or a western dragon’s lighting and accents. Both support wing motion and tempo. Wing draws and binds the layers locally and preserves the action set. The dragon has 14 bones. The directed phoenix has at least 58. For higher minimums use freehand.
- **AI 自由精绘** designs new silhouettes, joints and specific actions from scratch. Allow several minutes. It supports gradients, opacity, articulated feather fans and flexible tips. The limits are 64 layers and 80 bones including the root and tips. Wing can fill missing move, attack and hit clips. Names and bone counts catch only some structural errors. Rehearse the motion and check it during gameplay.

Try a single sentence in freehand mode, such as “A white fox carries a lantern and fans its three tails like flames as it runs.” Wing asks the model to plan the silhouette, pivots and named actions together. The preview separates **AI 编排** (authored clips) from **Wing 补齐** (local defaults). Watch the footfalls and the three tails. A move button alone tells you little about the gait.

Use **检查关节** to pause at large local offsets of hands, feet or claws. For a requested ground strike, rehearsal samples 25 poses in the attack and compares striking and supporting mesh bounds. The hint can miss contact problems due to part names, transparent padding or timing. Check contact, overlaps and recovery at game scale.

The preview reports local corrections for a single missing null parent, translations at most one source pixel over the limit and excessive eyelid compression. The same structural, animation and mesh checks apply. A translating flexible layer can extend with its own joint. These checks make no extra model call.

Use **大图与动作预演** to switch backgrounds, zoom, pause and scrub. Inspect the tips, strike and recovery. Phoenix and freehand designs can switch between HD and mobile textures. Wing re-rasterizes the same design locally, preserving its bones and actions. Estimated atlas memory counts width × height × 4 bytes across all pages, excluding driver overhead and other textures. The quick human preset offers a still preview only. Editing, cancellation and failed previews do not write the project. Confirm to save.

**用于场景** centers the example using the project dimensions. For Bones, `wing.slot2d('hero', { x: 225, y: 400, width: 306, height: 432, fitRig: 'contain' })` centers and fits the first idle pose at its original aspect ratio, using the declared bounds if idle is absent. Attack effects such as fire can extend outside the slot without rescaling the body. Existing calls retain height-based scaling.

You can also import a MotionForge folder or convert a DragonBones 5.x export. A folder normally contains `source/character.png` and either `parts/manifest.json` with the layer PNGs or `cut-plan.json`. Conversion takes skeleton JSON, atlas JSON and one PNG. It covers one armature with local transforms, a default skin and image attachments. Binary files, editor projects, nested rigs, constraints and mesh deformation are outside this importer. Keep the originals.

With WebGL preview, drag joints and mesh vertices, adjust weights, compare poses with onion skins and edit Bézier curves or event keys. Two-bone IK writes rotation keys. Create or duplicate an action, blend poses and bake the current pose, or retarget bone tracks and events from a compatible hierarchy. Attachments and meshes are edited on the default skin. Save the animation and preview a skin. Choose **用于场景** to review the TypeScript insertion, which applies the selected skin through `wing.setSkin`. Saving an animation leaves the default skin unchanged.

After saving, select a bone and choose **生成动作**. Give the new clip a name and a duration. Try a nod on the head or a jump on the root. The four local gestures work offline. **AI · 按描述编排** sends the description, duration, focus bone, character height and all bone names, parent links, local positions and rotations in the setup pose to the configured assistant. The artwork stays local. Preview, undo or edit the draft. **保存动画** writes it to the project.

```ts
// In setup, for a hero slot with a hit marker in its attack clip
const hero = wing.slot2d('hero', { x: 160, y: 200, width: 96, height: 128 })
const off = wing.onAnimationEvent(hero, event => {
  if (event.clip === 'attack' && event.name === 'hit') console.log(event.time)
})
wing.act(hero, 'attack')
```

Use `wing.setSkin(hero, name)` with a skin defined by the rig. Call `off()` to remove the listener. Each actor has its own clock. The game plays the named clip through its final key. Existing Spine 4.3 slots are read-only in Retro and keep their original game player.

For an Egret Bones character, use `wing.setAttachment(hero, slotName, key)` to override one part on this actor. Use the slot name in the skeleton and an attachment key defined for that slot. Pass `null` to hide it, or omit the key to return control to the animation. While loading, Wing keeps only the last choice per slot and returns `false`. Omit the key to clear that choice. The call returns `true` only when applied immediately.

### Reuse motion and animate a face

1. Save the source and target characters in different slots. On the target choose **动作重定向**. Check automatic matches, assign missing or ambiguous bones, then preview and save the new clip. Translation follows the character and limb proportions. Clips with slot, deformation or draw-order tracks cannot transfer.
2. Select a child bone on a moving chain and choose **物理跟随**. Adjust frequency, damping, inertia and the angle limit. Baking replaces that rotation track with editable keys. Duplicate the clip first to keep both versions. Playback needs no physics plug-in.
3. Open **面部表情**. Combine existing eye and mouth attachments with local bone offsets. Choose **添加表情** or **更新表情**, then **保存动画**. With definitions named `blink` and `smile`, use `wing.setExpression(hero, 'blink', 0.14)` for a timed blink, `wing.setExpression(hero, 'smile')` to hold a smile and `wing.setExpression(hero, null)` to release it. The underlying animation keeps playing. A flat portrait needs separate facial parts or bones for independent features.

### Direct a performance and hand off the character

1. Select a saved action and a bone. In **生成动作** choose **AI · 精修当前骨骼的旋转** and name the copy. Describe the anticipation, contact and recovery. The assistant also receives 13 samples of the selected rotation, warnings for that joint and numeric motion measurements with anonymous cue times. Event names and payloads stay local. The copy keeps the other tracks and events. Corrections are limited to ±45° per key on continuous tracks of 0.2–12 seconds. Wing samples at 60 Hz and keeps the original and correction key times, coalescing keys within one microsecond. Reducing intermediate samples allows up to 0.025° of error at those samples.
2. Choose **姿势 → 检查**. Select a warning to visit the affected joint and time. The check compares matching attachments against their setup winding, samples angular and position changes and flags collapsed or stretched triangles. It inspects up to 181 poses and shows at most 12 warnings. The report names the sampled skin. Without a skin named `default`, playback and saved-clip checks start with the first skin. A zero triangle count means that only speed was checked. Check foot contact, overlaps and the loop by eye. A mirror or a fast gesture can legitimately trigger a warning.
3. Use **用于场景** for TypeScript. Start from actual rig names. The example below assumes an idle clip, a wave and two named bones. The base clip owns events, attachments and deformation. Up to eight bone layers run before facial expressions and up to 32 ordered constraints. Skeleton Y points up. Angles are degrees and time is seconds.

```ts
const actor = wing.slot2d('hero', { x: 200, y: 350, width: 140, height: 210 });
wing.setAnimationState(actor, 'idle', { mix: 0.12 });
wing.setAnimationLayers(actor, [{ animation: 'wave', mask: ['arm'], weight: 0.8 }]);
wing.setBoneConstraints(actor, [{ type: 'spring', bone: 'sleeve', frequency: 3, damping: 0.65 }]);
```

Pass null to clear each override. A live spring follows parent rotation. Use baking for timeline edits. Compatible actors can share bounded exact-pose geometry. Hiding a parent skips drawing while clocks advance.

4. Save, then choose **导出角色包**. Extract the ZIP and open `preview.html` offline. It contains the saved snapshot. Keep `character.bones.json`, `character.atlas` and the PNG pages together. The manifest and SHA-256 checksums identify the files. Read `bones.guide.json` for individual calls using this character’s names. Replace the example project slot `hero` with the destination slot. A null example means the character lacks suitable data for that call. The bundled `runtime/egret-bones.mjs` provides the pose evaluator and animation clock without a Wing installation. Use the optional WebGL surface below or supply a renderer for the triangles. In another project choose **新建 / 导入 → 角色包** and select the ZIP. Wing validates the package and imports only character data and images. An empty animation set gets an editable idle clip. The archive limit is 48 MiB compressed and 80 MiB unpacked.

**Review the artwork and the motion.** Check the orange sleeve guides on front-facing characters. Drag uncertain points before binding. Round elbow and knee pads can help locate a joint. For layered art, inspect `qa.artwork.pivotCorrections` when several contact regions meet. Explicit pivots keep their positions.

**Read the beats.** Open the lamp keeper in Lanterns of the Five, select `attack` and inspect `arm`. Compare ignition at 0.24 seconds with the preceding 1/60 second. Replay Spark at game size and check when the rules apply damage. A marker can also cue a purely visual change. The check includes authored keys between regular samples and probes curved transitions within the same pose budget. A partial report can omit poses.

Use `GET /api/projects/:id/retro-rig?slotId=actor-keeper&view=review&clip=attack&bone=arm` with the editor project key. When available, `review.direction` tracks local rotation from the first pose. It measures the path and end gap of the farthest direct child pivot in the setup pose, or the joint itself for a leaf. Distances use a percentage of character height. A positive `followMs` means the child’s local turn peaks later. A held gesture can end away from its starting point.

For a saved action, **按画面精修** renders eight poses locally. The sheet gives priority to cue times and key poses. Cells can be unevenly spaced. The copy uses exactly the same times and camera. Check the sheet and the recipient before sending. Confirmation sends this image, the instruction, skeleton information, joint samples and warnings to the selected assistant. Local Codex can use an online model. OpenAI, Claude and Gemini require an image-capable model. Changes to the request or destination require a new preview. Toggle between the original and the copy at the same scale. Add the copy to the draft only if it improves the gesture. Saving is a separate step.

**Whole-body review**. Save a clip, open **生成动作** and choose **AI · 全身看图检查与局部修复**. A short note on intent is optional. Compare a flagged pose side by side or select **完整八帧** to see all findings. The selected joint need not be the problem joint. Wing picks eight poses across the rig, including reversals, sustained peaks and action cues. Review the exact sheet and recipient before sending. The assistant also receives projected joints, approximate opaque coverage by bone, editable key values, timing and sampled warnings. Source textures and event payloads stay local. A sharp turn or overlap can be intentional.

In **动作意图**, describe the performance, for example “wind up, hold the pose, then exaggerate the turn.” Wing checks timing suggestions against local motion on several joints. When the edited key and at least two other joints reverse together or enter and leave a hold together, Wing keeps the beat and shows the reason on the flagged frame. A brief snap against a much slower gesture can still be repaired, as can a separate contact or visibility issue. If all edits are withheld, inspect the saved pose directly. With mixed results, review **完整八帧** before adding the entire copy to the draft.

Findings point to a pose, time and joint for possible obstruction, separation, unsupported contact or rhythm problems. Only existing interior rotation or single-axis position keys can change, with small timing adjustments for rhythm. Adjacent curve handles follow the edit. Root, endpoints, event tracks, other actions and artwork stay intact. Wing samples the copy for speed and mesh warnings and compares it at the original times and scale. It can reduce a proposal by half or keep only the report. Check the motion between poses at game size before saving. A clean sheet cannot certify every instant or establish 3D contact from a 2D projection.

If a rig omits its height, Wing measures the selected skin in the bind pose for this review only. For dense motion it considers up to 8,192 eligible keys locally and shares up to 1,024 in short sequences with their original indices. An edit requires both adjacent keys in the confirmed data. Between two similar peaks, an isolated reverse snap may still be corrected on a coordinated beat if it is visible in the sheet, clear of an event and the change stays near the surrounding range without retiming.

**Game motion benchmark.** Run from the Wing directory with dependencies installed. Set `RESULTS` to an existing private directory outside the repository. Each run creates a new subdirectory. The first command needs only the Five Lanterns template. For the rest, set `GAMES` to a trusted [gallery checkout](https://github.com/cnedwin/PortedGamesEgret) and `WING_TEST_BROWSER_EXE` to a Chromium executable. The outfit extractor runs LoveElective locally in a fresh browser context. Other commands read assets as data.

```sh
node benchmarks/motion-games/run.mjs --out "$RESULTS/keeper"
node benchmarks/motion-games/run.mjs --games "$GAMES" --out "$RESULTS/actions"
node benchmarks/motion-games/wardrobe.mjs "$GAMES" "$RESULTS/outfits"
node benchmarks/motion-games/run.mjs --wardrobe "$RESULTS/outfits" --out "$RESULTS/poses"
```

Each action has an untouched control and a copy with one known rotation or attachment fault. The default `oracle` supplies the answer locally to check the repair path. For authorized live tests only, append `--mode codex --model gpt-6.3-astra --send-sheets` to a **run** command. This sends Wing's sheet, motion data and instructions via the signed-in Codex CLI and can incur usage charges. To regrade saved answers offline, use `--mode replay --replay PRIOR_DIRECTORY` with the same inputs and a fresh output directory. A changed input or model request fails replay.

In `graded.json`, check `alert` (originals flagged for review) separately from `edited` (originals with a changed draft). A control may contain a real issue. `detected` requires the expected kind, bone and time. `linked` also requires the right edit and a restored pose within 3° and 1% of height at 120 Hz, key times and events. Check `exact` separately and inspect residual differences in play. Results describe the selected 2D actions only.

**Playback.** Retro and the offline viewer can skin meshes on WebGL. The optional `runtime/skin-gl.mjs` in a new ZIP uses a dedicated canvas. Follow the example in `README.txt`. It supports up to 60 bones and four influences per vertex. Active mesh deforms, larger blends and meshes outside the buffer budget use CPU vertices with all weights. Mesh inspection can also request CPU positions. Pausing the offline viewer stops continuous drawing.

**Interrupt a fade.** Calling `player.play` again during a transition starts the next fade from the current local bone pose. The player keeps a single base snapshot. Live layers, expressions and constraints still apply once. A short or static action can reach its last key while the fade continues on game time. Continue calling `update` while displaying that pose. Only the destination clip supplies markers, attachments, color, draw order and mesh deformation. A joint with an active rotation limit follows its numeric interval. Other joints take the shortest turn. A continuous switch keeps spring lag. A hard cut (`mix: 0`) or explicit restart of the same action resets it. In games, `wing.act` still returns to automatic selection at clip completion. Use `wing.setAnimationState(actor, clip, { loop: false })` to hold the end.

When a game creates several `wing.slot2d` actors together using the same `.bones.json` URL, Wing reads the skeleton and atlas once for that synchronous batch and prepares one rig. Each actor keeps its own playback clock, expressions, attachment choices and texture leases. A later batch, a retry or a second update to the same slot reads fresh data. Spine assets keep their own loader.

In games, `wing.slot2d` continues to use Mesh2D. In crowded scenes, small background loops can reuse the previous mesh when the current indexed bounds match after adjustment and the projected vertex error stays within tolerance. The animation clock and markers continue. Zoom, fast motion or manual controls can restore full updates. No new game settings are needed.

Wing writes `.wing/studio/engine/bones.guide.json` beside the selected engine documentation when preparing a local 2D creation or edit. An edit includes names from up to eight readable rigs within a 64 KiB metadata budget. Use the local query below for other characters.

**For agents** run `node tools/egret-guide.mjs --card wing-bones` from the repository. The local editor exposes a JSON reference with examples at `GET /api/bones/guide`. With the editor project key in the request header, use `GET /api/projects/:id/retro-rig?slotId=hero&view=guide` for names, durations, markers and calls adapted to the selected slot in `examples`, or `&view=review&clip=idle` for a saved clip report. Keep keys out of prompts. Check the installed declarations before using these methods. The character format is Egret Bones 1. Legacy Spine files remain read-only.

### Work in TypeScript

When you open an external folder from the project hub, Wing creates a sample only in an empty folder. It preserves an existing `game.mjs`. If the only entry is `src/main.ts`, Wing checks it and adds a startup bridge. If a folder contains files but neither entry, check that you have selected the project root.

In a multi-module source ZIP, `index.html` loads the compiled `wing-web.mjs` from the time of export. Open the extracted project in Wing to run `game.mjs`, including custom startup code and imports of `src/main.ts`. Export again to include later edits in the standalone website.

The Professional and Retro editors share **工程代码**. Filter by name or project-relative path. Use the refresh button after adding files outside Wing. A read-only file opens in a separate viewer. Press Escape to return to your selection and unsaved work. The viewer can copy text and cannot save it. If an earlier version kept game and test drafts together, restore the game modules and copy the read-only drafts before the seven-day recovery period expires. The Professional editor keeps project settings and documents separate from the code tree.

- Edit ordinary `src/**/*.ts` modules. Test files, declarations, tool scripts outside `src/`, JavaScript helpers and shader sources are available for reference. After conversion, edit `src/main.ts` for the entry point. The generated `game.mjs` bridge is read-only. A single-file game's original `game.mjs` remains editable in Professional mode.
- The tree lists project code, including files outside the running game's import graph. It skips private and hidden paths, dependencies, packaged engine types, asset directories, backups, generated output, nested projects and linked files. Files over 4 MiB appear with an explanation and require an external editor. Extra file formats in the viewer do not add support for running them.
- F2 and module moves check visible non-declaration `.ts` files, including tests. If a change would touch a read-only file, Wing names it and stops the whole operation. Reload the project to edit a newly discovered module. Review JavaScript, TSX and declarations separately. Source exports retain runtime dependencies and local type declarations under `src/vendor/` and `src/third_party/`. Modular game revisions also retain the runtime dependencies. A rollback stops if a recorded library has changed.

- In **源代码**, filter, create or move TypeScript modules under `src/`. Wing converts older single-file projects in a new copy. Type `game.`, `wing.` or `wing.ui.` to see members and press Tab to complete. F12 opens a definition, Shift+F12 finds references and F2 renames a symbol. Ctrl/Cmd+I shows type information and Ctrl/Cmd+Shift+Space shows parameters. These actions are also in **导航**.
- Pausing after an edit compiles the draft. The new player takes over only after startup succeeds. You can carry `wing.save` data across restarts. Other in-memory variables start fresh. **监视** shows the scene, frame rate and reported state. Click a line number to set a temporary breakpoint before a standalone statement. Open browser developer tools to inspect locals and the call stack.
- The local TypeScript 7 service starts on demand and accepts up to 1,200 modules totaling 16 MiB. Click a diagnostic to navigate. The list shows up to 160 issues. Type warnings allow playtesting. Syntax and module resolution failures keep the previous player. The limits are 4 MiB per module, 12 MiB per preview request and 8 retained previews totaling 32 MiB.
- Ctrl/Cmd+S formats and saves changed files together. Review relative imports after a rename. If another window changes a file, keep a copy of your edits before reloading from disk. Unsaved source is temporarily stored in this browser. After a refresh, reopen the same project at the same address to recover it. Wing removes records older than seven days when you reopen that project. A different port, cleared storage or insufficient space can prevent recovery.

**You initiate AI assistance.** By default **AI 换设计**, **AI 调姿势** and **AI 改选区** send the selection and request to your configured model. **检查发送范围** lets you include scene colors, a cropped control image, neighboring keys or diagnostics. Images require a compatible model connection. Compare the change or preview a pose before applying it to the draft and saving. **AI 对话** takes the selection summary to Professional mode for confirmation before sending.

Run `npm run build` and `npm run verify:retro` from Wing to check template copies, cross-file edits, failure recovery and draft restoration. The check uses a temporary workspace and simulated AI replies. Set `WING_TEST_BROWSER_EXE` to select a Chromium browser.

---

### Try a level change in a copy

Copy a template from the project hub and check the stage title and destination folder. Two folders can contain projects with the same name. Check the scene and assets after switching. If an older window reports a workspace change, keep your draft and reopen the intended project.

1. Change one enemy's health in the table editor and keep its row ID. Reopen the level and count the hits it takes to defeat the enemy. Other tables defined only in code continue to use their code defaults.
2. Open **美术与音效**. Wing groups `walk01.png` and `walk02.png` into a looping animation by default. Clear **将同名前缀且编号连续的图片合并为动画** to keep them separate. To replace an existing character, use **本地上传** on its slot.
3. In Retro, keep a button's artwork, label and focus ring under the same button. Resize the window, switch languages and tap the old position before trying the new one. Leave and return twice. One key press should still trigger just one action.
4. Open the single HTML file offline and check the animation, props and music after changing scenes. Keep a source ZIP for future editing. If two publishing windows change the same field, keep the unsaved text and reload the current values before choosing what to keep.

## Import an Egret 5 project

**更多 → 导入白鹭 5 项目**, also a tab of the window for a new game, brings a game made with Egret 5 into Wing as an Egret 7 project.

1. **Choose the folder** that holds `egretProperties.json`. Before anything runs, Wing says which game it found, what is missing and what to do about it.
2. **Wing studies the original.** It reads the sources, and plays the old game by itself in a headless browser that reaches no network, keeping a picture of each screen. You see how far it is and can stop it. The next start goes on from what is done, and plays the old game again only if its files changed.
3. **Wing makes the project.** Pictures, sounds, skins, skeletons, tables and texts are converted. `design.md` says what is left to write, `design/ledger.json` lists everything the old code does, and `design/original` keeps the old code and the pictures for reference. The project opens, runs, can be changed and exported. It shows a gallery of the converted screens until the game's logic is written.
4. **交给 Agent 重写** has the agent chosen in AI Center write that logic anew, by the guide of Egret Migrate in `design/how.md`. After each round Wing checks the types, runs the tests, exports the game, plays the old and the new game with the same steps, compares them screen by screen, and gives the agent what it found. You see the ledger fill up and the pictures side by side. You can also write the game yourself, and choose **和原作对照一次** whenever you want to know how it stands.

Wing calls a game finished only when every entry of the ledger is settled, no type error or failing test is left, and the comparison finds nothing a player would notice, in the window of the study, in a longer one and on a phone's sharp screen. Whatever differs on purpose needs a reason, which the report lists for you to read. Until then it says how many entries are open and how many screens differ, and lists the entries whose place it cannot find in the new game. A finished game that you change, or whose ledger you change, has to be compared again.

What to know before you begin:

- **A browser.** Playing and comparing need Edge, Chrome or Chromium. Without one Wing can still make the project from the sources, and take the pictures later.
- **The engine of the old game.** The original can be played with Egret 5.1.0 or later. If the project holds no engine modules, or older ones, choose the folder of a newer Egret 5 engine when Wing asks for it. Projects of Egret 4 and earlier, and published games without sources, cannot be imported.
- **Downloads.** On first import, an installed copy of Wing downloads `@egret/migrate@1.7.1` and TypeScript 5.9.3 from npm, checks their SHA-512 digests and caches them for offline use. If a lightweight update retained an older engine, Wing also downloads Engine 7.7.0 unless it is already cached. A built checkout can use the repository’s migration tool.
- **Agent rounds.** A rewrite uses your own agent and its quota. A small game may take a few rounds and a large one many. Two rounds in a row without progress end it, and so does **停止**. The agent reads the project, with the old code in `design/original`, and sends what it reads to its own service, as in any other game.
- **Not brought over.** Third-party libraries and servers behind the old game are named in `design.md` and need a decision from you.
- **Your files.** The old project is read and never changed, its code runs only in that browser, and Wing uploads nothing. Pictures and reports are kept in `imports/` in Wing's home until you take the import off the list. The new project stays.

---

## From a brief to a playable scene

Describe the game in a sentence or two and attach pictures if you have some. With **开工前先给我看一页说明** on, an AI first writes one page: what the game is, a key question if needed (up to two on a page), what it decided for you, what you can play first, and a few pictures to choose the look from. The build starts when you choose **就按这个做**. Turn the switch off to build at once. Everything else is folded under **更多设置（不选就由 AI 定）**, such as how the main character moves and how much is built (**先做第一版给我试** or **一次做完**). You can close the dialog or write another idea while the AI works. The top bar indicates when a page is ready. With browser storage available, Wing remembers up to 20 recent ideas on this computer. The server keeps the ten newest drafts and spares older ones still in progress. Reattach any unsent pictures after reloading. **分步创作** lets you settle the art, the characters, the play and the music yourself. Wing builds the first version and stops, unless you chose **一次做完**. Play it, then ask for the next step from the roadmap, above the input box or in the health check, with whatever you want changed. A build that broke off after some steps were finished offers **继续这次制作**. Open the draft during a studio build. The stage distinguishes loading from receiving your first input. An input alone cannot tell you whether the game responded. Finish the loaded round before switching to a completed build. Draft saves are temporary.

- The current brief takes priority over earlier art preferences. Automatic Codex selection can request Ultra for creative turns when the selected model advertises it. Explicit phase choices in AI Center take precedence. An unconfirmed request is labelled in the work report. Studio agents read detailed art and implementation guides by task.
- In a supported scene, choose **复看 5s** for immediate playback. To save a moment, press **Alt+Space** and choose **封存进灵感盒**. The arena in Echoes Beneath Ice and the race in Kitewake can restore a rule checkpoint and apply recorded actions at fixed steps. Return to the recorded scene to replay. The result compares rule state at the end. Effects, audio and pixels can differ. **清除回放** clears the local clips for that project and keeps notes and pictures. At most four clips are kept per project.
- Compare compatible revisions side by side. Wing checks the current asset bytes, layout, tables and slots against a saved fingerprint. Changed or unverifiable inputs block a new comparison. Older snapshots without fingerprints can show current resources for reference only. History uses separate browser storage and restricts networking and payment requests. Use trusted projects. This isolation does not secure hostile code.
- For declared studio PNG slots, Wing can prepare a separate display copy of a non-interlaced RGB/RGBA8 source with one pre-image [C2PA manifest](https://spec.c2pa.org/specifications/specifications/2.3/specs/_attachments/C2PA_Specification.pdf) chunk (`caBX`). Keep the original for its credentials. The display copy carries no credential claim. Preview and HTML or source ZIP export also handle local PNGs named directly by `game.image` or `game.browser.loadTexture` with an older engine. Keep these PNGs under `assets/`. For a single-file export use a complete literal path such as `'assets/art/sky.png'` or declare a slot for dynamic choices. Before deriving a display copy for direct loading, Wing checks every chunk's CRC and applies the 8 MiB and 1,024 chunk limits to the original. A regular preview fetch and the source ZIP keep the original bytes.
- For 3D review, inspect the actual shot. A loaded model may be outside the frame. An anchor inside it may still be occluded. Exposure hints and paired shots help locate problems. They cannot judge the art direction.
- After keeping the same change in two distinct games of a genre through explicit comparisons, open **玩法基因 → 提炼** to opt into an optional check for future games. Only fixed check text is offered to the agent. A rejection withdraws it. Switch the option off to stop reuse.

### Comparing two studio runs

In a repository checkout, run [studio-benchmark.mjs](scripts/studio-benchmark.mjs) twice in **separate, fresh output directories**. The benchmark replaces its output home. Use the same briefs, options and `--studio-agents settings.json`. The settings file maps an agent to `plan`, `build`, `fix` and `review`, each with `model` and `effort`. Keep credentials out of it. Set `--autoplay 12` in both benchmark runs to set a 12-second final autoplay budget (default 20). End screens and checks may add time. To compare them, run

```sh
node Wing/scripts/compare-studio.mjs --a run1 --b run2 --briefs-a briefs.json --briefs-b briefs.json --autoplay-a 12 --autoplay-b 12 --out comparison
```

Give reviewers only `review.html` after checking that the briefs and images can be shared. Keep `private-key.json` separate until votes are in. It records whether the model receipts and declared budgets could be checked. Matched settings do not imply identical computation. Screenshots at the same test step can differ in timing. Verify controls and game feel by playing both versions.

To compare ways of making single 3D models, such as Wing's modelling kit and geometry of the agent's own, use [model-benchmark.mjs](scripts/model-benchmark.mjs): it measures each model, puts the pictures on a page that does not say which is which, and joins the ratings with the numbers. The [method](../knowledge-base/en/docs/model-benchmark.md) says what it cannot tell.

## Theater capabilities

### 1. Project Hub & Copy-on-Write Template Isolation (P0-1)
- **Read-Only Official Showcase Templates**: All 12 built-in 2D, 3D, and portrait showcase games are protected by Copy-on-Write isolation. Any edit or click on **Fork to My Project** automatically clones an independent copy into your personal workspace without ever mutating the original template.
- **Custom Disk Workspaces & Local Folder Mount**: Pick any drive or folder (such as `D:\MyGames`) via native OS folder dialogs or mount existing game directories directly, with automatic ZIP snapshot backups in `.wing/backups/`.

- **Builds in view**: A studio build of a whole game takes hours. The workbench shows its stage and step, the steps of the plan, how long the rest may take at the pace so far, and the agent with its model and effort; the build is still there after a reload, and it can be stopped, leaving the game as it was.
- **A game's health**: The 体检 tab shows readiness item by item, the last playtest on a phone, the reviewer's issues and the re-check, the rule tests, what the stores need and players' data; what is missing can be handed to the AI in one request. Each card of the project hub says how far its game is.
- **Recycle bin**: A deleted project waits 30 days with its snapshots, after a confirmation, and can be restored from the hub.

### Browse a large asset list

Open **美术与音效**. With more than four slots, filter by category or search by name, ID or prompt. For example, enter `sfx-select` in **五行照夜** to find the sound for selecting a card. Wing remembers the chosen provider while you filter or scroll in the same project. Each generation button shows when its own request is in progress.

Wing loads pictures and animation previews near the visible cards. Scrolling away releases the previews and stops any sample audio. A focused form stays available. Expand the latest 3D model review to see its picture. While the asset tab is open, the studio takes fewer automatic timeline pictures and sends fewer performance updates. Leaving the tab restores the usual frequency. The game clock, recorded inputs and exported game keep their normal behavior.

### Check a decision in play

Give the Director a short idea. In a new studio plan, look under **验收** in `design.md` for the choice before input (【起手】), the first response (【回应】) and the consequence for the next move (【余韵】). Edit any assumption there. An unmarked older project still opens. These notes tell a builder and an independent reviewer what to look for. They never certify the result. Capture the instant after an action. Check whether a prompt still asks for a repeat or a score hides the next target.

For 2D vector art, preview the busiest frame as well as the opening and a restart. Repeated shapes and curved outlines can dominate a frame even when drawn once. If the browser reports `FRAME_BUDGET_EXCEEDED`, check counts before simplifying. If it reports `Geometry preparation budget`, check complex paths and clipping even below the triangle limit. Isolate one layer, keep the hero and controls readable, then restore the full scene and replay on the same backend.

When an independent review leads to another build, the recheck can include up to two earlier pictures among eight images. Current play, motion and phone evidence take priority. A matching scene alone cannot establish a pose change. Wing distinguishes that reference from a picture with the same sampled camera and tick. A phone-sized browser image cannot establish device speed or player preference.

### Shape and check a 3D model

Start in the Director with one playable moment. Describe the subject, its silhouette in motion, the camera distance, the materials and what the player should see first. Ask the Agent to check the game at that distance, then inspect the sides and back. The Agent builds models in code: kit parts for scenery and props, a distance field for creatures and soft forms, its own geometry for a hero seen close, or all three in one model. It can look at each model by itself while it works. A request such as “make the hero finer” or “make the carriage more realistic” is enough: Wing hands the Agent its modeling guide with it. For more detail, say that a model is the hero, or give a number of triangles. An external modeling service is optional. An untouched older kit can upgrade automatically. A customized copy stays in the game and the Agent receives the newer kit beside it for reference.

To shorten the start of a game, the Agent can save a model as a `.glb` file. Players download only the file. The code it was made from stays in the project, and when that code changes Wing asks the Agent to export the model again.

For a single asset, open **美术与音效**, find a 3D slot and choose **Agent 建模 → 生成预览**. Wing sends the slot label, description and modeling instructions to the selected Codex, Claude Code or configured text model. The instructions include a triangle target based on the slot’s budget or role, with a default of 3,000. A local CLI uses the studio's build settings. In AI Center, an explicit Codex effort overrides the global preference. Choose the model and effort for each phase or copy the build choices to editing and review. For independent modeling, Codex ignores personal configuration. Empty fields use CLI defaults. Higher settings may take longer and use more quota. The preview lists what Wing requested. The temporary session may differ from an interactive desktop run. With Microsoft Edge or Google Chrome on the machine, the model answers with a short piece of code that builds the asset. Wing runs it in a sealed browser page with no network, storage or files, exports a GLB and reopens it to check the mesh. If time allows and the same model is still selected, Wing sends the first draft’s measurements back for one review. Models that accept pictures can also see the draft from four angles. Without such a browser, or when two answers in a row make no model, the model fills in a list of parts instead, and Wing builds the GLB from those. The panel says which way was used, and displays the actual mesh in WebGL2. Drag or use the arrow keys to rotate the model. Press Home to reset the view, or choose the front, side, back or top. Inspect the outline, joints, highlights and colors from several angles. The preview shows a still pose and lists any animation clips in the draft. Choose **停止生成** to stop generation and keep your input and the previous preview.

For a small adjustment, enter a request such as “make just the lantern glass amber” and choose **局部精修**. Wing sends the current draft’s code or part parameters, your first description, your earlier changes and the new request to the selected model. If an answer cannot be used, Wing returns it once to the same model with the reason. If that fails too, the draft stays as it was. A draft made from code can change in any way, its structure included; one made from parts can change up to 16 existing parts in a pass. With local Codex, **按四视图精修** also sends one image of the draft from four angles. Leave the field empty for a check of silhouettes, joins and materials. Use **局部精修** for a text-only request. Wing still reopens and checks the revised GLB without rendering another four views for review. **回到上一稿** restores the preceding preview if its token is still valid. Use **重新生成** to start over from the description. Wing keeps the code of an applied model in the project’s `.wing/` folder, outside the game and its exports: open **Agent 建模** on that slot again and a change starts from it.

**应用此模型** installs those same bytes. The first application to a template creates a personal copy. If a save fails in a personal project, retry while the draft is valid and the slot is unchanged. An edited slot invalidates a pending draft. Use **撤销本次建模** in the same session to recover the preceding slot within 20 minutes, while the slot is unchanged and its undo record is retained. The replacement does not inherit the previous model’s rig or animation clips. Use the Director to refine an articulated code model, or choose a service that supports rigging. A submitted service task with a saved provider and ID can use **继续取回** to retrieve the existing static model without placing a new order or starting rigging.

With a key for a 3D service such as Tripo, Meshy, Tencent Hunyuan 3D or Rodin, Wing says after a build which slots the service could make. It makes one only when you click **生成 3D 模型** on that slot, and that uses your credits there. To have Wing make up to eight models by itself after each build or edit, turn on **自动生成 3D 模型** under the 3D route in AI Center. It is off until you do.

For a close-up, shape the large masses first. Use bevels to catch highlights, vary material roughness and place fine details around the focal point. Give the subject a light from the side, a softer sky fill and a restrained rim. Check that the player can still read the subject with the extra light and shadows off. The preview has its own lights. Set the scene's lights in the game.

A final 3D playtest can add a separate high-quality composition picture to the ordinary gameplay and phone views. Review actual device performance separately. When cloud models arrive after a build, the art panel reports which requested slots loaded across the capture. Inspect the picture to judge what is in frame. A missing picture remains unverified.

### Edit the numbers a game uses

Open **手感与配表 → 数值配表**. Search a sheet for a character, row id or field. Open **多行对照** and choose a numeric column to compare current values with the draft. For example, exclude the boss, reduce enemy health by 10% and check the range and average. The percentage applies to the draft, including previous edits. An invalid value blocks saving. Undo an individual change or discard the draft.

**Agent suggestions are optional.** Describe one goal, for example “Lower health in the first two encounters and leave the boss alone.” The selected Codex, Claude Code or configured model receives the request, sheet name and up to 100 selected numeric cells with identifying labels and limits. Review the proposed numbers, tick the ones to adopt and inspect the full draft. This uses the current model configuration and may incur model charges. You can also edit entirely by hand.

**保存并重启预览** writes `tables.json` and starts a new run, including on connected preview pages for that same project. The first save from a built-in template creates a personal copy. Share that copy separately. Drafts stay in memory per project while Wing is open. Exports take the saved values. If another writer changed the file, keep a note of your proposed changes before discarding and reloading. A code-only studio edit leaves a newer table in place.

A game can use `wing.table('enemies', [])` at setup to read the rows below. A bare array also works. Optional `columns` describe top-level fields. Give a unit, the effect on play and only the limits the rules enforce. Use `readOnly: true` for information such as the recording tempo of a pre-rendered score. The editor protects ids and read-only columns. Add `"onlyWhen": { "kind": "attack" }` to an attack column to exclude other kinds from manual edits, scaling and suggestions. A list of allowed values matches any one of them. Use strings for large identifiers. A cross-sheet name link only identifies a matching id. Check actual rules before changing relationships.

```json
{
  "enemies": {
    "label": "敌人",
    "columns": {
      "hp": {
        "label": "开局生命",
        "unit": "点",
        "description": "决定开局时可承受的伤害",
        "min": 1,
        "step": 1
      }
    },
    "rows": [
      { "id": "scout", "zh": "斥候", "hp": 50 },
      { "id": "guard", "zh": "守卫", "hp": 100 }
    ]
  }
}
```

A new sheet has an effect only if the game reads it. For the example, use the row's `hp` to initialize health, change 50 to 45, restart, verify that the scout starts at 45 and the guard stays at 100, then repeat on an export. Ask the coding agent to add this check to the project's rule tests. A change to a recording's metadata cannot change the audio file.

### Write and tune 2D shaders

Hit flashes, shine, dissolving, water, shields, distortion and outlines are written as 2D shaders, one file each: `src/shaders/<name>.ts` with one `export const <name> = createShader2D({ ... })` from `@egret/engine/shader2d`. [Custom 2D shaders](../knowledge-base/en/docs/custom-shaders-2d.md) describes the language, and [2D shader effects](../knowledge-base/en/docs/shader-effects-2d.md) the thirteen finished effects that come with Wing.

- **Ask for it.** Name the effect in a request, such as "flash enemies white when hit". The Agent starts from the nearest finished effect. Wing checks every shader when the Agent is done and gives it the mistakes to repair, with file, line and column.
- **Pick or write one yourself.** The Effects tab of the simple and professional modes, and **Materials and shaders** in the retro mode, list the shaders of the game and the finished effects. Add one, then choose an object on the stage or drop the card on it. The simple mode shows sliders and no code. The other two add the editor, the list of mistakes and the result for each platform. A mistake is sent to the AI only when you press the button. An object without a name of its own is known by the order it appears in: after a change to the game it may need its shader again. A game pinned to an engine before 7.5.0 plays as before, and the tab asks for a newer engine.
- **See a change at once.** The stage swaps the functions of a shader while the game runs on. You can save while Wing checks or compiles the shader. If the code has an error, the stage keeps the last working picture and the editor points to the line. If you add or rename a parameter or texture in a shader in use, or change `reach` or `grid`, the stage restarts once it confirms the saved change. On a computer that draws slowly, such as one without a graphics card, the preview rests while the panel waits for an answer, so that the answer comes sooner. It goes on by itself, or as soon as you touch the game.
- **Tune without editing.** Values set in Wing are saved in `src/shaders/params.json` beside the source, which is never rewritten. Preview and every export use them. Values that the game itself sets while it runs come after them.
- **Finished games.** An export translates the shaders and stores the results: GLSL and WGSL for a page, GLSL for WeChat, Douyin, Android and HarmonyOS, WGSL for computers and Metal for iOS. The game then holds no translator and does not wait for one. A shader whose options only the running game knows, `CustomFilter`, `compileShader2D` and `replaceSource` keep the translator, about 27 KB after gzip. A declaration that the engine refuses stops the export and names its file, line and column. A mistake inside a shader function does not: the object is drawn as if it had no shader, so look at the list of mistakes before an export.
- **Mini games.** Custom shaders need WebGL 2, as the engine itself does. On a phone without it the game tells the player so in a window of WeChat or Douyin. When a graphics driver refuses one shader, the object is drawn without it and the game goes on.
- **From another AI tool.** `wing_check_shader` of `egret-wing mcp` returns the diagnostics of a game's shaders or of a draft. `wing_preview_shader` draws one at fixed moments and returns the picture with numbers; `sweep` takes a parameter from its smallest to its largest value.

### 2. Modular TypeScript Engineering & Surgical Diff Patching (P0-2)
- **Four-Directory Modular Scaffolding**: Automatically structures projects into `src/scenes/stage.scene.ts`, `src/entities/actors.ts`, `src/ui/hud.ts`, `src/systems/gameplay.ts`, and `src/main.ts`, complete with `tsconfig.json` and `types/egret7-wing.d.ts`.
- **2ms Live TS Transpilation & Surgical Diffs**: Server-side TypeScript transpilation and syntax validation gate keep live iteration fast while AI edits patch only relevant modules without disturbing unrelated systems or `@pinned` feel parameters.

### 3. Local Drag-and-Drop Assets, Spine 4.x & Pre-Baked PNG Atlas (P0-3)
- **Drag-and-Drop Asset Import**: Drop `.png`, `.webp`, `.jpg`, `.mp3`, `.wav`, or **Spine 4.x (`.json` + `.atlas` + `.png`)** bundles directly onto the stage or asset dock for instant zero-restart hot-mounting.
- **MotionForge and Egret Bones** use the same artwork and motion pipeline for the editor and the game. New 2D rigs use `egret.bones/1`, the built-in evaluator and `Mesh2D`. A game using only these rigs ships without Spine Core. Projects using Spine 4.3 keep the optional Spine Core 4.3.13 path and its licence conditions. See the [workflow and limits](../knowledge-base/en/docs/motionforge.md#egret-wing).
- **Texture export.** The WeChat export converts referenced SVG sprites to PNG and keeps packaged files separate from game sources.

### 4. Lightweight 2D Game UI Prefabs & Mini-Game Safe-Area Anchors (P1-4)
- **Visual UI Prefab Assembler**: Pause the stage and switch to **UI Prefab Mode** to place `currency-bar`, `hp-bar`, `scale9-btn` (with live red-dot notification badges), and `popup-panel` (2x3 inventory/reward modal).
- **Notch & WeChat Capsule Safe-Area Guide**: Toggle the live overlay showing notch boundaries and WeChat's top-right `87x32` native capsule button, with 7 safe-area anchor presets (`top-left-safe`, `top-right-capsule-safe`, `bottom-right-safe`, `center`, etc.).

### 5. Test a WeChat Mini Game

Open **发布与测试 → 微信小游戏**. Use your own saved project or a trusted template. The test runs game code locally.

1. **Check the layout** with **试玩与安全区**. Play the Web game in a phone or tablet viewport. Rotate, test the capsule overlay and pause or restart. Switching size reloads the game. Page storage for this preview is separate from the main stage. Dimensions and safe areas are illustrative. The LAN QR code also opens the Web game.
2. **Check the export** with **本地预检**. No AppID or WeChat installation is needed. Wing packages the selected engine and runs `game.js` with a simulated `wx` host. Inspect startup, asset loading, touch and drawing diagnostics. Expand the report to see the largest files. Main and subpackage counts reflect uncompressed files, separate from ZIP size. A passing simulation cannot establish GPU output, upload size or device compatibility.
3. **Test in WeChat** with **生成 / 刷新目录** or **用微信开发者工具打开**. Both run the check first. Import the resulting folder into [WeChat DevTools](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html) or enable its service port for CLI access. If detection fails or the CLI times out, use the folder path. To scan a WeChat preview, save the game's authorized AppID in the release panel, refresh, compile and choose Preview in DevTools. Opening a folder does not upload a development version.
4. **Iterate** by editing the Wing source and refreshing the same folder. Keep local settings in `project.private.config.json`. Wing regenerates `project.config.json`. Move aside older unmarked builds or modified generated files before retrying. A failed check leaves the last working folder intact.

With Wing running, these commands from `Wing/` use the same local service and return JSON. Substitute a project ID from the first command. Add `--port=4777` with your port when necessary.

```sh
node bin/wing-wechat.mjs --list
node bin/wing-wechat.mjs five-lanterns
node bin/wing-wechat.mjs five-lanterns --build
node bin/wing-wechat.mjs five-lanterns --open
```

The default only checks. `--build` refreshes the folder and `--open` also asks DevTools to open it. A failed check or unconfirmed open exits nonzero. A successful open confirms only that the CLI accepted the request. Review the actual package in DevTools and on a phone before release.

**Start from a Web or native game.** In Wing, choose the trusted source project that contains the gameplay, assets and entry point. The exporter needs the source. It cannot translate an APK, an iOS binary or a native SDK into JavaScript. An agent can call `wing_prepare_wechat` with `{"projectId":"five-lanterns"}`, review the results and call it again with `"build":true`. This prepares a local folder only. Follow file and line hints for DOM controls, native calls and network dependencies. Check computed URLs, dynamic asset names, account permissions, privacy and server domains yourself.

- Wing selects the game's engine, converts referenced SVG and static WebP pictures to PNG in the export, and rewrites resource references. Static WebP needs a local Chromium browser. Animated images require an explicit conversion decision. Identical standalone media can share a file. Originals stay in the project.
- The [WeChat package guide](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html) and [subpackage guide](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html) inform the extension check and warnings at 4 MiB for the main package, 4 MiB per independent package and 30 MiB overall. Wing lowers the exported script copies to ES2018 syntax for preview validation, preserving engine versions and notices. Wing reports raw sizes. Verify the compiled result and account limits in DevTools. The workflow also draws on the published [Cocos Creator WeChat workflow](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-wechatgame.html) and [resource grouping](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/subpackage.html).
- The WeChat target fits the screen below the capsule and maps touches to the same rectangle. It connects storage, hide/show, input cancellation, sharing and short vibration where available. Verify platform-specific rendering, sound, performance and lifecycle on a device. Without a rewarded ad unit, the local fallback grants the reward. Check this before distribution.
- **Reach a server.** In a WeChat or Douyin mini-game, `fetch` sends and receives and a `WebSocket` stays open as in a page. Register each server first on the platform's console, as a request domain and as a socket domain. The README of the export lists those that the code names. Only `https:` and `wss:` are possible. Requests carry no cookies, and WeChat has no `PATCH`. The check does not connect to a network, so try this on a device.
- **Fill the whole window.** Give `wingPlay` the option `wholeWindow: true` and a 2D game takes the whole window of a WeChat or Douyin mini-game by its own `fit`, as in a page, and follows the window when it changes size or turns. With `fit: 'expand'` or one of the four `fixed` fits, the picture and the touches reach every edge. Keep what matters inside `game.safe`, which clears the notch, the home bar and the capsule. In a window wider than tall it leaves out either all that is above the lower edge of the capsule, or all that is beyond its left edge and as much on the other side, whichever leaves more of the window. Without a `fit`, or with `'contain'`, the game keeps the shape of its design in the middle of the window, where the capsule can cover a corner of it. A game that starts before its window has turned the way the package asks waits up to a second for that. The picture has as many pixels as it covers on the screen, up to four for each unit of the design and about 5.6 million in all, with room for a second design given as `portrait`. It keeps that density until the game is started again. In a window that changes size later it can look softer, and a window that becomes much longer or wider, as when a phone is folded, can have bars. The option makes no difference in a page, a single-file page, a desktop app or a native package, and a 3D game is shown clear of the capsule as before. The web trial in the publish panel is a page too: in landscape the capsule drawn there covers a corner of `game.safe`, which the real one does not in the exported game.
- **Motion and location.** A game uses `deviceorientation`, `devicemotion` and `navigator.geolocation` as in a page. The export connects them to the accelerometer, the gyroscope and the location of WeChat or Douyin, and a game that uses none of them gets nothing more in its package. The three angles are computed from the accelerometer and the gyroscope, and not taken from the platform. `alpha` counts from the moment that the game begins to listen, and not from north. The `game.json` of a game that reads the location says under `permission` what for, and has `requiredPrivateInfos` for WeChat as well. The words are those of `locationPurpose` in `wing.project.json`. Without them, or with more than 30 characters, the export has a general sentence in Chinese. `watchPosition` gives a new place about every 30 seconds. Before release, write these uses into the privacy guide in the console of the platform and enable its location interface, without which there is no place. This was checked with simulated `wx` and `tt` interfaces, and not yet on a phone. Compare the signs of the angles and of the acceleration on an Android phone and on an iPhone before release.
- **Names of a page.** WeChat and Douyin on a phone have no `Path2D`, `new ImageData(...)`, `HTMLAudioElement`, `TextEncoder`, `TextDecoder`, `atob` and `btoa`, or have them in some versions only. Their developer tools run in a browser and do not always show it. The export brings along the ones that a game uses, and leaves the platform what it has itself. The `fill`, `stroke`, `clip`, `isPointInPath` and `isPointInStroke` of a pen take a `Path2D` as in a page, also one that is written in SVG. Such a canvas has one path at a time, so drawing a `Path2D` ends the path that was begun with `beginPath`.

**Show a ranking of friends.** WeChat and Douyin have it drawn by a small program beside the game, the open data domain, which alone may read what friends have scored. Keep that program in `minigame/openDataContext/` of the project, with `index.js` as its entry. Both exports then hold it at the root of the package, count it in the main package and name it in `game.json`, and previews, uploads and checks have it too. They take its scripts, JSON files and pictures; notes and other files stay in the project. What a platform does not run, such as a syntax error, `window` or `wx.request`, stops the export with the file and the line. The sandbox runs the program with friends and scores that it makes up, sends it messages and tells of its errors, and of a ranking that the game fails to show.

Begin with two files. [`index.js`](../tools/egret-migrate/rewrite/template-friends/minigame/openDataContext/index.js) lists friends by their scores. [`shared-canvas.ts`](../tools/egret-migrate/rewrite/kit/shared-canvas.ts) goes to `src/` and shows the canvas of that program in the game, as sharp as its place on the screen. When the window changes its size, the message is sent again and the program draws anew.

```ts
import { wingPlay } from '@egret/wing/runtime';
import { drawSharedCanvas, showSharedCanvas } from './shared-canvas.ts';

declare const wx: any;

await wingPlay({
  width: 720,
  height: 1280,
  onFrameTiming: drawSharedCanvas,
  setup(game) {
    // Friends see what is saved here. Douyin has the same call in `tt`.
    if (typeof wx !== 'undefined') wx.setUserCloudStorage({ KVDataList: [{ key: 'score', value: '128' }] });
    // Its place is in units of `game.ui`. It covers what the game draws there, so the buttons are beside it.
    const board = showSharedCanvas(game, {
      x: 80,
      y: 160,
      width: 560,
      height: 760,
      message: { command: 'open', key: 'score', title: '好友排行' }
    });
    game.onTap(game.text('Next', { x: 260, y: 980 }), () => board.post({ command: 'next' }));
    game.onTap(game.text('Close', { x: 460, y: 980 }), () => board.dispose());
  }
});
```

- In a 3D game, use `wingPlay3d` and change the import in `shared-canvas.ts` from `'@egret/2d'` to `'@egret/3d'`.
- A page has no such canvas and no friends. The game goes on without them, and the console says so once.
- See the real ranking on a phone, with friends who have played. Before a Douyin release, compare the calls with the current documents of Douyin.

**Plan the first screen and later stages.** Start with the default export. Check the loading panel or `inspection.loading` in the CLI or MCP response. Wing reads literal scene registrations and start calls, the first row and resource fields of the levels or stages tables, layout sprites and the `assets/levels/<id>/` and `assets/stages/<id>/` conventions. Shared resources and unclassified files stay in the startup group. Static analysis cannot predict all computed paths. For dynamic scenes, add an optional `wechat.loading.json` beside the project files. Replace the example slot IDs and paths with resources that ship.

```json
{
  "version": 1,
  "startup": ["cover"],
  "stages": { "arena": ["hero", "assets/arena.png"] },
  "cdnBaseUrl": "https://static.example.org/game/v1"
}
```

The start scene and layout take priority. An unknown explicit slot fails export. The planner follows sheet, Egret Bones and Spine references, keeps local glTF dependencies together and targets 10 MiB raw per ordinary group. Files and linked model families stay whole. The WeChat adapter starts the game after the startup group is ready. Images, audio and fetch requests wait for the corresponding package on first use. At most two downloads run at once. Requests share pending work and a failed download can be retried. In a WeChat-only hook, use `await GameGlobal.WingWeChat.preloadStage('arena')` to warm the next stage. Handle rejection and offer a retry before transitioning. Web games and native packages need no new API.

The CDN plan lists independent deferred media, bytes, SHA-256 keys and optional URLs. Omit `cdnBaseUrl` for a local inventory. Use a public HTTPS prefix without secrets, add the download domain in WeChat, retain previous manifests for rollback and check hashes before deploying. Wing keeps the files packaged. Downloading the plan neither publishes content nor switches the game to remote loading. See the [Cocos Creator asset bundle guide](https://docs.cocos.com/creator/3.8/manual/zh/asset/bundle.html) for the resource grouping concepts.

**Reproduce the check.** Run `node bin/wing-wechat.mjs five-lanterns` and repeat for `inkfeather-seven` from Wing. In local checks on 2026-12-11 each loaded one startup package before simulated input and declared four deferred packages. Estimated raw first load including the main package was 7.86 of 16.81 MiB and 4.62 of 11.77 MiB respectively. The simulator probes the remaining packages separately. If preflight observes early loads before the first touch, Wing includes them in the estimate, flags the stages and excludes their files from the CDN plan. Compare `startupPackages` with `gameplayPackages` in the sandbox report before interpreting the final loaded list. These estimates exclude WeChat compression, caching and network timing. On a phone scan each preview, enter the first encounter, change stages, resume from the background and retry a failed download. Device acceptance remains open.

DevTools can return a JPEG even when it names the preview file .png. Wing verifies the header and dimensions and uses a local, offline Chrome or Edge instance to normalize this receipt to PNG. Keep preview codes private.

**Choose the delivery step.** `--doctor` checks the [official CLI](https://developers.weixin.qq.com/miniprogram/dev/devtools/cli.html) and login. Supply an authorized Mini Game AppID or [test ID](https://developers.weixin.qq.com/minigame/dev/devtools/sandbox.html) in Wing. Never enter an AppSecret. The tourist placeholder is for local checks. Only enable the service port on a trusted machine.

```sh
node bin/wing-wechat.mjs --doctor
node bin/wing-wechat.mjs five-lanterns --preview
node bin/wing-wechat.mjs five-lanterns --upload --version=1.0.0 --desc="Playtest"
```

**Preview sends the game to WeChat** and requests a QR code, from the workbench or CLI. Keep the code private. The first upload command only prints a local plan. Inspect the masked target, version and description. To send that development version, repeat the same command with `--confirm=<approval>` using the returned digest. A changed file, AppID, version or description invalidates it. Keep the receipt. If delivery times out, check DevTools and the version list before retrying. Submission for review and public release remain separate.

### 5.1 Test a Douyin Mini Game

Choose **发布与测试 → 抖音小游戏**. Open a trusted, saved project. The Web preview shows the phone layout and uses its own test saves. **导出预检** runs the exported entry locally with a simulated `tt` host. Inspect the first frame, touch, startup packages, largest files and compatibility hints. **生成 / 刷新目录** writes `<id>-douyin-build` after startup succeeds. Download the ZIP to move the project to another machine. Keep custom files outside the generated directory.

With Wing running, use the following commands from the Wing directory. Add `--port=4777` with the actual port if necessary. The CLI reports a failed launch separately from a successful build. Agents can use `wing_prepare_douyin` with `{"projectId":"five-lanterns"}` and optionally `"build":true`. The MCP tool only checks or builds locally.

```sh
node bin/wing-douyin.mjs --doctor
node bin/wing-douyin.mjs --list
node bin/wing-douyin.mjs five-lanterns
node bin/wing-douyin.mjs inkfeather-seven --build
node bin/wing-douyin.mjs five-lanterns --open
```

- **Host and project.** Only the Douyin target selects `tt`. It reserves the first canvas for the screen, installs the adapter before the engine, and routes input, audio, saves, visibility, sharing and rewarded video through available host APIs. Set the Douyin AppID and ad unit separately in the release panel. Without an ad unit, rewards use the local fallback. The test ID `testappid` supports preview and debugging only. Never put a secret in a client project.
- **Loading.** The first-screen rules above apply. Use `douyin.loading.json` next to `wing.project.json` for overrides. Wing never reads the WeChat plan for a Douyin build. The entry loads the startup group through `tt.loadSubpackage`. Stage resources load on first use. An optional Douyin hook can call `await GameGlobal.WingDouyin.preloadStage('arena')` in Inkfeather Seven. Handle failures before changing scenes. Each directory listed under `game.json.subPackages` gets a separate `game.js`.
- **Size and domains.** Wing compares raw file bytes against estimates of 4 MiB for the main package, 20 MiB per subpackage and 20 MiB total. An unsplit game has a 20 MiB total. Check the compiled size and any higher entitlement in the IDE. The optional CDN plan keeps assets in the package and includes hashes. Register the HTTPS download host without its port or path. Check request domains separately. No file is uploaded or redirected.
- **Device check.** Install [Douyin DevTools](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download). On Windows, `--open` checks the executable location and publisher signature. `OPEN_REQUESTED` means Wing sent a request and cannot confirm import. On other systems or when the signature cannot be verified, import the generated directory as a mini game. Check the AppID, account and network allowlist. Use Preview in the IDE and scan with an authorized phone. Check first input, a scene transition, background/resume and failed download recovery. IDE compilation, device rendering and release approval remain separate from local preflight.

In local simulation on 2026-12-11 all 12 templates started. Five Lanterns and Inkfeather Seven each loaded one startup group before the first touch. The checker then loaded four deferred packages separately. Their raw first-load estimates including main were 7.86 and 4.62 MiB. These figures exclude compression, network latency and device performance.

On Windows, Douyin DevTools 4.5.7 compiled both projects. In the IDE simulator, **起行** opened the Furnace Bridge board in Five Lanterns and **入岛** started a live 3D round in Inkfeather Seven. Separate instrumented copies confirmed the scene transitions from `title` to `battle` and `arena`. Check that both title illustrations load, the portrait pause button clears the menu capsule and the landscape HUD stays centered.

For a [test account](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/mini-app-developer-instrument), use **Preview** in the imported game window. On Windows 4.5.7, `douyinide -c Codex preview --window-id <id> --mode qrcode --file-name <file.png>` produced a separate code for each template with `testappid`. The path-based command rejected that ID. A code alone does not confirm a successful phone launch.

A tester opened both projects on a phone by scanning the registered app's preview codes. This confirms launch only. Check touch, resume and frame times separately on the target device.

For a registered AppID, check that the IDE and the console show the same developer account. If Preview reports `permission deny`, compare the IDE app list and the console identity before changing roles. Phone-number and Douyin sign-in can reach different accounts. Follow the [official device instructions](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/game-debug/real-machine-adjust) before binding a phone. Keep codes, links and account information out of source control.

References for the independently implemented exporter include the [Douyin guide](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game), [subpackage rules](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/subpackages/basic), [network rules](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/network), [Cocos Creator resource grouping](https://docs.cocos.com/creator/3.7/manual/zh/editor/publish/publish-bytedance-mini-game.html) and [LayaAir startup sequence](https://layaair.com/3.3/doc/released/miniGame/byteDance/readme.html).

### 6. Zero-Environment Desktop Client, Crash Watchdog & OTA Updates (P2)
- **Windows installer.** `npm run build:desktop` uses Rust 1.100.0 to compile the mobile build worker. The x64 installer includes Node.js and the worker for Wing and H5 packaging. Native RSDK builds also require Rust and the target standard libraries. The repository also includes Tauri and Electron desktop build configurations.
- **System Tray, Global Hotkeys & <0.6s Crash Watchdog**: Supports `Alt+Space`, `Alt+P`, `Ctrl+S`, and `Alt+Shift+W`, with automatic sidecar resurrection on unexpected exit.
- **Desktop updates.** Moving from 1.0.3? Use the installer or npm instructions below for a published version. From 1.0.4 onward, Wing checks the SHA-512 digest of the complete `@egret/wing` package from a trusted npm registry. This package updates the bundled engine and all 12 templates. A lightweight application ZIP with a trusted Ed25519-signed manifest reuses the engine and templates from the base installation. Each update goes into a separate directory, takes effect on restart and can be rolled back. Personal projects stay in their original workspace. Both update paths keep the original EGS host, CLI and Windows build worker. To update the Git and mobile commands, install the version that matches your workbench using npm or the full Windows installer. Use the full installer if the Node.js major version changes.

---

## Quick Start

**Choose a published build.** This checkout describes Wing 1.10.0. Check the [release list](https://github.com/cnedwin/Egret_rebuild/releases) for `wing-v1.10.0` and your registry for 1.10.0 before downloading or installing. If your channel does not yet offer it, build this checkout or use [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) with Engine 7.6.0, RSDK 1.3.1 and Desktop Player 0.2.1. For Wing 1.8.1, keep Engine 7.5.0 and RSDK 1.3.0.

Wing 1.10.0 bundles Egret Engine 7.7.0 and its declarations for all 12 offline templates. Projects keep their pinned version. If it is unavailable or incompatible, Wing temporarily uses its bundled engine.

For native mobile builds, match the target platform and the project’s engine. For Engine 7.7.0, check that `kit.json` lists `version` as `1.4.1` and `engineVersion` as `7.7.0`. Set `EGRET_RSDK_ROOT` to the absolute path of the extracted kit root and restart Wing. An explicit path is the only location Wing checks.

**Upgrading from the official RSDK 1.4.0 kits.** These kits also list Engine 7.7.0, but strict native preparation rejects Wing exports, including 2D games. Each export has its own copy of `wing-session.mjs`. Keep the old export and use RSDK 1.4.1 to export the original Wing project to a new directory.

With Node.js 26.7.0, run `npm install --ignore-scripts @egret/wing@1.10.0` in a local directory to install from npm. For GitHub Packages, configure `@cnedwin:registry=https://npm.pkg.github.com` and use an account with package read access, then run `npm install --ignore-scripts @cnedwin/egret-wing@1.10.0`. After either installation, run `npx --no-install egret-wing` to start Wing.

**3D preview during editing.** The default main 3D view holds its image while paused or behind a dialog. On a computer that draws slowly, such as one without a graphics card, the whole game rests behind a dialog and goes on when it closes. Behind a note it always goes on, and its input is recorded. Captures, replays and playtests draw at the game's configured quality. A slow view may also yield briefly while you point to an editor control, edit or save a template. Active game input takes priority. For custom offscreen passes such as water reflections, skip the extra draw while `game.app.view?.paused` is true and keep the simulation running. Existing projects keep their code. Explicit frame callbacks, history, drafts and exported games keep their own rendering policy.

**Save a local version.** When a change plays well, click **保存为版本** once. Wing names a local Git commit for the current game and leaves other projects alone. Ordinary saves do not create commits. Open **历史** to try an earlier version or restore it as a new personal copy. Saving a template for the first time creates a personal copy. Nothing is pushed automatically.

Install Git on your computer and configure your commit name and email to use this feature. Use trusted repositories. Git uses their local hooks and your signing configuration. If a file has partially staged edits, resolve them in Git first. From a terminal, use `npx --no-install egret-wing git save --project ./my-game` or `npx --no-install egret-wing git history --project ./my-game`. Substitute the path to your personal game. The command line reads files on disk, so save any editor drafts first.

On Windows x64, download `EgretWing-Setup-1.10.0-x64.exe` and `SHA256SUMS.txt` from the release. Verify the SHA-256 digest before running the unsigned installer. On macOS, follow the source instructions below using the release's tagged source. [Wing releases](https://github.com/cnedwin/Egret_rebuild/releases?q=wing-v) · [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) · [Wing 1.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.1) · [Wing 1.8.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.0) · [Wing 1.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.7.0) · [Wing 1.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.6.0)

From the engine checkout, enter the Wing directory. The editing service and MCP run on your computer. Local game previews run on a separate origin and, where the browser allows it, in a process of their own, so a game caught in an endless loop does not freeze the workbench. Open the mobile QR panel to share a read-only preview of the selected game on your network. The source and mini-game ZIPs, the standalone HTML and the built theater carry the engine distribution notices.

**Edit the code Wing exports through MCP.** Start with `wing_get_project` and a `projectId`. Check `entry`, `editableFiles` and `baseVersion`. A TypeScript project returns `src/main.ts` in `sourceFiles` by default. To read other editable modules pass `paths`, for example `["src/main.ts", "src/score.ts"]` when both are listed. Use only files from the same version.

Call `wing_write_game` with that `projectId`, the returned `baseVersion` and a `sourceFiles` object mapping each changed path to its complete new text. This edits existing TypeScript files together. Writing the startup bridge `game.mjs` gives `MODULE_ENTRY_REQUIRED` before a template is copied. If an earlier client replaced or lost the bridge, reading the TypeScript still works. On `MODULE_BRIDGE_INVALID`, back up any remaining `game.mjs`, restore its direct `import './src/main.ts';` and read the project again. Single-file JavaScript games still use `gameMjs`. To change tuning values alone use `wing_patch_tuning` with `values` and the same version. On `PROJECT_CONFLICT`, read again and reconcile the changes. An unchanged edit makes no copy. For an applied edit, `agentChange` identifies the undo when Wing could keep it, otherwise it is null. Saving does not run the game. Reopen the returned project and try its exported build.

Keep the static `import './src/main.ts'` in `game.mjs`. A conditional import cannot guarantee that the stage runs the entry being exported. Wing includes reachable read-only modules in the project version and history without making them editable. If another editor changes one, read the project again before saving. A change to tuning limits must also admit the saved value. Run `wing_check_project` in strict mode against the project's selected engine. Check that its bundle exports the optional names your game uses before exporting.

The theater remembers each local and mobile play address so the same browser can reopen that project's saves after a restart. If the saved address is busy, free the port and reopen the preview. Keep the same browser profile and, on mobile, the same network address. When editing a built-in template through MCP, use the returned project ID for subsequent edits to the personal copy. MCP offers the engine guide as the `egret` command gives it, also in the Windows package, which carries the guide: `wing_search_egret_guide` returns the cards that answer a question best, `wing_explain_error` explains an engine error code in English and Chinese with its cards, and `wing_check_project` checks a game's files for the mistakes agents make most. Run from an engine checkout, MCP also offers `wing_describe_commands`, `wing_build_engine`, `wing_export_project` and `wing_doctor`. Call `wing_describe_commands` with a `projectId` and optional `target` before exporting. A Wing project without a portable RSDK `project.json` has no native route. These tools call the functions of the engine's `egret` command and return the result object it prints with `--json`, which leaves out the delegate's report unless `detail` asks for it ([engine command line](../knowledge-base/en/docs/engine-command-line.md#the-wing-mcp-tools)). A Wing installed from the Windows package has no checkout, and these four tools answer `EGRET_CLI_CHECKOUT_REQUIRED`. If the checkout command component fails to load, they report `EGRET_CLI_UNAVAILABLE` while independent workspace tools keep working. Every tool is described in English, then in Chinese.

If you first open mobile preview offline, connect the computer and phone to the same local network and retry from the QR panel. Forked projects load images placed on the canvas from their own assets on both desktop and mobile.

```bash
cd Wing
npm ci --ignore-scripts
npm start
# Run typecheck, production build, and full 18-section E2E suite:
npm run typecheck
npm run build
npm test
# Build the Windows x64 installer with bundled Node.js:
npm run build:desktop
# Outputs include release/EgretWing-Setup-1.10.0-x64.exe and release/EgretWing-win-x64/EgretWing.exe
```

Wing uses the engine's toolchain: Node.js 26.7.0, and TypeScript 7.0.2 for the typecheck. TypeScript 7 offers no per-file transpiler, so the server removes the types of game modules with sucrase 3.35.1, which keeps their comments and layout, and reads the JavaScript left with acorn 8.19.0, the version the engine uses, to check it and find its imports. `npm run build:desktop` refuses any other Node, because the package carries the Node that builds it as its runtime.

TypeScript 7.0.2 is also a runtime dependency. The server checks every game and edit an AI writes against the engine's own declarations, and the desktop package carries TypeScript with its native compiler for Windows x64, about 31 MB.

esbuild 0.25.12 and robust-predicates 3.0.3 are runtime dependencies as well. Each game runs on an engine version of its own, picked in the engine menu beside the project switcher from the five newest releases or the engine Wing ships. Wing downloads a release's packages from npm, or from the GitHub release when npm cannot be reached, checks each against its record, and packs the files it serves with esbuild, pinned to the version Wing's own engine files were packed with. robust-predicates is the one third-party package the engine imports, and Wing packs its own copy into a release. Releases before 7.0.7 cannot be chosen: Wing's runtime needs what came into the engine after 7.0.6. Wing installs with `--ignore-scripts`, and esbuild's program for each platform is an optional package of its own; the desktop package carries esbuild with its program for Windows x64, about 11 MB. See [A game's engine version](./docs/ARCHITECTURE.md#a-games-engine-version).

The [Wing workflow](../.github/workflows/wing.yml) runs the typecheck, build and test shards on Ubuntu with Chrome and Windows with Edge. For local browser tests, set `WING_TEST_BROWSER_EXE` to a Chromium-based browser such as Chrome or Edge. For the EGS process test, set `WING_TEST_EGS_BIN` to the trusted local EGS executable. Each test skips when its variable is missing.

While developing, `node scripts/select-tests.mjs --base origin/main` lists the test files that a change can affect: those that reach a changed file through an import or a path written as a string, followed from file to file. Add `--run` to run them one at a time, as `npm test` does. A change to `package.json`, `package-lock.json`, `vendor/` or a file that no test reaches lists every test; a Markdown file that no test reaches lists none.

A TypeScript project imports Wing's runtime as `@egret/wing/runtime` and the engine's types from `@egret/2d` and `@egret/3d`, checked against the engine's own declarations. Every API error carries a stable `code`. See [TypeScript projects](./docs/ARCHITECTURE.md#4-typescript-projects) and [Errors](./docs/ARCHITECTURE.md#5-errors).

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full directory map and API reference.

### Local multiplayer and release endpoints

The full Windows installer includes the local server. The npm and GitHub Packages distributions omit the prebuilt host. Use an existing service or build one from source as described below.

Usage statistics are off by default. Use **More → Privacy and usage statistics** to opt in for this channel or withdraw and delete its random ID. Desktop and npm use separate settings. Set `EGRET_WING_TELEMETRY=0` before launch to block both. See [usage statistics](./docs/TELEMETRY_SERVER.md).

1. In **New**, describe an online game, or open **更多设置** and tick **联机游戏 · EGS**. Clear the checkbox for local pass-and-play. Direct and guided creation remember the choice. Wing prepares the local service alongside creation. Single-player projects do not request an installation.
2. Open **More → Multiplayer service**. Wing checks the loopback EGS endpoint on port 8787, or the port in `EGS_LOCAL_PORT`. It tests both `/healthz` and a WebSocket handshake at `/v1/socket`. It leaves external rooms running. A health reply identifies protocol 1, not the server release or a player's seat. If disconnected, choose **连接本地服务** to start or connect to a local host. Use **检查更新** to compare its version with the stable npm release.
3. The full Wing 1.10.0 Windows installer includes EGS 0.8.5. An in-app update keeps the existing host and any versions managed by Wing. You can still play offline with EGS 0.8.4 from Wing 1.9.0, 0.8.3 from Wing 1.8.1, 0.8.2 from Wing 1.8.0 or 1.7.0, 0.8.0 from Wing 1.6.0 and 0.6.0 or 0.7.0 from Wing 1.5.x.

   To upgrade a host managed by Wing, finish the match, select **检查更新 → 更新 EGS** and confirm. If the download fails verification, your current room stays open. Once the new host is ready, Wing closes the old room and starts a new one. Players need fresh invitation links.

   Updating the host leaves the project’s engine and client dependencies unchanged. Pair `@egret/egs-client` 0.8.5 with Engine 7.7.0, 0.8.4 with 7.6.0, 0.8.3 with 7.5.0 and 0.8.2 with 7.4.0.

   If no host is available, Wing downloads a stable `@egret/egs` CLI from npm. It accepts 0.6.x, 0.7.x and 0.8.x and falls back to 0.8.5 if the latest stable release is outside those lines. Wing verifies the archive against npm’s SHA-512 digest and also checks the pinned values for 0.6.0, 0.7.0, 0.8.0, 0.8.1, 0.8.2, 0.8.3, 0.8.4 and 0.8.5. It reuses a local CLI build from the same source commit when available. Building from source requires Rust 1.100.0, Cargo, a linker and access to the locked dependencies.

   To use your own rules, set `EGS_BIN` and `EGS_PROJECT` to the absolute paths of a trusted binary and its matching project before starting Wing. When building the Windows installer, you can set `WING_EGS_ARCHIVE` to the official `@egret/egs@0.8.5` CLI tarball. The build checks the same pinned digest and compiles the host from that archive.

4. Choose **双人试玩** and open the player and spectator tabs. Player one starts the round. The bundled quiz checks connections and synchronized scoring. Your own game still needs its rules, seat authentication and drawing code. Keep private invitations out of chat and source control. Stop the room from the panel. Closing the panel leaves it running until Wing exits.
5. In **发布与测试**, follow **设置联机服务**. Older projects can enable EGS in the store information drawer. Set the public HTTPS game origin and lobby URL. Review the default session and socket paths `/v1/session` and `/v1/socket`. Use a same-origin game gateway for browser WebSockets. The release editor checks syntax, not deployment, TLS or platform allowlists. HTML, source and mini-game exports require these settings. Wing stops native RSDK and offline app exports for EGS projects because these targets do not yet carry the connection settings. Keep secrets on the server.

Read `wing.egs.lobbyUrl`, `wing.egs.sessionUrl` and `wing.egs.socketUrl` in the released game. Follow the [client and seat guide](../GameServer/docs/agent-workflow.md) and [lobby example](../GameServer/examples/lobby/README.md). Local authoring has no production connection by default. Publishing the client does not deploy a lobby or a server.

To configure a shared world, use the [EGS command line and client APIs](../GameServer/docs/world.md). Wing’s local playtest opens a quiz room. Run world services separately.

For the ten [EGS agent tools](../GameServer/docs/agent-workflow.md), start `egret-wing-mcp` from the full source checkout with `EGS_BIN` and `EGS_WORKSPACE` set to the absolute physical paths of a trusted EGS executable and an existing private workspace. This optional stdio integration is independent of the desktop panel.

### About Wing and stable releases

Choose **More → About** for the developer credit and the five latest stable Wing releases. The newest entry opens first. Each release carries three to five concise improvements. The history works offline. Copying a project, preparing an archive and other supported operations show a non-blocking progress panel after three seconds. A moving bar means the total is unknown. The panel closes automatically.

After updating the package version and lockfile, prepare one JSON entry with the same `version` and a `points` array of three to five distinct objects. Give each point an English `en` and Chinese `zh` description of the same improvement. See [the shipped entries](src/release-highlights.json). From `Wing/`, run `npm run release:highlight -- path/to/entry.json` once to replace the oldest release, review the result and run `npm run build`. Commit the updated history with the version change.

The frontend, Windows installer, npm packages and stable OTA build check the release history. Rebuild before packaging if it changes. On a stable tag, CI compares the prior four entries with published GitHub releases and checks the installed frontend. GitHub release notes use both languages from the newest entry. The stable OTA manifest defaults to its Chinese highlights.

### Compare sound generation times

Check out `bb2efd51` in a sibling directory named `baseline`. In each checkout’s `Wing/` directory run `npm ci --ignore-scripts --no-audit --no-fund` and `npm run build`. Set `WING_TEST_BROWSER_EXE` to the installed Edge executable. From the candidate repository root run

```sh
node Wing/scripts/asset-latency.mjs --wing Wing --baseline ../baseline/Wing --runs 3
```

The local driver alternates the two builds on one machine with a 1280 × 600 desktop viewport. Both builds use a fresh copy of the baseline template. Search ends when the field contains the requested ID and the matching Generate button is the only one left and visible. Each run opens a fresh browser and an isolated Wing server, searches for `sfx-select` in Lanterns of the Five and clicks Generate twice using the built-in synthesizer. The first edit must start a playable copy. The next must apply a new WAV in the same running stage. No provider key is needed.

[The comparison workflow](../.github/workflows/wing-asset-latency.yml) runs three pairs per platform on Windows and macOS. Each runner measures a baseline and a candidate with the same Edge installation and unmodified game clock. The second pair runs the candidate first. Each job has a 20-minute limit, including setup. After browser launch, a seven-minute watchdog closes a stalled journey so the other version can still run. Only the timing JSON is uploaded, for one day.

The CI summary computes the candidate time minus the baseline time **within each pair**, then takes the median of those differences (`pairedMedianDeltaMs`). Individual pairs may run on different machines. The local command above reports the difference between the two medians on one machine (`medianDeltaMs`). A negative difference means the candidate took less time.

`templatePrepareMs` includes the work before synthesis. `copyAppliedMs` includes the driver’s wait for a stable button. `copyHotMs` starts at the trusted click and ends at the stage acknowledgement. `templateFrameMs` and `copyFrameMs` measure the delay to a second animation frame callback, an opportunity to repaint. Server event loop delays cover the whole run.

Treat budget overruns as diagnostics. Check machine load and the scene’s actual renderer before attributing differences to code. The `pageWebGL2Probe` field describes a separate WebGL2 canvas in the editor. The stage may use a different backend. A failed candidate always fails the job. A failed baseline round produces a warning and excludes that pair from the comparison. At least two thirds of rounds and at least two pairs must succeed. Missing reports fail the CI summary.
