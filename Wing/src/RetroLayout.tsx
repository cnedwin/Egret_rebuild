// SPDX-License-Identifier: Apache-2.0
import { useVersionWriter } from './workbench/git-editor';
import { workbenchFetch as fetch } from './workbench/request';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EditorProps } from './RetroWorkspace';
import { Icon } from './RetroIcon';
import { Inspector } from './RetroInspector';
import { RetroLayers, type Masks, type LayerFlag } from './RetroLayers';
import './retro-layers.css';
import {
  advance,
  components,
  alignBox,
  applyBrush,
  assistantContext,
  brushFor,
  placeCopy,
  removeWidget,
  sourceLink,
  type Brush,
  type Source,
  moveBy,
  newWidget,
  overrideKey,
  patchLayout,
  sceneKey,
  screenOf,
  startHistory,
  widgetName,
  withEdit,
  type Box,
  type Frame,
  type Layout,
  type Override,
  type Position,
  type Widget
} from './retro-layout';

const transferKey = 'application/x-wing-component';
type Drag = { pointer: number; box: Box; frame: Frame; start: Position; next: Layout; resize: boolean };
export type LayoutCheckpoint = {
  history: ReturnType<typeof startHistory>;
  selected: string;
  device: string;
  zoom: number;
  sets: Record<string, Masks>;
};
type Props = EditorProps & {
  layout: Layout;
  origin: string;
  files: Source[];
  onOpenSource: (path: string, line: number, code?: string) => void;
};
const devices = ['390×844', '360×640', '768×1024', '844×390', '1280×720', '1920×1080'];

/** Lines eight units apart, from the design's corner. */
function ruled(frame: Frame) {
  const { x, y, width, height } = screenOf(frame);
  const across = frame.rect.width / width,
    down = frame.rect.height / height;
  return {
    backgroundSize: 8 * across + 'px ' + 8 * down + 'px',
    backgroundPosition: -x * across + 'px ' + -y * down + 'px'
  };
}

