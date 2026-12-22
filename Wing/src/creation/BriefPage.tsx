// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useRef, useState } from 'react';
import { formatElapsed } from '../BuildPanel';
import { plainText } from '../workbench/presentation';
import {
  asAnswered,
  changesLook,
  outdated,
  saidOn,
  shapeOf,
  SHAPE_WORDS,
  styled,
  turnedTo,
  type BriefAnswer,
  type BriefAsk,
  type BriefDraft,
  type BriefSaid,
  type PictureUse
} from './brief';
import type { SparkChoices, Work } from './ideas';
import { AddedPictures, PictureButton, PicturesUnseen, PictureZoom } from './Pictures';
import type { NewGame } from './useNewGame';

/** After this long the creator is told that the page takes longer than it does as a rule. */
const SLOW_MS = 3 * 60_000;

const USES: [PictureUse, string][] = [
  ['style', '照它的画风'],
  ['subject', '画成里面的角色'],
  ['layout', '只看玩法和布局'],
  ['asset', '原图放进游戏']
];

/**
 * The wait while the AI reads the idea or writes its page again, and the two ways out of it: the game made as soon as
 * the page is written, with nobody waiting for it, or back to what the creator had.
 */
export function BriefWait({ game, work, now, detail }: { game: NewGame; work: Work; now: number; detail?: string }) {
  const rewriting = work.step === 'rewrite';
  const elapsed = now - work.since;
  return (
    <div className="agent-run" data-testid="brief-wait">
      <div className="agent-run-head">
        <span className="agent-progress-dot" />
        <span className="agent-run-detail" role="status">
          {elapsed > SLOW_MS
            ? '比平时慢，还在写…'
            : rewriting
              ? '正在按你说的改这一页…'
              : '正在读你的想法，写一页说明…'}
        </span>
        <span className="agent-run-clock" title="已用时间">
          {formatElapsed(elapsed)}
        </span>
      </div>
      <div className="agent-run-bar" aria-hidden="true">
        <span />
      </div>
      {detail && <div className="agent-run-meta">{plainText(detail)}</div>}
      <p className="brief-wait-hint" role="status">
        {work.auto
          ? '写好就按推荐的做法直接开工，不用你再点。这个窗口可以关，Wing 的页面要开着。'
          : '约 1 到 3 分钟，写好后要你看一眼、点一下才开工。可以关掉这个窗口去做别的，写好后顶栏会叫你。'}
      </p>
      <div className="brief-wait-foot">
        <button
          type="button"
          data-testid="brief-wait-back"
          onClick={() => (rewriting ? game.keepPage() : game.takeBack())}
        >
          {rewriting ? '不改了，还看原来那页' : '取消，回去改描述'}
        </button>
        <button
          type="button"
          className="btn-outline"
          data-testid="brief-wait-skip"
          onClick={() => game.goOnWithout(!work.auto)}
        >
          {work.auto ? '还是等我看一眼' : '不用等我，写好就直接开工'}
        </button>
      </div>
    </div>
  );
}

/**
 * What the game is to look like: three pictures drawn for it, or screens of templates when nothing can draw; the
 * creator may take one. They are drawn without a word, unless a question that changes them is open still.
 */
