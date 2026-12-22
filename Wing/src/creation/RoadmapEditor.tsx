// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { checkedWhen, requestFailure } from '../workbench/presentation';
import { workbenchFetch as fetch } from '../workbench/request';

/** A milestone of a game's roadmap as the co-director's desk shows it, with its card. Older plans have no card. */
export interface RoadmapMilestone {
  title: string;
  /** What the player can do by then. */
  build?: string;
  /** How to tell that it is done. */
  pass?: string[];
  /** The laziest way to play, and how far it gets at most. */
  lazy?: string;
  /** What the creator is asked to try. */
  trial?: string;
  /** What it leaves out. */
  leave?: string;
  done?: boolean;
}

/** A change of the roadmap, as the server takes it: the step `title` moved, put aside, brought back or added. */
export interface RoadmapChange {
  action: 'up' | 'down' | 'skip' | 'restore' | 'add';
  title: string;
  /** Its place on the roadmap; for a step brought back, among those put aside. */
  index?: number;
  /** What a step added builds, when its title does not say it all. */
  build?: string;
}

const CARD_PARTS = [
  ['build', '做完你能玩到什么'],
  ['pass', '做到这些才算好'],
  ['trial', '请你试'],
  ['leave', '这一步先不做'],
  ['lazy', '最偷懒的打法最多能到哪']
] as const;

/** What a milestone's card says, each part under the heading the creator reads; a part it does not have is left out. */
const cardParts = (milestone: RoadmapMilestone) =>
  CARD_PARTS.map(([key, name]) => ({ name, lines: ([] as string[]).concat(milestone[key] || []) })).filter(
    part => part.lines.length > 0
  );

/** What was asked for a milestone when it was built and what came of it, as the game keeps it. */
interface StepRecord {
  name: string;
  at: string;
  text: string;
}

/** How many steps a roadmap may hold: the server's guard against a broken plan, not a size a game should feel. */
const ROADMAP_MAX_STEPS = 500;

/** The longest title the server keeps for a step added. */
const STEP_TITLE_MAX = 40;

/** The change that adds a step told as `words`: what its title has no room for goes with it as what it builds. */
const addition = (words: string): RoadmapChange => ({
  action: 'add',
  title: words.slice(0, STEP_TITLE_MAX).trim(),
  ...(words.length > STEP_TITLE_MAX ? { build: words } : {})
});

/** One record of a milestone, to read and to copy. */
function StepRecordView({ record }: { record: StepRecord }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'selected'>('no');
  const words = useRef<HTMLPreElement>(null);
  const when = checkedWhen(record.at) || record.name;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(record.text);
      setCopied('yes');
    } catch {
      // Clipboard access can be unavailable on a LAN origin or denied by the host: the creator copies it themselves.
      window.getSelection()?.selectAllChildren(words.current!);
      setCopied('selected');
    }
  };
  return (
    <div className="roadmap-record" data-testid="roadmap-record">
      <div>
        <span>{when}</span>
        <button type="button" onClick={() => void copy()} onBlur={() => setCopied('no')}>
          <span aria-live="polite">
            {copied === 'yes' ? '已复制' : copied === 'selected' ? '已选中，请手动复制' : '复制'}
          </span>
        </button>
      </div>
      <pre ref={words} tabIndex={0} role="region" aria-label={`${when} 的提示词`}>
        {record.text}
      </pre>
    </div>
  );
}

