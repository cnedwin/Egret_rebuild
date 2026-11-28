// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';

// This file is shared unchanged by all three EGR2 native packagers.
export async function openGame(host) {
  const engine = await createEngine({host});
  const scope = engine.createScope();
  const square = scope.use(new Sprite());
  engine.stage.addChild(square);
  square.graphics.beginFill(0xf3a051).drawRect(0,0,16,16).endFill();
  let pointer, placed;
  return {
    width:160,height:120,pages:[],
    input(event) {
      if (event.type === 'down' && pointer === undefined) pointer = event.id;
      if (pointer !== event.id) return;
      if (event.type === 'down' || event.type === 'move') {
        placed = {x:Math.max(0,Math.min(144,event.x-8)),y:Math.max(0,Math.min(104,event.y-8))};
      } else { pointer = undefined; }
    },
    capture(tick) {
      square.x = placed?.x ?? tick%144;
      square.y = placed?.y ?? 40;
      return engine.captureSharedFrame({width:160,height:120,clearColor:0x121826,clearAlpha:1,outputAlpha:'opaque'});
    },
    async close() {
      try { scope.dispose(); } finally { await engine.dispose(); }
    }
  };
}
