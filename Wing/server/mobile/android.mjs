// SPDX-License-Identifier: Apache-2.0
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const variants = new Map([
  ['apk', ['assembleDebug', 'apk/debug/WingGame-debug.apk']],
  ['release-apk', ['assembleRelease', 'apk/release/WingGame-release.apk']],
  ['aab', ['bundleRelease', 'bundle/release/WingGame-release.aab']]
]);

function file(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

// Resolve trusted tool installations outside the exported project. Run the Java launchers
// directly on every platform so Windows batch files never parse game paths or signing data.
function toolchain(format, env) {
  const missing = [];
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  const bin = name => (process.platform === 'win32' ? name + '.exe' : name);
  function home(key, command) {
    if (env[key]) return path.isAbsolute(env[key]) ? env[key] : '';
    for (const dir of dirs) {
      try {
        const executable = fs.realpathSync(path.join(dir, command));
        if (file(executable)) return path.dirname(path.dirname(executable));
      } catch {}
    }
    return '';
  }
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || '';
  const jdk = home('JAVA_HOME', bin('javac'));
  const gradle = home('GRADLE_HOME', process.platform === 'win32' ? 'gradle.bat' : 'gradle');
  const java = path.join(jdk, 'bin', bin('java'));
  const jarsigner = path.join(jdk, 'bin', bin('jarsigner'));
  const keytool = path.join(jdk, 'bin', bin('keytool'));
  const launcher = path.join(gradle, 'lib', 'gradle-launcher-8.11.1.jar');
  const apksigner = path.join(sdk, 'build-tools', '35.0.0', 'lib', 'apksigner.jar');
  if (!variants.has(format)) missing.push('请选择调试 APK、签名 APK 或签名 AAB。');
  if (!path.isAbsolute(sdk) || !file(path.join(sdk, 'platforms/android-36/android.jar')) || !file(apksigner)) {
    missing.push('请设置 ANDROID_HOME，安装 Android SDK Platform 36 和 Build Tools 35.0.0。');
  }
  if (
    !jdk ||
    !file(java) ||
    !file(path.join(jdk, 'bin', bin('javac'))) ||
    (format === 'release-apk' && !file(keytool)) ||
    (format === 'aab' && !file(jarsigner))
  ) {
    missing.push('请将 JAVA_HOME 指向 JDK 17 的安装目录。');
  }
  if (!gradle || !file(launcher)) missing.push('请安装 Gradle 8.11.1 并设置 GRADLE_HOME 或 PATH。');
  if (format === 'release-apk' || format === 'aab') {
    const store = env.EGRET_ANDROID_KEYSTORE || '';
    if (!path.isAbsolute(store) || !file(store)) missing.push('请将 EGRET_ANDROID_KEYSTORE 设为签名密钥库的绝对路径。');
    if (!env.EGRET_ANDROID_KEY_ALIAS || /^[-@]/.test(env.EGRET_ANDROID_KEY_ALIAS))
      missing.push('请设置有效的 EGRET_ANDROID_KEY_ALIAS。');
    for (const key of ['EGRET_ANDROID_STORE_PASSWORD', 'EGRET_ANDROID_KEY_PASSWORD']) {
      if (!env[key]) missing.push('请在本机设置 ' + key + '。');
    }
  }
  return { missing, java, jdk, jarsigner, keytool, launcher, apksigner, sdk };
}

export function androidTools({ format, env }) {
  const { missing } = toolchain(format, env);
  return { ready: missing.length === 0, missing };
}

export async function buildAndroid({ cwd, format, env, run, rsdk = false }) {
  const { missing, java, jdk, launcher, apksigner, jarsigner, keytool, sdk } = toolchain(format, env);
  if (missing.length) throw new Error(missing.join(' '));
  const [task, output] = variants.get(format);
  const artifact = path.join(cwd, 'build/outputs', rsdk ? output.replace('WingGame-', 'EgretGame-') : output);
  const store = env.EGRET_ANDROID_KEYSTORE;
  const alias = env.EGRET_ANDROID_KEY_ALIAS;
  const signing = format !== 'apk';
  let stage = 'Gradle 构建失败，请检查 JDK 17、Android SDK、依赖下载' + (signing ? '及本机签名设置。' : '。');
  try {
    await run(
      java,
      [
        '-classpath',
        launcher,
        'org.gradle.launcher.GradleMain',
        '--no-daemon',
        '--no-configuration-cache',
        ...(signing ? ['-PegretSignRelease=true'] : []),
        ...(rsdk && format === 'release-apk' ? ['-PegretApkPackaging=compact'] : []),
        task
      ],
      { JAVA_HOME: jdk, ANDROID_HOME: sdk }
    );
    stage = '没有找到 Android 构建产物。';
    if (!fs.lstatSync(artifact).isFile()) throw new Error();
    stage = 'Android 签名校验失败，请检查构建产物和签名身份。';
    if (format === 'aab') {
      await run(jarsigner, [
        '-verify',
        '-strict',
        '-keystore',
        store,
        '-storepass:env',
        'EGRET_ANDROID_STORE_PASSWORD',
        artifact,
        alias
      ]);
    } else {
      const result = await run(java, ['-jar', apksigner, 'verify', '--print-certs', artifact]);
      if (signing) {
        const pem = await run(keytool, [
          '-exportcert',
          '-rfc',
          '-keystore',
          store,
          '-storepass:env',
          'EGRET_ANDROID_STORE_PASSWORD',
          '-alias',
          alias
        ]);
        const expected = new X509Certificate(pem).fingerprint256.replaceAll(':', '').toLowerCase();
        const digests = [...result.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})\r?$/gim)];
        if (digests.length !== 1 || digests[0][1].toLowerCase() !== expected) throw new Error();
      }
    }
    return artifact;
  } catch {
    // Compiler and signing diagnostics may include secrets or paths. Only expose the failed stage.
    throw new Error(stage);
  }
}

