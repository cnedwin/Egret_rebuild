// SPDX-License-Identifier: Apache-2.0
import {createEngine} from '@egret/engine';
import {createPortableWorld3D,loadPortableGlb} from '@egret/native-world3d';
import {DT,WIDTH,HEIGHT} from './actors.mjs';
import {openDuel,duelControls} from './yard.mjs';
import {createDuelHud} from './portable-hud.mjs';

export async function openGame(host) {
  const engine = await createEngine({host});
  const scope = engine.createScope(), models = [];
  async function dispose() { try { scope.dispose(); } finally { await engine.dispose(); } }
  try {
    const game = await openDuel({
      async glb(name,firstPage) {
        const model = scope.use(await loadPortableGlb(host.assets,name.replace(/\.glb$/,'.egret-model'),{firstPage,streamGeometry:true}));
        models.push(model);
        return model;
      },
      bytes:name=>host.assets.readBytes(name)
    });
    scope.use({dispose:game.close});
    const hud = await createDuelHud(engine,scope,duelControls);
    const pages=[hud.page,...models.flatMap(model=>model.pages)];
    let previous;
    return {
      width:WIDTH,height:HEIGHT,pages,
      world3D:createPortableWorld3D(()=>({scene:game.scene,camera:game.camera}),
        {skinning:true,residentGeometry:true,streamGeometry:true}),
      input:game.input,pause:game.pause,resume:game.resume,
      capture(frame) {
        // The duel runs its original fixed-step rules. A repeated capture for
        // the same tick must not move a fighter or apply a hit a second time.
        if (previous!==undefined && previous!==frame) game.update(DT);
        previous=frame;
        const status=game.hudState();
        hud.update(status.heroHp,status.bladeHp,status.message);
        return engine.captureSharedFrame({width:WIDTH,height:HEIGHT,clearAlpha:0,outputAlpha:'premultiplied'});
      },
      async close() {
        const {tick,hero,enemy,encounter}=game.state();
        await dispose();
        const released=models.every(model=>model.geometries.every(g=>g.isDisposed) && model.textures.every(t=>t.isDisposed));
        return {releases:Number(released),duelReceipt:{tick,heroHp:hero.hp,bladeHp:enemy.hp,phase:encounter.phase,
          events:encounter.events,heroJoints:hero.joints,bladeJoints:enemy.joints,heroPose:hero.paletteHash,
          bladePose:enemy.paletteHash,pages:pages.length,released}};
      }
    };
  } catch (error) { await dispose(); throw error; }
}
