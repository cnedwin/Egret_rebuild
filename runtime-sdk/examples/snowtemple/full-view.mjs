// SPDX-License-Identifier: Apache-2.0
import { Mesh3D, createBoxGeometry3D, createAmbientLight3D, createDirectionalLight3D, createHemisphereLight3D, createStandardMaterial3D } from '@egret/engine/world3d';
import { loadPortableGlb } from '@egret/native-world3d';
import { bodyParts } from './original/body.mjs';
import { createFigure, FALL_CONTACT, foePose, pose } from './original/figures.mjs';
import { BONES, YARD_BONES } from './original/rig.mjs';
import { equipment } from './original/equipment.mjs';
import { HERO } from './original/rules/tune.mjs';
import { paved } from './original/foley-terrain.mjs';
import { createPoseFoley } from './full-view-foley.mjs';
import { BARS, PLACES, ROUNDS, WALLS } from './original/rules/arena.mjs';
import { createActorStage, DT, poseLinChong, poseRate } from './actors.mjs';
import { readEquipment } from './read-equipment.mjs';
import { attackFootprints, attackOutline, compactScenery, obscuresSubject, rainSpearShape, readBakedScenery, shotCamera, snowCell } from './full-view-geometry.mjs';

const characters = ['hero', 'blade', 'bow', 'shield', 'lu'];
const equipmentNames = ['spear','spearEdge','sabre','sabreEdge','short','shortEdge','rattan','longbow','glaive','glaiveEdge'];
const landmarks = ['gate','gateRoof','temple','lion','stele','censer','pine','stack','lantern','rock'];

