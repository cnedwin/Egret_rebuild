// SPDX-License-Identifier: Apache-2.0
/**
 * Runs inside the page of a classic game, after `describeStage` has numbered what the stage shows. Tells which of those
 * objects a finger can press or drag now, and where.
 */
export function findPressable() {
  const nodes = window.__studyNodes ?? [],
    player = document.querySelector('.egret-player')?.['egret-player'],
    stage = player?.stage ?? player?.player?.stage,
    box = document.querySelector('.egret-player canvas')?.getBoundingClientRect();
  if (!stage || !box) return [];
  const { egret } = window,
    is = (object, name) => egret.is(object, name),
    listens = object =>
      // Every text field listens for presses itself, to follow the links in its words.
      (is(object, 'egret.TextField')
        ? object.$EventDispatcher?.[1]?.touchTap?.length > 1 || object.type === 'input'
        : ['touchTap', 'touchBegin', 'touchEnd'].some(name => object.hasEventListener(name))) ||
      ['eui.Button', 'eui.ItemRenderer'].some(name => is(object, name));
  /** Whether a press at a place of the stage reaches the object or a part of it. */
  const reaches = (object, { x, y }) => {
    if (!(x > 0 && y > 0 && x < stage.stageWidth && y < stage.stageHeight)) return false;
    let under = stage.$hitTest(x, y);
    while (under && under !== object) under = under.parent;
    return Boolean(under);
  };
  const found = [];
  for (const [n, object] of nodes.entries()) {
    if (!object.stage || object === stage || !(object.width > 0 && object.height > 0)) continue;
    const scrolls = ['eui.Scroller', 'egret.ScrollView'].some(name => is(object, name));
    if (!scrolls && !(object.touchEnabled && listens(object))) continue;
    const bounds = object.getBounds(undefined, false),
      at = [
        object.localToGlobal(object.width / 2, object.height / 2),
        object.localToGlobal(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      ].find(place => reaches(object, place));
    if (!at) continue;
    const longer = (own, seen) => (object.viewport?.[own] ?? 0) > object[seen] + 2;
    if (scrolls && !longer('contentHeight', 'height') && !longer('contentWidth', 'width')) continue;
    found.push({
      n,
      kind: scrolls ? 'drag' : 'tap',
      ...(is(object, 'egret.TextField') && object.type === 'input' && { kind: 'input' }),
      ...(scrolls && { by: longer('contentHeight', 'height') ? [0, -140] : [-140, 0] }),
      x: at.x,
      y: at.y
    });
  }
  return found;
}
