// SPDX-License-Identifier: Apache-2.0
// Deterministic World3D scenes rendered by tools/verify-world3d.mjs on both backends.
// Each case returns a scene and camera built only from the public world3d entry.
export async function verifyTextureSourceReplacement(W, renderer) {
  const camera = W.createOrthographicCamera3D({ height: 2, aspect: 1, near: 0.1, far: 10 });
  camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
  const geometry = W.createPlaneGeometry3D({ width: 1, height: 1 });
  const source = new W.RenderTarget3D(16, 16);
  const output = new W.RenderTarget3D(16, 16);
  const pixels = { width: 1, height: 1, data: new Uint8Array([255, 0, 0, 128]) };
  const mutable = new W.Texture3D(pixels, { mipmaps: false });
  const sourceMaterial = W.createUnlitMaterial3D({ color: 0xff0000, opacity: 0.5, toneMapped: false });
  const material = W.createUnlitMaterial3D({ map: mutable, alphaMode: 'blend', toneMapped: false });
  const inputScene = new W.Scene3D();
  const outputScene = new W.Scene3D();
  outputScene.background = [0, 0, 1];
  inputScene.addChild(new W.Mesh3D(geometry, sourceMaterial));
  outputScene.addChild(new W.Mesh3D(geometry, material));

  async function verifyPixel(label) {
    if (!renderer.render(outputScene, camera, output)) throw new Error('Renderer lost during ' + label);
    const data = await renderer.readRenderTargetPixels(output);
    const offset = (8 * output.width + 8) * 4;
    const rgba = data.subarray(offset, offset + 4);
    const expected = [188, 0, 188, 255];
    if (rgba.some((value, index) => Math.abs(value - expected[index]) > 2)) {
      throw new Error('Unexpected composite after ' + label + ': ' + rgba.join(','));
    }
  }

  try {
    if (!renderer.render(inputScene, camera, source)) throw new Error('Renderer lost before texture replacement');
    await verifyPixel('initial pixel source');
    mutable.setSource(source);
    await verifyPixel('texture source changed to render target');
    mutable.setSource(pixels);
    await verifyPixel('texture source changed back to pixels');
    material.map = source.texture;
    await verifyPixel('material map changed to render target');
    material.map = mutable;
    await verifyPixel('material map changed back to pixels');
  } finally {
    material.dispose();
    sourceMaterial.dispose();
    mutable.dispose();
    output.dispose();
    source.dispose();
    geometry.dispose();
  }
}

/**
 * Which way the green of a normal map leans a surface. A square is lit from above through a map that leans it all one
 * way: up where `v` runs up it, as on the shapes made here, and down where `v` runs down it, as in a glTF, unless the
 * material or tangents turn the green round. It is drawn by itself, with flat faces, saved as a .glb and loaded, as a
 * crowd, in a batch, from the geometry builder and from behind. Leaning up it is bright and leaning down it is dark,
 * whichever way it got there, and the other way round from behind. Returns the brightness of each.
 */
export async function verifyNormalMapDirections(W, renderer) {
  const camera = W.createOrthographicCamera3D({ height: 1, aspect: 1, near: 0.1, far: 10 });
  camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
  const output = new W.RenderTarget3D(16, 16);
  const lean = new W.Texture3D(
    { width: 1, height: 1, data: new Uint8Array([128, 204, 230, 255]) },
    { colorSpace: 'linear', mipmaps: false }
  );
  const decodeImage = async ({ bytes }) => {
    const image = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none' });
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return { width: image.width, height: image.height, data: new Uint8Array(context.getImageData(0, 0, 1, 1).data) };
  };
  const brightness = async mesh => {
    const scene = new W.Scene3D(),
      sun = W.createDirectionalLight3D({ intensity: 1 });
    sun.setPosition(0, 3, 3).lookAt(0, 0, 0);
    scene.addChild(sun);
    scene.addChild(mesh);
    if (!renderer.render(scene, camera, output)) throw new Error('Renderer lost during normal map directions');
    const pixels = await renderer.readRenderTargetPixels(output);
    mesh.removeFromParent();
    return pixels[(8 * 16 + 8) * 4];
  };
  const seen = {},
    wrong = [];
  // Tangents follow the coordinates, or point the green against them as those of a glTF file with v down do.
  for (let i = 0; i < 12; i++) {
    const down = i > 5,
      invertNormalMapY = i % 2 > 0,
      tangents = ['', ', tangents', ', tangents of a file'][Math.floor(i / 2) % 3],
      ofFile = tangents.endsWith('file');
    const geometry = W.createPlaneGeometry3D({ width: 2, height: 2 });
    if (down) {
      const uv = geometry.getAttribute('uv').data;
      for (let k = 1; k < uv.length; k += 2) uv[k] = 1 - uv[k];
    }
    if (tangents) geometry.computeTangents();
    if (ofFile) {
      const { data } = geometry.getAttribute('tangent');
      for (let k = 3; k < data.length; k += 4) data[k] *= -1;
    }
    const count = geometry.vertexCount;
    geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array(count * 4), 4));
    geometry.setAttribute(
      'weights',
      new W.Attribute3D(
        Float32Array.from({ length: count * 4 }, (_, k) => +(k % 4 === 0)),
        4
      )
    );
    const material = W.createStandardMaterial3D({
      normalMap: lean,
      invertNormalMapY,
      side: 'double',
      toneMapped: false
    });
    const skinned = new W.Mesh3D(geometry, material),
      bone = new W.Bone3D();
    bone.name = 'bone';
    skinned.addChild(bone);
    skinned.bind(new W.Skeleton3D([bone]));
    const rest = W.createAnimationClip3D({
        name: 'rest',
        tracks: [{ targetName: 'bone', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1] }]
      }),
      table = W.bakeAnimationTexture3D(skinned, skinned, [rest], { fps: 2 }),
      crowd = W.createSkinnedInstancedMesh3D(geometry, material, table, 1),
      batch = W.createBatchedMesh3D(material),
      joined = W.createGeometryBuilder3D().add(geometry).build(),
      flat = W.createStandardMaterial3D({ normalMap: lean, invertNormalMapY, toneMapped: false, flatShading: true });
    crowd.setTransformAt(0, [0, 0, 0]);
    batch.addGeometry(geometry);
    const plain = () => new W.Mesh3D(geometry, material),
      saved = [
        await W.loadGltf3D(W.exportGlb3D(plain()), { decodeImage }),
        await W.loadGltf3D(W.exportGlb3D(new W.Mesh3D(geometry, flat)), { decodeImage })
      ],
      [loaded, loadedFlat] = saved.map(asset => asset.scene.children[0]);
    for (const mesh of [loaded, loadedFlat]) mesh.material.toneMapped = false;
    const name = 'v ' + (down ? 'down' : 'up') + tangents + (invertNormalMapY ? ', inverted' : ''),
      up = down === (ofFile ? !invertNormalMapY : invertNormalMapY),
      values = (seen[name] = {});
    for (const [way, mesh] of Object.entries({
      mesh: plain(),
      saved: loaded,
      flat: new W.Mesh3D(geometry, flat),
      'flat saved': loadedFlat,
      crowd,
      batch,
      builder: new W.Mesh3D(joined, material)
    })) {
      values[way] = await brightness(mesh);
      if (up ? values[way] < 200 : values[way] > 160) wrong.push(name + ', ' + way);
    }
    // Seen from behind, a bump is a dent.
    for (const [way, mesh] of Object.entries({ behind: plain(), 'saved, behind': loaded })) {
      mesh.setRotation(0, Math.PI, 0);
      values[way] = await brightness(mesh);
      if (up ? values[way] > 160 : values[way] < 200) wrong.push(name + ', ' + way);
    }
    for (const asset of saved) asset.dispose();
    for (const owned of [table, batch, joined, flat, material, geometry]) owned.dispose?.();
  }
  lean.dispose();
  output.dispose();
  if (wrong.length) throw new Error('Normal maps lean the wrong way: ' + wrong.join('; ') + JSON.stringify(seen));
  return seen;
}

/**
 * The relief of a normal map stays on its side where an instance, a crowd entry, a bone or a node mirrors a surface,
 * where the base map mirrors the coordinates, and on a billboard. A surface without a mapping, or a very small one, is
 * lit like any other. The map leans along u with light from the right or along v with light from above.
 */
export async function verifyNormalMapPlaces(W, renderer) {
  const camera = W.createOrthographicCamera3D({ height: 1, aspect: 1, near: 0.1, far: 10 }),
    output = new W.RenderTarget3D(16, 16),
    map = (r, g, b) =>
      new W.Texture3D(
        { width: 1, height: 1, data: new Uint8Array([r, g, b, 255]) },
        { colorSpace: 'linear', mipmaps: false }
      ),
    leans = { u: map(204, 128, 230), v: map(128, 204, 230) };
  camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
  const brightness = async (mesh, along) => {
    const scene = new W.Scene3D(),
      sun = W.createDirectionalLight3D({ intensity: 1 });
    sun.setPosition(along === 'u' ? 3 : 0, along === 'u' ? 0 : 3, 3).lookAt(0, 0, 0);
    scene.addChild(sun);
    scene.addChild(mesh);
    if (!renderer.render(scene, camera, output)) throw new Error('Renderer lost during normal map places');
    const pixels = await renderer.readRenderTargetPixels(output);
    mesh.removeFromParent();
    return pixels[(8 * 16 + 8) * 4];
  };
  const seen = {},
    wrong = [],
    owned = [output, leans.u, leans.v],
    expect = async (name, mesh, along, bright) => {
      const value = (seen[name] = await brightness(mesh, along));
      if (bright ? value < 200 : value > 160 || value < 40) wrong.push(name);
    };
  const geometryOf = tangents => {
    const geometry = W.createPlaneGeometry3D({ width: 2, height: 2 }),
      count = geometry.vertexCount;
    if (tangents) geometry.computeTangents();
    if (tangents === 'of a file') {
      const { data } = geometry.getAttribute('tangent');
      for (let k = 3; k < data.length; k += 4) data[k] *= -1;
    }
    geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array(count * 4), 4));
    geometry.setAttribute(
      'weights',
      new W.Attribute3D(
        Float32Array.from({ length: count * 4 }, (_, k) => +(k % 4 === 0)),
        4
      )
    );
    owned.push(geometry);
    return geometry;
  };
  for (const tangents of ['', 'along', 'of a file']) {
    const geometry = geometryOf(tangents),
      mirror = [-1, 1, 1],
      rig = new W.Mesh3D(geometry, W.createStandardMaterial3D({})),
      root = new W.Bone3D();
    root.name = 'root';
    rig.addChild(root);
    rig.bind(new W.Skeleton3D([root]));
    const rest = W.createAnimationClip3D({
        name: 'rest',
        tracks: [{ targetName: 'root', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1] }]
      }),
      table = W.bakeAnimationTexture3D(rig, rig, [rest], { fps: 2 });
    owned.push(table);
    for (const along of ['u', 'v'])
      for (const flatShading of [false, true]) {
        const material = W.createStandardMaterial3D({
            normalMap: leans[along],
            side: 'double',
            toneMapped: false,
            flatShading
          }),
          node = new W.Mesh3D(geometry, material),
          group = new W.InstancedMesh3D(geometry, material, 1),
          crowd = W.createSkinnedInstancedMesh3D(geometry, material, table, 1),
          skinned = new W.Mesh3D(geometry, material),
          bone = new W.Bone3D();
        owned.push(material);
        node.setScale(...mirror);
        group.setTransformAt(0, [0, 0, 0], [0, 0, 0, 1], mirror);
        crowd.setTransformAt(0, [0, 0, 0], [0, 0, 0, 1], mirror);
        skinned.addChild(bone);
        skinned.bind(new W.Skeleton3D([bone]));
        bone.setScale(...mirror);
        for (const [way, mesh] of Object.entries({ node, group, crowd, skinned }))
          for (const behind of [false, true]) {
            // Turned about the upright axis a lean to the right stays there, and a lean up points down. A mirror left
            // to right does the opposite.
            mesh.setRotation(0, behind ? Math.PI : 0, 0);
            const bright = along === 'u' ? false : (tangents === 'of a file') === behind;
            const name = [way, tangents || 'no tangents', along, flatShading && 'flat', behind && 'behind'];
            await expect(name.filter(Boolean).join(', '), mesh, along, bright);
          }
        // The coordinates that the base map mirrors take the relief along. Tangents stay, and a crowd keeps to them.
        if (flatShading) continue;
        for (const [turn, repeat, rotation] of [
          ['repeat -1 1', [-1, 1], 0],
          ['repeat 1 -1', [1, -1], 0],
          ['half a turn', [1, 1], Math.PI]
        ]) {
          const base = new W.Texture3D({ width: 1, height: 1, data: new Uint8Array(4).fill(255) }, { mipmaps: false }),
            moved = W.createStandardMaterial3D({ map: base, normalMap: leans[along], toneMapped: false }),
            many = W.createSkinnedInstancedMesh3D(geometry, moved, table, 1);
          base.repeat.set(repeat);
          base.rotation = rotation;
          many.setTransformAt(0, [0, 0, 0]);
          owned.push(base, moved);
          const turned = rotation !== 0 || repeat[along === 'u' ? 0 : 1] < 0,
            bright = tangents ? along === 'u' || tangents === 'along' : !turned;
          for (const [way, mesh] of Object.entries({ mesh: new W.Mesh3D(geometry, moved), crowd: many }))
            await expect([way, tangents || 'no tangents', along, turn].join(', '), mesh, along, bright);
        }
      }
    // A billboard faces the camera, however its node is mirrored or turned.
    for (const along of ['u', 'v']) {
      const material = W.createStandardMaterial3D({ normalMap: leans[along], toneMapped: false });
      material.billboard = true;
      owned.push(material);
      for (const [way, scale, angle] of [
        ['billboard', [1, 1, 1], 0],
        ['billboard, mirrored', mirror, 0],
        ['billboard, turned', [1, 1, 1], 2]
      ]) {
        const card = new W.Mesh3D(geometry, material);
        card.setScale(...scale);
        card.setRotation(0, angle, 0);
        await expect(
          [way, tangents || 'no tangents', along].join(', '),
          card,
          along,
          along === 'u' || tangents !== 'of a file'
        );
      }
    }
  }
  // Without a mapping there is no relief: the surface is lit as if it had no normal map. Perspective leaves rounding
  // steps in coordinates that are the same at every corner.
  const material = W.createStandardMaterial3D({ normalMap: leans.v, toneMapped: false }),
    plain = W.createStandardMaterial3D({ toneMapped: false }),
    still = W.createPlaneGeometry3D({ width: 2, height: 2 });
  still.getAttribute('uv').data.forEach((_, i, data) => (data[i] = i % 2 ? 0.7 : 0.3));
  const joined = W.createGeometryBuilder3D()
      .add(still)
      .add(geometryOf('of a file'), { position: [9, 0, 0] })
      .build(),
    level = await brightness(new W.Mesh3D(still, plain), 'v');
  owned.push(material, plain, still, joined);
  for (const [way, geometry] of Object.entries({ 'no mapping': still, 'no mapping, joined': joined })) {
    seen[way] = await brightness(new W.Mesh3D(geometry, material), 'v');
    if (Math.abs(seen[way] - level) > 1) wrong.push(way);
  }
  const eye = W.createPerspectiveCamera3D({ fov: 40, aspect: 1, near: 0.1, far: 10 }),
    seat = new W.Scene3D(),
    lamp = W.createDirectionalLight3D({ intensity: 1 }),
    bare = new W.Mesh3D(still, plain),
    mapped = new W.Mesh3D(still, material),
    look = async mesh => {
      seat.addChild(mesh);
      if (!renderer.render(seat, eye, output)) throw new Error('Renderer lost during normal map places');
      const pixels = await renderer.readRenderTargetPixels(output);
      mesh.removeFromParent();
      return pixels;
    };
  eye.setPosition(1.3, 0.4, 2.1).lookAt(0, 0, 0);
  lamp.setPosition(0, 3, 3).lookAt(0, 0, 0);
  seat.addChild(lamp);
  const without = await look(bare),
    noise = (await look(mapped)).filter((value, i) => Math.abs(value - without[i]) > 2).length;
  seen['no mapping, perspective'] = noise;
  if (noise > 0) wrong.push('no mapping, perspective');
  // A tiled map keeps its relief far from where its coordinates start, also from close by.
  const tiled = W.createPlaneGeometry3D({ width: 2, height: 2 }),
    far = tiled.getAttribute('uv').data;
  far.forEach((value, i) => (far[i] = 2000 + value * 0.02));
  owned.push(tiled);
  seen['far tiles'] = await brightness(new W.Mesh3D(tiled, material), 'v');
  if (seen['far tiles'] < level + 10) wrong.push('far tiles');
  // Lines have one side, whatever mirrors them.
  const wires = W.createStandardMaterial3D({ side: 'double', toneMapped: false }),
    row = W.createGeometry3D({
      positions: [-1, 0, 0, 1, 0, 0],
      normals: [0, 0, 1, 0, 0, 1],
      topology: 'lines'
    }),
    lines = new W.InstancedMesh3D(row, wires, 1);
  owned.push(wires, row);
  lines.setTransformAt(0, [0, 0, 0], [0, 0, 0, 1], [-1, 1, 1]);
  const lit = async mesh => {
    seat.addChild(mesh);
    if (!renderer.render(seat, camera, output)) throw new Error('Renderer lost during normal map places');
    const pixels = await renderer.readRenderTargetPixels(output);
    mesh.removeFromParent();
    return Math.max(...pixels.filter((_, i) => i % 4 === 0));
  };
  seen['lines, mirrored'] = await lit(lines);
  if (seen['lines, mirrored'] < 100) wrong.push('lines, mirrored');
  // The size on screen of a surface does not change its relief.
  const near = W.createOrthographicCamera3D({ height: 1e-4, aspect: 1, near: 0.1, far: 10 }),
    small = new W.Mesh3D(geometryOf(''), material),
    scene = new W.Scene3D(),
    sun = W.createDirectionalLight3D({ intensity: 1 });
  near.setPosition(0, 0, 3).lookAt(0, 0, 0);
  small.setScale(1e-4, 1e-4, 1e-4);
  sun.setPosition(0, 3, 3).lookAt(0, 0, 0);
  scene.addChild(sun);
  scene.addChild(small);
  if (!renderer.render(scene, near, output)) throw new Error('Renderer lost during normal map places');
  seen.small = (await renderer.readRenderTargetPixels(output))[(8 * 16 + 8) * 4];
  if (seen.small < 200) wrong.push('small');
  for (const each of owned) each.dispose?.();
  if (wrong.length) throw new Error('Normal maps are lit wrong: ' + wrong.join('; ') + JSON.stringify(seen));
  return seen;
}