function BriefLooks({ game, draft, said }: { game: NewGame; draft: BriefDraft; said: BriefSaid }) {
  const group = useId();
  const [zoomed, setZoomed] = useState<BriefDraft['looks'][number] | null>(null);
  const { looks, looksState: state, looksNote: note, looksFor, page } = draft;
  const { drawing } = game;
  const undrawn = game.undrawn || draft.looksPaused;
  const asked = page.asks.map((ask, at) => ({ ask, answer: said.answers[at] })).filter(({ ask }) => changesLook(ask));
  const open = asked.find(({ answer }) => !answer)?.ask;
  const own = asked.flatMap(({ answer }) => (answer && 'text' in answer ? [answer.text.trim()] : []));
  // An answer in their own words is not finished until they say so; one of the options is with the click.
  const held = state === 'drawable' && !looksFor && Boolean(open || own.length);
  const before = outdated(draft, said);
  const begins = state === 'drawable' && !drawing && !undrawn && !held && !before.length;
  useEffect(() => {
    if (begins) game.draw();
  }, [begins]);

  const template = state === 'template';
  const title = template ? '挑一种感觉（只借色调和氛围）' : '画面样子';
  const drawn = looks.length > 1 ? '这几张' : '这张';
  const status = drawing
    ? `正在画三张，画好一张放一张${looks.length ? `，已经有 ${looks.length} 张` : ''}。`
    : before.length
      ? ''
      : held && open
        ? `「${open.question}」会影响画面。点选答案后再画，也可以先按推荐画。`
        : held
          ? '写好回答后，可以按你的描述画三张。'
          : undrawn
            ? '绘制已暂停。可以重新画，也可以用现有内容开工。'
            : state === 'creator'
              ? '没有哪张图说好照它的画风，可以另画三张，挑一张照着做。'
              : template
                ? '这些是官方模板的画面。挑一张，颜色和气氛会往它靠，内容还是你的；不挑也可以。'
                : state === 'drawn'
                  ? '挑一张，游戏的画面就照着它做；不挑就用第一张的画风。'
                  : '';
  const drawAs = before.length
    ? `按新的选择${looks.length ? '重画' : '画三张'}`
    : drawing
      ? ''
      : held
        ? open
          ? '按推荐画三张'
          : '按你说的画三张'
        : undrawn || (note && state !== 'drawn')
          ? '再画一次'
          : state === 'creator'
            ? '画三张看看'
            : '';
  return (
    <section className="brief-part" data-testid="brief-looks" data-state={state}>
      <h4>{title}</h4>
      {note && !drawing && (
        <p className="brief-note" data-testid="brief-looks-note">
          {note}
        </p>
      )}
      <p role="status">{status}</p>
      {drawing && (
        <div className="agent-run-bar" aria-hidden="true">
          <span />
        </div>
      )}
      {looks.length > 0 && (
        <div className="brief-looks" role="radiogroup" aria-label={title}>
          {looks.map(look => (
            <div
              key={look.id}
              className={`brief-look ${said.look === look.id ? 'active' : ''}`}
              data-testid={`brief-look-${look.id}`}
            >
              <button
                type="button"
                className="brief-picture"
                aria-label={`放大查看${look.name}`}
                title="放大查看"
                onClick={() => setZoomed(look)}
              >
                <img src={look.imageUrl} alt="" />
              </button>
              <label>
                <input
                  type="radio"
                  name={group}
                  checked={said.look === look.id}
                  onChange={() => game.say({ look: look.id })}
                />
                <span>
                  <strong>{look.name}</strong>
                  {look.desc}
                </span>
              </label>
            </div>
          ))}
        </div>
      )}
      {before.length > 0 && (
        <p data-testid="brief-looks-for">
          {looks.length ? `${drawn}是` : '原来要'}按「{before.join('」「')}」画的，和现在选的不一样。
        </p>
      )}
      <div className="brief-looks-actions">
        {drawAs && (
          <button
            type="button"
            className="btn-outline"
            data-testid="brief-draw"
            disabled={held && !open && own.includes('')}
            onClick={game.draw}
          >
            {drawAs}
          </button>
        )}
        {said.look && (
          <button type="button" data-testid="brief-look-none" onClick={() => game.say({ look: null })}>
            不挑了
          </button>
        )}
      </div>
      {zoomed && <PictureZoom picture={zoomed} onClose={() => setZoomed(null)} />}
    </section>
  );
}

