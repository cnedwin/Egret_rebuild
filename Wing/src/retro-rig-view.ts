// SPDX-License-Identifier: Apache-2.0
// The editor asks the same packaged Spine Core 4.3.13 as the game for bone transforms and
// textured triangles. No project scripts, external atlases or user-supplied modules run here.
import { sampleTime } from './retro-rig-model';
import type { Animations, Basis, Channel, Document } from './retro-rig-model';

export type RigSource = { document: Document; atlasText: string; pages: Record<string, string> };
export type Point = { x: number; y: number };
export type Joint = Point & { basis: Basis; name: string; parent?: string; values: Record<Channel, number> };
export type Frame = { joints: Joint[]; scale: number; duration: number };
type Draw = {
  numIndices: number;
  numVertices: number;
  indices: Uint16Array;
  positions: Float32Array;
  uvs: Float32Array;
  colors: Uint32Array;
  darkColors: Uint32Array;
  blendMode: number;
  texture: { index: number };
  next: Draw | null;
};

function stage(canvas: HTMLCanvasElement, images: HTMLImageElement[], atlas: any, spine: any) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) throw new Error('预览需要 WebGL，请开启硬件加速后重试。');
  const program = gl.createProgram()!;
  function shader(type: number, code: string) {
    const shader = gl!.createShader(type)!;
    gl!.shaderSource(shader, code);
    gl!.compileShader(shader);
    gl!.attachShader(program, shader);
    gl!.deleteShader(shader);
  }
  shader(
    gl.VERTEX_SHADER,
    `
    attribute vec2 position, texcoord;
    attribute vec4 light, dark;
    varying vec2 uv;
    varying vec4 tint, shade;
    uniform vec4 view;
    void main(){
      uv = texcoord;
      tint = light.bgra;
      shade = dark.bgra;
      gl_Position = vec4(position * view.xy + view.zw, 0., 1.);
    }`
  );
  shader(
    gl.FRAGMENT_SHADER,
    `
    precision mediump float;
    varying vec2 uv;
    varying vec4 tint, shade;
    uniform sampler2D page;
    uniform float pma, opacityFactor;
    void main(){
      vec4 tex = texture2D(page, uv);
      // Match the game: use straight page colors for two-color tint, then composite premultiplied.
      vec3 rgb = clamp(tex.rgb / mix(1., max(tex.a, 1./255.), pma), 0., 1.);
      float opacity = tex.a*tint.a*opacityFactor;
      gl_FragColor = vec4(((1.-rgb)*shade.rgb + rgb*tint.rgb)*opacity, opacity);
    }`
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error('无法初始化骨骼预览。');
  }
  gl.useProgram(program);
  const view = gl.getUniformLocation(program, 'view');
  const opacity = gl.getUniformLocation(program, 'opacityFactor');
  const pma = gl.getUniformLocation(program, 'pma');
  const buffers: WebGLBuffer[] = [];
  const attribute = (name: string, size: number) => {
    const loc = gl.getAttribLocation(program, name);
    const buffer = gl.createBuffer()!;
    buffers.push(buffer);
    gl.enableVertexAttribArray(loc);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(loc, size, size === 4 ? gl.UNSIGNED_BYTE : gl.FLOAT, size === 4, 0, 0);
    return (values: Float32Array | Uint32Array, count: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, values.subarray(0, count), gl.STREAM_DRAW);
    };
  };
  const position = attribute('position', 2),
    uv = attribute('texcoord', 2);
  const light = attribute('light', 4),
    dark = attribute('dark', 4);
  const indices = gl.createBuffer()!;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  const textures = images.map((image, i) => {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const filter = atlas.pages[i].minFilter === spine.TextureFilter.Nearest ? gl.NEAREST : gl.LINEAR;
    for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, param, filter);
    for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return texture;
  });
  gl.enable(gl.BLEND);
  const blend = spine.BlendMode;
  const renderer = new spine.SkeletonRendererCore();
  return {
    commands: (skeleton: unknown): Draw | null => renderer.render(skeleton, false, undefined, 2),
    draw(first: Draw | null, sx: number, sy: number, ox: number, oy: number, alpha: number, clear: boolean) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (clear) gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(opacity, alpha);
      gl.uniform4f(view, sx, sy, ox, oy);
      for (let c = first; c; c = c.next) {
        const mode = c.blendMode;
        gl.uniform1f(pma, atlas.pages[c.texture.index].pma ? 1 : 0);
        gl.blendFuncSeparate(
          mode === blend.Multiply ? gl.DST_COLOR : gl.ONE,
          mode === blend.Additive ? gl.ONE : mode === blend.Screen ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA,
          gl.ONE,
          mode === blend.Additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA
        );
        position(c.positions, c.numVertices * 2);
        uv(c.uvs, c.numVertices * 2);
        light(c.colors, c.numVertices);
        dark(c.darkColors, c.numVertices);
        gl.bindTexture(gl.TEXTURE_2D, textures[c.texture.index]);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.indices.subarray(0, c.numIndices), gl.STREAM_DRAW);
        gl.drawElements(gl.TRIANGLES, c.numIndices, gl.UNSIGNED_SHORT, 0);
      }
    },
    dispose() {
      textures.forEach(texture => gl.deleteTexture(texture));
      buffers.forEach(buffer => gl.deleteBuffer(buffer));
      gl.deleteBuffer(indices);
      gl.deleteProgram(program);
    }
  };
}

