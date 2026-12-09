// SPDX-License-Identifier: Apache-2.0
/**
 * What the creator sees of a build as it is made and after (`server/build-film.mjs`): the pictures taken of the game
 * while the agent works (制作现场), each opened in a viewer that pages through them all, a clip of the game playing
 * itself after each step, and the clips in order as the build's growth replay (成长回放), which can be saved as a video.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A picture of the film: when it came, the step under way, what the agent was doing, its files and size. */
export interface FilmPicture {
  n: number;
  at: number;
  step: number;
  caption: string;
  source: 'agent' | 'playtest';
  full: string;
  thumb: string;
  width: number;
  height: number;
}

/** A step's clip: its title, what it added, how long the step took, how long the clip plays and where its game starts. */
export interface FilmClip {
  step: number;
  at: number;
  title: string;
  said: string;
  minutes: number;
  seconds: number;
  start: number;
  file: string;
  poster: string;
  width?: number;
  height?: number;
}

/** What a build's snapshot tells of its film: how many pictures, the latest of them, and every clip. */
export interface FilmSummary {
  count: number;
  firstAt: number | null;
  recent: FilmPicture[];
  clips: FilmClip[];
  seconds: number;
}

/** A build's whole film, as the viewer and the replay read it. */
export interface WholeFilm {
  buildId: string;
  projectId: string | null;
  build: { id?: string; kind?: string; title?: string; startedAt?: number; endedAt?: number; state?: string };
  titles: Record<string, string>;
  firstAt: number | null;
  pictures: FilmPicture[];
  clips: FilmClip[];
}

/** A picture the creator sends to the director's desk, for the AI to see with their next request. */
export interface AskedPicture {
  url: string;
  name: string;
  step: number;
  caption: string;
}

/** Where a file of a build's film is served; a build Wing no longer remembers is found in its game. */
export function filmUrl(buildId: string, rel: string, projectId?: string | null) {
  return `/api/builds/${encodeURIComponent(buildId)}/film/${rel}${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`;
}

/** How long ago, as the creator reads it: 刚刚, 5 分钟, 2 小时. */
export function agoText(at: number, now: number) {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return '刚刚';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 && hours < 10 ? `${hours} 小时 ${minutes % 60} 分` : `${hours} 小时`;
}

/** A time of day as the creator reads it: 下午 3:41. */
export function clockText(at: number) {
  return new Date(at).toLocaleTimeString('zh-CN', { hour: 'numeric', minute: '2-digit', hour12: true });
}

