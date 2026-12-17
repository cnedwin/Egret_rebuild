// SPDX-License-Identifier: Apache-2.0
import { useVersionWriter } from './workbench/git-editor';
import { workbenchFetch as fetch } from './workbench/request';
import { beginWork } from './WorkProgress';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { drivesArtwork, editRig, type RigCommand } from '../server/retro-rig-edit.mjs';
import {
  bakeMix,
  copyKeys,
  moveVertex,
  pasteKeys,
  poseContext,
  slotSnippet,
  solveIK,
  type KeyGroup
} from './retro-rig-actions';
import { ClipCreator, CreateRig, RetargetPanel, type RetargetResult } from './retro-rig-assets';
import { MeshOverlay, type MeshSelection } from './retro-rig-mesh';
import { RetroRigPanel, type RigPanel } from './retro-rig-panel';
import { SpringPanel } from './retro-rig-spring';
import { ExpressionPanel } from './retro-rig-expression';
import { MotionPanel, MotionReview, motionIssue, type MotionDraft } from './retro-rig-motion';
import { RetroAssistant } from './RetroAssistant';
import { Icon } from './RetroIcon';
import {
  applyPose,
  at,
  channels,
  editTrack,
  locked,
  localDelta,
  nativeRig,
  readableRig,
  sameTime,
  tracksOf
} from './retro-rig-model';
import type { Animations, Channel, Cursor, Document } from './retro-rig-model';
import { createRigView, type Frame, type Joint, type Mesh, type Point, type RigSource } from './retro-rig-view';
import './retro-rig.css';

type Slot = {
  id: string;
  label?: string;
  kind?: string;
  url?: string | null;
  file?: string | null;
  previewUrl?: string | null;
  glbUrl?: string | null;
  taskId?: string | null;
  spineMeta?: unknown;
  bonesMeta?: unknown;
};
type Saved = { projectId: string; slotId: string; autoForked?: boolean; projects?: any[] };
type Loaded = RigSource & Saved & { version: string; warnings?: string[] };
type Props = {
  memory?: { rig?: RigCheckpoint };
  projectId: string;
  projectKey: string;
  stage?: { width: number; height: number };
  onUseSlot?: (slotId: string, code: string) => void;
  slots: Slot[];
  isTemplate: boolean;
  initialSlotId?: string;
  rigBrief?: string;
  onContext?: (summary: string) => void;
  onSaved: (result: Saved) => void;
  onState: (dirty: boolean, busy: boolean) => void;
};
const trackNames: Record<Channel, string> = {
  rotate: '旋转',
  translatex: '位移 X',
  translatey: '位移 Y',
  scalex: '缩放 X',
  scaley: '缩放 Y'
};
const labels = new Map(
  Object.entries({
    root: '根骨骼',
    torso: '躯干',
    body: '躯干',
    neck: '颈部',
    jaw: '下颌',
    flame: '火焰',
    tail: '尾巴',
    tail_end: '尾尖',
    wing: '近翼',
    wing_far: '远翼',
    farwing: '远翼',
    farhind: '远侧后腿',
    farfore: '远侧前腿',
    hind: '近侧后腿',
    fore: '近侧前腿',
    tailtip: '尾尖',
    claw: '近侧前爪',
    far_claw: '远侧前爪',
    back_foot: '远侧后腿',
    haunch: '近侧后腿',
    ruff: '颈毛',
    ear: '近耳',
    far_ear: '远耳',
    fore_leg: '近前腿',
    far_fore_leg: '远前腿',
    fore_shin: '近前小腿',
    far_fore_shin: '远前小腿',
    fore_paw: '近前爪',
    far_fore_paw: '远前爪',
    hind_leg: '近后腿',
    far_hind_leg: '远后腿',
    hind_calf: '近后小腿',
    far_hind_calf: '远后小腿',
    hind_shin: '近后跗骨',
    far_hind_shin: '远后跗骨',
    hind_paw: '近后爪',
    far_hind_paw: '远后爪',
    head: '头部',
    front_hand: '手掌',
    cape: '披风',
    held: '持物',
    arm_front: '前臂',
    arm_back: '后臂',
    leg_front: '前腿',
    leg_back: '后腿'
  })
);
// Keep screen left and right consistent with the portrait import overlay.
const portraitLabels = new Map<string, string>([
  ...labels,
  ['ground_shadow', '地面投影'],
  ['arm_back', '左上臂'],
  ['back_hand', '左前臂'],
  ['arm_front', '右上臂'],
  ['front_hand', '右前臂'],
  ['leg_back', '左大腿'],
  ['back_shin', '左小腿'],
  ['leg_front', '右大腿'],
  ['front_shin', '右小腿']
]);
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const display = (value: number) => String(Math.round(value * 1000) / 1000);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RetroRig(props: Props) {
  return <RigProject key={props.projectId} {...props} />;
}

