// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useMemo, useRef, useState } from 'react';

interface TuningParam {
  key: string;
  label: string;
  group?: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

interface TuningDoc {
  schemaVersion: number;
  parameters: TuningParam[];
  presets?: Array<{ id: string; label: string; values: Record<string, number> }>;
}

interface ProjectMeta {
  id: string;
  title: string;
  subtitle: string;
  mode: '2d' | '3d';
  aspect: '16:9' | '9:16';
  width: number;
  height: number;
  controls: string;
  brief: string;
  revision: number;
  synthesizedBy?: string;
  migratedFrom?: string;
  forkedFrom?: string;
  isTemplate?: boolean;
  readOnly?: boolean;
  storageSource?: string;
  diskPath?: string;
  isModularTs?: boolean;
  backupCount?: number;
}

interface PinEntry {
  key: string;
  value: number | string | boolean;
  reason: string;
  pinnedAt: string;
}

interface SparkEntry {
  id: string;
  projectId?: string | null;
  text: string;
  scene: string;
  snapshotDataUrl?: string | null;
  mediaDataUrl?: string | null;
  momentTime?: number | null;
  entityLabel?: string | null;
  status: 'inbox' | 'adopted' | 'archived';
  createdAt: string;
}

interface CoDirectorCard {
  id: string;
  kind: string;
  badge: string;
  title: string;
  reason: string;
  actionPrompt?: string;
  sparkId?: string;
  /** The index in the game's plan of the milestone a roadmap card builds. */
  milestone?: number;
  /** The gameplay gene a gene card offers. */
  geneId?: string;
  pinSuggestion?: { key: string; value: number; label: string };
}

interface SelectedEntity {
  id: string;
  label: string;
  role: string;
  kind: string;
  source: string;
  tunableKeys?: string[];
  props?: Record<string, number>;
  isUiWidget?: boolean;
  uiSpec?: Record<string, any>;
}

interface AttachmentItem {
  name: string;
  mimeType: string;
  dataUrl: string;
}

/** A numbered pin the creator put on the paused stage; `x`, `y` are stage design coordinates. */
interface MarkPin {
  id: string;
  n: number;
  x: number;
  y: number;
  entity: { id?: string; label: string; source?: string; role?: string } | null;
}

/** What is drawn on the paused stage: how many strokes, and the pins in the order they are numbered. */
interface StageMarks {
  strokes: number;
  pins: MarkPin[];
}

const NO_MARKS: StageMarks = { strokes: 0, pins: [] };

/** The frame the stage captured with the marks drawn into it. */
interface MarkedFrame {
  image: string;
  width: number;
  height: number;
  time: number;
}

function fileToAttachment(file: File): Promise<AttachmentItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataUrl: String(reader.result || '')
      });
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

interface AgentProgress {
  phase: string;
  detail: string;
}

/**
 * A creation or an edit while it runs: when it began, the local agent at work, what that agent has reported in plain
 * words and the plan it laid out, step by step.
 */
interface AgentRun {
  startedAt: number;
  agent: string | null;
  agentStartedAt: number | null;
  chars: number;
  lastActivityAt: number | null;
  notes: { at: number; text: string }[];
  plan: { text: string; done: boolean }[] | null;
  /** The pictures of Wing's latest playtest, small, with what each shows; a line without a picture lists the systems. */
  shots?: { label: string; picture: string | null }[];
}

/** How many of an agent's latest reports the run view keeps. */
const AGENT_RUN_NOTES = 6;

/** After this long without a report, the run view says the agent may be thinking at length. */
const AGENT_QUIET_MS = 60_000;

/** What the creator picks for a new game; `auto` leaves it to the description. */
interface SparkChoices {
  dimension: 'auto' | '2d' | '3d';
  orientation: 'auto' | 'landscape' | 'portrait';
  animation: 'auto' | 'static' | 'frames' | 'spine';
  /** The core of the game first, and the rest step by step from the co-director's desk; or the whole game at once. */
  build: 'core' | 'whole';
}

/** The picks the new-game window offers, as groups of buttons. */
const SPARK_CHOICE_GROUPS: { key: keyof SparkChoices; label: string; options: [string, string][] }[] = [
  {
    key: 'dimension',
    label: '维度',
    options: [
      ['auto', '自动'],
      ['2d', '2D'],
      ['3d', '3D']
    ]
  },
  {
    key: 'orientation',
    label: '画面',
    options: [
      ['auto', '自动'],
      ['landscape', '横屏 16:9'],
      ['portrait', '竖屏 9:16']
    ]
  },
  {
    key: 'animation',
    label: '主角动画',
    options: [
      ['auto', '自动'],
      ['static', '静态图'],
      ['frames', '四态序列帧'],
      ['spine', 'Spine 骨骼']
    ]
  },
  {
    key: 'build',
    label: '搭建',
    options: [
      ['core', '先做核心玩法'],
      ['whole', '一次做完整个游戏']
    ]
  }
];

/** The steps of a guided creation, as the workbench shows them; the last writes the game. */
type GuidedStepKey = 'doc' | 'style' | 'hero' | 'cast' | 'mode' | 'music' | 'build';
type GuidedOptionStep = 'style' | 'hero' | 'cast' | 'mode' | 'music';

interface GuidedOption {
  id: string;
  name: string;
  desc: string;
  imageUrl?: string;
  audioUrl?: string;
  palette?: string[];
  rules?: string;
  controls?: string;
  upload?: boolean;
}

interface GuidedStepState {
  options: GuidedOption[];
  uploads: GuidedOption[];
  picked: string | null;
  notes: string;
}

interface GuidedPerson {
  name: string;
  desc: string;
}

/** A guided creation as the server describes it: what is settled, what each step offers and what is still missing. */
interface GuidedDraft {
  id: string;
  brief: string;
  doc: { title: string; text: string; hero: GuidedPerson; others: GuidedPerson[] } | null;
  docConfirmed: boolean;
  docNotes: string;
  docUploads: GuidedOption[];
  briefUploads: GuidedOption[];
  steps: Record<GuidedOptionStep, GuidedStepState>;
  skipped: string[];
  missing: string[];
  ready: boolean;
}

const GUIDED_STEPS: { key: GuidedStepKey; label: string; title: string; hint: string; wait: string }[] = [
  {
    key: 'doc',
    label: '设定文档',
    title: '游戏设定文档',
    hint: '读一读 AI 写的设定，可以直接修改；也可以写下补充要求，让 AI 按它重写。',
    wait: 'AI 正在写游戏设定文档，通常要一两分钟。'
  },
  {
    key: 'style',
    label: '美术风格',
    title: '选择美术风格',
    hint: '选一种美术风格，它的样图会作为后面所有画面的参考。也可以上传你自己的风格参考图并选它。',
    wait: 'AI 正在构思 5 种美术风格并逐张画出样图，通常要几分钟。'
  },
  {
    key: 'hero',
    label: '主角',
    title: '选择主角设定',
    hint: '三版主角都按选定的美术风格画出。2D 游戏里，透明背景的主角图会直接成为游戏中的主角。',
    wait: 'AI 正在按选定的风格画 3 版主角，通常要几分钟。'
  },
  {
    key: 'cast',
    label: '其他角色',
    title: '选择其他主要角色',
    hint: '每一版都把其他主要角色画在一起，比例和主角一致。',
    wait: 'AI 正在按选定的风格和主角画 3 版其他主要角色，通常要几分钟。'
  },
  {
    key: 'mode',
    label: '核心玩法',
    title: '选择核心玩法',
    hint: '第一种是设定文档里的玩法，其余是它的不同做法。',
    wait: 'AI 正在构思 3 到 5 种核心玩法，通常要一两分钟。'
  },
  {
    key: 'music',
    label: '音乐',
    title: '选择音乐风格',
    hint: '试听后选一种，它会成为游戏的背景音乐，游戏打开后自动循环播放。',
    wait: 'AI 正在构思 3 种音乐风格并谱写试听小样，通常要一两分钟。'
  },
  {
    key: 'build',
    label: '生成游戏',
    title: '按你的选择生成游戏',
    hint: '确认下面的设定。AI 会按它们编写可玩的游戏，选定的图片和音乐都会用上。',
    wait: 'AI 正在按你选定的设定编写游戏，通常要几分钟，复杂的可能二十多分钟；写好后会自动打开新游戏。'
  }
];

const GUIDED_ORDER = GUIDED_STEPS.map(step => step.key);

/** The first step a guided creation has not settled: where the creator comes back to it. */
function firstOpenGuidedStep(draft: GuidedDraft): GuidedStepKey {
  return GUIDED_ORDER.find(step => draft.missing.includes(step)) ?? 'build';
}

/** The step after or before `step`, past a step the draft skips. */
function guidedNeighbour(step: GuidedStepKey, draft: GuidedDraft, by: 1 | -1): GuidedStepKey {
  let at = GUIDED_ORDER.indexOf(step) + by;
  while (GUIDED_ORDER[at] && draft.skipped.includes(GUIDED_ORDER[at])) at += by;
  return GUIDED_ORDER[Math.max(0, Math.min(GUIDED_ORDER.length - 1, at))];
}

/** The option a step has settled on, one of the creator's own pictures included. */
function guidedChosen(draft: GuidedDraft, step: GuidedOptionStep) {
  const state = draft.steps[step];
  return [...state.options, ...state.uploads].find(option => option.id === state.picked) ?? null;
}

/**
 * A guided creation, step by step: the design document, then a pick from what the AI offers for the art style, the
 * main character, the other main characters, the core play and the music, then the game. At each step the creator may
 * write what they want changed or add pictures and have the AI offer again. `call` sends a request, showing `running`
 * while the AI works when it is given what the creator waits for.
 */
