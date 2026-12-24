// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EFFORT_NAMES } from './BuildPanel';

interface ReadinessItem {
  id: string;
  label: string;
  foundation: boolean;
  ok: boolean;
  pending: boolean;
  hint: string;
}

interface Issue {
  severity: 'blocker' | 'major' | 'minor';
  area: string;
  issue: string;
  zh: string;
  fix: string;
  why?: string;
}

/** A game's health as the server reads it (`server/game-health.mjs`). */
export interface GameHealth {
  readiness: { passed: number; total: number; items: ReadinessItem[] };
  milestones: { done: number; total: number; items: { title: string; done: boolean }[] };
  lastBuild: {
    at: string;
    kind: string;
    writer: string;
    worked: { phase: string; model: string; effort: string; turns: number }[];
    complete: boolean;
    engineProblems: number;
    builds: number;
  } | null;
  tests: {
    files: string[];
    passed: number;
    failed: { name: string }[];
    skipped?: number;
    todo?: number;
    error: string;
    at?: string;
  } | null;
  playtest: {
    at: string;
    rounds: number;
    systems: { name: string; ok: boolean; later: boolean }[];
    phone: { fps: number; slowdown: number | null; on: string } | null;
    screens: { id: string; findings: { kind: string; zh: string }[] }[];
    feel: { feedback: number; sounds: number; moved: number | null; thin: boolean } | null;
  } | null;
  review: {
    at: string;
    verdict: string;
    unread: boolean;
    untold?: string[];
    issues: Issue[];
    polished: number;
    recheck: { verdict: string; fixed: Issue[]; open: Issue[]; fresh: Issue[]; unsure: Issue[] } | null;
  } | null;
  release: {
    version: string;
    named: boolean;
    analyticsUrl: string;
    problems: { target: string; text: string }[];
  } | null;
  players: string[];
  /** The engine the game runs on (`/api/engines` names the same), with why it fell back to Wing's own engine. */
  engine?: { builtin: boolean; version: string | null; label: string; fallback: string };
}

const SEVERITY: Record<string, string> = { blocker: '阻断', major: '重要', minor: '次要' };
const PHASE: Record<string, string> = { plan: '规划', build: '搭建', fix: '修改', review: '评审' };
const TARGETS: Record<string, string> = {
  all: '所有平台',
  wechat: '微信',
  douyin: '抖音',
  playable: '试玩广告',
  native: '安装包'
};

