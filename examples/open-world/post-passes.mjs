// SPDX-License-Identifier: Apache-2.0
// Full-screen passes of an application's own, in an order it sets: mist that lies in low ground in the scene stage, a
// warm haze from its depth over it, and after the tone curve a frame of film. The scene can be drawn smaller than the
// canvas, and signs drawn after the chain stay sharp.
const LOW_MIST_WGSL = /* wgsl */ `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    if (rawDepth(uv) >= 1.0) { return color; }
    let p = worldPosition(uv);
    let far = distance(p, params.cameraPosition.xyz);
    // Thick at the ground, gone at params.custom[0].x meters; flat ground holds more of it than walls do.
    let low = 1.0 - smoothstep(0.0, params.custom[0].x, p.y);
    let amount = low * (0.6 + 0.4 * max(sceneNormal(uv).y, 0.0)) * (1.0 - exp(-far * params.custom[0].y));
    return mix(color, params.custom[1].rgb, clamp(amount, 0.0, 0.95));
}`;
const LOW_MIST_GLSL = /* glsl */ `
vec3 postPass(vec3 color, vec2 uv) {
    if (rawDepth(uv) >= 1.0) return color;
    vec3 p = worldPosition(uv);
    float far = distance(p, uCameraPosition.xyz);
    float low = 1.0 - smoothstep(0.0, uPostCustom[0].x, p.y);
    float amount = low * (0.6 + 0.4 * max(sceneNormal(uv).y, 0.0)) * (1.0 - exp(-far * uPostCustom[0].y));
    return mix(color, uPostCustom[1].rgb, clamp(amount, 0.0, 0.95));
}`;
const HAZE_WGSL = /* wgsl */ `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    if (rawDepth(uv) >= 1.0) { return color; }
    let amount = 1.0 - exp(-max(sceneDepth(uv) - params.custom[0].x, 0.0) * params.custom[0].y);
    return mix(color, params.custom[1].rgb, amount);
}`;
const HAZE_GLSL = /* glsl */ `
vec3 postPass(vec3 color, vec2 uv) {
    if (rawDepth(uv) >= 1.0) return color;
    float amount = 1.0 - exp(-max(sceneDepth(uv) - uPostCustom[0].x, 0.0) * uPostCustom[0].y);
    return mix(color, uPostCustom[1].rgb, amount);
}`;
// Colors part toward the corners and the corners darken. sceneColor reads the picture anywhere.
const FILM_WGSL = /* wgsl */ `
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let away = uv - 0.5;
    let shift = away * dot(away, away) * params.custom[0].x;
    let parted = vec3f(sceneColor(uv + shift).r, color.g, sceneColor(uv - shift).b);
    return parted * (1.0 - params.custom[0].y * smoothstep(0.2, 0.75, length(away)));
}`;
const FILM_GLSL = /* glsl */ `
vec3 postPass(vec3 color, vec2 uv) {
    vec2 away = uv - 0.5;
    vec2 shift = away * dot(away, away) * uPostCustom[0].x;
    vec3 parted = vec3(sceneColor(uv + shift).r, color.g, sceneColor(uv - shift).b);
    return parted * (1.0 - uPostCustom[0].y * smoothstep(0.2, 0.75, length(away)));
}`;

export default {
  title: 'Post passes / 后期列表',
  toggles: [
    { key: 'mist', label: 'Low mist / 低处的雾', on: true },
    { key: 'haze', label: 'Haze / 远处的霾', on: true },
    { key: 'film', label: 'Film / 胶片', on: true },
    { key: 'hazefirst', label: 'Haze first / 先画霾', on: false },
    { key: 'half', label: 'Half size / 半尺寸', on: false },
    { key: 'occlusion', label: 'Ambient occlusion / 环境遮蔽', on: false },
    { key: 'signs', label: 'Signs / 牌子', on: true }
  ],
  setup(lab) {
    const { kit, renderer } = lab;
    const { createPostPass3D } = lab.need('createPostPass3D');
    const sunWay = [0.5, 0.42, -0.35];
    renderer.exposure = 0.8;
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 300, color: 0x7f8b62, tile: 3 });
    kit.addSun({ direction: sunWay, cascades: 3, distance: 70 });
    for (let i = 0; i < 6; i++) {
      const house = kit.addHouse({
        floors: 1 + (i % 3),
        bays: 4,
        depth: 4,
        tiles: true,
        color: 0xb9a88c,
        roof: 0x7a4634
      });
      house.setPosition(i % 2 ? 11 : -11, 0, 2 - i * 9);
      house.setRotation(0, ((i % 2 ? 1 : -1) * Math.PI) / 2, 0);
    }
    kit.addTrees({ count: 40, inner: 26, outer: 90 });
    const figure = kit.addFigure({ triangles: 20000 });
    figure.object.setPosition(0.6, 0, 6.2);
    figure.speed = 0;
    lab.onFrame((dt, time) => figure.update(time));
    lab.look([-1.2, 1.7, 10], [0.4, 1.4, 0]);

    const { Mesh3D, createPlaneGeometry3D, createUnlitMaterial3D } = lab.need(
      'Mesh3D',
      'createPlaneGeometry3D',
      'createUnlitMaterial3D'
    );
    // A sign keeps its own colors: it is drawn over the finished picture, and still behind what stands before it.
    const board = new Mesh3D(
      createPlaneGeometry3D({ width: 1.4, height: 0.35 }),
      createUnlitMaterial3D({ color: 0xffd35a, toneMapped: false, side: 'double' })
    );
    board.setPosition(0.9, 1.75, 5.2);
    lab.scene.addChild(board);

    const mist = createPostPass3D({
      key: 'low-mist',
      stage: 'scene',
      order: 0,
      wgsl: LOW_MIST_WGSL,
      glsl: LOW_MIST_GLSL,
      uniforms: [1.6, 0.09, 0, 0, 0.62, 0.7, 0.78]
    });
    const haze = createPostPass3D({
      key: 'haze',
      stage: 'scene',
      order: 1,
      wgsl: HAZE_WGSL,
      glsl: HAZE_GLSL,
      uniforms: [12, 0.018, 0, 0, 1.05, 0.72, 0.42]
    });
    const film = createPostPass3D({
      key: 'film',
      stage: 'display',
      wgsl: FILM_WGSL,
      glsl: FILM_GLSL,
      uniforms: [0.02, 0.45]
    });
    renderer.postProcess.enabled = true;
    // The list holds them in any order: `order` decides.
    renderer.postProcess.passes = [film, haze, mist];
    lab.onToggle((key, on) => {
      if (key === 'mist') mist.enabled = on;
      if (key === 'haze') haze.enabled = on;
      if (key === 'film') film.enabled = on;
      if (key === 'hazefirst') haze.order = on ? -1 : 1;
      if (key === 'half') renderer.postProcess.renderScale = on ? 0.5 : 1;
      if (key === 'occlusion') renderer.postProcess.ssao = on;
      if (key === 'signs') board.visible = on;
    });
    lab.onFrame(() => {
      const { internalWidth, internalHeight, features } = renderer.info;
      lab.note('scene drawn at', internalWidth + ' x ' + internalHeight);
      for (const name of ['renderScale', 'pass:low-mist', 'pass:haze', 'pass:film'])
        lab.note(name, features[name] ?? 'not asked for');
    });
  }
};