/**
 * Five kinds of draws show what a plain mesh in the same place shows: instances, crowd members and bones that mirror a
 * one-sided surface, all of them or some; a wireframe of instances; a target in the slot of any texture, against a
 * picture of the same rows; a lamp where the eye is, which leaves no black pixel; and world-space particles with a
 * solid shape, whichever way their emitter turns. Returns how many pixels differ in each.
 */
export async function verifyDrawSides(W, renderer) {
  const output = new W.RenderTarget3D(48, 48),
    // A pixel in the very middle looks straight at the lamp.
    odd = new W.RenderTarget3D(49, 49),
    owned = [output, odd],
    seen = {},
    wrong = [],
    camera = W.createPerspectiveCamera3D({ fov: 34, aspect: 1, near: 0.1, far: 30 }),
    front = W.createOrthographicCamera3D({ height: 1.6, aspect: 1, near: 0.1, far: 10 }),
    TURN = [0, 0, 0, 1];
  camera.setPosition(1.5, 1.2, 6).lookAt(0, 0, 0);
  front.setPosition(0, 0, 5).lookAt(0, 0, 0);
  const own = value => (owned.push(value), value);
  const shoot = async (node, from = camera) => {
    const scene = new W.Scene3D();
    for (const [color, place] of [
      [0xff0000, [3, 2, 5]],
      [0x00ff00, [-4, 1, 2]],
      [0x0000ff, [0, 5, -3]]
    ])
      scene.addChild(
        W.createDirectionalLight3D({ color, intensity: from === front ? 0.2 : 0.8 })
          .setPosition(...place)
          .lookAt(0, 0, 0)
      );
    if (from === front) scene.addChild(W.createAmbientLight3D({ intensity: 0.3 }));
    scene.addChild(node);
    if (!renderer.render(scene, from, output)) throw new Error('Renderer lost during draw sides');
    const pixels = await renderer.readRenderTargetPixels(output);
    node.removeFromParent();
    return pixels;
  };
  const compare = async (name, node, plain, from, plainFrom = from) => {
    const a = await shoot(node, from),
      b = await shoot(plain, plainFrom);
    let covered = 0,
      differ = 0;
    for (let i = 0; i < a.length; i += 4) {
      covered += b[i + 3] > 0 ? 1 : 0;
      if ([0, 1, 2, 3].some(k => Math.abs(a[i + k] - b[i + k]) > 6)) differ++;
    }
    seen[name] = differ;
    if (covered < 20 || differ > 3) wrong.push(name + ' (' + differ + ' of ' + covered + ')');
  };

  // A cone has an outside that is lit unlike its inside, and shows which way it is mirrored.
  const cone = own(W.createCylinderGeometry3D({ radiusTop: 0.1, radiusBottom: 0.5, height: 1, radialSegments: 9 })),
    count = cone.vertexCount,
    places = [
      [-0.8, 0.6, 0],
      [0.8, 0.6, 0],
      [-0.8, -0.7, 0],
      [0.8, -0.7, 0]
    ];
  cone.setAttribute('joints', new W.Attribute3D(new Uint16Array(count * 4), 4));
  cone.setAttribute(
    'weights',
    new W.Attribute3D(
      new Float32Array(count * 4).map((_, k) => +(k % 4 === 0)),
      4
    )
  );
  const one = (material, scale, place = [0, 0, 0]) =>
    new W.Mesh3D(cone, material).setPosition(...place).setScale(...scale);
  const several = (material, scales) => {
    const group = new W.Object3D();
    scales.forEach((scale, i) => group.addChild(one(material, scale, places[i])));
    return group;
  };
  const rig = material => {
    const mesh = new W.Mesh3D(cone, material),
      bone = Object.assign(new W.Bone3D(), { name: 'root' });
    mesh.addChild(bone);
    mesh.bind(new W.Skeleton3D([bone]));
    return { mesh, bone };
  };
  const plain = own(W.createStandardMaterial3D({ toneMapped: false })),
    rest = W.createAnimationClip3D({
      name: 'rest',
      tracks: [{ targetName: 'root', path: 'position', times: [0, 1], values: [0, 0, 0, 0, 0, 0] }]
    }),
    body = rig(plain).mesh,
    table = own(W.bakeAnimationTexture3D(body, body, [rest], { fps: 2 })),
    up = [1, 1, 1],
    mirrors = {
      'along x': [-1, 1, 1],
      'along z': [1, 1, -1],
      'every way': [-1, -1, -1]
    };
  for (const side of ['front', 'back']) {
    const material = own(W.createStandardMaterial3D({ side, roughness: 0.8, toneMapped: false }));
    for (const [way, mirror] of Object.entries(mirrors)) {
      const bent = rig(material),
        turned = rig(material);
      bent.bone.setScale(...mirror);
      turned.mesh.setScale(...mirror);
      await compare(['bone', side, way].join(', '), bent.mesh, one(material, mirror));
      await compare(['skinned mesh', side, way].join(', '), turned.mesh, one(material, mirror));
    }
    for (const [name, scales] of Object.entries({
      all: [mirrors['along x'], mirrors['along z'], mirrors['along x'], mirrors['every way']],
      some: [up, mirrors['along x'], mirrors['along z'], up]
    }))
      for (const group of [
        new W.InstancedMesh3D(cone, material, 4),
        W.createSkinnedInstancedMesh3D(cone, material, table, 4)
      ]) {
        scales.forEach((scale, i) => group.setTransformAt(i, places[i], TURN, scale));
        const kind = group instanceof W.SkinnedInstancedMesh3D ? 'crowd' : 'instances';
        await compare([kind, side, name].join(', '), group, several(material, scales));
      }
  }

  // A card without thickness shows the side it shows as a mesh, whatever mirrors beside it or in it.
  const sheet = own(W.createPlaneGeometry3D({ width: 1, height: 0.8 }));
  for (const name of ['joints', 'weights'])
    sheet.setAttribute(name, new W.Attribute3D(cone.getAttribute(name).data.slice(0, sheet.vertexCount * 4), 4));
  const mirroredBody = rig(plain);
  mirroredBody.bone.setScale(...mirrors['along x']);
  const turnedTable = own(W.bakeAnimationTexture3D(mirroredBody.mesh, mirroredBody.mesh, [rest], { fps: 2 })),
    thin = [1, 1, 0],
    over = [-1, 1, 1];
  for (const side of ['front', 'back']) {
    const material = own(W.createUnlitMaterial3D({ color: 0xffffff, side, toneMapped: false })),
      // Seen from the back, the cards that mirror nothing are not drawn, so an ordinary box stands beside them.
      beside = () => new W.Mesh3D(cone, plain).setPosition(0, 0, 1);
    for (const [name, scales, above, bone] of [
      ['beside mirrored ones', [thin, over, thin, over], up, up],
      ['alone', [thin, thin, thin, thin], up, up],
      ['under a flat node', [over, over, over, over], thin, up],
      ['over a mirrored bone', [thin, thin, over, thin], up, over]
    ])
      for (const crowd of bone === up ? [false, true] : [true]) {
        const group = crowd
            ? W.createSkinnedInstancedMesh3D(sheet, material, bone === up ? table : turnedTable, 4)
            : new W.InstancedMesh3D(sheet, material, 4),
          held = new W.Object3D(),
          cards = new W.Object3D();
        scales.forEach((scale, i) => {
          group.setTransformAt(i, places[i], TURN, scale);
          cards.addChild(
            new W.Mesh3D(sheet, material)
              .setPosition(...places[i])
              .setScale(...scale.map((value, k) => value * bone[k]))
          );
        });
        for (const each of [group, cards]) each.setScale(...above);
        const still = new W.Object3D();
        held.addChild(group);
        held.addChild(beside());
        still.addChild(cards);
        still.addChild(beside());
        await compare(['flat cards', name, crowd ? 'crowd' : 'instances', side].join(', '), held, still);
      }
  }
  // Files have bones that rest turned: the product of a bone, a flat scale and the bind pose is flat but for rounding.
  // Such a card shows what it shows with the least thickness.
  const least = [1, 1, 1e-3],
    turn = (k, angle) => {
      const axis = [1, 0.5 * k - 1, 0.6],
        length = Math.hypot(...axis);
      return [...axis.map(value => (value / length) * Math.sin(angle / 2)), Math.cos(angle / 2)];
    },
    /** A card held by a bone that rests turned, beside a bone that holds nothing. */
    armed = (material, k) => {
      const mesh = new W.Mesh3D(sheet, material),
        bones = ['root', 'other'].map(name => Object.assign(new W.Bone3D(), { name }));
      for (const bone of bones) mesh.addChild(bone);
      bones[0].setQuaternion(...turn(k, 0.3 + 0.1 * k));
      mesh.bind(new W.Skeleton3D(bones));
      return { mesh, bones };
    };
  for (const side of ['front', 'back']) {
    const material = own(W.createUnlitMaterial3D({ color: 0xffffff, side, toneMapped: false })),
      shown = (pose, scale) => {
        const all = new W.Object3D();
        all.addChild(new W.Mesh3D(cone, plain).setPosition(0, 0, 1).setScale(0.5, 0.5, 0.5));
        places.forEach((place, k) => all.addChild(pose(k, scale).setPosition(...place)));
        return all;
      };
    for (const [name, pose] of Object.entries({
      'a flat bone': (k, scale) => {
        const { mesh, bones } = armed(material, k);
        bones[0].setScale(...scale);
        return mesh;
      },
      'a flat bone beside a mirrored one': (k, scale) => {
        const { mesh, bones } = armed(material, k);
        bones[0].setScale(...scale);
        bones[1].setScale(...mirrors['along x']);
        return mesh;
      },
      'a figure pressed flat': (k, scale) => {
        const holder = new W.Object3D().setScale(...scale);
        holder.addChild(armed(material, k).mesh.setQuaternion(...turn(k, 0.4)));
        return holder;
      },
      'a flat member of a crowd beside a mirrored one': (k, scale) => {
        const { mesh } = armed(material, k),
          crowd = W.createSkinnedInstancedMesh3D(
            sheet,
            material,
            own(W.bakeAnimationTexture3D(mesh, mesh, [rest], { fps: 2 })),
            2
          );
        crowd.setTransformAt(0, [0, 0, 0], turn(k, 0.4), scale);
        crowd.setTransformAt(1, [0, 0, -40], TURN, mirrors['along x']);
        return crowd;
      }
    }))
      await compare([name + ' that rests turned', side].join(', '), shown(pose, thin), shown(pose, least));
  }

  // Light falls on a flat card as it falls on its facets, whatever makes it flat and whichever way rounding leans.
  const matrix = node => (node.updateWorldMatrix(), node.matrixWorld),
    grid = Array.from({ length: 9 }, (_, i) => [((i % 3) - 1) * 1.1, ((i / 3) | 0) - 1, 0]),
    /** A card in a turned place inside one that is flat, inside a turned one. */
    nested = (card, k, [x, y, z], scale) => {
      const outer = new W.Object3D().setPosition(x, y, z).setQuaternion(...turn(k, 0.2 + 0.05 * k)),
        press = new W.Object3D().setScale(...scale);
      outer.addChild(press);
      press.addChild(card.setQuaternion(...turn(k + 1, 0.3)));
      return outer;
    },
    lay = pose => {
      const all = new W.Object3D();
      grid.forEach((place, k) => all.addChild(pose(k, place)));
      return all;
    },
    instanced = (material, card, scale, mirror) => {
      const group = new W.InstancedMesh3D(card, material, grid.length);
      grid.forEach((place, k) =>
        group.setMatrixAt(k, matrix(nested(new W.Object3D().setScale(...mirror), k, place, scale)).slice())
      );
      return group;
    };
  for (const side of ['front', 'double']) {
    const [smooth, facets] = [false, true].map(flatShading =>
      own(W.createStandardMaterial3D({ side, flatShading, roughness: 0.8, toneMapped: false }))
    );
    const mirroredCards = 'mirrored instances in a turned flat place';
    for (const [name, pose] of Object.entries({
      'a mesh without thickness': material =>
        lay((k, place) =>
          new W.Mesh3D(sheet, material)
            .setPosition(...place)
            .setQuaternion(...turn(k, 0.4))
            .setScale(...thin)
        ),
      'meshes in turned flat places': material =>
        lay((k, place) => nested(new W.Mesh3D(sheet, material), k, place, thin)),
      'instances': material => instanced(material, sheet, thin, up),
      [mirroredCards]: material =>
        lay((k, place) => {
          const group = new W.InstancedMesh3D(sheet, material, 1);
          group.setTransformAt(0, [0, 0, 0], TURN, mirrors['along x']);
          return nested(group, k, place, thin);
        }),
      'a bone': material =>
        lay((k, place) => {
          const { mesh, bones } = armed(material, k);
          bones[0].setScale(...thin);
          return mesh.setPosition(...place);
        }),
      'a member of a crowd': material =>
        lay((k, place) => {
          const { mesh } = armed(material, k),
            crowd = W.createSkinnedInstancedMesh3D(
              sheet,
              material,
              own(W.bakeAnimationTexture3D(mesh, mesh, [rest], { fps: 2 })),
              1
            );
          crowd.setTransformAt(0, place, turn(k, 0.4), thin);
          return crowd;
        })
    })) {
      const card = pose(smooth);
      let from = camera;
      if (name === mirroredCards && side === 'front') {
        // Every mirror along x puts the front of this flat card away from the camera. No rounding in the
        // hierarchy may reveal it from here. Compare the light on the visible faces from the other side.
        const hidden = await shoot(card);
        if (hidden.some((value, i) => i % 4 === 3 && value)) wrong.push('a turned flat card showed its back');
        from = W.createPerspectiveCamera3D({ fov: 34, aspect: 1, near: 0.1, far: 30 });
        from.setPosition(1.5, 1.2, -6).lookAt(0, 0, 0);
      }
      await compare(['light on ' + name, side].join(', '), card, pose(facets), from);
    }
    // The bumps of a flat card stand the way they stand on one with the least thickness.
    const leaning = own(W.createSolidTexture3D(210, 70, 210)),
      relief = own(W.createPlaneGeometry3D({ width: 1, height: 0.8 })),
      bumpy = own(
        W.createStandardMaterial3D({ side, flatShading: true, normalMap: leaning, roughness: 0.8, toneMapped: false })
      );
    relief.setAttribute(
      'tangent',
      new W.Attribute3D(
        new Float32Array(relief.vertexCount * 4).map((_, i) => +(i % 4 === 0 || i % 4 === 3)),
        4
      )
    );
    await compare(
      ['bumps on instances', side].join(', '),
      instanced(bumpy, relief, thin, up),
      instanced(bumpy, relief, least, up)
    );
  }

  // A limb hidden by a bone scaled to nothing leaves the triangles that join it to the rest lit as they were.
  const cloth = own(W.createPlaneGeometry3D({ width: 2.6, height: 2, widthSegments: 12, heightSegments: 2 })),
    across = cloth.getAttribute('position').data,
    held = Array.from({ length: cloth.vertexCount }, (_, i) =>
      across[i * 3] < -0.5 ? 0 : across[i * 3] < 0.5 ? 1 : 2
    );
  cloth.setAttribute('joints', new W.Attribute3D(Uint16Array.from(held.flatMap(joint => [joint, 0, 0, 0])), 4));
  cloth.setAttribute('weights', new W.Attribute3D(Float32Array.from(held.flatMap(() => [1, 0, 0, 0])), 4));
  for (const side of ['front', 'double']) {
    const material = own(W.createStandardMaterial3D({ side, roughness: 0.8, toneMapped: false })),
      worn = scale => {
        const mesh = new W.Mesh3D(cloth, material),
          bones = ['root', 'limb', 'end'].map(name => Object.assign(new W.Bone3D(), { name }));
        for (const bone of bones) mesh.addChild(bone);
        mesh.bind(new W.Skeleton3D(bones));
        bones[1].setScale(scale, scale, scale);
        return mesh;
      },
      many = scale => {
        const mesh = worn(scale),
          crowd = W.createSkinnedInstancedMesh3D(
            cloth,
            material,
            own(W.bakeAnimationTexture3D(mesh, mesh, [rest], { fps: 2 })),
            1
          );
        crowd.setTransformAt(0, [0, 0, 0], TURN, up);
        return crowd;
      };
    for (const [name, pose] of Object.entries({ bones: worn, crowd: many }))
      await compare(['a limb scaled to nothing', name, side].join(', '), pose(0), pose(1e-3));
  }

  // A scene of any size, seen by a camera of that size, looks the same.
  const solid = own(W.createStandardMaterial3D({ side: 'front', roughness: 0.8, toneMapped: false }));
  for (const size of [1e-10, 1e11]) {
    const from = W.createPerspectiveCamera3D({ fov: 34, aspect: 1, near: 0.1 * size, far: 30 * size }),
      sized = scale => scale.map(value => value * size);
    from.setPosition(...sized([1.5, 1.2, 6])).lookAt(0, 0, 0);
    for (const [name, scales] of Object.entries({
      upright: [up, up, up, up],
      'some mirrored': [up, mirrors['along x'], up, mirrors['along z']]
    })) {
      const group = new W.InstancedMesh3D(cone, solid, 4),
        figures = new W.Object3D();
      scales.forEach((scale, i) => {
        group.setTransformAt(i, sized(places[i]), TURN, sized(scale));
        const { mesh, bone } = rig(solid);
        bone.setScale(...sized(scale));
        figures.addChild(mesh.setPosition(...sized(places[i])));
      });
      for (const [kind, node] of [
        ['instances', group],
        ['bones', figures]
      ])
        await compare([kind + ' at the size ' + size, name].join(', '), node, several(solid, scales), from, camera);
    }
  }

  // A function beside a hook may have the name of a built-in one that the draw of a plain mesh does not call.
  const picked = W.createUnlitMaterial3D({ color: 0xffffff, toneMapped: false });
  own(picked).shader = W.createCustomShader3D({
    key: 'verify-select',
    glsl: 'vec4 customFragment(vec4 color, vec3 p, vec3 n, vec2 uv) { return vec4(0.0, 1.0, 0.0, 1.0); }',
    wgsl: 'fn select(t: f32) -> vec3f { return vec3f(0.0, t, 0.0); }\nfn customFragment(color: vec4f, p: vec3f, n: vec3f, uv: vec2f) -> vec4f { return vec4f(select(1.0), 1.0); }'
  });
  await compare(
    'a hook with a function named select',
    one(picked, up),
    one(own(W.createUnlitMaterial3D({ color: 0x00ff00, toneMapped: false })), up)
  );

  // The place of a screen-space draw moves nothing, also where the draw is a billboard too.
  const relief = own(W.createPlaneGeometry3D({ width: 1.4, height: 1.4 })).computeTangents(),
    laid = own(
      W.createLambertMaterial3D({
        side: 'front',
        normalMap: own(W.createSolidTexture3D(128, 215, 205, 255, { colorSpace: 'linear' })),
        toneMapped: false
      })
    );
  laid.billboard = laid.screenSpace = true;
  await compare(
    'bumps on a mirrored billboard on the screen',
    new W.Mesh3D(relief, laid).setScale(...mirrors['along x']),
    new W.Mesh3D(relief, laid)
  );
  laid.billboard = false;
  for (let k = 0; k < 6; k++) {
    const leaning = scale => {
      const group = new W.InstancedMesh3D(relief, laid, 1);
      group.setTransformAt(0, [0, 0, 0], turn(k + 1, 0.2 + 0.05 * k), up);
      return group.setQuaternion(...turn(k, 0.3)).setScale(...scale);
    };
    await compare('bumps on a flat instance on the screen, turn ' + (k + 1), leaning(thin), leaning(least));
  }

  const wire = own(W.createUnlitMaterial3D({ color: 0xffffff, wireframe: true, toneMapped: false })),
    edges = new W.InstancedMesh3D(cone, wire, 2);
  edges.setTransformAt(0, places[0]);
  edges.setTransformAt(1, places[3], TURN, mirrors['along x']);
  const lines = new W.Object3D();
  lines.addChild(one(wire, up, places[0]));
  lines.addChild(one(wire, mirrors['along x'], places[3]));
  await compare('wireframe of instances', edges, lines);

  // Four quarters, as bytes and as a camera draws them; the first row of bytes is the bottom of what a camera sees.
  const quarters = [
      [255, 60, 60],
      [60, 255, 60],
      [60, 60, 255],
      [230, 230, 60]
    ],
    bytes = new Uint8Array(8 * 8 * 4).map((_, i) => {
      const x = (i >> 2) % 8,
        y = i >> 5;
      return i % 4 === 3 ? 255 : quarters[(y > 3 ? 2 : 0) + (x > 3 ? 1 : 0)][i % 4];
    }),
    nearest = { magFilter: 'nearest', minFilter: 'nearest' },
    drawn = {};
  for (const colorSpace of ['srgb', 'linear']) {
    const target = own(new W.RenderTarget3D(8, 8, { format: colorSpace === 'srgb' ? 'rgba8' : 'rgba16f', ...nearest })),
      picture = own(
        new W.Texture3D(
          { width: 8, height: 8, data: bytes },
          { colorSpace, mipmaps: false, wrapS: 'clamp', wrapT: 'clamp', ...nearest }
        )
      ),
      scene = new W.Scene3D(),
      card = own(W.createPlaneGeometry3D({ width: 1.6, height: 1.6 }));
    scene.addChild(new W.Mesh3D(card, own(W.createUnlitMaterial3D({ map: picture, toneMapped: false }))));
    if (!renderer.render(scene, front, target)) throw new Error('Renderer lost during draw sides');
    drawn[colorSpace] = [target.texture, picture];
  }
  const card = own(W.createPlaneGeometry3D({ width: 1.4, height: 1.4 })),
    ball = own(W.createSphereGeometry3D({ radius: 0.7 })),
    white = own(W.createSolidTexture3D(255, 255, 255)),
    grey = own(W.createSolidTexture3D(128, 128, 128)),
    lit = options => W.createStandardMaterial3D({ roughness: 1, toneMapped: false, ...options }),
    slots = {
      map: ['srgb', map => lit({ map })],
      'map, cut out': ['srgb', map => lit({ map, alphaMode: 'mask' })],
      emissiveMap: ['srgb', emissiveMap => lit({ color: 0, emissive: 0xffffff, emissiveMap })],
      lightMap: ['srgb', lightMap => Object.assign(lit({}), { lightMap })],
      normalMap: ['linear', normalMap => lit({ normalMap })],
      occlusionMap: ['linear', occlusionMap => lit({ occlusionMap })],
      metallicRoughnessMap: ['linear', metallicRoughnessMap => lit({ metallic: 1, metallicRoughnessMap })],
      matcap: ['srgb', matcap => W.createMatcapMaterial3D({ matcap, toneMapped: false })],
      weights: [
        'linear',
        weights => Object.assign(lit({}), { splat: { weights, layers: [white, grey, white], repeat: [1, 1, 1, 1] } })
      ],
      'first layer': [
        'srgb',
        layer => Object.assign(lit({}), { splat: { weights: white, layers: [layer, grey], repeat: [1, 1, 1, 1] } })
      ],
      'second layer': [
        'srgb',
        layer => Object.assign(lit({}), { splat: { weights: white, layers: [grey, layer], repeat: [1, 1, 1, 1] } })
      ]
    };
  for (const [name, [colorSpace, make]] of Object.entries(slots)) {
    const [node, still] = drawn[colorSpace].map(
      texture => new W.Mesh3D(name === 'matcap' ? ball : card, own(make(texture)))
    );
    await compare('target as ' + name, node, still, front);
  }
  // A picture beside a target stays the way it is.
  const [target, picture] = drawn.srgb;
  await compare(
    'picture beside a target',
    new W.Mesh3D(card, own(lit({ map: target, color: 0x202020, emissive: 0xffffff, emissiveMap: picture }))),
    new W.Mesh3D(card, own(lit({ map: picture, color: 0x202020, emissive: 0xffffff, emissiveMap: picture }))),
    front
  );

  // The lamp stands at the eye, so somewhere on the ball both look the same way.
  const eye = W.createPerspectiveCamera3D({ fov: 20, aspect: 1, near: 0.01, far: 30 }),
    globe = own(W.createSphereGeometry3D({ radius: 0.3, widthSegments: 64, heightSegments: 48 })),
    matt = own(lit({ roughness: 0.8 }));
  let black = 0;
  for (let k = 1; k <= 120; k++) {
    const far = k * 0.05,
      place = [Math.sin(k * 0.37), 0.2, Math.cos(k * 0.37)].map(value => value * far),
      ball = new W.Mesh3D(globe, matt).setScale(far, far, far),
      scene = new W.Scene3D();
    eye.setPosition(...place).lookAt(0, 0, 0);
    scene.addChild(
      W.createDirectionalLight3D({ intensity: 1 })
        .setPosition(...place)
        .lookAt(0, 0, 0)
    );
    scene.addChild(ball);
    if (!renderer.render(scene, eye, odd)) throw new Error('Renderer lost during draw sides');
    const pixels = await renderer.readRenderTargetPixels(odd);
    for (let y = 20; y < 29; y++) for (let x = 20; x < 29; x++) if (pixels[(y * odd.width + x) * 4] === 0) black++;
  }
  seen['black pixels'] = black;
  if (black > 0) wrong.push('black pixels (' + black + ')');

  for (const [name, scale, angle] of [
    ['plain', up, 0],
    ['mirrored along z', [1, 1, -1], 0],
    ['mirrored along x', [-1, 1, 1], 0],
    ['turned', up, 2]
  ])
    for (const side of ['front', 'double']) {
      const solid = () => own(lit({ side })),
        smoke = new W.GpuParticles3D({
          count: 1,
          lifetime: 100,
          speed: 0,
          startSize: 1,
          fadeIn: 0,
          fadeOut: 0,
          loop: false,
          duration: 0,
          space: 'world'
        }),
        shell = solid();
      own(smoke.geometry);
      own(smoke.material);
      shell.shader = smoke.material.shader;
      smoke.geometry = cone;
      smoke.material = shell;
      smoke.setScale(...scale).setRotation(0, angle, 0);
      smoke.update(1);
      await compare(['particle, emitter ' + name, side].join(', '), smoke, new W.Mesh3D(cone, solid()));
      const sparks = new W.ParticleEmitter3D({
        capacity: 1,
        rate: 0,
        speed: 0,
        lifetime: 100,
        startSize: 1,
        endOpacity: 1
      });
      own(sparks.geometry);
      own(sparks.material);
      sparks.geometry = cone;
      sparks.material = solid();
      sparks.setScale(...scale).setRotation(0, angle, 0);
      sparks.burst(1);
      sparks.update(0.1);
      await compare(['particle on the CPU, emitter ' + name, side].join(', '), sparks, new W.Mesh3D(cone, solid()));
    }
  for (const each of owned) each.dispose?.();
  if (wrong.length) throw new Error('Draws differ from plain meshes: ' + wrong.join('; '));
  return seen;
}

