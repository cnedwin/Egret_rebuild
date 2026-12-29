// SPDX-License-Identifier: Apache-2.0
// Large textures by levels: forty 4096 x 4096 maps, 640 MiB in all, on twenty blocks beside a road. Each is opened with
// a picture 128 texels wide, and sharpens to what the screen shows while the camera walks up and down.
import { drawSlabs, slabTexture } from './textures/stone.mjs';

const STONES = [
  [0.34, 0.3, 0.25],
  [0.2, 0.21, 0.23],
  [0.38, 0.22, 0.15]
];
const COUNT = 20;
const MIB = 1048576;

export default {
  title: 'Texture levels / 贴图逐级加载',
  toggles: [
    { key: 'levels', label: 'Large levels / 大级别', on: true },
    { key: 'normals', label: 'BC5 normal maps / BC5 法线', on: true },
    { key: 'tight', label: '64 MiB budget / 64 MiB 预算', on: false },
    { key: 'walk', label: 'Walk / 走动', on: true }
  ],
  async setup(lab) {
    const { kit, scene, renderer, camera } = lab;
    const { Mesh3D, Texture3D, createBoxGeometry3D, createStandardMaterial3D, createStreamedTexture3D } = lab.need(
      'Mesh3D',
      'Texture3D',
      'createBoxGeometry3D',
      'createStandardMaterial3D',
      'createStreamedTexture3D'
    );
    const { textureStreaming } = renderer,
      info = renderer.info.textureStreaming;
    renderer.exposure = 1.1;
    const sunWay = [0.45, 0.8, 0.5];
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 300, color: 0x857a66 });
    kit.addSun({ direction: sunWay, distance: 60, cascades: 2 });

    const slabs = drawSlabs(lab.seeded, STONES),
      box = createBoxGeometry3D({ width: 6, height: 6, depth: 6 }),
      sampling = { wrapS: 'repeat', wrapT: 'repeat', anisotropy: 8 },
      blocks = [];
    for (let i = 0; i < COUNT; i++) {
      const map = await createStreamedTexture3D(
        slabTexture(slabs.colour[i % STONES.length], 'colour', lab.seeded(1000 + i)),
        { ...sampling, name: 'stone ' + i }
      );
      const normalMap = await createStreamedTexture3D(slabTexture(slabs.normal, 'normal', lab.seeded(1000 + i)), {
        ...sampling,
        name: 'stone normals ' + i
      });
      // The same picture as it is before any larger level is read, for the switch.
      const small = new Texture3D(map.source, { ...sampling, colorSpace: map.colorSpace }),
        smallNormals = new Texture3D(normalMap.source, sampling);
      const material = createStandardMaterial3D({ map, normalMap, roughness: 0.85 }),
        mesh = new Mesh3D(box, material);
      mesh.setPosition((i % 2 ? 1 : -1) * 5.2, 3, -Math.floor(i / 2) * 8);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.addChild(mesh);
      blocks.push({ material, map, normalMap, small, smallNormals });
    }

    const place = z => camera.setPosition(0.4, 1.7, z).lookAt(-1.5, 1.7, z - 6);
    const dress = () => {
      for (const { material, map, normalMap, small, smallNormals } of blocks) {
        material.map = lab.isOn('levels') ? map : small;
        material.normalMap = lab.isOn('normals') ? (lab.isOn('levels') ? normalMap : smallNormals) : undefined;
      }
    };
    lab.onToggle(key => {
      if (key === 'tight') textureStreaming.budgetBytes = (lab.isOn('tight') ? 64 : 512) * MIB;
      if (key === 'levels' || key === 'normals') dress();
    });

    // One picture for one address: the levels of the first view are there before it is shown.
    place(2);
    for (let quiet = 0, frame = 0; quiet < 10 && frame < 2000; frame++) {
      renderer.render(scene, camera);
      await new Promise(requestAnimationFrame);
      quiet = info.waiting || info.loading ? 0 : quiet + 1;
    }

    let walked = 0;
    lab.onFrame(dt => {
      if (lab.isOn('walk')) {
        walked += dt;
        place(2 - 38 * (1 - Math.cos(walked * 0.16)));
      }
      const mib = bytes => (bytes / MIB).toFixed(1) + ' MiB';
      lab.note('textures held / 贴图显存', `${mib(info.residentBytes)} / ${mib(textureStreaming.budgetBytes)}`);
      lab.note('most held / 显存最高', mib(info.peakBytes));
      lab.note('longest upload / 单帧上传最长', info.peakUploadMs.toFixed(2) + ' ms');
      lab.note(
        'waiting, unsupported, failed / 等待、不支持、失败',
        `${info.waiting}, ${info.unsupported}, ${info.failures}`
      );
      lab.note('levels held back / 预算少给的级数', info.budgetBias);
    });
  }
};
