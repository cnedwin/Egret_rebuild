// SPDX-License-Identifier: Apache-2.0
import { useId } from 'react';
import { fromHex, hex, isColor, rangeOf, same, shown, type Param, type Value } from './model';
import { say, t } from './text';

const AXES = ['x', 'y', 'z', 'w'];
type Props = {
  params: Param[];
  onChange: (name: string, value: Value) => void;
  onReset: (name: string) => void;
  onHold: (on: boolean) => void;
  own?: Record<string, Value>;
};
/** Sliders and colour fields made from what the shader declares. */
export function ShaderParams({ params, onChange, onReset, onHold, own }: Props) {
  const id = useId();
  if (params.length === 0) return <p className="sh-quiet">{t('noParams')}</p>;
  return (
    <div className="sh-params" data-testid="shader-params">
      {params.map(param => {
        const value = own?.[param.name] ?? param.value;
        const label = say(param.label) || param.name;
        const field = id + param.name;
        const changed = !same(value, param.declared ?? param.value);
        const parts = Array.isArray(value) ? value : [value];
        const { min, max, step } = rangeOf(param);
        const set = (index: number, next: number) =>
          onChange(param.name, Array.isArray(value) ? value.map((v, i) => (i === index ? next : v)) : next);
        return (
          <div className="slider-row" key={param.name} data-param={param.name}>
            <div className="slider-head">
              <label htmlFor={field} title={param.name}>
                {label}
              </label>
              <span className="sh-value">
                {changed && (
                  <button
                    type="button"
                    className="pin-btn"
                    onClick={() => onReset(param.name)}
                    aria-label={t('reset') + ' · ' + label}
                  >
                    {t('reset')}
                  </button>
                )}
                {isColor(param) ? <code>{hex(value)}</code> : null}
              </span>
            </div>
            {isColor(param) ? (
              <input
                id={field}
                type="color"
                value={hex(value)}
                onChange={e => onChange(param.name, fromHex(e.target.value))}
              />
            ) : (
              parts.map((part, i) => (
                <div className="sh-slide" key={i}>
                  {parts.length > 1 && <span aria-hidden="true">{AXES[i]}</span>}
                  <input
                    id={i === 0 ? field : undefined}
                    type="range"
                    aria-label={parts.length > 1 ? `${label} ${AXES[i]}` : undefined}
                    min={min}
                    max={max}
                    step={step}
                    value={part}
                    onPointerDown={() => onHold(true)}
                    onPointerUp={() => onHold(false)}
                    onPointerCancel={() => onHold(false)}
                    onBlur={() => onHold(false)}
                    onChange={e => set(i, Number(e.target.value))}
                  />
                  <input
                    type="number"
                    aria-label={`${label}${parts.length > 1 ? ' ' + AXES[i] : ''} ${param.name}`}
                    min={min}
                    max={max}
                    step={step}
                    value={shown(part)}
                    onBlur={() => onHold(false)}
                    onChange={e => {
                      const next = e.target.valueAsNumber;
                      if (Number.isFinite(next)) set(i, Math.min(max, Math.max(min, next)));
                    }}
                  />
                </div>
              ))
            )}
          </div>
        );
      })}
    </div>
  );
}
