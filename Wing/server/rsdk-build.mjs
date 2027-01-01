// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { reachesServers, resolveKit } from './rsdk-project.mjs';
import { buildAndroid, androidTools } from './mobile/android.mjs';
import { buildHarmonyos, harmonyosTools } from './mobile/harmonyos.mjs';
import { buildRsdkIos, rsdkIosTools } from './rsdk-ios.mjs';

function file(p) {
  return !!p && path.isAbsolute(p) && fs.statSync(p, { throwIfNoEntry: false })?.isFile();
}
function command(env, name) {
  return (env.PATH || env.Path || '')
    .split(path.delimiter)
    .filter(dir => path.isAbsolute(dir))
    .map(dir => path.join(dir, process.platform === 'win32' ? name + '.exe' : name))
    .find(file);
}

export function bundler(env, root) {
  const home = env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  const locations = env.EGRET_RSDK_ESBUILD
    ? [env.EGRET_RSDK_ESBUILD]
    : [
        path.join(home, 'rsdk', 'node_modules/esbuild'),
        path.join(root, 'node_modules/esbuild'),
        path.join(root, 'work/bundler/node_modules/esbuild')
      ];
  return locations.find(dir => {
    try {
      if (!path.isAbsolute(dir)) return false;
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      return pkg.name === 'esbuild' && pkg.version === '0.28.2';
    } catch {
      return false;
    }
  });
}

export function rsdkTools(target, format, env, engineVersion) {
  const probe = target === 'ios' ? rsdkIosTools : target === 'android' ? androidTools : harmonyosTools;
  const { missing } = probe({ format, env });
  const { root: rsdkRoot, issue } = resolveKit(target, env, { engineVersion });
  const esbuild = rsdkRoot && bundler(env, rsdkRoot);
  if (issue) missing.unshift(issue);
  else {
    if (
      format === 'app-store' &&
      !['ios_privacy.py', 'ios_symbols.py', 'ios_distribution.py', 'ios_plugins.py'].every(name =>
        file(path.join(rsdkRoot, 'runtime-sdk/ios', name))
      )
    )
      missing.push('请安装支持 App Store 本地导出和隐私检查的 RSDK 套件。');
    if (!file(path.join(rsdkRoot, 'packages/engine/dist/index.js')))
      missing.push('请先在 RSDK 根目录安装锁定的依赖，执行 node tools/build.mjs。');
    if (!esbuild)
      missing.push(
        '原生构建需要 esbuild 0.28.2。请在套件目录执行 npm install --prefix work/bundler --ignore-scripts --no-save esbuild@0.28.2。'
      );
  }
  if (!command(env, 'cargo') || !command(env, 'rustc'))
    missing.push('请将 Rust 1.100.0 的 cargo、rustc 加入 PATH，并安装目标平台的标准库。');
  if (target === 'ios' && !command(env, 'cmake')) missing.push('请安装 CMake 3.24 或更高版本并加入 PATH。');
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  const ndk = env.ANDROID_NDK_HOME || (sdk && path.join(sdk, 'ndk', '27.2.12479018'));
  const jdk =
    env.JAVA_HOME || (command(env, 'javac') && path.dirname(path.dirname(fs.realpathSync(command(env, 'javac')))));
  if (target === 'android' && (!ndk || !file(path.join(ndk, 'NOTICE.toolchain'))))
    missing.push('请安装 Android NDK r27c，或通过 ANDROID_NDK_HOME 指定 NDK。');
  return { missing, rsdkRoot, esbuild, ndk, sdk, jdk };
}

