// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';

/** A download of a release as the server tells it (`server/engine-versions.mjs`). */
export interface EngineJob {
  version: string;
  state: 'downloading' | 'verifying' | 'building' | 'ready' | 'failed';
  detail: string;
  source: 'npm' | 'github' | null;
  error?: string;
  verified?: boolean;
}

/** A release as the engine menu lists it. */
interface EngineRelease {
  version: string;
  compatible: boolean;
  reason: string;
  /** Older than the release Wing's runtime needs: the reason is said once, above the list. */
  belowMinimum?: boolean;
  state: 'ready' | 'preparing' | 'failed' | 'absent';
  job?: EngineJob;
  error?: string;
  source?: 'npm' | 'github';
  verified?: boolean;
  unverified?: string[];
}

/** The engine a game runs on: a release, or Wing's own engine with the reason when the game's choice is not here. */
interface ProjectEngine {
  choice: string;
  builtin: boolean;
  version: string | null;
  label: string;
  fallback: string;
  wants: string | null;
}

interface EnginesInfo {
  minimum: string;
  minimumReason: string;
  builtin: { version: string; label: string };
  releases: EngineRelease[];
  list: { source: 'npm' | 'github' | null; fetchedAt: string | null; error: string; online: boolean };
  project: {
    id: string;
    isTemplate: boolean;
    choice: string;
    engine: ProjectEngine;
    pending: string | null;
    selectionError: { version: string; error: string } | null;
  } | null;
  jobs: EngineJob[];
}

const STEP_NAMES: Record<EngineJob['state'], string> = {
  downloading: '下载中',
  verifying: '校验中',
  building: '构建中',
  ready: '已就绪',
  failed: '失败'
};

const SOURCE_NAMES = { npm: 'npm', github: 'GitHub' } as const;

