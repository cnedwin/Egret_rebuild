import { InstancedMesh3D, Mesh3D, createGeometry3D, createUnlitMaterial3D, createHeightField3D, createTerrain3D, createWater3D, createLambertMaterial3D, createStandardMaterial3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { worldLook, type ModelKind } from './kit/model3d.ts';
import {
  heroModel, snowHeroModel, jilingModel, antModel, houndModel, guardModel, archerModel, burstModel, envoyModel,
  reedBossModel, eaveBossModel, abyssModel, featherModel, reedModel, bambooModel, rockModel, ridgeModel
} from './models.ts';
import type { Character, Island, Species } from './content.ts';
import { bankMist, paintRidges, paintShingle, paintGroundStrokes, weatheredStone } from './shorePainting.ts';
import { terrainPaper, loadPaintedPaper } from './terrainPaper.ts';
import { groundWashUrl, headlandsUrl } from './data.ts';
import { groundWash } from './landPigment.ts';
import { mobilePresentation } from './stage.ts';
import { makeTemple } from './templeWorld.ts';

// Leave the upper band of the frame for distant mountains without hiding the ground under the hero.
export { shoreCamera } from './shoreCamera.ts';
type Wing = WingContext<Play3DGame>;
type Position = readonly [
  number,
  number,
  number,
  number
];
function shape(game: Play3DGame, model: ModelKind) {
  const [width, height, depth] = model.size;
  return { width, height, depth, fallback: () => model.add(game) };
}
export function makeHero(game: Play3DGame, wing: Wing, character: Character, terrain: Island['terrain']) {
  const fallback = character.model === 'hero-jiling' ? jilingModel : terrain === 'temple' ? snowHeroModel : heroModel;
  return wing.slot3d(character.model, shape(game, fallback));
}
const foeKinds: Record<Species['behavior'], ModelKind> = {
  ant: antModel, hound: houndModel, guard: guardModel, archer: archerModel,
  burst: burstModel, elite: envoyModel, reed: reedBossModel, eave: eaveBossModel, abyss: abyssModel
};
/** Use the replaceable slot named in the enemy table. Actors of the same kind
 * share immutable geometry and vertex pigment from the kit's model cache. */
export function makeFoe(game: Play3DGame, wing: Wing, species: Species) {
  const model = foeKinds[species.behavior];
  const options = shape(game, model);
  // Keep the mask, arm joints, and phase crack on the single ink demon.
  // A touch device may still batch its swarm using the smaller painted ant.
  if (species.behavior !== 'abyss' && mobilePresentation()) options.fallback = () => game.add(model.object(true));
  return wing.slot3d(species.model, options);
}
export function makeFeather(game: Play3DGame, wing: Wing) {
  const options = shape(game, featherModel);
  if (mobilePresentation()) options.fallback = () => game.add(featherModel.object(true));
  return wing.slot3d('pickup-feather', options);
}
function lakeTerrain(game:Play3DGame,wing:Wing,map:Island) {
  const {halfWidth:rx,halfDepth:rz,waterX:lakeX,waterZ:lakeZ}=map;
  const texture = terrainPaper(false);
  const stone=weatheredStone(texture);
  const paperMaterial = {name:'white-shingle', map:texture, vertexColors:true};
  const material = mobilePresentation() ? createLambertMaterial3D(paperMaterial)
    : createStandardMaterial3D({...paperMaterial, roughness:.97, metallic:0});
  const paper=loadPaintedPaper(material,groundWashUrl(wing),rx*2+17,rz*2+17,9,false);
  const lakeDistance = (x: number, z: number) => Math.hypot(x / lakeX, z / lakeZ);
  const sample = (x: number, z: number) => {
    const angle = Math.atan2(z / lakeZ, x / lakeX);
    // Small coves lie on the water side of the collision ellipse. The outer
    // headlands extend beyond the playable bounds, keeping the whole course dry.
    const lake = lakeDistance(x, z) + .020 + .011 * Math.sin(7 * angle) + .009 * Math.cos(11 * angle);
    const ex = Math.abs(x) - rx - 1.1 - (1 + Math.sin(z * .31)) * .85;
    const ez = Math.abs(z) - rz - 1.2 - (1 + Math.cos(x * .24 + .8 * Math.sin(x * .47))) * 1.1;
    const round = 3.8;
    const edge = Math.min(Math.max(ex, ez) + round, 0) + Math.hypot(Math.max(0, ex + round), Math.max(0, ez + round)) - round;
    if (lake < 1)
      return -0.025 - Math.min(1.6, (1 - lake) * 6.5);
    if (edge > 0)
      return -0.025 - Math.min(2.8, edge * 1.04);
    return -0.025;
  };
  const phone = mobilePresentation();
  const field = createHeightField3D({ columns: phone ? 97 : 129, rows: phone ? 73 : 97, width: rx * 2 + 17, depth: rz * 2 + 17, sample });
  const terrain = createTerrain3D(field, material, { chunkCells: phone ? 96 : 32, levels: phone ? 1 : 3, lodDistance: 28, skirtDepth: 0.16,
    uvScale: 9, colorAt: (h, slope, x, z, out) => {
      const ring = lakeDistance(x, z), theta = Math.atan2(z / lakeZ, x / lakeX);
      const swash = Math.exp(-Math.pow((ring - 1.11) * 6, 2));
      const rockSeam = Math.max(0, Math.sin(x * 0.47 + z * 1.35 + 1.62 * Math.sin(x * 0.27))) ** 9;
      const bed = Math.max(0, 1 - (Math.abs(x + 6) * 0.022 + Math.abs(z - 8) * 0.046));
      const tide = 0.055 * Math.cos(2.4 * ring + theta * 2) + 0.032 * Math.sin(x * 0.58 + z * 0.52);
      // Two fans of dark sediment bracket the western shingle. Their pale gap is the running lane.
      const shingle = z - (0.39 * (x + 15) - 3.8 + 0.85 * Math.sin(x * 0.39));
      const shingleFan = Math.exp(-Math.pow(shingle / 2.30, 2)) * Math.exp(-Math.pow((x + 17) / 9, 2));
      const slate = z - (5.5 + 0.21 * (x + 15) + 0.9 * Math.sin(x * 0.33));
      const slateFan = Math.exp(-Math.pow(slate / 1.42, 2)) * Math.exp(-Math.pow((x + 15) / 8, 2));
      const raw = h < -.32 ? .075 + .036 * Math.cos(ring * 3) : groundWash(x,z,false) + tide * .55 - .18 * swash
        - .090 * bed * rockSeam - .12 * slope - (.10 + .10 * rockSeam) * shingleFan - .17 * slateFan;
      // Soft diagonal openings in the canopy warm patches of dry paper. Near
      // water, cold reflected light settles into the darker sediment.
      const opening=.5+.5*Math.cos(x*.154-z*.093+.54*Math.sin(z*.24));
      const tint=Math.max(.073,raw*(.85+.19*opening)+.025);
      out[0]=tint*(.934+.125*opening-.19*swash);
      out[1]=tint*1.028;
      out[2]=tint*(.972+.18*swash);
    } });
  terrain.name = '竹林墨湖 · 白沙岸线';
  game.scene.addChild(terrain);
  return {terrain,material,paper,stone,texture};
}

function lakeWater(game:Play3DGame,map:Island) {
  const {halfWidth:rx,halfDepth:rz}=map;
  const low=game.app.quality==='low' || mobilePresentation();
  // Keep reflection costs bounded. The solid shoreline is the very same height field that
  // defines the elliptical lake. Only the exposed water in its hollow reaches the screen.
  const water = createWater3D({ width: rx * 2 + 216, depth: rz * 2 + 186, segments: low ? 40 : 72,
    color: 0x325f64, deepColor: 0x193f43, roughness: .35, amplitude: .014, wavelength: 3.6,
    speed: .32, direction: [.78, .62], rippleStrength: .042, rippleLength: 1.08, clarity: mobilePresentation() ? 0 : .30,
    thickness: .24, foamWidth: .052, depthFade: .72, caustics: .009, reflectionSize: low ? 128 : 256 });
  water.setPosition(0, -0.21, 0);
  if (water.reflection) {
    water.reflection.interval = game.app.quality === 'high' ? 4 : 8;
    water.reflection.shadows = false;
  }
  game.scene.addChild(water);
  return water;
}

function lakeRipples(game:Play3DGame,map:Island,shoreBamboo:Position[]) {
  const {waterX:lakeX,waterZ:lakeZ}=map;
  const lakeDistance=(x:number,z:number)=>Math.hypot(x/lakeX,z/lakeZ);
  // One translucent mesh describes broken, tapered shore ripples on the small central lake.
  const glints: number[] = [];
  for (const radius of [0.56, 0.79, 0.94]) {
    for (const start of [.63, 2.42, 4.36]) {
      const segments = 12, arc = .12 + radius * .24;
      for (let i = 0; i < segments; i++) {
        const edge = (index: number, side: number) => {
          const t = index / segments;
          const a = start + radius * 0.41 + arc * t;
          const r = radius + .005 * Math.sin(9*t+start) + .0045 * side * Math.sin(t * Math.PI);
          return [Math.cos(a) * lakeX * r, 0, Math.sin(a) * lakeZ * r];
        };
        glints.push(...edge(i, -1), ...edge(i + 1, -1), ...edge(i, 1),
          ...edge(i, 1), ...edge(i + 1, -1), ...edge(i + 1, 1));
      }
    }
  }
  // Choppy light lying in near-horizontal broken strokes as viewed from the bank.
  const glintColors: number[] = [];
  for (let i = 0; i < glints.length / 3; i++) glintColors.push(.27, .51, .47);
  let seed = 63118;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 65; i++) {
    const z = (random() * 2 - 1) * lakeZ * .95;
    const span = lakeX * Math.sqrt(1 - (z / lakeZ) ** 2);
    const x = (random() * 2 - 1) * span * .87, len = (.12 + .69 * random() ** 2) * (span / lakeX);
    const width = .014 + .033 * random(), value = i % 3 === 0 ? .11 : .26 + .13 * random();
    glints.push(x-len,0,z+.043, x-len*.21,0,z+width, x+len,0,z-.035,
      x-len,0,z+.043, x+len,0,z-.035, x+len*.27,0,z-width);
    for (let j = 0; j < 6; j++) glintColors.push(value * .84, value * 1.07, value);
  }
  // Broken strokes in the water follow the three bamboo clumps on the north
  // shore. They retain the reflection on low quality, without a reflection RT.
  const reflectedStroke=(x:number,z:number,tx:number,tz:number,width:number,light:number)=>{
    if(lakeDistance((x+tx)/2,(z+tz)/2)>.945)return;
    const length=Math.hypot(tx-x,tz-z)||1, dx=(z-tz)*width/length,dz=(tx-x)*width/length;
    glints.push(x+dx,0,z+dz,x-dx,0,z-dz,tx+.34*dx,0,tz+.34*dz,
      x-dx,0,z-dz,tx-.34*dx,0,tz-.34*dz,tx+.34*dx,0,tz+.34*dz);
    for(let v=0;v<6;v++)glintColors.push(light,light*1.01,light);
  };
  for(const [rx,rz,s] of shoreBamboo)for(let stem=0;stem<3;stem++){
    const bend=(stem-1)*.49;
    const p=(t:number)=>[rx+s*(bend+.73*t*t*bend+.065*Math.sin(25*t+stem)),rz+s*(.21+t*(3.7-.42*Math.abs(stem-1)))];
    for(let j=0;j<11;j++){
      const t=j/11,[x,z]=p(t),[tx,tz]=p((j+.92)/11);
      reflectedStroke(x,z,tx,tz,s*(.061-.026*t),.057+.057*t);
      if(j<4||j%2)continue;
      const side=(j/2+stem)%2?1:-1,ex=x+s*side*(.92-.27*t),ez=z+s*.46;
      reflectedStroke(x,z,ex,ez,s*.044,.075+.070*t);
      for(let k=1;k<=4;k++){
        const f=.18+k*.16,lx=x+(ex-x)*f,lz=z+(ez-z)*f;
        reflectedStroke(lx,lz,lx+side*s*(.28+.065*k),lz+s*(k%2?.28:-.21),s*.078,.045+.061*t);
      }
    }
  }
  const rippleGeo = createGeometry3D({ positions: glints, colors: glintColors });
  const rippleMaterial = createUnlitMaterial3D({ vertexColors: true, opacity: 0.57, alphaMode: 'blend', side: 'double', depthWrite: false });
  const ripples = new Mesh3D(rippleGeo, rippleMaterial);
  ripples.setPosition(0, -0.14, 0);
  ripples.castShadow = false;
  ripples.renderOrder = 2;
  game.scene.addChild(ripples);
  return {ripples,rippleGeo,rippleMaterial};
}

