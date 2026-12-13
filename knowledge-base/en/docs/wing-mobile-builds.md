# Build mobile apps with Wing

English | [简体中文](../../Cns/docs/wing-mobile-builds.md)

Use **发布与测试 → 移动应用** to package a trusted, saved Wing game. The game runs inside Android WebView, iOS WKWebView or HarmonyOS ArkWeb. It uses the selected local engine, including a 3D engine for a 3D game, and the same local assets, layout and tables as the standalone page. A downloaded engine must already be available. The offline app disables store redirects and external requests. Test games that depend on a server separately. WebGL, audio, storage, text input and device performance still depend on the system browser.

Games with a portable RSDK entry and `project.json` can use [the native build kits](rsdk-developer-preview.md) or the Wing MCP tool `wing_export_project` in a [full engine checkout](engine-command-line.md) with the corresponding target. The offline app does not convert DOM code to Metal or Vulkan.

## Install and build

1. On Windows x64, install into a new folder or select an existing Wing installation. Exit Wing from the tray before upgrading. The installer checks the payload in a separate directory and keeps the previous installation as a sibling backup. Keep projects in your workspace outside the installation. On Windows, run the full installer for Wing 1.0.6 or later to get the Rust worker. In-app updates of earlier installations can export projects, but they leave the launcher and worker unchanged. For a local build on an older installation, install Rust or run the current installer. In a complete source checkout on macOS, use Node 26.7.0 and run `npm ci --ignore-scripts` in Wing. Double-click `Start-Egret-Wing.command`. Set `EGRET_WING_NODE` to the absolute Node executable if necessary. Building from the CLI or source requires Rust on PATH when the bundled worker is unavailable. Exporting the IDE project does not require Rust.
2. Select **编辑上架信息**. Save the application ID, name, version and integer build number. The generated `org.example` ID is for development only. Keep the registered ID and signing identity across updates and increase the build number. For a shared native icon use an opaque 1024 × 1024 PNG in the icon slot. Otherwise check the platform default in the IDE. The HTML retains the web icon. The offline page limit is 128 MiB.
3. **导出工程** downloads a ZIP for the selected IDE, including a README, the game and a page digest. No local signer is needed. The desktop also checks the selected format. Review missing items, check again with **重新检测**, then select **本机构建**. Inspect the OS confirmation before proceeding. Keep Wing running. The workbench never accepts signing keys or shell commands through the web form. A plain browser session cannot start a build.
4. **打开输出目录** opens the new folder under the Wing home directory's `packages`. Verify the file and `wing-build.json` before distributing. A signed development package does not establish store eligibility or device acceptance.

## Toolchains and local signing

| Target | Test locally | Signed output |
| --- | --- | --- |
| Android | JDK 17, Gradle 8.11.1, Android SDK 36, Build Tools 35.0.0. Use `apk` for a debug signature. | `release-apk` or `aab` uses the developer's keystore. Verify APK signatures or the signed JAR and alias. |
| iOS | Use `simulator` with Xcode on macOS for a simulator app. | `ipa` requires an existing Apple development certificate, matching team, profile, app ID and registered device. For distribution use Xcode Organizer. |
| HarmonyOS | Open the project in DevEco Studio. `hap` builds an unsigned test archive. | `signed-hap` requires a working local signing configuration and the SDK verification tool. |

Set tool locations and signing settings in the local environment **before** starting Wing. Restart after changing environment variables. Keep keys and passwords out of the project, shared commands, screenshots and logs. The IDE can also sign an exported project directly. SDK dependencies may need a network connection during the build.

- Android uses `JAVA_HOME`, `ANDROID_HOME` and `GRADLE_HOME`. For release builds provide `EGRET_ANDROID_KEYSTORE` as an absolute path, `EGRET_ANDROID_KEY_ALIAS`, `EGRET_ANDROID_STORE_PASSWORD` and `EGRET_ANDROID_KEY_PASSWORD` from a private environment.
- Set `APPLE_TEAM_ID` on the Mac. Configure the certificate and profile in Xcode first. The CLI does not register devices or create profiles.
- Set `DEVECO_STUDIO_HOME` if needed. Set `WING_HARMONY_SIGN_DIR` to the absolute location of the existing DevEco `.sign` folder containing `sign-config.json5`. Use absolute paths for signing materials and set `WING_HARMONY_SIGN_NAME` if the configuration is not called `default`.

To use a separate local signer, explicitly set `WING_HARMONY_SIGN_MODE=local`. Use DevEco JDK 17 or later and keep `app.p12`, `app.cer` and `app.p7b` in an external `WING_HARMONY_SIGN_DIR`. Supply `WING_HARMONY_KEY_ALIAS`, `WING_HARMONY_KEY_PASSWORD` and `WING_HARMONY_STORE_PASSWORD` from your local secret provider. Use SHA256withECDSA and a release profile for the exact bundle. Test credentials cannot be used for store publication.

## Invoke Wing from an IDE

In the desktop panel, open **签名准备与命令行** and copy the command for the selected format. Run it from the game directory in PowerShell on Windows or Terminal on macOS. The command uses the installed Node and Wing paths when available. Keep it local. With a project-local npm installation, run `npx --no-install egret-wing` from the directory containing that installation and supply the game path.

Use a local installation of `egret-wing` or substitute `node /path/to/Wing/bin/egret-wing.mjs`. Output is JSON. Exit code 2 means a failed readiness check and 1 means a command error. For unattended builds of trusted local projects, the CLI uses the version you installed. In-app updates do not upgrade the CLI. Install the new package or use the corresponding tagged source to update IDE tasks.

```sh
egret-wing mobile doctor android --format apk
egret-wing mobile export android "./game" --out "./native-android"
egret-wing mobile sync android "./game" --out "./native-android"
egret-wing mobile build android "./game" --format release-apk --out "./android-42"
egret-wing mobile build ios "./game" --format ipa --out "./ios-42"
egret-wing mobile build harmonyos "./game" --format signed-hap --out "./harmony-42"
```

Choose `android`, `ios` or `harmonyos`. The game path is the directory containing `wing.project.json`. For `export` and `build`, create the parent folder and choose a new output directory. In an Android Studio external tool, an Xcode scheme pre-action or a DevEco Studio external tool, call `sync` against the previously exported project before compiling. Use absolute paths in the IDE and give the action access to the exported folder. Sync refreshes the page and receipt only. For a changed ID, name, orientation, icon, version or build number export a new project and review native differences. A modified page or a linked file stops the sync. Calling `build` during a build could trigger a second compiler, so use `sync` for that step.
