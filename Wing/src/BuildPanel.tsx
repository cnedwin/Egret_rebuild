// SPDX-License-Identifier: Apache-2.0
import { useState, type ReactNode } from 'react';
import {
  FilmLive,
  FilmOverlay,
  StepClipBox,
  StepClipPlayer,
  filmUrl,
  type AskedPicture,
  type FilmOpen,
  type FilmSummary
} from './BuildFilm';

/** A build as the server tells it (`server/build-jobs.mjs`): where it is, how long it has taken and may take. */
export interface BuildSnapshot {
  id: string;
  kind: 'create' | 'edit' | 'guided' | 'brief' | 'looks' | 'heal' | 'import' | 'rewrite' | 'compare';
  kindName: string;
  projectId: string | null;
  /** The page a `brief` build wrote, which the creator reads before their game is begun. */
  briefId: string | null;
  title: string;
  state: 'running' | 'stopping' | 'paused' | 'done' | 'failed' | 'stopped' | 'interrupted' | 'stalled';
  startedAt: number;
  updatedAt: number;
  endedAt: number | null;
  error: string;
  stage: string;
  stageName: string;
  stages: Record<string, number>;
  detail: string;
  milestone: {
    index: number;
    total: number;
    through: number;
    titles: string[];
    /** When each step began, by its number; and what each built step added, as the agent said. */
    begun?: Record<string, number>;
    said?: Record<string, string>;
  } | null;
  remainingMinutes: number | null;
  typical: { minutes: number; count: number } | null;
  agent: string;
  model: string;
  effort: string;
  turn: string;
  turns: number;
  chars: number;
  notes: { at: number; text: string }[];
  plan: { text: string; done: boolean }[] | null;
  shots: { label: string; picture: string | null }[];
  /** Why a paused build waits, and what to do before it goes on. */
  pause?: { cause: string; message: string; at: number } | null;
  /** Whether a build that did not finish can be taken up again from its working folder, and by which build it was. */
  resumable?: boolean;
  resumedBy?: string;
  /** How large the log of the agent's session has grown, in bytes. */
  sessionBytes?: number;
  /** The copy the build works in, as the stage plays it while it is watched; empty otherwise. */
  studioId?: string;
  /** The stage size of a new game being made. */
  stageSize?: { width: number; height: number } | null;
  /** When each of the copy's files was last seen to change, oldest first. */
  draft?: { changes: number[] } | null;
  /** The pictures and clips of the build (`server/build-film.mjs`). */
  film?: FilmSummary | null;
  /** Before the first picture, in how many minutes the first one usually came. */
  firstPicture?: number | null;
}

export interface BuildList {
  running: BuildSnapshot[];
  recent: BuildSnapshot[];
}

/** The states of a build at work, a paused one among them: it holds its project and is shown with its view. */
export const RUNNING_STATES = new Set(['running', 'stopping', 'paused']);

/**
 * 继续这次制作: a paused build goes on where it paused; one that did not finish is taken up from its working folder. The
 * server tells of the build as it goes on (`build-updated`); a build taken up again may run for hours, so the answer
 * is not waited for here. Resolves with what the server said at once when it refused.
 */
export async function resumeBuild(build: BuildSnapshot): Promise<string | null> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  // A resumed project arrives via project-created. The button needs only the receipt.
  if (build.state !== 'paused') headers['x-wing-projection'] = 'receipt';
  const asked = fetch(`/api/builds/${encodeURIComponent(build.id)}/resume`, {
    method: 'POST',
    headers,
    body: '{}'
  }).then(async response => {
    // Finish the response even if it arrives after the panel stops waiting.
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return data.error || '没能继续这次制作';
    }
    if (build.state === 'paused' || response.headers.get('x-wing-projection') === 'receipt') {
      await response.json();
    } else {
      // An older server can return a full project that this panel never reads.
      await response.body?.cancel();
    }
    return null;
  });
  if (build.state === 'paused') return asked;
  return Promise.race([asked, new Promise<null>(resolve => setTimeout(() => resolve(null), 3000))]);
}

