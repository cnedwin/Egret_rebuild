// SPDX-License-Identifier: Apache-2.0
// Lines where the depth or the surface normal changes from one pixel to the next, drawn by one pass in the scene
// stage and by another in the display stage. The first takes part in everything that follows it: exposure, bloom and
// smoothing. The second lies on the finished picture and stays as dark and as sharp as it was asked to be. A streak
// along the camera's own movement shows what `cameraVelocity` gives without a scene that writes velocities.
const EDGE_WGSL = /* wgsl */ `
/** 1 on a line, 0 beside it. Lines are a pixel of the scene wide, whatever size it was drawn at. */
fn edgeAt(uv: vec2f) -> f32 {
    let t = params.custom[0].x / params.resolution.xy;
    let near = sceneDepth(uv);
    let l = sceneDepth(uv - vec2f(t.x, 0.0));
    let r = sceneDepth(uv + vec2f(t.x, 0.0));
    let u = sceneDepth(uv - vec2f(0.0, t.y));
    let d = sceneDepth(uv + vec2f(0.0, t.y));
    // A slope changes the depth evenly: only a bend or a step is an edge, measured by how far away it is.
    let bend = max(l + r - 2.0 * near, u + d - 2.0 * near) / near;
    let n = sceneNormal(uv);
    let turn = 1.0 - min(dot(n, sceneNormal(uv + vec2f(t.x, 0.0))), dot(n, sceneNormal(uv + vec2f(0.0, t.y))));
    let line = max(smoothstep(0.02, 0.06, bend), smoothstep(0.25, 0.5, turn));
    // Lines fade out before they would crowd together in the distance.
    return line * (1.0 - smoothstep(params.custom[0].y * 0.5, params.custom[0].y, near));
}
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    return mix(color, params.custom[1].rgb, edgeAt(uv) * params.custom[0].z);
}`;
const EDGE_GLSL = /* glsl */ `
float edgeAt(vec2 uv) {
    vec2 t = uPostCustom[0].x / uResolution.xy;
    float near = sceneDepth(uv);
    float l = sceneDepth(uv - vec2(t.x, 0.0)), r = sceneDepth(uv + vec2(t.x, 0.0));
    float u = sceneDepth(uv - vec2(0.0, t.y)), d = sceneDepth(uv + vec2(0.0, t.y));
    float bend = max(l + r - 2.0 * near, u + d - 2.0 * near) / near;
    vec3 n = sceneNormal(uv);
    float turn = 1.0 - min(dot(n, sceneNormal(uv + vec2(t.x, 0.0))), dot(n, sceneNormal(uv + vec2(0.0, t.y))));
    float line = max(smoothstep(0.02, 0.06, bend), smoothstep(0.25, 0.5, turn));
    return line * (1.0 - smoothstep(uPostCustom[0].y * 0.5, uPostCustom[0].y, near));
}
vec3 postPass(vec3 color, vec2 uv) {
    return mix(color, uPostCustom[1].rgb, edgeAt(uv) * uPostCustom[0].z);
}`;
const STREAK_WGSL = /* wgsl */ `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let along = cameraVelocity(uv) * params.custom[0].x;
    var sum = color;
    for (var i = 1; i < 8; i++) { sum += sceneColor(uv - along * f32(i) / 8.0); }
    return sum / 8.0;
}`;
const STREAK_GLSL = /* glsl */ `
vec3 postPass(vec3 color, vec2 uv) {
    vec2 along = cameraVelocity(uv) * uPostCustom[0].x;
    vec3 sum = color;
    for (int i = 1; i < 8; i++) sum += sceneColor(uv - along * float(i) / 8.0);
    return sum / 8.0;
}`;

export default {
  title: 'Outlines in two stages / 两个阶段的轮廓线',
  toggles: [
    { key: 'scene', label: 'Lines in the scene / 画在场景里', on: true },
    { key: 'display', label: 'Lines on the picture / 画在成品上', on: false },
    { key: 'streak', label: 'Camera streak / 镜头拖影', on: false },
    { key: 'orbit', label: 'Move the camera / 镜头移动', on: false },
    { key: 'half', label: 'Half size / 半尺寸', on: false },
    { key: 'bloom', label: 'Bloom / 泛光', on: false }
  ],
  setup(lab) {
    const { kit, renderer } = lab;
    const { createPostPass3D } = lab.need('createPostPass3D');
    const sunWay = [0.5, 0.42, 0.35];
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 200, color: 0x9aa27c, tile: 3 });
    kit.addSun({ direction: sunWay, cascades: 3, distance: 60 });
    for (let i = 0; i < 4; i++) {
      const house = kit.addHouse({
        floors: 1 + (i % 3),
        bays: 4,
        depth: 4,
        tiles: true,
        color: 0xcdbfa2,
        roof: 0x8a4a3a
      });
      house.setPosition(i % 2 ? 9 : -9, 0, -2 - i * 7);
      house.setRotation(0, ((i % 2 ? 1 : -1) * Math.PI) / 2, 0);
    }
    kit.addTrees({ count: 20, inner: 20, outer: 60 });
    const figure = kit.addFigure({ triangles: 20000 });
    figure.object.setPosition(0.3, 0, 5);
    figure.speed = 0;
    lab.onFrame((dt, time) => figure.update(time));
    lab.look([-1.6, 1.8, 9], [0.4, 1.2, 0]);

    const lines = (key, stage, color, strength) =>
      createPostPass3D({
        key,
        stage,
        wgsl: EDGE_WGSL,
        glsl: EDGE_GLSL,
        // Reach in pixels, distance at which lines are gone, strength; then their color.
        uniforms: [1, 60, strength, 0, ...color]
      });
    const inScene = lines('line-scene', 'scene', [0.02, 0.015, 0.03], 0.9),
      onPicture = lines('line-display', 'display', [0.75, 0.1, 0.08], 1),
      streak = createPostPass3D({
        key: 'streak',
        stage: 'hdr',
        wgsl: STREAK_WGSL,
        glsl: STREAK_GLSL,
        uniforms: [1.5]
      });
    onPicture.enabled = streak.enabled = false;
    renderer.postProcess.enabled = true;
    renderer.postProcess.bloom = false;
    renderer.postProcess.passes = [inScene, streak, onPicture];
    let orbit = false;
    lab.onFrame((dt, time) => {
      if (orbit) lab.look([-1.6 + Math.sin(time * 2) * 1.5, 1.8, 9], [0.4, 1.2, 0]);
      for (const name of ['pass:line-scene', 'pass:line-display', 'pass:streak', 'msaa'])
        lab.note(name, renderer.info.features[name] ?? 'not asked for');
    });
    lab.onToggle((key, on) => {
      if (key === 'scene') inScene.enabled = on;
      if (key === 'display') onPicture.enabled = on;
      if (key === 'streak') streak.enabled = on;
      if (key === 'orbit') orbit = on;
      if (key === 'half') renderer.postProcess.renderScale = on ? 0.5 : 1;
      if (key === 'bloom') renderer.postProcess.bloom = on;
    });
  }
};
