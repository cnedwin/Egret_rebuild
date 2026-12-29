// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from 'react';
import { RetroRig, type RigCheckpoint } from './RetroRig';
import { RetroSource, type SourceFile, type SourceCheckpoint } from './RetroSource';
import { RetroLayout, type LayoutCheckpoint } from './RetroLayout';
import { RetroShader } from './shader/RetroShader';
import { t } from './shader/text';
import { Icon } from './RetroIcon';
import type { Layout } from './retro-layout';
import './retro-workspace.css';

const tabs = { layout: 'UI 布局', rig: '骨骼动画', source: '源代码', shader: '材质与着色器' };
type Tab = keyof typeof tabs;
// The workspace is keyed by the physical project. Keep data only, never a hidden iframe or a running editor.
type Checkpoints = { rig?: RigCheckpoint; layout?: LayoutCheckpoint; source?: SourceCheckpoint };
export type EditorProps = {
  memory?: Checkpoints;
  project: {
    id: string;
    projectKey: string;
    title: string;
    isTemplate?: boolean;
    isModularTs?: boolean;
    width: number;
    height: number;
    mode: '2d' | '3d';
  };
  onSaved: (result: {
    projectId: string;
    autoForked?: boolean;
    projects?: any[];
    layout?: Layout;
    slotId?: string;
    filePath?: string;
    bundle?: any;
  }) => void;
  onState: (dirty: boolean, busy: boolean) => void;
  onContext: (summary: string) => void;
  onRefresh: () => void;
};
type Props = Omit<EditorProps, 'onContext'> & {
  slots: { id: string; label?: string; kind?: string; url?: string | null }[];
  tab: Tab;
  rigBrief?: string;
  slotId?: string;
  files: SourceFile[];
  initialFile?: string;
  origin: string;
  layout: Layout;
  onTab: (tab: Tab) => void;
  onAddSkin?: () => void;
  onAssist: (brief: string) => void;
};

export default function RetroWorkspace(props: Props) {
  const { tab, project, onState, onSaved } = props;
  const [memory] = useState<Checkpoints>(() => ({}));
  const [context, setContext] = useState('');
  const [jump, go] = useState<{ path: string; line: number; code?: string }>();
  function openSource(path: string, line: number, code?: string) {
    if (changed || locked) return window.alert('请先保存当前修改，再前往源代码。');
    go({ path, line, code });
    props.onTab('source');
  }
  const [changed, setChanged] = useState(false);
  const [locked, setLocked] = useState(false);
  const report = useCallback(
    (dirty: boolean, busy: boolean) => {
      setChanged(dirty);
      setLocked(busy);
      onState(dirty, busy);
    },
    [onState]
  );
  useEffect(() => {
    if (!changed && !locked) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [changed, locked]);
  useEffect(() => () => onState(false, false), [onState]);
  const common = { memory, project, onSaved, onState: report, onContext: setContext, onRefresh: props.onRefresh };
  return (
    <main className="retro-shell" data-testid="retro-workspace">
      <div className="rw-head">
        <nav aria-label="复古编辑器">
          {(Object.keys(tabs) as Tab[]).map(key => (
            <button
              type="button"
              key={key}
              data-testid={'retro-tab-' + key}
              aria-pressed={tab === key}
              disabled={locked}
              onClick={() => {
                if (key === 'source' && key !== tab) go(undefined);
                props.onTab(key);
              }}
            >
              <Icon name={key} size={17} />
              {key === 'shader' ? t('studio') : tabs[key]}
              {tab === key && changed && <i aria-label="尚未保存" />}
            </button>
          ))}
        </nav>
        <span className="rw-title">{project.title}</span>
        {project.isTemplate && <span className="rw-copy">模板 · 首次保存创建副本</span>}
        <button
          type="button"
          className="retro-assist"
          data-testid="retro-discuss"
          title="带上当前选择前往专业模式对话，确认后再发送"
          disabled={locked || changed}
          onClick={() =>
            props.onAssist(
              '请协助我修改《' +
                project.title +
                '》的' +
                tabs[tab] +
                (context ? '。当前选择为 ' + context : '') +
                '。我的需求是 '
            )
          }
        >
          ✧ AI 对话
        </button>
      </div>
      {tab === 'layout' ? (
        <RetroLayout
          files={props.files}
          onOpenSource={openSource}
          onAddSkin={props.onAddSkin}
          {...common}
          origin={props.origin}
          layout={props.layout}
        />
      ) : tab === 'rig' ? (
        <RetroRig
          stage={{ width: project.width, height: project.height }}
          memory={memory}
          projectId={project.id}
          projectKey={project.projectKey}
          onUseSlot={(_slot: string, code: string) => openSource('src/main.ts', 1, code)}
          slots={props.slots}
          isTemplate={!!project.isTemplate}
          initialSlotId={props.slotId}
          rigBrief={props.rigBrief}
          onSaved={onSaved}
          onState={report}
          onContext={setContext}
        />
      ) : tab === 'shader' ? (
        <RetroShader
          {...common}
          files={props.files}
          layout={props.layout}
          origin={props.origin}
          slots={props.slots}
          onAsk={props.onAssist}
        />
      ) : (
        <RetroSource
          {...common}
          files={props.files}
          initialFile={jump?.path ?? props.initialFile}
          jump={jump}
          origin={props.origin}
          layout={props.layout}
        />
      )}
    </main>
  );
}
