// SPDX-License-Identifier: Apache-2.0
// A still, procedural comparison for a perspective camera and an empty scene. The same inputs work in both hosts.
// At 16:10 compare the foamy shelf on the left, the striped reflection in the middle and the red pier on the right.
export function setupOptics(W, scene, camera) {
  camera.fov = 40;
  camera.near = 0.1;
  camera.far = 110;
  camera.setPosition(0, 2, 5).lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  const boxes = [];
  function box(x, y, z, width, height, depth, color) {
    const mesh = new W.Mesh3D(
      W.createBoxGeometry3D({ width, height, depth }),
      W.createUnlitMaterial3D({ color })
    );
    mesh.setPosition(x, y, z);
    scene.addChild(mesh);
    boxes.push(mesh);
  }
  // Low green floor, thin shelf just below the surface, submerged markers, then one foreground occluder.
  box(0, -1.1, 0, 140, 0.2, 140, 0x12402e);
  box(-33.8, -0.13, 0, 64, 0.2, 140, 0x174334);
  for (let i = 0; i < 6; i++) box(1.6, -0.9, 2 - i * 1.7, 3.2, 0.1, 0.17, 0x12ceb6);
  box(1.12, 0.37, 1.1, 0.64, 1.2, 0.6, 0xff0808);

  // Supply the reflection directly, so camera scheduling and objects reflected by accident cannot affect this test.
  // The renderer mirrors X. The dark portion behind the pier isolates any red bleeding from refraction.
  const width = 96, height = 48;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light = x >= 36 && x % 4 < 2;
      data.set(light ? [22, 104, 244, 255] : [0, 0, 0, 255], 4 * (x + y * width));
    }
  }
  const mirror = new W.Texture3D(
    { width, height, data },
    { colorSpace: 'linear', wrapS: 'clamp', wrapT: 'clamp', mipmaps: false }
  );
  const water = W.createWater3D({
    width: 140,
    depth: 140,
    segments: 4,
    reflectionSize: 0,
    amplitude: 0,
    rippleStrength: 0,
    color: 0xf6ffff,
    deepColor: 0xbcd7ce,
    thickness: 2.25,
    roughness: 0.42,
    clarity: 0.95,
    caustics: 0,
    depthFade: 30,
    foamWidth: 0.8
  });
  water.material.reflectionMap = mirror;
  water.material.reflectionDistortion = 0;
  water.material.reflectionStrength = 1.35;
  scene.addChild(water);
  function configure(mask, blur, depthTest) {
    water.material.reflectionMask = mask;
    water.material.reflectionBlur = blur;
    water.material.refractionDepthTest = depthTest;
  }
  configure.dispose = () => {
    scene.removeChild(water);
    water.dispose();
    mirror.dispose();
    for (const mesh of boxes) {
      scene.removeChild(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  };
  return configure;
}
