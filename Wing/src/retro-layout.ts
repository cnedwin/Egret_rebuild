// SPDX-License-Identifier: Apache-2.0
export type Size = { width: number; height: number };
export type Position = { x: number; y: number };
/** What the canvas shows, from 0, 0 unless it says where from. */
export type Area = Size & Partial<Position>;
export type Rect = Size & { left: number; top: number };
export type Style = { text?: string; fontSize?: number; color?: string; backgroundColor?: string };
export type TextEffects = {
  strokeWidth?: number;
  strokeColor?: string;
  shadowColor?: string;
  shadowBlur?: number;
  shadowX?: number;
  shadowY?: number;
};
export type Widget = Position &
  Size &
  Style &
  TextEffects & {
    id: string;
    parentId?: string;
    items?: string[];
    rowHeight?: number;
    contentHeight?: number;
    scrollY?: number;
    cacheAsBitmap?: boolean;
    pixelHit?: boolean;
    observeDisplay?: boolean;
    renderTexture?: boolean;
    zIndex?: number;
    kind: string;
    sceneId?: string | null;
    anchor?: string;
    action?: string;
    popupId?: string;
    eventName?: string;
    sceneTarget?: string;
    dataSource?: 'save' | 'state' | 'tuning';
    dataKey?: string;
    badge?: string;
    scale?: number;
    bodyText?: string;
    buttonText?: string;
    initialHidden?: boolean;
    accentColor?: string;
    radius?: number;
  };
export type Override = Partial<Position> &
  Style & {
    scaleX?: number;
    scaleY?: number;
    signature?: string;
    /** What the box of a skin had left beside the part when it was moved. */
    room?: Size;
  };
export type Layout = { overrides?: Record<string, Override>; props?: unknown[]; uiWidgets?: Widget[] };
export type DisplayStatus = {
  available: boolean;
  state: string;
  reason?: string;
  hits?: number;
  rebuilds?: number;
  value?: number;
  index?: number;
  sorts?: number;
  sortedChildren?: number;
  count?: number;
  last?: string;
  events?: string[];
  picture?: string;
  width?: number;
  height?: number;
  revision?: number;
  bytes?: number;
};
export type Box = Rect & {
  uiSpec?: Partial<Widget>;
  clip?: Rect;
  display?: Record<'cacheAsBitmap' | 'pixelHit' | 'zIndex' | 'observeDisplay' | 'renderTexture', DisplayStatus>;
  id: string;
  label: string;
  kind: string;
  editable?: boolean;
  source?: string;
  dynamic?: boolean;
  signature?: string;
  /** A part of a panel, which more than one scene may open. */
  shared?: boolean;
  isUiWidget?: boolean;
  isSpawnedProp?: boolean;
  props: Position &
    Override & {
      parentScaleX?: number;
      parentScaleY?: number;
      scrollY?: number;
      maxScrollY?: number;
      selectedIndex?: number;
    };
};
export type Frame = {
  designWidth: number;
  designHeight: number;
  screen?: Position & Size;
  rect: Rect;
  currentScene?: string;
  scenes: { id: string; label: string }[];
  boxes: Box[];
  dataKeys?: Partial<Record<'save' | 'state' | 'tuning', string[]>>;
};
export const components = [
  {
    kind: 'popup-panel',
    title: '活动弹窗',
    width: 344,
    height: 228,
    text: '限时活动 · 七日签到',
    action: 'close-popup'
  },
  { kind: 'scale9-btn', title: '按钮', width: 144, height: 44, text: '立即参加', action: 'none' },
  { kind: 'label', title: '文本', width: 172, height: 40, text: '标题文字', action: 'none' },
  { kind: 'panel', title: '面板', width: 260, height: 150, text: '', action: 'none' },
  { kind: 'hp-bar', title: '进度条', width: 220, height: 28, text: '能量 100%', action: 'none' },
  { kind: 'currency-bar', title: '货币栏', width: 148, height: 38, text: '金币', action: 'none' },
  { kind: 'skin', title: '皮肤容器', width: 288, height: 212, text: '', action: 'none' },
  { kind: 'scroll', title: '滚动容器', width: 260, height: 178, text: '', action: 'none' },
  { kind: 'list', title: '列表', width: 224, height: 152, text: '', action: 'none' }
];

