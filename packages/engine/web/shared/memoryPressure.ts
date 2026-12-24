// SPDX-License-Identifier: Apache-2.0
// What a page can tell of the memory of its device: how much there is, and that the system wants some back. A browser
// says neither how much a graphics device holds nor how much of it is free; nothing here is taken for either.

/** How badly the system wants memory back. */
export type MemoryPressureLevel = 'moderate' | 'critical';
/** What a Host answers: a pressure level, or `hidden` when its page went out of view. */
export type MemoryCall = MemoryPressureLevel | 'hidden';

/**
 * The memory of the device in GiB, as `navigator.deviceMemory` rounds it, or undefined where it is not told. A mini-game
 * or native adapter gives its platform's number under the same name.
 */
export function readDeviceMemory(): number | undefined {
  try {
    const memory = (globalThis.navigator as { readonly deviceMemory?: unknown } | undefined)?.deviceMemory;
    return typeof memory === 'number' && Number.isFinite(memory) && memory > 0 ? memory : undefined;
  } catch {
    return undefined;
  }
}

type Deliver = (level: MemoryPressureLevel) => void;
/** One function for the page, however many copies of the engine it loads, with what each copy delivers to. */
type Hub = Deliver & { readonly members: Set<Deliver> };
const key = Symbol.for('egret.engine.memoryPressure');
const slot = globalThis as { [key]?: unknown };
const listeners = new Set<Deliver>();

const tell = (to: Iterable<Deliver>, level: MemoryPressureLevel): void => {
  for (const deliver of [...to])
    try {
      deliver(level);
    } catch {
      /* One Host that fails says so itself, and keeps the call from no other. */
    }
};
const deliver: Deliver = level => tell(listeners, level);
function readHub(): Hub | undefined {
  const hub = slot[key];
  if (typeof hub !== 'function') return undefined;
  return (hub as { readonly members?: unknown }).members instanceof Set ? (hub as Hub) : undefined;
}
function join(): void {
  let hub = readHub();
  if (hub === undefined) {
    // What another script put there under this name stays its own.
    if (slot[key] !== undefined) return;
    const members = new Set<Deliver>();
    hub = Object.assign(
      (level: unknown): void => {
        if (level === 'moderate' || level === 'critical') tell(members, level);
      },
      { members }
    ) as Hub;
    Object.defineProperty(slot, key, { value: hub, configurable: true, enumerable: false, writable: true });
  }
  hub.members.add(deliver);
}
function leave(): void {
  const hub = readHub();
  hub?.members.delete(deliver);
  if (hub?.members.size === 0) delete slot[key];
}

/**
 * Tells every Host of the page that the system wants memory back, as a native player or a mini-game does when its
 * platform warns. `moderate` lets go of the textures no scene has drawn lately; `critical` also of the buffers and
 * targets kept for reuse, and stops preparing pictures ahead for ten seconds. Both make a Host keep less from then on.
 * What is drawn stays as it is. Another value does nothing.
 */
export function reportMemoryPressure(level: MemoryPressureLevel): void {
  if (level !== 'moderate' && level !== 'critical') return;
  const hub = readHub();
  if (hub !== undefined) hub(level);
  if (hub?.members.has(deliver) !== true) deliver(level);
}

/** Listens for a Host, from its start until it closes, for pressure and for its page going out of view. */
export class MemoryWatch {
  private readonly listener: Deliver;
  private readonly hidden: () => void;
  private page: Document | undefined;

  public constructor(
    private readonly surface: object,
    private readonly answer: (call: MemoryCall) => void
  ) {
    this.listener = level => answer(level);
    this.hidden = () => {
      if (this.page?.visibilityState === 'hidden') answer('hidden');
    };
  }
  public open(): void {
    if (listeners.has(this.listener)) return;
    listeners.add(this.listener);
    join();
    const page = (this.surface as { readonly ownerDocument?: Document | null }).ownerDocument;
    // A canvas of a worker has no page, and is never told that one is out of view.
    if (typeof page?.addEventListener !== 'function') return;
    this.page = page;
    page.addEventListener('visibilitychange', this.hidden);
  }
  public close(): void {
    this.page?.removeEventListener('visibilitychange', this.hidden);
    this.page = undefined;
    if (listeners.delete(this.listener) && listeners.size === 0) leave();
  }
}
/** The stronger of two calls a Host could not answer yet. */
export const strongerCall = (a: MemoryCall | undefined, b: MemoryCall): MemoryCall =>
  a === 'critical' || b === 'critical' ? 'critical' : a === 'moderate' || b === 'moderate' ? 'moderate' : 'hidden';