export async function createFullView(host, onFoley) {
  const {scene, camera} = createActorStage({defaultLights:false});
  const foley=createPoseFoley(onFoley,paved,FALL_CONTACT);
  scene.background = [0.012,0.017,0.034];
  scene.addChild(createHemisphereLight3D({color:0x8a9cbd,groundColor:0x292c42,intensity:0.32}));
  scene.addChild(createAmbientLight3D({intensity:0.055}));
  const moon=scene.addChild(createDirectionalLight3D({color:0xb6c8ec,intensity:0.82}));
  moon.setPosition(-17,29,-9).lookAt(0,0,0);
  camera.fov=36; camera.near=0.4; camera.far=125; camera.updateProjectionMatrix();
  const owned=[], models=[], figures=new Map(), marks=new Map(), gear={}, bodies={};
  const own = resource => { owned.push(resource); return resource; };
  const material = (color, options={}) => own(createStandardMaterial3D({color,roughness:0.87,...options}));
  const place = (shape, mat, x, y, z, sx=1, sy=sx, sz=sx, turn=0) =>
    scene.addChild(new Mesh3D(shape,mat)).setPosition(x,y,z).setScale(sx,sy,sz).setRotation(0,turn,0);
  function sweepActors() {
    for (const item of figures.values()) item.figure.dispose();
    for (const mesh of marks.values()) mesh.removeFromParent();
    figures.clear(); marks.clear();foley.reset();
  }
  function close() {
    sweepActors(); scene.removeChildren();
    for (const resource of owned.splice(0).reverse()) resource.dispose();
  }
  try {
    for (const [index, kind] of characters.entries()) {
      const model = own(await loadPortableGlb(host.assets,kind+'-low.egret-model',
        {firstPage:200+index*8,signal:host.signal,streamGeometry:true}));
      models.push(model);
      bodies[kind] = bodyParts(model.scene,kind==='hero'||kind==='lu'?BONES:YARD_BONES);
    }
    for (const name of equipmentNames) gear[name] = own(equipment(name,await readEquipment(host,name+'.bin')));
    const colorMat = material(0xffffff,{vertexColors:true});
    const snowMat = material(0x9aaec9,{vertexColors:true});
    const coalMat = material(0xffddad,{vertexColors:true,emissive:0xee6622,emissiveIntensity:0.7});
    function keepScenery(source) {
      try {
        const small = compactScenery(source);
        if (small !== source) source.dispose();
        return own(small);
      } catch(error) { source.dispose(); throw error; }
    }
    for (const name of ['yard-ground','yard-props','yard-coals']) {
      const geometry = keepScenery(readBakedScenery(await readEquipment(host,name+'.bin')));
      place(geometry,name==='yard-coals'?coalMat:name==='yard-ground'?snowMat:colorMat,0,0,0);
    }
    const objects={};
    for (const name of landmarks) objects[name]=keepScenery(equipment(name,await readEquipment(host,name+'.bin')));
    const cube=own(createBoxGeometry3D({width:1,height:1,depth:1}));
    const ring=own(attackOutline('disc')), snow=material(0x46576e), wood=material(0x694432), red=material(0x963d30);
    const gold=material(0xd8ac48,{emissive:0xd6a12e,emissiveIntensity:0.32});
    const blue=material(0x7ad9da,{emissive:0x52dddd,emissiveIntensity:0.5});
    const orange=material(0xff723e,{emissive:0xff5c18,emissiveIntensity:0.95,side:'double'});
    const warnMat=material(0xffc75e,{emissive:0xffc75e,emissiveIntensity:0.72,side:'double'});
    const dangerMat=material(0xff403b,{emissive:0xff403b,emissiveIntensity:0.80,side:'double'});
    const lampMat=material(0xffbd6f,{emissive:0xff972f,emissiveIntensity:1.3});
    const flakeMat=material(0x9caac0,{emissive:0x98aac6,emissiveIntensity:0.28,side:'double'});
    const flakes=own(snowCell()),cells=[];
    for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++)for(let y=0;y<=1;y++)
      cells.push({x,y,z,mesh:place(flakes,flakeMat,x*14,y*8,z*14)});
    function snowfall(x,z,t) {
      const dx=t*1.6,dz=t*0.5,dy=(-t*2.05)%8;
      const ox=Math.floor((x-dx)/14)*14+dx,oz=Math.floor((z-dz)/14)*14+dz;
      for(const c of cells)c.mesh.setPosition(ox+c.x*14,dy+c.y*8,oz+c.z*14);
    }
    const ice=material(0xc7e9ff,{emissive:0x78bcff,emissiveIntensity:0.95,side:'double'});
    const fallingSpear=own(rainSpearShape());
    const outlines=new Map([['disc',ring],['strip',own(attackOutline('strip'))]]);
    function outline(p) {
      if(p.kind!=='sector')return outlines.get(p.kind);
      if(!outlines.has(p.arc))outlines.set(p.arc,own(attackOutline('sector',p.arc)));
      return outlines.get(p.arc);
    }
    place(cube,snow,0,-0.7,-9,112,1,152);
    for(const [name,point] of [['gate',PLACES.gate],['gateRoof',PLACES.gate],['temple',PLACES.temple]])
      place(objects[name],colorMat,point.x,0,point.z);
    const doors=[-1,1].map(side=>place(cube,red,side*0.96,1.65,PLACES.gate.z,1.92,3.3,0.17));
    const bar=place(cube,orange,0,0.27,BARS.court.az,6,0.54,0.20);
    for(const wall of WALLS.slice(2)) {
      const dx=wall.bx-wall.ax, dz=wall.bz-wall.az;
      for(const y of [0.44,0.86]) place(cube,wood,(wall.ax+wall.bx)/2,y,(wall.az+wall.bz)/2,Math.hypot(dx,dz),0.12,0.12,-Math.atan2(dz,dx));
    }
    const pines = [], lions = [];
    for(const {kind,x,z,r} of ROUNDS) if(objects[kind]) {
      const scale=kind==='stack'?r:kind==='lion'?0.9:kind==='rock'?r*0.95:1;
      const obj=place(objects[kind],colorMat,x,0,z,scale,kind==='pine'?1.1:scale,scale,kind==='stack'?x*3:0);
      if (kind==='pine') pines.push(obj);
      if (kind==='lion') {
        const pos=obj.geometry.getAttribute('position');let radius=0,top=0;
        for(let i=0;i<pos.count;i++) {
          const j=i*pos.itemSize;
          radius=Math.max(radius,Math.hypot(pos.data[j],pos.data[j+2])*scale);
          top=Math.max(top,pos.data[j+1]*scale);
        }
        lions.push({mesh:obj,x,z,radius,top});
      }
      if (kind==='lantern') place(cube,lampMat,x,1.29,z,0.26,0.30,0.26);
    }
    for(let i=0;i<18;i++) {
      const x=(i%2?1:-1)*(12+((i*17)%7)), z=41-i*4.9, s=1.05+(i%3)*0.21;
      pines.push(place(objects.pine,colorMat,x,-0.2,z,s,s*1.13,s,i*1.41));
    }
    let rainStarted, rainGroup;
    let previousGame, cameraX=0,cameraZ=PLACES.start.z, zoom=1;
    function actor(id, entity, kind, game, events, advanced) {
      let item=figures.get(id);
      if(!item) {
        const figure=createFigure(kind,gear,'low',bodies[kind]);
        scene.addChild(figure.root);
        item={figure,x:entity.x,z:entity.z,travel:0};
        figures.set(id,item);
      }
      const f=item.figure;
      item.travel+=Math.hypot(entity.x-item.x,entity.z-item.z); item.x=entity.x;item.z=entity.z;
      if(kind==='hero') {
        const target=poseLinChong(f,game,item.travel,true);
        foley.hero(f,target,game,advanced);
        return;
      }
      const [target, rate]=foePose(entity,game.time,item.travel,f.gait,DT);
      const sink=entity.state==='dead'?Math.min(1.45,Math.max(0,entity.t-2.6)*0.5):0;
      f.root.setPosition(entity.x,-sink,entity.z).setRotation(0,entity.face,0);
      if(entity.elite) f.root.setScale(1.12,1.12,1.12);
      pose(f,target,poseRate(entity,rate,true),DT);
      foley.foe(f,entity,advanced);
      if(events.some(e=>e.type==='hit'&&e.id===entity.id)) f.flash=1;
      f.flash=Math.max(0,f.flash-DT*7);
      const [r,g,b]=f.look.fill;
      f.tintBody(r+f.flash,g+f.flash*0.9,b+f.flash*0.8);
    }
    function update(game, events=[]) {
      const advanced=game===previousGame;
      if(!advanced) {
        sweepActors(); cameraX=game?.hero.x??0;cameraZ=game?.hero.z??PLACES.court.z;
        zoom=1;previousGame=game;rainGroup=null;rainStarted=0;
      }
      if(!game) {
        for(const lion of lions)lion.mesh.visible=true;
        camera.setPosition(7,4.8,-23).lookAt(0,2,-36);snowfall(0,-30,0);
        return;
      }
      let tx=game.hero.x, tz=game.hero.z-1.45, want=game.stage==='yard'?1.06:1;
      if(game.stage==='boss'&&game.boss.state!=='dead') {
        const dx=game.boss.x-tx,dz=game.boss.z-game.hero.z,d=Math.hypot(dx,dz)||1;
        const pull=Math.min(3.2,d*0.3);tx+=dx/d*pull;tz+=dz/d*pull;
        want=1.025+Math.min(0.26,d*0.014);
      }
      cameraX+=(tx-cameraX)*0.095;cameraZ+=(tz-cameraZ)*0.095;zoom+=(want-zoom)*0.036;
      // Keep the actor legible on the phone while preserving the northern look-ahead.
      const follow={eye:[cameraX,11.8*zoom,cameraZ+10*zoom],look:[cameraX,0.9,cameraZ]};
      const cue=game.cine>0?(game.stage==='road'?'open':game.stage==='done'?'end':game.boss.phase===2?'rage':'meet'):null;
      const duration={open:3.2,meet:5.2,rage:2.6,end:6}[cue]??1;
      const shot=shotCamera(cue,1-game.cine/duration,game.hero,game.boss,follow);
      camera.setPosition(...shot.eye).lookAt(...shot.look);
      snowfall(game.hero.x,game.hero.z,game.time);
      const speaker=cue==='meet'||cue==='rage'?game.boss:game.hero;
      for(const lion of lions)lion.mesh.visible=!obscuresSubject(lion,speaker,shot.eye);
      // Foreground trees nearest the camera can hide the playable character on the narrow road.
      for(const pine of pines) pine.visible=!(Math.abs(pine.position[0]-game.hero.x)<3.5 && pine.position[2]>game.hero.z && pine.position[2]<game.hero.z+8);
      for(const door of doors) door.visible=game.bars.gate;
      bar.visible=game.bars.court;
      actor('hero',game.hero,'hero',game,events,advanced);
      const live=new Set(['hero']), activeMarks=new Set();
      function mark(key,shape,mat,x,y,z,sx,sy,sz,turn=0) {
        activeMarks.add(key);
        let m=marks.get(key);if(!m){m=scene.addChild(new Mesh3D(shape,mat));marks.set(key,m);}
        m.geometry=shape;m.material=mat;
        m.setPosition(x,y,z).setScale(sx,sy,sz).setRotation(0,turn,0);
        return m;
      }
      for(const f of game.foes) {
        if(f===game.boss&&!['gate','boss','done'].includes(game.stage))continue;
        if(f.state==='dead'&&f.t>5.5)continue;
        live.add(f.id);actor(f.id,f,f.kind,game,events,advanced);
        for(const [i,p] of attackFootprints(f,HERO.radius).entries()) {
          const geometry=outline(p),mat=p.hard?dangerMat:warnMat;
          const key='warn'+f.id+'-'+i;
          mark(key,geometry,mat,p.x,0.11,p.z,p.width??p.radius,1,p.length??p.radius,p.yaw);
          // The perimeter stays at the real collision range. A second edge grows to impact.
          const k=0.12+0.88*p.progress;
          if(k<0.98)mark(key+'-time',geometry,mat,p.x,0.115,p.z,
            p.kind==='strip'?p.width:p.radius*k,1,(p.length??p.radius)*k,p.yaw);
        }
      }
      for(const [id,item] of figures)if(!live.has(id)){item.figure.dispose();figures.delete(id);}
      for(const s of game.shots)mark('shot'+s.id,cube,s.from==='foe'?orange:blue,s.x,1.12,s.z,0.07,0.07,0.78,s.face);
      if(game.hero.state==='rain' && game.spears!==rainGroup) {
        rainGroup=game.spears;rainStarted=game.time-game.hero.t;
      }
      if(rainGroup) {
        const elapsed=game.time-rainStarted;
        for(const [i,spear] of rainGroup.entries()) {
          const before=spear.at-elapsed,remain=Math.min(1,(before+0.9)/0.34);
          if(before>0.28 || remain<=0)continue;
          const lift=before>0?before*46:-0.15, dx=Math.sin(spear.turn)*spear.lean, dz=Math.cos(spear.turn)*spear.lean;
          mark('spear'+i,fallingSpear,ice,spear.x+dx*lift,lift,spear.z+dz*lift,remain,remain,remain)
            .setRotation(Math.atan(dz),0,-Math.atan(dx));
          if(before<=0 && before>-0.16) {
            const r=0.27-before*5;mark('spear-hit'+i,ring,ice,spear.x,0.10,spear.z,r,1,r);
          }
        }
        if(elapsed>HERO.rain.time+0.9)rainGroup=null;
      }
      for(const fire of game.fires)mark('fire'+fire.id,ring,fire.harm==='hero'?dangerMat:orange,fire.x,0.09,fire.z,fire.r,1,fire.r);
      for(const d of game.drops)if(!d.taken)mark('drop'+d.id,cube,d.kind==='salve'||d.kind==='tonic'?blue:gold,d.x,0.27,d.z,0.23,0.32,0.23,game.time);
      for(const [id,m] of marks)if(!activeMarks.has(id)){m.removeFromParent();marks.delete(id);}
    }
    update(null);
    return {scene,camera,pages:models.flatMap(m=>m.pages),update,close};
  } catch(error) {close();throw error;}
}