function placeLakeScenery(game:Play3DGame,wing:Wing,map:Island,stone:ReturnType<typeof weatheredStone>,shoreBamboo:Position[]) {
  const {halfWidth:rx,halfDepth:rz}=map;
  // Fixed fallback props share their geometry and pigment. On touch devices
  // submit each kind once, keeping replacement slots on their own actor path.
  const mobile = mobilePresentation();
  const fixed: PlayThing3D[] = [];
  const bamboo: Position[] = [];
  function scatter(model: ModelKind, at: Position, y = 0) {
    const options = shape(game, model);
    if (mobile) options.fallback = () => game.add(model.object(true));
    let thing: PlayThing3D;
    switch (model.kind) {
      case 'land-lake':
        thing = wing.slot3d('land-lake', options);
        break;
      case 'grove-bamboo':
        thing = wing.slot3d('grove-bamboo', options);
        break;
      case 'reed-bank':
        thing = wing.slot3d('reed-bank', options);
        break;
      default: thing = wing.slot3d('shore-rock', {...options,fallback:()=>{
        const body=options.fallback();
        stone.finish(body.node);
        return body;
      }});
    }
    if (model.kind === 'grove-bamboo' && !wing.slots['grove-bamboo']) bamboo.push(at);
    thing.x = at[0];
    thing.y = y;
    thing.z = at[1];
    thing.scale = at[2];
    thing.rotationY = at[3];
    if (mobile && !wing.slots[model.kind] && !wing.slots[model.kind.split('-')[0]]) fixed.push(thing);
    return thing;
  }
  // Low rocky headlands interrupt the foot of the northern painted ranges.
  // Keep a broad, unbroken stretch of atmospheric water at the starting shore.
  const far: Position[] = [[-1.43, -1.79, .83, 19], [0.53, -1.72, .60, 20],
    [1.33, -1.69, 1.06, -17], [-1.66, -0.83, 1.38, 67], [1.58, -0.70, 1.50, -71],
    [1.48, 0.64, 1.87, -68], [-1.62, 0.72, 2.10, 72]];
  for (const [x, z, scale, angle] of far) {
    // A low, receding piedmont leaves the tall ink silhouettes to the painted mountains.
    const headland = scatter(ridgeModel, [x * rx, z * rz, scale, angle], -1.30);
    headland.scaleY = scale * .48;
  }
  for(const stand of shoreBamboo)scatter(bambooModel,stand,-.06);
  // Place furniture relative to the five hand-authored landmark anchors.
  for (const site of map.landmarks) {
    const cluster = (model: ModelKind, placements: Position[]) => {
      for (const [x, z, scale, angle] of placements)
        scatter(model, [site.x + x, site.z + z, scale, angle], -0.035);
    };
    switch (site.scenery) {
      case 'west-shore':
        cluster(rockModel, [[-4.7, -3.15, 0.86, -20], [-5.7, -2.7, 0.46, 15], [-6.9, -3.95, 1.19, -27], [-6.6, -3.08, 0.67, 31], [3.5, 3.1, 0.28, 32],
          [5.4, -4.35, 0.46, -26], [-2.6, 4.5, 0.23, -22], [4.1, -3.6, 0.21, 9]]);
        cluster(bambooModel, [[-8.0, -1.6, 1.08, -22], [-7.5, -4.5, 0.75, 32], [-8.7, 1.0, 0.69, -14]]);
        cluster(reedModel, [[-5.3, -2.1, 0.53, 28], [5.7, 0.70, 0.63, -33], [4.4, 1.7, 0.42, 9]]);
        // Outcroppings along the actual waterline break its contour and cast reflected silhouettes.
        scatter(rockModel, [site.x + 7.3, site.z - 1.4, .43, -61], -.24);
        scatter(rockModel, [site.x + 7.9, site.z - .5, .24, -7], -.19);
        scatter(reedModel, [site.x + 7.2, site.z - 1.65, .78, -38], -.22);
        break;
      case 'north-gate':
        cluster(bambooModel, [[-3.5, 0, 1.23, -17], [-4.2, -1.7, 1.07, 25], [1.8, 0.25, 1.01, -21],
          [2.7, -1.20, 0.76, 31], [4.4, -2.25, 0.92, -9]]);
        cluster(rockModel, [[-3.1, -1.0, 0.60, 30], [3.2, -0.4, 0.42, -25]]);
        break;
      case 'east-stone':
        cluster(rockModel, [[0, 0, 1.04, 19], [1.2, 0.25, 0.67, 61], [-1.2, -1.1, 0.42, -17], [-4.5, 1.2, 0.64, 23]]);
        cluster(bambooModel, [[2.5, -3.9, 0.96, 42], [2.8, -5.2, 0.70, -50]]);
        break;
      case 'south-shallows':
        cluster(reedModel, [[-2.0, -4.0, 0.66, -17], [0.3, -3.7, 0.43, 28], [-3.2, -4.7, 0.50, -30]]);
        cluster(rockModel, [[1.4, -3.35, 0.36, -19], [-2.7, -4.3, 0.32, 29]]);
        break;
      case 'southwest-reeds':
        cluster(reedModel, [[-1.1, -0.5, 0.96, 28], [-2, -0.2, 0.70, -13], [0.2, 0.5, 0.78, 7], [1.2, 0.3, 0.47, -16]]);
        cluster(rockModel, [[-2.1, -0.3, 0.68, 11], [-2.8, -0.9, 0.44, -13]]);
        break;
    }
  }
  // Silhouettes along the distant rim frame the playable rectangle.
  for (const [x, z, s, a] of [[-0.81, -0.97, 1.64, 25], [-0.73, -0.99, 1.11, 71], [-0.42, -0.97, 1.37, -22],
    [0.29, -0.96, 1.45, 0], [0.37, -0.98, 1.21, 41], [0.90, -0.80, 1.39, 22], [0.96, -0.74, 1.07, 51],
    [-0.98, 0.34, 1.24, 10], [0.96, 0.51, 1.32, 10]])
    scatter(bambooModel, [rx * x, rz * z, s, a]);
  const groups = new Map<Mesh3D['geometry'], Mesh3D[]>();
  for (const actor of fixed) {
    actor.node.traverse(node => {
      if (!node.visible) return false;
      if (!(node instanceof Mesh3D)) return;
      node.updateWorldMatrix();
      const group = groups.get(node.geometry);
      if (group) group.push(node);
      else groups.set(node.geometry,[node]);
    });
  }
  for (const group of groups.values()) {
    if (group.length < 2 || group.some(mesh => mesh.material !== group[0].material)) continue;
    const batch = new InstancedMesh3D(group[0].geometry, group[0].material, group.length);
    batch.castShadow = batch.receiveShadow = batch.pickable = false;
    for (const [index, mesh] of group.entries()) {
      batch.setMatrixAt(index, mesh.matrixWorld);
      mesh.visible = false;
    }
    game.scene.addChild(batch);
    wing.scenes.scope.use({dispose: () => batch.removeFromParent()});
  }
  return bamboo;
}

