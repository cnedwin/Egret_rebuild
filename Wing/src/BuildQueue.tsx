// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuildList } from './BuildPanel';
import { EFFORT_NAMES, formatElapsed, spokenMinutes } from './BuildPanel';
import { FilmOverlay, type FilmOpen, type FilmSummary } from './BuildFilm';

/** A build as the queue lists it (`server/build-queue.mjs`). */
export interface QueueEntry {
  id: string;
  kind: string;
  kindName: string;
  game: string;
  brief: string;
  projectId: string | null;
  openable: boolean;
  /** One of `KNOWN_STATES`, or a state a later Wing reports, shown by its name. */
  state: string;
  reportedState: string;
  active: boolean;
  stage: string;
  stageName: string;
  step: { index: number; total: number; through: number; title: string } | null;
  startedAt: number;
  updatedAt: number;
  endedAt: number | null;
  elapsedMs: number;
  remaining: { minutes: number; basis: 'steps' | 'typical' } | null;
  quietMinutes: number;
  note: { at: number | null; text: string } | null;
  error: string;
  agent: string;
  model: string;
  effort: string;
}

export interface BuildQueueData {
  at: number;
  stallMinutes: number;
  counts: Record<string, number>;
  builds: QueueEntry[];
}

/** A build that ended, failed or stopped making progress, told in the workbench until the creator closes it. */
export interface BuildNotice {
  key: string;
  id: string;
  state: string;
  title: string;
  body: string;
  projectId: string | null;
}

/** The states the queue tells in the creator's words, in the order its summary counts them. */
const STATE_NAMES: Record<string, string> = {
  running: '进行中',
  stopping: '正在停止',
  stalled: '没有进展',
  paused: '已暂停',
  interrupted: '已中断',
  failed: '失败',
  done: '完成',
  stopped: '已停止'
};

/** A state in the creator's words; one Wing does not know yet by its own name. */
export function stateName(state: string) {
  return STATE_NAMES[state] ?? (state ? `状态：${state}` : '状态未知');
}

/** The states the creator is told of when a build reaches them: it ended, failed or stopped making progress. */
const NOTIFIED_STATES = new Set(['done', 'failed', 'stalled', 'paused', 'interrupted']);
/** The states a build does not leave: nothing it reaches after them is told. */
const FINAL_STATES = new Set(['done', 'failed', 'stopped']);

/** Whether a build that was `was` and is now `state` is told to the creator. */
export function worthTelling(was: string | undefined, state: string) {
  if (was === undefined || was === state || FINAL_STATES.has(was)) return false;
  // A state Wing does not know yet is told by its name; a build stopped on the creator's word is not.
  return NOTIFIED_STATES.has(state) || !STATE_NAMES[state];
}

/** At most this often the queue is read again while builds report. */
const REFRESH_MS = 2000;
/** How often the queue is read while a build is under way, for a build that went quiet to be seen as stalled. */
const POLL_MS = 15_000;
/** How long a notice stays in the workbench. */
const NOTICE_MS = 15_000;
const ASKED_KEY = 'wing-build-notify-asked';
const TOLD_KEY = 'wing-build-notices-told';

function shortName(text: string, length = 24) {
  const name = text.trim() || '未命名';
  return name.length > length ? `${name.slice(0, length)}…` : name;
}

