// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import type { BuildSnapshot } from './BuildPanel';
import { buildHeadline } from './BuildPanel';
import type { ConfirmRequest } from './ConfirmDialog';
import type { ServiceRow } from './ServicesCard';
import { ServicesCard } from './ServicesCard';
import type { TemplateCard } from './TemplateGallery';
import { TemplateGallery } from './TemplateGallery';

/** A project as the hub lists it. */
export interface HubProject extends TemplateCard {
  diskPath?: string;
  isModularTs?: boolean;
  backupCount?: number;
  revision?: number;
  storageSource?: string;
}

/** What the hub shows of a game's health (`healthSummary` in `server/game-health.mjs`). */
interface HealthSummary {
  readiness: { passed: number; total: number };
  milestones: { done: number; total: number };
  lastBuildAt: string | null;
  openIssues: number | null;
  version: string;
}

interface TrashItem {
  entryId: string;
  id: string;
  title: string;
  deletedAt: string;
  external: boolean;
  path: string;
}

function when(at: string | null | undefined) {
  if (!at) return '';
  const time = new Date(at);
  return Number.isNaN(time.getTime())
    ? ''
    : time.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The kind of a game, as its card says: 3D, or 2D upright or wide. */
function kindOf(project: HubProject) {
  return project.mode === '3d' ? '3D' : project.aspect === '9:16' ? '2D 竖屏' : '2D 横屏';
}

/**
 * The project hub, a page of its own: the creator's games first, each with how far it is built, how ready it is for
 * players and whether a build works on it; the projects deleted lately, which can be put back; the official templates;
 * and, folded away, where projects are kept. The first time Wing opens, it also shows what Wing found to make games with.
 */
export function ProjectHub({
  catalog,
  activeId,
  running,
  services,
  firstRun,
  privacyNotice,
  onClose,
  onNewGame,
  onOpenProject,
  onFork,
  onRename,
  onReveal,
  onDelete,
  onOpenAi,
  onSaveRoot,
  onOpenExternal,
  pickFolder,
  pickingFolder,
  onCatalog,
  confirm,
  notify,
  onOpenQueue,
  refreshKey
}: {
  catalog: { userWorkspaceRoot: string; userProjects: HubProject[]; templates: HubProject[] };
  activeId: string;
  running: BuildSnapshot[];
  services: ServiceRow[] | undefined;
  firstRun: boolean;
  privacyNotice?: React.ReactNode;
  onClose: (() => void) | null;
  onNewGame: () => void;
  onOpenProject: (id: string) => void;
  onFork: (project: HubProject, title?: string) => void;
  onRename: (id: string, title: string, projectKey?: string) => Promise<boolean>;
  onReveal: (diskPath?: string) => void;
  onDelete: (project: HubProject) => void;
  onOpenAi: (tab: string) => void;
  onSaveRoot: (root: string) => Promise<void>;
  onOpenExternal: (folder: string) => Promise<boolean>;
  pickFolder: (key: string, title: string) => Promise<string | null>;
  pickingFolder: string | null;
  onCatalog: (data: any) => void;
  confirm: (request: ConfirmRequest) => void;
  notify: (text: string) => void;
  /** Opens the build queue: every build of this Wing, across projects. */
  onOpenQueue?: () => void;
  /** Changes when the projects changed, for their summaries and the bin to be read again. */
  refreshKey: unknown;
}) {
  const [summaries, setSummaries] = useState<Record<string, HealthSummary>>({});
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [renaming, setRenaming] = useState<{ id: string; title: string; projectKey?: string } | null>(null);
  const [rootDraft, setRootDraft] = useState(catalog.userWorkspaceRoot);
  const [folderDraft, setFolderDraft] = useState('');

  useEffect(() => setRootDraft(catalog.userWorkspaceRoot), [catalog.userWorkspaceRoot]);

  useEffect(() => {
    let live = true;
    fetch('/api/health-summary')
      .then(response => response.json())
      .then(data => live && setSummaries(data.summaries || {}))
      .catch(() => {});
    fetch('/api/trash')
      .then(response => response.json())
      .then(data => live && setTrash(Array.isArray(data.items) ? data.items : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refreshKey, catalog.userProjects.length]);

  async function restore(item: TrashItem) {
    const response = await fetch(`/api/trash/${encodeURIComponent(item.entryId)}/restore`, { method: 'POST' });
    const data = await response.json();
    if (!response.ok) {
      notify(data.error || '恢复失败');
      return;
    }
    setTrash(data.items || []);
    onCatalog(data);
    notify(`已恢复《${item.title}》`);
  }

  function purge(item: TrashItem) {
    confirm({
      title: `永久删除《${item.title}》？`,
      body: item.external
        ? '它会从最近删除里移除。原来的文件夹不会被删除。'
        : '项目文件夹和它的全部快照都会被删除，无法恢复。',
      confirmLabel: '永久删除',
      danger: true,
      onConfirm: async () => {
        const response = await fetch(`/api/trash/${encodeURIComponent(item.entryId)}/purge`, { method: 'POST' });
        const data = await response.json();
        if (response.ok) setTrash(data.items || []);
        else notify(data.error || '删除失败');
      }
    });
  }

  const runningFor = (id: string) => running.find(build => build.projectId === id) ?? null;
  const creating = running.filter(build => !build.projectId && build.kind === 'create');

  return (
    <div className="hub-page" data-testid="project-hub">
      <div className="hub-inner">
        <header className="hub-head">
          <div>
            <h1>项目主页</h1>
            <p>你的游戏、最近删除的项目和官方模板都在这里。</p>
          </div>
          <div className="hub-head-actions">
            {onClose && (
              <button type="button" data-testid="hub-back" onClick={onClose}>
                回到工作台
              </button>
            )}
            {onOpenQueue && (
              <button type="button" data-testid="hub-open-queue" onClick={onOpenQueue}>
                构建队列{running.length ? `（${running.length} 个进行中）` : ''}
              </button>
            )}
            <button type="button" className="btn-primary" data-testid="hub-new-game" onClick={onNewGame}>
              新建游戏
            </button>
          </div>
        </header>

        {privacyNotice}
        {firstRun && services && (
          <div className="hub-note" style={{ marginTop: -4 }}>
            已检测本机 AI 与生成服务（{services.filter(r => r.state === 'ok').length}/{services.length}{' '}
            项就绪，详情见下方「AI 与生成服务」卡片，缺少的服务不影响直接开玩或克隆模板）。
          </div>
        )}

        <section className="hub-section" data-testid="hub-my-projects">
          <header>
            <h2>我的项目</h2>
            <span className="hub-note">{catalog.userProjects.length} 个 · 每次修改都会自动保存快照</span>
          </header>
          {creating.map(build => (
            <div key={build.id} className="hub-creating" data-testid="hub-creating">
              <span className="agent-progress-dot" aria-hidden="true" />
              正在制作新游戏「{build.title}」：{buildHeadline(build)}
            </div>
          ))}
          {catalog.userProjects.length === 0 ? (
            <div className="hub-empty">
              还没有你自己的项目。点「新建游戏」用一句话描述你想做的游戏，或从下面的官方模板克隆一份来改。
            </div>
          ) : (
            <div className="hub-grid">
              {catalog.userProjects.map(project => {
                const summary = summaries[project.id];
                const build = runningFor(project.id);
                return (
                  <article
                    key={project.id}
                    data-testid={`user-proj-card-${project.id}`}
                    className={`hub-card ${project.id === activeId ? 'active-proj' : ''}`}
                  >
                    <div className="hub-card-title">
                      {renaming?.id === project.id ? (
                        <form
                          className="hub-rename"
                          onSubmit={async event => {
                            event.preventDefault();
                            if (await onRename(renaming.id, renaming.title, renaming.projectKey))
                              setRenaming(current => (current === renaming ? null : current));
                          }}
                        >
                          <input
                            className="field-input"
                            aria-label="新的项目名"
                            value={renaming.title}
                            autoFocus
                            onChange={event => setRenaming({ ...renaming, title: event.target.value })}
                          />
                          <button type="submit">保存</button>
                          <button type="button" onClick={() => setRenaming(null)}>
                            取消
                          </button>
                        </form>
                      ) : (
                        <>
                          <strong>{project.title}</strong>
                          <span className="cap-badge">{kindOf(project)}</span>
                        </>
                      )}
                    </div>
                    <div className="hub-card-health" data-testid={`hub-health-${project.id}`}>
                      {build ? (
                        <span className="hub-building">
                          <span className="agent-progress-dot" aria-hidden="true" />
                          构建中：{buildHeadline(build)}
                        </span>
                      ) : summary ? (
                        <>
                          {summary.milestones.total > 0 && (
                            <span>
                              第 {summary.milestones.done}/{summary.milestones.total} 步
                            </span>
                          )}
                          <span>
                            上线准备 {summary.readiness.passed}/{summary.readiness.total}
                          </span>
                          {summary.openIssues ? <span className="warn">{summary.openIssues} 个评审问题</span> : null}
                        </>
                      ) : null}
                    </div>
                    <div className="hub-card-meta" title={project.diskPath}>
                      {summary?.lastBuildAt ? `上次构建 ${when(summary.lastBuildAt)} · ` : ''}
                      {project.backupCount ?? 0} 份快照 · 修订 r{project.revision || 1}
                    </div>
                    <div className="hub-card-actions">
                      <button type="button" className="hub-open" onClick={() => onOpenProject(project.id)}>
                        打开
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRenaming({ id: project.id, title: project.title, projectKey: project.projectKey })
                        }
                      >
                        重命名
                      </button>
                      <button type="button" onClick={() => onFork(project, `${project.title} · 副本`)}>
                        复制
                      </button>
                      <button
                        type="button"
                        data-testid={`btn-reveal-proj-${project.id}`}
                        onClick={() => onReveal(project.diskPath)}
                        title="在资源管理器或访达中打开项目文件夹"
                      >
                        文件夹
                      </button>
                      <a
                        href={`/api/projects/${encodeURIComponent(project.id)}/export/backup.zip${project.projectKey ? '?projectKey=' + project.projectKey : ''}`}
                        download={`${project.id}-backup.zip`}
                      >
                        备份
                      </a>
                      <button
                        type="button"
                        className="btn-danger-text"
                        data-testid={`btn-delete-proj-${project.id}`}
                        disabled={Boolean(build)}
                        title={build ? '正在构建，先停止构建再删除' : undefined}
                        onClick={() => onDelete(project)}
                      >
                        删除
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {trash.length > 0 && (
          <details className="hub-section hub-trash" data-testid="hub-trash">
            <summary>
              最近删除（{trash.length}）<span className="hub-note">保留 30 天，可以恢复</span>
            </summary>
            <ul>
              {trash.map(item => (
                <li key={item.entryId} data-testid={`trash-${item.id}`}>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {when(item.deletedAt)} 删除{item.external ? ' · 文件夹仍在原处' : ''}
                    </small>
                  </span>
                  <button type="button" data-testid={`trash-restore-${item.id}`} onClick={() => void restore(item)}>
                    恢复
                  </button>
                  <button type="button" className="btn-danger-text" onClick={() => purge(item)}>
                    永久删除
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        <section className="hub-section" data-testid="hub-templates">
          <header>
            <h2>官方模板</h2>
            <span className="hub-note">模板是只读的；克隆后得到一份你自己的项目</span>
          </header>
          <TemplateGallery
            templates={catalog.templates}
            activeId={activeId}
            onFork={onFork}
            onPlay={id => onOpenProject(id)}
          />
        </section>

        {firstRun ? (
          <ServicesCard
            rows={services}
            onOpen={onOpenAi}
            testId="hub-services"
            intro="Wing 在这台电脑上找到的写游戏的 AI 和生成服务。缺少的服务不影响开始，只会让对应的内容简单一些。"
          />
        ) : (
          services && (
            <details className="hub-section hub-folders">
              <summary>AI 与生成服务</summary>
              <ServicesCard rows={services} onOpen={onOpenAi} testId="hub-services" />
            </details>
          )
        )}

        <details className="hub-section hub-folders" data-testid="hub-folders">
          <summary>项目存放位置</summary>
          <form
            className="hub-folder-row"
            onSubmit={event => {
              event.preventDefault();
              if (rootDraft.trim()) void onSaveRoot(rootDraft.trim());
            }}
          >
            <label htmlFor="hub-root">新项目存放在</label>
            <input
              id="hub-root"
              type="text"
              data-testid="workspace-root-input"
              className="field-input"
              value={rootDraft}
              onChange={event => setRootDraft(event.target.value)}
              placeholder="例如 D:\MyGames"
            />
            <button
              type="button"
              data-testid="btn-browse-ws-root"
              disabled={Boolean(pickingFolder)}
              onClick={async () => {
                const picked = await pickFolder('ws-root', '选择新项目的存放文件夹');
                if (picked) setRootDraft(picked);
              }}
            >
              {pickingFolder === 'ws-root' ? '选择中…' : '浏览…'}
            </button>
            <button type="submit" data-testid="btn-save-workspace-root">
              保存
            </button>
          </form>
          <form
            className="hub-folder-row"
            onSubmit={async event => {
              event.preventDefault();
              if (folderDraft.trim() && (await onOpenExternal(folderDraft.trim()))) setFolderDraft('');
            }}
          >
            <label htmlFor="hub-open-folder">打开电脑上已有的游戏文件夹</label>
            <input
              id="hub-open-folder"
              type="text"
              data-testid="open-external-input"
              className="field-input"
              value={folderDraft}
              onChange={event => setFolderDraft(event.target.value)}
              placeholder="项目文件夹路径"
            />
            <button
              type="button"
              data-testid="btn-browse-external-project"
              disabled={Boolean(pickingFolder)}
              onClick={async () => {
                const picked = await pickFolder('ext-open', '选择要打开的白鹭 7 游戏项目文件夹');
                if (picked) setFolderDraft(picked);
              }}
            >
              {pickingFolder === 'ext-open' ? '选择中…' : '浏览…'}
            </button>
            <button type="submit" data-testid="btn-open-external-folder">
              打开
            </button>
          </form>
        </details>
      </div>
    </div>
  );
}
