// SPDX-License-Identifier: Apache-2.0
// Read local JSON on demand and release each file after extracting the displayed summary.
import { useRef, useState } from 'react';
import { budgetLabels, readFrameReport } from './frameReport';
import type { FrameSummary } from './frameReport';

const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
function ms(value: number | null) {
  if (value === null) return '—';
  return (value > 0 && value < 0.01 ? '< 0.01' : decimal.format(value)) + ' ms';
}

function bytes(value: number | null) {
  if (value === null) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return decimal.format(value) + ' ' + units[i];
}

export function FrameReportPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<FrameSummary | null>(null);
  const [error, setError] = useState('');

  async function selectFile(field: HTMLInputElement) {
    const file = field.files?.[0];
    field.value = '';
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setSummary(null);
    try {
      setSummary(await readFrameReport(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法读取帧报告。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="frame-report" aria-label="本地 3D 帧报告">
      <div className="frame-report-heading">
        <strong>本地 3D 帧报告</strong>
        <input
          ref={input}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={e => void selectFile(e.currentTarget)}
          disabled={busy}
        />
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? '读取中…' : summary ? '更换报告' : '导入 JSON'}
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      {!summary && !error && <span>选择 FrameReport3D 文件，最大 4 MiB。仅在本机读取。</span>}
      {summary && (
        <div role="status">
          <div className="frame-report-heading">
            <span>
              采样 {summary.count} 帧 · 已覆盖 {summary.dropped} 帧
            </span>
            <strong data-failed={summary.exceeded.length > 0}>
              {!summary.count ? '无样本' : summary.exceeded.length ? '预算未通过' : '无超限项'}
            </strong>
          </div>
          <dl>
            <dt>P95 / P99</dt>
            <dd>
              {ms(summary.p95Ms)} / {ms(summary.p99Ms)}
            </dd>
            <dt>最长帧</dt>
            <dd>{ms(summary.maxMs)}</dd>
            <dt>慢帧（&gt; {ms(summary.slowMs)}）</dt>
            <dd>
              {summary.slowFrames} 帧 · 最长连续 {summary.consecutiveSlow} 帧
            </dd>
            <dt>几何缓冲峰值</dt>
            <dd>{bytes(summary.peakGeometryBytes)}</dd>
            <dt title="同一帧的驻留与加载中区域内存之和">区域内存峰值</dt>
            <dd>{bytes(summary.peakRegionBytes)}</dd>
          </dl>
          {summary.exceeded.length > 0 && (
            <div data-failed="true">超限或缺少测量值 · {summary.exceeded.map(key => budgetLabels[key]).join('、')}</div>
          )}
        </div>
      )}
    </section>
  );
}
