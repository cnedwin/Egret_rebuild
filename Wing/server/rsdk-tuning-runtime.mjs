// SPDX-License-Identifier: Apache-2.0
import { createPlayerNetwork } from '@egret/native-player-network';

// This module is compiled into the app. A response is a complete snapshot of
// numeric overrides, never a program. Apply it only on the next cold open.
function validated(text, spec) {
  if (typeof text !== 'string' || text.length > 8192) return;
  const data = JSON.parse(text);
  if (
    !data ||
    Object.keys(data).sort().join(',') !== 'appId,revision,values,version,versionCode' ||
    data.appId !== spec.appId ||
    data.version !== spec.version ||
    data.versionCode !== spec.versionCode ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !data.values ||
    Array.isArray(data.values) ||
    typeof data.values !== 'object'
  )
    return;
  for (const [key, value] of Object.entries(data.values)) {
    if (!Object.hasOwn(spec.limits, key) || !Number.isFinite(value)) return;
    const { min, max, step } = spec.limits[key];
    const offset = (value - min) / step;
    if (value < min || value > max || Math.abs(Math.round(offset) - offset) > 1e-7) return;
  }
  return data;
}

export function startTuning(host, spec, tuning) {
  const slot = 'wing.tuning.' + spec.appId + '.' + spec.version + '.' + spec.versionCode;
  function read() {
    try {
      return validated(host.storage.getItem(slot), spec);
    } catch {
      return undefined;
    }
  }
  const current = read();
  if (current) Object.assign(tuning, current.values);
  // No network dependency on the critical path. Refuse stale responses even
  // when another open has finished writing while this request was in flight.
  return (async () => {
    const network = host.network?.request ? host.network : createPlayerNetwork(host.host);
    const { status, bytes } = await network.request(spec.url, { signal: host.signal });
    if (host.signal?.aborted || status !== 200 || !bytes.length || bytes.length > 8192 || bytes.some(b => b > 127))
      return false;
    const next = validated(String.fromCharCode(...bytes), spec);
    if (!next || next.revision <= Math.max(current?.revision ?? 0, read()?.revision ?? 0)) return false;
    host.storage.setItem(slot, JSON.stringify(next));
    return true;
  })().catch(() => false);
}
