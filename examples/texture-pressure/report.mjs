// SPDX-License-Identifier: Apache-2.0
// Turns the frames that a run wrote down into numbers, and two runs into one table in Chinese.
export const MiB = 1048576;
const finite = value => typeof value === 'number' && Number.isFinite(value);
export const rounded = (value, digits = 2) => (finite(value) ? Number(value.toFixed(digits)) : undefined);
const sum = values => values.reduce((total, value) => total + value, 0);
const mean = values => (values.length === 0 ? undefined : sum(values) / values.length);
/** The smallest value that a share `part` of the values does not pass (nearest rank). */
export function percentile(values, part) {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)];
}

/** One and a half frames of 60 Hz. A bound of the display measured each time would count the same frames differently. */
const STUTTER_MS = 25;
/**
 * The numbers of one run. A frame that came more than 25 ms after the one before is a stutter, and more than 50 ms a
 * long one. A frame is counted as drawn when the engine handed draws to the graphics interface on it.
 */
export function summarize(rows) {
  // A row marked fresh follows a pause that the measuring made, not one of the engine.
  const gaps = rows.slice(1).flatMap((row, index) => (row.fresh ? [] : [row.at - rows[index].at])),
    drawn = rows.filter(row => row.draws > 0),
    refused = rows.filter(row => row.outcome === 'refused').length,
    seconds = sum(gaps) / 1000,
    each = key => drawn.map(row => row[key]).filter(finite);
  // A busy device may take no draw for several callbacks. Do not bridge a pause made by the measurement.
  const drawGaps = [];
  let lastDraw;
  for (const row of rows) {
    if (row.fresh) lastDraw = undefined;
    if (row.draws > 0) {
      if (lastDraw !== undefined) drawGaps.push(row.at - lastDraw);
      lastDraw = row.at;
    }
  }
  const referenced = sum(each('pages')),
    written = sum(each('writtenTextures'));
  return {
    turns: rows.length,
    drawn: drawn.length,
    refused,
    held: rows.length - drawn.length - refused,
    seconds: rounded(seconds),
    fps:
      seconds > 0 ? rounded(rows.slice(1).filter(row => !row.fresh && row.draws > 0).length / seconds, 1) : undefined,
    frameMs: {
      mean: rounded(mean(gaps)),
      p95: rounded(percentile(gaps, 0.95)),
      p99: rounded(percentile(gaps, 0.99)),
      max: rounded(percentile(gaps, 1))
    },
    drawGapMs: {
      intervals: drawGaps.length,
      p95: rounded(percentile(drawGaps, 0.95)),
      max: rounded(percentile(drawGaps, 1)),
      over25: drawGaps.filter(gap => gap > STUTTER_MS).length,
      over50: drawGaps.filter(gap => gap > STUTTER_MS * 2).length
    },
    cpuMs: {
      mean: rounded(mean(each('cpu'))),
      p95: rounded(percentile(each('cpu'), 0.95)),
      p99: rounded(percentile(each('cpu'), 0.99)),
      max: rounded(percentile(each('cpu'), 1))
    },
    renderMs: { mean: rounded(mean(each('render'))), p95: rounded(percentile(each('render'), 0.95)) },
    stutters: gaps.filter(gap => gap > STUTTER_MS).length,
    longStutters: gaps.filter(gap => gap > STUTTER_MS * 2).length,
    draws: rounded(mean(each('draws')), 1),
    batches: rounded(mean(each('batches')), 1),
    pages: rounded(mean(each('pages')), 1),
    uploadBytes: {
      mean: Math.round(mean(each('writtenBytes')) ?? 0),
      max: percentile(each('writtenBytes'), 1) ?? 0,
      total: sum(rows.map(row => row.writtenBytes))
    },
    bufferBytesMean: Math.round(mean(each('bufferBytes')) ?? 0),
    programs: sum(rows.map(row => row.programs)),
    compileMs: rounded(sum(rows.map(row => row.blockedMs ?? 0))),
    // Of the pictures the drawn frames used, the share that was in the graphics memory already.
    hitRate: referenced > 0 ? rounded(Math.max(0, 1 - written / referenced), 4) : undefined
  };
}