/** When something happened, in the creator's words. */
function when(at: string | undefined) {
  if (!at) return '';
  const time = new Date(at);
  return Number.isNaN(time.getTime())
    ? ''
    : time.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function IssueLine({ issue }: { issue: Issue }) {
  return (
    <li className={`health-issue ${issue.severity}`}>
      <span className="health-tag">{SEVERITY[issue.severity] ?? issue.severity}</span>
      <span>
        {issue.zh || issue.issue}
        {issue.why ? <small>仍然：{issue.why}</small> : null}
      </span>
    </li>
  );
}

/**
 * The game's health, in the co-director's desk: how ready it is for players item by item, the steps of its plan,
 * the last build's playtest and the reviewer's findings in full, the rule tests, what the stores need and what players
 * did. What is missing can be handed to the AI in one request; the readiness can be checked again at any time.
 */
export function HealthPanel({
  projectId,
  isTemplate,
  refreshKey,
  busy,
  nextStepButton,
  onAsk,
  onOpenPublish,
  modelName = slug => slug
}: {
  projectId: string;
  isTemplate: boolean;
  /** Changes when the game changed, for the health to be read again. */
  refreshKey: unknown;
  /** Whether a build works on the game: nothing more is asked of the AI meanwhile. */
  busy: boolean;
  /** Builds the next step of the game's plan, as the other desks offer it. */
  nextStepButton: ReactNode;
  onAsk: (prompt: string) => void;
  onOpenPublish: () => void;
  modelName?: (slug: string) => string;
}) {
  const [health, setHealth] = useState<GameHealth | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const id = ++request.current;
    setHealth(null);
    setChecking(false);
    setError('');
    fetch(`/api/projects/${encodeURIComponent(projectId)}/health`)
      .then(response => response.json())
      .then(data => {
        if (request.current !== id) return;
        if (data?.health) setHealth(data.health);
        else setError(data?.error || '读取失败');
      })
      .catch(() => request.current === id && setError('读取失败'));
    return () => {
      // A late recheck must not show its findings or offer fixes on another project or revision.
      request.current++;
    };
  }, [projectId, refreshKey, retry]);

  async function recheck() {
    const id = ++request.current;
    setError('');
    setChecking(true);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/health/check`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok || !data?.health) throw new Error(data?.error || '检查失败');
      if (request.current === id) setHealth(data.health);
    } catch (err: any) {
      if (request.current === id) setError(err?.message || '检查失败');
    } finally {
      if (request.current === id) setChecking(false);
    }
  }

  if (!health) {
    return (
      <div className="scroll-pane health" data-testid="health-panel">
        <p className="health-muted" role="status">
          {error || '正在读取游戏体检…'}
        </p>
        {error && (
          <button type="button" onClick={() => setRetry(value => value + 1)}>
            重新读取
          </button>
        )}
      </div>
    );
  }

  const { readiness, milestones, lastBuild, tests, playtest, review, release, players } = health;
  const missing = readiness.items.filter(item => !item.ok && !item.pending);
  const shown = showAll ? readiness.items : readiness.items.filter(item => !item.ok);
  const nextStep = milestones.items.find(item => !item.done);
  const recheckState = review?.recheck;
  const openIssues = recheckState ? [...recheckState.open, ...recheckState.fresh] : (review?.issues ?? []);
  // Keep unconfirmed issues visible without sending them to the builder as confirmed defects.
  const unsure = recheckState?.unsure ?? [];
  const pending = [tests?.skipped && `${tests.skipped} 个跳过`, tests?.todo && `${tests.todo} 个待实现`]
    .filter(Boolean)
    .join('，');

  return (
    <div className="scroll-pane health" data-testid="health-panel">
      <section className="health-head">
        <div className="health-score" data-testid="health-score">
          <strong>
            {readiness.passed}
            <small>/{readiness.total}</small>
          </strong>
          <span>上线准备</span>
        </div>
        <div className="health-score">
          <strong>
            {milestones.total ? milestones.done : '—'}
            {milestones.total ? <small>/{milestones.total}</small> : null}
          </strong>
          <span>搭建步骤</span>
        </div>
        <div className="health-score" data-testid="health-review-score">
          <strong>{review && !review.unread ? openIssues.length + unsure.length : '—'}</strong>
          <span>{unsure.length ? '待处理的评审问题' : '待解决的评审问题'}</span>
        </div>
      </section>
      <div className="health-bar" aria-hidden="true">
        <span style={{ width: `${Math.round((readiness.passed / Math.max(1, readiness.total)) * 100)}%` }} />
      </div>
      <p className="health-muted" data-testid="health-last-build">
        {lastBuild
          ? `上次构建：${when(lastBuild.at)} · ${lastBuild.writer || 'AI'}${lastBuild.builds > 1 ? ` · 共 ${lastBuild.builds} 次` : ''}`
          : isTemplate
            ? '这是只读的官方模板。先说一句想改什么，Wing 会复制一份给你，缺的几项就能让 AI 补上。'
            : '这款游戏还没有构建记录，下面只按游戏文件判断。要试玩才知道的几项，等下次搭建后再看。'}
      </p>
      {health.engine && (
        <p className="health-muted" data-testid="health-engine">
          {`引擎：${health.engine.builtin ? health.engine.label : `白鹭引擎 ${health.engine.version}`}`}
          {health.engine.fallback ? ` · ${health.engine.fallback}` : ''}
        </p>
      )}
      <div className="health-actions">
        {missing.length > 0 && !isTemplate && (
          <button
            type="button"
            className="btn-primary"
            data-testid="health-fix-missing"
            disabled={busy}
            onClick={() =>
              onAsk(
                `补齐上线准备里还缺的 ${missing.length} 项：${missing.map(item => item.label).join('、')}。每一项的要求：\n${missing
                  .map(item => `- ${item.label}：${item.hint}`)
                  .join('\n')}`
              )
            }
          >
            让 AI 补上 {missing.length} 项
          </button>
        )}
        <button type="button" data-testid="health-recheck" disabled={checking} onClick={() => void recheck()}>
          {checking ? '正在检查…' : '重新检查'}
        </button>
      </div>

      {error && <p role="alert">未能更新体检结果，仍显示上次记录。{error}</p>}
      <section className="health-section" data-testid="health-readiness">
        <header>
          <h3>上线准备</h3>
          <button type="button" className="link-button" onClick={() => setShowAll(!showAll)}>
            {showAll ? '只看未完成' : `全部 ${readiness.total} 项`}
          </button>
        </header>
        {shown.length === 0 ? (
          <p className="health-muted">{readiness.total} 项全部具备。</p>
        ) : (
          <ul className="health-items">
            {shown.map(item => (
              <li key={item.id} className={item.ok ? 'ok' : item.pending ? 'pending' : 'missing'}>
                <span className="health-tag">{item.ok ? '已具备' : item.pending ? '待试玩' : '缺'}</span>
                <span>
                  {item.label}
                  <small>{item.pending ? '下次构建试玩后判断。' : item.hint}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {milestones.total > 0 && (
        <section className="health-section" data-testid="health-steps">
          <header>
            <h3>搭建步骤</h3>
            {nextStep && !isTemplate && nextStepButton}
          </header>
          <ol className="build-steps">
            {milestones.items.map((item, index) => (
              <li key={`${index}-${item.title}`} className={item.done ? 'done' : item === nextStep ? 'active' : ''}>
                <span className="agent-run-mark">{item.done ? '✓' : item === nextStep ? '●' : '○'}</span>
                <span>{item.title}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="health-section" data-testid="health-playtest">
        <header>
          <h3>最近一次试玩</h3>
          {playtest && <span className="health-muted">{when(playtest.at)}</span>}
        </header>
        {!playtest ? (
          <p className="health-muted">还没有试玩记录。AI 搭建时会在浏览器里试玩每个画面，也会看在手机上卡不卡。</p>
        ) : (
          <ul className="health-facts">
            {playtest.phone && (
              <li className={playtest.phone.fps < 30 ? 'missing' : 'ok'}>
                手机上处理器慢 {playtest.phone.slowdown ?? 4} 倍时每秒 {playtest.phone.fps} 帧
                {playtest.phone.fps < 30 ? '，会卡顿' : ''}
              </li>
            )}
            {playtest.feel && (
              <li className={playtest.feel.thin ? 'missing' : 'ok'}>
                手感：每分钟 {playtest.feel.feedback} 次动效、{playtest.feel.sounds} 个音效
                {playtest.feel.thin ? '，偏少' : ''}
              </li>
            )}
            {playtest.screens.map(screen =>
              screen.findings.length ? (
                <li key={screen.id} className="missing">
                  画面「{screen.id}」：{screen.findings.map(finding => finding.zh).join('；')}
                </li>
              ) : null
            )}
            {playtest.screens.length > 0 && playtest.screens.every(screen => !screen.findings.length) && (
              <li className="ok">{playtest.screens.length} 个画面的界面层次清楚</li>
            )}
            {playtest.systems.length > 0 && (
              <li>
                系统：
                {playtest.systems
                  .map(system => `${system.name}${system.later ? '（之后搭建）' : system.ok ? '' : '（没有动起来）'}`)
                  .join('、')}
              </li>
            )}
          </ul>
        )}
      </section>

      <section className="health-section" data-testid="health-review">
        <header>
          <h3>独立评审</h3>
          {review && <span className="health-muted">{when(review.at)}</span>}
        </header>
        {!review ? (
          <p className="health-muted">
            当前版本没有独立评审记录。使用支持工作区的 AI 并完成自动试玩后，才有机会进行评审。
          </p>
        ) : review.unread ? (
          <p className="health-muted">评审没有给出可读的结论。</p>
        ) : (
          <>
            {(recheckState?.verdict || review.verdict) && (
              <p className="health-verdict">{recheckState?.verdict || review.verdict}</p>
            )}
            {recheckState && (
              <p className="health-muted">
                按评审打磨 {review.polished} 轮后复核：修好 {recheckState.fixed.length} 个
                {openIssues.length ? `，还有 ${openIssues.length} 个没解决` : unsure.length ? '' : '，重要问题都已解决'}
              </p>
            )}
            {openIssues.length > 0 && (
              <ul className="health-issues" data-testid="health-issues">
                {openIssues.map((issue, index) => (
                  <IssueLine key={index} issue={issue} />
                ))}
              </ul>
            )}
            {unsure.length > 0 && (
              <div data-testid="health-unsure">
                <p className="health-muted">还有 {unsure.length} 个问题待复核</p>
                <ul className="health-issues">
                  {unsure.map((issue, index) => (
                    <IssueLine key={index} issue={issue} />
                  ))}
                </ul>
              </div>
            )}
            {review.untold?.length ? (
              <div data-testid="health-untold">
                <p className="health-muted">以下 {review.untold.length} 条缺少验证依据，请在试玩时确认</p>
                <ul className="health-facts">
                  {review.untold.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {recheckState && recheckState.fixed.length > 0 && (
              <details className="health-details">
                <summary>已修好的 {recheckState.fixed.length} 个问题</summary>
                <ul className="health-issues">
                  {recheckState.fixed.map((issue, index) => (
                    <IssueLine key={index} issue={issue} />
                  ))}
                </ul>
              </details>
            )}
            {openIssues.length > 0 && !isTemplate && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onAsk(
                    `按独立评审修好这些问题：\n${openIssues
                      .map(
                        issue =>
                          `- [${SEVERITY[issue.severity] ?? issue.severity}] ${issue.zh || issue.issue}${issue.fix ? `（${issue.fix}）` : ''}`
                      )
                      .join('\n')}`
                  )
                }
              >
                让 AI 按评审修改
              </button>
            )}
          </>
        )}
      </section>

      <section className="health-section" data-testid="health-tests">
        <header>
          <h3>规则测试</h3>
          {tests?.at && <span className="health-muted">{when(tests.at)}</span>}
        </header>
        <p
          className={`health-muted ${tests && !tests.error && tests.passed && !tests.failed.length && !pending ? 'ok' : ''}`}
        >
          {!tests
            ? '还没有运行。点「重新检查」运行一次。'
            : tests.error
              ? tests.error
              : !tests.files.length
                ? '游戏还没有规则测试。'
                : tests.failed.length
                  ? `${tests.passed + tests.failed.length} 个里有 ${tests.failed.length} 个没有通过：${tests.failed
                      .slice(0, 4)
                      .map(failure => failure.name)
                      .join('、')}`
                  : pending || !tests.passed
                    ? `${tests.passed} 个通过`
                    : `${tests.passed} 个全部通过（${tests.files.length} 个文件）`}
          {pending && !tests?.error ? `，${pending}` : ''}
        </p>
      </section>

      {lastBuild && lastBuild.worked.length > 0 && (
        <section className="health-section">
          <header>
            <h3>上次构建用的模型</h3>
          </header>
          <ul className="health-facts">
            {lastBuild.worked.map((entry, index) => (
              <li key={index}>
                {PHASE[entry.phase] ?? entry.phase}：{entry.model ? modelName(entry.model) : '默认模型'}
                {entry.effort ? ` · 思考强度 ${EFFORT_NAMES[entry.effort] ?? entry.effort}` : ''} · {entry.turns} 轮
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="health-section" data-testid="health-release">
        <header>
          <h3>发布</h3>
          <button type="button" className="link-button" onClick={onOpenPublish}>
            打开发布
          </button>
        </header>
        {release?.problems.length ? (
          <ul className="health-facts">
            {release.problems.map(problem => (
              <li key={`${problem.target}-${problem.text}`} className="missing">
                {TARGETS[problem.target] ?? problem.target}：{problem.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="health-muted">
            各平台需要的信息都已填好{release?.version ? `，版本 ${release.version}` : ''}。
          </p>
        )}
      </section>

      <section className="health-section" data-testid="health-players">
        <header>
          <h3>玩家数据</h3>
        </header>
        {players.length ? (
          <ul className="health-facts">
            {players.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="health-muted">
            还没有玩家数据。
            {release?.analyticsUrl
              ? '已设置上报地址，玩家玩过后会出现在这里。'
              : '在「发布」里设置上报地址，或导入玩家记录。'}
          </p>
        )}
      </section>
    </div>
  );
}
