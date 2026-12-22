// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GuidedUnsent, SparkChoices } from './ideas';
import { PictureButton, PicturesUnseen, PictureZoom } from './Pictures';
import type { NewGame } from './useNewGame';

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
  /** Whether an AI that reads only words offered the step, and so saw none of the pictures it goes by. */
  unseen?: boolean;
}

interface GuidedPerson {
  name: string;
  desc: string;
}

/** A guided creation as the server describes it: what is settled, what each step offers and what is still missing. */
export interface GuidedDraft {
  id: string;
  brief: string;
  choices: Partial<Pick<SparkChoices, 'dimension' | 'orientation' | 'animation'>> & {
    build: SparkChoices['build'];
    egs?: true;
  };
  doc: { title: string; text: string; hero: GuidedPerson; others: GuidedPerson[] } | null;
  docConfirmed: boolean;
  docNotes: string;
  docUnseen: boolean;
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
    wait: 'AI 正在按你选定的设定做游戏。'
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

/** The options of a step, with the creator's own pictures; the document and the game have none. */
const stateOf = (draft: GuidedDraft, step: GuidedStepKey) =>
  step === 'doc' || step === 'build' ? null : draft.steps[step];

/** The option a step has settled on, one of the creator's own pictures included. */
function guidedChosen(draft: GuidedDraft, step: GuidedOptionStep) {
  const state = draft.steps[step];
  return [...state.options, ...state.uploads].find(option => option.id === state.picked) ?? null;
}

/** The writing of a design document: edits made on another one, by its name or its text, are of a document that is gone. */
const writingOf = ({ title, text }: { title: string; text: string }) => `${title}\n${text}`;

/** The step of a guided creation the creator is on: the one they left it on, or the first that is not settled. */
export function guidedStepIn(draft: GuidedDraft, unsent: GuidedUnsent | null): GuidedStepKey {
  const open = firstOpenGuidedStep(draft);
  const left = GUIDED_ORDER.find(step => step === unsent?.view && !draft.skipped.includes(step));
  return left && GUIDED_ORDER.indexOf(left) <= GUIDED_ORDER.indexOf(open) ? left : open;
}

/**
 * What the creator has in hand on the step they are on: what they left unsent, so far as the creation still has it,
 * and else what it holds. An option offered anew since, or a document written anew, is gone.
 */
function inHand(draft: GuidedDraft, unsent: GuidedUnsent | null) {
  const view = guidedStepIn(draft, unsent);
  const state = stateOf(draft, view);
  const taken = [...(state?.options ?? []), ...(state?.uploads ?? [])].find(option => option.id === unsent?.selected);
  // The words the AI offered the step by, which are no longer to be used.
  const used = state?.notes ?? (view === 'doc' ? draft.docNotes : '');
  const kept = draft.doc ?? { title: '', text: '' };
  const { title, text } = unsent?.doc?.of === writingOf(kept) ? unsent.doc : kept;
  return {
    view,
    state,
    selected: taken?.id ?? state?.picked ?? null,
    notes: unsent?.notes[view] ?? used,
    used,
    title,
    text
  };
}

/**
 * A guided creation, step by step: the design document, then a pick from what the AI offers for the art style, the
 * main character, the other main characters, the core play and the music, then the game. At each step the creator may
 * write what they want changed or add pictures and have the AI offer again. What they have not sent is kept with the
 * idea, so the window may be closed and the page reloaded at any step.
 */
export function GuidedWizard({
  game,
  draft,
  timing,
  running
}: {
  game: NewGame;
  draft: GuidedDraft;
  /** How long the game takes to make. */
  timing: string;
  /** The AI at work, under what the creator waits for; null while it is not. */
  running: ((wait: string) => ReactNode) | null;
}) {
  const { id, unsent, failed } = game.idea!;
  const { view, state, selected, notes, used, title, text } = inHand(draft, unsent);
  // A pick is on its way to the server: a second click would go on from the next step.
  const picking = useRef(false);
  // The creator goes on with words the AI has not offered the step by: they are asked what becomes of them.
  const [asking, setAsking] = useState(false);
  // A picture the creator opened to look at closely.
  const [zoomed, setZoomed] = useState<GuidedOption | null>(null);
  const busy = running !== null;
  const step = GUIDED_STEPS.find(item => item.key === view)!;
  const pictureStep = view === 'style' || view === 'hero' || view === 'cast';
  const [anew, byWords] = view === 'doc' ? ['重写一遍', '按补充重写'] : ['换一批', '按补充重新生成'];
  const again = notes.trim() ? byWords : anew;
  const furthest = GUIDED_ORDER.indexOf(firstOpenGuidedStep(draft));
  // All below the title is replaced by another step, or by the AI at work: at the keyboard they go on from the title.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [view, busy]);

  const keep = (by: Partial<GuidedUnsent>) =>
    game.keepUnsent({ view, selected, notes: unsent?.notes ?? {}, doc: unsent?.doc ?? null, ...by });
  const write = (words: string) => {
    setAsking(false);
    keep({ notes: { ...unsent?.notes, [view]: words } });
  };
  const edit = (by: { title?: string; text?: string }) =>
    keep({ doc: { title, text, of: draft.doc ? writingOf(draft.doc) : '', ...by } });
  const show = (next: GuidedStepKey) => {
    setAsking(false);
    keep({ view: next, selected: null });
  };
  const offerAgain = () => {
    setAsking(false);
    game.offer({ step: view, notes, ...(view === 'doc' && { doc: { title, text } }) });
  };
  const goOn = async () => {
    if (picking.current) return;
    picking.current = true;
    const doc = view === 'doc';
    const next = await game.pick(doc ? { step: view, doc: { title, text } } : { step: view, option: selected });
    picking.current = false;
    if (!next) return;
    const following = guidedNeighbour(view, next, 1);
    // The step is settled: words to it that were not used are not asked after again.
    const { [view]: _, ...others } = unsent?.notes ?? {};
    setAsking(false);
    keep({ view: following, selected: null, notes: others, ...(doc && { doc: null }) });
    if (stateOf(next, following)?.options.length === 0) game.offer({ step: following });
  };
  const confirm = () => {
    if (notes.trim() && notes.trim() !== used.trim()) setAsking(true);
    else void goOn();
  };

  const card = (option: GuidedOption) => {
    const active = selected === option.id;
    const pick = () => keep({ selected: option.id });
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

  const summary = (label: string, chosen: GuidedOption | null, extra?: ReactNode) => (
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
              <button type="button" disabled={!reachable} onClick={() => show(item.key)}>
                {skipped ? '–' : settled ? '✓' : index + 1} {item.label}
                {skipped ? '（无）' : ''}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="guided-head">
        <h3 ref={heading} tabIndex={-1}>
          {step.title}
        </h3>
        <p>
          {step.hint}
          {view === 'build' && !busy && timing}
        </p>
      </div>

      {running ? (
        running(step.wait)
      ) : (
        <>
          {(state ? state.unseen : view === 'doc' && draft.docUnseen) && (
            <PicturesUnseen what="这一步" again={`点「${again}」`} />
          )}
          {view === 'doc' && draft.doc && (
            <div className="guided-doc">
              <input
                data-testid="guided-doc-title"
                className="field-input"
                value={title}
                maxLength={24}
                onChange={e => edit({ title: e.target.value })}
                aria-label="游戏名"
              />
              <textarea
                data-testid="guided-doc-text"
                className="field-textarea"
                rows={14}
                value={text}
                onChange={e => edit({ text: e.target.value })}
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
                aria-label="补充要求"
                value={notes}
                onChange={e => write(e.target.value)}
              />
              <div className="guided-extra-actions">
                <PictureButton testId="guided-upload" onFiles={files => void game.addPictures(files, view)}>
                  {game.readingPictures ? '正在读取图片…' : '上传参考图'}
                </PictureButton>
                <button type="button" data-testid="guided-again" onClick={offerAgain}>
                  {again}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {failed && (
        <div className="guided-error" role="alert" data-testid="guided-error">
          {failed.why}
        </div>
      )}
      {asking && !busy && (
        <div className="spark-ask" role="group" aria-label="你写的要求还没用上" data-testid="guided-ask">
          <span>你写的要求还没用上。</span>
          <button type="button" autoFocus data-testid="guided-ask-again" onClick={offerAgain}>
            按它重做这一步
          </button>
          <button type="button" data-testid="guided-ask-next" onClick={() => void goOn()}>
            不用了，下一步
          </button>
        </div>
      )}

      {zoomed?.imageUrl && <PictureZoom picture={zoomed} onClose={() => setZoomed(null)} />}

      <div className="guided-nav">
        <button type="button" disabled={busy || view === 'doc'} onClick={() => show(guidedNeighbour(view, draft, -1))}>
          ← 上一步
        </button>
        <button
          type="button"
          className="guided-discard"
          data-testid="guided-discard"
          disabled={busy}
          onClick={() => game.askToGiveUp(id)}
        >
          放弃分步创作
        </button>
        {view === 'build' ? (
          <button
            type="button"
            className="btn-primary"
            data-testid="guided-build"
            disabled={busy || !draft.ready}
            onClick={() => game.make()}
          >
            按这些设定生成游戏
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            data-testid="guided-next"
            disabled={busy || (view === 'doc' ? !text.trim() : !selected)}
            onClick={confirm}
          >
            确认，下一步 →
          </button>
        )}
      </div>
    </div>
  );
}