// Reuse RSDK's reviewed library identities. No game-provided URLs or channel libraries.
export async function networkChannel(dir, root, env) {
  const { networkLibraries } = await import(
    pathToFileURL(path.join(root, 'runtime-sdk/android/network/install.mjs')).href
  );
  const libraries = networkLibraries();
  const folders = new Map([
    ['Java-WebSocket-1.6.0.jar', 'org/java-websocket/Java-WebSocket/1.6.0'],
    ['slf4j-api-2.0.13.jar', 'org/slf4j/slf4j-api/2.0.13']
  ]);
  const folder = path.join(dir, 'network-libs');
  fs.mkdirSync(folder);
  const mirror = env.EGRET_ANDROID_MAVEN_REPO;
  if (mirror && !path.isAbsolute(mirror)) throw new Error('请使用 Maven 本地仓库的绝对路径。');
  for (const { file, sha256 } of libraries) {
    const parent = folders.get(file);
    if (!parent) throw new Error('请使用配套版本的 RSDK 网络模块。');
    const key = parent + '/' + file;
    let bytes;
    try {
      if (mirror) bytes = fs.readFileSync(path.join(mirror, key));
      else {
        const response = await fetch('https://repo.maven.apache.org/maven2/' + key, {
          redirect: 'error',
          signal: AbortSignal.timeout(30000)
        });
        if (!response.ok || Number(response.headers.get('content-length')) > 1048576) throw new Error();
        bytes = Buffer.from(await response.arrayBuffer());
      }
    } catch {
      throw new Error('请检查 Maven Central 连接或 EGRET_ANDROID_MAVEN_REPO 中的 ' + key);
    }
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('网络库校验失败：' + file);
    fs.writeFileSync(path.join(folder, file), bytes, { flag: 'wx' });
  }
  const manifest = path.join(folder, 'archives.json');
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, libraries }));
  return manifest;
}

// Construct only fixed, locally installed tools. The project cannot supply a
// command, adapter path or signer. Preparation receives no signing credentials.
export async function buildRsdk({ cwd, target, format, env, receipt, directDir, run, prepare, runIn, onIosEvidence }) {
  const { missing, rsdkRoot, esbuild, ndk, sdk, jdk } = rsdkTools(target, format, env, receipt.engine);
  if (missing.length) throw new Error(missing.join(' '));
  const projectDir = directDir || path.join(cwd, 'game');
  if (target === 'ios')
    return buildRsdkIos({ cwd, format, env, run, rsdkRoot, esbuild, receipt, projectDir, onIosEvidence });
  const app = path.join(cwd, 'app');
  const { name, appId, version, versionCode, iconSha256 } = receipt,
    networked = reachesServers(receipt);
  const base = [
    '--project',
    projectDir,
    '--esbuild',
    esbuild,
    '--out',
    app,
    '--name',
    name,
    '--version-code',
    String(versionCode),
    '--version-name',
    version,
    ...(networked ? ['--network', path.join(cwd, 'network.json')] : [])
  ];
  const icon = path.join(cwd, 'icon.png');
  const script = (name, ...args) => prepare(process.execPath, [path.join(rsdkRoot, 'runtime-sdk', name), ...args]);
  const invoke = runIn(app);
  if (target === 'android') {
    if (networked) base.push('--channel', await networkChannel(cwd, rsdkRoot, env));
    const aar = path.join(cwd, 'player.aar');
    const cache =
      env.EGRET_V8_CACHE ||
      path.join(env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing'), 'rsdk', 'v8-cache');
    if (!path.isAbsolute(cache)) throw new Error('V8 缓存需要绝对路径');
    try {
      await script(
        'android/player/build-aar.mjs',
        '--sdk',
        sdk,
        '--ndk',
        ndk,
        '--jdk',
        jdk,
        '--project',
        projectDir,
        '--out',
        aar,
        '--v8-cache',
        cache
      );
    } catch {
      throw new Error('RSDK 播放器构建失败。请检查 NDK、aarch64-linux-android 和固定版本的 V8 下载。');
    }
    try {
      await script(
        'android/player/create-app.mjs',
        ...base,
        '--aar',
        aar,
        '--id',
        appId,
        ...(iconSha256 ? ['--icon', icon] : [])
      );
    } catch {
      throw new Error('Android 原生工程准备失败，请检查游戏入口、资源和 RSDK 能力声明。');
    }
    return buildAndroid({ cwd: app, format, env, run: invoke, rsdk: true });
  }
  try {
    await script('harmonyos/prepare.mjs', ...base, '--bundle', appId, '--advanced-world3d');
    if (iconSha256) {
      const media = path.join(app, 'AppScope/resources/base/media');
      fs.copyFileSync(icon, path.join(media, 'app_icon.png'), fs.constants.COPYFILE_EXCL);
      fs.unlinkSync(path.join(media, 'app_icon.svg'));
    }
  } catch {
    throw new Error('HarmonyOS 原生工程准备失败，请检查游戏入口、资源和 RSDK 能力声明。');
  }
  try {
    await prepare(process.execPath, [path.join(app, 'build.mjs'), '--native']);
  } catch {
    throw new Error('请检查 Rust 的 aarch64-unknown-linux-ohos 编译目标和 HarmonyOS 工具链。');
  }
  return buildHarmonyos({ cwd: app, format, env, run: invoke });
}
