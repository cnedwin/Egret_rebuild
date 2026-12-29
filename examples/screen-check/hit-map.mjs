// SPDX-License-Identifier: Apache-2.0
// Play and World3D report client CSS pixels. Keep the original hit envelope
// alongside the visible part so a clipped row can be reviewed in context.
function inside(a, b) {
  return a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
}

function clip(a, b) {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  if (inside(a, b)) return { x, y, width: a.width, height: a.height };
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  };
}

function validateMinimum(minimum) {
  if (!(Number.isFinite(minimum) && minimum > 0)) throw new RangeError('Expected a positive CSS target size');
}

export function measureHitMap(controls, screen, { minimum = 44, viewport = screen.canvas, reserve = {} } = {}) {
  validateMinimum(minimum);
  const { top = 0, bottom = 0, left = 0, right = 0 } = reserve;
  if (![top, bottom, left, right].every(n => Number.isFinite(n) && n >= 0))
    throw new RangeError('Expected non-negative CSS margins');
  const surface = clip(screen.canvas, viewport);
  const safe = clip(screen.safe, surface);
  const width = safe.width - left - right,
    height = safe.height - top - bottom;
  const frame = width > 0 && height > 0 ? { x: safe.x + left, y: safe.y + top, width, height } : null;
  const targets = controls.map((item, i) => {
    const visible = clip(item, surface);
    return {
      ...item,
      id: item.id ?? String(i),
      visible,
      clipped: !!item.authored || !inside(item, surface),
      outsideSafe: !inside(item, safe),
      small: visible.width < minimum || visible.height < minimum,
      overlaps: []
    };
  });
  for (let i = 0; i < targets.length; i++) {
    const a = targets[i];
    for (let j = i + 1; j < targets.length; j++) {
      const b = targets[j];
      if (a.ancestors?.includes(b.id) || b.ancestors?.includes(a.id)) continue;
      const overlap = clip(a.visible, b.visible);
      if (overlap.width > 0 && overlap.height > 0) {
        a.overlaps.push(b.id);
        b.overlaps.push(a.id);
      }
    }
  }
  return { minimum, surface, safe, frame, targets };
}

// Install before creating a World3D overlay. A page already running the
// verifier keeps its own receiver. No input or camera state is changed.
export function showHitMap({ minimum = 44, reserve, scene } = {}) {
  validateMinimum(minimum);
  if (globalThis.__egretAgent !== undefined) throw new Error('A screen reporter is already installed');
  const layer = document.createElement('canvas');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647';
  const ctx = layer.getContext('2d');
  if (!ctx) throw new Error('A 2D canvas is required for the hit map');
  let snapshot, lastScenePress;
  const press = event => {
    lastScenePress = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, time: event.timeStamp };
  };
  function controls(items, screen) {
    snapshot = undefined;
    const view = globalThis.visualViewport;
    const viewport = view
      ? { x: view.offsetLeft, y: view.offsetTop, width: view.width, height: view.height }
      : { x: 0, y: 0, width: innerWidth, height: innerHeight };
    snapshot = measureHitMap(items, screen, {
      minimum,
      viewport,
      reserve: typeof reserve === 'function' ? reserve(screen) : reserve
    });
    if (layer.width !== innerWidth) layer.width = innerWidth;
    if (layer.height !== innerHeight) layer.height = innerHeight;
    ctx.clearRect(0, 0, layer.width, layer.height);
    const outline = (r, color) => {
      ctx.strokeStyle = color;
      ctx.strokeRect(r.x, r.y, r.width, r.height);
    };
    ctx.lineWidth = 2;
    outline(snapshot.safe, '#ffe082');
    if (snapshot.frame && !inside(snapshot.safe, snapshot.frame)) {
      ctx.setLineDash([6, 4]);
      outline(snapshot.frame, '#72dcff');
      ctx.setLineDash([]);
    }
    ctx.font = 'bold 11px monospace';
    for (const target of snapshot.targets) {
      const { visible: r, outsideSafe, small, clipped, overlaps, blockedBy, coveredBy } = target;
      if (!r.width || !r.height) continue;
      const color =
        outsideSafe || small || clipped || overlaps.length || blockedBy || coveredBy?.length ? '#ff7285' : '#76ffc0';
      outline(r, color);
      // Compact labels round down so a sub-threshold size never reads as 44.
      const size =
        r.width < 78
          ? Math.floor(r.width) + '×' + Math.floor(r.height)
          : r.width.toFixed(2) + '×' + r.height.toFixed(2);
      const labelWidth = ctx.measureText(size).width + 4;
      const x = Math.max(0, Math.min(r.x, layer.width - labelWidth));
      const y = r.width >= labelWidth || r.y < 15 ? r.y : r.y - 15;
      ctx.fillStyle = '#091320';
      ctx.fillRect(x, y, labelWidth, 14);
      ctx.fillStyle = color;
      ctx.fillText(size, x + 2, y + 11);
    }
  }
  const map = {
    controls,
    get snapshot() {
      return snapshot;
    },
    get lastScenePress() {
      return lastScenePress;
    },
    dispose() {
      if (globalThis.__egretAgent === map) delete globalThis.__egretAgent;
      scene?.removeEventListener('pointerdown', press);
      layer.remove();
    }
  };
  globalThis.__egretAgent = map;
  scene?.addEventListener('pointerdown', press, { passive: true });
  document.body.appendChild(layer);
  return map;
}
