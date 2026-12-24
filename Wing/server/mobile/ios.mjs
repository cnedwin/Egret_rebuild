// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Native project declarations share one bounded JSON grammar.
export function parseIosSettings(bytes) {
  if (bytes.length > 1024 * 1024) throw new Error();
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  // Match the packager's integer grammar. Count keys in the already valid
  // JSON so duplicate properties cannot be collapsed by JSON.parse.
  let keys = 0;
  const data = JSON.parse(text, (_, value, context) => {
    if (typeof value === 'number' && !/^\d+$/.test(context.source)) throw new Error();
    if (value && typeof value === 'object' && !Array.isArray(value)) keys += Object.keys(value).length;
    return value;
  });
  const syntax = text.replace(/"(?:\\.|[^"\\])*"/g, '');
  if ((syntax.match(/:/g)?.length ?? 0) !== keys) throw new Error();
  return data;
}

// Xcode reads these files directly. Only validated identifiers enter its build settings.
export function iosProject({ appId, name, version, versionCode, orientation, html, iconPng }) {
  if (
    typeof appId !== 'string' ||
    appId.length > 96 ||
    !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/.test(appId) ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 50 ||
    /[$"\\\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(name) ||
    typeof version !== 'string' ||
    !/^[1-9]\d{0,3}(?:\.(?:0|[1-9]\d?)){2}$/.test(version) ||
    !Number.isInteger(versionCode) ||
    versionCode < 1 ||
    versionCode > 2100000000 ||
    !['portrait', 'landscape'].includes(orientation) ||
    typeof html !== 'string' ||
    !html
  ) {
    throw new TypeError('Invalid iOS project settings');
  }
  const icon = appIcon(iconPng);
  const info = { author: 'xcode', version: 1 };
  const images = [
    { idiom: 'universal', platform: 'ios', size: '1024x1024', ...(icon ? { filename: 'Icon.png' } : {}) }
  ];
  return {
    'WingGame.xcodeproj/project.pbxproj': xcodeProject(appId, icon),
    'Game.swift': gameSource,
    'Info.plist': gameInfo({ name, orientation, version, versionCode }),
    'index.html': html,
    'Assets.xcassets/Contents.json': JSON.stringify({ info }) + '\n',
    'Assets.xcassets/AppIcon.appiconset/Contents.json': JSON.stringify({ info, images }) + '\n',
    ...(icon ? { 'Assets.xcassets/AppIcon.appiconset/Icon.png': iconPng } : {}),
    'README.md': instructions(icon)
  };
}

// Only forward a PNG with the dimensions of Xcode's single-size iOS icon.
// actool validates the full image during the build.
function appIcon(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 33) return false;
  const png = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    png.getUint32(0) === 0x89504e47 &&
    png.getUint32(4) === 0x0d0a1a0a &&
    png.getUint32(8) === 13 &&
    png.getUint32(12) === 0x49484452 &&
    png.getUint32(16) === 1024 &&
    png.getUint32(20) === 1024
  );
}

const teamId = /^[A-Z0-9]{10}$/;

/** The provisioning profiles that Xcode keeps on this Mac, where it does now and where older versions did. */
function profileFiles(env) {
  return ['Developer/Xcode/UserData', 'MobileDevice'].flatMap(dir => {
    const folder = path.join(env.HOME || os.homedir(), 'Library', dir, 'Provisioning Profiles');
    try {
      return fs
        .readdirSync(folder)
        .filter(file => file.endsWith('.mobileprovision'))
        .map(file => path.join(folder, file));
    } catch {
      return [];
    }
  });
}

// A profile is a property list in a signed message, which holds its text as it is. These are read only to tell what the
// Mac lacks before a build of minutes. Xcode picks the profile, and the finished app is checked with codesign.
function readProfile(file) {
  if (fs.statSync(file).size > 1024 * 1024) return undefined;
  const text = /<\?xml[^]*?<\/plist>/.exec(fs.readFileSync(file, 'latin1'))?.[0] ?? '';
  const value = (key, type) => new RegExp(`<key>${key}</key>\\s*<${type}>([^<]*)</${type}>`).exec(text)?.[1];
  const id = value('application-identifier', 'string'),
    expires = Date.parse(value('ExpirationDate', 'date')),
    teams = /<key>TeamIdentifier<\/key>\s*<array>([^]*?)<\/array>/.exec(text)?.[1].match(/[A-Z0-9]{10}/g);
  if (id === undefined || !teams || Number.isNaN(expires)) return undefined;
  const isDevelopment = /<key>get-task-allow<\/key>\s*<true\/>/.test(text);
  return { appId: id.slice(id.indexOf('.') + 1), expires, teams, isDevelopment };
}

