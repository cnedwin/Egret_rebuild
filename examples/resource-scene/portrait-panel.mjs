// SPDX-License-Identifier: Apache-2.0
import { Bitmap, Sprite } from '@egret/engine';
import { observeDisplay } from '@egret/engine/display';

// Give each selection its own scope. A later selection can reuse the parent without reviving a retired card.
export function createPortraitPanel(game, parent) {
  const { engine } = game;
  let current,
    closed = false;
  const unsubscribe = observeDisplay(parent, { disposed: dispose });
  function dispose() {
    if (closed) return;
    closed = true;
    unsubscribe();
    hide();
  }
  function hide() {
    const old = current;
    current = undefined;
    old?.dispose();
  }
  async function show(ref, text) {
    if (closed || parent.isDisposed) throw new Error('Portrait panel closed');
    const previous = current;
    const scope = engine.createScope();
    current = scope;
    const live = () => current === scope && !scope.signal.aborted && !parent.isDisposed;
    previous?.dispose();
    if (!live()) return { state: 'obsolete' };
    try {
      // Reserve both layers synchronously. Artwork that arrives last can never cover the caption.
      const card = scope.use(new Sprite());
      const art = new Sprite(),
        words = new Sprite();
      card.addChild(art);
      card.addChild(words);
      parent.addChild(card);
      if (!live()) return { state: 'obsolete' };
      async function image() {
        const lease = await engine.assets.acquire(ref, { signal: scope.signal });
        if (!live()) return lease.release();
        scope.use(lease);
        art.addChild(scope.use(new Bitmap(lease)));
      }
      async function caption() {
        const label = await game.createLabel({ text, scope });
        await label.ready;
        if (live()) words.addChild(label.display);
      }
      const [portrait, label] = await Promise.allSettled([image(), caption()]);
      if (!live()) return { state: 'obsolete' };
      const ready = portrait.status === 'fulfilled' && label.status === 'fulfilled';
      return { state: ready ? 'ready' : 'partial', image: portrait, label };
    } catch (cause) {
      if (current === scope) hide();
      throw cause;
    }
  }
  return { show, hide, dispose };
}
