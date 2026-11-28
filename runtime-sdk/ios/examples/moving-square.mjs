// SPDX-License-Identifier: Apache-2.0
import {createEngine, Sprite} from '@egret/engine';

// A customer entry with its own aspect ratio and no atlas assets.
export async function openGame(host) {
  let pointer, placed;
  const saved = host.storage.getItem('square-position');
  if (saved !== null) {
    try {
      const point = JSON.parse(saved);
      if (Number.isFinite(point.x) && Number.isFinite(point.y) &&
          point.x >= 0 && point.x <= 144 && point.y >= 0 && point.y <= 104) placed = point;
    } catch { /* A malformed older save leaves the default scene intact. */ }
  }
  // Read the optional prior progress before creating any engine-owned resources.
  const engine = await createEngine({host});
  const scope = engine.createScope();
  const square = scope.use(new Sprite());
  engine.stage.addChild(square);
  square.graphics.beginFill(0xfa913c).drawRect(0,0,16,16).endFill();
  return {
    width: 160,
    height: 120,
    pages: [],
    input(event) {
      if (event.type==='down' && pointer===undefined) pointer=event.id;
      if (event.id!==pointer) return;
      if (event.type==='down' || event.type==='move') {
        placed={x: Math.max(0,Math.min(144,event.x-8)),y:Math.max(0,Math.min(104,event.y-8))};
      } else {
        pointer=undefined;
        if (event.type==='up' && placed) host.storage.setItem('square-position',JSON.stringify(placed));
      }
    },
    capture(tick) {
      square.x = placed?.x ?? tick % 144;
      square.y = placed?.y ?? 40;
      return engine.captureSharedFrame({width:160,height:120,clearColor:0x121826,clearAlpha:1,outputAlpha:'opaque'});
    },
    async close() {
      try { scope.dispose(); } finally { await engine.dispose(); }
    }
  };
}
