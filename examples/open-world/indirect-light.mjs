// SPDX-License-Identifier: Apache-2.0
// Indirect light in a small house: light probes that know how much sky each corner sees and what the red and the green
// wall send back, and reflection probes that show each room in the polished balls and on the floor. The sun can go
// down without a new bake. Take away one switch at a time to see what it adds.
import { SHELTER, createShelter } from './kit/shelter.mjs';

/** Where the eyes are, what they look at, and how far they have got used to the dark. */
const VIEWS = {
  red: [[-0.9, 1.6, 2.4], [-3.6, 1.1, -1.6], 2.2],
  green: [[0.9, 1.6, -2.3], [3.9, 1.05, 1.5], 4],
  yard: [[1.6, 1.7, 10.5], [-1.9, 1.35, 2], 1]
};
/** A way through the house: from the yard into the red room, then through the inner doorway into the green one. */
const WAY = [
  [-2.6, 6.5],
  [-2.6, 2.2],
  [-2, 0.2],
  [2.4, 0]
];
/** Layer of what the bake and the rooms' pictures leave out: each ball would hide half of its own room. */
const BALLS = 2;

const LENGTHS = WAY.slice(1).map((point, i) => Math.hypot(point[0] - WAY[i][0], point[1] - WAY[i][1]));
const LENGTH = LENGTHS.reduce((sum, length) => sum + length, 0);

/** The place this share of the way along it, corners cut; straight on before its start and past its end. */
function walkTo(along) {
  const place = [0, 0],
    steps = 9;
  for (let i = 0; i < steps; i++) {
    let left = (along + (i / (steps - 1) - 0.5) * 0.12) * LENGTH,
      leg = 0;
    while (leg < LENGTHS.length - 1 && left > LENGTHS[leg]) left -= LENGTHS[leg++];
    for (const a of [0, 1]) place[a] += (WAY[leg][a] + ((WAY[leg + 1][a] - WAY[leg][a]) * left) / LENGTHS[leg]) / steps;
  }
  return place;
}