// Keep the generated app independent of Wing, AndroidX and the native RSDK player.
// Stream one bundled page at a stable HTTPS origin so Web Storage survives upgrades.
const activity = `// SPDX-License-Identifier: Apache-2.0
package org.egret.wing;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;

public final class GameActivity extends Activity {
    private static final String ENTRY = "https://appassets.androidplatform.net/index.html";
    private WebView game;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        game.setBackgroundColor(0xff0b141b);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() && "GET".equals(request.getMethod())
                        && ENTRY.equals(request.getUrl().toString())) {
                    try {
                        return new WebResourceResponse("text/html", "utf-8", getAssets().open("index.html"));
                    } catch (IOException missing) {
                        return new WebResourceResponse("text/plain", "utf-8", 404, "Page missing", null, null);
                    }
                }
                // The HTML embeds its textures, meshes and audio as data or blob URLs.
                String scheme = request.getUrl().getScheme();
                if (!request.isForMainFrame() && ("data".equals(scheme) || "blob".equals(scheme))) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null, null);
            }
        });
        setContentView(game);
        game.loadUrl(ENTRY);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controls = getWindow().getInsetsController();
            if (controls != null) {
                controls.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controls.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override protected void onPause() {
        game.onPause();
        game.pauseTimers();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        game.resumeTimers();
        game.onResume();
    }

    @Override protected void onDestroy() {
        game.stopLoading();
        ((ViewGroup) game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
`;

const build = `plugins { id 'com.android.application' version '8.9.1' }

def signRelease = project.findProperty('egretSignRelease') == 'true'
def game = new groovy.json.JsonSlurper().parse(file('game.json'), 'UTF-8')
android {
    namespace 'org.egret.wing'
    compileSdk 36
    buildToolsVersion '35.0.0'
    defaultConfig {
        applicationId game.appId
        versionName game.version
        versionCode game.versionCode
        minSdk 26
        targetSdk 36
    }
    if (signRelease) {
        signingConfigs {
            wingRelease {
                storeFile file(System.getenv('EGRET_ANDROID_KEYSTORE'))
                keyAlias System.getenv('EGRET_ANDROID_KEY_ALIAS')
                storePassword System.getenv('EGRET_ANDROID_STORE_PASSWORD')
                keyPassword System.getenv('EGRET_ANDROID_KEY_PASSWORD')
            }
        }
        buildTypes.release.signingConfig = signingConfigs.wingRelease
    }
}
`;

