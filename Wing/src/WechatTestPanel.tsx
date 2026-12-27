// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useRef, useState } from 'react';
import './WechatTestPanel.css';

type LoadingGroup = { packages: string[]; bytes: number };
type LoadingPlan = {
  strategy: string;
  startup: LoadingGroup;
  early?: LoadingGroup;
  stages: (LoadingGroup & { id: string })[];
  parts: { name: string; root: string; stage: string; bytes: number }[];
  cdn: {
    mode: 'plan-only';
    origin: string | null;
    whitelistOrigin?: string | null;
    hints?: { whitelist?: string };
    bytes: number;
    files: { path: string; bytes: number; sha256: string; stage: string; key: string; url: string | null }[];
  };
};

type Inspection = {
  orientation: string;
  tourist: boolean;
  qualificationHint?: string;
  fileCount: number;
  archiveBytes: number;
  mainBytes: number;
  assetBytes: number;
  loading?: LoadingPlan;
  largestMain?: { path: string; bytes: number };
  largestAsset?: { path: string; bytes: number };
  fingerprint: string;
  target?: string;
  parts?: { root: string; bytes: number; files: number }[];
  limits?: { main: number; total: number };
  totalBytes?: number;
  conversion?: { svg: number; webp: number };
  findings?: { severity: string; code: string; detail: string; fix: string }[];
  contentSha256?: string;
  canRequestPreview?: boolean;
};
type Report = {
  ok: boolean;
  errors?: string[];
  gameErrors?: string[];
  mainCanvasIndex?: number;
  leakedSvgCount?: number;
  drawnFrames?: number;
  drawCalls?: number;
  warnings?: string[];
  subpackageLoaded?: boolean;
};
type Result = {
  ok: boolean;
  launched?: boolean;
  qrDataUrl?: string;
  warnings?: { code: string; message: string }[];
  platform?: {
    version: string;
    domains?: string[];
    review?: { kind: string; path: string; line: number; fix: string }[];
  };
  buildDir?: string;
  message?: string;
  report?: Report;
  sandboxReport?: Report;
  inspection?: Inspection;
};
type Action = 'verify' | 'build' | 'open' | 'doctor' | 'preview';
type Platform = 'wechat' | 'douyin';
type PanelProps = { project: string; projectKey?: string; origin: string; portrait: boolean };
const labels = { wechat: '微信', douyin: '抖音' } as const;
const tools = { wechat: '微信开发者工具', douyin: '抖音 IDE' } as const;
const phones = [
  [390, 844],
  [360, 640],
  [768, 1024]
];
function size(n: number) {
  if (n < 1024) return `${n} B`;
  return n < 1048576 ? `${Math.ceil(n / 1024)} KiB` : `${(n / 1048576).toFixed(2)} MiB`;
}

function PhoneStage({ origin, project, portrait, platform }: PanelProps & { platform: Platform }) {
  const [profile, setProfile] = useState(0);
  const [vertical, setVertical] = useState(portrait);
  const [guide, setGuide] = useState(true);
  const [restart, setRestart] = useState(0);
  const [short, long] = phones[profile];
  const width = vertical ? short : long;
  const height = vertical ? long : short;
  return (
    <div className="wx-simulator">
      <div className="wx-row">
        <select
          data-testid={`${platform}-size`}
          aria-label="预览尺寸"
          value={profile}
          onChange={e => setProfile(Number(e.target.value))}
        >
          {phones.map(([w, h], i) => (
            <option value={i} key={w}>
              {vertical ? w : h} × {vertical ? h : w}
            </option>
          ))}
        </select>
        <button type="button" data-testid={`${platform}-rotate`} onClick={() => setVertical(!vertical)}>
          转为{vertical ? '横屏' : '竖屏'}
        </button>
        <button type="button" data-testid={`${platform}-guide`} aria-pressed={guide} onClick={() => setGuide(!guide)}>
          安全区
        </button>
        <button type="button" data-testid={`${platform}-reload`} onClick={() => setRestart(v => v + 1)}>
          重新载入
        </button>
      </div>
      <PhoneFrame key={`${width}-${restart}`} {...{ origin, project, width, height, guide, platform }} />
      <small>
        {platform === 'douyin' ? '网页模拟 · 真机效果请在抖音 IDE 中确认。' : '网页试玩 · '}
        切换尺寸会重新载入。两个平台的测试存档互相独立，与主舞台隔离。虚线与胶囊仅供布局参考。
      </small>
    </div>
  );
}

