// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import './gene-lab.css';

type Entry = { id: string; name: string; reason: string };
type Suggestion = Entry & {
  goal: string;
  reference?: string;
  action: string;
  tradeoff: string;
  check: string;
  prompt: string;
  source: string;
};
type Trial = {
  id: string;
  name: string;
  check: string;
  sourceId: string;
  sourceScope: string;
  state: 'pending' | 'kept' | 'rejected' | 'tie' | 'unclear' | 'problem' | 'stale';
};

export type GeneLabData = {
  version: string;
  quiet: boolean;
  focus: string;
  suggestions: Suggestion[];
  alternatives?: Suggestion[];
  present: Entry[];
  blocked: Entry[];
  hidden: Entry[];
  discoveries: Entry[];
  learned: Entry[];
  lessons?: { id: string; name: string; count: number; check: string; enabled: boolean }[];
  trial: Trial | null;
  comparison?: { projectId: string; scope: string; name: string; sourceChanged: boolean; state: Trial['state'] } | null;
};

export type GeneLabProps = {
  lab: GeneLabData;
  busy: boolean;
  onTry: (id: string) => void;
  onAction: (
    action:
      | 'use-check'
      | 'drop-check'
      | 'hide'
      | 'restore'
      | 'learn'
      | 'forget'
      | 'keep'
      | 'reject'
      | 'tie'
      | 'unclear'
      | 'problem',
    id: string,
    compared?: boolean
  ) => void;
  onOriginal: (id: string, scope: string) => void;
};

type Actions = Pick<GeneLabProps, 'busy' | 'onAction'>;
const trialState = {
  pending: '待核对',
  kept: '已选保留',
  rejected: '不合适',
  tie: '两版差不多',
  unclear: '没看出差异',
  problem: '运行异常',
  stale: '试验已失效'
};

