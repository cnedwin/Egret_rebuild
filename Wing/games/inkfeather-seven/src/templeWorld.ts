import { Mesh3D, Texture3D, createGeometry3D, createHeightField3D, createTerrain3D, createStandardMaterial3D, createUnlitMaterial3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Island } from './content.ts';
import { worldLook, type ModelKind } from './kit/model3d.ts';
import { gateStone, gallery, bellPavilion, brokenSteps, templeBase } from './templeModels.ts';
import { crossesWall } from './navigation.ts';
import type { Point } from './state.ts';
import type { Material3D } from '@egret/3d';
import { groundWash } from './landPigment.ts';
import { terrainPaper, loadPaintedPaper } from './terrainPaper.ts';
import { artUrl, groundWashUrl, headlandsUrl } from './data.ts';
import { paintRidges, bankMist, paintGroundStrokes } from './shorePainting.ts';

type Wing = WingContext<Play3DGame>;

function paving(game: Play3DGame, map: Island, grain: Texture3D) {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [];
  const pathSegments = map.routes.flatMap(route => route.points.map((a, i) => {
    const b = route.points[(i + 1) % route.points.length], dx = b.x - a.x, dz = b.z - a.z;
    return { a, dx, dz, len: dx * dx + dz * dz };
  }));
  const court = map.landmarks.find(p => p.scenery === 'upper-court');
  const gate = map.landmarks.find(p => p.scenery === 'temple-gate');
  const flags = (x: number, z: number) => {
    if (court && Math.abs(x - court.x) < 8.3 && Math.abs(z - court.z) < 4.5) return 1;
    if (gate && Math.abs(x - gate.x) < 5.3 && Math.abs(z - gate.z) < 3.7) return 1;
    let nearest = Infinity;
    for (const { a, dx, dz, len } of pathSegments) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len));
      nearest = Math.min(nearest, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }
    return Math.max(0, Math.min(1, (3.0 - nearest) * .90));
  };
  let seed = 381207;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  function stone(poly: number[][], light: number, height: number) {
    for (let j = 1; j < poly.length - 1; j++) for (const [x, z] of [poly[0], poly[j], poly[j + 1]]) {
      positions.push(x, height, z);
      colors.push(light * .98, light, light * 1.01);
      uvs.push(x * .36, z * .36);
    }
  }
  for (let row = -26; row <= 26; row++) {
    const z = row * .82;
    for (let col = -16; col <= 16; col++) {
      const x = (col + (row % 2) * .5) * 1.77, amount = flags(x, z);
      if (amount <= 0 || random() > amount) continue;
      const l = x - .85 + .10 * random(), r = x + .84 - .08 * random(), n = z - .385 + .035 * random(), s = z + .385;
      const snowBank = .5 + .5 * Math.sin(x * .24 + .33 * z + Math.sin(z * .38));
      const v = .115 + .15 * random() + .25 * snowBank ** 2;
      const notch = .08 + .16 * random();
      stone([[l + .05, n], [r - .10, n - .01], [r, n + .12], [r - .025, s - notch], [r - notch, s], [l + .08, s], [l, s - .12]], v, -.013);
      // Snowdrifts gather on the leeward rims, exposing chisel marks underneath.
      if (random() < .78) {
        const fraction = .15 + .8 * random(), a = l + (r - l) * fraction;
        stone([[l + .04, n + .035], [a, n + .03], [a - .11, n + .13], [l + .26, n + .095 + random() * .24], [l + .07, n + .24]], .55 + .18 * random(), -.009);
      }
      if (random() < .44) stone([[r - .12, s - .08], [r - .30, s - .14], [r - .47, s - .27], [r - .29, s - .17]], v * .49, -.007);
    }
  }
  const geometry = createGeometry3D({ positions, colors, uvs });
  const material = createUnlitMaterial3D({ vertexColors: true, map: grain, side: 'double' });
  const mesh = new Mesh3D(geometry, material);
  mesh.name = '古寺 · 雪中双道青灰条石'; mesh.castShadow = false; mesh.pickable = false; game.scene.addChild(mesh);
  return () => { mesh.removeFromParent(); geometry.dispose(); material.dispose(); };
}