export function widgetName(kind: string) {
  return components.find(entry => entry.kind === kind)?.title ?? kind;
}

/** A widget that is all in sight: in the middle, unless it has a place. */
export function fitWidget(item: Omit<Widget, keyof Position> & Partial<Position>, area: Area): Widget {
  const { x: left = 0, y: top = 0 } = area;
  const defaults = components.find(c => c.kind === item.kind);
  const popup = item.kind === 'popup-panel';
  const width = Math.min(
    Math.max(item.width || defaults?.width || 144, popup ? 180 : 16),
    Math.max(16, area.width - 20)
  );
  const height = Math.min(
    Math.max(item.height || defaults?.height || 44, popup ? 128 : 12),
    Math.max(12, area.height - 20)
  );
  const clamp = (n: number | undefined, first: number, limit: number, span: number) => {
    const margin = Math.min(limit / 2, (span * (item.scale || 1)) / 2 + 6);
    return Math.round(Math.max(first + margin, Math.min(n ?? first + limit / 2, first + limit - margin)));
  };
  return {
    ...item,
    width,
    height,
    x: clamp(item.x, left, area.width, width),
    y: clamp(item.y, top, area.height, height)
  };
}

export function newWidget(kind: string, area: Area, sceneId?: string, point?: Position): Widget {
  const { title, ...preset } = components.find(entry => entry.kind === kind)!;
  return fitWidget(
    {
      ...preset,
      id: 'ui_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16),
      sceneId: sceneId || null,
      anchor: 'free',
      badge: '',
      ...point,
      ...(kind === 'popup-panel' ? { bodyText: '每日登录，点亮一颗星', buttonText: '知道了' } : {}),
      ...(kind === 'panel' ? { backgroundColor: '#1b3345' } : {}),
      ...(kind === 'skin' ? { backgroundColor: '#21394a', radius: 14 } : {}),
      ...(kind === 'scroll' ? { contentHeight: 420, scrollY: 0, backgroundColor: '#122836' } : {}),
      ...(kind === 'list'
        ? {
            items: ['主线任务', '每日挑战', '探索奖励', '成就记录', '活动日历'],
            rowHeight: 40,
            scrollY: 0,
            fontSize: 16,
            color: '#ffffff',
            backgroundColor: '#183747'
          }
        : {}),
      ...(kind === 'label' ? { color: '#ffffff', fontSize: 24 } : {})
    },
    area
  );
}

export function containerWidget(widget: Widget) {
  return ['skin', 'panel', 'scroll'].includes(widget.kind);
}

/** A pre-existing malformed edge must not cause recursion in the editor. */
export function ancestors(widgets: Widget[], item: Widget) {
  const result: Widget[] = [];
  const seen = new Set([item.id]);
  let id = item.parentId;
  while (id && result.length < 8 && !seen.has(id)) {
    const next = widgets.find(w => w.id === id);
    if (!next) break;
    result.push(next);
    seen.add(id);
    id = next.parentId;
  }
  return result;
}

export function branchIds(widgets: Widget[], roots: string[]) {
  const ids = new Set(roots);
  const children = new Map<string, string[]>();
  for (const w of widgets) {
    if (!w.parentId) continue;
    if (!children.has(w.parentId)) children.set(w.parentId, []);
    children.get(w.parentId)!.push(w.id);
  }
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child);
  return ids;
}

export function canParent(widgets: Widget[], item: Widget, parent: Widget): boolean {
  if (
    item.kind === 'popup-panel' ||
    item.id === parent.id ||
    !containerWidget(parent) ||
    (item.sceneId ?? null) !== (parent.sceneId ?? null)
  )
    return false;
  const path = ancestors(widgets, parent);
  if (path.length >= 7 || path.at(-1)?.parentId || path.some(w => w.id === item.id)) return false;
  let edge = new Set([item.id]);
  for (let depth = path.length + 2; depth <= 8; depth++) {
    edge = new Set(widgets.filter(w => w.parentId && edge.has(w.parentId)).map(w => w.id));
    if (!edge.size) return true;
  }
  return false;
}

/** Older games saved only a kind. The stage resolves those dimensions before sending the frame.
 * Keep those defaults out of unrelated edits. A palette preset is a different size from an old widget. */
