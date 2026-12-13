// SPDX-License-Identifier: Apache-2.0
// One render per change. The workbench never runs a second game loop for a static model.
export function modelView(E: any, app: any, model: any) {
  const scene = new E.Scene3D();
  scene.background = [0.016, 0.039, 0.078];
  const camera = E.createPerspectiveCamera3D({ fov: 36, near: 0.01, far: 200 });
  const bounds = E.computeObjectBounds3D(model);
  const span = [0, 1, 2].map(i => bounds[i + 3] - bounds[i]);
  const radius = Math.hypot(...span) / 2;
  if (!Number.isFinite(radius) || radius <= 0) throw new Error('模型没有可见的范围');
  // Fit the visible mesh, including thin fins and wide wings. An enclosing sphere can leave most of
  // a side view empty. Static GLBs have no skin or morph targets, so transform their vertices once.
  const vertices: number[] = [];
  const center = span.map((d, i) => bounds[i] + d / 2);
  model.traverse((node: any) => {
    const position = node.geometry?.getAttribute('position');
    if (position?.itemSize !== 3) return;
    const m = node.matrixWorld,
      p = position.data;
    for (let j = 0; j < p.length; j += 3) {
      for (let i = 0; i < 3; i++)
        vertices.push((m[i] * p[j] + m[i + 4] * p[j + 1] + m[i + 8] * p[j + 2] + m[i + 12] - center[i]) / radius);
    }
  });
  const offset = new E.Object3D();
  offset.setPosition(...span.map((d, i) => -(bounds[i] + d / 2)));
  offset.addChild(model);
  const pivot = new E.Object3D();
  pivot.addChild(offset);
  pivot.setScale(1 / radius);
  scene.addChild(pivot);
  app.renderer.toneMapping = 'aces';
  app.renderer.exposure = 0.94;
  if (app.renderer.postProcess) {
    app.renderer.postProcess.bloomIntensity = 0.32;
    app.renderer.postProcess.bloomThreshold = 1.05;
  }
  scene.addChild(E.createHemisphereLight3D({ color: 0xd1e0ff, groundColor: 0xa798ad, intensity: 0.55 }));
  for (const [x, y, z, color, intensity] of [
    [-6, 7, 4, 0xffdfb3, 2.2],
    [3, 3, -6, 0x95dfff, 1.75],
    [4, 1, 3, 0xc1d6ff, 0.36]
  ]) {
    const light = E.createDirectionalLight3D({ color, intensity });
    light.setPosition(x, y, z).lookAt(0, 0, 0);
    scene.addChild(light);
  }
  return (yaw: number, pitch: number, zoom: number) => {
    const renderer = app.renderer;
    renderer.resizeToDisplaySize(Math.min(devicePixelRatio || 1, 2));
    camera.aspect = renderer.canvas.width / Math.max(1, renderer.canvas.height);
    const a = (yaw * Math.PI) / 180,
      b = (pitch * Math.PI) / 180;
    const sa = Math.sin(a),
      ca = Math.cos(a),
      sb = Math.sin(b),
      cb = Math.cos(b);
    const halfHeight = Math.tan(Math.PI / 10) * 0.84;
    let fit = 0,
      nearest = 0;
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i],
        y = vertices[i + 1],
        z = vertices[i + 2];
      const along = x * sa + z * ca;
      const depth = along * cb + y * sb;
      nearest = Math.max(nearest, depth);
      fit = Math.max(
        fit,
        depth + Math.max(Math.abs(x * ca - z * sa) / camera.aspect, Math.abs(y * cb - along * sb)) / halfHeight
      );
    }
    const distance = Math.max(nearest + 0.06, (fit || 3.36) / zoom);
    camera.setPosition(distance * sa * cb, distance * sb, distance * ca * cb);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  };
}