/** What the creator is told when a build reaches `state`. */
export function noticeOf(entry: QueueEntry, stallMinutes: number): BuildNotice {
  const name = `《${shortName(entry.game)}》`;
  const where = [
    entry.stageName,
    entry.step && entry.step.index > 0 ? `第 ${entry.step.index}/${entry.step.total} 步` : ''
  ]
    .filter(Boolean)
    .join(' · ');
  const took = entry.elapsedMs < 60_000 ? '不到 1 分钟' : spokenMinutes(Math.round(entry.elapsedMs / 60000));
  const base = { key: `${entry.id}:${entry.state}`, id: entry.id, state: entry.state, projectId: entry.projectId };
  switch (entry.state) {
    case 'done':
      return {
        ...base,
        title: entry.kind === 'create' ? `${name}做好了` : `${name}的${entry.kindName || '构建'}完成了`,
        body: `用时 ${took}${entry.openable ? '，可以打开项目看看' : ''}`
      };
    case 'failed':
      return { ...base, title: `${name}的构建失败了`, body: entry.error || `停在${where || '构建中'}` };
    case 'stalled':
      return {
        ...base,
        title: `${name}${stallMinutes} 分钟没有新进展`,
        body: `停在${where || '构建中'}。可以在构建队列里看它最近在做什么，必要时停止它`
      };
    case 'paused':
      return { ...base, title: `${name}的构建暂停了`, body: entry.note?.text || entry.error || where };
    case 'interrupted':
      return { ...base, title: `${name}的构建中断了`, body: entry.error || where };
    default:
      return {
        ...base,
        title: `${name}的构建：${stateName(entry.state)}`,
        body: entry.note?.text || entry.error || where
      };
  }
}

/** The desktop shell's bridge to its notifications, when Wing runs in one (`desktop/electron/preload.cjs`). */
interface DesktopBridge {
  shell?: string;
  notify?: (title: string, body: string) => void;
}

/** Tauri's notification plugin as `withGlobalTauri` exposes it (`desktop/tauri`). */
interface TauriNotification {
  isPermissionGranted: () => Promise<boolean>;
  requestPermission: () => Promise<string>;
  sendNotification: (options: { title: string; body?: string }) => void;
}

function desktopBridge(): DesktopBridge | null {
  const bridge = (window as unknown as { __EGRET_WING_DESKTOP__?: DesktopBridge }).__EGRET_WING_DESKTOP__;
  return typeof bridge?.notify === 'function' ? bridge : null;
}

function tauriNotification(): TauriNotification | null {
  const tauri = (window as unknown as { __TAURI__?: { notification?: TauriNotification } }).__TAURI__;
  return tauri?.notification?.sendNotification ? tauri.notification : null;
}

/** Whether system notifications reach the creator: `granted`, `default` (not asked yet), `denied` or `unsupported`. */
export function notifyPermission(): string {
  if (desktopBridge()) return 'granted';
  if (typeof Notification === 'undefined') return tauriNotification() ? 'default' : 'unsupported';
  return Notification.permission;
}

/** Asks once whether Wing may show system notifications; the answer the browser keeps is the creator's. */
export async function askNotifyPermission({ force = false } = {}): Promise<string> {
  if (desktopBridge()) return 'granted';
  try {
    if (!force && localStorage.getItem(ASKED_KEY)) return notifyPermission();
    localStorage.setItem(ASKED_KEY, '1');
  } catch {}
  try {
    const tauri = tauriNotification();
    if (tauri) return (await tauri.isPermissionGranted()) ? 'granted' : await tauri.requestPermission();
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return notifyPermission();
    return await Notification.requestPermission();
  } catch {
    return notifyPermission();
  }
}

/** Whether another page of this workbench already told the system of `key`; marks it told. */
function toldElsewhere(key: string) {
  try {
    const told: string[] = JSON.parse(localStorage.getItem(TOLD_KEY) || '[]');
    if (told.includes(key)) return true;
    localStorage.setItem(TOLD_KEY, JSON.stringify([...told, key].slice(-80)));
  } catch {}
  return false;
}

/**
 * Shows a notice through the system: the desktop shell's notifications, else the browser's when the creator allowed
 * them. Only while the workbench is not in front: in front, the notice in the workbench is enough.
 */
