// Byte length and FNV-1a of the source PNGs. A slot name or image size
// alone cannot distinguish an edited illustration from the bundled print.
export const originals: Record<string, readonly [number, number]> = {
  'actor-keeper': [277717, 0x672e98],
  'actor-smith': [250684, 0xfaa1eb5f],
  'actor-mason': [272381, 0x443b556f],
  'actor-boatman': [309023, 0xccc08023],
  'tile-fire': [32236, 0x5ee33761],
};

export async function originalPrint(id: string, url: string, signal?: Lifetime,
                                    controller?: AbortController): Promise<boolean> {
  if (typeof AbortController === 'undefined' || !url || !Object.hasOwn(originals,id) || signal?.aborted ||
      /\.json(?:[?#]|$)/i.test(url)) return false;
  const [length, expected] = originals[id];
  const request = controller ?? new AbortController();
  const stop = () => request.abort();
  signal?.addEventListener('abort', stop);
  try {
    const response = await fetch(url, {cache:'no-cache', signal:request.signal});
    if (!response.ok) return false;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (request.signal.aborted || bytes.length !== length) return false;
    let hash = 2166136261;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
    return (hash >>> 0) === expected;
  } catch {
    // Unreadable or cross-origin bytes leave the native Wing art untouched.
    return false;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

// Wing can pass an engine cancellation signal. Only a native signal belongs in fetch.
type Lifetime = {
  readonly aborted: boolean;
  addEventListener(type: 'abort', stop: () => void): void;
  removeEventListener(type: 'abort', stop: () => void): void;
};

/** One lookup per mounted print. A same-URL remount can also change its bytes. */
export function printGate(id: string, signal?: Lifetime) {
  let current: string | undefined;
  let pending: AbortController | undefined;
  let confirmed = false;
  return (url: string, replaced = false) => {
    if (signal?.aborted) return false;
    if (url !== current || replaced) {
      current = url;
      confirmed = false;
      pending?.abort();
      if (!url || typeof AbortController === 'undefined') return false;
      const request = pending = new AbortController();
      void originalPrint(id, url, signal, request).then(ok => {
        if (request === pending) {
          pending = undefined;
          confirmed = ok && !request.signal.aborted;
        }
      });
    }
    return confirmed;
  };
}
