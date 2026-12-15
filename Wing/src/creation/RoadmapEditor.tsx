// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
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
 * The game's roadmap under its next-step card: each milestone, built or to come, with the steps to come moved up or
 * down or skipped, and a new one added at the end. `onEdit` sends the change.
 */
export function RoadmapEditor({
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
              onSubmit={(event) => {
                event.preventDefault();
                if (!title.trim()) return;
                onEdit({ action: 'add', title: title.trim() });
                setTitle('');
              }}
            >
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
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
