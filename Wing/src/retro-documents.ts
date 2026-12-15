// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
export type SourceFile = { path: string; content: string };
export type Document = SourceFile & { base?: SourceFile };
export type Position = { path: string; line: number; character: number; endLine?: number; endCharacter?: number };
export type Problem = Position & { message: string; code: number; severity: number };
export type Change = Position & { text: string };
const legacyModule = (path: string) => /^src\/.+\.ts$/.test(path) && !path.endsWith('.d.ts');
const protectedName =
  /^(?:private|secrets?|assets|backups?|node_modules|vendor|third[-_]party|__tests__|tests?|specs?)$/i;
export const editable = (path: string) =>
  legacyModule(path) &&
  !/\.(?:d|test|spec)\.ts$/i.test(path) &&
  path
    .split('/')
    .every(
      part =>
        part &&
        !protectedName.test(part) &&
        !part.startsWith('.') &&
        !/[. ]$/.test(part) &&
        !/[<>:"\\|?*\x00-\x1f]/.test(part) &&
        !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
    );

export const settingsFile = (path: string) => /\.(json|md)$/i.test(path);

export const professionalFile = (path: string, modular: boolean) =>
  settingsFile(path) || (modular ? editable(path) : path === 'game.mjs');
export const lf = (text: string) => text.replace(/\r\n?/g, '\n');
export const fromDisk = (f: SourceFile): Document => ({
  path: f.path,
  content: lf(f.content),
  base: { path: f.path, content: f.content }
});
export const modified = (doc: Document) =>
  !doc.base || doc.base.path !== doc.path || doc.content !== lf(doc.base.content);
export function offset(content: string, line: number, column: number) {
  let at = 0;
  for (let n = 0; n < line; n++) {
    const newline = content.indexOf('\n', at);
    if (newline < 0) return content.length;
    at = newline + 1;
  }
  return Math.min(content.length, at + column);
}
export function applyChanges(docs: Document[], edits: Change[], move?: { from: string; to: string }) {
  return docs.map(doc => {
    const fileEdits = edits.filter(e => e.path === doc.path);
    const renamed = move?.from === doc.path;
    if (!fileEdits.length && !renamed) return doc;
    let content = doc.content;
    let bound = content.length;
    const patches = fileEdits
      .map(e => ({
        start: offset(content, e.line, e.character),
        end: offset(content, e.endLine ?? e.line, e.endCharacter ?? e.character),
        text: e.text
      }))
      .sort((a, b) => b.start - a.start);
    for (const { start, end, text } of patches) {
      if (start > end || end > bound) throw Error('重命名范围有冲突，请检查文件。');
      content = content.slice(0, start) + text + content.slice(end);
      bound = start;
    }
    return { ...doc, path: renamed ? move.to : doc.path, content };
  });
}
export function changes(docs: Document[]) {
  const edits = [],
    creates = [],
    renames = [];
  for (const { path: filePath, base, content } of docs) {
    if (!base) {
      creates.push({ filePath, content });
      continue;
    }
    const original = { filePath: base.path, baseContent: base.content };
    if (filePath !== base.path) renames.push({ ...original, to: filePath });
    if (content !== lf(base.content)) edits.push({ ...original, content });
  }
  return { edits, creates, renames };
}
export function requestHeaders(key: string) {
  return { 'Content-Type': 'application/json', 'x-wing-project-key': key };
}
export async function language(
  project: { id: string; projectKey: string },
  files: Document[],
  name: string,
  op: string,
  position: number,
  params: Record<string, string> = {},
  signal?: AbortSignal
) {
  const doc = files.find(d => d.path === name);
  if (!doc) throw Error('请选择源文件。');
  const before = doc.content.slice(0, position);
  const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/ts-language', {
    method: 'POST',
    headers: requestHeaders(project.projectKey),
    signal,
    body: JSON.stringify({
      op,
      filePath: name,
      line: before.split('\n').length - 1,
      character: before.length - before.lastIndexOf('\n') - 1,
      files: files.map(({ path, content, base }) => ({
        path,
        content,
        ...(base && base.path !== path ? { basePath: base.path } : {})
      })),
      ...params
    })
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '无法取得编辑建议。');
  return result;
}