/** What was asked for a milestone when it was built, read from the game only once the creator wants to see it. */
function StepPrompts({ projectId, title }: { projectId: string; title: string }) {
  const [records, setRecords] = useState<StepRecord[] | null>(null);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState('');
  const toggle = async () => {
    if (records) return setRecords(null);
    setReading(true);
    setFailed('');
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/steps?title=${encodeURIComponent(title)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setRecords(data.records || []);
    } catch (err) {
      setFailed(requestFailure(err, '没有读到这一步的记录'));
    } finally {
      setReading(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="roadmap-toggle"
        data-testid="roadmap-prompts"
        aria-expanded={records !== null}
        disabled={reading}
        onClick={() => void toggle()}
      >
        {reading ? '正在读取…' : `看当时的提示词 ${records ? '▴' : '▾'}`}
      </button>
      {failed && <p role="alert">{failed}</p>}
      {records?.length === 0 && <p>这一步没有留下记录</p>}
      {records?.map(record => (
        <StepRecordView key={record.name} record={record} />
      ))}
    </>
  );
}

/**
 * The page a game was begun from, as Wing writes it (`design/brief.md`): a blank line between its blocks, each a
 * heading, a list, the creator's own words quoted or a paragraph. It tells the AI of the creator and which file each
 * picture is; here the creator reads it themselves.
 */
function SettledPage({ text }: { text: string }) {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  return (
    <div className="roadmap-settled" role="region" aria-label="开工前说好的" data-testid="roadmap-settled-page">
      {blocks.map((block, index) => {
        if (block.startsWith('>')) return <blockquote key={index}>{block.replace(/^> ?/gm, '')}</blockquote>;
        const told = block
          .replaceAll('创作者', '你')
          .replace(/`design\/[^`]*`：/g, '')
          .replaceAll('`', '');
        const heading = /^#+ (.+)$/.exec(told)?.[1];
        if (heading) return <h4 key={index}>{heading}</h4>;
        if (!told.startsWith('- ')) return <p key={index}>{told}</p>;
        return (
          <ul key={index}>
            {told
              .slice(2)
              .split('\n- ')
              .map((item, at) => (
                <li key={at}>{item}</li>
              ))}
          </ul>
        );
      })}
    </div>
  );
}

/**
 * The game's roadmap under its next-step card: each milestone, built or to come, which opens on its card and, for a
 * professional, on what was asked for it when it was built; with the steps to come moved up or down or put aside, and
 * new ones added. The page the game was begun from opens beside it. Folded above it is what the AI settled for the
 * creator, and under it what is not done for now, to bring back. `onEdit` sends a change and resolves, once the roadmap
 * is the changed one, with whether it was made.
 */
export function RoadmapEditor({
  projectId,
  milestones,
  aside = [],
  decided = [],
  later = [],
  professional,
  busy,
  onEdit
}: {
  projectId: string;
  milestones: RoadmapMilestone[];
  /** The steps the creator put aside. */
  aside?: RoadmapMilestone[];
  decided?: { what: string; instead?: string }[];
  /** What the plan leaves for later, as ideas. */
  later?: string[];
  professional: boolean;
  busy: boolean;
  onEdit: (change: RoadmapChange) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const finished = milestones.filter(step => step.done).length;
  const next = milestones.findIndex(step => !step.done);
  // Keep unique titles stable across moves. Legacy plans sometimes repeat a title.
  const [shown, setShown] = useState<string | null>(null);
  // What was settled before the game was begun; a game begun without such a page shows no way to it.
  const [settled, setSettled] = useState('');
  const [reading, setReading] = useState(false);
  useEffect(() => {
    let gone = false;
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/brief`)
      .then(res => (res.ok ? res.json() : null))
      .then(page => {
        if (!gone && page?.text) setSettled(page.text.trim());
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [projectId]);

  // Whether a change is on its way. A step is told to the server by its place: a second click on 先不做 before the
  // first is answered would put aside the step after it too.
  const [changing, setChanging] = useState(false);
  const held = busy || changing;
  // What a change was asked with. Held while the change is on its way, a button loses the focus: it has it back with
  // the changed roadmap, or the roadmap's own button has when it went with its step.
  const asked = useRef<HTMLElement | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const control = asked.current;
    if (changing || !control) return;
    asked.current = null;
    if (document.activeElement !== document.body) return;
    // A step moved as far as it goes keeps the focus, on what can still be done with it.
    const place = control.matches(':disabled')
      ? control.parentElement?.querySelector<HTMLElement>('button:enabled')
      : control;
    if (place?.isConnected) place.focus();
    else toggle.current?.focus({ preventScroll: true });
  }, [changing]);
  const change = async (what: RoadmapChange, control: HTMLElement | null) => {
    asked.current = control;
    setChanging(true);
    try {
      return await onEdit(what);
    } finally {
      setChanging(false);
    }
  };

  // A step moves among those to come only: past the last of them, or a built one, it has nowhere to go.
  const toCome = (at: number) => Boolean(milestones[at] && !milestones[at].done);

  // What is not done for now: the steps put aside, then the ideas for later, each with the change that brings it back.
  const notNow: { words: string; more?: string; action: string; testId: string; back: RoadmapChange }[] = [
    ...aside.map((step, index) => ({
      words: step.title,
      more: step.build,
      action: '放回来',
      testId: `roadmap-restore-${index}`,
      back: { action: 'restore' as const, title: step.title, index }
    })),
    ...later.map((idea, index) => ({
      words: idea,
      action: '加到路线图',
      testId: `roadmap-later-add-${index}`,
      back: addition(idea)
    }))
  ];
  return (
    <div className="roadmap" data-testid="roadmap">
      {decided.length > 0 && (
        <details className="roadmap-notes" data-testid="roadmap-decided">
          <summary>替你定的事（{decided.length}）</summary>
          <ul>
            {decided.map((item, index) => (
              <li key={index}>
                <span>
                  {item.what}
                  {item.instead && <small>也可以换成：{item.instead}</small>}
                </span>
              </li>
            ))}
          </ul>
          <small>想换哪样，在输入框里说一句就行</small>
        </details>
      )}
      <div className="roadmap-head">
        <button
          type="button"
          ref={toggle}
          className="roadmap-toggle"
          data-testid="roadmap-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          路线图 {finished} / {milestones.length} {open ? '▴' : '▾'}
        </button>
        {settled && (
          <button
            type="button"
            className="roadmap-toggle"
            data-testid="roadmap-settled"
            aria-expanded={reading}
            onClick={() => setReading(!reading)}
          >
            开工前说好的 {reading ? '▴' : '›'}
          </button>
        )}
      </div>
      {reading && <SettledPage text={settled} />}
      {open && (
        <>
          <ol className="roadmap-steps">
            {milestones.map((milestone, index) => {
              const { title: name, done } = milestone;
              const parts = cardParts(milestone);
              const opens = parts.length > 0 || (professional && done);
              const duplicate = milestones.some((other, at) => at !== index && other.title === name);
              const key = JSON.stringify([name, duplicate ? index : null]);
              const opened = opens && shown === key;
              const label = `${done ? '✓' : index === next ? '下一步 ·' : index + 1 + '.'} ${name}`;
              return (
                <li key={key} className={done ? 'done' : ''}>
                  {opens ? (
                    <button
                      type="button"
                      className="roadmap-step"
                      data-testid={`roadmap-step-${index}`}
                      aria-expanded={opened}
                      aria-current={index === next ? 'step' : undefined}
                      onClick={() => setShown(opened ? null : key)}
                    >
                      {label}
                    </button>
                  ) : (
                    <span className="roadmap-step" aria-current={index === next ? 'step' : undefined}>
                      {label}
                    </span>
                  )}
                  {!done && (
                    <span className="roadmap-actions">
                      <button
                        type="button"
                        disabled={held || !toCome(index - 1)}
                        title="提前"
                        aria-label={`把「${name}」提前`}
                        data-testid={`roadmap-up-${index}`}
                        onClick={event => void change({ action: 'up', title: name, index }, event.currentTarget)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={held || !toCome(index + 1)}
                        title="推后"
                        aria-label={`把「${name}」推后`}
                        data-testid={`roadmap-down-${index}`}
                        onClick={event => void change({ action: 'down', title: name, index }, event.currentTarget)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={held}
                        title="收到下面「先不做的」里，随时可以放回来"
                        aria-label={`先不做「${name}」`}
                        data-testid={`roadmap-skip-${index}`}
                        onClick={event => void change({ action: 'skip', title: name, index }, event.currentTarget)}
                      >
                        先不做
                      </button>
                    </span>
                  )}
                  {opened && (
                    <div className="roadmap-card" data-testid={`roadmap-card-${index}`}>
                      {parts.length > 0 && (
                        <dl>
                          {parts.map(part => (
                            <div key={part.name}>
                              <dt>{part.name}</dt>
                              {part.lines.map((line, at) => (
                                <dd key={at}>{line}</dd>
                              ))}
                            </div>
                          ))}
                        </dl>
                      )}
                      {professional && done && <StepPrompts projectId={projectId} title={name} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {milestones.length < ROADMAP_MAX_STEPS ? (
            <form
              className="roadmap-add"
              onSubmit={async event => {
                event.preventDefault();
                const words = title.trim();
                if (!words || held) return;
                const added = await change(addition(words), event.currentTarget.querySelector('input'));
                // A step the server refused stays to be put right, and what was typed meanwhile is another one.
                if (added) setTitle(now => (now === title ? '' : now));
              }}
            >
              <input
                className="field-input"
                value={title}
                onChange={event => setTitle(event.target.value)}
                placeholder="加一步，例如：外交与结盟"
                aria-label="新的一步"
                data-testid="roadmap-add-title"
              />
              <button type="submit" disabled={held || !title.trim()} data-testid="roadmap-add">
                添加
              </button>
            </form>
          ) : (
            <p className="roadmap-full">路线图最多 {ROADMAP_MAX_STEPS} 步；更多的改动可以直接用一句话告诉 AI。</p>
          )}
        </>
      )}
      {notNow.length > 0 && (
        <details className="roadmap-notes" data-testid="roadmap-aside">
          <summary>先不做的（{notNow.length}）</summary>
          <ul>
            {notNow.map(({ words, more, action, testId, back }) => (
              <li key={testId + words}>
                <span>
                  {words}
                  {more && <small>{more}</small>}
                </span>
                {milestones.some(milestone => milestone.title === back.title) ? (
                  <small>已在路线图里</small>
                ) : (
                  <button
                    type="button"
                    disabled={held}
                    aria-label={`${action}：${words}`}
                    data-testid={testId}
                    onClick={event => void change(back, event.currentTarget)}
                  >
                    {action}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