/**
 * Tells what to do where no profile of this Mac signs an app with this identifier for the team, or undefined where one
 * does. Wing asks Apple for none, as that changes the account of the developer. With a profile that it cannot read it
 * tells nothing, and Xcode decides.
 */
export function missingIosProfile({ appId, env, now = Date.now() }) {
  const own = [];
  for (const file of profileFiles(env)) {
    let profile;
    try {
      profile = readProfile(file);
    } catch {}
    if (!profile) return undefined;
    if (profile.isDevelopment && profile.teams.includes(env.APPLE_TEAM_ID)) own.push(profile);
  }
  const fits = ({ appId: id }) => (id.endsWith('*') ? appId.startsWith(id.slice(0, -1)) : id === appId);
  const valid = own.filter(({ expires }) => expires > now);
  if (valid.some(fits)) return undefined;
  const others = [...new Set(valid.map(profile => profile.appId).filter(id => !id.includes('*')))].slice(0, 5);
  return (
    (own.some(fits)
      ? `本机用于应用标识 ${appId} 的开发描述文件已经到期。`
      : `本机没有能给应用标识 ${appId} 签名的开发描述文件。`) +
    'Wing 只使用本机已有的描述文件，不会改动你的 Apple 开发者账号。' +
    `请连上手机，在 Xcode 新建一个 iOS 应用工程，Bundle Identifier 填 ${appId}，选好团队后在手机上运行一次，再回来构建` +
    (others.length ? `；也可以在上架信息里把应用标识改成本机已有的：${others.join('、')}` : '') +
    '。'
  );
}

// Xcode uses the active developer directory. Check the local SDK without launching
// the IDE or asking the account to register a device, app ID or new profile.
export function iosTools({ format, env }) {
  const missing = [];
  if (!['simulator', 'ipa'].includes(format)) missing.push('请选择 iOS 模拟器应用或开发签名 IPA。');
  if (process.platform !== 'darwin') missing.push('请在安装完整 Xcode 的 Mac 上构建 iOS 应用。');
  else {
    const developer =
      env.DEVELOPER_DIR ||
      (fs.existsSync('/var/db/xcode_select_link')
        ? '/var/db/xcode_select_link'
        : '/Applications/Xcode.app/Contents/Developer');
    const root = developer.endsWith('.app') ? path.join(developer, 'Contents/Developer') : developer;
    const sdk = format === 'ipa' ? 'iPhoneOS' : 'iPhoneSimulator';
    const tools = ['xcodebuild', 'codesign', 'plutil', ...(format === 'ipa' ? ['lipo', 'ditto', 'security'] : [])];
    if (
      !tools.every(tool => fs.existsSync('/usr/bin/' + tool)) ||
      !fs.existsSync(path.join(root, 'Platforms', sdk + '.platform', 'Developer/SDKs', sdk + '.sdk'))
    ) {
      missing.push('请在 Xcode 中安装 iOS 平台，再选择完整 Xcode 作为命令行工具。');
    }
    if (format === 'ipa') {
      if (!profileFiles(env).length) missing.push('请先在 Xcode 配置匹配应用标识的开发证书和设备描述文件。');
    }
  }
  if (format === 'ipa' && !teamId.test(env.APPLE_TEAM_ID || '')) {
    missing.push('请在本机设置 10 位 APPLE_TEAM_ID，并使用本机已有的开发证书和描述文件。');
  }
  return { ready: !missing.length, missing };
}

