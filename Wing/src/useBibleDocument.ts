// SPDX-License-Identifier: Apache-2.0
import { useRef, useState, type RefObject } from 'react';
import { editDraft, finishSave, savedTarget, type BibleDraft, type ProjectReads } from './project-documents';

interface Source {
  project: { id: string; projectKey: string };
  bible: string;
}

/** Keep unsaved work above the tab. A folder replacement never inherits the previous folder's text. */
export function useBibleDocument(
  source: Source | null,
  reads: RefObject<ProjectReads>,
  currentKey: () => string | undefined,
  onSaved: (result: any, continued: boolean) => void,
  notify: (message: string) => void
) {
  const [drafts, setDrafts] = useState(() => new Map<string, BibleDraft>());
  const latest = useRef(drafts);
  latest.current = drafts;
  const key = source?.project?.projectKey;
  const draft = key ? drafts.get(key) : undefined;
  const value = draft?.text ?? source?.bible ?? '';

  function change(text: string) {
    if (!source || !key) return;
    setDrafts(previous => {
      const next = new Map(previous);
      const edit = editDraft(previous.get(key), source.bible, text);
      if (edit) next.set(key, edit);
      else next.delete(key);
      return next;
    });
  }

  function review() {
    if (!key || draft?.conflict === undefined) return;
    const baseline = draft.conflict;
    setDrafts(previous => {
      if (previous.get(key) !== draft) return previous;
      return new Map(previous).set(key, { text: draft.text, base: baseline, saving: false });
    });
  }

  async function save() {
    if (!key || !source || draft?.saving || currentKey() !== key) return;
    const session = reads.current;
    const sent = { id: source.project.id, projectKey: key, bible: value };
    const base = draft?.base ?? source.bible;
    setDrafts(previous => new Map(previous).set(key, { text: value, base, saving: true }));
    const current = () => reads.current === session && currentKey() === key;
    let result, destination: string | undefined, conflict: string | undefined;
    try {
      const response = await fetch('/api/memory/bible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: sent.id, projectKey: key, baseBible: base, content: value })
      });
      result = await response.json().catch(() => null);
      if (
        response.status === 409 &&
        result?.code === 'BIBLE_CONFLICT' &&
        result.projectKey === key &&
        typeof result.currentBible === 'string'
      )
        conflict = result.currentBible;
      if (!response.ok) throw Error(result?.error || 'HTTP ' + response.status);
      destination = savedTarget(sent, result);
      if (!destination) throw Error('未能核实保存结果，请先检查工程内容。');
    } catch (error) {
      if (current()) notify('设定集保存失败，草稿已保留。' + (error instanceof Error ? error.message : ''));
    }

    const attached = current();
    const follow = attached && destination && destination !== key;
    setDrafts(previous => {
      const pending = previous.get(key);
      if (!pending?.saving) return previous;
      const next = new Map(previous);
      next.delete(key);
      // Only move continued typing to a new copy when this window is still following the original save.
      const target = follow && destination && !previous.has(destination) ? destination : key;
      const confirmed = destination === target ? value : undefined;
      const remaining =
        conflict === undefined ? finishSave(pending, confirmed) : { ...pending, saving: false, conflict };
      if (remaining) next.set(target, remaining);
      return next;
    });
    if (attached && destination) {
      if (destination === key) session.saved(sent);
      onSaved(result, latest.current.get(key)?.text !== value);
    }
  }

  return {
    value,
    change,
    save,
    conflict: draft?.conflict,
    review,
    enabled: Boolean(key),
    dirty: !!draft,
    saving: !!draft?.saving,
    hasDrafts: drafts.size > 0
  };
}