/** How two pictures of one size differ: how many pixels, and by how much at most in one channel. */
export function difference(a, b) {
  if (a.width !== b.width || a.height !== b.height) return { pixels: a.width * a.height, most: 255 };
  let pixels = 0,
    most = 0;
  for (let at = 0; at < a.pixels.length; at += 4) {
    let here = 0;
    for (let channel = 0; channel < 4; channel++)
      here = Math.max(here, Math.abs(a.pixels[at + channel] - b.pixels[at + channel]));
    if (here > 0) pixels++;
    most = Math.max(most, here);
  }
  return { pixels, most };
}
/** The middle one of several runs of a scene, by its mean frame time on the processor. */
export function middle(runs) {
  const key = run => run.run?.cpuMs?.mean ?? Infinity;
  return [...runs].sort((a, b) => key(a) - key(b))[Math.floor((runs.length - 1) / 2)];
}

const NAMES = { before: '改动前', after: '改动后' },
  STATES = {
    ok: '画出',
    partly: '部分拒绝',
    refused: '拒绝',
    stopped: '停止',
    failed: '出错',
    skipped: '跳过'
  };
const cell = (value, digits = 1, unit = '') => (finite(value) ? value.toFixed(digits) + unit : '–');
const mib = value => (finite(value) ? (value / MiB).toFixed(1) : '–');
const percent = value => (finite(value) ? (value * 100).toFixed(1) + '%' : '–');

/** The rows of the table: a name, and how one run shows it. */
const COLUMNS = [
  ['结果', run => STATES[run.state] + (run.reason ? '（' + run.reason + '）' : '')],
  ['FPS', run => cell(run.run?.fps)],
  ['循环间隔 平均 / P95 / P99（毫秒）', run => triple(run.run?.frameMs)],
  ['有绘制的帧间隔 P95 / 最大（毫秒）', run => drawGapText(run.run)],
  ['CPU 时间 平均 / P95 / P99（毫秒）', run => triple(run.run?.cpuMs, 2)],
  [
    '卡顿帧 / 长卡顿 / 总帧',
    run => (run.run ? [run.run.stutters, run.run.longStutters, run.run.turns].join(' / ') : '–')
  ],
  ['Draw Call / 批次', run => (run.run ? cell(run.run.draws) + ' / ' + cell(run.run.batches) : '–')],
  [
    '每帧新增上传 平均 / 最大（MiB）',
    run => (run.run ? cell(run.run.uploadBytes.mean / MiB, 2) + ' / ' + mib(run.run.uploadBytes.max) : '–')
  ],
  [
    '首次绘制所在帧 / 至该帧累计上传（MiB）',
    run => mib(run.load?.firstFrameUploadBytes) + ' / ' + mib(run.load?.throughFirstFrameUploadBytes)
  ],
  [
    '纹理占用 现在 / 最高（MiB，按调用推算）',
    run =>
      run.textures ? mib(run.textures.pageBytes + run.textures.targetBytes) + ' / ' + mib(run.textures.peakBytes) : '–'
  ],
  ['图片缓存命中率', run => percent(run.run?.hitRate)],
  [
    '首次加载：取图 / 首帧 CPU / 从头到首帧画完（毫秒）',
    run => [cell(run.load?.loadMs, 0), cell(run.load?.firstFrameCpuMs, 1), cell(run.load?.startMs, 0)].join(' / ')
  ],
  [
    'Shader 编译：程序或 Pipeline 数 / 等待 / 卡住页面（毫秒）',
    run => {
      const programs = run.end?.programs ?? run.load?.programs;
      return programs === undefined
        ? '–'
        : [programs.made, cell(programs.waitedMs, 0), cell(programs.blockedMs, 1)].join(' / ');
    }
  ],
  ['CPU 内存（MiB，回收后）', run => mib(run.memory?.after)],
  ['跑完多出的内存（MiB）', run => mib(run.memory ? run.memory.after - run.memory.before : undefined)]
];
export function drawGapText(run) {
  const gaps = run?.drawGapMs;
  return gaps?.intervals ? cell(gaps.p95) + ' / ' + cell(gaps.max) : '–';
}
function triple(values, digits = 1) {
  return values ? [values.mean, values.p95, values.p99].map(value => cell(value, digits)).join(' / ') : '–';
}

/** The CPU median is for timing only. Keep failures from every round in both the table and the exit status. */
export function failedRuns({ rounds, runs }) {
  const failures = [];
  for (const [side, list] of Object.entries(rounds ?? runs)) {
    const all = rounds ? list : [list];
    for (const [index, run] of all.entries())
      if (run.state === 'failed' || run.state === 'stopped')
        failures.push((rounds ? `第 ${index + 1} 轮` : '') + NAMES[side] + STATES[run.state]);
  }
  return failures;
}

