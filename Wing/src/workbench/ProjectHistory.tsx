// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react';
import { workFetch } from '../WorkProgress';
import type { ConfirmRequest } from '../ConfirmDialog';

type Revision = { revision: number; summary: string };
type Group = { operationId: string; seq: number; direction: 'undo' | 'redo'; files: string[] };
interface Props {
  id: string;
  owner: string;
  revision: number;
  revisions: Revision[];
  group?: Group;
  dirty: boolean;
  current: () => boolean;
  canCompare: (revision: number) => boolean;
  compare: (revision: number) => void;
  confirm: (request: ConfirmRequest) => void;
  saved: (data: any) => void;
  notify: (message: string) => void;
}

function Scope({ files, removed = [] }: { files: string[]; removed?: string[] }) {
  return (
    <ul style={{ maxHeight: '26vh', overflow: 'auto', overflowWrap: 'anywhere', paddingLeft: 20 }}>
      {files.map((file) => (
        <li key={file}>{file}</li>
      ))}
      {removed.map((file) => (
        <li key={file}>移除 {file}</li>
      ))}
    </ul>
  );
}

export function ProjectHistory(props: Props) {
  const { id, owner, revision, revisions, group, compare, current, confirm, notify } = props;
  const [working, setWorking] = useState(false);
  const blocked = useRef(props.dirty);
  blocked.current = props.dirty;
  const verb = group?.direction === 'redo' ? '重做' : '撤销';

  async function request(route: string, body: object) {
    const res = await workFetch('正在核对工程文件', `/api/projects/${encodeURIComponent(id)}/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wing-project-key': owner },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || '未能核对工程状态。'), { code: data.code });
    return data;
  }
  async function run(operation: () => Promise<void>) {
    if (!current()) return;
    if (blocked.current) return notify('请先保存正在编辑的内容，并等待当前任务结束。');
    setWorking(true);
    try {
      await operation();
    } catch (error) {
      if (current()) notify(error instanceof Error ? error.message : '操作未确认，请重新核对工程。');
    } finally {
      setWorking(false);
    }
  }
  async function apply(route: string, body: object) {
    const data = await request(route, body);
    if (!current()) return;
    const saved = data.bundle?.project;
    if (
      !saved?.projectKey ||
      (data.autoForked ? saved.id !== data.projectId || saved.id === id : saved.id !== id || saved.projectKey !== owner)
    )
      throw new Error('收到的结果与打开的工程不符，请重新核对。');
    props.saved(data);
  }
  async function preview(target: number) {
    const scope = await request('rollback', { revision: target, preview: true }).catch((error) => {
      if (error.code !== 'REVISION_COPY_REQUIRED') throw error;
      return request('rollback', { revision: target, preview: true, copy: true });
    });
    if (!current() || !scope.preview || !scope.baseline) return;
    const copy = scope.requiresCopy;
    confirm({
      title: copy ? `在新副本中打开 r${target}` : `还原到 r${target}`,
      body: (
        <>
          {copy
            ? '只在独立副本中还原以下文件，当前工程保持不变。'
            : '先备份当前工程，再还原以下文件。列表外的源码和资源保留。'}
          <Scope files={scope.restored} removed={scope.removed} />
        </>
      ),
      danger: !copy,
      confirmLabel: copy ? '创建副本' : '备份并还原',
      onConfirm: () => run(() => apply('rollback', { revision: target, copy, baseline: scope.baseline }))
    });
  }
  return (
    <div className="section-card">
      <div className="section-title">
        <span>可回溯版本历史</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>共 {revisions.length} 个快照</span>
      </div>
      {group && (
        <button
          type="button"
          className="btn-secondary"
          data-testid="agent-change"
          disabled={working}
          onClick={() =>
            confirm({
              title: verb + '上次 AI 修改',
              body: (
                <>
                  将一起{verb}下列文件的修改。内容发生冲突时会保留当前文件。
                  <Scope files={group.files} />
                </>
              ),
              confirmLabel: verb + '这组修改',
              danger: true,
              onConfirm: () =>
                run(() =>
                  apply('agent-change', { operationId: group.operationId, seq: group.seq, direction: group.direction })
                )
            })
          }
        >
          {verb}上次 AI 修改 · {group.files.length} 个文件
        </button>
      )}
      {revisions
        .slice()
        .reverse()
        .map((row) => (
          <div key={row.revision} className="taste-tag">
            <div>
              <strong style={{ color: 'var(--accent-text)' }}>r{row.revision}</strong> · {row.summary}
            </div>
            {row.revision !== revision && (
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  disabled={!props.canCompare(row.revision)}
                  onClick={() => compare(row.revision)}
                >
                  对比
                </button>
                <button
                  type="button"
                  data-testid={`rollback-${row.revision}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  disabled={working}
                  onClick={() => run(() => preview(row.revision))}
                >
                  回退
                </button>
              </div>
            )}
          </div>
        ))}
    </div>
  );
}
