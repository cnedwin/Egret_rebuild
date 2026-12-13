// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';

function file(p, executable = false) {
  if (!p || !path.isAbsolute(p)) return false;
  try {
    fs.accessSync(p, executable ? fs.constants.X_OK : fs.constants.R_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

// Use DevEco's JavaScript launchers directly so no batch processor sees project paths.
function devEco(format, env) {
  const windows = process.platform === 'win32';
  const missing = [];
  const systemStudio = windows
    ? path.join(env.ProgramFiles || 'C:\\Program Files', 'Huawei', 'DevEco Studio')
    : '/Applications/DevEco-Studio.app/Contents';
  const configured = env.DEVECO_STUDIO_HOME;
  let studio = configured || (env.DEVECO_SDK_HOME ? path.dirname(env.DEVECO_SDK_HOME) : systemStudio);
  if (studio.endsWith('.app')) studio = path.join(studio, 'Contents');
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(p => path.isAbsolute(p));
  function locate(relative, executable = false) {
    const bundled = path.join(studio, 'tools', relative);
    if (configured || file(bundled, executable)) return bundled;
    return dirs.map(dir => path.join(dir, path.basename(relative))).find(p => file(p, executable));
  }
  const sdk = configured ? path.join(studio, 'sdk') : env.DEVECO_SDK_HOME || path.join(studio, 'sdk');
  const javaName = windows ? 'java.exe' : 'java';
  const bundledJava = path.join(studio, 'jbr');
  const javaHome = [path.join(bundledJava, 'Contents/Home'), bundledJava, ...(configured ? [] : [env.JAVA_HOME])].find(
    p => p && file(path.join(p, 'bin', javaName), true)
  );
  const node = locate(windows ? 'node/node.exe' : 'node/bin/node', true);
  const ohpm = locate('ohpm/bin/pm-cli.js');
  const hvigor = locate('hvigor/bin/hvigorw.js');
  const verifier = path.join(sdk, 'default/openharmony/toolchains/lib/hap-sign-tool.jar');
  if (format !== 'hap' && format !== 'signed-hap') missing.push('请选择未签名 HAP 或签名 HAP。');
  if (!file(node, true) || !file(ohpm) || !file(hvigor))
    missing.push(
      '请将 DEVECO_STUDIO_HOME 设为 DevEco Studio 安装目录，或将配套 Node、Ohpm 和 Hvigor 的 bin 目录加入 PATH。'
    );
  if (!javaHome) missing.push('请安装 DevEco Studio 配套 JDK 或配置 JAVA_HOME。');
  if (!file(path.join(sdk, 'default/sdk-pkg.json')))
    missing.push('请在 DevEco Studio 安装 HarmonyOS SDK，或将 DEVECO_SDK_HOME 指向 SDK 目录。');
  if (format === 'signed-hap') {
    if (!file(verifier)) missing.push('请安装 HarmonyOS SDK 中的 hap-sign-tool.jar 签名校验工具。');
    const dir = env.WING_HARMONY_SIGN_DIR || '';
    const mode = env.WING_HARMONY_SIGN_MODE ?? 'deveco';
    if (mode === 'local') {
      for (const name of ['app.p12', 'app.cer', 'app.p7b'])
        if (!file(path.join(dir, name))) missing.push('请在外部 WING_HARMONY_SIGN_DIR 绝对路径下提供 ' + name + '。');
      for (const key of credentials) if (!env[key]) missing.push('请通过本机秘密管理器提供 ' + key + '。');
      if (/^openharmony application /i.test(env.WING_HARMONY_KEY_ALIAS?.trim() || ''))
        missing.push('请使用自己的发行证书，不可使用 SDK 演示签名。');
    } else if (mode === 'deveco') {
      if (!file(path.join(dir, 'sign-config.json5')))
        missing.push('请将 WING_HARMONY_SIGN_DIR 设为本机含 sign-config.json5 的 DevEco .sign 目录的绝对路径。');
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(env.WING_HARMONY_SIGN_NAME ?? 'default'))
        missing.push('请将 WING_HARMONY_SIGN_NAME 设为有效的本地签名配置名。');
    } else missing.push('请将 WING_HARMONY_SIGN_MODE 设为 deveco 或 local。');
  }
  return { missing, node, ohpm, hvigor, javaHome, javaName, sdk, verifier };
}

export function harmonyosTools({ format, env }) {
  const { missing } = devEco(format, env);
  return { ready: missing.length === 0, missing };
}

function checkOutput(filename) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.size === 0) throw new Error();
}

const credentials = ['WING_HARMONY_KEY_ALIAS', 'WING_HARMONY_KEY_PASSWORD', 'WING_HARMONY_STORE_PASSWORD'];

