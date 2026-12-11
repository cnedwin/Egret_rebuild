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
    bytes: number;
    files: { path: string; bytes: number; sha256: string; stage: string; key: string; url: string | null }[];
  };
};

type Inspection = {
  orientation: string;
  tourist: boolean;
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
    domains: string[];
    review: { kind: string; path: string; line: number; fix: string }[];
  };
  buildDir?: string;
  message?: string;
  report?: Report;
  sandboxReport?: Report;
  inspection?: Inspection;
};
type Action = 'verify' | 'build' | 'open' | 'doctor' | 'preview';
const phones = [
  [390, 844],
  [360, 640],
  [768, 1024]
];
function size(n: number) {
  if (n < 1024) return `${n} B`;
  return n < 1048576 ? `${Math.ceil(n / 1024)} KiB` : `${(n / 1048576).toFixed(2)} MiB`;
}

function PhoneStage({ origin, project, portrait }: { origin: string; project: string; portrait: boolean }) {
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
        <select aria-label="预览尺寸" value={profile} onChange={e => setProfile(Number(e.target.value))}>
          {phones.map(([w, h], i) => (
            <option value={i} key={w}>
              {vertical ? w : h} × {vertical ? h : w}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setVertical(!vertical)}>
          转为{vertical ? '横屏' : '竖屏'}
        </button>
        <button type="button" aria-pressed={guide} onClick={() => setGuide(!guide)}>
          安全区
        </button>
        <button type="button" onClick={() => setRestart(v => v + 1)}>
          重新载入
        </button>
      </div>
      <PhoneFrame key={`${width}-${restart}`} {...{ origin, project, width, height, guide }} />
      <small>网页试玩 · 切换尺寸会重新载入，使用独立测试存档。虚线与胶囊仅供布局参考。</small>
    </div>
  );
}

function PhoneFrame({
  origin,
  project,
  width,
  height,
  guide
}: {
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
          title="微信布局网页试玩"
          sandbox="allow-scripts allow-same-origin"
          data-testid="wechat-frame"
          src={`${origin}/stage.html?project=${encodeURIComponent(project)}&preview=wechat`}
          style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}
        />
      </div>
      <div className="wx-row" role="status">
        <span>
          {error || (!ready ? '正在载入网页…' : paused ? '已暂停' : '可操作')} · {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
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

function downloadCdnPlan(cdn: LoadingPlan['cdn']) {
  // Keep every planned URL inside the JSON. Only the local blob is a download target.
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(cdn, null, 2)], { type: 'application/json' }));
  try {
    link.href = url;
    link.download = 'wechat-cdn-plan.json';
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

function LoadingDetails({ mainBytes, loading }: { mainBytes: number; loading: LoadingPlan }) {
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
    <section className="wx-loading-plan" aria-label="加载计划" data-testid="wechat-loading-plan">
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
        <summary>
          关卡与分包明细 · {stages.length} 个关卡 · {parts.length} 个分包
        </summary>
        <small>按关卡加载</small>
        {group('启动分包', startup)}
        {stages.map(stage => group(`关卡 ${stage.id}`, stage))}
      </details>
      <div className="wx-row wx-cdn-plan" data-testid="wechat-cdn-plan">
        <div>
          <strong>CDN 仅规划</strong> · {cdn.files.length} 个文件 · {size(cdn.bytes)}
          <small>下载域名 {cdn.origin ?? '未配置'} · 不上传文件，不改变加载地址。</small>
        </div>
        <button type="button" data-testid="wechat-cdn-download" onClick={() => downloadCdnPlan(cdn)}>
          下载 CDN 计划 JSON
        </button>
      </div>
    </section>
  );
}

function PackageResult({ result }: { result: Result }) {
  const [copied, setCopied] = useState(false);
  const report = result.report ?? result.sandboxReport;
  const info = result.inspection;
  const errors = [...new Set([...(report?.errors ?? []), ...(report?.gameErrors ?? [])])];
  return (
    <div className="wx-result" role="status">
      {report && (
        <div data-testid="weapp-jsvm-report">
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
              <summary>启动警告（{report.warnings.length}）</summary>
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
            <summary>
              {info.tourist ? '游客 AppID' : '已填 AppID'} · {info.orientation === 'portrait' ? '竖屏' : '横屏'} ·{' '}
              {info.fileCount} 个文件 · {info.fingerprint}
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
            <small>主包、分包按文件原始字节合计。实际上传体积以微信开发者工具为准。</small>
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
              <small>按原始文件估算，实际包体以微信编译为准。</small>
            </div>
          )}
          {info.loading && <LoadingDetails mainBytes={info.mainBytes} loading={info.loading} />}
          {info.parts && (
            <details>
              <summary>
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
          {result.platform && (result.platform.review.length > 0 || result.platform.domains.length > 0) && (
            <details>
              <summary>
                跨平台适配建议 · {result.platform.review.length} 处调用 · {result.platform.domains.length} 个网络地址
              </summary>
              {result.platform.domains.map(origin => (
                <p key={origin}>{origin} · 在微信后台核对合法域名与隐私配置。</p>
              ))}
              {result.platform.review.map((item, i) => (
                <p key={i}>
                  {item.path} 第 {item.line} 行 · {item.fix}
                </p>
              ))}
            </details>
          )}
          {info.tourist && (
            <a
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
      {result.qrDataUrl && <img className="wx-qr" src={result.qrDataUrl} alt="微信开发者工具返回的小游戏预览码" />}
      {result.buildDir && (
        <div data-testid="devtools-launch-result" className="wx-row">
          <input
            className="field-input"
            aria-label="微信工程目录"
            readOnly
            value={result.buildDir}
            onFocus={event => event.target.select()}
          />
          <button
            type="button"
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
        </div>
      )}
    </div>
  );
}

export function WechatTestPanel({ project, origin, portrait }: { project: string; origin: string; portrait: boolean }) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [cli, setCli] = useState('');
  const [detected, setDetected] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const endpoint = `/api/projects/${encodeURIComponent(project)}`;
  useEffect(() => {
    const request = new AbortController();
    fetch('/api/devtools/status', { signal: request.signal })
      .then(r => r.json())
      .then(data => setDetected(data.wechat?.cliPath ?? ''))
      .catch(() => {
        if (!request.signal.aborted) setDetected('');
      });
    return () => request.abort();
  }, []);

  async function run(action: Action) {
    if (busy) return;
    setBusy(action);
    setResult(null);
    const verify = action === 'verify';
    const doctor = action === 'doctor';
    const preview = action === 'preview';
    const url = doctor
      ? '/api/devtools/wechat/doctor'
      : endpoint + (preview ? '/wechat-preview' : verify ? '/verify-weapp' : '/launch-devtools');
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: verify
          ? undefined
          : JSON.stringify({
              ...(preview ? { sendToWechat: true, confirm: result?.inspection?.contentSha256 } : {}),
              platform: 'wechat',
              launch: action === 'open',
              customCliPath: cli.trim()
            })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '无法生成微信工程');
      setResult(data);
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : '请求失败，请重试' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="wx-test" aria-label="微信小游戏调试">
      <div className="wx-row wx-heading">
        <strong>微信小游戏</strong>
        <button
          type="button"
          data-testid="wechat-play"
          disabled={!origin}
          aria-expanded={playing}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? '收起试玩' : '试玩与安全区'}
        </button>
      </div>
      {playing && <PhoneStage {...{ origin, project, portrait }} />}
      <p>预检会在本地运行已保存的游戏代码，模拟微信启动和触控。生成目录前自动预检。</p>
      <div className="wx-row">
        <button type="button" data-testid="btn-verify-weapp" disabled={!!busy} onClick={() => run('verify')}>
          {busy === 'verify' ? '预检中…' : '本地预检'}
        </button>
        <button type="button" data-testid="wechat-build" disabled={!!busy} onClick={() => run('build')}>
          {busy === 'build' ? '生成中…' : '生成 / 刷新目录'}
        </button>
        <button
          type="button"
          className="btn-primary"
          data-testid="btn-launch-wechat-devtools"
          disabled={!!busy}
          onClick={() => run('open')}
        >
          {busy === 'open' ? '正在打开…' : '用微信开发者工具打开'}
        </button>
        <a
          data-testid="btn-export-wechat"
          download={project + '-wechat-minigame.zip'}
          href={endpoint + '/export/wechat-minigame.zip'}
        >
          下载 ZIP
        </a>
      </div>
      {result && <PackageResult result={result} />}
      {result?.ok && result.inspection?.canRequestPreview && result.inspection.contentSha256 && !result.qrDataUrl && (
        <details className="wx-tool">
          <summary>在微信里扫码试玩 · {result.inspection.target}</summary>
          <p>会通过已登录的微信开发者工具向微信发送此工程，获取预览码。不会上传开发版本或提审。</p>
          <button type="button" disabled={!!busy} onClick={() => run('preview')}>
            发送至微信，生成预览码
          </button>
        </details>
      )}
      <details className="wx-tool">
        <summary>
          {detected === null ? '检查本机工具…' : detected ? '已找到微信开发者工具' : '未找到微信开发者工具'} ·
          设置与真机预览
        </summary>
        <button type="button" disabled={!!busy} onClick={() => run('doctor')}>
          {busy === 'doctor' ? '检查中…' : '检测工具连接与登录'}
        </button>
        <p>
          安装
          <a
            href="https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html"
            target="_blank"
            rel="noreferrer"
          >
            微信开发者工具
          </a>
          ，登录并在安全设置中开启服务端口。也可手动导入生成的目录。
        </p>
        <input
          className="field-input"
          aria-label="微信开发者工具 CLI 路径"
          value={cli}
          onChange={event => setCli(event.target.value)}
          placeholder={detected || '可选，官方安装目录中的 cli.bat 或 cli'}
        />
        <p>
          保存小游戏测试号或正式 AppID
          后刷新目录。可在这里申请微信预览码，也可使用开发者工具的「预览」。上传开发版本需单独使用命令行确认，Wing
          不会自动提审或上线。
        </p>
      </details>
    </section>
  );
}
