// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

type Member = { owner: string; name: string; signature: string };
type Hint = { row: number; column: number; prefix: string; items: Member[] };

export function useMembers(
  projectId: string,
  editor: RefObject<HTMLTextAreaElement | null>,
  projectKey: string,
  complete: (value: string, at: number) => Promise<{ members: Member[] }>
) {
  const [members, setMembers] = useState<Member[]>([]);
  const [hint, offer] = useState<Hint | null>(null);
  const [at, point] = useState(0);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/projects/' + encodeURIComponent(projectId) + '/ts-members', {
      signal: ctrl.signal,
      headers: { 'x-wing-project-key': projectKey }
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!ctrl.signal.aborted && Array.isArray(data?.members)) setMembers(data.members);
      })
      .catch(() => {
        /* Typing and preview remain available without the declarations. */
      });
    return () => ctrl.abort();
  }, [projectId, projectKey]);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [hint, at]);

  const delay = useRef<number>(0);
  useEffect(() => () => clearTimeout(delay.current), []);
  function suggest() {
    clearTimeout(delay.current);
    const el = editor.current;
    if (!el || el.selectionStart !== el.selectionEnd) return offer(null);
    const start = el.value.slice(0, el.selectionStart);
    const match = /(?:^|[^\w$.])((?:wing|game)(?:\.\w+)?)\.(\w*)$/.exec(start);
    if (!match) {
      offer(null);
      const typed = /([\w$]+)\.(\w*)$/.exec(start);
      if (!typed) return;
      const text = el.value,
        anchor = el.selectionStart;
      delay.current = window.setTimeout(async () => {
        try {
          const reply = await complete(text, anchor);
          if (el.value !== text || document.activeElement !== el || el.selectionStart !== anchor) return;
          const items = reply.members
            .filter(m => m.name.toLowerCase().startsWith(typed[2].toLowerCase()) && /^[\w$]+$/.test(m.name))
            .map(m => ({ ...m, owner: typed[1] }));
          if (!items.length) return;
          point(0);
          offer({
            row: start.split('\n').length,
            column: start.slice(start.lastIndexOf('\n') + 1).length,
            prefix: typed[2],
            items
          });
        } catch {}
      }, 180);
      return;
    }
    const [, owner, prefix] = match;
    const items = members.filter(m => m.owner === owner && m.name.toLowerCase().startsWith(prefix.toLowerCase()));
    if (!items.length) return offer(null);
    const index = start.lastIndexOf('\n');
    point(0);
    offer({ row: start.split('\n').length, column: start.slice(index + 1).replace(/\t/g, '  ').length, prefix, items });
  }
  function accept(member: Member) {
    const el = editor.current;
    if (!el || !hint) return;
    const end = el.selectionStart;
    el.setSelectionRange(end - hint.prefix.length, end);
    document.execCommand('insertText', false, member.name);
    offer(null);
  }
  function handle(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return false;
    if (e.ctrlKey && !e.shiftKey && e.code === 'Space') {
      e.preventDefault();
      suggest();
      return true;
    }
    if (!hint) return false;
    const length = hint.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') point((at + length + (e.key === 'ArrowDown' ? 1 : -1)) % length);
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) accept(hint.items[at]);
    else if (e.key === 'Escape') offer(null);
    else {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageDown', 'PageUp'].includes(e.key)) offer(null);
      return false;
    }
    e.preventDefault();
    return true;
  }
  const el = editor.current;
  let popup = null;
  if (el && hint) {
    const top = 15 + hint.row * 22 - el.scrollTop;
    const left = Math.max(54, Math.min(60 + hint.column * 8 - el.scrollLeft, el.clientWidth - 315));
    popup = (
      <div
        className="rs-hints"
        style={{
          left,
          ...(top + 200 < el.clientHeight ? { top } : { bottom: Math.max(0, el.clientHeight - top + 24) })
        }}
      >
        <nav aria-label="白鹭 API 提示">
          {hint.items.map((item, index) => (
            <button
              key={item.name}
              type="button"
              ref={at === index ? selected : null}
              tabIndex={-1}
              aria-pressed={at === index}
              onMouseDown={e => {
                e.preventDefault();
                accept(item);
              }}
            >
              <small>{item.owner}.</small>
              {item.name}
            </button>
          ))}
        </nav>
        <code>{hint.items[at].signature}</code>
      </div>
    );
  }
  return { popup, handle, suggest, close: () => offer(null) };
}
