// Timestamps use the same monotonic clock, in milliseconds. Count each submitted
// (or, separately, physically presented) frame only once, even at bin edges.
export function frameWindow(timestamps, start, duration = 30000) {
  const end = start + duration;
  const frames = timestamps.filter(t => t >= start && t < end).sort((a, b) => a - b);
  const gaps = frames.slice(1).map((t, i) => t - frames[i]);
  const ordered = [...gaps].sort((a, b) => a - b);
  const bins = Array.from(
    { length: Math.floor(duration / 1000) },
    (_, i) => frames.filter(t => t >= start + i * 1000 && t < start + (i + 1) * 1000).length
  );
  let min = Math.min(...bins),
    a = 0,
    b = 0;
  // For a half-open one-second window the only other potential minima occur
  // immediately after an included frame leaves at the left edge.
  for (const t of frames) {
    const left = t + 0.0001;
    if (left > end - 1000) break;
    while (a < frames.length && frames[a] < left) a++;
    if (b < a) b = a;
    while (b < frames.length && frames[b] < left + 1000) b++;
    min = Math.min(min, b - a);
  }
  return {
    fps: (frames.length * 1000) / duration,
    fixedSeconds: bins,
    worstFixed: Math.min(...bins),
    worstSliding: min,
    p95Ms: ordered[Math.ceil(ordered.length * 0.95) - 1] ?? null,
    gapsMs: gaps
  };
}

export function phaseWindows(rows) {
  const tests = {
    evolution: r => r.evolution >= 0,
    firstRelease: r => r.evolution >= 0.7,
    crowd: r => r.visible >= 200,
    discharge: r => r.stage === 'sweep',
    galaxy: r => r.stars > 0
  };
  return Object.fromEntries(
    Object.entries(tests).map(([phase, predicate]) => {
      let count = 0,
        elapsed = 0;
      for (let i = 1; i < rows.length; i++)
        if (predicate(rows[i - 1]) && predicate(rows[i])) {
          elapsed += rows[i].t - rows[i - 1].t;
          if (rows[i].drew) count++;
        }
      return [phase, { ms: elapsed, drawIntervals: count, fps: elapsed ? (1000 * count) / elapsed : null }];
    })
  );
}