export default {
  title: 'Indirect light / 间接光',
  // Pictures of the rooms are taken over the first frames.
  history: true,
  toggles: [
    { key: 'indirect', label: 'Indirect light / 间接光', on: true },
    { key: 'reflections', label: 'Reflection probes / 反射探针', on: true },
    { key: 'hdr', label: 'Half-float sky / 高动态范围天空', on: true },
    { key: 'evening', label: 'Evening / 傍晚', on: false },
    { key: 'white', label: 'White walls / 只看光', on: false },
    { key: 'green', label: 'Green room / 绿屋', on: false },
    { key: 'yard', label: 'From the yard / 从院子看', on: false },
    { key: 'walk', label: 'Walk through / 走进走出', on: false }
  ],
  setup(lab) {
    const { kit, scene, renderer, world3d: W } = lab;
    const { IndirectLight3D, LightProbeVolume3D, ReflectionProbe3D, startLightProbeBake3D } = lab.need(
      'IndirectLight3D',
      'LightProbeVolume3D',
      'ReflectionProbe3D',
      'startLightProbeBake3D'
    );
    const noon = [-0.45, 0.55, 0.75],
      low = [-0.62, 0.16, 0.77];
    const skies = { true: kit.addSky({ sun: noon, hdr: true }), false: kit.addSky({ sun: noon }) };
    kit.addGround({ size: 200, color: 0x7f8b62, tile: 3 });
    const sun = kit.addSun({ direction: noon, cascades: 3, distance: 60 });
    // The bias is a share of the 600 metres the shadow reaches: the usual one would let the sun in along the walls.
    sun.shadow.bias = 0.0001;
    const shelter = createShelter(W);
    shelter.object.setPosition(0, 0.02, 0);
    scene.addChild(shelter.object);
    for (const ball of shelter.balls) ball.layers = BALLS;

    // Fine probes in the house, and wide ones around it. The first volume is used where both lie.
    const { halfX, halfZ, height } = SHELTER;
    const light = new IndirectLight3D();
    light.volumes.push(
      new LightProbeVolume3D({ min: [-halfX, 0, -halfZ], max: [halfX, height, halfZ], spacing: 0.5, name: 'house' }),
      new LightProbeVolume3D({ min: [-12, 0, -9], max: [12, 4, 12], spacing: 1.5, name: 'yard' })
    );
    // The sun's own way down, so that its patches on floors and walls light the right corner at every hour.
    const suns = [0, 0.25, 0.5, 0.75, 1].map(part => noon.map((value, a) => value + (low[a] - value) * part));
    // A game does this in the background, or loads what an earlier bake saved.
    const start = performance.now();
    // Small things stay out of it: a probe inside a ball would see one side of it only, and draw an edge across.
    // A room lit by one small patch of sun needs many rays: with few, soft blotches show on its walls. A yard does not.
    for (const [i, volume] of light.volumes.entries())
      startLightProbeBake3D(volume, scene, { suns, rays: i ? 256 : 1024, layerMask: ~BALLS >>> 0 }).finish();
    lab.note('probes', light.probeCount);
    lab.note('bake, ms', Math.round(performance.now() - start));
    const probes = shelter.rooms.map(
      ([minX, minY, minZ, maxX, maxY, maxZ], i) =>
        new ReflectionProbe3D({
          min: [minX, minY + 0.02, minZ],
          max: [maxX, maxY, maxZ],
          layerMask: ~BALLS >>> 0,
          name: i ? 'green room' : 'red room'
        })
    );
    scene.indirectLight = light;
    // Both rooms are taken anew within six frames.
    light.facesPerFrame = 2;

    const white = W.createStandardMaterial3D({ color: 0xc8c8c8, roughness: 0.9 });
    let view = 'red',
      walking = false,
      started = false;
    lab.onToggle((key, on) => {
      if (key === 'indirect') light.enabled = on;
      if (key === 'reflections') {
        light.reflectionProbes.splice(0, 9, ...(on ? probes : []));
        // New pictures fade in. Here they are waited for, as behind a loading screen, to compare them side by side.
        for (let i = 0; started && on && i < 30; i++) renderer.render(scene, lab.camera);
      }
      if (key === 'hdr') scene.background = scene.environment = skies[on];
      if (key === 'evening') {
        const direction = on ? low : noon;
        sun.setPosition(...direction.map(value => value * 200)).lookAt(0, 0, 0);
        W.setColor3D(sun.color, on ? 0xff9a55 : 0xfff0d8);
        sun.intensity = on ? 2 : 3;
        scene.environmentIntensity = on ? 0.22 : 0.7;
        scene.backgroundIntensity = on ? 0.35 : 1;
      }
      // The probes follow the sky and the sun by themselves. A picture only grows brighter or darker with them, so it
      // is taken anew when they have changed this much.
      if (key === 'hdr' || key === 'evening' || key === 'white') for (const probe of probes) probe.touch();
      if (key === 'white') scene.overrideMaterial = on ? white : undefined;
      if (key === 'walk') walking = on;
      if (key === 'green' || key === 'yard') view = lab.isOn('yard') ? 'yard' : lab.isOn('green') ? 'green' : 'red';
      const [eye, target, exposure] = VIEWS[view];
      renderer.exposure = exposure;
      if (!walking) lab.look(eye, target);
    });
    started = true;
    lab.onFrame((dt, time) => {
      // WebGL2 says `unavailable` here and keeps the plain ambient light.
      lab.note('indirect light', renderer.info.features.indirectLight ?? 'off');
      lab.note('pictures left', light.picturesLeft);
      if (!walking) return;
      // There and back in sixteen seconds.
      const phase = (time % 16) / 8,
        along = phase < 1 ? phase : 2 - phase,
        [x, z] = walkTo(along),
        [ax, az] = walkTo(along + 0.14);
      lab.look([x, 1.6, z], [ax, 1.35, az]);
    });
  }
};
