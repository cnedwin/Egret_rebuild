// SPDX-License-Identifier: Apache-2.0
import {createEngine, Sprite} from '@egret/engine';
import {readExampleLevel} from '../asset-example.mjs';

export async function openGame(host) {
  const {level,receipt}=await readExampleLevel(host.assets);
  const engine=await createEngine({host});
  const scope=engine.createScope();
  const square=scope.use(new Sprite());
  square.graphics.beginFill(level.color).drawRect(0,0,16,16).endFill();
  engine.stage.addChild(square);
  return {
    width:160,height:120,pages:[],
    capture(tick) {
      square.x=(level.x+tick)%144; square.y=40;
      return engine.captureSharedFrame({width:160,height:120,clearColor:0x121826,clearAlpha:1,outputAlpha:'opaque'});
    },
    async close() {
      try {scope.dispose();} finally {await engine.dispose();}
      return {assetReceipt:receipt};
    }
  };
}