export function geometryOf(widget: Widget, box?: Box, area?: Area): Widget {
  const narrow = (area?.width ?? 640) < 620;
  const defaults: Record<string, [number, number]> = {
    label: [180, 36],
    panel: [240, 120],
    skin: [240, 120],
    scroll: [240, 180],
    list: [240, 180],
    'currency-bar': [narrow ? 148 : 176, 38],
    'hp-bar': [220, 28],
    'popup-panel': [344, 228]
  };
  const [width, height] = Object.hasOwn(defaults, widget.kind) ? defaults[widget.kind] : [narrow ? 132 : 144, 44];
  const root = !widget.parentId;
  const stage = box?.uiSpec;
  // A delayed frame must not undo keyboard nudges. Apply viewport clamping only for the matching draft.
  const current =
    root &&
    box &&
    (widget.anchor !== 'free' ||
      !stage ||
      (stage.x === widget.x && stage.y === widget.y && stage.scale === widget.scale));
  return {
    ...widget,
    width: widget.width ?? stage?.width ?? width,
    height: widget.height ?? stage?.height ?? height,
    x: current ? box.props.x : (widget.x ?? box?.props.x ?? (root && area ? (area.x ?? 0) + area.width / 2 : 0)),
    y: current ? box.props.y : (widget.y ?? box?.props.y ?? (root && area ? (area.y ?? 0) + area.height / 2 : 0))
  };
}

export function scrollOffset(widget: Widget) {
  if (widget.height == null) widget = geometryOf(widget);
  return widget.kind === 'scroll'
    ? Math.max(0, Math.min(widget.scrollY ?? 0, (widget.contentHeight ?? widget.height) - widget.height))
    : 0;
}

/** Child positions use the parent's centre at scroll offset zero. Preserve oversize children. */
export function fitChild(item: Widget, parent: Widget) {
  item = geometryOf(item);
  parent = geometryOf(parent);
  const width = Math.max(16, item.width);
  const height = Math.max(12, item.height);
  if (parent.kind !== 'scroll') return { ...item, width, height, anchor: 'free' };
  const content = Math.max(parent.height, parent.contentHeight ?? 0);
  const clamp = (n: number, span: number, limit: number) => {
    const margin = Math.min(limit / 2, (span * (item.scale ?? 1)) / 2);
    return Math.max(margin, Math.min(n, limit - margin));
  };
  return {
    ...item,
    width,
    height,
    x: clamp(item.x + parent.width / 2, width, parent.width) - parent.width / 2,
    y: clamp(item.y + parent.height / 2, height, content) - parent.height / 2,
    anchor: 'free'
  };
}

export function sceneKey(scene: string | undefined, id: string) {
  return scene ? scene + ':' + id : id;
}

/** Where an edit is kept: under its scene, but for a part of a panel, unless the scene has an edit of its own. */
export function overrideKey(layout: Layout, scene: string | undefined, id: string, box?: Box) {
  const key = sceneKey(scene, id);
  return box?.shared && !layout.overrides?.[key] ? id : key;
}

/** What the canvas shows, in the game's units: more or less than the design where a game fits only one side of it. */
export function screenOf(frame: Frame): Position & Size {
  return frame.screen ?? { x: 0, y: 0, width: frame.designWidth, height: frame.designHeight };
}

/**
 * A box as the draft has it, before the stage has drawn the edit. In a window of another shape than the edit was made
 * in, a part of a skin stands where the stage says.
 */
export function withEdit(box: Box, patch: Override): Box {
  const { x, y, room } = box.props;
  const moved = room && patch.room && (room.width !== patch.room.width || room.height !== patch.room.height);
  return { ...box, props: { ...box.props, ...patch, ...(moved ? { x, y } : {}), room } };
}