/** The pictures the creator attached, and what each is for: the AI judged it, and they may say it is for another. */
function BriefReferences({ game, draft, said }: { game: NewGame; draft: BriefDraft; said: BriefSaid }) {
  const [zoomed, setZoomed] = useState<{ name: string; imageUrl: string } | null>(null);
  return (
    <>
      {draft.unseen && <PicturesUnseen what="这一页" again="在下面写一句，让它改一遍" />}
      <ul className="brief-references">
        {draft.references.map(({ id, name, imageUrl, use }) => {
          const used = said.uses[id] ?? use;
          return (
            <li key={id}>
              <button
                type="button"
                className="brief-picture"
                aria-label={`放大查看${name}`}
                title="放大查看"
                onClick={() => setZoomed({ name, imageUrl })}
              >
                <img src={imageUrl} alt="" />
              </button>
              <label>
                这张图用来
                <select
                  className="field-select"
                  data-testid={`brief-use-${id}`}
                  value={used}
                  onChange={event => game.say({ uses: { ...said.uses, [id]: event.target.value as PictureUse } })}
                >
                  {!used && <option value="">没看出来，你选一个</option>}
                  {USES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          );
        })}
      </ul>
      {styled(draft, said) && <p>画面会照选了“照它的画风”的图来做，就不另画了。</p>}
      {zoomed && <PictureZoom picture={zoomed} onClose={() => setZoomed(null)} />}
    </>
  );
}

/**
 * The page a creator reads before their game is made: what it will be, at most two questions, what the AI settled for
 * them and left for later, what they play first, how much is built and how it looks. What they do not touch goes as it
 * stands, so one click is enough; what they change shows on the page at once, and words of theirs have it written anew.
 */
export function BriefPage({
  game,
  stepwise,
  timing,
  average
}: {
  game: NewGame;
  /** Whether the game is built step by step, as an agent in a folder of its own builds it. */
  stepwise: boolean;
  /** How long a game takes by how much of it is built, and how long the last ones took on this computer. */
  timing: Record<SparkChoices['build'], string>;
  average: string;
}) {
  const id = useId();
  // The question the creator chose to answer in their own words and left empty when they went on.
  const [unsaid, setUnsaid] = useState<number | null>(null);
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  // Words of an answer they turned from, for when they turn back to it.
  const spoken = useRef<string[]>([]);
  const draft = game.page!;
  const { added, lost, failed } = game.idea!;
  const artwork = useRef<HTMLDivElement>(null);
  const said = saidOn(draft, game.idea!);
  const { page, references } = draft;
  const reads = asAnswered(draft, said.answers);
  const shape = shapeOf(draft, said);
  const build = said.choices.build ?? draft.choices.build;
  const { most, steps, run, all } = page.whole;
  const inSteps = stepwise && most > 1;
  const talks = said.notes.trim() !== '' || added.length > 0;
  const looksShown = !styled(draft, said) && (draft.looksState !== 'none' || draft.looksNote !== '' || game.drawing);

  const answer = (at: number, given: BriefAnswer) => {
    if (given && 'text' in given) spoken.current[at] = given.text;
    game.say({ answers: said.answers.map((old, one) => (one === at ? given : old)) });
    setUnsaid(null);
  };
  const toggle = (list: 'swaps' | 'wants', at: number) => {
    const now = said[list];
    game.say({ [list]: now.includes(at) ? now.filter(one => one !== at) : [...now, at].sort((a, b) => a - b) });
  };
  const choose = (choices: BriefSaid['choices']) => game.say({ choices: { ...said.choices, ...choices } });
  /** Goes on, unless an answer was to be in the creator's own words and has none. */
  const goOn = (on: () => void) => {
    const blank = said.answers.findIndex(given => given && 'text' in given && !given.text.trim());
    if (blank < 0) return on();
    setUnsaid(blank);
    fields.current[blank]?.focus();
  };
  const approve = () => goOn(() => game.make({ approved: true }));

  const question = (ask: BriefAsk, index: number) => {
    const given = said.answers[index];
    const own = given && 'text' in given ? given : null;
    const picked = own ? -1 : given && 'option' in given ? given.option : ask.pick;
    // Of two questions answered another way the page above reads by the first; the second is told here.
    const also = reads.by >= 0 && index > reads.by ? turnedTo(ask, given) : undefined;
    const name = `${id}-ask-${index}`;
    return (
      <div key={index} className="brief-ask" data-testid={`brief-ask-${index}`}>
        <strong id={name}>{ask.question}</strong>
        <div className="brief-answers" role="radiogroup" aria-labelledby={name}>
          <div className="brief-options">
            {ask.options.map((option, at) => (
              <label
                key={at}
                className={`brief-option ${picked === at ? 'active' : ''}`}
                data-testid={`brief-option-${index}-${at}`}
              >
                <input
                  type="radio"
                  name={name}
                  checked={picked === at}
                  onChange={() => answer(index, { option: at })}
                  // The one recommended is taken already: a click on it is an answer all the same, and no change.
                  onClick={() => {
                    if (!given) answer(index, { option: at });
                  }}
                />
                <span>
                  <strong>{option.label}</strong>
                  {at === ask.pick && <em>推荐</em>}
                  {option.play && <span>{option.play}</span>}
                </span>
              </label>
            ))}
          </div>
          <label
            className={`brief-option own ${own ? 'active' : ''}`}
            data-testid={`brief-option-${index}-own`}
            // A click goes on to the words at once; the arrow keys pass over this answer and stay in the group.
            onClick={event => {
              if (event.detail) requestAnimationFrame(() => fields.current[index]?.focus());
            }}
          >
            <input
              type="radio"
              name={name}
              checked={own !== null}
              onChange={() => answer(index, { text: spoken.current[index] ?? '' })}
            />
            <span>都不是，我自己说</span>
          </label>
        </div>
        {own && (
          <input
            ref={field => {
              fields.current[index] = field;
            }}
            className="field-input"
            data-testid={`brief-own-${index}`}
            value={own.text}
            maxLength={200}
            placeholder="用一句话说你想要的"
            aria-label={`${ask.question}（自己说）`}
            aria-invalid={unsaid === index}
            aria-describedby={unsaid === index ? `${name}-unsaid` : undefined}
            onChange={event => answer(index, { text: event.target.value })}
          />
        )}
        {unsaid === index && (
          <span id={`${name}-unsaid`} className="brief-unsaid" role="alert">
            写一句，或选上面一个
          </span>
        )}
        {also && (
          <p data-testid={`brief-also-${index}`} role="status">
            你选了：{also.label}。开工时一起照做。
          </p>
        )}
      </div>
    );
  };

  const adds = (
    <>
      <PictureButton testId="brief-files" onFiles={files => void game.addPictures(files)}>
        {game.readingPictures ? '正在读取图片…' : references.length ? '再加一张' : '附图'}
      </PictureButton>
      <AddedPictures pictures={added} onRemove={game.dropAdded} />
      {lost && (
        <p className="brief-note" role="status" data-testid="brief-lost">
          刚才加的图没有留下来，要用的话请再加一次。
        </p>
      )}
    </>
  );

  return (
    <div className="brief" data-testid="brief">
      <div className="brief-body">
        <div className="brief-main">
          <div className="brief-overview">
            <p className="brief-pitch" data-testid="brief-pitch" aria-live="polite">
              {reads.pitch}
            </p>
            <div className="brief-summary">
              <small className="brief-writer">
                {draft.writer && `${draft.writer} · `}
                {SHAPE_WORDS[shape.orientation]} · {SHAPE_WORDS[shape.dimension]}
                {steps && ` · ${steps}`}
              </small>
              {(looksShown || references.length > 0) && (
                <button
                  type="button"
                  className="brief-jump"
                  onClick={() => {
                    artwork.current?.focus({ preventScroll: true });
                    artwork.current?.scrollIntoView({ block: 'start' });
                  }}
                >
                  查看画面 ↓
                </button>
              )}
            </div>
          </div>

          {page.asks.length > 0 && (
            <section className="brief-part">
              <h4>
                先问你{page.asks.length > 1 ? '两' : '一'}件事<small>推荐的已经选好，觉得对就不用动</small>
              </h4>
              {page.asks.map(question)}
            </section>
          )}

          <section className="brief-part">
            <h4>
              替你定的几件事<small>不合意就换，或者在下面写一句</small>
            </h4>
            <ul className="brief-lines">
              <li data-testid="brief-shape">
                <span aria-live="polite">
                  {SHAPE_WORDS[shape.orientation]}、{SHAPE_WORDS[shape.dimension]}
                </span>
                <small>开工后就不好改了</small>
                <button
                  type="button"
                  data-testid="brief-shape-orientation"
                  onClick={() => choose({ orientation: shape.orientation === 'landscape' ? 'portrait' : 'landscape' })}
                >
                  换成{shape.orientation === 'landscape' ? '竖着玩' : '横着玩'}
                </button>
                <button
                  type="button"
                  data-testid="brief-shape-dimension"
                  onClick={() => choose({ dimension: shape.dimension === '2d' ? '3d' : '2d' })}
                >
                  换成{shape.dimension === '2d' ? '立体' : '平面'}
                </button>
              </li>
              {page.decided.map(({ what, instead }, at) => {
                const swapped = said.swaps.includes(at);
                return (
                  <li key={at} data-testid={`brief-decided-${at}`}>
                    <span aria-live="polite">{swapped ? `已换成：${instead}` : what}</span>
                    {instead && (
                      <button
                        type="button"
                        data-testid={`brief-swap-${at}`}
                        aria-label={swapped ? `改回：${what}` : undefined}
                        onClick={() => toggle('swaps', at)}
                      >
                        {swapped ? '改回' : `换成：${instead}`}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {page.later.length > 0 && (
            <section className="brief-part">
              <h4>这次先不做</h4>
              <ul className="brief-lines">
                {page.later.map((item, at) => {
                  const wanted = said.wants.includes(at);
                  return (
                    <li key={at} data-testid={`brief-later-${at}`}>
                      <span aria-live="polite">{wanted ? `这次就要：${item}` : item}</span>
                      <button
                        type="button"
                        data-testid={`brief-want-${at}`}
                        aria-label={`${wanted ? '还是先不做' : '这次就要'}：${item}`}
                        onClick={() => toggle('wants', at)}
                      >
                        {wanted ? '还是先不做' : '这次就要'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="brief-part brief-first">
            <h4>第一版能玩到什么</h4>
            <p data-testid="brief-first" aria-live="polite">
              {reads.first}
            </p>
            {reads.trial && (
              <p>
                <strong>先试这一下：</strong>
                {reads.trial}
              </p>
            )}
          </section>

          {(inSteps || run || all) && (
            <section className="brief-part">
              <h4>{inSteps ? '做多少' : '玩起来多久'}</h4>
              {inSteps && (
                <>
                  <div className="brief-options" role="radiogroup" aria-label="做多少">
                    {(['core', 'whole'] as const).map(value => (
                      <label
                        key={value}
                        className={`brief-option ${build === value ? 'active' : ''}`}
                        data-testid={`brief-build-${value}`}
                      >
                        <input
                          type="radio"
                          name={`${id}-build`}
                          checked={build === value}
                          onChange={() => choose({ build: value })}
                        />
                        <span>
                          <strong>{value === 'core' ? '先做第一版给我试' : `一次做完，共${steps}`}</strong>
                          <span>{timing[value]}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {average && <p>{average}</p>}
                </>
              )}
              <dl className="brief-size">
                {run && (
                  <div>
                    <dt>一局多久</dt>
                    <dd>{run}</dd>
                  </div>
                )}
                {all && (
                  <div>
                    <dt>全部玩完</dt>
                    <dd>{all}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </div>

        {(references.length > 0 || looksShown) && (
          <div className="brief-side" tabIndex={-1} ref={artwork} role="region" aria-label="参考图与画面">
            {references.length > 0 && (
              <section className="brief-part" data-testid="brief-references">
                <h4>你附的图</h4>
                <BriefReferences game={game} draft={draft} said={said} />
                <div className="brief-adds">{adds}</div>
              </section>
            )}
            {looksShown && <BriefLooks game={game} draft={draft} said={said} />}
          </div>
        )}
      </div>

      <div className="brief-foot">
        {failed && (
          <div className="guided-error" role="alert" data-testid="brief-error">
            {failed.step === 'game' ? '这次没有做成，这一页还在，可以再点一次。' : '这一页没有改成。'}
            {failed.why}
          </div>
        )}
        <div className="brief-say">
          <textarea
            className="field-textarea"
            data-testid="brief-notes"
            rows={2}
            maxLength={2000}
            placeholder="哪里不对？写一句（可以不写）"
            aria-label="哪里不对？写一句（可以不写）"
            value={said.notes}
            onChange={event => game.say({ notes: event.target.value })}
          />
          {references.length === 0 && adds}
        </div>
        <div className="guided-nav">
          <button type="button" className="guided-discard" data-testid="brief-back" onClick={game.takeBack}>
            ← 回去改描述
          </button>
          {talks && !added.length && (
            <button
              type="button"
              className="btn-outline"
              data-testid="brief-build-now"
              disabled={game.readingPictures}
              onClick={approve}
            >
              带上这句话，直接开工
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            data-testid={talks ? 'brief-rewrite' : 'brief-approve'}
            disabled={game.readingPictures}
            onClick={talks ? () => goOn(game.rewrite) : approve}
          >
            {talks ? '照我说的改一遍，再给我看' : '就按这个做'}
          </button>
        </div>
        <small className="brief-foot-note" role="status">
          {added.length
            ? '新加的图要先改一遍才用得上。'
            : game.drawing
              ? stepwise
                ? '画面还在画，可以先开工：动手搭之前画好的会自动用上。'
                : '画面还在画，现在就开工的话用不上。'
              : ''}
        </small>
      </div>
    </div>
  );
}