function makeLake(game: Play3DGame, wing: Wing, map: Island) {
  const { halfWidth: rx, halfDepth: rz, waterX: lakeX, waterZ: lakeZ } = map;
  // The middle bank retains an ink edge under the pale sky. A broad paper
  // fill models the shadows; the angled key picks out reeds and tile ridges.
  game.look({ background: 0xeeeae1, sky: 0xf1efe7, ground: 0x969894, light: .79,
    sun: 0xfbf9f4, sunIntensity: .68, sunFrom: [-.86,.64,.46], fog: .0077 });
  worldLook(game, { bloom: .10, occlusion: .24, vignette: .062, saturation: .69, contrast: 1.075, exposure: .98 });
  const {terrain,material,paper,stone,texture}=lakeTerrain(game,wing,map);
  const distantRidges = paintRidges(game, -rz);
  const mist = bankMist(game, -rz);
  const panorama=wing.asset('lake-panorama');
  if (panorama) void distantRidges.panorama(panorama, headlandsUrl(wing));
  const shoreBrush = paintShingle(game, rx, rz, lakeX, lakeZ);
  const water=lakeWater(game,map);
  const shoreBamboo:Position[]=[[-lakeX*.48,-lakeZ*.94,.85,24],
    [-lakeX*.04,-lakeZ*1.10,1.04,-14],[lakeX*.39,-lakeZ*.99,.78,48]];
  const {ripples,rippleGeo,rippleMaterial}=lakeRipples(game,map,shoreBamboo);
  const bamboo = placeLakeScenery(game,wing,map,stone,shoreBamboo);
  const groundStrokes = paintGroundStrokes(game,wing.asset('ink-marks'),rx,rz,lakeX,lakeZ,bamboo);
  let closed = false;
  const lake = {
    setWaterQuality(row: {reflectionSize:number; reflectionInterval:number}) {
      if (!water.reflection) return;
      water.reflection.interval = row.reflectionInterval;
      if (water.reflection.target.width !== row.reflectionSize) {
        water.reflection.target.setSize(row.reflectionSize, row.reflectionSize);
        water.reflection.invalidate();
      }
    },
    update(dt: number, _heroX?:number, _heroZ?:number) {
      if (closed)
        return;
      water.update(dt);
      ripples.setScale(1 + 0.022 * Math.sin(water.time * 0.72), 1, 1 + 0.017 * Math.sin(water.time * 0.72));
      if (water.reflection && !game.app.view?.paused)
        water.renderReflection(game.app.renderer, game.scene, game.camera.node);
    },
    dispose() {
      if (closed)
        return;
      closed = true;
      shoreBrush.dispose();
      groundStrokes.dispose();
      mist.dispose();
      distantRidges.dispose();
      ripples.removeFromParent();
      rippleGeo.dispose();
      rippleMaterial.dispose();
      water.removeFromParent();
      water.dispose();
      terrain.removeFromParent();
      terrain.dispose();
      material.dispose();
      paper.dispose();
      stone.dispose();
      texture.dispose();
    }
  };
  wing.scenes.scope.use(lake);
  return lake;
}

export function makeIsland(game:Play3DGame,wing:Wing,map:Island){
  return map.terrain==='temple'?makeTemple(game,wing,map):makeLake(game,wing,map);
}
