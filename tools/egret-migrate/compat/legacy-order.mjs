// SPDX-License-Identifier: Apache-2.0
// Egret 5.4.1 sorts the child list before drawing. Egret 7.6 can draw and pick in that
// order without touching the tree. Keep the committed indices available to classic callers.
export function createLegacyOrder(sdk, game, onBeforeDraw) {
  const native = ['setSortableChildren', 'setZIndex', 'getZIndex', 'getDrawOrder'].every(
    key => typeof sdk[key] === 'function'
  );
  const base = sdk.DisplayObjectContainer.prototype;
  const depths = new WeakMap(),
    enabled = new WeakSet(),
    dirty = new WeakSet();
  const pending = new Set(),
    queued = new WeakMap(),
    projected = new WeakMap(),
    original = new WeakMap();
  let tick;

  // Writes before attachment do not dirty a future parent. Keep detached panels collectable.
  function schedule(parent) {
    if (!enabled.has(parent) || !dirty.has(parent) || queued.has(parent) || game.scope.signal.aborted) return;
    const ref = new WeakRef(parent);
    pending.add(ref);
    queued.set(parent, ref);
    if (!onBeforeDraw && !tick) tick = game.engine.clock.onTick(game.scope, () => flush(game.stage));
  }

  function flush(root) {
    // A game's sortChildren override can change depth again. Leave new work for the next draw.
    if (!pending.size && !tick) return;
    for (const ref of [...pending]) {
      if (!pending.has(ref)) continue;
      const parent = ref.deref();
      if (!parent || parent.isDisposed || !enabled.has(parent)) {
        pending.delete(ref);
        if (parent) queued.delete(parent);
        continue;
      }
      let node = parent;
      while (node && node !== root && node.visible && node.alpha > 0) node = node.parent;
      if (node === root) {
        pending.delete(ref);
        queued.delete(parent);
        parent.sortChildren();
      }
    }
    if (tick && !pending.size) {
      tick.dispose();
      tick = undefined;
    }
  }
  onBeforeDraw?.(() => flush(game.stage));

  function list(parent) {
    let rows = projected.get(parent);
    if (rows && parent.isDisposed) return;
    if (rows && rows.length !== parent.numChildren) {
      // A raw engine node may have been disposed outside the classic wrappers.
      rows = Array.from(sdk.getDrawOrder(parent));
      rank(rows);
      projected.set(parent, rows);
    }
    return rows;
  }

  function rank(rows, start = 0) {
    for (let i = start; i < rows.length; i++) {
      const node = rows[i];
      const depth = sdk.getZIndex(node);
      if (!original.has(node)) original.set(node, depth);
      if (depth !== i) sdk.setZIndex(node, i);
    }
  }

  function restore(node) {
    if (!original.has(node)) return;
    if (!node.isDisposed) sdk.setZIndex(node, original.get(node));
    original.delete(node);
  }

  function sort(parent) {
    dirty.delete(parent);
    pending.delete(queued.get(parent));
    queued.delete(parent);
    if (parent.numChildren < 2) return;
    const current = list(parent);
    const at = i => (current ? current[i] : base.getChildAt.call(parent, i));
    const depth = node => depths.get(node) ?? 0;
    let i = 1;
    while (i < parent.numChildren && depth(at(i - 1)) <= depth(at(i))) i++;
    if (i === parent.numChildren) return;
    const rows = Array.from({ length: parent.numChildren }, (_, i) => at(i));
    rows.sort((a, b) => depth(a) - depth(b));
    if (native) {
      // Ties retain the *last* committed classic order, not the engine's original insertion order.
      sdk.setSortableChildren(parent, true);
      rank(rows);
      projected.set(parent, rows);
    } else {
      // Older hosts only offer individual index edits. Never detach nodes to reorder them.
      for (let left = 0, right = rows.length - 1; left < right; ) {
        if (base.getChildAt.call(parent, left) === rows[left]) left++;
        else if (base.getChildAt.call(parent, right) === rows[right]) right--;
        else if (base.getChildAt.call(parent, left) === rows[right])
          base.setChildIndex.call(parent, rows[right], right--);
        else base.setChildIndex.call(parent, rows[left], left++);
      }
    }
  }

  function remove(parent, child) {
    const rows = projected.get(parent);
    if (!rows || parent.isDisposed) return;
    const at = rows.indexOf(child);
    if (at < 0) return;
    rows.splice(at, 1);
    restore(child);
    rank(rows, at);
  }

  return {
    flush,
    list,
    sort,
    remove,
    enabled: node => enabled.has(node),
    depth: node => depths.get(node) ?? 0,
    setDepth(node, value) {
      const depth = Number(value);
      if (!Number.isFinite(depth)) throw new RangeError('zIndex must be finite.');
      depths.set(node, depth);
      if (node.parent) {
        dirty.add(node.parent);
        schedule(node.parent);
      }
    },
    enable(parent, value) {
      if (value) {
        enabled.add(parent);
        schedule(parent);
      } else enabled.delete(parent);
    },
    insert(parent, child, oldParent, index) {
      if (oldParent && oldParent !== parent) remove(oldParent, child);
      const rows = projected.get(parent);
      if (!rows) return;
      const old = parent === oldParent ? rows.indexOf(child) : -1;
      if (old !== -1) rows.splice(old, 1);
      const at = Math.min(index ?? rows.length, rows.length);
      rows.splice(at, 0, child);
      rank(rows, old === -1 ? at : Math.min(old, at));
    },
    swap(parent, a, b) {
      const rows = list(parent);
      if (!rows) return;
      const first = rows.indexOf(a),
        second = rows.indexOf(b);
      rows[first] = b;
      rows[second] = a;
      sdk.setZIndex(a, second);
      sdk.setZIndex(b, first);
    },
    clear(parent) {
      const rows = projected.get(parent);
      if (rows) {
        projected.delete(parent);
        sdk.setSortableChildren(parent, false);
        for (const node of rows) restore(node);
      }
    }
  };
}
