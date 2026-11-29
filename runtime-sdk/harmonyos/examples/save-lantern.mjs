// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';

// Tap to light or extinguish the camp lantern. A fresh process restores the same room.
export async function openGame(host) {
  const key = '营地/灯笼';
  const litValue = '已点亮🏮';
  let lit = host.storage.getItem(key) === litValue;
  const engine = await createEngine({ host });
  const scope = engine.createScope();
  const lantern = scope.use(new Sprite());
  engine.stage.addChild(lantern);
  function paint() {
    lantern.graphics.clear().beginFill(lit ? 0xf3a051 : 0x566378).drawRect(64, 40, 32, 38).endFill();
  }
  paint();
  return {
    width: 160, height: 120, pages: [],
    input(event) {
      if (event.type !== 'down') return;
      if (lit) host.storage.removeItem(key);
      else host.storage.setItem(key, litValue);
      lit = !lit;
      paint();
    },
    capture() {
      return engine.captureSharedFrame({ width: 160, height: 120, clearColor: 0x121826, clearAlpha: 1, outputAlpha: 'opaque' });
    },
    async close() {
      try { scope.dispose(); } finally { await engine.dispose(); }
    }
  };
}
