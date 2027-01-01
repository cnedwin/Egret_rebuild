// SPDX-License-Identifier: Apache-2.0
import { beginWork } from './WorkProgress';
import React, { useEffect, useState } from 'react';
import { SilentSounds } from './SilentSounds';
import { UnlistedServers } from './UnlistedServers';
import { StoreReview } from './StoreReview';

const targets = {
  android: {
    label: 'Android',
    ide: 'Android Studio',
    loader: 'WebView',
    formats: { apk: '调试 APK', 'release-apk': '签名 APK', aab: '签名 AAB' }
  },
  ios: { label: 'iOS', ide: 'Xcode', loader: 'WKWebView', formats: { simulator: '模拟器 App', ipa: '开发签名 IPA' } },
  harmonyos: {
    label: 'HarmonyOS',
    ide: 'DevEco Studio',
    loader: 'ArkWeb',
    formats: { hap: '未签名 HAP', 'signed-hap': '签名 HAP' }
  }
};
type Target = keyof typeof targets;
type Runtime = 'native' | 'h5';
const graphics = { android: 'V8 · OpenGL ES 3', ios: 'JavaScriptCore · Metal', harmonyos: 'JSVM · OpenGL ES 3' };
function runtimeFormats(target: Target, runtime: Runtime) {
  const formats: Record<string, string> = { ...targets[target].formats };
  if (target === 'ios' && runtime === 'native') {
    formats.archive = '商店归档 · Xcode';
    formats['app-store'] = '发行 IPA · App Store';
  }
  return formats;
}
type PackPlan = { baseURL: string; budgetBytes: number; packCount: number };
type PublishedPacks = PackPlan & {
  directory: 'asset-packs';
  bytes: number;
  resourceCount: number;
  manifestSha256: string;
  uploaded: false;
};

function PackDelivery({ plan, built }: { plan?: PackPlan; built?: PublishedPacks }) {
  if (!plan && !built) return null;
  const en = document.documentElement.lang.startsWith('en');
  const size = (bytes: number) =>
    bytes < 1048576 ? bytes.toLocaleString() + ' B' : Number((bytes / 1048576).toFixed(2)) + ' MiB';
  return (
    <div className="store-status mobile-detail" data-testid="ios-asset-delivery">
      <b>{en ? 'On-demand assets' : '按需资源'}</b>
      {plan && (
        <p>
          {en ? 'Current project' : '当前项目'} · {plan.packCount}{' '}
          {en ? (plan.packCount === 1 ? 'pack' : 'packs') : '个分包'} · {en ? 'Cache limit' : '缓存上限'}{' '}
          {size(plan.budgetBytes)} · <code>{plan.baseURL}</code>
        </p>
      )}
      {built ? (
        <>
          <p>
            {en ? 'Last build' : '上次构建'} · {built.resourceCount}{' '}
            {en ? (built.resourceCount === 1 ? 'file' : 'files') : '个资源文件'} · {size(built.bytes)} ·{' '}
            {en ? 'Verified locally. No files uploaded.' : '已在本机校验，未上传。'}
          </p>
          <p>
            {en ? 'Deploy only the contents of ' : '请仅将输出目录中 '}
            <code>{built.directory}/</code>
            {en ? ' to ' : ' 内的文件部署至 '}
            <code>{built.baseURL}/</code>
            {en ? '. Keep the app and debug symbols private.' : '。请勿上传安装包和调试符号。'}
          </p>
        </>
      ) : (
        <p>
          {en
            ? 'The build saves files to asset-packs/ for separate CDN deployment.'
            : '构建后请单独部署 asset-packs/ 内的文件，Wing 不会自动上传。'}
        </p>
      )}
    </div>
  );
}

type Config = {
  exportIssue?: string;
  iosAssetPlan?: PackPlan;
  name: string;
  appId: string;
  version: string;
  versionCode: number;
  orientation: string;
  engine: string;
};
type Diagnostics = {
  status: 'pass' | 'blocked';
  issues: { code: string; message: string }[];
};
type Result = {
  state: string;
  format: string;
  target: Target;
  error?: string;
  diagnostics?: Diagnostics;
  result?: {
    file: string;
    appId: string;
    version: string;
    versionCode: number;
    out: string;
    artifactSha256?: string;
    diagnostics?: Diagnostics;
    distributionSigned?: boolean;
    uploaded?: boolean;
    appleValidated?: boolean;
    releaseCheckFile?: string;
    packageReceiptFile?: string;
    assetPacks?: PublishedPacks;
    symbols?: { dsym: string; sourceMap: string };
    silentSounds?: { file: string; reason: string }[];
    unlistedServers?: { server: string; reason: string }[];
    signature: 'distribution' | 'organizer' | 'verified' | 'debug' | 'unsigned' | 'simulator';
  };
};
type Check = {
  cli?: { prefix: string; shell: string };
  cliIssue?: string;
  busy: boolean;
  job?: Result;
  missing: string[];
  ready: boolean;
};
function edit() {
  const drawer = document.querySelector<HTMLDetailsElement>('[data-testid="release-drawer"]');
  if (drawer) {
    drawer.open = true;
    drawer.querySelector<HTMLInputElement>('[data-testid="release-app-id"]')?.focus();
    drawer.scrollIntoView({ block: 'start' });
  }
}
const labels = {
  organizer: '已核验开发签名 · 待 Organizer 分发签名',
  distribution: '发行签名已核验',
  verified: '签名验证通过',
  unsigned: '未签名',
  debug: '调试签名',
  simulator: '仅模拟器'
};