/**
 * A flipped image upload must not disturb the bone matrices uploaded after it:
 * the skinned picture before and after drawing a flipY texture has to be identical.
 */
export async function verifySkinAfterFlippedUpload(W, renderer) {
  const camera = W.createOrthographicCamera3D({ height: 4, aspect: 1, near: 0.1, far: 10 });
  camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
  const scene = new W.Scene3D();
  scene.background = [0, 0, 0];
  scene.addChild(camera);
  const height = 2.4,
    geometry = W.createCylinderGeometry3D({
      radiusTop: 0.2,
      radiusBottom: 0.3,
      height,
      radialSegments: 12,
      heightSegments: 12
    });
  const positions = geometry.getAttribute('position').data,
    joints = new Uint16Array((positions.length / 3) * 4),
    weights = new Float32Array((positions.length / 3) * 4);
  for (let i = 0; i < positions.length / 3; i++) {
    const upper = positions[i * 3 + 1] > 0 ? 1 : 0;
    joints.set([upper, 0, 0, 0], i * 4);
    weights.set([1, 0, 0, 0], i * 4);
  }
  geometry.setAttribute('joints', new W.Attribute3D(joints, 4));
  geometry.setAttribute('weights', new W.Attribute3D(weights, 4));
  const material = W.createUnlitMaterial3D({ color: 0xffffff, toneMapped: false }),
    mesh = new W.Mesh3D(geometry, material);
  const lower = new W.Bone3D(),
    upper = new W.Bone3D();
  mesh.addChild(lower);
  lower.addChild(upper);
  scene.addChild(mesh);
  mesh.updateWorldMatrices();
  mesh.bind(new W.Skeleton3D([lower, upper]));
  // The two bones differ, so swapping their rows moves the mesh visibly.
  upper.setPosition(0.9, 0, 0);
  upper.setRotation(0, 0, 0.6);
  const flipped = new W.Texture3D(
    { width: 2, height: 2, data: new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255]) },
    { flipY: true, mipmaps: false }
  );
  const tileMaterial = W.createUnlitMaterial3D({ map: flipped, toneMapped: false }),
    tileGeometry = W.createPlaneGeometry3D({ width: 0.4, height: 0.4 }),
    tile = new W.Mesh3D(tileGeometry, tileMaterial);
  tile.setPosition(-1.6, -1.6, 0);
  const target = new W.RenderTarget3D(64, 64);
  try {
    if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost before the flipped upload');
    const before = (await renderer.readRenderTargetPixels(target)).slice();
    scene.addChild(tile);
    renderer.render(scene, camera, target);
    scene.removeChild(tile);
    for (let pass = 0; pass < 2; pass++) {
      upper.markTransformDirty();
      renderer.render(scene, camera, target);
      const after = await renderer.readRenderTargetPixels(target);
      let lit = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (before[i] > 128) lit++;
        if (Math.abs(before[i] - after[i]) > 2)
          throw new Error('Bone matrices changed after a flipped texture upload (pixel ' + i / 4 + ')');
      }
      if (lit < 50) throw new Error('The skinned mesh did not draw');
    }
  } finally {
    target.dispose();
    flipped.dispose();
    tileMaterial.dispose();
    tileGeometry.dispose();
    material.dispose();
    geometry.dispose();
  }
}