// The project is freshly generated by Wing. Bind verification to the bundled page,
// not just the filename returned by Xcode.
export async function buildIos({ cwd, format, env, run }) {
  const ipa = format === 'ipa';
  if (!ipa && format !== 'simulator') throw new TypeError('不支持的 iOS 产物。');
  const team = env.APPLE_TEAM_ID;
  if (ipa && !teamId.test(team || '')) throw new TypeError('请在本机配置 10 位 APPLE_TEAM_ID。');
  const project = path.join(cwd, 'WingGame.xcodeproj');
  const source = fs.readFileSync(path.join(project, 'project.pbxproj'), 'utf8');
  const appId = /PRODUCT_BUNDLE_IDENTIFIER = "([a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){2,})";/.exec(source)?.[1];
  if (!path.isAbsolute(cwd) || !appId) throw new TypeError('请从 Wing 重新导出 iOS 工程。');
  const output = fs.mkdtempSync(path.join(cwd, 'ios-build-'));
  const derived = path.join(output, 'DerivedData');
  const build = ['-project', project, '-scheme', 'WingGame', '-derivedDataPath', derived, '-destination'];
  const call = async (tool, args, failure) => {
    try {
      return await run('/usr/bin/' + tool, args);
    } catch {
      throw new Error(failure);
    }
  };
  const check = path.join(output, 'verify');
  const verify = async app => {
    const error = 'iOS 产物的标识、签名或游戏内容校验失败。';
    const plist = async (key, file = path.join(app, 'Info.plist')) =>
      (await call('plutil', ['-extract', key, 'raw', '-o', '-', file], error)).trim();
    const args = ['--verify', '--deep', '--strict'];
    if (ipa) {
      args.push(`-R=anchor apple generic and identifier "${appId}" and certificate leaf[subject.OU] = "${team}"`);
      const arch = await call('lipo', ['-archs', path.join(app, 'WingGame')], error);
      const profile = path.join(check, 'profile.plist');
      const grants = path.join(check, 'grants.plist');
      await call('security', ['cms', '-D', '-i', path.join(app, 'embedded.mobileprovision'), '-o', profile], error);
      const signed = await call('codesign', ['--display', '--entitlements', '-', '--xml', app], error);
      fs.writeFileSync(grants, signed, { flag: 'wx', mode: 0o600 });
      const signedId = await plist('application-identifier', grants);
      const allowed = await plist('Entitlements.application-identifier', profile);
      if (
        !arch.trim().split(/\s+/).includes('arm64') ||
        (await plist('TeamIdentifier.0', profile)) !== team ||
        (await plist('Entitlements.get-task-allow', profile)) !== 'true' ||
        !(await plist('ProvisionedDevices.0', profile)) ||
        !(Date.parse(await plist('ExpirationDate', profile)) > Date.now()) ||
        (await plist('get-task-allow', grants)) !== 'true' ||
        signedId !== (await plist('ApplicationIdentifierPrefix.0', profile)) + '.' + appId ||
        !(allowed === signedId || (allowed.endsWith('*') && signedId.startsWith(allowed.slice(0, -1))))
      )
        throw new Error(error);
    }
    await call('codesign', [...args, app], error);
    if (
      (await plist('CFBundleIdentifier')) !== appId ||
      (await plist('CFBundleSupportedPlatforms.0')) !== (ipa ? 'iPhoneOS' : 'iPhoneSimulator') ||
      !fs.readFileSync(path.join(app, 'index.html')).equals(fs.readFileSync(path.join(cwd, 'index.html')))
    )
      throw new Error(error);
  };
  const instructions = '请检查 Xcode 的 iOS 支持、应用标识和已有的开发签名配置。';
  if (!ipa) {
    await call(
      'xcodebuild',
      [...build, 'generic/platform=iOS Simulator', '-configuration', 'Debug', 'build'],
      '模拟器构建失败，请检查 Xcode 的 iOS 平台与命令行工具。'
    );
    const app = path.join(derived, 'Build/Products/Debug-iphonesimulator/WingGame.app');
    await verify(app);
    return app;
  }

  const archive = path.join(output, 'WingGame.xcarchive');
  const options = path.join(output, 'ExportOptions.plist');
  const destination = path.join(output, 'export');
  fs.writeFileSync(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>method</key><string>debugging</string>
  <key>destination</key><string>export</string>
  <key>teamID</key><string>${team}</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
`,
    { mode: 0o600, flag: 'wx' }
  );
  await call(
    'xcodebuild',
    [
      ...build,
      'generic/platform=iOS',
      '-configuration',
      'Release',
      '-archivePath',
      archive,
      'DEVELOPMENT_TEAM=' + team,
      'archive'
    ],
    'iOS 归档失败。' + instructions
  );
  await call(
    'xcodebuild',
    ['-exportArchive', '-archivePath', archive, '-exportOptionsPlist', options, '-exportPath', destination],
    '开发签名 IPA 导出失败。' + instructions
  );
  const packages = fs
    .readdirSync(destination, { withFileTypes: true })
    .filter(file => file.isFile() && file.name.endsWith('.ipa'));
  if (packages.length !== 1) throw new Error('Xcode 未生成唯一的 IPA 文件。');
  const file = path.join(destination, packages[0].name);
  try {
    await call('ditto', ['-x', '-k', file, check], '无法解包检查 IPA。');
    await verify(path.join(check, 'Payload', 'WingGame.app'));
    return file;
  } finally {
    fs.rmSync(check, { recursive: true, force: true });
  }
}

function instructions(icon) {
  return `# WingGame for iOS

Open WingGame.xcodeproj on a Mac with Xcode. The WingGame scheme runs the bundled index.html in WKWebView on iOS 16.4 and later. It uses the app's persistent website data and blocks navigation away from the page. Games must include their assets and save progress before suspension. Removing the app deletes its data.

1. Choose an iPhone simulator and run the game. Check orientation, touch input, sound, backgrounding and relaunch.
2. For a device, select the WingGame target and open Signing & Capabilities. Choose your team and check that the bundle identifier matches your registered app. Keep credentials on the Mac.
3. ${icon ? 'Review AppIcon in Assets.xcassets.' : 'In Assets.xcassets, add your image to AppIcon. In the target build settings, set Asset Catalog App Icon Set Name to AppIcon.'} Use an opaque 1024 × 1024 PNG. Verify the version and build number in Info.plist.
4. Select a generic iOS device and choose Product > Archive. In Organizer, choose Distribute App and an export method supported by your team to create a signed IPA. For development, include the test phone in the provisioning profile.

## 构建 iOS 游戏

在装有 Xcode 的 Mac 上打开 WingGame.xcodeproj。WingGame 在 iOS 16.4 及以上通过 WKWebView 运行包内 index.html。应用保留网站数据，限制页面外跳。游戏资源须随包提供，游戏应在挂起前保存进度。卸载应用会删除本地数据。

1. 选择 iPhone 模拟器并运行游戏。检查方向、触控、声音、切后台和重启。
2. 真机调试时，选择 WingGame 目标并打开 Signing & Capabilities。选择团队，核对应用标识与已登记的标识一致。签名凭据保留在本机。
3. ${icon ? '在 Assets.xcassets 检查 AppIcon。' : '在 Assets.xcassets 的 AppIcon 中添加图标。进入目标的 Build Settings，把 Asset Catalog App Icon Set Name 设为 AppIcon。'}使用不透明的 1024 × 1024 PNG。在 Info.plist 中核对版本和构建号。
4. 选择通用 iOS 设备，执行 Product > Archive。在 Organizer 选择 Distribute App，按团队支持的导出方式生成签名 IPA。开发测试所用的描述文件须包含测试手机。
`;
}

const gameSource = `// SPDX-License-Identifier: Apache-2.0
import UIKit
import WebKit

@main
final class GameApp: UIResponder, UIApplicationDelegate {}

final class GameScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let game = GameController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = game
        self.window = window
        window.makeKeyAndVisible()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        game.setActive(false)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        game.setActive(true)
    }
}

