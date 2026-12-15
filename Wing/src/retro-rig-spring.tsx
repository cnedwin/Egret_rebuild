// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useRef, useState } from 'react';
import type { Animations, Document } from './retro-rig-model';
import { bakeSpring, prepareSpring, type SpringOptions } from './retro-rig-spring-model';
import './retro-rig-transfer.css';

type Props = {
  doc: Document;
  animations: Animations;
  clip: string;
  bone: string;
  atlasText: string;
  close: () => void;
  apply: (next: Animations) => void;
};
const controls: [keyof SpringOptions, string, number, number, number, string][] = [
  ['frequency', '弹性频率', 0.5, 8, 0.1, ' Hz'],
  ['damping', '阻尼比', 0.1, 2, 0.05, ''],
  ['strength', '惯性', 0.05, 2, 0.05, ''],
  ['limit', '偏转上限', 1, 90, 1, '°']
];
export function SpringPanel({ doc, animations, clip, bone, atlasText, close, apply }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<SpringOptions>({ frequency: 3, damping: 0.65, strength: 0.75, limit: 30 });
  const [sample, setSample] = useState<ReturnType<typeof prepareSpring>>();
  const [issue, setIssue] = useState('');
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    let active = true;
    const url = '/runtime/egret-bones.mjs';
    setSample(undefined);
    setIssue('');
    void import(/* @vite-ignore */ url)
      .then(({ createBonesRig }) => {
        if (active) setSample(prepareSpring(doc, animations, clip, bone, atlasText, createBonesRig));
      })
      .catch(e => {
        if (active) setIssue(e instanceof Error ? e.message : '动作采样失败。');
      });
    return () => {
      active = false;
    };
  }, [doc, animations, clip, bone, atlasText]);
  let draft: ReturnType<typeof bakeSpring> | undefined;
  let error = issue;
  try {
    if (sample) draft = bakeSpring(sample, options);
  } catch (e) {
    error = e instanceof Error ? e.message : '跟随计算失败。';
  }
  const before = sample?.base ?? [],
    after = draft?.keys.map(k => k.value ?? 0) ?? [];
  const low = Math.min(...before, ...after, 0),
    high = Math.max(...before, ...after, 1);
  const points = (values: number[]) =>
    values.map((v, i) => [(i * 360) / (values.length - 1), 6 + ((high - v) * 80) / (high - low)].join(',')).join(' ');
  const next = draft && draft.peak > 0.0001 ? draft.animations : null;
  return (
    <dialog className="rr-panel rr-transfer" aria-label="物理跟随" ref={ref} onCancel={close}>
      <header>
        <strong>物理跟随</strong>
        <button type="button" aria-label="关闭物理跟随" onClick={close}>
          ×
        </button>
      </header>
      <small>
        「{clip}」中的「{bone}」跟随父骨旋转与切向位移。适合发梢、衣摆与挂件。
      </small>
      {draft && (
        <>
          <svg viewBox="0 0 360 92" role="img" aria-label="旋转曲线预览">
            <polyline className="rr-original" points={points(before)} />
            <polyline points={points(after)} />
          </svg>
          <small>虚线为原旋转，实线为跟随结果 · 最大偏转 {draft.peak.toFixed(2)}°</small>
        </>
      )}
      {controls.map(([id, label, min, max, step, unit]) => (
        <label key={id}>
          {label}
          <input
            type="range"
            data-testid={'retro-spring-' + id}
            min={min}
            max={max}
            step={step}
            value={options[id]}
            onChange={e => setOptions({ ...options, [id]: Number(e.target.value) })}
          />
          <output>
            {options[id]}
            {unit}
          </output>
        </label>
      ))}
      {error ? (
        <small role="alert" className="rr-error">
          {error}
        </small>
      ) : !draft ? (
        <small>采样中…</small>
      ) : !next ? (
        <small>父骨缺少有效运动，请选择其他动作或骨骼。</small>
      ) : (
        <small>
          按每秒 60 次采样，将本骨骼原旋转曲线替换为 {draft.keys.length}{' '}
          个可编辑关键帧，保留起止姿势。可撤销，保存后生效。
        </small>
      )}
      <button
        type="button"
        className="btn-primary"
        data-testid="retro-spring-apply"
        disabled={!next}
        onClick={() => next && apply(next)}
      >
        烘焙并播放草稿
      </button>
    </dialog>
  );
}