// Java's source launcher calls the SDK's own public entry point in-process. The
// CLI accepts passwords only via a console or argv, neither usable unattended.
const localSigner = `import com.ohos.hapsigntool.HapSignTool;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Locale;

class WingHapSigner {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        Path chain = dir.resolve("app.cer");
        try (var input = Files.newInputStream(chain)) {
            var leaf = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
            leaf.checkValidity();
            String subject = leaf.getSubjectX500Principal().getName().toUpperCase(Locale.ROOT);
            if (subject.contains("CN=OPENHARMONY APPLICATION ")) throw new IllegalArgumentException();
        }
        HapSignTool.main(new String[] {
            "sign-app", "-mode", "localSign", "-signAlg", "SHA256withECDSA",
            "-keyAlias", System.getenv("WING_HARMONY_KEY_ALIAS"), "-inFile", args[1], "-outFile", args[2],
            "-appCertFile", chain.toString(), "-profileFile", dir.resolve("app.p7b").toString(),
            "-keystoreFile", dir.resolve("app.p12").toString(),
            "-keyPwd", System.getenv("WING_HARMONY_KEY_PASSWORD"),
            "-keystorePwd", System.getenv("WING_HARMONY_STORE_PASSWORD")
        });
    }
}
`;

function checkProfile(cwd, result) {
  checkOutput(result);
  const { verifiedPassed, content } = JSON.parse(fs.readFileSync(result, 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(cwd, 'AppScope/app.json5'), 'utf8')).app;
  const now = Date.now() / 1000;
  if (
    verifiedPassed !== true ||
    content?.type !== 'release' ||
    content['bundle-info']?.['bundle-name'] !== app.bundleName ||
    !(content.validity?.['not-before'] <= now && now < content.validity?.['not-after'])
  )
    throw new Error();
}

