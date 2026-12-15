// SPDX-License-Identifier: Apache-2.0
import { useState, type SetStateAction } from 'react';

type Attachment = { name: string; mimeType: string; dataUrl: string };
type Draft = { text: string; revision: number; attachments: Attachment[] };
const empty: Draft = { text: '', revision: 0, attachments: [] };

// Each callback retains its physical project, including FileReader and build-film completions.
export function useComposer(key: string | undefined) {
  const [drafts, set] = useState(() => new Map<string, Draft>());
  const [reading, count] = useState(0);
  const draft = (key && drafts.get(key)) || empty;
  function update(change: (current: Draft) => Draft) {
    if (!key) return;
    set((previous) => {
      const next = new Map(previous);
      const value = change(previous.get(key) ?? empty);
      if (!value.text && !value.attachments.length) next.delete(key);
      else next.set(key, value);
      return next;
    });
  }
  function setChatText(value: SetStateAction<string>) {
    update((current) => ({
      ...current,
      text: typeof value === 'string' ? value : value(current.text),
      revision: current.revision + 1
    }));
  }
  function setChatAttachments(value: SetStateAction<Attachment[]>) {
    update((current) => ({
      ...current,
      attachments: typeof value === 'function' ? value(current.attachments) : value
    }));
  }
  function confirmed() {
    // Identity matters: a newly attached file can have the same name as the one just sent.
    update((current) => ({
      ...current,
      text: current.revision === draft.revision && current.text === draft.text ? '' : current.text,
      attachments: current.attachments.filter((file) => !draft.attachments.includes(file))
    }));
  }
  return {
    chatText: draft.text,
    chatAttachments: draft.attachments,
    setChatText,
    setChatAttachments,
    confirmed,
    reading,
    startReading: () => count((n) => n + 1),
    endReading: () => count((n) => n - 1),
    pending: reading > 0 || drafts.size > 0
  };
}
