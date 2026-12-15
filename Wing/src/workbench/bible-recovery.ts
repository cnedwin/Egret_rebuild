// SPDX-License-Identifier: Apache-2.0
import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { BibleDraft } from '../project-documents';

const storageKey = 'wing-bible-recovery-v1';
const maxRecords = 8;
const maxChars = 256 * 1024;
type Drafts = Map<string, BibleDraft>;

// Windows opened from another tab can inherit an initial copy of sessionStorage. Never adopt it on navigation.
function read() {
  const saved = new Map<string, BibleDraft>();
  try {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navigation?.type !== 'reload') return saved;
    const encoded = sessionStorage.getItem(storageKey);
    if (!encoded || encoded.length > maxChars) return saved;
    const rows = JSON.parse(encoded);
    if (!Array.isArray(rows) || rows.length > maxRecords) return saved;
    for (const row of rows) {
      if (
        !Array.isArray(row) ||
        row.length !== 3 ||
        !row.every(s => typeof s === 'string') ||
        !/^[0-9a-f]{64}$/.test(row[0])
      )
        continue;
      const [key, base, text] = row;
      saved.set(key, { base, text, saving: false });
    }
  } catch {
    /* Private browsing and disabled storage still allow ordinary editing. */
  }
  return saved;
}

function persist(waiting: Drafts, drafts: Drafts) {
  const rows: string[] = [];
  const recent = [...waiting, ...drafts];
  let size = 2; // UTF-16 units, including JSON brackets and separators.
  for (let i = recent.length - 1; i >= 0 && rows.length < maxRecords; i--) {
    const [key, { base, text }] = recent[i];
    if (size + base.length + text.length > maxChars) continue;
    const encoded = JSON.stringify([key, base, text]);
    if (size + encoded.length + 1 > maxChars) continue;
    rows.push(encoded);
    size += encoded.length + 1;
  }
  try {
    if (rows.length) sessionStorage.setItem(storageKey, '[' + rows.reverse().join(',') + ']');
    else sessionStorage.removeItem(storageKey);
    return rows.length === recent.length;
  } catch {
    return !drafts.size;
  }
}

export function useBibleRecovery(
  key: string | undefined,
  disk: string | undefined,
  drafts: Drafts,
  setDrafts: Dispatch<SetStateAction<Drafts>>,
  notify: (message: string) => void
) {
  const [waiting] = useState(read);
  const warned = useRef(false);
  const message = useRef(notify);
  message.current = notify;
  useLayoutEffect(() => {
    if (!key || disk === undefined) return;
    const saved = waiting.get(key);
    if (!saved) return;
    waiting.delete(key);
    setDrafts(previous => {
      const next = new Map(previous);
      if (!next.has(key) && saved.text !== disk)
        next.set(key, saved.base === disk ? saved : { ...saved, conflict: disk });
      return next;
    });
  }, [waiting, key, disk, setDrafts]);
  const latest = useRef(drafts);
  const timer = useRef<number | undefined>(undefined);
  function write() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (persist(waiting, latest.current)) warned.current = false;
    else if (!warned.current) {
      warned.current = true;
      message.current('浏览器无法暂存设定集的全部草稿，请及时保存。');
    }
  }
  // Bound the interval even during continuous typing. A completed save retires the recovery point immediately.
  useLayoutEffect(() => {
    const clear = !drafts.size || drafts.size < latest.current.size;
    latest.current = drafts;
    if (clear) write();
    else timer.current ??= window.setTimeout(write, 200);
  }, [drafts]);
  useLayoutEffect(() => {
    window.addEventListener('pagehide', write);
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      window.removeEventListener('pagehide', write);
    };
  }, []);
}