export async function createRigView(canvas: HTMLCanvasElement, source: RigSource, signal: AbortSignal) {
  const url = '/vendor/spine/spine-core-4.3.13.min.mjs';
  const spine = await import(/* @vite-ignore */ url);
  const atlas = new spine.TextureAtlas(source.atlasText);
  const images: HTMLImageElement[] = await Promise.all(
    atlas.pages.map(async (page: { name: string }) => {
      const uri = source.pages[page.name];
      if (!/^data:image\/png;base64,/.test(uri)) throw new Error('缺少图集页 ' + page.name);
      const image = new Image();
      image.src = uri;
      await image.decode();
      return image;
    })
  );
  signal.throwIfAborted();
  for (const [index, image] of images.entries()) {
    const page = new spine.Texture(image);
    Object.assign(page, { index, setWraps() {}, setFilters() {}, dispose() {} });
    atlas.pages[index].setTexture(page);
  }
  let currentDoc = source.document;
  let current = source.document.animations;
  function load(animations: Animations, document: Document) {
    const loader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
    const skeleton = new spine.Skeleton(loader.readSkeletonData({ ...document, animations }));
    skeleton.setupPose();
    skeleton.updateWorldTransform(spine.Physics.reset);
    return skeleton;
  }
  let skeleton = load(current, currentDoc);
  const display = stage(canvas, images, atlas, spine);
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  const include = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  // Hold setup-pose bounds fixed, even when the artist translates or rotates a joint.
  try {
    for (let c = display.commands(skeleton); c; c = c.next)
      for (let i = 0; i < c.numVertices; i++) include(c.positions[i * 2], c.positions[i * 2 + 1]);
    for (const b of skeleton.bones) include(b.appliedPose.worldX, b.appliedPose.worldY);
    if (!Number.isFinite(x0 + x1 + y0 + y1)) throw new Error('无法确定骨架范围。');
  } catch (error) {
    display.dispose();
    throw error;
  }
  return {
    dispose: display.dispose,
    show(
      animations: Animations,
      clip: string,
      time: number,
      zoom: number,
      pan: Point,
      doc = source.document,
      ghost = 0,
      skin = ''
    ): Frame {
      if (current !== animations || currentDoc !== doc) {
        skeleton = load(animations, doc);
        currentDoc = doc;
        current = animations;
      }
      const animation = skeleton.data.findAnimation(clip);
      if (!animation) throw new Error('没有可播放的动作。');
      if (skin) skeleton.setSkin(skeleton.data.findSkin(skin));
      else if (skeleton.skin) skeleton.setSkin(null);
      const width = Math.max(1, canvas.clientWidth),
        height = Math.max(1, canvas.clientHeight);
      const ratio = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
      if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
      const scale = Math.min(width / Math.max(1, x1 - x0), height / Math.max(1, y1 - y0)) * zoom * 0.78;
      const ox = width / 2 - ((x0 + x1) * scale) / 2 + pan.x;
      const oy = height / 2 + ((y0 + y1) * scale) / 2 + pan.y;
      let clear = true;
      function paint(seconds: number, alpha: number) {
        skeleton.setupPose();
        // Seek from setup every time for deterministic jumps, including backwards scrubbing.
        animation.apply(skeleton, -1, sampleTime(seconds), false, [], 1, spine.MixFrom.setup, false, false, false);
        skeleton.updateWorldTransform(spine.Physics.none);
        display.draw(
          display.commands(skeleton),
          (2 * scale) / width,
          (2 * scale) / height,
          (2 * ox) / width - 1,
          1 - (2 * oy) / height,
          alpha,
          clear
        );
        clear = false;
      }
      if (ghost > 0) {
        if (time >= ghost) paint(time - ghost, 0.23);
        if (time + ghost <= animation.duration) paint(time + ghost, 0.23);
      }
      paint(time, 1);
      const joints: Joint[] = doc.bones.map((bone, i) => {
        const { pose, appliedPose } = skeleton.bones[i];
        const { a, b, c, d, worldX, worldY } = appliedPose;
        return {
          name: bone.name,
          parent: bone.parent,
          x: ox + worldX * scale,
          y: oy - worldY * scale,
          basis: { a, b, c, d },
          values: {
            rotate: pose.rotation - (bone.rotation ?? 0),
            translatex: pose.x - (bone.x ?? 0),
            translatey: pose.y - (bone.y ?? 0),
            scalex: bone.scaleX === 0 ? 1 : pose.scaleX / (bone.scaleX ?? 1),
            scaley: bone.scaleY === 0 ? 1 : pose.scaleY / (bone.scaleY ?? 1)
          }
        };
      });
      return { joints, scale, duration: Math.round(animation.duration * 1e6) / 1e6 };
    }
  };
}