export async function verifySoftDepthVisibility(W, renderer) {
  const camera = W.createOrthographicCamera3D({ height: 2, aspect: 1, near: 0.1, far: 10 });
  camera.setPosition(0, 0, 4).lookAt(0, 0, 0);
  const scene = new W.Scene3D();
  scene.background = [0, 0, 0];
  const particle = W.createGpuParticles3D({
    count: 1,
    lifetime: 2,
    loop: false,
    speed: 0,
    startSize: 0.6,
    startColor: 0x00ff00,
    fadeIn: 0,
    fadeOut: 0,
    softness: 0.4,
    blending: 'normal'
  });
  particle.time = 1;
  const wall = new W.Mesh3D(
    W.createPlaneGeometry3D({ width: 1, height: 1 }),
    W.createUnlitMaterial3D({ color: 0x000000, side: 'front' })
  );
  const output = new W.RenderTarget3D(16, 16);
  scene.addChild(particle);
  async function green() {
    if (!renderer.render(scene, camera, output)) throw new Error('Renderer lost during soft depth verification');
    const data = await renderer.readRenderTargetPixels(output);
    return data[(8 * output.width + 8) * 4 + 1];
  }
  try {
    const clear = await green();
    wall.setPosition(0, 0, 0.25).setRotation(0, Math.PI, 0);
    scene.addChild(wall);
    const back = await green();
    if (clear < 210 || Math.abs(clear - back) > 2)
      throw new Error('A hidden backface changed soft particle visibility: ' + clear + ', ' + back);
    wall.setPosition(0, 0, -0.05).setRotation(0, 0, 0);
    const front = await green();
    if (front < 40 || front > 150) throw new Error('A visible face did not fade the particle: ' + front);
    const turn = Math.PI / 3,
      sampleX = 1 / output.width;
    // Match the flat wall's depth at the sampled pixel; a shadow slope bias would change the fade.
    wall.setPosition(0, 0, -0.05 + Math.tan(turn) * sampleX).setRotation(0, turn, 0);
    const slope = await green();
    if (Math.abs(front - slope) > 3) throw new Error('Soft depth changed with wall slope: ' + front + ', ' + slope);
    return { clear, back, front, slope };
  } finally {
    output.dispose();
    particle.dispose();
    wall.geometry.dispose();
    wall.material.dispose();
  }
}

export async function verifyObliquePostDepth(W, renderer, createCustomPost3D) {
  const savedToneMapping = renderer.toneMapping;
  const camera = W.createPerspectiveCamera3D({ aspect: 1, near: 0.1, far: 100 });
  camera.customProjection = camera.projectionMatrix.slice();
  // Make clip depth depend on view X and Y. The wall still has constant view depth.
  camera.customProjection[2] = 0.05;
  camera.customProjection[6] = -0.04;
  const scene = new W.Scene3D();
  const geometry = W.createPlaneGeometry3D({ width: 6, height: 6 });
  const material = W.createUnlitMaterial3D();
  scene.addChild(new W.Mesh3D(geometry, material)).setPosition(0, 0, -8);
  const target = new W.RenderTarget3D(64, 64);
  const post = { ...renderer.postProcess };
  try {
    renderer.toneMapping = 'none';
    Object.assign(renderer.postProcess, {
      enabled: true,
      bloom: false,
      fxaa: false,
      custom: createCustomPost3D({
        key: 'verify-oblique-depth',
        glsl: 'vec3 customPost(vec3 c, vec2 uv) { return abs(sceneDepth(uv) - 8.0) < 0.05 ? vec3(0, 1, 0) : vec3(1, 0, 0); }',
        wgsl: 'fn customPost(c: vec3f, uv: vec2f) -> vec3f { return select(vec3f(1, 0, 0), vec3f(0, 1, 0), abs(sceneDepth(uv) - 8.0) < 0.05); }'
      })
    });
    if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost during oblique depth check');
    const pixels = await renderer.readRenderTargetPixels(target);
    for (const [x, y] of [
      [19, 32],
      [32, 32],
      [43, 32],
      [32, 20],
      [32, 44]
    ]) {
      const offset = (y * target.width + x) * 4;
      const rgba = pixels.subarray(offset, offset + 4);
      if (rgba[0] > 2 || rgba[1] < 253)
        throw new Error(`Expected depth 8 at ${x},${y} under oblique projection, got RGBA ${rgba.join(',')}`);
    }
  } finally {
    renderer.toneMapping = savedToneMapping;
    Object.assign(renderer.postProcess, post);
    target.dispose();
    material.dispose();
    geometry.dispose();
  }
}

/**
 * With post-processing, an untoned draw keeps its color, does not glow and stays behind nearer scene geometry; a
 * mirror that inherits the tone mapping and a captured cube are drawn without the curve. Each is compared with a
 * reference drawn in the same run, so the check holds on any device.
 */
export async function verifyUntonedPost(W, renderer, captureCubeTexture3D) {
  const saved = { toneMapping: renderer.toneMapping, exposure: renderer.exposure, post: { ...renderer.postProcess } };
  const owned = [];
  const own = value => (owned.push(value), value);
  const pixel = (data, width, x, y) => Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3));
  const near = (a, b, tolerance) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance);
  try {
    renderer.toneMapping = 'aces';
    renderer.exposure = 1;
    Object.assign(renderer.postProcess, {
      enabled: true,
      fxaa: false,
      msaa: false,
      bloom: true,
      bloomThreshold: 0.5,
      bloomIntensity: 2
    });

    // A white untoned label over the middle of the view, half hidden behind a nearer toned grey strip.
    const camera = W.createOrthographicCamera3D({ height: 2, aspect: 1, near: 0.1, far: 10 });
    camera.setPosition(0, 0, 4).lookAt(0, 0, 0);
    const scene = new W.Scene3D();
    scene.background = [0, 0, 0];
    const square = own(W.createPlaneGeometry3D({ width: 1, height: 1 })),
      strip = own(W.createPlaneGeometry3D({ width: 0.25, height: 1 }));
    const label = new W.Mesh3D(
      square,
      own(W.createUnlitMaterial3D({ color: [1, 1, 1], alphaMode: 'blend', toneMapped: false, side: 'double' }))
    );
    const cover = new W.Mesh3D(strip, own(W.createUnlitMaterial3D({ color: [0.18, 0.18, 0.18], side: 'double' })));
    cover.setPosition(-0.375, 0, 0.5);
    scene.addChild(label);
    scene.addChild(cover);
    const target = own(new W.RenderTarget3D(32, 32));
    const draw = async () => {
      if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost during untoned post verification');
      const data = await renderer.readRenderTargetPixels(target);
      return { label: pixel(data, 32, 20, 16), cover: pixel(data, 32, 10, 16), outside: pixel(data, 32, 28, 16) };
    };
    label.visible = false;
    const without = await draw();
    label.visible = true;
    const shown = await draw();
    if (shown.label.some(value => value < 250))
      throw new Error('An untoned draw was tone mapped by the post chain: ' + shown.label.join(','));
    if (!near(shown.cover, without.cover, 2))
      throw new Error('An untoned draw was not hidden by nearer geometry: ' + shown.cover + ' / ' + without.cover);
    if (!near(shown.outside, without.outside, 2))
      throw new Error('An untoned draw glowed: ' + shown.outside + ' / ' + without.outside);

    // A grey ceiling seen in a floor mirror: inheriting the curve under the chain must equal no curve at all.
    const sky = new W.Scene3D();
    sky.background = [0, 0, 0];
    const ceiling = new W.Mesh3D(
      own(W.createPlaneGeometry3D({ width: 200, height: 200 })),
      own(W.createUnlitMaterial3D({ color: [0.18, 0.18, 0.18], side: 'double' }))
    );
    ceiling.setPosition(0, 6, 0).setRotation(Math.PI / 2, 0, 0);
    sky.addChild(ceiling);
    const eye = W.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 100 });
    eye.setPosition(0, 3, 1).lookAt(0, 0, 0);
    const mirror = new W.PlanarReflection3D({ width: 16, height: 16 });
    owned.push(mirror);
    const mirrored = async toneMapping => {
      mirror.toneMapping = toneMapping;
      if (!mirror.render(renderer, sky, eye, [0, 1, 0, 0])) throw new Error('The mirror was not drawn');
      return pixel(await renderer.readRenderTargetPixels(mirror.target), 16, 8, 8);
    };
    const inherited = await mirrored(undefined),
      linear = await mirrored('none'),
      curved = await mirrored('aces');
    if (!near(inherited, linear, 1) || near(inherited, curved, 4))
      throw new Error('A mirror under post-processing was tone mapped: ' + inherited + ' / ' + linear + ' / ' + curved);

    // A captured cube holds linear light whatever the renderer's curve.
    const room = new W.Scene3D();
    room.addChild(
      new W.Mesh3D(
        own(W.createBoxGeometry3D({ width: 10, height: 10, depth: 10 })),
        own(W.createUnlitMaterial3D({ color: [0.18, 0.18, 0.18], side: 'double' }))
      )
    );
    const face = async toneMapping => {
      renderer.toneMapping = toneMapping;
      const cube = await captureCubeTexture3D(renderer, room, [0, 0, 0], { size: 8 });
      try {
        if (renderer.toneMapping !== toneMapping) throw new Error('The capture changed the tone mapping');
        return pixel(cube.faces[0].data, 8, 4, 4);
      } finally {
        cube.dispose();
      }
    };
    const toned = await face('aces'),
      plain = await face('none');
    if (!near(toned, plain, 1)) throw new Error('A captured cube was tone mapped: ' + toned + ' / ' + plain);
    return { label: shown.label, mirror: inherited, cube: toned };
  } finally {
    renderer.toneMapping = saved.toneMapping;
    renderer.exposure = saved.exposure;
    Object.assign(renderer.postProcess, saved.post);
    for (const value of owned.reverse()) value.dispose();
  }
}

/**
 * A surface laid in a model's own coordinates stays on the model. The same picture has to come out when the model, its
 * light and the camera move together, when the model is twice as large and seen from twice as far, when an instance, a
 * bone or a morph target places it instead of its own transform, and when its normals come from its facets; mirrored,
 * the picture is the other way round. On a model that stands unturned at the origin both spaces are one, colour and
 * relief alike. A surface laid in the world has to change as the model moves through it.
 */
export async function verifyObjectSurface(W, renderer) {
  const target = new W.RenderTarget3D(160, 160),
    size = target.width;
  const box = (more = {}) => {
    const geometry = W.createBoxGeometry3D({ width: 1.4, height: 1.4, depth: 1.4 });
    if (more.withoutNormals) geometry.removeAttribute('normal');
    const count = geometry.getAttribute('position').data.length / 3;
    if (more.skinned) {
      geometry.setAttribute('joints', new W.Attribute3D(new Uint16Array(count * 4), 4));
      geometry.setAttribute(
        'weights',
        new W.Attribute3D(
          Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
          4
        )
      );
    }
    if (more.shifted) {
      const shift = Float32Array.from({ length: count * 3 }, (_, i) => more.shifted[i % 3]);
      geometry.setMorphTargets([{ name: 'shift', position: shift }]);
    }
    return geometry;
  };
  // One box before a camera and a light, all on a stage that can be moved as one.
  const picture = async (
    material,
    { stage: placed, scale = 1, mirrored, how = 'mesh', withoutNormals, unturned } = {}
  ) => {
    const scene = new W.Scene3D(),
      stage = new W.Object3D(),
      camera = W.createPerspectiveCamera3D({ fov: 40, aspect: 1, near: 0.1, far: 50 }),
      sun = W.createDirectionalLight3D({ intensity: 3 });
    scene.background = [0, 0, 0];
    scene.addChild(stage);
    camera.setPosition(0, 0, 4 * scale).lookAt(0, 0, 0);
    sun.setPosition(0, 5, 3).lookAt(0, 0, 0);
    stage.addChild(camera);
    stage.addChild(sun);
    stage.addChild(W.createAmbientLight3D({ intensity: 0.3 }));
    const geometry = box({
      withoutNormals,
      skinned: how === 'bone',
      shifted: how === 'morph' ? [0.3, 0.2, -0.1] : undefined
    });
    const place = node => node.setRotation(0.5, 0.6, 0.1).setScale(scale);
    let mesh;
    if (how === 'instance') {
      const pose = place(new W.Object3D());
      pose.updateWorldMatrices();
      mesh = new W.InstancedMesh3D(geometry, material, 1);
      mesh.setMatrixAt(0, pose.matrixWorld);
    } else mesh = new W.Mesh3D(geometry, material);
    if (how === 'bone') {
      const bone = new W.Bone3D();
      mesh.addChild(bone);
      mesh.updateWorldMatrices();
      mesh.bind(new W.Skeleton3D([bone]));
      place(bone);
    } else if (how !== 'instance' && !unturned) place(mesh);
    if (how === 'morph') {
      // The target moves every vertex alike, and the place of the mesh takes the move back.
      mesh.morphWeights[0] = 1;
      mesh.updateWorldMatrices();
      const m = mesh.matrixWorld,
        [x, y, z] = [0.3, 0.2, -0.1];
      mesh.setPosition(
        -(m[0] * x + m[4] * y + m[8] * z),
        -(m[1] * x + m[5] * y + m[9] * z),
        -(m[2] * x + m[6] * y + m[10] * z)
      );
    }
    const mirror = new W.Object3D();
    if (mirrored) mirror.setScale(-1, 1, 1);
    mirror.addChild(mesh);
    (unturned ? scene : stage).addChild(mirror);
    if (unturned) stage.setRotation(-0.5, 0.6, 0.1);
    if (placed) stage.setPosition(3.1, -2.3, 5.7).setRotation(0.4, 1.1, -0.7);
    try {
      if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost while drawing a surface');
      return Uint8Array.from(await renderer.readRenderTargetPixels(target));
    } finally {
      geometry.dispose();
    }
  };
  const flipped = pixels => {
    const out = new Uint8Array(pixels.length);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        out.set(pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4), (y * size + size - 1 - x) * 4);
    return out;
  };
  const difference = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  };
  const report = {};
  try {
    for (const surface of ['wood', 'brick', 'cloth']) {
      const options = { surface, color: 0xc08a50, strength: 1, bump: 1, scale: surface === 'cloth' ? 6 : 3 },
        own = W.createSurfaceMaterial3D({ ...options, space: 'object' }),
        world = W.createSurfaceMaterial3D(options);
      try {
        const still = await picture(own),
          measured = {
            moved: difference(still, await picture(own, { stage: true })),
            grown: difference(still, await picture(own, { scale: 2 })),
            instance: difference(still, await picture(own, { how: 'instance' })),
            bone: difference(still, await picture(own, { how: 'bone' })),
            morph: difference(still, await picture(own, { how: 'morph' })),
            withoutNormals: difference(still, await picture(own, { withoutNormals: true })),
            mirrored: difference(still, flipped(await picture(own, { mirrored: true }))),
            unturned: difference(await picture(own, { unturned: true }), await picture(world, { unturned: true }))
          },
          worldMoved = difference(await picture(world), await picture(world, { stage: true }));
        report[surface] = { ...measured, worldMoved };
        for (const [name, value] of Object.entries(measured))
          if (!(value < 0.05)) throw new Error('A surface on a model changed: ' + surface + ' ' + name + ' ' + value);
        if (!(worldMoved > 3))
          throw new Error('A surface in the world moved with the model: ' + surface + ' ' + worldMoved);
      } finally {
        own.dispose();
        world.dispose();
      }
    }
  } finally {
    target.dispose();
  }
  return report;
}