// Editing one node is a patch. Preserve every other scene, unknown field and game-authored prop.
export function patchLayout(
  layout: Layout,
  area: Area,
  scene: string | undefined,
  id: string,
  patch: Partial<Widget> & Override,
  box?: Box
): Layout {
  const items = layout.uiWidgets ?? [];
  const target = items.find(item => item.id === id);
  if (target) {
    if (target.sceneId && target.sceneId !== scene) return layout;
    const moves = patch.x != null || patch.y != null;
    const changesBounds = moves || patch.width != null || patch.height != null || patch.scale != null;
    const next = {
      ...(changesBounds ? geometryOf(target, box, area) : target),
      ...patch,
      ...(moves ? { anchor: 'free' } : {})
    };
    const parent = next.parentId && items.find(w => w.id === next.parentId);
    const fitted = changesBounds ? (parent ? fitChild(next, parent) : fitWidget(next, area)) : next;
    return { ...layout, uiWidgets: items.map(item => (item === target ? fitted : item)) };
  }
  if (!box?.editable || box.id !== id || box.isUiWidget || box.isSpawnedProp) return layout;
  const key = overrideKey(layout, scene, id, box);
  if (['__proto__', 'constructor', 'prototype'].includes(key)) return layout;
  const current = layout.overrides?.[key] ?? layout.overrides?.[id];
  const compatible = !current?.signature || current.signature === box.signature;
  return {
    ...layout,
    overrides: {
      ...layout.overrides,
      [key]: {
        ...(compatible ? current : {}),
        ...patch,
        ...(box.props.room && (patch.x != null || patch.y != null) ? { room: box.props.room } : {}),
        ...(box.signature ? { signature: box.signature } : {})
      }
    }
  };
}

export type History = { past: Layout[]; draft: Layout; future: Layout[] };
export function startHistory(draft: Layout): History {
  return { past: [], draft, future: [] };
}
export function advance(history: History, next: Layout | 'undo' | 'redo'): History {
  const { past, draft, future } = history;
  if (next === 'undo')
    return past.length
      ? { past: past.slice(0, -1), draft: past[past.length - 1], future: [draft, ...future] }
      : history;
  if (next === 'redo')
    return future.length ? { past: [...past, draft], draft: future[0], future: future.slice(1) } : history;
  if (JSON.stringify(next) === JSON.stringify(draft)) return history;
  return { past: [...past.slice(-59), draft], draft: next, future: [] };
}

export function moveBy(box: Box, frame: Frame, dx: number, dy: number, snap: boolean): Position {
  const step = snap ? 8 : 1;
  const round = (value: number) => Math.round(value / step) * step;
  const { width, height } = screenOf(frame);
  return {
    x: round(box.props.x + (dx * width) / frame.rect.width / (box.props.parentScaleX || 1)),
    y: round(box.props.y + (dy * height) / frame.rect.height / (box.props.parentScaleY || 1))
  };
}

export function alignBox(box: Box, frame: Frame, edge: string) {
  const dx =
    edge === 'left'
      ? -box.left
      : edge === 'right'
        ? frame.rect.width - box.width - box.left
        : edge === 'middle-x'
          ? (frame.rect.width - box.width) / 2 - box.left
          : 0;
  const dy =
    edge === 'top'
      ? -box.top
      : edge === 'bottom'
        ? frame.rect.height - box.height - box.top
        : edge === 'middle-y'
          ? (frame.rect.height - box.height) / 2 - box.top
          : 0;
  const point = moveBy(box, frame, dx, dy, false);
  return { x: dx ? point.x : box.props.x, y: dy ? point.y : box.props.y };
}
export function popupTargets(widgets: Widget[], scene?: string | null) {
  return widgets.filter(w => w.kind === 'popup-panel' && (!w.sceneId || w.sceneId === scene));
}
export function removeWidget(widgets: Widget[], id: string | string[]) {
  const gone = branchIds(widgets, typeof id === 'string' ? [id] : id);
  return widgets
    .filter(w => !gone.has(w.id))
    .map(w => (w.popupId && gone.has(w.popupId) ? { ...w, popupId: undefined, action: 'none' } : w));
}
export function placeCopy(source: Widget, widgets: Widget[], area: Area, scene?: string, box?: Box) {
  const { x, y } = box?.props ?? fitWidget(source, area);
  const copy = fitWidget(
    {
      ...source,
      id: newWidget('label', area).id,
      sceneId: scene || null,
      x: x + 16,
      y: y + 16,
      ...(box ? { anchor: 'free' } : {})
    },
    area
  );
  if (copy.popupId && !popupTargets(widgets, scene).some(w => w.id === copy.popupId)) {
    copy.popupId = undefined;
    copy.action = 'none';
  }
  return copy;
}
export type Brush = Style & TextEffects & { accentColor?: string; radius?: number };
export function brushFor(item?: Widget, box?: Box): Brush {
  return {
    color: item?.color ?? box?.props.color,
    fontSize: item?.fontSize ?? box?.props.fontSize,
    backgroundColor: item?.backgroundColor,
    accentColor: item?.accentColor,
    radius: item?.radius,
    ...(item &&
      Object.fromEntries(
        Object.entries(item).filter(([k]) => /^(stroke(Width|Color)|shadow(Color|Blur|X|Y))$/.test(k))
      ))
  };
}
export function applyBrush(brush: Brush, item?: Widget) {
  const { color, fontSize, backgroundColor, accentColor, radius, ...effects } = brush;
  return Object.fromEntries(
    Object.entries({
      color,
      fontSize,
      ...(item && item.kind !== 'label' ? { backgroundColor } : {}),
      ...(item ? effects : {}),
      ...(item && ['skin', 'scroll', 'panel'].includes(item.kind) ? { radius } : {}),
      ...(item && ['scale9-btn', 'popup-panel', 'list'].includes(item.kind) ? { accentColor, radius } : {})
    }).filter(([, v]) => v != null)
  );
}

