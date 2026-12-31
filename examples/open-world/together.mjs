// SPDX-License-Identifier: Apache-2.0
// The way into a village in a mountain valley after rain, with every ability of a realistic open world at once: people
// with skin, hair, eyes, silk and faces that speak; layered wet ground; houses with light and reflection probes; a
// forest that ends in pictures of trees; a river; reflections, exposure, a color table and temporal anti-aliasing.
// Each switch takes away one of them, and the picture should change only where that one is at work.
import { createGatehouse } from './kit/building.mjs';
import { SHELTER, createShelter } from './kit/shelter.mjs';
import { FACING, WATER_LEVEL, addForest, addGrass, addValleyGround, height, place } from './kit/valley.mjs';
import { addVillagers } from './kit/villagers.mjs';

/** Layer of what moves or is polished: probes are baked without it. */
const LOOSE = 2;
/** Where the eyes are and what they look at, in metres ahead, to the right and above the ground. */
const VIEWS = {
  front: [
    [0, 0, 1.72],
    [20, -0.6, 1.9]
  ],
  face: [
    [2.25, -0.32, 1.62],
    [3.4, -0.62, 1.5]
  ],
  river: [
    [1, 9, 2.4],
    [24, 19, 0.4]
  ],
  wide: [
    [-14, 6, 17],
    [26, 2, 0]
  ]
};
const HOUSE = [15.5, -9.5];
/** Height at which the village's probes begin. */
const GROUND = 1.5;

