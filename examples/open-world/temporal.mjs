// SPDX-License-Identifier: Apache-2.0
// What flickers when pixels are few: hair, grass, a wire fence, thin railings, a person running past and turning
// blades. The first two switches gather frames and draw the scene smaller; the others set the camera and things going.
const TAU = Math.PI * 2;
const SWAY = /* wgsl */ `
fn customVertex(world: vec3f, position: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    let time = material.custom[0].x;
    let bend = position.y * position.y * 0.35;
    return world + vec3f(sin(time * 1.7 + world.x * 0.8 + world.z * 0.3), 0.0, cos(time * 1.3 + world.z * 0.9) * 0.5) * bend;
}`;
const SWAY_GLSL = /* glsl */ `
vec3 customVertex(vec3 world, vec3 position, vec3 normal, vec2 uv, vec4 color) {
    float time = uCustom[0].x;
    float bend = position.y * position.y * 0.35;
    return world + vec3(sin(time * 1.7 + world.x * 0.8 + world.z * 0.3), 0.0, cos(time * 1.3 + world.z * 0.9) * 0.5) * bend;
}`;

/** A texture whose alpha is where `inside(u, v)`, from 0 to 1, is above a half. */
function cutout(W, width, height, color, inside) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4,
        [cover, shade = 1] = inside((x + 0.5) / width, (y + 0.5) / height);
      for (let i = 0; i < 3; i++) data[at + i] = Math.min(255, color[i] * shade);
      data[at + 3] = Math.min(1, Math.max(0, cover)) * 255;
    }
  return new W.Texture3D({ width, height, data }, { colorSpace: 'srgb', anisotropy: 8 });
}

