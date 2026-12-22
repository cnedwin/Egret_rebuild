// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { BuildView, type BuildSnapshot } from '../BuildPanel';
import { takesFiles } from '../workbench/documents';
import { asAnswered, saidOn } from './brief';
import { BriefPage, BriefWait } from './BriefPage';
import { BegunIdeas } from './BegunIdeas';
import { GUIDED_STEPS, guidedStepIn, GuidedWizard } from './GuidedWizard';
import { isGuided, nameOf, type Idea, type SparkChoices } from './ideas';
import { SparkForm } from './SparkForm';
import { missesPictures, type NewGame } from './useNewGame';

/** What came to nothing, by what the AI was at. */
const FAILED = {
  read: '这次没写出说明，你的描述还在。',
  rewrite: '这次没写出说明，你的描述还在。',
  step: '设定文档没有写成，你的描述还在。',
  game: '这次没有做成，你的描述还在。'
};

/** An idea that nothing came of yet: why, and every way on from it. */
function FailedIdea({ game, idea, onAiCenter }: { game: NewGame; idea: Idea; onAiCenter: () => void }) {
  const { failed, words } = idea;
  return (
    <div className="spark-failed" data-testid="spark-failed">
      <div role="alert">
        <strong>{failed?.why ? FAILED[failed.step] : '这个点子还没有开工。'}</strong>
        {failed?.why && <p className="guided-error">{failed.why}</p>}
        {missesPictures(idea) && <p>附的图没有留下来，要用的话请回去改描述，重新加一次。</p>}
      </div>
      <p className="spark-words">{words}</p>
      <div className="guided-nav">
        <button type="button" className="guided-discard" data-testid="brief-back" onClick={game.takeBack}>
          ← 回去改描述
        </button>
        <button type="button" data-testid="spark-failed-ai" onClick={onAiCenter}>
          去 AI 模型中心
        </button>
        {(!failed || failed.step === 'read' || failed.step === 'rewrite') && (
          <button type="button" className="btn-outline" data-testid="spark-failed-build" onClick={() => game.make()}>
            不看说明，直接开工
          </button>
        )}
        <button type="button" className="btn-primary" data-testid="spark-failed-retry" onClick={game.retry}>
          再试一次
        </button>
      </div>
    </div>
  );
}

/**
 * The window a new game is begun in. Its first screen takes an idea, or a project of Egret 5 to bring in (`importer`);
 * then it shows the idea where it stands, on the page it is agreed on, in its guided creation or as its game is made.
 */