function pictureText(scene) {
  const { before, after } = scene.runs;
  if (after === undefined || before === undefined) {
    const shots = Object.entries((after ?? before)?.shots ?? {});
    return shots.length === 0
      ? '没有画面'
      : shots.map(([name, shot]) => `${name} \`${shot.sha256.slice(0, 12)}\``).join('，');
  }
  if (scene.pictures.length === 0) return '两边没有都画出来的画面可比';
  return scene.pictures
    .map(
      ({ round, name, same, pixels, most }) =>
        (round ? `第 ${round} 轮 ` : '') + name + (same ? ' 相同' : ` **不同**：${pixels} 个像素，最多差 ${most}`)
    )
    .join('；');
}
/** What has to be said of one run beside its numbers. */
function notesOf(run) {
  const notes = [];
  if (run.sceneCounts?.way === 'whole-picture') notes.push('没有局部更新接口，每次都重做整张图');
  if (run.sceneCounts?.way === 'part') notes.push('用局部更新接口，只写改过的一块');
  const late = run.sceneCounts?.late ?? (run.sceneCounts?.map?.late ?? 0) + (run.sceneCounts?.churn?.late ?? 0);
  if (late > 0) notes.push(`图还没到的次数 ${late}`);
  if (run.run?.held > 0) notes.push(`有 ${run.run.held} 拍没有画，引擎在等前面的帧`);
  if (run.message !== undefined) notes.push('引擎的话：' + run.message.replaceAll('\n', ' ').slice(0, 160));
  if (run.firstSame === false) notes.push('刚开始的画面和稳定后的不一样');
  if (run.event?.drawn !== undefined)
    notes.push(
      run.event.drawn
        ? `丢失后 ${Math.round(run.event.ms)} 毫秒重新画出，重传 ${mib(run.event.uploadBytes)} MiB`
        : '丢失后没有再画出来'
    );
  if (run.event?.told === false) notes.push('没有报告内存吃紧的接口，这一步没有做');
  if (run.event?.told === true) {
    const { beforeBytes, afterBytes, secondTold, quietBytes, repeatedBytes, redrawn, uploadBytes } = run.event;
    let detail = `纹理占用（MiB）初始 ${mib(beforeBytes)} → 首次内存警告后 ${mib(afterBytes)}`;
    if (secondTold === false) detail += '，未画满 130 帧，未发出第二次警告';
    else if (secondTold || redrawn) {
      detail += ` → 再画 130 帧后 ${mib(quietBytes)}`;
      detail += redrawn ? ` → 第二次警告后 ${mib(repeatedBytes)}` : '，已发出第二次警告，重绘未完成';
    } else detail += '，未确认第二次警告';
    notes.push(`${detail}，重传 ${mib(uploadBytes)} MiB`);
  }
  if (run.trend !== undefined)
    notes.push(
      '每隔一段回收后量一次：CPU 内存 ' +
        run.trend.map(point => mib(point.heap)).join(' → ') +
        ' MiB，纹理 ' +
        run.trend.map(point => mib(point.textures)).join(' → ') +
        ' MiB，程序 ' +
        run.trend.map(point => point.programs).join(' → ')
    );
  if (run.end?.engineTextures !== undefined) {
    const { hitRate, evictions, returns, halved, missing } = run.end.engineTextures;
    notes.push(
      `引擎自己报告：命中率 ${percent(hitRate)}，腾走 ${evictions} 张，其中很快又要用的 ${returns} 张，半尺寸 ${halved} 张，缺 ${missing} 张`
    );
  }
  if (run.extra?.length > 0)
    notes.push(
      '另外取的运行时文件：' + run.extra.map(([name, bytes]) => `${name} ${(bytes / 1024).toFixed(0)} KiB`).join('、')
    );
  if (run.event?.same !== undefined) notes.push(run.event.same ? '前后画面相同' : '**前后画面不同**');
  if (run.event?.hiddenSeen !== undefined)
    notes.push(run.event.hiddenSeen ? '页面确实进过后台' : '**浏览器没有把页面放进后台，这一项没测到**');
  if (run.textures?.unknownFormats?.length > 0)
    notes.push('有算不出大小的格式：' + run.textures.unknownFormats.join('、'));
  return notes;
}