/** A clip's length, as a player shows it: 0:08. */
export function clipLength(seconds: number) {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A length of time in the creator's words: 1 分 20 秒, 3 小时 32 分. */
function spokenLength(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 && minutes < 10 ? `${minutes} 分 ${seconds % 60} 秒` : `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分` : `${hours} 小时`;
}

/** Whether the creator asked their system for less motion: then nothing slides, fades or plays by itself. */
export function prefersLessMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** The films of builds that ended, read once: they do not change. */
const endedFilms = new Map<string, WholeFilm | null>();

/**
 * A build's whole film, read from the server, and read again when `refresh` changes while the build runs. A film that
 * is not there reads as null.
 */
export function useWholeFilm(buildId: string | null, projectId: string | null, refresh: unknown = 0, ended = false) {
  const key = `${buildId}|${projectId || ''}`;
  const [film, setFilm] = useState<WholeFilm | null | undefined>(() => (ended ? endedFilms.get(key) : undefined));
  useEffect(() => {
    if (!buildId) return;
    if (ended && endedFilms.has(key)) {
      setFilm(endedFilms.get(key));
      return;
    }
    let live = true;
    let retry = 0;
    const read = (tries: number) =>
      fetch(
        `/api/builds/${encodeURIComponent(buildId)}/film${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`,
        { cache: 'no-store' }
      )
        .then(res => (res.ok ? res.json() : null))
        .catch(() => null)
        .then((found: WholeFilm | null) => {
          if (!live) return;
          // A film that has just ended may be on its way into its game: it is asked for once more a moment later.
          if (!found && ended && tries > 0) {
            retry = window.setTimeout(() => void read(tries - 1), 2500);
            return;
          }
          if (ended && found) endedFilms.set(key, found);
          setFilm(found);
        });
    void read(1);
    return () => {
      live = false;
      window.clearTimeout(retry);
    };
  }, [key, refresh, ended]);
  return film;
}

/** Calls `fn(event)` for each key pressed while mounted. */
function useKeys(fn: (event: KeyboardEvent) => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => latest.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}

/** What of a build's film is open over the page: the viewer of its pictures, at one or at all, or its growth replay. */
export type FilmOpen = { kind: 'viewer'; at: number | null } | { kind: 'replay'; step?: number } | null;

/**
 * The viewer or the replay of a build's film, over the whole page. `gameTitle` names the game in the replay's heading;
 * `onAsk` sends a picture to the director's desk, offered only when given.
 */
export function FilmOverlay({
  open,
  onOpen,
  buildId,
  projectId,
  gameTitle,
  refresh,
  ended,
  onAsk
}: {
  open: FilmOpen;
  onOpen: (next: FilmOpen) => void;
  buildId: string;
  projectId: string | null;
  gameTitle?: string;
  refresh?: unknown;
  ended?: boolean;
  onAsk?: (picture: AskedPicture) => void;
}) {
  if (!open) return null;
  return createPortal(
    open.kind === 'viewer' ? (
      <FilmViewer
        buildId={buildId}
        projectId={projectId}
        at={open.at}
        refresh={refresh}
        ended={ended}
        onClose={() => onOpen(null)}
        onAsk={onAsk}
      />
    ) : (
      <GrowthReplay
        buildId={buildId}
        projectId={projectId}
        gameTitle={gameTitle}
        step={open.step}
        ended={ended}
        refresh={refresh}
        onClose={() => onOpen(null)}
        onBrowse={() => onOpen({ kind: 'viewer', at: null })}
      />
    ),
    document.body
  );
}

/**
 * 制作现场 of a running build: the newest picture large, with when it came, the step and what the agent was doing; then
 * the latest few, newest first, a line between two steps; and the way to every picture. Before the first picture, when
 * it usually comes. `onOpen(n)` opens the viewer at picture `n`, or at all of them with null.
 */
export function FilmLive({
  film,
  buildId,
  projectId,
  now,
  stage,
  firstPicture,
  testId,
  onOpen
}: {
  film: FilmSummary;
  buildId: string;
  projectId: string | null;
  now: number;
  stage: string;
  firstPicture: number | null;
  testId: string;
  onOpen: (n: number | null) => void;
}) {
  const recent = film.recent;
  const latest = recent.at(-1) ?? null;
  const pace =
    film.count >= 3 && film.firstAt && latest
      ? Math.max(1, Math.round((latest.at - film.firstAt) / (film.count - 1) / 60000))
      : 0;
  const stepLine = (step: number) => (step ? `第 ${step} 步` : '');
  const newestFirst = [...recent].reverse();
  return (
    <section className="film-live" data-testid={`${testId}-film`} aria-label="制作现场">
      <div className="film-head">
        <strong>制作现场</strong>
        {film.count > 0 && (
          <small>
            {film.count} 张{pace ? ` · 平均 ${pace} 分钟一张` : ''}
          </small>
        )}
        {film.count > 0 && (
          <button type="button" className="film-link" data-testid={`${testId}-film-all`} onClick={() => onOpen(null)}>
            全部 {film.count} 张 ›
          </button>
        )}
      </div>
      {latest ? (
        <>
          <button
            type="button"
            className="film-latest"
            data-testid={`${testId}-film-latest`}
            onClick={() => onOpen(latest.n)}
            title="放大看这张"
          >
            <img key={latest.n} src={filmUrl(buildId, latest.full, projectId)} alt={latest.caption || '制作中的画面'} />
            {now - latest.at < 90_000 && <span className="film-new">新</span>}
            <span className="film-caption">
              <em>{agoText(latest.at, now) === '刚刚' ? '刚刚' : `${agoText(latest.at, now)}前`}</em>
              {[stepLine(latest.step), latest.caption].filter(Boolean).map(part => ` · ${part}`)}
            </span>
          </button>
          {newestFirst.length > 1 && (
            <div className="film-strip" role="list" aria-label="最近的截图" data-testid={`${testId}-film-strip`}>
              {newestFirst.flatMap((picture, index) => {
                const older = newestFirst[index + 1];
                return [
                  <button
                    type="button"
                    role="listitem"
                    key={picture.n}
                    className={`film-thumb${picture.n === latest.n ? ' on' : ''}`}
                    onClick={() => onOpen(picture.n)}
                    title={picture.caption}
                  >
                    <img src={filmUrl(buildId, picture.thumb, projectId)} alt="" loading="lazy" decoding="async" />
                    <span>{agoText(picture.at, now)}</span>
                  </button>,
                  older && older.step !== picture.step && older.step ? (
                    <span key={`step-${picture.n}`} className="film-divider" aria-hidden="true">
                      <span>第 {older.step} 步</span>
                    </span>
                  ) : null
                ];
              })}
            </div>
          )}
        </>
      ) : (
        <p className="film-empty" data-testid={`${testId}-film-empty`}>
          {firstPicture
            ? `AI 检查画面时截下的图会出现在这里，配上它那一刻在做什么。这台电脑上，第一张通常在开始后约 ${firstPicture} 分钟出现。`
            : stage === 'prepare' || stage === 'plan'
              ? 'AI 正在读资料、定计划。开始搭建后，它每截一张图检查画面，这里就多一张，通常在搭建开始后几分钟内出现第一张。'
              : 'AI 检查画面时截下的图会出现在这里，配上它那一刻在做什么；每完成一步，Wing 试玩时的截图也会出现。'}
        </p>
      )}
    </section>
  );
}

/**
 * The poster of a step's clip in the list of steps, with ▶ and its length, or what the step's place holds before it has
 * one. Clicking a poster plays the clip under the step (`StepClipPlayer`).
 */
export function StepClipBox({
  clip,
  buildId,
  projectId,
  state,
  playing,
  onPlay
}: {
  clip: FilmClip | null;
  buildId: string;
  projectId: string | null;
  state: string;
  playing: boolean;
  onPlay: () => void;
}) {
  if (clip) {
    return (
      <button
        type="button"
        className={`step-clip${playing ? ' on' : ''}`}
        onClick={onPlay}
        title={playing ? '收起这段试玩' : '播放这一步完成时录下的试玩'}
        aria-pressed={playing}
      >
        {clip.poster ? <img src={filmUrl(buildId, clip.poster, projectId)} alt="" loading="lazy" /> : null}
        <i aria-hidden="true">{playing ? '■' : '▶'}</i>
        <b>{clipLength(clip.seconds)}</b>
      </button>
    );
  }
  return (
    <span className={`step-clip waiting${state === 'later' ? ' later' : ''}`} aria-hidden={state !== 'active'}>
      {state === 'active' ? '完成后录' : ''}
    </span>
  );
}

/** Plays one step's clip from where its game starts, for as long as it lasts; it stops at its end. */
export function StepClipPlayer({
  clip,
  buildId,
  projectId
}: {
  clip: FilmClip;
  buildId: string;
  projectId: string | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  return (
    <div className="step-clip-player">
      <video
        ref={video}
        src={filmUrl(buildId, clip.file, projectId)}
        poster={clip.poster ? filmUrl(buildId, clip.poster, projectId) : undefined}
        controls
        muted
        playsInline
        autoPlay={!prefersLessMotion()}
        onLoadedMetadata={event => {
          if (clip.start) event.currentTarget.currentTime = clip.start;
        }}
        onTimeUpdate={event => {
          if (event.currentTarget.currentTime >= clip.start + clip.seconds) event.currentTarget.pause();
        }}
      />
      {clip.said && <p>{clip.said}</p>}
    </div>
  );
}

/**
 * Every picture of a build's film. With `at` (a picture's number) it shows that picture large, with ← and → to the
 * others, its step, time and what the agent was doing, 打开原图 and, when `onAsk` is given, 发到对话里让 AI 看;
 * without, a grid of all of them by step. Esc closes it.
 */
export function FilmViewer({
  buildId,
  projectId,
  at,
  refresh,
  ended,
  onClose,
  onAsk
}: {
  buildId: string;
  projectId: string | null;
  at: number | null;
  refresh?: unknown;
  ended?: boolean;
  onClose: () => void;
  onAsk?: (picture: AskedPicture) => void;
}) {
  const film = useWholeFilm(buildId, projectId, refresh, ended);
  const pictures = film?.pictures ?? [];
  const [shown, setShown] = useState<number | null>(at);
  const index = shown === null ? -1 : pictures.findIndex(picture => picture.n === shown);
  const picture = index >= 0 ? pictures[index] : null;
  const [sent, setSent] = useState<number | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
  }, []);
  useKeys(event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (picture && at === null) setShown(null);
      else onClose();
    } else if (picture && event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      setShown(pictures[index - 1].n);
    } else if (picture && event.key === 'ArrowRight' && index < pictures.length - 1) {
      event.preventDefault();
      setShown(pictures[index + 1].n);
    }
  });
  const titleOf = (step: number) => (step ? film?.titles?.[step] || '' : '');
  const steps = useMemo(() => {
    const groups: { step: number; pictures: FilmPicture[] }[] = [];
    for (const one of pictures) {
      const last = groups.at(-1);
      if (last && last.step === one.step) last.pictures.push(one);
      else groups.push({ step: one.step, pictures: [one] });
    }
    return groups;
  }, [pictures]);
  return (
    <div className="film-overlay" role="dialog" aria-modal="true" aria-label="制作现场" onClick={onClose}>
      <div className="film-card" data-testid="film-viewer" onClick={event => event.stopPropagation()}>
        <header className="film-card-head">
          <strong>制作现场</strong>
          <small>
            {film === undefined
              ? '正在读取…'
              : picture
                ? `第 ${index + 1} / ${pictures.length} 张`
                : `${pictures.length} 张截图，按 AI 截下的先后`}
          </small>
          {picture && at === null && (
            <button type="button" onClick={() => setShown(null)}>
              全部
            </button>
          )}
          <button type="button" ref={close} aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </header>
        {film === null && <p className="film-empty">这次构建的截图已经不在了。</p>}
        {picture ? (
          <>
            <div className="film-stage">
              <img src={filmUrl(buildId, picture.full, projectId)} alt={picture.caption || '制作中的画面'} />
              <button
                type="button"
                className="film-page prev"
                aria-label="上一张"
                disabled={index <= 0}
                onClick={() => setShown(pictures[index - 1].n)}
              >
                ‹
              </button>
              <button
                type="button"
                className="film-page next"
                aria-label="下一张"
                disabled={index >= pictures.length - 1}
                onClick={() => setShown(pictures[index + 1].n)}
              >
                ›
              </button>
            </div>
            <div className="film-facts" data-testid="film-viewer-facts">
              <div>
                <strong>
                  {picture.step
                    ? `第 ${picture.step} 步${titleOf(picture.step) ? ` · ${titleOf(picture.step)}` : ''}`
                    : '这次构建'}
                </strong>
                <span>
                  第 {index + 1} / {pictures.length} 张
                </span>
              </div>
              <p>
                {clockText(picture.at)}
                {picture.caption ? ` · ${picture.caption}` : ''}
              </p>
            </div>
            <div className="film-actions">
              <a
                href={filmUrl(buildId, picture.full, projectId)}
                target="_blank"
                rel="noreferrer"
                className="film-button"
              >
                打开原图
              </a>
              {onAsk && (
                <button
                  type="button"
                  className="film-button"
                  data-testid="film-ask"
                  onClick={() => {
                    onAsk({
                      url: filmUrl(buildId, picture.full, projectId),
                      name: `制作现场-第${picture.step || 0}步-${picture.n}${picture.full.slice(picture.full.lastIndexOf('.'))}`,
                      step: picture.step,
                      caption: picture.caption
                    });
                    setSent(picture.n);
                  }}
                >
                  {sent === picture.n ? '已放进导播台' : '发到对话里让 AI 看'}
                </button>
              )}
              <span className="film-hint">← → 翻页 · Esc 关闭</span>
            </div>
          </>
        ) : (
          <div className="film-grid" data-testid="film-grid">
            {steps.map(group => (
              <section key={`${group.step}-${group.pictures[0].n}`}>
                <h4>
                  {group.step
                    ? `第 ${group.step} 步${titleOf(group.step) ? ` · ${titleOf(group.step)}` : ''}`
                    : '这次构建'}
                  <small>{group.pictures.length} 张</small>
                </h4>
                <div>
                  {group.pictures.map(one => (
                    <button type="button" key={one.n} onClick={() => setShown(one.n)} title={one.caption}>
                      <img src={filmUrl(buildId, one.thumb, projectId)} alt="" loading="lazy" decoding="async" />
                      <span>{clockText(one.at)}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The kinds of WebM a browser records, best first. */
function webmType() {
  if (typeof MediaRecorder === 'undefined') return '';
  return (
    ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type =>
      MediaRecorder.isTypeSupported(type)
    ) || ''
  );
}

/** Draws text with a shadow so that it reads over any picture. */
function shadowedText(context: CanvasRenderingContext2D, text: string, x: number, y: number) {
  context.fillStyle = 'rgba(11, 20, 27, 0.9)';
  context.fillText(text, x + 1, y + 1);
  context.fillStyle = '#f2f7f7';
  context.fillText(text, x, y);
}

/**
 * Plays the clips of a film one after another into a canvas, with the story bar and each step's title, and records the
 * canvas as a WebM in the browser (`MediaRecorder`). Resolves with the video; `onProgress(done, of)` hears of each clip.
 */
async function recordReplay(
  clips: FilmClip[],
  {
    buildId,
    projectId,
    onProgress,
    stopped
  }: {
    buildId: string;
    projectId: string | null;
    onProgress: (done: number, of: number) => void;
    stopped: () => boolean;
  }
) {
  const type = webmType();
  if (!type) throw new Error('这个浏览器不能录制 WebM 视频');
  const width = clips[0].width && clips[0].height ? clips[0].width : 960;
  const height = clips[0].width && clips[0].height ? clips[0].height! : 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 2_500_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => {
    if (event.data.size) chunks.push(event.data);
  };
  const done = new Promise<void>(resolve => {
    recorder.onstop = () => resolve();
  });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  recorder.start(1000);
  const unit = Math.max(1, height / 540);
  try {
    for (let index = 0; index < clips.length && !stopped(); index++) {
      const clip = clips[index];
      onProgress(index, clips.length);
      video.src = filmUrl(buildId, clip.file, projectId);
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error(`第 ${clip.step} 步的片段读不出来`));
      });
      if (clip.start) {
        video.currentTime = clip.start;
        await new Promise<void>(resolve => {
          video.onseeked = () => resolve();
        });
      }
      await video.play();
      await new Promise<void>(resolve => {
        const frame = () => {
          const played = video.currentTime - clip.start;
          if (stopped() || video.ended || played >= clip.seconds) {
            video.pause();
            resolve();
            return;
          }
          context.fillStyle = '#0b141b';
          context.fillRect(0, 0, width, height);
          const scale = Math.min(width / (video.videoWidth || width), height / (video.videoHeight || height));
          const w = (video.videoWidth || width) * scale;
          const h = (video.videoHeight || height) * scale;
          context.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
          // The story bar: one segment a step, the steps before full, this one as far as it has played.
          const gap = 4 * unit;
          const segment = (width - 24 * unit - gap * (clips.length - 1)) / clips.length;
          for (let at = 0; at < clips.length; at++) {
            const x = 12 * unit + at * (segment + gap);
            context.fillStyle = 'rgba(242, 247, 247, 0.28)';
            context.fillRect(x, 10 * unit, segment, 4 * unit);
            const share = at < index ? 1 : at === index ? Math.min(1, Math.max(0, played / clip.seconds)) : 0;
            context.fillStyle = '#65dcd1';
            context.fillRect(x, 10 * unit, segment * share, 4 * unit);
          }
          // The step's title for its first seconds.
          if (played < 3.2) {
            context.globalAlpha = played > 2.6 ? Math.max(0, (3.2 - played) / 0.6) : 1;
            context.fillStyle = 'rgba(11, 20, 27, 0.78)';
            context.fillRect(16 * unit, height - 92 * unit, Math.min(width - 32 * unit, 620 * unit), 72 * unit);
            context.font = `700 ${24 * unit}px "Microsoft YaHei UI", "PingFang SC", sans-serif`;
            shadowedText(context, `第 ${clip.step || 1} 步 · ${clip.title}`, 30 * unit, height - 56 * unit);
            context.font = `${15 * unit}px "Microsoft YaHei UI", "PingFang SC", sans-serif`;
            shadowedText(
              context,
              [clip.minutes ? `用时 ${clip.minutes} 分` : '', clip.said].filter(Boolean).join(' · ').slice(0, 60),
              30 * unit,
              height - 30 * unit
            );
            context.globalAlpha = 1;
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }
  } finally {
    recorder.stop();
    await done;
    video.removeAttribute('src');
  }
  onProgress(clips.length, clips.length);
  return new Blob(chunks, { type: 'video/webm' });
}

/**
 * The growth replay of a build: each step's clip in order, as a story, each opening with its step, title, the minutes
 * it took and what it added; a bar of segments, ‹ 上一步, 暂停, 下一步 ›, the row of posters, the way to the build's
 * pictures and 保存视频, which records the replay in the browser. With less motion asked for, it waits to be played.
 */
export function GrowthReplay({
  buildId,
  projectId,
  gameTitle,
  step,
  refresh,
  ended,
  onClose,
  onBrowse
}: {
  buildId: string;
  projectId: string | null;
  gameTitle?: string;
  step?: number;
  refresh?: unknown;
  ended?: boolean;
  onClose: () => void;
  onBrowse: () => void;
}) {
  const film = useWholeFilm(buildId, projectId, refresh, ended);
  const clips = film?.clips ?? [];
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersLessMotion());
  const [played, setPlayed] = useState(0);
  const [saving, setSaving] = useState<{ done: number; of: number } | null>(null);
  const [saveError, setSaveError] = useState('');
  const stopSaving = useRef(false);
  const video = useRef<HTMLVideoElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    return () => {
      stopSaving.current = true;
    };
  }, []);
  useEffect(() => {
    if (step !== undefined && clips.length)
      setAt(
        Math.max(
          0,
          clips.findIndex(clip => clip.step === step)
        )
      );
  }, [step, clips.length]);
  const clip = clips[at] ?? null;
  const go = useCallback(
    (next: number) => {
      setPlayed(0);
      setAt(Math.max(0, Math.min(clips.length - 1, next)));
    },
    [clips.length]
  );
  useEffect(() => {
    const element = video.current;
    if (!element || !clip) return;
    if (playing) element.play().catch(() => {});
    else element.pause();
  }, [playing, clip]);
  useKeys(event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowLeft') go(at - 1);
    else if (event.key === 'ArrowRight') go(at + 1);
  });
  const total = clips.reduce((sum, one) => sum + one.seconds, 0);
  const startedAt = film?.build?.startedAt;
  const endedAt = film?.build?.endedAt ?? clips.at(-1)?.at;
  const title = gameTitle || film?.build?.title || '这款游戏';
  const save = async () => {
    setSaveError('');
    stopSaving.current = false;
    setPlaying(false);
    setSaving({ done: 0, of: clips.length });
    try {
      const blob = await recordReplay(clips, {
        buildId,
        projectId,
        onProgress: (done, of) => setSaving({ done, of }),
        stopped: () => stopSaving.current
      });
      if (stopSaving.current) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${title}-成长回放.webm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '没能保存视频');
    } finally {
      setSaving(null);
    }
  };
  return (
    <div className="film-overlay" role="dialog" aria-modal="true" aria-label="成长回放" onClick={onClose}>
      <div className="film-card replay" data-testid="growth-replay" onClick={event => event.stopPropagation()}>
        <header className="film-card-head">
          <strong>《{title}》是怎么做出来的</strong>
          <small>
            {[
              clips.length ? `${clips.length} 段` : '',
              startedAt && endedAt ? `做了 ${spokenLength(endedAt - startedAt)}` : '',
              total ? `回放 ${spokenLength(total * 1000)}` : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {clips.length > 0 && typeof MediaRecorder !== 'undefined' && (
            <button
              type="button"
              data-testid="replay-save"
              disabled={Boolean(saving)}
              onClick={() => void save()}
              title="在浏览器里把整段回放录成一个 WebM 视频，大约要播放一遍的时间"
            >
              {saving ? `正在录制 ${Math.min(saving.done + 1, saving.of)}/${saving.of}…` : '保存视频'}
            </button>
          )}
          {saving && (
            <button type="button" onClick={() => (stopSaving.current = true)}>
              取消
            </button>
          )}
          <button type="button" ref={close} aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </header>
        {saveError && <p className="film-error">{saveError}</p>}
        {film === undefined && <p className="film-empty">正在读取…</p>}
        {film !== undefined && !clips.length && (
          <p className="film-empty">这次构建没有录下片段：每一步完成后，Wing 试玩时才会录一段。</p>
        )}
        {clip && (
          <>
            <div className="replay-bar" role="tablist" aria-label="每一步的片段">
              {clips.map((one, index) => (
                <button
                  type="button"
                  role="tab"
                  key={one.step}
                  aria-selected={index === at}
                  aria-label={`第 ${one.step || index + 1} 步：${one.title}`}
                  onClick={() => go(index)}
                >
                  <span style={{ width: `${index < at ? 100 : index === at ? Math.round(played * 100) : 0}%` }} />
                </button>
              ))}
            </div>
            <div className="film-stage replay-stage">
              <video
                key={clip.file}
                ref={video}
                src={filmUrl(buildId, clip.file, projectId)}
                poster={clip.poster ? filmUrl(buildId, clip.poster, projectId) : undefined}
                muted
                playsInline
                onLoadedMetadata={event => {
                  if (clip.start) event.currentTarget.currentTime = clip.start;
                  if (playing) event.currentTarget.play().catch(() => {});
                }}
                onTimeUpdate={event => {
                  const share = (event.currentTarget.currentTime - clip.start) / clip.seconds;
                  setPlayed(Math.max(0, Math.min(1, share)));
                  if (share >= 1) {
                    if (at < clips.length - 1) go(at + 1);
                    else {
                      event.currentTarget.pause();
                      setPlaying(false);
                    }
                  }
                }}
                onEnded={() => (at < clips.length - 1 ? go(at + 1) : setPlaying(false))}
                onError={() => {
                  if (at < clips.length - 1) window.setTimeout(() => go(at + 1), 600);
                }}
              />
              <div className="replay-title" data-testid="replay-title">
                <strong>
                  第 {clip.step || at + 1} 步 · {clip.title}
                </strong>
                <span>{[clip.minutes ? `用时 ${clip.minutes} 分` : '', clip.said].filter(Boolean).join(' · ')}</span>
              </div>
            </div>
            <div className="replay-controls">
              <button type="button" className="btn-primary" onClick={() => setPlaying(value => !value)}>
                {playing ? '暂停' : '播放'}
              </button>
              <button type="button" disabled={at === 0} onClick={() => go(at - 1)}>
                ‹ 上一步
              </button>
              <button type="button" disabled={at >= clips.length - 1} onClick={() => go(at + 1)}>
                下一步 ›
              </button>
              <span className="film-hint">
                每一段是这一步完成时录下的 {Math.round(clip.seconds)} 秒试玩，片头写着这一步做了什么
              </span>
            </div>
            <div className="replay-posters" role="list">
              {clips.map((one, index) => (
                <button
                  type="button"
                  role="listitem"
                  key={one.step}
                  className={index === at ? 'on' : ''}
                  onClick={() => go(index)}
                  title={one.title}
                >
                  {one.poster ? <img src={filmUrl(buildId, one.poster, projectId)} alt="" loading="lazy" /> : <span />}
                  <small>
                    {one.step || index + 1} {one.title}
                  </small>
                </button>
              ))}
            </div>
          </>
        )}
        {(film?.pictures?.length ?? 0) > 0 && (
          <button type="button" className="film-link" data-testid="replay-browse" onClick={onBrowse}>
            翻看制作现场 · {film!.pictures.length} 张 ›
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The card a finished build's reply in the chat carries: its growth replay, and the pictures taken while it was made.
 * Nothing shows for a build that left neither.
 */
export function ReplayCard({
  buildId,
  projectId,
  gameTitle,
  onAsk
}: {
  buildId: string;
  projectId: string | null;
  gameTitle?: string;
  onAsk?: (picture: AskedPicture) => void;
}) {
  const film = useWholeFilm(buildId, projectId, 0, true);
  const [open, setOpen] = useState<FilmOpen>(null);
  if (!film || (!film.clips.length && !film.pictures.length)) return null;
  const clips = film.clips;
  const total = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  const cover = clips.at(-1);
  let card: ReactNode = null;
  if (cover) {
    card = (
      <button
        type="button"
        className="replay-card"
        data-testid="replay-card"
        onClick={() => setOpen({ kind: 'replay' })}
      >
        <span className="replay-card-poster">
          {cover.poster && <img src={filmUrl(buildId, cover.poster, projectId)} alt="" loading="lazy" />}
          <i aria-hidden="true">▶</i>
        </span>
        <span className="replay-card-text">
          <strong>看它是怎么做出来的</strong>
          <small>
            成长回放 · {spokenLength(total * 1000)} · {clips.length} 段
          </small>
        </span>
      </button>
    );
  }
  return (
    <div className="replay-card-wrap">
      {card}
      {film.pictures.length > 0 && (
        <p className="replay-card-more">
          制作过程中的 {film.pictures.length} 张截图也留着：
          <button type="button" className="film-link" onClick={() => setOpen({ kind: 'viewer', at: null })}>
            翻看制作现场 ›
          </button>
        </p>
      )}
      <FilmOverlay
        open={open}
        onOpen={setOpen}
        buildId={buildId}
        projectId={projectId}
        gameTitle={gameTitle}
        ended
        onAsk={onAsk}
      />
    </div>
  );
}