export function RetroLayout({
  memory,
  project,
  layout,
  origin,
  files,
  onOpenSource,
  onState,
  onContext,
  onSaved,
  onRefresh
}: Props) {
  const [saved] = useState(() =>
    memory?.layout && JSON.stringify(memory.layout.history.draft) === JSON.stringify(layout) ? memory.layout : undefined
  );
  const [base, setBase] = useState(layout);
  const [history, update] = useState(() => saved?.history ?? startHistory(layout));
  const [transient, show] = useState<Layout | null>(null);
  const draft = transient ?? history.draft;
  const [selected, select] = useState(saved?.selected ?? '');
  const [conflicted, conflict] = useState(false);
  const [raw, render] = useState<Frame | null>(null);
  const [device, setDevice] = useState(saved?.device ?? '');
  const [sets, setLayers] = useState<Record<string, Masks>>(saved?.sets ?? {});
  const [library, stash] = useState<Widget[]>([]);
  const [brush, remember] = useState<Brush>();
  const [switching, transition] = useState(false);
  const [playing, play] = useState(false);
  const [snap, grid] = useState(false);
  const [zoom, magnify] = useState(saved?.zoom ?? 1);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [stageError, warn] = useState('');
  const [ready, start] = useState(false);
  const [reload, restart] = useState(0);
  const [area, measure] = useState({ width: 0, height: 0 });
  const [query, filter] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const sequence = useRef(0);
  const cropSequence = useRef(0);
  const lastScene = useRef<string | undefined>(undefined);
  const drag = useRef<Drag | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  useLayoutEffect(() => {
    // A rejected save, a drag preview or explicit discard must not become a restore point.
    if (memory && !dirty && !busy && !transient && !conflicted)
      memory.layout = { history, selected, sets, device, zoom };
  }, [memory, history, dirty, busy, transient, conflicted, selected, sets, device, zoom]);
  const scene = raw?.currentScene;
  const size = { width: raw?.designWidth || project.width, height: raw?.designHeight || project.height };
  const [vw, vh] = device ? device.split('×').map(Number) : [size.width, size.height];
  const fit = Math.max(0.01, Math.min((area.width - 48) / vw, (area.height - 48) / vh));
  const scale = fit * zoom;
  // Set the iframe's actual CSS viewport to the device resolution. Only shrink its presentation.
  const screenScale = device ? scale : 1;
  const projectRect = (rect: Frame['rect']) => ({
    width: rect.width * screenScale,
    height: rect.height * screenScale,
    left: rect.left * screenScale,
    top: rect.top * screenScale
  });
  const frame =
    raw &&
    (!device ? raw : { ...raw, rect: projectRect(raw.rect), boxes: raw.boxes.map(b => ({ ...b, ...projectRect(b) })) });
  const shown = frame ? screenOf(frame) : size;
  const masks = sets[scene || ''] ?? {};
  function setMask(ids: string[], changes: LayerFlag) {
    const next = { ...masks };
    for (const id of ids) next[id] = { ...next[id], ...changes };
    setLayers({ ...sets, [scene || '']: next });
  }
  const blocked = (id: string) => masks[id]?.locked || masks[id]?.hidden;
  // The iframe reports geometry asynchronously. Controlled inputs and arrow keys need the
  // most recent local value even when several edits arrive in a single animation frame.
  const boxes = (frame?.boxes ?? [])
    .filter(b => b.isUiWidget || b.editable || b.dynamic || !!b.props.text)
    .map(b => {
      if (!b.editable || b.isSpawnedProp || b.isUiWidget) return b;
      const patch = draft.overrides?.[sceneKey(scene, b.id)] ?? draft.overrides?.[b.id];
      return patch && patch.signature === b.signature ? withEdit(b, patch) : b;
    });
  const widgets = draft.uiWidgets ?? [];
  const visible = widgets.filter(item => !item.sceneId || !scene || item.sceneId === scene);
  const item = visible.find(widget => widget.id === selected);
  const box = boxes.find(b => b.id === selected);
  const editable = !!item || !!(box?.editable && !box.isUiWidget && !box.isSpawnedProp);
  const key = overrideKey(draft, scene, selected, box);
  const locked = busy || playing || !frame || switching;
  const link = selected ? sourceLink(files, item, box) : undefined;
  const name = item ? widgetName(item.kind) : box?.label || box?.id;
  useLayoutEffect(() => {
    onState(dirty, busy);
  }, [onState, dirty, busy]);
  useLayoutEffect(() => {
    onContext(
      [scene && '场景 ' + scene, name && name + ' (' + selected + ')', item?.text || box?.props.text]
        .filter(Boolean)
        .join('，')
    );
  }, [scene, name, selected, item?.text, box?.props.text, onContext]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      measure({ width: entry.contentRect.width, height: entry.contentRect.height })
    );
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  // Only the preview under our frame can report geometry. Never take the document to save from a game.
  useEffect(() => {
    function receive(event: MessageEvent) {
      const d = event.data;
      if (event.origin !== origin || event.source !== iframe.current?.contentWindow || d?.source !== 'egret-wing-stage')
        return;
      if (d.type === 'ready') start(true);
      if (d.type === 'runtime-error') warn(String(d.message || '舞台加载失败'));
      if (d.type !== 'retro-frame' || d.requestId !== sequence.current) return;
      transition(false);
      if (d.error) return warn(String(d.error));
      if (
        !(d.rect?.width > 0 && d.rect.height > 0 && d.designWidth > 0 && d.designHeight > 0) ||
        !Array.isArray(d.scenes) ||
        !Array.isArray(d.boxes)
      )
        return;
      warn('');
      if (lastScene.current !== undefined && lastScene.current !== d.currentScene) select('');
      lastScene.current = d.currentScene;
      render(d);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [origin]);

  function send(sceneId?: string) {
    iframe.current?.contentWindow?.postMessage(
      {
        target: 'egret-wing-stage',
        type: 'retro-apply',
        layout: draft,
        playing,
        hidden: Object.keys(masks).filter(id => masks[id].hidden),
        hiddenScene: scene,
        requestId: ++sequence.current,
        sceneId
      },
      origin
    );
  }
  useEffect(() => {
    if (!ready) return;
    const tick = requestAnimationFrame(() => send());
    return () => cancelAnimationFrame(tick);
  }, [draft, ready, playing, scale, origin, sets, scene, device]);

  // A game's icons can arrive after the title even when its simulation is paused.
  // Retry at fixed offsets from scene entry, using the current draft, never an old snapshot.
  const refresh = useRef(() => {});
  useLayoutEffect(() => {
    refresh.current = () => {
      if (!locked && !drag.current) send();
    };
  });
  useEffect(() => {
    if (!ready || playing) return;
    const timers = [350, 950, 2700].map(ms => window.setTimeout(() => refresh.current(), ms));
    return () => timers.forEach(n => window.clearTimeout(n));
  }, [scene, ready, playing]);

  function picture(): Promise<string> {
    const target = iframe.current?.contentWindow;
    const id = --cropSequence.current;
    return new Promise((resolve, reject) => {
      const finish = (png?: string) => {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        if (typeof png === 'string' && png.startsWith('data:image/png;base64,') && png.length <= 900000) resolve(png);
        else reject(Error('无法截取当前控件，请取消附图或稍后重试。'));
      };
      const receive = (event: MessageEvent) => {
        const msg = event.data;
        if (
          event.source === target &&
          event.origin === origin &&
          msg?.source === 'egret-wing-stage' &&
          msg.type === 'retro-frame' &&
          msg.requestId === id
        )
          finish(msg.picture);
      };
      const timer = window.setTimeout(() => finish(), 4000);
      window.addEventListener('message', receive);
      target?.postMessage(
        { target: 'egret-wing-stage', type: 'retro-apply', requestId: id, captureId: selected },
        origin
      );
    });
  }
  useEffect(() => {
    if (frame || stageError) return;
    const t = window.setTimeout(() => warn('舞台未就绪，可重新载入或检查工程代码。'), 16000);
    return () => window.clearTimeout(t);
  }, [frame, stageError, reload]);

  function commit(next: Layout | 'undo' | 'redo') {
    if (busy || playing) return;
    fail('');
    update(prev => advance(prev, next));
  }
  function patch(values: Partial<Widget> & Override) {
    if (!editable || blocked(selected) || locked) return;
    commit(patchLayout(history.draft, shown, scene, selected, values, box));
  }
  function add(kind: string, point?: Position) {
    if (locked || !components.some(c => c.kind === kind)) return;
    const entry = newWidget(kind, shown, scene, point);
    commit({ ...draft, uiWidgets: [...widgets, entry] });
    select(entry.id);
    filter('');
  }
  function reuse(source: Widget, clicked?: Box) {
    if (locked) return;
    const copy = placeCopy(source, widgets, shown, scene, clicked);
    commit({ ...draft, uiWidgets: [...widgets, copy] });
    select(copy.id);
    filter('');
  }
  function duplicate() {
    if (item && !blocked(selected)) reuse(item, box);
  }
  function remove() {
    if (!item || locked || blocked(selected)) return;
    const connected = widgets.filter(w => w.popupId === selected);
    if (
      connected.length &&
      !window.confirm('删除此弹窗会同时取消 ' + connected.length + ' 个按钮的打开动作，确定删除？')
    )
      return;
    commit({ ...draft, uiWidgets: removeWidget(widgets, selected) });
    select('');
  }
  function reorder(delta: number) {
    if (!item) return;
    const peer = visible[visible.indexOf(item) + delta];
    if (!peer || masks[peer.id]?.locked) return;
    const list = [...widgets];
    list[widgets.indexOf(item)] = peer;
    list[widgets.indexOf(peer)] = item;
    commit({ ...draft, uiWidgets: list });
  }
  function restore() {
    const overrides = { ...draft.overrides };
    delete overrides[key];
    commit({ ...draft, overrides });
  }
  async function reloadLayout() {
    if (busy || (dirty && !window.confirm('这会放弃未保存的布局草稿，载入磁盘上的版本。继续吗？'))) return;
    wait(true);
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id), {
        headers: { 'x-wing-project-key': project.projectKey }
      });
      const data = await response.json();
      if (
        !response.ok ||
        data?.project?.id !== project.id ||
        !data.layout ||
        data.project?.projectKey !== project.projectKey
      )
        throw Error('无法载入项目布局');
      setBase(data.layout);
      update(startHistory(data.layout));
      onRefresh();
      select('');
      conflict(false);
      fail('');
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法重新载入');
    } finally {
      wait(false);
    }
  }
  useVersionWriter(save);
  async function save() {
    if (!dirty || busy || drag.current || playing) return;
    wait(true);
    fail('');
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': project.projectKey },
        body: JSON.stringify({ layout: draft, baseLayout: base })
      });
      const data = await response.json();
      if (response.status === 409 && data.code === 'LAYOUT_CONFLICT') conflict(true);
      if (!response.ok) throw Error(data.error || '布局保存失败');
      if (
        !data.layout ||
        (data.autoForked ? !project.isTemplate || data.projectId === project.id : data.projectId !== project.id)
      )
        throw Error('无法核实保存目标，布局草稿已保留。');
      conflict(false);
      setBase(data.layout);
      update(prev => ({ ...prev, draft: data.layout }));
      onSaved(data);
      return data;
    } catch (err) {
      fail(err instanceof Error ? err.message : '布局保存失败');
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        busy ||
        drag.current ||
        document.querySelector('dialog[open], [role="alertdialog"], .modal-backdrop')
      )
        return;
      const command = e.ctrlKey || e.metaKey;
      const code = e.key.toLowerCase();
      if (command && code === 's') {
        e.preventDefault();
        void save();
        return;
      }
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (code === 'escape') {
        if (playing) play(false);
        else select('');
        return;
      }
      if (locked) return;
      if (command && (code === 'z' || code === 'y')) {
        e.preventDefault();
        commit(e.shiftKey || code === 'y' ? 'redo' : 'undo');
      } else if (command && code === 'd' && item) {
        e.preventDefault();
        duplicate();
      } else if (item && (code === 'delete' || code === 'backspace')) {
        e.preventDefault();
        remove();
      } else if (box && editable && code.startsWith('arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        patch({
          x: box.props.x + (code === 'arrowleft' ? -step : code === 'arrowright' ? step : 0),
          y: box.props.y + (code === 'arrowup' ? -step : code === 'arrowdown' ? step : 0)
        });
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  function begin(event: React.PointerEvent<HTMLDivElement>, target: Box, resize: boolean) {
    event.stopPropagation();
    if (event.button !== 0 || locked || !frame || drag.current || !overlay.current) return;
    select(target.id);
    event.currentTarget.focus({ preventScroll: true });
    if (blocked(target.id) || !target.editable || (target.isSpawnedProp && !target.isUiWidget)) return;
    // A control can disappear from the clipped stage during a drag. Its owner must outlive it.
    overlay.current.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      box: target,
      frame,
      resize,
      start: { x: event.clientX, y: event.clientY },
      next: history.draft
    };
  }
  function move(event: React.PointerEvent) {
    const action = drag.current;
    if (!action || event.pointerId !== action.pointer) return;
    const dx = event.clientX - action.start.x,
      dy = event.clientY - action.start.y;
    const { box: target, frame: start } = action;
    const screen = screenOf(start);
    const w = history.draft.uiWidgets?.find(entry => entry.id === target.id);
    const values =
      action.resize && w
        ? {
            width: Math.round(
              (w.width ?? target.width / scale) + (dx * 2 * screen.width) / start.rect.width / (w.scale || 1)
            ),
            height: Math.round(
              (w.height ?? target.height / scale) + (dy * 2 * screen.height) / start.rect.height / (w.scale || 1)
            )
          }
        : moveBy(
            target,
            start,
            Math.max(-target.left, Math.min(dx, start.rect.width - target.left - target.width)),
            Math.max(-target.top, Math.min(dy, start.rect.height - target.top - target.height)),
            snap
          );
    action.next = patchLayout(history.draft, screen, scene, target.id, values, target);
    show(action.next);
  }
  function finish(event: React.PointerEvent, cancel = false) {
    const action = drag.current;
    if (!action || action.pointer !== event.pointerId) return;
    drag.current = null;
    show(null);
    if (action && !cancel) commit(action.next);
  }
  return (
    <div className="rw-work" data-testid="retro-layout">
      <aside className="rw-pane rw-left">
        <h3>
          <Icon name="grid" />
          组件库
        </h3>
        <div className="rw-palette">
          {components.map(c => (
            <button
              type="button"
              key={c.kind}
              data-testid={'retro-add-' + c.kind}
              draggable={!locked}
              disabled={locked}
              onClick={() => add(c.kind)}
              onDragStart={e => e.dataTransfer.setData(transferKey, c.kind)}
              title={'添加' + c.title + '，或拖到舞台'}
            >
              <Icon name={c.kind} size={20} />
              {c.title}
            </button>
          ))}
        </div>
        {!!library.length && (
          <details open className="rw-library">
            <summary>复用组件 · 本次编辑</summary>
            {library.map(w => (
              <div key={w.id}>
                <button disabled={locked} title="添加到当前场景" onClick={() => reuse(w)}>
                  ＋ {w.text || widgetName(w.kind)}
                </button>
                <button aria-label="移出复用组件" onClick={() => stash(library.filter(row => row.id !== w.id))}>
                  ×
                </button>
              </div>
            ))}
          </details>
        )}
        <h3>
          <Icon name="layers" />
          显示列表 <small>{visible.length + boxes.filter(b => !b.isUiWidget).length}</small>
        </h3>
        <input placeholder="筛选图层…" aria-label="筛选图层" value={query} onChange={e => filter(e.target.value)} />
        <nav aria-label="显示列表">
          <RetroLayers widgets={visible} disabled={locked} {...{ boxes, masks, setMask, selected, select, query }} />
          {frame && !visible.length && !boxes.length && <p>当前场景未注册 UI，可从组件库添加。</p>}
        </nav>
      </aside>
      <section className="rw-stage">
        <div className="rw-tools">
          {frame?.scenes.length ? (
            <select
              aria-label="当前场景"
              data-testid="retro-scene"
              disabled={locked}
              value={scene || ''}
              onChange={e => {
                select('');
                transition(true);
                send(e.target.value);
              }}
            >
              {frame.scenes.map(s => (
                <option key={s.id} value={s.id}>
                  {s.label || s.id}
                </option>
              ))}
            </select>
          ) : (
            <span>舞台</span>
          )}
          <button
            type="button"
            aria-label="重载舞台"
            title="重载舞台，保留布局草稿"
            onClick={() => {
              sequence.current++;
              start(false);
              transition(false);
              play(false);
              render(null);
              warn('');
              restart(n => n + 1);
            }}
          >
            <Icon name="reload" />
          </button>
          <div className="rw-gap" />
          <button type="button" title="移动时吸附到 8 像素网格" aria-pressed={snap} onClick={() => grid(!snap)}>
            <Icon name="grid" />
            吸附
          </button>
          <select value={zoom} aria-label="舞台缩放" onChange={e => magnify(Number(e.target.value))}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map(n => (
              <option key={n} value={n}>
                {n === 1 ? '适应窗口' : n * 100 + '%'}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="retro-play"
            disabled={!frame || busy || switching}
            aria-pressed={playing}
            onClick={() => play(!playing)}
          >
            <Icon name={playing ? 'stop' : 'play'} />
            {playing ? '停止' : '试玩'}
          </button>
        </div>
        <div className="rw-viewport" ref={viewport}>
          <div className="rw-page" style={{ width: Math.round(vw * scale), height: Math.round(vh * scale) }}>
            {area.width > 0 && (
              <iframe
                ref={iframe}
                style={
                  device
                    ? { width: vw, height: vh, transformOrigin: 'top left', transform: 'scale(' + scale + ')' }
                    : undefined
                }
                key={reload}
                title="复古 UI 舞台"
                data-testid="retro-stage"
                sandbox="allow-scripts allow-same-origin"
                tabIndex={playing ? 0 : -1}
                src={origin + '/stage.html?retro=1&draft=1&project=' + encodeURIComponent(project.id) + '&t=' + reload}
              />
            )}
            {!playing && frame && (
              <div
                className={'rw-overlay' + (snap ? ' snap' : '')}
                style={{ ...frame.rect, ...ruled(frame) }}
                ref={overlay}
                onPointerDown={() => {
                  if (!drag.current) select('');
                }}
                onPointerMove={move}
                onPointerUp={event => finish(event)}
                onPointerCancel={event => finish(event, true)}
                onLostPointerCapture={event => finish(event, true)}
                onDragOver={e => {
                  if (e.dataTransfer.types.includes(transferKey)) e.preventDefault();
                }}
                onDrop={e => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const screen = screenOf(frame);
                  add(e.dataTransfer.getData(transferKey), {
                    x: screen.x + ((e.clientX - rect.left) * screen.width) / rect.width,
                    y: screen.y + ((e.clientY - rect.top) * screen.height) / rect.height
                  });
                }}
              >
                {boxes
                  .filter(b => !masks[b.id]?.hidden)
                  .map(b => (
                    <div
                      role="button"
                      key={b.id}
                      tabIndex={blocked(b.id) ? -1 : 0}
                      aria-label={b.label || b.id}
                      data-testid={'retro-box-' + b.id}
                      className={'rw-box' + (b.id === selected ? ' active' : '')}
                      style={{
                        left: b.left,
                        top: b.top,
                        width: b.width,
                        height: b.height,
                        cursor: b.editable ? 'move' : 'pointer',
                        pointerEvents: b.editable && !blocked(b.id) ? 'auto' : 'none'
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') select(b.id);
                      }}
                      onPointerDown={e => begin(e, b, false)}
                    >
                      {b.id === selected && (
                        <>
                          <span>{name}</span>
                          {item && !blocked(b.id) && (
                            <div className="rw-handle" onPointerDown={e => begin(e, b, true)} />
                          )}
                        </>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
          {(!frame || stageError) && (
            <div className="rw-loading" role="status">
              {stageError || '正在载入舞台…'}
            </div>
          )}
        </div>
        <div className="rw-status">
          <span>
            {size.width} × {size.height}　{project.mode.toUpperCase()}
          </span>
          <span>{playing ? '试玩中 · 使用临时存档' : dirty ? '● 尚未保存' : '布局编辑'}</span>
          <select
            aria-label="预览分辨率"
            title="改变试玩视口，保留工程设计尺寸"
            data-testid="retro-device"
            value={device}
            onChange={e => setDevice(e.target.value)}
          >
            <option value="">设计尺寸</option>
            {devices.map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <span>{Math.round(scale * 100)}%</span>
        </div>
      </section>
      <aside className="rw-pane rw-inspector">
        <div className="rw-tools">
          <button
            type="button"
            title="撤销"
            aria-label="撤销"
            data-testid="retro-undo"
            disabled={locked || !history.past.length}
            onClick={() => commit('undo')}
          >
            <Icon name="undo" />
          </button>
          <button
            type="button"
            title="重做"
            aria-label="重做"
            data-testid="retro-redo"
            disabled={locked || !history.future.length}
            onClick={() => commit('redo')}
          >
            <Icon name="redo" />
          </button>
          <div className="rw-gap" />
          <button
            type="button"
            className="retro-primary"
            data-testid="retro-save"
            onClick={save}
            disabled={busy || playing || !dirty}
          >
            <Icon name="save" />
            {busy ? '保存中…' : project.isTemplate ? '保存为副本' : '保存布局'}
          </button>
        </div>
        {error && (
          <div className="rw-error" role="alert">
            {error}
          </div>
        )}
        {conflicted && (
          <button type="button" onClick={reloadLayout} disabled={busy}>
            放弃草稿并重新读取布局
          </button>
        )}
        <Inspector
          key={selected}
          {...{
            box,
            item,
            patch,
            duplicate,
            remove,
            reorder,
            restore,
            editable,
            size,
            link,
            onOpenSource,
            frame,
            widgets
          }}
          group={masks[selected]?.group ?? ''}
          groups={Array.from(
            new Set(
              Object.values(masks)
                .map(x => x.group?.trim())
                .filter((name): name is string => !!name)
            )
          )}
          assignGroup={group => setMask([selected], { group })}
          locked={locked || !!blocked(selected)}
          mask={masks[selected]}
          unlock={() => setMask([selected], { hidden: false, locked: false })}
          align={edge => {
            if (frame && box) patch(alignBox(box, frame, edge));
          }}
          reuse={() => {
            if (item) stash([item, ...library.filter(w => w.id !== item.id)].slice(0, 16));
          }}
          copyStyle={() => remember(brushFor(item, box))}
          pasteStyle={brush ? () => patch(applyBrush(brush, item)) : undefined}
          context={frame && box ? { ...assistantContext(frame, box, widgets), picture } : undefined}
          title={name}
          changed={!!draft.overrides?.[key]}
        />
      </aside>
    </div>
  );
}
