// SPDX-License-Identifier: Apache-2.0
export type Size = { width: number; height: number };
export type Position = { x: number; y: number };
export type Rect = Size & { left: number; top: number };
export type Style = { text?: string; fontSize?: number; color?: string; backgroundColor?: string };
export type Widget = Position &
  Size &
  Style & {
    id: string;
    kind: string;
    sceneId?: string | null;
    anchor?: string;
    action?: string;
    badge?: string;
    scale?: number;
    bodyText?: string;
    buttonText?: string;
    initialHidden?: boolean;
    accentColor?: string;
    radius?: number;
  };
export type Override = Partial<Position> & Style & { scaleX?: number; scaleY?: number; signature?: string };
export type Layout = { overrides?: Record<string, Override>; props?: unknown[]; uiWidgets?: Widget[] };
export type Box = Rect & {
  id: string;
  label: string;
  kind: string;
  editable?: boolean;
  signature?: string;
  isUiWidget?: boolean;
  isSpawnedProp?: boolean;
  props: Position & Override & { parentScaleX?: number; parentScaleY?: number };
};
export type Frame = {
  designWidth: number;
  designHeight: number;
  rect: Rect;
  currentScene?: string;
  scenes: { id: string; label: string }[];
  boxes: Box[];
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
  { kind: 'currency-bar', title: '货币栏', width: 148, height: 38, text: '金币', action: 'none' }
];

export function widgetName(kind: string) {
  return components.find(entry => entry.kind === kind)?.title ?? kind;
}

export function fitWidget(item: Widget, size: Size): Widget {
  const defaults = components.find(c => c.kind === item.kind);
  const popup = item.kind === 'popup-panel';
  const width = Math.min(
    Math.max(item.width || defaults?.width || 144, popup ? 180 : 16),
    Math.max(16, size.width - 20)
  );
  const height = Math.min(
    Math.max(item.height || defaults?.height || 44, popup ? 128 : 12),
    Math.max(12, size.height - 20)
  );
  const clamp = (n: number, limit: number, span: number) => {
    const margin = Math.min(limit / 2, (span * (item.scale || 1)) / 2 + 6);
    return Math.round(Math.max(margin, Math.min(n, limit - margin)));
  };
  return {
    ...item,
    width,
    height,
    x: clamp(item.x ?? size.width / 2, size.width, width),
    y: clamp(item.y ?? size.height / 2, size.height, height)
  };
}

export function newWidget(kind: string, size: Size, sceneId?: string, point?: Position): Widget {
  const { title, ...preset } = components.find(entry => entry.kind === kind)!;
  return fitWidget(
    {
      ...preset,
      id: 'ui_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16),
      sceneId: sceneId || null,
      anchor: 'free',
      badge: '',
      x: point?.x ?? size.width / 2,
      y: point?.y ?? size.height / 2,
      ...(kind === 'popup-panel' ? { bodyText: '每日登录，点亮一颗星', buttonText: '知道了' } : {}),
      ...(kind === 'panel' ? { backgroundColor: '#1b3345' } : {}),
      ...(kind === 'label' ? { color: '#ffffff', fontSize: 24 } : {})
    },
    size
  );
}

export function sceneKey(scene: string | undefined, id: string) {
  return scene ? scene + ':' + id : id;
}

// Editing one node is a patch. Preserve every other scene, unknown field and game-authored prop.
export function patchLayout(
  layout: Layout,
  size: Size,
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
    const next = { ...target, ...patch, ...(moves ? { anchor: 'free' } : {}) };
    const fitted = moves || patch.width != null || patch.height != null ? fitWidget(next, size) : next;
    return { ...layout, uiWidgets: items.map(item => (item === target ? fitted : item)) };
  }
  if (!box?.editable || box.id !== id || box.isUiWidget || box.isSpawnedProp) return layout;
  const key = sceneKey(scene, id);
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
  return {
    x: round(box.props.x + (dx * frame.designWidth) / frame.rect.width / (box.props.parentScaleX || 1)),
    y: round(box.props.y + (dy * frame.designHeight) / frame.rect.height / (box.props.parentScaleY || 1))
  };
}
