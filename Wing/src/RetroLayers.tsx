// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { Icon } from './RetroIcon';
import { type Widget, type Box, widgetName } from './retro-layout';

export type LayerFlag = { locked?: boolean; hidden?: boolean; group?: string };
export type Masks = Record<string, LayerFlag>;
type Row = { id: string; title: string; icon: string; readonly: boolean; group: string };
function MaskButton({
  on,
  field,
  toggle,
  disabled,
  id
}: {
  on: boolean;
  field: 'locked' | 'hidden';
  toggle: () => void;
  disabled: boolean;
  id?: string;
}) {
  const label = field === 'locked' ? (on ? '解锁' : '锁定') : on ? '显示' : '隐藏';
  const tooltip = label + (id ? '此图层' : '整组') + '（仅编辑时）';
  const path =
    field === 'hidden'
      ? on
        ? 'M3 3L21 21M4 8Q2 10 1 12Q12 26 23 12Q18 5 12 5M8 6L6 7'
        : 'M1 12Q12 -2 23 12Q12 26 1 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12Z'
      : on
        ? 'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17'
        : 'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7';
  return (
    <button
      type="button"
      data-testid={id ? 'retro-' + field + '-' + id : undefined}
      aria-label={tooltip}
      title={tooltip}
      aria-pressed={on}
      className="rw-mask"
      disabled={disabled}
      onClick={toggle}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
export function RetroLayers({
  widgets,
  boxes,
  masks,
  setMask,
  selected,
  select,
  disabled,
  query
}: {
  widgets: Widget[];
  boxes: Box[];
  masks: Masks;
  setMask: (ids: string[], flag: LayerFlag) => void;
  selected: string;
  select: (id: string) => void;
  disabled: boolean;
  query: string;
}) {
  const [collapsed, collapse] = useState<string[]>([]);
  const groups = new Map<string, Row[]>();
  const add = (row: Row) => {
    const label = masks[row.id]?.group?.trim() || row.group;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  };
  for (const w of [...widgets].reverse())
    add({
      id: w.id,
      title: w.text || widgetName(w.kind),
      icon: w.kind,
      readonly: false,
      group: w.sceneId ? '当前场景' : '全局控件'
    });
  for (const b of boxes)
    if (!b.isUiWidget)
      add({
        id: b.id,
        title: b.props.text || b.label || b.id,
        icon: 'cursor',
        readonly: !b.editable,
        group: b.editable ? '场景控件' : '动态与只读'
      });
  const buttons = (ids: string[], id?: string) =>
    (['hidden', 'locked'] as const).map(field => {
      const on = ids.every(key => !!masks[key]?.[field]);
      return <MaskButton key={field} {...{ on, field, id, disabled }} toggle={() => setMask(ids, { [field]: !on })} />;
    });
  return (
    <>
      {Array.from(groups, ([label, all]) => {
        const rows = all.filter(row =>
          (label + ' ' + row.title + ' ' + row.id).toLowerCase().includes(query.trim().toLowerCase())
        );
        if (!rows.length) return null;
        const closed = collapsed.includes(label) && !query;
        return (
          <section key={label} className="rw-group">
            <div className="rw-stack rw-group-head">
              <button
                type="button"
                aria-expanded={!closed}
                title={label}
                disabled={!!query}
                onClick={() => collapse(closed ? collapsed.filter(k => k !== label) : [...collapsed, label])}
              >
                {closed ? '▸' : '▾'} <span>{label}</span>
                <small>{rows.length}</small>
              </button>
              {buttons(rows.map(row => row.id))}
            </div>
            {!closed &&
              rows.map(({ id, title, icon, readonly }) => (
                <div key={id} className="rw-stack" data-hidden={!!masks[id]?.hidden}>
                  <button
                    type="button"
                    className="rw-layer"
                    data-testid={'retro-layer-' + id}
                    aria-pressed={id === selected}
                    title={title + ' · ' + id}
                    onClick={() => select(id)}
                  >
                    <Icon name={icon} size={14} />
                    <span>{title}</span>
                    {readonly && <small>只读</small>}
                  </button>
                  {buttons([id], id)}
                </div>
              ))}
          </section>
        );
      })}
    </>
  );
}
