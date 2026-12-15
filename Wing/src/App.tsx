// SPDX-License-Identifier: Apache-2.0
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isGame3d, requestedMotion } from '../server/creation-format.mjs';
import { AboutWing } from './AboutWing';
import { ProjectReads } from './project-documents';
import { useBibleDocument } from './useBibleDocument';
import { downloadWork } from './download-work';
import { WorkProgress, workFetch, beginWork } from './WorkProgress';
import { ModelDesign } from './ModelDesign';
import { AssetModelReview, AssetRow, AssetWindow, releaseSlotAudio } from './AssetWindow';
import { TableEditor } from './TableEditor';
import { mergeDiscovered, type Draft, type Tables } from './table-model';
import { GeneLab } from './GeneLab';
import { MobileExport } from './MobileExport';
import { WechatTestPanel } from './WechatTestPanel';
import { ReleasePanel } from './ReleasePanel';
import { BuildView, BuildsChip, BuildsList, EFFORT_NAMES, RUNNING_STATES } from './BuildPanel';
import { ReplayCard } from './BuildFilm';
import type { AskedPicture } from './BuildFilm';
import { BuildNotices, BuildQueueView, useBuildQueue } from './BuildQueue';
import type { BuildList, BuildSnapshot } from './BuildPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { EngineVersionPicker } from './EngineVersionPicker';
import type { EngineJob } from './EngineVersionPicker';
import type { ConfirmRequest } from './ConfirmDialog';
import { HealthPanel } from './HealthPanel';
import { ProjectHub } from './ProjectHub';
import type { HubProject } from './ProjectHub';
import { ServicesCard } from './ServicesCard';
import { FrameReportPanel } from './FrameReportPanel';
import { qualityLines, telemetryValue } from './frameReport';

const RetroWorkspace = React.lazy(() => import('./RetroWorkspace'));
type WingMode = 'simple' | 'pro' | 'retro';

// Unmount the active game and its tools while the retro editors own the preview.
function StageAndDesk({ active, children }: { active: boolean; children: React.ReactNode }) {
  return active ? <main className="wing-main">{children}</main> : null;
}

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
  projectKey?: string;
  updatedAt?: string;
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
  /** Of an official template: with a reading guide; with a picture of its play. */
  hasGuide?: boolean;
  hasCover?: boolean;
  /** Of an official template: its wow moment, and the skeleton it is the example of. */
  wow?: { zh?: string; en?: string };
  exampleOf?: string;
}

interface PinEntry {
  key: string;
  value: number | string | boolean;
  reason: string;
  pinnedAt: string;
}

