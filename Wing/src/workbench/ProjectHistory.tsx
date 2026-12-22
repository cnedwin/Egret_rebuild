// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react';
import { workFetch } from '../WorkProgress';
import { requestFailure } from './presentation';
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

/** The files of a game a creator knows by what they hold; every other goes by its name. */
const KNOWN: Record<string, string> = {
  'plan.json': '搭建计划',
  'design.md': '策划案',
  'tables.json': '数据表',
  'tuning.json': '手感参数',
  'slots.json': '图片和声音的槽位',
  'layout.json': '舞台布局',
  'release.json': '商店页',
  'wing.project.json': '游戏的介绍、路线图和版本记录',
  '.wing/revisions.json': '各版本的存档',
  '.wing/bible.md': '作品设定集',
  '.wing/journal.md': '开发日志'
};

function Scope({ files, removed = [] }: { files: string[]; removed?: string[] }) {
  const named = (file: string) => (KNOWN[file] ? `${KNOWN[file]}（${file}）` : file);
  return (
    <ul style={{ maxHeight: '26vh', overflow: 'auto', overflowWrap: 'anywhere', paddingLeft: 20 }}>
      {files.map(file => (
        <li key={file}>{named(file)}</li>
      ))}
      {removed.map(file => (
        <li key={file}>移除 {named(file)}</li>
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
    const res = await workFetch('正在核对游戏文件', `/api/projects/${encodeURIComponent(id)}/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wing-project-key': owner },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || '没能核对游戏文件，请再试一次'), { code: data.code });
    return data;
  }
  async function run(operation: () => Promise<void>) {
    if (!current()) return;
    if (blocked.current) return notify('请先保存正在编辑的内容，并等待当前任务结束。');
    setWorking(true);
    try {
      await operation();
    } catch (error) {
      if (current()) notify(requestFailure(error, '没能完成，请先看看游戏现在的样子，再试一次'));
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
      throw new Error('收到的结果不是这款游戏的，请刷新页面再看');
    props.saved(data);
  }
  async function preview(target: number) {
    const scope = await request('rollback', { revision: target, preview: true }).catch(error => {
      if (error.code !== 'REVISION_COPY_REQUIRED') throw error;
      return request('rollback', { revision: target, preview: true, copy: true });
    });
    if (!current() || !scope.preview || !scope.baseline) return;
    const copy = scope.requiresCopy;
    confirm({
      title: copy ? `复制一份，打开 r${target}` : `回退到 r${target}`,
      body: (
        <>
          {copy
            ? `另外复制一份游戏，在那一份里把下面这些文件换回 r${target} 的样子。现在这一份不变。`
            : `先备份现在的游戏，再把下面这些文件换回 r${target} 的样子。没列出来的文件不动。`}
          {scope.roadmapStays && '这个旧版本没有存路线图，路线图保持现在的样子。'}
          {scope.filesStay && '这个旧版本没有存测试、数据表和策划案，它们保持现在的样子。'}
          {scope.stepsAdded && `你后来加的步骤还在路线图里，记为没做：${scope.stepsAdded.join('、')}。`}
          {scope.stepsAside && `你收起来的步骤仍然收着：${scope.stepsAside.join('、')}。`}
          <Scope files={scope.restored} removed={scope.removed} />
        </>
      ),
      danger: !copy,
      confirmLabel: copy ? '复制一份' : '备份并回退',
      onConfirm: () => run(() => apply('rollback', { revision: target, copy, baseline: scope.baseline }))
    });
  }
  return (
    <div className="section-card">
      <div className="section-title">
        <span>版本历史</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>共 {revisions.length} 个版本</span>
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
                  {`下面这些文件一起回到 AI 修改${verb === '重做' ? '后' : '前'}的样子。这之后游戏又改过的话，什么都不会动。`}
                  <Scope files={group.files} />
                </>
              ),
              confirmLabel: verb + '这次修改',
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
        .map(row => (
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