/** A standard receiver must stay visible and draw a shadow with every directional atlas split count. */
export async function verifyDirectionalShadowReceiver(W, renderer) {
  const scene = new W.Scene3D();
  const camera = W.createPerspectiveCamera3D({ fov: 48, near: 0.1, far: 60 });
  camera.setPosition(4, 4, 8).lookAt(0, 0, 0);
  const sun = W.createDirectionalLight3D({ intensity: 1.8, castShadow: true });
  sun.setPosition(4, 7, 3).lookAt(0, 0, 0);
  Object.assign(sun.shadow, { extent: 7, near: 0.1, far: 35, cascadeDistance: 24 });
  scene.addChild(sun);
  scene.addChild(W.createAmbientLight3D({ intensity: 0.2 }));
  const plane = W.createPlaneGeometry3D({ width: 16, height: 16 });
  const box = W.createBoxGeometry3D({ width: 1.4, height: 2, depth: 1.4 });
  const floorMaterial = W.createStandardMaterial3D({ color: 0xcccccc });
  const boxMaterial = W.createStandardMaterial3D({ color: 0x669933 });
  const floor = new W.Mesh3D(plane, floorMaterial);
  floor.setRotation(-Math.PI / 2, 0, 0);
  floor.castShadow = false;
  floor.receiveShadow = true;
  scene.addChild(floor);
  const caster = new W.Mesh3D(box, boxMaterial);
  caster.castShadow = true;
  caster.receiveShadow = true;
  caster.setPosition(0, 1, 0);
  scene.addChild(caster);
  const target = new W.RenderTarget3D(128, 96);
  const post = { ...renderer.postProcess };
  const shadows = renderer.shadowsEnabled;
  async function pixels() {
    if (!renderer.render(scene, camera, target)) throw new Error('Directional shadow render failed');
    return await renderer.readRenderTargetPixels(target);
  }
  try {
    Object.assign(renderer.postProcess, { enabled: true, ssao: true, bloom: true, fxaa: true });
    renderer.shadowsEnabled = false;
    const reference = await pixels();
    renderer.shadowsEnabled = true;
    const counts = [];
    for (const cascades of [1, 2, 3, 4]) {
      sun.shadow.cascades = cascades;
      const shadowed = await pixels();
      let darkened = 0;
      let stillLit = 0;
      for (let i = 0; i < shadowed.length; i += 4) {
        const red = reference[i] - shadowed[i],
          green = reference[i + 1] - shadowed[i + 1];
        if (red > 20 && green > 20) darkened++;
        if (reference[i] > 48 && reference[i + 1] > 48 && Math.abs(red) < 3 && Math.abs(green) < 3) stillLit++;
      }
      if (renderer.info.shadowMaps !== cascades || darkened < 12 || stillLit < 64)
        throw new Error(
          `Directional shadows: expected ${cascades} maps, lit and shadowed geometry; got ${renderer.info.shadowMaps} maps, ${stillLit} lit and ${darkened} darkened pixels`
        );
      counts.push(darkened);
    }
    return counts;
  } finally {
    renderer.shadowsEnabled = shadows;
    Object.assign(renderer.postProcess, post);
    target.dispose();
    floorMaterial.dispose();
    boxMaterial.dispose();
    plane.dispose();
    box.dispose();
  }
}

/** Folding repeated meshes into instanced draws must not change a pixel, only the number of draws. */
export async function verifyAutoInstancing(W, renderer) {
  const scene = new W.Scene3D();
  scene.background = [0.1, 0.12, 0.16];
  const camera = W.createPerspectiveCamera3D({ aspect: 1, fov: 50, near: 0.1, far: 100 });
  camera.setPosition(6, 9, 14).lookAt(0, 0, 0);
  scene.addChild(camera);
  scene.addChild(W.createAmbientLight3D({ intensity: 0.2 }));
  const sun = W.createDirectionalLight3D({ intensity: 1.8, castShadow: true });
  sun.setPosition(5, 10, 4).lookAt(0, 0, 0);
  sun.shadow.extent = 14;
  scene.addChild(sun);
  const floor = new W.Mesh3D(
    W.createPlaneGeometry3D({ width: 30, height: 30 }),
    W.createStandardMaterial3D({ color: 0xbbbbbb })
  );
  floor.setRotation(-Math.PI / 2, 0, 0);
  floor.receiveShadow = true;
  floor.castShadow = false;
  scene.addChild(floor);
  const box = W.createBoxGeometry3D({}),
    ball = W.createSphereGeometry3D({ radius: 0.5 }),
    paints = [W.createStandardMaterial3D({ color: 0xcc5533 }), W.createLambertMaterial3D({ color: 0x3377cc })];
  for (let i = 0; i < 90; i++) {
    const mesh = new W.Mesh3D(i % 3 ? box : ball, paints[i % 2]);
    mesh
      .setPosition(-7 + (i % 10) * 1.5, 0.5 + (i % 4) * 0.2, -6 + Math.floor(i / 10) * 1.5)
      .setRotation(i * 0.3, i * 0.7, 0)
      .setScale(0.6 + (i % 5) * 0.1);
    // A few that must stay on their own or in runs of their own: mirrored, not receiving shadows, on another layer.
    if (i % 17 === 0) mesh.setScale(-0.8, 0.8, 0.8);
    mesh.receiveShadow = i % 11 !== 0;
    mesh.layers = i % 13 === 0 ? 3 : 1;
    scene.addChild(mesh);
  }
  const target = new W.RenderTarget3D(96, 96);
  try {
    renderer.autoInstancing = false;
    if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost during the instancing check');
    const plain = Array.from(await renderer.readRenderTargetPixels(target)),
      plainDraws = renderer.info.drawCalls;
    renderer.autoInstancing = true;
    if (!renderer.render(scene, camera, target)) throw new Error('Renderer lost during the instancing check');
    const folded = await renderer.readRenderTargetPixels(target),
      foldedDraws = renderer.info.drawCalls;
    let worst = 0,
      varied = false;
    for (let i = 0; i < plain.length; i++) {
      worst = Math.max(worst, Math.abs(plain[i] - folded[i]));
      if (plain[i] !== plain[i % 4]) varied = true;
    }
    if (!varied) throw new Error('The instancing check drew a single color');
    if (worst > 1) throw new Error('Automatic instancing changed the image by ' + worst + ' of 255');
    if (!(foldedDraws < plainDraws / 2))
      throw new Error('Automatic instancing drew ' + foldedDraws + ' times against ' + plainDraws);
    // Moving one mesh must show up in the next frame.
    scene.children[40].setPosition(0, 4, 0);
    renderer.render(scene, camera, target);
    const moved = await renderer.readRenderTargetPixels(target);
    renderer.autoInstancing = false;
    renderer.render(scene, camera, target);
    const reference = await renderer.readRenderTargetPixels(target);
    let drift = 0,
      changed = 0;
    for (let i = 0; i < moved.length; i++) {
      drift = Math.max(drift, Math.abs(moved[i] - reference[i]));
      if (moved[i] !== folded[i]) changed++;
    }
    if (drift > 1 || changed === 0)
      throw new Error('A moved mesh was not redrawn in its instanced run: drift ' + drift + ', changed ' + changed);
  } finally {
    renderer.autoInstancing = true;
    target.dispose();
  }
}