function RigProject({
  memory,
  projectId,
  projectKey,
  onUseSlot,
  stage,
  slots,
  isTemplate,
  initialSlotId,
  rigBrief,
  onSaved,
  onState,
  onContext
}: Props) {
  const native = slots.filter(s => s.kind === 'spine2d' && /\.bones\.json$/.test(s.url || ''));
  const usable = [...native, ...slots.filter(s => s.kind === 'spine2d' && /\.spine\.json$/.test(s.url || ''))];
  const empty = slots.filter(
    s =>
      s.kind === 'spine2d' &&
      !s.file &&
      !s.url &&
      !s.previewUrl &&
      !s.glbUrl &&
      !s.taskId &&
      !s.spineMeta &&
      !s.bonesMeta
  );
  const first = usable.find(s => s.id === memory?.rig?.slotId) ?? usable.find(s => s.id === initialSlotId) ?? usable[0];
  const [slot, setSlot] = useState(rigBrief === undefined ? (first?.id ?? '') : '');
  const [source, setSource] = useState<Loaded | null>(null);
  const [skin, setSkin] = useState('');
  const [listen, setListen] = useState(false);
  const hasEvents =
    source &&
    nativeRig(source.document) &&
    Object.values(source.document.animations).some(action => action.events?.length);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [revision, bump] = useState(0);
  const savedCursor = useRef<Cursor | undefined>(undefined);
  const report = useRef(onState);
  report.current = onState;
  useLayoutEffect(() => {
    report.current(dirty, busy);
  }, [dirty, busy]);
  useEffect(() => {
    if (!source) onContext?.('');
  }, [source, onContext]);

  async function downloadBones() {
    if (!source || !nativeRig(source.document) || dirty || busy) return;
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setNotice('');
    setError('');
    const work = beginWork('正在打包骨骼动画');
    try {
      const params = new URLSearchParams({ slotId: source.slotId, version: source.version });
      const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/export/bones.zip?' + params, {
        signal: abort.signal,
        headers: { 'x-wing-project-key': projectKey }
      });
      if (!response.ok) throw Error((await response.json()).error || '导出失败，请重新载入。');
      if (!response.headers.get('content-type')?.startsWith('application/zip'))
        throw Error('未收到角色文件，请检查 Wing 服务。');
      const archive = await response.blob();
      if (abort.signal.aborted) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(archive);
      try {
        link.href = url;
        link.download = source.slotId + '-bones.zip';
        document.body.appendChild(link);
        link.click();
        setNotice('解压后打开 preview.html');
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch (e) {
      if (!abort.signal.aborted) setError(message(e));
    } finally {
      work.finish();
      if (!abort.signal.aborted) setBusy(false);
    }
  }

  async function send(slotId: string, body?: object, history?: RigHistory) {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const endpoint = '/api/projects/' + encodeURIComponent(projectId) + '/retro-rig';
      const response = await fetch(endpoint + (body ? '' : '?slotId=' + encodeURIComponent(slotId)), {
        signal: abort.signal,
        headers: { 'x-wing-project-key': projectKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
      });
      const result = await response.json();
      if (abort.signal.aborted) return;
      if (!response.ok) throw Error(result.error || '读取骨骼文件失败');
      if (
        (result.autoForked
          ? !isTemplate || !result.projectId || result.projectId === projectId
          : result.projectId !== projectId) ||
        (slotId && slotId !== result.slotId) ||
        !result.version
      )
        throw Error('项目已变化，请重新打开。');
      if (!readableRig(result.document)) throw Error('没有可编辑的动作，请检查骨骼名称与关键帧数据。');
      setSlot(result.slotId);
      const loaded: Loaded['document'] = result.document;
      if (nativeRig(loaded)) {
        const names = loaded.skins?.map(s => s.name) ?? [];
        const firstSkin = names.includes('default') ? '' : (names[0] ?? '');
        setSkin(current =>
          source?.slotId === result.slotId && current && names.includes(current) ? current : firstSkin
        );
      } else setSkin('');
      // Topology edits are commands against a specific rig. Never replay a command on its own output.
      if (body && memory)
        memory.rig =
          history && savedCursor.current && !result.autoForked
            ? { ...history, slotId: result.slotId, version: result.version, cursor: savedCursor.current }
            : undefined;
      setSource(result);
      bump(r => r + 1);
      setDirty(false);
      if (body) {
        setNotice(
          result.autoForked
            ? '已保存到个人副本'
            : 'create' in body
              ? '已创建骨架，需在游戏代码中引用此槽位'
              : '动画已保存'
        );
        report.current(false, false);
        onSaved({
          projectId: result.projectId,
          slotId: result.slotId,
          autoForked: result.autoForked,
          projects: result.projects
        });
        return result;
      }
    } catch (e) {
      if (!abort.signal.aborted) setError(message(e));
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (slot) void send(slot);
    return () => request.current?.abort();
  }, []);
  function choose(id: string) {
    if (busy || (dirty && !window.confirm('当前骨架有未保存的改动，确定放弃并切换吗？'))) return;
    savedCursor.current = undefined;
    setSkin('');
    setListen(false);
    setDirty(false);
    setError('');
    setNotice('');
    setSource(null);
    setSlot(id);
    if (id) void send(id);
  }
  return (
    <div className="rr-shell" data-testid="retro-rig">
      <div className="rr-strip">
        <strong>角色</strong>
        <select
          aria-label="骨骼角色"
          data-testid="retro-rig-slot"
          value={slot}
          onChange={e => choose(e.target.value)}
          disabled={busy}
        >
          {usable.map(s => (
            <option key={s.id} value={s.id}>
              {s.label && s.label !== s.id ? s.label + ' · ' : ''}
              {s.id}
              {native.includes(s) ? '' : ' · Spine 只读'}
            </option>
          ))}
          {slot && !usable.some(s => s.id === slot) && <option value={slot}>{slot}</option>}
          <option value="">＋ 新建或导入白鹭龙骨</option>
        </select>
        {slot && (
          <button disabled={busy} onClick={() => choose('')} data-testid="retro-new-rig">
            ＋ 新建 / 导入
          </button>
        )}
        {slot && (
          <button onClick={() => choose(slot)} disabled={busy}>
            <Icon name="reload" />
            重新载入
          </button>
        )}
        {source && nativeRig(source.document) && (
          <button
            data-testid="retro-export-bones"
            title={dirty ? '请先保存动画' : '导出骨架、图集、PNG 和离线预览'}
            disabled={busy || dirty}
            onClick={() => void downloadBones()}
          >
            导出角色包
          </button>
        )}
        {onUseSlot && source && nativeRig(source.document) && (
          <>
            <button
              data-testid="retro-use-slot"
              disabled={busy || dirty}
              title={dirty ? '先保存动画' : '在源代码编辑器中插入当前槽位的角色代码'}
              onClick={() => onUseSlot(source.slotId, slotSnippet(source.slotId, skin, !!hasEvents && listen, stage))}
            >
              用于场景
            </button>
            {hasEvents && (
              <label className="rr-row rr-listen" title="随场景代码附加 wing.onAnimationEvent 事件监听示例">
                <input type="checkbox" checked={listen} onChange={e => setListen(e.target.checked)} disabled={busy} />
                附事件示例
              </label>
            )}
          </>
        )}
        <span role="status" className="rr-status">
          {busy
            ? '处理中…'
            : dirty
              ? '未保存'
              : source && !nativeRig(source.document)
                ? 'Spine · 只读预览'
                : notice || '白鹭龙骨'}
        </span>
        {isTemplate && <small>修改将存入个人副本</small>}
      </div>
      {error && (
        <div className="rr-error" role="alert">
          {error}
        </div>
      )}
      {source ? (
        <RigEditor
          key={revision}
          source={source}
          projectKey={projectKey}
          roles={native.filter(r => r.id !== source.slotId)}
          busy={busy}
          onDirty={setDirty}
          onContext={onContext}
          skin={skin}
          setSkin={setSkin}
          memory={memory}
          initialCursor={savedCursor.current}
          onSave={(animations, cursor, commands, history) => {
            savedCursor.current = cursor;
            return send(
              source.slotId,
              { slotId: source.slotId, version: source.version, animations, commands },
              history
            );
          }}
        />
      ) : !slot ? (
        <CreateRig
          projectId={projectId}
          projectKey={projectKey}
          empty={empty}
          initialPrompt={rigBrief}
          initialTarget={rigBrief !== undefined ? initialSlotId : undefined}
          busy={busy}
          create={(target, body) => void send(target, body)}
        />
      ) : (
        <div className="rr-welcome">{busy ? '正在加载角色…' : '请重新载入或切换角色'}</div>
      )}
    </div>
  );
}