/** A size in bytes as the creator reads it: 180 MB. */
function spokenBytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${Math.round(bytes / (1024 * 1024))} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The stages of a build, in order, as the creator reads them. */
const STAGES: [string, string][] = [
  ['prepare', '准备'],
  ['plan', '规划'],
  ['build', '搭建'],
  ['check', '检查与测试'],
  ['playtest', '试玩'],
  ['review', '评审与打磨'],
  ['finish', '完成']
];

/**
 * The stages of the builds that make no game from an idea: the page its creator reads is written, pictures are drawn for
 * it, or an Egret 5 game is brought over.
 */
const PAGE_STAGES: Record<string, [string, string][]> = {
  brief: [
    ['prepare', '准备'],
    ['build', '写说明'],
    ['finish', '完成']
  ],
  looks: [
    ['prepare', '准备'],
    ['build', '画图'],
    ['finish', '完成']
  ],
  // An Egret 5 game on its way into Wing (`server/egret5-import.mjs`).
  import: [
    ['prepare', '准备'],
    ['plan', '看原来的游戏'],
    ['build', '建白鹭 7 工程'],
    ['finish', '完成']
  ],
  rewrite: [
    ['prepare', '准备'],
    ['build', '逐项重写'],
    ['review', '对照原作'],
    ['finish', '完成']
  ],
  compare: [
    ['prepare', '准备'],
    ['review', '对照原作'],
    ['finish', '完成']
  ]
};

/** The stages a kind of build goes through: a change has no plan of its own and no review unless it builds a step. */
function stagesOf(build: BuildSnapshot) {
  if (PAGE_STAGES[build.kind]) return PAGE_STAGES[build.kind];
  if (build.kind === 'guided') return STAGES.filter(([key]) => ['prepare', 'build', 'finish'].includes(key));
  if (build.kind === 'heal') return STAGES.filter(([key]) => ['prepare', 'build', 'check', 'finish'].includes(key));
  if (build.kind === 'edit') {
    return STAGES.filter(([key]) => key !== 'plan' && (key !== 'review' || build.stages.review));
  }
  return STAGES;
}

/** How hard the agent thinks, as AI Center calls it. */
export const EFFORT_NAMES: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
  ultra: '极限'
};

/** Minutes and seconds, as 03:07, or hours too once a run passes an hour. */
export function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** A length of time in the creator's words: 40 分钟, 2 小时 15 分. */
export function spokenMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

/** The stage a build is at, as the creator reads it: the server's word, but for the builds before a game is begun. */
export function stageNameOf({ kind, stage, stageName }: { kind: string; stage: string; stageName: string }) {
  return PAGE_STAGES[kind]?.find(([key]) => key === stage)?.[1] ?? stageName;
}

/** The step of the build the creator reads first: its stage, and for a game built step by step, which step. */
export function buildHeadline(build: BuildSnapshot) {
  const step =
    build.milestone && build.milestone.index > 0 && build.stage !== 'finish'
      ? ` · 第 ${build.milestone.index}/${build.milestone.total} 步`
      : '';
  if (build.state === 'stopping') return '正在停止';
  if (build.state === 'paused') return `已暂停 · ${stageNameOf(build)}${step}`;
  return `${stageNameOf(build)}${step}`;
}

/** After this long without a report, the view says the agent may be thinking at length. */
const QUIET_MS = 60_000;

/**
 * A build while it runs: its stages in order with the current one marked, the steps of its plan, how long it has
 * taken and how long the rest may take, the agent with its model and effort, what the agent reports, the latest
 * playtest's pictures, and a button to stop it. Before the server has told of the build, `fallback` says what began.
 * A paused build says why and what to do, with a button that resumes it (`onResume`, `resumeBuild` by default).
 *
 * A build that keeps a film shows 制作现场, the pictures taken of its game as it is made, each opened in a viewer, and a
 * clip of each built step beside it. `onWatch` plays the copy the build works in on the stage, offered while there is
 * one; `onAsk` sends a picture to the director's desk, offered in the viewer when given.
 */