function PhoneFrame({
  origin,
  project,
  width,
  height,
  guide,
  platform
}: {
  platform: Platform;
  origin: string;
  project: string;
  width: number;
  height: number;
  guide: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setScale(Math.min(1, entry.contentRect.width / width, entry.contentRect.height / height));
    });
    observer.observe(box.current!);
    function listen(event: MessageEvent) {
      if (
        event.origin !== origin ||
        event.source !== frame.current?.contentWindow ||
        event.data?.source !== 'egret-wing-stage'
      )
        return;
      if (event.data.type === 'ready') setReady(true);
      if (event.data.type === 'runtime-error') setError(String(event.data.message || '游戏运行出错'));
    }
    window.addEventListener('message', listen);
    return () => {
      observer.disconnect();
      window.removeEventListener('message', listen);
    };
  }, [origin, width, height]);

  useEffect(() => {
    if (ready)
      frame.current?.contentWindow?.postMessage(
        {
          target: 'egret-wing-stage',
          type: 'set-safe-guide',
          visible: guide
        },
        origin
      );
  }, [origin, guide, ready]);

  return (
    <>
      <div ref={box} className="wx-size-box">
        <iframe
          ref={frame}
          title={`${labels[platform]}布局网页试玩`}
          sandbox="allow-scripts allow-same-origin"
          data-testid={`${platform}-frame`}
          src={`${origin}/stage.html?project=${encodeURIComponent(project)}&preview=${platform}`}
          style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}
        />
      </div>
      <div className="wx-row" role="status">
        <span>
          {error || (!ready ? '正在载入网页…' : paused ? '已暂停' : '可操作')} · {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          data-testid={`${platform}-pause`}
          disabled={!ready || Boolean(error)}
          onClick={() => {
            frame.current?.contentWindow?.postMessage(
              {
                target: 'egret-wing-stage',
                type: 'set-paused',
                paused: !paused,
                inspect: false
              },
              origin
            );
            setPaused(!paused);
          }}
        >
          {paused ? '继续试玩' : '暂停试玩'}
        </button>
      </div>
    </>
  );
}