export type Source = { path: string; content: string };
export type SourceLink = { path: string; line: number; code?: string };
export function sourceLink(files: Source[], item?: Widget, box?: Box): SourceLink | undefined {
  const sources = files.filter(f => f.path.endsWith('.ts') && !f.path.endsWith('.d.ts'));
  const event = item?.action === 'emit-event' && item.eventName;
  const main = sources.find(f => f.path === 'src/main.ts');
  const [path, line] = box?.source?.split(':') ?? [];
  if (path && line && sources.some(f => f.path === path)) return { path, line: Number(line) };
  const needle = event || item?.dataKey || box?.props.text;
  if (needle) {
    for (const file of sources) {
      const index = file.content
        .split('\n')
        .findIndex(
          row =>
            (!event || row.includes('.onUiEvent(')) &&
            (row.includes(JSON.stringify(needle)) || row.includes("'" + needle + "'"))
        );
      if (index >= 0) return { path: file.path, line: index + 1 };
    }
  }
  if (!main) return;
  // Insertion is only offered for a recognisable setup with a named Wing argument.
  // Unusual project shapes still open the entry without proposing a code edit.
  const rows = main.content.split('\n');
  const i = rows.findIndex(row => /^\s*(?:async\s+)?setup\s*\([^,]*,\s*wing\s*\)\s*\{\s*$/.test(row));
  const code =
    event && i >= 0
      ? 'wing.onUiEvent(' +
        JSON.stringify(event) +
        ', ({ widgetId }) => {\n  wing.state({ lastWidget: widgetId });\n}, { signal: wing.scenes.scope?.signal });'
      : undefined;
  return { path: main.path, line: i >= 0 ? i + 1 : 1, code };
}

export function assistantContext(frame: Frame, box: Box, widgets: Widget[]) {
  const palette = new Set<string>();
  const screen = screenOf(frame);
  const tree = frame.boxes
    .slice()
    .sort((a, b) => Math.hypot(a.left - box.left, a.top - box.top) - Math.hypot(b.left - box.left, b.top - box.top))
    .slice(0, 16)
    .map(b => {
      const item = widgets.find(w => w.id === b.id);
      const style = brushFor(item, b);
      for (const color of [style.color, style.backgroundColor, style.accentColor])
        if (color && /^#[\da-f]{6}$/i.test(color)) palette.add(color);
      const x = screen.width / frame.rect.width,
        y = screen.height / frame.rect.height;
      return [
        b.id === box.id ? '*' : '',
        b.kind.slice(0, 32),
        [screen.x + b.left * x, screen.y + b.top * y, b.width * x, b.height * y].map(Math.round).join(','),
        item?.anchor,
        style.fontSize,
        style.color,
        style.backgroundColor
      ]
        .filter(Boolean)
        .join(' ');
    });
  return {
    style: '邻近控件色板 ' + Array.from(palette).slice(0, 12).join(' '),
    tree:
      '画布 ' +
      frame.designWidth +
      '×' +
      frame.designHeight +
      '，* 为当前控件。类型 左,上,宽,高 停靠 字号 字色 底色\n' +
      tree.join('\n')
  };
}
