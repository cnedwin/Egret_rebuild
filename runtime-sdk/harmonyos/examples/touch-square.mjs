// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';

export async function openGame(host) {
  const width = 320, height = 192;
  const engine = await createEngine({ host });
  const scope = engine.createScope();
  const marker = new Sprite();
  scope.use(marker);
  marker.graphics.beginFill(0x99df80).drawRect(-12, -12, 24, 24).endFill();
  marker.x = width / 2;
  marker.y = height / 2;
  engine.stage.addChild(marker);
  let pointerId;
  return {
    width, height, pages: [],
    input({ type, id, x, y }) {
      if (type === 'down' && pointerId === undefined) pointerId = id;
      if (pointerId !== id) return;
      if (type === 'down' || type === 'move') {
        marker.x = Math.max(12, Math.min(width - 12, x));
        marker.y = Math.max(12, Math.min(height - 12, y));
      }
      if (type === 'up' || type === 'cancel') pointerId = undefined;
    },
    capture() {
      return engine.captureSharedFrame({ width, height, clearColor: 0x28384b, clearAlpha: 1, outputAlpha: 'opaque' });
    },
    async close() { try { scope.dispose(); } finally { await engine.dispose(); } return { releases: 0 }; }
  };
}