export function MobileExport({
  project,
  projectKey,
  desktop,
  revision
}: {
  project: string;
  projectKey?: string;
  desktop: boolean;
  revision: number;
}) {
  const headers: Record<string, string> = projectKey ? { 'X-Wing-Project-Key': projectKey } : {};
  const [runtime, setRuntime] = useState<Runtime>('native');
  const native = runtime === 'native';
  const query = '?runtime=' + runtime;
  const [target, setTarget] = useState<Target>('android');
  const [format, setFormat] = useState('apk');
  const [config, setConfig] = useState<Config>();
  const [check, setCheck] = useState<Check>();
  const [problem, setProblem] = useState('');
  const [retry, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [copied, copy] = useState<string>();
  const entry = targets[target];
  const formats = runtimeFormats(target, runtime);
  function change(newTarget: Target, newRuntime: Runtime) {
    if (newTarget === target && newRuntime === runtime) return;
    setConfig(undefined);
    setRuntime(newRuntime);
    setTarget(newTarget);
    setFormat(Object.keys(runtimeFormats(newTarget, newRuntime))[0]);
    setCheck(undefined);
    setProblem('');
    copy(undefined);
  }
  const cmd =
    (check?.cli?.prefix || 'egret-wing') +
    ' mobile ' +
    (desktop ? 'build' : 'export') +
    ' ' +
    target +
    ' "." ' +
    (desktop ? '--format ' + format + ' ' : '') +
    '--runtime ' +
    runtime +
    ' --out "../' +
    target +
    '-' +
    (desktop ? format : 'project') +
    '-' +
    (config?.versionCode || 1) +
    '"';
  const route = '/api/projects/' + encodeURIComponent(project) + '/export/';
  const task = '/api/desktop/mobile/' + encodeURIComponent(project) + '/' + target + '/' + format + query;
  useEffect(() => {
    let active = true;
    let timer: number;
    setProblem('');
    setCheck(undefined);
    async function read() {
      try {
        const scope = native ? '?target=' + target + '&runtime=native' : '';
        const meta = await fetch(route + 'mobile' + scope, { cache: 'no-store', headers });
        const data = await meta.json();
        if (!active) return;
        if (!meta.ok) {
          setConfig(undefined);
          throw new Error(data.error);
        }
        setConfig(data);
        if (desktop) {
          const response = await fetch(task, { cache: 'no-store', headers });
          const status = await response.json();
          if (!active) return;
          if (!response.ok) throw new Error(status.error);
          setCheck(status);
          if (status.busy) timer = window.setTimeout(read, 1800);
        }
      } catch (err) {
        if (active) setProblem((err as Error).message);
      }
    }
    void read();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [route, task, retry, desktop, revision, projectKey]);
  async function act(kind: 'project' | 'build' | 'show') {
    const work = kind === 'project' ? beginWork('正在打包移动端项目') : null;
    setPending(true);
    setProblem('');
    try {
      const res =
        kind === 'project'
          ? await fetch(route + target + '.zip' + query, { headers })
          : kind === 'show'
            ? await fetch('/api/desktop/reveal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetPath: check?.job?.result?.out })
              })
            : await fetch(task, { method: 'POST', headers: { ...headers, 'X-Wing-Mobile': 'build' } });
      if (!res.ok) throw new Error((await res.json()).error || '操作未完成，请重试');
      if (kind === 'project') {
        const link = document.createElement('a');
        const url = URL.createObjectURL(await res.blob());
        link.href = url;
        link.download = project + '-' + target + '-' + runtime + '.zip';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      } else if (kind === 'build') refresh(n => n + 1);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      work?.finish();
      setPending(false);
    }
  }
  const job = check?.job?.target === target && check.job.format === format ? check.job : undefined;
  const result = job?.result;
  const store = desktop && native && target === 'ios' && format === 'app-store';
  const release = store || (desktop && native && target === 'ios' && format === 'archive');
  const diagnostics = job?.diagnostics ?? result?.diagnostics;
  const signed = result?.signature === 'distribution' && result.distributionSigned === true;
  const releaseStatus = !diagnostics
    ? '构建时预检'
    : diagnostics.status === 'pass'
      ? '上次本地预检通过'
      : '上次本地预检待处理';
  const needsId = release
    ? /^(?:org|com)\.example\.|^org\.egret\.runtime\.ios\.sample$/i.test(config?.appId ?? '')
    : config?.appId.startsWith('org.example.') && ['aab', 'release-apk', 'signed-hap'].includes(format);
  const exportIssue = native ? config?.exportIssue : undefined;
  const missing = [
    ...new Set([
      ...(exportIssue ? [exportIssue] : []),
      ...(needsId ? ['请先填写已注册的应用标识。'] : []),
      ...(check?.missing || [])
    ])
  ];
  const ready = !!config && check?.ready && !missing.length && !check.busy;
  return (
    <section className="mobile-export" data-testid="mobile-export" aria-label="移动应用">
      <div className="mobile-row">
        <strong>移动应用</strong>
        <div className="mobile-platforms" role="group" aria-label="目标平台">
          {(Object.keys(targets) as Target[]).map(id => (
            <button
              type="button"
              key={id}
              disabled={pending}
              aria-pressed={id === target}
              onClick={() => change(id, runtime)}
            >
              {targets[id].label}
            </button>
          ))}
        </div>
      </div>
      <div className="mobile-row">
        <div className="mobile-platforms" role="group" aria-label="游戏运行方式">
          <button type="button" aria-pressed={native} disabled={pending} onClick={() => change(target, 'native')}>
            原生发行
          </button>
          <button type="button" aria-pressed={!native} disabled={pending} onClick={() => change(target, 'h5')}>
            H5 快速打包
          </button>
        </div>
        <span className="mobile-detail">
          {native ? 'RSDK · ' + graphics[target] : '离线 ' + entry.loader + ' · ' + entry.ide}
        </span>
      </div>
      <div className="mobile-row">
        <span className="mobile-detail">
          {config ? (
            <>
              <code>{config.appId}</code> · {config.version} ({config.versionCode}) ·{' '}
              {config.orientation === 'portrait' ? '竖屏' : '横屏'} · Egret {config.engine}
            </>
          ) : problem ? (
            '应用信息需要修正'
          ) : (
            '读取应用信息…'
          )}
        </span>
        <button type="button" className="mobile-link" onClick={edit}>
          编辑上架信息
        </button>
      </div>
      <div className="mobile-row">
        <span className="mobile-detail">
          {store
            ? '本机导出发行 IPA，不会上传或提交 Apple 审核。'
            : release
              ? '归档后请用 Xcode Organizer 验证和分发。'
              : native
                ? '使用游戏源码与本地资源。部分光影效果会简化，请在目标设备上核对。'
                : '游戏在系统网页容器中离线运行。'}
        </span>
        <div className="mobile-actions">
          <button type="button" disabled={!config || !!exportIssue || pending} onClick={() => act('project')}>
            导出工程
          </button>
          {desktop && (
            <>
              <select
                aria-label="构建格式"
                value={format}
                disabled={pending}
                onChange={e => {
                  setCheck(undefined);
                  setFormat(e.target.value);
                }}
              >
                {Object.entries(formats).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mobile-primary"
                disabled={!ready || pending}
                onClick={() => act('build')}
              >
                {check?.busy ? '构建中…' : '本机构建'}
              </button>
            </>
          )}
        </div>
      </div>
      <div role="status" className="mobile-detail">
        {!desktop
          ? exportIssue
            ? exportIssue + ' 也可手动选择 H5 快速打包。'
            : native
              ? '导出 RSDK 游戏工程，在 Wing 桌面版或通过命令行构建。'
              : '可在桌面版直接构建和签名，也可解压后用开发工具打开。'
          : check?.busy
            ? '正在构建，请留意系统确认窗口。可以关闭面板。'
            : check && !missing.length
              ? store
                ? '本机工具就绪。构建时将核验开发签名和发行签名。'
                : '工具已找到。构建时会核对产物，签名材料留在本机。'
              : null}
        {desktop && !!missing.length && (
          <div className="mobile-prereq">
            <span>
              {missing[0]}{' '}
              {exportIssue
                ? '也可手动选择 H5 快速打包。'
                : release
                  ? '仍可导出工程，在配好签名的 Mac 上构建。'
                  : native
                    ? '缺少签名时仍可导出工程。没有配套 RSDK 时可选 H5 快速打包。'
                    : '仍可导出工程。'}
            </span>
            <button className="mobile-link" type="button" onClick={() => refresh(n => n + 1)}>
              重新检测
            </button>
            {missing.length > 1 && (
              <details>
                <summary>查看其余 {missing.length - 1} 项准备工作</summary>
                {missing.slice(1).map(m => (
                  <div key={m}>{m}</div>
                ))}
              </details>
            )}
          </div>
        )}
        {result && (
          <div className="mobile-result">
            <span>
              上次构建 · {result.appId} · {result.version} ({result.versionCode}) · {result.file} ·{' '}
              {store
                ? signed
                  ? labels.distribution
                  : '待核验发行签名'
                : target === 'ios' && format === 'ipa'
                  ? '开发签名已核验 · 仅供测试'
                  : labels[result.signature]}
            </span>
            <button type="button" className="mobile-link" onClick={() => act('show')}>
              打开输出目录
            </button>
            <code title={result.artifactSha256}>{result.out}</code>
          </div>
        )}
        <SilentSounds sounds={result?.silentSounds} />
        <UnlistedServers servers={result?.unlistedServers} />
      </div>
      {native && target === 'ios' && <PackDelivery plan={config?.iosAssetPlan} built={result?.assetPacks} />}
      {release && (
        <StoreReview project={project} key={revision}>
          <b>{store ? 'App Store 发行' : 'Xcode 归档'}</b> · {releaseStatus}
          {store && result?.uploaded === false && ' · 未上传'}
          {store && result?.appleValidated === false && ' · 未经 Apple 验证'}
          {diagnostics?.issues?.map(({ code, message }, index) => (
            <p key={index}>
              {code} · {message}
            </p>
          ))}
          {result?.releaseCheckFile && (
            <p>
              核对 {result.releaseCheckFile} 和 {result.packageReceiptFile}。请另行确认隐私用途、内容授权和商店信息。
            </p>
          )}
          {result?.symbols && (
            <p>请私下保留 dSYM 与 {result.symbols.sourceMap}，用于定位崩溃。源映射可能包含游戏源码。</p>
          )}
          <p>
            {store ? '请先在 Xcode 配好开发和 Apple Distribution 证书、私钥及匹配的描述文件。' : '归档使用开发签名。'}
            需要正式应用标识和 1024 × 1024 不透明 PNG 图标。
          </p>
        </StoreReview>
      )}
      <details className="mobile-guide">
        <summary>签名准备与命令行</summary>
        {native && (
          <p>
            使用配套 RSDK，导出包包含 game 目录和构建回执。正式发布请核对图标、隐私政策和真机体验。开发证书仅用于测试。
          </p>
        )}
        <p>
          {target === 'android'
            ? '测试可选调试 APK。发布前在 Android Studio 生成或选用原有密钥库，配置路径、别名和本机密码。商店一般使用 AAB。'
            : target === 'ios'
              ? '模拟器不需要证书。安装到 iPhone 前，在 Xcode 选择团队、匹配应用标识和设备描述文件，再设置 APPLE_TEAM_ID。'
              : '未签名 HAP 仅供检查。先在 DevEco Studio 配置签名，指定 WING_HARMONY_SIGN_DIR 指向本机 .sign 目录。'}{' '}
          使用新的环境变量后请重启 Wing。
        </p>
        {check?.cliIssue ? (
          <p>{check.cliIssue}</p>
        ) : !desktop || check ? (
          <>
            <div className="mobile-row">
              <span>
                {check?.cli
                  ? '在游戏根目录用' + check.cli.shell + '运行'
                  : '请先将支持 mobile 的 egret-wing 加入 PATH，在游戏根目录运行'}
                ，输出到新目录
              </span>
              <button
                type="button"
                className="mobile-link"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(cmd);
                    copy(cmd);
                  } catch {
                    setProblem('请选中下方命令手动复制');
                  }
                }}
              >
                {copied === cmd ? '已复制' : '复制命令'}
              </button>
            </div>
            <code>{cmd}</code>
          </>
        ) : null}
        <p>
          {native
            ? '用 mobile build 构建 Wing 导出包时，请指定 wing-mobile.json 所在的解压根目录。独立 RSDK 工程请选择 project.json 所在目录。'
            : 'H5 快速打包使用系统浏览器内核，不请求外部资源。'}
        </p>
      </details>
      {(problem || job?.error) && <div role="alert">{problem || job?.error}</div>}
    </section>
  );
}