/** The report as a page of Markdown, in Chinese. */
export function markdown(report) {
  const sides = report.sides.map(side => side.name),
    lines = ['# 2D 纹理压力对照', ''];
  lines.push(`${report.date}，${report.machine.system}，${report.machine.processor}，${report.machine.browser}。`);
  lines.push(
    `固定种子 ${report.seed}，画面 1280×720（第一项 64×48），每个场景 ${report.steps} 步，长时间场景 ${report.longSteps} 步，每个场景跑 ${report.repeat} 次，时间取 CPU 中位轮次，每一轮都核对画面和错误。`
  );
  lines.push('');
  if (report.machine.busy)
    lines.push(
      '> **电脑当时很忙，帧时间、FPS、加载时间和内存不能当结论。** 画面、Draw Call 和批次不受影响；上传总量会随图片到得早晚略有出入。',
      ''
    );
  // Windows has no load average.
  if (report.machine.busy === undefined) lines.push('> 没有检查电脑当时忙不忙：这个系统不报告负载。', '');
  if (report.software) lines.push('> **用的是软件渲染，速度不代表显卡。**', '');
  lines.push('| 引擎 | 版本 | 后端 | 这一页用到的引擎代码 | 代码校验值 |', '| --- | --- | --- | --- | --- |');
  for (const side of report.sides)
    for (const [backend, code] of Object.entries(side.code))
      lines.push(
        `| ${NAMES[side.name]} | ${side.commit ?? '不明'}${side.changed ? '（有没提交的改动）' : ''} | ${backend} | ${code.files} 个文件，${(code.bytes / 1024).toFixed(0)} KiB，压缩后 ${(code.gzipBytes / 1024).toFixed(0)} KiB | \`${code.sha256.slice(0, 12)}\` |`
      );
  lines.push('');
  if (report.checks.length > 0) {
    lines.push(
      '## 计数准不准',
      '',
      '| 引擎 | 后端 | 项目 | 应当是 | 数到 | |',
      '| --- | --- | --- | --- | --- | --- |'
    );
    for (const check of report.checks)
      for (const row of check.rows)
        lines.push(
          `| ${NAMES[check.side]} | ${check.backend} | ${row.zh} | ${row.expected} | ${row.counted} | ${row.ok ? '一致' : '**不一致**'} |`
        );
    lines.push('');
  }
  for (const backend of report.backends) {
    lines.push('## ' + backend, '');
    for (const scene of report.scenes.filter(entry => entry.backend === backend)) {
      lines.push(`### ${scene.zh}`, '', `\`${scene.name}\``, '');
      const present = sides.filter(side => scene.runs[side] !== undefined);
      lines.push(
        '| | ' + present.map(side => NAMES[side]).join(' | ') + ' |',
        '| --- |' + ' --- |'.repeat(present.length)
      );
      const drew = present.some(side => scene.runs[side].run);
      for (const [name, show] of drew ? COLUMNS : COLUMNS.slice(0, 1))
        lines.push(`| ${name} | ` + present.map(side => show(scene.runs[side])).join(' | ') + ' |');
      lines.push('', '画面：' + pictureText(scene) + '。');
      if (scene.rounds) {
        const failures = failedRuns(scene);
        if (failures.length) lines.push('', '**' + failures.join('，') + '。**');
      }
      for (const side of present) {
        const notes = notesOf(scene.runs[side]);
        if (notes.length > 0) lines.push('', NAMES[side] + '：' + notes.join('；') + '。');
      }
      lines.push('');
    }
  }
  lines.push(
    '## 怎么看',
    '',
    '- 卡顿帧：和上一帧隔了超过 25 毫秒（60 Hz 下的一个半周期）；长卡顿：超过 50 毫秒。门槛固定，不随屏幕刷新率变，几次运行才能互相比较。',
    '- 纹理占用：按页面发出的建图、删图调用推算，含多级缩小和压缩块；驱动的对齐和画布本身看不到。',
    '- 图片缓存命中率：画出的帧里用到的图，不用重新上传的比例。',
    '- CPU 内存：主动回收后，脚本堆加上图片等缓冲区。',
    '- Shader 编译：等待，是至少有一个程序还没编好的总时间，从提交算到页面得知结果；卡住页面，是编译和询问结果的调用本身占住脚本的时间。',
    '- 拒绝：引擎不肯画或不肯收这张图，括号里是它给的错误码。场景没有为它改小。',
    ''
  );
  return lines.join('\n');
}
