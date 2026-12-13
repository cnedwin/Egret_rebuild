// SPDX-License-Identifier: Apache-2.0
// Wing reads reports from different engine versions. Keep only validated aggregates in the workbench.
export const budgetLabels = {
  p95Ms: 'P95',
  p99Ms: 'P99',
  maxMs: '最长帧',
  consecutiveSlow: '连续慢帧',
  peakGeometryBytes: '几何缓冲峰值',
  peakRegionBytes: '区域内存峰值'
} as const;

type BudgetKey = keyof typeof budgetLabels;
export interface FrameSummary {
  count: number;
  dropped: number;
  slowMs: number;
  slowFrames: number;
  consecutiveSlow: number;
  p95Ms: number | null;
  p99Ms: number | null;
  maxMs: number | null;
  peakGeometryBytes: number | null;
  peakRegionBytes: number | null;
  exceeded: BudgetKey[];
}

export function telemetryValue(value: unknown): number | '—' {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : '—';
}

const tiers = new Map([
  ['high', '高'],
  ['medium', '中'],
  ['low', '低']
]);
const qualityReasons = new Map([
  ['steady', '稳定'],
  ['uncertain', '持续慢帧'],
  ['update', '更新耗时过高'],
  ['paced', '按目标帧率运行'],
  ['draw', '绘制压力'],
  ['gpu', 'GPU 超时'],
  ['post', '后处理耗时过高'],
  ['trial', '试调绘制比例'],
  ['benefit', '试调有效'],
  ['rollback', '试调无收益'],
  ['recover', '逐步恢复']
]);
const resultLabels = new Map([
  ['testing', '试调中'],
  ['kept', '上次试调已保留'],
  ['reverted', '上次试调已撤回']
]);
const ms = (value: unknown) => {
  const n = telemetryValue(value);
  return n === '—' ? n : n.toFixed(1);
};

/** Decode only known stage values. Older engines can report a tier without a timing window. */
export function qualityLines(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const { tier, scale, stats } = value as Record<string, unknown>;
  const name = typeof tier === 'string' && tiers.get(tier);
  if (!name || typeof scale !== 'number' || !(scale > 0 && scale <= 1)) return [];
  const title = `画质 ${name} · 绘制比例 ${Math.round(100 * scale)}%`;
  if (!stats || typeof stats !== 'object') return [title];
  const s = stats as Record<string, unknown>;
  const reason = typeof s.reason === 'string' && qualityReasons.get(s.reason);
  const effects = typeof s.effects === 'string' && tiers.get(s.effects);
  if (!reason || !effects || telemetryValue(s.frameMs) === '—') return [title];
  const lines = [
    `${title} · 后处理 ${effects}`,
    `${reason} · 帧间隔 ${ms(s.frameMs)} ms`,
    `更新 ${ms(s.updateMs)} · 提交 ${ms(s.submitMs)} · GPU ${ms(s.gpuMs)} ms`
  ];
  const label = typeof s.outcome === 'string' && resultLabels.get(s.outcome);
  if (label) lines.push(`${label} · ${ms(s.beforeMs)} → ${ms(s.afterMs)} ms`);
  return lines;
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('帧报告格式或汇总数值不一致，请选择 FrameReport3D 的 JSON 文件。');
}

function count(value: unknown): number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
  return value;
}

function record(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
}

function summarize(report: unknown): FrameSummary {
  record(report);
  const { frames, slowMs, exceeded } = report;
  const dropped = count(report.dropped);
  check(Array.isArray(frames) && frames.length <= 16384 && Number.isSafeInteger(dropped + frames.length));
  check(typeof slowMs === 'number' && Number.isFinite(slowMs) && slowMs > 0);
  check(Array.isArray(exceeded) && exceeded.length <= Object.keys(budgetLabels).length);
  const failed: BudgetKey[] = [];
  for (const key of exceeded) {
    check(typeof key === 'string' && Object.hasOwn(budgetLabels, key) && !failed.includes(key as BudgetKey));
    failed.push(key as BudgetKey);
  }
  check(report.pass === (frames.length > 0 && !failed.length));

  const times: number[] = [];
  let slowFrames = 0,
    consecutiveSlow = 0,
    run = 0;
  let peakGeometryBytes: number | null = null,
    peakRegionBytes: number | null = null;
  for (const frame of frames) {
    record(frame);
    const { frameMs, geometryBytes, regionResidentBytes, regionLoadingBytes } = frame;
    check(frame.sequence === dropped + times.length);
    check(typeof frameMs === 'number' && Number.isFinite(frameMs) && frameMs >= 0);
    times.push(frameMs);
    if (frameMs > slowMs) {
      slowFrames++;
      consecutiveSlow = Math.max(consecutiveSlow, ++run);
    } else run = 0;
    if (geometryBytes !== undefined) peakGeometryBytes = Math.max(peakGeometryBytes ?? 0, count(geometryBytes));
    const resident = regionResidentBytes === undefined ? null : count(regionResidentBytes);
    const loading = regionLoadingBytes === undefined ? null : count(regionLoadingBytes);
    // The two region measurements must be from the same frame. Older reports have neither.
    if (resident !== null && loading !== null)
      peakRegionBytes = Math.max(peakRegionBytes ?? 0, count(resident + loading));
  }
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  const p95Ms = percentile(0.95),
    p99Ms = percentile(0.99),
    maxMs = percentile(1);
  check(report.p95Ms === p95Ms && report.p99Ms === p99Ms && report.maxMs === maxMs);
  check(report.slowFrames === slowFrames && report.consecutiveSlow === consecutiveSlow);
  check(
    (report.peakGeometryBytes ?? null) === peakGeometryBytes && (report.peakRegionBytes ?? null) === peakRegionBytes
  );
  return {
    count: times.length,
    dropped,
    slowMs,
    slowFrames,
    consecutiveSlow,
    p95Ms,
    p99Ms,
    maxMs,
    peakGeometryBytes,
    peakRegionBytes,
    exceeded: failed
  };
}

export async function readFrameReport(file: Blob): Promise<FrameSummary> {
  if (file.size > 4 * 1024 * 1024) throw new Error('报告超过 4 MiB，请缩小采样窗口后再导入。');
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('无法读取本地文件，请重新选择。');
  }
  let report: unknown;
  try {
    report = JSON.parse(text);
  } catch {
    // A parser error may include private text from the file.
    throw new Error('无法解析 JSON，请检查文件是否完整。');
  }
  return summarize(report);
}