export function NewGameWindow({
  game,
  ai,
  pro,
  stepwise,
  timing,
  average,
  now,
  buildOf,
  modelName,
  onStop,
  onWatch,
  onAiCenter,
  onModelService,
  importer
}: {
  game: NewGame;
  /** What AI Center tells of the AIs, as the server does (`byokStatus`). */
  ai: any;
  /** Whether what only a professional asks for is offered too. */
  pro: boolean;
  /** Whether a game is built step by step, as an agent in a folder of its own builds it. */
  stepwise: boolean;
  /** How long a game takes by how much of it is built, and how long the last ones took on this computer. */
  timing: Record<SparkChoices['build'], string>;
  average: string;
  now: number;
  buildOf: (id: string) => BuildSnapshot | null;
  modelName: (slug: string) => string;
  onStop: (build: BuildSnapshot) => void;
  onWatch: (build: BuildSnapshot) => void;
  onAiCenter: () => void;
  onModelService: () => void;
  importer: ReactNode;
}) {
  const { idea, page, guided } = game;
  const work = idea?.work ?? null;
  const [importing, setImporting] = useState(false);
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // The button last pressed, by its name.
  const pressed = useRef('');
  // The keyboard goes on from what opened the window when it is closed.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      if (document.activeElement === document.body) opener?.focus();
    },
    []
  );

  const making = work?.step === 'game';
  const scene = !idea
    ? 'form'
    : guided
      ? 'guided'
      : making
        ? 'making'
        : work
          ? 'waiting'
          : page
            ? 'page'
            : idea.draft
              ? 'fetching'
              : 'failed';
  // What the creator pressed to get here is gone: at the keyboard, or with a screen reader, they go on from the title.
  useEffect(() => {
    if (scene !== 'form') heading.current?.focus();
  }, [scene, idea?.id]);

  const underWay = work && buildOf(work.id);
  // A paused build goes on only when the creator says so, which the view of it tells them.
  const paused = underWay?.state === 'paused';
  const note = {
    form: '',
    guided: '分步创作',
    making: paused ? '已暂停' : '正在制作',
    waiting: work?.step === 'step' ? '分步创作' : '开工前先看一页说明',
    page: '开工前先看一页说明',
    fetching: '',
    failed: ''
  }[scene];
  const build = idea?.said.choices.build ?? (page ?? guided)?.choices.build ?? idea?.choices.build ?? 'core';
  const meanwhile = paused
    ? '可以先关掉这个窗口，做好的部分都留着，之后从顶栏点开再继续。'
    : making
      ? `${timing[build]}可以关掉这个窗口，AI 会接着做，顶栏看得到进度；写好后会自动打开新游戏。`
      : '可以关掉这个窗口，写好后顶栏会叫你。';
  const running = (testId: string, fallback: string, hint: string) =>
    work && (
      <>
        {work.note && (
          <p className="brief-note" role="status" data-testid="spark-note">
            {work.note}
          </p>
        )}
        <BuildView
          testId={testId}
          build={underWay}
          startedAt={work.since}
          now={now}
          fallback={fallback}
          hint={`${hint}${meanwhile}`}
          onStop={onStop}
          onWatch={onWatch}
          modelName={modelName}
        />
      </>
    );
  const step = (wait: string) => running('guided-progress', 'AI 正在工作…', wait);
  // Pictures are taken wherever they are dropped: into the words, onto the page or the step of a guided creation. The
  // game itself, and an AI at work, take none.
  const guidedStep = guided && !work ? guidedStepIn(guided, idea!.unsent) : 'build';
  const takesPictures = scene === 'page' || (scene === 'form' && !importing) || guidedStep !== 'build';
  const takeFiles = (files: File[]) => {
    if (takesPictures) void game.addPictures(files, guided ? guidedStep : '');
    else if (making) game.notify('已经开工了，图没有加进去。等游戏做好，再把图发给 AI 接着改', 8000);
    else game.notify(work ? 'AI 正在忙，图没有加进去。等它写好，请再加一次' : '这里用不上图，没有加进去');
  };
  // Keep keyboard navigation inside this dialog. A zoomed picture owns Escape until dismissed.
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const dialog = event.currentTarget;
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (dialog.querySelector('.guided-zoom')) {
      if (event.key === 'Tab') event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) game.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = Array.from(
      dialog.querySelectorAll<HTMLElement>('button, input, textarea, select, summary, a[href], [tabindex]')
    ).filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    const active = document.activeElement;
    if (first && last && (event.shiftKey ? active === first || active === heading.current : active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  // The second click of a double one is for the button that was pressed. Where another has come in its place, or it
  // would now undo what it did, the click is for nothing.
  const pressOnce = (event: MouseEvent) => {
    const button = (event.target as Element).closest('button');
    const name = button?.getAttribute('aria-label') ?? button?.textContent ?? '';
    if (event.detail < 2) pressed.current = name;
    else if (name !== pressed.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={event => {
        // Beside a page or a guided creation a stray click closes nothing. Nor does the second click of a double one
        // anywhere: the window may have shrunk from under it.
        if (event.detail < 2 && (making || !(page || guided))) game.close();
      }}
      // For a picture dropped beside the window the browser would leave Wing, and the words would be gone with it.
      {...takesFiles(takeFiles)}
    >
      <div
        className={`modal-card spark-card ${page || guided ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
        data-testid="new-game"
        onKeyDown={navigate}
        onClickCapture={pressOnce}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={title} ref={heading} tabIndex={-1} data-testid="new-game-title">
            {idea ? nameOf(idea) : '新建游戏'}
            {note && <small>{note}</small>}
          </h2>
          <button type="button" aria-label="关闭" onClick={game.close}>
            ✕
          </button>
        </div>

        {idea && !work && buildOf(idea.last)?.resumable && (
          <div className="spark-ask" role="group" aria-label="接着做上次没做完的" data-testid="spark-resume">
            <span>上次做好的部分还留着，可以接着做完；重新开工就是从头做。</span>
            <button type="button" className="btn-primary" data-testid="spark-resume-build" onClick={game.resume}>
              继续这次制作
            </button>
          </div>
        )}
        {scene === 'form' && (
          <>
            <BegunIdeas game={game} />
            <div className="segmented spark-tabs">
              <button
                type="button"
                aria-pressed={!importing}
                className={importing ? '' : 'active'}
                onClick={() => setImporting(false)}
              >
                描述新游戏
              </button>
              <button
                type="button"
                data-testid="tab-import-egret5"
                aria-pressed={importing}
                className={importing ? 'active' : ''}
                onClick={() => setImporting(true)}
              >
                导入白鹭 5 项目
              </button>
            </div>
            {importing ? (
              importer
            ) : (
              <SparkForm
                game={game}
                ai={ai}
                pro={pro}
                timing={timing}
                average={average}
                onAiCenter={onAiCenter}
                onModelService={onModelService}
              />
            )}
          </>
        )}
        {guided && (
          <GuidedWizard
            key={guided.id}
            game={game}
            draft={guided}
            timing={`${timing[build]}${average}`}
            running={work && step}
          />
        )}
        {scene === 'making' && (
          <>
            {page && <p className="brief-pitch">{asAnswered(page, saidOn(page, idea!).answers).pitch}</p>}
            {running('spark-progress-banner', '正在读取你的描述和参考素材…', '')}
          </>
        )}
        {scene === 'waiting' &&
          (work!.step === 'step' ? (
            <div className="guided" data-testid="guided">
              <div className="guided-head">
                <h3>{GUIDED_STEPS[0].title}</h3>
                <p>AI 先按你的描述写出游戏设定文档，之后你可以修改它，再一步步选择美术、角色、玩法和音乐。</p>
              </div>
              {step(GUIDED_STEPS[0].wait)}
            </div>
          ) : (
            <BriefWait game={game} work={work!} now={now} detail={buildOf(work!.id)?.detail} />
          ))}
        {scene === 'page' && (
          <BriefPage key={page!.id} game={game} stepwise={stepwise} timing={timing} average={average} />
        )}
        {scene === 'fetching' &&
          (game.unreached ? (
            <div className="spark-failed" role="alert">
              <p>没有打开：{game.unreached}</p>
              <div className="guided-nav">
                <button type="button" className="btn-primary" onClick={game.reach}>
                  再试一次
                </button>
              </div>
            </div>
          ) : (
            <p role="status">正在打开{isGuided(idea!) ? '分步创作' : '这一页说明'}…</p>
          ))}
        {scene === 'failed' && <FailedIdea game={game} idea={idea!} onAiCenter={onAiCenter} />}
      </div>
    </div>
  );
}
