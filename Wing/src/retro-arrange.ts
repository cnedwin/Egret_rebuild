// SPDX-License-Identifier: Apache-2.0
import {
  ancestors,
  branchIds,
  canParent,
  fitChild,
  fitWidget,
  geometryOf,
  newWidget,
  patchLayout,
  placeCopy,
  screenOf,
  scrollOffset,
  type Area,
  type Box,
  type Frame,
  type Layout,
  type Position,
  type Widget
} from './retro-layout.ts';

export type Arrangement = 'left' | 'middle-x' | 'right' | 'top' | 'middle-y' | 'bottom' | 'space-x' | 'space-y';

/** Convert local centres to stage coordinates, including anchored roots and scrolled ancestors. */
function transform(items: Widget[], item: Widget, boxes: Box[], area: Area) {
  let x = 0,
    y = 0,
    scale = 1;
  for (const node of [...ancestors(items, item).reverse(), item]) {
    const box = boxes.find(b => b.id === node.id);
    const live = box?.props;
    const centre = geometryOf(node, box, area);
    x += (centre.x || 0) * scale;
    y += (centre.y || 0) * scale;
    scale *= node.scale || 1;
    if (node !== item) y -= scale * (live?.scrollY ?? scrollOffset(node));
  }
  return { x, y, scale };
}

export function adopt(items: Widget[], item: Widget, parent: Widget | undefined, area: Area, boxes: Box[]): Widget {
  if (item.parentId === parent?.id || (parent && !canParent(items, item, parent))) return item;
  const point = transform(items, item, boxes, area);
  const next = {
    ...geometryOf(
      item,
      boxes.find(b => b.id === item.id),
      area
    ),
    parentId: parent?.id,
    anchor: 'free',
    x: point.x,
    y: point.y
  };
  if (!parent) return fitWidget(next, area);
  const base = transform(items, parent, boxes, area);
  next.x = (point.x - base.x) / base.scale;
  next.y =
    (point.y - base.y) / base.scale + (boxes.find(b => b.id === parent.id)?.props.scrollY ?? scrollOffset(parent));
  return fitChild(next, parent);
}

/** Never leave a copied branch referring to the old container. Reuse in another scene starts at the root. */
export function copyBranches(
  items: Widget[],
  roots: string[],
  targets: Widget[],
  area: Area,
  scene?: string,
  boxes: Box[] = [],
  reuse = false
) {
  const ids = branchIds(items, roots);
  const mapping = new Map(Array.from(ids, id => [id, newWidget('label', area).id]));
  const copies = items
    .filter(w => ids.has(w.id))
    .map(w => {
      const parent = !reuse && w.parentId && targets.find(p => p.id === w.parentId);
      const to = reuse ? scene : (w.sceneId ?? undefined);
      let next: Widget = {
        ...geometryOf(
          w,
          boxes.find(b => b.id === w.id),
          area
        ),
        sceneId: to || null
      };
      if (w.parentId && mapping.has(w.parentId)) {
        next.parentId = mapping.get(w.parentId);
      } else if (parent) {
        next = fitChild({ ...next, x: next.x + 16, y: next.y + 16 }, parent);
      } else {
        next = placeCopy(
          { ...next, parentId: undefined },
          targets,
          area,
          to,
          boxes.find(b => b.id === w.id)
        );
      }
      next.id = mapping.get(w.id)!;
      if (w.popupId) {
        if (mapping.has(w.popupId)) {
          next.popupId = mapping.get(w.popupId);
          next.action = w.action;
        } else if (
          !targets.some(t => t.kind === 'popup-panel' && t.id === w.popupId && (!t.sceneId || t.sceneId === to))
        ) {
          next.popupId = undefined;
          next.action = 'none';
        }
      }
      return next;
    });
  return { copies, roots: roots.map(id => mapping.get(id)!) };
}

export function siblings(a: Widget, b: Widget) {
  return a.parentId === b.parentId && (a.sceneId || null) === (b.sceneId || null);
}

function bounds(items: Widget[], boxes: Box[], area: Area) {
  return items.map(w => {
    const pos = geometryOf(
      w,
      boxes.find(b => b.id === w.id),
      area
    );
    const scale = w.scale || 1;
    return { w: pos, x: pos.x, y: pos.y, width: pos.width * scale, height: pos.height * scale };
  });
}

/** One update per gesture, computed from the initial draft even if the stage answers mid-drag. */
export function translate(layout: Layout, area: Area, ids: string[], boxes: Box[], delta: Position) {
  const all = layout.uiWidgets ?? [];
  const group = bounds(
    all.filter(w => ids.includes(w.id)),
    boxes,
    area
  );
  if (!group.length || group.some(a => !siblings(group[0].w, a.w))) return layout;
  const parent = all.find(p => p.id === group[0].w.parentId);
  let { x, y } = delta;
  for (const entry of group) {
    const at = { ...entry.w, x: entry.x + x, y: entry.y + y };
    const fit = parent ? fitChild(at, parent) : fitWidget(at, area);
    // Constrain the whole group to its tightest bound. Do not shift the untouched axis.
    const limit = (d: number, n: number) => (d > 0 ? Math.max(0, Math.min(n, d)) : Math.min(0, Math.max(n, d)));
    x = limit(x, fit.x - entry.x);
    y = limit(y, fit.y - entry.y);
  }
  if (!x && !y) return layout;
  const positions = new Map(group.map(e => [e.w.id, { x: e.x + x, y: e.y + y }]));
  return {
    ...layout,
    uiWidgets: all.map(w => (positions.has(w.id) ? { ...w, ...positions.get(w.id), anchor: 'free' } : w))
  };
}

export function arrange(layout: Layout, ids: string[], frame: Frame, action: Arrangement) {
  const all = layout.uiWidgets ?? [];
  const group = bounds(
    all.filter(w => ids.includes(w.id)),
    frame.boxes,
    screenOf(frame)
  );
  const space = action.startsWith('space-');
  if (group.length < (space ? 3 : 2) || group.some(a => !siblings(group[0].w, a.w))) return layout;
  const horizontal = ['left', 'right', 'middle-x', 'space-x'].includes(action);
  const axis = horizontal ? 'x' : 'y';
  const span = horizontal ? 'width' : 'height';
  const min = Math.min(...group.map(e => e[axis] - e[span] / 2));
  const max = Math.max(...group.map(e => e[axis] + e[span] / 2));
  const gap = (max - min - group.reduce((n, e) => n + e[span], 0)) / (group.length - 1);
  let cursor = min;
  let next = layout;
  for (const entry of group.sort((a, b) => a[axis] - b[axis])) {
    const half = entry[span] / 2;
    const coordinate = space
      ? cursor + half
      : action === 'left' || action === 'top'
        ? min + half
        : action === 'right' || action === 'bottom'
          ? max - half
          : (min + max) / 2;
    cursor += entry[span] + gap;
    if (coordinate === entry[axis]) continue;
    next = patchLayout(
      next,
      screenOf(frame),
      frame.currentScene,
      entry.w.id,
      {
        x: entry.x,
        y: entry.y,
        [axis]: coordinate
      },
      frame.boxes.find(box => box.id === entry.w.id)
    );
  }
  return next;
}
