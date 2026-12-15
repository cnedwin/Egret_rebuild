// SPDX-License-Identifier: Apache-2.0
// Keep unsaved facial edits in this dialog. The main editor owns undo and the versioned write.
import React, { useEffect, useRef, useState } from 'react';
import type { Expression, ExpressionDelta, RigCommand } from '../server/retro-rig-edit.mjs';
import { editRig } from '../server/retro-rig-edit.mjs';
import type { Document } from './retro-rig-model';
import { createRigView, type RigSource } from './retro-rig-view';

type Props = {
  onOpen?: () => void;
  doc: Document;
  source: RigSource;
  bone: string;
  disabled: boolean;
  apply: (command: RigCommand) => void;
};
const fields = [
  ['rotate', '旋转 °', 0, -360, 360, 1],
  ['x', '水平', 0, -100000, 100000, 1],
  ['y', '垂直', 0, -100000, 100000, 1],
  ['scaleX', '横向缩放', 1, 0, 8, 0.05],
  ['scaleY', '纵向缩放', 1, 0, 8, 0.05]
] as const;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function ExpressionPanel(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="retro-expression"
        disabled={props.disabled}
        onClick={() => {
          props.onOpen?.();
          setOpen(true);
        }}
      >
        面部表情
      </button>
      {open && <Editor {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Editor({ doc, source, bone, apply, disabled, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<Awaited<ReturnType<typeof createRigView>>>();
  const definitions = doc.expressions ?? {};
  const slots = doc.slots ?? [];
  const parts = doc.skins?.find(s => s.name === 'default')?.attachments ?? {};
  const [selected, select] = useState('');
  const [name, rename] = useState('');
  const [draft, edit] = useState<Expression>({});
  const [slot, setSlot] = useState(slots.find(s => /eye|眼/i.test(s.name))?.name ?? slots[0]?.name ?? '');
  const [joint, setJoint] = useState(bone);
  const [show, setShow] = useState(true);
  const [issue, setIssue] = useState('');
  const [error, setError] = useState('');
  const attachments = draft.attachments ?? {},
    bones = draft.bones ?? {};
  const used = Object.keys(attachments),
    driven = Object.keys(bones);
  const active = used.length + driven.length > 0;
  const key = name.trim();
  const changed = JSON.stringify(draft) !== JSON.stringify(definitions[selected] ?? {}) || key !== selected;
  const previewName = key || 'preview';
  const preview = show && active;
  useEffect(() => {
    dialog.current?.showModal();
    const abort = new AbortController();
    let cleanup: (() => void) | undefined;
    void createRigView(canvas.current!, source, abort.signal)
      .then(renderer => {
        if (abort.signal.aborted) return renderer.dispose();
        cleanup = renderer.dispose;
        setView(renderer);
      })
      .catch(e => {
        if (!abort.signal.aborted) setIssue(message(e));
      });
    return () => {
      abort.abort();
      cleanup?.();
    };
  }, [source]);
  useEffect(() => {
    if (!view) return;
    function draw() {
      try {
        const target = active ? editRig(doc, { type: 'expression', name: previewName, expression: draft }) : doc;
        const clip = Object.hasOwn(doc.animations, 'idle') ? 'idle' : Object.keys(doc.animations)[0];
        view!.show(
          doc.animations,
          clip,
          0,
          1.1,
          { x: 0, y: 0 },
          target,
          0,
          '',
          undefined,
          preview ? previewName : undefined
        );
        setIssue('');
      } catch (e) {
        setIssue(message(e));
      }
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, [view, doc, draft, preview, previewName, active]);
  function choose(id: string) {
    if (changed && !window.confirm('放弃当前表情草稿？')) return;
    const next = definitions[id] ?? {};
    select(id);
    rename(id);
    edit(next);
    setError('');
    setShow(true);
    setSlot(Object.keys(next.attachments ?? {})[0] ?? slot);
    setJoint(Object.keys(next.bones ?? {})[0] ?? joint);
  }
  function change(part: Expression) {
    edit({ ...draft, ...part });
    setShow(true);
    setError('');
  }
  function choosePart(value: string) {
    const next = { ...attachments };
    if (!value) delete next[slot];
    else next[slot] = value === 'hide' ? null : value.slice(1);
    change({ attachments: next });
  }
  function changeBone(field: keyof ExpressionDelta, value: number, rest: number) {
    if (!Number.isFinite(value)) return;
    const next = { ...bones };
    const delta = { ...next[joint] };
    if (value === rest) delete delta[field];
    else delta[field] = value;
    if (Object.keys(delta).length) next[joint] = delta;
    else delete next[joint];
    change({ bones: next });
  }
  function submit(remove = false) {
    if (disabled) return;
    if (remove && !window.confirm('从角色移除表情「' + selected + '」？可在时间轴撤销。')) return;
    if (!remove && key !== selected && Object.hasOwn(definitions, key))
      return setError('表情名已使用。请选择已有表情再修改。');
    try {
      apply(
        remove ? { type: 'removeExpression', name: selected } : { type: 'expression', name: key, expression: draft }
      );
      close();
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <dialog
      className="rr-panel"
      ref={dialog}
      aria-label="面部表情"
      onCancel={close}
      style={{ width: 'min(710px,94vw)' }}
    >
      <header>
        <strong>面部表情</strong>
        <button type="button" aria-label="关闭表情编辑" data-testid="retro-expression-close" onClick={close}>
          ×
        </button>
      </header>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0, display: 'grid', gap: 10, alignContent: 'start' }}>
          <canvas
            ref={canvas}
            data-testid="retro-expression-canvas"
            aria-label="表情预览"
            style={{ width: '100%', height: 'clamp(144px,34vh,318px)', background: 'var(--bg-app)', borderRadius: 8 }}
          />
          <button type="button" disabled={!active} aria-pressed={preview} onClick={() => setShow(!show)}>
            {preview ? '对照原姿势' : '预览表情'}
          </button>
          <small>
            {used.length} 个部件 · {driven.length} 根骨骼 · 默认皮肤
          </small>
          {key && (
            <code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
              wing.setExpression(hero, {JSON.stringify(key)}
              {key === 'blink' ? ', 0.14' : ''})
            </code>
          )}
          <small>表情叠加在动作上。传入秒数可定时恢复，传 null 可立即恢复。</small>
        </div>
        <form
          style={{ flex: '1 1 290px', minWidth: 0, gap: 8 }}
          onSubmit={e => {
            e.preventDefault();
            submit();
          }}
        >
          <label>
            表情
            <select data-testid="retro-expression-select" value={selected} onChange={e => choose(e.target.value)}>
              <option value="">＋ 新建表情</option>
              {Object.keys(definitions).map(id => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
          <label>
            {selected ? '另存或更新' : '名称'}
            <input
              data-testid="retro-expression-name"
              maxLength={80}
              value={name}
              required
              placeholder="blink / smile"
              onChange={e => {
                rename(e.target.value);
                setError('');
              }}
            />
          </label>
          {slot && (
            <>
              <label>
                部件
                <select data-testid="retro-expression-slot" value={slot} onChange={e => setSlot(e.target.value)}>
                  {slots.map(s => (
                    <option key={s.name} value={s.name}>
                      {used.includes(s.name) ? '● ' : ''}
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                附件
                <select
                  data-testid="retro-expression-part"
                  value={
                    Object.hasOwn(attachments, slot)
                      ? attachments[slot] === null
                        ? 'hide'
                        : '#' + attachments[slot]
                      : ''
                  }
                  onChange={e => choosePart(e.target.value)}
                >
                  <option value="">跟随动画</option>
                  <option value="hide">隐藏</option>
                  {Object.keys(parts[slot] ?? {}).map(id => (
                    <option key={id} value={'#' + id}>
                      {id}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            骨骼
            <select data-testid="retro-expression-bone" value={joint} onChange={e => setJoint(e.target.value)}>
              {doc.bones.map(b => (
                <option key={b.name} value={b.name}>
                  {driven.includes(b.name) ? '● ' : ''}
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 6 }}>
            {fields.map(([field, title, rest, min, max, step]) => (
              <label key={selected + ':' + joint + ':' + field} style={{ fontSize: 12, gap: 4 }}>
                {title}
                <input
                  style={{ minWidth: 0 }}
                  type="number"
                  required
                  min={min}
                  max={max}
                  step="any"
                  data-testid={'retro-expression-' + field}
                  defaultValue={bones[joint]?.[field] ?? rest}
                  onChange={e => changeBone(field, e.target.valueAsNumber, rest)}
                />
              </label>
            ))}
          </div>
          <small>可逐个添加部件和骨骼。位移和旋转相加，缩放相乘。点「保存动画」才会写入角色。</small>
          {(issue || error) && <p role="alert">{issue || error}</p>}
          <div className="rr-row">
            {selected && (
              <button type="button" disabled={disabled} onClick={() => submit(true)}>
                移除
              </button>
            )}
            <button
              type="submit"
              className="btn-primary"
              data-testid="retro-expression-apply"
              disabled={disabled || !active || !view || !key || !!issue}
            >
              {selected === key ? '更新表情' : selected ? '另存表情' : '添加表情'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
