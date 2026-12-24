// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { costNotes, hasErrors, useNote, type Platform, type ShaderItem } from './model';
import { say, t } from './text';
import type { Studio } from './useShaderStudio';

/** What drawing with this shader takes: words first, then the numbers of the running stage. */
export function ShaderCost({ item, studio, detailed }: { item: ShaderItem; studio: Studio; detailed: boolean }) {
  const { stats, before, fps } = studio;
  const change = useNote(before, stats);
  const time = stats?.compileMs || studio.live?.compileMs;
  const cells: [string, string | number, string][] = stats
    ? [
        ['draws', stats.draws, t('draws')],
        ['batches', stats.batches, t('batches')],
        ...(detailed || stats.screenCopies
          ? ([['copies', stats.screenCopies, t('copies')]] as [string, number, string][])
          : []),
        ...(detailed ? ([['programs', stats.programs, t('programs')]] as [string, number, string][]) : []),
        ...(detailed && time
          ? ([['compile', `${Math.round(time * 10) / 10} ms`, t('compile')]] as [string, string, string][])
          : []),
        ...(stats.gpuMs === undefined
          ? []
          : ([['gpu', `${stats.gpuMs.toFixed(2)} ms`, t('gpu')]] as [string, string, string][])),
        ...(fps ? ([['fps', `${fps} FPS`, t('frameRate')]] as [string, string, string][]) : [])
      ]
    : [];
  return (
    <section className="sh-box" data-testid="shader-cost">
      <h4>{t('cost')}</h4>
      <ul className="sh-notes">
        {costNotes(item).map(note => (
          <li key={note.id} className={note.heavy ? 'heavy' : ''} data-note={note.id}>
            {say(note.text)}
          </li>
        ))}
      </ul>
      <h4>{t('live')}</h4>
      {stats ? (
        <dl className="sh-stats">
          {cells.map(([id, value, label]) => (
            <div key={id} data-stat={id}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="sh-quiet">{t('stageOff')}</p>
      )}
      {change && (
        <p className="sh-change" role="status" data-testid="shader-change">
          {say(change)}
        </p>
      )}
    </section>
  );
}

const PLATFORMS: [Platform, string, { zh: string; en: string }][] = [
  ['webgl2', 'WebGL2', { zh: '网页、小游戏、安卓、鸿蒙', en: 'Web, mini-games, Android, HarmonyOS' }],
  ['webgpu', 'WebGPU', { zh: '新浏览器、电脑版', en: 'Newer browsers, desktop' }],
  ['metal', 'Metal', { zh: '苹果手机和平板', en: 'iPhone and iPad' }]
];
/** The translation for each platform, whether it passed, and its text. */
export function ShaderTargets({ item }: { item: ShaderItem }) {
  const [open, show] = useState<Platform | ''>('');
  const { targets } = item;
  return (
    <section className="sh-box" data-testid="shader-targets">
      <h4>{t('targets')}</h4>
      <ul className="sh-targets">
        {PLATFORMS.map(([id, name, where]) => {
          const one = targets?.[id];
          const state = !targets || !one ? 'waiting' : one.ok ? 'passed' : 'failed';
          return (
            <li key={id} data-target={id} data-state={state}>
              <strong>{name}</strong>
              <small>{say(where)}</small>
              <span>{t(state)}</span>
              <button
                type="button"
                aria-expanded={open === id}
                aria-label={t('showText') + ' · ' + name}
                title={t('showText')}
                disabled={!one?.text}
                onClick={() => show(open === id ? '' : id)}
              >
                {open === id ? '▴' : '▾'}
              </button>
            </li>
          );
        })}
      </ul>
      {open &&
        targets?.[open]?.problems.map((one, i) => (
          <p key={i} className="sh-change">
            {one.line}:{one.column} {say(one.message)}
          </p>
        ))}
      {open && targets?.[open]?.text && (
        <pre className="sh-text" tabIndex={0} data-testid="shader-text">
          {targets[open].text}
        </pre>
      )}
    </section>
  );
}
export const everywhere = (item: ShaderItem) =>
  !hasErrors(item.problems) && (!item.targets || Object.values(item.targets).every(one => one.ok));
