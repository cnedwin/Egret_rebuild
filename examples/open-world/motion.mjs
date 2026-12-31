// SPDX-License-Identifier: Apache-2.0
// Character motion: a person walks a circle by the root motion of its clip, keeps both hands on a weapon, watches a
// moving light, breathes and takes a blow, while hair, ribbons, sash and coat swing around the body. Each switch takes
// one part away. The marks on the ground are where the clip plants the feet.
import { WALK, createWalker, stepMarks } from './motion/walker.mjs';

const PARTS = ['travel', 'layers', 'look', 'hand', 'springs', 'wind'];

export default {
  title: 'Character motion / 角色动作',
  toggles: [
    { key: 'travel', label: 'Root motion / 根运动', on: true },
    { key: 'layers', label: 'Breath and blow / 呼吸与受击', on: true },
    { key: 'look', label: 'Look at the light / 注视', on: true },
    { key: 'hand', label: 'Left hand on the weapon / 左手扶兵器', on: true },
    { key: 'springs', label: 'Hair and cloth / 头发与衣物', on: true },
    { key: 'wind', label: 'Wind / 风', on: false },
    { key: 'follow', label: 'Camera follows / 镜头跟随', on: true },
    { key: 'crowd', label: 'Twelve walkers / 十二个人', on: false }
  ],
  setup(lab) {
    const { kit, scene } = lab,
      W = lab.world3d;
    lab.need('createRootMotion3D', 'createLimbIK3D', 'createLookAt3D', 'createSpringBones3D', 'createAdditiveLayer3D');
    const sunWay = [0.6, 0.7, 0.75];
    lab.renderer.exposure = 0.85;
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 80, tile: 3, color: 0x8b8272 });
    kit.addSun({ direction: sunWay, cascades: 2, distance: 16 });
    const walker = createWalker(W, kit);
    scene.addChild(walker.object);

    const paint = W.createStandardMaterial3D({ color: 0xe8dcc0, roughness: 1 }),
      disc = W.createCylinderGeometry3D({ radiusTop: 0.07, radiusBottom: 0.07, height: 0.004, radialSegments: 24 });
    for (const { at } of stepMarks()) {
      const mark = new W.Mesh3D(disc, paint);
      mark.setPosition(at[0], 0.002, at[2]);
      mark.receiveShadow = true;
      scene.addChild(mark);
    }
    const light = new W.Mesh3D(
      W.createSphereGeometry3D({ radius: 0.045, widthSegments: 24, heightSegments: 16 }),
      W.createStandardMaterial3D({ color: 0xffd27a, emissive: 0xffb84a, emissiveIntensity: 3 })
    );
    scene.addChild(light);
    walker.look.target = light;

    const { object, springs } = walker,
      crowd = [];
    /** One part of one walker, on or off. */
    const set = (who, key, on) => {
      if (key === 'travel') who.on.travel = on;
      if (key === 'layers') who.breathing.weight = on ? 1 : 0;
      if (key === 'look') who.look.weight = on ? 1 : 0;
      if (key === 'hand') who.hand.weight = on ? 1 : 0;
      if (key === 'springs') who.springs.weight = on ? 1 : 0;
      if (key === 'wind') who.springs.wind.set(on ? [-3.5, 0, 0.8] : [0, 0, 0]);
    };
    /** Eleven more, each on a circle of its own and at its own place in the stride. */
    const gather = () => {
      for (let i = 1; i < 12; i++) {
        const other = createWalker(W, kit, { triangles: 20000 }),
          place = new W.Object3D();
        place.setPosition(((i % 4) - 1) * 4.2, 0, -4.2 * Math.floor(i / 4)).setRotation(0, i * 2.1, 0);
        place.addChild(other.object);
        scene.addChild(place);
        other.look.target = light;
        for (const key of PARTS) set(other, key, lab.isOn(key));
        other.update(i * 0.37);
        crowd.push({ walker: other, place });
      }
    };
    let time = 0,
      follow = true,
      blows = true,
      nextBlow = 2.4;
    const lap = WALK.strides * WALK.seconds;
    lab.onFrame(dt => {
      time += dt;
      // The light circles the character, a little faster than it walks, so that it also passes behind.
      const around = 2 * Math.atan2(object.quaternion[1], object.quaternion[3]) + Math.sin(time * 0.75) * 2.7;
      light.setPosition(
        object.position[0] + Math.sin(around) * 1.1,
        1.65 + 0.35 * Math.sin(time * 1.3),
        object.position[2] + Math.cos(around) * 1.1
      );
      if (blows && time >= nextBlow) {
        nextBlow += 3.5;
        walker.hit.reset().play();
      }
      walker.update(dt);
      if (lab.isOn('crowd')) for (const other of crowd) other.walker.update(dt);
      lab.note('lap / 圈', (time / lap).toFixed(2));
      if (lab.isOn('crowd')) lab.look([1.5, 4.6, 8.5], [1.8, 0.4, -2.5]);
      else if (follow) {
        const [x, , z] = object.position;
        lab.look([x + 1.35, 1.55, z + 2.15], [x, 1.08, z]);
      } else lab.look([WALK.radius + 1.6, 2.5, 5.2], [WALK.radius, 0.75, 0]);
    });
    lab.note('chains and links / 弹簧链与节', `${springs.chainCount} / ${springs.linkCount}`);
    lab.onToggle((key, on) => {
      set(walker, key, on);
      for (const other of crowd) set(other.walker, key, on);
      if (key === 'layers') blows = on;
      if (key === 'follow') follow = on;
      if (key === 'crowd') {
        if (on && crowd.length === 0) gather();
        for (const other of crowd) other.place.visible = on;
      }
    });
    lab.walker = walker;
  }
};