export default {
  title: 'Everything together / 全部一起：雨后山谷村口',
  // Exposure, pictures of the rooms and the gathered frames all come from the frames before.
  history: true,
  toggles: [
    { key: 'people', label: 'People / 人物', on: true },
    { key: 'materials', label: 'Skin, hair, eyes, silk / 角色材质', on: true },
    { key: 'shapes', label: '32 face shapes, not 8 / 同时 32 个表情形状', on: true },
    { key: 'layers', label: 'Layered ground / 地面分层', on: true },
    { key: 'wet', label: 'Wet after rain / 雨后湿润', on: true },
    { key: 'indirect', label: 'Indirect light / 间接光', on: true },
    { key: 'probes', label: 'Reflection probes / 反射探针', on: true },
    { key: 'forest', label: 'Forest / 森林', on: true },
    { key: 'grass', label: 'Grass / 草', on: true },
    { key: 'water', label: 'River / 河', on: true },
    { key: 'reflections', label: 'Screen reflections / 屏幕反射', on: true },
    { key: 'exposure', label: 'Automatic exposure / 自动曝光', on: true },
    { key: 'lut', label: 'Color table / 调色表', on: true },
    { key: 'temporal', label: 'Temporal anti-aliasing / 时间抗锯齿', on: true },
    { key: 'smaller', label: 'Draw at 67% / 内部 67%', on: true },
    { key: 'sun', label: 'Sun shadows / 太阳阴影', on: true },
    { key: 'lamp', label: 'Lamp with shadow / 带影子的灯', on: true },
    { key: 'blur', label: 'Motion blur / 运动模糊', on: false },
    { key: 'move', label: 'Movement / 动作', on: true },
    { key: 'camera', label: 'Moving camera / 镜头移动', on: false },
    { key: 'face', label: 'View: face / 机位：脸', on: false },
    { key: 'inside', label: 'View: room / 机位：屋里', on: false },
    { key: 'river', label: 'View: river / 机位：河边', on: false },
    { key: 'wide', label: 'View: from above / 机位：高处', on: false },
    { key: 'split', label: 'Split screen / 分屏', on: false }
  ],
  async setup(lab) {
    const { camera, kit, renderer, scene } = lab,
      { postProcess } = renderer,
      W = { ...lab.world3d, ...lab.web };
    // In one place, so that a build without one of them says which.
    lab.need(
      'bakeImpostor3D',
      'createAutoExposure3D',
      'createEyeMaterial3D',
      'createMassInstances3D',
      'createScreenReflections3D',
      'createTemporalAA3D',
      'createTerrainLayersMaterial3D',
      'IndirectLight3D'
    );
    camera.near = 0.15;
    camera.far = 3000;
    const sunWay = [0.35, 0.46, 0.62];
    kit.addSky({ sun: sunWay, hdr: true, intensity: 0.8 });
    const sun = kit.addSun({ direction: sunWay, cascades: 4, distance: 180, intensity: 2.6 });
    // The bias is a share of the whole depth of the shadow: the usual one is thicker than a wall of the house.
    sun.shadow.bias = 0.00015;
    scene.fog = { kind: 'exponential', color: [0.5, 0.57, 0.64], density: 0.0012 };
    scene.weather = W.createWeather3D();

    const { terrains, layered } = addValleyGround(lab, W),
      bare = W.createStandardMaterial3D({ ...kit.surface({ color: 0x6d6248, seed: 4 }), roughness: 0.95 });
    const at = (ahead, right, up = 0) => {
      const [x, z] = place(ahead, right);
      return [x, height(x, z) + up, z];
    };

    // The house one can look into, and three gatehouses around the square.
    const shelter = createShelter(W, { yard: false }),
      [hx, hz] = place(...HOUSE),
      hy = height(hx, hz) + 0.06,
      turn = FACING - 0.5;
    shelter.object.setPosition(hx, hy, hz);
    shelter.object.setRotation(0, turn, 0);
    scene.addChild(shelter.object);
    for (const ball of shelter.balls) ball.layers = LOOSE;
    /** A point of the house in the world. */
    const inHouse = (x, y, z) => [
      hx + Math.cos(turn) * x + Math.sin(turn) * z,
      hy + y,
      hz - Math.sin(turn) * x + Math.cos(turn) * z
    ];
    const gate = createGatehouse(W, { seeded: lab.seeded });
    for (const [ahead, right, side] of [
      [31, 9.5, -0.9],
      [44, -1, 0.1],
      [33, -13, 0.8]
    ]) {
      const house = new W.Mesh3D(gate.levels[0].geometry, gate.levels[0].material);
      house.setPosition(...at(ahead, right, -0.1));
      house.setRotation(0, FACING + side, 0);
      house.castShadow = house.receiveShadow = true;
      scene.addChild(house);
    }

    // Light probes: fine ones in the house and wide ones over the whole place. Only still things are looked at.
    const { halfX, halfZ, height: tall } = SHELTER,
      light = new W.IndirectLight3D(),
      box = (min, max) => {
        const middle = [0, 1, 2].map(a => (min[a] + max[a]) / 2),
          [x, y, z] = inHouse(...middle);
        const center = [x, y, z];
        return {
          min: center.map((value, a) => value - middle[a] + min[a]),
          max: center.map((value, a) => value - middle[a] + max[a]),
          yaw: turn
        };
      };
    const [vx, vz] = place(22, 0);
    light.volumes.push(
      new W.LightProbeVolume3D({ ...box([-halfX, 0, -halfZ], [halfX, tall, halfZ]), spacing: 0.6, name: 'house' }),
      new W.LightProbeVolume3D({
        min: [vx - 30, GROUND, vz - 30],
        max: [vx + 30, GROUND + 10, vz + 30],
        spacing: [2.5, 2, 2.5],
        name: 'village'
      })
    );
    const start = performance.now();
    for (const [i, volume] of light.volumes.entries())
      W.startLightProbeBake3D(volume, scene, {
        suns: [sunWay],
        rays: i ? 128 : 512,
        layerMask: ~LOOSE >>> 0,
        // What the engine cannot tell by itself: the mean colour of soil and grass.
        albedo: material => (layered.includes(material) ? [0.13, 0.11, 0.07] : undefined)
      }).finish();
    lab.note('light probes', `${light.probeCount}, baked in ${Math.round(performance.now() - start)} ms`);
    const rooms = shelter.rooms.map(
      ([minX, minY, minZ, maxX, maxY, maxZ], i) =>
        new W.ReflectionProbe3D({
          ...box([minX, minY + 0.02, minZ], [maxX, maxY, maxZ]),
          layerMask: ~LOOSE >>> 0,
          name: i ? 'green room' : 'red room'
        })
    );
    scene.indirectLight = light;

    const count = Number(new URLSearchParams(location.search).get('trees') ?? 120000),
      forest = await addForest(lab, W, count),
      { grass, sway } = addGrass(lab, W, 30000);

    const water = W.createWater3D({
      width: 420,
      depth: 420,
      segments: 256,
      color: 0x4f6f68,
      amplitude: 0.035,
      wavelength: 5,
      rippleStrength: 0.1,
      depthFade: 1.6,
      foamWidth: 0.25,
      clarity: 0.7
    });
    water.setPosition(0, WATER_LEVEL, 0);
    // The mirrored view would fill shadow maps of its own, all four cascades of the whole forest, for a rippled image.
    water.reflection.shadows = false;
    scene.addChild(water);

    const lamp = W.createSpotLight3D({
      color: 0xffb36a,
      intensity: 45,
      range: 16,
      angle: 0.8,
      penumbra: 0.6,
      castShadow: true
    });
    lamp.setPosition(...at(9.5, 3.2, 3.6)).lookAt(...at(7.5, 0.6));
    lamp.shadow.near = 0.3;
    lamp.shadow.far = 16;
    scene.addChild(lamp);
    const post = new W.Mesh3D(
      W.createCylinderGeometry3D({ radiusTop: 0.045, radiusBottom: 0.06, height: 3.7, radialSegments: 12 }),
      W.createStandardMaterial3D({ color: 0x2b2420, roughness: 0.7 })
    );
    post.setPosition(...at(9.6, 3.35, 1.85));
    const globe = new W.Mesh3D(
      W.createSphereGeometry3D({ radius: 0.14 }),
      W.createStandardMaterial3D({ color: 0, emissive: 0xffb36a, emissiveIntensity: 5 })
    );
    globe.setPosition(...at(9.5, 3.2, 3.75));
    post.castShadow = post.receiveShadow = true;
    scene.addChild(post);
    scene.addChild(globe);

    // Five stand and talk; the others walk up and down in long narrow loops.
    const people = addVillagers(lab, W, 12);
    const standing = [
      [3.4, -0.62, 0.35],
      [4.1, 0.55, -0.6],
      [6.2, -1.9, 0.9],
      [6.9, -0.8, -1.1],
      [7.4, 2.2, -0.3]
    ];
    people.forEach((person, i) => {
      person.object.traverse(node => void (node.layers = LOOSE));
      person.figure.speed = i < standing.length ? 0 : 1;
    });
    const pose = time =>
      people.forEach((person, i) => {
        const { object } = person;
        if (i < standing.length) {
          const [ahead, right, side] = standing[i];
          object.setPosition(...at(ahead, right)).setRotation(0, FACING + side, 0);
        } else {
          const k = i - standing.length,
            long = 5.5,
            wide = 0.8,
            way = (time * 1.05) / long + k * 2.1,
            ahead = 15 + (k % 3) * 4 + Math.cos(way) * long,
            right = (k - 3) * 1.15 + Math.sin(way) * wide,
            // From metres ahead and to the right to the turn about +Y.
            toward = Math.atan2(Math.cos(way) * wide, -Math.sin(way) * long);
          object.setPosition(...at(ahead, right)).setRotation(0, FACING + Math.PI - toward, 0);
        }
        person.update(time);
      });

    const effects = {
      reflections: W.createScreenReflections3D(),
      autoExposure: W.createAutoExposure3D({ min: 0.35, max: 5 }),
      lut: W.createColorGrade3D({
        // A little more contrast, warm in the light and cool in the shade.
        lut: W.bakeColorLut3D((out, r, g, b) => {
          const curve = value => value * value * (3 - 2 * value) * 0.35 + value * 0.65,
            bright = r * 0.3 + g * 0.6 + b * 0.1;
          out[0] = Math.min(1, curve(r) * (0.97 + 0.07 * bright));
          out[1] = curve(g);
          out[2] = Math.min(1, curve(b) * (1.05 - 0.1 * bright));
        })
      }),
      temporal: W.createTemporalAA3D(),
      motionBlur: W.createMotionBlur3D()
    };
    const switches = {
      reflections: 'reflections',
      exposure: 'autoExposure',
      lut: 'lut',
      temporal: 'temporal',
      blur: 'motionBlur'
    };
    postProcess.enabled = true;
    postProcess.bloom = false;
    renderer.exposure = 0.8;

    // Each half of a split screen keeps its own camera, and so its own frames before.
    const second = W.createPerspectiveCamera3D({ fov: 50, near: 0.15, far: 3000 });
    scene.addChild(second);
    let slide = 0;
    const look = () => {
      const eye = lab.isOn('inside')
        ? [inHouse(-0.9, 1.6, 2.4), inHouse(-3.6, 1.1, -1.6)]
        : (VIEWS[['face', 'river', 'wide'].find(key => lab.isOn(key))] ?? VIEWS.front).map(point => at(...point));
      const side = lab.isOn('camera') ? Math.sin(slide * 0.8) * 0.8 : 0;
      for (const point of eye) {
        point[0] += side * 0.745;
        point[2] -= side * 0.667;
      }
      lab.look(...eye);
    };
    second.setPosition(...at(...VIEWS.river[0])).lookAt(...at(...VIEWS.river[1]));
    let time = 0;
    pose(0);
    lab.onFrame(dt => {
      if (lab.isOn('camera')) {
        slide += dt;
        look();
      }
      if (lab.isOn('move')) {
        time += dt;
        water.update(dt);
        sway.uniforms[0] = time;
        if (lab.isOn('people')) pose(time);
      }
      const { features } = renderer.info;
      for (const key of ['characterSkin', 'terrainLayers', 'indirectLight', 'reflections', 'temporal'])
        lab.note(key, features[key] ?? 'off / 关');
      lab.note(
        'trees in view, in the shadow maps',
        ['visible', 'shadowVisible'].map(key => forest.reduce((sum, mass) => sum + mass.stats[key], 0)).join(', ')
      );
    });
    lab.onDraw(() => {
      const { width, height: rows } = lab.canvas,
        split = lab.isOn('split');
      camera.aspect = (split ? width / 2 : width) / rows;
      if (water.visible) water.renderReflection(renderer, scene, camera);
      if (!split) {
        renderer.viewport = undefined;
        renderer.render(scene, camera);
        return;
      }
      second.aspect = camera.aspect;
      renderer.viewport = [0, 0, 0.5, 1];
      renderer.render(scene, camera);
      // What the river mirrors is seen by one camera.
      renderer.viewport = undefined;
      if (water.visible) water.renderReflection(renderer, scene, second);
      renderer.autoClear = false;
      renderer.viewport = [0.5, 0, 0.5, 1];
      renderer.render(scene, second);
      renderer.autoClear = true;
      renderer.viewport = undefined;
    });
    lab.onToggle((key, on) => {
      if (switches[key]) postProcess[switches[key]] = on ? effects[switches[key]] : undefined;
      if (key === 'smaller') postProcess.renderScale = on ? 0.67 : 1;
      if (key === 'people') for (const { object } of people) object.visible = on;
      if (key === 'materials') for (const { materials } of people) for (const each of materials) each.enabled = on;
      if (key === 'shapes')
        for (const { faces } of people) for (const mesh of faces) mesh.maxMorphInfluences = on ? 32 : 8;
      if (key === 'layers') terrains.forEach((terrain, i) => void (terrain.material = on ? layered[i] : bare));
      if (key === 'wet') scene.weather.wetness = on ? 0.9 : 0;
      if (key === 'indirect') light.enabled = on;
      if (key === 'probes') light.reflectionProbes.splice(0, 9, ...(on ? rooms : []));
      if (key === 'forest') for (const mass of forest) mass.visible = on;
      if (key === 'grass') grass.visible = on;
      if (key === 'water') water.visible = on;
      if (key === 'sun') sun.castShadow = on;
      if (key === 'lamp') lamp.visible = globe.visible = on;
      if (['camera', 'face', 'inside', 'river', 'wide', 'split'].includes(key)) {
        look();
        effects.temporal.reset();
        effects.autoExposure.cut();
      }
    });
  }
};
