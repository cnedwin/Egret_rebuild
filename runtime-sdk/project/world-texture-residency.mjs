// SPDX-License-Identifier: Apache-2.0
// A portable page owns one immutable source. Only complete world-only ETC2 chains can be reduced.
import {capturedEtc2Layout, capturedEtc2Packet, etc2Layout} from './world-etc2-packet.mjs';

// Only immutable registry snapshots of exclusive material base colors may
// try the host's optional offline cache. Preserve the portable page shape.
export const materialColorPages = new WeakSet();

const MiB = 1024 * 1024;
const pressure = 32 * MiB, release = 24 * MiB, peak = 64 * MiB, upload = 8 * MiB;

// Android always allocates the base page and may create extra views lazily. Count only the
// guaranteed base. Metal shares the colour allocation with 2D and creates its data chain separately.
function charge(page, apple) {
  const {width, height, worldColor, worldData} = page;
  if (page.compression) return etc2Layout(width,height).payloadBytes * (Number(!!worldColor) + Number(!!worldData));
  const base = width * height * 4;
  if (!apple || (!worldColor && !worldData)) return base;
  let chain = base, w = width, h = height;
  while (w > 1 || h > 1) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    chain += w * h * 4;
  }
  return (worldColor ? chain : base) + (worldData ? chain : 0);
}

export function createTextureResidency(bridge, platform) {
  const apple = platform === 'iOS';
  if (bridge.diagnostics || (!apple && platform !== 'Android') ||
      typeof bridge.worldTextureResidencyVersion !== 'function' ||
      (!apple && typeof bridge.pageEtc2Level !== 'function')) return;
  try { if (bridge.worldTextureResidencyVersion() !== 1) return; } catch { return; }

  const pages = new Map(), demand = new Map();
  let full = 0, resident = 0, pressured = false, frame = 0, changed = false;
  function remove(slot) {
    const row = pages.get(slot);
    if (!row) return;
    full -= row.bytes;
    resident -= row.current;
    pages.delete(slot);
    if (row.chain) {
      demand.delete(row.page.source);
      changed = true;
    }
  }

  return {
    remove,
    clear() {
      pages.clear();
      demand.clear();
      full = resident = frame = 0;
      pressured = changed = false;
    },
    // Record only an accepted publication, preserving an unchanged page's level across atlas snapshots.
    publish(page, materialCharge) {
      remove(page.slot);
      const bytes = materialCharge ?? charge(page, apple);
      full += bytes;
      resident += bytes;
      const chain = capturedEtc2Layout(page);
      const eligible = chain && bytes <= upload && Math.min(page.width, page.height) >= 512;
      // Do not replace a just-published page again on that same frame, including device replay.
      pages.set(page.slot, {page, bytes, current: bytes, first: 0, retry: frame + 2, chain: eligible ? chain : undefined});
      if (eligible) changed = true;
    },
    begin() {
      if (changed) {
        // Rebuild after the complete atlas transaction, including two sources swapping slots.
        demand.clear();
        for (const row of pages.values()) if (row.chain) demand.set(row.page.source, -1);
        changed = false;
      }
      if (!demand.size) return;
      if (full <= release) pressured = false;
      else if (resident > pressure) pressured = true;
      if (!pressured && full === resident) return;
      // The encoder can only request levels. It receives neither storage nor a publication callback.
      for (const source of demand.keys()) demand.set(source,-1);
      return demand;
    },
    // Called after validation of a new packet, never from its recovery or geometry replays.
    apply(requests) {
      frame++;
      if (!requests && full === resident) return;
      let candidate, first, bytes;
      for (const row of pages.values()) {
        if (!row.chain || frame < row.retry) continue;
        const {page} = row;
        const request = requests?.get(page.source) ?? 0;
        if (request === -1) continue;
        const level = pressured && (request === 1 || request === 2)
          ? Math.min(request, Math.min(page.width,page.height) >= 1024 ? 2 : 1) : 0;
        if (level === row.first || (level > row.first && resident <= pressure)) continue;
        const dropped = level ? row.chain.levels[level].offset - row.chain.levels[0].offset : 0;
        const next = row.bytes - dropped * (Number(!!page.worldColor) + Number(!!page.worldData));
        if (resident + next > peak) continue;
        if (level < row.first || !candidate || row.current > candidate.current) {
          candidate = row;
          first = level;
          bytes = next;
          if (level < row.first) break;
        }
      }
      if (!candidate) return;
      const {page} = candidate;
      let accepted = false;
      try {
        accepted = apple
          ? bridge.uploadEtc2(page.slot, capturedEtc2Packet(page, first).buffer) === true
          : bridge.pageEtc2Level(page.slot, first) === true;
      } catch {
        // An optional reduction must not reject a valid draw.
      }
      if (!accepted) {
        candidate.retry = frame + 120;
        return;
      }
      resident += bytes - candidate.current;
      candidate.current = bytes;
      candidate.first = first;
    }
  };
}
