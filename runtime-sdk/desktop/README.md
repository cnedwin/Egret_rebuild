# Desktop Runtime SDK host (prototype)

[简体中文](README.zh-CN.md)

`egret-desktop` is a native Windows, Linux and macOS host for games built on the Runtime SDK portable contract. It is a Rust program, not a web page in a wrapper: V8 runs the game script, the shared Rust decoder reads the 2D frame packets, and a wgpu renderer draws them with Direct3D 12, Vulkan, Metal or OpenGL. The same prepared scene runs on every back end.

This is the P0 prototype of the PC and Steam plan. It draws 2D games: `EGR2` quads and the advanced 2D project frames with alpha masks, affine clips, Spine two-colour tint and the blur and glow effect groups. On Direct3D 12, Vulkan and Metal it also draws World3D games with the composable features of the iOS host, among them shadows, reflections, water and the World3D post chain; see [World3D](#world3d). It shapes and draws text, decodes PNG and JPEG images, reads packaged assets, keeps saves and plays sound. A post chain in 16-bit floating point adds glow, colour grading and a vignette, and the stage is supersampled with game text drawn for its density; see [PC post chain](#pc-post-chain) and [Supersampling and text density](#supersampling-and-text-density). Cached static layers, the network bridge, the native text editor and Steam services are not implemented yet.

## How it is put together

| Part | Choice | Why |
| --- | --- | --- |
| Script engine | [`v8`](https://crates.io/crates/v8/158.1.0) 158.1.0, V8 15.8.62.23 | The same V8 15.8 line the Android player runs. A 4 MiB young-generation limit is the default; see [Memory](#memory). |
| Graphics | [`wgpu`](https://crates.io/crates/wgpu/31.0.1) 31.0.1 | One Rust renderer for D3D12, Vulkan, Metal and GL, built with Cargo alone. The WGSL shaders port the iOS Metal project and World3D shaders one to one. |
| Windows and input | [`winit`](https://crates.io/crates/winit/0.30.13) 0.30.13 | Window, mouse, keyboard, focus and occlusion events on all three systems. |
| Gamepads | [`gilrs`](https://crates.io/crates/gilrs/0.11.2) 0.11.2 | Windows.Gaming.Input on Windows, IOKit on macOS and evdev found through udev on Linux; the scene answers `navigator.getGamepads()` with what it reads. See [Keyboard, mouse and gamepads](#keyboard-mouse-and-gamepads). |
| Sound | [`cpal`](https://crates.io/crates/cpal/0.18.2) 0.18.2, [`lewton`](https://crates.io/crates/lewton/0.10.2) 0.10.2, [`nanomp3`](https://crates.io/crates/nanomp3/0.2.0) 0.2.0 | The mixer the Android and HarmonyOS players share, from `runtime-sdk/native`, played on the system's default output device through WASAPI, Core Audio or ALSA; Ogg Vorbis and MP3 are decoded in pure Rust. See [Sound](#sound). |
| Network | [`tokio`](https://crates.io/crates/tokio/1.54.2) 1.54.2, [`hyper`](https://crates.io/crates/hyper/1.13.1) 1.13.1, [`tokio-tungstenite`](https://crates.io/crates/tokio-tungstenite/0.29.0) 0.29.0, [`rustls`](https://crates.io/crates/rustls/0.23.49) 0.23.49 | The RSDK player network with the Android player's rules, HTTP/1.1 and WebSocket on one background thread, and TLS checked against the system's trust. See [Network](#network). |
| Text | [`cosmic-text`](https://crates.io/crates/cosmic-text/0.19.0) 0.19.0 with `swash` | Shaping, font fallback over the installed system fonts, and glyph outlines for fill and stroke. |
| Frame packets and saves | `runtime-sdk/native` with its `desktop` feature | The decoder, page store and save store the iOS and HarmonyOS hosts already use. |
| Scene script | `entry.mjs` and `scene.mjs` | The shared portable scene; text uses the same bounded JSON run descriptors as iOS. |

The game sees the same bridge as on iOS: timers, assets read whole or in chunks, saves, texture pages, glyph atlases and whole-run text, and the network when the scene has a profile. Frames are captured in JavaScript, decoded in Rust and recorded into one command buffer, as on the other native hosts.

## Back ends and fallback

`--backend auto` tries D3D12, then Vulkan, then GL on Windows; Metal on macOS; Vulkan, then GL on Linux. A software adapter (WARP, lavapipe, llvmpipe) is refused unless `--allow-software` is given; then the same back ends are tried again for a software adapter after every hardware attempt has failed. On macOS wgpu compiles GL only together with ANGLE, so `--backend gl` reports that no adapter is available there; macOS always has Metal. The run report lists every attempt.

The GL back end is wgpu's own; on Linux it goes through EGL. Windows builds made in `runtime-sdk/desktop/host` take it through ANGLE on Direct3D 11 instead of WGL: the directory's `.cargo/config.toml` sets `cfg(windows_angle)`, which wgpu reads when it is compiled. Such a build needs ANGLE's `libEGL.dll` and `libGLESv2.dll` beside the executable or in a directory given with `--library-dir`; without them only the GL attempt fails, and the run report gives the reason. On the Windows test machine this path drew every pixel corpus, the reference scene and Tidelight pixel-identical to D3D12, on the discrete GPU, so on 2026-12-20 it was chosen as the compatibility tier for Windows machines without D3D12 or Vulkan, in place of the design's OpenGL ES 3.0 through ANGLE with the existing Rust GLES renderer, which keeps serving Android and HarmonyOS only.

In a window one present pass copies the finished frame into the swapchain. On D3D12, Vulkan and Metal the swapchain is sRGB and the hardware encodes on write. On the GL back end it is plain 8-bit and the present shader encodes sRGB. wgpu copies its GL swapchain into the window with a blit and turns sRGB conversion off for it; under OpenGL ES, and so through ANGLE, that only stops the encoding on write, while an sRGB source is still decoded on read, and the window shows linear values. On 2026-12-21 a capture of a window on the Windows development machine matched the host's own frame with the encoding left out, to 3.4 code values on average against 55.7 for the frame as drawn: shadows went nearly black and gold turned orange. The capture did not record its back end; it was taken while GL windows ran there. `--swapchain srgb` or `linear` picks the swapchain for one run, and the run report gives `swapchain`, its format and whether the `surface` or the `shader` encodes. Pixel corpora, `--screenshot` and the browser comparison read the host's own textures, so only a capture of the screen shows what a window displays. The record is [`desktop-host-window-colour-20261221.json`](../../verification/devices/desktop-host-window-colour-20261221.json). Captures of the screen on that machine, taken by a DPI-aware process from the Fogharbor title in a 1440×810 window, then matched the host's own frame to within 0.2 code values on average on D3D12, Vulkan and GL and on both GPUs; `--swapchain srgb` on GL reproduced the fault, 56 code values away. The record is [`desktop-host-window-colour-windows-20261221.json`](../../verification/devices/desktop-host-window-colour-windows-20261221.json).

Direct3D 12 compiles the HLSL that wgpu writes with DXC when `dxcompiler.dll` from DirectXShaderCompiler v1.8.2502 or later sits beside the executable or in a directory given with `--library-dir`, and with FXC otherwise. Every Windows installation has FXC, which wgpu describes as old, slow and unmaintained. `--dx12-compiler dxc` or `fxc` forces one, and the run report names the one used.

Before it loads any graphics library, a Windows host narrows the process's library search to its own directory, the directories given with `--library-dir` and System32. It never searches the current directory or PATH. In the second Windows round a copy of ANGLE that an installed desktop application had put on PATH stood in for a missing one; a library planted in either place could be loaded the same way. The run report's `libraries`, written also when no adapter opened, says where `libEGL.dll`, `libGLESv2.dll` and `dxcompiler.dll` came from, as `host`, `library-dir`, `system` or `elsewhere`, never as a path.

On Windows the executable also exports `NvOptimusEnablement` and `AmdPowerXpressRequestHighPerformance` with the value 1. The switchable-graphics drivers of hybrid laptops read them and run the program on the discrete GPU, also where the driver rather than wgpu picks the GPU, as for GL. `verify.mjs` checks both exports.

## Build

Install Node 26.7.0, pnpm 11.25.0 and Rust 1.100.0. Windows also needs the Visual Studio C++ build tools. The `v8` crate links a prebuilt static library; download the one for your target from its [v158.1.0 release](https://github.com/denoland/rusty_v8/releases/tag/v158.1.0), check its SHA-256 and name it in `RUSTY_V8_ARCHIVE`:

| Target | File | SHA-256 |
| --- | --- | --- |
| Windows x64 | `rusty_v8_release_x86_64-pc-windows-msvc.lib.gz` | `6eda664328789d105601de0388a136ab603c291a1ae2b77e6be99faae0b71745` |
| Linux x64 | `librusty_v8_release_x86_64-unknown-linux-gnu.a.gz` | `c5182b69b5530da17d086a99deb595509af439cc26cc3612713087ebd75b7894` |
| macOS arm64 | `librusty_v8_release_aarch64-apple-darwin.a.gz` | `f122dc10a7007ed2f7473c3f99abef18d728f78b12bbc110ebf3254bd5d21985` |

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix ./work/desktop-bundler --no-save --ignore-scripts esbuild@0.28.2
export RUSTY_V8_ARCHIVE=<downloaded archive>
(cd runtime-sdk/desktop/host && cargo build --locked --release)
```

Build in `runtime-sdk/desktop/host`: Cargo reads the directory's `.cargo/config.toml`, which a Windows build needs for ANGLE, only when it runs there, and a `RUSTFLAGS` variable in the environment replaces it. The first build fetches the [locked crates](host/Cargo.lock).

For the GL tier on Windows, put `libEGL.dll` and `libGLESv2.dll` from an ANGLE build beside the executable or pass their directory with `--library-dir`, and do the same with `dxcompiler.dll` for DXC. A test machine can borrow the two ANGLE libraries from an installed Chromium-based browser whose `libGLESv2.dll` is a full build of several megabytes; on the test machine Edge 159 shipped neither file and one Chromium build shipped empty stubs without exports. The workflow looks through the browsers installed on its runner. Which builds a game ships, and their notices, are not decided yet.

## Prepare and run a scene

`prepare.mjs` bundles a scene directory: the default reference game, or a prepared project such as the native project Wing writes for a template.

```sh
node runtime-sdk/desktop/prepare.mjs --esbuild ./work/desktop-bundler/node_modules/esbuild --out ./work/desktop-scene
<target dir>/release/egret-desktop --scene ./work/desktop-scene
```

Add `--project <dir>` to bundle a prepared project, and `--network <network-profile.json>` to let it reach the origins the profile lists; see [Network](#network). A shipped game keeps its scene in a `scene` folder beside the executable, or in `Contents/Resources/scene` of a macOS bundle, and needs no argument. `--id` and `--title` give the scene the game's identifier and name, and `--icon` its icon; see [Package for players](#package-for-players).

| Option | Effect |
| --- | --- |
| `--backend auto\|dx12\|vulkan\|metal\|gl`, `--allow-software` | Choose the graphics back end, and admit a software adapter. |
| `--dx12-compiler auto\|dxc\|fxc` | The Direct3D 12 shader compiler; `auto` takes DXC from beside the executable or a `--library-dir`, or else FXC. |
| `--library-dir <dir>` | Windows only: also search this directory for ANGLE and DXC. Repeatable; PATH is never searched. |
| `--headless --frames N` | Draw offscreen without a window; `--fixed-step` advances the game clock exactly one frame interval per frame, starts `Date` at a fixed epoch and seeds `Math.random()`, so the same inputs give byte-identical frames. |
| `--tap FRAME:X:Y` | Headless only: press at a logical point for two frames. Repeatable. |
| `--key FRAME:down\|up:CODE` | Headless only: send a key at a frame, named by its DOM `code`, such as `ArrowRight`, `Enter` or `KeyD`. Repeatable. |
| `--pad FRAME:CONTROL=VALUE` | Headless only: set a control of a scripted standard pad at a frame: a button (`a`, `b`, `x`, `y`, `l1`, `r1`, `l2`, `r2`, `select`, `start`, `l3`, `r3`, `up`, `down`, `left`, `right`, `home`) from 0 to 1, or a stick axis (`lx`, `ly`, `rx`, `ry`) from −1 to 1. Repeatable. |
| `--audio-out mix.wav` | Headless only: write the game's sound mix as 48 kHz 16-bit stereo WAV, one frame interval per frame, so the same inputs give the same bytes; at most twenty minutes are kept. |
| `--screenshot out.png`, `--report out.json` | Read back the last frame; write timings, memory, adapter and failure. |
| `--save-dir <dir>` | Keep saves here instead of the per-user data folder: `%APPDATA%\Egret\<id>\saves` on Windows, named by the identifier the scene was prepared with, or by the scene folder without one. A relative folder is taken from the working directory. |
| `--test-ca <ca.pem>` | Development only: check loopback origins against the certificate authorities in this PEM file, and no other origin. See [Network](#network). |
| `--scale S`, `--no-vsync`, `--unpaced`, `--v8-flags "..."` | Offscreen stage scale, presentation and pacing, extra V8 flags. |
| `--post on\|off`, `--post-look JSON` | The PC post chain, on by default; `--post-look` sets look fields for one run. See [PC post chain](#pc-post-chain). |
| `--warm-pipelines on\|off` | Build every World3D pipeline on background threads from the start, the default, or each on the render thread when a frame first needs it. See [World3D](#world3d). |
| `--supersample 1\|2\|auto` | Stage pixels per output pixel in each direction. `auto`, the default, starts at 2 and in a window falls back to 1 when frames cannot keep up. See [Supersampling and text density](#supersampling-and-text-density). |
| `--power high\|low` | On a machine with two GPUs, ask for the discrete one, the default, or the integrated one. |
| `--swapchain auto\|srgb\|linear` | The window's swapchain. `auto`, the default, is linear on the GL back end, where the present shader encodes sRGB, and sRGB elsewhere. See [Back ends and fallback](#back-ends-and-fallback). |
| `--check-fixtures <dir>` | Draw the shared pixel corpora written by `check-wgpu-project.mjs`. |

In a window the output has the window's physical pixels: a 960×540 game opens at 1920×1080 pixels on a display at twice the density, and a larger window draws more. The window stays hidden until the game gives its size and its first frame has been presented at that size, so it opens once, with its picture. A game slow to start still shows its window after three seconds, and one slow to draw a second and a half after giving its size. Offscreen, `--scale 2` gives the same output. Shapes, images and text are rasterized at the stage size, which supersampling makes twice the output's in each direction, not enlarged from the logical size.

## Package for players

`package.mjs` puts a prepared scene and a built host into one new folder, which players run and a Steam depot can take as it is:

```sh
node runtime-sdk/desktop/prepare.mjs --esbuild ./work/desktop-bundler/node_modules/esbuild --project <prepared project> \
  --out ./work/kite-scene --id com.example.kite --title Kite --icon ./art/kite-icon.png
node runtime-sdk/desktop/notices.mjs --out ./work/kite-notices.txt
node runtime-sdk/desktop/package.mjs --scene ./work/kite-scene --host <target dir>/release/egret-desktop \
  --out ./work/Kite --name Kite --notices ./work/kite-notices.txt
```

- The host goes in under the game's file name: `Kite.exe` beside `scene/` on Windows and `Kite` beside `scene/` on Linux. On macOS it is a `Kite.app` bundle whose `Info.plist` carries the identifier, the name and the version, with the scene in `Contents/Resources/scene`. The platform is read from the executable's first bytes, and a package is made for the system whose host it holds.
- The identifier names the folder the saves go in (`%APPDATA%\Egret\<id>\saves`, `~/Library/Application Support/Egret/<id>/saves` or `$XDG_DATA_HOME/Egret/<id>/saves`), so that two games never share one; the title names the window and the failure dialog. A scene prepared without them falls back to its folder's name and `Egret`.
- `--icon` gives the game its icon: a square PNG at least 64 pixels wide, of any standard kind, which the scene keeps as `desktop-icon.png`, no wider than 1024 pixels. `package.mjs` writes it into a Windows executable as icon group 1, at 16, 20, 24, 32, 40, 48, 64 and 256 pixels, in a resource section it adds after the last section, so no byte the linker wrote moves and the host's other resources are kept. On macOS it is the bundle's `AppIcon.icns`, named by `CFBundleIconFile`, with the entries iconutil writes; its 16 and 32 pixel pictures are compressed ARGB channels, because iconutil read PNG data in the `icp4` and `icp5` entries as noise. A window takes the executable's icon on Windows, at the sizes of its title bar and taskbar for the display's scale, and the scene's PNG under X11; macOS and Wayland take no icon from a window. A package without an icon keeps the system's.
- A Windows executable becomes a program of the windows subsystem, so no console opens beside the game. A failure is shown in a dialog, and a parent that passes standard output and error, such as a script or CI, still receives them. `--console` keeps the console. Packaging writes the executable's checksum and refuses a signed host, whose signature it would break: sign the executable of the package instead. These steps edit the file in JavaScript and need no Windows tool.
- `--dxc-dir` and `--angle-dir` add DXC (`dxcompiler.dll`, and `dxil.dll` when there is one) and ANGLE (`libEGL.dll` and `libGLESv2.dll`) to a Windows package, each from a folder of its own that holds its license files. The texts of those files go into the package's notices under the component's name. A component without license files is refused, and only a Windows package takes one.
- `notices.mjs` lists every crate the host links for a target (`--target`, the local one by default), read from `cargo metadata`, with its license expression and license files; a text shared by several crates is printed once. A crate that ships no license file is given the repository's Apache-2.0 text when it offers Apache-2.0, and the MIT text under its authors when it offers MIT. The v8 crate ships no license texts for itself, for V8 or for the projects its static library holds, such as ICU, Abseil and libc++. The repository keeps them in [`third-party/rusty-v8-158.1.0.NOTICES`](../../third-party/rusty-v8-158.1.0.NOTICES): 23 texts, each as it came after the address it was copied from, every address pinned to the commit that rusty_v8 158.1.0 builds. They serve that version of the crate only; with another version, or without the file, the notices begin with `Status: incomplete` and name what is missing. `--check-v8-library <archive>` reads the symbols of a V8 static library with `llvm-nm` or `nm` and refuses one that holds a project the notices leave out; CI checks the Windows and Linux libraries, and the macOS one was checked on the development Mac. See the [record](../../verification/devices/desktop-host-v8-notices-20261221.json).
- All of a package's notices are in one file, `licenses/egret-desktop-third-party.txt`: the host's notices, then each Windows component with the texts of its license files. A text keeps its lines as they came; only line ends and a byte order mark change, and a UTF-16 license file is read as such.
- `egret-package.json` records the platform, identifier, name and version, the size and SHA-256 of the host, of the executable as packaged (with its subsystem on Windows) and of each component with the names of its license files, the icon with its size, digest and where it went, a digest of the scene's files and the status of the notices.

Wing makes the same package in the publish dialog of the desktop workbench (PC, local build) and on the command line:

```sh
egret-wing mobile build pc <game directory> --format folder --out <new folder>
```

Wing freezes the project and writes the portable project it writes for the native mobile targets. It prepares the scene with the application identifier and name of the release settings, and takes the prebuilt host of the kit's sources ([Prebuilt hosts](#prebuilt-hosts)) or builds the host with Cargo from the matching RSDK, in `<Wing home>/cache/desktop-host` or `CARGO_TARGET_DIR`. It then lists the notices of a host it built and packages the game under the release's English name. `EGRET_DESKTOP_HOST` names a host that is already built, with its notices beside it as `egret-desktop-third-party.txt`; `EGRET_DESKTOP_DXC_DIR` and `EGRET_DESKTOP_ANGLE_DIR` name the Windows components. A first Cargo build downloads the crates and the V8 static library and takes several minutes. The game's drawn icon becomes the package's when it is a PNG the packaging takes; otherwise `wing-build.json` gives the reason in `iconSkipped`, and a game without a drawn icon keeps the system's. A project that uses EGS online services is refused, as for the native mobile targets, because Wing's native boot has no EGS transport yet.

On the development Mac, Wing packaged `kitewake` and `tidelight` as bundles. The packaged `kitewake` drew the same frame as the host given the scene directly, and its first frame took 1.3 s at the first start, against 0.33 s afterwards, while Metal filled the cache of the new executable. The [Desktop Runtime SDK workflow](../../.github/workflows/desktop-runtime.yml) packages `tidelight` through Wing on Windows and Linux and runs the executable in the package. See the [record](../../verification/devices/desktop-host-package-macos-20261221.json).

On the development Mac on 2026-12-21, Wing packaged `tidelight` with its 512-pixel icon and the host of this change. plutil accepted the `Info.plist`, iconutil read every entry of `AppIcon.icns`, and its 16 and 32 pixel ARGB entries were byte for byte the 782 and 3,115 bytes that iconutil writes for those pictures; the packaged executable ran 60 offscreen frames on Metal. All twelve Wing template icons, 192 to 512 pixels, nine with an alpha channel and three without, read and passed. The resource section was checked on synthetic 32-bit and 64-bit executables, and Xcode's `llvm-objdump` read its headers, section table and resource directory entry. CI packages `tidelight` on Windows and compares the icon the shell gives the executable with the drawn icon at 32 pixels. The title bar, taskbar and Explorer on a Windows desktop, a display scale other than 100 % and the window icon under X11 remain to be seen. The record is [`desktop-host-icon-macos-20261221.json`](../../verification/devices/desktop-host-icon-macos-20261221.json).

## Steam builds

`steam.mjs` stages the packages of one game as a build for Steam: a new folder laid out as the ContentBuilder of the Steamworks SDK, holding the app build script that steamcmd runs.

```sh
node runtime-sdk/desktop/steam.mjs --app <app ID> --depot <Windows depot ID>=./work/Kite-windows \
  --depot <macOS depot ID>=./work/Kite-macos --depot <Linux depot ID>=./work/Kite-linux --out ./work/kite-steam
steamcmd +login <account> +run_app_build "$PWD/work/kite-steam/scripts/app_build_<app ID>.vdf" +quit
```

- Each `--depot` gives a depot ID from Steamworks and a package that `package.mjs` made, or the folder Wing wrote, whose `wing-build.json` leads to the package. A build holds at most one package for each system, all of one game and version. `content/<depot>/` takes a copy of each package, `scripts/app_build_<app>.vdf` maps each depot's folder to the root of the install folder, and `output/` takes steamcmd's logs, manifests and cache. The script uses the path separator of the system it is staged on, `\` on Windows, as the samples of the SDK do.
- A package is refused unless it is unchanged since it was packaged, apart from a signature added to its executable afterwards (a certificate table on Windows, `_CodeSignature` in a macOS bundle), carries complete notices and has an identifier, which names the folder of its saves. Links and other special files are refused; the files that file managers leave, such as `.DS_Store`, are left out.
- `--preview` makes a build that steamcmd only lists and does not upload. `--branch <name>` sets the build live on a beta branch; Steamworks sets a build live on the default branch only from its own pages, so `default` and `public` are refused. `--desc` replaces the build's description, by default the name, the version and the systems.
- `steam-build.json` records each depot's system, processors, launch option, files, bytes and a digest of its content, and what Steamworks needs to know of it: the libraries a Windows executable imports, with the Visual C++ runtime when it needs it, the newest glibc version and the libraries a Linux executable needs, and whether a macOS bundle was signed. The command prints the same as notes, with the settings below.
- In Steamworks, give each depot its operating system and add it to the packages that sell or grant the game; a macOS or Linux depot that is in no package is not installed. The launch options are `Kite.exe` on Windows, `Kite.app` on macOS, as Steam prefers the bundle, and `Kite` on Linux. When the Windows executable imports the Visual C++ runtime, select the Visual C++ 2015-2022 redistributable for the app. The macOS host is built for Apple silicon only; say so in the macOS requirements of the store page.
- Steam Auto-Cloud keeps the saves without code in the game: root `WinAppDataRoaming`, subdirectory `Egret/<id>/saves`, pattern `*`, recursive, OS `[Cross-Platform]`, with root overrides to `MacAppSupport` on macOS and `LinuxXdgDataHome` on Linux. The save store keeps a lock, a journal and a folder for each key under that folder, so the path must be recursive. Saves belong to the system's user, not to a Steam account: two Steam accounts that play under one user of the system share them.
- `--upload --login <account>` runs steamcmd after staging. steamcmd asks for the password and the Steam Guard code in the terminal, and the script never takes a password; use a build account that may only edit app metadata and publish app changes. steamcmd writes a build's errors to the logs in `output/`, not to its console. Stage and upload macOS and Linux depots on macOS or Linux, because a copy made on Windows loses the executable bit.

On the development Mac on 2026-12-21, the folder Wing wrote for `tidelight` was staged with placeholder IDs: 119 files and 84.1 MB, `.DS_Store` left out and the executable bit kept, and the copied game ran 60 offscreen frames on Metal. Its executable carries only the ad hoc signature of the linker, so the bundle is recorded as unsigned. CI stages the package it makes on Windows and Linux and prints the imports and the glibc version. No app ID exists yet, and steamcmd has not run. The record is [`desktop-host-steam-build-macos-20261221.json`](../../verification/devices/desktop-host-steam-build-macos-20261221.json).

## Prebuilt hosts

A player's package needs a host built for its system, and building one takes Rust, and several minutes the first time. [`desktop-host-release.yml`](../../.github/workflows/desktop-host-release.yml) builds the host for Windows x64, Linux x64 and macOS on Apple silicon. For a tag `desktop-host-v<version>`, whose version is the one in the host's `Cargo.toml`, it publishes them on a GitHub release of that tag:

- `egret-desktop-<target>` (with `.exe` on Windows) and `egret-desktop-third-party-<target>.txt`, the host and its complete notices;
- `desktop-host.json`, which names the version, the commit, the digest of the sources the hosts were built from and each file's size and SHA-256, and `SHA256SUMS`.

`release.mjs source` prints the version and the digest of the sources: the Cargo files, sources and headers of `runtime-sdk/desktop/host` and `runtime-sdk/native`, by path and SHA-256. `release.mjs stage` puts a built host and its notices under the names of the release, and refuses a host of another system or processor and notices that are not complete. `release.mjs merge` joins the staged targets into `desktop-host.json` and `SHA256SUMS`, and refuses targets of another version or of other sources. A pull request that changes the workflow builds the hosts without publishing them, and the Desktop Runtime SDK workflow stages the hosts it builds in the same way. The Linux host is built on Ubuntu 22.04, the oldest hosted Ubuntu, so that it asks the least of the player's glibc.

A Wing PC build given no host takes the host of its own system from the release of the kit's host version, and only when the release's source digest is the one of the kit's own sources, so that a host never runs a scene prepared by other sources. Wing checks every file against the SHA-256 that `desktop-host.json` records and that GitHub gives, and keeps the host under `<Wing home>/desktop-hosts/<version>/<target>/`, where every later build on a kit of that version finds it without the network; versions are kept side by side. Offline (`EGRET_WING_ENGINE_OFFLINE=1`), without a matching release, or with a kit from before prebuilt hosts, Wing builds the host with Cargo as before, and `wing-build.json` gives the reason in `hostReleaseSkipped`. A build that took a released host records its version, target, tag, source digest and commit in `hostRelease`. `EGRET_WING_ENGINE_RELEASES` names other releases, as it does for the engine.

On the development Mac on 2026-12-21, the host of this branch was staged and joined as a release of version 0.1.0 and served from 127.0.0.1 as the GitHub API lists a release. With no Cargo on its path and a new home folder, Wing packaged `tidelight` with the downloaded host after four requests, and a second time with the kept host after none; the packaged game ran 60 offscreen frames on Metal. Version 0.1.0 was then published as a prerelease from commit 080927fa7, once the three builds had passed on the pull request; built again for the tag, the Linux and macOS hosts came out byte for byte the same as on the pull request, while the Windows executable did not. Its Windows host imports the Visual C++ runtime (`VCRUNTIME140.dll` and `VCRUNTIME140_1.dll`), so a Steam depot of it needs the Visual C++ redistributable, and its Linux host needs glibc 2.35 or later. On the development Mac, Wing then took the macOS host from GitHub with no Cargo on its path and checked it against the digests of the release, built `tidelight` a second time offline with the kept host, and the game ran 60 offscreen frames on Metal. The records are [`desktop-host-release-macos-20261221.json`](../../verification/devices/desktop-host-release-macos-20261221.json) and [`desktop-host-v0.1.0-20261221.json`](../../verification/releases/desktop-host-v0.1.0-20261221.json).

## PC post chain

The post chain is on by default. The game then draws into a stage in 16-bit floating point (`Rgba16Float`) rather than 8-bit sRGB. Blending still happens in linear light, so a frame differs from the 8-bit one only by rounding, except where additive draws overlap: there light passes one instead of clipping, and the excess feeds the glow. After each frame the host:

1. averages the stage down until a texel covers `footprint` logical pixels, so that thin strokes such as text stay under the threshold;
2. keeps what passes a soft threshold on the largest channel. The threshold rises toward the brightness averaged four times wider, by `surround`, so that a wide pale area glows at its edges while a small light glows whole;
3. blurs the result through `levels` half-size levels with a 13-tap filter and rebuilds it upwards, mixing each smaller level in by `scatter`;
4. screens the glow over the stage, so that what the game drew is unchanged where nothing glows, white stays white and the glow never clips;
5. grades in display values (contrast, saturation, warm highlights and cool shadows), darkens the corners along the frame's own ellipse, adds film grain if asked and a fixed dither of one code value, and writes the 8-bit sRGB image that the window presents and `--screenshot` reads.

| Field | Default | Meaning |
| --- | --- | --- |
| `threshold`, `knee` | 0.35, 0.2 | Linear level of the largest channel from which an averaged texel glows, and the width of the soft knee below it. |
| `surround` | 1 | How far the threshold rises toward the brightness around a texel; 0 keeps it fixed. |
| `footprint` | 4 | Logical pixels averaged into one texel before the threshold. |
| `bloom`, `scatter`, `levels` | 1.2, 0.55, 3 | Strength of the glow, how much each wider level adds, and how many levels lie below the threshold level. |
| `exposure`, `contrast`, `saturation` | 1, 1.06, 1.08 | Applied before and in the grade. |
| `warmth`, `vignette`, `grain` | 0.6, 0.3, 0 | Warm highlights and cool shadows, corner darkening, and film grain that changes every frame. |

A scene sets its look in `desktop-scene.json`, for example `"post": {"bloom": 1.5, "vignette": 0.2}`, or turns the chain off with `"post": false`. `--post-look '{"bloom":0.8}'` sets fields for one run and `--post off` turns the chain off. Unknown fields and values out of range are refused. The run report's `post` gives the look, the pyramid's sizes and bytes, or why the chain is off; an adapter that cannot render, blend and filter `Rgba16Float` draws as before and reports `"reason":"unsupported"`. The chain grades the whole frame, the interface included, because the frame packet does not mark interface draws.

On the development Mac at `--scale 2`, before supersampling was added, when the stage was the output:

| Frame | Stage | Mean channel change | Mean luma, off → on | Post-chain bytes |
| --- | --- | --- | --- | --- |
| Fogharbor title screen, frame 40 | 1920×1080 | 9.68 | 91.3 → 96.8 | 14,160,960 |
| Fogharbor battle, frame 61 | 1920×1080 | 6.37 | 75.4 → 72.3 | 14,160,960 |
| Tidelight first level, frame 200 | 900×1600 | 9.31 | 103.0 → 107.5 | 9,833,200 |

With the chain off the stage stays 8-bit sRGB: both games' frames were byte-identical to captures made before the change, and the 4,762 pixel-corpus probes still pass. With it on, two runs of the same inputs gave byte-identical frames. The median GPU wait went from 1.01 to 1.05 ms for the Fogharbor battle and from 0.58 to 0.93 ms for Tidelight, and a 1920×1080 window held 16.67 / 18.48 ms at p50 / p99 with the chain on. The half-float stage itself takes 8 bytes a pixel instead of 4.

The defaults were chosen on these two games. With a fixed threshold and five wider levels mixed in by 0.75, Tidelight's pale moon washed the night sky lavender and the mean luma rose from 103.0 to 122.3. Raising the threshold with the surround and keeping three levels left the sky deep blue with a thin glow along the moon's edge, while Fogharbor's lantern and the player's light kept their glow and its interface text gained none. The record is [`desktop-host-post-macos-20261220.json`](../../verification/devices/desktop-host-post-macos-20261220.json).

On the Windows laptop of the measurements below, with its RTX 5090 Laptop GPU, the pixel corpora passed on D3D12, Vulkan and GL through ANGLE, every back end rendered the half-float stage, two runs with the chain on were byte-identical, and the three back ends stayed within one level of each other. The chain changed Tidelight's frame by a mean of 9.36 levels, the Fogharbor battle by 6.37 and its title screen by 9.19; the median GPU wait rose by about 0.07 to 0.1 ms, and a 1440×810 window held 16.65 / 17.38 ms on D3D12, 16.64 / 17.61 ms on Vulkan and 16.66 / 18.15 ms on GL at p50 / p99. With `--post off` the frames were byte-identical to the previous build's. The record is [`desktop-host-post-windows-20261220.json`](../../verification/devices/desktop-host-post-windows-20261220.json). Other GPUs and a look for each Wing template remain to be checked.

## Supersampling and text density

The browser build draws at the screen's resolution without antialiasing: a Graphics edge stays stepped unless the game sets `smoothing`, and a sprite drawn at a scale that is not a whole number gets pixels of uneven width. The desktop host supersamples instead. The stage has twice the output's pixels in each direction unless the GPU cannot keep up, every draw is rasterized at that size, and each frame is averaged down in linear light. With the post chain on, the composite reads the stage once at each output pixel's centre, where one bilinear tap averages the two-by-two stage pixels around it; with the chain off, a resolve pass does the same into the 8-bit image. Edges, thin lines, scaled sprites and text are antialiased this way, and no shader of the 2D renderer changes.

Game text is rasterized for that stage. Native atlas labels and Play text are drawn at a density chosen once before the game starts: two raster pixels per logical pixel without supersampling, as on the other native hosts, and otherwise the stage's density at the start, rounded to a quarter and kept between two and three. The label atlas budgets grow with the square of the density, so the atlas holds as many labels as at density two, and a run of text may be up to 512 raster pixels high instead of 256. The window opens and the GPU starts before the game script runs, so that the density follows the display: on a display at twice the density a window starts at density three. A window that grows later keeps the density it started with, and paragraphs of the interface kit keep the density their style gives.

`"supersample"` in `desktop-scene.json` is `"auto"`, the default, `1` or `2`, and `--supersample` sets it for one run. Automatic supersampling starts at two. In a window it lets 60 frames pass, past the start-up uploads and the first resize, and then samples 90. If the median frame interval is more than 1.2 times what the scene's frame rate or the display's refresh allows, while the script and the command recording take less than half of that, the GPU or presentation is holding frames back: the host falls back to one for the rest of the session and rebuilds the stage before the next frame, and text keeps the density it started with. Frames that the script holds back keep the stage, since a smaller one would not help them. Offscreen runs keep the factor they start with, so the same inputs still give the same frames. A stage that would pass the device's largest texture falls back to 1. The run report gives `supersampleMode`, `supersample`, `output`, `textDensity` and `stageBytes`, the bytes of the stage and of the resolved image, and in a window `supersampleFallback` once the host has fallen back; the post chain reports its own bytes. In the desktop host the shared frame decoder admits up to 1 GiB of render targets per frame instead of the 64 MiB of the phone hosts, because a supersampled stage and its effect planes are four times larger; the renderer still allocates only the planes a frame uses. Under the old limit the 5760×3240 stage of Fogharbor at `--scale 3` was refused.

Two further report fields help when frames go wrong. In a window, `stalls` lists the first 16 frames that started more than 100 ms after the one before, with the milliseconds the previous frame spent in the script, the recording, waiting for the window's image, submitting and presenting, the time between the two frames and the part of it spent on script tasks. Offscreen runs list them too, with the milliseconds the previous frame spent in the script, decoding, the post chain, submitting and waiting for the GPU, and the part of the gap spent on timers and asset results (`pumpMs`) and on input handlers (`inputMs`). Offscreen, `inputDigest` and `inputBytes` digest every page upload, page release and frame packet the renderer was given, in order. Runs of one build with the same digest were given the same inputs, so frames that still differ were drawn differently by the GPU; the digest changes from one build to the next. The Mac checks of automatic supersampling and of these fields are in [`desktop-host-auto-supersample-macos-20261221.json`](../../verification/devices/desktop-host-auto-supersample-macos-20261221.json).

On the development Mac, from supersampling 1 to 2:

| Frame | Output | Stage at 2 | GPU wait p50 (ms) | Stage and post-chain bytes |
| --- | --- | --- | --- | --- |
| Fogharbor battle, frame 61, `--scale 2` | 1920×1080 | 3840×2160 | 1.21 → 1.78 | 30.7 → 97.1 MB |
| The same frame with the post chain off | 1920×1080 | 3840×2160 | 0.64 → 1.71 | 8.3 → 41.5 MB |
| Tidelight first level, frame 200, `--scale 2` | 900×1600 | 1800×3200 | 0.92 → 1.91 | 21.4 → 67.4 MB |
| Fogharbor battle, frame 61, `--scale 3` | 2880×1620 | 5760×3240 | 1.21 → 3.70 | 68.6 → 217.9 MB |

Each GPU wait is the median of one offscreen run; repeated runs differ by a few tenths of a millisecond.

With `--supersample 1` the frames of both games at `--scale 2`, with the chain on and off, were byte-identical to the captures made before the change, and the 4,762 pixel-corpus probes still pass. With supersampling, two runs of the same inputs gave byte-identical frames with the chain on and off, and the taps reached the same targets. Texture pages, which hold the label atlas, grew from 27.4 to 27.8 MB in Fogharbor and from 7.1 to 9.1 MB in Tidelight. A 1920×1080 window on the Mac's display at twice the density drew a 3840×2160 stage with text at density three and held 16.67 / 18.65 ms at p50 / p99, against 16.66 / 18.55 ms without supersampling.

At `--scale 2` the text was already one to one with the output, so the change shows on edges, thin lines and scaled sprites: Fogharbor's pixel-art lanterns, drawn with nearest sampling at a scale that is not a whole number, lose their uneven steps. At `--scale 3`, the density of a 4K display, Fogharbor's interface text had been enlarged 1.5 times from density two into blocks and Tidelight's into blur; at density three both are sharp. The record is [`desktop-host-text-aa-macos-20261220.json`](../../verification/devices/desktop-host-text-aa-macos-20261220.json). On a machine that has two GPUs, `--power low` selects the integrated one.

On the Windows development machine, with an Intel Core Ultra 9 275HX, an NVIDIA GeForce RTX 5090 Laptop GPU and the processor's Intel graphics at 150 percent display scale, D3D12, Vulkan and GL on the RTX each passed all 4,762 probes, and so did D3D12 on the Intel GPU chosen with `--power low`. With `--supersample 1` the twelve frames of the post-chain record, both games with the chain on and off on the three back ends, were byte-identical to it, and on the RTX two supersampled runs gave byte-identical frames on every back end. At `--scale 2` with the chain on:

| GPU wait p50 (ms), supersampling 1 → 2 | D3D12 | Vulkan | GL | D3D12 on the Intel GPU |
| --- | --- | --- | --- | --- |
| Tidelight, frame 200, 900×1600 | 0.43 → 0.94 | 0.38 → 0.59 | 0.44 → 0.49 | 6.92 → 17.32 |
| Fogharbor, frame 61, 1920×1080 | 0.33 → 0.66 | 0.31 → 0.71 | 0.17 → 0.43 | 6.28 → 13.69 |

On the Intel GPU a supersampled frame took longer than a 60 Hz display allows, and at `--scale 3` Fogharbor's GPU wait was 17.03 ms; this is why supersampling became automatic. A 1440×810 window drew a 2880×1620 stage with text at density three and held 16.63 / 19.60 ms at p50 / p99 on D3D12, 16.64 / 17.43 ms on Vulkan, 16.64 / 38.20 ms on GL and 16.66 / 20.44 ms on the Intel GPU. Two findings remain open. On the Intel GPU, Tidelight's frame 200 differed from run to run by one level in about 10 to 110 pixels of the lower half, with supersampling and without, with the post chain off and on Vulkan as well, while Fogharbor there and every run on the RTX stayed identical. And two of nine GL windows with supersampling had one frame of 1.9 s or 3.3 s in the middle of the run, which six further runs did not repeat. The record is [`desktop-host-text-aa-windows-20261220.json`](../../verification/devices/desktop-host-text-aa-windows-20261220.json).

The next round, at b72dbd24a, settled both. Four runs of Tidelight's frame 200 on each GPU gave the same input digest, `0cfb08fd750996f9` over 46,804,344 bytes, so the renderer received the same uploads and packets every time; the Intel GPU still drew two or three different frames, one level apart in 1 to 26 pixels that moved from run to run, and the RTX drew one. The difference arises in the Intel GPU or its driver. Eight GL windows ran without a frame over 100 ms, and their stall records were empty. No window fell back from supersampling: the Intel GPU held 16.6 / 19.1 ms at p50 / p99 even with Fogharbor's 4352×2448 stage at `--scale 2`, and its only stalls were the first presents after start, 430 to 440 ms each. The round also found that any key pressed in a window ended the game: the host's keyboard sample had no `key` field, which keyboard input requires. The host now sends the DOM key value: the text a key types, or its name, such as `Enter` or `ArrowLeft`. The record is [`desktop-host-auto-supersample-windows-20261221.json`](../../verification/devices/desktop-host-auto-supersample-windows-20261221.json).

## Keyboard, mouse and gamepads

A PC player has a keyboard and a mouse, and the desktop scene tells the Wing session so. The session then reports pointer events as `mouse` instead of `touch`, and Play starts its hints in the keyboard's words: the first wave of `fogharbor-lamplighter` shows WASD and the arrow keys for moving, where a phone shows dragging on the left. The host sends every key to the surface Play listens on, as the DOM names it (`code`, `key`, `repeat` and the four modifiers). The native views and keyboard targets see a key first; a game with its own key handler gets the keys they leave, and every release. Keys held when the window loses focus or is hidden are released, and the presses winit repeats when focus returns are ignored. Before this change no key reached a Wing template game, because the host passed keys to the native views alone.

Gamepads come from gilrs. The host reads at most eight pads in the standard layout of the web Gamepad API (17 buttons and four axes, with y pointing down) and hands them to the scene, which answers `navigator.getGamepads()` with them. A pad without a known mapping is passed with an empty `mapping`, which Play leaves alone. The host sends the pads when they change, and sends them at rest while the window is unfocused. If gilrs cannot open, the game runs without pads and the run report gives the reason.

`--key` and `--pad` script keys and a pad offscreen. The run report counts the keys sent and the keys a listener took (`keys`), and names the pad reader, its error, the most pads seen and the updates sent (`gamepads`).

On the development Mac on 2026-12-21, holding the right arrow on the Fogharbor title started the first wave. Enter, a scripted pad's A and a click on the Sail button each started it too; the hint named the keys, or the stick and the D-pad after the pad's A. D held for 60 frames and the left stick held right for 60 frames moved the lamplighter alike and drew byte-identical frames. In Tidelight, Enter and the pad's A drew the frame a tap on the focused button draws. A window on the Mac opened gilrs without an error. No physical gamepad has been tried yet, on any system. The record is [`desktop-host-keys-pads-20261221.json`](../../verification/devices/desktop-host-keys-pads-20261221.json).

On a Windows development machine with an RTX 5090 on 2026-12-21, real keys and posted window messages did the same in Fogharbor windows on D3D12, Vulkan and GL through ANGLE. The right arrow or Enter started the first wave, whose hint named WASD and the arrow keys; D, W, A and the arrows moved the lamplighter, and releasing them stopped it. A click on the start button started the wave too and kept the keyboard wording. With A held, the lamplighter stopped when the window lost focus and stayed put after focus came back. The offscreen key check passed on D3D12. No gamepad was connected. The record is [`desktop-host-keys-mouse-windows-20261221.json`](../../verification/devices/desktop-host-keys-mouse-windows-20261221.json).

## Sound

The host plays sound through the mixer the Android and HarmonyOS players share, built from `runtime-sdk/native` with the `desktop` feature: 24 voices, ranges of 16-bit PCM clips at 48 kHz, gain, pan, a master level and an optional stereo-linked limiter. The shared scene plays WAV banks by range, as on the phones, and Ogg Vorbis and MP3 files whole. The phones hand those files to the system's media player; here lewton and nanomp3 decode them, both in pure Rust, a Kaiser-windowed sinc brings them to 48 kHz once, and they go through the mixer and its limiter with the effects. Two worker threads load clips, one for WAV and one for the compressed files, so a long piece of music never holds an effect back. More than two channels are folded into stereo at the ITU-R BS.775 levels. A clip that fails to load is refused from then on, instead of being read again every frame. M4A and AAC are not decoded. The desktop mixer takes clips up to 128 MiB, about ten minutes of music, and keeps up to 256 MiB of them; the phones keep their 16 and 24 MiB.

cpal plays the mix on the system's default output device: at 48 kHz in the device's own sample format when the device offers it, and otherwise stepped to the device's rate in the callback, which allocates nothing. A device with more than two channels gets the mix on its first two. A device that goes away is opened again every two seconds. While the window is hidden or minimized the game is paused, and the mixer holds its voices where they are, silent. Windows sends no occlusion event for a minimized window, so a window whose size becomes zero counts as hidden too. Without an output device the game runs silent and the run report says why.

The run report's `audio` names the output (`device`, `capture` or `none`), the formats this build reads, the clips played, refused, loaded, found in the cache and failed, the milliseconds spent decoding, and the mixed and audible frames. For a device it gives the kind, rate, channels and sample format and the frames the device has taken, never its name, which may be a person's. Offscreen, `--audio-out mix.wav` writes the mix one frame interval at a time, and clips load at once instead of on the workers, so the same inputs give the same bytes.

On the development Mac on 2026-12-21, the Fogharbor title decoded its two Ogg Vorbis pieces and brought them to 48 kHz in 105 ms, and its music sounded in all 240,000 frames of a five-second offscreen run. In a window, the default output device ran at 48 kHz with 32-bit float samples and took 154,624 frames, about 3.2 seconds of sound. In Tidelight, the tap that starts a game started three effects from its WAV bank, and `verify.mjs` now checks that. The record is [`desktop-host-audio-20261221.json`](../../verification/devices/desktop-host-audio-20261221.json). The tools here cannot hear: the frames a device takes and the levels of the mix stand in for listening, which is still to be done by a person on all three systems.

On the Windows development machine on 2026-12-21, the host's 15 unit tests passed, and `verify.mjs` passed on D3D12, Vulkan and GL with a Tidelight sound mix byte-identical to the Mac's. The Fogharbor title played 13 sounds offscreen with none refused or failed, and all 240,000 frames were heard; its mix was the same bytes in two Windows runs but not the Mac's. Of 50 segments, 16 differ, from the first in which Ogg Vorbis plays, by at most 4 in a left sum and 2 in a right one: lewton computes its window and transform tables with the system's single-precision `sin`, `cos` and `exp`, which round differently by a unit or two in the last place. WAV and the mixer agree exactly, so nothing was changed. In a window the device ran at 48 kHz with two 32-bit float channels, and frames came every 16.65 ms at p50 and 17.26 ms at p99. Minimized for four seconds, that build did not pause the game; with the zero-size rule above, the next round drew no frames and stopped the mix while the window was minimized (see [World3D](#world3d)). The record is [`desktop-host-audio-windows-20261221.json`](../../verification/devices/desktop-host-audio-windows-20261221.json).

## World3D

The host draws composable World3D packets (`E3DB`) as the iOS host does. The shared Rust decoder reads the packet and the streamed geometry batches into the same resident meshes, instance rows and descriptors, and `world3d.rs` records them with wgpu: the shadow atlas, the mirror pass, the main pass split where water and thin glass read the scene, the sky, and the World3D post chain with ambient occlusion, bloom, colour grading and FXAA. The shaders in `shaders/world.wgsl` and `shaders/world_post.wgsl` port the Metal ones term by term. The scene declares the same World3D capabilities as iOS, up to composable version 20, thin transmission. A delta the decoder cannot apply is answered with the full frame the scene recovers, and a frame counts as confirmed once its commands are submitted, as on iOS. The game's HUD is drawn over the world in the same pass sequence; coded and retained-layer HUDs are refused for now.

World3D pulls vertices, instance rows and skin palettes from storage buffers in the vertex shader. Direct3D 12, Vulkan and Metal offer that. The GL compatibility tier draws 2D only: on the Windows test machine ANGLE's GL offered wgpu no storage buffers at all, so a 3D game could not run there even if the host declared World3D. Such a game stops at start. Its message first says that the game needs Direct3D 12 or Vulkan and that a newer graphics driver may provide them, then lists the capabilities the engine missed. On Windows a window run that fails shows its message in a dialog once the window has closed, without the script's stack and with the explanation in Chinese on a system whose display language is Chinese; `--no-dialog` leaves the dialog out for scripted runs, and `verify.mjs` passes it. A page World3D samples keeps every mip level, made when the page is uploaded, an sRGB view for colour and a linear copy for normal, metal-roughness and occlusion maps; both count against the 1 GiB page budget.

On a PC the renderer goes past what a game asks for:

- Shadow atlases are drawn at twice the size asked for, up to 8192, and the shadow filter takes (2k+1)×(2k+1) taps over the same reach, where k is that factor. Shadows keep their softness in the light's space with twice the detail; at the asked size the filter is the 3×3 one of iOS.
- The mirror image is drawn up to four times the size asked for, as far as the stage is larger, so reflections are about as sharp as the stage; tiled lights in the mirror are cut at the boosted size.
- Trilinear material samplers use 16× anisotropic filtering where a game asks for less.
- The stage is supersampled and goes through the PC post chain, as for 2D games.

Wing native games see a page that `Wing/server/native-ports.mjs` describes. It used to report a touch screen on every native target, so on the desktop host the engine picked the low World3D quality with its mobile adaptation and games chose their phone presentation. A desktop host now says it has a keyboard and a mouse: no touch points, `(pointer: fine)` and `(hover: hover)`. Games then pick the high quality and their desktop presentation, with keyboard hints and without touch sticks; `echoes-beneath-ice` keeps its stick and four action keys on screen in a duel on every device, and with a keyboard the keys carry their key names. Phones are unchanged.

On the development Mac on 2026-12-21, the five Wing 3D templates ran offscreen on Metal for 480 frames, with a tap on the title's start button at frame 120, and none failed: `cloudlight-watch`, `last-fogbell`, `echoes-beneath-ice`, `inkfeather-seven` and `kitewake`. At `--scale 1` the stage is 1920×1080. In play, `kitewake` drew 294 World3D draws and 216 shadow draws into a 4096 atlas, with a 1536×1536 mirror image, and unpaced frames took 5.8 ms at p50; `echoes-beneath-ice` ran three passes with twelve post passes, took 6.9 ms, and streamed 615 KiB of geometry in its last frame. No template drew a sky cube, image-based light or thin glass in these runs: those parts are ported but not yet seen on screen. With the touch-screen page, `inkfeather-seven` had drawn its lake reflection at 128×128 with no shadows, which showed as soft blocks on the water; now the game asks for 512×512, the host draws 1536×1536, its bamboo casts shadows and its ground uses the Standard material. The first frame of play builds the pipelines and mipmaps the pages, which took up to 546 ms. The 2D pixel corpora and the reference scene still pass `verify.mjs` on Metal. The record is [`desktop-host-world3d-macos-20261221.json`](../../verification/devices/desktop-host-world3d-macos-20261221.json).

On the Windows development machine on 2026-12-21, a build of bc59c44ca ran the five templates offscreen on D3D12 and Vulkan on an RTX 5090 Laptop GPU without a failure, with the same World3D draws, shadow draws, post passes, shadow atlas and mirror sizes as Metal; `echoes-beneath-ice` at `--scale 2` drew a 2048×2048 mirror image on both. Repeated runs on one back end gave identical pixels. D3D12 and Vulkan differ by one or two levels in scattered pixels: 19.7% of the pixels of `echoes-beneath-ice`, of which 8 are more than 16 levels apart, and 43 pixels of `cloudlight-watch`; nothing is missing or misplaced. Unpaced frames took 4.8 and 4.1 ms at p50 in `kitewake`, and 6.2 and 5.8 ms in `echoes-beneath-ice`. In 1440×810 windows, `kitewake`, `echoes-beneath-ice` and `inkfeather-seven` played with WASD, J and Shift on both back ends at 16.6 ms a frame, about 17.4 ms at p99, with clean shadow edges and clear reflections on the lake, the ice and the pond. Long frames came when the first frame built the pipelines, 278 to 657 ms with FXC, and when the start loaded the scene. On the Intel GPU (`--power low`) every window fell back to drawing the stage at the output's size at frame 151. Offscreen builds made for the comparison showed that the doubled shadow atlas costs about 3 ms a frame on a stage twice the output, and that the larger mirror image and anisotropic filtering stay within the noise, so the PC settings are not why that GPU falls back. Minimized for four seconds, Fogharbor drew no frames and its mix stopped, and on return the game showed its own pause menu. Through ANGLE, a 3D game stopped at start, and its window closed after 1.3 seconds with the reason only on standard error; the message and dialog described above answer that. The record is [`desktop-host-world3d-windows-20261221.json`](../../verification/devices/desktop-host-world3d-windows-20261221.json). In the next round, through ANGLE, `echoes-beneath-ice` never showed its window: the dialog came about 1.2 seconds after start with that explanation, closing it left exit code 1, and `--no-dialog` left it out. Fogharbor and `kitewake` opened once at 1440×810 in eight runs on D3D12 and Vulkan, and none of 48 captures failed; but `kitewake` on D3D12 showed a white window for about 300 ms, until the first frame 326 ms after it gave its size, which is why the window now waits for that frame. The record is [`desktop-host-start-failure-windows-20261221.json`](../../verification/devices/desktop-host-start-failure-windows-20261221.json).

The host builds the World3D pipelines before play. As soon as it knows the stage's format, before the script loads, it opens a pipeline library, `src/pipelines.rs`. Background threads, a quarter of the hardware threads and between one and four, build every pipeline a World3D frame can ask for, 83 with the post chain: first the lit surfaces, shadow, mipmaps, post chain and sky of the main pass, then water, thin glass and the mirror pass, and last the mirrored windings and seldom-used depth writes. A frame takes a pipeline that is ready, waits for one a thread is building, and builds one that no thread has started. The library outlives the World3D renderer, which is released when a frame draws no world, so a game that returns to a 2D menu and plays again does not compile its pipelines again. `--warm-pipelines off` builds each pipeline on the render thread when a frame first needs it, as before; the report's `worldPipelines` counts the pipelines built ahead and on demand, the waits and the time spent building. The GL back end does not draw World3D, so it opens no library. On the development Mac on 2026-12-21 the five templates ran offscreen, unpaced and at 60 Hz, with the start tapped at frame 120. With the library, all 83 pipelines were built ahead and no frame built or waited for one; the threads finished 17–22 ms after the library opened when Metal's shader cache held the shaders, and 243 ms after it on the run where the cache missed, having spent 729 ms building, up to 221 ms on one pipeline. Without the library the render thread built 9 to 17 pipelines from the cache in 6–12 ms. With a cold cache, as on a player's first run, after a driver update, and on D3D12, where DXC compiles the shaders again in every run, the earlier build spent 205–260 ms recording the first frame of `cloudlight-watch`, `echoes-beneath-ice` and `last-fogbell`, and the first frame of play above took up to 546 ms, 355 ms of it recording. The screenshots kept the SHA-256 of the earlier record, and peak resident memory differed between the two modes by −32 to +27 MiB, in no consistent direction. What remains at the tap is the game's own work: the templates build their level in the start handler, which took 102–229 ms in these runs and once 453 ms, and `inkfeather-seven` continues for another 140–149 ms in a timer of the next frame. V8's `--no-lazy-feedback-allocation` did not shorten it. The record is [`desktop-host-pipelines-macos-20261221.json`](../../verification/devices/desktop-host-pipelines-macos-20261221.json).

## Network

A scene prepared with `--network <network-profile.json>` gets the RSDK player network that the Android, HarmonyOS and iOS players give games: `createPlayerNetwork` from `@egret/native-player-network`, through which the Egret Game Server clients connect. The profile is the one the iOS and Android exports read: schema version 2, 1 to 32 canonical `https://` and `wss://` origins, and `webSocketRedirects: "reject"`. `prepare.mjs` copies it into the scene. A project whose `nativeCapabilities.required` lists `network` stops there without one, and a scene without one has no network, as before.

The scene hands requests to the host through the same mailbox as on iOS: up to 32 wait, collected eight at a time when the scene wakes the host. `net.rs` applies the Android player's rules on the scene thread: the listed origins, the URL checks, the request and response header lists, 4 MiB HTTP bodies, 1 MiB binary and 256 KiB text WebSocket messages, 64 queued packets, four sockets and eight transports, four exchanges at once, 12-second timeouts, a 2-second close, no redirects, and the same error codes. A packet stays queued until the next read acknowledges it, so a packet already received answers the read that asks for it in the same pump. As on HarmonyOS, a send is answered once its frame is written, and a socket has one in flight. One background thread does the I/O on a single-threaded Tokio runtime: hyper for HTTP/1.1, and for WebSocket tokio-tungstenite, which the game server uses too. In a window, an event from that thread wakes the event loop at once. Offscreen, while a game starts, a fixed-step clock waits for pending replies instead of jumping to its next timer.

Every connection goes through TLS: rustls 0.23.49 on ring, without ALPN, since hyper speaks only HTTP/1.1 here. rustls-platform-verifier checks each server against the system's trust: the certificate store and its revocation checks on Windows and macOS, and the system's root certificates on Linux. A host that cannot reach the system's trust fails every connection, and the run report's `network.tlsReason` says why. Key exchange is classical, X25519 and the NIST curves. rustls has marked its ring provider deprecated since 0.23.48 because ring has no post-quantum key exchange; aws-lc-rs, which has the hybrid exchange, would add a C library to the build, and that choice is left open.

For development, `--test-ca <ca.pem>` checks loopback origins (127.0.0.0/8, ::1 and localhost) against the certificate authorities in a PEM file, and those origins only. Nothing is added to the system's trust, and a shipped game's profile lists no loopback origin. The run report's `network` names the TLS layer (`system`, `system+test-ca`, `test-ca` or `unavailable`) and counts the exchanges, sockets, packets and close codes, and the error codes the game was answered with.

The unit tests cover the request rules. Over loopback without TLS they cover an exchange's status, body and allowed headers, a redirect returned unfollowed, a body over 4 MiB, a handshake answered with a redirect, and a WebSocket that echoes text and closes normally. With an authority and a server certificate that the tests sign themselves, they cover an exchange the authority vouches for, a server the system does not trust, a certificate for another name, and a secure socket whose server vanishes without close_notify, which ends with code 1006 as it does over plain TCP.

`verify-network.mjs` plays the Egret Game Server native quiz, `GameServer/native/game.mjs`, in the host against `egs serve` on the same machine:

```sh
node runtime-sdk/desktop/verify-network.mjs --host <egret-desktop> --egs <egs> \
  --esbuild <module-directory> --out <new-directory> [--backend ...] [--library-dir <dir>] [--public https://example.com]
```

It makes a test authority and a certificate for 127.0.0.1, starts a TLS front that passes HTTP and the WebSocket upgrade to EGS and serves a one-time login in place of a business backend, joins a second player straight to EGS, and points a copy of the quiz at the front. The host runs offscreen with scripted taps: it starts the match, takes the buzzer and tries each answer in turn, so that one is right. Once the second player sees the host score, the front drops the connection abruptly, and four more taps act after the quiz has reconnected by itself. The host reads a connection that ends without a close frame as a close with code 1006, and one that the network resets as `NETWORK_SOCKET_FAILED`, which is how the iOS player reads every abrupt end; the quiz reconnects after either, and the script accepts either. The grant, the secret and the administrator key stay in the script's memory and never reach the package, a log or the output. `--public` adds a run that fetches a public page through the system's trust.

On the development Mac on 2026-12-21, with EGS 0.8.0 built from this tree, the run passed on Metal. TLS 1.3, one login, two session exchanges and two upgrades went through the front. The quiz scored, reconnected 245 ms after the drop and acted on the new connection. The host counted three exchanges, two sockets, 28 packets in and 15 out, one close with code 1006, and no failures. A fetch of example.com through macOS's trust answered 200. The record is [`desktop-host-network-egs-macos-20261221.json`](../../verification/devices/desktop-host-network-egs-macos-20261221.json).

## Verify

`check-wgpu-project.mjs` draws the same 2D packets, pages and independent probes the iOS Metal check uses and fails on the first probe outside its tolerance. `verify.mjs` runs that check on each back end, then the reference scene and, with `--wing-game`, a Wing template: a fresh start, injected touches, a reload from the save they wrote, injected keys, a scripted pad and a paced run for timing and memory. With both `--key` and `--pad`, keys and a pad that do the same in the game, such as Enter and a pad's A on a focused button, must draw the same frame. The touched run also writes the game's sound mix: the touches must start a sound that loads and is heard (`soundHeard`), and the mix, which the GPU plays no part in, must be the same bytes on every back end (`soundMix`). Its `summary.json` names no local paths.

The run report breaks the start into its steps (`startupMs`), times opening the device (`gpuOpenMs`) and creating each pipeline (`pipelineMs`), counts how the World3D pipelines were built (`worldPipelines`), and on Windows lists the video memory the process holds on each adapter (`videoMemory`), whichever graphics API allocated it. `verify.mjs --angle-dir <dir>` and `--dxc-dir <dir>` name folders holding ANGLE's two libraries and DXC; a Windows host gets them with `--library-dir`, and the summary records each library's size and SHA-256. `--dx12-compiler` and `--power` pass the compiler and GPU choice on.

```sh
node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-verify --backends dx12,vulkan,gl --wing-game tidelight --tap 60:225:633 \
  --key 60:down:Enter --key 62:up:Enter --pad 60:a=1 --pad 62:a=0
```

Install Wing's own dependencies first with `npm ci --prefix Wing --ignore-scripts`. On a Windows machine with a GPU, run it as written; add `--window` to time presentation in a real window. The [Desktop Runtime SDK workflow](../../.github/workflows/desktop-runtime.yml) runs the same script on hosted runners with software adapters: D3D12 on WARP, Windows GL through the ANGLE of a browser installed on the runner, Vulkan on lavapipe and Linux GL on llvmpipe. It also runs the tests of packages and Steam builds, packages a Wing template through Wing and stages the package as a Steam build; see [Package for players](#package-for-players) and [Steam builds](#steam-builds).

## Compare with a browser

`compare-browser.mjs` runs one portable game in the host and in a browser and compares their frames channel by channel. It finds rendering faults; the PC build is meant to look better than the browser build, not the same.

The host runs `--headless --fixed-step --unpaced --post off --supersample 1`, because the browser build has neither the post chain nor supersampling and draws text at density two. The browser page steps the same frames on a virtual clock: it fires due timers first, holds each asset read until the host would deliver it and decodes images at once, as the host does, and retires one-shot sounds at the next frame like the silent P0 mixer. `fixed-step.js` gives both sides the same `Date` epoch and the same seeded `Math.random()`, and every run starts from an empty save. `--snapshot F` also compares frame F; the host runs once more for each snapshot.

```sh
node runtime-sdk/desktop/compare-browser.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-compare --wing-game tidelight --frames 200 --tap 60:225:633 --snapshot 30 --snapshot 120
```

With `--playwright <dir>` the tool opens the page itself, and `--channel msedge` or `chrome` picks an installed browser; without it, the tool prints one address per back end to open by hand. The summary records the browser's adapter and whether it is a fallback adapter, the share of identical channels, within 2 and over 8 levels, and the largest regions over 8. It names no local paths.

On 20 December 2026 on the development Mac, the host on Metal was compared with the built-in Chromium 156 panel of a desktop application, which has hardware WebGPU and WebGL2 through ANGLE on Metal, at each game's logical size:

| Wing template, last frame | Host and WebGPU: identical / over 8 | Host and WebGL2: identical / over 8 | WebGPU and WebGL2: identical / over 8 |
| --- | --- | --- | --- |
| `tidelight`, 450×800, frame 200 | 95.65% / 1.77% | 92.81% / 2.45% | 93.00% / 1.13% |
| `fogharbor-lamplighter`, 960×540, frame 480 | 30.56% / 3.28% | 30.26% / 4.28% | 92.23% / 1.29% |

The first runs found three faults in the comparison and one in the host. The two back ends shared one save; camera shake used an unseeded `Math.random()`; and the browser delivered reads in real time, so the battle of `fogharbor-lamplighter` started frames later than in the host. In the host, bold Chinese text fell back to a Korean face, and characters that face lacks to a serif face, because cosmic-text's fallback admits only faces of the exact weight and PingFang SC has no bold. The host now draws CJK runs with an installed CJK family, in browser order (PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC and others), and every run takes the nearest weight of its own family by the CSS rule.

What remains over 8 is text, which the two sides rasterize differently. The scaled translucent fog of `fogharbor-lamplighter` differs by one or two levels over most of the frame: the native recipe, ported from the iOS Metal shaders, interpolates texels in linear light, and the browser renderers interpolate encoded values. Windows, Edge and World3D games are not compared yet. The record is [`desktop-host-p0-browser-macos-20261220.json`](../../verification/devices/desktop-host-p0-browser-macos-20261220.json).

## Measurements on the development Mac

On 20 December 2026, on an Apple M4 Pro with macOS 27.2.1 and the release build, Metal passed all 4,762 probes of the pixel corpora: 22 project frames with 4,196 probes, 4 mask frames with 24, 7 affine clip frames with 510 and 8 Spine tint frames with 32. The three cases that mix World3D were skipped. Changing one expected value in a project frame or a mask frame failed the check, as it should.

The Wing template Tidelight (450 × 800, 20 texture pages, 6.5 MiB) ran with text, effects, touches and saves. One injected tap, a press at frame 60 and its release two frames later, turned the mirror and solved the level; a second run with the same save directory opened on the solved level.

| Measure | Result |
| --- | --- |
| First frame, warm start, headless | 116–131 ms; the first run after a build took 487 ms |
| First frame in a window, 900 × 1600 stage | 245 ms |
| Script capture per frame, unpaced, 9,000 frames | p50 0.71 ms, p99 0.96 ms |
| Command recording per frame | p50 0.08 ms |
| GPU wait per frame | p50 0.47 ms |
| Frame interval in a window with vsync, 300 frames | p50 16.67 ms, p99 18.47 ms |
| Resident memory after 9,000 frames | 158 MiB, peak 161 MiB; V8 heap 36 MiB used, 52 MiB committed |

The largest capture time is the first frame, which draws the interface text and uploads its pages. These are measurements on one development machine, not targets or Windows results.

## Measurements on a Windows development machine

On 20 December 2026, on an Intel Core Ultra 9 275HX with an NVIDIA GeForce RTX 5090 Laptop GPU, Windows 11 at 150 percent display scale and the release build, D3D12, Vulkan and GL each passed all 4,762 probes of the pixel corpora. Changing one expected value in a project frame or a mask frame failed the check on every back end. The reference scene and Tidelight drew pixel-identical frames on the three back ends, and two fixed-step runs with the same tap wrote the same screenshot on each of them and with `--backend auto`, which chose D3D12. The tap, the save and the reload behaved as on the Mac, headless and in a real window.

| Measure | D3D12 | Vulkan | GL |
| --- | --- | --- | --- |
| First frame, headless, Tidelight | 806 ms | 427 ms | 319 ms |
| Script capture per frame, paced, p50 | 2.18 ms | 2.24 ms | 1.62 ms |
| Command recording per frame, p50 | 0.24 ms | 0.17 ms | 1.00 ms |
| Frame interval in a window with vsync, 600 frames, p50 / p99 | 16.61 / 17.32 ms | 16.63 / 17.16 ms | 16.59 / 17.39 ms |
| Resident memory after 600 paced frames | 373 MiB | 227 MiB | 158 MiB |

D3D12 started slower and held more memory than Vulkan and GL on this machine; the process figures include memory the drivers own, and the second round below explains both. These are measurements on one machine, not targets. The record is [`desktop-host-p0-windows-20261220.json`](../../verification/devices/desktop-host-p0-windows-20261220.json).

### Second round

On the same machine and day, D3D12 with FXC, Vulkan and GL through ANGLE on Direct3D 11 again passed all 4,762 probes and the Tidelight run, headless and in a window, and drew pixel-identical frames. Every run chose the RTX 5090, and the executable exports both discrete-GPU symbols. D3D12 with DXC 1.9.2602.17 from the Windows SDK passed the same run. The ANGLE libraries came from an installed Chromium 145 build (ANGLE 2.1.26821).

| Measure | D3D12, FXC | D3D12, DXC | Vulkan | GL through ANGLE |
| --- | --- | --- | --- | --- |
| First frame, headless, Tidelight | 702 ms | 618 ms | 386 ms | 764 ms |
| Opening the device, and its longest step | 371 ms, adapter 305 ms | 396 ms, adapter 329 ms | 210 ms, instance 163 ms | 180 ms, instance 176 ms |
| Creating the renderer and its pipelines | 146 ms | 70 ms | 7 ms | 409 ms |
| First frame in a window | 726 ms | 696 ms | 605 ms | 720 ms |
| Frame interval in a window with vsync, 600 frames, p50 / p99 | 16.64 / 17.27 ms | 16.65 / 17.19 ms | 16.64 / 17.17 ms | 16.65 / 17.22 ms |
| Resident memory after 600 paced frames, headless | 370 MiB | 376 MiB | 227 MiB | 154 MiB |
| Video memory on the RTX 5090, local / non-local | 175 / 157 MiB | 175 / 157 MiB | 150 / 80 MiB | 21 / 16 MiB |

The figures answer the first round's question. D3D12 starts slower because choosing the adapter takes about 300 ms and FXC builds the normal and filter pipelines in 74 and 64 ms; DXC builds them in 32 and 27 ms. DXC was not faster everywhere: the present pipeline of a window took it 28 ms against 5 ms with FXC. The extra memory does not come from the compiler: under D3D12 the process holds about twice as much non-local video memory, that is shared system memory, as under Vulkan. GL through ANGLE needs the least memory but builds each of its six pipelines in 65–90 ms. The integrated GPU held no measurable video memory in any run. These are measurements on one machine, not targets. The record is [`desktop-host-p0b-windows-20261220.json`](../../verification/devices/desktop-host-p0b-windows-20261220.json).

A third round on the same day, with the host of commit 941a267d2 and no library beside it, checked the library search. With ANGLE given through `--library-dir`, D3D12 with FXC, Vulkan and GL again passed every check with pixel-identical frames, and the reports named both ANGLE libraries `library-dir`. With the desktop application's directory still on PATH and no ANGLE given, the GL tier failed instead of loading that copy. D3D12 took DXC 1.9.2602.17 from the Windows SDK through `--dxc-dir`, and its renderer step took 69–99 ms against 130–168 ms with FXC. The record is [`desktop-host-p0c-windows-20261220.json`](../../verification/devices/desktop-host-p0c-windows-20261220.json).

A fourth round on the same day ran D3D12 with DXC v1.10.2611, the current release of the DirectXShaderCompiler project, given through `--library-dir`. The release archive is 32,522,444 bytes and matched the SHA-256 the release lists; it carries three licence files, MIT, LLVM (Apache-2.0 with LLVM exception) and Microsoft's. The host loaded both `dxcompiler.dll` and `dxil.dll` 1.10.2611.19 from that directory. Tidelight passed headless and in a window with pixel-identical frames: the first frame took 470 ms in the fixture run, 636 ms offscreen and 793 ms in a window; the window frame interval was 16.64 / 19.29 ms at p50 / p99, where the other window runs stayed between 17.17 and 17.30 ms at p99, not repeated; resident memory was 378 MiB offscreen and 277 MiB in a window. DXC 1.10 and 1.9 built the pipelines in about the same time. The record is [`desktop-host-p0d-windows-20261220.json`](../../verification/devices/desktop-host-p0d-windows-20261220.json).

## Memory

V8's default young generation let the committed heap grow to 120 MiB over 1,800 frames of Tidelight while the game used 48 MiB. With `--max-semi-space-size=4` the committed heap stayed near 50 MiB at the same frame times, so the host uses it by default; `--v8-flags` adds to or overrides it. Resident memory stayed flat from 3,000 to 9,000 frames.

On macOS the process footprint also counts about 190 MiB of graphics memory owned by the Metal driver: about 136 MiB once the device and pipelines exist and 192 MiB after the first submission, unchanged afterwards. On Windows the report's `videoMemory` counts them per adapter; the second Windows round above gives the figures.

## Dependencies

The host has 28 direct and 393 transitive crates, 421 external package IDs in its all-platform resolution, all from crates.io; its tests also use `ring` directly to sign their own certificates. The lockfile SHA-256 is `3bef6c804116695b0a41ab73cfcee7f445dbf8fe1b00946ed81841a988feeacf`.

| Crate | Version | Declared license | Upstream |
| --- | --- | --- | --- |
| v8 | 158.1.0 | MIT | [denoland/rusty_v8](https://github.com/denoland/rusty_v8) |
| wgpu | 31.0.1 | MIT OR Apache-2.0 | [gfx-rs/wgpu](https://github.com/gfx-rs/wgpu) |
| winit | 0.30.13 | Apache-2.0 | [rust-windowing/winit](https://github.com/rust-windowing/winit) |
| cosmic-text | 0.19.0 | MIT OR Apache-2.0 | [pop-os/cosmic-text](https://github.com/pop-os/cosmic-text) |
| fontdb | 0.23.0 | MIT | [RazrFalcon/fontdb](https://github.com/RazrFalcon/fontdb) |
| swash | 0.2.11 | Apache-2.0 OR MIT | [dfrg/swash](https://github.com/dfrg/swash) |
| gilrs | 0.11.2 | Apache-2.0/MIT | [gilrs-project/gilrs](https://gitlab.com/gilrs-project/gilrs) |
| cpal | 0.18.2 | Apache-2.0 | [RustAudio/cpal](https://github.com/RustAudio/cpal) |
| lewton | 0.10.2 | MIT OR Apache-2.0 | [RustAudio/lewton](https://github.com/RustAudio/lewton) |
| nanomp3 | 0.2.0 | MIT OR Apache-2.0 | [robbie01/nanomp3](https://github.com/robbie01/nanomp3) |
| unicode-segmentation | 1.14.0 | MIT OR Apache-2.0 | [unicode-rs/unicode-segmentation](https://github.com/unicode-rs/unicode-segmentation) |
| png | 0.18.1 | MIT OR Apache-2.0 | [image-rs/image-png](https://github.com/image-rs/image-png) |
| zune-jpeg | 0.5.17 | MIT OR Apache-2.0 OR Zlib | [etemesi254/zune-image](https://github.com/etemesi254/zune-image) |
| bytemuck | 1.25.2 | Zlib OR Apache-2.0 OR MIT | [Lokathor/bytemuck](https://github.com/Lokathor/bytemuck) |
| pollster | 0.4.0 | Apache-2.0/MIT | [zesterer/pollster](https://github.com/zesterer/pollster) |
| libc | 0.2.192 | MIT OR Apache-2.0 | [rust-lang/libc](https://github.com/rust-lang/libc) |
| windows | 0.62.2, Windows only, already reached through wgpu | MIT OR Apache-2.0 | [microsoft/windows-rs](https://github.com/microsoft/windows-rs) |
| tokio | 1.54.2 | MIT | [tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| hyper | 1.13.1 | MIT | [hyperium/hyper](https://github.com/hyperium/hyper) |
| hyper-util | 0.1.22 | MIT | [hyperium/hyper-util](https://github.com/hyperium/hyper-util) |
| http-body-util | 0.1.5 | MIT | [hyperium/http-body](https://github.com/hyperium/http-body) |
| tokio-tungstenite | 0.29.0 | MIT | [snapview/tokio-tungstenite](https://github.com/snapview/tokio-tungstenite) |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | [rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| bytes | 1.12.2 | MIT | [tokio-rs/bytes](https://github.com/tokio-rs/bytes) |
| data-encoding | 2.11.1 | MIT | [ia0/data-encoding](https://github.com/ia0/data-encoding) |
| rustls | 0.23.49 | Apache-2.0 OR ISC OR MIT | [rustls/rustls](https://github.com/rustls/rustls) |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 | [rustls/tokio-rustls](https://github.com/rustls/tokio-rustls) |
| rustls-platform-verifier | 0.7.1 | MIT OR Apache-2.0 | [rustls/rustls-platform-verifier](https://github.com/rustls/rustls-platform-verifier) |

Transitive license declarations: `MIT OR Apache-2.0` 183, `MIT` 75, `Apache-2.0 OR MIT` 20, `Unicode-3.0` 20, `MIT/Apache-2.0` 17, `Zlib OR Apache-2.0 OR MIT` 14, `Apache-2.0` 12, `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` 7, `BSD-3-Clause` 5, `ISC` 5, `MIT OR Apache-2.0 OR Zlib` 5, `Apache-2.0/MIT` 4, `Unlicense OR MIT` 3, `Zlib` 3, and 2 or fewer each for 15 other expressions. Each of those offers a permissive choice; three also offer GPL-2.0-only or LGPL-2.1-or-later as alternatives. The V8 static library adds V8 (BSD-3-Clause) and code from 17 other projects, among them ICU, Abseil and libc++. Sound adds `ogg` (BSD-3-Clause), which lewton reads Ogg pages with; on Linux, cpal links the system's ALSA library through `alsa-sys`, so building there needs `libasound2-dev`. TLS adds `ring` (`Apache-2.0 AND ISC`), whose three license files cover its own code and the code it takes from BoringSSL, `rustls-webpki` and `untrusted` (ISC), and `subtle` (BSD-3-Clause); on Android only, the platform verifier would use `webpki-root-certs`, Mozilla's list of root certificates under CDLA-Permissive-2.0. A distributed game must carry the matching notices: `notices.mjs` lists them, with the texts of V8's static library, and `package.mjs` puts them in the package; see [Package for players](#package-for-players).

## Not yet done

- Linux on a real GPU, Windows on other GPU vendors, and the browser comparison on Windows and in Edge.
- The rest of the PC quality tier: multisampling inside World3D, high-resolution assets, a post look for each Wing template, and text that follows the window's density when the window changes after the start. Automatic supersampling has fallen back only in a local check that forced it; a GPU that is really too slow has yet to show it in a window.
- World3D on Linux, windows of `cloudlight-watch` and `last-fogbell`, and a comparison with a browser, whose comparison page refuses World3D games. The pipeline library has not been measured on Windows, where D3D12 compiles the shaders in every run, nor in a window; the templates still build their level in the frame the start is tapped.
- The Windows compatibility tier on a machine whose GPU has only a Direct3D 11 driver, and a dialog for a failed start on macOS and Linux; coded and retained-layer World3D HUDs.
- A physical gamepad on any system; neither development machine has one. Rumble, the right and middle mouse buttons, hover and the wheel are not sent to games yet.
- Choosing the ANGLE and DXC builds a game ships and their notices, and how Wing provides them. A package takes them today from the folders named on the command line or in `EGRET_DESKTOP_DXC_DIR` and `EGRET_DESKTOP_ANGLE_DIR`; the plan is to download them, like the host itself, when a project first needs them and share them between projects. A newer version is kept beside the older ones instead of replacing them: each project pins the versions it uses and moves to a newer one only when its developer agrees, so a patch to a released game is built with the same components. Exporting copies the pinned versions into the game.
- A measured comparison with Dawn and with a host that exposes the WebGPU API to the engine; this prototype chose wgpu and the frame-packet route and records why above.
- Listening to the sound on all three systems, sound on Windows and Linux devices, M4A and AAC files, and choosing an output device other than the system's default.
- Code signing and notarization, packages made on another system than the one they are for, an upload with steamcmd, which needs an app ID from Steamworks, and Wing's PC build on a real Windows or Linux machine; CI has run it only on hosted runners.
- Prebuilt hosts for Macs with Intel processors and for Windows and Linux on ARM, signed hosts, and a Linux host built in the SDK of the Steam Runtime: the published Linux host is built on Ubuntu 22.04 and needs glibc 2.35 or later.
- ICU data for `Intl`, static layers, the native text editor and Steam services. The network has met a game server only on macOS, and its key exchange is not yet post-quantum.