export function buildCases(W, web) {
  const checker = (size, cells, a, b) => {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        data.set(
          [...((Math.floor((x * cells) / size) + Math.floor((y * cells) / size)) & 1 ? b : a), 255],
          (y * size + x) * 4
        );
    return new W.Texture3D({ width: size, height: size, data });
  };
  const dot = size => {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
        data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d) ** 2)], (y * size + x) * 4);
      }
    return new W.Texture3D({ width: size, height: size, data }, { wrapS: 'clamp', wrapT: 'clamp' });
  };
  const base = (bg = [0.05, 0.08, 0.12]) => {
    const scene = new W.Scene3D();
    scene.background = bg;
    const camera = W.createPerspectiveCamera3D({ aspect: 1.6, fov: 50, near: 0.1, far: 100 });
    camera.setPosition(3, 2.5, 5).lookAt(0, 0.4, 0);
    scene.addChild(camera);
    return { scene, camera };
  };
  const lights = (scene, shadow = false) => {
    scene.addChild(W.createAmbientLight3D({ intensity: 0.15 }));
    const sun = W.createDirectionalLight3D({ intensity: 1.8, castShadow: shadow });
    sun.setPosition(4, 7, 3).lookAt(0, 0, 0);
    Object.assign(sun.shadow, { extent: 6, near: 1, far: 20 });
    scene.addChild(sun);
    return sun;
  };
  const floor = scene => {
    const m = new W.Mesh3D(
      W.createPlaneGeometry3D({ width: 12, height: 12 }),
      W.createStandardMaterial3D({ color: 0xbbbbbb, roughness: 0.9 })
    );
    m.setRotation(-Math.PI / 2, 0, 0);
    m.castShadow = false;
    scene.addChild(m);
    return m;
  };
  return {
    unlitTexture() {
      const s = base();
      const t = checker(64, 8, [230, 60, 60], [40, 60, 220]);
      t.repeat.set([2, 1]);
      t.rotation = 0.3;
      t.offset.set([0.1, 0.2]);
      s.scene.addChild(
        new W.Mesh3D(W.createBoxGeometry3D({ width: 2, height: 2, depth: 2 }), W.createUnlitMaterial3D({ map: t }))
      );
      return s;
    },
    shadings() {
      const s = base();
      lights(s.scene);
      floor(s.scene);
      const mats = [
        W.createLambertMaterial3D({ color: 0xcc5544 }),
        W.createPhongMaterial3D({ color: 0x44aa55, shininess: 40, specular: 0x888888 }),
        W.createStandardMaterial3D({ color: 0x4466dd, roughness: 0.35, metallic: 0.2 }),
        W.createStandardMaterial3D({ color: 0xdddddd, roughness: 0.6, flatShading: true })
      ];
      mats.forEach((m, i) => {
        const mesh = new W.Mesh3D(
          W.createSphereGeometry3D({ radius: 0.6, widthSegments: i === 3 ? 8 : 32, heightSegments: i === 3 ? 6 : 20 }),
          m
        );
        mesh.setPosition(-2.1 + i * 1.4, 0.6, 0);
        s.scene.addChild(mesh);
      });
      const p = W.createPointLight3D({ color: 0xff8844, intensity: 6, range: 6 });
      p.setPosition(0, 1.5, 2);
      s.scene.addChild(p);
      return s;
    },
    shadows() {
      const s = base();
      lights(s.scene, true);
      floor(s.scene);
      const spot = W.createSpotLight3D({
        color: 0x88aaff,
        intensity: 40,
        range: 15,
        angle: 0.5,
        penumbra: 0.3,
        castShadow: true
      });
      spot.setPosition(-3, 5, 2).lookAt(0, 0, 0);
      s.scene.addChild(spot);
      [
        [-1, 0.5, 0],
        [1, 0.75, -0.5],
        [0, 0.3, 1.5]
      ].forEach((p, i) => {
        const mesh = new W.Mesh3D(
          i === 1
            ? W.createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.4, height: 1.5 })
            : W.createBoxGeometry3D({ width: 1, height: p[1] * 2, depth: 1 }),
          W.createStandardMaterial3D({ color: [0xdd6655, 0x55bb77, 0x6677dd][i], roughness: 0.5 })
        );
        mesh.setPosition(...p);
        mesh.setRotation(0, i * 0.5, 0);
        s.scene.addChild(mesh);
      });
      return s;
    },
    environment() {
      const s = base();
      const sky = W.createGradientCubeTexture3D([70, 120, 210], [200, 215, 235], [70, 66, 62], 32);
      s.scene.background = sky;
      s.scene.environment = sky;
      s.scene.fog = { kind: 'exponential', color: [0.6, 0.7, 0.8], density: 0.05 };
      lights(s.scene);
      floor(s.scene);
      [0.1, 0.5, 0.9].forEach((r, i) => {
        const mesh = new W.Mesh3D(
          W.createSphereGeometry3D({ radius: 0.7, widthSegments: 40, heightSegments: 24 }),
          W.createStandardMaterial3D({ color: 0xdddddd, metallic: 1, roughness: r })
        );
        mesh.setPosition(-1.7 + i * 1.7, 0.7, 0);
        s.scene.addChild(mesh);
      });
      return s;
    },
    instancing() {
      const s = base();
      lights(s.scene, true);
      floor(s.scene);
      const im = new W.InstancedMesh3D(
        W.createBoxGeometry3D({ width: 0.3, height: 1, depth: 0.3 }),
        W.createLambertMaterial3D({ color: 0xffffff }),
        64
      );
      for (let i = 0; i < 64; i++) {
        const h = 0.3 + ((i * 37) % 11) / 10;
        im.setTransformAt(i, [(i % 8) * 0.5 - 1.75, h / 2, Math.floor(i / 8) * 0.5 - 1.75], [0, 0, 0, 1], [1, h, 1]);
        im.setColorAt(i, (i % 8) / 8, 0.5, Math.floor(i / 8) / 8);
      }
      s.scene.addChild(im);
      return s;
    },
    skinMorph() {
      const s = base();
      lights(s.scene, true);
      floor(s.scene);
      const h = 2.4,
        n = 3;
      const g = W.createCylinderGeometry3D({
        radiusTop: 0.25,
        radiusBottom: 0.3,
        height: h,
        radialSegments: 16,
        heightSegments: 16
      });
      const pos = g.getAttribute('position').data;
      const j = new Uint16Array((pos.length / 3) * 4),
        w = new Float32Array((pos.length / 3) * 4);
      for (let i = 0; i < pos.length / 3; i++) {
        const t = (pos[i * 3 + 1] / h + 0.5) * (n - 1),
          lo = Math.min(Math.floor(t), n - 2),
          k = t - lo;
        j.set([lo, lo + 1, 0, 0], i * 4);
        w.set([1 - k, k, 0, 0], i * 4);
      }
      g.setAttribute('joints', new W.Attribute3D(j, 4));
      g.setAttribute('weights', new W.Attribute3D(w, 4));
      const mesh = new W.Mesh3D(g, W.createStandardMaterial3D({ color: 0x44bbaa, roughness: 0.5 }));
      mesh.setPosition(-1.2, h / 2, 0);
      const bones = [];
      for (let i = 0; i < n; i++) {
        const b = new W.Bone3D();
        b.setPosition(0, i ? h / (n - 1) : -h / 2, 0);
        (i ? bones[i - 1] : mesh).addChild(b);
        bones.push(b);
      }
      s.scene.addChild(mesh);
      mesh.updateWorldMatrices();
      mesh.bind(new W.Skeleton3D(bones));
      bones[1].setRotation(0, 0, 0.5);
      bones[2].setRotation(0, 0, 0.5);
      const sg = W.createSphereGeometry3D({ radius: 0.7, widthSegments: 24, heightSegments: 16 });
      const sp = sg.getAttribute('position').data,
        d = new Float32Array(sp.length);
      for (let i = 0; i < sp.length; i += 3) {
        d[i] = sp[i] * 0.5;
        d[i + 1] = -sp[i + 1] * 0.6;
        d[i + 2] = sp[i + 2] * 0.5;
      }
      sg.setMorphTargets([{ name: 'squash', position: d }]);
      const m2 = new W.Mesh3D(sg, W.createPhongMaterial3D({ color: 0xeeaa33 }));
      m2.setPosition(1.2, 0.7, 0);
      m2.morphWeights[0] = 0.7;
      s.scene.addChild(m2);
      return s;
    },
    spritesLines() {
      const s = base();
      lights(s.scene);
      floor(s.scene);
      s.scene.addChild(W.createGridHelper3D(6, 6, 0x4466aa)).setPosition(0, 0.01, 0);
      s.scene.addChild(W.createAxesHelper3D(1.5)).setPosition(0, 0.02, 0);
      const t = dot(32);
      const sprite = W.createSprite3D({ map: t, color: 0x99ffaa });
      sprite.setPosition(0, 1.5, 0).setScale(1.2);
      s.scene.addChild(sprite);
      const fire = W.createParticleEmitter3D({
        capacity: 200,
        rate: 100,
        lifetime: [0.8, 1.2],
        speed: [0.8, 1.5],
        spread: 0.4,
        startSize: 0.4,
        endSize: 0.1,
        startColor: [1, 0.5, 0.1],
        endColor: [0.9, 0.1, 0],
        startOpacity: 0.6,
        map: t,
        seed: 3
      });
      fire.setPosition(1.5, 0.1, 0);
      s.scene.addChild(fire);
      for (let i = 0; i < 40; i++) fire.update(1 / 30);
      const glass = new W.Mesh3D(
        W.createBoxGeometry3D(),
        W.createStandardMaterial3D({ color: 0x66aaff, opacity: 0.45 })
      );
      glass.setPosition(-1.5, 0.5, 0.5);
      s.scene.addChild(glass);
      const mask = checker(32, 4, [255, 255, 255], [0, 0, 0]);
      const md = mask.source.data;
      for (let i = 0; i < md.length; i += 4) md[i + 3] = md[i];
      const cut = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 1.5, height: 1.5 }),
        W.createUnlitMaterial3D({ map: mask, color: 0xffcc44, alphaMode: 'mask', side: 'double' })
      );
      cut.setPosition(0, 0.8, -1.5);
      s.scene.addChild(cut);
      const wire = new W.Mesh3D(
        W.createTorusGeometry3D({ radius: 0.5, tube: 0.2 }),
        W.createUnlitMaterial3D({ color: 0xffffff })
      );
      wire.material.wireframe = true;
      wire.setPosition(-0.2, 0.9, 1.6);
      s.scene.addChild(wire);
      return s;
    },
    cascades() {
      const s = base([0.5, 0.7, 0.9]);
      s.camera.far = 300;
      s.camera.setPosition(0, 4, 8).lookAt(0, 0, -30);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.3 }));
      const sun = W.createDirectionalLight3D({ intensity: 2, castShadow: true });
      sun.setPosition(10, 20, 5).lookAt(0, 0, 0);
      Object.assign(sun.shadow, { cascades: 4, cascadeDistance: 100, far: 80 });
      s.scene.addChild(sun);
      const ground = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 400, height: 400 }),
        W.createLambertMaterial3D({ color: 0xcccccc })
      );
      ground.setRotation(-Math.PI / 2, 0, 0);
      ground.castShadow = false;
      s.scene.addChild(ground);
      const box = W.createBoxGeometry3D({ width: 1, height: 3, depth: 1 }),
        material = W.createLambertMaterial3D({ color: 0xe65533 });
      for (let i = 0; i < 12; i++)
        for (const x of [-4, 4]) {
          const pillar = new W.Mesh3D(box, material);
          pillar.setPosition(x, 1.5, 2 - i * 8);
          s.scene.addChild(pillar);
        }
      return s;
    },
    postProcess() {
      const s = base([0.02, 0.02, 0.05]);
      lights(s.scene);
      const glow = W.createStandardMaterial3D({ color: 0x000000, emissive: [1, 0.6, 0.2] });
      glow.emissiveIntensity = 6;
      const ball = new W.Mesh3D(W.createSphereGeometry3D({ radius: 0.7 }), glow);
      ball.setPosition(-1.2, 0.6, 0);
      s.scene.addChild(ball);
      const box = new W.Mesh3D(
        W.createBoxGeometry3D({
          width: 1.2,
          height: 1.2,
          depth: 1.2,
          widthSegments: 6,
          heightSegments: 6,
          depthSegments: 6
        }),
        W.createStandardMaterial3D({ color: 0x3380e6, roughness: 0.4 })
      );
      box.setPosition(1.3, 0.6, 0).setRotation(0.4, 0.6, 0.2);
      s.scene.addChild(box);
      return {
        ...s,
        setup(renderer) {
          Object.assign(renderer.postProcess, {
            enabled: true,
            bloom: true,
            fxaa: true,
            vignette: 0.4,
            saturation: 0.8,
            contrast: 1.1
          });
        }
      };
    },
    compressedTexture() {
      const s = base();
      return {
        ...s,
        setup(renderer) {
          const blocks = {
              bc1: [0x00, 0xf8, 0xe0, 0x07, 0x50, 0x50, 0x05, 0x05],
              'etc2-rgb8': [0xf8, 0x40, 0x00, 0x02, 0, 0, 0, 0]
            },
            format = Object.keys(blocks).find(name => renderer.supportsCompressedFormat(name));
          let texture;
          if (format) {
            const level = new Uint8Array(4 * 8);
            for (let i = 0; i < 4; i++) level.set(blocks[format], i * 8);
            texture = new W.Texture3D(
              { width: 8, height: 8, format, levels: [level, new Uint8Array(blocks[format])] },
              { mipmaps: true, colorSpace: 'srgb', flipY: false, magFilter: 'nearest', minFilter: 'nearest' }
            );
          } else texture = checker(8, 2, [250, 0, 0], [0, 250, 0]);
          s.scene
            .addChild(
              new W.Mesh3D(
                W.createBoxGeometry3D({ width: 2, height: 2, depth: 2 }),
                W.createUnlitMaterial3D({ map: texture })
              )
            )
            .setPosition(0, 0.4, 0);
        }
      };
    },
    screenLayers() {
      const s = base();
      lights(s.scene);
      floor(s.scene);
      const knot = new W.Mesh3D(
        W.createSphereGeometry3D({ radius: 0.8 }),
        W.createStandardMaterial3D({ color: 0xcc8833, roughness: 0.5 })
      );
      knot.setPosition(0, 0.8, 0);
      s.scene.addChild(knot);
      const hud = new Uint8Array(32 * 32 * 4);
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++) hud.set(y < 6 || x < 4 ? [40, 220, 120, 200] : [0, 0, 0, 0], (y * 32 + x) * 4);
      const sky = new Uint8Array(4 * 4 * 4);
      for (let i = 0; i < 16; i++) sky.set([30 + i * 10, 40, 90, 255], i * 4);
      s.scene.background = undefined;
      s.scene.addChild(W.createScreenLayer3D({ width: 4, height: 4, data: sky }, { order: 'underlay' }));
      s.scene.addChild(W.createScreenLayer3D({ width: 32, height: 32, data: hud }));
      return s;
    },
    savedScene() {
      const s = base();
      lights(s.scene, true);
      floor(s.scene);
      const t = checker(16, 4, [240, 240, 240], [60, 90, 200]);
      const box = new W.Mesh3D(
        W.createBoxGeometry3D({ width: 1.4, height: 1.4, depth: 1.4 }),
        W.createStandardMaterial3D({ map: t, roughness: 0.6 })
      );
      box.setPosition(0, 0.7, 0).setRotation(0, 0.5, 0);
      s.scene.addChild(box);
      const im = new W.InstancedMesh3D(
        W.createSphereGeometry3D({ radius: 0.2 }),
        W.createLambertMaterial3D({ color: 0xffcc44 }),
        6
      );
      for (let i = 0; i < 6; i++) {
        const at = new W.Object3D().setPosition(-2.5 + i, 0.2, 1.6);
        at.updateWorldMatrices();
        im.setMatrixAt(i, at.matrixWorld);
      }
      s.scene.addChild(im);
      const restored = W.deserializeScene3D(JSON.parse(JSON.stringify(W.serializeScene3D(s.scene))));
      return { scene: restored.root, camera: restored.cameras[0] };
    },
    stylizedMaterials() {
      const s = base();
      lights(s.scene);
      const N = 32,
        image = new Uint8Array(N * N * 4);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const dx = ((x + 0.5) / N) * 2 - 1,
            dy = ((y + 0.5) / N) * 2 - 1,
            l = Math.sqrt(Math.max(0, 1 - Math.hypot(dx, dy)));
          image.set([255 * l, 160 * l + 60 * Math.max(0, dy), 80 + 100 * Math.max(0, -dx), 255], (y * N + x) * 4);
        }
      const paint = W.createStandardMaterial3D({ color: 0x991111, roughness: 0.7 });
      paint.clearcoat = 1;
      paint.clearcoatRoughness = 0.05;
      const striped = W.createLambertMaterial3D({ color: 0xcccccc });
      striped.shader = W.createCustomShader3D({
        key: 'verify-stripes',
        uniforms: [0.2, 1, 0.3, 8],
        glsl: 'vec4 customFragment(vec4 color, vec3 p, vec3 n, vec2 uv) { float band = step(0.5, fract(p.y * uCustom[0].w)); return vec4(mix(color.rgb, uCustom[0].rgb, band * 0.6), color.a); }',
        wgsl: 'fn customFragment(color: vec4f, p: vec3f, n: vec3f, uv: vec2f) -> vec4f { let band = step(0.5, fract(p.y * material.custom[0].w)); return vec4f(mix(color.rgb, material.custom[0].rgb, band * 0.6), color.a); }'
      });
      const materials = [
        W.createToonMaterial3D({ color: 0xe66633, steps: 3 }),
        W.createMatcapMaterial3D({ matcap: new W.Texture3D({ width: N, height: N, data: image }) }),
        paint,
        striped
      ];
      const geometries = [
        W.createTorusKnotGeometry3D({ radius: 0.6, tube: 0.2 }),
        W.createIcosahedronGeometry3D({ radius: 0.6, detail: 2 }),
        W.createSphereGeometry3D({ radius: 0.6 }),
        W.createExtrudeGeometry3D(
          new W.Shape3D([
            [-0.5, -0.5],
            [0.5, -0.5],
            [0.5, 0.5],
            [0, 0.1],
            [-0.5, 0.5]
          ]),
          { depth: 0.4 }
        )
      ];
      materials.forEach((material, i) => {
        s.scene
          .addChild(new W.Mesh3D(geometries[i], material))
          .setPosition(-2.4 + i * 1.6, 0.7, 0)
          .setRotation(0.3, 0.5, 0);
      });
      return s;
    },
    pointShadows() {
      const s = base([0.02, 0.02, 0.03]);
      s.camera.setPosition(0, 7, 9).lookAt(0, 0.5, 0);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.05 }));
      const lamp = W.createPointLight3D({ intensity: 30, range: 20, castShadow: true });
      lamp.setPosition(0, 2, 0);
      Object.assign(lamp.shadow, { far: 20, bias: 0.002 });
      s.scene.addChild(lamp);
      const ground = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 20, height: 20 }),
        W.createLambertMaterial3D({ color: 0xcccccc })
      );
      ground.setRotation(-Math.PI / 2, 0, 0);
      ground.castShadow = false;
      s.scene.addChild(ground);
      const material = W.createLambertMaterial3D({ color: 0xe68033 }),
        pillar = W.createBoxGeometry3D({ width: 0.6, height: 1.5, depth: 0.6 });
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        s.scene.addChild(new W.Mesh3D(pillar, material)).setPosition(Math.cos(angle) * 3, 0.75, Math.sin(angle) * 3);
      }
      s.scene.addChild(new W.Mesh3D(W.createSphereGeometry3D({ radius: 0.4 }), material)).setPosition(0.8, 3.2, 0.5);
      return s;
    },
    screenSpace() {
      const s = base([0.6, 0.7, 0.8]);
      s.camera.setPosition(3, 3, 6).lookAt(0, 0.8, 0);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.9 }));
      const sun = W.createDirectionalLight3D({ intensity: 0.6 });
      sun.setPosition(2, 6, 3).lookAt(0, 0, 0);
      s.scene.addChild(sun);
      const white = W.createLambertMaterial3D({ color: 0xe6e6e6 });
      s.scene
        .addChild(new W.Mesh3D(W.createPlaneGeometry3D({ width: 12, height: 12 }), white))
        .setRotation(-Math.PI / 2, 0, 0);
      s.scene
        .addChild(new W.Mesh3D(W.createBoxGeometry3D({ width: 12, height: 4, depth: 0.2 }), white))
        .setPosition(0, 2, -2);
      for (let i = 0; i < 5; i++) {
        const h = 0.6 + i * 0.4;
        s.scene
          .addChild(new W.Mesh3D(W.createBoxGeometry3D({ width: 0.8, height: h, depth: 0.8 }), white))
          .setPosition(-3 + i * 1.3, h / 2, -1.2 + (i % 2) * 0.9);
      }
      const ball = new W.Mesh3D(W.createSphereGeometry3D({ radius: 0.6 }), white);
      ball.setPosition(1.5, 0.6, 1.2);
      ball.layers |= 2;
      s.scene.addChild(ball);
      s.scene.clippingPlanes = [[-1, 0, 0, 3.2]];
      return {
        ...s,
        setup(renderer) {
          Object.assign(renderer.postProcess, {
            enabled: true,
            bloom: false,
            fxaa: true,
            ssao: true,
            ssaoRadius: 0.6,
            ssaoIntensity: 1.5,
            outlineLayers: 2,
            outlineThickness: 3,
            outlineColor: [1, 0.4, 0]
          });
        }
      };
    },
    vertexHook() {
      const s = base([0.5, 0.7, 0.9]);
      s.camera.setPosition(0, 4, 9).lookAt(0, 1, 0);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.3 }));
      const sun = W.createDirectionalLight3D({ intensity: 2, castShadow: true });
      sun.setPosition(-4, 8, 3).lookAt(0, 0, 0);
      sun.shadow.extent = 8;
      s.scene.addChild(sun);
      const ground = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 20, height: 20 }),
        W.createLambertMaterial3D({ color: 0xcccbb2 })
      );
      ground.setRotation(-Math.PI / 2, 0, 0);
      ground.castShadow = false;
      s.scene.addChild(ground);
      const swaying = W.createLambertMaterial3D({ color: 0x339933 });
      swaying.shader = W.createCustomShader3D({
        key: 'verify-wind',
        uniforms: [1.3, 0.8, 0, 0],
        glslVertex:
          'vec3 customVertex(vec3 w, vec3 l, vec3 n, vec2 uv, vec4 c) { float bend = uv.y * uv.y * uCustom[0].y; return w + vec3(sin(uCustom[0].x + w.x) * bend + bend + n.x * bend * 0.65, 0.0, 0.0); }',
        wgslVertex:
          'fn customVertex(w: vec3f, l: vec3f, n: vec3f, uv: vec2f, c: vec4f) -> vec3f { let bend = uv.y * uv.y * material.custom[0].y; return w + vec3f(sin(material.custom[0].x + w.x) * bend + bend + n.x * bend * 0.65, 0.0, 0.0); }'
      });
      const blade = W.createCylinderGeometry3D({ radiusTop: 0.05, radiusBottom: 0.15, height: 3, heightSegments: 12 }),
        still = W.createLambertMaterial3D({ color: 0x994d33 });
      for (let i = 0; i < 6; i++)
        s.scene.addChild(new W.Mesh3D(blade, i % 2 ? swaying : still)).setPosition(-5 + i * 2, 1.5, 0);
      return s;
    },
    surfaceExtras() {
      const s = base([0.25, 0.3, 0.4]);
      s.camera.setPosition(0, 1.5, 7).lookAt(0, 0.3, 0);
      lights(s.scene);
      const stripes = new Uint8Array(8 * 8 * 4);
      for (let i = 0; i < 64; i++) stripes.set(i % 8 < 4 ? [255, 120, 30, 255] : [10, 10, 40, 255], i * 4);
      s.scene
        .addChild(
          new W.Mesh3D(
            W.createPlaneGeometry3D({ width: 9, height: 3 }),
            W.createUnlitMaterial3D({
              map: new W.Texture3D(
                { width: 8, height: 8, data: stripes },
                { magFilter: 'nearest', minFilter: 'nearest', mipmaps: false }
              )
            })
          )
        )
        .setPosition(0, 0.5, -2);
      const velvet = W.createStandardMaterial3D({ color: 0x40050d, roughness: 1 });
      velvet.sheen = 1;
      velvet.sheenColor.set([1, 0.5, 0.6]);
      velvet.sheenRoughness = 0.3;
      const baked = W.createLambertMaterial3D({ color: 0xffffff });
      baked.lightMap = new W.Texture3D(
        {
          width: 2,
          height: 2,
          data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255])
        },
        { channel: 1, mipmaps: false, magFilter: 'nearest', minFilter: 'nearest' }
      );
      const quad = W.createPlaneGeometry3D({ width: 1.4, height: 1.4 });
      quad.setAttribute('uv1', new W.Attribute3D(quad.getAttribute('uv').data.slice(), 2));
      const ball = W.createSphereGeometry3D({ radius: 0.7 });
      [
        [velvet, ball],
        [W.createGlassMaterial3D({ color: 0xe6f2ff }), ball],
        [baked, quad]
      ].forEach(([material, geometry], i) => {
        s.scene.addChild(new W.Mesh3D(geometry, material)).setPosition(-3.2 + i * 1.7, 0.5, 0);
      });
      const batch = W.createBatchedMesh3D(W.createLambertMaterial3D({ color: 0xffffff, vertexColors: true }));
      const place = (x, y, scale) => [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, x, y, 0, 1];
      const a = batch.addGeometry(W.createBoxGeometry3D({}), place(2, 0.3, 0.7)),
        b = batch.addGeometry(W.createTorusGeometry3D({}), place(3.1, 0.5, 1));
      batch.setColorAt(a, 1, 0.3, 0.2).setColorAt(b, 0.2, 0.6, 1);
      s.scene.addChild(batch);
      const wave = [];
      for (let i = 0; i <= 40; i++) wave.push([-3.5 + i * 0.175, 1.9 + Math.sin(i * 0.5) * 0.25, 0]);
      s.scene.addChild(W.createFatLine3D(wave, { width: 0.12, color: 0xffcc1a }));
      return s;
    },
    depthOfField() {
      const s = base([0.5, 0.7, 0.9]);
      s.camera.far = 300;
      s.camera.setPosition(0, 4, 8).lookAt(0, 0, -30);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.4 }));
      const sun = W.createDirectionalLight3D({ intensity: 2 });
      sun.setPosition(10, 20, 5).lookAt(0, 0, 0);
      s.scene.addChild(sun);
      s.scene
        .addChild(
          new W.Mesh3D(
            W.createPlaneGeometry3D({ width: 400, height: 400 }),
            W.createLambertMaterial3D({ color: 0xcccccc })
          )
        )
        .setRotation(-Math.PI / 2, 0, 0);
      const pillar = W.createBoxGeometry3D({ width: 1, height: 3, depth: 1 }),
        material = W.createLambertMaterial3D({ color: 0xe65533 });
      for (let i = 0; i < 12; i++)
        for (const x of [-4, 4]) s.scene.addChild(new W.Mesh3D(pillar, material)).setPosition(x, 1.5, 2 - i * 8);
      return {
        ...s,
        setup(renderer) {
          Object.assign(renderer.postProcess, {
            enabled: true,
            bloom: false,
            fxaa: false,
            dof: true,
            dofFocus: 10,
            dofRange: 3,
            dofRadius: 8
          });
        }
      };
    },
    refraction() {
      const s = base([0.25, 0.3, 0.4]);
      s.camera.setPosition(0, 1.5, 7).lookAt(0, 0.3, 0);
      lights(s.scene);
      const checks = new Uint8Array(8 * 8 * 4);
      for (let i = 0; i < 64; i++)
        checks.set(((i % 8) + (i >> 3)) % 2 ? [255, 120, 30, 255] : [10, 10, 40, 255], i * 4);
      s.scene
        .addChild(
          new W.Mesh3D(
            W.createPlaneGeometry3D({ width: 9, height: 4 }),
            W.createUnlitMaterial3D({
              map: new W.Texture3D(
                { width: 8, height: 8, data: checks },
                { magFilter: 'nearest', minFilter: 'nearest', mipmaps: false }
              )
            })
          )
        )
        .setPosition(0, 0.5, -2);
      const frosted = W.createGlassMaterial3D({ color: 0x99ffb3, thickness: 0.5, roughness: 0.6 });
      frosted.attenuationColor.set([0.4, 0.9, 0.5]);
      frosted.attenuationDistance = 0.5;
      const ball = W.createSphereGeometry3D({ radius: 0.9 });
      [
        W.createGlassMaterial3D({ color: 0xe6f2ff }),
        W.createGlassMaterial3D({ thickness: 1.2, ior: 1.5 }),
        frosted
      ].forEach((material, i) => {
        s.scene.addChild(new W.Mesh3D(ball, material)).setPosition(-2.9 + i * 2.4, 0.5, 0);
      });
      s.scene
        .addChild(
          new W.Mesh3D(
            W.createBoxGeometry3D({ width: 1.2, height: 1.2, depth: 0.3 }),
            W.createGlassMaterial3D({ color: 0xffd0d0, thickness: 0.3, ior: 1.33 })
          )
        )
        .setPosition(3.4, 1.6, 0.5)
        .setRotation(0, 0.5, 0.2);
      return s;
    },
    textAndGizmo() {
      const s = base([0.12, 0.14, 0.2]);
      s.camera.setPosition(0, 1.2, 7).lookAt(0, 0.6, 0);
      lights(s.scene);
      const font = W.parseTypefaceFont3D({
        resolution: 1000,
        boundingBox: { yMin: -200, yMax: 800 },
        glyphs: {
          E: {
            ha: 600,
            o: 'm 60 0 l 540 0 l 540 120 l 200 120 l 200 290 l 480 290 l 480 410 l 200 410 l 200 580 l 540 580 l 540 700 l 60 700'
          },
          g: {
            ha: 620,
            o: 'm 310 -10 q 560 250 560 -10 q 310 510 560 510 q 60 250 60 510 q 310 -10 60 -10 m 310 110 q 180 250 180 110 q 310 390 180 390 q 440 250 440 390 q 310 110 440 110'
          },
          r: {
            ha: 460,
            o: 'm 60 0 l 190 0 l 190 300 b 420 390 220 380 320 400 l 420 510 b 190 440 320 520 240 500 l 190 500 l 60 500'
          }
        }
      });
      const text = new W.Mesh3D(
        W.createTextGeometry3D('Egg\nrEg', font, { size: 1.2, depth: 0.35, align: 'center', lineHeight: 1.05 }),
        [
          W.createStandardMaterial3D({ color: 0xf2c14e, roughness: 0.4 }),
          W.createStandardMaterial3D({ color: 0x8a4f1d, roughness: 0.7 })
        ]
      );
      text.setPosition(-1.6, 1.3, 0).setRotation(0, 0.35, 0);
      s.scene.addChild(text);
      const box = new W.Mesh3D(W.createBoxGeometry3D({}), W.createLambertMaterial3D({ color: 0x5aa0e6 }));
      box.setPosition(2, 0.6, 0).setRotation(0.3, 0.6, 0);
      s.scene.addChild(box);
      const modes = ['translate', 'rotate', 'scale'];
      modes.forEach((mode, i) => {
        const target = i === 0 ? box : new W.Object3D();
        if (i > 0) {
          target.setPosition(-3 + i * 1.6, -1.1, 1);
          target.setRotation(0.2, 0.4 * i, 0);
          s.scene.addChild(target);
        }
        const gizmo = W.createTransformGizmo3D(s.camera, { mode, size: 0.14, space: i === 1 ? 'local' : 'world' });
        s.scene.addChild(gizmo);
        gizmo.attach(target);
        if (i === 0) {
          s.scene.updateWorldMatrix();
          s.scene.updateWorldMatrices();
          s.camera.updateViewMatrices();
          const o = new Float32Array(3),
            d = new Float32Array(3),
            c = [...box.getWorldPosition()],
            at = s.camera.worldToScreenPoint([0, 0, 0], [c[0], c[1] + gizmo.scale[1] * 0.6, c[2]]);
          s.camera.screenPointToRay(at[0], at[1], o, d);
          gizmo.hover(o, d);
        }
      });
      return s;
    },
    terrainWater() {
      const s = base([0.5, 0.7, 0.9]);
      const sky = W.createGradientCubeTexture3D([70, 120, 210], [200, 215, 235], [70, 66, 62], 32);
      s.scene.background = sky;
      s.scene.environment = sky;
      s.scene.environmentIntensity = 0.5;
      s.camera.setPosition(0, 5, 17).lookAt(0, 0.5, 0);
      lights(s.scene, true);
      const field = W.createHeightField3D({
        columns: 65,
        rows: 65,
        width: 48,
        depth: 48,
        sample: (x, z) => Math.sin(x * 0.35) * Math.cos(z * 0.3) * 1.6 + Math.hypot(x, z) * 0.16 - 1.8
      });
      const weights = new Uint8Array(16 * 16 * 4);
      for (let i = 0; i < 256; i++) {
        const u = (i % 16) / 15,
          v = (i >> 4) / 15,
          rock = Math.max(0, Math.sin(u * 9) * Math.cos(v * 7)),
          sand = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 3);
        weights.set(
          [Math.round(255 * sand), Math.round(255 * (1 - sand) * (1 - rock)), Math.round(255 * rock), 0],
          i * 4
        );
      }
      const ground = W.createTerrainMaterial3D({
        layers: [
          checker(16, 4, [214, 196, 140], [190, 170, 118]),
          checker(16, 4, [70, 130, 50], [52, 104, 40]),
          checker(16, 2, [120, 116, 110], [84, 82, 80])
        ],
        weights: new W.Texture3D(
          { width: 16, height: 16, data: weights },
          { mipmaps: false, colorSpace: 'linear', wrapS: 'clamp', wrapT: 'clamp' }
        ),
        repeat: [24, 30, 12, 1]
      });
      const terrain = W.createTerrain3D(field, ground, { chunkCells: 16, levels: 3, lodDistance: 14 });
      if (
        !terrain.createDecal(W.createStandardMaterial3D({ color: 0xff2200, alphaMode: 'blend', opacity: 0.85 }), {
          position: [-6.5, field.heightAt(-6.5, 6), 6],
          normal: [0, 1, 0],
          width: 3,
          height: 3,
          depth: 4
        })
      )
        throw new Error('terrain decal missed');
      terrain.setShadows(true, true);
      s.scene.addChild(terrain);
      const water = W.createWater3D({
        width: 48,
        depth: 48,
        segments: 64,
        amplitude: 0.08,
        wavelength: 4,
        reflectionSize: 256
      });
      water.time = 1.7;
      s.scene.addChild(water);
      [0xff4433, 0xffcc22, 0x44aaff].forEach((color, i) => {
        const post = new W.Mesh3D(
          W.createBoxGeometry3D({ width: 0.8, height: 3, depth: 0.8 }),
          W.createStandardMaterial3D({ color, roughness: 0.6 })
        );
        post.setPosition(-3 + i * 3, 1.5, -1 - i);
        s.scene.addChild(post);
      });
      return {
        ...s,
        setup: renderer => {
          if (!water.renderReflection(renderer, s.scene, s.camera)) throw new Error('no reflection');
        }
      };
    },
    skinnedCrowd() {
      const s = base();
      s.camera.setPosition(0, 4.5, 9).lookAt(0, 1.1, 0);
      lights(s.scene, true);
      floor(s.scene);
      const h = 2.4,
        n = 3;
      const g = W.createCylinderGeometry3D({
        radiusTop: 0.2,
        radiusBottom: 0.3,
        height: h,
        radialSegments: 12,
        heightSegments: 12
      });
      const pos = g.getAttribute('position').data;
      const j = new Uint16Array((pos.length / 3) * 4),
        w = new Float32Array((pos.length / 3) * 4);
      for (let i = 0; i < pos.length / 3; i++) {
        const t = (pos[i * 3 + 1] / h + 0.5) * (n - 1),
          lo = Math.min(Math.floor(t), n - 2),
          k = t - lo;
        j.set([lo, lo + 1, 0, 0], i * 4);
        w.set([1 - k, k, 0, 0], i * 4);
      }
      g.setAttribute('joints', new W.Attribute3D(j, 4));
      g.setAttribute('weights', new W.Attribute3D(w, 4));
      const swell = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) {
        const k = Math.max(0, 1 - Math.abs(pos[i + 1] - 0.3) * 2.5);
        swell[i] = pos[i] * k * 1.5;
        swell[i + 2] = pos[i + 2] * k * 1.5;
      }
      g.setMorphTargets([{ name: 'swell', position: swell }]);
      const rig = new W.Object3D();
      const mesh = new W.Mesh3D(g, W.createStandardMaterial3D({ color: 0xffffff, roughness: 0.5 }));
      mesh.name = 'body';
      mesh.setPosition(0, h / 2, 0);
      rig.addChild(mesh);
      const bones = [];
      for (let i = 0; i < n; i++) {
        const b = new W.Bone3D();
        b.name = 'bone' + i;
        b.setPosition(0, i ? h / (n - 1) : -h / 2, 0);
        (i ? bones[i - 1] : mesh).addChild(b);
        bones.push(b);
      }
      rig.updateWorldMatrices();
      mesh.bind(new W.Skeleton3D(bones));
      const turn = (axis, angle) => [...W.quatFromAxisAngle([0, 0, 0, 1], axis, angle)];
      const sway = W.createAnimationClip3D({
        name: 'sway',
        tracks: [1, 2].map(b => ({
          targetName: 'bone' + b,
          path: 'quaternion',
          times: [0, 0.5, 1],
          values: [...turn([0, 0, 1], -0.6), ...turn([0, 0, 1], 0.6), ...turn([0, 0, 1], -0.6)]
        }))
      });
      const nod = W.createAnimationClip3D({
        name: 'nod',
        tracks: [
          {
            targetName: 'bone1',
            path: 'quaternion',
            times: [0, 1],
            values: [...turn([1, 0, 0], 0), ...turn([1, 0, 0], 1.1)]
          },
          { targetName: 'bone2', path: 'scale', times: [0, 1], values: [1, 1, 1, 1.8, 1, 1.8] },
          { targetName: 'body', path: 'weights', times: [0, 0.5, 1], values: [0, 1, 0] }
        ]
      });
      const baked = W.bakeAnimationTexture3D(rig, mesh, [sway, nod], { fps: 20 });
      const crowd = W.createSkinnedInstancedMesh3D(g, mesh.material, baked, 10);
      for (let i = 0; i < 10; i++) {
        crowd.setTransformAt(
          i,
          [-4 + (i % 5) * 2, h / 2, i < 5 ? -1.5 : 1.2],
          W.quatFromAxisAngle([0, 0, 0, 1], [0, 1, 0], i * 0.4),
          0.8 + (i % 3) * 0.1
        );
        crowd.setColorAt(i, 0.3 + (i % 5) * 0.15, 0.8 - (i % 4) * 0.15, 0.4 + (i % 2) * 0.4);
        crowd.setClipAt(i, i % 2 ? 'nod' : 'sway', { time: i * 0.13, loop: true });
        if (i % 3 === 0) crowd.setBlendAt(i, i % 2 ? 'sway' : 'nod', 0.5, { sync: false, time: 0.4 });
        crowd.setBoneRotationAt(i, ...W.quatFromAxisAngle([0, 0, 0, 1], [1, 0, 0], i < 5 ? 0 : 0.9));
      }
      crowd.lookBone = 2;
      crowd.cullInstances = true;
      crowd.update(0.05);
      bones[1].setRotation(0, 0, 0.7);
      bones[2].setRotation(0.4, 0, 0.5);
      rig.setPosition(0, 0, 3.4);
      s.scene.addChild(rig);
      rig.updateWorldMatrices();
      mesh.material = W.createStandardMaterial3D({ color: 0x8090a0, roughness: 0.6 });
      mesh.castShadow = true;
      if (
        !W.createDecal3D(mesh, W.createStandardMaterial3D({ color: 0xff3020 }), {
          position: [0.25, h / 2 + 0.5, 3.4],
          normal: [1, 0, 0],
          width: 0.9,
          height: 0.9,
          depth: 0.6
        })
      )
        throw new Error('skinned decal missed');
      crowd.castShadow = true;
      crowd.receiveShadow = true;
      s.scene.addChild(crowd);
      return s;
    },
    effects() {
      const s = base([0.1, 0.12, 0.18]);
      s.camera.setPosition(0, 3.2, 8).lookAt(0, 1, 0);
      lights(s.scene, true);
      floor(s.scene);
      const mark = new W.Texture3D(
        {
          width: 8,
          height: 8,
          data: (() => {
            const d = new Uint8Array(256);
            for (let i = 0; i < 64; i++) {
              const x = (i % 8) - 3.5,
                y = (i >> 3) - 3.5,
                ring = Math.abs(Math.hypot(x, y) - 2.5) < 0.9 || (Math.abs(x) < 1 && Math.abs(y) < 1);
              d.set(ring ? [220, 40, 30, 255] : [0, 0, 0, 0], i * 4);
            }
            return d;
          })()
        },
        { magFilter: 'nearest', minFilter: 'nearest', mipmaps: false }
      );
      const crate = new W.Mesh3D(
        W.createBoxGeometry3D({ width: 2, height: 2, depth: 2 }),
        W.createStandardMaterial3D({ color: 0x8899aa, roughness: 0.7 })
      );
      crate.setPosition(-2.6, 1, 0).setRotation(0, 0.5, 0);
      s.scene.addChild(crate);
      crate.updateWorldMatrices();
      const ball = new W.Mesh3D(
        W.createSphereGeometry3D({ radius: 1.1, widthSegments: 32, heightSegments: 20 }),
        W.createStandardMaterial3D({ color: 0xc9b458, roughness: 0.5 })
      );
      ball.setPosition(2.7, 1.1, 0);
      s.scene.addChild(ball);
      ball.updateWorldMatrices();
      const paint = () => W.createStandardMaterial3D({ map: mark, alphaMode: 'blend', roughness: 0.6 });
      const corner = W.vec3TransformMat4([0, 0, 0], [1, 1, 0.4], crate.matrixWorld);
      if (
        !W.createDecal3D(crate, paint(), {
          position: corner,
          normal: [0.6, 0.5, 0.62],
          width: 1.6,
          height: 1.6,
          depth: 1.2
        })
      )
        throw new Error('decal missed the crate');
      if (
        !W.createDecal3D(ball, paint(), {
          position: [2.7, 1.5, 1.02],
          normal: [0, 0.35, 1],
          width: 1.3,
          height: 1.3,
          rotation: 0.6
        })
      )
        throw new Error('decal missed the ball');
      const trail = W.createTrail3D({
        points: 40,
        lifetime: 2,
        width: 0.5,
        endWidth: 0.05,
        color: 0x55ccff,
        endColor: 0xff44cc,
        minDistance: 0.01
      });
      s.scene.addChild(trail);
      for (let i = 0; i <= 30; i++) {
        const a = (i / 30) * Math.PI;
        trail.push(Math.cos(a) * 2.2, 2.6 + Math.sin(a * 2) * 0.5, 1.5 - Math.sin(a) * 1.5);
        trail.update(0.05);
      }
      const fountain = W.createGpuParticles3D({
        count: 4000,
        lifetime: [1.2, 2.2],
        speed: [2.5, 4],
        spread: 0.45,
        gravity: [0, -4, 0],
        drag: 0.3,
        startSize: [0.25, 0.5],
        endScale: 2.2,
        spin: [-2, 2],
        startColor: 0xffb060,
        endColor: 0x4060ff,
        startOpacity: 0.5,
        endOpacity: 0.2,
        softness: 0.6,
        seed: 7,
        blending: 'normal',
        sorted: true
      });
      const hail = W.createGpuParticles3D({
        count: 300,
        lifetime: 2.4,
        speed: [2, 4],
        spread: 0.5,
        gravity: [0, -9, 0],
        startSize: 0.14,
        startColor: 0x80ff60,
        endColor: 0x80ff60,
        floor: 0.07,
        bounce: 0.6,
        seed: 11,
        fadeOut: 0.05
      });
      hail.setPosition(3.2, 2.6, 2.2);
      hail.time = 5.1;
      s.scene.addChild(hail);
      const wake = W.createGpuParticles3D({
        count: 200,
        lifetime: 2,
        speed: 0.01,
        startSize: 0.22,
        startColor: 0xffffff,
        endColor: 0xff8020,
        space: 'world',
        seed: 5,
        fadeIn: 0.01,
        fadeOut: 0.2
      });
      s.scene.addChild(wake);
      for (let i = 0; i <= 40; i++) {
        wake.setPosition(-4 + i * 0.2, 0.4 + Math.sin(i * 0.4) * 0.3, 3);
        wake.update(0.05);
      }
      fountain.setPosition(0, 0.05, 0.5);
      fountain.time = 3.3;
      s.scene.addChild(fountain);
      const burst = W.createGpuParticles3D({
        count: 600,
        lifetime: 1,
        speed: [1, 3],
        spread: Math.PI,
        startSize: 0.12,
        startColor: 0xffffff,
        endColor: 0xffee88,
        loop: false,
        seed: 3
      });
      burst.setPosition(-2.6, 3.4, 0);
      burst.time = 0.45;
      s.scene.addChild(burst);
      return s;
    },
    volumetricFog() {
      const s = base([0.02, 0.03, 0.06]);
      s.camera.setPosition(0, 2.4, 11).lookAt(0, 2.2, 0);
      const sun = W.createDirectionalLight3D({ intensity: 2.2, castShadow: true });
      sun.setPosition(-7, 8, -9).lookAt(0, 1, 0);
      sun.shadow.extent = 14;
      s.scene.addChild(sun);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.08 }));
      const lamp = W.createSpotLight3D({ color: 0xff8844, intensity: 30, range: 14, angle: 0.5, penumbra: 0.3 });
      lamp.setPosition(5, 6, 2).lookAt(4, 0, 1);
      s.scene.addChild(lamp);
      const glow = W.createPointLight3D({ color: 0x4488ff, intensity: 6, range: 6 });
      glow.setPosition(-5.5, 1.2, 3);
      s.scene.addChild(glow);
      const ground = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 60, height: 60 }),
        W.createStandardMaterial3D({ color: 0x667755, roughness: 0.9 })
      );
      ground.setRotation(-Math.PI / 2, 0, 0);
      ground.receiveShadow = true;
      ground.castShadow = false;
      s.scene.addChild(ground);
      const pillar = W.createBoxGeometry3D({ width: 0.6, height: 6, depth: 0.6 }),
        stone = W.createStandardMaterial3D({ color: 0x998877, roughness: 0.8 });
      for (let i = 0; i < 6; i++) {
        const m = new W.Mesh3D(pillar, stone);
        m.setPosition(-6 + i * 2.2, 3, -1 - (i % 2) * 2);
        m.castShadow = true;
        s.scene.addChild(m);
      }
      s.scene.addChild(
        W.createVolumetricFog3D({
          color: 0xd0d8e4,
          density: 0.045,
          falloff: 0.2,
          height: 0,
          distance: 40,
          anisotropy: 0.4
        })
      );
      return s;
    },
    jelly() {
      const s = base([0.16, 0.2, 0.28]);
      s.camera.setPosition(0, 2.6, 8.5).lookAt(0, 0.9, 0);
      lights(s.scene, true);
      floor(s.scene);
      const blob = (x, color, shape) => {
        const node = new W.Object3D();
        const mesh = new W.Mesh3D(
          shape === 'box'
            ? W.createBoxGeometry3D({
                width: 1.2,
                height: 1.2,
                depth: 1.2,
                widthSegments: 6,
                heightSegments: 6,
                depthSegments: 6
              })
            : W.createSphereGeometry3D({ radius: 0.7, widthSegments: 32, heightSegments: 20 }),
          W.createStandardMaterial3D({ color, roughness: 0.35 })
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        node.addChild(mesh);
        node.setPosition(x, shape === 'box' ? 0.6 : 0.7, 0);
        s.scene.addChild(node);
        return W.createJelly3D(node, { height: shape === 'box' ? 1.2 : 1.4, stiffness: 2, damping: 0.1 });
      };
      blob(-3.2, 0x66cc88, 'ball').update(1 / 60);
      const pressed = blob(-1.1, 0xff8866, 'ball');
      pressed.impact([0, 1, 0], 7);
      for (let i = 0; i < 7; i++) pressed.update(1 / 60);
      const stretched = blob(1.1, 0x66aaff, 'ball');
      stretched.impact([0, 1, 0], 7);
      for (let i = 0; i < 22; i++) stretched.update(1 / 60);
      const shoved = blob(3.2, 0xffcc44, 'box');
      shoved.impact([1, 0, 0], 6);
      for (let i = 0; i < 6; i++) shoved.update(1 / 60);
      const world = W.createPhysicsWorld3D();
      world.createBody({ type: 'static', shape: { type: 'plane' } });
      const leg = (x, z) => ({ shape: { type: 'box', halfExtents: [0.06, 0.35, 0.06] }, position: [x, -0.1, z] });
      const table = new W.Object3D();
      const wood = W.createStandardMaterial3D({ color: 0x9a6b3c, roughness: 0.7 });
      const part = (w, h, d, x, y, z) => {
        const m = new W.Mesh3D(W.createBoxGeometry3D({ width: w, height: h, depth: d }), wood);
        m.setPosition(x, y, z);
        m.castShadow = true;
        m.receiveShadow = true;
        table.addChild(m);
      };
      part(1.6, 0.1, 1, 0, 0.3, 0);
      for (const [x, z] of [
        [-0.7, -0.4],
        [0.7, -0.4],
        [-0.7, 0.4],
        [0.7, 0.4]
      ])
        part(0.12, 0.7, 0.12, x, -0.1, z);
      s.scene.addChild(table);
      world.createBody({
        mass: 5,
        position: [0, 0.6, -2.6],
        quaternion: [0, 0.19509, 0, 0.98079],
        node: table,
        shape: {
          type: 'compound',
          children: [
            { shape: { type: 'box', halfExtents: [0.8, 0.05, 0.5] }, position: [0, 0.3, 0] },
            leg(-0.7, -0.4),
            leg(0.7, -0.4),
            leg(-0.7, 0.4),
            leg(0.7, 0.4)
          ]
        }
      });
      const ball = new W.Mesh3D(
        W.createSphereGeometry3D({ radius: 0.22 }),
        W.createStandardMaterial3D({ color: 0xdd4455, roughness: 0.3 })
      );
      ball.castShadow = true;
      s.scene.addChild(ball);
      world.createBody({
        mass: 0.3,
        position: [0.2, 1.6, -2.6],
        shape: { type: 'sphere', radius: 0.22 },
        restitution: 0.1,
        node: ball
      });
      for (let i = 0; i < 150; i++) world.step(1 / 60);
      return s;
    },
    physicsKits() {
      const s = base([0.2, 0.24, 0.3]);
      s.camera.setPosition(0, 3.2, 9).lookAt(0, 1.2, 0);
      lights(s.scene, true);
      floor(s.scene);
      const world = W.createPhysicsWorld3D();
      const ground = world.createBody({ type: 'static', shape: { type: 'plane' } });
      const lit = (color, side) => {
        const m = W.createStandardMaterial3D({ color, roughness: 0.6 });
        if (side) m.side = side;
        return m;
      };
      const ballBody = world.createBody({
        type: 'static',
        shape: { type: 'sphere', radius: 0.7 },
        position: [-2.6, 0.7, 0.3]
      });
      const ball = new W.Mesh3D(W.createSphereGeometry3D({ radius: 0.7 }), lit(0x8899aa));
      ball.setPosition(-2.6, 0.7, 0.3);
      ball.castShadow = true;
      ball.receiveShadow = true;
      s.scene.addChild(ball);
      const cloth = W.createCloth3D({
        columns: 17,
        rows: 17,
        origin: [-3.6, 2.6, -0.7],
        right: [2, 0, 0],
        down: [0, 0, 2],
        colliders: [ground, ballBody],
        thickness: 0.04,
        iterations: 12
      });
      for (let i = 0; i < 240; i++) cloth.update(1 / 60);
      const sheet = cloth.createMesh(lit(0xcc5544, 'double'));
      sheet.castShadow = true;
      s.scene.addChild(sheet);
      const rope = W.createRope3D({
        start: [-0.9, 3.4, 0],
        end: [0.9, 3.4, 0],
        segments: 24,
        slack: 0.5,
        pinStart: true,
        pinEnd: true,
        iterations: 24
      });
      for (let i = 0; i < 300; i++) rope.update(1 / 60);
      const cable = rope.createMesh(lit(0xddbb55), 0.05, 8);
      cable.castShadow = true;
      s.scene.addChild(cable);
      const chassisNode = new W.Mesh3D(W.createBoxGeometry3D({ width: 1.2, height: 0.4, depth: 2.4 }), lit(0x3377cc));
      chassisNode.castShadow = true;
      s.scene.addChild(chassisNode);
      const chassis = world.createBody({
        mass: 600,
        shape: { type: 'box', halfExtents: [0.6, 0.2, 1.2] },
        position: [2.6, 1.3, 0],
        quaternion: [0, 0.38268, 0, 0.92388],
        node: chassisNode
      });
      const tyre = lit(0x222222);
      const wheel = (x, z, front) => {
        const node = new W.Object3D();
        const m = new W.Mesh3D(
          W.createCylinderGeometry3D({ radiusTop: 0.3, radiusBottom: 0.3, height: 0.22, radialSegments: 16 }),
          tyre
        );
        m.setRotation(0, 0, Math.PI / 2);
        m.castShadow = true;
        node.addChild(m);
        s.scene.addChild(node);
        return {
          position: [x, -0.1, z],
          radius: 0.3,
          restLength: 0.3,
          travel: 0.15,
          steered: front,
          driven: !front,
          node
        };
      };
      const car = W.createVehicle3D(world, chassis, {
        wheels: [
          wheel(-0.65, -0.85, true),
          wheel(0.65, -0.85, true),
          wheel(-0.65, 0.85, false),
          wheel(0.65, 0.85, false)
        ]
      });
      car.steering = 0.6;
      for (let i = 0; i < 180; i++) {
        car.update(1 / 60);
        world.step(1 / 60);
      }
      return s;
    },
    atmosphere() {
      const s = base([0.45, 0.62, 0.85]);
      s.camera.setPosition(0, 2.2, 11).lookAt(0, 2.4, 0);
      const sun = W.createDirectionalLight3D({ intensity: 2, castShadow: true });
      sun.setPosition(-3, 5, -14).lookAt(0, 1, 0);
      s.scene.addChild(sun);
      s.scene.addChild(W.createAmbientLight3D({ intensity: 0.25 }));
      const ground = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: 80, height: 80 }),
        W.createStandardMaterial3D({ color: 0x667755, roughness: 0.9 })
      );
      ground.setRotation(-Math.PI / 2, 0, 0);
      ground.receiveShadow = true;
      s.scene.addChild(ground);
      const pillar = W.createBoxGeometry3D({ width: 0.7, height: 7, depth: 0.7 }),
        stone = W.createStandardMaterial3D({ color: 0x998877, roughness: 0.8 });
      for (let i = 0; i < 7; i++) {
        const m = new W.Mesh3D(pillar, stone);
        m.setPosition(-7.5 + i * 2.5, 3.5, -4 - (i % 2) * 6);
        m.castShadow = true;
        s.scene.addChild(m);
      }
      return {
        ...s,
        setup: renderer => {
          const air = web.createAtmosphere3D({
            fogColor: 0xa8b8c8,
            fogDensity: 0.02,
            fogFalloff: 0.25,
            fogHeight: 0,
            shaftIntensity: 1.2,
            shaftLength: 0.8
          });
          s.camera.aspect = 1.6;
          air.update(s.camera, [3, -4, 15]);
          Object.assign(renderer.postProcess, {
            enabled: true,
            bloom: false,
            fxaa: false,
            ssao: false,
            custom: air.post
          });
        }
      };
    }
  };
}