function GuidedWizard({
  draft,
  busy,
  running,
  call,
  onBuilt,
  onDiscard
}: {
  draft: GuidedDraft;
  busy: boolean;
  running: React.ReactNode;
  call: (path: string, body: unknown, wait?: string) => Promise<any>;
  onBuilt: (data: any) => void;
  onDiscard: () => void;
}) {
  const opening = firstOpenGuidedStep(draft);
  const [view, setView] = useState<GuidedStepKey>(opening);
  const [selected, setSelected] = useState<string | null>(
    opening === 'doc' || opening === 'build' ? null : draft.steps[opening].picked
  );
  const [notes, setNotes] = useState(
    opening === 'doc' ? draft.docNotes : opening === 'build' ? '' : draft.steps[opening].notes
  );
  const [docTitle, setDocTitle] = useState(draft.doc?.title ?? '');
  const [docText, setDocText] = useState(draft.doc?.text ?? '');
  const [error, setError] = useState('');
  // A picture the creator opened to look at closely.
  const [zoomed, setZoomed] = useState<GuidedOption | null>(null);
  useEffect(() => {
    if (!zoomed) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setZoomed(null);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [zoomed]);
  const base = `/api/guided/${draft.id}`;
  const step = GUIDED_STEPS.find(item => item.key === view)!;
  const optionStep = view !== 'doc' && view !== 'build' ? (view as GuidedOptionStep) : null;
  const state = optionStep ? draft.steps[optionStep] : null;
  const pictureStep = view === 'style' || view === 'hero' || view === 'cast';
  const furthest = GUIDED_ORDER.indexOf(firstOpenGuidedStep(draft));

  // What a step shows when it is opened or offered anew: its pick, the creator's words and the document.
  const show = (next: GuidedStepKey, from: GuidedDraft) => {
    setView(next);
    setSelected(next === 'doc' || next === 'build' ? null : from.steps[next].picked);
    setNotes(next === 'doc' ? from.docNotes : next === 'build' ? '' : from.steps[next].notes);
    setDocTitle(from.doc?.title ?? '');
    setDocText(from.doc?.text ?? '');
    setError('');
  };
  const send = async (path: string, body: unknown, wait?: string) => {
    setError('');
    try {
      return await call(path, body, wait);
    } catch (err: any) {
      setError(err?.message || '请求失败');
      return null;
    }
  };
  const offerAgain = async () => {
    const doc = view === 'doc' ? { doc: { title: docTitle, text: docText } } : {};
    const data = await send(`${base}/generate`, { step: view, notes, ...doc }, step.wait);
    if (data) show(view, data.draft);
  };
  const goOn = async () => {
    let next = draft;
    if (view === 'doc') {
      const data = await send(`${base}/pick`, { step: 'doc', doc: { title: docTitle, text: docText } });
      if (!data) return;
      next = data.draft;
    } else if (optionStep) {
      const data = await send(`${base}/pick`, { step: optionStep, option: selected });
      if (!data) return;
      next = data.draft;
    }
    const following = guidedNeighbour(view, next, 1);
    show(following, next);
    if (following !== 'build' && following !== 'doc' && !next.steps[following].options.length) {
      const wait = GUIDED_STEPS.find(item => item.key === following)!.wait;
      const data = await send(`${base}/generate`, { step: following }, wait);
      if (data) show(following, data.draft);
    }
  };
  const addPictures = async (files: File[]) => {
    if (!files.length) return;
    const attachments = await Promise.all(files.map(fileToAttachment));
    await send(`${base}/upload`, { step: view, attachments });
  };
  const build = async () => {
    const data = await send(`${base}/build`, {}, step.wait);
    if (data) onBuilt(data);
  };

  const card = (option: GuidedOption) => {
    const active = selected === option.id;
    const pick = () => !busy && setSelected(option.id);
    return (
      <div
        key={option.id}
        role="radio"
        tabIndex={0}
        aria-checked={active}
        data-testid={`guided-option-${option.id}`}
        className={`guided-option ${active ? 'active' : ''} ${pictureStep ? 'pictured' : ''}`}
        onClick={pick}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        }}
      >
        {pictureStep &&
          (option.imageUrl ? (
            <span className="guided-option-picture">
              <img src={option.imageUrl} alt={option.name} onDoubleClick={() => setZoomed(option)} />
              <button
                type="button"
                className="guided-zoom-button"
                aria-label={`放大查看${option.name}`}
                title="放大查看"
                onClick={e => {
                  e.stopPropagation();
                  setZoomed(option);
                }}
              >
                🔍
              </button>
            </span>
          ) : (
            <div className="guided-option-blank">没有画出样图</div>
          ))}
        <strong>
          {active ? '✓ ' : ''}
          {option.name}
        </strong>
        {option.desc && <span>{option.desc}</span>}
        {option.palette && option.palette.length > 0 && (
          <span className="guided-swatches" aria-label="配色">
            {option.palette.map(color => (
              <i key={color} style={{ background: color }} />
            ))}
          </span>
        )}
        {option.rules && <span>玩法：{option.rules}</span>}
        {option.controls && <span>操作：{option.controls}</span>}
        {view === 'music' &&
          (option.audioUrl ? (
            <audio controls preload="none" src={option.audioUrl} onClick={e => e.stopPropagation()} />
          ) : (
            <span className="guided-option-blank">没有生成试听</span>
          ))}
      </div>
    );
  };

  const summary = (label: string, chosen: GuidedOption | null, extra?: React.ReactNode) => (
    <div className="guided-summary-row">
      <span className="guided-summary-label">{label}</span>
      {chosen?.imageUrl && <img src={chosen.imageUrl} alt={chosen.name} />}
      <span>
        <strong>{chosen?.name ?? '—'}</strong>
        {chosen?.desc ? `：${chosen.desc}` : ''}
      </span>
      {extra}
    </div>
  );

  const references = view === 'doc' ? draft.docUploads : !pictureStep && state ? state.uploads : [];

  return (
    <div className="guided" data-testid="guided">
      <ol className="guided-steps">
        {GUIDED_STEPS.map((item, index) => {
          const skipped = draft.skipped.includes(item.key);
          const settled = !skipped && item.key !== 'build' && !draft.missing.includes(item.key);
          const reachable = !skipped && index <= furthest && !busy;
          return (
            <li
              key={item.key}
              className={`${item.key === view ? 'active' : ''} ${settled ? 'done' : ''} ${skipped ? 'skipped' : ''}`}
            >
              <button type="button" disabled={!reachable} onClick={() => show(item.key, draft)}>
                {skipped ? '–' : settled ? '✓' : index + 1} {item.label}
                {skipped ? '（无）' : ''}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="guided-head">
        <h3>{step.title}</h3>
        <p>{step.hint}</p>
      </div>

      {busy ? (
        running
      ) : (
        <>
          {view === 'doc' && draft.doc && (
            <div className="guided-doc">
              <input
                data-testid="guided-doc-title"
                className="field-input"
                value={docTitle}
                maxLength={24}
                onChange={e => setDocTitle(e.target.value)}
                aria-label="游戏名"
              />
              <textarea
                data-testid="guided-doc-text"
                className="field-textarea"
                rows={14}
                value={docText}
                onChange={e => setDocText(e.target.value)}
                aria-label="设定文档"
              />
              <div className="guided-cast-line">
                主角：{draft.doc.hero.name || '—'}
                {draft.doc.others.length
                  ? `；其他主要角色：${draft.doc.others.map(other => other.name).join('、')}`
                  : '；没有其他主要角色，将跳过「其他角色」这一步'}
              </div>
            </div>
          )}

          {state && (
            <div
              className={`guided-options ${pictureStep ? 'pictured' : ''}`}
              role="radiogroup"
              aria-label={step.title}
            >
              {state.options.map(card)}
              {pictureStep && state.uploads.map(card)}
              {!state.options.length && (
                <div className="guided-empty">
                  这一步还没有可选的内容。
                  <button type="button" onClick={offerAgain}>
                    让 AI 给出选项
                  </button>
                </div>
              )}
            </div>
          )}

          {view === 'build' && (
            <div className="guided-summary" data-testid="guided-summary">
              <div className="guided-summary-row">
                <span className="guided-summary-label">游戏名</span>
                <strong>《{draft.doc?.title}》</strong>
              </div>
              {summary('美术风格', guidedChosen(draft, 'style'))}
              {summary('主角', guidedChosen(draft, 'hero'))}
              {!draft.skipped.includes('cast') && summary('其他角色', guidedChosen(draft, 'cast'))}
              {summary('核心玩法', guidedChosen(draft, 'mode'))}
              {summary(
                '音乐',
                guidedChosen(draft, 'music'),
                guidedChosen(draft, 'music')?.audioUrl && (
                  <audio controls preload="none" src={guidedChosen(draft, 'music')!.audioUrl} />
                )
              )}
            </div>
          )}

          {references.length > 0 && (
            <div className="guided-references">
              你附上的参考图：
              {references.map(option => (
                <img key={option.id} src={option.imageUrl} alt={option.desc} title={option.desc} />
              ))}
            </div>
          )}

          {view !== 'build' && (
            <div className="guided-extra">
              <textarea
                data-testid="guided-notes"
                className="field-textarea"
                rows={2}
                placeholder={
                  view === 'doc'
                    ? '补充要求（可选）：比如「加一个灯塔」「节奏再紧张一些」'
                    : '补充要求（可选）：比如「主角换成女孩」「颜色再明亮一些」'
                }
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
              <div className="guided-extra-actions">
                <label className="guided-upload">
                  🖼 上传参考图
                  <input
                    type="file"
                    hidden
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    data-testid="guided-upload"
                    onChange={async e => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      await addPictures(files);
                    }}
                  />
                </label>
                <button type="button" data-testid="guided-again" onClick={offerAgain}>
                  {view === 'doc' ? '✍️ 按补充重写' : '🔄 按补充重新生成'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {error && !busy && (
        <div className="guided-error" role="alert" data-testid="guided-error">
          ⚠️ {error}
        </div>
      )}

      {zoomed?.imageUrl && (
        <div
          className="guided-zoom"
          role="dialog"
          aria-label={zoomed.name}
          data-testid="guided-zoom"
          onClick={() => setZoomed(null)}
        >
          <img src={zoomed.imageUrl} alt={zoomed.name} />
          <span>
            {zoomed.name}
            {zoomed.desc ? `：${zoomed.desc}` : ''}（点击任意处或按 Esc 关闭）
          </span>
        </div>
      )}

      <div className="guided-nav">
        <button
          type="button"
          disabled={busy || view === 'doc'}
          onClick={() => show(guidedNeighbour(view, draft, -1), draft)}
        >
          ← 上一步
        </button>
        <button type="button" className="guided-discard" disabled={busy} onClick={onDiscard}>
          放弃分步创作
        </button>
        {view === 'build' ? (
          <button
            type="button"
            className="btn-primary"
            data-testid="guided-build"
            disabled={busy || !draft.ready}
            onClick={build}
          >
            🚀 按这些设定生成游戏
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            data-testid="guided-next"
            disabled={busy || (view === 'doc' ? !docText.trim() : !selected)}
            onClick={goOn}
          >
            确认，下一步 →
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The kind of a new slot as the game can use it: a 3D game takes models and pictures for its interface, a 2D game
 * pictures. A kind not picked, or one the game cannot show, becomes the game's usual one.
 */
function slotKindFor(kind: string, is3d: boolean) {
  if (kind.startsWith('audio')) return kind;
  if (is3d) return kind === 'sprite2d' ? 'sprite2d' : 'model3d';
  return 'sprite2d';
}

function startAgentRun(): AgentRun {
  return {
    startedAt: Date.now(),
    agent: null,
    agentStartedAt: null,
    chars: 0,
    lastActivityAt: null,
    notes: [],
    plan: null
  };
}

/** Minutes and seconds, as 03:07, or hours too once a run passes an hour. */
function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Which of the three steps a progress phase belongs to: understanding the request, the AI writing, and checking,
 * playtesting and mounting.
 */
function agentRunStep(phase: string | undefined) {
  if (['check', 'playtest', 'animate', 'mount', 'guard'].includes(phase || '')) return 2;
  if (['cli', 'cli-activity', 'llm', 'synth', 'retrieve', 'surgical', 'auto-heal'].includes(phase || '')) return 1;
  return 0;
}

/**
 * What a creation or an edit is doing while the creator waits: the steps, the time it has taken, a moving bar and, for
 * a local agent, how long it has worked, how much it has written and its latest reports.
 */
function AgentRunView({
  progress,
  run,
  now,
  fallback,
  hint,
  testId
}: {
  progress: AgentProgress | null;
  run: AgentRun | null;
  now: number;
  fallback: string;
  hint?: string;
  testId: string;
}) {
  const step = agentRunStep(progress?.phase);
  const quietFor = run?.agentStartedAt ? now - (run.lastActivityAt ?? run.agentStartedAt) : 0;
  const plan = run?.plan ?? null;
  const planNext = plan ? plan.findIndex(planned => !planned.done) : -1;
  return (
    <div className="agent-run" data-testid={testId} role="status" aria-live="polite">
      <ol className="agent-run-steps">
        {['理解需求', 'AI 编写', '检查试玩并上台'].map((label, index) => (
          <li key={label} className={index < step ? 'done' : index === step ? 'active' : ''}>
            {index < step ? '✓' : index === step ? '●' : '○'} {label}
          </li>
        ))}
      </ol>
      <div className="agent-run-head">
        <span className="agent-progress-dot" />
        <span className="agent-run-detail">{progress?.detail || fallback}</span>
        {run && (
          <span className="agent-run-clock" data-testid={`${testId}-clock`} title="已用时间">
            {formatElapsed(now - run.startedAt)}
          </span>
        )}
      </div>
      <div className="agent-run-bar" aria-hidden="true">
        <span />
      </div>
      {run?.agent && run.agentStartedAt && (
        <div className="agent-run-meta" data-testid={`${testId}-agent`}>
          {run.agent} 已工作 {formatElapsed(now - run.agentStartedAt)}
          {plan ? ` · 已完成 ${plan.filter(planned => planned.done).length}/${plan.length} 步` : ''}
          {run.chars > 0 ? ` · 已写 ${run.chars.toLocaleString()} 个字符` : ''}
          {quietFor > AGENT_QUIET_MS ? ' · 一分钟以上没有新动态，AI 可能在长时间思考，这很正常' : ''}
        </div>
      )}
      {plan && (
        <ol className="agent-run-plan" data-testid={`${testId}-plan`}>
          {plan.map((planned, index) => (
            <li key={`${index}-${planned.text}`} className={planned.done ? 'done' : index === planNext ? 'active' : ''}>
              <span className="agent-run-mark">{planned.done ? '✓' : index === planNext ? '●' : '○'}</span>
              <span>{planned.text}</span>
            </li>
          ))}
        </ol>
      )}
      {run && run.notes.length > 0 && (
        <ul className="agent-run-log" data-testid={`${testId}-log`}>
          {run.notes.map((note, index) => (
            <li key={`${note.at}-${note.text}`} className={index === run.notes.length - 1 ? 'active' : 'done'}>
              <time>{formatElapsed(note.at - run.startedAt)}</time>
              <span className="agent-run-mark">{index === run.notes.length - 1 ? '●' : '✓'}</span>
              <span>{note.text}</span>
            </li>
          ))}
        </ul>
      )}
      {run?.shots && run.shots.length > 0 && (
        <div className="agent-run-shots" data-testid={`${testId}-shots`}>
          {run.shots.map((shot, index) =>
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
      {hint && <div className="agent-run-hint">{hint}</div>}
    </div>
  );
}

/** A milestone of a game's roadmap as the co-director's desk shows it. */
interface RoadmapMilestone {
  title: string;
  build?: string;
  done?: boolean;
}

/** How many steps a game's roadmap holds; Wing joins any more into the last. */
/** The server's guard against a broken plan, not a size a game should feel. */
const ROADMAP_MAX_STEPS = 500;

/**
 * What the creator is told of the main model, the model with an API key that writes when no local agent does: that
 * there is none, that it has not been tested, or that its last test failed. Nothing when it works or when AI Center
 * asks for the offline templates.
 */
function mainModelNotice(status: any): { kind: 'missing' | 'untested' | 'failed'; text: string } | null {
  const main = status?.mainModel;
  if (!main) return null;
  if (!main.configured) {
    return main.offline
      ? null
      : {
          kind: 'missing',
          text: '还没有设置主模型。主模型是一个大模型的 API 密钥（如 DeepSeek、通义千问、OpenAI、Gemini）：本机 AI 不在或失败时由它来写游戏，分步创作、美术和音效也会用到它。'
        };
  }
  if (!main.checked) return { kind: 'untested', text: `主模型 ${main.name} 还没有测试过，测一下能不能用。` };
  if (!main.checked.ok) {
    return { kind: 'failed', text: `主模型 ${main.name} 上次测试没有通过：${main.checked.message || '没有回应'}` };
  }
  return null;
}

/**
 * Why a request to Wing failed, in the creator's words. A request that never got an answer ("Failed to fetch") lost
 * its connection: Wing was closed or restarted while it worked, and what it was doing stopped with it.
 */
function requestFailure(err: any, fallback: string) {
  const message = String(err?.message || '');
  if (err instanceof TypeError && /fetch|network|load failed/i.test(message)) {
    return '与 Wing 的连接断开了：Wing 在处理时被关闭或重启，这次没有完成。等 Wing 重新运行后再试一次。';
  }
  return message || fallback;
}

/** When a test was, in the creator's words. */
function checkedWhen(at: string) {
  const time = new Date(at);
  return Number.isNaN(time.getTime())
    ? ''
    : time.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * The game's roadmap under its next-step card: each milestone, built or to come, with the steps to come moved up or
 * down or skipped, and a new one added at the end. `onEdit` sends the change.
 */
function RoadmapEditor({
  milestones,
  busy,
  onEdit
}: {
  milestones: RoadmapMilestone[];
  busy: boolean;
  onEdit: (change: { action: string; index?: number; title?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  return (
    <div className="roadmap" data-testid="roadmap">
      <button type="button" className="roadmap-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        📋 路线图 {open ? '▴' : '▾'}
      </button>
      {open && (
        <>
          <ol className="roadmap-steps">
            {milestones.map((milestone, index) => (
              <li key={`${index}-${milestone.title}`} className={milestone.done ? 'done' : ''}>
                <span>
                  {milestone.done ? '✅' : '⏭'} {milestone.title}
                </span>
                {!milestone.done && (
                  <span className="roadmap-actions">
                    <button type="button" disabled={busy} title="提前" onClick={() => onEdit({ action: 'up', index })}>
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      title="推后"
                      onClick={() => onEdit({ action: 'down', index })}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      title="跳过这一步"
                      data-testid={`roadmap-skip-${index}`}
                      onClick={() => onEdit({ action: 'skip', index })}
                    >
                      ✕
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
          {milestones.length < ROADMAP_MAX_STEPS ? (
            <form
              className="roadmap-add"
              onSubmit={event => {
                event.preventDefault();
                if (!title.trim()) return;
                onEdit({ action: 'add', title: title.trim() });
                setTitle('');
              }}
            >
              <input
                value={title}
                onChange={event => setTitle(event.target.value)}
                placeholder="加一步，例如：外交与结盟"
                aria-label="新的一步"
              />
              <button type="submit" disabled={busy || !title.trim()}>
                添加
              </button>
            </form>
          ) : (
            <p className="roadmap-full">路线图最多 {ROADMAP_MAX_STEPS} 步；更多的改动可以直接用一句话告诉 AI。</p>
          )}
        </>
      )}
    </div>
  );
}

export default function App() {
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [activeId, setActiveId] = useState<string>('starforge-saga');
  const [bundle, setBundle] = useState<any>(null);
  const [tasteProfile, setTasteProfile] = useState<any>(null);
  const [byokStatus, setByokStatus] = useState<any>(null);
  const [mcpEndpoint, setMcpEndpoint] = useState<string>('');

  // Progressive Disclosure UI Mode ('simple' for zero beginner clutter, 'pro' for full studio telemetry)
  const [uiMode, setUiMode] = useState<'simple' | 'pro'>('simple');
  const [showOnboarding, setShowOnboarding] = useState<boolean>(true);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const [profilerOpen, setProfilerOpen] = useState<boolean>(false);
  const [publishModal, setPublishModal] = useState<boolean>(false);
  const [createModalTab, setCreateModalTab] = useState<'spark' | 'egret5'>('spark');
  const [tuningSubTab, setTuningSubTab] = useState<'sliders' | 'tables'>('sliders');
  const [codeFileTab, setCodeFileTab] = useState<string>('src/main.ts');
  const [sourceEditorDraft, setSourceEditorDraft] = useState<string>('');
  const [savingModule, setSavingModule] = useState<boolean>(false);

  // P0-1: Project Hub & Workspace Isolation state
  const [projectHubOpen, setProjectHubOpen] = useState<boolean>(false);
  const [workspaceCatalog, setWorkspaceCatalog] = useState<{
    userWorkspaceRoot: string;
    userProjects: ProjectMeta[];
    templates: ProjectMeta[];
  }>({ userWorkspaceRoot: '', userProjects: [], templates: [] });
  const [wsRootDraft, setWsRootDraft] = useState<string>('');
  const [externalFolderDraft, setExternalFolderDraft] = useState<string>('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');

  // P0-3: Drag-and-Drop Assets, Spine & PNG Atlas Baker state
  const [draggingOverStage, setDraggingOverStage] = useState<boolean>(false);
  const [draggingOverDock, setDraggingOverDock] = useState<boolean>(false);
  const [importingAssets, setImportingAssets] = useState<boolean>(false);
  const [atlasPreview, setAtlasPreview] = useState<any>(null);
  const [bakingAtlas, setBakingAtlas] = useState<boolean>(false);

  // P1-4 & P1-5: 2D Game UI Prefab Assembler, Safe-Area Overlay & WeApp JSVM / DevTools state
  const [stageEditCategory, setStageEditCategory] = useState<'props' | 'ui'>('props');
  const [safeGuideVisible, setSafeGuideVisible] = useState<boolean>(false);
  const [devtoolsStatus, setDevtoolsStatus] = useState<any>(null);
  const [weappVerifyState, setWeappVerifyState] = useState<{ loading?: boolean; report?: any; error?: string } | null>(
    null
  );
  const [devtoolsLaunchState, setDevtoolsLaunchState] = useState<{
    loading?: boolean;
    ok?: boolean;
    message?: string;
    buildDir?: string;
    launched?: boolean;
  } | null>(null);
  const [customDevtoolsCli, setCustomDevtoolsCli] = useState<string>('');
  const pendingForkUiRestoreRef = useRef<{ paused: boolean; safeGuide: boolean } | null>(null);

  // P2-6: Native Desktop Shell, OS Dialogs, Crash Watchdog & OTA Hot-Update state
  const [desktopModal, setDesktopModal] = useState<boolean>(false);
  const [desktopStatus, setDesktopStatus] = useState<any>(null);
  const [otaChannel, setOtaChannel] = useState<'stable' | 'beta'>('stable');
  const [otaFeedDraft, setOtaFeedDraft] = useState<string>('');
  const [otaCheckState, setOtaCheckState] = useState<{
    loading?: boolean;
    applying?: boolean;
    info?: any;
    error?: string;
  } | null>(null);
  const otaWritesEnabled = desktopStatus?.ota?.writesEnabled === true;
  const canApplyOta =
    otaWritesEnabled &&
    otaCheckState?.info?.updateAvailable === true &&
    Boolean(otaCheckState.info.patchUrl) &&
    !otaCheckState.applying;
  const canRollbackOta = otaWritesEnabled && desktopStatus?.ota?.hasRollback === true && !otaCheckState?.applying;
  const [pickingFolder, setPickingFolder] = useState<string | null>(null);

  // Stage & Direct Canvas Editor state
  const [viewMode, setViewMode] = useState<'landscape' | 'portrait' | 'split'>('landscape');
  const [compareRev, setCompareRev] = useState<number>(1);
  const [stageReloadToken, setStageReloadToken] = useState<number>(1);
  const [paused, setPaused] = useState<boolean>(false);
  const [inspectMode, setInspectMode] = useState<boolean>(false);
  const [editTool, setEditTool] = useState<string>('move');
  const [scenes, setScenes] = useState<Array<{ id: string; label: string; icon: string }>>([]);
  const [currentScene, setCurrentScene] = useState<string | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [telemetry, setTelemetry] = useState<any>({
    fps: 60,
    time: 0,
    entityCount: 0,
    drawCalls: 4,
    vramMb: 6.8,
    lowEndSim: false,
    events: []
  });
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [activeScrubIdx, setActiveScrubIdx] = useState<number | null>(null);
  const [stageError, setStageError] = useState<string>('');

  // Right Dock state
  const [dockTab, setDockTab] = useState<'chat' | 'tuning' | 'memory' | 'assets'>('chat');
  const [chatText, setChatText] = useState<string>('');
  const [chatAttachments, setChatAttachments] = useState<AttachmentItem[]>([]);
  const [iterating, setIterating] = useState<boolean>(false);
  const [auditing, setAuditing] = useState<boolean>(false);
  // Marks on the paused stage; the stage keeps the strokes and pins, the workbench the note of each pin.
  const [marks, setMarks] = useState<StageMarks>(NO_MARKS);
  const [markNotes, setMarkNotes] = useState<Record<string, string>>({});
  const markFrameWaiters = useRef(new Map<string, (frame: Partial<MarkedFrame> & { error?: string }) => void>());

  // Modals
  const [newSparkModal, setNewSparkModal] = useState<boolean>(false);
  const [newSparkBrief, setNewSparkBrief] = useState<string>('');
  const [newSparkFiles, setNewSparkFiles] = useState<AttachmentItem[]>([]);
  const [sparkChoices, setSparkChoices] = useState<SparkChoices>({
    dimension: 'auto',
    orientation: 'auto',
    animation: 'auto',
    build: 'core'
  });
  const [sparkError, setSparkError] = useState<string>('');
  const [creatingGame, setCreatingGame] = useState<boolean>(false);
  // The new-game window: the description, then the choice of one-click or guided creation, then a guided creation.
  const [sparkStage, setSparkStage] = useState<'form' | 'choose' | 'guided'>('form');
  const [guidedDraft, setGuidedDraft] = useState<GuidedDraft | null>(null);
  // What the creator waits for while the AI works on a guided creation; empty when it does not.
  const [guidedWait, setGuidedWait] = useState<string>('');
  const [guidedStartError, setGuidedStartError] = useState<string>('');

  const [quickSparkOpen, setQuickSparkOpen] = useState<boolean>(false);
  const [quickSparkText, setQuickSparkText] = useState<string>('');
  const [capturedMoment, setCapturedMoment] = useState<any>(null);

  const [byokModal, setByokModal] = useState<boolean>(false);
  const [byokFilter, setByokFilter] = useState<'all' | 'brain' | 'image' | 'model3d' | 'audio'>('all');
  const [byokDraft, setByokDraft] = useState<any>({
    byokMode: 'single-primary',
    preferredBrain: 'deepseek',
    preferredCli: 'auto',
    customCliPaths: {},
    preferredImageProvider: 'auto',
    preferred3dProvider: 'auto',
    preferredAudioProvider: 'auto',
    providers: {}
  });
  const [customModelInput, setCustomModelInput] = useState<Record<string, boolean>>({});
  const [showBaseUrl, setShowBaseUrl] = useState<Record<string, boolean>>({});
  const [showCliCustomPath, setShowCliCustomPath] = useState<Record<string, boolean>>({});
  const [pingState, setPingState] = useState<Record<string, { loading?: boolean; ok?: boolean; message?: string }>>({});
  // The main-model reminder the creator put off for this browser session, by its kind, and a test it started.
  const [mainModelLater, setMainModelLater] = useState<string>(() => {
    try {
      return sessionStorage.getItem('wing-main-model-later') || '';
    } catch {
      return '';
    }
  });
  const [testingMainModel, setTestingMainModel] = useState(false);
  const [cliActionState, setCliActionState] = useState<
    Record<string, { installing?: boolean; pinging?: boolean; ok?: boolean; message?: string }>
  >({});

  const [codeModal, setCodeModal] = useState<boolean>(false);
  const [mobileModal, setMobileModal] = useState<boolean>(false);
  const [qrInfo, setQrInfo] = useState<{
    projectId: string;
    mobileUrl: string;
    qrSvg: string;
    connectedClients: number;
  } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState('');
  const qrRequest = useRef(0);
  const currentQr = !qrLoading && !qrError && qrInfo?.projectId === activeId ? qrInfo : null;
  const [migrateModal, setMigrateModal] = useState<boolean>(false);
  const [migratePath, setMigratePath] = useState<string>('');
  const [migrateTitle, setMigrateTitle] = useState<string>('');
  const [migrating, setMigrating] = useState<boolean>(false);
  const [agentProgress, setAgentProgress] = useState<AgentProgress | null>(null);
  const [agentRun, setAgentRun] = useState<AgentRun | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [autoHealing, setAutoHealing] = useState<boolean>(false);
  const agentRunning = creatingGame || iterating || autoHealing;
  // While AI works, the run view's clocks move every second.
  useEffect(() => {
    if (!agentRunning) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [agentRunning]);
  const [newTasteText, setNewTasteText] = useState<string>('');
  const [bibleDraft, setBibleDraft] = useState<string>('');
  const [slotGenerating, setSlotGenerating] = useState<string | null>(null);
  const [slotProviderChoice, setSlotProviderChoice] = useState<Record<string, string>>({});
  const [newSlotOpen, setNewSlotOpen] = useState<boolean>(false);
  // A 3D game shows 3D models in its world, pictures on its interface, and plays sounds; skeletons belong to 2D
  // games. A new slot's kind is empty until the creator picks one: it is then the game's usual kind.
  const projectIs3d = bundle?.project?.mode === '3d';
  const [newSlotForm, setNewSlotForm] = useState<{ label: string; kind: string; prompt: string }>({
    label: '',
    kind: '',
    prompt: ''
  });
  const [toast, setToast] = useState<string>('');
  const [egretTheme, setEgretTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('egret-wing-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-egret-theme', egretTheme);
    try {
      localStorage.setItem('egret-wing-theme', egretTheme);
    } catch {}
  }, [egretTheme]);

  function syncDraftFromByokStatus(status: any) {
    if (!status) return;
    const provDraft: Record<string, any> = {};
    for (const [id, info] of Object.entries<any>(status.providers || {})) {
      provDraft[id] = {
        apiKey: '',
        clearKey: false,
        baseUrl: info.baseUrl || info.defaultBaseUrl || '',
        textModel: info.textModel || '',
        imageModel: info.imageModel || '',
        model3d: info.model3d || '',
        audioModel: info.audioModel || ''
      };
    }
    setByokDraft({
      byokMode: status.preferredBrain === 'local-cli' ? 'local-cli-hub' : status.byokMode || 'single-primary',
      preferredBrain: status.preferredBrain || 'auto',
      preferredCli: status.preferredCli || 'auto',
      customCliPaths: { ...(status.customCliPaths || {}) },
      preferredImageProvider: status.preferredImageProvider || 'auto',
      preferred3dProvider: status.preferred3dProvider || 'auto',
      preferredAudioProvider: status.preferredAudioProvider || 'auto',
      studioOn: status.studio?.on !== false,
      studioReviewRounds: status.studio?.reviewRounds ?? 2,
      studioAutoplaySeconds: status.studio?.autoplaySeconds ?? 20,
      studioAgents: Object.fromEntries(
        Object.entries(status.studio?.agents || {}).map(([kind, agent]: [string, any]) => [kind, { ...agent.choices }])
      ),
      providers: provDraft
    });
  }

  function openByokSettings() {
    syncDraftFromByokStatus(byokStatus);
    setByokModal(true);
  }

  /** Opens AI Center at the main model's card: the single-model view, which a local-agent choice would hide. */
  function openMainModelSettings() {
    openByokSettings();
    setByokDraft((prev: any) => ({
      ...prev,
      byokMode: 'single-primary',
      preferredBrain: prev.preferredBrain === 'local-cli' ? 'auto' : prev.preferredBrain
    }));
  }

  /** Opens AI Center at its specialist services, where the key of a 3D model service is set. */
  function openModelServiceSettings() {
    openByokSettings();
    setByokDraft((prev: any) => ({ ...prev, byokMode: 'specialist-matrix' }));
  }

  /** Puts off the main-model reminder of this kind until the browser session ends. */
  function remindMainModelLater(kind: string) {
    setMainModelLater(kind);
    try {
      sessionStorage.setItem('wing-main-model-later', kind);
    } catch {}
  }

  /** Tests the saved main model; Wing records the result, and the reminder follows it. */
  async function handleTestMainModel(providerId: string) {
    setTestingMainModel(true);
    try {
      const res = await fetch('/api/byok/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, draft: {} })
      });
      const data = await res.json();
      if (data.byokStatus) setByokStatus(data.byokStatus);
      notify(data.ok ? `✅ 主模型可以用：${data.message}` : `⚠️ 主模型没有通过测试：${data.message}`);
    } catch (err: any) {
      notify(`⚠️ 没能测试主模型：${err?.message || '请求失败'}`);
    } finally {
      setTestingMainModel(false);
    }
  }

  const mainIframeRef = useRef<HTMLIFrameElement>(null);
  const compareIframeRef = useRef<HTMLIFrameElement>(null);
  const tuningSaveTimer = useRef<number | null>(null);
  const tablesSaveTimer = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const activeIdRef = useRef<string>(activeId);
  const healAttemptsRef = useRef<Record<string, number>>({});
  const autoHealingRef = useRef<boolean>(false);

  function notify(msg: string, durationMs = 4200) {
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), durationMs);
  }

  const [previewOrigin, setPreviewOrigin] = useState('');

  function postToStage(msg: Record<string, any>, alsoCompare = false) {
    if (!previewOrigin) return;
    mainIframeRef.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...msg }, previewOrigin);
    if (alsoCompare) {
      compareIframeRef.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...msg }, previewOrigin);
    }
  }

  function syncAutoFork(data: any): boolean {
    if (data?.autoForked && data?.projectId) {
      if (Array.isArray(data.projects)) setProjects(data.projects);
      if (data.workspace) {
        setWorkspaceCatalog(data.workspace);
        setWsRootDraft(data.workspace.userWorkspaceRoot || '');
      }
      if (data.bundle) setBundle(data.bundle);
      setActiveId(data.projectId);
      notify('✨ 已自动为你克隆独立副本到个人工作区，内置官方模板完好无损！');
      return true;
    }
    return false;
  }

  async function loadBootstrap() {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    setPreviewOrigin(data.previewOrigin);
    setProjects(data.projects || []);
    if (data.workspace) {
      setWorkspaceCatalog(data.workspace);
      setWsRootDraft(data.workspace.userWorkspaceRoot || '');
    }
    setTasteProfile(data.tasteProfile || null);
    setByokStatus(data.byokStatus || null);
    if (data.desktopStatus) {
      setDesktopStatus(data.desktopStatus);
      setOtaChannel(data.desktopStatus.ota?.channel === 'beta' ? 'beta' : 'stable');
      setOtaFeedDraft(data.desktopStatus.ota?.updateFeedUrl || '');
    }
    syncDraftFromByokStatus(data.byokStatus || null);
    setMcpEndpoint(data.mcpEndpoint || '');
    if (data.projects?.length && !data.projects.some((p: ProjectMeta) => p.id === activeIdRef.current)) {
      setActiveId(data.projects[0].id);
    }
  }

  async function handleForkProject(sourceId: string, customTitle = '') {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(sourceId)}/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: customTitle })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '克隆副本失败');
      if (data.projects) setProjects(data.projects);
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      setProjectHubOpen(false);
      setActiveId(data.project.id);
      notify(`🚀 已创建独立多模块 TS 项目《${data.project.title}》（官方母版完好无损）！`);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '克隆失败'}`);
    }
  }

  async function handleSaveWorkspaceRoot(e: React.FormEvent) {
    e.preventDefault();
    if (!wsRootDraft.trim()) return;
    const res = await fetch('/api/workspace/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userWorkspaceRoot: wsRootDraft.trim() })
    });
    const data = await res.json();
    if (res.ok && data.catalog) {
      setWorkspaceCatalog(data.catalog);
      setProjects(data.catalog.allProjects || []);
      notify(`📂 已将个人默认工作区切换至：${data.userWorkspaceRoot}`);
    } else {
      notify(`⚠️ ${data.error || '设置工作区失败'}`);
    }
  }

  async function handleOpenExternalFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!externalFolderDraft.trim()) return;
    const res = await fetch('/api/projects/open-external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath: externalFolderDraft.trim(), upgradeModular: true })
    });
    const data = await res.json();
    if (res.ok && data.project) {
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      if (data.projects) setProjects(data.projects);
      setExternalFolderDraft('');
      setProjectHubOpen(false);
      setActiveId(data.project.id);
      notify(`📁 已直接挂载本地磁盘项目《${data.project.title}》`);
    } else {
      notify(`⚠️ ${data.error || '打开外部目录失败'}`);
    }
  }

  async function handleRenameProject(projectId: string) {
    if (!renameDraft.trim()) return;
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: renameDraft.trim() })
    });
    const data = await res.json();
    if (res.ok) {
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      if (data.projects) setProjects(data.projects);
      if (projectId === activeId && data.bundle) setBundle(data.bundle);
      setRenamingId(null);
      notify(`✏️ 已重命名为《${data.project.title}》`);
    } else {
      notify(`⚠️ ${data.error || '重命名失败'}`);
    }
  }

  async function handleUpgradeModularTs() {
    const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/upgrade-modular`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
        if (data.projects) setProjects(data.projects);
      }
      setCodeFileTab('src/main.ts');
      const mainFile = (data.bundle?.sourceFiles || []).find((f: any) => f.path === 'src/main.ts');
      if (mainFile) setSourceEditorDraft(mainFile.content);
      setStageReloadToken(t => t + 1);
      notify(
        '📦 已拆分为标准多模块 TypeScript 工程（src/scenes · entities · ui · systems + types/egret7-wing.d.ts）！'
      );
    } else {
      notify(`⚠️ ${data.error || '模块拆分失败'}`);
    }
  }

  async function handleSaveModuleFile() {
    if (!codeFileTab || savingModule) return;
    setSavingModule(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: codeFileTab, content: sourceEditorDraft })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存模块失败');
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
      }
      setStageReloadToken(t => t + 1);
      notify(`💾 模块 ${codeFileTab} 已通过 TypeScript 语法校验并实时热重载上台！`);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '保存失败'}`);
    } finally {
      setSavingModule(false);
    }
  }

  async function handleGenerateSpineSlot(slotId: string, prompt: string) {
    setSlotGenerating(`${slotId}:spine`);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/generate-spine`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Spine 生成失败');
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
        postToStage({ type: 'slot-update', slotId, url: data.url });
      }
      notify('🦴 Agent 已合成标准 Spine 4.1 骨骼角色（含 idle/move/attack/hit 多骨骼时间轴）并实时上场！');
    } catch (err: any) {
      notify(`⚠️ ${err?.message || 'Spine 合成失败'}`);
    } finally {
      setSlotGenerating(null);
    }
  }

  async function handleDroppedLocalFiles(
    fileList: FileList | File[],
    dropStagePos: { x: number; y: number } | null = null
  ) {
    const arr = Array.from(fileList || []);
    if (!arr.length || importingAssets) return;
    setImportingAssets(true);
    try {
      const encoded = await Promise.all(arr.map(fileToAttachment));
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/assets/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: encoded.map(e => ({ name: e.name, mimeType: e.mimeType, dataUrl: e.dataUrl })),
          dropStagePos
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '导入资产失败');
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
        if (data.workspace) setWorkspaceCatalog(data.workspace);
      }
      setStageReloadToken(t => t + 1);
      notify(`📥 已导入 ${data.importedCount} 项资产（自动识别 Spine / 图集 / 序列帧 / 音效）并热挂载上台！`);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '资产导入失败'}`);
    } finally {
      setImportingAssets(false);
    }
  }

  async function handleBakeAtlas() {
    if (bakingAtlas) return;
    setBakingAtlas(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/bake-atlas`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '图集烘焙失败');
      syncAutoFork(data);
      setAtlasPreview(data);
      notify(`🧩 已将全部 SVG 与散图预烘焙合并为标准 PNG 图集 (${data.width}×${data.height} · DrawCall 压降至 1 批)！`);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '图集烘焙失败'}`);
    } finally {
      setBakingAtlas(false);
    }
  }

  async function loadProject(id: string, reloadCanvas = false) {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const data = await res.json();
    setBundle(data);
    setBibleDraft(data.bible || '');
    const files: any[] = data.sourceFiles || [];
    const preferredFile = files.find(f => f.path === 'src/main.ts') || files[0];
    if (preferredFile) {
      setCodeFileTab(preferredFile.path);
      setSourceEditorDraft(preferredFile.content);
    }
    if (reloadCanvas) {
      setAtlasPreview(null);
    }
    if (data.project?.aspect === '9:16' && viewMode !== 'split') {
      setViewMode('portrait');
    } else if (data.project?.aspect === '16:9' && viewMode === 'portrait') {
      setViewMode('landscape');
    }
    if (data.revisions?.length > 1) {
      setCompareRev(data.revisions[0].revision);
    } else {
      setCompareRev(1);
    }
    if (reloadCanvas) {
      setStageError('');
      setSelectedEntity(null);
      if (!pendingForkUiRestoreRef.current) {
        setPaused(false);
        setInspectMode(false);
        setSafeGuideVisible(false);
      }
      setEditTool('move');
      setScenes([]);
      setCurrentScene(null);
      setActiveScrubIdx(null);
      setStageReloadToken(t => t + 1);
    }
  }

  useEffect(() => {
    void loadBootstrap();
  }, []);

  useEffect(() => {
    activeIdRef.current = activeId;
    setWeappVerifyState(null);
    setDevtoolsLaunchState(null);
    if (activeId) {
      void loadProject(activeId, true);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ event: 'active-project-sync', projectId: activeId }));
      }
    }
  }, [activeId]);

  useEffect(() => {
    if (!publishModal) return;
    fetch('/api/devtools/status')
      .then(r => r.json())
      .then(data => setDevtoolsStatus(data))
      .catch(() => {});
  }, [publishModal]);

  useEffect(() => {
    if (!desktopModal) return;
    fetch('/api/desktop/status')
      .then(r => r.json())
      .then(data => {
        setDesktopStatus(data);
        if (data?.ota?.updateFeedUrl) setOtaFeedDraft(data.ota.updateFeedUrl);
      })
      .catch(() => {});
  }, [desktopModal]);

  async function handlePickNativeFolder(key: string, title: string, onPicked: (chosenPath: string) => void) {
    if (pickingFolder) return;
    setPickingFolder(key);
    try {
      const res = await fetch('/api/desktop/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title })
      });
      const data = await res.json();
      if (data?.ok && !data.canceled && data.path) {
        onPicked(data.path);
      }
    } catch {
      notify('⚠️ 无法唤起原生系统目录选择框');
    } finally {
      setPickingFolder(null);
    }
  }

  async function handleRevealInExplorer(targetPath?: string) {
    try {
      const res = await fetch('/api/desktop/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPath })
      });
      const data = await res.json();
      if (data?.ok) {
        notify(`🗂️ 已在系统资源管理器中定位：${data.revealedPath}`);
      } else {
        notify(`⚠️ ${data?.error || '定位目录失败'}`);
      }
    } catch {
      notify('⚠️ 打开系统文件管理器失败');
    }
  }

  async function handleCheckOtaUpdate() {
    if (otaCheckState?.loading) return;
    setOtaCheckState({ loading: true });
    try {
      const res = await fetch('/api/desktop/check-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: otaChannel,
          customFeedUrl: otaFeedDraft.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '检查更新失败');
      if (!data.online) throw new Error(data.notes || '无法连接更新源，当前版本是否最新尚未确认。');
      setOtaCheckState({ loading: false, info: data });
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      if (data.updateAvailable) {
        notify(`🚀 发现新版本 v${data.latestVersion}`);
      } else {
        notify(`✅ 当前 v${data.currentVersion} 已是所选通道的最新版本`);
      }
    } catch (err: any) {
      setOtaCheckState({ loading: false, error: err?.message || '检查更新失败' });
    }
  }

  async function handleApplyOtaUpdate() {
    if (!canApplyOta) return;
    const info = otaCheckState?.info;
    setOtaCheckState(prev => ({ ...prev, applying: true }));
    try {
      const res = await fetch('/api/desktop/apply-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patchUrl: info.patchUrl,
          expectedSha256: info.sha256 || '',
          targetVersion: info.latestVersion || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '应用热更新失败');
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      setOtaCheckState({
        loading: false,
        applying: false,
        info: {
          ...info,
          updateAvailable: false,
          currentVersion: data.installedVersion,
          notes: `已更新至 v${data.installedVersion}（${data.updatedFileCount} 个文件）`
        }
      });
      notify(`已更新至 v${data.installedVersion}`);
    } catch (err: any) {
      setOtaCheckState(prev => ({ ...prev, applying: false, error: err?.message || '热更新失败' }));
      notify(`⚠️ ${err?.message || '热更新失败'}`);
    }
  }

  async function handleRollbackOtaUpdate() {
    if (!canRollbackOta) return;
    try {
      const res = await fetch('/api/desktop/rollback-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '回滚失败');
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      notify(`↩ 已成功回滚至上一稳定版本 v${data.restoredVersion}！`);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '回滚失败'}`);
    }
  }

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, [bundle?.chat?.length, agentProgress?.detail]);

  async function triggerSilentAutoHeal(projectId: string, errText: string, manual = false) {
    if (!projectId || autoHealingRef.current) return;
    autoHealingRef.current = true;
    setAutoHealing(true);
    setAgentRun(startAgentRun());
    setAgentProgress({
      phase: 'auto-heal',
      detail: '🩹 捕获舞台脚本小瑕疵，正在后台静默自愈修复（严格保留 📌 锁定手感）…'
    });
    if (!manual) {
      notify('🩹 检测到脚本小瑕疵，正在后台静默自愈修复…');
    }
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/auto-heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: errText })
      });
      const data = await res.json();
      if (res.ok && data.bundle) {
        setBundle(data.bundle);
        setStageError('');
        setStageReloadToken(t => t + 1);
        notify('✨ 后台自动自愈已完成修复，所有 📌 锁定参数完好无损！');
      } else {
        setStageError(errText);
      }
    } catch {
      setStageError(errText);
    } finally {
      autoHealingRef.current = false;
      setAutoHealing(false);
      setAgentProgress(null);
      setAgentRun(null);
    }
  }

  // Listen to Stage postMessage + Alt+Space global Spark shortcut
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!previewOrigin || e.origin !== previewOrigin || e.source !== mainIframeRef.current?.contentWindow) return;
      const d = e.data;
      if (!d || d.source !== 'egret-wing-stage') return;
      if (d.type === 'ready') {
        setStageError('');
        // A stage that has just loaded has nothing drawn on it.
        setMarks(NO_MARKS);
        setMarkNotes({});
        if (Array.isArray(d.scenes)) setScenes(d.scenes);
        if (d.currentScene !== undefined) setCurrentScene(d.currentScene);
        if (pendingForkUiRestoreRef.current) {
          const restore = pendingForkUiRestoreRef.current;
          pendingForkUiRestoreRef.current = null;
          window.setTimeout(() => {
            if (restore.paused) {
              setPaused(true);
              setInspectMode(true);
              postToStage({ type: 'set-paused', paused: true, inspect: true });
            }
            if (restore.safeGuide) {
              setSafeGuideVisible(true);
              postToStage({ type: 'set-safe-guide', visible: true });
            }
          }, 120);
        }
        // Automatically run non-intrusive 4-persona Co-Director audit once ready!
        window.setTimeout(() => {
          postToStage({ type: 'run-audit', requestId: 'auto-boot' });
        }, 700);
      } else if (d.type === 'telemetry') {
        setTelemetry(d);
        if (Array.isArray(d.scenes)) setScenes(d.scenes);
        if (d.currentScene !== undefined) setCurrentScene(d.currentScene);
      } else if (d.type === 'scenes-updated') {
        if (Array.isArray(d.scenes)) setScenes(d.scenes);
        if (d.currentScene !== undefined) setCurrentScene(d.currentScene);
      } else if (d.type === 'tables-discovered') {
        if (d.tables && typeof d.tables === 'object') {
          setBundle((prev: any) => {
            if (!prev) return prev;
            const existingKeys = Object.keys(prev.tables || {});
            if (existingKeys.length > 0) return prev;
            return { ...prev, tables: d.tables };
          });
        }
      } else if (d.type === 'layout-updated') {
        if (d.layout && activeId) {
          setBundle((prev: any) => (prev ? { ...prev, layout: d.layout } : prev));
          if (d.entity) setSelectedEntity(d.entity);
          setEditTool('move');
          fetch(`/api/projects/${encodeURIComponent(activeId)}/layout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ layout: d.layout })
          })
            .then(r => r.json())
            .then(data => {
              if (data?.autoForked) {
                pendingForkUiRestoreRef.current = { paused: true, safeGuide: safeGuideVisible };
                syncAutoFork(data);
              }
            })
            .catch(() => {});
          if (typeof d.placedKind === 'string' && d.placedKind.startsWith('ui:')) {
            notify('🖼️ 已将 UI 预制件放入舞台并绑定安全区锚点！按「继续玩」可直接点击交互');
          } else if (d.placedKind) {
            notify('➕ 已将新机关放置到舞台并自动写入 layout.json！按「继续玩」即可触发碰撞交互');
          } else {
            notify('✋ 已保存舞台拖拽/UI 布局（重启与后续 AI 改码均永久保留）');
          }
        }
      } else if (d.type === 'pause-changed') {
        setPaused(!!d.paused);
        if (Array.isArray(d.snapshots)) setSnapshots(d.snapshots);
      } else if (d.type === 'entity-selected') {
        setSelectedEntity(d.entity || null);
        if (d.entity) {
          notify(`🎯 已定位舞台对象：${d.entity.label} (${d.entity.source})`);
        }
      } else if (d.type === 'moment-captured') {
        setCapturedMoment(d.captured || null);
        setQuickSparkOpen(true);
      } else if (d.type === 'marks-changed') {
        const pins: MarkPin[] = Array.isArray(d.pins) ? d.pins : [];
        setMarks({ strokes: Number(d.strokes) || 0, pins });
        // A removed pin takes its note with it.
        setMarkNotes(notes =>
          Object.fromEntries(Object.entries(notes).filter(([id]) => pins.some(pin => pin.id === id)))
        );
      } else if (d.type === 'marked-frame') {
        markFrameWaiters.current.get(String(d.requestId))?.(d);
      } else if (d.type === 'edit-tool-changed') {
        setEditTool(typeof d.tool === 'string' ? d.tool : 'move');
      } else if (d.type === 'slot-reload') {
        // A replaced picture the game draws as often as it needs shows once the stage loads again.
        setStageReloadToken(t => t + 1);
      } else if (d.type === 'hotkey-spark') {
        openQuickSparkCapture();
      } else if (d.type === 'runtime-error') {
        const errMsg = d.message || '运行异常';
        const rev = bundle?.project?.revision || 1;
        const healKey = `${activeId}:r${rev}`;
        const used = healAttemptsRef.current[healKey] || 0;
        if (used < 2 && !autoHealingRef.current) {
          healAttemptsRef.current[healKey] = used + 1;
          void triggerSilentAutoHeal(activeId, errMsg, false);
        } else {
          setStageError(errMsg);
        }
      } else if (d.type === 'audit-completed' || d.type === 'audit-result') {
        setAuditing(false);
        if (d.report && activeId) {
          fetch(`/api/projects/${encodeURIComponent(activeId)}/audit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ report: d.report })
          })
            .then(r => r.json())
            .then(updated => {
              setBundle((prev: any) =>
                prev ? { ...prev, coDirectorCards: updated.coDirectorCards, lastAudit: updated.lastAudit } : prev
              );
            })
            .catch(() => {});
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        openQuickSparkCapture();
      } else if (e.altKey && e.code === 'KeyP') {
        e.preventDefault();
        setPaused(prev => {
          const next = !prev;
          setInspectMode(next);
          setEditTool('move');
          postToStage({ type: 'set-paused', paused: next, inspect: next });
          return next;
        });
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && codeModal) {
        e.preventDefault();
        void handleSaveModuleFile();
      }
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeId, bundle?.project?.revision, previewOrigin]);

  // Persistent WebSocket live updates + 0ms Mobile Companion Sync + Live Agent Progress!
  useEffect(() => {
    if (!previewOrigin) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    wsRef.current = ws;
    ws.onopen = () => {
      if (activeIdRef.current) {
        ws.send(JSON.stringify({ event: 'active-project-sync', projectId: activeIdRef.current }));
      }
    };
    ws.onmessage = ev => {
      try {
        const msg = JSON.parse(ev.data);
        const curId = activeIdRef.current;
        if (msg.event === 'project-created') {
          void loadBootstrap();
        } else if (msg.event === 'project-updated' && msg.projectId === curId) {
          void loadProject(curId, msg.reason !== 'tuning-updated');
        } else if (msg.event === 'slot-updated' && msg.projectId === curId) {
          postToStage({ type: 'slot-update', slotId: msg.slotId, url: msg.stageUrl ?? msg.url });
        } else if (msg.event === 'agent-progress') {
          if (!msg.projectId || msg.projectId === curId) {
            const at = Date.now();
            if (msg.phase === 'cli-activity') {
              // What the local agent reports while it writes: the run view's count, last sign of life, log and plan.
              setAgentRun(run =>
                run
                  ? {
                      ...run,
                      chars: Number.isFinite(msg.chars) ? msg.chars : run.chars,
                      lastActivityAt: at,
                      notes: msg.note
                        ? [...run.notes, { at, text: String(msg.note) }].slice(-AGENT_RUN_NOTES)
                        : run.notes,
                      plan: Array.isArray(msg.plan)
                        ? msg.plan.map((planned: { text?: unknown; done?: unknown }) => ({
                            text: String(planned?.text ?? ''),
                            done: Boolean(planned?.done)
                          }))
                        : run.plan
                    }
                  : run
              );
            } else {
              setAgentProgress({ phase: msg.phase || 'working', detail: msg.detail || '正在推演与合成舞台代码…' });
              if (Array.isArray(msg.shots) && msg.shots.length) {
                // What Wing's playtest saw, for the creator to see too.
                const shots = msg.shots.map((shot: { label?: unknown; picture?: unknown }) => ({
                  label: String(shot?.label ?? ''),
                  picture:
                    typeof shot?.picture === 'string' && shot.picture.startsWith('data:image/') ? shot.picture : null
                }));
                setAgentRun(run => (run ? { ...run, shots } : run));
              }
              if (msg.phase === 'cli') {
                // Each local agent tried starts its own clock, count, log and plan.
                setAgentRun(run =>
                  run
                    ? {
                        ...run,
                        agent: msg.agent || null,
                        agentStartedAt: at,
                        chars: 0,
                        lastActivityAt: null,
                        notes: [],
                        plan: null
                      }
                    : run
                );
              } else if (msg.phase === 'llm') {
                setAgentRun(run => (run ? { ...run, agent: null, agentStartedAt: null } : run));
              }
            }
          }
        }
      } catch {}
    };
    return () => {
      if (wsRef.current === ws) wsRef.current = null;
      ws.close();
    };
  }, [previewOrigin]);

  async function openMobileQrModal() {
    const request = ++qrRequest.current;
    setMobileModal(true);
    setQrLoading(true);
    setQrError('');
    try {
      const res = await fetch(`/api/mobile-qr?project=${encodeURIComponent(activeId)}`, { cache: 'no-store' });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(detail?.error || `手机试玩请求失败（HTTP ${res.status}）`);
      }
      const data = await res.json();
      if (request === qrRequest.current) setQrInfo({ ...data, projectId: activeId });
    } catch (error) {
      if (request === qrRequest.current) setQrError(error instanceof Error ? error.message : '无法获取手机试玩地址。');
    } finally {
      if (request === qrRequest.current) setQrLoading(false);
    }
  }

  async function handleImportEgret5(opts: { sourcePath?: string; demoPreset?: string }) {
    if (migrating) return;
    setMigrating(true);
    try {
      const res = await fetch('/api/projects/import-egret5', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourcePath: opts.sourcePath ?? migratePath.trim(),
          demoPreset: opts.demoPreset || '',
          customTitle: migrateTitle.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '白鹭 5 工程迁移失败');
      setProjects(data.projects || []);
      setMigrateModal(false);
      setMigratePath('');
      setMigrateTitle('');
      setActiveId(data.project.id);
      const s = data.scanSummary;
      notify(
        `🔄 已将白鹭 ${s?.engineVersion || '5.x'} 老工程升维迁移至 Engine 7.0.6（扫描 ${s?.tsFileCount || 0} 个 TS · 挂载 ${s?.copiedAssetCount || 0} 份原版贴图）！`
      );
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '迁移导入失败'}`);
    } finally {
      setMigrating(false);
    }
  }

  function openQuickSparkCapture() {
    postToStage({ type: 'capture-moment', label: '灵感胶囊瞬间', requestId: `spark-${Date.now()}` });
    setQuickSparkOpen(true);
  }

  /** Asks the stage for the frame it shows with the marks drawn into it, once the engine has drawn the next frame. */
  function captureMarkedFrame(): Promise<MarkedFrame> {
    const requestId = `marks-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        markFrameWaiters.current.delete(requestId);
        reject(new Error('没能截取舞台画面：请让舞台保持可见后再提交'));
      }, 5000);
      markFrameWaiters.current.set(requestId, frame => {
        window.clearTimeout(timer);
        markFrameWaiters.current.delete(requestId);
        if (typeof frame.image === 'string' && frame.image) resolve(frame as MarkedFrame);
        else reject(new Error(`没能截取舞台画面：${frame.error || '舞台没有返回画面'}`));
      });
      postToStage({ type: 'capture-marked', requestId });
    });
  }

  const hasMarks = marks.strokes > 0 || marks.pins.length > 0;
  const hasMarkNote = marks.pins.some(pin => (markNotes[pin.id] || '').trim());

  /** Chooses what a press on the paused stage does; with the pen or the pin, the chat shows the marks and their notes. */
  function chooseEditTool(tool: string) {
    setEditTool(tool);
    postToStage({ type: 'set-edit-tool', tool });
    if (tool.startsWith('mark:')) setDockTab('chat');
  }

  // Escape leaves the pen or the pin wherever the keyboard is; the stage handles it when it has the focus.
  useEffect(() => {
    if (!editTool.startsWith('mark:')) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setEditTool('move');
      postToStage({ type: 'set-edit-tool', tool: 'move' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editTool, previewOrigin]);

  async function handleSendIterate(customPrompt?: string, sparkId?: string, geneId?: string, milestone?: number) {
    const prompt = (customPrompt ?? chatText).trim();
    // The composer's own request carries the marks on the stage; a suggested or repairing one does not.
    const withMarks = customPrompt === undefined && hasMarks;
    if ((!prompt && !(withMarks && hasMarkNote)) || iterating || !activeId) return;
    setIterating(true);
    setAgentRun(startAgentRun());
    setAgentProgress({
      phase: 'context',
      detail: withMarks ? '📸 正在截取带批注的画面…' : '🧠 正在读取作品活体记忆、设定集与 📌 锁定手感参数…'
    });
    if (!customPrompt) setChatText('');
    try {
      const frame = withMarks ? await captureMarkedFrame() : null;
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/iterate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          selectedEntity,
          attachments: chatAttachments,
          sparkId: sparkId || null,
          geneId: geneId || null,
          ...(Number.isInteger(milestone) ? { milestone } : {}),
          ...(frame
            ? {
                marks: {
                  ...frame,
                  strokes: marks.strokes,
                  pins: marks.pins.map(pin => ({
                    x: pin.x,
                    y: pin.y,
                    entity: pin.entity,
                    note: (markNotes[pin.id] || '').trim()
                  }))
                }
              }
            : {})
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '迭代请求失败');
      if (data.notice) notify(data.notice, 12000);
      setChatAttachments([]);
      if (frame) {
        postToStage({ type: 'marks-clear' });
        setMarkNotes({});
      }
      if (data.tasteProfile) setTasteProfile(data.tasteProfile);
      if (syncAutoFork(data)) {
        return;
      }
      setBundle(data.bundle);
      setStageReloadToken(t => t + 1);
      if (data.notice) {
        // The notice about the missing AI stays on screen; the revision toast would replace it.
      } else if (data.protectedKeys?.length) {
        notify(`🛡️ 已升级至 r${data.project.revision}，并自动守护锁定参数: ${data.protectedKeys.join(', ')}`);
      } else {
        notify(`✨ 已更新至修订 r${data.project.revision}！可点击「⏪ 重放刚才 5s」对比手感`);
      }
    } catch (err: any) {
      // The request was not carried out, so the creator keeps what they typed.
      if (!customPrompt) setChatText(prompt);
      notify(`⚠️ ${requestFailure(err, '请求出错')}`, 12000);
    } finally {
      setIterating(false);
      setAgentProgress(null);
      setAgentRun(null);
    }
  }

  /** Sends a request of a guided creation; given `wait`, shows the run view until the AI has answered. */
  async function guidedCall(route: string, body: unknown, wait?: string) {
    if (wait) {
      setGuidedWait(wait);
      setAgentRun(startAgentRun());
      setAgentProgress({ phase: 'analyze', detail: '✨ 正在整理你已经确定的设定…' });
    }
    try {
      const res = await fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '请求失败');
      if (data.draft) setGuidedDraft(data.draft);
      return data;
    } finally {
      if (wait) {
        setGuidedWait('');
        setAgentProgress(null);
        setAgentRun(null);
      }
    }
  }

  async function startGuidedCreation() {
    if (!newSparkBrief.trim() || guidedWait) return;
    setSparkStage('guided');
    setGuidedStartError('');
    try {
      await guidedCall(
        '/api/guided',
        { brief: newSparkBrief.trim(), attachments: newSparkFiles, choices: sparkChoices },
        GUIDED_STEPS[0].wait
      );
    } catch (err: any) {
      setGuidedStartError(requestFailure(err, '设定文档没有写成'));
    }
  }

  async function discardGuidedCreation() {
    if (guidedDraft) {
      await fetch(`/api/guided/${guidedDraft.id}`, { method: 'DELETE' }).catch(() => {});
    }
    setGuidedDraft(null);
    setGuidedStartError('');
    setSparkStage('form');
  }

  function finishGuidedCreation(data: any) {
    setProjects(data.projects || []);
    setNewSparkModal(false);
    setNewSparkBrief('');
    setNewSparkFiles([]);
    setGuidedDraft(null);
    setSparkStage('form');
    setActiveId(data.project.id);
    notify(data.project.notice || `🚀 《${data.project.title}》已按你的设定生成！`, data.project.notice ? 12000 : 4000);
  }

  async function handleCreateFromSpark() {
    if (!newSparkBrief.trim() || creatingGame) return;
    setCreatingGame(true);
    setSparkError('');
    setAgentRun(startAgentRun());
    setAgentProgress({ phase: 'analyze', detail: '✨ 正在解析游戏核心玩法循环与流派 DNA…' });
    try {
      const res = await fetch('/api/projects/spark-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief: newSparkBrief.trim(),
          attachments: newSparkFiles,
          choices: sparkChoices
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '生成失败');
      setProjects(data.projects || []);
      setNewSparkModal(false);
      setNewSparkBrief('');
      setNewSparkFiles([]);
      setSparkStage('form');
      setActiveId(data.project.id);
      if (data.project.notice) {
        notify(data.project.notice, 12000);
      } else {
        notify(`🚀 新灵感《${data.project.title}》首玩已就绪！`);
      }
    } catch (err: any) {
      // The window stays open with the description, and the reason stays beside it.
      setSparkError(requestFailure(err, '生成失败'));
    } finally {
      setCreatingGame(false);
      setAgentProgress(null);
      setAgentRun(null);
    }
  }

  function handleSliderChange(key: string, numVal: number) {
    if (!bundle?.tuning) return;
    // 1. Instant 0ms push to live Egret 7 stage + Mobile Companion over WebSocket!
    postToStage({ type: 'tuning-patch', patch: { [key]: numVal } });
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event: 'tuning-live', projectId: activeId, patch: { [key]: numVal } }));
    }

    // 2. Optimistic UI update
    const nextParams = bundle.tuning.parameters.map((p: TuningParam) => (p.key === key ? { ...p, value: numVal } : p));
    setBundle({ ...bundle, tuning: { ...bundle.tuning, parameters: nextParams } });

    // 3. Debounced disk persistence
    if (tuningSaveTimer.current) window.clearTimeout(tuningSaveTimer.current);
    tuningSaveTimer.current = window.setTimeout(() => {
      fetch(`/api/projects/${encodeURIComponent(activeId)}/tuning`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: { [key]: numVal }, authorDirect: true })
      })
        .then(r => r.json())
        .then(saved => {
          if (saved.pins) setBundle((prev: any) => (prev ? { ...prev, pins: saved.pins } : prev));
        })
        .catch(() => {});
    }, 260);
  }

  function applyPreset(values: Record<string, number>) {
    postToStage({ type: 'tuning-patch', patch: values });
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event: 'tuning-live', projectId: activeId, patch: values }));
    }
    const nextParams = (bundle?.tuning?.parameters || []).map((p: TuningParam) =>
      Object.prototype.hasOwnProperty.call(values, p.key) ? { ...p, value: values[p.key] } : p
    );
    setBundle({ ...bundle, tuning: { ...bundle.tuning, parameters: nextParams } });
    fetch(`/api/projects/${encodeURIComponent(activeId)}/tuning`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values, authorDirect: true })
    }).catch(() => {});
    notify('🎛️ 已零重载切换手感预设（电脑与手机同步生效）');
  }

  function persistTablesToStageAndDisk(nextTables: Record<string, any>) {
    setBundle((prev: any) => (prev ? { ...prev, tables: nextTables } : prev));
    postToStage({ type: 'tables-patch', tables: nextTables });
    if (tablesSaveTimer.current) window.clearTimeout(tablesSaveTimer.current);
    tablesSaveTimer.current = window.setTimeout(() => {
      fetch(`/api/projects/${encodeURIComponent(activeId)}/tables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tables: nextTables })
      }).catch(() => {});
    }, 240);
  }

  function handleTableCellChange(tableKey: string, rowIdx: number, colKey: string, rawVal: string) {
    const curTables = JSON.parse(JSON.stringify(bundle?.tables || {}));
    const entry = curTables[tableKey];
    const rows: any[] = Array.isArray(entry) ? entry : entry?.rows || [];
    if (!rows[rowIdx]) return;
    const prevVal = rows[rowIdx][colKey];
    const parsedVal =
      typeof prevVal === 'number'
        ? rawVal === '' || rawVal === '-'
          ? 0
          : Number.isNaN(Number(rawVal))
            ? prevVal
            : Number(rawVal)
        : rawVal;
    rows[rowIdx][colKey] = parsedVal;
    if (Array.isArray(entry)) curTables[tableKey] = rows;
    else curTables[tableKey] = { ...entry, rows };
    persistTablesToStageAndDisk(curTables);
  }

  function handleAddTableRow(tableKey: string) {
    const curTables = JSON.parse(JSON.stringify(bundle?.tables || {}));
    const entry = curTables[tableKey];
    const rows: any[] = Array.isArray(entry) ? entry : entry?.rows || [];
    const template = rows[rows.length - 1] || { id: 'item_1', name: '新增条目', value: 50 };
    const nextRow: Record<string, any> = {};
    for (const [k, v] of Object.entries(template)) {
      if (k === 'id') nextRow[k] = `${tableKey}_${rows.length + 1}`;
      else if (k === 'name') nextRow[k] = `新条目 #${rows.length + 1}`;
      else nextRow[k] = v;
    }
    rows.push(nextRow);
    if (Array.isArray(entry)) curTables[tableKey] = rows;
    else curTables[tableKey] = { ...(entry || { label: tableKey }), rows };
    persistTablesToStageAndDisk(curTables);
    notify('➕ 已在数值配表中新增一行并实时同步至舞台');
  }

  async function handleResetLayout() {
    postToStage({ type: 'reset-layout' });
    setSelectedEntity(null);
    const emptyLayout = { overrides: {}, props: [], uiWidgets: [] };
    setBundle((prev: any) => (prev ? { ...prev, layout: emptyLayout } : prev));
    const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layout: emptyLayout })
    });
    const data = await res.json().catch(() => null);
    syncAutoFork(data);
    notify('↩ 已清空自定义摆放机关与 UI 组件，还原初始布局');
  }

  async function handleVerifyWeapp() {
    if (weappVerifyState?.loading) return;
    setWeappVerifyState({ loading: true });
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/verify-weapp`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'JSVM 沙箱预检失败');
      setWeappVerifyState({ loading: false, report: data.report });
      if (data.report?.ok) {
        notify('✅ 微信真机 JSVM 沙箱预检零报错通过！主屏 WebGL2 画布与安全区挂载正常');
      } else {
        notify(`⚠️ 沙箱发现潜在兼容性问题：${(data.report?.errors || []).join('；')}`);
      }
    } catch (err: any) {
      setWeappVerifyState({ loading: false, error: err?.message || '预检出错' });
      notify(`⚠️ ${err?.message || '预检出错'}`);
    }
  }

  async function handleLaunchDevtools(platform: 'wechat' | 'douyin' = 'wechat') {
    if (devtoolsLaunchState?.loading) return;
    setDevtoolsLaunchState({ loading: true });
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/launch-devtools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          customCliPath: customDevtoolsCli.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok && !data.buildDir) throw new Error(data.error || '导出小游戏目录失败');
      setDevtoolsLaunchState({
        loading: false,
        ok: Boolean(data.ok),
        launched: Boolean(data.launched),
        buildDir: data.buildDir || '',
        message: data.message || ''
      });
      if (data.sandboxReport) {
        setWeappVerifyState({ loading: false, report: data.sandboxReport });
      }
      notify(
        data.launched
          ? '📲 已完成构建并拉起微信/抖音开发者工具预览！'
          : '📂 已生成可直接导入开发者工具的独立小游戏分包目录！'
      );
    } catch (err: any) {
      setDevtoolsLaunchState({ loading: false, ok: false, message: err?.message || '操作失败' });
      notify(`⚠️ ${err?.message || '拉起开发者工具失败'}`);
    }
  }

  async function togglePin(param: TuningParam, isPinned: boolean) {
    const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/pins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: isPinned ? 'unpin' : 'pin',
        key: param.key,
        label: param.label,
        value: param.value,
        reason: `创作者手工锁定「${param.label}」`
      })
    });
    const data = await res.json();
    setBundle((prev: any) => (prev ? { ...prev, pins: data.pins } : prev));
    if (data.tasteProfile) setTasteProfile(data.tasteProfile);
    notify(
      isPinned
        ? `已解除「${param.label}」锁定`
        : `📌 已锁定「${param.label} = ${param.value}」，后续 AI 迭代将严格保留此手感`
    );
  }

  async function handleSaveQuickSpark(e: React.FormEvent) {
    e.preventDefault();
    if (!quickSparkText.trim() && !capturedMoment?.snapshot?.dataUrl) return;
    const res = await fetch('/api/sparks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: activeId,
        text: quickSparkText.trim(),
        scene: selectedEntity ? `选中:${selectedEntity.label}` : `试玩 ${telemetry.time || 0}s 处`,
        snapshotDataUrl: capturedMoment?.snapshot?.dataUrl || null,
        momentTime: capturedMoment?.snapshot?.time ?? telemetry.time ?? null,
        entityLabel: selectedEntity?.label || null
      })
    });
    const data = await res.json();
    setBundle((prev: any) => (prev ? { ...prev, sparks: data.sparks } : prev));
    setQuickSparkText('');
    setCapturedMoment(null);
    setQuickSparkOpen(false);
    notify('💡 灵感已收入胶囊盒，不打断当前试玩！');
  }

  /** Changes the game's roadmap: a step skipped, moved or added. */
  async function handleEditRoadmap(change: { action: string; index?: number; title?: string }) {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/roadmap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '路线图没有改成');
      if (syncAutoFork(data)) return;
      setBundle(data.bundle);
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '路线图没有改成'}`);
    }
  }

  async function handleDismissCard(card: CoDirectorCard) {
    const res = await fetch('/api/memory/taste', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss-card', projectId: activeId, title: card.title, geneId: card.geneId })
    });
    const data = await res.json();
    setTasteProfile(data.tasteProfile);
    setBundle((prev: any) =>
      prev
        ? {
            ...prev,
            coDirectorCards: (prev.coDirectorCards || []).filter((c: CoDirectorCard) => c.id !== card.id)
          }
        : prev
    );
    notify('已忽略该建议并记入排除记忆');
  }

  async function handleGenerateSlot(slotId: string, prompt: string, animate = false) {
    setSlotGenerating(animate ? `${slotId}:anim` : slotId);
    try {
      const provider = slotProviderChoice[slotId] || 'auto';
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, provider, animate })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '生成失败');
      // A template stays as it is: the asset went into a copy, which the stage now runs.
      const forked = syncAutoFork(data);
      if (!forked) {
        setBundle((prev: any) => (prev ? { ...prev, slots: data.slots } : prev));
        if (data.url) postToStage({ type: 'slot-update', slotId, url: data.stageUrl ?? data.url });
      }
      const where = forked ? '（官方模板受保护，已放进你的副本并切换过去）' : '';
      if (data.url) {
        notify(
          data.animated
            ? `🎬 四态动态序列帧已合成并替换上场${where}`
            : /内置/.test(data.provider || '')
              ? `🎨 没有连接生成素材的 AI，${data.provider}按名称做了一份示意素材并替换上场${where}。在「AI 模型中心」连接后可按描述生成。`
              : `🎨 已通过 ${data.provider} 生成并替换上场${where}`,
          8000
        );
      } else {
        notify(`✨ ${data.message || '已提交生成任务'}${where}`);
      }
    } catch (err: any) {
      notify(`⚠️ ${err?.message || '资产生成失败'}`);
    } finally {
      setSlotGenerating(null);
    }
  }

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!newSlotForm.label.trim()) return;
    const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/slots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newSlotForm, kind: slotKindFor(newSlotForm.kind, projectIs3d) })
    });
    const data = await res.json();
    if (res.ok) {
      if (!syncAutoFork(data)) setBundle((prev: any) => (prev ? { ...prev, slots: data.slots } : prev));
      setNewSlotForm({ label: '', kind: '', prompt: '' });
      setNewSlotOpen(false);
      // A slot changes the game only once its code uses it.
      notify(
        `➕ 已新增资产槽位「${data.slot?.label}」。游戏代码用上它之后替换才会生效，可以在导播台说「把「${data.slot?.label}」用到游戏里」。`,
        9000
      );
    } else {
      notify(`⚠️ ${data.error || '新增槽位失败'}`, 9000);
    }
  }

  async function handleUploadSlot(slotId: string, file: File | null) {
    if (!file) {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/upload`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clear: true })
        }
      );
      const data = await res.json();
      if (!syncAutoFork(data)) {
        setBundle((prev: any) => (prev ? { ...prev, slots: data.slots } : prev));
        postToStage({ type: 'slot-update', slotId, url: null });
      }
      notify('已恢复程序化原生默认资产');
      return;
    }
    const att = await fileToAttachment(file);
    const res = await fetch(
      `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/upload`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: att.dataUrl, fileName: file.name })
      }
    );
    const data = await res.json();
    if (!res.ok) {
      notify(`⚠️ ${data.error || '上传失败'}`);
      return;
    }
    const forked = syncAutoFork(data);
    if (!forked) {
      setBundle((prev: any) => (prev ? { ...prev, slots: data.slots } : prev));
      postToStage({ type: 'slot-update', slotId, url: data.stageUrl ?? data.url });
    }
    notify(`🖼️ 已将「${file.name}」替换上场${forked ? '（官方模板受保护，已放进你的副本并切换过去）' : ''}`, 8000);
  }

  function updateProviderDraft(providerId: string, patch: Record<string, any>) {
    setByokDraft((prev: any) => ({
      ...prev,
      providers: {
        ...(prev.providers || {}),
        [providerId]: {
          ...(prev.providers?.[providerId] || {}),
          ...patch
        }
      }
    }));
  }

  async function handlePingProvider(providerId: string) {
    setPingState(prev => ({ ...prev, [providerId]: { loading: true, message: '正在探测网关与模型鉴权…' } }));
    try {
      const pDraft = byokDraft.providers?.[providerId] || {};
      const res = await fetch('/api/byok/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, draft: pDraft })
      });
      const data = await res.json();
      // What tests well is saved by Wing at once; the form then shows the saved key, masked.
      if (data.byokStatus) setByokStatus(data.byokStatus);
      if (data.saved) {
        setByokDraft((prev: any) => ({
          ...prev,
          providers: {
            ...(prev.providers || {}),
            [providerId]: { ...(prev.providers?.[providerId] || {}), apiKey: '', clearKey: false }
          }
        }));
      }
      setPingState(prev => ({
        ...prev,
        [providerId]: {
          loading: false,
          ok: Boolean(data.ok),
          message:
            (data.message || (data.ok ? '连通成功' : '连通失败')) +
            (data.saved ? '，已保存，下次打开 Wing 仍然有效' : data.ok ? '' : '；没有保存这次填写的设置')
        }
      }));
    } catch (err: any) {
      setPingState(prev => ({
        ...prev,
        [providerId]: { loading: false, ok: false, message: err?.message || '请求测试接口失败' }
      }));
    }
  }

  async function handleRescanLocalClis() {
    const res = await fetch('/api/byok');
    const data = await res.json();
    if (data.byokStatus) {
      setByokStatus(data.byokStatus);
      notify('🔄 已重新扫描本机安装的 CLI 工具状态');
    }
  }

  async function handlePingLocalCli(cliId: string) {
    setCliActionState(prev => ({
      ...prev,
      [cliId]: { pinging: true, message: '正在探测本机 CLI 可执行文件与版本号…' }
    }));
    try {
      const customPath = byokDraft.customCliPaths?.[cliId] || '';
      const res = await fetch('/api/byok/ping-cli', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliId, customPath })
      });
      const data = await res.json();
      setCliActionState(prev => ({
        ...prev,
        [cliId]: { pinging: false, ok: Boolean(data.ok), message: data.message || (data.ok ? 'CLI 可用' : '未检出') }
      }));
    } catch (err: any) {
      setCliActionState(prev => ({
        ...prev,
        [cliId]: { pinging: false, ok: false, message: err?.message || 'CLI 探测请求失败' }
      }));
    }
  }

  async function handleInstallLocalCli(cliId: string, cliName: string) {
    setCliActionState(prev => ({
      ...prev,
      [cliId]: { installing: true, message: `📦 正在通过本机 npm 全局安装 ${cliName}，请稍候（约 10~30 秒）…` }
    }));
    try {
      const res = await fetch('/api/byok/install-cli', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliId })
      });
      const data = await res.json();
      if (data.byokStatus) {
        setByokStatus(data.byokStatus);
      }
      if (data.ok) {
        setByokDraft((prev: any) => ({
          ...prev,
          byokMode: 'local-cli-hub',
          preferredBrain: 'local-cli',
          preferredCli: cliId
        }));
        notify(`✅ ${cliName} 已自动安装并设为当前主力 CLI！`);
      }
      setCliActionState(prev => ({
        ...prev,
        [cliId]: {
          installing: false,
          ok: Boolean(data.ok),
          message: data.message || (data.ok ? '安装完成' : '安装失败')
        }
      }));
    } catch (err: any) {
      setCliActionState(prev => ({
        ...prev,
        [cliId]: { installing: false, ok: false, message: err?.message || '安装请求异常' }
      }));
    }
  }

  async function handleSaveByok(e: React.FormEvent) {
    e.preventDefault();
    const effectiveByokMode = byokDraft.byokMode === 'specialist-matrix' ? 'specialist-matrix' : 'single-primary';
    const effectiveBrain = byokDraft.byokMode === 'local-cli-hub' ? 'local-cli' : byokDraft.preferredBrain;
    const res = await fetch('/api/byok', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        byokMode: effectiveByokMode,
        preferredBrain: effectiveBrain,
        preferredCli: byokDraft.preferredCli || 'auto',
        customCliPaths: byokDraft.customCliPaths || {},
        preferredImageProvider: byokDraft.preferredImageProvider,
        preferred3dProvider: byokDraft.preferred3dProvider,
        preferredAudioProvider: byokDraft.preferredAudioProvider,
        studio: byokDraft.studioOn !== false,
        studioReviewRounds: byokDraft.studioReviewRounds ?? 2,
        studioAutoplaySeconds: byokDraft.studioAutoplaySeconds ?? 20,
        studioAgents: byokDraft.studioAgents || {},
        providers: byokDraft.providers
      })
    });
    const data = await res.json();
    setByokStatus(data.byokStatus);
    syncDraftFromByokStatus(data.byokStatus);
    setByokModal(false);
    notify('🔑 模型与本机 CLI 指定策略已保存生效');
  }

  const pinnedSet = useMemo(() => {
    return new Set<string>((bundle?.pins || []).map((p: PinEntry) => p.key));
  }, [bundle?.pins]);

  const groupedParams = useMemo(() => {
    const groups: Record<string, TuningParam[]> = {};
    for (const p of (bundle?.tuning?.parameters || []) as TuningParam[]) {
      const g = p.group || '核心参数';
      if (!groups[g]) groups[g] = [];
      groups[g].push(p);
    }
    return Object.entries(groups);
  }, [bundle?.tuning]);

  const configuredProvidersCount = useMemo(() => {
    if (!byokStatus?.providers) return 0;
    return Object.values(byokStatus.providers).filter((p: any) => p.configured).length;
  }, [byokStatus]);

  const filteredCatalog = useMemo(() => {
    const list: any[] = byokStatus?.catalog || [];
    if (byokFilter === 'all') return list;
    return list.filter(item => Array.isArray(item.categories) && item.categories.includes(byokFilter));
  }, [byokStatus, byokFilter]);

  function renderModelSelector(
    specId: string,
    fieldKey: 'textModel' | 'imageModel' | 'model3d' | 'audioModel',
    labelText: string,
    optionsList?: Array<{ id: string; label: string }>
  ) {
    if (!optionsList || optionsList.length === 0) return null;
    const toggleKey = `${specId}:${fieldKey}`;
    const currentVal = byokDraft.providers?.[specId]?.[fieldKey] || optionsList[0].id;
    const isPreset = optionsList.some(o => o.id === currentVal);
    const isCustom = Boolean(customModelInput[toggleKey]) || !isPreset;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 11,
            color: 'var(--text-secondary)'
          }}
        >
          <span>{labelText}</span>
          <button
            type="button"
            style={{ padding: '1px 6px', fontSize: 10.5, borderRadius: 999 }}
            onClick={() => setCustomModelInput(prev => ({ ...prev, [toggleKey]: !isCustom }))}
          >
            {isCustom ? '📋 预设列表' : '✏️ 手填模型ID'}
          </button>
        </div>
        {!isCustom ? (
          <select
            className="field-select"
            data-testid={`model-select-${specId}-${fieldKey}`}
            value={currentVal}
            onChange={e => {
              if (e.target.value === '__custom__') {
                setCustomModelInput(prev => ({ ...prev, [toggleKey]: true }));
              } else {
                updateProviderDraft(specId, { [fieldKey]: e.target.value });
              }
            }}
          >
            {optionsList.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
            <option value="__custom__">➕ 手填最新模型 ID 或 ep- 接入点…</option>
          </select>
        ) : (
          <input
            type="text"
            className="field-input"
            style={{ padding: '6px 9px', fontSize: 12 }}
            data-testid={`model-custom-${specId}-${fieldKey}`}
            placeholder={`输入任意模型 ID（如 ${optionsList[0].id} 或 ep-xxxx）`}
            value={currentVal}
            onChange={e => updateProviderDraft(specId, { [fieldKey]: e.target.value })}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className="wing-shell"
      onClick={() => {
        if (moreMenuOpen) setMoreMenuOpen(false);
        if (profilerOpen) setProfilerOpen(false);
      }}
    >
      {/* Minimalist Progressive-Disclosure Top Bar (Zero Beginner Overload!) */}
      <header className="wing-topbar">
        <div className="brand-cluster">
          <button
            type="button"
            className="brand-logo brand-logo-clickable"
            data-testid="brand-logo"
            onClick={() => setProjectHubOpen(true)}
            title="打开项目主页（我的项目 · 官方模板库 · 本地磁盘目录管理）"
          >
            <img
              className="egret-brand-mark-compact"
              src={
                egretTheme === 'dark'
                  ? '/brand/svg/egret7-compact-mark-reverse.svg'
                  : '/brand/svg/egret7-compact-mark.svg'
              }
              alt="白鹭引擎 7"
            />
            <span className="brand-title-group">
              <span className="brand-title-zh">白鹭引擎 7</span>
              <span className="brand-badge">Wing</span>
              <span className="brand-theater">剧场</span>
            </span>
          </button>

          <button
            type="button"
            data-testid="open-project-hub"
            onClick={() => setProjectHubOpen(true)}
            title="打开项目总览主页（管理我的项目、官方只读模板与本地磁盘路径）"
          >
            🏠 项目主页
          </button>

          <select
            aria-label="当前游戏作品切换"
            data-testid="project-select"
            className="project-switcher-select"
            value={activeId}
            onChange={e => setActiveId(e.target.value)}
          >
            {projects.map(p => (
              <option key={p.id} value={p.id}>
                {p.isTemplate ? '🛡️ [模板] ' : p.mode === '3d' ? '🧊 ' : p.aspect === '9:16' ? '📱 ' : '🎮 '}
                {p.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn-primary"
            data-testid="open-new-spark"
            onClick={() => {
              setCreateModalTab('spark');
              setNewSparkModal(true);
            }}
          >
            ✨ 新建 / 导入
          </button>
        </div>

        <div className="topbar-actions">
          <div className="segmented" role="group" aria-label="界面复杂度模式">
            <button
              type="button"
              data-testid="mode-simple"
              className={uiMode === 'simple' ? 'active' : ''}
              onClick={() => {
                setUiMode('simple');
                if (dockTab === 'memory') setDockTab('chat');
                if (viewMode === 'split') setViewMode('landscape');
              }}
              title="清爽新手模式：隐藏高阶调试参数，专注试玩、拖拽与对话改游戏"
            >
              🌱 极简
            </button>
            <button
              type="button"
              data-testid="mode-pro"
              className={uiMode === 'pro' ? 'active' : ''}
              onClick={() => setUiMode('pro')}
              title="商业专业模式：展开双版对比、15秒因果帧回溯、四层活体记忆与多文件架构"
            >
              🛠️ 专业
            </button>
          </div>

          <button
            type="button"
            className="btn-spark"
            data-testid="open-quick-spark"
            onClick={openQuickSparkCapture}
            title="快捷键 Alt + Space 随时捕获当前试玩帧与灵感胶囊"
          >
            💡 灵感胶囊
            {(bundle?.sparks || []).filter((s: SparkEntry) => s.status !== 'adopted').length > 0 && (
              <span
                style={{
                  padding: '0 6px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  background: 'rgba(251, 191, 36, 0.28)',
                  color: '#fef08a'
                }}
              >
                {(bundle?.sparks || []).filter((s: SparkEntry) => s.status !== 'adopted').length}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="open-mobile-qr"
            onClick={() => void openMobileQrModal()}
            title="生成同一局域网内可用的手机试玩二维码"
          >
            📱 手机试玩
          </button>

          <button
            type="button"
            className="btn-primary"
            data-testid="open-publish-modal"
            onClick={() => setPublishModal(true)}
          >
            🚀 发布导出
          </button>

          <div className="popover-wrap" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              data-testid="open-more-menu"
              onClick={() => {
                setMoreMenuOpen(v => !v);
                setProfilerOpen(false);
              }}
              title="AI 模型中心、多文件源码、白鹭5老工程迁移与自动体检"
            >
              <span className="status-dot" />
              <span>⚙️ 工具箱 ▾</span>
            </button>

            {moreMenuOpen && (
              <div className="popover-menu" role="menu">
                <button
                  type="button"
                  className="popover-item"
                  data-testid="open-byok-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openByokSettings();
                  }}
                >
                  🔑 AI 模型中心 ({configuredProvidersCount > 0 ? `${configuredProvidersCount}已配` : '单Key全包'})
                </button>
                <button
                  type="button"
                  className="popover-item"
                  data-testid="open-code-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setCodeModal(true);
                  }}
                >
                  {'</>'} 查看多文件工程架构与源码
                </button>
                <button
                  type="button"
                  className="popover-item"
                  data-testid="open-migrate-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setMigrateModal(true);
                  }}
                >
                  🔄 导入白鹭 5 (Egret 5.x) 老工程
                </button>
                <button
                  type="button"
                  className="popover-item"
                  data-testid="open-desktop-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setDesktopModal(true);
                  }}
                >
                  🖥️ 桌面客户端、守护与版本检查
                </button>
                <button
                  type="button"
                  className="popover-item"
                  disabled={auditing}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setAuditing(true);
                    postToStage({ type: 'run-audit', requestId: `manual-${Date.now()}` });
                  }}
                >
                  🧪 运行四人格自动试玩体检
                </button>
                <button
                  type="button"
                  className="popover-item"
                  data-testid="toggle-egret-theme"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    const next = egretTheme === 'dark' ? 'light' : 'dark';
                    setEgretTheme(next);
                    notify(next === 'light' ? '☀️ 已切换为浅色主题' : '🌙 已切换为深色主题');
                  }}
                >
                  {egretTheme === 'dark' ? '☀️ 切换浅色外观' : '🌙 切换深色外观'}
                </button>
                {!['starforge-saga', 'catch-the-moon', 'mist-ferry', 'snow-shrine-3d', 'astral-orbit'].includes(
                  activeId
                ) && (
                  <button
                    type="button"
                    className="popover-item"
                    data-testid="btn-delete-project"
                    style={{ color: '#fda4af', borderTop: '1px solid var(--border-subtle)', marginTop: 2 }}
                    onClick={async () => {
                      setMoreMenuOpen(false);
                      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/delete`, {
                        method: 'POST'
                      });
                      const data = await res.json();
                      if (res.ok && Array.isArray(data.projects)) {
                        setProjects(data.projects);
                        if (data.projects[0]) setActiveId(data.projects[0].id);
                        notify('🗑️ 已清理该自建测试工程');
                      } else {
                        notify(`⚠️ ${data.error || '删除失败'}`);
                      }
                    }}
                  >
                    🗑️ 删除当前自建工程
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content: Stage Front-and-Center + Right Companion Dock */}
      <main className="wing-main">
        {/* CENTER: Live Egret 7.0.6 Game Stage */}
        <section className="stage-zone" aria-label="主游戏舞台">
          <div className="stage-subbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, overflow: 'hidden' }}>
              <strong
                style={{
                  color: 'var(--text-main)',
                  fontSize: 13,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {bundle?.project?.title || '加载中…'}
              </strong>

              {/* Multi-Scene Instant Router Pills (e.g. 🏠 铁匠铺养成 -> ⚔️ 裂隙讨伐战 -> 🏆 章节结算) */}
              {scenes.length > 1 && (
                <div className="scene-pills" role="tablist" aria-label="多场景直达切换">
                  {scenes.map(sc => (
                    <button
                      key={sc.id}
                      type="button"
                      data-testid={`scene-pill-${sc.id}`}
                      className={`scene-pill ${currentScene === sc.id ? 'active' : ''}`}
                      onClick={() => postToStage({ type: 'switch-scene', sceneId: sc.id })}
                    >
                      {sc.icon} {sc.label}
                    </button>
                  ))}
                </div>
              )}

              {bundle?.project?.isTemplate && (
                <button
                  type="button"
                  data-testid="btn-fork-current-template"
                  className="btn-spark"
                  style={{ padding: '2px 9px', fontSize: 11 }}
                  onClick={() => void handleForkProject(activeId)}
                  title="官方模板受只读保护；点击立即克隆一份独立多模块 TS 项目到你的工作区（或直接编辑也将自动克隆）"
                >
                  🛡️ 官方模板预览 · ✨ 克隆为我的项目
                </button>
              )}
              {bundle?.project?.isModularTs && !bundle?.project?.isTemplate && (
                <button
                  type="button"
                  data-testid="badge-modular-ts"
                  className="telemetry-pill"
                  style={{ cursor: 'pointer', borderColor: 'var(--border-bright)', color: 'var(--accent-text)' }}
                  onClick={() => setCodeModal(true)}
                  title="点击查看与编辑 src/{scenes,entities,ui,systems} 多模块 TypeScript 源码"
                >
                  📦 TS 多模块工程
                </button>
              )}
              {bundle?.project?.migratedFrom && (
                <span
                  className="telemetry-pill"
                  data-testid="migrated-badge"
                  style={{ borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)', whiteSpace: 'nowrap' }}
                >
                  🔄 自 Egret {bundle.project.migratedFrom} 升维重制
                </span>
              )}
              {pinnedSet.size > 0 && (
                <span
                  className="telemetry-pill"
                  style={{ borderColor: 'rgba(251,191,36,0.45)', color: 'var(--gold-text)', whiteSpace: 'nowrap' }}
                >
                  🔒 {pinnedSet.size} 项已锁
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <div className="segmented" role="group" aria-label="舞台比例模式">
                <button
                  type="button"
                  className={viewMode === 'landscape' ? 'active' : ''}
                  onClick={() => setViewMode('landscape')}
                >
                  横屏 16:9
                </button>
                <button
                  type="button"
                  className={viewMode === 'portrait' ? 'active' : ''}
                  onClick={() => setViewMode('portrait')}
                >
                  竖屏 9:16
                </button>
                {uiMode === 'pro' && (
                  <button
                    type="button"
                    className={viewMode === 'split' ? 'active' : ''}
                    onClick={() => setViewMode('split')}
                  >
                    ⚖️ 双版对比
                  </button>
                )}
              </div>

              {/* Clean Status Pill -> Click to expand GPU Profiler & Commercial Economy Sandbox! */}
              <div className="popover-wrap" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  data-testid="open-profiler-popover"
                  style={{ padding: '4px 10px', fontSize: 11.5, borderRadius: 999 }}
                  onClick={() => {
                    setProfilerOpen(v => !v);
                    setMoreMenuOpen(false);
                  }}
                  title="点击展开商业性能剖析器（DrawCall / 显存 / 低端机模拟 / 存档金币测试）"
                >
                  <span
                    className="status-dot"
                    style={telemetry.lowEndSim ? { background: '#fbbf24', boxShadow: '0 0 8px #fbbf24' } : undefined}
                  />
                  <span>
                    {telemetry.fps || 60} FPS{uiMode === 'pro' ? ` · DC ${telemetry.drawCalls || 4}` : ''} ▾
                  </span>
                </button>

                {profilerOpen && (
                  <div className="profiler-popover">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5, color: 'var(--text-main)' }}>📊 商业性能与存档经济沙盒</strong>
                      <span style={{ fontSize: 10.5, color: 'var(--emerald-ok)' }}>WebGL2 实时遥测</span>
                    </div>
                    <div className="profiler-grid">
                      <div className="profiler-stat">
                        <span>实时帧率 (FPS)</span>
                        <strong>{telemetry.fps || 60} FPS</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>渲染批次 (DrawCalls)</span>
                        <strong>{telemetry.drawCalls || 4} 批</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>估算纹理显存 (VRAM)</span>
                        <strong>{telemetry.vramMb || 6.8} MB</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>活动实体节点</span>
                        <strong>{telemetry.entityCount || 0} 个</strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="toggle-lowend-sim"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        fontSize: 12,
                        borderColor: telemetry.lowEndSim ? '#fbbf24' : undefined,
                        color: telemetry.lowEndSim ? '#fde68a' : undefined
                      }}
                      onClick={() => postToStage({ type: 'set-lowend-sim', enabled: !telemetry.lowEndSim })}
                    >
                      {telemetry.lowEndSim
                        ? '🟢 关闭低端手机降频模拟（恢复满帧）'
                        : '🐢 模拟千元低端安卓机 (30FPS 压力测试)'}
                    </button>

                    <div
                      style={{
                        borderTop: '1px solid var(--border-subtle)',
                        paddingTop: 8,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6
                      }}
                    >
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        💰 跨局存档 (`wing.save`) 商业数值联调：当前星币{' '}
                        <strong>{telemetry.saveData?.coins ?? 0}</strong>
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          data-testid="btn-grant-coins"
                          className="btn-spark"
                          style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                          onClick={() => {
                            postToStage({ type: 'grant-test-save', patch: { coins: 1000 } });
                            notify('💰 已向本地存档发放 +1000 测试星币！');
                          }}
                        >
                          +1000 测试星币
                        </button>
                        <button
                          type="button"
                          data-testid="btn-reset-save"
                          style={{ justifyContent: 'center', fontSize: 11.5 }}
                          onClick={() => {
                            postToStage({ type: 'reset-save' });
                            notify('🧹 已清空跨局存档，重回第 1 次新手开局状态');
                          }}
                        >
                          🧹 清档重测
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            className="stage-viewport-wrap"
            style={{ position: 'relative' }}
            onDragOver={e => {
              e.preventDefault();
              if (!draggingOverStage) setDraggingOverStage(true);
            }}
            onDragLeave={() => setDraggingOverStage(false)}
            onDrop={e => {
              e.preventDefault();
              setDraggingOverStage(false);
              if (e.dataTransfer?.files?.length) {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const normX = Math.max(0.1, Math.min(0.9, (e.clientX - rect.left) / Math.max(1, rect.width)));
                const normY = Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / Math.max(1, rect.height)));
                const stageW = bundle?.project?.width || 960;
                const stageH = bundle?.project?.height || 540;
                void handleDroppedLocalFiles(e.dataTransfer.files, { x: normX * stageW, y: normY * stageH });
              }
            }}
          >
            {draggingOverStage && (
              <div className="stage-drop-overlay" data-testid="stage-drop-overlay">
                <strong style={{ fontSize: 16, color: 'var(--accent-text)' }}>
                  📥 松开即可将本地美术 / Spine 骨骼 / 音效直接挂载上台
                </strong>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  支持 Spine (.json + .atlas + .png)、PNG 图集/序列帧、单张角色/道具贴图（直落当前坐标）、MP3/WAV 音频
                </span>
              </div>
            )}
            {viewMode === 'split' && (
              <div className="canvas-frame split">
                <div className="split-tag">对照基线 r{compareRev}</div>
                <iframe
                  ref={compareIframeRef}
                  title="历史对照版本舞台"
                  sandbox="allow-scripts allow-same-origin"
                  src={
                    previewOrigin
                      ? `${previewOrigin}/stage.html?project=${encodeURIComponent(activeId)}&rev=${compareRev}&t=${stageReloadToken}`
                      : undefined
                  }
                />
              </div>
            )}

            <div className={`canvas-frame ${viewMode === 'split' ? 'split' : viewMode}`}>
              {viewMode === 'split' && (
                <div className="split-tag" style={{ borderColor: 'rgba(251,191,36,0.6)', color: 'var(--gold-text)' }}>
                  当前最新 r{bundle?.project?.revision || 1}
                </div>
              )}
              {stageError && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 16,
                    zIndex: 30,
                    background: 'rgba(69,10,10,0.92)',
                    border: '1px solid #f87171',
                    borderRadius: 10,
                    padding: 14,
                    color: '#fecaca',
                    fontSize: 12.5
                  }}
                >
                  <strong>舞台脚本异常：</strong> {stageError}
                  <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={autoHealing}
                      onClick={() => void triggerSilentAutoHeal(activeId, stageError, true)}
                    >
                      {autoHealing ? '🩹 静默自愈中…' : '🩹 立即自愈修复（保留锁定参数）'}
                    </button>
                    <button type="button" onClick={() => handleSendIterate(`修复运行异常: ${stageError}`)}>
                      🔧 对话定向修复
                    </button>
                  </div>
                </div>
              )}
              <iframe
                ref={mainIframeRef}
                data-testid="main-stage-iframe"
                title="Egret 7 主舞台"
                sandbox="allow-scripts allow-same-origin"
                src={
                  previewOrigin
                    ? `${previewOrigin}/stage.html?project=${encodeURIComponent(activeId)}&t=${stageReloadToken}`
                    : undefined
                }
              />
            </div>
          </div>

          {/* Context-Sensitive Bottom Stage Bar: Ultra-Clean When Playing, Direct Canvas Level Editor When Paused! */}
          <div className={`causal-bar ${paused ? 'edit-mode-bar' : ''}`}>
            <div className="causal-controls">
              <div className="causal-left">
                <button
                  type="button"
                  data-testid="btn-pause-resume"
                  className={paused ? 'btn-primary' : 'btn-spark'}
                  onClick={() => {
                    const next = !paused;
                    setPaused(next);
                    setInspectMode(next);
                    setEditTool('move');
                    if (!next) setActiveScrubIdx(null);
                    if (!next && hasMarks) notify('✏️ 继续玩后画面变了，这一帧上的圈画和批注已清除');
                    postToStage({ type: 'set-paused', paused: next, inspect: next });
                  }}
                >
                  {paused ? '▶ 完成编辑 · 继续玩' : '⏸ 暂停并拖拽改画面'}
                </button>

                {!paused ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveScrubIdx(null);
                        setPaused(false);
                        setInspectMode(false);
                        postToStage({ type: 'restart' }, viewMode === 'split');
                      }}
                    >
                      🔄 重开
                    </button>

                    {uiMode === 'pro' && (
                      <button
                        type="button"
                        title="以相同随机种子重放刚才 5 秒真实按键对比手感"
                        onClick={() => {
                          setActiveScrubIdx(null);
                          setPaused(false);
                          setInspectMode(false);
                          postToStage({ type: 'replay-recent', seconds: 5 }, viewMode === 'split');
                          notify('⏪ 正在重放刚才 5 秒真实操作序列…');
                        }}
                      >
                        ⏪ 重放 5s
                      </button>
                    )}

                    <span
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      🎮 {bundle?.project?.controls || '方向键 / WASD 或触屏操作，空格释放战技'}
                    </span>
                  </>
                ) : (
                  /* Direct Canvas Manipulation & Level Prop Spawner Toolbar (Only appears when paused!) */
                  <>
                    <button
                      type="button"
                      data-testid="btn-point-inspect"
                      className={editTool === 'move' ? 'btn-inspect-active' : ''}
                      onClick={() => chooseEditTool('move')}
                    >
                      ✋ 拖拽/缩放
                    </button>
                    <button
                      type="button"
                      data-testid="btn-mark-pen"
                      className={editTool === 'mark:pen' ? 'btn-inspect-active' : ''}
                      title="在画面上按住拖动，圈出或指向要改的地方"
                      onClick={() => chooseEditTool('mark:pen')}
                    >
                      ✏️ 圈画
                    </button>
                    <button
                      type="button"
                      data-testid="btn-mark-pin"
                      className={editTool === 'mark:pin' ? 'btn-inspect-active' : ''}
                      title="点一下放一个编号钉，在导播台写这里要改什么"
                      onClick={() => chooseEditTool('mark:pin')}
                    >
                      📍 钉批注
                    </button>

                    {bundle?.project?.mode !== '3d' && (
                      <>
                        <div className="mode-pill" style={{ display: 'inline-flex', padding: 2, gap: 2 }}>
                          <button
                            type="button"
                            data-testid="tab-edit-props"
                            className={stageEditCategory === 'props' ? 'active' : ''}
                            style={{ padding: '3px 8px', fontSize: 11.5 }}
                            onClick={() => setStageEditCategory('props')}
                          >
                            🗺️ 关卡机关
                          </button>
                          <button
                            type="button"
                            data-testid="tab-edit-ui"
                            className={stageEditCategory === 'ui' ? 'active' : ''}
                            style={{ padding: '3px 8px', fontSize: 11.5 }}
                            onClick={() => {
                              setStageEditCategory('ui');
                              if (!safeGuideVisible) {
                                setSafeGuideVisible(true);
                                postToStage({ type: 'set-safe-guide', visible: true });
                              }
                            }}
                          >
                            🖼️ 拼游戏 UI
                          </button>
                        </div>

                        {stageEditCategory === 'props' ? (
                          <>
                            <button
                              type="button"
                              data-testid="btn-place-bumper"
                              className={editTool === 'place:bumper' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'bumper' })}
                              title="往舞台放入一个弹簧跳板，可直接拖动摆放到任意位置"
                            >
                              ➕ 弹簧跳板
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-coin"
                              className={editTool === 'place:coin' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'coin' })}
                              title="往舞台放入一枚可拾取入库的星芒金币"
                            >
                              ➕ 星币
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-shield"
                              className={editTool === 'place:shield' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'shield' })}
                              title="往舞台放入一颗 4.5s 圣盾护体晶球"
                            >
                              ➕ 圣盾
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-hazard"
                              className={editTool === 'place:hazard' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'hazard' })}
                              title="往舞台放入一个激光尖刺障碍机关"
                            >
                              ➕ 尖刺机关
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              data-testid="btn-add-ui-currency"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'currency-bar' })}
                              title="放入顶部金币/体力资源胶囊（自动绑定左上安全区）"
                            >
                              ➕ 💰 资源胶囊
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-hp"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'hp-bar' })}
                              title="放入九宫格护盾/血量进度条"
                            >
                              ➕ ❤️ 血条进度
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-btn"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'scale9-btn' })}
                              title="放入带红点角标的九宫格按钮（自动避让右上角微信胶囊）"
                            >
                              ➕ 🔘 九宫格红点钮
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-popup"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'popup-panel' })}
                              title="放入九宫格 2×3 福利/背包弹窗面板（试玩时点击可领金币并关窗）"
                            >
                              ➕ 🪟 背包/福利弹窗
                            </button>
                            <button
                              type="button"
                              data-testid="btn-toggle-safe-guide"
                              className={safeGuideVisible ? 'btn-inspect-active' : ''}
                              onClick={() => {
                                const next = !safeGuideVisible;
                                setSafeGuideVisible(next);
                                postToStage({ type: 'set-safe-guide', visible: next });
                              }}
                              title="显示/隐藏刘海灵动岛与微信小游戏右上角 87×32 原生胶囊禁区参考框"
                            >
                              📱 胶囊安全框
                            </button>
                          </>
                        )}

                        {(telemetry.hasLayoutEdits ||
                          bundle?.layout?.props?.length > 0 ||
                          bundle?.layout?.uiWidgets?.length > 0) && (
                          <button
                            type="button"
                            data-testid="btn-reset-layout"
                            style={{ color: '#fda4af' }}
                            onClick={() => void handleResetLayout()}
                          >
                            ↩ 还原布局
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Live UI Widget Safe-Area Anchor, Red-Dot Badge & Click Action Inspector */}
            {paused && selectedEntity?.isUiWidget && selectedEntity?.uiSpec && (
              <div
                data-testid="ui-widget-inspector"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  padding: '6px 10px',
                  marginTop: 6,
                  borderRadius: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-accent)',
                  fontSize: 11.5
                }}
              >
                <strong style={{ color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>🖼️ UI 属性与锚点：</strong>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>文案</span>
                  <input
                    type="text"
                    data-testid="ui-input-text"
                    className="field-input"
                    style={{ width: 126, padding: '3px 7px', fontSize: 11.5 }}
                    value={selectedEntity.uiSpec.text || ''}
                    onChange={e => {
                      const val = e.target.value;
                      setSelectedEntity(prev =>
                        prev ? { ...prev, label: val, uiSpec: { ...prev.uiSpec, text: val } } : null
                      );
                      postToStage({ type: 'update-ui-widget', widgetId: selectedEntity.id, patch: { text: val } });
                    }}
                  />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>安全区锚点</span>
                  <select
                    data-testid="ui-select-anchor"
                    className="field-input"
                    style={{ width: 178, padding: '3px 6px', fontSize: 11.5 }}
                    value={selectedEntity.uiSpec.anchor || 'free'}
                    onChange={e => {
                      const anchor = e.target.value;
                      setSelectedEntity(prev => (prev ? { ...prev, uiSpec: { ...prev.uiSpec, anchor } } : null));
                      postToStage({ type: 'update-ui-widget', widgetId: selectedEntity.id, patch: { anchor } });
                    }}
                  >
                    <option value="free">✋ 自由拖拽坐标</option>
                    <option value="top-left-safe">↖ 左上安全区 (避刘海)</option>
                    <option value="top-center-safe">⬆ 顶部居中安全区</option>
                    <option value="top-right-capsule-safe">↗ 右上避让微信胶囊 (87×32)</option>
                    <option value="bottom-left-safe">↙ 左下拇指热区</option>
                    <option value="bottom-right-safe">↘ 右下拇指热区 (避Home条)</option>
                    <option value="center">🎯 屏幕正中弹窗位</option>
                  </select>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>红点</span>
                  <input
                    type="text"
                    data-testid="ui-input-badge"
                    placeholder="空则无红点"
                    className="field-input"
                    style={{ width: 76, padding: '3px 7px', fontSize: 11.5 }}
                    value={selectedEntity.uiSpec.badge ?? ''}
                    onChange={e => {
                      const badge = e.target.value;
                      setSelectedEntity(prev => (prev ? { ...prev, uiSpec: { ...prev.uiSpec, badge } } : null));
                      postToStage({ type: 'update-ui-widget', widgetId: selectedEntity.id, patch: { badge } });
                    }}
                  />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>点击交互</span>
                  <select
                    data-testid="ui-select-action"
                    className="field-input"
                    style={{ width: 162, padding: '3px 6px', fontSize: 11.5 }}
                    value={selectedEntity.uiSpec.action || 'none'}
                    onChange={e => {
                      const action = e.target.value;
                      setSelectedEntity(prev => (prev ? { ...prev, uiSpec: { ...prev.uiSpec, action } } : null));
                      postToStage({ type: 'update-ui-widget', widgetId: selectedEntity.id, patch: { action } });
                    }}
                  >
                    <option value="open-popup">🪟 点击弹出福利面板</option>
                    <option value="claim-popup">🎁 点击领 88 金币并关窗</option>
                    <option value="rewarded-ad">📺 点击拉起激励视频 (+150币)</option>
                    <option value="buff-burst">🛡️ 点击激活 5s 无敌护盾</option>
                    <option value="none">🔸 仅展示 (无点击事件)</option>
                  </select>
                </label>
              </div>
            )}

            {/* 15s Causal Timeline Track: Shown in Pro Mode so Simple Mode stays 100% calm & uncluttered! */}
            {uiMode === 'pro' && (
              <div className="timeline-track" aria-label="15秒因果事件流">
                <span className="timeline-prefix" data-testid="timeline-prefix">
                  ⏱ 因果{' '}
                  {Number(telemetry.time || 0)
                    .toFixed(1)
                    .padStart(5, ' ')}
                  s
                </span>
                {(() => {
                  const latestEv =
                    telemetry.latestEvent || (telemetry.events || [])[(telemetry.events || []).length - 1];
                  return (
                    <span
                      className="timeline-latest"
                      data-testid="timeline-latest"
                      onClick={() => {
                        if (!latestEv) return;
                        setPaused(true);
                        setInspectMode(true);
                        postToStage({ type: 'set-paused', paused: true, inspect: true });
                      }}
                    >
                      {latestEv
                        ? `⚡ 最新 ${Number(latestEv.time || 0).toFixed(1)}s · ${latestEv.label}`
                        : '⚡ 最新动态：试玩点击自动记录'}
                    </span>
                  );
                })()}
                {(telemetry.events || []).map((ev: any) => (
                  <span
                    key={ev.id}
                    className={`event-chip ${ev.kind}`}
                    onClick={() => {
                      setPaused(true);
                      setInspectMode(true);
                      postToStage({ type: 'set-paused', paused: true, inspect: true });
                    }}
                  >
                    {Number(ev.time || 0).toFixed(1)}s · {ev.label}
                  </span>
                ))}
                {snapshots.length > 0 &&
                  paused &&
                  snapshots.slice(-5).map((snap, idx) => (
                    <span
                      key={`snap-${snap.frame}-${idx}`}
                      className="event-chip"
                      style={activeScrubIdx === idx ? { borderColor: '#fbbf24', color: 'var(--gold-text)' } : undefined}
                      onClick={() => {
                        setActiveScrubIdx(idx);
                        postToStage({ type: 'scrub-snapshot', snapshot: snap });
                      }}
                    >
                      🖼 快照 {Number(snap.time || 0).toFixed(1)}s
                    </span>
                  ))}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: the co-director's desk (3 tabs in Simple Mode, 4 in Pro Mode) */}
        <aside className="companion-dock" aria-label="副导演台" data-testid="codirector-desk">
          <div className="desk-title" aria-hidden="true">
            🎬 副导演台
          </div>
          <div
            className="dock-tabs"
            role="tablist"
            style={{ gridTemplateColumns: uiMode === 'pro' ? 'repeat(4, 1fr)' : 'repeat(3, 1fr)' }}
          >
            <button
              type="button"
              className={`dock-tab ${dockTab === 'chat' ? 'active' : ''}`}
              onClick={() => setDockTab('chat')}
            >
              💬 对话改游戏
            </button>
            <button
              type="button"
              className={`dock-tab ${dockTab === 'tuning' ? 'active' : ''}`}
              onClick={() => setDockTab('tuning')}
            >
              🎛️ 手感与配表
            </button>
            <button
              type="button"
              className={`dock-tab ${dockTab === 'assets' ? 'active' : ''}`}
              onClick={() => setDockTab('assets')}
            >
              🎨 换美术音效
            </button>
            {uiMode === 'pro' && (
              <button
                type="button"
                className={`dock-tab ${dockTab === 'memory' ? 'active' : ''}`}
                onClick={() => setDockTab('memory')}
              >
                🧠 记忆与设定
              </button>
            )}
          </div>

          {showOnboarding && uiMode === 'simple' && (
            <div className="onboarding-strip" data-testid="onboarding-strip">
              <span>
                🌱 <strong>新手三步：</strong>① 在舞台上直接开玩 → ② 点「暂停」在舞台上摆机关，或在导播台打字改玩法 → ③
                点右上「发布」出小游戏
              </span>
              <button
                type="button"
                style={{
                  padding: '1px 6px',
                  fontSize: 10.5,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  flexShrink: 0
                }}
                onClick={() => setShowOnboarding(false)}
                title="收起新手引导"
              >
                ✕
              </button>
            </div>
          )}

          {(() => {
            // The main model: none set, not tested, or failing, first on the desk whatever its tab. Put off until the
            // browser session ends, by its kind.
            const notice = mainModelNotice(byokStatus);
            if (!notice || mainModelLater === notice.kind) return null;
            return (
              <div className={`main-model-reminder ${notice.kind}`} data-testid="main-model-reminder" role="status">
                <span>{notice.kind === 'missing' ? '🔑 ' : '⚠️ '}</span>
                <span className="main-model-reminder-text">{notice.text}</span>
                {notice.kind === 'untested' ? (
                  <button
                    type="button"
                    className="btn-primary"
                    data-testid="main-model-test"
                    disabled={testingMainModel}
                    onClick={() => void handleTestMainModel(byokStatus.mainModel.id)}
                  >
                    {testingMainModel ? '测试中…' : '测试'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    data-testid="main-model-open"
                    onClick={openMainModelSettings}
                  >
                    {notice.kind === 'missing' ? '去设置' : '去检查'}
                  </button>
                )}
                <button type="button" data-testid="main-model-later" onClick={() => remindMainModelLater(notice.kind)}>
                  稍后
                </button>
              </div>
            );
          })()}

          {/* TAB 1: Chat + Proactive Co-Director */}
          {dockTab === 'chat' && (
            <div className="dock-body">
              <div className="scroll-pane">
                {/* Proactive Co-Director Feed */}
                {(bundle?.coDirectorCards || []).length > 0 && (
                  <div className="codirector-box">
                    {(bundle.coDirectorCards as CoDirectorCard[]).map(card => (
                      <div key={card.id} className={`cd-card ${card.kind}`}>
                        <div className="cd-header">
                          <span className="cd-badge">{card.badge}</span>
                          {/* A step of the game's own plan is not a taste to dismiss. */}
                          {card.kind !== 'milestone' && (
                            <button
                              type="button"
                              style={{
                                padding: '1px 6px',
                                fontSize: 10.5,
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-muted)'
                              }}
                              onClick={() => handleDismissCard(card)}
                              title="忽略并记入排除偏好"
                            >
                              ✕ 忽略
                            </button>
                          )}
                        </div>
                        <div className="cd-title">{card.title}</div>
                        <div className="cd-reason">{card.reason}</div>
                        <div className="cd-actions">
                          {card.actionPrompt && (
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '4px 10px', fontSize: 11.5 }}
                              disabled={iterating}
                              data-testid={card.kind === 'milestone' ? 'build-next-milestone' : undefined}
                              onClick={() =>
                                handleSendIterate(card.actionPrompt, card.sparkId, card.geneId, card.milestone)
                              }
                            >
                              {card.kind === 'milestone' ? '🧱 搭建这一步' : '⚡ 一键试做此建议'}
                            </button>
                          )}
                          {card.pinSuggestion && (
                            <button
                              type="button"
                              className="btn-spark"
                              style={{ padding: '4px 10px', fontSize: 11.5 }}
                              onClick={() =>
                                togglePin(
                                  {
                                    key: card.pinSuggestion!.key,
                                    label: card.pinSuggestion!.label,
                                    value: card.pinSuggestion!.value,
                                    min: 0,
                                    max: 100,
                                    step: 1
                                  },
                                  false
                                )
                              }
                            >
                              📌 立即锁定该手感
                            </button>
                          )}
                        </div>
                        {card.kind === 'milestone' && Array.isArray(bundle?.project?.plan?.milestones) && (
                          <RoadmapEditor
                            milestones={bundle.project.plan.milestones}
                            busy={iterating}
                            onEdit={change => void handleEditRoadmap(change)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Conversation History */}
                {(bundle?.chat || []).length === 0 && (
                  <div className="chat-msg assistant">
                    👋 欢迎来到 <strong>Egret Wing</strong>！中间的舞台正在以 60 FPS 实时运行《{bundle?.project?.title}
                    》。
                    {'\n\n'}你可以直接边玩边说修改想法，或点击左下角<strong>「🎯 点选画面对象」</strong>
                    直接指着角色局部精修；底层 CLI 与 MCP 全程无感自动调度，所有已锁定的 📌 手感参数均受硬保护。
                  </div>
                )}
                {(bundle?.chat || []).map((m: any) => (
                  <div key={m.id} className={`chat-msg ${m.role}`}>
                    <div>{m.text}</div>
                    {Array.isArray(m.meta?.patchedFiles) && m.meta.patchedFiles.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                        {m.meta.patchedFiles.map((pf: any, idx: number) => (
                          <button
                            key={idx}
                            type="button"
                            className="patch-diff-chip"
                            data-testid={`patch-chip-${pf.file}`}
                            onClick={() => {
                              const found = (bundle?.sourceFiles || []).find((sf: any) => sf.path === pf.file);
                              if (found) {
                                setCodeFileTab(found.path);
                                setSourceEditorDraft(found.content);
                              }
                              setCodeModal(true);
                            }}
                            title="点击在多文件 TypeScript 模块编辑器中查看该模块"
                          >
                            ⚡ {pf.file} ({pf.deltaSummary || `+${pf.addedLines}/-${pf.removedLines}`})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {(iterating || autoHealing) && (
                  <AgentRunView
                    testId="agent-progress-banner"
                    progress={agentProgress}
                    run={agentRun}
                    now={clockNow}
                    fallback="⚡ 智能体正在推演与合成舞台代码…"
                  />
                )}
                <div ref={chatEndRef} />
              </div>

              {/* The director's desk: where the creator says what to change, with the marks on the stage. */}
              <div className="chat-composer" role="group" aria-label="导播台" data-testid="director-desk">
                <div className="desk-title" aria-hidden="true">
                  🎙️ 导播台
                </div>
                {hasMarks && (
                  <div className="marks-panel" data-testid="marks-panel">
                    <div className="marks-head">
                      <span>
                        ✏️ 画面批注
                        {marks.strokes > 0 && ` · 圈画 ${marks.strokes} 笔`}
                        {marks.pins.length > 0 && ` · ${marks.pins.length} 个钉`}
                      </span>
                      <span className="marks-actions">
                        <button
                          type="button"
                          data-testid="marks-undo"
                          disabled={iterating}
                          onClick={() => postToStage({ type: 'marks-undo' })}
                        >
                          ↶ 撤销
                        </button>
                        <button
                          type="button"
                          data-testid="marks-clear"
                          disabled={iterating}
                          onClick={() => postToStage({ type: 'marks-clear' })}
                        >
                          清除
                        </button>
                      </span>
                    </div>
                    {marks.pins.map(pin => (
                      <div key={pin.id} className="mark-pin-row">
                        <span className="mark-pin-badge">{pin.n}</span>
                        <div className="mark-pin-body">
                          {pin.entity && <span className="mark-pin-entity">🎯 {pin.entity.label}</span>}
                          <input
                            data-testid={`mark-note-${pin.n}`}
                            value={markNotes[pin.id] || ''}
                            maxLength={300}
                            disabled={iterating}
                            placeholder="这里要改什么…"
                            onChange={e => {
                              const note = e.target.value;
                              setMarkNotes(notes => ({ ...notes, [pin.id]: note }));
                            }}
                            onKeyDown={e => {
                              // Enter that picks a word of an input method is not a request to submit.
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void handleSendIterate();
                              }
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          className="mark-pin-remove"
                          aria-label={`删除钉 ${pin.n}`}
                          disabled={iterating}
                          onClick={() => postToStage({ type: 'marks-remove', id: pin.id })}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <div className="marks-hint">
                      {hasMarkNote || chatText.trim()
                        ? '提交时，带圈画和编号钉的画面截图会和这些说明一起交给 AI。'
                        : '在钉旁或导播台写一句要改什么，再提交。'}
                    </div>
                  </div>
                )}

                {selectedEntity && (
                  <div className="selected-entity-chip">
                    <span>
                      🎯 已锁定舞台对象：<strong>{selectedEntity.label}</strong> ({selectedEntity.role})
                    </span>
                    <button
                      type="button"
                      style={{ padding: '1px 6px', fontSize: 11 }}
                      onClick={() => {
                        setSelectedEntity(null);
                        postToStage({ type: 'clear-selection' });
                      }}
                    >
                      取消选中
                    </button>
                  </div>
                )}

                {chatAttachments.length > 0 && (
                  <div className="attachment-grid">
                    {chatAttachments.map((att, idx) => (
                      <span key={idx} className="att-chip">
                        📎 {att.name}
                        <button
                          type="button"
                          style={{ padding: '0 4px', border: 'none', background: 'transparent' }}
                          onClick={() => setChatAttachments(list => list.filter((_, i) => i !== idx))}
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="quick-prompts">
                  {activeId === 'catch-the-moon' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendIterate('满月升空时让发光的银河飞鱼群跃出舞台谢幕！')}
                      >
                        🐟 满月飞鱼谢幕
                      </button>
                      <button type="button" onClick={() => handleSendIterate('把接球容错调宽一点，节奏更惬意')}>
                        🎯 放宽接球判定
                      </button>
                    </>
                  )}
                  {activeId === 'mist-ferry' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendIterate('在河道中央增加青芦苇隐蔽湾，驶入可隐身躲开河灵')}
                      >
                        🌿 加芦苇隐身湾
                      </button>
                      <button type="button" onClick={() => handleSendIterate('水纹预警提前半秒，留出变向反应时间')}>
                        ⏱ 预警提前半秒
                      </button>
                    </>
                  )}
                  {/* The same mechanics are not offered to every game: the co-director's desk offers the genes that
                      fit this one. */}
                </div>

                <div className="composer-input-row">
                  <textarea
                    data-testid="chat-input"
                    placeholder={
                      selectedEntity
                        ? `针对「${selectedEntity.label}」直接描述你想改的外观、动作或规则…`
                        : '说一句修改想法，或记住一条跨项目习惯（如“以后所有游戏都不要开场弹窗”）…'
                    }
                    value={chatText}
                    disabled={iterating}
                    onChange={e => setChatText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendIterate();
                      }
                    }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <label
                      style={{
                        cursor: 'pointer',
                        padding: '5px 9px',
                        borderRadius: 7,
                        fontSize: 11.5,
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        textAlign: 'center'
                      }}
                      title="附带参考图或短视频"
                    >
                      🖼 附图
                      <input
                        type="file"
                        hidden
                        accept="image/*,video/*"
                        multiple
                        onChange={async e => {
                          const files = Array.from(e.target.files || []);
                          e.target.value = '';
                          const items = await Promise.all(files.map(fileToAttachment));
                          setChatAttachments(prev => [...prev, ...items]);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="chat-send"
                      className="btn-primary"
                      disabled={iterating || (!chatText.trim() && !(hasMarks && hasMarkNote))}
                      onClick={() => void handleSendIterate()}
                    >
                      {iterating ? '进化中…' : hasMarks ? '提交批注 ↗' : '发送 ↗'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Zero-Reload Live Tuning Sliders + Spreadsheet Data Tables (`tables.json`) */}
          {dockTab === 'tuning' && (
            <div className="dock-body">
              <div className="scroll-pane">
                <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                  <button
                    type="button"
                    data-testid="subtab-sliders"
                    style={{ justifyContent: 'center' }}
                    className={tuningSubTab === 'sliders' ? 'active' : ''}
                    onClick={() => setTuningSubTab('sliders')}
                  >
                    🎚️ 实时手感滑块
                  </button>
                  <button
                    type="button"
                    data-testid="subtab-tables"
                    style={{ justifyContent: 'center' }}
                    className={tuningSubTab === 'tables' ? 'active' : ''}
                    onClick={() => setTuningSubTab('tables')}
                  >
                    📊 数值配表 ({Object.keys(bundle?.tables || {}).length})
                  </button>
                </div>

                {tuningSubTab === 'sliders' ? (
                  <>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      拖动滑块<strong>零重载（0ms）</strong>实时改变运行中的游戏手感。满意后点 <strong>📌 锁定</strong>
                      ，后续 AI 改码将强制保留你的手调值。
                    </div>

                    {(bundle?.tuning?.presets || []).length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {bundle.tuning.presets.map((pr: any) => (
                          <button key={pr.id} type="button" onClick={() => applyPreset(pr.values)}>
                            ⚡ {pr.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {groupedParams.map(([groupName, list]) => (
                      <div key={groupName} className="tuning-group">
                        <div className="tuning-group-title">{groupName}</div>
                        {list.map(param => {
                          const isPinned = pinnedSet.has(param.key);
                          const highlighted = selectedEntity?.tunableKeys?.includes(param.key);
                          return (
                            <div
                              key={param.key}
                              className={`slider-row ${isPinned ? 'pinned' : ''}`}
                              style={
                                highlighted ? { outline: '1px solid #22d3ee', borderRadius: 8, padding: 6 } : undefined
                              }
                            >
                              <div className="slider-head">
                                <span>{param.label}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span className="slider-val">{param.value}</span>
                                  <button
                                    type="button"
                                    className={`pin-btn ${isPinned ? 'active' : ''}`}
                                    onClick={() => togglePin(param, isPinned)}
                                  >
                                    {isPinned ? '🔒 已锁' : '📌 锁定'}
                                  </button>
                                </div>
                              </div>
                              <input
                                type="range"
                                min={param.min}
                                max={param.max}
                                step={param.step}
                                value={param.value}
                                onChange={e => handleSliderChange(param.key, Number(e.target.value))}
                              />
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </>
                ) : (
                  /* Spreadsheet-Like Commercial Data Table Editor (`tables.json`) */
                  <>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      像填 Excel 表格一样直接修改怪物血量、金币掉落或装备升级价格，<strong>舞台 0ms 热生效</strong>
                      并自动保存至独立 <code>tables.json</code>。
                    </div>

                    {Object.keys(bundle?.tables || {}).length === 0 ? (
                      <div className="section-card" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        当前单局作品暂未挂载独立配表。可切换至<strong>《星穹铁匠铺 · 商业多场景版》</strong>
                        体验完整怪物与锻造双配表，或在导播台说“把怪物数值抽成独立配表”。
                      </div>
                    ) : (
                      Object.entries<any>(bundle?.tables || {}).map(([tKey, tVal]) => {
                        const rows: any[] = Array.isArray(tVal) ? tVal : tVal?.rows || [];
                        const label = !Array.isArray(tVal) && tVal?.label ? tVal.label : `📊 ${tKey}`;
                        const cols = rows.length > 0 ? Object.keys(rows[0]) : ['id', 'name', 'value'];
                        return (
                          <div key={tKey} className="section-card" data-testid={`table-card-${tKey}`}>
                            <div className="section-title">
                              <span>{label}</span>
                              <button
                                type="button"
                                style={{ padding: '2px 8px', fontSize: 11 }}
                                onClick={() => handleAddTableRow(tKey)}
                              >
                                + 新增一行
                              </button>
                            </div>
                            <div className="data-table-wrap">
                              <table className="data-table">
                                <thead>
                                  <tr>
                                    {cols.map(c => (
                                      <th key={c}>{c}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row, rIdx) => (
                                    <tr key={rIdx}>
                                      {cols.map(c => (
                                        <td key={c}>
                                          <input
                                            type={typeof row[c] === 'number' ? 'number' : 'text'}
                                            className="data-cell-input"
                                            data-testid={`cell-${tKey}-${rIdx}-${c}`}
                                            value={row[c] ?? ''}
                                            onChange={e => handleTableCellChange(tKey, rIdx, c, e.target.value)}
                                          />
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </>
                )}

                {/* Revisions & Split-Compare selector (Shown in Pro Mode or when >1 revisions exist) */}
                {(uiMode === 'pro' || (bundle?.revisions || []).length > 1) && (
                  <div className="section-card">
                    <div className="section-title">
                      <span>🗂 可回溯版本历史</span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        共 {(bundle?.revisions || []).length} 个快照
                      </span>
                    </div>
                    {(bundle?.revisions || [])
                      .slice()
                      .reverse()
                      .map((r: any) => (
                        <div key={r.revision} className="taste-tag">
                          <div>
                            <strong style={{ color: 'var(--accent-text)' }}>r{r.revision}</strong> · {r.summary}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {r.revision !== bundle?.project?.revision && (
                              <>
                                <button
                                  type="button"
                                  style={{ padding: '2px 7px', fontSize: 11 }}
                                  onClick={() => {
                                    setUiMode('pro');
                                    setCompareRev(r.revision);
                                    setViewMode('split');
                                    notify(`已开启 r${r.revision} 与当前 r${bundle?.project?.revision} 同屏对比`);
                                  }}
                                >
                                  ⚖️ 对比
                                </button>
                                <button
                                  type="button"
                                  style={{ padding: '2px 7px', fontSize: 11 }}
                                  onClick={async () => {
                                    const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/rollback`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ revision: r.revision })
                                    });
                                    const d = await res.json();
                                    if (d.bundle) {
                                      setBundle(d.bundle);
                                      setStageReloadToken(t => t + 1);
                                      notify(`已无损回退至 r${r.revision}（锁定的 📌 手感已自动保留）`);
                                    }
                                  }}
                                >
                                  回退
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: 4-Layer Living Memory & Spark Box */}
          {dockTab === 'memory' && (
            <div className="dock-body">
              <div className="scroll-pane">
                {/* Layer 0: Spark Capsules */}
                <div className="section-card">
                  <div className="section-title">
                    <span>💡 灵感胶囊盒 (Layer 0)</span>
                    <button
                      type="button"
                      className="btn-spark"
                      style={{ padding: '3px 9px', fontSize: 11 }}
                      onClick={openQuickSparkCapture}
                    >
                      + 秒记当前瞬间
                    </button>
                  </div>
                  {(bundle?.sparks || []).length === 0 && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      按 Alt+Space 随时记下灵光一闪，绝不打断正在运行的任务。
                    </div>
                  )}
                  {(bundle?.sparks || []).map((sp: SparkEntry) => (
                    <div
                      key={sp.id}
                      className="spark-item"
                      style={
                        sp.status === 'adopted' ? { opacity: 0.65, borderColor: 'rgba(52,211,153,0.4)' } : undefined
                      }
                    >
                      {sp.snapshotDataUrl && (
                        <img className="spark-thumb" src={sp.snapshotDataUrl} alt="试玩瞬间快照" />
                      )}
                      <div>
                        <span style={{ fontSize: 10.5, color: 'var(--gold-text)', marginRight: 6 }}>[{sp.scene}]</span>
                        <span>{sp.text}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {sp.status === 'adopted' ? '✅ 已融入工程' : '待激活胶囊'}
                        </span>
                        {sp.status !== 'adopted' && (
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '3px 9px', fontSize: 11 }}
                            disabled={iterating}
                            onClick={() => {
                              setDockTab('chat');
                              void handleSendIterate(`实现灵感胶囊中的想法：${sp.text}`, sp.id);
                            }}
                          >
                            ⚡ 融入当前游戏
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Layer 3: Creator Taste Profile */}
                <div className="section-card">
                  <div className="section-title">
                    <span>🧬 创作者跨项目偏好 (Layer 3)</span>
                    <select
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '2px 6px',
                        fontSize: 11
                      }}
                      value={tasteProfile?.proactivityMode || 'timely'}
                      onChange={async e => {
                        const res = await fetch('/api/memory/taste', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ proactivityMode: e.target.value })
                        });
                        const d = await res.json();
                        setTasteProfile(d.tasteProfile);
                        void loadProject(activeId, false);
                      }}
                    >
                      <option value="timely">副导演：适时轻提示</option>
                      <option value="co-create">副导演：积极共创</option>
                      <option value="quiet">副导演：安静免打扰</option>
                    </select>
                  </div>
                  {(tasteProfile?.traits || []).map((t: any) => (
                    <div key={t.id} className="taste-tag">
                      <div>
                        <strong style={{ color: 'var(--accent-text)' }}>[{t.category}]</strong> {t.rule}
                        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>{t.source}</div>
                      </div>
                      <button
                        type="button"
                        style={{ padding: '1px 6px', fontSize: 11 }}
                        onClick={async () => {
                          const res = await fetch('/api/memory/taste', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'remove', id: t.id })
                          });
                          const d = await res.json();
                          setTasteProfile(d.tasteProfile);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="field-input"
                      style={{ padding: '5px 8px', fontSize: 12 }}
                      placeholder="新增个人偏好，如：偏爱 80ms 强打击顿帧…"
                      value={newTasteText}
                      onChange={e => setNewTasteText(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newTasteText.trim()) return;
                        const res = await fetch('/api/memory/taste', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'add', category: '自定义口味', rule: newTasteText.trim() })
                        });
                        const d = await res.json();
                        setTasteProfile(d.tasteProfile);
                        setNewTasteText('');
                        notify('🧬 已记入跨项目创作偏好');
                      }}
                    >
                      添加
                    </button>
                  </div>
                </div>

                {/* Layer 2: Project Living Bible */}
                <div className="section-card">
                  <div className="section-title">
                    <span>📖 本作活体设定集 (Layer 2 · bible.md)</span>
                    <button
                      type="button"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={async () => {
                        await fetch('/api/memory/bible', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ projectId: activeId, content: bibleDraft })
                        });
                        notify('📖 作品设定集已保存并实时注入智能体上下文');
                      }}
                    >
                      保存设定
                    </button>
                  </div>
                  <textarea
                    className="field-textarea"
                    rows={5}
                    value={bibleDraft}
                    onChange={e => setBibleDraft(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: BYOK Asset Slots, Spine 4.x Pipeline & PNG Atlas Baker */}
          {dockTab === 'assets' && (
            <div className="dock-body">
              <div className="scroll-pane">
                {/* Local Drag-and-Drop Importer (Spine 4.x / TexturePacker / PNG Sequence / Audio) */}
                <label
                  data-testid="asset-dropzone"
                  className={`asset-dropzone ${draggingOverDock ? 'dragging' : ''}`}
                  onDragOver={e => {
                    e.preventDefault();
                    if (!draggingOverDock) setDraggingOverDock(true);
                  }}
                  onDragLeave={() => setDraggingOverDock(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setDraggingOverDock(false);
                    if (e.dataTransfer?.files?.length) {
                      void handleDroppedLocalFiles(e.dataTransfer.files, null);
                    }
                  }}
                >
                  <strong style={{ fontSize: 12.5, color: 'var(--accent-text)' }}>
                    {importingAssets ? '⏳ 正在解析并挂载资产…' : '📥 拖入或点选本地资产即刻上台（支持批量多选）'}
                  </strong>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {projectIs3d ? (
                      <>
                        这是 3D 游戏：这里支持 <strong>MP3/WAV</strong> 音乐音效；3D 模型请在下方的 3D
                        模型槽位上用「本地上传」放入 <code>.glb</code> 文件。
                      </>
                    ) : (
                      <>
                        原生支持 <strong>Spine 骨骼</strong> (<code>.json + .atlas + .png</code>)、
                        <strong>TexturePacker 图集</strong>、编号 <strong>PNG 序列帧</strong>、单张贴图与{' '}
                        <strong>MP3/WAV</strong> 音乐音效
                      </>
                    )}
                  </span>
                  <input
                    type="file"
                    data-testid="asset-file-input"
                    hidden
                    multiple
                    accept={
                      projectIs3d
                        ? '.mp3,.wav,.ogg,.m4a'
                        : '.png,.webp,.jpg,.jpeg,.svg,.json,.atlas,.mp3,.wav,.ogg,.m4a'
                    }
                    onChange={e => {
                      if (e.target.files?.length) {
                        void handleDroppedLocalFiles(e.target.files, null);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>

                <div className="section-card">
                  <div className="section-title">
                    <span>{projectIs3d ? '🎨 3D 模型、界面图片与音效槽位' : '🎨 渐进式多模态与 Spine 骨骼资产槽'}</span>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() => setNewSlotOpen(v => !v)}
                      >
                        {newSlotOpen ? '收起' : '➕ 新增槽位'}
                      </button>
                      <button type="button" style={{ padding: '2px 8px', fontSize: 11 }} onClick={openByokSettings}>
                        🔑 模型库
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {projectIs3d
                      ? '每个 3D 模型与音效先由游戏里的几何体和合成音立即可玩，随时用 3D 模型服务（混元3D / Tripo / Meshy 等）或上传 .glb 替换，模型会缩放到原来的形体大小并跟随它。同一类东西共用一个槽位，比如所有城池共用「城池」。界面上的头像、图标和地图是图片，可以重画或上传替换。'
                      : '每个角色、三维道具与音效先以 60FPS 程序化资产立即可玩，随时调用 13 家多模态模型（Flux / 即梦 / 万相 / 混元3D / Tripo / ElevenLabs / MiniMax 等）零重启热替换。'}
                  </div>

                  {newSlotOpen && (
                    <form
                      onSubmit={handleAddSlot}
                      className="spark-item"
                      style={{ borderColor: 'rgba(34,211,238,0.45)', gap: 7 }}
                    >
                      <strong style={{ fontSize: 12, color: 'var(--accent-text)' }}>新增多模态资产槽位</strong>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 126px', gap: 6 }}>
                        <input
                          className="field-input"
                          style={{ padding: '5px 8px', fontSize: 12 }}
                          placeholder="槽位名称，如：满月爆发特效音"
                          value={newSlotForm.label}
                          onChange={e => setNewSlotForm({ ...newSlotForm, label: e.target.value })}
                        />
                        <select
                          className="field-select"
                          data-testid="new-slot-kind"
                          value={slotKindFor(newSlotForm.kind, projectIs3d)}
                          onChange={e => setNewSlotForm({ ...newSlotForm, kind: e.target.value })}
                        >
                          {projectIs3d ? (
                            <>
                              <option value="model3d">🧊 3D 模型</option>
                              <option value="sprite2d">🖼 界面图片</option>
                            </>
                          ) : (
                            <option value="sprite2d">🖼 2D 精灵</option>
                          )}
                          <option value="audio_sfx">🔊 游戏音效</option>
                          <option value="audio_bgm">🎵 关卡配乐</option>
                        </select>
                      </div>
                      <input
                        className="field-input"
                        style={{ padding: '5px 8px', fontSize: 12 }}
                        placeholder="生成提示词 (Prompt)，中英文皆可…"
                        value={newSlotForm.prompt}
                        onChange={e => setNewSlotForm({ ...newSlotForm, prompt: e.target.value })}
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                          onClick={() => setNewSlotOpen(false)}
                        >
                          取消
                        </button>
                        <button type="submit" className="btn-primary" style={{ padding: '3px 10px', fontSize: 11.5 }}>
                          创建槽位
                        </button>
                      </div>
                    </form>
                  )}

                  {(bundle?.slots || []).map((slot: any) => {
                    const kind = slot.kind || 'sprite2d';
                    const isAudio = kind.startsWith('audio');
                    const is3d = kind === 'model3d';
                    const kindLabel = isAudio
                      ? kind === 'audio_bgm'
                        ? '🎵 关卡配乐'
                        : kind === 'audio_voice'
                          ? `🗣️ 台词配音${slot.line ? `：「${slot.line}」` : ''}`
                          : '🔊 游戏音效'
                      : is3d
                        ? '🧊 3D 网格'
                        : projectIs3d
                          ? '🖼 界面图片'
                          : '🖼 2D 精灵';
                    // A skeleton cannot show in a 3D game, nor a model in a 2D one.
                    const mismatch = projectIs3d ? kind === 'spine2d' : is3d;

                    return (
                      <div
                        key={slot.id}
                        className="spark-item"
                        style={{ borderColor: slot.animated ? 'rgba(251,191,36,0.42)' : 'var(--border-subtle)' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="cap-badge">{kindLabel}</span>
                            <strong>{slot.label}</strong>
                          </div>
                          <span
                            style={{
                              fontSize: 10.5,
                              color: slot.animated ? '#fde68a' : slot.url || slot.taskId ? '#34d399' : '#94a3b8'
                            }}
                          >
                            {slot.animated
                              ? '🎬 四态动态帧运行中'
                              : slot.url
                                ? isAudio
                                  ? '● 已替换音效'
                                  : is3d
                                    ? '● 已替换模型'
                                    : '● 已挂载贴图'
                                : slot.taskId
                                  ? '⏳ 云端建模中'
                                  : isAudio || is3d
                                    ? '○ 原生实时基底'
                                    : '○ 呼吸步态动态基底'}
                          </span>
                        </div>

                        {!isAudio && mismatch && (
                          <div
                            data-testid={`slot-mismatch-${slot.id}`}
                            style={{ fontSize: 11, color: 'var(--gold-text)' }}
                          >
                            {projectIs3d
                              ? '⚠️ 这是 3D 游戏：骨骼动画不会出现在画面里，请改用 3D 模型槽位。'
                              : '⚠️ 这是 2D 游戏：3D 模型不会出现在画面里，请改用 2D 精灵槽位。'}
                          </div>
                        )}

                        {slot.animated && slot.previewUrl && !isAudio && (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                            <img src={slot.previewUrl} alt={`${slot.label} 动态预览`} className="anim-strip-preview" />
                            <span
                              style={{
                                fontSize: 10.5,
                                color: slot.spineMeta ? 'var(--accent-text)' : 'var(--gold-text)'
                              }}
                            >
                              {slot.spineMeta
                                ? `🦴 Spine 4.1 骨骼运行中 (${slot.spineMeta.boneCount || 8} 根骨骼 · 动作: ${(slot.spineMeta.animations || ['idle', 'move', 'attack', 'hit']).join(' / ')})`
                                : '4态序列帧：待机A · 呼吸B · 疾行前倾 · 战技爆发（随速度与动作自动切换）'}
                            </span>
                          </div>
                        )}

                        {!slot.animated && slot.url && !isAudio && !slot.url.endsWith('.glb') && (
                          <img
                            src={slot.url}
                            alt={slot.label}
                            style={{
                              width: 72,
                              height: 72,
                              objectFit: 'contain',
                              alignSelf: 'center',
                              background: '#070b14',
                              borderRadius: 8,
                              padding: 4
                            }}
                          />
                        )}

                        {isAudio && (
                          <div
                            style={{ fontSize: 11, color: 'var(--text-secondary)' }}
                            data-testid={`slot-sounds-${slot.id}`}
                          >
                            替换游戏里的声音：
                            {Array.isArray(slot.sounds) && slot.sounds.length
                              ? slot.sounds.join('、')
                              : String(slot.id).startsWith('sfx-')
                                ? String(slot.id).slice(4)
                                : String(slot.id).endsWith('-bgm')
                                  ? '背景音乐'
                                  : '没有指定，不会替换游戏里的声音'}
                          </div>
                        )}

                        {slot.url && isAudio && (
                          <audio className="audio-preview" controls src={slot.url} preload="metadata" />
                        )}

                        {slot.taskId && (
                          <div style={{ fontSize: 11, color: 'var(--accent-text)' }}>
                            🧊 3D 任务 ID: <code>{slot.taskId}</code>
                          </div>
                        )}

                        {slot.glbUrl && (
                          <a
                            href={slot.glbUrl}
                            download={`${slot.id}.glb`}
                            style={{ fontSize: 11, color: '#34d399', textDecoration: 'underline' }}
                          >
                            📥 下载已生成的标准 .glb 三维网格模型
                          </a>
                        )}

                        {slot.glbUrl && (slot.clips?.length || slot.rigProblem) && (
                          <div
                            data-testid={`slot-moves-${slot.id}`}
                            style={{ fontSize: 11, color: slot.clips?.length ? '#34d399' : 'var(--text-secondary)' }}
                          >
                            {slot.clips?.length
                              ? `🦴 已绑骨骼，带动作：${slot.clips.join('、')}`
                              : `静态模型：没有绑上骨骼（${slot.rigProblem}）`}
                          </div>
                        )}

                        {slot.lastProvider && (
                          <div style={{ fontSize: 10.5, color: 'var(--gold-text)' }}>
                            最近生成源：{slot.lastProvider}
                          </div>
                        )}

                        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{slot.prompt}</div>

                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <select
                            className="field-select"
                            style={{ width: 'auto', padding: '4px 7px', fontSize: 11 }}
                            value={slotProviderChoice[slot.id] || 'auto'}
                            onChange={e => setSlotProviderChoice(prev => ({ ...prev, [slot.id]: e.target.value }))}
                          >
                            <option value="auto">⚡ 跟随全局路由</option>
                            {!isAudio && !is3d && (
                              <>
                                <option value="openai">OpenAI (gpt-image 2.5 / 2.6)</option>
                                <option value="gemini">Google Gemini (Nano Banana)</option>
                                <option value="fal">FAL.ai (Recraft / FLUX)</option>
                                <option value="doubao">字节即梦 Seedream 5.5</option>
                                <option value="qwen">阿里通义万相 2.7</option>
                                <option value="procedural-hd">内置高精矢量绘师</option>
                              </>
                            )}
                            {is3d && (
                              <>
                                <option value="tripo">Tripo 3D</option>
                                <option value="hunyuan3d">腾讯混元 3D</option>
                                <option value="meshy">Meshy AI</option>
                                <option value="rodin">Hyper3D Rodin</option>
                              </>
                            )}
                            {isAudio && (
                              <>
                                <option value="elevenlabs">ElevenLabs (音效/配音/配乐)</option>
                                <option value="minimax">MiniMax (海螺语音)</option>
                                <option value="procedural-wav">内置 44.1kHz 合成器</option>
                              </>
                            )}
                          </select>

                          <button
                            type="button"
                            data-testid={`btn-gen-${slot.id}`}
                            className="btn-primary"
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            disabled={slotGenerating === slot.id || slotGenerating === `${slot.id}:anim`}
                            onClick={() => handleGenerateSlot(slot.id, slot.prompt, false)}
                          >
                            {slotGenerating === slot.id
                              ? '生成中…'
                              : isAudio
                                ? '🎵 生成并热挂载'
                                : is3d
                                  ? '🧊 生成 3D 模型'
                                  : '✨ 生成静态贴图'}
                          </button>

                          {!isAudio && !is3d && (
                            <>
                              <button
                                type="button"
                                data-testid={`btn-anim-${slot.id}`}
                                className="btn-spark"
                                style={{ padding: '4px 9px', fontSize: 11.5 }}
                                disabled={Boolean(slotGenerating)}
                                onClick={() => handleGenerateSlot(slot.id, slot.prompt, true)}
                                title="一键生成待机A、呼吸B、疾行冲刺、战技爆发 4 帧动态序列图并零重启挂载上台"
                              >
                                {slotGenerating === `${slot.id}:anim` ? '合帧中…' : '🎬 四态动态帧'}
                              </button>
                              <button
                                type="button"
                                data-testid={`btn-spine-${slot.id}`}
                                style={{
                                  padding: '4px 9px',
                                  fontSize: 11.5,
                                  borderColor: 'var(--border-bright)',
                                  color: 'var(--accent-text)'
                                }}
                                disabled={Boolean(slotGenerating)}
                                onClick={() => void handleGenerateSpineSlot(slot.id, slot.prompt)}
                                title="由 Agent 直接生成标准 Spine 4.1 多骨骼角色 (.spine.json + .atlas + .png)，含 idle/move/attack/hit 时间轴动画"
                              >
                                {slotGenerating === `${slot.id}:spine` ? '合成骨骼中…' : '🦴 Agent 合成 Spine 骨骼'}
                              </button>
                            </>
                          )}

                          <label
                            style={{
                              cursor: 'pointer',
                              padding: '4px 9px',
                              borderRadius: 7,
                              fontSize: 11.5,
                              background: 'var(--bg-elevated)',
                              border: '1px solid var(--border-subtle)'
                            }}
                          >
                            📤 本地上传
                            <input
                              type="file"
                              hidden
                              accept={isAudio ? 'audio/*' : is3d ? '.glb' : 'image/*'}
                              onChange={e => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleUploadSlot(slot.id, f);
                              }}
                            />
                          </label>

                          {(slot.url || slot.taskId) && (
                            <button
                              type="button"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => handleUploadSlot(slot.id, null)}
                            >
                              还原默认
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="section-card">
                  <div className="section-title">
                    <span>🧩 真机 PNG 图集预烘焙 (Atlas · 小游戏真机兼容)</span>
                    <button
                      type="button"
                      data-testid="btn-bake-atlas"
                      style={{ padding: '3px 9px', fontSize: 11.5 }}
                      disabled={bakingAtlas}
                      onClick={() => void handleBakeAtlas()}
                    >
                      {bakingAtlas ? '烘焙中…' : '⚡ 立即烘焙图集'}
                    </button>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    微信/抖音真机 JS 虚拟机无 DOM 不支持运行时光栅化 SVG。导出时构建管线会自动将所有
                    SVG、序列帧与散图合并为标准 <code>atlas-0.png + atlas-0.json</code>，并将 DrawCall 压至最低。
                  </div>
                  {atlasPreview && (
                    <div
                      data-testid="atlas-preview-card"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        padding: 8,
                        borderRadius: 8,
                        background: 'var(--bg-obsidian)',
                        border: '1px solid var(--border-bright)'
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 11,
                          color: 'var(--accent-text)'
                        }}
                      >
                        <span>
                          ✅ <code>atlas-0.png</code> ({atlasPreview.width}×{atlasPreview.height})
                        </span>
                        <span>
                          合入 {atlasPreview.spriteCount} 张贴图 · DrawCall {atlasPreview.drawCallsBefore} →{' '}
                          {atlasPreview.drawCallsAfter} 批
                        </span>
                      </div>
                      <img
                        src={atlasPreview.atlasUrl}
                        alt="预烘焙 PNG 图集预览"
                        style={{
                          width: '100%',
                          maxHeight: 140,
                          objectFit: 'contain',
                          background: '#0B141B',
                          borderRadius: 6
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="section-card">
                  <div className="section-title">
                    <span>🚀 商业打包与多端发布</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    支持直出<strong>微信/抖音小游戏真分包工程（严守首包 &lt;4MB + 激励广告自动桥接）</strong>
                    、买量试玩单 HTML 或标准白鹭 7 源码包。
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: '100%', justifyContent: 'center', padding: '8px 12px' }}
                    onClick={() => setPublishModal(true)}
                  >
                    🚀 打开多端商业发布中心
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      </main>

      {/* MODAL 1: Unified New Game / Import Egret 5 Launchpad */}
      {newSparkModal && (
        <div className="modal-backdrop" onClick={() => setNewSparkModal(false)}>
          <div
            className="modal-card"
            style={{ width: sparkStage === 'guided' ? 'min(1040px, 100%)' : 'min(680px, 100%)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>{sparkStage === 'guided' ? '🧭 分步创作新游戏' : '✨ 新建或导入作品'}</h2>
              <button type="button" onClick={() => setNewSparkModal(false)}>
                ✕
              </button>
            </div>

            {sparkStage === 'guided' ? (
              guidedDraft ? (
                <GuidedWizard
                  key={guidedDraft.id}
                  draft={guidedDraft}
                  busy={Boolean(guidedWait)}
                  running={
                    <AgentRunView
                      testId="guided-progress"
                      progress={agentProgress}
                      run={agentRun}
                      now={clockNow}
                      fallback="✨ AI 正在工作…"
                      hint={guidedWait}
                    />
                  }
                  call={guidedCall}
                  onBuilt={finishGuidedCreation}
                  onDiscard={() => void discardGuidedCreation()}
                />
              ) : guidedWait ? (
                <div className="guided" data-testid="guided">
                  <div className="guided-head">
                    <h3>{GUIDED_STEPS[0].title}</h3>
                    <p>AI 先按你的描述写出游戏设定文档，之后你可以修改它，再一步步选择美术、角色、玩法和音乐。</p>
                  </div>
                  <AgentRunView
                    testId="guided-progress"
                    progress={agentProgress}
                    run={agentRun}
                    now={clockNow}
                    fallback="✨ AI 正在工作…"
                    hint={guidedWait}
                  />
                </div>
              ) : (
                <div className="guided" data-testid="guided">
                  <div className="guided-error" role="alert" data-testid="guided-error">
                    ⚠️ {guidedStartError || '设定文档没有写成'}
                  </div>
                  <div className="guided-nav">
                    <button type="button" onClick={() => setSparkStage('choose')}>
                      ← 返回
                    </button>
                    <button type="button" className="btn-primary" onClick={() => void startGuidedCreation()}>
                      重试
                    </button>
                  </div>
                </div>
              )
            ) : (
              <>
                <div className="segmented" style={{ alignSelf: 'flex-start' }}>
                  <button
                    type="button"
                    className={createModalTab === 'spark' ? 'active' : ''}
                    onClick={() => setCreateModalTab('spark')}
                  >
                    ✨ 一句话做新游戏
                  </button>
                  <button
                    type="button"
                    data-testid="tab-import-egret5"
                    className={createModalTab === 'egret5' ? 'active' : ''}
                    onClick={() => setCreateModalTab('egret5')}
                  >
                    🔄 导入白鹭 5 老工程升维重制
                  </button>
                </div>

                {createModalTab === 'spark' ? (
                  <>
                    <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      写下一句话想法，由 AI 按你的描述编写白鹭 7.0.6 可玩游戏、手感滑块与数值配表（
                      <code>tables.json</code>）。
                    </p>
                    <div
                      data-testid="spark-writer"
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        color: byokStatus?.gameWriters?.length ? 'var(--text-secondary)' : 'var(--gold-text)'
                      }}
                    >
                      <span style={{ flex: 1 }}>
                        {byokStatus?.gameWriters?.length
                          ? `将由 ${byokStatus.gameWriters[0].name} 按你的描述编写${
                              byokStatus.gameWriters.length > 1
                                ? `；它不可用时依次改用 ${byokStatus.gameWriters
                                    .slice(1)
                                    .map((writer: { name: string }) => writer.name)
                                    .join('、')}`
                                : ''
                            }。`
                          : byokStatus?.preferredBrain === 'builtin-synth'
                            ? '已选择离线模板：只会套用六种内置玩法之一，不会按你的描述编写。'
                            : !byokStatus?.preferredBrain || byokStatus.preferredBrain === 'auto'
                              ? '⚠️ 还没有连接 AI：只能套用六种内置玩法之一，生成的游戏不会是你描述的内容。'
                              : '⚠️ 你在「AI 模型中心」选定的 AI 现在不可用，生成会失败。请安装它、填写它的路径或 API 密钥。'}
                      </span>
                      <button type="button" style={{ fontSize: 11.5 }} onClick={openByokSettings}>
                        AI 模型中心
                      </button>
                    </div>
                    {byokStatus?.gameWriters?.length > 0 && mainModelNotice(byokStatus)?.kind === 'missing' && (
                      <div
                        data-testid="spark-main-model"
                        style={{
                          display: 'flex',
                          gap: 8,
                          alignItems: 'center',
                          fontSize: 12,
                          color: 'var(--gold-text)'
                        }}
                      >
                        <span style={{ flex: 1 }}>
                          🔑 还没有设置主模型：本机 AI 不可用或失败时，没有模型能接手写这个游戏。
                        </span>
                        <button type="button" style={{ fontSize: 11.5 }} onClick={openMainModelSettings}>
                          设置主模型
                        </button>
                      </div>
                    )}
                    <form
                      onSubmit={e => {
                        // The description is ready: the creator chooses how the game is made.
                        e.preventDefault();
                        if (newSparkBrief.trim() && !creatingGame) setSparkStage('choose');
                      }}
                      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                    >
                      <textarea
                        data-testid="new-spark-textarea"
                        className="field-textarea"
                        rows={4}
                        placeholder="例如：做一款深海荧光潜艇游戏，发射声呐脉冲照亮深渊宝藏，同时震退偷袭的巨型赤焰乌贼！（加“3D”或“竖屏”可直出对应形态）"
                        value={newSparkBrief}
                        onChange={e => setNewSparkBrief(e.target.value)}
                      />

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief(
                              '深海荧光潜艇寻宝，贴近鱼雷触发极限擦弹，按空格释放超频声呐把敌弹完美弹反轰向深海克拉肯巨兽'
                            )
                          }
                        >
                          ⚡ 弹反首领战：深渊荧光潜艇
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief(
                              '赛博棱镜魔法弹球破阵，接球瞬间按空格打出烈焰重扣引爆炸药晶砖，三选一分裂多球击败主核'
                            )
                          }
                        >
                          🎯 物理弹球破阵：赛博棱镜扣杀
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief('古风剑仙铸剑音律对决，三轨迎击星拍识破半空变轨假动作，攒满狂热双倍连斩')
                          }
                        >
                          🎵 假动作音游：太虚剑律连斩
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief(
                              '竖屏单手星际机甲幸存者，自动索敌配合环绕飞刃割草吸晶，升级三选一天降落雷决战母舰'
                            )
                          }
                        >
                          📱 竖屏肉鸽割草：星际幸存者
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief(
                              '夜色古堡侠盗潜行夺宝，躲入树丛隐身并投掷声波诱饵引开扇形视线守卫，夺取三枚秘宝逃脱'
                            )
                          }
                        >
                          🕵️ 视野潜行博弈：夜影声波盗宝
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief(
                              '做一个 3D 熔炉剑卫立体圣域世界，无敌帧冲刺唤醒四座圣坛获赐福，迎战红圈蓄力曜石巨像首领'
                            )
                          }
                        >
                          🧊 3D 立体首领战：熔炉巨像圣域
                        </button>
                      </div>

                      <div className="spark-choices" data-testid="spark-choices">
                        {SPARK_CHOICE_GROUPS.map(group => {
                          const off = group.key === 'animation' && sparkChoices.dimension === '3d';
                          return (
                            <div
                              key={group.key}
                              className="spark-choice-row"
                              role="radiogroup"
                              aria-label={group.label}
                            >
                              <span className="spark-choice-label">{group.label}</span>
                              {group.options.map(([value, text]) => (
                                <button
                                  key={value}
                                  type="button"
                                  role="radio"
                                  aria-checked={sparkChoices[group.key] === value}
                                  data-testid={`spark-choice-${group.key}-${value}`}
                                  className={`spark-choice ${sparkChoices[group.key] === value && !off ? 'active' : ''}`}
                                  disabled={creatingGame || off}
                                  onClick={() => setSparkChoices(prev => ({ ...prev, [group.key]: value }))}
                                >
                                  {text}
                                </button>
                              ))}
                              {off && (
                                <span className="spark-choice-hint">3D 游戏用 3D 模型，没有 2D 序列帧和骨骼</span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* A 3D game, picked or named in the description, whose models no service will make. The words
                          are those by which Wing makes a game 3D (inferRichGameBlueprint, gameplay-dna-library.mjs). */}
                      {(sparkChoices.dimension === '3d' ||
                        (sparkChoices.dimension === 'auto' &&
                          /3d|三维|立体|第一人称|第三人称|山谷|世界/i.test(newSparkBrief))) &&
                        byokStatus &&
                        !byokStatus.modelService && (
                          <div
                            data-testid="spark-model-service"
                            style={{
                              display: 'flex',
                              gap: 8,
                              alignItems: 'center',
                              fontSize: 12,
                              color: 'var(--gold-text)'
                            }}
                          >
                            <span style={{ flex: 1 }}>
                              🧊 还没有选用能自动生成模型的 3D 服务（Tripo 或
                              Meshy）：人物、建筑会先用几何体拼成的替身。选用后，Wing 会在游戏做好后按 AI
                              写的描述自动生成模型换上。
                            </span>
                            <button type="button" style={{ fontSize: 11.5 }} onClick={openModelServiceSettings}>
                              去设置
                            </button>
                          </div>
                        )}

                      {newSparkFiles.length > 0 && (
                        <div className="attachment-grid">
                          {newSparkFiles.map((f, i) => (
                            <span key={i} className="att-chip">
                              📎 {f.name}
                              <button
                                type="button"
                                style={{ border: 'none', background: 'transparent', padding: '0 4px' }}
                                onClick={() => setNewSparkFiles(list => list.filter((_, idx) => idx !== i))}
                              >
                                ✕
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {sparkError && !creatingGame && (
                        <div
                          data-testid="spark-error"
                          role="alert"
                          style={{
                            fontSize: 12.5,
                            lineHeight: 1.5,
                            color: 'var(--rose-alert)',
                            whiteSpace: 'pre-wrap'
                          }}
                        >
                          ⚠️ {sparkError}
                        </div>
                      )}

                      {creatingGame && (
                        <AgentRunView
                          testId="spark-progress-banner"
                          progress={agentProgress}
                          run={agentRun}
                          now={clockNow}
                          fallback="⚡ 正在架构深度玩法循环与 60FPS 白鹭 7 舞台…"
                          hint="AI 写一个完整的游戏通常要几分钟，复杂的可能二十多分钟；写好后会自动打开新游戏。"
                        />
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label
                          style={{
                            cursor: 'pointer',
                            padding: '7px 12px',
                            borderRadius: 8,
                            fontSize: 12.5,
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-subtle)'
                          }}
                        >
                          🖼 添加参考图 / 短视频（可选）
                          <input
                            type="file"
                            hidden
                            multiple
                            accept="image/*,video/*"
                            onChange={async e => {
                              const files = Array.from(e.target.files || []);
                              e.target.value = '';
                              const read = await Promise.all(files.map(fileToAttachment));
                              setNewSparkFiles(prev => [...prev, ...read]);
                            }}
                          />
                        </label>

                        <button
                          type="submit"
                          data-testid="new-spark-submit"
                          className="btn-primary"
                          disabled={creatingGame || !newSparkBrief.trim() || sparkStage === 'choose'}
                          style={{ padding: '8px 18px' }}
                        >
                          {creatingGame ? '正在合成可玩舞台…' : '🚀 开始生成'}
                        </button>
                      </div>

                      {sparkStage === 'choose' && !creatingGame && (
                        <div className="spark-modes" data-testid="spark-modes" role="group" aria-label="生成方式">
                          <button
                            type="button"
                            className="spark-mode"
                            data-testid="spark-mode-quick"
                            onClick={() => void handleCreateFromSpark()}
                          >
                            <strong>⚡ 一键生成</strong>
                            <span>AI 按你的描述直接写出可玩的游戏，通常几分钟。</span>
                          </button>
                          <button
                            type="button"
                            className="spark-mode"
                            data-testid="spark-mode-guided"
                            onClick={() => void startGuidedCreation()}
                          >
                            <strong>🧭 分步选择</strong>
                            <span>
                              先出游戏设定文档，再依次选美术风格（5 张样图）、主角（3 版）、其他主要角色、核心玩法（3 到
                              5 种）和音乐（3 首试听），最后按你的选择生成游戏。每一步都能补充文字或上传图片。
                            </span>
                          </button>
                          <button type="button" className="spark-modes-back" onClick={() => setSparkStage('form')}>
                            ← 返回修改描述
                          </button>
                        </div>
                      )}
                    </form>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      自动扫描白鹭 5.x 项目的 <code>egretProperties.json</code>、<code>src/**/*.ts</code> 与{' '}
                      <code>.exml</code>，迁入原版贴图并升维为 60FPS Egret 7.0.6 舞台。
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        className="field-input"
                        placeholder="输入本地白鹭 5 项目文件夹路径（如 D:\EgretProjects\StarFighter_v5）"
                        value={migratePath}
                        onChange={e => setMigratePath(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={migrating || !migratePath.trim()}
                        onClick={async () => {
                          await handleImportEgret5({ sourcePath: migratePath.trim() });
                          setNewSparkModal(false);
                        }}
                        style={{ whiteSpace: 'nowrap' }}
                      >
                        {migrating ? '迁移中…' : '🚀 导入目录'}
                      </button>
                    </div>
                    <div className="migrate-demo-grid">
                      <button
                        type="button"
                        className="migrate-demo-card"
                        disabled={migrating}
                        onClick={async () => {
                          await handleImportEgret5({ demoPreset: 'star-wing' });
                          setNewSparkModal(false);
                        }}
                      >
                        <strong style={{ color: 'var(--accent-text)', fontSize: 13 }}>
                          🚀 一键体验：《雷霆星翼》Egret 5.2 样板
                        </strong>
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          自动迁入原版战机贴图并升维为擦弹+完美弹反首领战
                        </span>
                      </button>
                      <button
                        type="button"
                        className="migrate-demo-card"
                        disabled={migrating}
                        onClick={async () => {
                          await handleImportEgret5({ demoPreset: 'gold-claw' });
                          setNewSparkModal(false);
                        }}
                      >
                        <strong style={{ color: 'var(--gold-text)', fontSize: 13 }}>
                          ⛏️ 一键体验：《黄金星钩》EUI 样板
                        </strong>
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          剥离旧 EUI 皮肤并生成完整 5→7 API 审计报告
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: Quick Spark Capsule (`Alt + Space`) + Instant Capsule Box */}
      {quickSparkOpen && (
        <div className="modal-backdrop" onClick={() => setQuickSparkOpen(false)}>
          <div className="modal-card" style={{ width: 'min(540px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>💡 灵感胶囊盒（快捷键 Alt + Space 随时速记）</h2>
              <button type="button" onClick={() => setQuickSparkOpen(false)}>
                ✕
              </button>
            </div>
            {capturedMoment?.snapshot?.dataUrl && (
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                  background: 'rgba(19,28,51,0.7)',
                  padding: 8,
                  borderRadius: 8
                }}
              >
                <img
                  src={capturedMoment.snapshot.dataUrl}
                  alt="当前试玩帧"
                  style={{ width: 112, height: 63, objectFit: 'cover', borderRadius: 6 }}
                />
                <div style={{ fontSize: 11.5, color: 'var(--gold-text)' }}>
                  已自动附带试玩 {capturedMoment.snapshot.time}s 处画面快照与最近输入序列
                </div>
              </div>
            )}
            <form onSubmit={handleSaveQuickSpark} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <textarea
                autoFocus
                data-testid="quick-spark-input"
                className="field-textarea"
                rows={3}
                placeholder="随手记下刚刚闪过的念头（如：要是第三次连击成功时背景飘起金色花瓣雨就好了），不打断当前试玩…"
                value={quickSparkText}
                onChange={e => setQuickSparkText(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setQuickSparkOpen(false)}>
                  关闭
                </button>
                <button type="submit" data-testid="quick-spark-save" className="btn-spark">
                  📌 封存进灵感盒
                </button>
              </div>
            </form>

            {(bundle?.sparks || []).length > 0 && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                  maxHeight: 240,
                  overflowY: 'auto'
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--gold-text)' }}>
                  📦 已封存的灵感胶囊（共 {(bundle?.sparks || []).length} 条，随时一键融入游戏）
                </span>
                {(bundle?.sparks || []).map((sp: SparkEntry) => (
                  <div
                    key={sp.id}
                    className="spark-item"
                    style={sp.status === 'adopted' ? { opacity: 0.65, borderColor: 'rgba(52,211,153,0.4)' } : undefined}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <span style={{ fontSize: 10.5, color: 'var(--gold-text)', marginRight: 6 }}>[{sp.scene}]</span>
                        <span>{sp.text}</span>
                      </div>
                      {sp.status === 'adopted' ? (
                        <span style={{ fontSize: 10.5, color: '#34d399', whiteSpace: 'nowrap' }}>✅ 已融入</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '3px 9px', fontSize: 11, whiteSpace: 'nowrap' }}
                          disabled={iterating}
                          onClick={() => {
                            setQuickSparkOpen(false);
                            setDockTab('chat');
                            void handleSendIterate(`实现灵感胶囊中的想法：${sp.text}`, sp.id);
                          }}
                        >
                          ⚡ 融入游戏
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 3: One-Key Primary Brain Omni Mode (Default) + Optional 13-Provider Specialist Matrix */}
      {byokModal && (
        <div className="modal-backdrop" onClick={() => setByokModal(false)}>
          <div className="modal-card" style={{ width: 'min(880px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🔑 AI 模型中心 · 单主模型全包托管 & 可选专项外挂</h2>
              <button type="button" onClick={() => setByokModal(false)}>
                ✕
              </button>
            </div>

            {(() => {
              // The main model as Wing has it saved: set and tested, set and failing, or not set.
              const main = byokStatus?.mainModel;
              if (!main) return null;
              const tone = !main.configured || main.checked?.ok === false ? 'warn' : main.checked?.ok ? 'ok' : '';
              return (
                <div className={`main-model-status ${tone}`} data-testid="main-model-status">
                  {main.configured ? (
                    <>
                      主模型：<strong>{main.name}</strong>
                      {main.textModel ? `（${main.textModel}）` : ''}
                      {main.checked
                        ? main.checked.ok
                          ? ` · ✅ ${checkedWhen(main.checked.at)} 测试通过，已保存`
                          : ` · ⚠️ ${checkedWhen(main.checked.at)} 测试没有通过：${main.checked.message}`
                        : ' · 还没有测试过：在它的卡片上点「⚡ 测活」'}
                    </>
                  ) : main.offline ? (
                    '主模型：没有使用（已选择离线模板）'
                  ) : (
                    '主模型：还没有设置。选一个你有密钥的大模型，填入 API Key 后点「⚡ 测活」：测试通过就会自动保存，下次打开 Wing 仍然有效。'
                  )}
                </div>
              );
            })()}

            {/* Top Mode Switcher: Local CLI Hub vs Single Primary API vs 13-Provider Specialist Matrix */}
            <div
              className="segmented"
              style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}
              role="tablist"
              aria-label="模型配置模式"
            >
              <button
                type="button"
                data-testid="mode-local-cli"
                className={byokDraft.byokMode === 'local-cli-hub' ? 'active' : ''}
                onClick={() =>
                  setByokDraft({
                    ...byokDraft,
                    byokMode: 'local-cli-hub',
                    preferredBrain: 'local-cli'
                  })
                }
              >
                💻 本机 CLI 直连（自动识别 · 未装一键安装 · 指定用谁）
              </button>
              <button
                type="button"
                data-testid="mode-single-primary"
                className={byokDraft.byokMode === 'single-primary' ? 'active' : ''}
                onClick={() =>
                  setByokDraft({
                    ...byokDraft,
                    byokMode: 'single-primary',
                    preferredBrain: byokDraft.preferredBrain === 'local-cli' ? 'deepseek' : byokDraft.preferredBrain,
                    preferredImageProvider: 'auto',
                    preferred3dProvider: 'auto',
                    preferredAudioProvider: 'auto'
                  })
                }
              >
                🌟 单主模型 API 全包（只填 1 个 Key 搞定全部）
              </button>
              <button
                type="button"
                data-testid="mode-specialist-matrix"
                className={byokDraft.byokMode === 'specialist-matrix' ? 'active' : ''}
                onClick={() => setByokDraft({ ...byokDraft, byokMode: 'specialist-matrix' })}
              >
                🎛️ 进阶：13 厂商专项矩阵
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, alignItems: 'center' }}>
              {(byokStatus?.cliCatalog || [])
                .filter((c: any) => c.id !== 'custom')
                .map((c: any) => (
                  <span
                    key={c.id}
                    className="telemetry-pill"
                    style={c.ready ? { borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)' } : undefined}
                  >
                    {c.icon} {c.name.replace(' CLI', '')}: {c.ready ? '✅ 已安装' : '未安装'}
                  </span>
                ))}
              <span className="telemetry-pill">
                无感 MCP: <code>{mcpEndpoint}</code>
              </span>
            </div>

            <form onSubmit={handleSaveByok} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {(() => {
                const capLabels: Record<string, string> = {
                  brain: '大脑',
                  image: '2D生图',
                  model3d: '3D网格',
                  audio: '音效配乐'
                };
                const renderProviderBox = (spec: any) => {
                  const pStatus = byokStatus?.providers?.[spec.id] || {};
                  const pDraft = byokDraft.providers?.[spec.id] || {};
                  const ping = pingState[spec.id];
                  const isBaseOpen =
                    Boolean(showBaseUrl[spec.id]) || (pDraft.baseUrl && pDraft.baseUrl !== spec.defaultBaseUrl);

                  return (
                    <div
                      key={spec.id}
                      data-testid={`provider-card-${spec.id}`}
                      className={`provider-box ${pStatus.configured && !pDraft.clearKey ? 'configured' : ''}`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13.5 }}>
                            {spec.icon} {spec.name}
                          </strong>
                          {(spec.categories || []).map((c: string) => (
                            <span key={c} className="cap-badge">
                              {capLabels[c] || c}
                            </span>
                          ))}
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            color: pStatus.configured && !pDraft.clearKey ? '#34d399' : '#94a3b8',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {pDraft.clearKey
                            ? '待清空保存'
                            : pStatus.hasApiKey
                              ? `✅ ${pStatus.maskedKey}`
                              : pStatus.cliDetected
                                ? '✅ 本机 CLI 就绪'
                                : '未配置'}
                        </span>
                      </div>

                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        {spec.subtitle}
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="password"
                          className="field-input"
                          style={{ padding: '7px 10px', fontSize: 12.5, flex: 1 }}
                          data-testid={`input-key-${spec.id}`}
                          placeholder={
                            pStatus.hasApiKey && !pDraft.clearKey
                              ? `已保存 (${pStatus.maskedKey})，留空保持不变…`
                              : spec.keyHint
                                ? `填入${spec.keyHint}…`
                                : `只需填入 1 个 ${spec.envVar}…`
                          }
                          value={pDraft.apiKey || ''}
                          onChange={e => updateProviderDraft(spec.id, { apiKey: e.target.value, clearKey: false })}
                        />
                        <button
                          type="button"
                          data-testid={`btn-ping-${spec.id}`}
                          style={{ padding: '6px 11px', fontSize: 12, whiteSpace: 'nowrap' }}
                          disabled={ping?.loading}
                          onClick={() => void handlePingProvider(spec.id)}
                          title="用当前填写的密钥、模型与网关地址实测；测试通过就立即保存"
                        >
                          {ping?.loading ? '探测中…' : '⚡ 测活'}
                        </button>
                        {pStatus.hasApiKey && !pDraft.clearKey && (
                          <button
                            type="button"
                            style={{ padding: '5px 8px', fontSize: 11, color: '#fda4af' }}
                            onClick={() => updateProviderDraft(spec.id, { apiKey: '', clearKey: true })}
                            title="清空已保存的 API Key"
                          >
                            清空
                          </button>
                        )}
                      </div>

                      {ping?.message ? (
                        <div className={`ping-banner ${ping.ok ? 'ok' : 'err'}`} data-testid={`ping-msg-${spec.id}`}>
                          {ping.ok ? '✅ ' : '⚠️ '}
                          {ping.message}
                        </div>
                      ) : (
                        pStatus.checked &&
                        !pDraft.clearKey && (
                          <div
                            className={`ping-banner ${pStatus.checked.ok ? 'ok' : 'err'}`}
                            data-testid={`checked-${spec.id}`}
                          >
                            {pStatus.checked.ok
                              ? `✅ ${checkedWhen(pStatus.checked.at)} 测试通过`
                              : `⚠️ ${checkedWhen(pStatus.checked.at)} 测试没有通过：${pStatus.checked.message}`}
                          </div>
                        )
                      )}

                      {renderModelSelector(spec.id, 'textModel', '🧠 主力代码与多模态模型', spec.textModels)}
                      {renderModelSelector(
                        spec.id,
                        'imageModel',
                        '🎨 同账号附带 2D 生图模型 (无需另配)',
                        spec.imageModels
                      )}
                      {renderModelSelector(spec.id, 'model3d', '🧊 3D 建模模型', spec.model3dList)}
                      {renderModelSelector(spec.id, 'audioModel', '🎵 音效/语音/配乐模型', spec.audioModels)}

                      <div>
                        <button
                          type="button"
                          style={{
                            padding: '2px 7px',
                            fontSize: 11,
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--text-secondary)'
                          }}
                          onClick={() => setShowBaseUrl(prev => ({ ...prev, [spec.id]: !isBaseOpen }))}
                        >
                          🌐 {isBaseOpen ? '收起网关地址' : '自定义 Base URL / 兼容代理中转站'}
                        </button>
                        {isBaseOpen && (
                          <div style={{ display: 'flex', gap: 5, marginTop: 4 }}>
                            <input
                              type="text"
                              className="field-input"
                              style={{ padding: '5px 8px', fontSize: 11.5 }}
                              value={pDraft.baseUrl || ''}
                              onChange={e => updateProviderDraft(spec.id, { baseUrl: e.target.value })}
                            />
                            {pDraft.baseUrl !== spec.defaultBaseUrl && (
                              <button
                                type="button"
                                style={{ padding: '4px 7px', fontSize: 10.5, whiteSpace: 'nowrap' }}
                                onClick={() => updateProviderDraft(spec.id, { baseUrl: spec.defaultBaseUrl })}
                              >
                                默认
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                };

                const renderLocalCliHub = () => {
                  const cliList: any[] = byokStatus?.cliCatalog || [];
                  const readyCount = cliList.filter(c => c.ready).length;
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div
                        style={{
                          padding: '10px 13px',
                          borderRadius: 10,
                          fontSize: 12,
                          lineHeight: 1.55,
                          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(15, 23, 42, 0.75))',
                          border: '1px solid rgba(52, 211, 153, 0.38)',
                          color: 'var(--text-main)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 12,
                          flexWrap: 'wrap'
                        }}
                      >
                        <div>
                          💻 <strong>自动识别本机已装 CLI（当前已检出 {readyCount} 款）</strong>：已安装的直接点
                          <strong>「指定用它」</strong>；没装的点<strong>「一键自动安装」</strong>即可自动调用本机{' '}
                          <code>npm install -g</code> 装好并启用！
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            data-testid="btn-cli-auto"
                            className={byokDraft.preferredCli === 'auto' ? 'btn-primary' : ''}
                            style={{ padding: '4px 10px', fontSize: 11.5 }}
                            onClick={() =>
                              setByokDraft({ ...byokDraft, preferredBrain: 'local-cli', preferredCli: 'auto' })
                            }
                          >
                            ⚡ 自动顺位选用已装 CLI
                          </button>
                          <button
                            type="button"
                            data-testid="btn-rescan-cli"
                            style={{ padding: '4px 10px', fontSize: 11.5 }}
                            onClick={() => void handleRescanLocalClis()}
                          >
                            🔄 重新扫描本机
                          </button>
                        </div>
                      </div>

                      {/* How Codex and Claude Code work in a folder of their own, and how Wing checks what they make. */}
                      <div className="studio-settings" data-testid="studio-settings">
                        <label>
                          <input
                            type="checkbox"
                            data-testid="studio-on"
                            checked={byokDraft.studioOn !== false}
                            onChange={e => setByokDraft({ ...byokDraft, studioOn: e.target.checked })}
                          />
                          工作区：Codex、Claude Code 和配置了密钥的模型在自己的文件夹里写游戏、改游戏，Wing
                          检查和试玩后再交付
                        </label>
                        <label>
                          新游戏试玩
                          <select
                            data-testid="studio-review-rounds"
                            value={byokDraft.studioReviewRounds ?? 2}
                            disabled={byokDraft.studioOn === false}
                            onChange={e => setByokDraft({ ...byokDraft, studioReviewRounds: Number(e.target.value) })}
                          >
                            {[0, 1, 2, 3, 4].map(rounds => (
                              <option key={rounds} value={rounds}>
                                {rounds ? `${rounds} 轮` : '不试玩'}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          每次试玩让游戏自己玩
                          <select
                            data-testid="studio-autoplay-seconds"
                            value={byokDraft.studioAutoplaySeconds ?? 20}
                            disabled={byokDraft.studioOn === false}
                            onChange={e =>
                              setByokDraft({ ...byokDraft, studioAutoplaySeconds: Number(e.target.value) })
                            }
                          >
                            {[0, 10, 20, 40, 60].map(seconds => (
                              <option key={seconds} value={seconds}>
                                {seconds ? `${seconds} 秒` : '不自动试玩'}
                              </option>
                            ))}
                          </select>
                        </label>
                        {/* The model and effort of each phase: planning thinks hardest, a fix least. */}
                        {(['codex', 'claude'] as const).map(kind => {
                          const agent = byokStatus?.studio?.agents?.[kind];
                          if (!agent) return null;
                          const own = kind === 'codex' ? 'Codex' : 'Claude Code';
                          return (
                            <div key={kind} className="studio-agent-models" data-testid={`studio-models-${kind}`}>
                              <span>{own} 的模型与思考强度</span>
                              {(['plan', 'build', 'fix'] as const).map(phase => {
                                const choice = byokDraft.studioAgents?.[kind]?.[phase] ?? agent.choices?.[phase] ?? {};
                                const choose = (patch: { model?: string; effort?: string }) =>
                                  setByokDraft({
                                    ...byokDraft,
                                    studioAgents: {
                                      ...byokDraft.studioAgents,
                                      [kind]: {
                                        ...agent.choices,
                                        ...byokDraft.studioAgents?.[kind],
                                        [phase]: { ...choice, ...patch }
                                      }
                                    }
                                  });
                                return (
                                  <label key={phase}>
                                    {{ plan: '规划', build: '搭建', fix: '修改' }[phase]}
                                    <select
                                      data-testid={`studio-model-${kind}-${phase}`}
                                      value={choice.model ?? ''}
                                      disabled={byokDraft.studioOn === false}
                                      onChange={e => choose({ model: e.target.value })}
                                    >
                                      <option value="">跟随 {own} 自己的设置</option>
                                      {(agent.models || []).map((model: any) => (
                                        <option key={model.slug} value={model.slug} title={model.description}>
                                          {model.name}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      data-testid={`studio-effort-${kind}-${phase}`}
                                      value={choice.effort ?? ''}
                                      disabled={byokDraft.studioOn === false}
                                      onChange={e => choose({ effort: e.target.value })}
                                    >
                                      <option value="">默认强度</option>
                                      {(agent.efforts || []).map((effort: string) => (
                                        <option key={effort} value={effort}>
                                          {effort}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>

                      <div className="provider-grid">
                        {cliList.map((cli: any) => {
                          const customPathVal = byokDraft.customCliPaths?.[cli.id] ?? cli.customPath ?? '';
                          const isReady = Boolean(cli.ready || customPathVal.trim());
                          const isSelected =
                            byokDraft.preferredBrain === 'local-cli' && byokDraft.preferredCli === cli.id;
                          const act = cliActionState[cli.id];
                          const pathOpen =
                            Boolean(showCliCustomPath[cli.id]) || cli.id === 'custom' || Boolean(customPathVal);

                          return (
                            <div
                              key={cli.id}
                              data-testid={`cli-card-${cli.id}`}
                              className={`provider-box ${isReady ? 'configured' : ''}`}
                              style={
                                isSelected
                                  ? { outline: '2px solid #22d3ee', boxShadow: '0 0 22px rgba(34,211,238,0.2)' }
                                  : undefined
                              }
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 6
                                }}
                              >
                                <strong style={{ fontSize: 13.5 }}>
                                  {cli.icon} {cli.name}
                                </strong>
                                <span
                                  style={{ fontSize: 11, color: isReady ? '#34d399' : '#94a3b8', whiteSpace: 'nowrap' }}
                                >
                                  {isSelected ? '🌟 当前指定主力' : isReady ? '✅ 本机已安装' : '○ 本机未检出'}
                                </span>
                              </div>

                              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                {cli.hint}
                              </div>

                              {cli.detectedPath && (
                                <div
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--emerald-ok)',
                                    fontFamily: 'ui-monospace, monospace',
                                    wordBreak: 'break-all'
                                  }}
                                >
                                  已识别路径: {cli.detectedPath}
                                </div>
                              )}

                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                                {isReady ? (
                                  <>
                                    <button
                                      type="button"
                                      data-testid={`btn-use-cli-${cli.id}`}
                                      className={isSelected ? 'btn-spark' : 'btn-primary'}
                                      style={{ padding: '5px 11px', fontSize: 12 }}
                                      onClick={() =>
                                        setByokDraft({
                                          ...byokDraft,
                                          byokMode: 'local-cli-hub',
                                          preferredBrain: 'local-cli',
                                          preferredCli: cli.id
                                        })
                                      }
                                    >
                                      {isSelected ? '🌟 已指定使用此 CLI' : '✓ 指定使用此 CLI'}
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`btn-ping-cli-${cli.id}`}
                                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                                      disabled={act?.pinging || act?.installing}
                                      onClick={() => void handlePingLocalCli(cli.id)}
                                    >
                                      {act?.pinging ? '探测中…' : '⚡ 测活版本'}
                                    </button>
                                  </>
                                ) : (
                                  cli.npmPackage && (
                                    <button
                                      type="button"
                                      data-testid={`btn-install-cli-${cli.id}`}
                                      className="btn-primary"
                                      style={{ padding: '5px 12px', fontSize: 12 }}
                                      disabled={act?.installing}
                                      onClick={() => void handleInstallLocalCli(cli.id, cli.name)}
                                    >
                                      {act?.installing ? '📦 正在自动安装…' : `⬇️ 一键自动安装 (${cli.npmPackage})`}
                                    </button>
                                  )
                                )}

                                {cli.id !== 'custom' && (
                                  <button
                                    type="button"
                                    style={{
                                      padding: '4px 8px',
                                      fontSize: 11,
                                      color: 'var(--text-secondary)',
                                      background: 'transparent'
                                    }}
                                    onClick={() => setShowCliCustomPath(prev => ({ ...prev, [cli.id]: !pathOpen }))}
                                  >
                                    {pathOpen ? '收起路径' : '📂 指定路径'}
                                  </button>
                                )}
                              </div>

                              {pathOpen && (
                                <input
                                  type="text"
                                  data-testid={`input-cli-path-${cli.id}`}
                                  className="field-input"
                                  style={{ padding: '5px 8px', fontSize: 11.5 }}
                                  placeholder={`例如 D:\\tools\\${cli.id === 'custom' ? 'my-agent.exe' : cli.id + '.cmd'}（非默认目录时手填）`}
                                  value={customPathVal}
                                  onChange={e =>
                                    setByokDraft({
                                      ...byokDraft,
                                      customCliPaths: {
                                        ...(byokDraft.customCliPaths || {}),
                                        [cli.id]: e.target.value
                                      }
                                    })
                                  }
                                />
                              )}

                              {act?.message && (
                                <div
                                  className={`ping-banner ${act.ok ? 'ok' : act.installing || act.pinging ? 'ok' : 'err'}`}
                                  data-testid={`cli-msg-${cli.id}`}
                                >
                                  {act.message}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                };

                // ===============================================================
                // VIEW 0: LOCAL CLI AUTO-DETECT, 1-CLICK INSTALL & SELECT HUB
                // ===============================================================
                if (byokDraft.byokMode === 'local-cli-hub') {
                  return renderLocalCliHub();
                }

                // ===============================================================
                // VIEW A: SINGLE PRIMARY MODEL OMNI MODE (1 Key Does Everything!)
                // ===============================================================
                if (byokDraft.byokMode !== 'specialist-matrix') {
                  const brainSpecs: any[] = (byokStatus?.catalog || []).filter((c: any) =>
                    c.categories?.includes('brain')
                  );
                  const validBrainIds = brainSpecs.map(s => s.id);
                  const activeFocusId = validBrainIds.includes(byokDraft.preferredBrain)
                    ? byokDraft.preferredBrain
                    : validBrainIds.find(id => byokStatus?.providers?.[id]?.hasApiKey) || 'deepseek';
                  const focusedSpec = brainSpecs.find(s => s.id === activeFocusId) || brainSpecs[0];
                  const hasNativeImage = Boolean(focusedSpec?.imageModels?.length);

                  return (
                    <>
                      <div
                        style={{
                          padding: '10px 13px',
                          borderRadius: 10,
                          fontSize: 12,
                          lineHeight: 1.55,
                          background: 'linear-gradient(135deg, rgba(14, 116, 144, 0.2), rgba(30, 41, 59, 0.65))',
                          border: '1px solid rgba(34, 211, 238, 0.35)',
                          color: 'var(--text-main)'
                        }}
                      >
                        💡 <strong>不必购买一堆零散服务！</strong>你只需任选下方<strong>你手头已有的 1 家主模型</strong>
                        填入 Key（甚至不填 Key 直接用本机已登录的 Codex / Claude Code CLI），Egret Wing 的
                        <strong>「单主模型跨模态代偿引擎」</strong>就会自动帮你包揽
                        <strong>
                          代码 + 2D角色贴图 + 标准 3D <code>.glb</code> 模型 + 44.1kHz <code>.wav</code> 游戏音效配乐
                        </strong>
                        全部任务。
                      </div>

                      {/* Step 1: Pick Your ONE Primary Model */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                          第一步：选择你手头常用的唯一主模型
                        </span>
                        <div className="byok-filter-bar">
                          {brainSpecs.map(s => {
                            const isSelected = activeFocusId === s.id && byokDraft.preferredBrain !== 'local-cli';
                            const isReady = byokStatus?.providers?.[s.id]?.configured;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                data-testid={`pick-primary-${s.id}`}
                                className={`byok-filter-btn ${isSelected ? 'active' : ''}`}
                                onClick={() => setByokDraft({ ...byokDraft, preferredBrain: s.id })}
                              >
                                {s.icon} {s.name.split('·')[0].trim()} {isReady ? '✅' : ''}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className="byok-filter-btn"
                            onClick={() =>
                              setByokDraft({ ...byokDraft, byokMode: 'local-cli-hub', preferredBrain: 'local-cli' })
                            }
                          >
                            💻 切换到本机 CLI 直连 / 自动安装
                          </button>
                        </div>
                      </div>

                      {/* Step 2: Single Focused Card */}
                      {byokDraft.preferredBrain === 'local-cli' ? (
                        <div className="provider-box configured">
                          <strong>💻 本机 CLI 与内置零模板引擎全托管模式（0 额外 API 费用）</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            系统优先调用你电脑已登录的 <code>Claude Code</code> / <code>Codex</code> /{' '}
                            <code>WorkBuddy</code> CLI 完成创作，并配合本地高精矢量绘师、本地 <code>.glb</code>{' '}
                            网格编译器与 44.1kHz 声学合成器完成全部资产生成。
                          </div>
                        </div>
                      ) : (
                        focusedSpec && renderProviderBox(focusedSpec)
                      )}

                      {/* Step 3: Live 4-Task Omni Delegation Preview */}
                      {focusedSpec && byokDraft.preferredBrain !== 'local-cli' && (
                        <div className="routing-matrix" style={{ borderColor: 'rgba(251, 191, 36, 0.32)' }}>
                          <div className="routing-cell">
                            <label style={{ color: 'var(--accent-text)' }}>🧠 1. 玩法架构与改码</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              由 <strong>{focusedSpec.name}</strong> 直接合成与迭代标准白鹭 7.0.6 源码，自动保护 📌
                              锁定手感。
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label style={{ color: 'var(--gold-text)' }}>🎨 2. 2D 角色与道具贴图</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {hasNativeImage ? (
                                <>
                                  <strong>同 Key 双通！</strong>直接复用同一把密钥驱动内置生图模型直出高清 PNG
                                  精灵，无需买第二家。
                                </>
                              ) : (
                                <>
                                  <strong>主模型代偿精绘！</strong>无需另买生图 API，直接驱动 {focusedSpec.name}{' '}
                                  编写分层光影渐变 <code>.svg</code> 角色贴图。
                                </>
                              )}
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label style={{ color: 'var(--emerald-ok)' }}>🧊 3. 3D 资产建模 (.glb)</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              <strong>无需另购 3D 服务！</strong>由 {focusedSpec.name}{' '}
                              自动编排三维多部件拓扑，本地实时编译出标准 <code>.glb</code> 网格模型。
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label style={{ color: '#f9a8d4' }}>🎵 4. 游戏音效与配乐 (.wav)</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              <strong>无需另购音效服务！</strong>由 {focusedSpec.name}{' '}
                              编配多轨合成器声学频谱，本地实时渲染 44.1kHz 高保真 <code>.wav</code>。
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  );
                }

                // ===============================================================
                // VIEW B: ADVANCED 13-PROVIDER SPECIALIST MATRIX (Optional)
                // ===============================================================
                return (
                  <>
                    <div className="routing-matrix">
                      <div className="routing-cell">
                        <label>🧠 代码与多模态理解大脑路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-brain"
                          value={byokDraft.preferredBrain}
                          onChange={e => setByokDraft({ ...byokDraft, preferredBrain: e.target.value })}
                        >
                          <option value="auto">⚡ 自动优选 (本机 CLI → 已配云端 API → 内置合成)</option>
                          <option value="local-cli">💻 本机 CLI 优先 (按下方指定 CLI 调用)</option>
                          <option value="gemini">✨ Google Gemini</option>
                          <option value="claude">🧠 Anthropic Claude</option>
                          <option value="openai">🎨 OpenAI (GPT-5 / GPT-4.1 / o3)</option>
                          <option value="deepseek">🐋 DeepSeek 深度求索 (V3 / R1)</option>
                          <option value="qwen">☁️ 阿里百炼 · 通义千问 Qwen</option>
                          <option value="doubao">🌋 字节火山方舟 · 豆包 Seed</option>
                          <option value="builtin-synth">🚀 仅用内置零模板极速合成引擎</option>
                        </select>
                        {(byokDraft.preferredBrain === 'auto' || byokDraft.preferredBrain === 'local-cli') && (
                          <select
                            className="field-select"
                            style={{ marginTop: 4 }}
                            data-testid="route-preferred-cli"
                            value={byokDraft.preferredCli || 'auto'}
                            onChange={e => setByokDraft({ ...byokDraft, preferredCli: e.target.value })}
                          >
                            <option value="auto">💻 本机 CLI：自动顺位选用已安装项</option>
                            {(byokStatus?.cliCatalog || []).map((c: any) => (
                              <option key={c.id} value={c.id}>
                                🎯 固定指定：{c.icon} {c.name} {c.ready ? '(已安装)' : '(未安装)'}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="routing-cell">
                        <label>🎨 2D 游戏原画与透明精灵路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-image"
                          value={byokDraft.preferredImageProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferredImageProvider: e.target.value })}
                        >
                          <option value="auto">⚡ 自动优选 (有生图Key用生图，否则主模型代偿精绘)</option>
                          <option value="openai">🎨 OpenAI (gpt-image 2.5 透明贴图 / 2.6)</option>
                          <option value="gemini">✨ Google Gemini (Nano Banana 2.1)</option>
                          <option value="fal">🖌️ FAL.ai (Recraft V4.1 / FLUX.2)</option>
                          <option value="doubao">🌋 字节即梦 Seedream 5.5</option>
                          <option value="qwen">☁️ 阿里通义万相 2.7</option>
                          <option value="procedural-hd">💎 仅用内置高精矢量绘师</option>
                        </select>
                      </div>

                      <div className="routing-cell">
                        <label>🧊 3D 游戏资产建模路由 (GLB)</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-3d"
                          value={byokDraft.preferred3dProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferred3dProvider: e.target.value })}
                        >
                          <option value="auto">⚡ 自动优选 (有3D Key用云端，否则主模型拓扑直出 .glb)</option>
                          <option value="agent">🧩 只用 Agent 代码建模 (Wing 建模工具，低多边形，不花服务点数)</option>
                          <option value="tripo">🧊 Tripo 3D (v3.1，可绑骨骼配动作)</option>
                          <option value="hunyuan3d">🐉 腾讯混元生3D (极速版 / 专业版 3.1)</option>
                          <option value="meshy">🗿 Meshy AI (最新模型，可绑骨骼配动作)</option>
                          <option value="rodin">🏛️ Hyper3D Rodin (Gen-2.5)</option>
                          <option value="tripo-cli">
                            {`💻 Tripo CLI (本机登录的 tripo 命令，照游戏草模出精模${
                              byokStatus?.modelClis?.['tripo-cli'] ? '' : '，未安装'
                            })`}
                          </option>
                          <option value="meshy-cli">
                            {`💻 Meshy CLI (本机登录的 meshy 命令，照游戏草模出精模${
                              byokStatus?.modelClis?.['meshy-cli'] ? '' : '，未安装'
                            })`}
                          </option>
                        </select>
                        {String(byokDraft.preferred3dProvider).endsWith('-cli') && (
                          <span className="spark-choice-hint">
                            用你在终端登录的账户点数：游戏做好后不自动扣点，在美术面板逐个点「生成 3D
                            模型」才会去做。安装与登录：
                            <code>
                              {byokDraft.preferred3dProvider === 'tripo-cli'
                                ? 'npm install -g tripo-cli 然后 tripo login --region cn'
                                : 'npm install -g meshy-cli 然后 meshy auth login'}
                            </code>
                          </span>
                        )}
                      </div>

                      <div className="routing-cell">
                        <label>🎵 游戏音效 SFX 与配音配乐路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-audio"
                          value={byokDraft.preferredAudioProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferredAudioProvider: e.target.value })}
                        >
                          <option value="auto">⚡ 自动优选 (有音频Key用云端，否则主模型多轨合成 .wav)</option>
                          <option value="elevenlabs">🔊 ElevenLabs (Sound Effects v3 / 配音 / Music 配乐)</option>
                          <option value="minimax">🎵 MiniMax (海螺 Speech 2.8 配音)</option>
                          <option value="procedural-wav">🎹 仅用内置 44.1kHz 声学合成器</option>
                        </select>
                      </div>
                    </div>

                    <div className="byok-filter-bar" role="tablist" aria-label="模型分类筛选">
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setByokFilter('all')}
                      >
                        全部厂商 ({byokStatus?.catalog?.length || 13})
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'brain' ? 'active' : ''}`}
                        onClick={() => setByokFilter('brain')}
                      >
                        🧠 代码与多模态大脑 (6)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'image' ? 'active' : ''}`}
                        onClick={() => setByokFilter('image')}
                      >
                        🎨 2D 原画与透明精灵 (5)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'model3d' ? 'active' : ''}`}
                        onClick={() => setByokFilter('model3d')}
                      >
                        🧊 3D 资产建模 (4)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'audio' ? 'active' : ''}`}
                        onClick={() => setByokFilter('audio')}
                      >
                        🎵 音效与配音配乐 (2)
                      </button>
                    </div>

                    <div className="provider-grid">{filteredCatalog.map((spec: any) => renderProviderBox(spec))}</div>
                  </>
                );
              })()}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  密钥仅存于本机 <code>~/.egret-wing/providers.local.json</code>
                  。未配置任何专项服务时，均由你的唯一主模型全自动代偿完成。
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" onClick={() => setByokModal(false)}>
                    取消
                  </button>
                  <button type="submit" data-testid="btn-save-byok" className="btn-primary">
                    💾 保存模型设置
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Multi-File TypeScript Modular Explorer & Live Editor (P0-2) */}
      {codeModal && (
        <div className="modal-backdrop" onClick={() => setCodeModal(false)}>
          <div
            className="modal-card"
            style={{ width: 'min(980px, 100%)' }}
            onClick={e => e.stopPropagation()}
            data-testid="modular-code-modal"
          >
            <div className="modal-header">
              <h2>
                {'</>'} 多模块 TypeScript 工程与实时编辑器 · 《{bundle?.project?.title}》
              </h2>
              <button type="button" onClick={() => setCodeModal(false)}>
                ✕
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                padding: '8px 12px',
                borderRadius: 8,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              <div
                style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                📂 本地工程路径（可直接用 Cursor / VS Code 打开，自带 <code>types/egret7-wing.d.ts</code> 类型补全）：
                <code style={{ marginLeft: 6, color: 'var(--accent-text)' }}>
                  {bundle?.project?.diskPath || `games/${activeId}`}
                </code>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {!bundle?.project?.isModularTs && (
                  <button
                    type="button"
                    data-testid="btn-upgrade-modular"
                    className="btn-spark"
                    onClick={() => void handleUpgradeModularTs()}
                  >
                    📦 一键拆分为多模块 TS 架构 (scenes / entities / ui / systems)
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-save-module"
                  className="btn-primary"
                  disabled={savingModule}
                  onClick={() => void handleSaveModuleFile()}
                >
                  {savingModule ? '校验并保存中…' : '💾 保存当前模块 (TS语法校验 + 0ms热更)'}
                </button>
              </div>
            </div>

            <div className="module-explorer-split">
              <div className="module-tree-list" role="tablist" aria-label="工程源码目录树">
                {(bundle?.sourceFiles || []).map((sf: any) => (
                  <button
                    key={sf.path}
                    type="button"
                    data-testid={`tree-file-${sf.path}`}
                    className={`module-tree-item ${codeFileTab === sf.path ? 'active' : ''}`}
                    onClick={() => {
                      setCodeFileTab(sf.path);
                      setSourceEditorDraft(sf.content);
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {sf.path.endsWith('.ts') ? '🟦 ' : sf.path.endsWith('.json') ? '📋 ' : '📄 '}
                      {sf.path}
                    </span>
                    <span style={{ fontSize: 10, opacity: 0.65 }}>{sf.lines}L</span>
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    color: 'var(--text-secondary)'
                  }}
                >
                  <span>
                    当前编辑：<code>{codeFileTab}</code>
                  </span>
                  <span>AI 对话迭代时仅检索相关模块并注入局部 Search-Replace 补丁</span>
                </div>
                <textarea
                  data-testid="module-editor-textarea"
                  className="module-code-editor"
                  spellCheck={false}
                  value={sourceEditorDraft}
                  onChange={e => setSourceEditorDraft(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4B: Commercial Multi-Channel Publish & Export Hub */}
      {publishModal && (
        <div className="modal-backdrop" onClick={() => setPublishModal(false)}>
          <div className="modal-card" style={{ width: 'min(780px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🚀 一键商业发布导出 · 《{bundle?.project?.title}》</h2>
              <button type="button" onClick={() => setPublishModal(false)}>
                ✕
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              当前舞台上的拖拽关卡机关、九宫格游戏 UI 与安全区锚点（<code>layout.json</code>）、数值配表（
              <code>tables.json</code>）及锁定手感均会自动编译进发布包：
            </div>

            <div className="publish-cards">
              <div
                className="publish-card featured"
                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 360px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14, color: 'var(--emerald-ok)' }}>
                        💬 微信 / 抖音小游戏商业分包工程
                      </strong>
                      <span
                        className="cap-badge"
                        style={{ borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)' }}
                      >
                        推荐上线
                      </span>
                      <span className="cap-badge">内置 egret7-weapp-adapter.js</span>
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      内置白鹭 7 专属真机适配层（主画布锁定、WebGL2 帧缓冲与触控桥接、安全区与右上胶囊避让）、自动烘焙
                      PNG 合并图集（0 SVG 残留）、首包 <code>&lt;4MB</code> 自动分包与激励视频广告桥接。
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      data-testid="btn-verify-weapp"
                      disabled={Boolean(weappVerifyState?.loading)}
                      onClick={() => void handleVerifyWeapp()}
                      style={{ whiteSpace: 'nowrap', padding: '8px 12px' }}
                    >
                      {weappVerifyState?.loading ? '⏳ 沙箱预检中…' : '🧪 真机 JSVM 沙箱预检'}
                    </button>
                    <button
                      type="button"
                      data-testid="btn-launch-wechat-devtools"
                      className="btn-spark"
                      disabled={Boolean(devtoolsLaunchState?.loading)}
                      onClick={() => void handleLaunchDevtools('wechat')}
                      style={{ whiteSpace: 'nowrap', padding: '8px 12px' }}
                    >
                      {devtoolsLaunchState?.loading ? '⏳ 正在解包拉起…' : '📲 一键导出并拉起微信工具'}
                    </button>
                    <a
                      href={`/api/projects/${encodeURIComponent(activeId)}/export/wechat-minigame.zip`}
                      download={`${activeId}-wechat-minigame.zip`}
                      style={{ textDecoration: 'none', flexShrink: 0 }}
                    >
                      <button
                        type="button"
                        data-testid="btn-export-wechat"
                        className="btn-primary"
                        style={{ whiteSpace: 'nowrap', padding: '8px 14px' }}
                      >
                        📥 导出小游戏包 (.zip)
                      </button>
                    </a>
                  </div>
                </div>

                {/* DevTools Detection & Optional Custom CLI Input */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    fontSize: 11.5,
                    color: 'var(--text-secondary)'
                  }}
                >
                  <span>
                    🛠️ 本机开发者工具检测：
                    {devtoolsStatus?.wechat?.installed ? (
                      <strong style={{ color: 'var(--emerald-ok)' }}>
                        {' '}
                        已识别微信开发者工具 ({devtoolsStatus.wechat.cliPath})
                      </strong>
                    ) : (
                      <span>
                        {' '}
                        未在默认路径检出微信 <code>cli.bat</code>（点击上方按钮仍会自动解包生成可直接导入的工程目录）
                      </span>
                    )}
                  </span>
                  {!devtoolsStatus?.wechat?.installed && (
                    <input
                      type="text"
                      className="field-input"
                      style={{ width: 260, padding: '4px 8px', fontSize: 11 }}
                      placeholder="可选：填入微信微信web开发者工具 cli.bat 路径"
                      value={customDevtoolsCli}
                      onChange={e => setCustomDevtoolsCli(e.target.value)}
                    />
                  )}
                </div>

                {/* JSVM Sandbox Verification Report Banner */}
                {weappVerifyState?.report && (
                  <div
                    data-testid="weapp-jsvm-report"
                    style={{
                      padding: '8px 11px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      lineHeight: 1.5,
                      background: weappVerifyState.report.ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                      border: `1px solid ${weappVerifyState.report.ok ? 'rgba(52, 211, 153, 0.45)' : 'rgba(251, 113, 133, 0.45)'}`,
                      color: 'var(--text-main)'
                    }}
                  >
                    <div
                      style={{ fontWeight: 600, color: weappVerifyState.report.ok ? 'var(--emerald-ok)' : '#fda4af' }}
                    >
                      {weappVerifyState.report.ok
                        ? '✅ 无 DOM 纯微信 wx JSVM 隔离沙箱实机启动通过（0 报错）'
                        : `⚠️ JSVM 沙箱捕获 ${weappVerifyState.report.errors?.length || 1} 处异常`}
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                      主屏 Canvas 顺位：<code>#{weappVerifyState.report.mainCanvasIndex}</code> · WebGL2
                      帧缓冲与精度校验：<code>通过</code> · 合并图集 SVG 零残留：
                      <code>
                        {weappVerifyState.report.leakedSvgCount === 0
                          ? '0 泄漏'
                          : `${weappVerifyState.report.leakedSvgCount} 个`}
                      </code>{' '}
                      · 分包体积：<code>{Math.round((weappVerifyState.report.zipBytes || 0) / 1024)} KB</code>
                    </div>
                  </div>
                )}

                {/* Unpacked Mini-Game Build Folder / Launch Result */}
                {devtoolsLaunchState?.buildDir && (
                  <div
                    data-testid="devtools-launch-result"
                    style={{
                      padding: '8px 11px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      lineHeight: 1.5,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-accent)',
                      color: 'var(--text-main)'
                    }}
                  >
                    <div style={{ fontWeight: 600, color: 'var(--accent-text)' }}>
                      {devtoolsLaunchState.launched
                        ? '📲 已自动拉起微信开发者工具打开工程！'
                        : '📂 已在个人工作区生成可直接导入的独立小游戏目录：'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <code style={{ flex: 1, wordBreak: 'break-all', color: 'var(--text-secondary)' }}>
                        {devtoolsLaunchState.buildDir}
                      </code>
                      <button
                        type="button"
                        style={{ padding: '3px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
                        onClick={() => {
                          navigator.clipboard?.writeText(devtoolsLaunchState.buildDir || '').catch(() => {});
                          notify('📋 已复制小游戏分包目录路径，可在微信开发者工具中直接导入');
                        }}
                      >
                        📋 复制路径
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="publish-card">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <strong style={{ fontSize: 14, color: 'var(--accent-text)' }}>
                    📦 单文件买量试玩广告包 (Playable Ad HTML)
                  </strong>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    零外链单文件 <code>&lt;3MB</code>，完整内联 Egret 7.0.6 引擎、配表、关卡布局与 MRAID / 穿山甲 /
                    优量汇 / AppLovin 商店跳转钩子。
                  </span>
                </div>
                <a
                  href={`/api/projects/${encodeURIComponent(activeId)}/export/playable.html`}
                  download={`${activeId}-playable.html`}
                  style={{ textDecoration: 'none', flexShrink: 0 }}
                >
                  <button
                    type="button"
                    data-testid="btn-export-playable"
                    style={{ whiteSpace: 'nowrap', padding: '8px 14px' }}
                  >
                    📥 导出试玩 HTML
                  </button>
                </a>
              </div>

              <div className="publish-card">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <strong style={{ fontSize: 14, color: 'var(--text-main)' }}>🗂️ 标准白鹭 7.0.6 多文件工程源码包</strong>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    包含完整 ES Module 代码、<code>tables.json</code>、<code>layout.json</code>、<code>AGENTS.md</code>{' '}
                    与官方 <code>llms.txt</code>，方便团队 Git 协作二次开发。
                  </span>
                </div>
                <a
                  href={`/api/projects/${encodeURIComponent(activeId)}/export/source.zip`}
                  download={`${activeId}-egret7-source.zip`}
                  style={{ textDecoration: 'none', flexShrink: 0 }}
                >
                  <button
                    type="button"
                    data-testid="btn-export-source"
                    style={{ whiteSpace: 'nowrap', padding: '8px 14px' }}
                  >
                    📥 导出源码包 (.zip)
                  </button>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile LAN preview */}
      {mobileModal && (
        <div className="modal-backdrop" onClick={() => setMobileModal(false)}>
          <div className="modal-card" style={{ width: 'min(680px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>手机扫码试玩</h2>
              <button type="button" aria-label="关闭手机试玩" onClick={() => setMobileModal(false)}>
                ✕
              </button>
            </div>

            <div className={currentQr ? 'qr-layout' : undefined}>
              {currentQr && (
                <div className="qr-box" data-testid="mobile-qr-svg">
                  <div
                    style={{ width: '100%', height: '100%' }}
                    dangerouslySetInnerHTML={{ __html: currentQr.qrSvg }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {qrLoading && <span role="status">正在检查局域网连接…</span>}
                {qrError && (
                  <p role="alert" data-testid="mobile-qr-error">
                    {qrError}
                  </p>
                )}
                {qrError && qrInfo && (
                  <p data-testid="mobile-qr-last-share">上次成功分享的地址（当前未验证）：{qrInfo.mobileUrl}</p>
                )}
                {currentQr ? (
                  <>
                    <span>请将手机连接到同一局域网，然后扫描二维码。已连接终端：{currentQr.connectedClients} 台</span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        readOnly
                        aria-label="手机试玩地址"
                        data-testid="mobile-play-url"
                        className="field-input"
                        value={currentQr.mobileUrl}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(currentQr.mobileUrl);
                            notify('已复制手机试玩地址');
                          } catch {
                            notify('请手动复制手机试玩地址');
                          }
                        }}
                      >
                        复制
                      </button>
                    </div>
                  </>
                ) : (
                  !qrLoading && (
                    <button
                      type="button"
                      className="btn-primary"
                      data-testid="retry-mobile-qr"
                      onClick={() => void openMobileQrModal()}
                    >
                      重试生成二维码
                    </button>
                  )
                )}
                {previewOrigin && (
                  <a
                    href={`${previewOrigin}/play/${encodeURIComponent(activeId)}`}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="btn-open-mobile-tab"
                  >
                    在本机打开触屏试玩
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: One-Click Egret 5.x Legacy Project Import & AI Remaster */}
      {migrateModal && (
        <div className="modal-backdrop" onClick={() => setMigrateModal(false)}>
          <div className="modal-card" style={{ width: 'min(720px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🔄 导入白鹭 5 (Egret 5.x) 老工程 · 一键 AI 升维重制上台</h2>
              <button type="button" onClick={() => setMigrateModal(false)}>
                ✕
              </button>
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              自动扫描经典白鹭 5.x 项目的 <code>egretProperties.json</code>、<code>src/**/*.ts</code> 与{' '}
              <code>resource/**/*.exml</code> 皮肤，提取原版美术贴图与手感常量，剥离废弃 <code>EUI / RES</code>{' '}
              旧管线，直接合成为 <strong>60FPS Egret Engine 7.0.6</strong> 深度可玩重制舞台，并生成完整迁移审计报告写入{' '}
              <code>bible.md</code>。
            </div>

            <div className="section-card" style={{ gap: 9 }}>
              <strong style={{ fontSize: 12.5, color: 'var(--accent-text)' }}>
                📂 方式一：选择或填写本机白鹭 5 老项目文件夹直接导入
              </strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  data-testid="input-migrate-path"
                  className="field-input"
                  style={{ flex: 1 }}
                  placeholder="例如：D:\EgretProjects\StarFighter_v5（包含 egretProperties.json 或 src/ 目录）"
                  value={migratePath}
                  onChange={e => setMigratePath(e.target.value)}
                />
                <button
                  type="button"
                  data-testid="btn-browse-migrate-folder"
                  disabled={Boolean(pickingFolder)}
                  onClick={() =>
                    void handlePickNativeFolder('migrate', '选择白鹭 5.x 老工程目录', p => setMigratePath(p))
                  }
                  style={{ whiteSpace: 'nowrap', padding: '7px 12px' }}
                >
                  {pickingFolder === 'migrate' ? '等待选择…' : '📂 系统浏览…'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="text"
                  className="field-input"
                  style={{ flex: 1 }}
                  placeholder="可选：自定义重制版新标题（留空自动读取原工程名）"
                  value={migrateTitle}
                  onChange={e => setMigrateTitle(e.target.value)}
                />
                <button
                  type="button"
                  data-testid="btn-submit-migrate"
                  className="btn-primary"
                  disabled={migrating || !migratePath.trim()}
                  onClick={() => void handleImportEgret5({ sourcePath: migratePath.trim() })}
                  style={{ whiteSpace: 'nowrap', padding: '8px 16px' }}
                >
                  {migrating ? '正在扫描迁移…' : '🚀 扫描目录并迁移上台'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 12.5, color: 'var(--gold-text)' }}>
                ⚡ 方式二：手头暂无老工程目录？一键体验内置真实白鹭 5.2 老工程样板升维重制
              </strong>
              <div className="migrate-demo-grid">
                <button
                  type="button"
                  data-testid="btn-demo-migrate-star-wing"
                  className="migrate-demo-card"
                  disabled={migrating}
                  onClick={() => void handleImportEgret5({ demoPreset: 'star-wing' })}
                >
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}
                  >
                    <strong style={{ color: 'var(--accent-text)', fontSize: 13 }}>
                      🚀 样板 A：《雷霆星翼》Egret 5.2.33
                    </strong>
                    <span className="cap-badge">弹幕射击老工程</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    含 <code>egretProperties.json</code>、<code>Main.ts</code> 旧计时器弹幕与原版星翼战机贴图 →
                    自动迁移原图并升维为<strong>极限擦弹 + 脉冲弹反 + 肉鸽三选一</strong>白鹭 7 舞台。
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="btn-demo-migrate-gold-claw"
                  className="migrate-demo-card"
                  disabled={migrating}
                  onClick={() => void handleImportEgret5({ demoPreset: 'gold-claw' })}
                >
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}
                  >
                    <strong style={{ color: 'var(--gold-text)', fontSize: 13 }}>
                      ⛏️ 样板 B：《黄金星钩》Egret 5.2 + EUI
                    </strong>
                    <span className="cap-badge">EUI + EXML 老工程</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    含 <code>GameSkin.exml</code> 与 <code>eui.Component</code> 旧界面代码 → 自动剥离废弃 EUI 升维为
                    <strong>物理弹球重扣连击</strong>白鹭 7 舞台，附完整 API 映射清单。
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: Project Hub — My Projects + Read-Only Official Templates + Custom Local Disk Workspace (P0-1) */}
      {projectHubOpen && (
        <div className="modal-backdrop" onClick={() => setProjectHubOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 'min(960px, 100%)' }}
            onClick={e => e.stopPropagation()}
            data-testid="project-hub-modal"
          >
            <div className="modal-header">
              <h2>🏠 项目主页 · 个人工作区与官方模板库</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setProjectHubOpen(false);
                    setCreateModalTab('spark');
                    setNewSparkModal(true);
                  }}
                >
                  ✨ 一句话新建游戏
                </button>
                <button type="button" onClick={() => setProjectHubOpen(false)}>
                  ✕
                </button>
              </div>
            </div>

            {/* Workspace Root & Open Arbitrary Disk Folder Controls (with Native OS Folder Picker!) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                padding: 12,
                borderRadius: 8,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              <form onSubmit={handleSaveWorkspaceRoot} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  📂 个人新建/克隆默认存储工作区（可设为任意盘符如 <code>D:\MyGames</code>）
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    data-testid="workspace-root-input"
                    className="field-input"
                    style={{ padding: '6px 9px', fontSize: 12 }}
                    value={wsRootDraft}
                    onChange={e => setWsRootDraft(e.target.value)}
                    placeholder="例如 D:\MyGames"
                  />
                  <button
                    type="button"
                    data-testid="btn-browse-ws-root"
                    disabled={Boolean(pickingFolder)}
                    onClick={() =>
                      void handlePickNativeFolder('ws-root', '选择个人默认游戏存储工作区文件夹', p => setWsRootDraft(p))
                    }
                    style={{ whiteSpace: 'nowrap', padding: '6px 10px', fontSize: 12 }}
                    title="唤起原生系统目录选择框"
                  >
                    {pickingFolder === 'ws-root' ? '选择中…' : '📂 浏览…'}
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-save-workspace-root"
                    style={{ whiteSpace: 'nowrap', padding: '6px 10px', fontSize: 12 }}
                  >
                    保存目录
                  </button>
                </div>
              </form>

              <form onSubmit={handleOpenExternalFolder} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  📁 直接打开电脑任意位置的已有游戏文件夹
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    data-testid="open-external-input"
                    className="field-input"
                    style={{ padding: '6px 9px', fontSize: 12 }}
                    value={externalFolderDraft}
                    onChange={e => setExternalFolderDraft(e.target.value)}
                    placeholder="输入或浏览选择本地项目目录"
                  />
                  <button
                    type="button"
                    data-testid="btn-browse-external-project"
                    disabled={Boolean(pickingFolder)}
                    onClick={() =>
                      void handlePickNativeFolder('ext-open', '选择要直接打开的白鹭 7 游戏项目目录', p =>
                        setExternalFolderDraft(p)
                      )
                    }
                    style={{ whiteSpace: 'nowrap', padding: '6px 10px', fontSize: 12 }}
                    title="唤起原生系统目录选择框"
                  >
                    {pickingFolder === 'ext-open' ? '选择中…' : '📂 浏览…'}
                  </button>
                  <button
                    type="submit"
                    data-testid="btn-open-external-folder"
                    className="btn-primary"
                    style={{ whiteSpace: 'nowrap', padding: '6px 12px', fontSize: 12 }}
                  >
                    挂载打开
                  </button>
                </div>
              </form>
            </div>

            {/* Section 1: User's Own Projects */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5, color: 'var(--accent-text)' }}>
                  🎮 我的项目 ({workspaceCatalog.userProjects.length})
                </strong>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  每次迭代与资产导入均自动生成本地 ZIP 快照备份
                </span>
              </div>

              {workspaceCatalog.userProjects.length === 0 ? (
                <div
                  style={{
                    padding: 18,
                    borderRadius: 8,
                    border: '1px dashed var(--border-subtle)',
                    textAlign: 'center',
                    fontSize: 12.5,
                    color: 'var(--text-secondary)'
                  }}
                >
                  你的个人工作区还没有项目 — 可以点击下方任意<strong>官方模板的「🚀 克隆为我的项目」</strong>
                  ，或点击右上角<strong>「✨ 一句话新建游戏」</strong>！
                </div>
              ) : (
                <div className="hub-grid">
                  {workspaceCatalog.userProjects.map(proj => (
                    <div
                      key={proj.id}
                      data-testid={`user-proj-card-${proj.id}`}
                      className={`hub-card ${proj.id === activeId ? 'active-proj' : ''}`}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          {renamingId === proj.id ? (
                            <div style={{ display: 'flex', gap: 4, width: '100%' }}>
                              <input
                                type="text"
                                className="field-input"
                                style={{ padding: '3px 7px', fontSize: 12 }}
                                value={renameDraft}
                                onChange={e => setRenameDraft(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn-primary"
                                style={{ padding: '3px 8px', fontSize: 11 }}
                                onClick={() => void handleRenameProject(proj.id)}
                              >
                                ✓
                              </button>
                              <button
                                type="button"
                                style={{ padding: '3px 6px', fontSize: 11 }}
                                onClick={() => setRenamingId(null)}
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <>
                              <strong style={{ fontSize: 13.5 }}>{proj.title}</strong>
                              <span className="cap-badge">
                                {proj.isModularTs ? '📦 TS多模块' : `r${proj.revision || 1}`}
                              </span>
                            </>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                          title={proj.diskPath}
                        >
                          📍 {proj.diskPath || proj.id}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          自动备份快照：{proj.backupCount ?? 0} 份 · 修订 r{proj.revision || 1}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          onClick={() => {
                            setActiveId(proj.id);
                            setProjectHubOpen(false);
                          }}
                        >
                          ▶ 打开编辑
                        </button>
                        <button
                          type="button"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => {
                            setRenamingId(proj.id);
                            setRenameDraft(proj.title);
                          }}
                        >
                          ✏️ 重命名
                        </button>
                        <button
                          type="button"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => void handleForkProject(proj.id, `${proj.title} · 副本`)}
                        >
                          📋 复制
                        </button>
                        <button
                          type="button"
                          data-testid={`btn-reveal-proj-${proj.id}`}
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => void handleRevealInExplorer(proj.diskPath)}
                          title="在系统资源管理器 / Finder 中定位文件夹"
                        >
                          🗂️ 目录
                        </button>
                        <a
                          href={`/api/projects/${encodeURIComponent(proj.id)}/export/backup.zip`}
                          download={`${proj.id}-backup.zip`}
                        >
                          <button type="button" style={{ padding: '4px 8px', fontSize: 11 }}>
                            💾 备份ZIP
                          </button>
                        </a>
                        <button
                          type="button"
                          style={{ padding: '4px 8px', fontSize: 11, color: 'var(--rose-alert)' }}
                          onClick={async () => {
                            const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}/delete`, {
                              method: 'POST'
                            });
                            const data = await res.json();
                            if (res.ok) {
                              if (data.workspace) setWorkspaceCatalog(data.workspace);
                              if (data.projects) setProjects(data.projects);
                              if (proj.id === activeId && data.projects?.[0]) setActiveId(data.projects[0].id);
                              notify('🗑️ 已移除该项目');
                            }
                          }}
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 2: Official Read-Only Showcase Templates */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 12
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5 }}>🛡️ 官方标杆模板库（母版只读保护 · 点击一键克隆独立副本）</strong>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  克隆后自动生成多模块 TypeScript 目录结构
                </span>
              </div>

              <div className="hub-grid">
                {workspaceCatalog.templates.map(tpl => (
                  <div
                    key={tpl.id}
                    data-testid={`tpl-card-${tpl.id}`}
                    className={`hub-card ${tpl.id === activeId ? 'active-proj' : ''}`}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 13 }}>{tpl.title}</strong>
                        <span className="cap-badge">
                          {tpl.mode === '3d' ? '3D 舞台' : tpl.aspect === '9:16' ? '竖屏 9:16' : '横屏 16:9'}
                        </span>
                      </div>
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                        {tpl.subtitle || tpl.brief}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        data-testid={`btn-fork-${tpl.id}`}
                        className="btn-primary"
                        style={{ flex: 1, justifyContent: 'center', padding: '5px 10px', fontSize: 11.5 }}
                        onClick={() => void handleForkProject(tpl.id)}
                      >
                        🚀 克隆为我的项目
                      </button>
                      <button
                        type="button"
                        style={{ padding: '5px 10px', fontSize: 11.5 }}
                        onClick={() => {
                          setActiveId(tpl.id);
                          setProjectHubOpen(false);
                        }}
                      >
                        👀 试玩母版
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 8: Standalone Desktop Client, Crash Auto-Guardian & OTA Hot-Update Center (P2) */}
      {desktopModal && (
        <div className="modal-backdrop" onClick={() => setDesktopModal(false)}>
          <div
            className="modal-card"
            style={{ width: 'min(820px, 100%)' }}
            onClick={e => e.stopPropagation()}
            data-testid="desktop-runtime-modal"
          >
            <div className="modal-header">
              <h2>🖥️ 独立桌面客户端 · 崩溃自动守护 · 版本更新</h2>
              <button type="button" onClick={() => setDesktopModal(false)}>
                ✕
              </button>
            </div>

            {/* Section 1: Zero-Environment Standalone Desktop Installer (.exe / .dmg) */}
            <div className="publish-card featured" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 400px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14, color: 'var(--emerald-ok)' }}>
                      💿 免环境独立桌面安装包 (Windows .exe & macOS .dmg)
                    </strong>
                    <span
                      className="cap-badge"
                      style={{ borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)' }}
                    >
                      v{desktopStatus?.appVersion || '1.0.0'} 正式成品
                    </span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    无需目标电脑安装 Node.js 或敲任何命令行——内置便携运行时、白鹭 7.0.6
                    引擎、系统托盘驻留、原生文件对话框与崩溃自动重启守护，策划、独立美术与高校学生双击即装即用。
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {desktopStatus?.artifacts?.windowsSetupExe && (
                    <button
                      type="button"
                      data-testid="btn-reveal-installer"
                      className="btn-primary"
                      style={{ whiteSpace: 'nowrap', padding: '8px 14px' }}
                      onClick={() => void handleRevealInExplorer(desktopStatus.artifacts.windowsSetupExe)}
                    >
                      🗂️ 定位 Windows 安装包 ({desktopStatus.artifacts.windowsSetupSizeMb} MB)
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 11.5 }}>
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>🪟 Windows 单文件安装器</div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                    {desktopStatus?.artifacts?.windowsSetupExe
                      ? `已就绪 · ${desktopStatus.artifacts.windowsSetupSizeMb} MB (.exe)`
                      : '可执行 npm run build:desktop 构建'}
                  </div>
                </div>
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>🦀 Tauri v2 跨平台原生壳</div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                    {desktopStatus?.artifacts?.tauriConfigured
                      ? '已就绪 · 支持 Win NSIS / macOS Universal .dmg'
                      : '未配置'}
                  </div>
                </div>
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>⚛️ Electron 桌面分发配置</div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                    {desktopStatus?.artifacts?.electronConfigured ? '已就绪 · electron-builder 双端清单完备' : '未配置'}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Sidecar Crash Auto-Guardian & Global Shortcuts */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="section-card" style={{ gap: 6 }}>
                <strong style={{ fontSize: 13, color: 'var(--text-main)' }}>🛡️ 崩溃自动守护与运行遥测</strong>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <div>
                    运行宿主：
                    <code>
                      {desktopStatus?.isDesktopShell ? '独立桌面客户端壳 (Desktop Shell)' : '本地开发守护服务'}
                    </code>
                  </div>
                  <div>
                    守护自愈恢复次数：<code>{desktopStatus?.watchdogRestarts ?? 0} 次</code>（子进程退出 &lt;0.6s
                    自动拉起）
                  </div>
                  <div>
                    未捕获异常防护盾拦截：<code>{desktopStatus?.shieldedExceptions ?? 0} 次</code>
                  </div>
                  <div>
                    便携引擎版本：<code>Egret 7.0.6 · Node {desktopStatus?.nodeVersion || ''}</code>
                  </div>
                </div>
              </div>

              <div className="section-card" style={{ gap: 6 }}>
                <strong style={{ fontSize: 13, color: 'var(--text-main)' }}>⌨️ 窗口与全局快捷键矩阵</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
                  {(desktopStatus?.shortcuts || []).map((sc: any, i: number) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <code style={{ color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>{sc.keys}</code>
                      <span style={{ color: 'var(--text-secondary)', textAlign: 'right' }}>{sc.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Desktop update discovery and write capabilities */}
            <div className="section-card" style={{ gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap'
                }}
              >
                <strong style={{ fontSize: 13.5, color: 'var(--accent-text)' }}>桌面版本更新</strong>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="field-input"
                    style={{ width: 132, padding: '5px 8px', fontSize: 11.5 }}
                    value={otaChannel}
                    onChange={e => setOtaChannel(e.target.value as 'stable' | 'beta')}
                  >
                    <option value="stable">🟢 Stable 正式版</option>
                    <option value="beta">🧪 Beta 先锋版</option>
                  </select>
                  <button
                    type="button"
                    data-testid="btn-check-ota"
                    className="btn-primary"
                    disabled={Boolean(otaCheckState?.loading)}
                    onClick={() => void handleCheckOtaUpdate()}
                    style={{ whiteSpace: 'nowrap', padding: '6px 12px', fontSize: 12 }}
                  >
                    {otaCheckState?.loading ? '正在检查…' : '检查新版本'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-apply-ota"
                    disabled={!canApplyOta}
                    aria-describedby={otaWritesEnabled ? undefined : 'ota-write-status'}
                    onClick={() => void handleApplyOtaUpdate()}
                  >
                    {otaCheckState?.applying ? '正在应用…' : '应用更新'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-rollback-ota"
                    disabled={!canRollbackOta}
                    aria-describedby={otaWritesEnabled ? undefined : 'ota-write-status'}
                    onClick={() => void handleRollbackOtaUpdate()}
                  >
                    回滚上一快照
                  </button>
                </div>
              </div>
              {!otaWritesEnabled && (
                <p id="ota-write-status" style={{ margin: 0, fontSize: 12 }}>
                  {desktopStatus?.ota?.writeDisabledReason || '当前服务仅可检查版本，应用更新和回滚已禁用。'}
                </p>
              )}
              {otaCheckState?.error && <p role="alert">{otaCheckState.error}</p>}

              <input
                type="text"
                className="field-input"
                style={{ fontSize: 11.5, padding: '6px 9px', fontFamily: 'ui-monospace, monospace' }}
                value={otaFeedDraft}
                onChange={e => setOtaFeedDraft(e.target.value)}
                placeholder="热更新清单地址 (Manifest URL)"
              />

              {otaCheckState?.info && (
                <div
                  data-testid="ota-status-banner"
                  style={{
                    padding: '8px 11px',
                    borderRadius: 8,
                    fontSize: 12,
                    background: otaCheckState.info.updateAvailable
                      ? 'rgba(251, 191, 36, 0.12)'
                      : 'rgba(16, 185, 129, 0.12)',
                    border: `1px solid ${otaCheckState.info.updateAvailable ? 'rgba(251, 191, 36, 0.45)' : 'rgba(52, 211, 153, 0.45)'}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontWeight: 600,
                        color: otaCheckState.info.updateAvailable ? 'var(--gold-text)' : 'var(--emerald-ok)'
                      }}
                    >
                      {otaCheckState.info.updateAvailable
                        ? `🚀 发现可用新版本 v${otaCheckState.info.latestVersion}（当前 v${otaCheckState.info.currentVersion}）`
                        : `✅ 当前版本 v${otaCheckState.info.currentVersion} 已是最新`}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {otaCheckState.info.notes}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
