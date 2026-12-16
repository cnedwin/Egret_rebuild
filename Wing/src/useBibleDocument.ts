// SPDX-License-Identifier: Apache-2.0
import { beginTemplateSave, workbenchFetch as fetch } from './workbench/request';
import { beginWork } from './WorkProgress';
import { useBibleRecovery } from './workbench/bible-recovery';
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
  useBibleRecovery(key, source?.bible, drafts, setDrafts, notify);
  const draft = key ? drafts.get(key) : undefined;
  const value = draft?.text ?? source?.bible ?? '';

  function change(text: string) {
    if (!source || !key) return;
    setDrafts(previous => {
      const next = new Map(previous);
      const edit = editDraft(previous.get(key), source.bible, text);
      next.delete(key);
      if (edit) next.set(key, edit);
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
    if (!key || !source || draft?.saving || currentKey() !== key || latest.current.get(key) !== draft) return;
    const release = beginTemplateSave(source.project.id, key);
    try {
      return await saveDraft(source, key);
    } finally {
      release?.();
    }
  }

  async function saveDraft(source: Source, key: string) {
    const session = reads.current;
    const sent = { id: source.project.id, projectKey: key, bible: value };
    const base = draft?.base ?? source.bible;
    setDrafts(previous => new Map(previous).set(key, { text: value, base, saving: true }));
    const current = () => reads.current === session && currentKey() === key;
    let result, destination: string | undefined, conflict: string | undefined;
    let uncertain = false;
    try {
      const operation = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
      const headers = { 'x-wing-operation': operation, 'x-wing-project-key': key, 'x-wing-projection': 'receipt' };
      let response: Response | undefined;
      try {
        response = await fetch('/api/memory/bible', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: sent.id, projectKey: key, baseBible: base, content: value })
        });
        result = await response.json();
      } catch (error) {
        // Only transport failure is ambiguous. An explicit rejection never becomes a success by readback.
        if ((response && !response.ok) || !(error instanceof TypeError)) throw error;
        uncertain = true;
        // Check this operation against the saved file. Never retry the write.
        const work = beginWork('正在核实设定集保存结果');
        try {
          response = await fetch('/api/memory/bible?projectId=' + encodeURIComponent(sent.id) + '&view=project', {
            headers,
            cache: 'no-store',
            signal: AbortSignal.timeout(12000)
          });
          result = await response.json();
        } finally {
          work.finish();
        }
        if (!response.ok || result?.operation !== operation || !savedTarget(sent, result, operation))
          throw Error('未能核实保存结果，请先检查工程内容。');
      }
      if (
        response.status === 409 &&
        result?.code === 'BIBLE_CONFLICT' &&
        result.projectKey === key &&
        typeof result.currentBible === 'string'
      )
        conflict = result.currentBible;
      if (!response.ok) throw Error(result?.error || 'HTTP ' + response.status);
      destination = savedTarget(sent, result, operation);
      if (!destination) throw Error('未能核实保存结果，请先检查工程内容。');
    } catch (error) {
      if (current()) notify('设定集保存失败，草稿已保留。' + (error instanceof Error ? error.message : ''));
    }

    // Loading the playable game is independent from confirming the write. Until its directory
    // matches, keep the original stage, input and pending draft in place, including later typing.
    let openFailed = false;
    if (destination && destination !== key && result.copy && current()) {
      notify('已自动为你克隆独立副本，设定集已保存。正在打开副本…');
      const work = beginWork('正在打开已保存的副本');
      try {
        const copy = await fetch('/api/projects/' + encodeURIComponent(result.projectId), {
          headers: { 'x-wing-project-key': destination },
          cache: 'no-store',
          signal: AbortSignal.timeout(14000)
        });
        const bundle = await copy.json();
        if (
          !copy.ok ||
          bundle?.project?.id !== result.projectId ||
          bundle.project.projectKey !== destination ||
          bundle.bible !== value
        ) {
          throw Error('副本已更改或暂时无法打开。');
        }
        result = { ...result, bundle };
      } catch {
        openFailed = true;
        if (current())
          notify('设定集已保存，但无法打开副本。草稿已保留，请从项目列表核对「' + result.copy.title + '」。');
      } finally {
        work.finish();
      }
    }
    const attached = current() && !openFailed;
    const follow = attached && destination && destination !== key;
    setDrafts(previous => {
      const pending = previous.get(key);
      if (!pending?.saving) return previous;
      const next = new Map(previous);
      if (openFailed) return next.set(key, { ...pending, saving: false });
      next.delete(key);
      // Only move continued typing to a new copy when this window is still following the original save.
      const target = follow && destination && !previous.has(destination) ? destination : key;
      const confirmed = destination === target ? value : undefined;
      const remaining =
        conflict !== undefined || (uncertain && confirmed === undefined)
          ? { ...pending, saving: false, conflict }
          : finishSave(pending, confirmed);
      if (remaining) next.set(target, remaining);
      return next;
    });
    if (attached && destination) {
      if (destination === key) session.saved(sent);
      onSaved(result, latest.current.get(key)?.text !== value);
      return result;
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
