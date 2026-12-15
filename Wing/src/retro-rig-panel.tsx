// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useRef, useState } from 'react';
import { weightedVertices, type RigCommand } from '../server/retro-rig-edit.mjs';
import type { MeshSelection } from './retro-rig-mesh';
import { at, sameTime, tracksOf, type Document, type Cursor, type Key } from './retro-rig-model';

const names = { add: '添加子骨骼', rename: '重命名骨骼', events: '事件帧', curve: '贝塞尔曲线', mesh: '蒙皮与附件' };
export type RigPanel = keyof typeof names;
type Props = {
  panel: RigPanel;
  doc: Document;
  cursor: Cursor;
  skin: string;
  mesh?: MeshSelection | null;
  onSkin: (skin: string) => void;
  onCommand: (command: RigCommand) => void;
  onCurve: (curve: number[]) => void;
  onSeek: (time: number) => void;
  close: () => void;
};

export function RetroRigPanel(props: Props) {
  const { panel, doc, cursor, close } = props;
  const { bone, clip, time, channel } = cursor;
  const [name, setName] = useState(panel === 'rename' ? bone : '');
  const [x, setX] = useState('24'),
    [y, setY] = useState('0');
  const [error, fail] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const apply = (command: RigCommand) => {
    try {
      props.onCommand(command);
    } catch (e) {
      fail(e instanceof Error ? e.message : '修改失败');
    }
  };
  const keys = tracksOf(doc.animations, cursor)[channel] ?? [];
  const i = keys.findIndex(k => sameTime(at(k), time));
  const markers = doc.animations[clip].events ?? [];
  return (
    <dialog className="rr-panel" ref={ref} aria-label={names[panel]} onCancel={close}>
      <header>
        <strong>{names[panel]}</strong>
        <button aria-label="关闭工具" onClick={close}>
          ×
        </button>
      </header>
      <small>
        {clip} · {bone} · {time.toFixed(3)} s
      </small>
      {error && (
        <p role="alert" className="rr-error">
          {error}
        </p>
      )}
      {(panel === 'add' || panel === 'rename') && (
        <form
          onSubmit={e => {
            e.preventDefault();
            if (panel === 'add') apply({ type: 'add', name: name.trim(), parent: bone, x: Number(x), y: Number(y) });
            else apply({ type: 'rename', bone, name: name.trim() });
          }}
        >
          <label>
            骨骼名称
            <input required autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} />
          </label>
          {panel === 'add' ? (
            <>
              <div className="rr-row">
                <label>
                  局部 X<input required type="number" step="any" value={x} onChange={e => setX(e.target.value)} />
                </label>
                <label>
                  局部 Y<input required type="number" step="any" value={y} onChange={e => setY(e.target.value)} />
                </label>
              </div>
              <p>以 {bone} 为父骨骼添加关节。新关节可直接打帧。打开「蒙皮」可将现有网格的父骨骼权重转给新关节。</p>
            </>
          ) : (
            <p>同步更新骨骼层级、插槽、皮肤和所有动作中的引用。游戏代码中的骨骼名称需要另行更新。</p>
          )}
          <button className="btn-primary" type="submit">
            应用到草稿
          </button>
        </form>
      )}
      {panel === 'events' && (
        <>
          <form
            onSubmit={e => {
              e.preventDefault();
              apply({ type: 'event', clip, time, name: name.trim() });
            }}
          >
            <label>
              事件名称
              <input
                autoFocus
                required
                maxLength={80}
                placeholder="例如 hit"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </label>
            <button className="btn-primary" type="submit">
              在此帧添加事件
            </button>
          </form>
          <small>记录动作事件标记。音效与游戏逻辑仍需在运行时接入。</small>
          {markers.map((event, index) => (
            <div className="rr-row" key={index}>
              <button onClick={() => props.onSeek(event.time ?? 0)}>
                {(event.time ?? 0).toFixed(3)} s　{event.name}
              </button>
              <button onClick={() => apply({ type: 'removeEvent', clip, index })}>移除</button>
            </div>
          ))}
        </>
      )}
      {panel === 'curve' && i >= 0 && keys[i + 1] && (
        <Curve a={keys[i]} b={keys[i + 1]} scale={channel.startsWith('scale')} apply={props.onCurve} />
      )}
      {panel === 'mesh' && <Mesh {...props} onCommand={apply} />}
    </dialog>
  );
}

