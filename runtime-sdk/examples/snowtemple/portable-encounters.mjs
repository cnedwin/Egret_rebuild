// SPDX-License-Identifier: Apache-2.0
import {createEngine} from '@egret/engine';
import {createPortableWorld3D,loadPortableGlb} from '@egret/native-world3d';
import {controls,openScene} from './profile.mjs';
import {WIDTH,HEIGHT,DT} from './actors.mjs';
import {equipment} from './original/equipment.mjs';
import {readEquipment} from './read-equipment.mjs';
import {createDuelHud} from './portable-hud.mjs';
import {openYardSave} from './yard-save.mjs';

// Display the same choice IDs as the original rules using the packaged ASCII atlas.
const lessonNames = {
  fiveStars:'Five stars',piercing:'Piercing stars',parryWine:'Parry wine',parryBreath:'Parry breath',
  slipBreak:'Opening',fireCut:'Fire cut',denseRain:'Dense rain',ram:'Ram',sharp:'Sharpen',keen:'Keen'
};
const shieldWeapons = ['short','shortEdge','rattan'];
const role = file => file.slice(0,file.indexOf('-low'));

export async function openGame(host) {
  const engine = await createEngine({host}), scope=engine.createScope();
  const models = new Map();
  let game, hud, world3D, pages, shieldLoads=0, shieldReleases=0, retiredEquipment=0, previous;
  function publishPages() {
    pages=Object.freeze([hud.page,...Array.from(models.values()).flatMap(model=>model.pages)]);
  }
  function readModel(name,firstPage,signal) {
    return loadPortableGlb(host.assets,name.replace(/\.glb$/,'.egret-model'),{firstPage,signal,streamGeometry:true});
  }
  const shield = {
    weapons:shieldWeapons,
    async load(signal) {
      const model=await readModel('shield-low.glb',224,signal);
      const gear={};
      let published=false,disposed=false;
      function dispose() {
        if (disposed) return;
        disposed=true;
        if (published) {
          models.delete('shield');
          publishPages();
          world3D.trimResidentGeometry();
          shieldReleases++;
        }
        for (const g of Object.values(gear)) g.dispose();
        if (published) retiredEquipment+=Object.values(gear).filter(g=>g.isDisposed).length;
        model.dispose();
      }
      try {
        for (const name of shieldWeapons) {
          const bytes=await readEquipment({assets:host.assets,signal},name+'.bin');
          if (signal.aborted) throw signal.reason;
          gear[name]=equipment(name,bytes);
        }
        return {model,gear,dispose,publish() {
          if (signal.aborted) throw signal.reason;
          models.set('shield',model);
          published=true; shieldLoads++;
          publishPages();
        }};
      } catch (error) { dispose(); throw error; }
    }
  };
  function checkpoint() {
    return {...game.checkpoint(),activeRoles:[...models.keys()],shieldLoads,shieldReleases,retiredEquipment};
  }
  async function dispose() {
    try {
      game?.close();
      await game?.settle();
    } finally {
      try { scope.dispose(); } finally { await engine.dispose(); }
    }
  }
  try {
    hud=await createDuelHud(engine,scope,controls,'Foe');
    const yardSave = await openYardSave(host);
    game=await openScene({shield, yardSave, async glb(file,slot) {
      const model=scope.use(await readModel(file,slot,host.signal));
      models.set(role(file),model);
      return model;
    },bytes:file=>readEquipment(host,file)});

    world3D=createPortableWorld3D(()=>({scene:game.scene,camera:game.camera}),{skinning:true,residentGeometry:true,streamGeometry:true});
    publishPages();
    return {width:WIDTH,height:HEIGHT,pages,currentPages:()=>pages,world3D,checkpoint,
      input:game.input,pause:game.pause,resume:game.resume,
      capture(frame) {
        if (previous!==undefined && previous!==frame) game.update(DT);
        previous=frame;
        const s=game.checkpoint();
        hud.update(s.heroHp,s.enemyHp,s.message,s.choices?.map(id=>lessonNames[id])??[],s.party===1 ? lessonNames[s.lesson] : undefined,s.awaitingCommand);
        return engine.captureSharedFrame({width:WIDTH,height:HEIGHT,clearAlpha:0,outputAlpha:'premultiplied'});
      },
      async close() {
        const state=game.state(),lastRound=game.lastRound,ownership=checkpoint(),count=pages.length;
        await dispose();
        const released=[...models.values()].every(m=>m.geometries.every(g=>g.isDisposed)&&m.textures.every(t=>t.isDisposed));
        return {releases:Number(released),encounterReceipt:{state,lastRound,ownership,pages:count,released,shieldReleases,retiredEquipment}};
      }
    };
  } catch(error) { await dispose(); throw error; }
}