final class GameController: UIViewController, WKNavigationDelegate {
    private let entry = Bundle.main.url(forResource: "index", withExtension: "html")!
    private let page: WKWebView = {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let web = WKWebView(frame: .zero, configuration: config)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        web.scrollView.delaysContentTouches = false
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .black
        return web
    }()
    private var active = false
    private var needsLoad = true
    private var suspended = false

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func loadView() {
        page.navigationDelegate = self
        view = page
    }

    func setActive(_ value: Bool) {
        active = value
        if !active && !needsLoad && !suspended {
            page.setAllMediaPlaybackSuspended(true, completionHandler: nil)
            suspended = true
        } else if active && suspended {
            page.setAllMediaPlaybackSuspended(false, completionHandler: nil)
            suspended = false
        }
        if active && needsLoad {
            needsLoad = false
            page.loadFileURL(entry, allowingReadAccessTo: entry)
        }
    }

    // A content process may be reclaimed while the game is in the background.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        needsLoad = true
        setActive(active)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let local = action.targetFrame?.isMainFrame == true && action.request.url == entry
        decisionHandler(local ? .allow : .cancel)
    }
}
`;

function gameInfo({ name, orientation, version, versionCode }) {
  const title = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const orientations = orientation === 'landscape' ? ['LandscapeLeft', 'LandscapeRight'] : ['Portrait'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key><string>${title}</string>
  <key>CFBundleName</key><string>WingGame</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${versionCode}</string>
  <key>LSRequiresIPhoneOS</key><true/>
  <key>UILaunchScreen</key><dict/>
  <key>UIRequiresFullScreen</key><true/>
  <key>UISupportedInterfaceOrientations</key>
  <array>
${orientations.map(side => '    <string>UIInterfaceOrientation' + side + '</string>').join('\n')}
  </array>
  <key>UIApplicationSceneManifest</key>
  <dict>
    <key>UIApplicationSupportsMultipleScenes</key><false/>
    <key>UISceneConfigurations</key>
    <dict>
      <key>UIWindowSceneSessionRoleApplication</key>
      <array>
        <dict>
          <key>UISceneConfigurationName</key><string>Game</string>
          <key>UISceneDelegateClassName</key><string>$(PRODUCT_MODULE_NAME).GameScene</string>
        </dict>
      </array>
    </dict>
  </dict>
</dict>
</plist>
`;
}