interface SparkEntry {
  replay?: Record<string, unknown>;
  revision?: number;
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

/**
 * A request this workbench sent that starts a build: the build's id, which the server takes, and when it was sent,
 * for the clock before the server tells of the build.
 */
interface PendingBuild {
  id: string;
  startedAt: number;
}

/**
 * The version a build is still making, as the stage plays it (制作中): the build, the copy it works in as it was when
 * the creator switched to it or last refreshed it, and when that was.
 */
interface StageDraft {
  owner: string;
  buildId: string;
  studioId: string;
  loadedAt: number;
  token: number;
}

/** The kinds of request that start a build, one of each at a time from this workbench. */
type BuildContext = 'create' | 'guided' | 'edit' | 'heal';

/** Words Wing shows in its own chrome, without the picture characters some of them arrive with. */
function plainText(text: string) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** A new build's id, which the server takes for its own. */
function newBuildId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `build-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** The answer of a request stopped by the creator: no failure, the game as it was. */
function wasStopped(status: number, data: any) {
  return status === 409 && data?.code === 'BUILD_STOPPED';
}

/** What the creator picks for a new game; `auto` leaves it to the description. */
interface SparkChoices {
  dimension: 'auto' | '2d' | '3d';
  orientation: 'auto' | 'landscape' | 'portrait';
  animation: 'auto' | 'static' | 'frames' | 'bones' | 'spine';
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
      ['bones', '白鹭龙骨'],
      ['spine', 'Spine（第三方）']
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

const ANIMATION_HINTS: Record<SparkChoices['animation'], string> = {
  auto: '由 Agent 按玩法选择。动作丰富、需要换装或表情的角色，建议选白鹭龙骨。',
  static: '主角使用一张静态图，适合只需平移、旋转或缩放的角色。',
  frames: '按待机、移动等状态切换序列帧，适合逐帧绘制的角色。',
  bones: '白鹭龙骨支持动作叠加、表情和换装，可在「复古」模式继续编辑。',
  spine: 'Spine 4.3 使用独立播放器。请核对授权。RSDK 原生打包须另配游戏入口。'
};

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
                放大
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
                  上传参考图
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
                  {view === 'doc' ? '按补充重写' : '按补充重新生成'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {error && !busy && (
        <div className="guided-error" role="alert" data-testid="guided-error">
          {error}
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
            按这些设定生成游戏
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
        路线图 {open ? '▴' : '▾'}
      </button>
      {open && (
        <>
          <ol className="roadmap-steps">
            {milestones.map((milestone, index) => (
              <li key={`${index}-${milestone.title}`} className={milestone.done ? 'done' : ''}>
                <span>
                  {milestone.done ? '✓' : '○'} {milestone.title}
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
  const [activeId, setActiveId] = useState<string>('');
  const [bundle, setBundle] = useState<any>(null);
  const openBundle = useRef<any>(null);
  openBundle.current = bundle;
  const pendingLayouts = useRef<{
    key: string;
    baseline: any;
    active: boolean;
    next?: { layout: any; reset: boolean };
  } | null>(null);
  const editingModule = useRef<{ projectKey: string; path: string; base: string } | null>(null);
  function startModule(file: { path: string; content: string }, projectKey: string) {
    editingModule.current = { projectKey, path: file.path, base: file.content };
    setSourceEditorDraft(file.content);
  }
  const [tasteProfile, setTasteProfile] = useState<any>(null);
  const [byokStatus, setByokStatus] = useState<any>(null);
  const [mcpEndpoint, setMcpEndpoint] = useState<string>('');

  const [uiMode, setUiMode] = useState<WingMode>('simple');
  const [retroTab, setRetroTab] = useState<'layout' | 'rig' | 'source'>('layout');
  const [retroFile, setRetroFile] = useState<{ project: string; path: string } | null>(null);
  const [retroSlot, setRetroSlot] = useState<{ project: string; slot: string } | null>(null);
  const [retroStatus, setRetroStatus] = useState({ dirty: false, busy: false });
  const retroOccupied = useRef(false);
  const retroState = useCallback((dirty: boolean, busy: boolean) => {
    retroOccupied.current = dirty || busy;
    setRetroStatus(prev => (prev.dirty === dirty && prev.busy === busy ? prev : { dirty, busy }));
  }, []);
  const inRetro = uiMode === 'retro';
  const modeRef = useRef<WingMode>(uiMode);
  modeRef.current = uiMode;
  const [showOnboarding, setShowOnboarding] = useState<boolean>(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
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
  // The first time Wing opens: the hub shows what Wing found to make games with.
  const [firstRun, setFirstRun] = useState<boolean>(false);
  const bootedRef = useRef(false);
  // Once the creator leaves the hub, the first run is over.
  useEffect(() => {
    if (!projectHubOpen) setFirstRun(false);
  }, [projectHubOpen]);
  // Changes whenever the projects or a game changed, for the hub's summaries and a game's health to be read again.
  const [healthKey, setHealthKey] = useState(0);
  const [workspaceCatalog, setWorkspaceCatalog] = useState<{
    userWorkspaceRoot: string;
    userProjects: ProjectMeta[];
    templates: ProjectMeta[];
  }>({ userWorkspaceRoot: '', userProjects: [], templates: [] });

  // P0-3: Drag-and-Drop Assets, Spine & PNG Atlas Baker state
  const [draggingOverStage, setDraggingOverStage] = useState<boolean>(false);
  const [draggingOverDock, setDraggingOverDock] = useState<boolean>(false);
  const [importingAssets, setImportingAssets] = useState<boolean>(false);
  const [atlasPreview, setAtlasPreview] = useState<any>(null);
  const [bakingAtlas, setBakingAtlas] = useState<boolean>(false);

  // P1-4 & P1-5: 2D Game UI Prefab Assembler, Safe-Area Overlay & WeApp JSVM / DevTools state
  const [stageEditCategory, setStageEditCategory] = useState<'props' | 'ui'>('props');
  const [safeGuideVisible, setSafeGuideVisible] = useState<boolean>(false);
  const [releaseSaved, setReleaseSaved] = useState(0);
  const pendingForkUiRestoreRef = useRef<{ paused: boolean; safeGuide: boolean } | null>(null);
  // What the stage shows besides the game, so that a stage the check reloads comes back paused or guided as it was.
  const stageViewRef = useRef({ paused: false, safeGuide: false });

  // P2-6: Native Desktop Shell, OS Dialogs, Crash Watchdog & OTA Hot-Update state
  const [desktopModal, setDesktopModal] = useState<boolean>(false);
  const [desktopStatus, setDesktopStatus] = useState<any>(null);
  // Refreshing desktop status must not overwrite an in-progress edit or restore an old feed.
  const [otaChannelDraft, setOtaChannel] = useState<'stable' | 'beta'>();
  const [otaFeedDraft, setOtaFeedDraft] = useState<string>();
  const otaChannel = otaChannelDraft ?? (desktopStatus?.ota?.channel === 'beta' ? 'beta' : 'stable');
  const [rollingBack, setRollingBack] = useState(false);
  const [otaCheckState, setOtaCheckState] = useState<{
    loading?: boolean;
    applying?: boolean;
    info?: any;
    error?: string;
  } | null>(null);
  const [otaProgress, setOtaProgress] = useState<{ phase: string; percent: number; detail: string } | null>(null);
  const otaBusy = Boolean(otaCheckState?.loading || otaCheckState?.applying || rollingBack);
  const otaWritesEnabled = desktopStatus?.ota?.writesEnabled === true;
  const canApplyOta =
    otaWritesEnabled &&
    otaCheckState?.info?.updateAvailable === true &&
    Boolean(otaCheckState.info.patchUrl) &&
    !otaBusy;
  const canRollbackOta = otaWritesEnabled && desktopStatus?.ota?.hasRollback === true && !otaBusy;
  const [pickingFolder, setPickingFolder] = useState<string | null>(null);

  // Stage & Direct Canvas Editor state
  const [viewMode, setViewMode] = useState<'landscape' | 'portrait' | 'split'>('landscape');
  const [compareChoice, setCompareChoice] = useState<{ project: string; revision: number } | null>(null);
  const compareReady = useRef(false);

  const [stageReloadToken, setStageReloadToken] = useState<number>(1);
  // The latest step of an engine download the server told: the engine menu follows it.
  const [engineEvent, setEngineEvent] = useState<{ job: EngineJob; at: number } | null>(null);
  const [paused, setPaused] = useState<boolean>(false);
  useEffect(() => {
    stageViewRef.current = { paused, safeGuide: safeGuideVisible };
  }, [paused, safeGuideVisible]);
  const [inspectMode, setInspectMode] = useState<boolean>(false);
  const [editTool, setEditTool] = useState<string>('move');
  const [scenes, setScenes] = useState<Array<{ id: string; label: string; icon: string }>>([]);
  const [currentScene, setCurrentScene] = useState<string | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [telemetry, setTelemetry] = useState<any>({});
  const fps = telemetryValue(telemetry.fps);
  const drawCalls = telemetryValue(telemetry.drawCalls);
  const quality = profilerOpen ? qualityLines(telemetry.worldQuality) : [];
  const stageTime = telemetryValue(telemetry.time);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [activeScrubIdx, setActiveScrubIdx] = useState<number | null>(null);
  const [stageError, setStageError] = useState<string>('');

  // Right Dock state
  const [dockTab, setDockTab] = useState<'chat' | 'health' | 'tuning' | 'memory' | 'assets'>('chat');
  const [chatText, setChatText] = useState<string>('');
  const [chatAttachments, setChatAttachments] = useState<AttachmentItem[]>([]);
  const [iterating, setIterating] = useState<boolean>(false);
  const [auditBlocked, setAuditBlocked] = useState(true);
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
  // Remember the 2D pick when the creator switches dimensions. Never send it with a 3D request.
  const sparkIs3d = isGame3d(newSparkBrief, sparkChoices.dimension);
  const creationChoices: SparkChoices = sparkIs3d ? { ...sparkChoices, animation: 'auto' } : sparkChoices;
  const animationHint = useMemo(() => {
    if (sparkIs3d) return '3D 角色优先使用 GLB / glTF 模型自带的动作。静态模型需要另做动画。';
    const picked = sparkChoices.animation;
    return ANIMATION_HINTS[picked === 'auto' ? (requestedMotion(newSparkBrief) ?? 'auto') : picked];
  }, [sparkIs3d, sparkChoices.animation, newSparkBrief]);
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
  const pendingMoment = useRef<{ id: string; project: string } | null>(null);
  function closeQuickSpark() {
    pendingMoment.current = null;
    setCapturedMoment(null);
    setQuickSparkOpen(false);
  }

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
  // WebSocket and keyboard listeners outlive a particular editor render.
  const moduleEditor = useRef({ visible: codeModal, save: handleSaveModuleFile });
  moduleEditor.current = { visible: codeModal, save: handleSaveModuleFile };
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
  // The builds Wing runs, as the server tells of them, kept across a reload; and the requests this workbench sent that
  // started one, by kind, until they are answered.
  const [builds, setBuilds] = useState<BuildList>({ running: [], recent: [] });
  const [pendingBuilds, setPendingBuilds] = useState<Partial<Record<BuildContext, PendingBuild>>>({});
  const pendingRef = useRef<Partial<Record<BuildContext, PendingBuild>>>({});
  const [buildsOpen, setBuildsOpen] = useState(false);
  // Every build of this home, across projects, and the notices of those that ended or stopped making progress.
  const [queueOpen, setQueueOpen] = useState(false);
  const buildQueue = useBuildQueue(builds);
  const queueActive = buildQueue.queue?.builds.filter(entry => entry.active).length ?? builds.running.length;
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const closeConfirm = useCallback(() => setConfirmRequest(null), []);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [autoHealing, setAutoHealing] = useState<boolean>(false);
  const buildById = (id?: string) =>
    id ? (builds.running.find(build => build.id === id) ?? builds.recent.find(build => build.id === id) ?? null) : null;
  // The build at work on the open project, whoever started it: this workbench, another window, or one before a reload.
  const activeBuild = builds.running.find(build => build.projectId === activeId) ?? null;
  const [geneBusy, setGeneBusy] = useState(false);
  const projectBusy = geneBusy || iterating || autoHealing || Boolean(activeBuild);
  // The stage may play the version a build is still making instead of the current one. Switching changes only what the
  // creator sees: the agent, its browser, its copy and the build go on as they were.
  const [stageDraft, setStageDraft] = useState<StageDraft | null>(null);
  const stageDraftRef = useRef<StageDraft | null>(null);
  stageDraftRef.current = stageDraft;
  useEffect(() => {
    closeQuickSpark();
  }, [activeId, stageDraft?.token]);
  // A new game's build the creator chose to watch on the stage, offered by the stage's switch while it runs.
  const [draftOffer, setDraftOffer] = useState('');
  // What the version being made reported going wrong, kept apart from the game's own errors and repairs.
  const [draftErrors, setDraftErrors] = useState<string[]>([]);
  // A short word on the stage when it goes back to the current version.
  const [stageNotice, setStageNotice] = useState('');
  // How the stage was held before it played a new game being made, held its own way.
  const viewBeforeDraft = useRef<'landscape' | 'portrait' | 'split' | null>(null);
  const draftBuild = stageDraft ? buildById(stageDraft.buildId) : null;
  const draftFinished = draftBuild?.state === 'done';
  const offeredBuild = builds.running.find(build => build.id === draftOffer && build.studioId) ?? null;
  const stageBuild = draftBuild ?? offeredBuild ?? (activeBuild?.studioId ? activeBuild : null);
  // The copy's files the agent changed since the creator loaded it, and whether it works in another copy now.
  const draftChanged =
    stageDraft && draftBuild ? (draftBuild.draft?.changes ?? []).filter(at => at > stageDraft.loadedAt).length : 0;
  const draftMoved = Boolean(stageDraft && draftBuild?.studioId && draftBuild.studioId !== stageDraft.studioId);
  // How long a new game takes, as the creator should expect it: Codex or Claude Code in its own folder builds step by
  // step, plays and has the game reviewed, which takes an hour or hours; one answer in a message takes minutes.
  const studioWriter =
    byokStatus?.studio?.on !== false &&
    (byokStatus?.gameWriters || []).some(
      (writer: { kind: string; id: string }) => writer.kind === 'local-cli' && ['codex', 'claude'].includes(writer.id)
    );
  const madeHere = builds.recent.filter(build => build.kind === 'create' && build.state === 'done' && build.endedAt);
  const madeMinutes = madeHere.length
    ? Math.round(
        madeHere.slice(0, 5).reduce((sum, build) => sum + (build.endedAt! - build.startedAt), 0) /
          Math.min(5, madeHere.length) /
          60000
      )
    : 0;
  const createTiming = `${
    studioWriter
      ? sparkChoices.build === 'whole'
        ? '在工作室里分步搭建整款游戏、试玩并请独立评审，通常要几个小时。'
        : '在工作室里先搭建核心玩法、试玩并请独立评审，通常要一小时左右；其余步骤之后在副导演台逐步搭建。'
      : '按你的描述写出可以玩的版本，通常几分钟。'
  }${madeMinutes ? `这台电脑上最近 ${Math.min(5, madeHere.length)} 次平均用了 ${madeMinutes >= 60 ? `${Math.floor(madeMinutes / 60)} 小时 ${madeMinutes % 60} 分` : `${madeMinutes} 分钟`}。` : ''}`;
  const agentRunning = creatingGame || iterating || autoHealing || builds.running.length > 0;
  // While AI works, the run view's clocks move every second.
  useEffect(() => {
    if (!agentRunning) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [agentRunning]);
  const [newTasteText, setNewTasteText] = useState<string>('');
  const projectReads = useRef(new ProjectReads());
  const hubReads = useRef(new Map<string, ProjectReads>());
  const bible = useBibleDocument(
    bundle?.project?.id === activeId ? bundle : null,
    projectReads,
    () => openBundle.current?.project?.projectKey,
    (result, continued) => {
      if (result.autoForked) {
        syncAutoFork(result);
        return;
      }
      setBundle((previous: any) =>
        previous?.project?.projectKey === result.projectKey ? { ...previous, bible: result.bible } : previous
      );
      notify(continued ? '已保存上一稿，后续修改尚未保存' : '作品设定集已保存');
    },
    notify
  );
  // A copy may be announced before the provider has produced anything.
  // Socket listeners need the current jobs even between React renders.
  type SlotJob = { source: string; slot: string; operation: string; copy?: string };
  const pendingSlots = useRef<SlotJob[]>([]);
  const [slotJobs, setSlotJobs] = useState(pendingSlots.current);
  const slotWork = useMemo(
    () =>
      new Map(
        slotJobs.filter(job => job.source === activeId || job.copy === activeId).map(job => [job.slot, job.operation])
      ),
    [slotJobs, activeId]
  );
  function setSlotGenerating(slot: string, operation?: string, copy?: string) {
    const next = pendingSlots.current
      .filter(job => job.source !== activeId || job.slot !== slot)
      .map(job => (copy && job.source === activeId && !job.copy ? { ...job, copy } : job));
    if (operation) next.push({ source: activeId, slot, operation });
    pendingSlots.current = next;
    setSlotJobs(next);
  }
  const [slotProviderChoice, setSlotProviderChoice] = useState<Record<string, string>>({});
  const [modelUndo, setModelUndo] = useState<Record<string, { token: string; until: number; applied: string }>>({});
  const [modelDesign, setModelDesign] = useState<{ project: string; slot: any } | null>(null);
  const [newSlotOpen, setNewSlotOpen] = useState<boolean>(false);
  const [assetSearch, setAssetSearch] = useState<string>('');
  const [assetCategory, setAssetCategory] = useState<'all' | 'character' | 'world' | 'audio'>('all');
  useEffect(() => {
    setAssetSearch('');
    setAssetCategory('all');
    setSlotProviderChoice({});
    setModelDesign(null);
  }, [activeId]);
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
    // AI Center opens where the games are written: at the local agents when Wing uses them first.
    const localFirst =
      status.preferredBrain === 'local-cli' ||
      ((!status.preferredBrain || status.preferredBrain === 'auto') &&
        status.byokMode !== 'specialist-matrix' &&
        (status.gameWriters || []).some((writer: any) => writer.kind === 'local-cli'));
    setByokDraft({
      byokMode: localFirst ? 'local-cli-hub' : status.byokMode || 'single-primary',
      preferredBrain: status.preferredBrain || 'auto',
      preferredCli: status.preferredCli || 'auto',
      customCliPaths: { ...(status.customCliPaths || {}) },
      preferredImageProvider: status.preferredImageProvider || 'auto',
      preferred3dProvider: status.preferred3dProvider || 'auto',
      preferredAudioProvider: status.preferredAudioProvider || 'auto',
      studioOn: status.studio?.on !== false,
      studioReviewRounds: status.studio?.reviewRounds ?? 2,
      studioAutoplaySeconds: status.studio?.autoplaySeconds ?? 20,
      studioFreshSessions: status.studio?.freshSessions === true,
      studioStallMinutes: status.studio?.stallMinutes ?? 20,
      codexSandbox: status.studio?.codexSandbox || 'auto',
      studioConsistencyReview: status.studio?.consistencyReview ?? 'whole',
      studioAgents: Object.fromEntries(
        Object.entries(status.studio?.agents || {}).map(([kind, agent]: [string, any]) => [
          kind,
          { ...agent.overrides }
        ])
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
      notify(data.ok ? `主模型可以用：${data.message}` : `主模型没有通过测试：${data.message}`);
    } catch (err: any) {
      notify(`没能测试主模型：${err?.message || '请求失败'}`);
    } finally {
      setTestingMainModel(false);
    }
  }

  const mainIframeRef = useRef<HTMLIFrameElement>(null);
  const compareIframeRef = useRef<HTMLIFrameElement>(null);
  const tuningSaveTimer = useRef<number | null>(null);
  const [tableDrafts, setTableDrafts] = useState(() => new Map<string, Draft>());
  const editableTables = useMemo(
    () => ({ ...bundle?.discovered, ...bundle?.tables }),
    [bundle?.discovered, bundle?.tables]
  );
  const [savingTables, setSavingTables] = useState(false);
  useEffect(() => {
    if (!tableDrafts.size && !bible.hasDrafts) return;
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [tableDrafts.size, bible.hasDrafts]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const activeIdRef = useRef<string>(activeId);
  const loadedStageProjectRef = useRef<string>('');
  const hubAutoPausedRef = useRef<boolean>(false);
  const healAttemptsRef = useRef<Record<string, number>>({});
  const autoHealingRef = useRef<boolean>(false);

  function notify(message: string, durationMs = 4200) {
    // Notices from the server may begin with a picture character; Wing's own toast shows the words.
    const msg = plainText(message);
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), durationMs);
  }

  /** Starts a request that runs a build: its id goes with the request, and its view shows until it is answered. */
  function beginBuild(context: BuildContext) {
    const started = { id: newBuildId(), startedAt: Date.now() };
    pendingRef.current = { ...pendingRef.current, [context]: started };
    setPendingBuilds(pendingRef.current);
    return started.id;
  }

  function endBuild(context: BuildContext) {
    const next = { ...pendingRef.current };
    delete next[context];
    pendingRef.current = next;
    setPendingBuilds(next);
  }

  /** Takes in what the server says of a build: a running one replaces its last report, an ended one moves to the end. */
  function takeBuild(build: BuildSnapshot) {
    setBuilds(prev => {
      // Reports can cross: the answer to a stop request may come after the build has ended. An older report never
      // replaces a newer one, and a build that ended does not run again.
      const known =
        prev.running.find(entry => entry.id === build.id) ?? prev.recent.find(entry => entry.id === build.id);
      if (
        known &&
        (known.updatedAt > build.updatedAt || (!RUNNING_STATES.has(known.state) && RUNNING_STATES.has(build.state)))
      ) {
        return prev;
      }
      const running = prev.running.filter(entry => entry.id !== build.id);
      const recent = prev.recent.filter(entry => entry.id !== build.id);
      return RUNNING_STATES.has(build.state)
        ? { running: [build, ...running].sort((a, b) => b.startedAt - a.startedAt), recent }
        : { running, recent: [build, ...recent].slice(0, 30) };
    });
  }

  /** Asks before a build is stopped: what is kept and what is not. */
  function requestStop(build: BuildSnapshot) {
    setConfirmRequest({
      title: '停止这次构建？',
      body:
        build.kind === 'create'
          ? '已经做好的部分会被丢弃，新游戏不会创建。你可以随时用同一句话重新开始。'
          : '这次的修改会被丢弃，游戏保持开始前的样子。',
      confirmLabel: '停止构建',
      danger: true,
      onConfirm: async () => {
        const res = await fetch(`/api/builds/${encodeURIComponent(build.id)}/stop`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.build) takeBuild(data.build);
        else notify(data.error || '没能停止这次构建');
      }
    });
  }

  /** The name of a model of Codex or Claude Code, as AI Center lists it. */
  const modelName = (slug: string) => {
    for (const agent of Object.values<any>(byokStatus?.studio?.agents || {})) {
      const found = (agent.models || []).find((model: { slug: string; name: string }) => model.slug === slug);
      if (found) return found.name;
    }
    return slug;
  };

  const [previewOrigin, setPreviewOrigin] = useState('');
  // The previous stage's measurements must not stand in for a new project or preview.
  useEffect(() => {
    setTelemetry({});
    setAuditBlocked(true);
  }, [previewOrigin, activeId, stageReloadToken, stageDraft?.studioId, stageDraft?.token, inRetro]);
  // An imported game can start at any revision and have no stored history at all.
  // Default to the latest recorded baseline. Keep the creator's choice while the
  // split is open, and close it if that exact entry goes away.
  const revisions: { revision: number; recordedAssets: boolean }[] =
    bundle?.project?.id === activeId && Array.isArray(bundle.revisions) ? bundle.revisions : [];
  const baselines = revisions
    .filter(
      ({ revision }) =>
        Number.isSafeInteger(revision) &&
        revision > 0 &&
        revision !== bundle.project.revision &&
        revisions.filter(row => row.revision === revision).length === 1
    )
    .reverse();
  const suggested = baselines.find(row => row.recordedAssets) ?? baselines[0];
  const comparison =
    viewMode === 'split' && compareChoice?.project === activeId
      ? baselines.find(row => row.revision === compareChoice.revision)
      : suggested;
  const compareRev = comparison?.revision;
  const compareRecorded = Boolean(comparison?.recordedAssets);
  function compareWith(revision: number) {
    setCompareChoice({ project: activeId, revision });
    setViewMode('split');
  }
  useEffect(() => {
    if (viewMode === 'split' && bundle?.project?.id === activeId && !compareRev) {
      setViewMode(bundle.project.aspect === '9:16' ? 'portrait' : 'landscape');
    }
  }, [viewMode, activeId, bundle?.project?.id, bundle?.project?.aspect, compareRev]);
  useEffect(() => {
    compareReady.current = false;
  }, [compareRev, activeId, previewOrigin, viewMode, stageReloadToken]);
  const [draftProgress, setDraftProgress] = useState<'loading' | 'ready' | 'tried'>('loading');
  const [replayReport, setReplayReport] = useState({ main: '', compare: '' });
  useEffect(() => {
    setReplayReport({ main: '', compare: '' });
  }, [compareRev, activeId, previewOrigin, viewMode, stageReloadToken, stageDraft?.token]);
  function replayMoment(replay?: Record<string, unknown>) {
    if (stageDraftRef.current) return;
    const split = viewMode === 'split';
    setReplayReport({
      main: '',
      compare:
        split && !compareRecorded
          ? '此版本缺少资源记录，仅供画面参考'
          : split && !compareReady.current
            ? '对照舞台未就绪，本次只复看当前版本'
            : ''
    });
    postToStage({
      type: 'replay-recent',
      seconds: 5,
      ...(replay ? { replay } : {}),
      broadcastToCompare: split && compareRecorded && compareReady.current
    });
  }

  const [bundledVersion, setBundledVersion] = useState('');

  /** The keyboard to the game: after a control of the stage is used, the arrows and keys move the game, not the page. */
  function focusStage() {
    const frame = mainIframeRef.current;
    if (!frame) return;
    frame.focus();
    try {
      frame.contentWindow?.focus();
    } catch {}
  }

  const browsingAssets = dockTab === 'assets' && uiMode !== 'retro';
  useEffect(() => {
    postToStage({ type: 'asset-workspace', active: browsingAssets });
  }, [browsingAssets, previewOrigin]);
  function postToStage(msg: Record<string, any>, alsoCompare = false) {
    if (!previewOrigin) return;
    mainIframeRef.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...msg }, previewOrigin);
    if (alsoCompare) {
      compareIframeRef.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...msg }, previewOrigin);
    }
  }

  /**
   * Plays on the stage the copy `build` works in: the version it is still making (制作中). A new game is shown the way
   * it is held, landscape or portrait, until the stage plays the current version again.
   */
  function showDraft(build: BuildSnapshot) {
    if (!build.studioId) return;
    setDraftErrors([]);
    setDraftProgress('loading');
    setPaused(false);
    setInspectMode(false);
    setDraftOffer(build.id);
    const size = build.stageSize;
    if (size && viewMode !== 'split') {
      viewBeforeDraft.current ??= viewMode;
      setViewMode(size.width >= size.height ? 'landscape' : 'portrait');
    }
    setStageDraft({
      owner: activeId,
      buildId: build.id,
      studioId: build.studioId,
      loadedAt: Date.now(),
      token: Date.now()
    });
  }

  /** Plays the current version on the stage again, running: the version being made could not be paused or edited. */
  function showCurrent() {
    setStageDraft(null);
    setDraftErrors([]);
    setDraftProgress('loading');
    setPaused(false);
    setInspectMode(false);
    setEditTool('move');
    setActiveScrubIdx(null);
    if (viewBeforeDraft.current) setViewMode(viewBeforeDraft.current);
    viewBeforeDraft.current = null;
  }

  /** Loads the version being made again, with what the agent changed since; only when the creator asks. */
  function refreshDraft() {
    setDraftErrors([]);
    setDraftProgress('loading');
    setStageDraft(draft =>
      draft
        ? {
            ...draft,
            studioId: draftBuild?.studioId || draft.studioId,
            loadedAt: Date.now(),
            token: Date.now()
          }
        : draft
    );
  }

  // A creator who is already playing can finish the loaded round before switching to the completed build.
  useEffect(() => {
    if (!stageDraft) return;
    const build = buildById(stageDraft.buildId);
    if (!build) return;
    if (
      build.state === 'done' &&
      draftProgress === 'tried' &&
      (!build.projectId || build.projectId === activeId || stageDraft.owner === activeId)
    )
      return;
    if (build.projectId && build.projectId !== activeId) {
      showCurrent();
      return;
    }
    if (RUNNING_STATES.has(build.state)) return;
    showCurrent();
    setStageReloadToken(token => token + 1);
    // Told on the stage itself, where the creator was playing, so that no other notice takes its place.
    setStageNotice(
      build.state === 'done'
        ? '制作完成了，舞台已切回当前版本，现在玩的就是新版本'
        : '这次制作结束了，舞台已切回当前版本'
    );
  }, [stageDraft, builds, activeId, draftProgress]);
  useEffect(() => {
    if (!stageNotice) return;
    const timer = window.setTimeout(() => setStageNotice(''), 7000);
    return () => window.clearTimeout(timer);
  }, [stageNotice]);

  /** From the new-game window: the game being made on the stage, and the window out of the way. */
  function watchCreation(build: BuildSnapshot) {
    showDraft(build);
    setNewSparkModal(false);
    setProjectHubOpen(false);
    notify('舞台上是 AI 正在做的新游戏，切换只影响你看的画面，不打扰 AI；做好后会打开新游戏', 6000);
  }

  /**
   * Puts a picture of a build's film in the director's desk as a reference picture, as one the creator attached, for
   * the AI to see with their next request. A picture of another game's build waits for that game to be opened.
   */
  async function askAboutPicture(picture: AskedPicture, projectId: string | null) {
    if (!projectId || projectId !== activeIdRef.current) {
      notify('这张截图属于另一个游戏：先打开那个游戏，再把它发到对话里');
      return;
    }
    try {
      const response = await fetch(picture.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取截图失败'));
        reader.readAsDataURL(blob);
      });
      setChatAttachments(list =>
        list.some(item => item.name === picture.name)
          ? list
          : [...list, { name: picture.name, mimeType: blob.type || 'image/png', dataUrl }]
      );
      setDockTab('chat');
      notify(
        projectBusy
          ? '已放进导播台的附图：这次制作结束后写一句要改什么发出去，AI 会照着这张图看'
          : '已放进导播台的附图，写一句要改什么再发出去'
      );
    } catch {
      notify('没能把这张截图放进导播台');
    }
  }

  function leaveEditor(next: () => void) {
    if (inRetro && retroStatus.busy) return notify('正在处理项目，请稍候');
    if (inRetro && retroStatus.dirty) {
      setConfirmRequest({
        title: '放弃未保存的编辑？',
        body: '离开会丢弃当前工作区的修改。取消后可以先保存。',
        confirmLabel: '放弃并离开',
        danger: true,
        onConfirm: () => {
          retroState(false, false);
          next();
        }
      });
    } else next();
  }

  function deferProjectSwitch() {
    if (modeRef.current !== 'retro' || !retroOccupied.current) return false;
    notify('项目已就绪，已保留当前编辑。稍后可从项目列表打开。');
    return true;
  }

  function openProjectFromPanel(id: string) {
    const open = () => {
      setActiveId(id);
      setProjectHubOpen(false);
      setFirstRun(false);
      setBuildsOpen(false);
      setQueueOpen(false);
    };
    if (id === activeId) open();
    else leaveEditor(open);
  }

  function changeMode(mode: WingMode) {
    if (mode === uiMode) {
      setProjectHubOpen(false);
      return;
    }
    leaveEditor(() => {
      setProjectHubOpen(false);
      setUiMode(mode);
      setMoreMenuOpen(false);
      if (mode !== 'pro') {
        if (dockTab === 'memory') setDockTab('chat');
        if (viewMode === 'split') setViewMode(bundle?.project?.aspect === '9:16' ? 'portrait' : 'landscape');
      }
      if (mode === 'retro' || inRetro) {
        setPaused(false);
        setInspectMode(false);
        setSelectedEntity(null);
        setStageError('');
        setMarks(NO_MARKS);
        setMarkNotes({});
        setProfilerOpen(false);
        setSafeGuideVisible(false);
      }
    });
  }

  function syncAutoFork(data: any): boolean {
    // A background build started in another mode cannot take the retro editor away from its draft.
    if (modeRef.current === 'retro' && !inRetro) {
      if (Array.isArray(data?.projects)) setProjects(data.projects);
      if (data?.workspace) setWorkspaceCatalog(data.workspace);
      if (data?.autoForked) notify('后台编辑已完成，可从项目列表打开新副本');
      else if (activeIdRef.current === activeId) void loadProject(activeId);
      return true;
    }
    if (data?.autoForked && data?.projectId) {
      if (Array.isArray(data.projects)) setProjects(data.projects);
      if (data.workspace) {
        setWorkspaceCatalog(data.workspace);
      }
      if (data.bundle) setBundle(data.bundle);
      setActiveId(data.projectId);
      if (data.bundle?.geneLab?.trial) notify('试做副本已打开。对照试玩后，在「玩法基因」里记录取舍。');
      else if (data.filePath) notify('已打开 TypeScript 副本，原项目保持不变');
      else notify('已自动为你克隆独立副本到个人工作区，内置官方模板完好无损！');
      return true;
    }
    return false;
  }

  async function loadBootstrap() {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    setPreviewOrigin(data.previewOrigin);
    setBundledVersion(data.engineVersion);
    setProjects(data.projects || []);
    if (data.workspace) {
      setWorkspaceCatalog(data.workspace);
    }
    setTasteProfile(data.tasteProfile || null);
    setByokStatus(data.byokStatus || null);
    if (data.desktopStatus) {
      setDesktopStatus(data.desktopStatus);
    }
    syncDraftFromByokStatus(data.byokStatus || null);
    setMcpEndpoint(data.mcpEndpoint || '');
    if (data.builds) setBuilds(data.builds);
    const listed: ProjectMeta[] = data.projects || [];
    if (listed.length && !listed.some(p => p.id === activeIdRef.current)) {
      // The project the creator opened last, else their latest, else the first template.
      const mine: ProjectMeta[] = data.workspace?.userProjects || [];
      const last = listed.some(p => p.id === data.lastProjectId) ? data.lastProjectId : '';
      setActiveId(last || mine[0]?.id || listed.find(p => p.isTemplate)?.id || listed[0].id);
    }
    // The first time Wing opens, the hub shows what Wing found to make games with and how to begin.
    if (!bootedRef.current) {
      bootedRef.current = true;
      if (!data.lastProjectId && !(data.workspace?.userProjects || []).length) {
        setFirstRun(true);
        setProjectHubOpen(true);
      }
    }
  }

  const updateWork = useRef<ReturnType<typeof beginWork> | null>(null);
  async function handleForkProject(sourceId: string, customTitle = '') {
    try {
      const res = await workFetch('正在复制项目并创建初始备份', `/api/projects/${encodeURIComponent(sourceId)}/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: customTitle })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '克隆副本失败');
      if (data.projects) setProjects(data.projects);
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      setProjectHubOpen(false);
      if (deferProjectSwitch()) return;
      setActiveId(data.project.id);
      notify(`已创建独立多模块 TS 项目《${data.project.title}》（官方母版完好无损）！`);
    } catch (err: any) {
      notify(`${err?.message || '克隆失败'}`);
    }
  }

  async function saveWorkspaceRoot(root: string) {
    const res = await fetch('/api/workspace/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userWorkspaceRoot: root })
    });
    const data = await res.json();
    if (res.ok && data.catalog) {
      setWorkspaceCatalog(data.catalog);
      setProjects(data.catalog.allProjects || []);
      notify(`新项目将存放在：${data.userWorkspaceRoot}`);
    } else {
      notify(data.error || '没能更改存放位置');
    }
  }

  async function openExternalFolder(folder: string) {
    const res = await workFetch('正在读取并整理外部项目', '/api/projects/open-external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath: folder, upgradeModular: true })
    });
    const data = await res.json();
    if (res.ok && data.project) {
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      if (data.projects) setProjects(data.projects);
      setProjectHubOpen(false);
      if (deferProjectSwitch()) return true;
      setActiveId(data.project.id);
      notify(`已打开《${data.project.title}》`);
      return true;
    }
    notify(data.error || '没能打开这个文件夹');
    return false;
  }

  function titleReads(id: string) {
    if (id === activeIdRef.current) return projectReads.current;
    let reads = hubReads.current.get(id);
    if (!reads) {
      reads = new ProjectReads();
      hubReads.current.set(id, reads);
    }
    return reads;
  }

  function applyTitle(session: ProjectReads, sequence: number, project: ProjectMeta) {
    if (!project?.projectKey || session !== titleReads(project.id) || !session.acceptTitle(sequence, {
      ...project, projectKey: project.projectKey
    })) return;
    const { title, updatedAt } = project;
    const fields = { title, ...(updatedAt ? { updatedAt } : {}) };
    setBundle((previous: any) =>
      previous?.project?.projectKey === project.projectKey
        ? { ...previous, project: { ...previous.project, ...fields } }
        : previous
    );
    const update = (item: ProjectMeta) => item.projectKey === project.projectKey ? { ...item, ...fields } : item;
    setProjects(previous => previous.map(update));
    setWorkspaceCatalog(previous => ({ ...previous, userProjects: previous.userProjects.map(update) }));
  }

  function titleHeaders(id: string, key?: string): Record<string, string> {
    const open = openBundle.current?.project;
    const headers: Record<string, string> = { 'x-wing-projection': 'title' };
    const owner = key ?? (open?.id === id ? open.projectKey : undefined);
    if (owner) headers['x-wing-project-key'] = owner;
    return headers;
  }

  // A rename has no effect on the open game, code, editor selection or other pending project reads.
  async function refreshTitle(id: string) {
    const session = titleReads(id);
    const sequence = session.beginTitle();
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(id), {
        headers: titleHeaders(id),
        cache: 'no-store'
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (data?.project?.id !== id) throw Error();
      applyTitle(session, sequence, data.project);
    } catch {
      if (session === projectReads.current && session.isCurrentTitle(sequence)) notify('未能同步项目名称');
    }
  }

  async function renameProject(projectId: string, title: string, key?: string) {
    if (!title.trim()) return false;
    const session = titleReads(projectId);
    const sequence = session.beginTitle();
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...titleHeaders(projectId, key) },
      body: JSON.stringify({ title: title.trim() })
    });
    const data = await res.json();
    if (session !== titleReads(projectId)) return res.ok;
    if (res.ok && data.project?.id === projectId && (!key || key === data.project.projectKey)) {
      applyTitle(session, sequence, data.project);
      if (session.isCurrentTitle(sequence)) notify(`已改名为《${data.project.title}》`);
      return true;
    }
    notify(data.error || '没能改名');
    return false;
  }

  /** Asks before a project goes to the recycle bin, where it waits for 30 days. */
  function confirmDeleteProject(project: { id: string; title: string; storageSource?: string }) {
    setConfirmRequest({
      title: `删除《${project.title}》？`,
      body:
        project.storageSource === 'external'
          ? '它会从你的项目列表里移除，文件夹保留在原处。之后可以在项目主页的「最近删除」里恢复。'
          : '项目会移到「最近删除」，连同它的全部快照保留 30 天，在项目主页可以恢复。',
      confirmLabel: '删除',
      danger: true,
      onConfirm: async () => {
        const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/delete`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) {
          notify(data.error || '没能删除');
          return;
        }
        if (data.workspace) setWorkspaceCatalog(data.workspace);
        if (data.projects) setProjects(data.projects);
        if (project.id === activeId) {
          const next =
            (data.workspace?.userProjects || [])[0]?.id ||
            (data.projects || []).find((p: ProjectMeta) => p.isTemplate)?.id ||
            '';
          if (next) setActiveId(next);
        }
        setHealthKey(key => key + 1);
        notify(`《${project.title}》已移到最近删除，可以在项目主页恢复`, 6000);
      }
    });
  }

  /** Opens the folder picker of the desktop app, resolving with the folder chosen or null. */
  function pickFolder(key: string, title: string) {
    return new Promise<string | null>(resolve => {
      void handlePickNativeFolder(key, title, chosen => resolve(chosen)).then(() => resolve(null));
    });
  }

  /** Opens AI Center at the tab where something is set: local agents, the main model or the other services. */
  function openAiCenter(tab: string) {
    openByokSettings();
    if (tab === 'single-primary') openMainModelSettings();
    else if (tab === 'specialist-matrix') openModelServiceSettings();
    else setByokDraft((prev: any) => ({ ...prev, byokMode: 'local-cli-hub' }));
  }

  async function handleUpgradeModularTs() {
    const res = await workFetch(
      '正在整理 TypeScript 模块并备份',
      `/api/projects/${encodeURIComponent(activeId)}/upgrade-modular`,
      { method: 'POST' }
    );
    const data = await res.json();
    if (res.ok) {
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
        if (data.projects) setProjects(data.projects);
      }
      setCodeFileTab('src/main.ts');
      const mainFile = (data.bundle?.sourceFiles || []).find((f: any) => f.path === 'src/main.ts');
      if (mainFile) startModule(mainFile, data.bundle.project.projectKey);
      setStageReloadToken(t => t + 1);
      notify('已拆分为标准多模块 TypeScript 工程（src/scenes · entities · ui · systems + types/egret7-wing.d.ts）！');
    } else {
      notify(`${data.error || '模块拆分失败'}`);
    }
  }

  async function handleSaveModuleFile() {
    if (!codeFileTab || savingModule) return;
    const original = editingModule.current;
    if (!original || original.path !== codeFileTab || original.projectKey !== bundle?.project?.projectKey)
      return notify('项目已切换，请先保留草稿，再重新打开文件。');
    setSavingModule(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': original.projectKey },
        body: JSON.stringify({
          filePath: codeFileTab,
          content: sourceEditorDraft,
          baseContent: original.base,
          ...(/^src\/.+\.ts$/.test(codeFileTab) && !codeFileTab.endsWith('.d.ts') ? {} : { legacy: true })
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存模块失败');
      if (editingModule.current === original)
        editingModule.current = {
          ...original,
          projectKey: data.bundle?.project?.projectKey ?? original.projectKey,
          base: data.bundle?.sourceFiles?.find((f: any) => f.path === original.path)?.content ?? sourceEditorDraft
        };
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
      }
      setStageReloadToken(t => t + 1);
      notify(`模块 ${codeFileTab} 已通过 TypeScript 语法校验并实时热重载上台！`);
    } catch (err: any) {
      notify(`${err?.message || '保存失败'}`);
    } finally {
      setSavingModule(false);
    }
  }

  async function handleGenerateBonesSlot(slotId: string, prompt: string) {
    if (bundle?.project?.id !== activeId || activeIdRef.current !== activeId) return;
    setSlotGenerating(slotId, 'spine');
    try {
      const res = await workFetch(
        '正在准备项目并生成龙骨动画',
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/generate-bones`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt })
        }
      );
      const data = await res.json();
      if (activeIdRef.current !== activeId) return;
      if (!res.ok) throw new Error(data.error || '骨骼生成失败');
      if (!syncAutoFork(data)) {
        if (data.bundle) setBundle(data.bundle);
        postToStage({ type: 'slot-update', slotId, url: data.url });
      }
      notify('白鹭龙骨角色已上场，可在复古模式中编辑动作。');
    } catch (err: any) {
      notify(`${err?.message || '角色合成失败'}`);
    } finally {
      setSlotGenerating(slotId);
    }
  }

  async function handleDroppedLocalFiles(
    fileList: FileList | File[],
    dropStagePos: { x: number; y: number } | null = null
  ) {
    const arr = Array.from(fileList || []);
    if (!arr.length || importingAssets) return;
    setImportingAssets(true);
    const work = beginWork('正在读取资源文件');
    try {
      let done = 0;
      const encoded = await Promise.all(
        arr.map(async file => {
          const result = await fileToAttachment(file);
          work.update('正在读取资源文件（' + ++done + '/' + arr.length + '）', (100 * done) / arr.length);
          return result;
        })
      );
      if (activeIdRef.current !== activeId) return;
      work.update('正在导入资源并备份项目');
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
      notify(`已导入 ${data.importedCount} 项资产（自动识别 Spine / 图集 / 序列帧 / 音效）并热挂载上台！`);
    } catch (err: any) {
      notify(`${err?.message || '资产导入失败'}`);
    } finally {
      work.finish();
      setImportingAssets(false);
    }
  }

  async function handleBakeAtlas() {
    if (bakingAtlas) return;
    setBakingAtlas(true);
    try {
      const res = await workFetch(
        '正在预处理图片并生成图集',
        `/api/projects/${encodeURIComponent(activeId)}/bake-atlas`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '图集烘焙失败');
      syncAutoFork(data);
      setAtlasPreview(data);
      notify(`已将全部 SVG 与散图预烘焙合并为标准 PNG 图集 (${data.width}×${data.height} · DrawCall 压降至 1 批)！`);
    } catch (err: any) {
      notify(`${err?.message || '图集烘焙失败'}`);
    } finally {
      setBakingAtlas(false);
    }
  }

  const geneSwitch = useRef<any>(null);
  async function openGeneVersion(id: string, scope: string) {
    if (!id || !scope || projectBusy) return;
    setGeneBusy(true);
    try {
      const res = await fetch('/api/projects/' + encodeURIComponent(id) + '?geneScope=' + encodeURIComponent(scope));
      if (!res.ok) throw new Error('原工程已移动或名称冲突，请从项目主页核对。');
      const data = await res.json();
      if (activeIdRef.current !== activeId) return;
      if (data?.geneLab?.scope !== scope || data?.project?.id !== id) throw new Error('工程身份有变化，已取消切换。');
      geneSwitch.current = data;
      setBundle(data);
      setActiveId(id);
    } catch (err: any) {
      notify(requestFailure(err, '无法切换版本'));
    } finally {
      setGeneBusy(false);
    }
  }
  async function loadProject(id: string, reloadCanvas = false) {
    if (activeIdRef.current !== id) return false;
    const session = projectReads.current;
    const read = session.begin();
    const current = () => activeIdRef.current === id && session === projectReads.current && session.current(read);
    let data = geneSwitch.current;
    geneSwitch.current = null;
    if (data?.project?.id !== id) {
      try {
        const res = await fetch('/api/projects/' + encodeURIComponent(id));
        data = await res.json();
        if (!res.ok || data?.project?.id !== id) throw Error(data?.error || '无法载入项目');
      } catch (e) {
        if (current()) {
          setBundle((prev: any) => (prev?.project?.id === id ? prev : null));
          notify(e instanceof Error ? e.message : '无法载入项目');
        }
        return false;
      }
    }
    if (!current()) return false;
    if (
      ((modeRef.current === 'retro' && retroOccupied.current) || moduleEditor.current.visible) &&
      openBundle.current?.project?.id === id &&
      openBundle.current.project.projectKey !== data.project.projectKey
    ) {
      notify('工作目录已切换。当前草稿保留在原项目，请先恢复原工作目录。');
      return false;
    }
    setBundle(session.reconcile(read, data));
    const files: any[] = data.sourceFiles || [];
    const preferredFile = files.find(f => f.path === 'src/main.ts') || files[0];
    if (preferredFile && !moduleEditor.current.visible) {
      setCodeFileTab(preferredFile.path);
      startModule(preferredFile, data.project.projectKey);
    }
    if (reloadCanvas) {
      setAtlasPreview(null);
    }
    if (data.project?.aspect === '9:16' && viewMode !== 'split') {
      setViewMode('portrait');
    } else if (data.project?.aspect === '16:9' && viewMode === 'portrait') {
      setViewMode('landscape');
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
      if (loadedStageProjectRef.current === id) {
        setStageReloadToken(t => t + 1);
      } else {
        loadedStageProjectRef.current = id;
      }
    } else if (!loadedStageProjectRef.current) {
      loadedStageProjectRef.current = id;
    }
    return true;
  }

  useEffect(() => {
    if (!previewOrigin || stageDraft) return;
    if (projectHubOpen) {
      if (!paused) {
        hubAutoPausedRef.current = true;
        postToStage({ type: 'set-paused', paused: true, inspect: false });
      }
    } else if (hubAutoPausedRef.current) {
      hubAutoPausedRef.current = false;
      if (!paused) {
        postToStage({ type: 'set-paused', paused: false, inspect: false });
      }
    }
  }, [projectHubOpen, previewOrigin, stageDraft]);

  useEffect(() => {
    void loadBootstrap();
  }, []);

  React.useLayoutEffect(() => {
    activeIdRef.current = activeId;
    projectReads.current = new ProjectReads();
    hubReads.current.clear();
  }, [activeId]);

  useEffect(() => {
    if (activeId) {
      void loadProject(activeId, true);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ event: 'active-project-sync', projectId: activeId }));
      }
      // Wing opens it again next time.
      fetch('/api/workspace/opened', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeId })
      }).catch(() => {});
    }
  }, [activeId]);

  useEffect(() => {
    if (!desktopModal) return;
    fetch('/api/desktop/status')
      .then(r => r.json())
      .then(data => {
        setDesktopStatus(data);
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
      notify('无法唤起原生系统目录选择框');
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
        notify(`已在系统资源管理器中定位：${data.revealedPath}`);
      } else {
        notify(`${data?.error || '定位目录失败'}`);
      }
    } catch {
      notify('打开系统文件管理器失败');
    }
  }

  async function handleCheckOtaUpdate() {
    if (otaBusy) return;
    setOtaCheckState({ loading: true });
    try {
      const res = await fetch('/api/desktop/check-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: otaChannel,
          customFeedUrl: otaFeedDraft?.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '检查更新失败');
      if (!data.online) throw new Error(data.notes || '无法连接更新源，当前版本是否最新尚未确认。');
      setOtaCheckState({ loading: false, info: data });
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      if (data.updateAvailable) {
        notify(`发现新版本 v${data.latestVersion}`);
      } else {
        notify(`当前 v${data.currentVersion} 已是所选通道的最新版本`);
      }
    } catch (err: any) {
      setOtaCheckState({ loading: false, error: err?.message || '检查更新失败' });
    }
  }

  async function waitForHotRestartAndReload() {
    setOtaProgress({
      phase: 'restarting',
      percent: 100,
      detail: '正在无缝热切换服务，工作台即将自动刷新…'
    });
    await new Promise(r => setTimeout(r, 650));
    for (let i = 0; i < 30; i++) {
      try {
        const pong = await fetch('/api/health', { cache: 'no-store' });
        if (pong.ok) {
          window.location.reload();
          return;
        }
      } catch {}
      await new Promise(r => setTimeout(r, 300));
    }
    setOtaProgress(null);
  }

  async function handleApplyOtaUpdate() {
    if (!canApplyOta) return;
    const info = otaCheckState?.info;
    setOtaCheckState(prev => ({ ...prev, applying: true, error: undefined }));
    setOtaProgress({ phase: 'downloading', percent: 8, detail: '正在准备更新目录…' });
    try {
      const work = beginWork('正在下载并解压更新');
      updateWork.current = work;
      const res = await fetch('/api/desktop/apply-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patchUrl: info.patchUrl,
          expectedSha256: info.sha256 || '',
          targetVersion: info.latestVersion || '',
          restart: Boolean(desktopStatus?.isDesktopShell)
        })
      }).finally(() => {
        work.finish();
        if (updateWork.current === work) updateWork.current = null;
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '应用热更新失败');
      if (data.restarting) {
        notify(`已准备 v${data.installedVersion}，正在无缝热切换…`);
        await waitForHotRestartAndReload();
        return;
      }
      setOtaProgress(null);
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      setOtaCheckState({
        loading: false,
        applying: false,
        info: {
          ...info,
          updateAvailable: false,
          currentVersion: data.installedVersion,
          notes: data.restartDeferred
            ? `已就绪 v${data.installedVersion}（${data.restartDeferredReason}）`
            : `已准备 v${data.installedVersion}（共 ${data.updatedFileCount} 个文件，重启 Wing 后生效）`
        }
      });
      notify(`v${data.installedVersion} 已就绪，重启 Wing 后生效`);
    } catch (err: any) {
      setOtaProgress(null);
      setOtaCheckState(prev => ({ ...prev, applying: false, error: err?.message || '热更新失败' }));
      notify(`${err?.message || '热更新失败'}`);
    }
  }

  async function handleRollbackOtaUpdate() {
    if (!canRollbackOta) return;
    setRollingBack(true);
    try {
      const res = await workFetch('正在恢复上一版本', '/api/desktop/rollback-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restart: Boolean(desktopStatus?.isDesktopShell) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '回滚失败');
      setOtaCheckState(null);
      if (data.restarting) {
        notify(`已切换回稳定版 v${data.restoredVersion}，正在重启服务…`);
        await waitForHotRestartAndReload();
        return;
      }
      const fresh = await (await fetch('/api/desktop/status')).json().catch(() => null);
      if (fresh) setDesktopStatus(fresh);
      notify(`已成功回滚至上一稳定版本 v${data.restoredVersion}！`);
    } catch (err: any) {
      notify(`${err?.message || '回滚失败'}`);
    } finally {
      setRollingBack(false);
    }
  }

  useEffect(() => {
    // The conversation scrolls to its end within its own pane: on a phone the page itself scrolls, and is left where
    // the creator put it.
    const pane = chatEndRef.current?.closest('.scroll-pane');
    if (pane) pane.scrollTo({ top: pane.scrollHeight, behavior: 'smooth' });
  }, [bundle?.chat?.length, activeBuild?.detail]);

  async function triggerSilentAutoHeal(projectId: string, errText: string, manual = false) {
    if (!projectId || autoHealingRef.current) return;
    autoHealingRef.current = true;
    setAutoHealing(true);
    const buildId = beginBuild('heal');
    if (!manual) {
      notify('舞台脚本出错了，正在请 AI 修复');
    }
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/auto-heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: errText, buildId })
      });
      const data = await res.json();
      if (res.ok && data.bundle) {
        setBundle(data.bundle);
        setStageError('');
        setStageReloadToken(t => t + 1);
        notify('修复完成，锁定的参数没有改动');
      } else {
        if (wasStopped(res.status, data)) notify('已停止修复');
        setStageError(errText);
      }
    } catch {
      setStageError(errText);
    } finally {
      autoHealingRef.current = false;
      setAutoHealing(false);
      endBuild('heal');
    }
  }

  // Listen to Stage postMessage + Alt+Space global Spark shortcut
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!previewOrigin || e.origin !== previewOrigin || !e.source) return;
      const compare = e.source === compareIframeRef.current?.contentWindow;
      if (!compare && e.source !== mainIframeRef.current?.contentWindow) return;
      const d = e.data;
      if (!d || d.source !== 'egret-wing-stage') return;
      if (compare && d.type === 'ready') compareReady.current = true;
      if (compare && d.type === 'runtime-error') compareReady.current = false;
      if (!stageDraftRef.current && ['replay-started', 'replay-finished', 'replay-unavailable'].includes(d.type)) {
        const result =
          d.type === 'replay-unavailable'
            ? plainText(String(d.reason || '无法复看')).slice(0, 100)
            : d.type === 'replay-started'
              ? '正在复看…'
              : d.cancelled
                ? '已中止'
                : d.matched === true
                  ? '终点状态一致'
                  : d.matched === false
                    ? '终点状态有差异'
                    : '已结束，未核对终点';
        setReplayReport(prior => ({ ...prior, [compare ? 'compare' : 'main']: result }));
        if (!compare && typeof d.paused === 'boolean') setPaused(d.paused);
        return;
      }
      if (compare) return;
      if (stageDraftRef.current) {
        // The version still being made tells the creator only: its errors are a quiet note under the stage, and none
        // of what it reports reaches the game, its layout, its health or Wing's repairs.
        if (d.type === 'runtime-error') {
          setDraftErrors(list => [...list, plainText(String(d.message || '运行异常'))].slice(-5));
        } else if (d.type === 'telemetry') {
          setTelemetry(d);
        } else if (d.type === 'draft-input') {
          setDraftProgress('tried');
        } else if (d.type === 'ready') {
          setDraftProgress(value => (value === 'tried' ? value : 'ready'));
          if (!document.activeElement || document.activeElement === document.body) focusStage();
        }
        return;
      }
      if (d.type === 'ready') {
        if (browsingAssets) postToStage({ type: 'asset-workspace', active: true });
        setStageError('');
        // A scene can be selected before its asynchronous setup installs the audit player.
        setAuditBlocked(false);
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
        // The keys go to the game when nothing else on the page has them.
        if (
          !document.activeElement ||
          document.activeElement === document.body ||
          document.activeElement === mainIframeRef.current
        )
          focusStage();
      } else if (d.type === 'telemetry') {
        setTelemetry(d);
        if (Array.isArray(d.scenes)) setScenes(d.scenes);
        if (d.currentScene !== undefined) setCurrentScene(d.currentScene);
      } else if (d.type === 'scenes-updated') {
        if (Array.isArray(d.scenes)) setScenes(d.scenes);
        if (d.currentScene !== undefined) setCurrentScene(d.currentScene);
      } else if (d.type === 'tables-discovered') {
        if (!d.projectId || d.projectId === activeIdRef.current) {
          setBundle((prev: any) => {
            if (!prev || prev.project?.id !== activeIdRef.current) return prev;
            const original = prev.tables ?? {};
            let discovered = prev.discovered ?? {};
            const entries = d.tableId
              ? [[d.tableId, d.rows]]
              : Object.entries(d.tables ?? {}).map(([name, t]: [string, any]) => [
                  name,
                  Array.isArray(t) ? t : t?.rows
                ]);
            for (const [name, rows] of entries)
              if (typeof name === 'string' && !Object.hasOwn(original, name))
                discovered = mergeDiscovered(discovered, name, rows);
            return { ...prev, discovered };
          });
        }
      } else if (d.type === 'layout-updated') {
        if (d.layout && activeId) {
          if (d.entity) setSelectedEntity(d.entity);
          setEditTool('move');
          void persistStageLayout(d.layout);
        }
      } else if (d.type === 'pause-changed') {
        setPaused(!!d.paused);
        if (Array.isArray(d.snapshots)) setSnapshots(d.snapshots);
      } else if (d.type === 'entity-selected') {
        setSelectedEntity(d.entity || null);
        if (d.entity) {
          notify(`已定位舞台对象：${d.entity.label} (${d.entity.source})`);
        }
      } else if (d.type === 'moment-captured') {
        const pending = pendingMoment.current;
        if (!pending || pending.id !== d.requestId || pending.project !== activeIdRef.current) return;
        pendingMoment.current = null;
        setCapturedMoment(d.captured || null);
      } else if (d.type === 'marks-changed') {
        const pins: MarkPin[] = Array.isArray(d.pins) ? d.pins : [];
        setMarks({ strokes: Number(d.strokes) || 0, pins });
        // A removed pin takes its note with it.
        setMarkNotes(notes =>
          Object.fromEntries(Object.entries(notes).filter(([id]) => pins.some(pin => pin.id === id)))
        );
      } else if (d.type === 'marked-frame') {
        markFrameWaiters.current.get(String(d.requestId))?.(d);
      } else if (d.type === 'forward-compare-replay' && d.replay && compareRecorded && compareReady.current) {
        compareIframeRef.current?.contentWindow?.postMessage(
          {
            target: 'egret-wing-stage',
            type: 'replay-recent',
            seconds: d.seconds || 5,
            replay: d.replay
          },
          previewOrigin
        );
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
        setAuditBlocked(!!d.reloading);
        if (!d.report) notify('本次试玩检查未完成，请等舞台就绪后重试。');
        if (d.reloading) {
          const view = stageViewRef.current;
          if (view.paused || view.safeGuide) pendingForkUiRestoreRef.current = { ...view };
        }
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
      if (modeRef.current === 'retro' && !moduleEditor.current.visible) return;
      if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        openQuickSparkCapture();
      } else if (e.altKey && e.code === 'KeyP') {
        e.preventDefault();
        // The version being made is only played: like its button, the shortcut neither pauses it nor edits it.
        if (stageDraftRef.current) return;
        setPaused(prev => {
          const next = !prev;
          setInspectMode(next);
          setEditTool('move');
          postToStage({ type: 'set-paused', paused: next, inspect: next });
          return next;
        });
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && moduleEditor.current.visible) {
        e.preventDefault();
        void moduleEditor.current.save();
      }
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeId, bundle?.project?.revision, previewOrigin, compareRecorded, browsingAssets]);

  // Persistent WebSocket live updates + 0ms Mobile Companion Sync + Live Agent & OTA Progress!
  useEffect(() => {
    if (!previewOrigin) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let unmounted = false;
    let reconnectTimer: number | null = null;
    let currentWs: WebSocket | null = null;

    const connect = () => {
      if (unmounted) return;
      const ws = new WebSocket(`${proto}//${location.host}/ws`);
      currentWs = ws;
      wsRef.current = ws;
      let downloads: ReturnType<typeof downloadWork> | undefined;
      ws.onopen = () => {
        if (unmounted) return;
        downloads = downloadWork();
        if (activeIdRef.current) {
          ws.send(JSON.stringify({ event: 'active-project-sync', projectId: activeIdRef.current }));
        }
      };
      ws.onmessage = ev => {
        try {
          const msg = JSON.parse(ev.data);
          const curId = activeIdRef.current;
          if (msg.event === 'download-work') {
            downloads?.receive(msg.id, msg.label);
          } else if (msg.event === 'project-created') {
            void loadBootstrap();
          } else if (msg.event === 'project-forked' && msg.sourceId === curId && msg.forked?.id) {
            // Only the generation response identifies the copy that received this slot.
            const generating = pendingSlots.current.some(job => job.source === curId);
            void loadBootstrap().then(() => {
              if (
                !generating &&
                activeIdRef.current === curId &&
                modeRef.current !== 'retro' &&
                !moduleEditor.current.visible
              )
                setActiveId(msg.forked.id);
            });
          } else if (msg.event === 'project-updated' && msg.reason === 'renamed') {
            void refreshTitle(msg.projectId);
          } else if (msg.event === 'project-updated' && msg.projectId === curId) {
            void loadProject(curId, msg.reason !== 'tuning-updated');
          } else if (msg.event === 'model-delivery' && msg.projectId === curId) {
            setBundle((prev: any) =>
              prev?.project?.id === curId
                ? { ...prev, slots: prev.slots.map((s: any) => (s.id === msg.slot.id ? msg.slot : s)) }
                : prev
            );
            if (msg.slot.taskError) notify(msg.slot.taskError, 8000);
          } else if (msg.event === 'model-review' && msg.projectId === curId) {
            setBundle((prev: any) => (prev?.project?.id === curId ? { ...prev, modelReview: msg.review } : prev));
          } else if (msg.event === 'slot-updated' && msg.projectId === curId) {
            postToStage({ type: 'slot-update', slotId: msg.slotId, url: msg.stageUrl ?? msg.url });
          } else if (msg.event === 'engine-progress' && msg.job?.version) {
            setEngineEvent({ job: msg.job, at: Date.now() });
          } else if (msg.event === 'ota-progress' && msg.detail) {
            updateWork.current?.update(String(msg.detail), msg.percent);
            setOtaProgress({
              phase: String(msg.phase || 'updating'),
              percent: Number(msg.percent) || 0,
              detail: String(msg.detail)
            });
          } else if (msg.event === 'build-updated' && msg.build?.id) {
            // Where every build is: its view here, the topbar's sign, the hub's cards. A new game another window or an
            // earlier page started is told when it is made.
            const build: BuildSnapshot = msg.build;
            takeBuild(build);
            const mine = Object.values(pendingRef.current).some(entry => entry?.id === build.id);
            if (!RUNNING_STATES.has(build.state)) {
              setHealthKey(key => key + 1);
              if (!mine && build.kind === 'create' && build.state === 'done' && build.projectId) {
                void loadBootstrap();
                notify(`《${build.title || '新游戏'}》做好了，可以在项目主页打开`, 8000);
              }
            }
          }
        } catch {}
      };
      ws.onclose = () => {
        downloads?.dispose();
        if (wsRef.current === ws) wsRef.current = null;
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connect, 1200);
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (currentWs) {
        if (wsRef.current === currentWs) wsRef.current = null;
        currentWs.close();
      }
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
      const res = await workFetch('正在迁移白鹭 5 项目并备份', '/api/projects/import-egret5', {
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
      if (deferProjectSwitch()) return;
      setActiveId(data.project.id);
      const s = data.scanSummary;
      notify(
        `已将白鹭 ${s?.engineVersion || '5.x'} 老工程迁入 Wing（扫描 ${s?.tsFileCount || 0} 个 TS · 挂载 ${s?.copiedAssetCount || 0} 份原版贴图）！`
      );
    } catch (err: any) {
      notify(`${err?.message || '迁移导入失败'}`);
    } finally {
      setMigrating(false);
    }
  }

  /**
   * Opens the capsule for an idea, with the moment the stage shows. A moment of the version being made is not the
   * game's: there the capsule takes words only, and the stage is not asked for its frame.
   */
  function openQuickSparkCapture() {
    setCapturedMoment(null);
    pendingMoment.current = null;
    if (!stageDraftRef.current) {
      const id = 'spark-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      pendingMoment.current = { id, project: activeId };
      postToStage({ type: 'capture-moment', label: '灵感胶囊瞬间', requestId: id });
    }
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

  async function handleGeneFeedback(action: string, geneId: string, compared?: boolean) {
    if (!activeId || projectBusy || bundle?.project.id !== activeId) return;
    setGeneBusy(true);
    try {
      const res = await fetch('/api/projects/' + encodeURIComponent(activeId) + '/gene-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, geneId, geneVersion: bundle.geneLab.version, compared })
      });
      const data = await res.json();
      if (activeIdRef.current !== activeId) return;
      if (!res.ok) {
        if (res.status === 409) await refreshGeneLab(activeId);
        throw new Error(data.error || '这条反馈没有保存。');
      }
      setBundle((prev: any) =>
        prev?.project.id === activeId
          ? { ...prev, geneLab: data.bundle.geneLab, coDirectorCards: data.bundle.coDirectorCards }
          : prev
      );
      setTasteProfile(data.tasteProfile);
      if (action === 'keep') notify('已保留试做副本。原作没有改动。');
      if (action === 'reject') notify('已记下这个取舍。仍可返回原作。');
      if (action === 'learn') notify('已收进本机玩法库，只记住操作和结果。');
      if (action === 'forget') notify('已移出本机玩法库。');
    } catch (err: any) {
      notify(requestFailure(err, '反馈保存失败'));
    } finally {
      setGeneBusy(false);
    }
  }

  // Refresh just the recommendations. Preserve unsaved code and chat drafts.
  async function refreshGeneLab(id: string) {
    const res = await fetch('/api/projects/' + encodeURIComponent(id));
    if (!res.ok) return;
    const fresh = await res.json();
    setBundle((prev: any) =>
      prev?.project.id === id ? { ...prev, geneLab: fresh.geneLab, coDirectorCards: fresh.coDirectorCards } : prev
    );
  }

  const directorCards = (bundle?.coDirectorCards || []).filter(
    (card: CoDirectorCard) => !bundle?.geneLab || card.kind !== 'gene'
  );

  async function handleSendIterate(customPrompt?: string, sparkId?: string, geneId?: string, milestone?: number) {
    const prompt = (customPrompt ?? chatText).trim();
    // The composer's own request carries the marks on the stage; a suggested or repairing one does not.
    const withMarks = customPrompt === undefined && hasMarks;
    if ((!prompt && !(withMarks && hasMarkNote)) || projectBusy || !activeId) return;
    setIterating(true);
    setDockTab('chat');
    const buildId = beginBuild('edit');
    if (!customPrompt) setChatText('');
    try {
      const frame = withMarks ? await captureMarkedFrame() : null;
      const res = await fetch(`/api/projects/${encodeURIComponent(activeId)}/iterate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          buildId,
          selectedEntity: geneId ? null : selectedEntity,
          attachments: geneId ? [] : chatAttachments,
          geneVersion: geneId ? bundle?.geneLab?.version : undefined,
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
      if (wasStopped(res.status, data)) {
        // The creator stopped it: the game is as it was, and what they typed comes back for another try.
        if (!customPrompt) setChatText(prompt);
        notify('已停止，游戏保持修改前的样子');
        return;
      }
      if (res.status === 409 && geneId) await refreshGeneLab(activeId);
      if (!res.ok) throw new Error(data.error || '迭代请求失败');
      if (data.notice) notify(data.notice, 12000);
      if (!geneId) setChatAttachments([]);
      if (frame) {
        postToStage({ type: 'marks-clear' });
        setMarkNotes({});
      }
      if (data.tasteProfile) setTasteProfile(data.tasteProfile);
      setHealthKey(key => key + 1);
      if (syncAutoFork(data)) {
        return;
      }
      setBundle(data.bundle);
      setStageReloadToken(t => t + 1);
      if (data.notice) {
        // The notice about the missing AI stays on screen; the revision toast would replace it.
      } else if (data.protectedKeys?.length) {
        notify(`已更新到 r${data.project.revision}，锁定的参数保持不变：${data.protectedKeys.join('、')}`);
      } else {
        notify(`已更新到 r${data.project.revision}`);
      }
    } catch (err: any) {
      // The request was not carried out, so the creator keeps what they typed.
      if (!customPrompt) setChatText(prompt);
      notify(requestFailure(err, '请求出错'), 12000);
    } finally {
      setIterating(false);
      endBuild('edit');
    }
  }

  /** Sends a request of a guided creation; given `wait`, shows the build's view until the AI has answered. */
  async function guidedCall(route: string, body: unknown, wait?: string) {
    const buildId = wait ? beginBuild('guided') : undefined;
    if (wait) setGuidedWait(wait);
    try {
      const res = await fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildId ? { ...(body as object), buildId } : body)
      });
      const data = await res.json();
      if (wasStopped(res.status, data)) throw new Error('已停止');
      if (!res.ok) throw new Error(data.error || '请求失败');
      if (data.draft) setGuidedDraft(data.draft);
      return data;
    } finally {
      if (wait) {
        setGuidedWait('');
        endBuild('guided');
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
        { brief: newSparkBrief.trim(), attachments: newSparkFiles, choices: creationChoices },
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
    setProjectHubOpen(false);
    setFirstRun(false);
    if (deferProjectSwitch()) return;
    setActiveId(data.project.id);
    setHealthKey(key => key + 1);
    notify(data.project.notice || `《${data.project.title}》已按你的设定做好`, data.project.notice ? 12000 : 4000);
  }

  async function handleCreateFromSpark() {
    if (!newSparkBrief.trim() || creatingGame) return;
    setCreatingGame(true);
    setSparkError('');
    const buildId = beginBuild('create');
    try {
      const res = await fetch('/api/projects/spark-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief: newSparkBrief.trim(),
          attachments: newSparkFiles,
          choices: creationChoices,
          buildId
        })
      });
      const data = await res.json();
      if (wasStopped(res.status, data)) {
        // Stopped by the creator: the description stays, for another try.
        setSparkStage('form');
        notify('已停止，新游戏没有创建');
        return;
      }
      if (!res.ok) throw new Error(data.error || '生成失败');
      setProjects(data.projects || []);
      if (data.workspace) setWorkspaceCatalog(data.workspace);
      setNewSparkModal(false);
      setNewSparkBrief('');
      setNewSparkFiles([]);
      setSparkStage('form');
      setProjectHubOpen(false);
      if (deferProjectSwitch()) return;
      setActiveId(data.project.id);
      setHealthKey(key => key + 1);
      if (data.project.notice) {
        notify(data.project.notice, 12000);
      } else {
        notify(`《${data.project.title}》做好了`);
      }
    } catch (err: any) {
      // The window stays open with the description, and the reason stays beside it.
      setSparkError(requestFailure(err, '生成失败'));
    } finally {
      setCreatingGame(false);
      endBuild('create');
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
      const targetProjectId = activeIdRef.current || activeId;
      fetch(`/api/projects/${encodeURIComponent(targetProjectId)}/tuning`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: { [key]: numVal }, authorDirect: true })
      })
        .then(r => r.json())
        .then(saved => {
          if (!syncAutoFork(saved) && saved.pins) {
            setBundle((prev: any) => (prev ? { ...prev, pins: saved.pins } : prev));
          }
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
    const targetProjectId = activeIdRef.current || activeId;
    fetch(`/api/projects/${encodeURIComponent(targetProjectId)}/tuning`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values, authorDirect: true })
    })
      .then(r => r.json())
      .then(saved => {
        syncAutoFork(saved);
      })
      .catch(() => {});
    notify('已切换手感预设，电脑和手机上同时生效');
  }

  function updateTablesDraft(id: string, draft?: Draft) {
    setTableDrafts(previous => {
      const next = new Map(previous);
      if (draft) next.set(id, draft);
      else next.delete(id);
      return next;
    });
  }
  async function applyTableDraft(id: string, tables: Tables, baseTables: Tables) {
    if (activeIdRef.current !== id || savingTables || projectBusy) throw Error('项目已切换或仍在处理，草稿已保留');
    setSavingTables(true);
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(id) + '/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tables, baseTables })
      });
      const data = await response.json();
      if (!response.ok || !data?.tables || (!data.autoForked && data.projectId !== id)) {
        const error = Error(data?.error || '保存失败，草稿已保留');
        error.name = data?.code || 'SAVE_FAILED';
        throw error;
      }
      updateTablesDraft(id);
      if (activeIdRef.current !== id) {
        if (Array.isArray(data.projects)) setProjects(data.projects);
        notify('已保存上一项目的配表。');
        return;
      }
      if (!syncAutoFork(data)) {
        setBundle((prev: any) => (prev?.project?.id === id ? { ...prev, tables: data.tables, discovered: {} } : prev));
        setStageReloadToken(t => t + 1);
        setPaused(false);
        setStageError('');
        notify('配表已保存，正在重新启动预览');
      }
    } finally {
      setSavingTables(false);
    }
  }

  // Serialize stage gestures against the last acknowledged document. A later drag
  // must not win by silently replacing another editor's newer layout.
  async function persistStageLayout(layout: any, reset = false) {
    const loaded = openBundle.current;
    if (loaded?.project?.id !== activeId || activeIdRef.current !== activeId) return;
    const key = loaded.project.projectKey;
    if (!key) return notify('请重新打开项目，再保存布局。');
    let lane = pendingLayouts.current;
    if (!lane || lane.key !== key || !lane.active) {
      lane = { key, baseline: loaded.layout, active: false };
      pendingLayouts.current = lane;
    }
    lane.next = { layout, reset };
    if (lane.active) return;
    lane.active = true;
    try {
      while (lane.next && lane === pendingLayouts.current) {
        const job = lane.next;
        lane.next = undefined;
        const res = await fetch('/api/projects/' + encodeURIComponent(activeId) + '/layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-wing-project-key': key },
          body: JSON.stringify({ baseLayout: lane.baseline, layout: job.layout })
        });
        const result = await res.json();
        if (activeIdRef.current !== activeId || openBundle.current?.project?.projectKey !== key) return;
        if (!res.ok) throw Error(result.error || '未能保存布局');
        if (result.autoForked) {
          pendingForkUiRestoreRef.current = { paused: true, safeGuide: safeGuideVisible };
          syncAutoFork(result);
          return;
        }
        lane.baseline = result.layout;
        const latest = { ...openBundle.current, layout: result.layout };
        openBundle.current = latest;
        setBundle((prev: any) => (prev?.project?.projectKey === key ? { ...prev, layout: result.layout } : prev));
        if (job.reset) {
          postToStage({ type: 'reset-layout' });
          setSelectedEntity(null);
        }
        if (!lane.next) notify(job.reset ? '已还原初始布局' : '已保存舞台布局');
      }
    } catch (error) {
      if (activeIdRef.current === activeId && openBundle.current?.project?.projectKey === key) {
        notify(error instanceof Error ? error.message : '保存布局失败，请检查连接。');
        if (modeRef.current !== 'retro') void loadProject(activeId, true);
      }
    } finally {
      lane.active = false;
    }
  }
  async function handleResetLayout() {
    await persistStageLayout({ overrides: {}, props: [], uiWidgets: [] }, true);
  }

  async function togglePin(param: TuningParam, isPinned: boolean) {
    const targetProjectId = activeIdRef.current || activeId;
    const res = await fetch(`/api/projects/${encodeURIComponent(targetProjectId)}/pins`, {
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
    if (!syncAutoFork(data)) {
      setBundle((prev: any) => (prev ? { ...prev, pins: data.pins } : prev));
    }
    if (data.tasteProfile) setTasteProfile(data.tasteProfile);
    notify(
      isPinned
        ? `已解除「${param.label}」锁定`
        : `已锁定「${param.label} = ${param.value}」，后续 AI 迭代将严格保留此手感`
    );
  }

  function clearReplays() {
    setConfirmRequest({
      title: '清除本项目的本机回放？',
      body: '会删除保存在本机的操作和规则状态，保留截图和文字。',
      confirmLabel: '清除回放',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await fetch('/api/sparks/clear-replays', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId: activeId })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || '清除失败');
          if (activeIdRef.current === activeId)
            setBundle((prev: any) => (prev ? { ...prev, sparks: data.sparks } : prev));
        } catch (err: any) {
          notify(err?.message || '清除失败');
        }
      }
    });
  }

  async function handleSaveQuickSpark(e: React.FormEvent) {
    e.preventDefault();
    if (!quickSparkText.trim() && !capturedMoment?.snapshot?.dataUrl) return;
    try {
      const res = await fetch('/api/sparks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeId,
          text: quickSparkText.trim(),
          scene: selectedEntity ? `选中:${selectedEntity.label}` : stageTime === '—' ? '试玩' : `试玩 ${stageTime}s 处`,
          snapshotDataUrl: capturedMoment?.snapshot?.dataUrl || null,
          revision: bundle?.project?.revision,
          replay: capturedMoment?.replay || null,
          momentTime: capturedMoment?.snapshot?.time ?? telemetry.time ?? null,
          entityLabel: selectedEntity?.label || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '未保存瞬间');
      if (activeIdRef.current !== activeId) return;
      setBundle((prev: any) => (prev ? { ...prev, sparks: data.sparks } : prev));
      setQuickSparkText('');
      closeQuickSpark();
      notify(
        data.sparks?.find((s: SparkEntry) => s.id === data.spark.id)?.replay
          ? '已保存画面和操作，可在灵感胶囊中复看'
          : '灵感已收入胶囊盒，不打断当前试玩！'
      );
    } catch (err: any) {
      notify(err?.message || '保存失败，请重试');
    }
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
      notify(`${err?.message || '路线图没有改成'}`);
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

  async function undoModel(slotId: string, token: string) {
    if (activeIdRef.current !== activeId || bundle?.project?.id !== activeId) return;
    try {
      const response = await fetch(
        '/api/projects/' + encodeURIComponent(activeId) + '/slots/' + encodeURIComponent(slotId) + '/model-design',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'undo', token })
        }
      );
      const result = await response.json();
      if (activeIdRef.current !== activeId) return;
      if (!response.ok) throw new Error(result.error || '无法撤销本次建模。');
      setBundle((prev: any) => (prev?.project?.id === activeId ? { ...prev, slots: result.slots } : prev));
      notify('已恢复建模前的槽位。');
    } catch (e) {
      notify(e instanceof Error ? e.message : '还原失败。');
    }
  }

  async function handleGenerateSlot(slotId: string, prompt: string, animate = false, resume = false) {
    if (bundle?.project?.id !== activeId || activeIdRef.current !== activeId) return;
    setSlotGenerating(slotId, animate ? 'anim' : 'generate');
    let copy: string | undefined;
    try {
      const provider = slotProviderChoice[slotId] || 'auto';
      const res = await workFetch(
        '正在准备项目并生成素材',
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, provider, animate, resume })
        }
      );
      const data = await res.json();
      const current = activeIdRef.current;
      const inSharedCopy = pendingSlots.current.some(
        job => job.source === activeId && job.slot === slotId && job.copy === current
      );
      if (!res.ok) {
        if (current === activeId || inSharedCopy) throw new Error(data.error || '生成失败');
        return;
      }
      if (data.autoForked) copy = data.projectId;
      if (current !== activeId && current !== copy) {
        if (copy && inSharedCopy) notify('另一项素材已生成到独立副本，可从项目主页打开。');
        return;
      }
      const forked = current === activeId && syncAutoFork(data);
      if (!forked) {
        // Another completion may already have updated a different slot.
        const updated = data.slots?.find((slot: any) => slot.id === slotId);
        if (updated)
          setBundle((prev: any) =>
            prev?.project?.id === current
              ? { ...prev, slots: prev.slots.map((slot: any) => (slot.id === slotId ? updated : slot)) }
              : prev
          );
        if (data.url) postToStage({ type: 'slot-update', slotId, url: data.stageUrl ?? data.url });
      }
      const where = forked ? '（官方模板受保护，已放进你的副本并切换过去）' : '';
      if (data.url) {
        notify(
          data.animated
            ? `四态动态序列帧已合成并替换上场${where}`
            : /内置/.test(data.provider || '')
              ? `没有连接生成素材的 AI，${data.provider}按名称做了一份示意素材并替换上场${where}。在「AI 模型中心」连接后可按描述生成。`
              : `已通过 ${data.provider} 生成并替换上场${where}`,
          8000
        );
      } else {
        notify(`${data.message || '已提交生成任务'}${where}`);
      }
    } catch (err: any) {
      notify(`${err?.message || '资产生成失败'}`);
    } finally {
      setSlotGenerating(slotId, undefined, copy);
    }
  }

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    if (bundle?.project?.id !== activeId || activeIdRef.current !== activeId) return;
    if (!newSlotForm.label.trim()) return;
    const res = await workFetch('正在准备项目并添加资产槽位', `/api/projects/${encodeURIComponent(activeId)}/slots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newSlotForm, kind: slotKindFor(newSlotForm.kind, projectIs3d) })
    });
    const data = await res.json();
    if (activeIdRef.current !== activeId) return;
    if (res.ok) {
      if (!syncAutoFork(data))
        setBundle((prev: any) => (prev?.project?.id === activeId ? { ...prev, slots: data.slots } : prev));
      setNewSlotForm({ label: '', kind: '', prompt: '' });
      setNewSlotOpen(false);
      // A slot changes the game only once its code uses it.
      notify(
        `已新增资产槽位「${data.slot?.label}」。游戏代码用上它之后替换才会生效，可以在导播台说「把「${data.slot?.label}」用到游戏里」。`,
        9000
      );
    } else {
      notify(`${data.error || '新增槽位失败'}`, 9000);
    }
  }

  async function handleUploadSlot(slotId: string, file: File | null) {
    if (bundle?.project?.id !== activeId || activeIdRef.current !== activeId) return;
    if (!file) {
      const res = await workFetch(
        '正在处理项目资源',
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/upload`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clear: true })
        }
      );
      const data = await res.json();
      if (activeIdRef.current !== activeId) return;
      if (!res.ok) {
        notify(data.error || '还原失败');
        return;
      }
      if (!syncAutoFork(data)) {
        setBundle((prev: any) => (prev?.project?.id === activeId ? { ...prev, slots: data.slots } : prev));
        postToStage({ type: 'slot-update', slotId, url: null });
      }
      notify('已恢复程序化原生默认资产');
      return;
    }
    const work = beginWork('正在预处理上传文件');
    try {
      const att = await fileToAttachment(file);
      if (activeIdRef.current !== activeId) return;
      work.update('正在替换项目资源');
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeId)}/slots/${encodeURIComponent(slotId)}/upload`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: att.dataUrl, fileName: file.name })
        }
      );
      const data = await res.json();
      if (activeIdRef.current !== activeId) return;
      if (!res.ok) {
        notify(`${data.error || '上传失败'}`);
        return;
      }
      const forked = syncAutoFork(data);
      if (!forked) {
        setBundle((prev: any) => (prev?.project?.id === activeId ? { ...prev, slots: data.slots } : prev));
        postToStage({ type: 'slot-update', slotId, url: data.stageUrl ?? data.url });
      }
      notify(`已将「${file.name}」替换上场${forked ? '（官方模板受保护，已放进你的副本并切换过去）' : ''}`, 8000);
    } finally {
      work.finish();
    }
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
      notify('已重新扫描本机安装的 CLI 工具状态');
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
      [cliId]: { installing: true, message: `正在通过本机 npm 全局安装 ${cliName}，请稍候（约 10~30 秒）…` }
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
        notify(`${cliName} 已自动安装并设为当前主力 CLI！`);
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
    // On the local agents' tab, "auto" stays "auto" (local agents first, then the main model); only a choice made there
    // keeps Wing to the local agents alone.
    const effectiveBrain =
      byokDraft.byokMode === 'local-cli-hub'
        ? byokDraft.preferredBrain === 'auto'
          ? 'auto'
          : 'local-cli'
        : byokDraft.preferredBrain;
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
        studioFreshSessions: byokDraft.studioFreshSessions === true,
        studioStallMinutes: byokDraft.studioStallMinutes ?? 20,
        codexSandbox: byokDraft.codexSandbox || 'auto',
        studioConsistencyReview: byokDraft.studioConsistencyReview ?? 'whole',
        studioAgents: byokDraft.studioAgents || {},
        providers: byokDraft.providers
      })
    });
    const data = await res.json();
    setByokStatus(data.byokStatus);
    syncDraftFromByokStatus(data.byokStatus);
    setByokModal(false);
    notify('模型与本机 CLI 指定策略已保存生效');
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
            {isCustom ? '预设列表' : '手填模型ID'}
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
            <option value="__custom__">手填最新模型 ID 或 ep- 接入点…</option>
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
      className={`wing-shell ${projectHubOpen ? 'hub-open' : ''}`}
      onClick={() => {
        if (moreMenuOpen) setMoreMenuOpen(false);
        if (profilerOpen) setProfilerOpen(false);
      }}
    >
      {modelDesign?.project === activeId && (
        <ModelDesign
          key={activeId + ':' + modelDesign.slot.id}
          project={activeId}
          slot={modelDesign.slot}
          planner={
            byokStatus?.gameWriters?.[0]?.kind === 'local-cli'
              ? byokStatus.studio?.agents?.[byokStatus.gameWriters[0].id]?.choices?.build
              : undefined
          }
          template={Boolean(bundle?.project?.isTemplate)}
          onClose={() => setModelDesign(null)}
          onApply={result => {
            setModelDesign(null);
            if (activeIdRef.current !== activeId) return;
            if (result.undoToken)
              setModelUndo(old => ({
                ...Object.fromEntries(
                  Object.entries(old)
                    .filter(([, v]) => v.until > Date.now())
                    .slice(-31)
                ),
                [JSON.stringify([result.projectId, modelDesign.slot.id])]: {
                  token: result.undoToken,
                  until: result.undoUntil,
                  applied: result.stageUrl
                }
              }));
            if (!syncAutoFork(result)) {
              setBundle((prev: any) => (prev?.project?.id === activeId ? { ...prev, slots: result.slots } : prev));
              notify('已应用预览中的模型。');
            }
          }}
        />
      )}
      {/* Minimalist Progressive-Disclosure Top Bar (Zero Beginner Overload!) */}
      <header
        className="wing-topbar"
        onClickCapture={e => {
          if (!inRetro || (!retroStatus.busy && !retroStatus.dirty)) return;
          const element = e.target as HTMLElement;
          if (
            element.closest(
              '[data-testid="project-select"], .mode-controls, .mode-option, [data-testid="open-more-menu"], [data-testid="toggle-egret-theme"], [data-testid="open-code-modal"], [data-testid="open-byok-modal"]'
            )
          )
            return;
          if (!element.closest('button')) return;
          e.preventDefault();
          e.stopPropagation();
          notify(retroStatus.busy ? '正在处理项目，请稍候' : '请先保存或撤销当前编辑');
        }}
      >
        <div className="brand-cluster">
          <button
            type="button"
            className="brand-logo brand-logo-clickable"
            data-testid="brand-logo"
            onClick={() => setProjectHubOpen(true)}
            title="项目主页"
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
            </span>
          </button>

          <button
            type="button"
            className="tb-button"
            data-testid="open-project-hub"
            aria-pressed={projectHubOpen}
            onClick={() => setProjectHubOpen(!projectHubOpen)}
            title="你的游戏、最近删除和官方模板"
          >
            项目主页
          </button>

          <button
            type="button"
            className="tb-button tb-optional"
            data-testid="open-build-queue"
            aria-pressed={queueOpen}
            onClick={() => setQueueOpen(true)}
            title="这个 Wing 的全部构建：状态、步骤、用时和最新动态"
          >
            构建队列
            {queueActive > 0 && <span className="tb-count">{queueActive}</span>}
          </button>

          <select
            aria-label="切换项目"
            data-testid="project-select"
            className="project-switcher-select"
            value={activeId}
            onChange={e => {
              const id = e.target.value;
              leaveEditor(() => {
                setActiveId(id);
                setProjectHubOpen(false);
              });
            }}
          >
            {(() => {
              const mine = projects.filter(p => !p.isTemplate);
              const templates = projects.filter(p => p.isTemplate);
              return (
                <>
                  {mine.length > 0 && (
                    <optgroup label="我的项目">
                      {mine.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="官方模板（只读）">
                    {templates.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </optgroup>
                </>
              );
            })()}
          </select>

          <EngineVersionPicker
            projectId={activeId}
            event={engineEvent}
            reloadKey={stageReloadToken}
            onAutoFork={syncAutoFork}
            onEngineChanged={() => void loadProject(activeId, true)}
          />

          <BuildsChip
            running={builds.running}
            resumable={builds.recent.filter(build => build.resumable)}
            now={clockNow}
            onOpen={() => setBuildsOpen(true)}
          />
        </div>

        <div className="topbar-actions">
          <div className="segmented mode-controls" role="group" aria-label="工作区模式">
            <button
              type="button"
              data-testid="mode-simple"
              className={uiMode === 'simple' ? 'active' : ''}
              aria-pressed={uiMode === 'simple'}
              onClick={() => changeMode('simple')}
              title="只显示做游戏常用的部分"
            >
              简洁
            </button>
            <button
              type="button"
              data-testid="mode-pro"
              className={uiMode === 'pro' ? 'active' : ''}
              aria-pressed={uiMode === 'pro'}
              onClick={() => changeMode('pro')}
              title="另外显示两个版本对照、事件时间线、记忆与设定和源码"
            >
              专业
            </button>
            <button
              type="button"
              data-testid="mode-retro"
              className={inRetro ? 'active' : ''}
              aria-pressed={inRetro}
              onClick={() => changeMode('retro')}
              title="可视化编辑 UI 和二维骨骼动画，直接修改项目源码"
            >
              复古
            </button>
          </div>

          <button
            type="button"
            className="tb-button"
            data-testid="open-new-spark"
            onClick={() => {
              setCreateModalTab('spark');
              setNewSparkModal(true);
            }}
          >
            新建
          </button>

          <button
            type="button"
            className="tb-button tb-optional"
            data-testid="open-quick-spark"
            onClick={openQuickSparkCapture}
            title="记下一个想法，连同当前画面（Alt + Space）"
          >
            灵感
            {(bundle?.sparks || []).filter((s: SparkEntry) => s.status !== 'adopted').length > 0 && (
              <span className="tb-count">
                {(bundle?.sparks || []).filter((s: SparkEntry) => s.status !== 'adopted').length}
              </span>
            )}
          </button>

          <button
            type="button"
            className="tb-button tb-optional"
            data-testid="open-mobile-qr"
            onClick={() => void openMobileQrModal()}
            title="用同一局域网里的手机扫码试玩"
          >
            手机试玩
          </button>

          <button
            type="button"
            className="tb-button"
            data-testid="open-publish-modal"
            onClick={() => setPublishModal(true)}
            title="移动应用打包、小游戏调试、上架信息和导出"
          >
            发布与测试
          </button>

          <div className="popover-wrap" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              className="tb-button"
              ref={moreButton}
              data-testid="open-more-menu"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => {
                setMoreMenuOpen(v => !v);
                setProfilerOpen(false);
              }}
            >
              <span
                className={`status-dot ${(byokStatus?.services || []).some((row: any) => row.id === 'writer' && row.state === 'missing') ? 'warn' : ''}`}
              />
              <span>更多 ▾</span>
            </button>

            {moreMenuOpen && (
              <div className="popover-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  data-testid="open-byok-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openByokSettings();
                  }}
                >
                  AI 模型中心
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item menu-narrow"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setQueueOpen(true);
                  }}
                >
                  构建队列
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item menu-narrow"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openQuickSparkCapture();
                  }}
                >
                  记下灵感
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item menu-narrow"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void openMobileQrModal();
                  }}
                >
                  手机试玩
                </button>
                {(['simple', 'pro', 'retro'] as const)
                  .filter(mode => mode !== uiMode)
                  .map(mode => (
                    <button
                      key={mode}
                      type="button"
                      role="menuitem"
                      className="popover-item menu-narrow mode-option"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        changeMode(mode);
                      }}
                    >
                      切换到{{ simple: '简洁', pro: '专业', retro: '复古' }[mode]}界面
                    </button>
                  ))}
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  data-testid="open-code-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    if (inRetro) {
                      if (retroTab !== 'source') leaveEditor(() => setRetroTab('source'));
                    } else setCodeModal(true);
                  }}
                >
                  查看和编辑源码
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  data-testid="open-migrate-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setMigrateModal(true);
                  }}
                >
                  导入白鹭 5 项目
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={auditBlocked || inRetro}
                  title={inRetro ? '请在简洁或专业模式进行整局试玩检查' : undefined}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setAuditBlocked(true);
                    postToStage({ type: 'run-audit', requestId: `manual-${Date.now()}` });
                  }}
                >
                  快速试玩检查{!inRetro && auditBlocked ? '（等待舞台就绪）' : ''}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  data-testid="open-desktop-modal"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setDesktopModal(true);
                  }}
                >
                  桌面客户端与更新
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  data-testid="toggle-egret-theme"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    const next = egretTheme === 'dark' ? 'light' : 'dark';
                    setEgretTheme(next);
                    notify(next === 'light' ? '已切换为浅色外观' : '已切换为深色外观');
                  }}
                >
                  {egretTheme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                </button>
                <button
                  type="button"
                  className="popover-item"
                  role="menuitem"
                  data-testid="open-about"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    moreButton.current?.focus();
                    setAboutOpen(true);
                  }}
                >
                  关于
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {aboutOpen && <AboutWing dark={egretTheme === 'dark'} onClose={() => setAboutOpen(false)} />}
      <WorkProgress />
      {/* Main Content: Stage Front-and-Center + Right Companion Dock */}
      {inRetro && (
        <React.Suspense fallback={<main role="status">正在打开复古工作区…</main>}>
          {bundle?.project?.id === activeId && previewOrigin ? (
            <RetroWorkspace
              key={bundle.project.projectKey ?? activeId}
              project={bundle.project}
              slots={bundle.slots ?? []}
              layout={bundle.layout}
              files={bundle.sourceFiles ?? []}
              initialFile={retroFile?.project === activeId ? retroFile.path : undefined}
              origin={previewOrigin}
              tab={retroTab}
              slotId={retroSlot?.project === activeId ? retroSlot.slot : undefined}
              onTab={tab => {
                if (tab !== retroTab) leaveEditor(() => setRetroTab(tab));
              }}
              onState={retroState}
              onRefresh={() => {
                void loadProject(activeId);
              }}
              onAssist={brief => {
                if (retroStatus.busy || retroStatus.dirty) return notify('请先保存修改，再交给助手');
                setChatText(prev => [prev, brief].filter(Boolean).join('\n'));
                setDockTab('chat');
                changeMode('pro');
              }}
              onSaved={result => {
                if (activeIdRef.current !== activeId) return;
                if (result.filePath) setRetroFile({ project: result.projectId, path: result.filePath });
                if (result.slotId) setRetroSlot({ project: result.projectId, slot: result.slotId });
                if (!syncAutoFork(result)) {
                  if (result.bundle) setBundle(result.bundle);
                  else if (result.layout) setBundle((old: any) => ({ ...old, layout: result.layout }));
                  else void loadProject(result.projectId);
                  notify('已保存到当前项目');
                }
              }}
            />
          ) : (
            <main role="status">正在加载项目…</main>
          )}
        </React.Suspense>
      )}
      <StageAndDesk active={!inRetro}>
        {/* CENTER: Live Egret Game Stage */}
        <section className={`stage-zone${stageDraft ? ' drafting' : ''}`} aria-label="主游戏舞台">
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

              {/* 当前版本 | 制作中: the stage plays the version a build is still making, without disturbing it. */}
              {stageBuild && (stageBuild.studioId || stageDraft) && (
                <div
                  className="segmented draft-switch"
                  role="group"
                  aria-label="舞台上的版本"
                  data-testid="draft-switch"
                >
                  <button
                    type="button"
                    data-testid="draft-switch-current"
                    className={stageDraft ? '' : 'active'}
                    aria-pressed={!stageDraft}
                    onClick={showCurrent}
                  >
                    当前版本
                  </button>
                  <button
                    type="button"
                    data-testid="draft-switch-draft"
                    className={stageDraft ? 'active' : ''}
                    aria-pressed={Boolean(stageDraft)}
                    disabled={!stageDraft && !stageBuild.studioId}
                    title="在舞台上玩 AI 正在做的版本；切换只影响你看的画面，不打扰 AI"
                    onClick={() => {
                      if (!stageDraft) showDraft(stageBuild);
                      focusStage();
                    }}
                  >
                    <span className="agent-progress-dot" aria-hidden="true" />
                    制作中{stageBuild.milestone?.index ? ` · 第 ${stageBuild.milestone.index} 步` : ''}
                  </button>
                </div>
              )}

              {/* Multi-Scene Instant Router Pills (e.g. 铁匠铺养成 -> 裂隙讨伐战 -> 章节结算) */}
              {scenes.length > 1 && (
                <div className="scene-pills" role="tablist" aria-label="多场景直达切换">
                  {scenes.map(sc => (
                    <button
                      key={sc.id}
                      type="button"
                      data-testid={`scene-pill-${sc.id}`}
                      className={`scene-pill ${currentScene === sc.id ? 'active' : ''}`}
                      onClick={() => {
                        postToStage({ type: 'switch-scene', sceneId: sc.id });
                        focusStage();
                      }}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              )}

              {bundle?.project?.isTemplate && (
                <button
                  type="button"
                  data-testid="btn-fork-current-template"
                  className="btn-outline"
                  style={{ padding: '2px 9px', fontSize: 11 }}
                  onClick={() => void handleForkProject(activeId)}
                  title="官方模板是只读的。克隆后得到一份你自己的项目；直接修改时也会自动克隆"
                >
                  只读模板 · 克隆为我的项目
                </button>
              )}
              {bundle?.project?.isModularTs && !bundle?.project?.isTemplate && (
                <button
                  type="button"
                  data-testid="badge-modular-ts"
                  className="telemetry-pill subbar-optional"
                  style={{ cursor: 'pointer', borderColor: 'var(--border-bright)', color: 'var(--accent-text)' }}
                  onClick={() => setCodeModal(true)}
                  title="查看和编辑游戏的 TypeScript 源码"
                >
                  源码
                </button>
              )}
              {bundle?.project?.migratedFrom && (
                <span
                  className="telemetry-pill"
                  data-testid="migrated-badge"
                  style={{ borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)', whiteSpace: 'nowrap' }}
                >
                  由白鹭 {bundle.project.migratedFrom} 项目迁移
                </span>
              )}
              {pinnedSet.size > 0 && (
                <span
                  className="telemetry-pill"
                  style={{ borderColor: 'rgba(251,191,36,0.45)', color: 'var(--gold-text)', whiteSpace: 'nowrap' }}
                >
                  已锁定 {pinnedSet.size} 项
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
                    disabled={!suggested}
                    title={
                      suggested ? `与历史版本 r${suggested.revision} 对比` : '还没有可对比的历史版本，保存修改后再试'
                    }
                    onClick={() => suggested && compareWith(suggested.revision)}
                  >
                    双版对比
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
                  title="查看舞台性能、导入本地 3D 帧报告或测试存档"
                >
                  <span
                    className="status-dot"
                    style={
                      fps === '—'
                        ? { background: 'var(--text-muted)' }
                        : telemetry.lowEndSim
                          ? { background: 'var(--gold-pin)' }
                          : undefined
                    }
                  />
                  <span>
                    {fps} FPS{uiMode === 'pro' ? ` · DC ${drawCalls}` : ''} ▾
                  </span>
                </button>

                {profilerOpen && (
                  <div className="profiler-popover">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5, color: 'var(--text-main)' }}>舞台性能与存档测试</strong>
                      <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {fps === '—' ? '等待采样' : '舞台实时数据'}
                      </span>
                    </div>
                    <div className="profiler-grid">
                      <div className="profiler-stat">
                        <span>实时帧率 (FPS)</span>
                        <strong>{fps} FPS</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>估算绘制次数 (DC)</span>
                        <strong>{drawCalls} 次</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>估算纹理显存 (VRAM)</span>
                        <strong>{telemetryValue(telemetry.vramMb)} MB</strong>
                      </div>
                      <div className="profiler-stat">
                        <span>活动实体节点</span>
                        <strong>{telemetryValue(telemetry.entityCount)} 个</strong>
                      </div>
                    </div>
                    {quality.length > 0 && (
                      <section className="profiler-stat" aria-label="3D 画质">
                        <strong>{quality[0]}</strong>
                        {quality.slice(1).map(line => (
                          <span key={line}>{line}</span>
                        ))}
                      </section>
                    )}

                    <FrameReportPanel key={activeId} />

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
                      {telemetry.lowEndSim ? '关闭低端手机降频模拟（恢复满帧）' : '模拟千元低端安卓机 (30FPS 压力测试)'}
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
                        跨局存档 (`wing.save`) 商业数值联调：当前星币{' '}
                        <strong>{telemetry.saveData?.coins ?? '—'}</strong>
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          data-testid="btn-grant-coins"
                          className="btn-spark"
                          style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
                          onClick={() => {
                            postToStage({ type: 'grant-test-save', patch: { coins: 1000 } });
                            notify('已向本地存档发放 +1000 测试星币！');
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
                            notify('已清空跨局存档，重回第 1 次新手开局状态');
                          }}
                        >
                          清档重测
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
                  松开即可将本地美术 / Spine 骨骼 / 音效直接挂载上台
                </strong>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  支持 Spine (.json + .atlas + .png)、PNG
                  图集/序列帧、单张角色/道具贴图（直落当前坐标）、MP3/WAV/OGG/M4A 音频
                </span>
              </div>
            )}
            {viewMode === 'split' && compareRev != null && (
              <div className="canvas-frame split">
                <div className="split-tag">
                  对照基线 r{compareRev}
                  {!compareRecorded && ' · 使用当前资源，仅供参考'}
                </div>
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
              {stageDraft && (
                <div className="draft-top">
                  <div className="draft-ribbon" data-testid="draft-ribbon">
                    <span className="agent-progress-dot" aria-hidden="true" />
                    <span>
                      {draftFinished ? '本局草稿' : '制作中的版本'}
                      {draftBuild?.milestone?.index
                        ? ` · 第 ${draftBuild.milestone.index} 步「${draftBuild.milestone.titles[draftBuild.milestone.index - 1] || ''}」`
                        : draftBuild?.title
                          ? ` · ${draftBuild.title}`
                          : ''}
                    </span>
                    <em>{draftFinished ? '新版已就绪，本局存档不会保留' : '未完成，存档不会保留'}</em>
                  </div>
                  {draftFinished ? (
                    <button type="button" className="draft-refresh" data-testid="play-finished" onClick={showCurrent}>
                      结束本局，玩新版
                    </button>
                  ) : (
                    (draftChanged > 0 || draftMoved) && (
                      <button
                        type="button"
                        className="draft-refresh"
                        data-testid="draft-refresh"
                        onClick={refreshDraft}
                        title="AI 改过的文件要重新载入才看得到；你正在玩的这一局会从头开始"
                      >
                        ⟳ {draftMoved ? 'AI 换到了新的一步' : `AI 又改了 ${draftChanged} 个文件`} · 刷新看看
                      </button>
                    )
                  )}
                </div>
              )}
              {stageNotice && !stageDraft && (
                <div className="stage-notice" data-testid="stage-notice" role="status">
                  {stageNotice}
                </div>
              )}
              {stageError && !stageDraft && (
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
                  <strong>舞台报错：</strong> {stageError}
                  <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={autoHealing}
                      onClick={() => void triggerSilentAutoHeal(activeId, stageError, true)}
                    >
                      {autoHealing ? '正在修复…' : '请 AI 修复'}
                    </button>
                    <button type="button" onClick={() => handleSendIterate(`修复舞台报错：${stageError}`)}>
                      对话定向修复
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
                  !previewOrigin || (!activeId && !stageDraft)
                    ? undefined
                    : stageDraft
                      ? `${previewOrigin}/stage.html?project=${encodeURIComponent(stageDraft.studioId)}&draft=1&t=${stageDraft.token}`
                      : `${previewOrigin}/stage.html?project=${encodeURIComponent(activeId)}&t=${stageReloadToken}`
                }
              />
            </div>
          </div>

          {!stageDraft && (replayReport.main || replayReport.compare) && (
            <div className="draft-note" role="status" data-testid="replay-status">
              {replayReport.main && <span>当前 · {replayReport.main}</span>}
              {replayReport.compare && <span>对照 · {replayReport.compare}</span>}
              <button
                type="button"
                aria-label="收起回放结果"
                onClick={() => setReplayReport({ main: '', compare: '' })}
              >
                ×
              </button>
            </div>
          )}
          {stageDraft && (
            <div className="draft-note" data-testid="draft-note" role="status">
              <span data-testid="draft-progress">
                {draftProgress === 'loading'
                  ? '正在打开草稿'
                  : draftProgress === 'tried'
                    ? '草稿已收到你的操作'
                    : '已加载，试试第一步操作'}{' '}
                · 报错只记在这里，不会打断制作，也不会触发修复。
              </span>
              {draftErrors.length > 0 && (
                <span className="draft-errors" data-testid="draft-errors">
                  它刚报错：{draftErrors.at(-1)}
                  {draftErrors.length > 1 ? `（最近 ${draftErrors.length} 条）` : ''}
                </span>
              )}
            </div>
          )}

          {/* Context-Sensitive Bottom Stage Bar: Ultra-Clean When Playing, Direct Canvas Level Editor When Paused! */}
          <div className={`causal-bar ${paused ? 'edit-mode-bar' : ''}`}>
            <div className="causal-controls">
              <div className="causal-left">
                <button
                  type="button"
                  data-testid="btn-pause-resume"
                  className={paused ? 'btn-inspect-active' : ''}
                  disabled={Boolean(stageDraft)}
                  title={stageDraft ? '制作中的版本只能玩，不能编辑；切回当前版本再编辑画面' : undefined}
                  onClick={() => {
                    const next = !paused;
                    setPaused(next);
                    setInspectMode(next);
                    const defaultTool = bundle?.project?.mode === '3d' ? 'mark:pen' : 'move';
                    setEditTool(defaultTool);
                    if (!next) setActiveScrubIdx(null);
                    if (!next && hasMarks) notify('继续玩后画面变了，这一帧上的圈画和批注已清除');
                    postToStage({ type: 'set-paused', paused: next, inspect: next });
                    if (next && defaultTool !== 'move') {
                      postToStage({ type: 'set-edit-tool', tool: defaultTool });
                    }
                    if (!next) focusStage();
                  }}
                >
                  {paused ? '完成编辑，继续玩' : '暂停并编辑画面'}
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
                        focusStage();
                      }}
                    >
                      重开
                    </button>

                    <button
                      type="button"
                      data-testid="review-last"
                      title="支持回放的关卡可复看最近 5 秒操作，结束后回到原处"
                      onClick={() => replayMoment()}
                    >
                      复看 5s
                    </button>
                    <span
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {bundle?.project?.controls || '方向键 / WASD 或触屏操作，空格释放战技'}
                    </span>
                  </>
                ) : (
                  /* Direct Canvas Manipulation & Level Prop Spawner Toolbar (Only appears when paused!) */
                  <>
                    {bundle?.project?.mode !== '3d' && (
                      <button
                        type="button"
                        data-testid="btn-point-inspect"
                        className={editTool === 'move' ? 'btn-inspect-active' : ''}
                        onClick={() => chooseEditTool('move')}
                      >
                        拖拽/缩放
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="btn-mark-pen"
                      className={editTool === 'mark:pen' ? 'btn-inspect-active' : ''}
                      title="在画面上按住拖动，圈出或指向要改的地方"
                      onClick={() => chooseEditTool('mark:pen')}
                    >
                      圈画
                    </button>
                    <button
                      type="button"
                      data-testid="btn-mark-pin"
                      className={editTool === 'mark:pin' ? 'btn-inspect-active' : ''}
                      title="点一下放一个编号钉，在导播台写这里要改什么"
                      onClick={() => chooseEditTool('mark:pin')}
                    >
                      钉批注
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
                            关卡机关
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
                            拼游戏 UI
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
                              弹簧跳板
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-coin"
                              className={editTool === 'place:coin' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'coin' })}
                              title="往舞台放入一枚可拾取入库的星芒金币"
                            >
                              星币
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-shield"
                              className={editTool === 'place:shield' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'shield' })}
                              title="往舞台放入一颗 4.5s 圣盾护体晶球"
                            >
                              圣盾
                            </button>
                            <button
                              type="button"
                              data-testid="btn-place-hazard"
                              className={editTool === 'place:hazard' ? 'btn-inspect-active' : ''}
                              onClick={() => postToStage({ type: 'spawn-prop-center', kind: 'hazard' })}
                              title="往舞台放入一个激光尖刺障碍机关"
                            >
                              尖刺机关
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
                              资源胶囊
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-hp"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'hp-bar' })}
                              title="放入九宫格护盾/血量进度条"
                            >
                              血条进度
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-btn"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'scale9-btn' })}
                              title="放入带红点角标的九宫格按钮（自动避让右上角微信胶囊）"
                            >
                              九宫格红点钮
                            </button>
                            <button
                              type="button"
                              data-testid="btn-add-ui-popup"
                              onClick={() => postToStage({ type: 'add-ui-widget', kind: 'popup-panel' })}
                              title="放入九宫格 2×3 福利/背包弹窗面板（试玩时点击可领金币并关窗）"
                            >
                              背包/福利弹窗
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
                              胶囊安全框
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
                            还原布局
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
                <strong style={{ color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>UI 属性与锚点：</strong>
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
                    <option value="free">自由拖拽坐标</option>
                    <option value="top-left-safe">↖ 左上安全区 (避刘海)</option>
                    <option value="top-center-safe">顶部居中安全区</option>
                    <option value="top-right-capsule-safe">↗ 右上避让微信胶囊 (87×32)</option>
                    <option value="bottom-left-safe">↙ 左下拇指热区</option>
                    <option value="bottom-right-safe">↘ 右下拇指热区 (避Home条)</option>
                    <option value="center">屏幕正中弹窗位</option>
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
                    <option value="open-popup">点击弹出福利面板</option>
                    <option value="claim-popup">点击领 88 金币并关窗</option>
                    <option value="rewarded-ad">点击拉起激励视频 (+150币)</option>
                    <option value="buff-burst">点击激活 5s 无敌护盾</option>
                    <option value="none">仅展示 (无点击事件)</option>
                  </select>
                </label>
              </div>
            )}

            {/* 15s Causal Timeline Track: Shown in Pro Mode so Simple Mode stays 100% calm & uncluttered! */}
            {uiMode === 'pro' && (
              <div className="timeline-track" aria-label="15秒因果事件流">
                <span className="timeline-prefix" data-testid="timeline-prefix">
                  因果 {stageTime === '—' ? '—' : stageTime.toFixed(1).padStart(5, ' ')}s
                </span>
                {(() => {
                  const latestEv =
                    telemetry.latestEvent || (telemetry.events || [])[(telemetry.events || []).length - 1];
                  return (
                    <span
                      className="timeline-latest"
                      data-testid="timeline-latest"
                      onClick={() => {
                        // The version being made is only played, never paused for editing.
                        if (!latestEv || stageDraft) return;
                        setPaused(true);
                        setInspectMode(true);
                        postToStage({ type: 'set-paused', paused: true, inspect: true });
                      }}
                    >
                      {latestEv
                        ? `最新 ${Number(latestEv.time || 0).toFixed(1)}s · ${latestEv.label}`
                        : '最新动态：试玩点击自动记录'}
                    </span>
                  );
                })()}
                {(telemetry.events || []).map((ev: any) => (
                  <span
                    key={ev.id}
                    className={`event-chip ${ev.kind}`}
                    onClick={() => {
                      if (stageDraft) return;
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
                      快照 {Number(snap.time || 0).toFixed(1)}s
                    </span>
                  ))}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: the co-director's desk (3 tabs in Simple Mode, 4 in Pro Mode) */}
        <aside className="companion-dock" aria-label="副导演台" data-testid="codirector-desk">
          <div className="dock-tabs" role="tablist" aria-label="副导演台">
            {(
              [
                ['chat', '对话'],
                ['health', '体检'],
                ['tuning', '手感与配表'],
                ['assets', '美术与音效'],
                ...(uiMode === 'pro' ? [['memory', '记忆与设定']] : [])
              ] as [typeof dockTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={dockTab === key}
                data-testid={`dock-tab-${key}`}
                className={`dock-tab ${dockTab === key ? 'active' : ''}`}
                onClick={() => setDockTab(key)}
              >
                {label}
                {key === 'tuning' && tableDrafts.has(activeId) ? ' •' : ''}
              </button>
            ))}
          </div>

          {showOnboarding && uiMode === 'simple' && dockTab === 'chat' && (
            <div className="onboarding-strip" data-testid="onboarding-strip">
              <span>
                <strong>三步上手：</strong>
                在舞台上直接玩；在下面写一句要改什么，或暂停后在画面上圈画；改好后点右上「发布」导出。
              </span>
              <button
                type="button"
                className="strip-close"
                aria-label="收起上手提示"
                onClick={() => setShowOnboarding(false)}
              >
                ✕
              </button>
            </div>
          )}

          {(() => {
            // Only when no AI can write games, or the main model Wing relies on fails, does the desk say so first. A
            // missing main model is not a warning while a local agent writes the games.
            const writerMissing = (byokStatus?.services || []).some(
              (row: any) => row.id === 'writer' && row.state === 'missing'
            );
            const notice = mainModelNotice(byokStatus);
            if (writerMissing) {
              if (mainModelLater === 'missing') return null;
              return (
                <div className="main-model-reminder missing" data-testid="main-model-reminder" role="status">
                  <span className="main-model-reminder-text">
                    还没有能写游戏的 AI：现在只能套用六种内置玩法。安装 Codex 或 Claude Code，或填一个大模型的 API
                    密钥。
                  </span>
                  <button type="button" data-testid="main-model-open" onClick={() => openAiCenter('local-cli')}>
                    去设置
                  </button>
                  <button type="button" data-testid="main-model-later" onClick={() => remindMainModelLater('missing')}>
                    稍后
                  </button>
                </div>
              );
            }
            if (!notice || notice.kind === 'missing' || mainModelLater === notice.kind) return null;
            return (
              <div className={`main-model-reminder ${notice.kind}`} data-testid="main-model-reminder" role="status">
                <span className="main-model-reminder-text">{notice.text}</span>
                {notice.kind === 'untested' ? (
                  <button
                    type="button"
                    data-testid="main-model-test"
                    disabled={testingMainModel}
                    onClick={() => void handleTestMainModel(byokStatus.mainModel.id)}
                  >
                    {testingMainModel ? '测试中…' : '测试'}
                  </button>
                ) : (
                  <button type="button" data-testid="main-model-open" onClick={openMainModelSettings}>
                    去检查
                  </button>
                )}
                <button type="button" data-testid="main-model-later" onClick={() => remindMainModelLater(notice.kind)}>
                  稍后
                </button>
              </div>
            );
          })()}

          {dockTab === 'health' && activeId && (
            <div className="dock-body">
              <HealthPanel
                projectId={activeId}
                isTemplate={Boolean(bundle?.project?.isTemplate)}
                refreshKey={`${healthKey}-${bundle?.project?.revision ?? 0}`}
                busy={projectBusy}
                onAsk={prompt => void handleSendIterate(prompt)}
                onOpenPublish={() => setPublishModal(true)}
                modelName={modelName}
              />
            </div>
          )}

          {/* TAB 1: Chat + Proactive Co-Director */}
          {dockTab === 'chat' && (
            <div className="dock-body">
              <div className="scroll-pane">
                {bundle?.geneLab && bundle.project.id === activeId && (
                  <GeneLab
                    key={activeId}
                    lab={bundle.geneLab}
                    busy={projectBusy}
                    onTry={id => {
                      const idea = [...bundle.geneLab.suggestions, ...(bundle.geneLab.alternatives || [])].find(
                        (item: { id: string }) => item.id === id
                      );
                      if (idea) void handleSendIterate(idea.prompt, undefined, id);
                    }}
                    onAction={handleGeneFeedback}
                    onOriginal={openGeneVersion}
                  />
                )}
                {/* Proactive Co-Director Feed: keep active milestone visible; fold secondary taste tips into a compact 1-line drawer */}
                {directorCards.length > 0 &&
                  (() => {
                    const allCards = directorCards as CoDirectorCard[];
                    const milestoneCards = allCards.filter(card => card.kind === 'milestone');
                    const suggestionCards = allCards.filter(card => card.kind !== 'milestone');
                    const renderDirectorCard = (card: CoDirectorCard) => (
                      <div key={card.id} className={`cd-card ${card.kind}`}>
                        <div className="cd-header">
                          <span className="cd-badge">{plainText(card.badge)}</span>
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
                              className="btn-outline"
                              style={{ padding: '4px 10px', fontSize: 11.5 }}
                              disabled={projectBusy}
                              data-testid={card.kind === 'milestone' ? 'build-next-milestone' : undefined}
                              onClick={() =>
                                handleSendIterate(card.actionPrompt, card.sparkId, card.geneId, card.milestone)
                              }
                            >
                              {card.kind === 'milestone' ? '搭建这一步' : '一键试做此建议'}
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
                              立即锁定该手感
                            </button>
                          )}
                        </div>
                        {card.kind === 'milestone' && Array.isArray(bundle?.project?.plan?.milestones) && (
                          <RoadmapEditor
                            milestones={bundle.project.plan.milestones}
                            busy={projectBusy}
                            onEdit={change => void handleEditRoadmap(change)}
                          />
                        )}
                      </div>
                    );
                    return (
                      <>
                        {milestoneCards.length > 0 && (
                          <div className="codirector-box">{milestoneCards.map(renderDirectorCard)}</div>
                        )}
                        {suggestionCards.length > 0 && (
                          <details className="codirector-drawer" data-testid="codirector-drawer">
                            <summary className="codirector-drawer-toggle">
                              <strong>副导演建议（{suggestionCards.length}）</strong>
                              <span className="codirector-drawer-teaser">{suggestionCards[0].title}</span>
                            </summary>
                            <div className="codirector-box">{suggestionCards.map(renderDirectorCard)}</div>
                          </details>
                        )}
                      </>
                    );
                  })()}

                {/* Conversation History */}
                {(bundle?.chat || []).length === 0 && (
                  <div className="chat-msg assistant" data-testid="chat-welcome">
                    舞台上是《{bundle?.project?.title}》，可以直接玩。
                    {'\n\n'}在下面写一句要改什么，AI
                    会改好并重新放上舞台。也可以点左下角「暂停并编辑画面」，在画面上圈画或钉上批注再写；
                    在「手感与配表」里锁定的参数，AI 修改时不会动。
                    {bundle?.project?.isTemplate
                      ? '\n\n这是只读的官方模板：第一次修改时，Wing 会先克隆一份你自己的项目。'
                      : ''}
                  </div>
                )}
                {(bundle?.chat || []).map((m: any) => (
                  <div key={m.id} className={`chat-msg ${m.role}`}>
                    <div>{m.text}</div>
                    {m.role === 'assistant' && typeof m.meta?.buildId === 'string' && (
                      <ReplayCard
                        buildId={m.meta.buildId}
                        projectId={activeId}
                        gameTitle={bundle?.project?.title}
                        onAsk={picture => void askAboutPicture(picture, activeId)}
                      />
                    )}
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
                                startModule(found, bundle.project.projectKey);
                              }
                              setCodeModal(true);
                            }}
                            title="点击在多文件 TypeScript 模块编辑器中查看该模块"
                          >
                            {pf.file} ({pf.deltaSummary || `+${pf.addedLines}/-${pf.removedLines}`})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {projectBusy && (
                  <BuildView
                    testId="agent-progress-banner"
                    build={activeBuild ?? buildById(pendingBuilds.edit?.id) ?? buildById(pendingBuilds.heal?.id)}
                    startedAt={pendingBuilds.edit?.startedAt ?? pendingBuilds.heal?.startedAt}
                    now={clockNow}
                    fallback={autoHealing ? '正在修复舞台报错…' : '正在读取游戏和你锁定的参数…'}
                    hint="可以关掉或刷新页面，构建会继续；顶栏会显示它的进度。"
                    onStop={requestStop}
                    onAsk={picture => void askAboutPicture(picture, activeId)}
                    modelName={modelName}
                  />
                )}
                <div ref={chatEndRef} />
              </div>

              {/* The director's desk: where the creator says what to change, with the marks on the stage. */}
              <div className="chat-composer" role="group" aria-label="导播台" data-testid="director-desk">
                <div className="desk-title" aria-hidden="true">
                  导播台
                </div>
                {hasMarks && (
                  <div className="marks-panel" data-testid="marks-panel">
                    <div className="marks-head">
                      <span>
                        画面批注
                        {marks.strokes > 0 && ` · 圈画 ${marks.strokes} 笔`}
                        {marks.pins.length > 0 && ` · ${marks.pins.length} 个钉`}
                      </span>
                      <span className="marks-actions">
                        <button
                          type="button"
                          data-testid="marks-undo"
                          disabled={projectBusy}
                          onClick={() => postToStage({ type: 'marks-undo' })}
                        >
                          ↶ 撤销
                        </button>
                        <button
                          type="button"
                          data-testid="marks-clear"
                          disabled={projectBusy}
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
                          {pin.entity && <span className="mark-pin-entity">{pin.entity.label}</span>}
                          <input
                            data-testid={`mark-note-${pin.n}`}
                            value={markNotes[pin.id] || ''}
                            maxLength={300}
                            disabled={projectBusy}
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
                          disabled={projectBusy}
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
                      已锁定舞台对象：<strong>{selectedEntity.label}</strong> ({selectedEntity.role})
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
                        {att.name}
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

                <div className="composer-input-row">
                  <textarea
                    data-testid="chat-input"
                    placeholder={
                      selectedEntity
                        ? `针对「${selectedEntity.label}」直接描述你想改的外观、动作或规则…`
                        : '说一句修改想法，或记住一条跨项目习惯（如“以后所有游戏都不要开场弹窗”）…'
                    }
                    value={chatText}
                    disabled={projectBusy}
                    onChange={e => setChatText(e.target.value)}
                    onKeyDown={e => {
                      // Enter that picks a word of an input method is not a request to send: Chinese is typed that
                      // way. Some browsers report the composing key only as code 229.
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
                      附图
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
                      disabled={projectBusy || (!chatText.trim() && !(hasMarks && hasMarkNote))}
                      onClick={() => void handleSendIterate()}
                    >
                      {projectBusy ? '构建中…' : hasMarks ? '提交批注' : '发送'}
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
                    实时手感滑块
                  </button>
                  <button
                    type="button"
                    data-testid="subtab-tables"
                    style={{ justifyContent: 'center' }}
                    className={tuningSubTab === 'tables' ? 'active' : ''}
                    onClick={() => setTuningSubTab('tables')}
                  >
                    数值配表 ({Object.keys(editableTables).length}){tableDrafts.has(activeId) ? ' · 待确认' : ''}
                  </button>
                </div>

                {tuningSubTab === 'sliders' ? (
                  <>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      拖动滑块，正在运行的游戏立刻按新数值玩。满意后点 <strong>锁定</strong>
                      ，后续 AI 改码将强制保留你的手调值。
                    </div>

                    {(bundle?.tuning?.presets || []).length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {bundle.tuning.presets.map((pr: any) => (
                          <button key={pr.id} type="button" onClick={() => applyPreset(pr.values)}>
                            {pr.label}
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
                                    {isPinned ? '已锁' : '锁定'}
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
                  bundle?.project?.id === activeId && (
                    <TableEditor
                      key={activeId}
                      projectId={activeId}
                      template={Boolean(bundle.project.isTemplate)}
                      blocked={projectBusy || savingTables}
                      tables={editableTables}
                      disk={bundle.tables ?? {}}
                      draft={tableDrafts.get(activeId)}
                      update={d => updateTablesDraft(activeId, d)}
                      save={(tables, base) => applyTableDraft(activeId, tables, base)}
                      reload={() => loadProject(activeId, true)}
                    />
                  )
                )}

                {/* Revisions & Split-Compare selector (Shown in Pro Mode or when >1 revisions exist) */}
                {(uiMode === 'pro' || (bundle?.revisions || []).length > 1) && (
                  <div className="section-card">
                    <div className="section-title">
                      <span>可回溯版本历史</span>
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
                                  disabled={!baselines.some(row => row.revision === r.revision)}
                                  onClick={() => {
                                    setUiMode('pro');
                                    compareWith(r.revision);
                                    notify(`已开启 r${r.revision} 与当前 r${bundle?.project?.revision} 同屏对比`);
                                  }}
                                >
                                  对比
                                </button>
                                <button
                                  type="button"
                                  style={{ padding: '2px 7px', fontSize: 11 }}
                                  onClick={async () => {
                                    const session = projectReads.current;
                                    const read = session.begin();
                                    const res = await workFetch(
                                      '正在还原项目快照',
                                      `/api/projects/${encodeURIComponent(activeId)}/rollback`,
                                      {
                                        method: 'POST',
                                        headers: {
                                          'Content-Type': 'application/json',
                                          'x-wing-project-key': bundle.project.projectKey
                                        },
                                        body: JSON.stringify({ revision: r.revision })
                                      }
                                    );
                                    const d = await res.json();
                                    if (session !== projectReads.current) return;
                                    if (!res.ok || d.bundle?.project?.projectKey !== bundle.project.projectKey) {
                                      notify(d.error || '未能确认回退结果');
                                      return;
                                    }
                                    if (session.current(read)) {
                                      setBundle(session.reconcile(read, d.bundle));
                                      setStageReloadToken(t => t + 1);
                                    }
                                    notify(`已回退至 r${r.revision}，请核对工程文件`);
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
                    <span>灵感胶囊盒 (Layer 0)</span>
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
                        <span style={{ fontSize: 10.5, color: 'var(--gold-text)', marginRight: 6 }}>
                          [{sp.revision ? 'r' + sp.revision + ' · ' : ''}
                          {sp.scene}]
                        </span>
                        <span>{sp.text}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {sp.status === 'adopted' ? '已融入工程' : '待激活胶囊'}
                        </span>
                        {sp.replay && (
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={!!stageDraft}
                            onClick={() => replayMoment(sp.replay)}
                          >
                            复看操作
                          </button>
                        )}
                        {sp.status !== 'adopted' && (
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '3px 9px', fontSize: 11 }}
                            disabled={projectBusy}
                            onClick={() => {
                              setDockTab('chat');
                              void handleSendIterate(`实现灵感胶囊中的想法：${sp.text}`, sp.id);
                            }}
                          >
                            融入当前游戏
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Layer 3: Creator Taste Profile */}
                <div className="section-card">
                  <div className="section-title">
                    <span>创作者跨项目偏好 (Layer 3)</span>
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
                        notify('已记入跨项目创作偏好');
                      }}
                    >
                      添加
                    </button>
                  </div>
                </div>

                {/* Layer 2: Project Living Bible */}
                <div className="section-card">
                  <div className="section-title">
                    <span>
                      这款游戏的设定集（bible.md）
                      {bible.saving ? ' · 正在保存' : bible.dirty ? ' · 未保存' : ''}
                    </span>
                    <button
                      type="button"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      disabled={!bible.enabled || bible.saving || bible.conflict !== undefined}
                      onClick={bible.save}
                    >
                      保存设定
                    </button>
                  </div>
                  {bible.conflict !== undefined && (
                    <div className="hub-note" role="alert">
                      磁盘上的设定集已更改。请对照下面的最新内容修改草稿，再核对并保存。
                      <pre style={{ maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                        {bible.conflict || '（空白）'}
                      </pre>
                      <button type="button" onClick={bible.review}>已核对，保留草稿</button>
                    </div>
                  )}
                  <textarea
                    className="field-textarea"
                    rows={5}
                    disabled={!bible.enabled}
                    value={bible.value}
                    onChange={e => bible.change(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: BYOK Asset Slots, Spine 4.x Pipeline & PNG Atlas Baker */}
          {dockTab === 'assets' && (
            <div className="dock-body">
              <AssetWindow key={activeId} project={bundle?.project?.id === activeId ? activeId : undefined}>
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
                    {importingAssets ? '正在解析并挂载资产…' : '拖入或点选本地资产即刻上台（支持批量多选）'}
                  </strong>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {projectIs3d ? (
                      <>
                        这是 3D 游戏：这里支持 <strong>MP3/WAV/OGG/M4A</strong> 音乐音效；3D 模型请在下方的 3D
                        模型槽位上用「本地上传」放入 <code>.glb</code> 文件。
                      </>
                    ) : (
                      <>
                        原生支持 <strong>Spine 骨骼</strong> (<code>.json + .atlas + .png</code>)、
                        <strong>TexturePacker 图集</strong>、编号 <strong>PNG 序列帧</strong>、单张贴图与{' '}
                        <strong>MP3/WAV/OGG/M4A</strong> 音乐音效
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
                    <span>{projectIs3d ? '3D 模型、界面图片与音效槽位' : '角色、骨骼与音效'}</span>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() => setNewSlotOpen(v => !v)}
                      >
                        {newSlotOpen ? '收起' : '新增槽位'}
                      </button>
                      <button type="button" style={{ padding: '2px 8px', fontSize: 11 }} onClick={openByokSettings}>
                        模型库
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {projectIs3d
                      ? '游戏可直接使用代码制作的模型。选择 Agent 建模可以先预览再替换静态网格，也可使用 3D 服务或上传 GLB。同一类东西共用一个槽位，比如所有城池共用「城池」。界面上的头像、图标和地图是图片，可以重画或上传替换。'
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
                              <option value="model3d">3D 模型</option>
                              <option value="sprite2d">界面图片</option>
                            </>
                          ) : (
                            <option value="sprite2d">2D 精灵</option>
                          )}
                          <option value="audio_sfx">游戏音效</option>
                          <option value="audio_bgm">关卡配乐</option>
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

                  {(() => {
                    const allSlots: any[] = bundle?.project?.id === activeId ? bundle?.slots || [] : [];
                    const classifySlot = (s: any): 'character' | 'world' | 'audio' => {
                      const k = String(s.kind || 'sprite2d');
                      if (k.startsWith('audio')) return 'audio';
                      if (projectIs3d) return k === 'model3d' ? 'character' : 'world';
                      if (k === 'spine2d' || s.animated) return 'character';
                      const text = `${s.id || ''} ${s.label || ''}`;
                      if (
                        /(?:hero|player|enemy|boss|npc|actor|knight|guard|cat|bird|fish|主角|角色|英雄|敌人|怪物|守卫|村民|旅人|船长|老板)/i.test(
                          text
                        )
                      ) {
                        return 'character';
                      }
                      return 'world';
                    };
                    const counts = { all: allSlots.length, character: 0, world: 0, audio: 0 };
                    for (const s of allSlots) counts[classifySlot(s)]++;
                    const query = assetSearch.trim().toLowerCase();
                    const visibleSlots = allSlots.filter(s => {
                      if (assetCategory !== 'all' && classifySlot(s) !== assetCategory) return false;
                      if (!query) return true;
                      const hay = `${s.id || ''} ${s.label || ''} ${s.prompt || ''}`.toLowerCase();
                      return hay.includes(query);
                    });
                    return (
                      <>
                        {projectIs3d && bundle?.project?.id === activeId && bundle?.modelReview && (
                          <AssetModelReview review={bundle.modelReview} />
                        )}
                        {allSlots.length > 4 && (
                          <div className="asset-filter-bar" data-testid="asset-filter-bar">
                            <input
                              type="search"
                              className="field-input"
                              data-testid="asset-search-input"
                              style={{ padding: '5px 9px', fontSize: 12 }}
                              placeholder={`在 ${allSlots.length} 个槽位中搜索名称、ID 或提示词…`}
                              value={assetSearch}
                              onChange={e => setAssetSearch(e.target.value)}
                            />
                            <div className="spark-choice-row">
                              {(
                                [
                                  ['all', `全部 (${counts.all})`],
                                  ['character', `${projectIs3d ? '3D 模型' : '角色与动态'} (${counts.character})`],
                                  ['world', `${projectIs3d ? '场景与界面' : '场景与贴图'} (${counts.world})`],
                                  ['audio', `音效与配乐 (${counts.audio})`]
                                ] as const
                              ).map(([catKey, catLabel]) => (
                                <button
                                  key={catKey}
                                  type="button"
                                  data-testid={`asset-cat-${catKey}`}
                                  className={`spark-choice ${assetCategory === catKey ? 'active' : ''}`}
                                  onClick={() => setAssetCategory(catKey)}
                                >
                                  {catLabel}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {allSlots.length > 0 && visibleSlots.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 2px' }}>
                            没有匹配的资产槽位，试试清空搜索词或切回「全部」。
                          </div>
                        )}
                        {visibleSlots.map((slot: any) => {
                          const slotGenerating = slotWork.get(slot.id);
                          const kind = slot.kind || 'sprite2d';
                          const isAudio = kind.startsWith('audio');
                          const is3d = kind === 'model3d';
                          const route = slotProviderChoice[slot.id] || 'auto';
                          const autoModel = byokStatus?.omniPlan?.tasks?.model3d?.preview;
                          const undo = modelUndo[JSON.stringify([activeId, slot.id])];
                          const design = is3d && (route === 'agent-model' || (route === 'auto' && autoModel));
                          const kindLabel = isAudio
                            ? kind === 'audio_bgm'
                              ? '关卡配乐'
                              : kind === 'audio_voice'
                                ? `台词配音${slot.line ? `：「${slot.line}」` : ''}`
                                : '游戏音效'
                            : is3d
                              ? '3D 网格'
                              : projectIs3d
                                ? '界面图片'
                                : '2D 精灵';
                          // A skeleton cannot show in a 3D game, nor a model in a 2D one.
                          const mismatch = projectIs3d ? kind === 'spine2d' : is3d;

                          const details = (media: boolean) => (
                            <>
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 6
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span className="cap-badge">{kindLabel}</span>
                                  <strong>{slot.label}</strong>
                                </div>
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    color: slot.animated
                                      ? '#fde68a'
                                      : slot.url || slot.glbUrl || slot.taskId
                                        ? '#34d399'
                                        : '#94a3b8'
                                  }}
                                >
                                  {slot.animated
                                    ? '四态动态帧运行中'
                                    : slot.url || slot.glbUrl
                                      ? isAudio
                                        ? '● 已替换音效'
                                        : is3d
                                          ? slot.placeholder
                                            ? '○ 示意模型'
                                            : '● 已替换模型'
                                          : '● 已挂载贴图'
                                      : slot.taskId
                                        ? slot.taskError
                                          ? '建模未完成'
                                          : '云端建模中'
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
                                    ? '这是 3D 游戏：骨骼动画不会出现在画面里，请改用 3D 模型槽位。'
                                    : '这是 2D 游戏：3D 模型不会出现在画面里，请改用 2D 精灵槽位。'}
                                </div>
                              )}

                              {media && slot.animated && slot.previewUrl && !isAudio && (
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                                  {slot.spineMeta?.preview ? (
                                    // Preview uses the project's own animation data.
                                    <iframe
                                      src={slot.spineMeta.preview}
                                      title={`${slot.label} MotionForge 动作预览`}
                                      sandbox="allow-scripts"
                                      data-testid={`slot-motionforge-preview-${slot.id}`}
                                      style={{
                                        width: 240,
                                        height: 260,
                                        border: '1px solid var(--line)',
                                        borderRadius: 8
                                      }}
                                    />
                                  ) : (
                                    <img
                                      src={slot.previewUrl}
                                      alt={`${slot.label} 动态预览`}
                                      className="anim-strip-preview"
                                    />
                                  )}
                                  <span
                                    style={{
                                      fontSize: 10.5,
                                      color: slot.spineMeta ? 'var(--accent-text)' : 'var(--gold-text)'
                                    }}
                                  >
                                    {slot.spineMeta?.runtime
                                      ? `${slot.spineMeta.runtime} · ${slot.spineMeta.boneCount || 8} 根骨骼 · 动作: ${(slot.spineMeta.animations || []).join(' / ')}`
                                      : slot.spineMeta
                                        ? `Spine 骨骼运行中 (${slot.spineMeta.boneCount || 8} 根骨骼 · 动作: ${(slot.spineMeta.animations || ['idle', 'move', 'attack', 'hit']).join(' / ')})`
                                        : '4态序列帧：待机A · 呼吸B · 疾行前倾 · 战技爆发（随速度与动作自动切换）'}
                                  </span>
                                </div>
                              )}

                              {media && !slot.animated && slot.url && !isAudio && !slot.url.endsWith('.glb') && (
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

                              {media && slot.url && isAudio && (
                                <audio
                                  key={slot.url}
                                  ref={releaseSlotAudio}
                                  className="audio-preview"
                                  controls
                                  src={slot.url}
                                  preload="none"
                                />
                              )}

                              {slot.taskId && (
                                <div style={{ fontSize: 11, color: 'var(--accent-text)' }}>
                                  {slot.taskError || '云端建模任务'} · <code>{slot.taskId}</code>
                                  {slot.taskProvider && (
                                    <button
                                      className="btn-outline"
                                      type="button"
                                      disabled={!!slotGenerating}
                                      onClick={() => void handleGenerateSlot(slot.id, slot.prompt, false, true)}
                                      title="用已有任务编号取回静态模型，不重新提交或绑定骨骼"
                                    >
                                      继续取回
                                    </button>
                                  )}
                                </div>
                              )}

                              {slot.glbUrl && (
                                <a
                                  href={slot.glbUrl}
                                  download={`${slot.id}.glb`}
                                  style={{ fontSize: 11, color: '#34d399', textDecoration: 'underline' }}
                                >
                                  下载已生成的标准 .glb 三维网格模型
                                </a>
                              )}

                              {slot.glbUrl && (slot.clips?.length || slot.rigProblem) && (
                                <div
                                  data-testid={`slot-moves-${slot.id}`}
                                  style={{
                                    fontSize: 11,
                                    color: slot.clips?.length ? '#34d399' : 'var(--text-secondary)'
                                  }}
                                >
                                  {slot.clips?.length
                                    ? `已绑骨骼，带动作：${slot.clips.join('、')}`
                                    : `静态模型：没有绑上骨骼（${slot.rigProblem}）`}
                                </div>
                              )}

                              {is3d && slot.modelStats && (
                                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                  静态网格 · {slot.modelStats.parts} 件 · {slot.modelStats.lofts} 件曲面 ·{' '}
                                  {Number(slot.modelStats.triangles).toLocaleString()} 个三角形
                                </div>
                              )}
                              {slot.lastProvider && (
                                <div style={{ fontSize: 10.5, color: 'var(--gold-text)' }}>
                                  最近生成源：{slot.lastProvider}
                                </div>
                              )}

                              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{slot.prompt}</div>
                            </>
                          );

                          return (
                            <AssetRow
                              key={slot.id}
                              label={slot.label}
                              estimate={isAudio ? 158 : slot.spineMeta?.preview ? 495 : slot.url ? 245 : 177}
                              animated={!!slot.animated}
                              compact={visibleSlots.length <= 4}
                            >
                              {(controls, media) => (
                                <>
                                  {controls ? details(media) : <strong>{slot.label}</strong>}
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                    {controls && (
                                      <select
                                        aria-label={slot.label + ' · 生成服务'}
                                        className="field-select"
                                        style={{ width: 'auto', padding: '4px 7px', fontSize: 11 }}
                                        value={slotProviderChoice[slot.id] || 'auto'}
                                        onChange={e =>
                                          setSlotProviderChoice(prev => ({ ...prev, [slot.id]: e.target.value }))
                                        }
                                      >
                                        <option value="auto">跟随全局路由</option>
                                        {!isAudio &&
                                          !is3d &&
                                          bundle?.project?.mode !== '3d' &&
                                          !/^(?:bg|backdrop|sky|ground|terrain|floor|map|ui|panel|frame|card-bg|cover|title)(?:[-_]|$)/i.test(
                                            String(slot.id || '')
                                          ) && (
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
                                            <option value="agent-model">Agent 建模 · 预览后应用</option>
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
                                    )}

                                    <button
                                      type="button"
                                      data-testid={`btn-gen-${slot.id}`}
                                      className="btn-outline"
                                      style={{ padding: '4px 9px', fontSize: 11.5 }}
                                      aria-busy={slotGenerating === 'generate'}
                                      disabled={!!slotGenerating}
                                      onClick={() =>
                                        bundle?.project?.id !== activeId
                                          ? undefined
                                          : design
                                            ? setModelDesign({ project: activeId, slot })
                                            : handleGenerateSlot(slot.id, slot.prompt, false)
                                      }
                                    >
                                      {slotGenerating === 'generate'
                                        ? '生成中…'
                                        : isAudio
                                          ? '生成并热挂载'
                                          : is3d
                                            ? design
                                              ? 'Agent 建模'
                                              : '生成 3D 模型'
                                            : '生成静态贴图'}
                                    </button>

                                    {controls && (
                                      <>
                                        {!isAudio &&
                                          !is3d &&
                                          bundle?.project?.mode !== '3d' &&
                                          !/^(?:bg|backdrop|sky|ground|terrain|floor|map|ui|panel|frame|card-bg|cover|title)(?:[-_]|$)/i.test(
                                            String(slot.id || '')
                                          ) && (
                                            <>
                                              <button
                                                type="button"
                                                data-testid={`btn-anim-${slot.id}`}
                                                className="btn-spark"
                                                style={{ padding: '4px 9px', fontSize: 11.5 }}
                                                aria-busy={slotGenerating === 'anim'}
                                                disabled={slotWork.size > 0}
                                                onClick={() => handleGenerateSlot(slot.id, slot.prompt, true)}
                                                title="生成待机、呼吸、奔跑、出招四个动作的序列帧，并放上舞台"
                                              >
                                                {slotGenerating === 'anim' ? '合帧中…' : '四态动态帧'}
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
                                                aria-busy={slotGenerating === 'spine'}
                                                disabled={slotWork.size > 0}
                                                onClick={() => void handleGenerateBonesSlot(slot.id, slot.prompt)}
                                                title="由 MotionForge 生成白鹭龙骨角色，含待机、移动、攻击和受击动作，可在复古模式下继续编辑"
                                              >
                                                {slotGenerating === 'spine' ? '合成骨骼中…' : '生成白鹭龙骨角色'}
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
                                          本地上传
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

                                        {is3d && undo && undo.until > Date.now() && slot.glbUrl === undo.applied && (
                                          <button
                                            type="button"
                                            className="btn-outline"
                                            onClick={() => void undoModel(slot.id, undo.token)}
                                          >
                                            撤销本次建模
                                          </button>
                                        )}
                                        {(slot.url || slot.glbUrl || slot.taskId) && (
                                          <button
                                            type="button"
                                            style={{ padding: '4px 8px', fontSize: 11 }}
                                            onClick={() => handleUploadSlot(slot.id, null)}
                                          >
                                            还原默认
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </>
                              )}
                            </AssetRow>
                          );
                        })}
                      </>
                    );
                  })()}
                </div>

                <div className="section-card">
                  <div className="section-title">
                    <span>真机 PNG 图集预烘焙 (Atlas · 小游戏真机兼容)</span>
                    <button
                      type="button"
                      data-testid="btn-bake-atlas"
                      style={{ padding: '3px 9px', fontSize: 11.5 }}
                      disabled={bakingAtlas}
                      onClick={() => void handleBakeAtlas()}
                    >
                      {bakingAtlas ? '烘焙中…' : '立即烘焙图集'}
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
                          <code>atlas-0.png</code> ({atlasPreview.width}×{atlasPreview.height})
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
                    <span>商业打包与多端发布</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    预览微信和抖音小游戏布局、检查导出包并生成开发者工具工程，也可以导出试玩 HTML 和源码。
                  </div>
                  <button
                    type="button"
                    style={{ width: '100%', justifyContent: 'center', padding: '8px 12px' }}
                    onClick={() => setPublishModal(true)}
                  >
                    打开多端商业发布中心
                  </button>
                </div>
              </AssetWindow>
            </div>
          )}
        </aside>
      </StageAndDesk>

      {/* MODAL 1: Unified New Game / Import Egret 5 Launchpad */}
      {newSparkModal && (
        <div className="modal-backdrop" onClick={() => setNewSparkModal(false)}>
          <div
            className="modal-card"
            style={{ width: sparkStage === 'guided' ? 'min(1040px, 100%)' : 'min(680px, 100%)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>{sparkStage === 'guided' ? '分步创作新游戏' : '新建游戏'}</h2>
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
                    <BuildView
                      testId="guided-progress"
                      build={buildById(pendingBuilds.guided?.id)}
                      startedAt={pendingBuilds.guided?.startedAt}
                      now={clockNow}
                      fallback="AI 正在工作…"
                      hint={guidedWait}
                      onStop={requestStop}
                      onWatch={watchCreation}
                      modelName={modelName}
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
                  <BuildView
                    testId="guided-progress"
                    build={buildById(pendingBuilds.guided?.id)}
                    startedAt={pendingBuilds.guided?.startedAt}
                    now={clockNow}
                    fallback="AI 正在工作…"
                    hint={guidedWait}
                    onStop={requestStop}
                    modelName={modelName}
                  />
                </div>
              ) : (
                <div className="guided" data-testid="guided">
                  <div className="guided-error" role="alert" data-testid="guided-error">
                    {guidedStartError || '设定文档没有写成'}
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
                    描述新游戏
                  </button>
                  <button
                    type="button"
                    data-testid="tab-import-egret5"
                    className={createModalTab === 'egret5' ? 'active' : ''}
                    onClick={() => setCreateModalTab('egret5')}
                  >
                    导入白鹭 5 项目
                  </button>
                </div>

                {createModalTab === 'spark' ? (
                  <>
                    <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      用一两句话描述你想做的游戏：玩法、题材、画面。也可以附上参考图。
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
                              ? '还没有连接 AI：只能套用六种内置玩法之一，生成的游戏不会是你描述的内容。'
                              : '你在「AI 模型中心」选定的 AI 现在不可用，生成会失败。请安装它、填写它的路径或 API 密钥。'}
                      </span>
                      <button type="button" style={{ fontSize: 11.5 }} onClick={openByokSettings}>
                        AI 模型中心
                      </button>
                    </div>
                    <form
                      onSubmit={e => {
                        // Start directly with the creator's selections. Guided creation remains optional.
                        e.preventDefault();
                        if (sparkStage === 'form') void handleCreateFromSpark();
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
                          弹反首领战：深渊荧光潜艇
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
                          物理弹球破阵：赛博棱镜扣杀
                        </button>
                        <button
                          type="button"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setNewSparkBrief('古风剑仙铸剑音律对决，三轨迎击星拍识破半空变轨假动作，攒满狂热双倍连斩')
                          }
                        >
                          假动作音游：太虚剑律连斩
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
                          竖屏肉鸽割草：星际幸存者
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
                          视野潜行博弈：夜影声波盗宝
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
                          3D 立体首领战：熔炉巨像圣域
                        </button>
                      </div>

                      <div className="spark-choices" data-testid="spark-choices">
                        {SPARK_CHOICE_GROUPS.map(group => {
                          const off = group.key === 'animation' && sparkIs3d;
                          return (
                            <div
                              key={group.key}
                              className="spark-choice-row"
                              role="radiogroup"
                              aria-label={group.label}
                              aria-describedby={group.key === 'animation' ? 'spark-animation-hint' : undefined}
                            >
                              <span className="spark-choice-label">{group.label}</span>
                              <div className="spark-choice-options">
                                {group.options.map(([value, text]) => (
                                  <button
                                    key={value}
                                    type="button"
                                    role="radio"
                                    aria-checked={creationChoices[group.key] === value}
                                    data-testid={`spark-choice-${group.key}-${value}`}
                                    className={`spark-choice ${creationChoices[group.key] === value ? 'active' : ''}`}
                                    disabled={creatingGame || off}
                                    onClick={() => setSparkChoices(prev => ({ ...prev, [group.key]: value }))}
                                  >
                                    {off && value === 'auto' ? '模型动作' : text}
                                  </button>
                                ))}
                                {group.key === 'dimension' &&
                                  sparkChoices.dimension === 'auto' &&
                                  newSparkBrief.trim() && (
                                    <span
                                      className="spark-choice-dimension"
                                      data-testid="spark-dimension-hint"
                                      aria-live="polite"
                                    >
                                      按描述选择 {sparkIs3d ? '3D' : '2D'}
                                    </span>
                                  )}
                                {group.key === 'animation' && (
                                  <span
                                    id="spark-animation-hint"
                                    className="spark-choice-hint"
                                    data-testid="spark-animation-hint"
                                    aria-live="polite"
                                  >
                                    {animationHint}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {sparkIs3d && byokStatus && !byokStatus.modelService && (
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
                            Agent 可直接用代码建模，按主体造型设计曲面、材质和动作。需要外部建模服务时可另行设置。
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
                              {f.name}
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
                          {sparkError}
                        </div>
                      )}

                      {creatingGame && (
                        <BuildView
                          testId="spark-progress-banner"
                          build={buildById(pendingBuilds.create?.id)}
                          startedAt={pendingBuilds.create?.startedAt}
                          now={clockNow}
                          fallback="正在读取你的描述和参考素材…"
                          hint={`${createTiming}可以关掉这个窗口，构建会继续，顶栏会显示它的进度；写好后会自动打开新游戏。`}
                          onStop={requestStop}
                          onWatch={watchCreation}
                          modelName={modelName}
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
                          添加参考图 / 短视频（可选）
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

                        {sparkStage === 'form' && (
                          <button
                            type="button"
                            className="btn-outline"
                            data-testid="spark-options"
                            onClick={() => setSparkStage('choose')}
                            disabled={creatingGame || !newSparkBrief.trim()}
                          >
                            更多方式
                          </button>
                        )}
                        <button
                          type="submit"
                          data-testid="new-spark-submit"
                          className="btn-primary"
                          disabled={creatingGame || !newSparkBrief.trim() || sparkStage === 'choose'}
                          style={{ padding: '8px 18px' }}
                        >
                          {creatingGame ? '正在制作…' : sparkChoices.build === 'whole' ? '生成完整游戏' : '先做可玩版'}
                        </button>
                      </div>

                      {sparkStage === 'form' && !creatingGame && (
                        <div data-testid="first-play-timing" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {createTiming}
                        </div>
                      )}
                      {sparkStage === 'choose' && !creatingGame && (
                        <div className="spark-modes" data-testid="spark-modes" role="group" aria-label="生成方式">
                          <button
                            type="button"
                            className="spark-mode"
                            data-testid="spark-mode-quick"
                            onClick={() => void handleCreateFromSpark()}
                          >
                            <strong>一键生成</strong>
                            <span data-testid="spark-timing">{createTiming}</span>
                          </button>
                          <button
                            type="button"
                            className="spark-mode"
                            data-testid="spark-mode-guided"
                            onClick={() => void startGuidedCreation()}
                          >
                            <strong>分步选择</strong>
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
                      <code>.exml</code>，迁入原版贴图并在当前项目的引擎上试玩。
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
                        {migrating ? '迁移中…' : '导入目录'}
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
                          一键体验：《雷霆星翼》Egret 5.2 样板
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
                          一键体验：《黄金星钩》EUI 样板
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
        <div className="modal-backdrop" onClick={closeQuickSpark}>
          <div className="modal-card" style={{ width: 'min(540px, 100%)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>记下灵感</h2>
              <button type="button" onClick={closeQuickSpark}>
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
                  试玩 {capturedMoment.snapshot.time}s ·{' '}
                  {capturedMoment.replay
                    ? '保存画面和操作，最近 4 段操作仅保留在本机'
                    : '保存画面，当前没有可复看的操作'}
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
                <button type="button" onClick={closeQuickSpark}>
                  关闭
                </button>
                <button type="submit" data-testid="quick-spark-save" className="btn-spark">
                  封存进灵感盒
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
                  已封存的灵感胶囊（共 {(bundle?.sparks || []).length} 条）
                  {bundle.sparks.some((s: SparkEntry) => s.replay) && (
                    <button type="button" onClick={clearReplays}>
                      清除回放
                    </button>
                  )}
                </span>
                {(bundle?.sparks || []).map((sp: SparkEntry) => (
                  <div
                    key={sp.id}
                    className="spark-item"
                    style={sp.status === 'adopted' ? { opacity: 0.65, borderColor: 'rgba(52,211,153,0.4)' } : undefined}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <span style={{ fontSize: 10.5, color: 'var(--gold-text)', marginRight: 6 }}>
                          [{sp.revision ? 'r' + sp.revision + ' · ' : ''}
                          {sp.scene}]
                        </span>
                        <span>{sp.text}</span>
                      </div>
                      {sp.snapshotDataUrl && (
                        <img className="spark-thumb" src={sp.snapshotDataUrl} alt="保存时的画面" loading="lazy" />
                      )}
                      {sp.replay && (
                        <button
                          className="btn-outline"
                          type="button"
                          data-testid="spark-replay"
                          disabled={!!stageDraft}
                          onClick={() => {
                            closeQuickSpark();
                            replayMoment(sp.replay);
                          }}
                        >
                          复看操作
                        </button>
                      )}
                      {sp.status === 'adopted' ? (
                        <span style={{ fontSize: 10.5, color: '#34d399', whiteSpace: 'nowrap' }}>已融入</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-outline"
                          style={{ padding: '3px 9px', fontSize: 11, whiteSpace: 'nowrap' }}
                          disabled={projectBusy}
                          onClick={() => {
                            closeQuickSpark();
                            setDockTab('chat');
                            void handleSendIterate(`实现灵感胶囊中的想法：${sp.text}`, sp.id);
                          }}
                        >
                          融入游戏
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
              <h2>AI 模型中心</h2>
              <button type="button" aria-label="关闭" onClick={() => setByokModal(false)}>
                ✕
              </button>
            </div>

            <ServicesCard rows={byokStatus?.services} title="现在的情况" testId="ai-services" />

            {(() => {
              // The main model as Wing has it saved: set and tested, set and failing, or not set. Not set is a warning
              // only when no local agent writes games.
              const main = byokStatus?.mainModel;
              if (!main) return null;
              const localWriter = (byokStatus?.gameWriters || []).some((writer: any) => writer.kind === 'local-cli');
              const tone =
                main.checked?.ok === false || (!main.configured && !main.offline && !localWriter)
                  ? 'warn'
                  : main.checked?.ok
                    ? 'ok'
                    : '';
              return (
                <div className={`main-model-status ${tone}`} data-testid="main-model-status">
                  {main.configured ? (
                    <>
                      主模型：<strong>{main.name}</strong>
                      {main.textModel ? `（${main.textModel}）` : ''}
                      {main.checked
                        ? main.checked.ok
                          ? ` · ${checkedWhen(main.checked.at)} 测试通过，已保存`
                          : ` · ${checkedWhen(main.checked.at)} 测试没有通过：${main.checked.message}`
                        : ' · 还没有测试过：在它的卡片上点「测试连接」'}
                    </>
                  ) : main.offline ? (
                    '主模型：没有使用（已选择离线模板）'
                  ) : localWriter ? (
                    '主模型（可选）：还没有设置。本机 AI 失败时由它接手写游戏；填入密钥后点「测试连接」，通过就会保存。'
                  ) : (
                    '主模型：还没有设置。没有本机 AI 时，需要一个大模型的 API 密钥才能写游戏；填入后点「测试连接」，通过就会保存。'
                  )}
                </div>
              );
            })()}

            {/* Which AI writes the games, and where the other services are set */}
            <div
              className="segmented"
              style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}
              role="tablist"
              aria-label="设置哪一部分"
            >
              <button
                type="button"
                data-testid="mode-local-cli"
                className={byokDraft.byokMode === 'local-cli-hub' ? 'active' : ''}
                onClick={() =>
                  setByokDraft({
                    ...byokDraft,
                    byokMode: 'local-cli-hub',
                    preferredBrain: byokDraft.preferredBrain === 'auto' ? 'auto' : 'local-cli'
                  })
                }
              >
                本机 AI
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
                主模型 API
              </button>
              <button
                type="button"
                data-testid="mode-specialist-matrix"
                className={byokDraft.byokMode === 'specialist-matrix' ? 'active' : ''}
                onClick={() => setByokDraft({ ...byokDraft, byokMode: 'specialist-matrix' })}
              >
                各项生成服务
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
                    {c.name.replace(' CLI', '')}：{c.ready ? '已安装' : '未安装'}
                  </span>
                ))}
              <span className="telemetry-pill">
                MCP 地址：<code>{mcpEndpoint}</code>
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
                          <strong style={{ fontSize: 13.5 }}>{spec.name}</strong>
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
                              ? `${pStatus.maskedKey}`
                              : pStatus.cliDetected
                                ? '本机 CLI 就绪'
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
                          {ping?.loading ? '测试中…' : '测试连接'}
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
                          {plainText(ping.message)}
                        </div>
                      ) : (
                        pStatus.checked &&
                        !pDraft.clearKey && (
                          <div
                            className={`ping-banner ${pStatus.checked.ok ? 'ok' : 'err'}`}
                            data-testid={`checked-${spec.id}`}
                          >
                            {pStatus.checked.ok
                              ? `${checkedWhen(pStatus.checked.at)} 测试通过`
                              : `${checkedWhen(pStatus.checked.at)} 测试没有通过：${pStatus.checked.message}`}
                          </div>
                        )
                      )}

                      {renderModelSelector(spec.id, 'textModel', '主力代码与多模态模型', spec.textModels)}
                      {renderModelSelector(
                        spec.id,
                        'imageModel',
                        '同账号附带 2D 生图模型 (无需另配)',
                        spec.imageModels
                      )}
                      {renderModelSelector(spec.id, 'model3d', '3D 建模模型', spec.model3dList)}
                      {renderModelSelector(spec.id, 'audioModel', '音效/语音/配乐模型', spec.audioModels)}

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
                          {isBaseOpen ? '收起网关地址' : '自定义 Base URL / 兼容代理中转站'}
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
                          <strong>这台电脑上找到 {readyCount} 个本机 AI。</strong>
                          默认按顺序选用已安装的；也可以只用其中一个。没有安装的可以用
                          <code>npm install -g</code> 一键安装。
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            data-testid="btn-cli-auto"
                            className={byokDraft.preferredCli === 'auto' ? 'btn-outline active' : ''}
                            style={{ padding: '4px 10px', fontSize: 11.5 }}
                            onClick={() =>
                              setByokDraft({ ...byokDraft, preferredBrain: 'local-cli', preferredCli: 'auto' })
                            }
                          >
                            按顺序自动选用
                          </button>
                          <button
                            type="button"
                            data-testid="btn-rescan-cli"
                            style={{ padding: '4px 10px', fontSize: 11.5 }}
                            onClick={() => void handleRescanLocalClis()}
                          >
                            重新扫描本机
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
                        <label>
                          <input
                            type="checkbox"
                            data-testid="studio-fresh-sessions"
                            checked={byokDraft.studioFreshSessions === true}
                            disabled={byokDraft.studioOn === false}
                            onChange={e => setByokDraft({ ...byokDraft, studioFreshSessions: e.target.checked })}
                          />
                          分段会话：Codex 和 Claude Code 每一步都开新会话，靠游戏里的开发日志（.wing/journal.md）交接
                        </label>
                        {/* Unattended builds: how long a build may go without a sign of life, and Codex's sandbox. */}
                        <label>
                          卡住判定
                          <select
                            data-testid="studio-stall-minutes"
                            value={byokDraft.studioStallMinutes ?? 20}
                            disabled={byokDraft.studioOn === false}
                            onChange={e => setByokDraft({ ...byokDraft, studioStallMinutes: Number(e.target.value) })}
                          >
                            {[10, 20, 30, 60, 0].map(minutes => (
                              <option key={minutes} value={minutes}>
                                {minutes ? `${minutes} 分钟没有任何动静` : '不检测'}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label title="只在 Windows 上起作用：Wing 启动的每个 codex exec 都带上这个沙箱模式">
                          Codex 沙箱模式
                          <select
                            data-testid="codex-sandbox-mode"
                            value={byokDraft.codexSandbox || 'auto'}
                            onChange={e => setByokDraft({ ...byokDraft, codexSandbox: e.target.value })}
                          >
                            <option value="auto">自动（按 Codex 自己的设置）</option>
                            <option value="unelevated">unelevated：不提权，隔离较弱，不用单独的沙箱账户和防火墙</option>
                            <option value="elevated">elevated：提权，隔离更强，需要 Codex 能完成沙箱设置</option>
                          </select>
                        </label>
                        {/* A reviewer reads the design, plan, tables, tests and store page against the code. */}
                        <label>
                          一致性检查
                          <select
                            data-testid="studio-consistency-review"
                            value={byokDraft.studioConsistencyReview ?? 'whole'}
                            disabled={byokDraft.studioOn === false}
                            onChange={e => setByokDraft({ ...byokDraft, studioConsistencyReview: e.target.value })}
                          >
                            <option value="whole">整个游戏搭完后</option>
                            <option value="all">整个游戏搭完后，以及补完最后一步的修改后</option>
                            <option value="off">不检查</option>
                          </select>
                        </label>
                        {/* The model and effort of each phase: planning thinks hardest, a fix least. */}
                        {(['codex', 'claude'] as const).map(kind => {
                          const agent = byokStatus?.studio?.agents?.[kind];
                          if (!agent) return null;
                          const own = kind === 'codex' ? 'Codex' : 'Claude Code';
                          const choices = { ...(agent.automatic ?? agent.choices), ...byokDraft.studioAgents?.[kind] };
                          return (
                            <div key={kind} className="studio-agent-models" data-testid={`studio-models-${kind}`}>
                              <span>{own} 的模型与思考强度</span>
                              {kind === 'codex' && (
                                <small data-testid="codex-effort-help">
                                  自动模式会在模型支持时为创意规划、首个可玩版本、独立建模和看图评审选用极限强度。手动指定的阶段强度优先。独立建模沿用「搭建」参数，使用临时只读会话。Codex
                                  不读取个人配置，留空使用命令行默认值。高强度可能更慢、消耗更多额度。保存后对后续任务生效。
                                  <button
                                    type="button"
                                    className="btn-outline"
                                    data-testid="codex-align-effort"
                                    disabled={byokDraft.studioOn === false || !choices.build}
                                    onClick={() =>
                                      setByokDraft({
                                        ...byokDraft,
                                        studioAgents: {
                                          ...byokDraft.studioAgents,
                                          codex: {
                                            ...byokDraft.studioAgents?.codex,
                                            fix: { ...choices.build },
                                            review: { ...choices.build }
                                          }
                                        }
                                      })
                                    }
                                  >
                                    修改与评审沿用搭建的模型和强度
                                  </button>
                                </small>
                              )}
                              {(['plan', 'build', 'fix', 'review'] as const).map(phase => {
                                const choice = choices[phase] ?? {};
                                const supported = (slug: string) => {
                                  const list = agent.models?.find((item: any) => item.slug === slug)?.efforts;
                                  return (agent.efforts || []).filter(
                                    (level: string) => !list?.length || list.includes(level)
                                  );
                                };
                                const choose = (patch: { model?: string; effort?: string }) =>
                                  setByokDraft({
                                    ...byokDraft,
                                    studioAgents: {
                                      ...byokDraft.studioAgents,
                                      [kind]: {
                                        ...byokDraft.studioAgents?.[kind],
                                        [phase]: { ...choice, ...patch }
                                      }
                                    }
                                  });
                                return (
                                  <label key={phase}>
                                    {{ plan: '规划', build: '搭建', fix: '修改', review: '评审' }[phase]}
                                    <select
                                      data-testid={`studio-model-${kind}-${phase}`}
                                      value={choice.model ?? ''}
                                      disabled={phase !== 'build' && byokDraft.studioOn === false}
                                      onChange={e => {
                                        const model = e.target.value;
                                        choose({
                                          model,
                                          effort: supported(model).includes(choice.effort) ? choice.effort : ''
                                        });
                                      }}
                                    >
                                      <option value="">
                                        {kind === 'codex' && phase === 'build'
                                          ? '命令行默认模型'
                                          : '跟随 ' + own + ' 自己的设置'}
                                      </option>
                                      {(agent.models || []).map((model: any) => (
                                        <option key={model.slug} value={model.slug} title={model.description}>
                                          {model.name}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      data-testid={`studio-effort-${kind}-${phase}`}
                                      value={byokDraft.studioAgents?.[kind]?.[phase] ? (choice.effort ?? '') : 'auto'}
                                      disabled={phase !== 'build' && byokDraft.studioOn === false}
                                      onChange={e => {
                                        if (e.target.value !== 'auto') return choose({ effort: e.target.value });
                                        const remaining = { ...byokDraft.studioAgents?.[kind] };
                                        delete remaining[phase];
                                        setByokDraft({
                                          ...byokDraft,
                                          studioAgents: { ...byokDraft.studioAgents, [kind]: remaining }
                                        });
                                      }}
                                    >
                                      <option value="auto">
                                        自动匹配 · {agent.automatic?.[phase]?.effort || '随模型'}
                                      </option>
                                      <option value="">默认思考强度</option>
                                      {supported(choice.model).map((effort: string) => (
                                        <option key={effort} value={effort}>
                                          思考强度 {EFFORT_NAMES[effort] ?? effort}
                                          {kind === 'codex' ? ' · ' + effort : ''}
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
                                <strong style={{ fontSize: 13.5 }}>{cli.name}</strong>
                                <span
                                  style={{ fontSize: 11, color: isReady ? '#34d399' : '#94a3b8', whiteSpace: 'nowrap' }}
                                >
                                  {isSelected ? '正在使用' : isReady ? '已安装' : '未安装'}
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
                                      className={isSelected ? 'btn-outline active' : ''}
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
                                      {isSelected ? '只用它（已选）' : '只用它'}
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`btn-ping-cli-${cli.id}`}
                                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                                      disabled={act?.pinging || act?.installing}
                                      onClick={() => void handlePingLocalCli(cli.id)}
                                    >
                                      {act?.pinging ? '测试中…' : '测试'}
                                    </button>
                                  </>
                                ) : (
                                  cli.npmPackage && (
                                    <button
                                      type="button"
                                      data-testid={`btn-install-cli-${cli.id}`}
                                      style={{ padding: '5px 12px', fontSize: 12 }}
                                      disabled={act?.installing}
                                      onClick={() => void handleInstallLocalCli(cli.id, cli.name)}
                                    >
                                      {act?.installing ? '正在安装…' : `安装（${cli.npmPackage}）`}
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
                                    {pathOpen ? '收起路径' : '指定路径'}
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
                                  {plainText(act.message)}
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
                      <p className="ai-center-note">
                        主模型是一个大模型的 API 密钥。本机有 Codex 或 Claude Code
                        时，游戏由它们在工作室里搭建，主模型只是备用：本机 AI
                        失败时接手写游戏，单独重新生成图片、模型和音效时编写它们。图片、3D
                        模型、配音和音乐要真正画出、做出，需要在「各项生成服务」里设置对应的服务。
                      </p>

                      {/* Step 1: Pick the main model */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                          选择一个你有密钥的大模型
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
                                {s.name.split('·')[0].trim()}
                                {isReady ? '（已设置）' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Step 2: The card of the model picked */}
                      {byokDraft.preferredBrain === 'local-cli' ? (
                        <div className="provider-box configured">
                          <strong>只用本机 AI</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            游戏只由这台电脑上已登录的 Codex、Claude Code 等本机 AI 编写，不调用任何模型 API。
                          </div>
                        </div>
                      ) : (
                        focusedSpec && renderProviderBox(focusedSpec)
                      )}

                      {/* Step 3: What the main model does */}
                      {focusedSpec && byokDraft.preferredBrain !== 'local-cli' && (
                        <div className="routing-matrix">
                          <div className="routing-cell">
                            <label>写游戏与改游戏</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              没有本机 AI，或本机 AI 失败时，由 {focusedSpec.name} 编写和修改游戏代码。
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label>图片</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {hasNativeImage
                                ? `同一个密钥也能用 ${focusedSpec.name} 的生图模型画角色和道具图片。`
                                : `${focusedSpec.name} 没有生图模型：重新生成的图片是它写出的矢量图形，要画出真正的图片需要设置生图服务。`}
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label>3D 模型</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              工作室可制作带曲面和动作的代码模型。在美术面板选「Agent 建模」可生成静态
                              GLB，旋转查看后再应用。需要自动绑骨骼时可选择外部服务。
                            </span>
                          </div>
                          <div className="routing-cell">
                            <label>音乐、音效与配音</label>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              没有音频服务时，音乐和音效由内置合成器生成，台词不配音；要作曲和配音，设置 ElevenLabs 或
                              MiniMax。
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
                        <label>代码与多模态理解大脑路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-brain"
                          value={byokDraft.preferredBrain}
                          onChange={e => setByokDraft({ ...byokDraft, preferredBrain: e.target.value })}
                        >
                          <option value="auto">自动优选 (本机 CLI → 已配云端 API → 内置合成)</option>
                          <option value="local-cli">本机 CLI 优先 (按下方指定 CLI 调用)</option>
                          <option value="gemini">Google Gemini</option>
                          <option value="claude">Anthropic Claude</option>
                          <option value="openai">OpenAI (GPT-5 / GPT-4.1 / o3)</option>
                          <option value="deepseek">DeepSeek 深度求索 (V3 / R1)</option>
                          <option value="qwen">阿里百炼 · 通义千问 Qwen</option>
                          <option value="doubao">字节火山方舟 · 豆包 Seed</option>
                          <option value="builtin-synth">只用离线模板（不调用 AI）</option>
                        </select>
                        {(byokDraft.preferredBrain === 'auto' || byokDraft.preferredBrain === 'local-cli') && (
                          <select
                            className="field-select"
                            style={{ marginTop: 4 }}
                            data-testid="route-preferred-cli"
                            value={byokDraft.preferredCli || 'auto'}
                            onChange={e => setByokDraft({ ...byokDraft, preferredCli: e.target.value })}
                          >
                            <option value="auto">本机 CLI：自动顺位选用已安装项</option>
                            {(byokStatus?.cliCatalog || []).map((c: any) => (
                              <option key={c.id} value={c.id}>
                                固定指定：{c.name} {c.ready ? '(已安装)' : '(未安装)'}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="routing-cell">
                        <label>2D 游戏原画与透明精灵路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-image"
                          value={byokDraft.preferredImageProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferredImageProvider: e.target.value })}
                        >
                          <option value="auto">自动：有生图服务时用它，否则画矢量图</option>
                          <option value="openai">OpenAI (gpt-image 2.5 透明贴图 / 2.6)</option>
                          <option value="gemini">Google Gemini (Nano Banana 2.1)</option>
                          <option value="fal">FAL.ai (Recraft V4.1 / FLUX.2)</option>
                          <option value="doubao">字节即梦 Seedream 5.5</option>
                          <option value="qwen">阿里通义万相 2.7</option>
                          <option value="procedural-hd">仅用内置高精矢量绘师</option>
                        </select>
                      </div>

                      <div className="routing-cell">
                        <label>3D 游戏资产建模路由 (GLB)</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-3d"
                          value={byokDraft.preferred3dProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferred3dProvider: e.target.value })}
                        >
                          <option value="auto">自动优选（已配置的 3D 服务优先，其次用 Agent 建模）</option>
                          <option value="agent">Agent 建模（导播台写代码，美术面板生成静态模型）</option>
                          <option value="tripo">Tripo 3D (v3.1，可绑骨骼配动作)</option>
                          <option value="hunyuan3d">腾讯混元生3D (极速版 / 专业版 3.1)</option>
                          <option value="meshy">Meshy AI (最新模型，可绑骨骼配动作)</option>
                          <option value="rodin">Hyper3D Rodin (Gen-2.5)</option>
                          <option value="tripo-cli">
                            {`Tripo CLI (本机登录的 tripo 命令，照游戏草模出精模${
                              byokStatus?.modelClis?.['tripo-cli'] ? '' : '，未安装'
                            })`}
                          </option>
                          <option value="meshy-cli">
                            {`Meshy CLI (本机登录的 meshy 命令，照游戏草模出精模${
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
                        <label>游戏音效 SFX 与配音配乐路由</label>
                        <select
                          className="field-select"
                          data-testid="route-preferred-audio"
                          value={byokDraft.preferredAudioProvider}
                          onChange={e => setByokDraft({ ...byokDraft, preferredAudioProvider: e.target.value })}
                        >
                          <option value="auto">自动优选 (有音频Key用云端，否则主模型多轨合成 .wav)</option>
                          <option value="elevenlabs">ElevenLabs (Sound Effects v3 / 配音 / Music 配乐)</option>
                          <option value="minimax">MiniMax (海螺 Speech 2.8 配音)</option>
                          <option value="procedural-wav">仅用内置 44.1kHz 声学合成器</option>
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
                        代码与多模态大脑 (6)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'image' ? 'active' : ''}`}
                        onClick={() => setByokFilter('image')}
                      >
                        2D 原画与透明精灵 (5)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'model3d' ? 'active' : ''}`}
                        onClick={() => setByokFilter('model3d')}
                      >
                        3D 资产建模 (4)
                      </button>
                      <button
                        type="button"
                        className={`byok-filter-btn ${byokFilter === 'audio' ? 'active' : ''}`}
                        onClick={() => setByokFilter('audio')}
                      >
                        音效与配音配乐 (2)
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
                    保存模型设置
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
              <h2>源码 · 《{bundle?.project?.title}》</h2>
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
                本地工程路径（可直接用 Cursor / VS Code 打开，自带 <code>types/egret7-wing.d.ts</code> 类型补全）：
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
                    一键拆分为多模块 TS 架构 (scenes / entities / ui / systems)
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-save-module"
                  className="btn-primary"
                  disabled={savingModule}
                  onClick={() => void handleSaveModuleFile()}
                >
                  {savingModule ? '正在检查并保存…' : '保存（检查语法后重新加载舞台）'}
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
                      startModule(sf, bundle.project.projectKey);
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
              <h2>发布与测试 · {bundle?.project?.title}</h2>
              <button type="button" aria-label="关闭发布与测试" onClick={() => setPublishModal(false)}>
                ✕
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              导出的包里包含你在舞台上摆放的内容和界面（<code>layout.json</code>）、数值配表（<code>tables.json</code>
              ）和锁定的参数。
            </div>

            <MobileExport
              key={'mobile-' + activeId}
              revision={releaseSaved}
              project={activeId}
              desktop={desktopStatus?.isDesktopShell === true}
            />
            <div className="mobile-row publish-more">
              <span>其他导出</span>
              <div className="mobile-actions">
                <a
                  data-testid="btn-export-playable"
                  href={`/api/projects/${encodeURIComponent(activeId)}/export/playable.html`}
                  download={`${activeId}-playable.html`}
                  title="单文件试玩广告，包含游戏、配表、布局和商店跳转"
                >
                  试玩 HTML
                </a>
                <a
                  data-testid="btn-export-source"
                  href={`/api/projects/${encodeURIComponent(activeId)}/export/source.zip`}
                  download={`${activeId}-egret7-source.zip`}
                  title="包含模块代码、项目资源、配表、布局和开发指南"
                >
                  工程源码 ZIP
                </a>
              </div>
            </div>

            <WechatTestPanel
              key={JSON.stringify([activeId, releaseSaved])}
              project={activeId}
              origin={previewOrigin}
              portrait={bundle?.project?.aspect === '9:16'}
            />

            <details className="publish-release-drawer" data-testid="release-drawer">
              <summary className="publish-release-summary">
                <strong>商店上架信息、AppID 与玩家数据</strong>
                <span>导出时自动带入图标、名称与平台编号 · 点击展开编辑</span>
              </summary>
              <ReleasePanel
                projectId={activeId}
                notify={notify}
                onSaved={data => {
                  setReleaseSaved(value => value + 1);
                  syncAutoFork(data);
                }}
              />
            </details>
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
              <h2>导入白鹭 5 项目</h2>
              <button type="button" onClick={() => setMigrateModal(false)}>
                ✕
              </button>
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              自动扫描经典白鹭 5.x 项目的 <code>egretProperties.json</code>、<code>src/**/*.ts</code> 与{' '}
              <code>resource/**/*.exml</code> 皮肤，提取原版美术贴图与手感常量，剥离废弃 <code>EUI / RES</code>{' '}
              旧管线，直接合成为 <strong>白鹭引擎 7</strong> 深度可玩重制舞台，并生成完整迁移审计报告写入{' '}
              <code>bible.md</code>。
            </div>

            <div className="section-card" style={{ gap: 9 }}>
              <strong style={{ fontSize: 12.5, color: 'var(--accent-text)' }}>
                方式一：选择或填写本机白鹭 5 老项目文件夹直接导入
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
                  {pickingFolder === 'migrate' ? '等待选择…' : '系统浏览…'}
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
                  {migrating ? '正在扫描迁移…' : '扫描目录并迁移上台'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 12.5, color: 'var(--gold-text)' }}>
                方式二：手头暂无老工程目录？一键体验内置真实白鹭 5.2 老工程样板升维重制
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
                      样板 A：《雷霆星翼》Egret 5.2.33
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
                      样板 B：《黄金星钩》Egret 5.2 + EUI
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
        <ProjectHub
          catalog={
            workspaceCatalog as { userWorkspaceRoot: string; userProjects: HubProject[]; templates: HubProject[] }
          }
          activeId={activeId}
          running={builds.running}
          services={byokStatus?.services}
          firstRun={firstRun}
          onClose={
            activeId
              ? () => {
                  setProjectHubOpen(false);
                  setFirstRun(false);
                }
              : null
          }
          onNewGame={() => {
            setCreateModalTab('spark');
            setNewSparkModal(true);
          }}
          onOpenProject={openProjectFromPanel}
          onFork={(id, title) => void handleForkProject(id, title)}
          onRename={renameProject}
          onReveal={diskPath => void handleRevealInExplorer(diskPath)}
          onDelete={confirmDeleteProject}
          onOpenAi={openAiCenter}
          onSaveRoot={saveWorkspaceRoot}
          onOpenExternal={openExternalFolder}
          pickFolder={pickFolder}
          pickingFolder={pickingFolder}
          onCatalog={data => {
            if (data.workspace) setWorkspaceCatalog(data.workspace);
            if (data.projects) setProjects(data.projects);
          }}
          confirm={setConfirmRequest}
          notify={notify}
          onOpenQueue={() => setQueueOpen(true)}
          refreshKey={healthKey}
        />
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
              <h2>桌面客户端与更新</h2>
              <button type="button" onClick={() => setDesktopModal(false)}>
                ✕
              </button>
            </div>

            {/* Section 1: Standalone Windows installer and desktop build configurations */}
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
                    <strong style={{ fontSize: 14, color: 'var(--emerald-ok)' }}>独立桌面安装包（Windows x64）</strong>
                    <span
                      className="cap-badge"
                      style={{ borderColor: 'rgba(52,211,153,0.45)', color: 'var(--emerald-ok)' }}
                    >
                      {desktopStatus?.appVersion ? 'v' + desktopStatus.appVersion : 'Egret Wing'}
                    </span>
                    {desktopStatus?.runningFromOtaSlot && (
                      <span
                        className="cap-badge"
                        style={{ borderColor: 'rgba(101,220,209,0.45)', color: 'var(--accent-text)' }}
                      >
                        已从更新目录启动（原始安装 v{desktopStatus.baseVersion}）
                      </span>
                    )}
                    {!desktopStatus?.runningFromOtaSlot && desktopStatus?.pendingRestart && (
                      <span
                        className="cap-badge"
                        style={{ borderColor: 'rgba(251,191,36,0.45)', color: 'var(--gold-text)' }}
                      >
                        新版本槽位已就绪（重启生效）
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    无需目标电脑安装 Node.js 或敲任何命令行——内置便携运行时、白鹭 {bundledVersion}
                    引擎、系统托盘驻留、原生文件对话框与崩溃自动重启守护，策划、独立美术与高校学生双击即装即用。
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {desktopStatus?.artifacts?.windowsSetupExe && (
                    <button
                      type="button"
                      data-testid="btn-reveal-installer"
                      style={{ whiteSpace: 'nowrap', padding: '8px 14px' }}
                      onClick={() => void handleRevealInExplorer(desktopStatus.artifacts.windowsSetupExe)}
                    >
                      定位 Windows 安装包 ({desktopStatus.artifacts.windowsSetupSizeMb} MB)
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
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>Windows 单文件安装器</div>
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
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>Tauri v2 跨平台原生壳</div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                    {desktopStatus?.artifacts?.tauriConfigured ? '已配置 Windows 和 macOS 构建目标' : '未配置'}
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
                  <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>Electron 桌面分发配置</div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
                    {desktopStatus?.artifacts?.electronConfigured ? '已就绪 · electron-builder 双端清单完备' : '未配置'}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Sidecar Crash Auto-Guardian & Global Shortcuts */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="section-card" style={{ gap: 6 }}>
                <strong style={{ fontSize: 13, color: 'var(--text-main)' }}>崩溃自动守护与运行遥测</strong>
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
                    便携引擎版本：
                    <code>
                      Egret {bundledVersion} · Node {desktopStatus?.nodeVersion || ''}
                    </code>
                  </div>
                </div>
              </div>

              <div className="section-card" style={{ gap: 6 }}>
                <strong style={{ fontSize: 13, color: 'var(--text-main)' }}>窗口与全局快捷键矩阵</strong>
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
                    disabled={otaBusy}
                    onChange={e => {
                      setOtaChannel(e.target.value as 'stable' | 'beta');
                      setOtaCheckState(null);
                    }}
                  >
                    <option value="stable">Stable 正式版</option>
                    <option value="beta">Beta 先锋版</option>
                  </select>
                  <button
                    type="button"
                    data-testid="btn-check-ota"
                    className="btn-primary"
                    disabled={otaBusy}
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
                    回滚到上一版本
                  </button>
                </div>
              </div>
              {!otaWritesEnabled && (
                <p id="ota-write-status" style={{ margin: 0, fontSize: 12 }}>
                  {desktopStatus?.ota?.writeDisabledReason || '当前服务仅可检查版本，应用更新和回滚已禁用。'}
                </p>
              )}
              {desktopStatus?.ota?.lastAutoRollback?.reason && (
                <div
                  data-testid="ota-auto-rollback-notice"
                  style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    fontSize: 11.5,
                    background: 'rgba(251, 191, 36, 0.12)',
                    border: '1px solid rgba(251, 191, 36, 0.42)',
                    color: 'var(--gold-text)'
                  }}
                >
                  启动自愈回滚保护已生效：{desktopStatus.ota.lastAutoRollback.reason}
                </div>
              )}
              {otaProgress && (
                <div
                  data-testid="ota-progress-bar"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 11.5
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-text)' }}>
                    <span>{otaProgress.detail}</span>
                    <span>{otaProgress.percent}%</span>
                  </div>
                  <div
                    style={{
                      height: 5,
                      borderRadius: 999,
                      background: 'rgba(255,255,255,0.08)',
                      overflow: 'hidden'
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.max(4, Math.min(100, otaProgress.percent))}%`,
                        height: '100%',
                        background: 'var(--emerald-ok)',
                        transition: 'width 180ms ease'
                      }}
                    />
                  </div>
                </div>
              )}
              {otaCheckState?.error && <p role="alert">{otaCheckState.error}</p>}

              <input
                type="text"
                className="field-input"
                style={{ fontSize: 11.5, padding: '6px 9px', fontFamily: 'ui-monospace, monospace' }}
                value={otaFeedDraft ?? desktopStatus?.ota?.updateFeedUrl ?? ''}
                disabled={otaBusy}
                onChange={e => {
                  setOtaFeedDraft(e.target.value);
                  setOtaCheckState(null);
                }}
                placeholder="更新源地址（留空使用默认源）"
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
                        ? `发现可用新版本 v${otaCheckState.info.latestVersion}（当前 v${otaCheckState.info.currentVersion}）`
                        : `当前版本 v${otaCheckState.info.currentVersion} 已是最新`}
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

      {buildsOpen && (
        <div className="modal-backdrop" onClick={() => setBuildsOpen(false)}>
          <div
            className="modal-card"
            data-testid="builds-modal"
            style={{ width: 'min(760px, 100%)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>构建</h2>
              <button type="button" aria-label="关闭" onClick={() => setBuildsOpen(false)}>
                ✕
              </button>
            </div>
            <p className="modal-intro">构建在 Wing 里进行，关掉或刷新页面不会中断；关闭 Wing 会中断正在进行的构建。</p>
            <BuildsList
              builds={builds}
              now={clockNow}
              onStop={requestStop}
              onWatch={build => {
                leaveEditor(() => {
                  if (inRetro) setUiMode('simple');
                  showDraft(build);
                  setBuildsOpen(false);
                  setProjectHubOpen(false);
                });
              }}
              onAsk={(picture, projectId) => {
                leaveEditor(() => {
                  if (inRetro) setUiMode('pro');
                  setBuildsOpen(false);
                  void askAboutPicture(picture, projectId);
                });
              }}
              onOpenProject={openProjectFromPanel}
              projectTitle={id => projects.find(p => p.id === id)?.title ?? null}
              modelName={modelName}
            />
          </div>
        </div>
      )}

      {queueOpen && (
        <BuildQueueView
          queue={buildQueue.queue}
          now={clockNow}
          onClose={() => setQueueOpen(false)}
          onOpenProject={openProjectFromPanel}
          onShowDetails={() => {
            setQueueOpen(false);
            setBuildsOpen(true);
          }}
          filmOf={id => buildById(id)?.film ?? null}
        />
      )}

      <BuildNotices
        notices={buildQueue.notices}
        onDismiss={buildQueue.dismiss}
        onOpenProject={openProjectFromPanel}
        onOpenQueue={() => setQueueOpen(true)}
      />

      <ConfirmDialog request={confirmRequest} onClose={closeConfirm} />

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
