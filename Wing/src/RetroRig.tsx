// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RetroAssistant } from './RetroAssistant';
import { Icon } from './RetroIcon';
import {
  applyPose,
  at,
  channels,
  editTrack,
  locked,
  localDelta,
  readableRig,
  sameTime,
  tracksOf
} from './retro-rig-model';
import type { Animations, Channel, Cursor } from './retro-rig-model';
import { createRigView, type Frame, type Joint, type Point, type RigSource } from './retro-rig-view';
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
};
type Saved = { projectId: string; slotId: string; autoForked?: boolean; projects?: any[] };
type Loaded = RigSource & Saved & { version: string };
type Props = {
  projectId: string;
  slots: Slot[];
  isTemplate: boolean;
  initialSlotId?: string;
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
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const display = (value: number) => String(Math.round(value * 1000) / 1000);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RetroRig(props: Props) {
  return <RigProject key={props.projectId} {...props} />;
}

function RigProject({ projectId, slots, isTemplate, initialSlotId, onSaved, onState, onContext }: Props) {
  const usable = slots.filter(s => s.kind === 'spine2d' && /\.spine\.json$/.test(s.url || ''));
  const empty = slots.filter(
    s => s.kind === 'spine2d' && !s.file && !s.url && !s.previewUrl && !s.glbUrl && !s.taskId && !s.spineMeta
  );
  const first = usable.find(s => s.id === initialSlotId) ?? usable[0];
  const [slot, setSlot] = useState(first?.id ?? '');
  const [target, setTarget] = useState('');
  const [source, setSource] = useState<Loaded | null>(null);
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

  async function send(slotId: string, body?: object) {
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
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      const result = await response.json();
      if (abort.signal.aborted) return;
      if (!response.ok) throw Error(result.error || '读取骨骼文件失败');
      if ((result.projectId !== projectId && !result.autoForked) || (slotId && slotId !== result.slotId))
        throw Error('项目已变化，请重新打开。');
      if (!readableRig(result.document)) throw Error('没有可编辑的动作，请检查骨骼名称与关键帧数据。');
      setTarget('');
      setSlot(result.slotId);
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
              {s.label || s.id} · {s.id}
            </option>
          ))}
          {slot && !usable.some(s => s.id === slot) && <option value={slot}>{slot}</option>}
          <option value="">＋ 新建基础骨架</option>
        </select>
        {slot && (
          <button onClick={() => choose(slot)} disabled={busy}>
            <Icon name="reload" />
            重新载入
          </button>
        )}
        <span role="status" className="rr-status">
          {busy ? '处理中…' : dirty ? '未保存' : notice || 'Spine 4.3'}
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
          busy={busy}
          onDirty={setDirty}
          onContext={onContext}
          initialCursor={savedCursor.current}
          onSave={(animations, cursor) => {
            savedCursor.current = cursor;
            void send(source.slotId, { slotId: source.slotId, version: source.version, animations });
          }}
        />
      ) : !slot ? (
        <div className="rr-welcome">
          <svg viewBox="0 0 84 72" aria-hidden="true">
            <path
              d="M39 15L34 44L19 60M34 44L60 60M11 23L37 27L60 19L72 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
            {[
              [39, 15],
              [34, 44],
              [19, 60],
              [60, 60],
              [11, 23],
              [37, 27],
              [60, 19],
              [72, 6]
            ].map(([x, y]) => (
              <circle key={x + ':' + y} cx={x} cy={y} r="4" />
            ))}
          </svg>
          <h2>从一副骨架开始</h2>
          <p>在本地创建带贴图的 2D 角色，逐帧编辑站立、移动、攻击和受击动作。也可先在素材面板导入 Spine 4.3 角色。</p>
          <div className="rr-row">
            <select aria-label="创建到槽位" value={target} onChange={e => setTarget(e.target.value)} disabled={busy}>
              <option value="">新建独立角色槽</option>
              {empty.map(s => (
                <option key={s.id} value={s.id}>
                  {s.label || s.id} · {s.id}
                </option>
              ))}
            </select>
            <button
              data-testid="retro-create-rig"
              className="btn-primary"
              disabled={busy}
              onClick={() => void send(target, { create: true, slotId: target || undefined })}
            >
              创建基础骨架
            </button>
          </div>
          <small>不调用 AI。游戏需引用该槽位才能上场。使用 Spine 运行时发布游戏前，请核对 Spine 授权。</small>
        </div>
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
  value: number;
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
      value={draft ?? display(value)}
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

type Snapshot = { data: Animations; cursor: Cursor };
type Drag = { pointer: number; start: Point; initial: Snapshot } & (
  | { mode: 'pan'; origin: Point }
  | { mode: 'move' | 'rotate'; joint: Joint; parent?: Joint; scale: number }
  | { mode: 'key'; left: number; width: number; duration: number }
);

function RigEditor({
  source,
  busy,
  onDirty,
  onSave,
  onContext,
  initialCursor
}: {
  source: Loaded;
  busy: boolean;
  onDirty: (value: boolean) => void;
  onSave: (data: Animations, cursor: Cursor) => void;
  onContext?: Props['onContext'];
  initialCursor?: Cursor;
}) {
  const doc = source.document;
  const fps = clamp(doc.skeleton.fps || 30, 1, 240);
  const [snapshot, setSnapshot] = useState<Snapshot>({
    data: doc.animations,
    cursor: initialCursor ?? {
      clip: Object.keys(doc.animations)[0],
      bone: doc.bones.find(b => b.name === 'head')?.name ?? doc.bones[0].name,
      channel: 'rotate',
      time: 0
    }
  });
  const { data, cursor } = snapshot;
  const { bone, clip, time, channel } = cursor;
  const dirty = data !== doc.animations;
  const past = useRef<Snapshot[]>([]),
    future = useRef<Snapshot[]>([]);
  const typing = useRef(false);
  const drag = useRef<Drag | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showBones, setShowBones] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [problem, setProblem] = useState('');
  const [frame, setFrame] = useState<Frame | null>(null);
  const [view, setView] = useState<Awaited<ReturnType<typeof createRigView>> | null>(null);
  const joint = frame?.joints.find(b => b.name === bone);
  const tracks = tracksOf(data, cursor);
  const currentKey = tracks[channel]?.find(k => sameTime(at(k), time));
  const duration = Math.max(frame?.duration || 1, time);
  const disabled = busy || !!problem || !joint;
  const blocked = locked(tracks, channel);
  const step = 1 / fps;
  const nearestFrame = (seconds: number) => round(clamp(Math.round(seconds * fps) / fps, 0, duration));

  const context = useRef(onContext);
  context.current = onContext;
  useEffect(() => {
    context.current?.('骨骼角色 ' + source.slotId + '，动作 ' + clip + '，骨骼 ' + bone);
  }, [source.slotId, clip, bone]);
  useLayoutEffect(() => onDirty(dirty), [dirty, onDirty]);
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
  useLayoutEffect(() => {
    const size = new ResizeObserver(([entry]) =>
      setDimensions(entry.contentRect.width + ':' + entry.contentRect.height)
    );
    size.observe(canvas.current!);
    return () => size.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!view) return;
    try {
      setFrame(view.show(data, clip, time, zoom, pan));
      setProblem('');
    } catch (e) {
      setProblem(message(e));
      setPlaying(false);
    }
  }, [view, clip, data, time, zoom, pan, dimensions]);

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
  function select(change: Partial<Cursor>) {
    setPlaying(false);
    setSnapshot(s => ({ ...s, cursor: { ...s.cursor, ...change } }));
  }
  function remember(initial: Snapshot) {
    past.current.push(initial);
    if (past.current.length > 64) past.current.shift();
    future.current = [];
  }
  function commit(next: Animations, target = cursor) {
    if (next === data || busy) return;
    setPlaying(false);
    remember(snapshot);
    setSnapshot({ cursor: target, data: next });
  }
  function history(redo = false) {
    if (busy || drag.current) return;
    const next = (redo ? future : past).current.pop();
    if (!next) return;
    setPlaying(false);
    (redo ? past : future).current.push(snapshot);
    setSnapshot(next);
  }
  function setValue(which: Channel, value: number, fromInput = false) {
    const target = { ...cursor, channel: which };
    const next = editTrack(data, target, { type: 'set', value: round(value) });
    if (fromInput && typing.current) setSnapshot({ data: next, cursor: target });
    else if (next !== data) {
      commit(next, target);
      typing.current = fromInput;
    }
  }
  function save() {
    if (!dirty || disabled || drag.current) return;
    setPlaying(false);
    onSave(data, cursor);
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
    drag.current = {
      ...base,
      mode: rotate ? 'rotate' : 'move',
      joint: j,
      scale: frame.scale,
      parent: frame.joints.find(b => b.name === j.parent),
      initial: { ...snapshot, cursor: selection }
    };
  }
  function trackStart(e: React.PointerEvent<HTMLDivElement>, targetChannel: Channel) {
    if (disabled || drag.current || e.button !== 0) return;
    commitField();
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const key = (e.target as HTMLElement).closest<HTMLElement>('[data-key-time]');
    const tick = key ? Number(key.dataset.keyTime) : nearestFrame(((e.clientX - left) / width) * duration);
    const next = { ...cursor, channel: targetChannel, time: tick };
    select(next);
    if (!key || locked(tracks, targetChannel)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      mode: 'key',
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      initial: { data, cursor: next },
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
    setSnapshot({ cursor: target, data: next });
  }
  function endDrag(e: React.PointerEvent) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== e.pointerId) return;
    drag.current = null;
    if (e.type === 'pointercancel') setSnapshot(gesture.initial);
    else if (data !== gesture.initial.data) {
      remember(gesture.initial);
      setSnapshot({ ...snapshot });
    }
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || busy || drag.current || document.querySelector('dialog[open]')) return;
      const editing = (e.target as Element)?.closest?.('input,select,textarea,[contenteditable="true"]');
      if (e.metaKey || e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === 's') {
          e.preventDefault();
          save();
        }
        if (k === 'z' && !editing) {
          e.preventDefault();
          history(e.shiftKey);
        }
        return;
      }
      if (editing || disabled || e.altKey) return;
      if (e.code === 'Space' && !(e.target as Element)?.closest?.('button')) {
        e.preventDefault();
        togglePlayback();
      }
      if (e.key === 'Delete' && currentKey && !playing) {
        e.preventDefault();
        commit(editTrack(data, cursor, { type: 'remove' }));
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });
  const jointByName = new Map(frame?.joints.map(j => [j.name, j]));
  const angle = joint ? Math.atan2(-joint.basis.c, joint.basis.a) : 0;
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
  return (
    <div className="rr-editor" onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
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
              <span>{labels.get(b.name) ?? b.name}</span>
            </button>
          ))}
        </div>
        <small className="rr-help">Spine 4.3　·　{fps} FPS</small>
      </aside>
      <section className="rr-work">
        <div className="rr-row rr-tools">
          <button onClick={() => history()} disabled={busy || !past.current.length} title="撤销 ⌘/Ctrl Z">
            <Icon name="undo" />
            撤销
          </button>
          <button onClick={() => history(true)} disabled={busy || !future.current.length}>
            <Icon name="redo" />
            重做
          </button>
          <button aria-pressed={showBones} onClick={() => setShowBones(b => !b)}>
            <Icon name="rig" />
            骨架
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
        <div className="rr-screen">
          <canvas data-testid="retro-rig-canvas" aria-label="骨骼动画预览" ref={canvas} />
          <svg className="rr-overlay" onPointerDown={e => startDrag(e)} aria-label="骨骼关节和旋转控制">
            {showBones &&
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
              frame?.joints.map(j => (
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
            {showBones && joint && (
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
        <small className="rr-caption">拖动关节移位 · 拖动圆环手柄旋转 · 拖动空白处平移</small>
      </section>
      <aside className="rr-inspector">
        <div className="rr-heading">
          <strong>姿势</strong>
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
                  value={value}
                  disabled={disabled || readonly || playing}
                  onSelect={() => select({ channel: c })}
                  onInput={value => setValue(c, value, true)}
                  onEnd={() => {
                    typing.current = false;
                  }}
                />
                <button
                  aria-label={trackNames[c] + (here ? '删除关键帧' : '添加关键帧')}
                  disabled={disabled || readonly || playing}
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
            {tracks.scale || tracks.translate
              ? '合并轴轨道只读。其余为相对初始姿势的值。'
              : '相对初始姿势 · 修改数值自动打帧'}
          </small>
        </div>
        <div className="rr-actions">
          <RetroAssistant
            kind="pose"
            disabled={disabled || playing || !!tracks.translate}
            selection={{
              bone,
              clip,
              time,
              rotate: joint?.values.rotate,
              x: joint?.values.translatex,
              y: joint?.values.translatey
            }}
            onApply={patch => commit(applyPose(data, cursor, patch))}
          />
          <button className="btn-primary" data-testid="retro-rig-save" disabled={!dirty || disabled} onClick={save}>
            <Icon name="save" size={14} />
            保存动画
          </button>
        </div>
      </aside>
      <section className="rr-timeline">
        <div className="rr-row rr-transport">
          <select
            data-testid="retro-rig-clip"
            aria-label="动作"
            value={clip}
            onChange={e => select({ clip: e.target.value, time: 0 })}
          >
            {Object.keys(data).map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button disabled={disabled} aria-label="上一帧" onClick={() => select({ time: nearestFrame(time - step) })}>
            ◀
          </button>
          <button disabled={disabled} data-testid="retro-rig-play" onClick={() => togglePlayback()}>
            <Icon name={playing ? 'stop' : 'play'} size={13} />
            {playing ? '暂停' : '播放'}
          </button>
          <button disabled={disabled} aria-label="下一帧" onClick={() => select({ time: nearestFrame(time + step) })}>
            ▶
          </button>
          <select value={rate} aria-label="播放倍速" onChange={e => setRate(Number(e.target.value))}>
            {[0.25, 0.5, 1, 2].map(r => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
          <output>
            {frameNumber} / {Math.round(duration * fps)} 帧
          </output>
          <div className="rr-space" />
          <select
            aria-label="关键帧插值"
            disabled={disabled || playing || blocked || !currentKey || currentKey === tracks[channel]?.at(-1)}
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
            data-testid="retro-key-add"
            disabled={disabled || blocked || playing || !!currentKey}
            onClick={() => setValue(channel, joint!.values[channel])}
          >
            ＋ 关键帧
          </button>
          <button
            data-testid="retro-key-delete"
            disabled={disabled || blocked || playing || !currentKey}
            onClick={() => commit(editTrack(data, cursor, { type: 'remove' }))}
          >
            删除帧
          </button>
        </div>
        <div className="rr-grid">
          <output>{time.toFixed(3)} s</output>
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
                    data-key-time={at(key)}
                    data-active={sameTime(at(key), time)}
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