function HandleInput({
  value,
  min,
  max,
  update
}: {
  value: number;
  min: number;
  max: number;
  update: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step="any"
      value={draft ?? Number(value.toFixed(6))}
      onFocus={e => e.currentTarget.select()}
      onChange={e => {
        setDraft(e.target.value);
        const next = e.target.valueAsNumber;
        if (Number.isFinite(next) && next >= min && next <= max) update(next);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function Curve({ a, b, scale, apply }: { a: Key; b: Key; scale: boolean; apply: (curve: number[]) => void }) {
  const t0 = at(a),
    t1 = at(b),
    dt = t1 - t0,
    y0 = a.value ?? (scale ? 1 : 0),
    y1 = b.value ?? (scale ? 1 : 0);
  const first = Array.isArray(a.curve) ? a.curve : [t0 + dt / 3, y0 + (y1 - y0) / 3, t1 - dt / 3, y1 - (y1 - y0) / 3];
  const [points, set] = useState(first);
  const min = Math.min(y0, y1, first[1], first[3]),
    max = Math.max(y0, y1, first[1], first[3]);
  const pad = Math.max((max - min) * 0.3, scale ? 0.25 : 1);
  const y = (value: number) => 164 - (148 * (value - min + pad)) / (max - min + 2 * pad);
  const x = (t: number) => 16 + ((t - t0) * 288) / dt;
  const update = (index: number, e: React.PointerEvent<SVGCircleElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const tx = ((e.clientX - box.left) / box.width) * 320,
      ty = ((e.clientY - box.top) / box.height) * 180;
    const next = [...points];
    next[index] = Math.min(t1, Math.max(t0, t0 + (dt * (tx - 16)) / 288));
    const bound = scale ? 100 : 100000;
    next[index + 1] = Math.min(
      bound,
      Math.max(-bound, min - pad + ((164 - Math.max(16, Math.min(164, ty))) * (max - min + 2 * pad)) / 148)
    );
    set(next);
  };
  return (
    <>
      <svg viewBox="0 0 320 180" className="rr-curve" aria-label="拖动控制点">
        <path
          d={
            'M16 ' +
            y(y0) +
            ' C' +
            x(points[0]) +
            ' ' +
            y(points[1]) +
            ',' +
            x(points[2]) +
            ' ' +
            y(points[3]) +
            ',304 ' +
            y(y1)
          }
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        {[0, 2].map(i => (
          <g key={i}>
            <line
              x1={i ? 304 : 16}
              y1={y(i ? y1 : y0)}
              x2={x(points[i])}
              y2={y(points[i + 1])}
              stroke="currentColor"
              strokeDasharray="3"
            />
            <circle
              cx={x(points[i])}
              cy={y(points[i + 1])}
              r="6"
              onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={e => update(i, e)}
            />
          </g>
        ))}
      </svg>
      <small>
        拖动手柄调整前后两帧的插值。时间从 {t0} 到 {t1} 秒。
      </small>
      {[0, 2].map(index => (
        <div key={index} className="rr-row">
          <label>
            {index ? '入' : '出'}点 t
            <HandleInput
              value={points[index]}
              min={t0}
              max={t1}
              update={n => set(points.map((v, i) => (i === index ? n : v)))}
            />
          </label>
          <label>
            值
            <HandleInput
              value={points[index + 1]}
              min={scale ? -100 : -100000}
              max={scale ? 100 : 100000}
              update={n => set(points.map((v, i) => (i === index + 1 ? n : v)))}
            />
          </label>
        </div>
      ))}
      <div className="rr-row">
        <button onClick={() => set([t0 + dt * 0.42, y0, t1, y1])}>缓入</button>
        <button onClick={() => set([t0, y0, t1 - dt * 0.42, y1])}>缓出</button>
        <button onClick={() => set(first)}>还原</button>
      </div>
      <button className="btn-primary" onClick={() => apply(points)}>
        应用曲线
      </button>
    </>
  );
}

function Mesh({ doc, cursor, skin, onSkin, onCommand, mesh }: Props) {
  const slots = doc.slots ?? [];
  const attachments = doc.skins?.find(s => s.name === 'default')?.attachments ?? {};
  const parent = doc.bones.find(b => b.name === cursor.bone)?.parent;
  const choices = slots.filter(s => Object.keys(attachments[s.name] ?? {}).length);
  const [slot, pickSlot] = useState(
    (
      choices.find(s => s.name === mesh?.slot) ??
      choices.find(s => s.bone === cursor.bone) ??
      choices.find(s => s.bone === parent) ??
      choices[0]
    )?.name ?? ''
  );
  const current = choices.find(s => s.name === slot)?.attachment;
  const [selected, pick] = useState(mesh?.attachment ?? '');
  const options = Object.keys(attachments[slot] ?? {});
  const attachment = selected || current || options[0] || '';
  const vertices = weightedVertices(doc, slot, attachment);
  const canBind =
    parent &&
    vertices.some(g => g.some(v => doc.bones[v.bone].name === parent)) &&
    !vertices.some(g => g.some(v => doc.bones[v.bone].name === cursor.bone));
  const groups = vertices.flatMap((v, i) => (v.length > 1 ? [i] : []));
  const [vertex, pickVertex] = useState<number | null>(
    mesh?.vertex !== undefined && groups.includes(mesh.vertex) ? mesh.vertex : null
  );
  const [influence, pickBone] = useState(0);
  const [value, setValue] = useState<number | null>(null);
  const point = vertex ?? groups[0],
    group = vertices[point];
  const weight = value ?? group?.[influence]?.weight ?? 0;
  const reset = () => {
    pickVertex(null);
    pickBone(0);
    setValue(null);
  };
  return (
    <>
      {(doc.skins?.length ?? 0) > 1 && (
        <label>
          预览皮肤
          <select value={skin} onChange={e => onSkin(e.target.value)}>
            <option value="">默认</option>
            {doc.skins
              ?.filter(s => s.name !== 'default')
              .map(s => (
                <option key={s.name}>{s.name}</option>
              ))}
          </select>
        </label>
      )}
      {choices.length === 0 ? (
        <p>这个角色没有可编辑的默认皮肤。</p>
      ) : (
        <>
          <label>
            插槽
            <select
              value={slot}
              onChange={e => {
                pickSlot(e.target.value);
                pick('');
                reset();
              }}
            >
              {choices.map(s => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          </label>
          <label>
            默认附件
            <select
              value={attachment}
              onChange={e => {
                pick(e.target.value);
                reset();
              }}
            >
              {options.map(name => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {attachment !== current && (
            <button onClick={() => onCommand({ type: 'attachment', slot, attachment })}>设为默认附件</button>
          )}
          {canBind && (
            <button
              title="仅改变此附件的权重归属，保持初始位置"
              onClick={() => onCommand({ type: 'bind', slot, attachment, child: cursor.bone })}
            >
              将此网格的 {parent} 权重转给 {cursor.bone}
            </button>
          )}
          {groups.length && group ? (
            <>
              <label>
                混合顶点
                <select
                  value={point}
                  onChange={e => {
                    pickVertex(Number(e.target.value));
                    pickBone(0);
                    setValue(null);
                  }}
                >
                  {groups.map(i => (
                    <option key={i} value={i}>
                      #{i + 1}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                影响骨骼
                <select
                  value={influence}
                  onChange={e => {
                    pickBone(Number(e.target.value));
                    setValue(null);
                  }}
                >
                  {group.map((part, i) => (
                    <option key={i} value={i}>
                      {doc.bones[part.bone].name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                权重 {Math.round(weight * 100)}%
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={weight}
                  onChange={e => setValue(Number(e.target.value))}
                />
              </label>
              <small>调整默认皮肤的网格权重，其余骨骼按比例分配剩余权重。所有动作共享此网格。</small>
              <button
                className="btn-primary"
                disabled={value === null}
                onClick={() => onCommand({ type: 'weight', slot, attachment, vertex: point, influence, weight })}
              >
                应用权重
              </button>
            </>
          ) : (
            <small>此附件没有多骨骼混合顶点。</small>
          )}
        </>
      )}
    </>
  );
}
