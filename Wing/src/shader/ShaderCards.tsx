// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { hasErrors, shaderName, type Effect, type ShaderItem } from './model';
import { say, t } from './text';

export const DRAG_TYPE = 'application/x-egret-shader';
export type Dragged = { key: string } | { effect: string };
type DragProps = { onDrag: (what: Dragged | null) => void };
const dragging = (what: Dragged, onDrag: DragProps['onDrag']) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(what));
    e.dataTransfer.effectAllowed = 'copy' as const;
    onDrag(what);
  },
  onDragEnd: () => onDrag(null)
});

/** The shaders of the game. The library knows the name and the picture of one that came from there. */
export function OwnShaders({
  list,
  effects,
  selected,
  dirty,
  onSelect,
  onDrag
}: DragProps & {
  list: ShaderItem[];
  effects: Effect[];
  selected: string;
  dirty: string[];
  onSelect: (key: string) => void;
}) {
  return (
    <ul className="sh-own" data-testid="shader-list">
      {list.map(one => {
        const from = effects.find(effect => effect.id === one.name);
        return (
          <li key={one.key}>
            <button
              type="button"
              aria-pressed={one.key === selected}
              data-shader={one.key}
              title={one.path}
              onClick={() => onSelect(one.key)}
              {...dragging({ key: one.key }, onDrag)}
            >
              {from ? <img src={from.thumbnail} alt="" draggable={false} /> : <i aria-hidden="true">✦</i>}
              <span>
                {from ? say(from.name) : one.name || one.path.split('/').pop()}
                <small>{one.path.split('/').pop()}</small>
              </span>
              {dirty.includes(one.path) && <em title={t('unsaved')}>●</em>}
              {hasErrors(one.problems) && (
                <em className="bad" title={t('failed')}>
                  !
                </em>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function EffectLibrary({
  effects,
  list,
  busy,
  onAdd,
  onDrag
}: DragProps & { effects: Effect[]; list: ShaderItem[]; busy: boolean; onAdd: (effect: Effect) => void }) {
  return (
    <ul className="sh-library" data-testid="shader-library">
      {effects.map(effect => {
        const there = list.some(one => one.path === effect.path);
        return (
          <li key={effect.id}>
            <button
              type="button"
              disabled={busy}
              data-effect={effect.id}
              title={[say(effect.goodFor), say(effect.avoid)].filter(Boolean).join('\n')}
              onClick={() => onAdd(effect)}
              {...dragging({ effect: effect.id }, onDrag)}
            >
              <img src={effect.thumbnail} alt="" loading="lazy" draggable={false} />
              <strong>{say(effect.name)}</strong>
              <small>{say(effect.about)}</small>
              {there && <em>{t('added')}</em>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function BlankShader({
  busy,
  onCreate,
  onClose
}: {
  busy: boolean;
  onCreate: (id: string, kind: 'material' | 'filter') => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'material' | 'filter'>('material');
  const id = shaderName(name);
  return (
    <form
      className="sh-blank"
      onSubmit={e => {
        e.preventDefault();
        if (id && !busy) onCreate(id, kind);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <label>
        {t('blankName')}
        <input
          autoFocus
          value={name}
          placeholder="fire-ring"
          data-testid="shader-blank-name"
          aria-invalid={!!name && !id}
          onChange={e => setName(e.target.value)}
        />
      </label>
      {name && !id && <small role="alert">{t('blankBad')}</small>}
      <div role="radiogroup" className="sh-kinds" aria-label={t('blank')}>
        {(['material', 'filter'] as const).map(one => (
          <label key={one}>
            <input type="radio" name="shader-kind" checked={kind === one} onChange={() => setKind(one)} />
            {t(one === 'material' ? 'forObjects' : 'forTrees')}
          </label>
        ))}
      </div>
      <footer>
        <button type="button" onClick={onClose}>
          {t('cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={!id || busy} data-testid="shader-blank-create">
          {t('create')}
        </button>
      </footer>
    </form>
  );
}
