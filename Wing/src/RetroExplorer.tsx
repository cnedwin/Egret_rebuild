// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { workbenchFetch as fetch } from './workbench/request';
import { modified, type Document } from './retro-documents';
import { Icon } from './RetroIcon';
import './workbench/code-explorer.css';

type Project = { id: string; projectKey: string; revision?: number; isModularTs?: boolean };
type Entry = { path: string; editable: boolean; reason?: string; dirty?: boolean };
type Folder = { folders: Map<string, Folder>; files: Entry[] };
const folder = (): Folder => ({ folders: new Map(), files: [] });

function tree(entries: Entry[], query: string) {
  const root = folder();
  let count = 0;
  const search = query.trim().toLowerCase();
  for (const entry of entries) {
    if (!entry.path.toLowerCase().includes(search)) continue;
    let parent = root;
    for (const name of entry.path.split('/').slice(0, -1)) {
      if (!parent.folders.has(name)) parent.folders.set(name, folder());
      parent = parent.folders.get(name)!;
    }
    if (entry.path === 'src/main.ts') parent.files.unshift(entry);
    else parent.files.push(entry);
    count++;
  }
  return { root, count };
}

async function read(project: Project, request: string, signal: AbortSignal) {
  const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/code-' + request, {
    headers: { 'x-wing-project-key': project.projectKey },
    signal,
    cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '读取失败，请刷新后重试。');
  if (data.projectKey !== project.projectKey) throw Error('工程已切换，请重新打开。');
  return data;
}

// Keep the active TypeScript buffer, caret, undo history and preview mounted behind a separate reader.
export function CodeReader({
  project,
  entry,
  close,
  draft
}: {
  project: Project;
  entry: Entry;
  close: () => void;
  draft?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState<string | undefined>(draft);
  const [error, fail] = useState('');
  const [copy, label] = useState('复制代码');
  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  useEffect(() => {
    if (draft !== undefined) return;
    const controller = new AbortController();
    read(project, 'file?path=' + encodeURIComponent(entry.path), controller.signal)
      .then(data => {
        if (data.path !== entry.path || typeof data.content !== 'string') throw Error('文件已变更，请刷新目录。');
        if (!controller.signal.aborted) setContent(data.content);
      })
      .catch(err => {
        if (!controller.signal.aborted) fail(err.message || '无法读取文件。');
      });
    return () => controller.abort();
  }, [project.id, project.projectKey, entry.path, draft]);
  return (
    <dialog
      ref={dialog}
      className="code-reader"
      data-testid="code-reader"
      aria-label={'只读查看 ' + entry.path}
      onClose={event => {
        // StrictMode can reopen this panel before the previous close event arrives.
        if (!event.currentTarget.open) close();
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault();
      }}
    >
      <header>
        <strong>{entry.path}</strong>
        <button
          type="button"
          disabled={content === undefined}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(content!);
              label('已复制');
            } catch {
              label('请选中后复制');
            }
          }}
        >
          {copy}
        </button>
        <button type="button" onClick={() => dialog.current?.close()}>
          关闭
        </button>
      </header>
      <p>
        <b>只读</b>
        {entry.reason || '此文件可供参考，不参与当前编辑和保存。'}
      </p>
      {content !== undefined ? (
        <pre tabIndex={0} aria-label="文件内容">
          <code>{content}</code>
        </pre>
      ) : (
        <p role="status">{error || '正在读取文件…'}</p>
      )}
    </dialog>
  );
}

type Props = {
  project: Project;
  drafts?: Document[];
  snapshot?: { path: string }[];
  busy: boolean;
  active: string;
  open?: (path: string) => void;
  create?: () => void;
  move?: () => void;
  initialRead?: string;
};

