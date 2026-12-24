// SPDX-License-Identifier: Apache-2.0
// The numbers of one run of a game, and the table in Chinese that sets the runs of two engines side by side.
import { MiB, drawGapText, percentile, rounded, summarize } from './report.mjs';

const finite = value => typeof value === 'number' && Number.isFinite(value);

/** The time outside animation callbacks includes work as well as waits. Keep it in the measured intervals. */
export function summarizeGame(rows) {
  return {
    ...summarize(rows),
    slowCpu: rows.filter(row => row.cpu > 1000 / 60).length,
    outsideMs: rounded(rows.reduce((total, row) => total + (row.outside ?? 0), 0))
  };
}

const NAMES = { before: '改动前', after: '改动后', other: '另一份' },
  cell = (value, digits = 1) => (finite(value) ? value.toFixed(digits) : '–'),
  mib = value => (finite(value) ? (value / MiB).toFixed(1) : '–'),
  percent = value => (finite(value) ? (value * 100).toFixed(1) + '%' : '–'),
  middleOf = values => percentile(values.filter(finite), 0.5),
  triple = (values, digits) => [values?.mean, values?.p95, values?.p99].map(value => cell(value, digits)).join(' / ');
/** Every paced run in the order it was made: two that differ much say how far the numbers can be trusted. */
const each = (runs, show) => (runs.length === 0 ? '–' : runs.map(show).join('；'));

const ROWS = [
  ['FPS', ({ paced }) => each(paced, one => cell(one.run?.fps))],
  ['循环间隔 平均 / P95 / P99（毫秒）', ({ paced }) => each(paced, one => triple(one.run?.frameMs, 1))],
  ['有绘制的帧间隔 P95 / 最大（毫秒）', ({ paced }) => each(paced, one => drawGapText(one.run))],
  ['绘制帧动画回调 平均 / P95 / P99（毫秒）', ({ paced }) => each(paced, one => triple(one.run?.cpuMs, 2))],
  [
    '卡顿帧 / 长卡顿 / 总帧',
    ({ paced }) => each(paced, one => [one.run?.stutters, one.run?.longStutters, one.run?.turns].join(' / '))
  ],
  ['帧内动画回调以外的时间合计（毫秒，含加载）', ({ paced }) => each(paced, one => cell(one.run?.outsideMs))],
  ['Draw Call', ({ still }) => cell(still.run?.draws)],
  ['每帧用到的图', ({ still }) => cell(still.run?.pages)],
  [
    '每帧新增上传 平均 / 最大（MiB）',
    ({ still }) => cell(still.run?.uploadBytes.mean / MiB, 3) + ' / ' + mib(still.run?.uploadBytes.max)
  ],
  ['一共上传（MiB）', ({ still }) => mib(still.run?.uploadBytes.total)],
  ['图片缓存命中率', ({ still }) => percent(still.run?.hitRate)],
  [
    '纹理占用 结束时 / 最高（MiB，按调用推算）',
    ({ still }) => {
      const textures = still.end?.textures;
      return textures ? mib(textures.pageBytes + textures.targetBytes) + ' / ' + mib(textures.peakBytes) : '–';
    }
  ],
  [
    'CPU 内存 结束时（MiB，回收后）',
    ({ paced, still }) => each(paced.length ? paced : [still], one => mib(one.memory?.after))
  ],
  [
    '程序或 Pipeline 数',
    ({ still }) => (still.end ? `${still.end.programs.made}（活着 ${still.end.programs.live}）` : '–')
  ],
  [
    'Shader 编译 等待 / 卡住页面（毫秒，启动时）',
    ({ starts }) =>
      cell(middleOf(starts.map(one => one.programs.waitedMs)), 0) +
      ' / ' +
      cell(middleOf(starts.map(one => one.programs.blockedMs)), 1)
  ],
  [
    '首次加载：首次绘制调用 / 最后记录的资源响应（毫秒，中位数，括号里是最快到最慢）',
    ({ starts }) =>
      ['firstDrawMs', 'loadedMs']
        .map(key => {
          const times = starts.map(one => one[key]).filter(finite);
          if (times.length === 0) return cell(undefined);
          return cell(middleOf(times), 0) + `（${cell(Math.min(...times), 0)}–${cell(Math.max(...times), 0)}）`;
        })
        .join(' / ')
  ],
  ['启动时取的文件（MiB）', ({ starts }) => mib(starts[0]?.fetchedBytes)]
];