function xcodeProject(appId, hasIcon) {
  const target = `CODE_SIGN_STYLE = Automatic;
        INFOPLIST_FILE = Info.plist;
        PRODUCT_BUNDLE_IDENTIFIER = "${appId}";
        PRODUCT_NAME = WingGame;
        SWIFT_VERSION = 5.0;
        TARGETED_DEVICE_FAMILY = "1,2";${hasIcon ? '\n        ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;' : ''}`;
  const common = 'IPHONEOS_DEPLOYMENT_TARGET = 16.4; SDKROOT = iphoneos; CLANG_ENABLE_MODULES = YES;';
  return `// !$*UTF8*$!
{
  archiveVersion = 1;
  classes = {};
  objectVersion = 56;
  objects = {
    A00000000000000000000001 = {
      isa = PBXProject;
      buildConfigurationList = A00000000000000000000021;
      compatibilityVersion = "Xcode 14.0";
      developmentRegion = en;
      knownRegions = (en, Base);
      mainGroup = A00000000000000000000003;
      productRefGroup = A00000000000000000000004;
      projectDirPath = "";
      projectRoot = "";
      targets = (A00000000000000000000002);
    };
    A00000000000000000000002 = {
      isa = PBXNativeTarget;
      buildConfigurationList = A00000000000000000000022;
      buildPhases = (A00000000000000000000010, A00000000000000000000011, A00000000000000000000012);
      buildRules = ();
      dependencies = ();
      name = WingGame;
      productName = WingGame;
      productReference = A00000000000000000000009;
      productType = "com.apple.product-type.application";
    };
    A00000000000000000000003 = {
      isa = PBXGroup;
      children = (A00000000000000000000005, A00000000000000000000006, A00000000000000000000007,
                  A00000000000000000000008, A00000000000000000000004);
      sourceTree = "<group>";
    };
    A00000000000000000000004 = {isa = PBXGroup; children = (A00000000000000000000009); name = Products; sourceTree = "<group>";};
    A00000000000000000000005 = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = Game.swift; sourceTree = "<group>";};
    A00000000000000000000006 = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>";};
    A00000000000000000000007 = {isa = PBXFileReference; lastKnownFileType = text.html; path = index.html; sourceTree = "<group>";};
    A00000000000000000000008 = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>";};
    A00000000000000000000009 = {isa = PBXFileReference; explicitFileType = wrapper.application; path = WingGame.app; sourceTree = BUILT_PRODUCTS_DIR;};
    A00000000000000000000010 = {
      isa = PBXSourcesBuildPhase;
      buildActionMask = 2147483647;
      files = (A00000000000000000000013);
      runOnlyForDeploymentPostprocessing = 0;
    };
    A00000000000000000000011 = {
      isa = PBXFrameworksBuildPhase;
      buildActionMask = 2147483647;
      files = ();
      runOnlyForDeploymentPostprocessing = 0;
    };
    A00000000000000000000012 = {
      isa = PBXResourcesBuildPhase;
      buildActionMask = 2147483647;
      files = (A00000000000000000000014, A00000000000000000000015);
      runOnlyForDeploymentPostprocessing = 0;
    };
    A00000000000000000000013 = {isa = PBXBuildFile; fileRef = A00000000000000000000005;};
    A00000000000000000000014 = {isa = PBXBuildFile; fileRef = A00000000000000000000007;};
    A00000000000000000000015 = {isa = PBXBuildFile; fileRef = A00000000000000000000008;};
    A00000000000000000000021 = {
      isa = XCConfigurationList;
      buildConfigurations = (A00000000000000000000023, A00000000000000000000024);
      defaultConfigurationIsVisible = 0;
      defaultConfigurationName = Release;
    };
    A00000000000000000000022 = {
      isa = XCConfigurationList;
      buildConfigurations = (A00000000000000000000025, A00000000000000000000026);
      defaultConfigurationIsVisible = 0;
      defaultConfigurationName = Release;
    };
    A00000000000000000000023 = {isa = XCBuildConfiguration; name = Debug; buildSettings = {${common} SWIFT_OPTIMIZATION_LEVEL = "-Onone";};};
    A00000000000000000000024 = {isa = XCBuildConfiguration; name = Release; buildSettings = {${common} DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";};};
    A00000000000000000000025 = {isa = XCBuildConfiguration; name = Debug; buildSettings = {
        ${target}
      };
    };
    A00000000000000000000026 = {isa = XCBuildConfiguration; name = Release; buildSettings = {
        ${target}
      };
    };
  };
  rootObject = A00000000000000000000001;
}
`;
}