export default function CodeExplorer({
  project,
  drafts,
  snapshot,
  busy,
  active,
  open,
  create,
  move,
  initialRead
}: Props) {
  const [query, filter] = useState('');
  const [index, update] = useState<Entry[]>([]);
  const [error, fail] = useState('');
  const [loading, wait] = useState(true);
  const [refresh, reload] = useState(0);
  const [reader, inspect] = useState<Entry | undefined>(() =>
    initialRead ? { path: initialRead, editable: false } : undefined
  );
  useEffect(() => {
    const controller = new AbortController();
    wait(true);
    fail('');
    read(project, 'tree', controller.signal)
      .then(data => {
        if (!Array.isArray(data.files)) throw Error('无法读取代码目录。');
        if (!controller.signal.aborted) update(data.files);
      })
      .catch(err => {
        if (!controller.signal.aborted) fail(err.message || '无法读取代码目录。');
      })
      .finally(() => {
        if (!controller.signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [project.id, project.projectKey, project.revision, project.isModularTs, refresh]);

  // A pending rename replaces its original path in this window only. Read-only files never enter a change set.
  const entries = useMemo(() => {
    if (!drafts) return index;
    const map = new Map(index.map(item => [item.path, item]));
    for (const doc of drafts) {
      if (doc.base && doc.path !== doc.base.path) map.delete(doc.base.path);
      if (map.get(doc.path)?.editable !== false)
        map.set(doc.path, { path: doc.path, editable: true, dirty: modified(doc) });
    }
    return [...map.values()];
  }, [index, drafts]);
  const available = drafts ?? snapshot;
  const paths = useMemo(() => available && new Set(available.map(doc => doc.path)), [available]);
  const { root, count } = useMemo(() => tree(entries, query), [entries, query]);
  const branch = (node: Folder): React.ReactNode => (
    <>
      {node.files.map(entry => {
        const path = entry.path;
        const canEdit = !!open && entry.editable && (!paths || paths.has(path));
        const name = path.slice(path.lastIndexOf('/') + 1);
        return (
          <button
            key={path}
            type="button"
            aria-label={path}
            aria-pressed={active === path}
            data-testid={'tree-file-' + path}
            data-editable={canEdit}
            className={'module-tree-item' + (active === path ? ' active' : '')}
            title={path + (canEdit ? '' : ' · 只读 · ' + (entry.reason || '当前编辑器仅供查看'))}
            disabled={busy}
            onClick={() =>
              canEdit
                ? open(path)
                : inspect(
                    entry.editable && open
                      ? { ...entry, reason: '这是从外部新增的文件。保留草稿并重新载入工程后可编辑。' }
                      : entry
                  )
            }
          >
            <span>{name}</span>
            <small>{entry.dirty ? '●' : canEdit ? (name.endsWith('.ts') ? 'TS' : 'JS') : '只读'}</small>
          </button>
        );
      })}
      {[...node.folders]
        .sort(([a], [b]) => Number(b === 'src') - Number(a === 'src') || a.localeCompare(b))
        .map(([name, child]) => (
          <details key={name} open>
            <summary>{name}</summary>
            {branch(child)}
          </details>
        ))}
    </>
  );

  return (
    <aside className="code-tree rs-tree" data-testid="code-tree">
      <header>
        <strong>工程代码</strong>
        <small>
          {query ? count + '/' : ''}
          {entries.length}
        </small>
        <button
          type="button"
          aria-label="刷新代码目录"
          title="刷新代码目录"
          disabled={busy || loading}
          onClick={() => reload(n => n + 1)}
        >
          <Icon name="reload" size={14} />
        </button>
      </header>
      {create && move && (
        <div className="rs-file-tools">
          <button type="button" onClick={create} disabled={busy} data-testid="retro-file-add">
            ＋ 新文件
          </button>
          <button
            type="button"
            onClick={move}
            disabled={busy || active === 'src/main.ts'}
            title="同步更新相对导入"
            data-testid="retro-file-move"
          >
            重命名
          </button>
        </div>
      )}
      <input
        aria-label="筛选源码"
        type="search"
        placeholder="按文件名或路径筛选"
        value={query}
        onChange={event => filter(event.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      <nav aria-label="工程文件" aria-busy={loading} key={query ? 'filtered' : 'all'}>
        {branch(root)}
        {!count && !error && <p role="status">{loading ? '正在读取…' : '没有匹配的代码文件'}</p>}
      </nav>
      {reader && (
        <CodeReader
          project={project}
          entry={reader.reason ? reader : (index.find(file => file.path === reader.path) ?? reader)}
          close={() => inspect(undefined)}
        />
      )}
    </aside>
  );
}