export function makeTemple(game: Play3DGame, wing: Wing, map: Island) {
  const rx = map.halfWidth, rz = map.halfDepth;
  game.look({
    background: 0xf0ede8, sky: 0xf4f1eb, ground: 0x858682, light: .65,
    sun: 0xf9f7f2, sunIntensity: .72, sunFrom: [-.88,.62,.40], fog: .0095
  });
  worldLook(game, { bloom: .082, occlusion: .25, vignette: .056, saturation: .68, contrast: 1.10, exposure: 1.0 });
  // The playable stone court meets the heightfield at the foot plane. Beyond
  // its six collision footprints are sheer island edges, then snowy sawtooth crags.
  const field = createHeightField3D({
    columns: 161, rows: 145, width: rx * 2 + 88, depth: rz * 2 + 86, sample: (x, z) => {
      const outside = Math.max(Math.abs(x) - rx, Math.abs(z) - rz);
      if (outside < 1) return -.037;
      const bed = -.037 - Math.min(4, (outside - 1) * 1.0);
      const ridge = Math.max(0, 1 - Math.abs(z + rz + 23 + .24 * Math.abs(x)) / 10);
      const summit = 2.1 + 9.1 * Math.abs(Math.sin(x * .126 + 1.2)) ** 2 + .9 * Math.sin(x * .86) + 3.8 * Math.cos(x * .057 - .8);
      return bed + ridge * ridge * summit * .42;
    }
  });
  const grain = terrainPaper(true);
  const material = createStandardMaterial3D({ vertexColors: true, map: grain, roughness: .98, metallic: 0 });
  const paper=loadPaintedPaper(material,groundWashUrl(wing),rx*2+88,rz*2+86,17,true);
  const terrain = createTerrain3D(field, material, {
    chunkCells: 24, levels: 3, lodDistance: 22, skirtDepth: .12, uvScale: 17,
    colorAt: (h, slope, x, z, out) => {
      const drift = .047 * Math.sin(.51 * z + .20 * x + 1.25 * Math.sin(x * .22)) + .027 * Math.cos(.51 * x - .89 * z);
      const granite = .23 * Math.min(1, slope * 1.1) + .27 * Math.max(0, Math.sin(x * .92 + z * .73)) ** 5;
      const gully = Math.max(0,Math.cos(.46*z-.29*x+1.2*Math.sin(.3*x)))**5;
      const light = h < -.12 || z < -rz - 4 ? Math.max(.12,.48 + drift - granite) : groundWash(x,z,true) - .12*gully + drift;
      const lit=.5+.5*Math.cos(.17*x-.10*z+Math.sin(z*.21)*.38);
      const snow=light*(.86+.16*lit);
      out[0]=snow*(.954+.037*lit);out[1]=snow*1.005;out[2]=snow*(1.04+.032*gully);
    }
  });
  terrain.name = '雪岭古寺 · 雪庭与山坳'; game.scene.addChild(terrain);
  const ridges = paintRidges(game, -rz - 14);
  const mist = bankMist(game, -rz - 10);
  const snowBrush = paintGroundStrokes(game,artUrl(wing,'ink-marks'),rx,rz,0,0);
  void ridges.panorama(artUrl(wing,'lake-panorama'), headlandsUrl(wing), true);
  const liftPaving = paving(game, map, grain);
  type RoofPart = { mesh: Mesh3D; original: Material3D | Material3D[]; blend: Material3D | Material3D[] };
  const roofs: { body: PlayThing3D; box: Parameters<typeof crossesWall>[2]; lift: number; alpha: number; parts?: RoofPart[] }[] = [];
  function place(model: ModelKind, x: number, z: number, y = 0, angle = 0, sx = 1, sy = sx, sz = sx) {
    const [width, height, depth] = model.size;
    const slot = wing.slot3d(model.kind, { width, height, depth, fallback: () => model.add(game) });
    slot.x = x; slot.y = y; slot.z = z; slot.rotationY = angle;
    slot.scaleX = sx; slot.scaleY = sy; slot.scaleZ = sz;
    if (model === gateStone || model === gallery || model === bellPavilion) {
      const sideways = angle === 90;
      roofs.push({
        body: slot, box: { id: 'bay', x, z, halfWidth: (sideways ? depth * sz : width * sx) * .5,
          halfDepth: (sideways ? width * sx : depth * sz) * .5 }, lift: height * sy, alpha: 1
      });
    }
    return slot;
  }
  for (const wall of map.obstacles) {
    if (wall.id.startsWith('gate-')) continue; // Both stone jambs are in the gate actor.
    const long = wall.halfDepth > wall.halfWidth;
    const length = 2 * Math.max(wall.halfWidth, wall.halfDepth);
    const width = 2 * Math.min(wall.halfWidth, wall.halfDepth);
    const modules = Math.max(1, Math.round(length / 4.8));
    for (let i = 0; i < modules; i++) {
      const d = length * ((i + .5) / modules - .5);
      place(templeBase, wall.x + (long ? 0 : d), wall.z + (long ? d : 0), -.045, long ? 90 : 0,
        length / modules / templeBase.size[0], wall.id === 'court-plinth' ? .89 : .44, width / templeBase.size[2]);
    }
  }
  for (const site of map.landmarks) {
    const { x, z } = site;
    switch (site.scenery) {
      case 'temple-gate': place(gateStone, x, z, -.035); break;
      case 'west-gallery': {
        const walls = map.obstacles.filter(w => w.id.startsWith('gallery-'));
        const span = walls.length === 2 ? Math.abs(walls[1].x - walls[0].x) : 5.6;
        // The two open ends and staggered broken roofs reveal pursuing enemies.
        for (const offset of [-3.8, 3.0]) place(gallery, x, z + offset, .17, 90, .96, 1, span / (2 * 1.72));
        break;
      }
      case 'upper-court':
        // Short flanking terraces frame the broad central court and its lit north aisle.
        for (const side of [-1, 1]) {
          place(brokenSteps, x + side * 9.1, z - 3.5, -.56, 0, 1.2, .84, 1.12);
          place(templeBase, x + side * 12.1, z - 5.1, -.04, 0, .72, .63, .71);
        }
        break;
      case 'east-bell': {
        const foot = map.obstacles.find(w => w.id === 'bell-foot');
        place(bellPavilion, foot?.x ?? x, foot?.z ?? z, -.035, 0, 1.01, 1, 1.01);
        break;
      }
      case 'broken-steps': place(brokenSteps, x, z, -.28, 0, 1.08, .56, 1.04); break;
    }
  }
  // The north gate and open walkways continue the court across the distant
  // ridge. Their smaller warm-white silhouettes give scale to the cold valley.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++)place(gallery, side * (11 + i * 7.30), -rz - 1.0, -.06, 0, 1.15, .95, 1.04);
    place(bellPavilion, side * 26, -rz - 2.3, -.65, 0, .80, .92, .80);
  }
  place(gateStone, 0, -rz - 1.9, -.46, 0, 1.37, 1.28, 1.40);
  place(gateStone, 2.5, -rz - 11.8, -2.48, 0, 1.86, 1.70, 1.70);
  let closed = false;
  const scene = {
    update(dt: number, x = map.startX, z = map.startZ, sight: {point:Point; margin:number}[] = []) {
      if (closed) return;
      const points = [{point:{x,z},margin:3.3}, ...sight];
      for (const bay of roofs) {
        const t = Math.min(1,(bay.lift + .4) / Math.max(1,game.camera.y));
        const blocked = points.some(({point,margin}) => crossesWall(point,{
          x:point.x+(game.camera.x-point.x)*t,z:point.z+(game.camera.z-point.z)*t
        },bay.box,margin));
        const goal = blocked ? 0 : 1;
        if (bay.alpha === goal) continue;
        bay.alpha = blocked ? Math.max(0, bay.alpha - dt / .42) : Math.min(1, bay.alpha + dt / .42);
        if (!bay.parts) {
          bay.parts = [];
          bay.body.node.traverse(node => {
            if (node.name === 'temple-feet') return false;
            if (!(node instanceof Mesh3D) || !node.visible) return;
            const original = node.material;
            const translucent = (m: Material3D) => {
              const copy = m.clone();
              copy.alphaMode = 'blend';
              copy.depthWrite = false;
              return copy;
            };
            const blend = Array.isArray(original) ? original.map(translucent) : translucent(original);
            bay.parts.push({ mesh: node, original, blend });
          });
        }
        for (const { mesh, original, blend } of bay.parts) {
          mesh.visible = bay.alpha > 0;
          mesh.material = bay.alpha === 1 ? original : blend;
          if (Array.isArray(blend)) for (const m of blend) m.opacity = bay.alpha;
          else blend.opacity = bay.alpha;
        }
      }
    },
    dispose() {
      if (closed) return; closed = true;
      for (const bay of roofs) for (const { mesh, original, blend } of bay.parts ?? []) {
        mesh.material = original;
        mesh.visible = true;
        for (const copy of Array.isArray(blend) ? blend : [blend]) copy.dispose();
      }
      ridges.dispose(); liftPaving(); mist.dispose(); snowBrush.dispose();
      terrain.removeFromParent(); terrain.dispose(); material.dispose(); paper.dispose(); grain.dispose();
    }
  };
  wing.scenes.scope.use(scene);
  return scene;
}
