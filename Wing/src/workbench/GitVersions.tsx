// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { beginWork } from '../WorkProgress';
import { workbenchFetch } from './request';
import type { Game } from './git-editor';
import './git-versions.css';

type Version = { hash: string; summary: string; date: string };
type Trial = { url: string; token: string; version: Version };
type Result = {
  projectId: string;
  projectKey: string;
  autoForked?: boolean;
  bundle?: { project: Game };
  openError?: string;
  created?: boolean;
  version?: Version;
  versions?: Version[];
  url?: string;
  token?: string;
  error?: string;
};
type Action = 'save' | 'history' | 'restore' | 'play' | 'close';

const describe = (error: unknown) =>
  error instanceof Error ? error.message : '暂时无法连接本机服务，请核对版本历史。';
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
const same = (game: Game, data: Result) => game.projectKey === data.projectKey && game.id === data.projectId;
const copyOf = (game: Game, data: Result) =>
  !!data.autoForked &&
  !!data.projectId &&
  !!data.projectKey &&
  data.projectId !== game.id &&
  data.projectKey !== game.projectKey &&
  (!data.bundle || (data.bundle.project.id === data.projectId && data.bundle.project.projectKey === data.projectKey));
async function request(game: Game, action: Action, body: object = {}) {
  const read = action === 'history';
  const response = await workbenchFetch('/api/projects/' + encodeURIComponent(game.id) + '/git/' + action, {
    method: read ? 'GET' : 'POST',
    cache: 'no-store',
    keepalive: action === 'close',
    headers: { 'x-wing-project-key': game.projectKey, ...(!read ? { 'Content-Type': 'application/json' } : {}) },
    body: read ? undefined : JSON.stringify(body)
  });
  const result: Result = await response.json();
  if (!response.ok && !result.error) throw Error('无法确认本机 Git 操作，请检查工程目录。');
  return result;
}

interface Props {
  project?: Game;
  prepare: () => Promise<Game>;
  adopt: (result: Result) => void;
  notify: (message: string) => void;
  canSwitch: boolean;
}

export function useGitVersions(props: Props) {
  const { project, prepare, notify } = props;
  const latest = useRef(props);
  latest.current = props;
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [owner, view] = useState<Game | null>(null);
  useEffect(() => {
    if (owner && owner.projectKey !== project?.projectKey) view(null);
  }, [owner, project?.projectKey]);
  async function save() {
    if (!project || running.current) return;
    running.current = true;
    setBusy(true);
    const work = beginWork('正在保存工程修改');
    try {
      const target = await prepare();
      work.update('正在保存本地 Git 版本');
      const result = await request(target, 'save');
      const key = latest.current.project?.projectKey;
      const current = key === project.projectKey || key === target.projectKey;
      const personal = target.isTemplate && copyOf(target, result);
      const follow = personal && current && latest.current.canSwitch && result.bundle;
      if (follow) latest.current.adopt(result);
      if (result.error) throw Error(result.error + (personal && !follow ? ' 可从项目主页打开个人副本。' : ''));
      if (
        !(target.isTemplate ? copyOf(target, result) : same(target, result)) ||
        typeof result.created !== 'boolean' ||
        (result.created && !result.version?.hash)
      )
        throw Error('无法确认版本，请打开版本历史核对。');
      notify(
        (current ? '' : '上一工程 · ') +
          (result.created ? '已保存为版本 · ' + result.version!.summary : '内容未变化，已保留现有版本') +
          (result.openError
            ? ' · ' + result.openError
            : personal && !follow
              ? ' · 当前编辑已保留，可从项目主页打开个人副本。'
              : '')
      );
    } catch (err) {
      notify(describe(err));
    } finally {
      work.finish();
      running.current = false;
      setBusy(false);
    }
  }
  const show = () => project && view(project);
  const saveButton = (modal = false) => (
    <button
      type="button"
      className="gv-save"
      aria-label="保存为版本"
      aria-busy={busy}
      data-testid={modal ? 'module-save-version' : 'save-version'}
      disabled={busy || !project}
      onClick={() => void save()}
      title="保存为本地 Git 版本，不推送"
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v6h9V3M8 21v-7h8v7" />
      </svg>
      <span>{busy ? '保存中…' : '保存为版本'}</span>
    </button>
  );
  return {
    busy,
    toolbar: (
      <div className="gv-actions">
        <button
          type="button"
          aria-label="版本历史"
          title="版本历史 · 试玩和恢复"
          data-testid="git-history"
          className="gv-history"
          disabled={!project || busy}
          onClick={show}
        >
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 11a9 9 0 1 1 2.7 7.4M3 5v6h6m3-4v5l3 2" />
          </svg>
          <span>历史</span>
        </button>
        {saveButton()}
      </div>
    ),
    editor: saveButton(true),
    dialog:
      owner && owner.projectKey === project?.projectKey
        ? createPortal(
            <VersionHistory
              key={owner.projectKey}
              game={owner}
              dismiss={() => view(null)}
              restored={data => {
                view(null);
                const now = latest.current;
                if (now.project?.projectKey === owner.projectKey && now.canSwitch && data.bundle) {
                  now.adopt(data);
                  notify('已打开历史副本，原工程已保留。');
                } else notify('已恢复到个人副本，当前编辑已保留。可在项目主页打开副本。');
              }}
            />,
            document.body
          )
        : null
  };
}

