// SPDX-License-Identifier: Apache-2.0
import { useVersionWriter } from './workbench/git-editor';
import { workbenchFetch as fetch } from './workbench/request';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EditorProps } from './RetroWorkspace';
import { Icon } from './RetroIcon';
import { Inspector } from './RetroInspector';
import { RetroLayers, type Masks, type LayerFlag } from './RetroLayers';
import './retro-layers.css';
import { adopt, arrange, copyBranches, siblings, translate, type Arrangement } from './retro-arrange';
import {
  ancestors,
  branchIds,
  canParent,
  containerWidget,
  geometryOf,
  scrollOffset,
  advance,
  components,
  alignBox,
  applyBrush,
  assistantContext,
  brushFor,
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
type Drag = { pointer: number; box: Box; frame: Frame; start: Position; next: Layout; resize: boolean; ids: string[] };
const arrangements: [Arrangement, string][] = [
  ['left', '左对齐'],
  ['middle-x', '水平居中'],
  ['right', '右对齐'],
  ['top', '顶对齐'],
  ['middle-y', '垂直居中'],
  ['bottom', '底对齐'],
  ['space-x', '水平等距'],
  ['space-y', '垂直等距']
];
function clipOverlay(box: Box) {
  const { clip } = box;
  if (!clip) return;
  if (clip.width <= 0 || clip.height <= 0) return 'inset(100%)';
  const cuts = [
    clip.top - box.top,
    box.left + box.width - clip.left - clip.width,
    box.top + box.height - clip.top - clip.height,
    clip.left - box.left
  ];
  if (cuts.some(n => n > 0)) return 'inset(' + cuts.map(n => Math.max(0, n) + 'px').join(' ') + ')';
}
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
  onAddSkin?: () => void;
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
  onAddSkin,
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
  const [selected, focusLayer] = useState(saved?.selected ?? '');
  const [peers, choose] = useState<string[]>([]);
  const [multiple, allowMultiple] = useState(false);
  const [target, insertInto] = useState('');
  function select(id: string) {
    focusLayer(id);
    choose([]);
  }
  const [conflicted, conflict] = useState(false);
  const [raw, render] = useState<Frame | null>(null);
  const [device, setDevice] = useState(saved?.device ?? '');
  const [sets, setLayers] = useState<Record<string, Masks>>(saved?.sets ?? {});
  const [library, stash] = useState<{ root: Widget; branch: Widget[] }[]>([]);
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
  const counterRequest = useRef(0);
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
    (!device
      ? raw
      : {
          ...raw,
          rect: projectRect(raw.rect),
          boxes: raw.boxes.map(b => ({ ...b, ...projectRect(b), clip: b.clip && projectRect(b.clip) }))
        });
  const shown = frame ? screenOf(frame) : size;
  const masks = sets[scene || ''] ?? {};
  function setMask(ids: string[], changes: LayerFlag) {
    const next = { ...masks };
    for (const id of ids) next[id] = { ...next[id], ...changes };
    setLayers({ ...sets, [scene || '']: next });
  }
  function pathOf(id: string) {
    const w = byId.get(id);
    return w ? [id, ...ancestors(widgets, w).map(a => a.id)] : [id];
  }
  const blocked = (id: string) => pathOf(id).some(key => masks[key]?.locked || masks[key]?.hidden);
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
  const byId = new Map(widgets.map(w => [w.id, w]));
  const visible = widgets.filter(item => !item.sceneId || !scene || item.sceneId === scene);
  const item = visible.find(widget => widget.id === selected);
  const picked = item ? [selected, ...peers.filter(id => byId.has(id) && siblings(item, byId.get(id)!))] : [];
  const batch = picked.length > 1;
  const destination = visible.find(w => w.id === target && containerWidget(w) && !blocked(w.id));
  function pick(id: string, extend = false) {
    if (!id || (!extend && !multiple) || !item || !byId.has(id)) return select(id);
    if (picked.includes(id)) {
      const keep = picked.filter(k => k !== id);
      focusLayer(keep[0] || '');
      choose(keep.slice(1));
      return;
    }
    if (!siblings(item, byId.get(id)!)) {
      fail('请选择同一容器和场景中的组件。');
      return;
    }
    fail('');
    choose(picked);
    focusLayer(id);
  }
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
      if (lastScene.current !== undefined && lastScene.current !== d.currentScene) {
        select('');
        insertInto('');
      }
      lastScene.current = d.currentScene;
      if (d.requestId === counterRequest.current) {
        // A paused stage omits nodes hidden by the editor. Poll only the live counters,
        // leaving every layer and its visibility button in the editable tree.
        render(previous => {
          if (!previous || previous.currentScene !== d.currentScene) return d;
          const live = new Map<string, Box>(d.boxes.map((b: Box) => [b.id, b]));
          return {
            ...previous,
            boxes: previous.boxes.map(b => (live.has(b.id) ? { ...b, display: live.get(b.id)?.display } : b))
          };
        });
      } else render(d);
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
        allowPendingDisplay: true,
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

  // Inspect asynchronously completed textures and counters without replaying the layout.
  const inspect = !!(
    !batch &&
    item &&
    !blocked(item.id) &&
    ((item.cacheAsBitmap && box?.display?.cacheAsBitmap?.available) ||
      box?.display?.renderTexture?.state === 'pending' ||
      box?.display?.pixelHit?.state === 'pending' ||
      (item.observeDisplay && box?.display?.observeDisplay?.available) ||
      (playing && (item.kind === 'list' || item.kind === 'scroll')))
  );
  useEffect(() => {
    if (!ready || !inspect || switching || busy || transient) return;
    const timer = window.setInterval(() => {
      if (document.hidden || drag.current) return;
      if (!playing) counterRequest.current = sequence.current + 1;
      iframe.current?.contentWindow?.postMessage(
        {
          target: 'egret-wing-stage',
          type: 'retro-apply',
          inspectOnly: true,
          requestId: ++sequence.current
        },
        origin
      );
    }, 750);
    return () => clearInterval(timer);
  }, [ready, inspect, switching, busy, origin, transient, draft, playing]);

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
    if ('parentId' in values) return attach(selected, values.parentId ?? '');
    commit(patchLayout(history.draft, shown, scene, selected, values, box));
  }
  function attach(id: string, parentId: string) {
    if (locked || blocked(id)) return;
    const source = visible.find(w => w.id === id);
    const parent = visible.find(w => w.id === parentId);
    if (!source || (source.parentId || '') === parentId) return;
    if (parentId && (!parent || blocked(parentId) || !canParent(widgets, source, parent))) {
      fail('无法移入该容器。请检查锁定、场景和嵌套层级，最多支持 8 层。');
      return;
    }
    const next = adopt(widgets, source, parent, shown, boxes);
    commit({ ...draft, uiWidgets: widgets.map(w => (w === source ? next : w)) });
    select(id);
  }
  function add(kind: string, point?: Position) {
    if (locked || !components.some(c => c.kind === kind)) return;
    let entry = newWidget(kind, shown, scene, point);
    if (destination && kind !== 'popup-panel') {
      entry.sceneId = destination.sceneId || null;
      if (!canParent(widgets, entry, destination)) return fail('已经达到 8 层嵌套上限，请改选上级容器。');
      entry = adopt(widgets, entry, destination, shown, boxes);
      if (!point) {
        entry.x = 0;
        entry.y = scrollOffset(destination);
      }
    }
    commit({ ...draft, uiWidgets: [...widgets, entry] });
    if (kind === 'skin') onAddSkin?.();
    select(entry.id);
    filter('');
  }
  function reuse(source: Widget[], roots: string[], fromLibrary = false) {
    if (locked) return;
    const result = copyBranches(source, roots, widgets, shown, scene, fromLibrary ? [] : boxes, fromLibrary);
    commit({ ...draft, uiWidgets: [...widgets, ...result.copies] });
    focusLayer(result.roots[0]);
    choose(result.roots.slice(1));
    filter('');
  }
  function duplicate() {
    if (item && !picked.some(blocked)) reuse(widgets, picked);
  }
  function remove() {
    if (!item || locked || picked.some(blocked)) return;
    const gone = branchIds(widgets, picked);
    if (Array.from(gone).some(blocked)) return fail('子图层已隐藏或锁定，请先显示并解锁后再删除。');
    const connected = widgets.filter(w => !gone.has(w.id) && w.popupId && gone.has(w.popupId));
    if (
      connected.some(w =>
        pathOf(w.id).some(id => Object.values(sets).some(group => group[id]?.locked || group[id]?.hidden))
      )
    )
      return fail('关联按钮已锁定或隐藏。请先将按钮和所属容器显示并解锁。');
    if (
      (connected.length || gone.size > 1) &&
      !window.confirm(
        '删除所选组件及子项，共 ' +
          gone.size +
          ' 项。' +
          (connected.length ? '同时取消 ' + connected.length + ' 个按钮的打开动作。' : '') +
          '确定删除？'
      )
    )
      return;
    commit({ ...draft, uiWidgets: removeWidget(widgets, picked) });
    select('');
  }
  function reorder(delta: number) {
    if (!item || locked || blocked(item.id)) return;
    const level = visible.filter(w => siblings(item, w) && (w.zIndex ?? 0) === (item.zIndex ?? 0));
    const peer = level[level.indexOf(item) + delta];
    if (!peer || blocked(peer.id)) return fail('该方向没有可移动的同级组件，请检查深度与锁定。');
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
        else {
          select('');
          allowMultiple(false);
        }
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
      } else if ((box || item) && editable && code.startsWith('arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = code === 'arrowleft' ? -step : code === 'arrowright' ? step : 0;
        const dy = code === 'arrowup' ? -step : code === 'arrowdown' ? step : 0;
        if (batch) {
          if (!picked.some(blocked)) commit(translate(draft, shown, picked, boxes, { x: dx, y: dy }));
        } else {
          const at = item ? geometryOf(item, box, shown) : box?.props;
          if (at) patch({ x: at.x + dx, y: at.y + dy });
        }
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  function begin(event: React.PointerEvent<HTMLDivElement>, target: Box, resize: boolean) {
    event.stopPropagation();
    if (event.button !== 0 || locked || !frame || drag.current || !overlay.current) return;
    if (!resize && (event.ctrlKey || event.metaKey || event.shiftKey || (multiple && !picked.includes(target.id)))) {
      pick(target.id, true);
      return;
    }
    const ids = batch && picked.includes(target.id) ? picked : [target.id];
    if (ids.length === 1) select(target.id);
    event.currentTarget.focus({ preventScroll: true });
    if (ids.some(blocked) || !target.editable || (target.isSpawnedProp && !target.isUiWidget)) return;
    // A control can disappear from the clipped stage during a drag. Its owner must outlive it.
    overlay.current.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      ids,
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
    if (action.ids.length > 1) {
      const at = moveBy(target, start, dx, dy, snap);
      action.next = translate(history.draft, screen, action.ids, start.boxes, {
        x: at.x - target.props.x,
        y: at.y - target.props.y
      });
      show(action.next);
      return;
    }
    const values =
      action.resize && w
        ? {
            width: Math.round(
              (w.width ?? target.width / scale) +
                (dx * 2 * screen.width) / start.rect.width / (w.scale || 1) / (target.props.parentScaleX || 1)
            ),
            height: Math.round(
              (w.height ?? target.height / scale) +
                (dy * 2 * screen.height) / start.rect.height / (w.scale || 1) / (target.props.parentScaleY || 1)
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
          <small>{components.length}</small>
        </h3>
        {visible.some(containerWidget) && (
          <label className="rw-insert">
            添加到
            <select
              aria-label="新组件的父容器"
              data-testid="retro-insert-parent"
              value={destination?.id ?? ''}
              disabled={locked}
              onChange={e => insertInto(e.target.value)}
            >
              <option value="">场景根层</option>
              {visible.filter(containerWidget).map(w => (
                <option key={w.id} value={w.id} disabled={blocked(w.id) || ancestors(widgets, w).length >= 7}>
                  {w.text || widgetName(w.kind)} · {w.id.slice(-4)}
                </option>
              ))}
            </select>
          </label>
        )}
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
              title={'添加' + c.title + '，或拖到舞台' + (c.kind === 'popup-panel' ? '（弹窗始终添加到根层）' : '')}
            >
              <Icon name={c.kind} size={20} />
              {c.title}
            </button>
          ))}
        </div>
        {!!library.length && (
          <details open className="rw-library">
            <summary>复用组件 · 本次编辑</summary>
            {library.map(({ root: w, branch }) => (
              <div key={w.id}>
                <button disabled={locked} title="添加到当前场景" onClick={() => reuse(branch, [w.id], true)}>
                  ＋ {w.text || widgetName(w.kind)}
                </button>
                <button aria-label="移出复用组件" onClick={() => stash(library.filter(row => row.root.id !== w.id))}>
                  ×
                </button>
              </div>
            ))}
          </details>
        )}
        <h3>
          <Icon name="layers" />
          显示列表 <small>{visible.length + boxes.filter(b => !b.isUiWidget).length}</small>
          <button
            type="button"
            className="rw-multiple"
            data-testid="retro-multiple"
            disabled={locked}
            aria-pressed={multiple}
            onClick={() => allowMultiple(!multiple)}
            title="点选同级组件，也可按住 Shift、Ctrl 或 ⌘ 选择"
          >
            多选
          </button>
        </h3>
        <input placeholder="筛选图层…" aria-label="筛选图层" value={query} onChange={e => filter(e.target.value)} />
        <nav aria-label="显示列表">
          <RetroLayers
            widgets={visible}
            disabled={locked}
            select={pick}
            {...{ boxes, masks, setMask, selected, picked, attach, blocked, query }}
          />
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
                  .filter(b => !pathOf(b.id).some(id => masks[id]?.hidden))
                  .map(b => (
                    <div
                      role="button"
                      key={b.id}
                      tabIndex={blocked(b.id) ? -1 : 0}
                      aria-label={b.label || b.id}
                      data-testid={'retro-box-' + b.id}
                      className={'rw-box' + (b.id === selected || picked.includes(b.id) ? ' active' : '')}
                      style={{
                        left: b.left,
                        top: b.top,
                        width: b.width,
                        height: b.height,
                        clipPath: clipOverlay(b),
                        cursor: b.editable ? 'move' : 'pointer',
                        pointerEvents: b.editable && !blocked(b.id) ? 'auto' : 'none'
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') pick(b.id, e.shiftKey || e.metaKey || e.ctrlKey);
                      }}
                      onPointerDown={e => begin(e, b, false)}
                    >
                      {b.id === selected && (
                        <>
                          <span>{batch ? '已选择 ' + picked.length + ' 项' : name}</span>
                          {item && !batch && !blocked(b.id) && (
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
        {!batch && item && pathOf(item.id).slice(1).some(blocked) && (
          <p className="rw-intro">父容器已锁定或隐藏。请先在显示列表中解锁或显示父容器。</p>
        )}
        {batch ? (
          <div className="rw-properties rw-batch" data-testid="retro-batch">
            <h3>
              <Icon name="layers" />
              已选择 {picked.length} 个组件
            </h3>
            <p>按所选组件的外边缘对齐。按方向键微调，按住 Shift 每次移动 10 像素。</p>
            <fieldset disabled={locked || picked.some(blocked)}>
              <h4>对齐和分布</h4>
              <div className="rw-align">
                {arrangements.map(([action, caption]) => (
                  <button
                    type="button"
                    key={action}
                    data-testid={'retro-batch-' + action}
                    disabled={action.startsWith('space-') && picked.length < 3}
                    onClick={() => frame && commit(arrange(draft, picked, frame, action))}
                  >
                    {caption}
                  </button>
                ))}
              </div>
              <div className="rw-row">
                <button type="button" onClick={duplicate}>
                  复制所选
                </button>
                <button type="button" onClick={remove}>
                  删除所选
                </button>
              </div>
            </fieldset>
            <div className="rw-batch-actions">
              {(['locked', 'hidden'] as const).map(field => {
                const on = picked.every(id => masks[id]?.[field]);
                return (
                  <button
                    type="button"
                    key={field}
                    disabled={locked}
                    data-testid={'retro-batch-' + field}
                    onClick={() => setMask(picked, { [field]: !on })}
                  >
                    {field === 'locked' ? (on ? '解锁' : '锁定') : on ? '显示' : '隐藏'}所选
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  select('');
                  allowMultiple(false);
                }}
              >
                取消选择
              </button>
            </div>
            <p>隐藏与锁定只在编辑时生效。等距分布需要至少 3 个同级组件。</p>
          </div>
        ) : (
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
              const owner = item?.parentId && byId.get(item.parentId);
              if (owner && item) {
                const parent = geometryOf(
                  owner,
                  boxes.find(b => b.id === owner.id),
                  shown
                );
                const child = geometryOf(item, box, shown);
                const dx = (parent.width - child.width * (item.scale || 1)) / 2;
                const dy = (parent.height - child.height * (item.scale || 1)) / 2;
                if (['left', 'middle-x', 'right'].includes(edge))
                  patch({ x: edge === 'left' ? -dx : edge === 'right' ? dx : 0 });
                else patch({ y: scrollOffset(parent) + (edge === 'top' ? -dy : edge === 'bottom' ? dy : 0) });
              } else if (frame && box) patch(alignBox(box, frame, edge));
            }}
            reuse={() => {
              if (!item) return;
              const ids = branchIds(widgets, [item.id]);
              const entry = { root: item, branch: widgets.filter(w => ids.has(w.id)) };
              stash([entry, ...library.filter(w => w.root.id !== item.id)].slice(0, 16));
            }}
            copyStyle={() => remember(brushFor(item, box))}
            pasteStyle={brush ? () => patch(applyBrush(brush, item)) : undefined}
            context={frame && box ? { ...assistantContext(frame, box, widgets), picture } : undefined}
            title={name}
            changed={!!draft.overrides?.[key]}
          />
        )}
      </aside>
    </div>
  );
}