async function systemNotify(notice: BuildNotice) {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus()) return;
  if (toldElsewhere(notice.key)) return;
  const bridge = desktopBridge();
  if (bridge?.notify) {
    bridge.notify(notice.title, notice.body);
    return;
  }
  try {
    const tauri = tauriNotification();
    if (tauri) {
      if (await tauri.isPermissionGranted()) tauri.sendNotification({ title: notice.title, body: notice.body });
      return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const shown = new Notification(notice.title, {
      body: notice.body,
      tag: notice.key,
      icon: '/brand/png/egret7-favicon-32.png'
    });
    shown.onclick = () => {
      window.focus();
      shown.close();
    };
  } catch {}
}

/**
 * The build queue, read from the server when the builds change (the event stream) and every fifteen seconds while a
 * build is under way, so that one that went quiet shows as stalled. A build that ends, fails or stops making progress
 * while the workbench is open is told as a notice in the workbench and, when the workbench is not in front, through
 * the system's notifications.
 */
export function useBuildQueue(builds: BuildList) {
  const [queue, setQueue] = useState<BuildQueueData | null>(null);
  const [notices, setNotices] = useState<BuildNotice[]>([]);
  const states = useRef<Map<string, string> | null>(null);
  const lastRead = useRef(0);
  const timer = useRef<number | null>(null);

  const dismiss = useCallback((key: string) => setNotices(list => list.filter(entry => entry.key !== key)), []);

  const take = useCallback(
    (data: BuildQueueData) => {
      setQueue(data);
      const before = states.current;
      const now = new Map(data.builds.map(entry => [entry.id, entry.state]));
      states.current = now;
      // The first reading only learns where each build is: what ended before the page opened is not told again.
      if (!before) return;
      const fresh = data.builds
        .filter(entry => worthTelling(before.get(entry.id), entry.state))
        .map(entry => noticeOf(entry, data.stallMinutes));
      if (!fresh.length) return;
      setNotices(list => [...fresh, ...list.filter(entry => !fresh.some(one => one.id === entry.id))].slice(0, 4));
      for (const notice of fresh) {
        void systemNotify(notice);
        window.setTimeout(() => dismiss(notice.key), NOTICE_MS);
      }
    },
    [dismiss]
  );

  const refresh = useCallback(async () => {
    lastRead.current = Date.now();
    try {
      const response = await fetch('/api/build-queue', { cache: 'no-store' });
      if (response.ok) take(await response.json());
    } catch {}
  }, [take]);

  // Read again when the server tells of a build, at most every two seconds while agents write.
  useEffect(() => {
    if (timer.current !== null) return;
    const wait = Math.max(300, lastRead.current + REFRESH_MS - Date.now());
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void refresh();
    }, wait);
  }, [builds, refresh]);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  const underWay = Boolean(queue?.builds.some(entry => entry.active)) || builds.running.length > 0;
  useEffect(() => {
    if (!underWay) return;
    const poll = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(poll);
  }, [underWay, refresh]);

  // The first build under way asks, once, whether Wing may tell its end through the system.
  useEffect(() => {
    if (underWay && notifyPermission() === 'default') void askNotifyPermission();
  }, [underWay]);

  return { queue, notices, dismiss, refresh };
}

