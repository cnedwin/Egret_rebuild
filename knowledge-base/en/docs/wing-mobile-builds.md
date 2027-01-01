# Build mobile apps with Wing

English | [简体中文](../../Cns/docs/wing-mobile-builds.md)

This guide covers the Wing 1.10.0 source tree. Before installing, check the [Windows releases](https://github.com/cnedwin/Egret_rebuild/releases) or the [npm versions of `@egret/wing`](https://www.npmjs.com/package/@egret/wing?activeTab=versions) for 1.10.0. Its 12 offline templates use Engine 7.7.0. For native mobile builds, use [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1).

If 1.10.0 is unavailable on your channel, keep [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) with Engine 7.6.0 and [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1). [Wing 1.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.1) pairs with Engine 7.5.0 and [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0).

Keep [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1) for projects pinned to Engine 7.4.0, [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0) for Engine 7.3.2 and [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1) for Engine 7.3.1. Check that `engineVersion` in `kit.json` matches your project. If several kits are installed, set `EGRET_RSDK_ROOT` to the extracted platform directory containing that file.

Use **发布与测试 → 移动应用** with a saved game you trust. **原生发行** is the default in the panel and CLI. Wing bundles the selected entry, modules, layout, assets, tuning and tables into a portable RSDK game. iOS uses JavaScriptCore and Metal, Android uses V8 and OpenGL ES, and HarmonyOS uses JSVM and OpenGL ES. A failed native build stops with an error. It never switches to a web view automatically.

For an offline game that needs browser APIs, choose **H5 快速打包** or `--runtime h5`. This exports an IDE project that loads the local page in Android WebView, iOS WKWebView or HarmonyOS ArkWeb. The page uses the selected local engine. External requests and store redirects are disabled. Test WebGL, input, storage and sound in that system browser.

Wing automatically compresses native libraries in a standalone Android RSDK `release-apk`. The smaller download uses extra space for extracted libraries at installation. Debug APKs, H5 builds and AAB delivery retain their existing packaging.

## Prepare the native kit

Use a matching full engine checkout or a [native kit](rsdk-developer-preview.md) containing `runtime-sdk/project/wing-session.mjs`. Verify the extracted kit before installing tools. For the official 1.4.1 kit, check `platform`, `version` (`1.4.1`), `engineVersion` (`7.7.0`) and `sourceCommit` (`180374ab3ec8c19efd1d534e9bdc4d716528f64e`) in `kit.json`. Older kits may lack the Wing adapter.

**Replacing RSDK 1.4.0.** The original 1.4.0 kits can produce an export that fails strict native preparation, even for a 2D game. Keep the old export. It contains its own copy of `wing-session.mjs`. Set `EGRET_RSDK_ROOT` to the absolute path of the extracted 1.4.1 kit for your target, restart Wing and export from the original Wing project to a **new directory**. Changing the kit path alone leaves the old copy in place.

An explicit `EGRET_RSDK_ROOT` is the only path Wing checks. Otherwise, Wing checks the checkout containing Wing, then `~/.egret-wing/rsdk/<target>` and `~/.egret-wing/rsdk`. It skips a known affected official kit during this search. Wing checks the source commit and file contents as well as the version, so a local patch can keep its version number.

From that root, run the following once. Use Node 26.7.0, pnpm 11.25.0 and Rust 1.100.0. Install the relevant Rust targets and platform SDKs described in the kit.

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix work/bundler --ignore-scripts --no-save esbuild@0.28.2
```

If esbuild is already installed, set `EGRET_RSDK_ESBUILD` to its absolute module directory. The Android player targets arm64-v8a and needs NDK r27c and the pinned V8 build. The iOS player targets iOS 16.4 or later and needs CMake 3.24 or newer. Keep the HarmonyOS native toolchain and DevEco Studio available for HAP builds. The project cannot select the compiler, signer or kit.

## Install and build

1. On Windows x64, exit Wing from the tray and choose a new or existing Wing installation folder. The installer checks the files in a separate directory and saves a sibling backup of the old installation. Keep your projects outside the installation. The full 1.10.0 installer includes EGS 0.8.5. In-app updates keep the installed CLI, launcher, Rust build worker and offline EGS host, including EGS 0.8.4 from Wing 1.9.0. The full installer has included the worker since Wing 1.0.6. Without it, local builds require Rust on PATH. Exporting an IDE project does not require Rust. On macOS, use Node 26.7.0 in a complete source checkout, run `npm ci --ignore-scripts` in Wing and double-click `Start-Egret-Wing.command`. Set `EGRET_WING_NODE` to the absolute Node executable if necessary.
2. Select **编辑上架信息**. Save the application ID, name, version and integer build number. The generated `org.example` ID is for development only. Keep the registered ID and signing identity across updates and increase the build number. For a shared native icon use an opaque 1024 × 1024 PNG in the icon slot. Otherwise check the platform default in the IDE. The HTML retains the web icon. The offline page limit is 128 MiB.
3. **导出工程** downloads a ZIP with the portable game or offline IDE project, a README and the content digest. No local signer is needed. The desktop also checks the selected format. Review missing items, check again with **重新检测**, then select **本机构建**. Inspect the OS confirmation before proceeding. Keep Wing running. The workbench never accepts signing keys or shell commands through the web form. A plain browser session cannot start a build.
4. **打开输出目录** opens the new folder under the Wing home directory's `packages`. Verify the file and `wing-build.json` before distributing. A signed development package does not establish store eligibility or device acceptance.

## Toolchains and local signing

| Target | Test locally | Signed output |
| --- | --- | --- |
| Android | JDK 17, Gradle 8.11.1, Android SDK 36, Build Tools 35.0.0. Use `apk` for a debug signature. | `release-apk` or `aab` uses the developer's keystore. Verify APK signatures or the signed JAR and alias. |
| iOS | Use `simulator` with Xcode on macOS for a simulator app. | `ipa` requires an existing Apple development certificate, matching team, profile, app ID and registered device. Choose Organizer or a native local App Store export for distribution. |
| HarmonyOS | Open the project in DevEco Studio. `hap` builds an unsigned test archive. | `signed-hap` requires a working local signing configuration and the SDK verification tool. |

Set tool locations and signing settings in the local environment **before** starting Wing. Restart after changing environment variables. Keep keys and passwords out of the project, shared commands, screenshots and logs. An IDE can also sign an exported H5 project directly. SDK dependencies may need a network connection during the build.

- Android uses `JAVA_HOME`, `ANDROID_HOME` and `GRADLE_HOME`. For release builds provide `EGRET_ANDROID_KEYSTORE` as an absolute path, `EGRET_ANDROID_KEY_ALIAS`, `EGRET_ANDROID_STORE_PASSWORD` and `EGRET_ANDROID_KEY_PASSWORD` from a private environment.
- Set `APPLE_TEAM_ID` on the Mac. Configure the certificate and profile in Xcode first. The CLI does not register devices or create profiles. Before it builds an `ipa`, Wing looks on the Mac for a development profile that signs the application ID. Where there is none, or only an expired one, it says at once what to do and which IDs the Mac has profiles for. A free personal team is enough. Its profiles last seven days. Such a development package may have an ID that begins with `org.example`.
- Set `DEVECO_STUDIO_HOME` if needed. Set `WING_HARMONY_SIGN_DIR` to the absolute location of the existing DevEco `.sign` folder containing `sign-config.json5`. Use absolute paths for signing materials and set `WING_HARMONY_SIGN_NAME` if the configuration is not called `default`.

To use a separate local signer, explicitly set `WING_HARMONY_SIGN_MODE=local`. Use DevEco JDK 17 or later and keep `app.p12`, `app.cer` and `app.p7b` in an external `WING_HARMONY_SIGN_DIR`. Supply `WING_HARMONY_KEY_ALIAS`, `WING_HARMONY_KEY_PASSWORD` and `WING_HARMONY_STORE_PASSWORD` from your local secret provider. Use SHA256withECDSA and a release profile for the exact bundle. Test credentials cannot be used for store publication.

## PC packages (prototype)

In the Wing 1.10.0 desktop app, choose **发布与测试 → PC 版 → 本机构建** to package a saved game for the current system. This is an unsigned prototype. Set `EGRET_RSDK_ROOT` to a matching full engine checkout that contains `runtime-sdk/desktop` and build it as described above. Mobile kits omit the desktop tools. For the Studio build of Engine 7.7.0, use [Egret Desktop Player 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) with the [full Wing 1.10.0 source tree](https://github.com/cnedwin/Egret_rebuild/tree/wing-v1.10.0). The player tag still contains Studio 7.6.0. Run `node runtime-sdk/desktop/release.mjs source` from the Wing checkout root and compare the version and digest with `desktop-host.json`. Keep [0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1) with Wing 1.9.0 and Engine 7.6.0, [0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) with Wing 1.8.x and [0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1) with Wing 1.7.0.

For 3D, the desktop player accepts only composable World3D packets (`E3DB`). Build from the Wing project. A mobile `game.mjs` may use a different format and fail at startup on desktop. GL compatibility mode supports 2D only.

The output folder contains the game executable, its scene and the host’s third-party notices. On macOS the output is an app bundle. The `runtime-sdk/desktop/steam.mjs` tool stages packages for one or more systems locally and lists the depot, launch and Auto-Cloud settings for Steamworks. Upload separately with SteamCMD. You can also check the build environment and package the game from the CLI.

```sh
egret-wing mobile doctor pc --format folder
egret-wing mobile build pc "./game" --format folder --out "./pc-42"
```

A PC package adds a glow to what is bright, darkens the corners and deepens the colours. For a package that looks as the web page does, untick “PC 版画面增强” in the publish panel, which is `"pc": {"post": false}` in the project's `release.json`. A game that Egret Migrate rewrites from Egret 5 begins with that. For a look of its own set the fields of `post` in `desktop-scene.json`, which `runtime-sdk/desktop/README.md` lists.

The executable takes the English name from the release settings, saves go in a folder named by the application ID, and the window title shows the game's name. The game's drawn icon, a square PNG at least 64 pixels wide, becomes the icon of the executable, its window and the macOS bundle. When it cannot be used, `wing-build.json` says why in `iconSkipped`, and a game without one keeps the system's icon. On Windows the game opens without a console window. Wing downloads the prebuilt host of its system from the engine's GitHub release `desktop-host-v<version>` when that release was built from the kit's own host sources, checks it against SHA-256 and keeps it under `<Wing home>/desktop-hosts/` for later builds. Offline builds can reuse a verified cached host. If no prebuilt host is available, Wing tries to build one from `runtime-sdk/desktop/host` with Rust and records the reason in `hostReleaseSkipped` in `wing-build.json`. The first build needs to download the crates and the V8 static library and can take several minutes. Set `EGRET_DESKTOP_HOST` to the absolute path of a built host to skip both. On Windows, `EGRET_DESKTOP_DXC_DIR` and `EGRET_DESKTOP_ANGLE_DIR` add DXC and ANGLE from folders that hold their license files. The package is unsigned. All of its third-party notices, those of V8's static library and of DXC and ANGLE included, are in one file, `licenses/egret-desktop-third-party.txt`. As for the native mobile targets, a project that uses EGS online services is refused. See `runtime-sdk/desktop/README.md` for the layout and the checks.

## Invoke Wing from an IDE

In the desktop app, open **签名准备与命令行** in the mobile panel. If the installed CLI is unavailable or its Wing version differs from the running workbench, the panel hides the command and copy button. You can still export a project or use **本机构建** when the build checks pass. To copy commands, run the full installer for the matching version.

When the command appears, run it from the game directory in PowerShell on Windows or Terminal on macOS. It uses the installed Node and Wing paths. Keep it local. With a project-local npm installation, run `npx --no-install egret-wing` from the directory containing that installation and supply the game path.

Use a local installation of `egret-wing` or substitute `node /path/to/Wing/bin/egret-wing.mjs`. Output is JSON. Exit code 2 means a failed readiness check and 1 means a command error. For unattended builds of trusted local projects, the CLI uses the version you installed. In-app updates do not upgrade the CLI. Install the new package or use the corresponding tagged source to update IDE tasks.

```sh
egret-wing mobile doctor android --format apk
egret-wing mobile export android "./game" --out "./native-android"
egret-wing mobile sync android "./game" --out "./native-android"
egret-wing mobile build android "./game" --format release-apk --out "./android-42"
egret-wing mobile build ios "./game" --format ipa --out "./ios-42"
egret-wing mobile build harmonyos "./game" --format signed-hap --out "./harmony-42"
egret-wing mobile build ios "./game" --format archive --out "./organizer-42"
egret-wing mobile build android "./native-android" --format apk --out "./test-apk"
egret-wing mobile export ios "./game" --runtime h5 --out "./web-ios"
```

Use a new output directory under an existing parent. Run `sync` on a previously exported directory in an Android Studio or DevEco external tool or an Xcode pre-action. Use absolute paths. Native sync updates `game/` and its receipt, and H5 sync updates the page and receipt. Both preserve sibling IDE files. A manual content edit or link stops the update. Export again for a different identity, version, orientation, icon, engine or tuning scope. Call `build` outside that compiler action.

For a trusted portable RSDK directory with `project.json`, call `build` directly. Set `--app-id`, `--version`, `--version-code` and `--icon` for that input. For Wing projects save the same fields in the publish panel. Native iOS `archive` requires a registered ID and an opaque 1024 × 1024 PNG. Open the resulting development archive in Organizer to validate and sign for distribution. The build command stays local.

For the full [Shanhai source](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai), check out that revision separately. From the engine root, adapt the original campaign and assets locally. Keep game rights and distribution permissions separate from the engine license.

```sh
node runtime-sdk/examples/shanhai/prepare.mjs ../PortedGamesEgret/Shanhai ../shan-game
egret-wing mobile build ios ../shan-game --format simulator --out ../shan-sim
```

## From a native iOS build to internal testing

Use the native desktop build or the installed CLI with a matching RSDK kit. Supply your registered bundle ID, version, incremented build number, opaque 1024 × 1024 icon, development and distribution certificates with private keys and matching profiles. Save the publisher's reviewed declaration at `native/ios/PrivacyInfo.xcprivacy` when required. The optional `native/ios/plugins.json` selects Game Center, Sign in with Apple or StoreKit 2. For EGS, list the lobby and any tuning origin in the version 2 `native/ios/network.json` profile. Verify accounts and purchases in a configured sandbox. Keep these inputs under the source project root, beside the game metadata. Export and sync carry them into `game/native/ios/`. Editing the generated Xcode target does not persist. See the [iOS packaging guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md).

```sh
egret-wing mobile doctor ios --format app-store
egret-wing mobile build ios "./game" --format app-store --out "./store-42"
egret-wing apple inspect "./store-42"
```

The desktop checks template reuse when you select a native iOS archive or distribution export. It compares local game logic, level data, UI, media and store identity with the installed examples. The counts describe exact matches in the checked inputs. A budget limit, unreadable file or missing template can leave the comparison incomplete. The shared engine and player are excluded. Review the suggested play path, replace placeholders and describe distinctive mechanics and content in the review notes. Similarity counts cannot predict an Apple decision. The content provider should submit the game and verify rights, privacy disclosures, tracking, encryption, age rating, review access and live services. See [Apple's review guidelines](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality).

`doctor` checks local tools. Actual signing is checked at export. Keep the entire private output together, including the IPA, receipts, dSYM and source maps. A distribution export retains the dSYM subtree only. Choose `archive` separately for a complete Organizer archive. The desktop does not upload. `apple inspect` checks local bindings, which are useful for detecting accidental edits to a trusted build. Use only a private output from your own build machine.

The following commands contact Apple separately. Use Xcode with altool supporting `--validate-app`, `--upload-package` and `--p8-file-path`, a matching App Store Connect app record and a team API key with sufficient access. Set `EGRET_ASC_KEY_ID`, `EGRET_ASC_ISSUER_ID` and `EGRET_ASC_KEY_FILE` (absolute path to a private .p8 with mode 600 outside the project). Review the SHA-256 from inspection and the release identity before setting `REVIEWED_IPA_SHA256`. Never embed credentials in projects or pass key contents on a command line.

```sh
egret-wing apple validate "./store-42"
egret-wing apple upload "./store-42" --confirm "$REVIEWED_IPA_SHA256"
egret-wing apple status "./store-42"
egret-wing apple distribute "./store-42" --confirm "$REVIEWED_IPA_SHA256" --internal-group "$GROUP_ID"
```

Validation sends the package for Apple checks. Upload validates a private snapshot again. Check status after an interruption before retrying. Existing Apple-side automatic distribution settings still apply. Status matches bundle, platform, version and build. It reports the available processing, beta and review states. A missing state is unknown. Apple does not return a matching local IPA digest here. `distribute` adds an eligible build to a manually managed internal group of the same app. It neither invites external testers nor submits for review. See [uploading builds](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/), [internal testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/) and [the build API](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds).

TestFlight acceptance requires real installs. Install build A, save progress and close the game. Upgrade to B in place, check that progress resumes and test offline launch, interruptions, background recovery and storage failures on supported phone and tablet layouts. A development install tests only that distribution route.

## Optional media delivery on iOS

Keep startup content local. Choose later media by project path in `native/ios/asset-packs.json`. After a native build, Wing reports the verified file count and size and leaves the files in `asset-packs/`. Publish only that folder's contents to your configured HTTPS base. Wing never uploads these files automatically. Test offline launch, range resumption and cache recovery before delivery. See the [iOS media and simulator guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md).

## Verify the game before distribution

Test first input, sustained play, audio, background and resume, cold start and saves on each device. The native route supports Wing Play and Play3D programs. Arbitrary DOM, WebGL and browser plugins need individual adapters. Wing bakes supported sound effects. Check the kit’s capabilities before shipping a game with Spine. Some effects differ on native targets. For example, spotlights can become point lights, volumetric fog becomes distance fog, reflections can share one plane, and unregistered shaders use the base material. The player evaluates supported GPU particle motion on the CPU and faces the resulting instances toward the main camera. Projected decals retain their geometric offset only. Devices without anisotropic sampling use the available filter. Inspect `game.adaptations` on the native session, and see [the substitutions](#substitutions-in-native-3d-scenes) for each name. Confirm the result visually.

For damage numbers and scores, call `game.browser.createGlyphFont` once with up to 64 distinct characters. Native players measure and paint those characters into one shared bitmap page using the first requested family and platform font fallback. Check glyph coverage on each target. Dispose all counters before the page. For texture issues, compare the title, a playable scene and the same scene after leaving and returning to the app. A successful launch can still hide missing art.

Packaged recordings can play together through `createInput`. Looping stems start on the same host tick, with separate volume envelopes. A player whose [sound](#2d-games-and-skin-interfaces-in-a-native-player) is that of a page begins them on the same sample, and takes a `playbackRate` from 0.25 to 4. The native mixer has no full Web Audio graph.

An Android build that does not open, or stops, says so on the screen in English and Chinese. It then opens anew when the player leaves the app and comes back. A debug package has the whole error in its log, along with what the game writes to `console`: `adb logcat -s Egret`.

Wing minifies application scripts and omits inline source maps in these native builds. The export ZIP contains readable project inputs. Keep it private. Use the game’s actual mechanics, assets, user experience and review notes to explain its value. Wing does not add random code or change behavior during review. Review [Apple’s guidelines](https://developer.apple.com/app-store/review/guidelines/) including 2.5.2, 4.2, 4.3 and the separate conditions in 4.7. A native build cannot guarantee approval.

## 2D games and skin interfaces in a native player

From Engine 7.5.0 on, a Wing game whose interface is made with `createSkinUi` becomes a native app without a change to its code. With the matching kit its parts, lists and popups have the places and sizes that they have in the web build, touches reach the same parts, and lines break at the same words where the fonts are the same. An existing native host runs it too, once the game is exported again. A native player goes its own way in the following.

**Names.** Every name of `@egret/2d` and `@egret/3d` is there. A few do what only a page can, such as `createTouchButton`, `createBrowserVideo` and `createBrowserStatsPanel`. Calling one throws a `NotSupportedError` that says what to use instead, such as `game.touchButton()`.

**Names of a page.** What a script finds in a page is there as well, with `window.` before it or without: `document`, `navigator`, `location`, `localStorage`, `sessionStorage`, `matchMedia`, `fetch`, `WebSocket`, `URL`, `Event`, `Audio`, `Image`, `Path2D`, `TextEncoder`, `atob`, `createImageBitmap`, `requestAnimationFrame`, the timers and others. There is no `crypto`, `Blob`, `OffscreenCanvas`, `XMLHttpRequest`, `Worker` or `indexedDB`, so ask `typeof` before you use one. A player shows the stage and nothing else of the page: what a game adds to `document.body` is not seen, which the log says once. `document.createElement` makes canvases, pictures, sounds and links, and refuses other elements.

**Errors.** An error that nothing in the game catches ends only the call that threw it, as in a page, be it a timer, a `requestAnimationFrame` callback or a listener. The game goes on, and the player's log has the error. For a timer or such a callback, `window` hears an `error` event too, and `preventDefault()` keeps the error out of the log. An error in the `update` of the game, or before its first frame, stops the game, and an iOS app then shows it on the screen. There is no `unhandledrejection` event, so catch what a promise may reject with.

**Canvases.** A canvas that the game paints itself comes out as in a page, with paths, strokes, gradients, patterns, shadows, clips, blend modes, `blur()`, pictures and words, and `browser.textureFromCanvas` takes it. Call `release()` on what that gives when the picture is no longer shown: a game has room for 48 MiB of pictures at a time, and a picture for which there is no room is not loaded. It has up to 4,096 pixels on a side and four million in all. The blend modes `hue`, `saturation`, `color` and `luminosity`, colours such as `oklch()`, and `toBlob` throw a `NotSupportedError`. `devicePixelRatio` tells how many pixels a unit of the stage takes, and the `width` and `height` of `game.canvas` are in pixels, both as in a page. A canvas made that much larger is as sharp as the screen. The script computes each pixel, without a graphics card. On an Apple M4 Pro the usual ways to fill 1,280 × 720 pixels took less than 20 ms. In a script engine without a compiler, such as the one on iOS, one colour or a gradient straight down took about 1 ms, other gradients about 200 ms, and a picture enlarged to that size about 300 ms. Paint such canvases once, while a scene loads.

**Servers.** `fetch` reads the files of the package and `data:` addresses. For `fetch` and `WebSocket` to reach the game's own servers, name them under “服务器地址” in the publish panel of Wing, which is `servers` in the project's `release.json`. Once is enough for the packages of all four platforms:

```json
{ "servers": ["https://api.example.com", "wss://play.example.com"] }
```

The scheme and the host are all that counts, and 31 is the most. The address for [balance updates](#optional-balance-updates) is added by itself. An iOS project with a `native/ios/network.json` of its own must name them there too, and the build says which is missing. The publish panel and the result of a build list each server that the code names and the project does not. There a request fails, and a socket closes with the code 1006, as in a page whose server cannot be reached, and the game goes on. Only `https:` and `wss:` are possible, without subprotocols.

**Fonts.** Words are measured and drawn with the fonts of the device, so `createSkinUi` needs no `measureText`. Every platform takes the first font of a `fontFamily` list that the system has. On PC, `system-ui` is Arial where that is installed, and lines may break elsewhere than in a page, which takes the font of the system. For letters that look the same everywhere, use a bitmap font.

**Text fields.** On a phone, a field opens the editor of the device and shows what is typed there. What a game takes away with `restrict` is gone from that editor too and has no part in `maxLength`. Words that an input method still composes stay until they are done. On iOS the buttons of the editor are in the language of the system, which is Chinese or English; in any other language they are in English. A field with `password` shows a dot for each character, in the editor and on the stage. On a PC the keyboard types into the field. The arrow keys, Home and End move the caret, Shift selects, Backspace and Delete remove, a click places the caret and a drag selects. Enter finishes a field of one line and Escape cancels it. The input method of the system types Chinese, Japanese and Korean there, and the words it still holds stand in the field with a line under them. Command on a Mac, or Ctrl elsewhere, with C, X, V and A copies, cuts, pastes and selects all. On a PC a field with `password` shows dots, is typed without an input method and is not copied.

**Sound.** `createBrowserAudio` gives the mixer of the player, whose `decode` and `stream` take the files of the package. `decode` also takes a 16-bit PCM WAV that the game computes. On PC, Android and iOS a game sounds as it does in a page:

- The `pitch`, `rate`, `pan` and volume of an effect can change while it plays.
- The effects of `game.sfx.define` and the music that `game.music` composes are heard.
- Music and loops go on from their place after a pause, or begin at a place that you give: WAV, MP3 and Ogg files alike, and AAC on Android and iOS.
- `mixer.suspend()` holds every sound in its place, and `mixer.resume()` lets them go on.
- Up to 32 sounds play at once. One more stops the least important, by the rules of a page.

On Android the system's player plays MP3, Ogg and AAC files, and differs from a page in two ways. A loop is silent for about 0.15 seconds each time that it goes round, and a sound begins about 0.1 seconds later than a WAV file does. Use WAV files for loops without a gap and for sounds that must be heard at once.

On HarmonyOS the same holds for WAV files and for the sounds that a game computes. The system's player plays MP3, Ogg and AAC files. They go on from their place after a pause and begin at a place that you give, but they take no `pan`, `rate` changes their speed and leaves the pitch to the system, and a loop can be silent for a moment where it joins. Before API 20 they keep their own speed. This was checked on a computer only, and not yet on a HarmonyOS device.

The `playbackRate` of an `Audio` element changes the pitch as well, which a page keeps by default. The native mixer has no limiter as `play` has in a page, so many loud sounds at once can clip. `game.music` computes a piece before it first plays it, and the picture stands still for that time: about a second on an iPhone 15 Pro Max and about 0.1 seconds on an Android phone. Play it first on a loading screen. The last three pieces are kept.

The packer names each sound file that the player cannot play, with the reason, in its result and under `silentSounds` in `wing-build.json`: files over 16 MiB, WAV files other than 16-bit PCM in mono or stereo, formats that no package takes such as `.opus` and `.flac`, AAC, M4A and Opus on PC, and Ogg files for iOS that cannot be converted. iOS does not play Ogg, so the Mac that packs the game turns such a file into AAC of the same length, and only one that its system cannot read is named.

**Mouse.** A PC game is told of five mouse buttons, moves and hover while none is held, the wheel and two fingers on a trackpad, with the button numbers of a page. The canvas hears no `click` and no `contextmenu`: for the right button, read `button` in `pointerdown`. The lists and scroll areas of `createSkinUi` follow the wheel, and the cursor takes `game.canvas.style.cursor`. This, and the input methods, the clipboard and the whole window of a PC, need the desktop host 0.2.0. An earlier host tells a game of the left button only.

**Colours.** A page mixes colours by their sRGB codes, and a native player mixes light. What covers only a part of what is under it, or adds light to it, is converted for the ground that is there, so that it looks as it does in the page. This goes for fills, gradients, pictures and the blends `'add'` and `'screen'`. Where what is under it has about one colour, a fill in one colour hardly differs from the page, by about one level of 255, and so does a shape of many colours that stays as it was drawn, with gradients or without. A picture that is half there is converted for the mean of its colours, and what is near that mean is as right. Of a skeleton that fades, each part is converted for its own mean, and a group that a colour matrix makes half there for the mean of all that is in it. Over a ground that is both dark and bright, a fill in one colour that takes at least 1/64 of the stage, such as the veil behind a window, and a smaller one in a strong colour, takes two draws of the frame. It is then 1 to 7 levels off on average, and at most about 26, over black. It takes one where there is no room for two, or where a frame has more than 48 of the smaller ones. A shape and the line around it may differ in colour, up to four colours in one shape. Inside a node with an effect a fill always takes one draw. Where the effect leaves all colours as they are, as for a veil with a hole in it, a rectangle in one colour gets the colour and the opacity that come nearest to the page over all that is under it. That is 2 to 10 levels off on average over a ground that is both dark and bright, and about 20 for a strong colour. The rest has one opacity for its three channels: gradients, other fills of one draw, pictures that are half there over such a ground, the soft dots of any picture, and shapes and pictures of less than 1/1024 of the stage that move. These are about 7 levels off on average, and a gradient that is not over another part of its own shape only a few, as it is converted for the mean brightness of what is under it. One in a strong colour over black can be about 70 levels too bright in one channel. Light that is added is converted for the mean colour of what is under it, so it is too bright over the brighter side of a ground that is both dark and bright. What is inside a filter, a mask or a colour matrix is converted for what was drawn there before it. Light is converted there only over a picture or a shape that fills an upright rectangle and hides what is under it, and what reaches beyond it stays as it is. Light over the world of a 3D game is not converted. Neither are the soft edges of a blur, a glow or a shadow, which are a little brighter and wider than in a page. The blend `'erase'` shows the background colour of the game on the stage, as in a page. Inside a node with an effect it takes away what that node has drawn until then, and over the world of a 3D game what the interface has drawn, so what is behind shows through. A hole in a dark veil is made this way. What erases only a part, as a soft edge, a gradient or a faint picture does, is converted for the mean of the colours that it erases from, and for what shows through them. This takes the desktop host 0.2.0 or a player of RSDK 1.3.0. An earlier player leaves out such an eraser, and `onWarning` says so once. An interface over a world that erases counts as one of the eight nodes with effects of a frame. Each picture that adds light takes two more pages of the player's 64 MiB, and up to four for the flash of a skeleton. It is added as it is when they do not fit. A game that asks for `blendSpace: 'linear'` is drawn without a conversion and looks the same in both.

**`fit`.** `fit: 'expand'`, `'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'` and `'fixedWide'` fill the area that the app has on the screen of an Android, iOS or HarmonyOS device, and the whole window on PC, as they fill the window of a page. On HarmonyOS the system bars are put away, and `game.safe` leaves out what a cutout, the navigation indicator and any bar still cover. When that area changes, as when a window is resized on an iPad, `game.browser.onScreenChange` tells the game and `arrange` runs again. The packer looks in the code of the game for the word itself, as in `fit: 'fixedWidth'`, so write it out there.

**Vibration, motion and location.** On Android, iOS and HarmonyOS, `navigator.vibrate`, the events `deviceorientation` and `devicemotion`, and `navigator.geolocation` work as they are written for a page, with the units, the ranges of the angles and the three error codes of a page. The three angles are those of the device and do not turn with the picture. The system decides where `alpha` is zero, which need not be north, so `absolute` is `false`. On a phone that lies on a table with its screen up, `accelerationIncludingGravity.z` is about 9.8. Safari on an iPhone gives these numbers the opposite sign. The sensors work only while something listens to these events, and stop when the app goes to the background. An iPad does not vibrate, and a PC has none of the three. What is missing has no name in `navigator` or `window` either, so ask before you use it, as in `navigator.vibrate?.(60)`. On HarmonyOS this was checked on a computer only, and not yet on a device.

The packer looks for these names in the code of the game and asks for the permissions of what the game uses. A game that uses none of them gets no permission more. When the game first reads the location, the system asks the player, and after a refusal the game gets the error code 1. iOS and HarmonyOS show a sentence that says what the location is for. Write it in `wing.project.json` as `"locationPurpose"`, in one line of up to 200 characters. Without it the package has a general sentence in Chinese and English. When you submit the game, state in the store's privacy form what the location is for. If the game sends the location to a server, declare that in `native/ios/PrivacyInfo.xcprivacy` as well. WeChat and Douyin mini-games have motion and location too: see “Test a WeChat Mini Game” in `Wing/README.md`.

**A screen that stays awake.** `game.keepAwake(true)` keeps the screen from going dark while the player only watches. It works in the Android, iOS and HarmonyOS packages and in WeChat and Douyin mini-games as in a page, and needs no permission. `game.wakeLock` is then `'held'`. In the background it is `'hidden'`, and the screen is kept awake again once the game is back. `navigator.wakeLock.request('screen')` and `createBrowserWakeLock()` work as well. A PC package and a player older than RSDK 1.3.0 do not have it: `game.wakeLock` is `'unavailable'`, and the game goes on as before. The HarmonyOS part was built and checked on a computer only, and the mini-games with simulated platforms.

**Notch, cutout and home bar on iOS and HarmonyOS.** The stage reaches under them, and `game.safe` is what they leave free. A game that takes `viewport-fit=cover` out of the `viewport` meta tag of its page stays clear of them instead, as in a browser, and its `background` is around it. An iPhone keeps the orientation of the project. The window of an iPad can have any shape, and so can that of a HarmonyOS device that unfolds or shares its screen between two apps: a game with `orientation: 'landscape'` or `'portrait'` is shown whole, with bars, in a window of the other shape.

**Frames and sharpness.** `frameRate`, `renderMode: 'on-demand'`, `onFrameTiming`, `beforeRender`, `afterFrame` and `renderRetry` do what they do in a page. On a faster display the last frame stays between two of the game. A player always draws in its own pixels. `pixelRatio` sets how finely words are drawn, how many pixels `game.canvas` tells, and `devicePixelRatio`, and may be `'screen'` as well.

**Options without effect.** `play` takes `orientation`, `wholeWindow`, `backend`, `webgl2PageBatching`, `webgl2Sampling`, `inputMaxNodes`, `staticLayers`, `textWorkBudgetMs`, `textWorkBudgetWhen`, `measureSharedFrames` and `semantics` here, and they do nothing. There is no `browser.staticLayers` or `browser.scheduleTextWork`, so ask before you use one. The shape of the project's stage decides how the screen is held. `browser.drawFrame`, `browser.createParagraphLabel` and `browser.textureFromStaticGraphics` throw a `NotSupportedError`. The `photograph` of a game that the migration tool rewrote works here too. What is on the stage at that moment is painted on a canvas for `browser.textureFromCanvas`, in parts that take half of the time of a frame at most, so the game goes on and a phone may take a second or more. The `toDataURL` of that canvas throws, because a player has nowhere to save a picture. A player cannot load KTX2 pictures, so package PNG or JPEG files.

**Large frames.** A frame holds at most 4,096 draws, about 350 KB of corners and draws together, pictures up to what [the player tells](native-texture-memory.md) of its memory, 256 MiB on a phone, or 64 MiB in a player from before, and eight nodes with a filter, a mask or another effect. A game may have loaded more pictures than that: the player then holds those of the frame and the ones drawn last, and gets another one again with the first frame that shows it. At most 2,048 texts are there at once: one more is not shown, and `onError` of `createSkinUi` is told. Where there are more effects, masks stay before filters. A page has no limit for corners, so a frame with more of them is first made smaller in ways that show nothing. What is beside the stage or outside its clip takes no room. Shapes of many corners are packed more tightly. Of the shapes that stay the same from frame to frame, those that take most are painted into up to four pages of 4 MiB, and drawn from there. One that covers more than a whole page stays as it is. A shape that the game draws anew in every frame is never painted, so draw once what stays the same, and move its node. A frame that still holds more draws, corners or pictures is left out: the last one stays on the screen, `onWarning` and the player's log tell which limit it was, `game.browser.getFrameUsage().refusedFrames` counts it, and the game goes on.

## Substitutions in native 3D scenes

Wing 1.8.1 includes these substitutions in its native adapter. To use them with an existing native host, export the game again with the updated adapter.

A native player draws a scene from a bounded packet. Content that a browser draws and the packet cannot carry is replaced by its closest look for that frame, or left out alone, and the rest of the scene is drawn. The game keeps its own materials, geometries and lights unchanged. Each replacement adds one name to `game.adaptations`.

| Name | What the device shows |
| --- | --- |
| `clearcoat-as-roughness` | The base takes over the sharper highlight of its coat, in proportion to `clearcoat`. A metal keeps its own roughness. |
| `sheen-as-base` | An even base color becomes a little lighter in the color of the sheen. A surface with a map or vertex colors keeps its color. |
| `glass-as-thin` | Glass becomes one thin pane. It keeps the tint of its volume and loses refraction, reflections of a mirror and all maps. |
| `glass-as-opacity` | A tinted, partly transparent surface. This applies to glass with a base map, glow map or vertex colors, to double-sided, skinned and instanced glass, to glass past 256 panes in view, and to a `Water3D` past eight in view. |
| `toon-as-rough-standard`<br>`lambert-as-rough-standard`<br>`phong-as-standard` | A lit standard surface. The bands of a toon material become a smooth falloff. |
| `matcap-as-lit-color`<br>`light-map-as-glow` | The average color of the image, as a lit color with some glow or as a glow. |
| `ground-layers-as-one` | The terrain layer that covers the most ground keeps its detail. The color of all layers stays in the tint. |
| `back-side-as-front` | The far faces, as in a browser. The triangles are turned over for the device. |
| `tangents-from-uv` | A normal map follows its texture coordinates instead of the authored tangents. Its green keeps the side those tangents gave it. In a geometry that joins parts with both sides, the side of most triangles counts for all. |
| `wireframe-as-surface` | A faint transparent surface. |
| `depth-always-tested`<br>`cutout-writes-depth`<br>`surface-after-water` | The object takes part in the ordinary depth order. One with `depthTest` off can be hidden by what stands in front of it. |
| `unlit-hdr-as-emission`<br>`unlit-glow-as-color`<br>`trail-hdr-as-tint` | The same brightness, carried by the glow or the base color. |
| `multiply-as-normal`<br>`hard-particle-edges`<br>`geometric-depth-offset` | Ordinary blending, particles with hard edges where they meet a surface, and decals held apart by their distance only. |
| `unified-tone-mapping`<br>`custom-shader-base-material` | Tone mapping applies to every surface. An unregistered shader leaves its base material. |
| `engine-shader-base-material` | Skin, hair, eyes, silk and ground of many layers have shading of their own, which this player does not have. The standard material beneath them is drawn; ground wears the picture that stands in for its layers. |
| `temporal-as-single-frames` | `postProcess.temporal` gathers no frames: each frame is shown by itself. Turn on `postProcess.fxaa` for smooth edges. |
| `normalized-material`<br>`normalized-roughness`<br>`normalized-vertex-color`<br>`normalized-instance-color`<br>`normalized-light`<br>`normalized-shadow`<br>`normalized-scene`<br>`normalized-post-settings` | A value outside the supported range takes the nearest supported one. |
| `image-left-out`<br>`second-uv-image-left-out`<br>`image-without-uv-left-out` | The surface without that image: it was disposed or has no readable pixels (textures of compressed blocks, of half floats and streamed ones have none), it uses the second texture coordinates, or the geometry has no texture coordinates. |
| `image-limit`<br>`texture-mip-budget`<br>`linear-color-to-srgb` | A scene holds 95 images, or 89 with an environment. Past that, occlusion and roughness maps go first and base maps last. Large images are reduced, and linear color images are converted. |
| `environment-left-out`<br>`one-sky-image`<br>`sky-as-flat-color` | The sky and the environment share one cube image with square faces of at most 1,024 pixels, a power of two. |
| `light-probes-as-ambient`<br>`bright-sky-in-eight-bits` | Rooms take the plain light of the sky, as with `scene.indirectLight` switched off, so they are brighter than in a browser. A sky with more than eight bits a color uses its small eight-bit copy. |
| `lines-and-points-left-out`<br>`screen-layer-left-out`<br>`clipping-planes-left-out`<br>`custom-particles-left-out` | Thin lines, points, flat screen layers and particles with an unknown shader are not shown, and clipping planes cut nothing. Use `createFatLine3D` for lines and the game interface for flat layers. |
| `broken-geometry-left-out`<br>`broken-object-left-out`<br>`broken-instance-left-out`<br>`broken-rig-as-rigid` | An object with positions, a transform or bones that are not finite, or an index past its vertices, is not shown until it is repaired. Of a character drawn in several parts, only the parts moved by such a bone are missing. A skeleton without usable joints and weights moves nothing. |
| `particles-as-cpu-instances`<br>`crowd-as-posed-instances` | Built-in GPU particles move on the CPU. An instanced crowd with baked clips stands in the first pose of its first clip. Use ordinary skinned meshes for figures that must move. |
| `screen-effect-left-out` | Screen space reflections, automatic exposure, color tables, motion blur and the passes of `postProcess.passes` are not drawn. The other post settings are. |
| `render-scale-as-full` | `postProcess.renderScale` does nothing: the player sets the size of the scene itself. |
| `mass-as-plain-instances`<br>`mass-in-part` | Ordinary instance groups draw what the camera sees of a `MassInstances3D`. Levels change without dithering, and the coarsest model stands where the pictures of an impostor would. Each level draws the 4,096 instances nearest to the camera. |
| `geometry-in-pieces` | The same picture, in several draws. A single draw holds 16 MiB of vertices and 56 active joints. |
| `instance-limit`<br>`frame-limit` | A group shows 16,384 instances. A frame holds 128 different geometries, 64 MiB of them, 4,096 draws, 24,576 instances in 64 groups and 2,048 billboards. Objects that cover the least of the screen are left out. |
| `spot-light-as-point`<br>`point-light-with-range`<br>`point-light-limit`<br>`extra-suns-as-ambient`<br>`one-shadow-light` | A frame holds two directional lights, 264 point lights and one light with shadows. The eight nearest and brightest point lights stay as they are, and every other one has a range. |
| `volume-as-distance-fog`<br>`single-planar-reflection`<br>`reflection-left-out`<br>`opaque-water-as-reflector` | Volumetric fog becomes distance fog. One plane reflects, and transparent, instanced and skinned surfaces do not show it. A scene with `Lod3D` objects has no planar reflection. |

Compare the native picture with the browser when a name appears for something important. The names describe replacements, not errors. A packet that is refused for another reason, such as a wrong interface layer, still stops the frame.

## Optional balance updates

Use a fixed set of numeric parameters for the shipped game, following the principle of local defaults in [Firebase Remote Config](https://firebase.google.com/docs/remote-config). No Firebase dependency is required. By default Wing adds no tuning request. To opt in, place `mobile-tuning.json` next to `tuning.json` before building.

```json
{"url":"https://config.example.org/tidelight.json","keys":["glowWidth"]}
```

Serve a complete snapshot for the exact app and build over HTTPS. Android builds with this option fetch the two checksum-pinned RSDK network JARs from Maven Central or use `EGRET_ANDROID_MAVEN_REPO`. The other targets use their native network providers.

```json
{"appId":"com.example.tidelight","version":"1.0.0","versionCode":42,"revision":3,"values":{"glowWidth":16}}
```

The URL cannot contain credentials, a query or a fragment. Select at most 64 keys with numeric bounds and steps. The entire response must fit in 8192 ASCII bytes. Unknown keys, invalid steps, an old revision or a mismatched build discard the update. The last valid snapshot applies on the next cold start. To restore local defaults, send a higher revision with empty `values`. Publish a new version for changes to logic or features. Do not use settings to unlock unreviewed capabilities. For additional large assets, consider [Apple-hosted asset packs](https://developer.apple.com/help/app-store-connect/manage-asset-packs/overview-of-apple-hosted-asset-packs/) separately.