function listTime(at: string | null) {
  if (!at) return '';
  const date = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The engine a game runs on, as its key: a release, or `builtin`. */
const effectiveOf = (info: EnginesInfo | null) =>
  info?.project ? (info.project.engine.builtin ? 'builtin' : info.project.engine.version || 'builtin') : '';

/**
 * The engine menu beside the project switcher: the newest releases of Egret Engine, those Wing's runtime cannot run
 * greyed with the reason, and the engine Wing ships. Each game keeps its own choice. A release not on this computer
 * is downloaded, checked and packed first; the stage reloads on the new engine when it is ready, and a failure leaves
 * the game on the engine it had.
 */
export function EngineVersionPicker({
  projectId,
  event,
  reloadKey,
  onAutoFork,
  onEngineChanged
}: {
  projectId: string;
  /** The latest `engine-progress` the server told. */
  event: { job: EngineJob; at: number } | null;
  /** Changes when the stage reloads: the game's engine is read again. */
  reloadKey: number;
  onAutoFork: (data: any) => boolean;
  onEngineChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<EnginesInfo | null>(null);
  const [message, setMessage] = useState<{ kind: 'info' | 'ok' | 'error'; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const effectiveRef = useRef('');
  /** The release this menu asked for: the server reloads the stage itself when the game moves to it. */
  const askedRef = useRef('');
  const loadSeq = useRef(0);

  async function load(refresh = false) {
    if (!projectId) return;
    const seq = ++loadSeq.current;
    try {
      const res = await fetch(`/api/engines?project=${encodeURIComponent(projectId)}${refresh ? '&refresh=1' : ''}`, {
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data: EnginesInfo = await res.json();
      if (seq !== loadSeq.current) return;
      const effective = effectiveOf(data);
      // A game that follows the newest release moves to it when its download ends: its stage reloads on it.
      const asked = askedRef.current;
      if (effectiveRef.current && effective && effective !== effectiveRef.current && effective !== asked)
        onEngineChanged();
      if (asked && data.project?.choice === asked && effective === asked) {
        askedRef.current = '';
        setMessage({ kind: 'ok', text: `已换用 ${data.project.engine.label}。` });
      }
      effectiveRef.current = effective;
      setInfo(data);
    } catch {}
  }

  useEffect(() => {
    effectiveRef.current = '';
    askedRef.current = '';
    setMessage(null);
    void load();
  }, [projectId]);

  useEffect(() => {
    if (reloadKey) void load();
  }, [reloadKey]);

  useEffect(() => {
    if (!event) return;
    void load();
  }, [event]);

  // The menu closes on a click elsewhere and on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function choose(engine: string) {
    if (info?.project?.id !== projectId) return;
    const release = info.releases.find(item => item.version === engine);
    if (release && !release.compatible) return;
    setMessage(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/engine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ kind: 'error', text: data?.error || `没能更换引擎（HTTP ${res.status}）` });
        return;
      }
      if (data.autoForked) onAutoFork(data);
      if (res.status === 202) {
        askedRef.current = engine;
        setMessage({ kind: 'info', text: `正在准备 ${engine}：下载、校验并构建，完成后舞台自动换用。` });
      } else {
        askedRef.current = engine;
        setMessage({
          kind: 'ok',
          text:
            engine === 'builtin' ? '已换用 Wing 自带引擎，舞台正在重新加载。' : `已换用 ${engine}，舞台正在重新加载。`
        });
      }
      if (!data.autoForked) void load();
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : '没能更换引擎' });
    }
  }

  async function refresh() {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  }

  const project = info?.project?.id === projectId ? info.project : null;
  const engine = project?.engine ?? null;
  const running = info?.jobs?.find(job => job.version === project?.pending || job.version === engine?.wants) ?? null;
  const buttonLabel = !engine
    ? '引擎'
    : engine.builtin
      ? '引擎 · 自带 ' + info?.builtin.version
      : `引擎 ${engine.version}`;
  const marked = (key: string) =>
    project ? (project.choice === 'default' ? effectiveOf(info) === key : project.choice === key) : false;
  const newest = info?.releases.find(item => item.compatible)?.version;

  return (
    <div className="engine-picker popover-wrap" ref={wrapRef}>
      <button
        type="button"
        className="tb-button engine-picker-button"
        data-testid="engine-picker"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={engine ? `这个游戏使用的引擎：${engine.label}` : '这个游戏使用的引擎'}
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
      >
        <span>{buttonLabel}</span>
        {(engine?.fallback || running) && (
          <span className={`engine-picker-flag${running ? ' busy' : ''}`} aria-hidden="true" />
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && info && project && (
        <div className="engine-picker-panel" data-testid="engine-picker-panel">
          <div className="engine-picker-head">
            <strong>引擎版本</strong>
            <button
              type="button"
              className="engine-picker-refresh"
              data-testid="engine-refresh"
              onClick={() => void refresh()}
              disabled={refreshing || !info.list.online}
              title={info.list.online ? '重新读取 npm 上的版本列表' : 'Wing 现在没有可用的下载来源'}
            >
              {refreshing ? '读取中…' : '刷新列表'}
            </button>
          </div>
          <p className="engine-picker-note">每个游戏各自选择引擎，更换只影响这个游戏。</p>
          {project.isTemplate && (
            <p className="engine-picker-note">官方模板是只读的：选择后会先复制成你的项目，再换引擎。</p>
          )}
          {engine?.fallback && (
            <p className="engine-picker-warn" data-testid="engine-fallback">
              {engine.fallback}
            </p>
          )}
          {info.releases.some(release => release.belowMinimum) && (
            <p className="engine-picker-note" data-testid="engine-minimum">
              {`低于 ${info.minimum} 的版本不可选：${info.minimumReason}`}
            </p>
          )}
          <ul className="engine-picker-list" role="listbox" aria-label="引擎版本">
            {info.releases.map(release => {
              const current = marked(release.version);
              const job = release.job ?? info.jobs.find(item => item.version === release.version);
              // A failed automatic download keeps the game's pin but leaves its stage on Wing's own engine.
              const retry =
                project.choice === release.version &&
                project.engine.wants === release.version &&
                release.state === 'failed' &&
                info.list.online &&
                !project.isTemplate &&
                !project.pending &&
                !job;
              const canChoose = release.compatible && (project.choice !== release.version || retry);
              const state = !release.compatible
                ? ''
                : job
                  ? `${STEP_NAMES[job.state]}：${job.detail}`
                  : release.state === 'ready'
                    ? release.verified === false
                      ? `已下载（来自 ${SOURCE_NAMES[release.source ?? 'github']}，未能校验）`
                      : `已下载（来自 ${SOURCE_NAMES[release.source ?? 'npm']}，已校验）`
                    : release.state === 'failed'
                      ? `上次失败：${release.error}`
                      : '选择后下载并构建';
              return (
                <li
                  key={release.version}
                  role="option"
                  aria-selected={current}
                  aria-disabled={!release.compatible}
                  style={retry ? { cursor: 'pointer' } : undefined}
                  className={`engine-picker-option${current ? ' current' : ''}${release.compatible ? '' : ' disabled'}`}
                  data-testid={`engine-option-${release.version}`}
                  title={release.compatible ? '' : release.reason}
                  tabIndex={release.compatible ? 0 : -1}
                  onClick={() => canChoose && void choose(release.version)}
                  onKeyDown={e => {
                    if ((e.key === 'Enter' || e.key === ' ') && canChoose) {
                      e.preventDefault();
                      void choose(release.version);
                    }
                  }}
                >
                  <span className="engine-picker-check" aria-hidden="true">
                    {current ? '✓' : ''}
                  </span>
                  <span className="engine-picker-main">
                    <span className="engine-picker-name">
                      {release.version}
                      {release.version === newest && <span className="engine-picker-tag">最新</span>}
                      {retry && <span className="engine-picker-tag">重试下载</span>}
                      {current && project.choice === 'default' && <span className="engine-picker-tag">默认</span>}
                    </span>
                    <span className="engine-picker-sub">
                      {release.compatible
                        ? state
                        : release.belowMinimum
                          ? `不可选：低于 ${info.minimum}`
                          : `不可选：${release.reason}`}
                    </span>
                  </span>
                </li>
              );
            })}
            <li
              role="option"
              aria-selected={marked('builtin')}
              className={`engine-picker-option${marked('builtin') ? ' current' : ''}`}
              data-testid="engine-option-builtin"
              tabIndex={0}
              onClick={() => project.choice !== 'builtin' && void choose('builtin')}
              onKeyDown={e => {
                if ((e.key === 'Enter' || e.key === ' ') && project.choice !== 'builtin') {
                  e.preventDefault();
                  void choose('builtin');
                }
              }}
            >
              <span className="engine-picker-check" aria-hidden="true">
                {marked('builtin') ? '✓' : ''}
              </span>
              <span className="engine-picker-main">
                <span className="engine-picker-name">
                  {info.builtin.label}
                  {marked('builtin') && project.choice === 'default' && <span className="engine-picker-tag">默认</span>}
                </span>
                <span className="engine-picker-sub">随 Wing 提供，离线可用</span>
              </span>
            </li>
          </ul>
          {project.selectionError ? (
            <p className="engine-picker-message error" data-testid="engine-message" role="status">
              {`${project.selectionError.version} 切换失败：${project.selectionError.error}`}
            </p>
          ) : message ? (
            <p className={`engine-picker-message ${message.kind}`} data-testid="engine-message" role="status">
              {message.text}
            </p>
          ) : null}
          {!project.selectionError && !message && running && (
            <p className="engine-picker-message info" data-testid="engine-message" role="status">
              {`${running.version} ${STEP_NAMES[running.state]}：${running.detail}`}
            </p>
          )}
          <p className="engine-picker-foot" data-testid="engine-list-source">
            {info.list.source
              ? `版本列表来自 ${SOURCE_NAMES[info.list.source]}，${listTime(info.list.fetchedAt)} 读取`
              : info.list.online
                ? '还没有读到版本列表'
                : 'Wing 现在没有可用的下载来源，只能用已下载的版本和自带引擎'}
            {info.list.error ? `。上次读取失败：${info.list.error}` : ''}。
          </p>
        </div>
      )}
    </div>
  );
}
