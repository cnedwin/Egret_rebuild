// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EditorProps } from './RetroWorkspace';
import { Icon } from './RetroIcon';
import { Inspector } from './RetroInspector';
import {
  advance,
  components,
  fitWidget,
  moveBy,
  newWidget,
  patchLayout,
  sceneKey,
  startHistory,
  widgetName,
  type Box,
  type Frame,
  type Layout,
  type Override,
  type Position,
  type Widget
} from './retro-layout';

const transferKey = 'application/x-wing-component';
type Drag = { pointer: number; box: Box; frame: Frame; start: Position; next: Layout; resize: boolean };
type Props = EditorProps & { layout: Layout; origin: string };

export function RetroLayout({ project, layout, origin, onState, onContext, onSaved, onRefresh }: Props) {
  const [base, setBase] = useState(layout);
  const [history, update] = useState(() => startHistory(layout));
  const [transient, show] = useState<Layout | null>(null);
  const draft = transient ?? history.draft;
  const [selected, select] = useState('');
  const [conflicted, conflict] = useState(false);
  const [frame, render] = useState<Frame | null>(null);
  const [playing, play] = useState(false);
  const [snap, grid] = useState(false);
  const [zoom, magnify] = useState(1);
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
  const drag = useRef<Drag | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const scene = frame?.currentScene;
  const size = { width: frame?.designWidth || project.width, height: frame?.designHeight || project.height };
  const fit = Math.max(0.01, Math.min((area.width - 48) / size.width, (area.height - 48) / size.height));
  const scale = fit * zoom;
  // The iframe reports geometry asynchronously. Controlled inputs and arrow keys need the
  // most recent local value even when several edits arrive in a single animation frame.
  const boxes = (frame?.boxes ?? [])
    .filter(b => b.isUiWidget || b.editable || !!b.props.text)
    .map(b => {
      if (!b.editable || b.isSpawnedProp || b.isUiWidget) return b;
      const patch = draft.overrides?.[sceneKey(scene, b.id)] ?? draft.overrides?.[b.id];
      return patch && patch.signature === b.signature ? { ...b, props: { ...b.props, ...patch } } : b;
    });
  const widgets = draft.uiWidgets ?? [];
  const visible = widgets.filter(item => !item.sceneId || !scene || item.sceneId === scene);
  const item = visible.find(widget => widget.id === selected);
  const box = boxes.find(b => b.id === selected);
  const editable = !!item || !!(box?.editable && !box.isUiWidget && !box.isSpawnedProp);
  const key = sceneKey(scene, selected);
  const locked = busy || playing || !frame;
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
      if (d.error) return warn(String(d.error));
      if (
        !(d.rect?.width > 0 && d.rect.height > 0 && d.designWidth > 0 && d.designHeight > 0) ||
        !Array.isArray(d.scenes) ||
        !Array.isArray(d.boxes)
      )
        return;
      warn('');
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
  }, [draft, ready, playing, scale, origin]);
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
    if (!editable) return;
    commit(patchLayout(history.draft, size, scene, selected, values, box));
  }
  function add(kind: string, point?: Position) {
    if (locked || !components.some(c => c.kind === kind)) return;
    const entry = newWidget(kind, size, scene, point);
    commit({ ...draft, uiWidgets: [...widgets, entry] });
    select(entry.id);
    filter('');
  }
  function duplicate() {
    if (!item || locked) return;
    const copy = fitWidget(
      {
        ...item,
        id: newWidget('label', size).id,
        anchor: 'free',
        x: (box?.props.x ?? item.x) + 16,
        y: (box?.props.y ?? item.y) + 16
      },
      size
    );
    commit({ ...draft, uiWidgets: [...widgets, copy] });
    select(copy.id);
  }
  function remove() {
    if (!item || locked) return;
    commit({ ...draft, uiWidgets: widgets.filter(widget => widget.id !== selected) });
    select('');
  }
  function reorder(delta: number) {
    if (!item) return;
    const peer = visible[visible.indexOf(item) + delta];
    if (!peer) return;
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
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id));
      const data = await response.json();
      if (!response.ok || data?.project?.id !== project.id || !data.layout) throw Error('无法载入项目布局');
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
  async function save() {
    if (!dirty || busy || drag.current || playing) return;
    wait(true);
    fail('');
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: draft, baseLayout: base })
      });
      const data = await response.json();
      if (response.status === 409 && data.code === 'LAYOUT_CONFLICT') conflict(true);
      if (!response.ok) throw Error(data.error || '布局保存失败');
      conflict(false);
      setBase(data.layout);
      update(prev => ({ ...prev, draft: data.layout }));
      onSaved(data);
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
    if (!target.editable || (target.isSpawnedProp && !target.isUiWidget)) return;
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
    const w = history.draft.uiWidgets?.find(entry => entry.id === target.id);
    const values =
      action.resize && w
        ? {
            width: Math.round(
              (w.width ?? target.width / scale) + (dx * 2 * size.width) / start.rect.width / (w.scale || 1)
            ),
            height: Math.round(
              (w.height ?? target.height / scale) + (dy * 2 * size.height) / start.rect.height / (w.scale || 1)
            )
          }
        : moveBy(
            target,
            start,
            Math.max(-target.left, Math.min(dx, start.rect.width - target.left - target.width)),
            Math.max(-target.top, Math.min(dy, start.rect.height - target.top - target.height)),
            snap
          );
    action.next = patchLayout(history.draft, size, scene, target.id, values, target);
    show(action.next);
  }
  function finish(event: React.PointerEvent, cancel = false) {
    const action = drag.current;
    if (!action || action.pointer !== event.pointerId) return;
    drag.current = null;
    show(null);
    if (action && !cancel) commit(action.next);
  }
  const layer = (id: string, title: string, icon: string, readonly: boolean) =>
    (title + id).toLowerCase().includes(query.toLowerCase()) && (
      <button
        type="button"
        key={id}
        className="rw-layer"
        data-testid={'retro-layer-' + id}
        aria-pressed={id === selected}
        title={title + ' · ' + id}
        onClick={() => select(id)}
      >
        <Icon name={icon} size={15} />
        <span>{title}</span>
        {readonly && <small>只读</small>}
      </button>
    );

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
        <h3>
          <Icon name="layers" />
          显示列表 <small>{visible.length + boxes.filter(b => !b.isUiWidget).length}</small>
        </h3>
        <input placeholder="筛选图层…" aria-label="筛选图层" value={query} onChange={e => filter(e.target.value)} />
        <nav aria-label="显示列表">
          {[...visible].reverse().map(w => layer(w.id, w.text || widgetName(w.kind), w.kind, false))}
          {boxes.some(b => !b.isUiWidget) && <h4>场景控件</h4>}
          {boxes
            .filter(b => !b.isUiWidget)
            .map(b => layer(b.id, b.props.text || b.label || b.id, 'cursor', !b.editable))}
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
            disabled={!frame || busy}
            aria-pressed={playing}
            onClick={() => play(!playing)}
          >
            <Icon name={playing ? 'stop' : 'play'} />
            {playing ? '停止' : '试玩'}
          </button>
        </div>
        <div className="rw-viewport" ref={viewport}>
          <div
            className="rw-page"
            style={{ width: Math.round(size.width * scale), height: Math.round(size.height * scale) }}
          >
            {area.width > 0 && (
              <iframe
                ref={iframe}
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
                style={{
                  ...frame.rect,
                  backgroundSize:
                    (frame.rect.width * 8) / size.width + 'px ' + (frame.rect.height * 8) / size.height + 'px'
                }}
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
                  add(e.dataTransfer.getData(transferKey), {
                    x: ((e.clientX - rect.left) * size.width) / rect.width,
                    y: ((e.clientY - rect.top) * size.height) / rect.height
                  });
                }}
              >
                {boxes.map(b => (
                  <div
                    role="button"
                    key={b.id}
                    tabIndex={0}
                    aria-label={b.label || b.id}
                    data-testid={'retro-box-' + b.id}
                    className={'rw-box' + (b.id === selected ? ' active' : '')}
                    style={{
                      left: b.left,
                      top: b.top,
                      width: b.width,
                      height: b.height,
                      cursor: b.editable ? 'move' : 'pointer',
                      pointerEvents: b.editable ? 'auto' : 'none'
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') select(b.id);
                    }}
                    onPointerDown={e => begin(e, b, false)}
                  >
                    {b.id === selected && (
                      <>
                        <span>{name}</span>
                        {item && <div className="rw-handle" onPointerDown={e => begin(e, b, true)} />}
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
          {...{ box, item, patch, duplicate, remove, reorder, restore, editable, locked, size }}
          title={name}
          changed={!!draft.overrides?.[key]}
        />
      </aside>
    </div>
  );
}
