// SPDX-License-Identifier: Apache-2.0
import React, { useState } from 'react';
import { planRetarget } from '../server/retro-retarget.mjs';
import type { Document } from './retro-rig-model';
import './retro-rig-transfer.css';

type Props = {
  plan: ReturnType<typeof planRetarget>;
  target: Document;
  disabled: boolean;
  update: (manual: Record<string, string>) => void;
  manual: Record<string, string>;
};
export function BoneMapping({ plan, target, manual, update, disabled }: Props) {
  const [page, setPage] = useState(0);
  const pageSize = 8;
  const start = page * pageSize;
  return (
    <div className="rr-map-info">
      <header>
        <strong>
          骨骼映射 · {Object.keys(plan.boneMap).length}/{plan.names.length}
        </strong>
        <button type="button" disabled={disabled || !Object.keys(manual).length} onClick={() => update({})}>
          恢复自动
        </button>
      </header>
      <small>来源骨骼 → 目标骨骼。可跨过静态辅助骨，保留已驱动骨骼的父子顺序。</small>
      <div className="rr-map" key={page}>
        {plan.names.slice(start, start + pageSize).map(name => (
          <label key={name}>
            <span>
              {name}
              {Object.hasOwn(manual, name) ? ' · 手动' : ''}
            </span>
            <select
              data-testid="retro-map-target"
              aria-label={name + ' 的目标骨骼'}
              disabled={disabled}
              value={plan.boneMap[name] ?? ''}
              onChange={e => update({ ...manual, [name]: e.target.value })}
            >
              <option value="">选择目标骨骼</option>
              {target.bones.map(b => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {plan.names.length > pageSize && (
        <header>
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <small>
            {page + 1} / {Math.ceil(plan.names.length / pageSize)}
          </small>
          <button type="button" disabled={start + pageSize >= plan.names.length} onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </header>
      )}
      {plan.error ? (
        <small className="rr-error" role="alert">
          {plan.error}
        </small>
      ) : (
        plan.warnings.length > 0 && <small>{plan.warnings.join(' · ')}</small>
      )}
    </div>
  );
}