/** The notices of builds that ended or stopped making progress, in a corner of the workbench. */
export function BuildNotices({
  notices,
  onDismiss,
  onOpenProject,
  onOpenQueue
}: {
  notices: BuildNotice[];
  onDismiss: (key: string) => void;
  onOpenProject: (projectId: string) => void;
  onOpenQueue: () => void;
}) {
  if (!notices.length) return null;
  return (
    <div className="queue-notices" role="status" aria-live="polite" data-testid="build-notices">
      {notices.map(notice => (
        <div
          key={notice.key}
          className={`queue-notice queue-state-${notice.state}`}
          data-testid={`build-notice-${notice.id}`}
        >
          <strong>{notice.title}</strong>
          {notice.body && <span>{notice.body}</span>}
          <div className="queue-notice-actions">
            {notice.state === 'done' && notice.projectId && (
              <button
                type="button"
                onClick={() => {
                  onDismiss(notice.key);
                  onOpenProject(notice.projectId!);
                }}
              >
                打开项目
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDismiss(notice.key);
                onOpenQueue();
              }}
            >
              构建队列
            </button>
            <button type="button" aria-label="关闭提醒" onClick={() => onDismiss(notice.key)}>
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Whether system notifications are on, and the button that asks for them while they are not decided. */
function NotifySetting() {
  const [permission, setPermission] = useState(notifyPermission);
  const text =
    permission === 'granted'
      ? '构建完成、失败或没有进展时，Wing 不在前台也会用系统通知提醒你。'
      : permission === 'denied'
        ? '系统通知已被关闭，构建的结果只在 Wing 里提醒。可以在浏览器的网站设置里重新允许通知。'
        : permission === 'unsupported'
          ? '这个浏览器不支持系统通知，构建的结果在 Wing 里提醒。'
          : '允许系统通知后，构建完成、失败或没有进展时，Wing 不在前台也会提醒你。';
  return (
    <div className="queue-notify" data-testid="queue-notify" data-permission={permission}>
      <span>{text}</span>
      {permission === 'default' && (
        <button
          type="button"
          data-testid="queue-notify-allow"
          onClick={async () => setPermission(await askNotifyPermission({ force: true }))}
        >
          开启系统通知
        </button>
      )}
    </div>
  );
}

/** How long a build has taken, and for one under way how long it may still take. */
function timing(entry: QueueEntry, now: number) {
  const elapsed = formatElapsed(entry.active ? now - entry.startedAt : entry.elapsedMs);
  if (!entry.active || !entry.remaining) return { elapsed, remaining: '' };
  const basis = entry.remaining.basis === 'steps' ? '按已完成步骤的速度' : '按这台电脑上同类构建的平均用时';
  return { elapsed, remaining: `约剩 ${spokenMinutes(entry.remaining.minutes)}（${basis}）` };
}

/**
 * Every build of this Wing home in one list: the game or, before it has a project, its brief; its state; its stage and
 * step with the step's title; how long it has taken and may take; the latest note of its agent; and a way to the game.
 * A build that ended with a film (`filmOf`, `server/build-film.mjs`) offers its growth replay and its pictures.
 */
export function BuildQueueView({
  queue,
  now,
  onClose,
  onOpenProject,
  onShowDetails,
  filmOf = () => null
}: {
  queue: BuildQueueData | null;
  now: number;
  onClose: () => void;
  onOpenProject: (projectId: string) => void;
  onShowDetails: () => void;
  filmOf?: (id: string) => FilmSummary | null;
}) {
  const [film, setFilm] = useState<{ entry: QueueEntry; open: FilmOpen } | null>(null);
  const builds = queue?.builds ?? [];
  // The workbench's clock moves while a build runs; the queue's reading is never older than the server's time of it.
  const at = Math.max(now, queue?.at ?? 0);
  const summary = Object.keys(STATE_NAMES)
    .concat(Object.keys(queue?.counts ?? {}).filter(state => !STATE_NAMES[state]))
    .filter(state => queue?.counts[state])
    .map(state => `${queue!.counts[state]} 个${stateName(state)}`)
    .join(' · ');
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card queue-card"
        role="dialog"
        aria-label="构建队列"
        data-testid="build-queue"
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>构建队列</h2>
          <button type="button" aria-label="关闭" data-testid="build-queue-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="modal-intro" data-testid="queue-summary">
          这个 Wing 的全部构建，正在进行的排在前面。{summary ? `${summary}。` : ''}
          {queue ? `超过 ${queue.stallMinutes} 分钟没有任何动态的构建显示为没有进展。` : ''}
        </p>
        <NotifySetting />
        {!queue ? (
          <p className="builds-empty">正在读取构建…</p>
        ) : builds.length === 0 ? (
          <p className="builds-empty" data-testid="queue-empty">
            还没有构建。新建游戏、修改游戏或分步创作时，每次构建都会出现在这里。
          </p>
        ) : (
          <ul className="queue-list">
            {builds.map(entry => {
              const { elapsed, remaining } = timing(entry, at);
              const known = Boolean(STATE_NAMES[entry.state]);
              // What a change of a game was asked: its game is named, and its request beside its kind.
              const asked = entry.brief && entry.brief !== entry.game ? entry.brief : '';
              const works = [
                entry.agent,
                entry.model,
                entry.effort ? `思考强度 ${EFFORT_NAMES[entry.effort] ?? entry.effort}` : ''
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <li
                  key={entry.id}
                  className={`queue-row queue-state-${known ? entry.state : 'unknown'}`}
                  data-testid={`queue-row-${entry.id}`}
                  data-state={entry.state}
                >
                  <div className="queue-row-head">
                    <span className="queue-badge" data-testid={`queue-state-${entry.id}`}>
                      {stateName(entry.state)}
                    </span>
                    <strong className="queue-game" data-testid={`queue-game-${entry.id}`}>
                      {entry.game || '未命名'}
                    </strong>
                    <span className="queue-kind" title={asked ? entry.brief : undefined}>
                      {entry.kindName}
                      {asked ? `：${shortName(entry.brief, 18)}` : ''}
                      {!entry.projectId && entry.kind === 'create' ? '（还没有项目）' : ''}
                    </span>
                    <span className="queue-clock" title="已用时间" data-testid={`queue-elapsed-${entry.id}`}>
                      {elapsed}
                    </span>
                  </div>
                  <div className="queue-row-meta" data-testid={`queue-stage-${entry.id}`}>
                    {entry.stageName && <span>{entry.stageName}</span>}
                    {entry.step && entry.step.index > 0 && (
                      <span>
                        第 {entry.step.index}/{entry.step.total} 步{entry.step.title ? `「${entry.step.title}」` : ''}
                      </span>
                    )}
                    {entry.step && entry.step.index === 0 && <span>计划共 {entry.step.total} 步</span>}
                    {remaining && <span data-testid={`queue-remaining-${entry.id}`}>{remaining}</span>}
                    {entry.active && entry.quietMinutes >= 2 && <span>{entry.quietMinutes} 分钟没有新动态</span>}
                    {works && <span className="queue-works">{works}</span>}
                  </div>
                  {entry.error ? (
                    <div className="queue-row-note queue-row-error">{entry.error}</div>
                  ) : entry.note ? (
                    <div className="queue-row-note" data-testid={`queue-note-${entry.id}`}>
                      {entry.note.text}
                    </div>
                  ) : null}
                  <div className="queue-row-actions">
                    {entry.projectId && entry.openable && (
                      <button
                        type="button"
                        data-testid={`queue-open-${entry.id}`}
                        onClick={() => onOpenProject(entry.projectId!)}
                      >
                        打开项目
                      </button>
                    )}
                    {entry.active && (
                      <button type="button" onClick={onShowDetails}>
                        查看详情
                      </button>
                    )}
                    {!entry.active && (filmOf(entry.id)?.clips.length ?? 0) > 0 && (
                      <button
                        type="button"
                        data-testid={`queue-replay-${entry.id}`}
                        onClick={() => setFilm({ entry, open: { kind: 'replay' } })}
                      >
                        成长回放
                      </button>
                    )}
                    {!entry.active && (filmOf(entry.id)?.count ?? 0) > 0 && (
                      <button type="button" onClick={() => setFilm({ entry, open: { kind: 'viewer', at: null } })}>
                        {filmOf(entry.id)!.count} 张截图
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {film && (
          <FilmOverlay
            open={film.open}
            onOpen={open => setFilm(open ? { ...film, open } : null)}
            buildId={film.entry.id}
            projectId={film.entry.projectId}
            gameTitle={film.entry.game || film.entry.brief}
            ended
          />
        )}
      </div>
    </div>
  );
}
