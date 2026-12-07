// SPDX-License-Identifier: Apache-2.0

/** A row of the overview of what Wing found to make games with (`server/ai-services.mjs`). */
export interface ServiceRow {
  id: string;
  label: string;
  state: 'ok' | 'warn' | 'optional' | 'missing';
  value: string;
  effect: string;
  tab: string;
}

const STATE_NAMES: Record<ServiceRow['state'], string> = {
  ok: '可用',
  warn: '需检查',
  optional: '可选',
  missing: '缺少'
};

/**
 * What Wing found to make games with, row by row: what is used, and for what is missing, what the games do without
 * it. `onOpen(tab)` opens AI Center at the tab where a row is set.
 */
export function ServicesCard({
  rows,
  onOpen,
  title = 'AI 与生成服务',
  intro,
  testId = 'services-card'
}: {
  rows: ServiceRow[] | undefined;
  onOpen?: (tab: string) => void;
  title?: string;
  intro?: string;
  testId?: string;
}) {
  if (!rows?.length) return null;
  return (
    <section className="services-card" data-testid={testId} aria-label={title}>
      <header>
        <h3>{title}</h3>
        {onOpen && (
          <button type="button" className="link-button" onClick={() => onOpen(rows[0].tab)}>
            设置
          </button>
        )}
      </header>
      {intro && <p className="services-intro">{intro}</p>}
      <ul>
        {rows.map(row => (
          <li key={row.id} className={`service-${row.state}`} data-testid={`service-${row.id}`}>
            <span className="service-state">{STATE_NAMES[row.state]}</span>
            <span className="service-body">
              <strong>
                {row.label}
                <em>{row.value}</em>
              </strong>
              <small>{row.effect}</small>
            </span>
            {onOpen && row.state !== 'ok' && (
              <button type="button" className="link-button" onClick={() => onOpen(row.tab)}>
                去设置
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
