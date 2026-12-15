// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react';
import { modified, type Document } from './retro-documents';
import { Icon } from './RetroIcon';

type Folder = { name: string; folders: Map<string, Folder>; files: Document[] };
function folder(name: string): Folder {
  return { name, folders: new Map(), files: [] };
}
function buildTree(docs: Document[], filter: string) {
  const root = folder('src');
  for (const doc of docs) {
    if (!doc.path.toLowerCase().includes(filter.toLowerCase())) continue;
    const parts = doc.path.split('/').slice(1, -1);
    let parent = root;
    for (const name of parts) {
      if (!parent.folders.has(name)) parent.folders.set(name, folder(name));
      parent = parent.folders.get(name)!;
    }
    parent.files.push(doc);
  }
  return root;
}
type Props = {
  docs: Document[];
  busy: boolean;
  active: string;
  open: (path: string) => void;
  create: () => void;
  move: () => void;
};
export function RetroExplorer({ docs, busy, active, open, create, move }: Props) {
  const [query, filter] = useState('');
  const root = useMemo(() => buildTree(docs, query), [docs, query]);
  function branch(node: Folder): React.ReactNode {
    return (
      <details open key={node.name}>
        <summary>{node.name}</summary>
        {node.files.map(f => (
          <button
            key={f.path}
            type="button"
            disabled={busy}
            aria-label={f.path}
            title={f.path}
            aria-pressed={f.path === active}
            onClick={() => open(f.path)}
          >
            <b>{modified(f) ? '●' : 'TS'}</b>
            <span>{f.path.split('/').pop()}</span>
          </button>
        ))}
        {[...node.folders.values()].map(branch)}
      </details>
    );
  }
  return (
    <aside className="rw-pane rs-tree">
      <h3>
        <Icon name="layers" />
        工程资源管理器 <small>{docs.length}</small>
      </h3>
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
      <input aria-label="筛选源码" placeholder="筛选文件…" value={query} onChange={e => filter(e.target.value)} />
      <nav aria-label="工程文件">{branch(root)}</nav>
    </aside>
  );
}
