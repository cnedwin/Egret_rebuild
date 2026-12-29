// SPDX-License-Identifier: Apache-2.0
// Developer instrumentation. Pass createFrameTrace3D from the backend already in use.
// All times use the page's performance.now() clock. Keep one trace per scene transition.
export function loadingTrace({
  enabled = false,
  createFrameTrace3D,
  capacity = 256,
  Observer = globalThis.PerformanceObserver
} = {}) {
  if (!enabled) return undefined;
  const frames = createFrameTrace3D({ capacity, slowMs: 50 });
  const events = [],
    requests = [],
    kinds = [],
    samples = [],
    overlay = [];
  let count = 0,
    transfers = 0,
    ticks = 0,
    overlays = 0,
    previous,
    firstCallback,
    firstSubmit,
    stopped = false;
  const text = value => String(value).slice(0, 96);
  // One module graph can arrive in a single observer callback, after the scene was already built.
  // A separate ring prevents those buffered requests from erasing all transition milestones.
  const append = event => {
    if (event.name.startsWith('request/')) requests[transfers++ % capacity] = event;
    else events[count++ % capacity] = event;
  };
  const snapshot = (ring, total) =>
    Array.from({ length: ring.length }, (_, i) => ({
      ...ring[(total - ring.length + i) % capacity]
    }));
  function span(name, start, end = start, fields = {}) {
    if (stopped) return;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new RangeError('Invalid span');
    const entry = { name: text(name), start, end };
    for (const key of ['attempt', 'bytes', 'frame', 'status']) {
      if (Number.isSafeInteger(fields[key]) && fields[key] >= 0) entry[key] = fields[key];
    }
    append(entry);
  }
  // Retain compact scalar observations, never the DOM, asset buffers, URLs with queries or PerformanceEntry objects.
  function collect(entries) {
    if (stopped) return;
    for (const e of entries) {
      const { entryType: type, startTime: start, duration } = e;
      if (type === 'resource') {
        const file = /^https?:/i.test(e.name) ? e.name.split(/[?#]/, 1)[0].split('/').pop() : 'local';
        span('request/' + file, start, start + duration, { status: e.responseStatus, bytes: e.encodedBodySize });
      } else if (type === 'measure') {
        span('measure/' + e.name, start, start + duration);
      } else {
        span(type, start, start + duration);
        if (type === 'long-animation-frame' && e.presentationTime > 0) span('presented', e.presentationTime);
      }
    }
  }
  const observer = Observer && new Observer(list => collect(list.getEntries()));
  for (const type of ['resource', 'measure', 'longtask', 'long-animation-frame']) {
    if (!Observer?.supportedEntryTypes?.includes(type)) continue;
    observer.observe({ type, buffered: true });
    kinds.push(type);
  }
  function onFrameTiming(sample, metrics) {
    if (stopped) return;
    const { id, callbackStartMs: start, callbackEndMs: end, updateMs, renderMs, outcome } = sample;
    if (outcome === 'rendered' && firstSubmit === undefined) firstSubmit = end;
    // A callback's cost and the interval ending at its start are separate observations.
    if (previous === undefined) {
      firstCallback = { id, start, end, updateMs, renderMs, outcome };
    } else {
      frames.record({ frameMs: start - previous, updateMs }, metrics);
      samples[ticks++ % capacity] = { id, start, end, renderMs, outcome };
    }
    previous = start;
  }
  return {
    span,
    onFrameTiming,
    // The HUD uses a separate frame loop. Join by timestamps, never by World3D frame number.
    onOverlayTiming(sample) {
      if (stopped) return;
      const {
        id,
        callbackStartMs: start,
        callbackEndMs: end,
        updateMs,
        decisionMs,
        prepareMs,
        renderMs,
        outcome
      } = sample;
      overlay[overlays++ % capacity] = {
        id,
        start,
        end,
        updateMs,
        decisionMs,
        prepareMs,
        renderMs,
        outcome,
        ...(sample.pendingFrames === undefined ? {} : { pendingFrames: sample.pendingFrames })
      };
    },
    report() {
      if (!stopped && observer) collect(observer.takeRecords());
      const report = frames.report();
      const timeline = snapshot(events, count)
        .concat(snapshot(requests, transfers))
        .sort((a, b) => a.start - b.start);
      return {
        observed: [...kinds],
        firstSubmit,
        timeline,
        firstCallback: firstCallback && { ...firstCallback },
        droppedEvents: count - events.length,
        droppedRequests: transfers - requests.length,
        overlay: snapshot(overlay, overlays),
        droppedOverlay: overlays - overlay.length,
        ...report,
        frames: report.frames.map((row, i) => ({ ...row, ...samples[(ticks - samples.length + i) % capacity] }))
      };
    },
    dispose() {
      if (stopped) return;
      if (observer) {
        collect(observer.takeRecords());
        observer.disconnect();
      }
      stopped = true;
    }
  };
}
