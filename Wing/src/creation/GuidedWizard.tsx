// SPDX-License-Identifier: Apache-2.0
import { useState, useEffect } from 'react';
import { fileToAttachment } from '../workbench/documents';

/** What the creator picks for a new game; `auto` leaves it to the description. */
export interface SparkChoices {
  dimension: 'auto' | '2d' | '3d';
  orientation: 'auto' | 'landscape' | 'portrait';
  animation: 'auto' | 'static' | 'frames' | 'bones' | 'spine';
  /** The core of the game first, and the rest step by step from the co-director's desk; or the whole game at once. */
  build: 'core' | 'whole';
}

/** The picks the new-game window offers, as groups of buttons. */
export const SPARK_CHOICE_GROUPS: { key: keyof SparkChoices; label: string; options: [string, string][] }[] = [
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

export const ANIMATION_HINTS: Record<SparkChoices['animation'], string> = {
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
export interface GuidedDraft {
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

export const GUIDED_STEPS: { key: GuidedStepKey; label: string; title: string; hint: string; wait: string }[] = [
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

const GUIDED_ORDER = GUIDED_STEPS.map((step) => step.key);

/** The first step a guided creation has not settled: where the creator comes back to it. */
function firstOpenGuidedStep(draft: GuidedDraft): GuidedStepKey {
  return GUIDED_ORDER.find((step) => draft.missing.includes(step)) ?? 'build';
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
  return [...state.options, ...state.uploads].find((option) => option.id === state.picked) ?? null;
}

/**
 * A guided creation, step by step: the design document, then a pick from what the AI offers for the art style, the
 * main character, the other main characters, the core play and the music, then the game. At each step the creator may
 * write what they want changed or add pictures and have the AI offer again. `call` sends a request, showing `running`
 * while the AI works when it is given what the creator waits for.
 */
export function GuidedWizard({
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
  const step = GUIDED_STEPS.find((item) => item.key === view)!;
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
      const wait = GUIDED_STEPS.find((item) => item.key === following)!.wait;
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
        onKeyDown={(e) => {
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
                onClick={(e) => {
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
            {option.palette.map((color) => (
              <i key={color} style={{ background: color }} />
            ))}
          </span>
        )}
        {option.rules && <span>玩法：{option.rules}</span>}
        {option.controls && <span>操作：{option.controls}</span>}
        {view === 'music' &&
          (option.audioUrl ? (
            <audio controls preload="none" src={option.audioUrl} onClick={(e) => e.stopPropagation()} />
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
                onChange={(e) => setDocTitle(e.target.value)}
                aria-label="游戏名"
              />
              <textarea
                data-testid="guided-doc-text"
                className="field-textarea"
                rows={14}
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                aria-label="设定文档"
              />
              <div className="guided-cast-line">
                主角：{draft.doc.hero.name || '—'}
                {draft.doc.others.length
                  ? `；其他主要角色：${draft.doc.others.map((other) => other.name).join('、')}`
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
              {references.map((option) => (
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
                onChange={(e) => setNotes(e.target.value)}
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
                    onChange={async (e) => {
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