// While editing, keep intermediate values (a minus sign, a trailing decimal) out of the sampled pose.
function PoseField({
  channel,
  value,
  disabled,
  onSelect,
  onInput,
  onEnd
}: {
  channel: Channel;
  value: number | undefined;
  disabled: boolean;
  onSelect: () => void;
  onInput: (next: number) => void;
  onEnd: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const isScale = channel.startsWith('scale');
  const max = isScale ? 100 : 100000;
  return (
    <input
      id={'rr-' + channel}
      data-testid={'retro-rig-' + channel}
      type="number"
      step={isScale ? 0.01 : 1}
      min={-max}
      max={max}
      value={draft ?? (value === undefined ? '' : display(value))}
      placeholder={value === undefined ? '…' : undefined}
      aria-busy={value === undefined}
      disabled={disabled}
      onFocus={e => {
        onSelect();
        e.currentTarget.select();
      }}
      onBlur={() => {
        setDraft(null);
        onEnd();
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      onChange={e => {
        setDraft(e.currentTarget.value);
        const number = e.currentTarget.valueAsNumber;
        if (Number.isFinite(number) && Math.abs(number) <= max) onInput(number);
      }}
    />
  );
}

type Snapshot = { data: Animations; cursor: Cursor; rig?: Document; commands?: RigCommand[] };
type RigHistory = { past: Snapshot[]; future: Snapshot[] };
export type RigCheckpoint = RigHistory & { slotId: string; version: string; cursor: Cursor };
type Drag = { pointer: number; start: Point; initial: Snapshot } & (
  | { mode: 'pan'; origin: Point }
  | { mode: 'move' | 'rotate' | 'ik'; joint: Joint; parent?: Joint; scale: number; joints: Joint[] }
  | { mode: 'mesh'; mesh: Mesh; vertex: number; scale: number; joints: Joint[] }
  | { mode: 'key'; left: number; width: number; duration: number }
);

function RigEditor({
  memory,
  source,
  skin,
  setSkin,
  roles,
  projectKey,
  busy,
  onDirty,
  onSave,
  onContext,
  initialCursor
}: {
  source: Loaded;
  skin: string;
  setSkin: (skin: string) => void;
  roles: Slot[];
  projectKey: string;
  busy: boolean;
  onDirty: (value: boolean) => void;
  memory?: Props['memory'];
  onSave: (
    data: Animations,
    cursor: Cursor,
    commands?: RigCommand[],
    history?: RigHistory
  ) => Promise<import('./workbench/git-editor').SaveReceipt | undefined>;
  onContext?: Props['onContext'];
  initialCursor?: Cursor;
}) {
  const original = source.document;
  const readOnly = !nativeRig(original);
  const fps = clamp(original.skeleton.fps || 30, 1, 240);
  const [saved] = useState(() => {
    const point = memory?.rig;
    return point && point.slotId === source.slotId && point.version === source.version ? point : undefined;
  });
  const [snapshot, setSnapshot] = useState<Snapshot>({
    data: original.animations,
    cursor: initialCursor ??
      saved?.cursor ?? {
        clip: Object.keys(original.animations)[0],
        bone: original.bones.find(b => b.name === 'head')?.name ?? original.bones[0].name,
        channel: 'rotate',
        time: 0
      }
  });
  const { data, cursor } = snapshot;
  const { bone, clip, time, channel } = cursor;
  const doc = snapshot.rig ?? original;
  const dirty = !!snapshot.rig || data !== original.animations;
  const [onion, showOnion] = useState(false);
  const [ik, setIk] = useState(false);
  const [mixClip, setMixClip] = useState('');
  const [mixAmount, setMixAmount] = useState(0.5);
  const [mesh, setMesh] = useState<MeshSelection | null>(null);
  const [retarget, setRetarget] = useState(false);
  const [review, setReview] = useState<MotionDraft['review']>();
  const [motion, setMotion] = useState(false);
  const [spring, setSpring] = useState(false);
  const [creatingClip, setCreatingClip] = useState<'empty' | 'copy' | null>(null);
  const [panel, setPanel] = useState<RigPanel | null>(null);
  const [anchor, setAnchor] = useState<Cursor | null>(null);
  const [clipboard, setClipboard] = useState<KeyGroup>([]);
  const [hint, setHint] = useState(source.warnings?.join(' · ') ?? '');
  const [timeline] = useState(() => ({ past: saved?.past.slice() ?? [], future: saved?.future.slice() ?? [] }));
  const past = useRef<Snapshot[]>(timeline.past),
    future = useRef<Snapshot[]>(timeline.future);
  const typing = useRef(false);
  const drag = useRef<Drag | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showBones, setShowBones] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [problem, setProblem] = useState('');
  const [baseline, setFrame] = useState<Frame | null>(null);
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [comparison, setComparison] = useState<Frame | null>(null);
  const frame = preview ? (comparison ?? baseline) : baseline;
  const selectedPose = baseline?.joints.find(b => b.name === bone)?.values;
  const [view, setView] = useState<Awaited<ReturnType<typeof createRigView>> | null>(null);
  const joint = frame?.joints.find(b => b.name === bone);
  const tracks = tracksOf(data, cursor);
  const currentKey = tracks[channel]?.find(k => sameTime(at(k), time));
  const selected = anchor && anchor.clip === clip && anchor.bone === bone ? anchor.time : undefined;
  const keyGroup = copyKeys(data, cursor, selected);
  const events = data[clip]?.events ?? [];
  const duration = Math.max(frame?.duration || 1, time);
  const disabled = busy || !!problem || !joint;
  const mixing = !!mixClip && mixClip !== clip && Object.hasOwn(data, mixClip);
  const writeLocked = disabled || readOnly || mixing || !!creatingClip;
  const currentMesh =
    mesh && !skin && !mixing && frame?.meshes.find(m => m.slot === mesh.slot && m.attachment === mesh.attachment);
  const blocked = locked(tracks, channel);
  const step = 1 / fps;
  const nearestFrame = (seconds: number) => round(clamp(Math.round(seconds * fps) / fps, 0, duration));

  const context = useRef(onContext);
  context.current = onContext;
  useEffect(() => {
    context.current?.('骨骼角色 ' + source.slotId + '，动作 ' + clip + '，骨骼 ' + bone);
  }, [source.slotId, clip, bone]);
  useLayoutEffect(() => onDirty(dirty), [dirty, onDirty]);
  useLayoutEffect(() => {
    if (memory && !playing && !busy && !dirty && !drag.current)
      memory.rig = {
        slotId: source.slotId,
        version: source.version,
        cursor,
        past: past.current.slice(),
        future: future.current.slice()
      };
  }, [memory, source, cursor, dirty, busy, playing]);
  useEffect(() => {
    const abort = new AbortController();
    let dispose: (() => void) | undefined;
    void createRigView(canvas.current!, source, abort.signal)
      .then(renderer => {
        if (abort.signal.aborted) {
          renderer.dispose();
          return;
        }
        dispose = renderer.dispose;
        setView(renderer);
      })
      .catch(e => {
        if (!abort.signal.aborted) setProblem(message(e));
      });
    return () => {
      abort.abort();
      dispose?.();
    };
  }, [source]);

  const [dimensions, setDimensions] = useState('');
  const [restores, setRestores] = useState(0);
  useLayoutEffect(() => {
    const size = new ResizeObserver(([entry]) =>
      setDimensions(entry.contentRect.width + ':' + entry.contentRect.height)
    );
    const target = canvas.current!;
    const redraw = () => setRestores(n => n + 1);
    size.observe(target);
    // The paused frame has no animation clock to repaint it after context restoration.
    target.addEventListener('webglcontextrestored', redraw);
    return () => {
      target.removeEventListener('webglcontextrestored', redraw);
      size.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    if (!view) return;
    try {
      // AI comparisons temporarily replace only the draw commands and the overlay.
      // Keep the sampled selection stable for the proposal's stale-selection check.
      const pose = preview ? applyPose(data, cursor, preview) : data;
      const rendered = view.show(
        pose,
        clip,
        time,
        zoom,
        pan,
        doc,
        onion && !playing ? step * 2 : 0,
        skin,
        mixing ? { animation: mixClip, alpha: mixAmount } : undefined
      );
      if (preview) setComparison(rendered);
      else {
        setFrame(rendered);
        setComparison(null);
      }
      setProblem('');
    } catch (e) {
      setProblem(message(e));
      setPlaying(false);
    }
  }, [
    view,
    clip,
    data,
    time,
    zoom,
    pan,
    dimensions,
    restores,
    doc,
    onion,
    playing,
    step,
    skin,
    preview,
    mixing,
    mixClip,
    mixAmount
  ]);

  useEffect(() => {
    if (!playing || busy) return;
    let id = 0;
    let last = performance.now();
    function advance(now: number) {
      const delta = Math.min(0.1, (now - last) / 1000) * rate;
      if (delta >= 1 / 120) {
        setSnapshot(s => ({ ...s, cursor: { ...s.cursor, time: (s.cursor.time + delta) % duration } }));
        last = now;
      }
      id = requestAnimationFrame(advance);
    }
    id = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(id);
  }, [playing, rate, busy, duration]);

  function togglePlayback() {
    if (playing) select({ time: nearestFrame(time) });
    else setPlaying(true);
  }
  function beginClip(kind: 'empty' | 'copy') {
    if (writeLocked || dirty) return;
    setPlaying(false);
    setHint('');
    setCreatingClip(kind);
  }
  function resetClipTools() {
    setPlaying(false);
    setCreatingClip(null);
    setAnchor(null);
    setMesh(null);
    setMixClip('');
    setIk(false);
    setPreview(null);
    setComparison(null);
    typing.current = false;
  }
  function select(change: Partial<Cursor>, extend = false) {
    if (change.clip !== undefined && change.clip !== clip) resetClipTools();
    setHint('');
    if (!extend) setAnchor(null);
    setPlaying(false);
    setSnapshot(s => ({ ...s, cursor: { ...s.cursor, ...change } }));
  }
  function remember(initial: Snapshot) {
    past.current.push(initial);
    if (past.current.length > 64) past.current.shift();
    future.current = [];
  }
  function commit(next: Animations, target = cursor) {
    if (next === data || writeLocked) return;
    setPlaying(false);
    remember(snapshot);
    setSnapshot({ ...snapshot, cursor: target, data: next });
  }
  function history(redo = false) {
    if (busy || readOnly || drag.current) return;
    const next = (redo ? future : past).current.pop();
    if (!next) return;
    if (next.cursor.clip !== clip) resetClipTools();
    setPlaying(false);
    setCreatingClip(null);
    setHint('');
    setAnchor(null);
    setMixClip('');
    (redo ? past : future).current.push(snapshot);
    setSnapshot(next);
  }
  function setValue(which: Channel, value: number, fromInput = false) {
    if (writeLocked) return;
    const target = { ...cursor, channel: which };
    const next = editTrack(data, target, { type: 'set', value: round(value) });
    if (fromInput && typing.current) setSnapshot({ ...snapshot, data: next, cursor: target });
    else if (next !== data) {
      commit(next, target);
      typing.current = fromInput;
    }
  }
  useVersionWriter(save);
  function save() {
    if (!dirty || writeLocked || drag.current) return;
    setPlaying(false);
    return onSave(
      data,
      cursor,
      snapshot.commands,
      snapshot.rig || snapshot.commands?.length
        ? undefined
        : { past: past.current.slice(), future: future.current.slice() }
    );
  }
  function applyCommand(command: RigCommand) {
    if (command.type === 'clip') {
      if (disabled || readOnly || mixing || !creatingClip) return;
      if (dirty || (command.source !== undefined && command.source !== clip))
        throw Error('请先保存当前动作，再添加动作。');
    } else if (writeLocked) return;
    const commands = [...(snapshot.commands ?? []), command];
    if (commands.length > 128) throw Error('请先保存已有的骨架修改。');
    const rig = editRig({ ...doc, animations: data }, command);
    let next = cursor;
    if (command.type === 'clip') {
      resetClipTools();
      next = { ...cursor, clip: command.name, channel: 'rotate', time: 0 };
    } else if (command.type === 'add' || command.type === 'rename') next = { ...cursor, bone: command.name };
    remember(snapshot);
    setSnapshot({ rig, data: rig.animations, cursor: next, commands });
    setHint(
      command.type === 'clip'
        ? '已创建动作「' + command.name + '」，编辑后请保存。'
        : command.type === 'expression'
          ? '已更新表情「' + command.name + '」。保存后可用 wing.setExpression 调用。'
          : command.type === 'removeExpression'
            ? '已移除表情「' + command.name + '」。可撤销或保存。'
            : ''
    );
    setAnchor(null);
    setPanel(null);
  }
  function applyMotion(draft: MotionDraft) {
    if (!motion || dirty || writeLocked || source.version !== draft.version)
      throw Error('当前角色已更改，请重新打开。');
    const command: RigCommand = {
      type: 'clip',
      name: draft.name,
      ...(draft.reference ? { source: draft.reference } : {})
    };
    const rig = editRig({ ...doc, animations: data }, command);
    rig.animations[draft.name] = draft.animation;
    const tracks = draft.animation.bones ?? {};
    const finding = draft.diagnosis?.findings.find(item => item.edits.length);
    const first = finding?.edits[0];
    const axis = first
      ? first.channel
      : draft.reference
        ? 'rotate'
        : channels.find(c => tracks[bone]?.[c]?.some(key => Math.abs(key.value ?? 0) > 1e-7));
    if (!axis) throw Error('当前骨骼没有得到有效的动作，请重试。');
    remember(snapshot);
    resetClipTools();
    setMotion(false);
    setSnapshot({
      data: rig.animations,
      rig,
      commands: [command],
      cursor: {
        clip: draft.name,
        bone: finding?.bone ?? bone,
        channel: axis,
        time: first && finding ? (tracks[finding.bone]?.[axis]?.[first.key]?.time ?? 0) : 0
      }
    });
    const review = draft.review;
    const note = review?.issues[0];
    setHint(
      (note
        ? '请复核 ' + note.bone + ' · ' + note.time.toFixed(2) + ' 秒 · ' + motionIssue(note.kind) + '。'
        : review
          ? (review.complete ? '抽检' : '部分抽检') +
            review.samples +
            (review.triangles ? ' 帧。' : ' 帧，仅检查速度。')
          : '') +
        draft.summary +
        ' 播放中，可撤销或保存。'
    );
    setPlaying(true);
  }
  function applyRetarget({ animations, events, warnings, command }: RetargetResult) {
    if (dirty || writeLocked || !retarget) return;
    const rig = { ...doc, animations, events: events ?? doc.events };
    remember(snapshot);
    setSnapshot({ data: animations, rig, commands: [command], cursor: { ...cursor, clip: command.name, time: 0 } });
    setHint(warnings.length ? warnings.join(' · ') : '已将动作映射到当前骨架，播放检查后保存。');
    resetClipTools();
    setRetarget(false);
  }
  function bake() {
    if (!mixing || readOnly || disabled || playing || !frame) return;
    try {
      const next = bakeMix(data, cursor, mixClip, frame.joints);
      if (next === data) {
        setHint('当前帧的骨骼姿势没有变化。');
        return;
      }
      remember(snapshot);
      setSnapshot({ ...snapshot, data: next });
      setMixClip('');
      setAnchor(null);
      setHint('已将混合姿势写入 ' + clip + ' 的当前帧。');
    } catch (e) {
      setHint(message(e));
    }
  }
  function copy() {
    if (!keyGroup.length || keyGroup.length > 1024) return;
    setClipboard(keyGroup);
    setHint('已复制 ' + keyGroup.length + ' 个关键帧。移动时间指针后粘贴。');
  }
  function paste() {
    if (!clipboard.length || writeLocked) return;
    const next = pasteKeys(data, cursor, clipboard);
    if (next === data) {
      setHint('目标帧已占用或超出轨道范围，未粘贴。');
      return;
    }
    commit(next);
    setAnchor(null);
    setHint('已粘贴 ' + clipboard.length + ' 个关键帧');
  }
  function open(panel: RigPanel) {
    setPlaying(false);
    setHint('');
    setPanel(panel);
  }
  function commitField() {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.closest('.rr-fields')) active.blur();
  }
  function startDrag(e: React.PointerEvent<SVGElement>, j?: Joint, rotate = false) {
    if (disabled || !frame || drag.current || e.button !== 0) return;
    commitField();
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPlaying(false);
    const base = { pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, initial: snapshot };
    if (!j) {
      drag.current = { ...base, mode: 'pan', origin: pan };
      return;
    }
    const selection = { ...cursor, bone: j.name, channel: rotate ? ('rotate' as const) : channel };
    select(selection);
    if (writeLocked) return;
    drag.current = {
      ...base,
      mode: rotate ? 'rotate' : ik ? 'ik' : 'move',
      joints: frame.joints,
      joint: j,
      scale: frame.scale,
      parent: frame.joints.find(b => b.name === j.parent),
      initial: { ...snapshot, cursor: selection }
    };
  }
  function vertexStart(e: React.PointerEvent<SVGElement>, vertex: number) {
    if (writeLocked || !currentMesh || !frame || drag.current || e.button !== 0 || playing) return;
    commitField();
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setMesh({ slot: currentMesh.slot, attachment: currentMesh.attachment, vertex });
    drag.current = {
      mode: 'mesh',
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      initial: snapshot,
      mesh: currentMesh,
      vertex,
      scale: frame.scale,
      joints: frame.joints
    };
  }
  function trackStart(e: React.PointerEvent<HTMLDivElement>, targetChannel: Channel) {
    if (disabled || drag.current || e.button !== 0) return;
    commitField();
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const key = (e.target as HTMLElement).closest<HTMLElement>('[data-key-time]');
    const tick = key ? Number(key.dataset.keyTime) : nearestFrame(((e.clientX - left) / width) * duration);
    const next = { ...cursor, channel: targetChannel, time: tick };
    if (e.shiftKey) {
      e.preventDefault();
      setAnchor(anchor ?? cursor);
      select(next, true);
      return;
    }
    select(next);
    if (!key || writeLocked || locked(tracks, targetChannel)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      mode: 'key',
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      initial: { ...snapshot, data, cursor: next },
      left,
      width,
      duration
    };
  }
  function dragMove(e: React.PointerEvent) {
    const move = drag.current;
    if (!move || move.pointer !== e.pointerId) return;
    const dx = e.clientX - move.start.x,
      dy = e.clientY - move.start.y;
    if (move.mode === 'pan') {
      setPan({ x: move.origin.x + dx, y: move.origin.y + dy });
      return;
    }
    const initial = move.initial;
    if (move.mode === 'mesh') {
      if (Math.hypot(dx, dy) < 2) {
        setSnapshot(initial);
        return;
      }
      try {
        if ((initial.commands?.length ?? 0) >= 128) throw Error('请先保存已有的骨架修改。');
        const rig = initial.rig ?? original;
        const command = moveVertex(rig, move.mesh, move.vertex, move.joints, {
          x: dx / move.scale,
          y: -dy / move.scale
        });
        const edited = editRig({ ...rig, animations: initial.data }, command);
        setSnapshot({ ...initial, rig: edited, commands: [...(initial.commands ?? []), command] });
        setHint('顶点 #' + (move.vertex + 1) + ' · 修改默认皮肤，所有动作共享此网格');
      } catch (e) {
        setHint(message(e));
      }
      return;
    }
    let next = initial.data;
    let target = initial.cursor;
    if (Math.hypot(dx, dy) >= 2) {
      if (move.mode === 'key') {
        const tick = clamp(
          round(Math.round(((e.clientX - move.left) / move.width) * move.duration * fps) / fps),
          0,
          move.duration
        );
        next = editTrack(next, target, { type: 'move', time: tick });
        if (next !== initial.data) target = { ...target, time: tick };
      } else if (move.mode === 'ik') {
        const result = solveIK(move.joints, move.joint, { x: dx, y: dy }, e.shiftKey);
        if (!result) {
          setHint('两段 IK 需要三个不同位置的连续关节和均匀缩放。');
          return;
        }
        for (const item of result)
          next = editTrack(
            next,
            { ...target, bone: item.bone, channel: 'rotate' },
            { type: 'set', value: round(item.value) }
          );
        setHint('已将两段 IK 写入 ' + result.map(item => item.bone).join('、') + ' 的旋转轨道');
      } else if (move.mode === 'rotate') {
        const basis = move.parent?.basis;
        const angle = Math.atan2(move.joint.basis.c, move.joint.basis.a);
        const vector = (x: number, y: number) => localDelta(basis, Math.cos(angle) * 42 + x, Math.sin(angle) * 42 - y);
        const start = vector(0, 0),
          end = vector(dx, dy);
        if (!start || !end) return;
        const delta = Math.atan2(start.x * end.y - start.y * end.x, start.x * end.x + start.y * end.y);
        next = editTrack(next, target, {
          type: 'set',
          value: round(move.joint.values.rotate + (delta * 180) / Math.PI)
        });
      } else {
        const delta = localDelta(move.parent?.basis, dx / move.scale, -dy / move.scale);
        if (!delta) return;
        for (const axis of ['x', 'y'] as const) {
          const channel = axis === 'x' ? 'translatex' : 'translatey';
          if (Math.abs(delta[axis]) < 1e-6) continue;
          next = editTrack(
            next,
            { ...target, channel },
            { type: 'set', value: round(move.joint.values[channel] + delta[axis]) }
          );
        }
        target = { ...target, channel: Math.abs(delta.x) > Math.abs(delta.y) ? 'translatex' : 'translatey' };
      }
    }
    setSnapshot({ ...initial, cursor: target, data: next });
  }
  function endDrag(e: React.PointerEvent) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== e.pointerId) return;
    drag.current = null;
    if (e.type === 'pointercancel') setSnapshot(gesture.initial);
    else if (data !== gesture.initial.data || snapshot.rig !== gesture.initial.rig) {
      remember(gesture.initial);
      setSnapshot({ ...snapshot });
    }
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        busy ||
        drag.current ||
        document.querySelector('dialog[open], [role="alertdialog"], .modal-backdrop')
      )
        return;
      if (creatingClip && e.key === 'Escape') {
        e.preventDefault();
        setCreatingClip(null);
        return;
      }
      const editing = (e.target as Element)?.closest?.('input,select,textarea,[contenteditable="true"]');
      if (e.metaKey || e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === 's') {
          e.preventDefault();
          save();
        }
        if (!editing && !playing && !writeLocked && (k === 'c' || k === 'v')) {
          e.preventDefault();
          if (k === 'c') copy();
          else paste();
        }
        if (k === 'z' && !editing) {
          e.preventDefault();
          history(e.shiftKey);
        }
        return;
      }
      if (editing || disabled || creatingClip || e.altKey) return;
      if (e.code === 'Space' && !(e.target as Element)?.closest?.('button')) {
        e.preventDefault();
        togglePlayback();
      }
      if (e.key === 'Delete' && currentKey && !playing && !writeLocked) {
        e.preventDefault();
        commit(editTrack(data, cursor, { type: 'remove' }));
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });
  const jointByName = new Map(frame?.joints.map(j => [j.name, j]));
  const handles = frame?.joints.filter(j => j !== joint) ?? [];
  if (joint) handles.push(joint);
  const angle = joint ? Math.atan2(-joint.basis.c, joint.basis.a) : 0;
  const boneLabels = doc._wingBonesMeta?.profile === 'front-standing' ? portraitLabels : labels;
  const parentByName = new Map(doc.bones.map(b => [b.name, b.parent]));
  const depth = (name: string) => {
    let n = 0,
      current = parentByName.get(name);
    while (current && n < 8) {
      n++;
      current = parentByName.get(current);
    }
    return n;
  };
  const frameNumber = Math.round(time * fps);
  const meshOptions = frame?.meshes ?? [];
  function chooseMesh(m: Mesh | undefined) {
    setHint('');
    setPlaying(false);
    setMesh(m ? { slot: m.slot, attachment: m.attachment } : null);
    if (m) setIk(false);
  }
  return (
    <div className="rr-editor" onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
      {spring && (
        <SpringPanel
          doc={doc}
          animations={data}
          clip={clip}
          bone={bone}
          atlasText={source.atlasText}
          close={() => setSpring(false)}
          apply={next => {
            if (writeLocked) return;
            commit(next, { ...cursor, time: 0, channel: 'rotate' });
            setAnchor(null);
            setSpring(false);
            setPlaying(true);
            setHint('已将跟随动作烘焙到旋转轨道。可撤销或保存。');
          }}
        />
      )}
      {review && (
        <MotionReview
          clip={clip}
          report={review}
          close={() => setReview(undefined)}
          seek={(bone, time) => {
            setReview(undefined);
            select({ bone, time, channel: 'rotate' });
          }}
        />
      )}
      {motion && (
        <MotionPanel
          key={JSON.stringify([source.projectId, source.slotId, source.version, clip, bone, skin])}
          skin={skin}
          source={source}
          projectKey={projectKey}
          bone={bone}
          clip={clip}
          seconds={frame?.duration ?? 0}
          attached={drivesArtwork(doc, bone, skin)}
          close={() => setMotion(false)}
          apply={applyMotion}
        />
      )}
      {retarget && (
        <RetargetPanel
          roles={roles}
          target={source}
          projectId={source.projectId}
          projectKey={projectKey}
          close={() => setRetarget(false)}
          apply={applyRetarget}
        />
      )}
      {panel && (
        <RetroRigPanel
          panel={panel}
          doc={{ ...doc, animations: data }}
          cursor={cursor}
          skin={skin}
          onSkin={name => {
            setSkin(name);
            setMesh(null);
          }}
          mesh={currentMesh ? mesh : null}
          close={() => setPanel(null)}
          onCommand={applyCommand}
          onCurve={curve => {
            commit(editTrack(data, cursor, { type: 'handles', curve }));
            setPanel(null);
          }}
          onSeek={time => {
            select({ time });
            setPanel(null);
          }}
        />
      )}
      <aside className="rr-tree">
        <div className="rr-heading">
          <strong>骨骼层级</strong>
          <small>{doc.bones.length}</small>
        </div>
        <div className="rr-list">
          {doc.bones.map(b => (
            <button
              key={b.name}
              className="rr-node"
              data-testid={'retro-bone-' + b.name}
              title={b.name}
              style={{ paddingLeft: 10 + depth(b.name) * 14 }}
              aria-pressed={bone === b.name}
              onClick={() => select({ bone: b.name })}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                <path d="M4 9L12.5 2.5L7 12L4 9Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="4.5" cy="11.5" r="2.8" fill="currentColor" />
              </svg>
              <span>{boneLabels.get(b.name) ?? b.name}</span>
            </button>
          ))}
        </div>
        {(doc.skins ?? []).some(s => s.name !== 'default') && (
          <label className="rr-row rr-structure rr-skins">
            皮肤
            <select
              data-testid="retro-rig-skin"
              aria-label="预览皮肤"
              value={skin}
              onChange={e => {
                setSkin(e.target.value);
                setMesh(null);
                setHint(readOnly ? '皮肤仅用于预览。' : '皮肤预览 ·「用于场景」会同时插入所选皮肤的代码。');
              }}
            >
              {(!nativeRig(doc) || doc.skins?.some(s => s.name === 'default')) && <option value="">默认</option>}
              {doc.skins
                ?.filter(s => s.name !== 'default')
                .map(s => (
                  <option key={s.name}>{s.name}</option>
                ))}
            </select>
          </label>
        )}
        {!readOnly && (
          <>
            <div className="rr-row rr-structure">
              <button disabled={writeLocked} onClick={() => open('add')}>
                ＋ 子骨骼
              </button>
              <button disabled={writeLocked} onClick={() => open('rename')}>
                重命名
              </button>
            </div>
            <div className="rr-row rr-structure">
              <button
                data-testid="retro-motion"
                disabled={writeLocked || dirty}
                title={dirty ? '请先保存动画' : '按描述或本地预设生成新动作'}
                onClick={() => {
                  setPlaying(false);
                  setMotion(true);
                }}
              >
                生成动作
              </button>
              <button
                data-testid="retro-retarget"
                disabled={writeLocked || dirty}
                title={dirty ? '请先保存动画' : '从其他白鹭龙骨角色导入动作'}
                onClick={() => {
                  setPlaying(false);
                  setRetarget(true);
                }}
              >
                动作重定向
              </button>
            </div>
            <div className="rr-row rr-structure">
              <button
                type="button"
                data-testid="retro-spring"
                disabled={writeLocked || !parentByName.get(bone)}
                title={parentByName.get(bone) ? '让当前骨骼跟随父骨骼的运动' : '请选择一根有父级的骨骼'}
                onClick={() => {
                  setPlaying(false);
                  setSpring(true);
                }}
              >
                物理跟随
              </button>
              <ExpressionPanel
                doc={doc}
                source={source}
                bone={bone}
                disabled={writeLocked}
                onOpen={() => setPlaying(false)}
                apply={applyCommand}
              />
            </div>
          </>
        )}
        <small className="rr-help">
          {readOnly ? 'Spine · 只读' : '白鹭龙骨'}　·　{fps} FPS
        </small>
      </aside>
      <section className="rr-work">
        <div className="rr-row rr-tools">
          {!readOnly && (
            <>
              <button onClick={() => history()} disabled={busy || !past.current.length} title="撤销 ⌘/Ctrl Z">
                <Icon name="undo" />
                撤销
              </button>
              <button onClick={() => history(true)} disabled={busy || !future.current.length}>
                <Icon name="redo" />
                重做
              </button>
            </>
          )}
          <button
            aria-pressed={showBones && !mesh}
            onClick={() => {
              if (mesh) {
                chooseMesh(undefined);
                setShowBones(true);
              } else setShowBones(b => !b);
            }}
          >
            <Icon name="rig" />
            骨架
          </button>
          {!readOnly && (
            <>
              <button
                disabled={writeLocked}
                aria-pressed={ik}
                onClick={() => {
                  setHint('');
                  setMesh(null);
                  setShowBones(true);
                  setIk(!ik);
                }}
                title="拖动末端关节，生成上两级骨骼的旋转关键帧"
              >
                IK
              </button>
              <button
                data-testid="retro-rig-mesh"
                disabled={writeLocked || !!skin || (!mesh && !meshOptions.length)}
                aria-pressed={!!mesh}
                title={
                  skin ? '切换至默认皮肤后编辑网格' : !meshOptions.length ? '该帧无网格附件' : '拖动当前网格的顶点'
                }
                onClick={() =>
                  chooseMesh(
                    mesh
                      ? undefined
                      : (meshOptions.find(m => doc.slots?.some(slot => slot.name === m.slot && slot.bone === bone)) ??
                          meshOptions[0])
                  )
                }
              >
                网格
              </button>
            </>
          )}
          <button
            disabled={disabled}
            aria-pressed={onion}
            onClick={() => showOnion(!onion)}
            title="暂停时显示前后两帧的半透明姿势"
          >
            洋葱皮
          </button>
          <div className="rr-space" />
          <button onClick={() => setZoom(z => Math.max(0.25, z - 0.25))} aria-label="缩小">
            −
          </button>
          <button
            title="还原缩放和位置"
            onClick={() => {
              setPan({ x: 0, y: 0 });
              setZoom(1);
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => setZoom(z => Math.min(6, z + 0.25))} aria-label="放大">
            ＋
          </button>
        </div>
        {mesh && (
          <div className="rr-row rr-mode">
            <select
              aria-label="当前网格"
              value={currentMesh ? meshOptions.indexOf(currentMesh) : -1}
              onChange={e => chooseMesh(meshOptions[+e.target.value])}
            >
              {!currentMesh && <option value={-1}>此帧未显示选中网格</option>}
              {meshOptions.map((m, i) => (
                <option key={i} value={i}>
                  {m.slot === m.attachment ? m.slot : m.slot + ' · ' + m.attachment}
                </option>
              ))}
            </select>
            <small>{currentMesh ? currentMesh.positions.length / 2 + ' 顶点' : ''}</small>
            <div className="rr-space" />
            <button disabled={writeLocked || !currentMesh} onClick={() => open('mesh')}>
              顶点权重
            </button>
            <button onClick={() => chooseMesh(undefined)}>退出网格</button>
          </div>
        )}
        {mixing && (
          <div className="rr-row rr-mode">
            <label className="rr-row">
              混合
              <input
                aria-label="混合权重"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={mixAmount}
                onChange={e => setMixAmount(e.target.valueAsNumber)}
              />
              <output>{Math.round(mixAmount * 100)}%</output>
            </label>
            <div className="rr-space" />
            <button
              data-testid="retro-rig-bake"
              disabled={disabled || playing}
              title="将当前混合后的骨骼姿势写入当前动作的这一帧"
              onClick={bake}
            >
              写入当前帧
            </button>
            <button
              onClick={() => {
                setMixClip('');
                setHint('');
              }}
            >
              退出混合
            </button>
          </div>
        )}
        <div className="rr-screen">
          <canvas data-testid="retro-rig-canvas" aria-label="骨骼动画预览" ref={canvas} />
          <svg className="rr-overlay" onPointerDown={e => startDrag(e)} aria-label="骨骼关节和旋转控制">
            {currentMesh && frame && !playing && (
              <MeshOverlay mesh={currentMesh} frame={frame} selected={mesh?.vertex} start={vertexStart} />
            )}
            {showBones &&
              !mesh &&
              frame?.joints.map(j => {
                const p = j.parent ? jointByName.get(j.parent) : null;
                return (
                  p && (
                    <line
                      key={j.name}
                      x1={p.x}
                      y1={p.y}
                      x2={j.x}
                      y2={j.y}
                      className={bone === j.name ? 'current' : ''}
                    />
                  )
                );
              })}
            {showBones &&
              !mesh &&
              handles.map(j => (
                <g
                  key={j.name}
                  className={'rr-pin' + (j.name === bone ? ' current' : '')}
                  data-bone={j.name}
                  onPointerDown={e => startDrag(e, j)}
                >
                  <title>{j.name}</title>
                  <circle cx={j.x} cy={j.y} r={8} fill="transparent" />
                  <circle cx={j.x} cy={j.y} r={j.name === bone ? 6 : 4} />
                </g>
              ))}
            {showBones && !writeLocked && !mesh && joint && (
              <g className="rr-turn">
                <circle cx={joint.x} cy={joint.y} r={42} fill="none" strokeDasharray="3 3" />
                <circle
                  data-testid="retro-rotation-handle"
                  cx={joint.x + 42 * Math.cos(angle)}
                  cy={joint.y + 42 * Math.sin(angle)}
                  r={7}
                  onPointerDown={e => startDrag(e, joint, true)}
                >
                  <title>拖动旋转</title>
                </circle>
              </g>
            )}
          </svg>
          {problem ? (
            <div className="rr-warning" role="alert">
              {problem}
            </div>
          ) : !frame ? (
            <div className="rr-warning">正在读取图集…</div>
          ) : null}
        </div>
        <small className="rr-caption" role="status">
          {hint ||
            (readOnly
              ? '兼容预览 · 旧文件只读，发布含 Spine 的游戏前请核对运行时许可。'
              : mixing
                ? '混合按动作进度对齐 · 暂停后可写入当前帧'
                : mesh
                  ? '拖动网格顶点 · 全部动作共享默认皮肤'
                  : ik
                    ? '拖动末端关节 · Shift 反转弯曲方向 · 写入上两级旋转帧'
                    : '拖关节移位 · 拖手柄旋转 · Shift 点击时间轴选取多帧')}
        </small>
      </section>
      <aside className="rr-inspector">
        <div className="rr-heading">
          <strong>姿势</strong>
          {!readOnly && (
            <button
              type="button"
              data-testid="retro-motion-review"
              disabled={disabled || mixing || !view || !!preview}
              onClick={() => {
                setPlaying(false);
                try {
                  setReview(view?.review(clip, skin, bone));
                } catch (error) {
                  setHint(message(error));
                }
              }}
            >
              检查
            </button>
          )}
          {!readOnly && (
            <button onClick={() => open('mesh')} disabled={writeLocked}>
              蒙皮
            </button>
          )}
          <span>{bone}</span>
        </div>
        <div className="rr-fields">
          {channels.map(c => {
            const here = tracks[c]?.find(k => sameTime(at(k), time));
            const readonly = locked(tracks, c);
            const value = joint?.values[c] ?? 0;
            return (
              <div key={c} className="rr-field" data-active={c === channel}>
                <label htmlFor={'rr-' + c}>{trackNames[c]}</label>
                <PoseField
                  channel={c}
                  value={joint?.values[c]}
                  disabled={writeLocked || readonly || playing}
                  onSelect={() => select({ channel: c })}
                  onInput={value => setValue(c, value, true)}
                  onEnd={() => {
                    typing.current = false;
                  }}
                />
                <button
                  aria-label={trackNames[c] + (here ? '删除关键帧' : '添加关键帧')}
                  disabled={writeLocked || readonly || playing}
                  className={here ? 'rr-on' : ''}
                  onClick={() => {
                    const target = { ...cursor, channel: c };
                    commit(
                      editTrack(data, target, here ? { type: 'remove' } : { type: 'set', value: round(value) }),
                      target
                    );
                  }}
                >
                  {here ? '◆' : '◇'}
                </button>
              </div>
            );
          })}
          <small>
            {readOnly
              ? '角色只读 · 数值为相对初始姿势'
              : mixing
                ? '当前为混合预览。'
                : tracks.scale || tracks.translate
                  ? '合并轴轨道只读。其余为相对初始姿势的值。'
                  : '相对初始姿势 · 修改数值自动打帧'}
          </small>
        </div>
        {!readOnly && (
          <>
            {Object.keys(data).length > 1 && (
              <label className="rr-row rr-blend">
                混合
                <select
                  data-testid="retro-rig-mix"
                  aria-label="混合动作"
                  value={mixing ? mixClip : ''}
                  disabled={!!creatingClip}
                  onChange={e => {
                    setMixClip(e.target.value);
                    setMesh(null);
                    setIk(false);
                    setHint('');
                  }}
                >
                  <option value="">无</option>
                  {Object.keys(data)
                    .filter(c => c !== clip)
                    .map(c => (
                      <option key={c}>{c}</option>
                    ))}
                </select>
              </label>
            )}
            <div className="rr-actions">
              <RetroAssistant
                key={clip}
                context={poseContext(doc, data, cursor)}
                previewPatch={setPreview}
                kind="pose"
                disabled={writeLocked || playing || !!tracks.translate}
                selection={{
                  bone,
                  clip,
                  time,
                  rotate: selectedPose?.rotate,
                  x: selectedPose?.translatex,
                  y: selectedPose?.translatey
                }}
                onApply={patch => commit(applyPose(data, cursor, patch))}
              />
              <button
                className="btn-primary"
                data-testid="retro-rig-save"
                disabled={!dirty || writeLocked}
                onClick={save}
              >
                <Icon name="save" size={14} />
                保存动画
              </button>
            </div>
          </>
        )}
      </aside>
      <section className="rr-timeline">
        <div className="rr-row rr-transport">
          <select
            data-testid="retro-rig-clip"
            aria-label="动作"
            value={clip}
            onChange={e => {
              select({ clip: e.target.value, time: 0 });
            }}
          >
            {Object.keys(data).map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {creatingClip ? (
            <ClipCreator
              key={clip}
              animations={data}
              source={creatingClip === 'copy' ? clip : undefined}
              apply={applyCommand}
              close={() => setCreatingClip(null)}
            />
          ) : (
            <>
              {!readOnly && (
                <>
                  <button
                    data-testid="retro-clip-new"
                    className="rr-clip-new"
                    disabled={writeLocked || dirty}
                    aria-label="新建动作"
                    title={dirty ? '请先保存动画，再新建动作' : '新建动作'}
                    onClick={() => beginClip('empty')}
                  >
                    ＋<span>动作</span>
                  </button>
                  <button
                    data-testid="retro-clip-duplicate"
                    className="rr-clip-copy"
                    disabled={writeLocked || dirty}
                    aria-label="复制动作"
                    title={dirty ? '请先保存动画，再复制动作' : '复制当前动作'}
                    onClick={() => beginClip('copy')}
                  >
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect x="6.5" y="6.5" width="10" height="10" rx="1" />
                      <path d="M4.5 12.5H3.5V3.5H12.5V4.5" />
                    </svg>
                    <span>复制动作</span>
                  </button>
                </>
              )}
              <button
                disabled={disabled}
                aria-label="上一帧"
                onClick={() => select({ time: nearestFrame(time - step) })}
              >
                ◀
              </button>
              <button disabled={disabled} data-testid="retro-rig-play" onClick={() => togglePlayback()}>
                <Icon name={playing ? 'stop' : 'play'} size={13} />
                {playing ? '暂停' : '播放'}
              </button>
              <button
                disabled={disabled}
                aria-label="下一帧"
                onClick={() => select({ time: nearestFrame(time + step) })}
              >
                ▶
              </button>
              <select value={rate} aria-label="播放倍速" onChange={e => setRate(Number(e.target.value))}>
                {[0.25, 0.5, 1, 2].map(r => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
              <label className="rr-row rr-seek">
                <input
                  aria-label="跳到指定帧"
                  type="number"
                  min={0}
                  step={1}
                  max={Math.floor(fps * 3600)}
                  value={frameNumber}
                  disabled={disabled}
                  onChange={e => {
                    const number = e.currentTarget.valueAsNumber;
                    if (Number.isInteger(number) && number >= 0 && number <= fps * 3600)
                      select({ time: round(number / fps) });
                  }}
                />
                <output>/ {Math.round(duration * fps)} 帧</output>
              </label>
              <div className="rr-space" />
              <button
                disabled={writeLocked || playing || !keyGroup.length || keyGroup.length > 1024}
                onClick={copy}
                title="Shift 点击时间轴可跨轨道选取多帧 · ⌘/Ctrl C"
              >
                复制{selected !== undefined ? ' ' + keyGroup.length : ''}
              </button>
              <button
                disabled={writeLocked || playing || !clipboard.length}
                onClick={paste}
                title="粘贴到当前时间 · ⌘/Ctrl V"
              >
                粘贴
              </button>
              <button disabled={writeLocked} onClick={() => open('events')}>
                事件{events.length ? ' ' + events.length : ''}
              </button>
              <select
                aria-label="关键帧插值"
                disabled={writeLocked || playing || blocked || !currentKey || currentKey === tracks[channel]?.at(-1)}
                value={Array.isArray(currentKey?.curve) ? 'curve' : (currentKey?.curve ?? 'linear')}
                onChange={e => {
                  const mode = e.target.value;
                  if (mode === 'linear' || mode === 'stepped' || mode === 'ease')
                    commit(editTrack(data, cursor, { type: 'curve', mode }));
                }}
              >
                {Array.isArray(currentKey?.curve) && <option value="curve">贝塞尔</option>}
                <option value="linear">线性</option>
                <option value="stepped">阶梯</option>
                <option value="ease">缓入缓出</option>
              </select>
              <button
                onClick={() => open('curve')}
                disabled={writeLocked || playing || blocked || !currentKey || currentKey === tracks[channel]?.at(-1)}
              >
                曲线
              </button>
              <button
                data-testid="retro-key-add"
                disabled={writeLocked || blocked || playing || !!currentKey}
                onClick={() => setValue(channel, joint!.values[channel])}
              >
                ＋ 关键帧
              </button>
              <button
                data-testid="retro-key-delete"
                disabled={writeLocked || blocked || playing || !currentKey}
                onClick={() => commit(editTrack(data, cursor, { type: 'remove' }))}
              >
                删除帧
              </button>
            </>
          )}
        </div>
        <div className="rr-grid">
          <output>{time.toFixed(3)} s</output>
          <div className="rr-scrub">
            <input
              aria-label="动作时间（秒）"
              data-testid="retro-rig-time"
              type="range"
              min={0}
              max={duration}
              step="any"
              value={time}
              onChange={e => select({ time: nearestFrame(e.currentTarget.valueAsNumber) })}
              onKeyDown={e => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                select({ time: nearestFrame(time + (e.key === 'ArrowLeft' ? -step : step)) });
              }}
            />
            {events.map((ev, i) => (
              <button
                key={i}
                className="rr-event"
                title={ev.name + ' · ' + (ev.time ?? 0) + ' s'}
                aria-label={'定位事件 ' + ev.name}
                style={{ left: (100 * (ev.time ?? 0)) / duration + '%' }}
                onClick={() => select({ time: ev.time ?? 0 })}
              />
            ))}
          </div>
          {channels.map(c => (
            <React.Fragment key={c}>
              <button className="rr-track-label" aria-pressed={channel === c} onClick={() => select({ channel: c })}>
                {trackNames[c]}
              </button>
              <div
                className="rr-rail"
                data-channel={c}
                data-active={channel === c}
                onPointerDown={e => trackStart(e, c)}
              >
                {(tracks[c] ?? []).map((key, i) => (
                  <span
                    key={i}
                    className="rr-diamond"
                    role="button"
                    aria-label={trackNames[c] + ' · ' + Math.round(at(key) / step) + ' 帧'}
                    aria-disabled={disabled}
                    tabIndex={disabled ? -1 : 0}
                    onKeyDown={e => {
                      if (disabled) return;
                      const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                      if (!delta && e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      const point = (tracks[c] ?? [])[i + delta];
                      if (!point) return;
                      if (e.shiftKey) setAnchor(anchor ?? cursor);
                      select({ channel: c, time: at(point) }, e.shiftKey);
                      if (delta)
                        e.currentTarget.parentElement
                          ?.querySelectorAll<HTMLElement>('[data-key-time]')
                          [i + delta]?.focus();
                    }}
                    data-key-time={at(key)}
                    data-active={
                      sameTime(at(key), time) ||
                      (selected !== undefined &&
                        at(key) >= Math.min(selected, time) &&
                        at(key) <= Math.max(selected, time))
                    }
                    title={trackNames[c] + ' · ' + at(key) + ' s，拖动调整时间'}
                    style={{ left: (100 * at(key)) / duration + '%' }}
                  />
                ))}
                <i style={{ left: (100 * time) / duration + '%' }} />
              </div>
            </React.Fragment>
          ))}
        </div>
      </section>
    </div>
  );
}
