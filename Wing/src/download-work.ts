// SPDX-License-Identifier: Apache-2.0
import { beginWork } from './WorkProgress';

// Keep native downloads streaming to disk. Only the initiating tab follows server-side packaging.
export function downloadWork() {
  const tab = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('');
  let sequence = 0;
  const originalLinks = new WeakMap<HTMLAnchorElement, string>();
  const active = new Map<string, ReturnType<typeof beginWork>>();
  function mark(event: MouseEvent) {
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[download]');
    if (
      !link ||
      event.defaultPrevented ||
      link.origin !== location.origin ||
      !/^\/api\/projects\/[^/]+\/export\/(?:[\w-]+\.zip|playable\.html)$/.test(link.pathname)
    )
      return;
    const original = originalLinks.get(link) ?? link.getAttribute('href');
    if (!original) return;
    originalLinks.set(link, original);
    const url = new URL(link.href);
    url.searchParams.set('wingWork', tab + '-' + ++sequence);
    link.href = url.href;
    window.setTimeout(() => {
      if (link.href === url.href) {
        link.setAttribute('href', original);
        originalLinks.delete(link);
      }
    }, 0);
  }
  document.addEventListener('click', mark, true);
  return {
    receive(id: string, label: string) {
      if (typeof id !== 'string' || !id.startsWith(tab + '-')) return;
      if (label) {
        if (!active.has(id)) active.set(id, beginWork(label));
      } else {
        active.get(id)?.finish();
        active.delete(id);
      }
    },
    dispose() {
      document.removeEventListener('click', mark, true);
      for (const work of active.values()) work.finish();
      active.clear();
    }
  };
}