const guide = `# Android · Wing

This standalone project runs the bundled game offline in Android System WebView on Android 8 or later. Use an updated WebView. Game saves use the app's Web Storage. External links and network services are disabled. Large screens can override the requested orientation.

Open this directory in Android Studio or use JDK 17, Gradle 8.11.1, Android SDK Platform 36 and Build Tools 35.0.0 with ANDROID_HOME set. Resolve dependencies online on the first build. Run these commands from this folder.

    gradle assembleDebug
    gradle assembleRelease bundleRelease

Find APKs in build/outputs/apk and app bundles in build/outputs/bundle. Use the debug APK for testing. By default the release outputs are unsigned. Use Android Studio's Generate Signed Bundle or APK command with your own signing key to distribute the game. Keep your keystore outside the project. For upgrades, preserve the application ID and signer and increment versionCode in game.json.

For unattended signed release builds, set EGRET_ANDROID_KEYSTORE to the absolute keystore path and supply EGRET_ANDROID_KEY_ALIAS, EGRET_ANDROID_STORE_PASSWORD and EGRET_ANDROID_KEY_PASSWORD through the local environment. Run gradle --no-configuration-cache -PegretSignRelease=true assembleRelease bundleRelease. Never save these credentials in the project.

## 简体中文

本工程使用 Android 8 及以上系统的 WebView 离线运行内嵌游戏。请更新系统 WebView。存档保存在应用的网页存储中。外部链接和网络服务已禁用。大屏设备可能覆盖请求的屏幕方向。

用 Android Studio 打开此目录，或安装 JDK 17、Gradle 8.11.1、Android SDK Platform 36 和 Build Tools 35.0.0，设置 ANDROID_HOME 后在此目录执行上面的命令。第一次构建需联网解析依赖。

测试时使用 build/outputs/apk 下的调试 APK。发布用的 APK 和 build/outputs/bundle 下的 AAB 默认未签名，请在 Android Studio 中选择 Generate Signed Bundle or APK 并用自己的密钥签名。密钥库应放在工程之外。更新应用时保留应用 ID 和签名身份，递增 game.json 中的 versionCode。\n\n无人值守发布签名时，用本地环境变量 EGRET_ANDROID_KEYSTORE 指定密钥库绝对路径，另设 EGRET_ANDROID_KEY_ALIAS、EGRET_ANDROID_STORE_PASSWORD 和 EGRET_ANDROID_KEY_PASSWORD，再执行 gradle --no-configuration-cache -PegretSignRelease=true assembleRelease bundleRelease。请勿将凭据写入工程。
`;

// Quote the entire Android resource so leading @ and ? stay literal and spaces survive aapt2.
function label(name) {
  return name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll("'", "\\'");
}

export function androidProject({ appId, name, version, versionCode, orientation, html, iconPng }) {
  return {
    'README.md': guide,
    'settings.gradle': `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = 'WingGame'
`,
    'build.gradle': build,
    'game.json': JSON.stringify({ appId, version, versionCode }, null, 2) + '\n',
    'src/main/assets/index.html': html,
    'src/main/java/org/egret/wing/GameActivity.java': activity,
    'src/main/AndroidManifest.xml': `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:theme="@android:style/Theme.Material.NoActionBar" android:allowBackup="false"
        android:label="@string/game_name" android:icon="@drawable/game_icon" android:usesCleartextTraffic="false">
        <activity android:name="org.egret.wing.GameActivity" android:exported="true"
            android:screenOrientation="${orientation === 'landscape' ? 'landscape' : 'portrait'}"
            android:configChanges="orientation|screenSize|smallestScreenSize|keyboardHidden|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    'src/main/res/values/strings.xml': `<resources>
    <string name="game_name" formatted="false">"${label(name)}"</string>
</resources>
`,
    ...(iconPng
      ? { 'src/main/res/drawable-nodpi/game_icon.png': iconPng }
      : {
          'src/main/res/drawable/game_icon.xml': `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48">
    <path android:fillColor="#0B141B" android:pathData="M0,0H48V48H0Z"/>
    <path android:fillColor="#59DDCA" android:pathData="M17,11L37,24L17,37Z"/>
</vector>
`
        })
  };
}
