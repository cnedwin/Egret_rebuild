// SPDX-License-Identifier: Apache-2.0
// Lines around things and along their creases, drawn by one full-screen pass from depth and normals. The colors and
// strengths of the lines at sixteen distances are the pass's `data`. Drawn in the scene stage the lines are a part of
// the picture, and temporal antialiasing and upscaling smooth them; in the display stage they are as fine as the canvas.
const WGSL = /* wgsl */ `
fn lineAt(far: f32) -> vec4f {
    let step = clamp(far / params.custom[0].y, 0.0, 14.999);
    return mix(postData(i32(step)), postData(i32(step) + 1), fract(step));
}
fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    if (rawDepth(uv) >= 1.0) { return color; }
    let far = sceneDepth(uv);
    let normal = sceneNormal(uv);
    let here = worldPosition(uv);
    // As wide a share of the picture at every size, and never less than the next pixel.
    let width = params.size.zw * max(params.custom[0].x * params.size.y / 1080.0, 1.0);
    var edge = 0.0;
    for (var i = 0; i < 8; i++) {
        let angle = f32(i) * 0.785398;
        let there = uv + vec2f(cos(angle), sin(angle)) * width;
        // How far the neighbour lies behind this surface: a floor seen at a flat angle is no edge.
        let behind = dot(here - worldPosition(there), normal) / far;
        let sky = step(1.0, rawDepth(there));
        let crease = 1.0 - dot(normal, sceneNormal(there));
        edge += max(max(smoothstep(0.01, 0.03, behind), sky), smoothstep(0.15, 0.5, crease) * step(-0.01, behind));
    }
    let line = lineAt(far);
    return mix(color, color * line.rgb, smoothstep(0.1, 0.45, edge / 8.0) * line.w);
}`;
const GLSL = /* glsl */ `
vec4 lineAt(float far) {
    float step = clamp(far / uPostCustom[0].y, 0.0, 14.999);
    return mix(postData(int(step)), postData(int(step) + 1), fract(step));
}
vec3 postPass(vec3 color, vec2 uv) {
    if (rawDepth(uv) >= 1.0) return color;
    float far = sceneDepth(uv);
    vec3 normal = sceneNormal(uv), here = worldPosition(uv);
    vec2 width = uSize.zw * max(uPostCustom[0].x * uSize.y / 1080.0, 1.0);
    float edge = 0.0;
    for (int i = 0; i < 8; i++) {
        float angle = float(i) * 0.785398;
        vec2 there = uv + vec2(cos(angle), sin(angle)) * width;
        float behind = dot(here - worldPosition(there), normal) / far;
        float sky = step(1.0, rawDepth(there));
        float crease = 1.0 - dot(normal, sceneNormal(there));
        edge += max(max(smoothstep(0.01, 0.03, behind), sky), smoothstep(0.15, 0.5, crease) * step(-0.01, behind));
    }
    vec4 line = lineAt(far);
    return mix(color, color * line.rgb, smoothstep(0.1, 0.45, edge / 8.0) * line.w);
}`;

export default {
  title: 'Outlines / 轮廓线',
  toggles: [
    { key: 'lines', label: 'Lines / 轮廓线', on: true },
    { key: 'display', label: 'After the tone curve / 画在成品上', on: false },
    { key: 'warm', label: 'Warm lines / 暖色线条', on: false },
    { key: 'half', label: 'Half size / 半尺寸', on: false },
    { key: 'jitter', label: 'Jitter / 抖动', on: false }
  ],
  setup(lab) {
    const { kit, renderer } = lab;
    const { createPostPass3D } = lab.need('createPostPass3D');
    const sun = [0.5, 0.42, 0.35];
    renderer.exposure = 0.9;
    kit.addSky({ sun });
    kit.addGround({ size: 300, color: 0x8d9a6c, tile: 3 });
    kit.addSun({ direction: sun, distance: 70 });
    for (let i = 0; i < 4; i++) {
      const house = kit.addHouse({ floors: 1 + (i % 3), bays: 4, depth: 4, color: [0xc9b795, 0xb89a80][i % 2] });
      house.setPosition(i % 2 ? 9.5 : -9.5, 0, -2 - Math.floor(i / 2) * 13);
      house.setRotation(0, ((i % 2 ? 1 : -1) * Math.PI) / 2, 0);
    }
    kit.addTrees({ count: 30, inner: 24, outer: 80 });
    const figure = kit.addFigure({ triangles: 20000 });
    figure.object.setPosition(0.3, 0, 5);

    // rgb and strength at every eighth meter: dark and firm near by, bluish and faint far away.
    const lines = new Float32Array(16 * 4);
    const draw = warm => {
      for (let i = 0; i < 16; i++) {
        const far = i / 15;
        lines.set(warm ? [0.5, 0.16 + 0.3 * far, 0.05 + 0.3 * far] : [0.04, 0.05 + 0.3 * far, 0.08 + 0.5 * far], i * 4);
        lines[i * 4 + 3] = 1 - 0.75 * far;
      }
    };
    const make = stage =>
      createPostPass3D({
        key: 'outline-' + stage,
        stage,
        wgsl: WGSL,
        glsl: GLSL,
        // How far to either side a line reaches, in pixels of a picture 1080 high; meters between two colors.
        uniforms: [1.2, 8],
        data: lines
      });
    const inScene = make('scene'),
      onDisplay = make('display');
    renderer.postProcess.enabled = true;
    renderer.postProcess.bloom = false;
    renderer.postProcess.passes = [inScene, onDisplay];
    const choose = () => {
      inScene.enabled = lab.isOn('lines') && !lab.isOn('display');
      onDisplay.enabled = lab.isOn('lines') && lab.isOn('display');
    };
    const at = [-1.4, 1.7, 9.5],
      to = [0.3, 1.5, 0];
    lab.look(at, to);
    lab.onToggle((key, on) => {
      choose();
      if (key === 'warm') draw(on);
      if (key === 'half') renderer.postProcess.renderScale = on ? 0.5 : 1;
      if (key === 'jitter' && !on) lab.look(at, to);
    });
    // Up to half a pixel to each side and frame by frame, as temporal antialiasing moves the picture: lines that hold
    // still under this hold still under it.
    let turn = 0;
    lab.onFrame((dt, time) => {
      figure.update(time);
      if (lab.isOn('jitter')) {
        const pixel = (2 * Math.tan((lab.camera.fov * Math.PI) / 360) * 10) / lab.canvas.height,
          x = [0, -0.5, 0.5, -0.25, 0.25, -0.375, 0.125, 0.375][turn % 8] * pixel,
          y = [-0.17, 0.17, -0.39, -0.06, 0.28, -0.28, 0.06, 0.39][turn % 8] * pixel;
        lab.look(at, [to[0] + x, to[1] + y, to[2]]);
        turn++;
      }
      for (const name of ['pass:outline-scene', 'pass:outline-display'])
        lab.note(name, renderer.info.features[name] ?? 'not asked for');
    });
  }
};
