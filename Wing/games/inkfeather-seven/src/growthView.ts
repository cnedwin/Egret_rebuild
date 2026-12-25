import { Object3D, mat4Compose, mergeGeometries3D, transformGeometry3D, createGeometry3D, createTorusGeometry3D, createUnlitMaterial3D, InstancedMesh3D, Mesh3D, Texture3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { CombatEvent } from './rules.ts';
import type { Run } from './state.ts';
import { makeFeather } from './world.ts';
import { slotField } from './slotField.ts';
import { mobilePresentation } from './stage.ts';
import { arenaQualityTier } from './arenaQuality.ts';
import { featherGlints } from './inkFlowers.ts';

function featherField(g: Play3DGame, w: WingContext<Play3DGame>, run: Run, c: Content) {
  const field = slotField(g, w, 'pickup-feather', () => makeFeather(g, w));
  const scope = w.scenes.scope;
  // A faint pool of light remains on the paper below each pickup, including on
  // low quality where the bloom pyramid is too small for such a tiny emitter.
  const side = 32, data = new Uint8Array(side*side*4);
  for (let y=0; y<side; y++) for(let x=0; x<side; x++) {
    const d = Math.hypot((x+.5)*2/side-1,(y+.5)*2/side-1);
    data.set([0,215,193,Math.round(218*Math.max(0,1-d*d)**2)],(y*side+x)*4);
  }
  const texture = scope.use(new Texture3D({width:side,height:side,data},{colorSpace:'srgb'}));
  const geometry = scope.use(createGeometry3D({positions:[-1,0,-1,1,0,-1,1,0,1,-1,0,1],
    indices:[0,2,1,0,3,2],uvs:[0,0,1,0,1,1,0,1]}));
  const material = scope.use(createUnlitMaterial3D({map:texture,side:'double',alphaMode:'blend',depthWrite:false,fog:false}));
  const pages:InstancedMesh3D[]=[];
  const pos=[0,.028,0], scale=[1,1,1], rotation=[0,0,0,1], capacity=256;
  scope.use({dispose(){ for(const page of pages) page.removeFromParent(); }});
  return {
    draw(time: number) {
      field.begin();
      let shown=0;
      const drawHalos = arenaQualityTier(g,c).id !== 'low';
      g.camera.node.updateViewMatrices();
      for (const f of run.feathers) {
        const phase = time * 2.8 + f.id * 1.37;
        const size = 1.12 + Math.min(.45, Math.log2(Math.max(1, f.value)) * .082);
        const dx = run.x - f.x, dz = run.z - f.z;
        const y = f.flying ? .26 + (1.15 + run.altitude) / (1 + Math.hypot(dx, dz) * .66) :
          .16 + .085 * Math.sin(phase);
        if (!field.visible(f.x, y, f.z, size)) continue;
        const yaw = f.flying ? Math.atan2(dx, dz) : time * .84 + f.id;
        field.place(f.id, f.x, y, f.z, 0, yaw, 0, size, size, 2.20);
        if (!drawHalos) continue;
        const batch=Math.floor(shown/capacity);
        if (!pages[batch]) {
          const light=new InstancedMesh3D(geometry,material,capacity);
          light.name='经验羽 · 地面余光';
          light.pickable=light.castShadow=light.receiveShadow=light.frustumCulled=false;
          pages.push(g.scene.addChild(light));
        }
        pos[0]=f.x; pos[2]=f.z;
        scale[0]=scale[2]=size*(f.flying ? .38 : .53);
        pages[batch].setTransformAt(shown++ % capacity,pos,rotation,scale);
      }
      field.finish();
      for (const [i,page] of pages.entries()) {
        page.count=Math.max(0,Math.min(capacity,shown-i*capacity));
        page.visible=page.count>0;
      }
    },
    metrics() { return { visibleFeathers: field.visibleCount, featherBatches: field.batches }; }
  };
}
export function growthView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, run: Run, hero: PlayThing3D) {
  const scope = w.scenes.scope;
  const feathers = featherField(g, w, run, c);
  const ring = scope.use(createTorusGeometry3D({ radius: .089, tube: .027, radialSegments: 6, tubularSegments: 24 }));
  // At phone size all rank notches share the ring's pigment. Bake them into
  // the ring once per rank instead of drawing up to fifteen separate toruses.
  const phoneRings: (typeof ring)[] = [];
  if (mobilePresentation()) {
    const smallRing = () => scope.use(createTorusGeometry3D({radius:.089, tube:.027, radialSegments:4, tubularSegments:16}));
    const base = smallRing();
    const pieces = [base];
    phoneRings.push(base);
    for (let i=0; i<c.weaponRanks.length-1; i++) {
      const angle = (i-1)*.48;
      const matrix = mat4Compose(new Float32Array(16), [.114*Math.sin(angle),.114*Math.cos(angle),.005],
        [0,0,0,1], [.10,.22,.12]);
      pieces.push(transformGeometry3D(smallRing(),matrix));
      phoneRings.push(scope.use(mergeGeometries3D(pieces)));
    }
  }
  const dark = scope.use(createUnlitMaterial3D({ color: 0x749b98 }));
  const bright = scope.use(createUnlitMaterial3D({ color: [.18, 1.48, 1.28], fog: false }));
  const ink = scope.use(createUnlitMaterial3D({ color: 0x102d2e }));
  // Imported models without the optional shoulder socket hide the built-in
  // skeleton. Keep the progression rings in hero space, outside that subtree.
  let loose: Object3D | undefined;
  scope.use({dispose(){loose?.removeFromParent();}});
  const nodes = c.wingNodes.map(row => {
    const mesh = new Mesh3D(ring, dark);
    mesh.name = row.id;
    mesh.pickable = mesh.receiveShadow = mesh.castShadow = false;
    const rim = new Mesh3D(ring, ink);
    rim.pickable = rim.receiveShadow = rim.castShadow = false;
    rim.setScale(1.16).setPosition(0, 0, -.012);
    mesh.addChild(rim);
    // Ranks II–IV engrave short strokes outside this aperture, so the five
    // empty centres remain readable even with all weapons mastered.
    const marks = Array.from({length:phoneRings.length ? 0 : c.weaponRanks.length-1}, (_, index) => {
      const mark = new Mesh3D(ring, bright);
      const angle = (index - 1) * .48;
      mark.setScale(.10, .22, .12).setPosition(.114*Math.sin(angle),.114*Math.cos(angle),.005);
      mark.pickable = mark.receiveShadow = mark.castShadow = false;
      mesh.addChild(mark);
      return mark;
    });
    return { mesh, rim, row, marks };
  });
  const localEye = [0, 0, 0], cameraAt = [0, 0, 0];
  const melody = c.rules.pickupMusic;
  const glints = featherGlints(g,w);
  const calm = () => w.settings.values.calm || g.reducedMotion;
  let clock = 0, note = 0, queued = 0, chordAt = 0, lastPickup = -10, lit = Object.keys(run.weapons).length;
  let ringShine = 0;
  function event(e: CombatEvent) {
    if (e.kind === 'inkCrystal') {
      ringShine = .55;
      glints.emit(run.x, 1.4 + run.altitude, run.z, calm() ? 2 : 8);
    }
    if (e.kind !== 'pickup')
      return;
    if (clock - lastPickup > melody.reset)
      note = 0;
    lastPickup = clock;
    if (!queued) chordAt=clock+melody.window;
    queued = Math.min(melody.chord.length, queued + 1);
  }
  function draw(dt: number, socket?: PlayThing3D['node']) {
    clock += dt;
    feathers.draw(clock);
    const ranks = Object.values(run.weapons), count = ranks.length;
    if (count > lit) {
      ringShine = .48;
      g.sfx.play('ringAwake', { volume: .72, pitch: 1 + .047 * count });
      glints.emit(run.x,1.65+run.altitude,run.z,calm()?2:8);
    }
    ringShine = Math.max(0, ringShine - dt);
    lit = count;
    const joint = socket ?? (hero.node.visible ? hero.node.getObjectByName('pinion-right') : undefined);
    if (!joint && !hero.node.visible) {
      loose ??= g.scene.addChild(new Object3D());
      loose.visible = hero.visible;
      const q = hero.node.quaternion;
      loose.setPosition(hero.x,hero.y,hero.z).setQuaternion(q[0],q[1],q[2],q[3]);
      loose.setScale(hero.scaleX,hero.scaleY,hero.scaleZ);
    } else if (loose) loose.visible = false;
    const anchor = joint ?? (hero.node.visible ? hero.node : loose!);
    cameraAt[0] = g.camera.x;
    cameraAt[1] = g.camera.y;
    cameraAt[2] = g.camera.z;
    anchor.worldToLocal(localEye, cameraAt);
    const distance = Math.hypot(...localEye) || 1;
    // Keep the emitter on the wing. Its projected aperture tips gently toward
    // the viewer, avoiding an edge-on line as the bird turns on the ground.
    const nx = .75 * localEye[0] / distance, ny = .76 + .75 * localEye[1] / distance, nz = .75 * localEye[2] / distance;
    const wq = Math.hypot(nx, ny, nz) + nz, q = Math.hypot(nx, ny, wq) || 1;
    for (let i = 0; i < nodes.length; i++) {
      const { mesh, rim, row, marks } = nodes[i];
      rim.visible = arenaQualityTier(g,c).id === 'high';
      if (mesh.parent !== anchor)
        anchor.addChild(mesh);
      // Moyu's plumes stand higher than Jiling's flat silver mantle, most where the white of the back falls over
      // the shoulder. Lift each aperture just clear of them, and hold the first one out from the spine.
      const moyu = c.characters[run.characterId].model === c.hero.model;
      const out = i / Math.max(1,nodes.length-1), inner = moyu ? (1-out)**2 : 0;
      const lip = moyu ? .06 + .10*inner + .05*out*out : .012;
      // The GLB shoulder points outwards in bind space. Unlike the kit's
      // swept wing, it gets its backwards sweep from the animated fold parent.
      if (socket) mesh.setPosition(row.x - .17, .14 + (row.y - 1.42) * 1.68 + lip, (row.z + .36) * .19 - .12);
      else mesh.setPosition(row.x + .08*inner - (joint?.position[0] ?? 0), row.y + lip - (joint?.position[1] ?? 0),
        row.z - .10*inner - (joint?.position[2] ?? 0));
      mesh.setQuaternion(-ny / q, nx / q, 0, wq / q);
      if (phoneRings.length) mesh.geometry = phoneRings[Math.max(0,(ranks[i] ?? 0)-1)];
      mesh.material = i < count ? bright : dark;
      for (let j=0;j<marks.length;j++) marks[j].visible = j+1 < (ranks[i] ?? 0);
      mesh.setScale((i<count?1.35:1) + (i === count - 1 ? ringShine * .72 : 0));
    }
    if (queued && clock >= chordAt) {
      const root=melody.ladder[note];
      for(let i=0;i<queued;i++) {
        g.sfx.play('featherChime',{volume:i===0 ? .43 : .16,pitch:2**((root+melody.chord[i])/12)});
      }
      note = (note+1)%melody.ladder.length;
      queued=0;
      glints.emit(run.x,.85+run.altitude,run.z,calm()?1:4);
    }
    glints.draw(dt);
  }
  return { event, draw, metrics: feathers.metrics };
}
