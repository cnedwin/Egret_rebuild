import { createGpuParticles3D, Texture3D, type GpuParticles3D } from '@egret/3d';
import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';
import type { Game, Wing } from './data.ts';
import { arenaQualityTier } from './arenaQuality.ts';

/** At higher chains a round spatter opens into a split nib, then into a long
 * dry-brush petal. The pigment stays neutral so it reads against cyan attacks. */
function petal(tier: number) {
  const size = 48, data = new Uint8Array(size*size*4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u = (x+.5)/size*2-1, v = (y+.5)/size*2-1;
    const ridge = (.68-.11*tier) * (1.03-.38*v);
    const d = Math.hypot((u+.29*v*v)/ridge, v*1.02);
    const nib = Math.sin(15*u+3*v)*.08 + Math.sin(37*u+v)*.035*tier;
    const cut = tier>0 && v>.1 && Math.abs(u-v*.15)<.026*tier ? .27 : 1;
    const at = 4*(y*size+x);
    data[at]=data[at+1]=data[at+2]=255;
    data[at+3]=Math.round(255*Math.max(0,Math.min(1,(1-d+nib)*6))*cut);
  }
  return new Texture3D({width:size,height:size,data},{name:'ink petal '+tier,minFilter:'linear',magFilter:'linear'});
}

export function inkFlowers(g: Game, w: Wing, c: Content) {
  const scope = w.scenes.scope;
  const textures = c.rules.comboSounds.map((_,tier)=>scope.use(petal(tier)));
  const pools: GpuParticles3D[][] = textures.map(()=>[]);
  const fresh = new Set<GpuParticles3D>();
  const maxParticles = Math.max(...c.qualityTiers.map(row=>row.particles));
  let sounded = -1, lastSound = -1;
  return {
    bloom(e:CombatEvent, boss=false) {
      const tier = Math.max(0, Math.min(textures.length-1, e.comboTier ?? 0));
      sounded = Math.max(tier, sounded);
      const row = arenaQualityTier(g,c);
      const pool = pools[tier], calm = w.settings.values.calm || g.reducedMotion;
      let cloud=pool.find(item=>!item.visible);
      if (!cloud) {
        if (pool.length >= (calm ? 2 : row.id==='low' ? 3 : 5)) {
          if (!boss) return;
          cloud = pool[0];
        } else {
          cloud = scope.use(createGpuParticles3D({count:maxParticles,loop:false,duration:.04,
            lifetime:[.28,.52+.045*tier], speed:[1.85,4.6+tier*.43], direction:[0,.82,.57],spread:1.12,
            gravity:[0,-12,0],startSize:[.13,.38+tier*.05],endScale:.26,
            rotation:[0,Math.PI*2],spin:[-3,3],startColor:0x172026,endColor:0x414442,
            startOpacity:.94,endOpacity:.12,fadeIn:0,fadeOut:.35,map:textures[tier],seed:827+pool.length*31+tier,
            sorted:false,space:'local'}));
          cloud.name='Ink flower '+tier;
          cloud.castShadow=cloud.receiveShadow=cloud.pickable=false;
          g.scene.addChild(cloud);
          pool.push(cloud);
        }
      }
      cloud.setPosition(e.x,boss ? .90 : .40,e.z);
      cloud.setRotation(0,e.angle,0);
      cloud.setScale((boss ? 1.6 : 1)*(calm ? .64 : 1));
      cloud.restart();
      cloud.count = calm ? Math.min(5,row.particles) : row.particles;
      cloud.visible=true;
      fresh.add(cloud);
    },
    draw(dt:number, time:number) {
      for (const pool of pools) for (const cloud of pool) {
        if (!cloud.visible) continue;
        cloud.update(fresh.has(cloud) ? Math.min(dt,.045) : dt);
        if (cloud.isFinished) cloud.visible=false;
      }
      fresh.clear();
      if (sounded >= 0 && time-lastSound >= .06) {
        g.sfx.play(c.rules.comboSounds[sounded],{volume:.62});
        lastSound=time;
      }
      sounded=-1;
    }
  };
}

/** A handful of emissive, feather-shaped glints share each intake chord.
 * Emitters keep their world position while the swordsman runs on. */
export function featherGlints(g:Game,w:Wing) {
  const scope=w.scenes.scope, map=scope.use(petal(3));
  const pool:GpuParticles3D[]=[];
  return {
    emit(x:number,y:number,z:number,n:number) {
      let cloud=pool.find(item=>!item.visible);
      if(!cloud) {
        if(pool.length>=5) return;
        cloud=scope.use(createGpuParticles3D({count:8,loop:false,duration:.05,lifetime:[.12,.28],
          speed:[.6,2.15],direction:[0,1,.1],spread:.58,gravity:[0,-1,0],rotation:[-.6,.6],
          spin:[-.85,.85],startSize:[.07,.15],endScale:.22,startColor:0x65dcd1,endColor:0xc5fff6,
          startOpacity:.9,endOpacity:.05,fadeIn:0,fadeOut:.55,blending:'additive',map,seed:127+pool.length}));
        cloud.name='Feather glints'; cloud.castShadow=cloud.receiveShadow=cloud.pickable=false;
        g.scene.addChild(cloud); pool.push(cloud);
      }
      cloud.setPosition(x,y,z);cloud.restart();cloud.count=n;cloud.visible=true;
    },
    draw(dt:number) {
      for(const cloud of pool) if(cloud.visible) {
        cloud.update(dt);
        if(cloud.isFinished) cloud.visible=false;
      }
    }
  };
}