function VersionHistory({
  game,
  dismiss,
  restored
}: {
  game: Game;
  dismiss: () => void;
  restored: (data: Result) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<Version[]>();
  const [error, fail] = useState('');
  const [loading, setLoading] = useState('');
  const [trial, setTrial] = useState<Trial>();
  const active = useRef<Trial | undefined>(undefined);
  const alive = useRef(true);
  const pending = useRef(false);
  function release() {
    const previous = active.current;
    active.current = undefined;
    if (previous) void request(game, 'close', { token: previous.token }).catch(() => {});
  }
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    alive.current = true;
    const end = () => {
      release();
      setTrial(undefined);
    };
    window.addEventListener('pagehide', end);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', end);
      el.close();
      release();
    };
  }, []);
  useEffect(() => {
    let ignore = false;
    void request(game, 'history')
      .then(result => {
        if (ignore) return;
        if (result.error || !same(game, result) || !Array.isArray(result.versions))
          throw Error(result.error || '无法核实工程版本。');
        setVersions(result.versions);
      })
      .catch(e => {
        if (!ignore) fail(describe(e));
      });
    return () => {
      ignore = true;
    };
  }, [game]);
  function exit() {
    if (trial) {
      release();
      setTrial(undefined);
    } else dismiss();
  }
  async function choose(version: Version, action: 'play' | 'restore') {
    if (pending.current) return;
    pending.current = true;
    setLoading(version.hash + action);
    fail('');
    try {
      const result = await request(game, action, { hash: version.hash });
      if (result.error) throw Error(result.error);
      if (action === 'play') {
        if (!result.token || !result.url) throw Error('无法打开试玩，请核对该版本的游戏入口。');
        active.current = { token: result.token, url: result.url, version };
        if (!alive.current) {
          release();
          return;
        }
        setTrial(active.current);
      } else {
        if (!copyOf(game, result)) throw Error('无法确认恢复的工程，请检查项目主页。');
        if (alive.current) restored(result);
      }
    } catch (err) {
      if (alive.current) fail(describe(err));
    } finally {
      pending.current = false;
      if (alive.current) setLoading('');
    }
  }
  return (
    <dialog
      ref={dialog}
      className={'gv-dialog' + (trial ? ' gv-playing' : '')}
      aria-labelledby="gv-title"
      data-testid="git-dialog"
      onCancel={e => {
        e.preventDefault();
        if (!loading.endsWith('restore')) exit();
      }}
      onKeyDown={e => e.stopPropagation()}
    >
      <div className="gv-head">
        <div>
          <h2 id="gv-title">{trial ? '历史试玩' : '版本历史'}</h2>
          <p>{trial ? trial.version.summary : (game.title || game.id) + ' · 本机 Git'}</p>
        </div>
        <button
          type="button"
          data-testid={trial ? 'exit-git-play' : 'close-git-history'}
          aria-label={trial ? '结束试玩' : '关闭版本历史'}
          disabled={loading.endsWith('restore')}
          onClick={exit}
        >
          {trial ? '结束试玩' : '×'}
        </button>
      </div>
      {error && (
        <div role="alert" className="gv-note">
          {error}
        </div>
      )}
      {trial ? (
        <iframe
          data-testid="git-preview"
          title="历史版本试玩"
          src={trial.url}
          sandbox="allow-scripts allow-same-origin allow-pointer-lock"
          allow="autoplay; fullscreen; gamepad"
        />
      ) : (
        <div className="gv-list" aria-busy={!!loading}>
          {!versions && !error && <p role="status">正在读取本地版本…</p>}
          {versions?.length === 0 && (
            <div className="gv-empty">
              <strong>还没有保存的版本</strong>
              <p>调到满意时，点「保存为版本」就能在这里找回来。</p>
            </div>
          )}
          {versions?.map((version, i) => (
            <article key={version.hash} data-testid="git-version-row">
              <div>
                <h3>{version.summary}</h3>
                <p>
                  {i === 0 && <em>最近</em>}
                  <time dateTime={version.date}>{dateLabel(version.date)}</time> ·{' '}
                  <code>{version.hash.slice(0, 8)}</code>
                </p>
              </div>
              <div className="gv-row-actions">
                <button type="button" disabled={!!loading} onClick={() => void choose(version, 'play')}>
                  {loading === version.hash + 'play' ? '打开中…' : '试玩'}
                </button>
                <button type="button" disabled={!!loading} onClick={() => void choose(version, 'restore')}>
                  {loading === version.hash + 'restore' ? '恢复中…' : '恢复为副本'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <footer>
        {trial ? '独立试玩中 · 不影响当前工程和存档' : '版本只保存在本机。恢复会新建个人副本，保留当前工程。'}
      </footer>
    </dialog>
  );
}