function CopyTask({ prompt }: { prompt: string }) {
  const [status, setStatus] = useState<'ready' | 'copied' | 'manual'>('ready');
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus('copied');
    } catch {
      // Clipboard access can be unavailable on a LAN origin or denied by the host.
      setStatus('manual');
    }
  }
  return (
    <>
      <button
        type="button"
        className="gene-link"
        disabled={!prompt}
        onClick={copy}
        onBlur={() => {
          if (status === 'copied') setStatus('ready');
        }}
      >
        <span aria-live="polite">{status === 'copied' ? '任务已复制' : '复制 Agent 任务'}</span>
      </button>
      {status === 'manual' && (
        <label className="gene-manual">
          请选中下方任务并手动复制
          <textarea readOnly rows={3} value={prompt} onFocus={event => event.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

function Proposal({ item, busy, onTry, onAction }: Actions & { item: Suggestion; onTry: GeneLabProps['onTry'] }) {
  return (
    <article className="gene-item">
      <div className="gene-row">
        <strong>{item.name}</strong>
        <button type="button" className="gene-link" disabled={busy} onClick={() => onAction('hide', item.id)}>
          仅本作隐藏
        </button>
      </div>
      <p>
        <span className="gene-key">玩家动作</span>
        {item.action}
      </p>
      <p>
        <span className="gene-key">适配理由</span>
        {item.reason}
      </p>
      <details className="gene-more">
        <summary>取舍、来源与试法</summary>
        <p>
          <span className="gene-key">取舍</span>
          {item.tradeoff}
        </p>
        <p>
          <span className="gene-key">来源</span>
          {item.reference ? (
            <a className="gene-link" href={item.reference} target="_blank" rel="noopener noreferrer">
              {item.source} ↗
            </a>
          ) : (
            item.source
          )}
        </p>
        <p>
          <span className="gene-key">试法</span>
          {item.check}
        </p>
      </details>
      <div className="gene-actions">
        <button
          type="button"
          className="btn-primary"
          data-testid={`gene-try-${item.id}`}
          disabled={busy}
          onClick={() => onTry(item.id)}
        >
          在副本试做
        </button>
        <CopyTask key={item.prompt} prompt={item.prompt} />
      </div>
    </article>
  );
}

// Keep the decision server-owned. A creator's preference is not a playtest result or a merge into the original.
function TrialView({
  trial,
  busy,
  onAction,
  onOriginal
}: Actions & { trial: Trial; onOriginal: GeneLabProps['onOriginal'] }) {
  const [compared, setCompared] = useState(false);
  return (
    <div className="gene-item">
      <div className="gene-row">
        <strong>{trial.name}</strong>
        <button
          type="button"
          className="gene-link"
          data-testid="gene-original"
          disabled={busy || !trial.sourceId}
          onClick={() => onOriginal(trial.sourceId, trial.sourceScope)}
        >
          切回原作
        </button>
      </div>
      <p className="gene-check">
        <span className="gene-key">试玩核对</span>
        {trial.check}
      </p>
      {trial.state === 'stale' ? (
        <p>这次试验已失效，可切回原作重新试做。</p>
      ) : (
        <p>
          {trial.state === 'pending' ? '请先在舞台试玩。' : '已记录「' + trialState[trial.state] + '」。'}
          保留或不合适会调整同类作品的推荐。其他选择只记录这次试做。
        </p>
      )}
      {trial.state === 'pending' && (
        <div className="gene-actions">
          <label className="gene-compare-check">
            <input
              type="checkbox"
              checked={compared}
              disabled={busy}
              data-testid="gene-compared"
              onChange={e => setCompared(e.currentTarget.checked)}
            />
            我已对照两版，实际体验了这条规则
          </label>
          <button
            type="button"
            className="btn-primary"
            data-testid="gene-keep"
            disabled={busy || !compared}
            onClick={() => onAction('keep', trial.id, compared)}
          >
            试玩后保留
          </button>
          <button
            type="button"
            data-testid="gene-reject"
            disabled={busy || !compared}
            onClick={() => onAction('reject', trial.id, compared)}
          >
            不合适
          </button>
          {(['tie', 'unclear', 'problem'] as const).map(outcome => (
            <button
              key={outcome}
              type="button"
              data-testid={'gene-' + outcome}
              disabled={busy}
              onClick={() => onAction(outcome, trial.id)}
            >
              {trialState[outcome]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const entryActions = { restore: '撤销隐藏', learn: '提炼', forget: '遗忘' };
function Entries({
  title,
  items,
  action,
  busy,
  onAction
}: Actions & {
  title: string;
  items: Entry[];
  action?: keyof typeof entryActions;
}) {
  if (!items.length) return null;
  return (
    <section className="gene-item">
      <h4>{title}</h4>
      {items.map(item => (
        <div key={item.id} className="gene-row">
          <div>
            <strong>{item.name}</strong>
            <p>{item.reason}</p>
          </div>
          {action && (
            <button type="button" disabled={busy} onClick={() => onAction(action, item.id)}>
              {entryActions[action]}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function LabBody({ lab, busy, onAction, onTry, onOriginal }: GeneLabProps) {
  const { trial, suggestions, present, blocked, discoveries, learned, hidden } = lab;
  const [view, setView] = useState<string>();
  const [goal, setGoal] = useState('');
  const pool = [...suggestions, ...(lab.alternatives ?? [])];
  const goals = [...new Set(pool.map(card => card.goal))];
  const selected = goals.includes(goal) ? goal : '';
  const visible = selected ? pool.filter(card => card.goal === selected) : suggestions;
  const actions = { busy, onAction };
  // Keep the last recommendation's undo reachable when a list becomes empty.
  const views = [
    { id: 'trial', label: '试验', count: trial ? 1 : 0 },
    { id: 'ideas', label: '建议', count: visible.length },
    { id: 'game', label: '本作', count: present.length + blocked.length },
    { id: 'library', label: '提炼', count: discoveries.length + learned.length + (lab.lessons?.length || 0) },
    { id: 'hidden', label: '已隐藏', count: hidden.length }
  ].filter(tab => tab.count);
  const current = views.find(tab => tab.id === view) ?? views[0];
  if (!current) return <p className="gene-empty">{lab.focus || '暂无适合本作的玩法建议。'}</p>;
  return (
    <>
      {views.length > 1 && (
        <div className="gene-nav" role="group" aria-label="玩法基因分类">
          {views.map(tab => (
            <button key={tab.id} type="button" aria-pressed={tab === current} onClick={() => setView(tab.id)}>
              {tab.label}
              {tab.id !== 'trial' && <span>{tab.count}</span>}
            </button>
          ))}
        </div>
      )}
      <div key={current.id} className="gene-content">
        {current.id === 'trial' && trial && (
          <TrialView key={lab.version} trial={trial} {...actions} onOriginal={onOriginal} />
        )}
        {current.id === 'ideas' && (
          <>
            {goals.length > 1 && (
              <label className="gene-goal">
                想改善什么
                <select value={selected} onChange={e => setGoal(e.target.value)}>
                  <option value="">优先建议</option>
                  {goals.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {visible.map(item => (
              <Proposal key={item.id} item={item} {...actions} onTry={onTry} />
            ))}
          </>
        )}
        {current.id === 'game' && (
          <>
            <Entries title="本作已有" items={present} {...actions} />
            <Entries title="暂不适合" items={blocked} {...actions} />
          </>
        )}
        {current.id === 'library' && (
          <>
            <Entries title="从本作提炼" items={discoveries} action="learn" {...actions} />
            {lab.lessons?.map(lesson => (
              <div key={lesson.id} className="gene-empty">
                <strong>
                  {lesson.name} · 已在 {lesson.count} 个同类项目中保留
                </strong>
                <p>{lesson.check}</p>
                <label>
                  <input
                    type="checkbox"
                    checked={lesson.enabled}
                    disabled={busy}
                    onChange={() => onAction(lesson.enabled ? 'drop-check' : 'use-check', lesson.id)}
                  />
                  新建同类游戏时建议此检查，仅传检查文字
                </label>
              </div>
            ))}
            <Entries title="我的提炼" items={learned} action="forget" {...actions} />
          </>
        )}
        {current.id === 'hidden' && <Entries title="仅本作隐藏" items={hidden} action="restore" {...actions} />}
      </div>
    </>
  );
}

export function GeneLab(props: GeneLabProps) {
  const { lab } = props;
  const { trial, quiet, suggestions, focus, comparison } = lab;
  const teaser = trial
    ? trialState[trial.state] + ' · ' + trial.name
    : quiet
      ? '安静模式，按需查看'
      : suggestions[0]?.name || focus || '查看本作记录';
  return (
    <details className="gene-lab" data-testid="gene-lab" open={Boolean(trial || comparison) || undefined}>
      <summary data-testid="gene-toggle" className="gene-toggle">
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 2c0 9 14 7 14 16M17 2c0 9-14 7-14 16M5 5h10M5 15h10" />
        </svg>
        <strong>玩法基因</strong>
        <span className="gene-teaser" title={teaser}>
          {teaser}
        </span>
        {!trial && focus && (
          <span className="gene-focus" title={focus}>
            {focus}
          </span>
        )}
      </summary>
      {comparison && (
        <div className="gene-item">
          <div className="gene-row">
            <strong>
              {trialState[comparison.state]} · {comparison.name}
            </strong>
            <button
              type="button"
              disabled={props.busy}
              data-testid="gene-variant"
              onClick={() => props.onOriginal(comparison.projectId, comparison.scope)}
            >
              再玩副本
            </button>
          </div>
          {comparison.sourceChanged && <p>原作已有更改，两个版本的起点可能不同。</p>}
        </div>
      )}
      <LabBody key={trial?.id} {...props} />
    </details>
  );
}
