// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'react-dom';
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type Tracker = (entry: IntersectionObserverEntry) => void;
const Rows = createContext<((element: Element, track: Tracker) => () => void) | null>(null);

// One observer per dock. On a narrow screen the whole page scrolls instead.
export function AssetWindow({ project, children }: { project?: string; children: ReactNode }) {
  const pane = useRef<HTMLDivElement>(null);
  const [rows] = useState(() => new Map<Element, Tracker>());
  const observer = useRef<IntersectionObserver | null>(null);
  const watch = useCallback(
    (element: Element, track: Tracker) => {
      rows.set(element, track);
      observer.current?.observe(element);
      return () => {
        rows.delete(element);
        observer.current?.unobserve(element);
      };
    },
    [rows]
  );
  useLayoutEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)');
    const pending = new Map<Element, IntersectionObserverEntry>();
    let frame = 0;
    const apply = () => {
      // Scrolling a control into view can precede pointer-down by less than
      // one frame. Moving it before pointer-up would cancel that real click.
      if (pane.current?.querySelector('.asset-row button:active')) {
        frame = requestAnimationFrame(apply);
        return;
      }
      frame = 0;
      // Commit the whole observation in the same turn as the press check.
      // An asynchronous React commit could otherwise land during the next press.
      flushSync(() => {
        for (const entry of pending.values()) rows.get(entry.target)?.(entry);
      });
      pending.clear();
    };
    const attach = () => {
      pending.clear();
      observer.current?.disconnect();
      const next = new IntersectionObserver(
        entries => {
          if (observer.current !== next) return;
          for (const entry of entries) pending.set(entry.target, entry);
          if (!frame) apply();
        },
        { root: mobile.matches ? null : pane.current, rootMargin: '220px 0px' }
      );
      observer.current = next;
      for (const element of rows.keys()) next.observe(element);
    };
    attach();
    mobile.addEventListener('change', attach);
    return () => {
      mobile.removeEventListener('change', attach);
      observer.current?.disconnect();
      observer.current = null;
      cancelAnimationFrame(frame);
    };
  }, [rows]);
  return (
    <div className="scroll-pane asset-window" ref={pane} data-asset-project={project}>
      <Rows.Provider value={watch}>{children}</Rows.Provider>
    </div>
  );
}

// Keep the generation action addressable and the last measured height in the
// scroll flow. A focused form survives scrolling, its media still retires.
export function AssetRow({
  label,
  estimate,
  animated,
  compact,
  children
}: {
  label: string;
  estimate: number;
  animated: boolean;
  compact: boolean;
  children: (controls: boolean, media: boolean) => ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const watch = useContext(Rows)!;
  const height = useRef(0);
  const [near, setNear] = useState(false);
  const [focused, setFocused] = useState(false);
  useLayoutEffect(
    () =>
      watch(row.current!, entry => {
        if (!entry.isIntersecting && row.current?.dataset.mounted === 'true') {
          height.current = entry.boundingClientRect.height;
        }
        setNear(entry.isIntersecting);
      }),
    [watch]
  );
  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      className="spark-item asset-row"
      data-mounted={compact || near || focused}
      style={{
        borderColor: animated ? 'rgba(251,191,36,0.42)' : 'var(--border-subtle)',
        minHeight: compact || near ? undefined : height.current || estimate
      }}
      onFocusCapture={() => {
        if (near || compact) setFocused(true);
      }}
      onBlurCapture={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      {children(compact || near || focused, near)}
    </div>
  );
}

export function AssetModelReview({
  review
}: {
  review: { expectedSlots: string[]; ready: string[]; projected?: string[]; at: number; image?: string };
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const watch = useContext(Rows)!;
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  useLayoutEffect(() => watch(details.current!, entry => setNear(entry.isIntersecting)), [watch]);
  return (
    <details className="model-review" ref={details} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        最近一次云端模型复查 · 加载 {review.ready.length}/{review.expectedSlots.length}
      </summary>
      {review.image ? (
        <>
          {near && open && <img src={review.image} alt="模型到齐后独立试玩的高画质画面" />}
          确认已加载 · {review.ready.join('、')}
          {review.projected && (
            <div>
              截图前后锚点均在画幅内 · {review.projected.join('、') || '暂无'}
              （可能被遮挡）
            </div>
          )}
        </>
      ) : (
        '未取得有效截图，请在舞台检查。'
      )}
      <div>{new Date(review.at).toLocaleString()} · 加载状态不代表模型在镜头内。</div>
    </details>
  );
}

// Removing a playing audio element alone can leave the sound playing.
export function releaseSlotAudio(element: HTMLAudioElement | null) {
  if (!element) return;
  return () => {
    element.pause();
    queueMicrotask(() => {
      if (element.isConnected) return;
      element.removeAttribute('src');
      element.load();
    });
  };
}