export default {
  title: 'Temporal anti-aliasing and upscaling / 时间抗锯齿与超采样',
  // The picture is made of the frames before it, so none may be skipped.
  history: true,
  toggles: [
    { key: 'temporal', label: 'Gather frames / 时间抗锯齿', on: true },
    { key: 'smaller', label: 'Draw at 67% / 内部 67%', on: true },
    { key: 'half', label: 'Draw at 50% / 内部 50%', on: false },
    { key: 'msaa', label: '4x multisampling / 4 倍多重采样', on: false },
    { key: 'camera', label: 'Slow camera / 镜头慢移', on: false },
    { key: 'cuts', label: 'Camera cuts / 镜头切换', on: false },
    { key: 'move', label: 'Movement / 动作', on: true }
  ],
  setup(lab) {
    const { kit, renderer, scene } = lab,
      W = lab.world3d,
      random = lab.seeded(5);
    const sunWay = [0.5, 0.6, 0.7];
    renderer.exposure = 0.85;
    kit.addSky({ sun: sunWay });
    kit.addGround({ size: 200, tile: 2, color: 0x8b8272 });
    kit.addSun({ direction: sunWay, cascades: 3, distance: 60 });

    // A railing of bars a centimetre and a half thick, and a fence of wire that is cut out of one square.
    const iron = W.createStandardMaterial3D({ color: 0x2b2d30, roughness: 0.6, metallic: 0.6 }),
      bars = new W.InstancedMesh3D(
        W.createCylinderGeometry3D({ radiusTop: 0.0075, radiusBottom: 0.0075, height: 1.1, radialSegments: 6 }),
        iron,
        120
      ),
      place = new Float32Array(16);
    for (let i = 0; i < 120; i++) {
      place.fill(0);
      place[0] = place[5] = place[10] = place[15] = 1;
      place.set([-6 + i * 0.1, 0.55, -3], 12);
      bars.setMatrixAt(i, place);
    }
    bars.castShadow = bars.receiveShadow = true;
    scene.addChild(bars);
    for (const y of [0.1, 1.1]) {
      const rail = new W.Mesh3D(W.createBoxGeometry3D({ width: 12, height: 0.03, depth: 0.03 }), iron);
      rail.setPosition(-0.05, y, -3);
      rail.castShadow = true;
      scene.addChild(rail);
    }
    const wire = W.createStandardMaterial3D({
      map: cutout(W, 128, 128, [150, 155, 160], (u, v) => {
        const line = t => Math.abs((((t % 1) + 1) % 1) - 0.5) * 2;
        return [(Math.max(line(u + v), line(u - v)) - 0.9) * 10 + 0.5];
      }),
      roughness: 0.5,
      metallic: 0.5,
      alphaMode: 'mask',
      alphaCutoff: 0.5,
      side: 'double'
    });
    const fence = new W.Mesh3D(W.createPlaneGeometry3D({ width: 6, height: 2.4 }), wire),
      squares = fence.geometry.getAttribute('uv');
    for (let i = 0; i < squares.data.length; i += 2) {
      squares.data[i] *= 60;
      squares.data[i + 1] *= 24;
    }
    squares.touch();
    fence.setPosition(5.5, 1.2, -5);
    fence.castShadow = true;
    scene.addChild(fence);

    // Grass that a hook sways.
    const blade = W.createGeometry3D({
      positions: [-0.006, 0, 0, 0.006, 0, 0, -0.0045, 0.2, 0.01, 0.0045, 0.2, 0.01, 0, 0.42, 0.05],
      normals: [0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6],
      uvs: [0, 0, 1, 0, 0, 0.5, 1, 0.5, 0.5, 1],
      indices: [0, 1, 3, 0, 3, 2, 2, 3, 4]
    });
    const green = W.createStandardMaterial3D({ color: 0x64862f, roughness: 0.8, side: 'double' }),
      sway = W.createCustomShader3D({ key: 'example-sway', wgslVertex: SWAY, glslVertex: SWAY_GLSL });
    green.shader = sway;
    const grass = new W.InstancedMesh3D(blade, green, 30000);
    for (let i = 0; i < grass.capacity; i++) {
      const turn = random() * TAU,
        size = 0.6 + random() * 0.9;
      place.fill(0);
      place[0] = place[10] = Math.cos(turn) * size;
      place[8] = Math.sin(turn) * size;
      place[2] = -place[8];
      place[5] = size;
      place[15] = 1;
      place.set([(random() - 0.5) * 16, 0, -3.4 - random() * 9], 12);
      grass.setMatrixAt(i, place);
    }
    grass.receiveShadow = true;
    scene.addChild(grass);

    // Three blades on a post.
    const wheel = new W.Object3D();
    wheel.setPosition(-3.6, 3, -7);
    scene.addChild(wheel);
    const white = W.createStandardMaterial3D({ color: 0xd8d4c8, roughness: 0.7 });
    for (let i = 0; i < 3; i++) {
      const arm = new W.Object3D(),
        wing = new W.Mesh3D(W.createBoxGeometry3D({ width: 0.16, height: 1.7, depth: 0.02 }), white);
      arm.setRotation(0, 0, (i * TAU) / 3);
      wing.setPosition(0, 0.95, 0);
      wing.castShadow = true;
      arm.addChild(wing);
      wheel.addChild(arm);
    }
    const post = new W.Mesh3D(
      W.createCylinderGeometry3D({ radiusTop: 0.05, radiusBottom: 0.08, height: 3, radialSegments: 16 }),
      iron
    );
    post.setPosition(-3.6, 1.5, -7.1);
    scene.addChild(post);

    // One person stands near with loose strands of hair about the head, and one runs behind.
    const near = kit.addFigure({ triangles: 60000, hair: 0x2a1c14 }),
      runner = kit.addFigure({ triangles: 40000, coat: 0x5a2a26, phase: 1 });
    near.object.setPosition(0.75, 0, 0.6);
    near.object.setRotation(0, -0.5, 0);
    near.speed = 0;
    runner.speed = 1;
    const strands = [];
    for (let i = 0; i < 26; i++)
      strands.push([random(), 0.012 + random() * 0.02, random() * TAU, 0.45 + random() * 0.55]);
    const hair = W.createStandardMaterial3D({
      map: cutout(W, 256, 512, [66, 44, 30], (u, v) => {
        let cover = 0,
          shade = 1;
        for (const [x, wide, phase, long] of strands) {
          const away = Math.abs(u - x - Math.sin(v * 5 + phase) * 0.03),
            here = ((wide * (1 - v / long)) / 2 - away) * 256 + 0.5;
          if (v < long && here > cover) {
            cover = here;
            shade = 0.8 + x * 0.7;
          }
        }
        return [cover, shade];
      }),
      roughness: 0.55,
      alphaMode: 'mask',
      alphaCutoff: 0.5,
      side: 'double'
    });
    for (let i = 0; i < 18; i++) {
      // From temple to temple by the back of the head; the face looks along +Z.
      const around = Math.PI * (0.3 + (1.4 * i) / 17),
        card = new W.Mesh3D(W.createPlaneGeometry3D({ width: 0.09, height: 0.4 }), hair);
      card.setPosition(Math.sin(around) * 0.115, 0, Math.cos(around) * 0.115);
      card.setRotation(-0.12, around, 0);
      near.bones.head.addChild(card);
    }

    const { postProcess } = renderer,
      temporal = lab.has('createTemporalAA3D') && 'temporal' in postProcess ? lab.web.createTemporalAA3D() : undefined;
    postProcess.enabled = true;
    if (!temporal) lab.note('temporal', 'this backend does not gather frames; the switches for it change nothing');

    const views = [
      { from: [0.2, 1.6, 2.6], to: [0.1, 1.25, -4] },
      { from: [-3, 1.1, 1.2], to: [2, 0.9, -5] }
    ];
    let view = 0,
      time = 0,
      still = 0;
    const look = () => {
      const { from, to } = views[view],
        slide = lab.isOn('camera') ? Math.sin(still * 0.5) * 0.5 : 0;
      lab.look([from[0] + slide, from[1], from[2]], [to[0] + slide, to[1], to[2]]);
    };
    const pose = () => {
      near.update(time);
      runner.update(time * 1.6);
      // A long narrow loop, so that nobody jumps from one end to the other.
      const way = time * 0.7;
      runner.object.setPosition(Math.sin(way) * 5, 0, -1.9 + Math.cos(way) * 0.7);
      runner.object.setRotation(0, Math.atan2(Math.cos(way) * 5, -Math.sin(way) * 0.7), 0);
      wheel.setRotation(0, 0, time * 3);
      sway.uniforms[0] = time;
    };
    pose();
    look();
    lab.onFrame(dt => {
      still += dt;
      if (lab.isOn('move')) {
        time += dt;
        pose();
      }
      const next = lab.isOn('cuts') ? Math.floor(still / 1.5) % 2 : 0;
      if (next !== view) {
        view = next;
        temporal?.reset();
      }
      look();
    });
    const size = () => {
      if ('renderScale' in postProcess)
        postProcess.renderScale = lab.isOn('half') ? 0.5 : lab.isOn('smaller') ? 0.67 : 1;
    };
    lab.onToggle((key, on) => {
      if (key === 'temporal' && temporal) postProcess.temporal = on ? temporal : undefined;
      if (key === 'smaller' || key === 'half') size();
      if (key === 'msaa') Object.assign(postProcess, { msaa: on, fxaa: false });
    });
  }
};
