// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useState } from 'react';
import { SilentSounds } from './SilentSounds';
import { UnlistedServers } from './UnlistedServers';

type Notices = { complete: boolean; status: string } | null;
type Job = {
  state: 'running' | 'complete' | 'failed';
  target: string;
  format: string;
  stage?: 'scene' | 'host' | 'package';
  error?: string;
  result?: {
    out: string;
    appId: string;
    version: string;
    executable: string;
    platform: Platform;
    hostSource: 'cargo' | 'prebuilt' | 'release';
    package: { notices: Notices; components: { name: string }[] };
    silentSounds?: { file: string; reason: string }[];
    unlistedServers?: { server: string; reason: string }[];
  };
};
type Platform = 'windows' | 'macos' | 'linux';
type Status = {
  ready: boolean;
  missing: string[];
  busy: boolean;
  platform: Platform | null;
  host: 'cargo' | 'prebuilt' | 'release';
  job?: Job;
};

const platforms: Record<Platform, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
const graphics: Record<Platform, string> = {
  windows: 'Direct3D 12 · Vulkan · GL 兼容档',
  macos: 'Metal',
  linux: 'Vulkan · GL'
};
const stages = {
  scene: '正在准备场景…',
  host: '正在取得 PC 宿主：先下载与本套件源码一致的预构建宿主；下载不到时用本机 Rust 编译，首次编译可能需要十几分钟。',
  package: '正在打包…'
};

function noticesText(notices: Notices) {
  if (!notices) return '未附第三方许可声明，正式发布前请补齐。';
  return notices.complete
    ? '第三方许可声明齐全。'
    : '第三方许可声明不完整（' + notices.status + '），正式发布前请补齐。';
}

/** The PC package: a folder players run, built on this machine for its own system. */
export function PcExport({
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
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState('');
  const [retry, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const task = '/api/desktop/mobile/' + encodeURIComponent(project) + '/pc/folder';
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let timer: number;
    setProblem('');
    async function read() {
      try {
        const response = await fetch(task, { cache: 'no-store', headers });
        const data = await response.json();
        if (!active) return;
        if (!response.ok) throw new Error(data.error);
        setStatus(data);
        if (data.busy) timer = window.setTimeout(read, 1800);
      } catch (err) {
        if (active) setProblem((err as Error).message);
      }
    }
    void read();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [task, retry, desktop, revision, projectKey]);
  async function act(kind: 'build' | 'show') {
    setPending(true);
    setProblem('');
    try {
      const res =
        kind === 'show'
          ? await fetch('/api/desktop/reveal', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ targetPath: status?.job?.result?.out })
            })
          : await fetch(task, { method: 'POST', headers: { ...headers, 'X-Wing-Mobile': 'build' } });
      if (!res.ok) throw new Error((await res.json()).error || '操作未完成，请重试');
      if (kind === 'build') refresh(n => n + 1);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  const job = status?.job?.target === 'pc' ? status.job : undefined;
  const result = job?.result;
  const running = job?.state === 'running';
  const missing = status?.missing ?? [];
  const ready = !!status?.ready && !status.busy;
  return (
    <section className="mobile-export pc-export" data-testid="pc-export" aria-label="PC 版">
      <div className="mobile-row">
        <strong>PC 版</strong>
        <span className="mobile-detail">
          {status?.platform
            ? platforms[status.platform] + ' · Rust 原生宿主 · ' + graphics[status.platform]
            : 'Rust 原生宿主 · 可上传 Steam 的文件夹'}
        </span>
      </div>
      <div className="mobile-row">
        <span className="mobile-detail">
          {!desktop
            ? '请在 Wing 桌面版中本机构建。每台电脑只构建自己系统的版本。'
            : status
              ? '生成可直接运行的文件夹，内含游戏、宿主和许可声明。' +
                (status.host === 'prebuilt'
                  ? '使用 EGRET_DESKTOP_HOST 指定的宿主。'
                  : status.host === 'release'
                    ? '宿主取自与本套件源码一致的预构建版本，逐个文件核对 SHA-256；取不到时用本机 Rust 构建。'
                    : '宿主由本机 Rust 工具构建。')
              : problem
                ? '暂时无法读取 PC 构建状态'
                : '检测本机工具…'}
        </span>
        {desktop && (
          <div className="mobile-actions">
            <button
              type="button"
              className="mobile-primary"
              data-testid="btn-build-pc"
              disabled={!ready || pending}
              onClick={() => act('build')}
            >
              {status?.busy ? '构建中…' : '本机构建'}
            </button>
          </div>
        )}
      </div>
      {desktop && (
        <div role="status" className="mobile-detail">
          {running
            ? job?.stage
              ? stages[job.stage]
              : '正在准备…'
            : status?.busy
              ? '正在执行另一项构建，请稍候。'
              : null}
          {!running && !!missing.length && (
            <div className="mobile-prereq">
              <span>{missing[0]}</span>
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
                上次构建 · {platforms[result.platform]} · {result.appId} · {result.version} ·{' '}
                <code>{result.executable}</code> · 未签名
              </span>
              <button type="button" className="mobile-link" onClick={() => act('show')}>
                打开输出目录
              </button>
              <span>{noticesText(result.package.notices)}</span>
              <code>{result.out}</code>
            </div>
          )}
          <SilentSounds sounds={result?.silentSounds} />
          <UnlistedServers servers={result?.unlistedServers} />
        </div>
      )}
      {(problem || job?.error) && <div role="alert">{problem || job?.error}</div>}
    </section>
  );
}