function downloadCdnPlan(cdn: LoadingPlan['cdn'], platform: Platform) {
  // Keep every planned URL inside the JSON. Only the local blob is a download target.
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(cdn, null, 2)], { type: 'application/json' }));
  try {
    link.href = url;
    link.download = `${platform}-cdn-plan.json`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

function LoadingDetails({
  mainBytes,
  loading,
  platform
}: {
  mainBytes: number;
  loading: LoadingPlan;
  platform: Platform;
}) {
  const { startup, stages, parts, cdn } = loading;
  // Startup counts subpackages only. The CDN plan describes the same assets and adds no transfer.
  const early = loading.early?.bytes ?? 0;
  const firstLoad = mainBytes + startup.bytes + early;
  const deferred = stages.reduce((total, stage) => total + stage.bytes, 0) - early;
  const byName = new Map(parts.map(part => [part.name, part]));

  function group(label: string, { packages, bytes }: LoadingGroup) {
    return (
      <div className="wx-load-group" key={label}>
        <strong>{label}</strong> · {size(bytes)} · {packages.length} 个分包
        {packages.map(name => {
          const part = byName.get(name);
          return (
            <div className="wx-load-part" key={name}>
              <span>
                {name} {part && <small>{part.root}</small>}
              </span>
              {part && <span>{size(part.bytes)}</span>}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section className="wx-loading-plan" aria-label="加载计划" data-testid={`${platform}-loading-plan`}>
      <div className="wx-metrics">
        <span title={`${firstLoad} B`}>
          预计首载<strong>{size(firstLoad)}</strong>
        </span>
        <span title={`${deferred} B`}>
          延后加载<strong>{size(deferred)}</strong>
        </span>
      </div>
      <small>
        首载含主包 {size(mainBytes)} 和启动分包 {size(startup.bytes)}
        {loading.early && `，另含预检提前加载的 ${size(loading.early.bytes)}`}，按原始文件大小估算。
      </small>
      <details>
        <summary data-testid={`${platform}-stages`}>
          关卡与分包明细 · {stages.length} 个关卡 · {parts.length} 个分包
        </summary>
        <small>按关卡加载</small>
        {group('启动分包', startup)}
        {stages.map(stage => group(`关卡 ${stage.id}`, stage))}
      </details>
      <div className="wx-row wx-cdn-plan" data-testid={`${platform}-cdn-plan`}>
        <div>
          <strong>CDN 仅规划</strong> · {cdn.files.length} 个文件 · {size(cdn.bytes)}
          <small>下载域名 {cdn.whitelistOrigin ?? cdn.origin ?? '未配置'} · 不上传文件，不改变加载地址。</small>
          {platform === 'douyin' && cdn.hints?.whitelist && <small>{cdn.hints.whitelist}</small>}
        </div>
        <button type="button" data-testid={`${platform}-cdn-download`} onClick={() => downloadCdnPlan(cdn, platform)}>
          下载 CDN 计划 JSON
        </button>
      </div>
    </section>
  );
}

function PackageResult({ result, platform }: { result: Result; platform: Platform }) {
  const wechat = platform === 'wechat';
  const [copied, setCopied] = useState(false);
  const report = result.report ?? result.sandboxReport;
  const info = result.inspection;
  const { review = [], domains = [] } = result.platform ?? {};
  const errors = [...new Set([...(report?.errors ?? []), ...(report?.gameErrors ?? [])])];
  return (
    <div className="wx-result" role="status">
      {report && (
        <div data-testid={wechat ? 'weapp-jsvm-report' : 'douyin-jsvm-report'}>
          <strong className={report.ok ? 'wx-ok' : 'wx-warning'}>
            {report.ok ? '本地启动预检通过' : '预检未通过'}
          </strong>
          {report.mainCanvasIndex === 1 && ' · 首个画布为主屏'}
          {report.leakedSvgCount !== undefined && ` · SVG 残留 ${report.leakedSvgCount}`}
          {report.subpackageLoaded && info?.loading?.startup.packages.length !== 0 && ' · 启动分包已加载'}
          {report.ok && (
            <p>
              模拟绘制帧 {report.drawnFrames} · 模拟绘制 {report.drawCalls} 次
            </p>
          )}
          {!!report.warnings?.length && (
            <details>
              <summary data-testid={`${platform}-warnings`}>启动警告（{report.warnings.length}）</summary>
              {report.warnings.map(warning => (
                <p key={warning}>{warning}</p>
              ))}
            </details>
          )}
          {errors.map(message => (
            <p key={message} className="wx-warning">
              {message}
            </p>
          ))}
        </div>
      )}
      {info && (
        <>
          <div className="wx-metrics">
            <span>
              主包文件<strong>{size(info.mainBytes)}</strong>
            </span>
            <span>
              分包文件<strong>{size(info.assetBytes)}</strong>
            </span>
            <span>
              下载 ZIP<strong>{size(info.archiveBytes)}</strong>
            </span>
          </div>
          <details>
            <summary data-testid={`${platform}-package-details`}>
              {info.tourist ? (wechat ? '游客 AppID' : '未配置 AppID') : '已填 AppID'} ·{' '}
              {info.orientation === 'portrait' ? '竖屏' : '横屏'} · {info.fileCount} 个文件 · {info.fingerprint}
            </summary>
            {info.largestMain && (
              <p>
                主包最大文件 {info.largestMain.path} · {size(info.largestMain.bytes)}
              </p>
            )}
            {info.largestAsset && (
              <p>
                分包最大文件 {info.largestAsset.path} · {size(info.largestAsset.bytes)}
              </p>
            )}
            <small>主包、分包按文件原始字节合计。实际包体以{tools[platform]}编译结果为准。</small>
          </details>
          {info.limits && info.totalBytes !== undefined && (
            <div className="wx-budgets">
              {(
                [
                  ['主包', info.mainBytes, info.limits.main],
                  ['总包', info.totalBytes, info.limits.total]
                ] as const
              ).map(([label, n, limit]) => (
                <label key={label}>
                  {label} · {size(n)} / {size(limit)}
                  <progress value={Math.min(n, limit)} max={limit} />
                </label>
              ))}
              <small>按原始文件估算，实际包体以{labels[platform]}编译为准。</small>
            </div>
          )}
          {!wechat && info.qualificationHint && <small>{info.qualificationHint}</small>}
          {info.loading && <LoadingDetails mainBytes={info.mainBytes} loading={info.loading} platform={platform} />}
          {info.parts && (
            <details>
              <summary data-testid={`${platform}-assets`}>
                资源处理 · {info.parts.length} 个分包 · 转换{' '}
                {(info.conversion?.webp ?? 0) + (info.conversion?.svg ?? 0)} 张图片
              </summary>
              {info.parts.map(part => (
                <p key={part.root}>
                  {part.root} · {part.files} 个文件 · {size(part.bytes)}
                </p>
              ))}
              <small>
                SVG {info.conversion?.svg} · WebP {info.conversion?.webp} · 导出为 PNG，不修改原图。
              </small>
            </details>
          )}
          {info.findings?.map((finding, i) => (
            <p key={i} className={finding.severity === 'block' ? 'wx-warning' : ''}>
              <strong>{finding.detail}</strong> · {finding.fix}
            </p>
          ))}
          {(review.length > 0 || domains.length > 0) && (
            <details>
              <summary data-testid={`${platform}-review`}>
                跨平台适配建议 · {review.length} 处调用 · {domains.length} 个网络地址
              </summary>
              {domains.map(origin => (
                <p key={origin}>
                  {origin} · 在{labels[platform]}后台核对合法域名与隐私配置。
                </p>
              ))}
              {review.map((item, i) => (
                <p key={i}>
                  {item.path} 第 {item.line} 行 · {item.fix}
                </p>
              ))}
            </details>
          )}
          {wechat && info.tourist && (
            <a
              data-testid="wechat-sandbox-help"
              href="https://developers.weixin.qq.com/minigame/dev/devtools/sandbox.html"
              target="_blank"
              rel="noreferrer"
            >
              如何申请小游戏测试号 ↗
            </a>
          )}
        </>
      )}
      {result.message && <p className={result.ok ? '' : 'wx-warning'}>{result.message}</p>}
      {result.warnings?.map(w => (
        <p className="wx-warning" key={w.code}>
          {w.message}
        </p>
      ))}
      {wechat && result.qrDataUrl && (
        <img className="wx-qr" src={result.qrDataUrl} alt="微信开发者工具返回的小游戏预览码" />
      )}
      {result.buildDir && (
        <div data-testid={wechat ? 'devtools-launch-result' : 'douyin-launch-result'} className="wx-row">
          <input
            className="field-input"
            data-testid={`${platform}-directory`}
            aria-label={`${labels[platform]}工程目录`}
            readOnly
            value={result.buildDir}
            onFocus={event => event.target.select()}
          />
          <button
            type="button"
            data-testid={`${platform}-copy`}
            onClick={async event => {
              const field = event.currentTarget.previousElementSibling as HTMLInputElement;
              try {
                await navigator.clipboard.writeText(result.buildDir!);
                setCopied(true);
              } catch {
                field.select();
              }
            }}
          >
            {copied ? '已复制' : '复制目录'}
          </button>
          {!wechat && result.ok && !result.launched && (
            <small className="wx-import" data-testid="douyin-manual">
              在抖音 IDE 选择「导入项目」，手动导入上方目录，打开工程后再扫码预览。
            </small>
          )}
        </div>
      )}
    </div>
  );
}

export function WechatTestPanel(props: PanelProps) {
  const [platform, setPlatform] = useState<Platform>('wechat');
  return (
    <div className="wx-test">
      <div className="wx-platform-switch" role="group" aria-label="小游戏平台">
        {(['wechat', 'douyin'] as const).map(target => (
          <button
            key={target}
            type="button"
            data-testid={`${target}-tab`}
            aria-pressed={platform === target}
            onClick={() => setPlatform(target)}
          >
            {labels[target]}小游戏
          </button>
        ))}
      </div>
      {/* Remount on a target change so paths, preview approvals and asynchronous results cannot cross platforms. */}
      <PlatformPanel key={`${props.project}:${platform}`} {...props} platform={platform} />
    </div>
  );
}

function PlatformPanel({ project, projectKey, origin, portrait, platform }: PanelProps & { platform: Platform }) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [cli, setCli] = useState('');
  const [detected, setDetected] = useState<{ installed?: boolean; cliPath?: string | null } | null>(null);
  const [playing, setPlaying] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const endpoint = `/api/projects/${encodeURIComponent(project)}`;
  const wechat = platform === 'wechat';
  const label = labels[platform];
  const tool = tools[platform];
  useEffect(() => {
    const request = new AbortController();
    fetch('/api/devtools/status', { signal: request.signal })
      .then(r => r.json())
      .then(data => setDetected(data[platform] ?? {}))
      .catch(() => {
        if (!request.signal.aborted) setDetected({});
      });
    return () => {
      request.abort();
      pending.current?.abort();
    };
  }, [platform]);

  async function run(action: Action) {
    if (pending.current || (!wechat && action === 'preview')) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(action);
    setResult(null);
    const verify = action === 'verify';
    const doctor = action === 'doctor';
    const preview = action === 'preview';
    const url = doctor
      ? `/api/devtools/${platform}/doctor`
      : endpoint +
        (wechat ? '' : '/douyin') +
        (preview ? '/wechat-preview' : verify ? '/verify-weapp' : '/launch-devtools');
    const body = verify
      ? wechat
        ? undefined
        : { platform }
      : doctor && !wechat
        ? {}
        : {
            ...(preview ? { sendToWechat: true, confirm: result?.inspection?.contentSha256 } : {}),
            platform,
            launch: action === 'open',
            ...(wechat || cli.trim() ? { customCliPath: cli.trim() } : {})
          };
    try {
      const response = await fetch(url, {
        method: 'POST',
        signal: request.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(!doctor && projectKey ? { 'X-Wing-Project-Key': projectKey } : {})
        },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || `无法生成${label}工程`);
      setResult(data);
    } catch (error) {
      if (!request.signal.aborted) {
        setResult({ ok: false, message: error instanceof Error ? error.message : '请求失败，请重试' });
      }
    } finally {
      pending.current = null;
      setBusy(null);
    }
  }

  return (
    <section className="wx-platform-panel" aria-label={`${label}小游戏调试`} data-testid={`${platform}-panel`}>
      <div className="wx-row wx-heading">
        <strong>{label}小游戏</strong>
        <button
          type="button"
          data-testid={`${platform}-play`}
          disabled={!origin}
          aria-expanded={playing}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? '收起试玩' : wechat ? '试玩与安全区' : '网页模拟试玩'}
        </button>
      </div>
      {playing && <PhoneStage {...{ origin, project, portrait, platform }} />}
      <p>
        {wechat
          ? '预检会在本地运行已保存的游戏代码，模拟微信启动和触控。生成目录前自动预检。'
          : '网页模拟用于检查画布布局和操作。导出预检在本地运行已保存的抖音小游戏，模拟启动和触控。生成目录前会自动预检。'}
      </p>
      <div className="wx-row">
        <button
          type="button"
          data-testid={wechat ? 'btn-verify-weapp' : 'btn-verify-douyin'}
          disabled={!!busy}
          onClick={() => run('verify')}
        >
          {busy === 'verify' ? '预检中…' : wechat ? '本地预检' : '导出预检'}
        </button>
        <button type="button" data-testid={`${platform}-build`} disabled={!!busy} onClick={() => run('build')}>
          {busy === 'build' ? '生成中…' : '生成 / 刷新目录'}
        </button>
        <button
          type="button"
          className="btn-primary"
          data-testid={`btn-launch-${platform}-devtools`}
          disabled={!!busy}
          onClick={() => run('open')}
        >
          {busy === 'open' ? '正在打开…' : `用${tool}打开`}
        </button>
        <a
          data-testid={`btn-export-${platform}`}
          download={`${project}-${platform}-minigame.zip`}
          href={projectKey ? `${endpoint}/export/${platform}-minigame.zip?projectKey=${projectKey}` : undefined}
        >
          下载 ZIP
        </a>
      </div>
      {!wechat && (
        <p className="wx-ide-note" data-testid="douyin-ide-note">
          在抖音 IDE 中核对工程类型与包体，使用「预览」扫码试玩。
        </p>
      )}
      {result && <PackageResult result={result} platform={platform} />}
      {wechat &&
        result?.ok &&
        result.inspection?.canRequestPreview &&
        result.inspection.contentSha256 &&
        !result.qrDataUrl && (
          <details className="wx-tool">
            <summary data-testid="wechat-preview-settings">在微信里扫码试玩 · {result.inspection.target}</summary>
            <p>会通过已登录的微信开发者工具向微信发送此工程，获取预览码。不会上传开发版本或提审。</p>
            <button type="button" data-testid="wechat-preview" disabled={!!busy} onClick={() => run('preview')}>
              发送至微信，生成预览码
            </button>
          </details>
        )}
      <details className="wx-tool">
        <summary data-testid={`${platform}-settings`}>
          {detected === null
            ? '检查本机工具…'
            : detected.installed || detected.cliPath
              ? `已找到${tool}`
              : `未找到${tool}`}{' '}
          · 设置与真机预览
        </summary>
        <button type="button" data-testid={`${platform}-doctor`} disabled={!!busy} onClick={() => run('doctor')}>
          {busy === 'doctor' ? '检查中…' : wechat ? '检测工具连接与登录' : '检测抖音 IDE'}
        </button>
        {wechat ? (
          <p>
            安装
            <a
              data-testid="wechat-install"
              href="https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html"
              target="_blank"
              rel="noreferrer"
            >
              微信开发者工具
            </a>
            ，登录并在安全设置中开启服务端口。也可手动导入生成的目录。
          </p>
        ) : (
          <p>
            安装并登录
            <a
              href="https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download"
              target="_blank"
              rel="noreferrer"
            >
              抖音开发者工具
            </a>
            ，选择「小游戏」导入工程。
          </p>
        )}
        <input
          className="field-input"
          data-testid={`${platform}-cli`}
          aria-label={`${tool} CLI 路径`}
          value={cli}
          onChange={event => setCli(event.target.value)}
          placeholder={
            detected?.cliPath ||
            (wechat ? '可选，官方安装目录中的 cli.bat 或 cli' : '可选，Windows 官方安装目录中的抖音 IDE 可执行文件')
          }
        />
        {wechat && (
          <p>
            保存小游戏测试号或正式 AppID
            后刷新目录。可在这里申请微信预览码，也可使用开发者工具的「预览」。上传开发版本需单独使用命令行确认，Wing
            不会自动提审或上线。
          </p>
        )}
      </details>
    </section>
  );
}