export function BuildView({
  build,
  now,
  fallback,
  hint,
  testId,
  onStop,
  onResume,
  onWatch,
  onAsk,
  modelName = slug => slug,
  startedAt
}: {
  build: BuildSnapshot | null;
  now: number;
  fallback: string;
  hint?: ReactNode;
  testId: string;
  onStop?: (build: BuildSnapshot) => void;
  onResume?: (build: BuildSnapshot) => void;
  onWatch?: (build: BuildSnapshot) => void;
  onAsk?: (picture: AskedPicture) => void;
  modelName?: (slug: string) => string;
  /** When the request began, for the clock before the server has told of the build. */
  startedAt?: number;
}) {
  const [open, setOpen] = useState<FilmOpen>(null);
  const [playingStep, setPlayingStep] = useState<number | null>(null);
  const [refused, setRefused] = useState('');
  const resume = (target: BuildSnapshot) => {
    setRefused('');
    if (onResume) onResume(target);
    else void resumeBuild(target).then(error => setRefused(error || ''));
  };
  const began = build?.startedAt ?? startedAt ?? now;
  const stages = build ? stagesOf(build) : STAGES.slice(0, 1);
  const currentAt = stages.findIndex(([key]) => key === (build?.stage ?? 'prepare'));
  const plan = build?.plan ?? null;
  const planNext = plan ? plan.findIndex(entry => !entry.done) : -1;
  const steps = build?.milestone;
  const paused = build?.state === 'paused';
  const film = build?.film ?? null;
  const watchable = Boolean(build?.studioId && onWatch && build && RUNNING_STATES.has(build.state));
  const quiet = build && !paused ? now - build.updatedAt > QUIET_MS : false;
  const works = build?.agent
    ? [
        build.agent,
        build.model ? modelName(build.model) : '',
        build.effort ? `思考强度 ${EFFORT_NAMES[build.effort] ?? build.effort}` : '',
        build.turns > 1 ? `第 ${build.turns} 轮` : '',
        build.sessionBytes ? `会话记录 ${spokenBytes(build.sessionBytes)}` : ''
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const timing = build?.remainingMinutes
    ? `剩下的步骤约需 ${spokenMinutes(build.remainingMinutes)}（按已完成步骤的速度），之后还有检查、试玩与评审`
    : build?.typical
      ? `这台电脑上最近 ${build.typical.count} 次${build.kindName}平均用时 ${spokenMinutes(build.typical.minutes)}`
      : '';
  return (
    <div className="agent-run build-view" data-testid={testId} role="status" aria-live="polite">
      <ol className="build-stages" aria-label="构建阶段">
        {stages.map(([key, name], index) => (
          <li
            key={key}
            className={index === currentAt ? 'active' : build?.stages[key] || index < currentAt ? 'done' : ''}
            aria-current={index === currentAt ? 'step' : undefined}
          >
            {name}
            {key === 'build' && steps && steps.index > 0 ? ` ${steps.index}/${steps.total}` : ''}
          </li>
        ))}
      </ol>
      <div className="agent-run-head">
        <span className="agent-progress-dot" />
        <span className="agent-run-detail">{build?.detail || fallback}</span>
        <span className="agent-run-clock" data-testid={`${testId}-clock`} title="已用时间">
          {formatElapsed(now - began)}
        </span>
      </div>
      <div className="agent-run-bar" aria-hidden="true">
        <span />
      </div>
      {paused && build && (
        <div className="build-paused" data-testid={`${testId}-paused`} role="alert">
          <strong>已暂停</strong>
          <p>{build.pause?.message || build.detail}</p>
          {refused && <p className="build-refused">{refused}</p>}
        </div>
      )}
      {timing && (
        <div className="agent-run-meta" data-testid={`${testId}-timing`}>
          {timing}
        </div>
      )}
      {works && (
        <div className="agent-run-meta" data-testid={`${testId}-agent`}>
          {works}
          {build && build.chars > 0 ? ` · 已写 ${build.chars.toLocaleString()} 个字符` : ''}
          {plan ? ` · 已完成 ${plan.filter(entry => entry.done).length}/${plan.length} 项` : ''}
          {quiet ? ' · 一分钟以上没有新动态，AI 可能在长时间思考，这很正常' : ''}
        </div>
      )}
      {build && film && (
        <FilmLive
          film={film}
          buildId={build.id}
          projectId={build.projectId}
          now={now}
          stage={build.stage}
          firstPicture={build.firstPicture ?? null}
          testId={testId}
          onOpen={n => setOpen({ kind: 'viewer', at: n })}
        />
      )}
      {steps && steps.titles.length > 1 && (
        <>
          {film && (
            <div className="film-head">
              <strong>搭建步骤</strong>
              <small>每步完成后录 8 秒试玩</small>
              {film.clips.length > 1 && (
                <button type="button" className="film-link" onClick={() => setOpen({ kind: 'replay' })}>
                  连起来看 ›
                </button>
              )}
            </div>
          )}
          <ol
            className={`build-steps${film ? ' filmed' : ''}`}
            data-testid={`${testId}-steps`}
            aria-label="游戏的搭建步骤"
          >
            {steps.titles.map((title, index) => {
              const number = index + 1;
              const state =
                number < steps.index || (number === steps.index && build?.stage !== 'build')
                  ? 'done'
                  : number === steps.index
                    ? 'active'
                    : number > steps.through
                      ? 'later'
                      : '';
              const clip = film?.clips.find(entry => entry.step === number) ?? null;
              const begun = steps.begun?.[number];
              const next = steps.begun?.[number + 1];
              const minutes =
                state === 'done'
                  ? begun && next
                    ? Math.max(1, Math.round((next - begun) / 60000))
                    : clip?.minutes || 0
                  : 0;
              return (
                <li key={`${index}-${title}`} className={state}>
                  <div className="build-step-row">
                    <span className="agent-run-mark">{state === 'done' ? '✓' : state === 'active' ? '●' : '○'}</span>
                    {film && build && (
                      <StepClipBox
                        clip={clip}
                        buildId={build.id}
                        projectId={build.projectId}
                        state={state}
                        playing={playingStep === number}
                        onPlay={() => setPlayingStep(playing => (playing === number ? null : number))}
                      />
                    )}
                    <span className="build-step-title">
                      {title}
                      {state === 'later' ? '（之后点「搭建这一步」来做）' : ''}
                    </span>
                    {film && (
                      <span className="build-step-time">
                        {state === 'active' ? '进行中' : minutes ? `${minutes} 分` : ''}
                      </span>
                    )}
                  </div>
                  {clip && build && playingStep === number && (
                    <StepClipPlayer clip={clip} buildId={build.id} projectId={build.projectId} />
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {plan && (
        <ol className="agent-run-plan" data-testid={`${testId}-plan`}>
          {plan.map((entry, index) => (
            <li key={`${index}-${entry.text}`} className={entry.done ? 'done' : index === planNext ? 'active' : ''}>
              <span className="agent-run-mark">{entry.done ? '✓' : index === planNext ? '●' : '○'}</span>
              <span>{entry.text}</span>
            </li>
          ))}
        </ol>
      )}
      {build && build.notes.length > 0 && (
        <ul className="agent-run-log" data-testid={`${testId}-log`}>
          {build.notes.map((note, index) => (
            <li key={`${note.at}-${note.text}`} className={index === build.notes.length - 1 ? 'active' : 'done'}>
              <time>{formatElapsed(note.at - began)}</time>
              <span className="agent-run-mark">{index === build.notes.length - 1 ? '●' : '✓'}</span>
              <span>{note.text}</span>
            </li>
          ))}
        </ul>
      )}
      {build && !film && build.shots.length > 0 && (
        <div className="agent-run-shots" data-testid={`${testId}-shots`}>
          {build.shots.map((shot, index) =>
            shot.picture ? (
              <figure key={index}>
                <img src={shot.picture} alt={`试玩截图：${shot.label}`} />
                <figcaption>{shot.label}</figcaption>
              </figure>
            ) : (
              <div key={index} className="agent-run-systems">
                {shot.label}
              </div>
            )
          )}
        </div>
      )}
      {(hint || (build && onStop) || paused || watchable) && (
        <div className="build-foot">
          {hint && <div className="agent-run-hint">{hint}</div>}
          {build && watchable && onWatch && (
            <button
              type="button"
              data-testid={`${testId}-watch`}
              title="在舞台上玩 AI 正在做的这一版；不打扰 AI，随时可以切回当前版本"
              onClick={() => onWatch(build)}
            >
              到舞台上玩制作中的版本
            </button>
          )}
          {build && paused && (
            <button type="button" className="primary" data-testid={`${testId}-resume`} onClick={() => resume(build)}>
              继续这次制作
            </button>
          )}
          {build && onStop && RUNNING_STATES.has(build.state) && (
            <button
              type="button"
              data-testid={`${testId}-stop`}
              disabled={build.state === 'stopping'}
              onClick={() => onStop(build)}
            >
              {build.state === 'stopping' ? '正在停止…' : '停止'}
            </button>
          )}
        </div>
      )}
      {build && film && (
        <FilmOverlay
          open={open}
          onOpen={setOpen}
          buildId={build.id}
          projectId={build.projectId}
          gameTitle={build.title}
          refresh={`${film.count}|${film.clips.length}`}
          ended={!RUNNING_STATES.has(build.state)}
          onAsk={onAsk}
        />
      )}
    </div>
  );
}

/**
 * The topbar's sign of the builds under way: how many, and where the first one is. With none under way, a build that
 * did not finish and can be taken up again (`resumable`) is told, so that its 继续这次制作 can be reached.
 */
export function BuildsChip({
  running,
  resumable = [],
  now,
  onOpen
}: {
  running: BuildSnapshot[];
  resumable?: BuildSnapshot[];
  now: number;
  onOpen: () => void;
}) {
  if (!running.length && resumable.length) {
    return (
      <button
        type="button"
        className="builds-chip"
        data-testid="builds-chip-resumable"
        onClick={onOpen}
        title="有没做完的制作可以接着做"
      >
        <span className="builds-chip-short">继续</span>
        <span className="builds-chip-text">
          {resumable.length > 1 ? `${resumable.length} 次制作可以继续` : '有一次制作可以继续'}
        </span>
      </button>
    );
  }
  if (!running.length) return null;
  const first = running[0];
  // The newest picture of the build's game, beside where it is.
  const latest = first.film?.recent.at(-1);
  return (
    <button type="button" className="builds-chip" data-testid="builds-chip" onClick={onOpen} title="查看正在进行的构建">
      {latest && (
        <img
          className="builds-chip-thumb"
          data-testid="builds-chip-thumb"
          src={filmUrl(first.id, latest.thumb, first.projectId)}
          alt=""
        />
      )}
      <span className="agent-progress-dot" aria-hidden="true" />
      <span className="builds-chip-short">构建</span>
      <span className="builds-chip-text">
        {running.length > 1 ? `${running.length} 个构建 · ` : ''}
        {buildHeadline(first)}
      </span>
      <span className="builds-chip-clock">{formatElapsed(now - first.startedAt)}</span>
    </button>
  );
}

const ENDED: Record<string, string> = {
  done: '完成',
  failed: '失败',
  stopped: '已停止',
  interrupted: '中断',
  stalled: '卡住'
};

/**
 * Every build Wing knows of: those under way, each with its whole view and its stop button, and those that ended,
 * with how they ended, how long they took and the game they made or changed. A new game's build that did not finish
 * and left its working folder offers 继续这次制作 (`onResume`, `resumeBuild` by default). A build that left a film
 * offers its growth replay and its pictures.
 */
export function BuildsList({
  builds,
  now,
  onStop,
  onResume,
  onWatch,
  onAsk,
  onOpenProject,
  projectTitle,
  modelName
}: {
  builds: BuildList;
  now: number;
  onStop: (build: BuildSnapshot) => void;
  onResume?: (build: BuildSnapshot) => void;
  onWatch?: (build: BuildSnapshot) => void;
  onAsk?: (picture: AskedPicture, projectId: string | null) => void;
  onOpenProject: (projectId: string) => void;
  projectTitle: (projectId: string) => string | null;
  modelName?: (slug: string) => string;
}) {
  // The film of a finished build open over the page.
  const [filmOf, setFilmOf] = useState<{ build: BuildSnapshot; open: FilmOpen } | null>(null);
  const [refused, setRefused] = useState<Record<string, string>>({});
  const resume = (build: BuildSnapshot) => {
    if (onResume) {
      onResume(build);
      return;
    }
    setRefused(current => ({ ...current, [build.id]: '' }));
    void resumeBuild(build).then(error => {
      if (error) setRefused(current => ({ ...current, [build.id]: error }));
    });
  };
  return (
    <div className="builds-list" data-testid="builds-list">
      {builds.running.length === 0 && <p className="builds-empty">现在没有正在进行的构建。</p>}
      {builds.running.map(build => (
        <section key={build.id} className="builds-item">
          <header>
            <strong>
              {build.kindName}：{build.title || projectTitle(build.projectId || '') || '未命名'}
            </strong>
            {build.projectId && projectTitle(build.projectId) && (
              <button type="button" onClick={() => onOpenProject(build.projectId!)}>
                打开项目
              </button>
            )}
          </header>
          <BuildView
            build={build}
            now={now}
            fallback="正在准备…"
            testId={`build-${build.id}`}
            onStop={onStop}
            onResume={onResume}
            onWatch={onWatch}
            onAsk={onAsk && build.projectId ? picture => onAsk(picture, build.projectId) : undefined}
            modelName={modelName}
          />
        </section>
      ))}
      {builds.recent.length > 0 && (
        <>
          <h3 className="builds-heading">最近的构建</h3>
          <ul className="builds-recent">
            {builds.recent.slice(0, 12).map(build => (
              <li key={build.id} className={`ended-${build.state}`} data-testid={`build-recent-${build.id}`}>
                <span className="builds-recent-state">{ENDED[build.state] ?? build.state}</span>
                <span className="builds-recent-title">
                  {build.kindName}：{build.title || projectTitle(build.projectId || '') || '未命名'}
                  {build.error ? <small>{build.error}</small> : null}
                  {refused[build.id] ? <small className="build-refused">{refused[build.id]}</small> : null}
                </span>
                <span className="builds-recent-time">
                  {build.endedAt
                    ? build.endedAt - build.startedAt < 60_000
                      ? '不到 1 分钟'
                      : spokenMinutes(Math.round((build.endedAt - build.startedAt) / 60000))
                    : ''}
                </span>
                {build.film && build.film.clips.length > 0 && (
                  <button
                    type="button"
                    data-testid={`build-recent-${build.id}-replay`}
                    title="每一步完成时录下的试玩，连起来看"
                    onClick={() => setFilmOf({ build, open: { kind: 'replay' } })}
                  >
                    成长回放
                  </button>
                )}
                {build.film && build.film.count > 0 && (
                  <button
                    type="button"
                    data-testid={`build-recent-${build.id}-pictures`}
                    title="制作过程中截下的图"
                    onClick={() => setFilmOf({ build, open: { kind: 'viewer', at: null } })}
                  >
                    {build.film.count} 张截图
                  </button>
                )}
                {build.state === 'done' && build.projectId && projectTitle(build.projectId) && (
                  <button type="button" onClick={() => onOpenProject(build.projectId!)}>
                    打开
                  </button>
                )}
                {build.resumable && (
                  <button
                    type="button"
                    data-testid={`build-recent-${build.id}-resume`}
                    title="把已经做好的部分建成游戏，再接着做还没做完的步骤"
                    onClick={() => resume(build)}
                  >
                    继续这次制作
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {filmOf && (
        <FilmOverlay
          open={filmOf.open}
          onOpen={open => setFilmOf(open ? { ...filmOf, open } : null)}
          buildId={filmOf.build.id}
          projectId={filmOf.build.projectId}
          gameTitle={projectTitle(filmOf.build.projectId || '') || filmOf.build.title}
          ended
          onAsk={onAsk && filmOf.build.projectId ? picture => onAsk(picture, filmOf.build.projectId) : undefined}
        />
      )}
    </div>
  );
}