export async function buildHarmonyos({ cwd, format, env, run }) {
  const { missing, node, ohpm, hvigor, javaHome, javaName, sdk, verifier } = devEco(format, env);
  if (missing.length) throw new Error(missing.join(' '));
  const signed = format === 'signed-hap';
  const local = signed && env.WING_HARMONY_SIGN_MODE === 'local';
  const out = path.join(
    cwd,
    'entry/build/default/outputs/default',
    signed ? 'entry-default-signed.hap' : 'entry-default-unsigned.hap'
  );
  const extra = {
    JAVA_HOME: javaHome,
    DEVECO_SDK_HOME: sdk,
    PATH: [path.dirname(node), path.join(javaHome, 'bin'), env.PATH || env.Path].filter(Boolean).join(path.delimiter)
  };
  // The caller merges these overrides into the build environment before spawn.
  for (const key of Object.keys(env)) if (credentials.includes(key.toUpperCase())) extra[key] = undefined;
  let stage = '请使用全新的鸿蒙工程构建目录。';
  try {
    if (!path.isAbsolute(cwd) || fs.existsSync(out) || fs.existsSync(path.join(cwd, '.sign'))) throw new Error();
    stage = 'Ohpm 安装失败，请检查 DevEco Studio 配套工具。';
    await run(node, [ohpm, 'install', '--all'], extra);
    stage = signed
      ? '鸿蒙签名构建失败，请检查 SDK、配置名称、证书、描述文件和应用标识。'
      : '鸿蒙构建失败，请检查 DevEco Studio 和 HarmonyOS SDK。';
    const assemble = () =>
      run(
        node,
        [
          hvigor,
          'assembleHap',
          '--mode',
          'module',
          '-p',
          'product=default',
          '-p',
          'module=entry@default',
          '-p',
          signed ? 'buildMode=release' : 'buildMode=debug',
          '--no-daemon'
        ],
        extra
      );
    if (signed && !local) {
      // Point Hvigor at the existing DevEco configuration only for this build. Never
      // copy its contents or pass passwords to a child process on the command line.
      const link = path.join(cwd, '.sign');
      const profile = path.join(cwd, 'build-profile.json5');
      const original = fs.readFileSync(profile);
      const build = JSON.parse(original);
      build.app.products[0].signingConfig = env.WING_HARMONY_SIGN_NAME ?? 'default';
      fs.symlinkSync(env.WING_HARMONY_SIGN_DIR, link, process.platform === 'win32' ? 'junction' : 'dir');
      try {
        fs.writeFileSync(profile, json(build));
        await assemble();
      } finally {
        try {
          fs.unlinkSync(link);
        } finally {
          fs.writeFileSync(profile, original);
        }
      }
    } else await assemble();
    const java = path.join(javaHome, 'bin', javaName);
    if (local) {
      stage = '鸿蒙本地签名失败，请检查 DevEco JDK、发行证书、密钥和描述文件。';
      const unsigned = path.join(path.dirname(out), 'entry-default-unsigned.hap');
      checkOutput(unsigned);
      if (fs.existsSync(out)) throw new Error();
      const scratch = fs.mkdtempSync(path.join(cwd, '.signer-'));
      try {
        const source = path.join(scratch, 'WingHapSigner.java');
        fs.writeFileSync(source, localSigner, { flag: 'wx', mode: 0o600 });
        const signerEnv = { ...extra };
        for (const key of credentials) delete signerEnv[key];
        await run(java, ['-cp', verifier, source, env.WING_HARMONY_SIGN_DIR, unsigned, out], signerEnv);
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    }
    stage = signed ? '未生成签名 HAP，请配置现有的 DevEco 签名。' : '未生成未签名 HAP。';
    checkOutput(out);
    if (signed) {
      stage = 'HAP 签名校验失败，请检查签名证书和描述文件。';
      const scratch = fs.mkdtempSync(path.join(cwd, '.verify-'));
      try {
        const chain = path.join(scratch, 'chain.cer'),
          profile = path.join(scratch, 'app.p7b');
        await run(
          java,
          ['-jar', verifier, 'verify-app', '-inFile', out, '-outCertChain', chain, '-outProfile', profile],
          extra
        );
        checkOutput(chain);
        checkOutput(profile);
        if (local) {
          stage = '请提供签名有效、未过期且与应用标识相符的发行描述文件。';
          const result = path.join(scratch, 'profile.json');
          await run(java, ['-jar', verifier, 'verify-profile', '-inFile', profile, '-outFile', result], extra);
          checkProfile(cwd, result);
        }
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    }
    return out;
  } catch {
    // Native tool output can include credential fields and personal filesystem locations.
    throw new Error(stage);
  }
}

const json = value => JSON.stringify(value, null, 2) + '\n';
const task = name => `import { ${name} } from '@ohos/hvigor-ohos-plugin';
export default { system: ${name}, plugins: [] };
`;

const ability = `import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  onCreate(): void {
    AppStorage.setOrCreate('gameActive', false);
  }

  async onWindowStageCreate(stage: window.WindowStage): Promise<void> {
    try {
      const main = await stage.getMainWindow();
      await main.setWindowLayoutFullScreen(true);
      await main.setWindowSystemBarEnable([]);
    } catch {
      console.warn('Full screen is unavailable in this window.');
    }
    try {
      await stage.loadContent('pages/Index');
    } catch (error) {
      console.error('Could not load the offline game page: ' + String(error));
    }
  }

  onForeground(): void { AppStorage.setOrCreate('gameActive', true); }
  onBackground(): void { AppStorage.setOrCreate('gameActive', false); }
  onDestroy(): void { AppStorage.setOrCreate('gameActive', false); }
}
`;

const page = `import { webview } from '@kit.ArkWeb';

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private attached: boolean = false;
  @StorageProp('gameActive') @Watch('syncGame') active: boolean = false;

  private syncGame(): void {
    if (!this.attached) return;
    // This application owns a single Web instance. Timer suspension is process-wide.
    try {
      if (this.active) {
        webview.WebviewController.resumeAllTimers();
        this.controller.onActive();
        this.controller.setAudioMuted(false);
        this.controller.resumeAllMedia();
      } else {
        this.controller.setAudioMuted(true);
        this.controller.pauseAllMedia();
        this.controller.onInactive();
        webview.WebviewController.pauseAllTimers();
      }
    } catch (error) {
      console.warn('Game view state change failed: ' + String(error));
    }
  }

  aboutToDisappear(): void { this.attached = false; }

  build() {
    Stack() {
      Web({ src: $rawfile('index.html'), controller: this.controller })
        .width('100%')
        .height('100%')
        .expandSafeArea([SafeAreaType.SYSTEM, SafeAreaType.CUTOUT])
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .zoomAccess(false)
        .fileAccess(false)
        .geolocationAccess(false)
        .blockNetwork(true)
        .multiWindowAccess(false)
        .allowWindowOpenMethod(false)
        .onOverrideUrlLoading((request: WebResourceRequest): boolean => {
          const url = request.getRequestUrl();
          return !((url.startsWith('resource://') || url.startsWith('file:///')) && url.endsWith('/index.html'));
        })
        .onControllerAttached(() => {
          this.attached = true;
          this.syncGame();
        })
    }
    .width('100%')
    .height('100%')
  }
}
`;

const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192">
  <rect width="192" height="192" fill="#0B2537"/>
  <path d="M44 65H148L96 149Z" fill="#4FE4C9"/>
  <circle cx="96" cy="74" r="28" fill="#FFF2B3"/>
</svg>
`;

const guide = `# HarmonyOS · Wing

Open this directory in DevEco Studio with the HarmonyOS SDK (API 12 or newer). Sync the project and build the entry HAP. For the command line, use the matching DevEco tools and environment in this directory.

\`\`\`sh
ohpm install --all
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
\`\`\`

Check \`entry/build/default/outputs/default/\`. The unsigned HAP is for build checks. Before installation, configure your certificate and profile under Project Structure → Signing Configs and select that configuration for the default product. Match the bundle name in \`AppScope/app.json5\`. For a release HAP, select your release credentials and repeat the build with \`-p buildMode=release\`. Keep signing files private.

ArkWeb loads the embedded game without network access or a native bridge. DOM storage is enabled. Test touch, sound, background recovery and saved progress on your target device. Games requiring remote services or browser features missing from the device need separate adaptation.

## 简体中文

用装有 HarmonyOS SDK（API 12 及以上）的 DevEco Studio 打开此目录。同步工程后构建 entry 模块的 HAP。命令行构建时，配置对应的 DevEco 工具环境，在本目录执行上面的命令。

产物位于 \`entry/build/default/outputs/default/\`。未签名的 HAP 仅供构建检查。安装前在“项目结构 → 签名配置”中配置自己的证书和描述文件，为 default 产品选择该签名。包名需匹配 \`AppScope/app.json5\`。正式构建时选择发布签名，再用 \`-p buildMode=release\` 重跑构建。请妥善保管签名文件。

ArkWeb 运行内嵌游戏，启用 DOM 存储，关闭联网且不提供原生桥接。请在目标设备验证触控、声音、前后台恢复和进度保存。依赖远程服务或设备缺少的浏览器能力时，需要单独适配。
`;

// The caller validates the identity and supplies a complete self-contained Wing export.
export function harmonyosProject({ appId, name, version, versionCode, orientation, html, iconPng }) {
  const media = 'AppScope/resources/base/media/app_icon';
  return {
    'README.md': guide,
    '.gitignore':
      '.hvigor/\n.ohos/\n.idea/\n.sign/\nlocal.properties\noh_modules/\nbuild/\n*.p12\n*.p7b\n*.cer\n*.hap\n',
    'hvigor/hvigor-config.json5': json({ modelVersion: '5.0.0', dependencies: {} }),
    'hvigorfile.ts': task('appTasks'),
    'oh-package.json5': json({ modelVersion: '5.0.0', dependencies: {}, devDependencies: {} }),
    'build-profile.json5': json({
      app: {
        signingConfigs: [],
        products: [{ name: 'default', compatibleSdkVersion: '5.0.0(12)', runtimeOS: 'HarmonyOS' }],
        buildModeSet: [{ name: 'debug' }, { name: 'release' }]
      },
      modules: [{ name: 'entry', srcPath: './entry', targets: [{ name: 'default', applyToProducts: ['default'] }] }]
    }),
    'AppScope/app.json5': json({
      app: { bundleName: appId, versionCode, versionName: version, icon: '$media:app_icon', label: '$string:app_name' }
    }),
    'AppScope/resources/base/element/string.json': json({ string: [{ name: 'app_name', value: name }] }),
    [media + (iconPng ? '.png' : '.svg')]: iconPng ?? icon,
    'entry/hvigorfile.ts': task('hapTasks'),
    'entry/oh-package.json5': json({ name: 'entry', version, dependencies: {} }),
    'entry/build-profile.json5': json({ apiType: 'stageMode', targets: [{ name: 'default' }] }),
    'entry/src/main/module.json5': json({
      module: {
        name: 'entry',
        type: 'entry',
        mainElement: 'EntryAbility',
        deviceTypes: ['phone', 'tablet'],
        deliveryWithInstall: true,
        installationFree: false,
        pages: '$profile:main_pages',
        abilities: [
          {
            name: 'EntryAbility',
            srcEntry: './ets/entryability/EntryAbility.ets',
            orientation,
            icon: '$media:app_icon',
            label: '$string:app_name',
            startWindowIcon: '$media:app_icon',
            startWindowBackground: '$color:background',
            exported: true,
            skills: [{ entities: ['entity.system.home'], actions: ['action.system.home'] }]
          }
        ]
      }
    }),
    'entry/src/main/ets/entryability/EntryAbility.ets': ability,
    'entry/src/main/ets/pages/Index.ets': page,
    'entry/src/main/resources/base/profile/main_pages.json': json({ src: ['pages/Index'] }),
    'entry/src/main/resources/base/element/color.json': json({ color: [{ name: 'background', value: '#0B141B' }] }),
    'entry/src/main/resources/rawfile/index.html': html
  };
}