/** The report of one game as Markdown, in Chinese. */
export function gamesMarkdown(report) {
  const lines = [`# ${report.name}：同一份游戏换引擎前后`, ''],
    { machine } = report;
  lines.push(
    `${report.date}，${machine.system}，${machine.processor}，${machine.browser}（无头），画面 ${report.view.width}×${report.view.height}。`,
    '游戏文件、步骤、随机数和时钟都一样，只换引擎。画面和次数取自逐帧等齐的一遍；时间取自按屏幕节奏跑的几遍，按先后列出。',
    ''
  );
  if (machine.busy)
    lines.push('> **电脑当时很忙，帧时间、FPS、加载时间不能当结论。** 画面、Draw Call、上传和纹理占用不受影响。', '');
  // Windows has no load average.
  if (machine.busy === undefined) lines.push('> 没有检查电脑当时忙不忙：这个系统不报告负载。', '');
  lines.push(
    '| | 游戏文件（MiB） | 引擎（KiB） | 引擎压缩后（KiB） | 合计（MiB） |',
    '| --- | --- | --- | --- | --- |'
  );
  for (const [name, size] of Object.entries(report.sizes))
    lines.push(
      `| ${NAMES[name]} | ${mib(size.gameBytes)} | ${(size.engineBytes / 1024).toFixed(0)} | ${(size.engineGzip / 1024).toFixed(0)} | ${mib(size.bytes)} |`
    );
  lines.push('');
  for (const [backend, { sides, pictures }] of Object.entries(report.backends)) {
    const names = Object.keys(sides);
    lines.push(
      `## ${backend}`,
      '',
      '| | ' + names.map(name => NAMES[name]).join(' | ') + ' |',
      '| --- |' + ' --- |'.repeat(names.length)
    );
    const valid = names.map(name => ({
      ...sides[name],
      starts: sides[name].starts.filter(one => !one.failures?.length)
    }));
    for (const [title, show] of ROWS) lines.push(`| ${title} | ` + valid.map(show).join(' | ') + ' |');
    lines.push('');
    const other = pictures.filter(one => !one.same);
    if (pictures.length > 0)
      lines.push(
        `画面：比了 ${pictures.length} 张，${pictures.length - other.length} 张逐像素相同` +
          (other.length === 0
            ? '。'
            : `；不同的：${other.map(one => (one.missing ? `${one.label}（有一边没有）` : `${one.label}（${one.pixels} 个像素，最多差 ${one.most}）`)).join('、')}。`),
        ''
      );
    for (const name of names) {
      const { still, paced, starts } = sides[name],
        rejected = starts.filter(one => one.failures?.length),
        troubles = [...new Set([still, ...paced].flatMap(one => [...one.failures, ...one.errors]))];
      if (rejected.length > 0)
        lines.push(
          `${NAMES[name]}启动失败 ${rejected.length}/${starts.length} 次，已从启动统计中排除。` +
            rejected
              .flatMap(one => one.failures)
              .join('；')
              .slice(0, 600),
          ''
        );
      if (troubles.length > 0) lines.push(`${NAMES[name]}报的错：${troubles.join('；').slice(0, 600)}`, '');
      const engine = still.end?.engineTextures;
      if (engine)
        lines.push(
          `${NAMES[name]}，引擎自己报告：命中率 ${percent(engine.hitRate)}，腾走 ${engine.evictions} 张，很快又要用的 ${engine.returns} 张。`,
          ''
        );
      for (const { trend, soak } of paced.filter(one => one.trend))
        lines.push(
          `${NAMES[name]}接着跑 ${soak.seconds} 秒：CPU 内存 ${trend.map(one => mib(one.heap)).join(' → ')} MiB，纹理 ${trend.map(one => mib(one.textures)).join(' → ')} MiB，程序 ${trend.map(one => one.programs).join(' → ')}，绘制帧动画回调 ${triple(soak.cpuMs, 2)} 毫秒，卡顿 ${soak.stutters} 帧。`,
          ''
        );
    }
  }
  return lines.join('\n');
}