export function useProblems(project: { id: string; projectKey: string }, docs: Document[], path: string) {
  const [items, set] = useState<Problem[]>([]);
  const [status, report] = useState('等待检查');
  useEffect(() => {
    const controller = new AbortController();
    report('检查中…');
    const timer = setTimeout(async () => {
      try {
        const result = await language(project, docs, path, 'diagnostics', 0, {}, controller.signal);
        if (controller.signal.aborted) return;
        set(result.issues);
        report(result.issues.length ? '问题 ' + result.issues.length + (result.truncated ? '+' : '') : '类型检查通过');
      } catch {
        if (!controller.signal.aborted) {
          set([]);
          report('类型服务不可用');
        }
      }
    }, 420);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [project.id, project.projectKey, docs, path]);
  return { items, status };
}

// Old versions allowed tests in the same recovery record as game modules. Never discard either half.
function recovered(key: string) {
  try {
    const original = localStorage.getItem(key);
    if (!original) return;
    const list: Document[] = JSON.parse(original);
    if (
      !Array.isArray(list) ||
      !list.every(
        (d: Document) =>
          typeof d?.path === 'string' &&
          legacyModule(d.path) &&
          typeof d.content === 'string' &&
          (!d.base ||
            (typeof d.base.path === 'string' && legacyModule(d.base.path) && typeof d.base.content === 'string'))
      )
    )
      return;
    const drafts: Document[] = [];
    const references: Document[] = [];
    for (const doc of list) {
      const writable = editable(doc.path) && (!doc.base || editable(doc.base.path));
      (writable ? drafts : references).push(doc);
    }
    return { key, original, drafts, references };
  } catch {
    return;
  }
}

// Separate tabs keep independent crash recovery. Never rebase saved drafts onto a
// different disk version or treat a different physical project as their owner.
export function useRecovery(projectKey: string, docs: Document[]) {
  const prefix = 'wing-retro-src:' + projectKey + ':';
  const owner = useRef('');
  const [offer, show] = useState<ReturnType<typeof recovered> | null>(null);
  const [references, keep] = useState<Document[]>([]);
  useEffect(() => {
    // Avoid offering (or deleting) a draft that another live tab still owns.
    let active = true;
    let release: () => void = () => {};
    const key = prefix + Date.now() + ':' + crypto.randomUUID();
    owner.current = key;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    async function scan() {
      try {
        const locks = await navigator.locks?.query().catch(() => undefined);
        if (!active) return;
        const busy = new Set([...(locks?.held ?? []), ...(locks?.pending ?? [])].map(item => item.name));
        const now = Date.now();
        const found = Object.keys(localStorage)
          .filter(k => k.startsWith(prefix))
          .sort()
          .reverse();
        let match;
        const retained: Document[] = [];
        for (const k of found) {
          if (k === key || busy.has(k)) continue;
          if (now - Number(k.slice(prefix.length).split(':')[0]) > 7 * 86400000) {
            localStorage.removeItem(k);
            continue;
          }
          const record = recovered(k);
          if (!record) continue;
          if (!match && record.drafts.length) match = record;
          for (const doc of record.references) retained.push(doc);
        }
        keep(retained);
        show(match ?? null);
      } catch {}
    }
    void navigator.locks?.request(key, () => held).catch(() => {});
    void scan();
    return () => {
      active = false;
      release();
    };
  }, [projectKey]);
  const [failed, warn] = useState(false);
  const saved = useRef(false);
  const pending = useRef<typeof offer>(null);
  function forget(record: typeof offer) {
    if (record)
      try {
        if (localStorage.getItem(record.key) !== record.original) return;
        if (record.references.length) localStorage.setItem(record.key, JSON.stringify(record.references));
        else localStorage.removeItem(record.key);
      } catch {}
  }
  function clear() {
    try {
      if (owner.current) localStorage.removeItem(owner.current);
    } catch {}
    forget(pending.current);
    pending.current = null;
  }
  function accept() {
    pending.current = offer;
    show(null);
  }
  function dismiss() {
    forget(offer);
    show(null);
  }
  useEffect(() => {
    saved.current = false;
    const draft = docs.filter(modified);
    if (!draft.length) {
      clear();
      warn(false);
      return;
    }
    const persist = () => {
      if (saved.current) return;
      try {
        if (!owner.current) owner.current = prefix + Date.now() + ':' + crypto.randomUUID();
        localStorage.setItem(owner.current, JSON.stringify(draft));
        forget(pending.current);
        pending.current = null;
        warn(false);
      } catch {
        warn(true);
      }
    };
    const timer = setTimeout(persist, 300);
    window.addEventListener('pagehide', persist);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', persist);
    };
  }, [docs, projectKey]);
  useEffect(() => () => clear(), []);
  return {
    offer,
    references,
    failed,
    accept,
    dismiss,
    clear: () => {
      saved.current = true;
      clear();
    }
  };
}
