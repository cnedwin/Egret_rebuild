// SPDX-License-Identifier: Apache-2.0
// Egret Bones uses the same offline player as the game. The preview only accepts
// local data pages and the bundled runtimes, never project scripts or remote URLs.
import { inspectStrike } from './retro-strike-check';
import { sampleMotion } from '../server/retro-motion-sample.mjs';
import { nativeRig, sampleTime } from './retro-rig-model';
import type { Animations, Basis, Channel, Document } from './retro-rig-model';

export type RigSource = { document: Document; atlasText: string; pages: Record<string, string> };
export type Point = { x: number; y: number };
export type Joint = Point & { basis: Basis; name: string; parent?: string; values: Record<Channel, number> };
export type Mesh = { slot: string; attachment: string; positions: Float32Array; triangles: Uint16Array };
export type Frame = {
  joints: Joint[];
  scale: number;
  duration: number;
  origin: Point;
  meshes: Mesh[];
};
export type Mix = { animation: string; alpha: number };
export type Draw = {
  type?: 'mesh' | 'region';
  slot?: string;
  attachment?: string;
  triangles: Uint16Array;
  positions: Float32Array;
  uvs: Float32Array;
  color?: [number, number, number, number];
  colors?: Uint32Array;
  darkColors?: Uint32Array;
  blend: 'normal' | 'additive' | 'multiply' | 'screen';
  page: number;
};
type Transform = Basis &
  Point & {
    worldX: number;
    worldY: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
  };
type Surface = {
  draw: (
    pose: ReturnType<Playback['pose']>,
    sx: number,
    sy: number,
    ox: number,
    oy: number,
    alpha: number,
    clear: boolean
  ) => boolean;
  dispose: () => void;
};
export type Playback = {
  hasWeightedMeshes?: boolean;
  renderPose?: Playback['pose'];
  pages: { name: string; filter: string[]; pma: boolean }[];
  animations: { name: string; duration: number }[];
  attach?: (images: HTMLImageElement[]) => void;
  pose: (options?: {
    animation?: string;
    time?: number;
    skin?: string;
    expression?: string;
    mix?: Mix & { time: number };
  }) => {
    draws: Draw[];
    bones: Transform[];
  };
};

function stage(canvas: HTMLCanvasElement, images: HTMLImageElement[], pages: Playback['pages']) {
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
    return (values: Float32Array | Uint32Array | undefined, color?: number[]) => {
      if (!values) {
        const [r, g, b, a] = color ?? [0, 0, 0, 0];
        gl.disableVertexAttribArray(loc);
        gl.vertexAttrib4f(loc, b, g, r, a);
        return;
      }
      gl.enableVertexAttribArray(loc);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STREAM_DRAW);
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
    const filter = pages[i].filter[0] === 'Nearest' ? gl.NEAREST : gl.LINEAR;
    for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, param, filter);
    for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return texture;
  });
  gl.enable(gl.BLEND);
  return {
    draw(draws: Draw[], sx: number, sy: number, ox: number, oy: number, alpha: number, clear: boolean) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (clear) gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(opacity, alpha);
      gl.uniform4f(view, sx, sy, ox, oy);
      for (const c of draws) {
        const mode = c.blend;
        gl.uniform1f(pma, pages[c.page].pma ? 1 : 0);
        gl.blendFuncSeparate(
          mode === 'multiply' ? gl.DST_COLOR : gl.ONE,
          mode === 'additive' ? gl.ONE : mode === 'screen' ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA,
          gl.ONE,
          mode === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA
        );
        position(c.positions);
        uv(c.uvs);
        light(c.colors, c.color);
        dark(c.darkColors);
        gl.bindTexture(gl.TEXTURE_2D, textures[c.page]);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.triangles, gl.STREAM_DRAW);
        gl.drawElements(gl.TRIANGLES, c.triangles.length, gl.UNSIGNED_SHORT, 0);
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

export async function createRigView(
  canvas: HTMLCanvasElement,
  source: RigSource,
  signal: AbortSignal,
  fitAction = false
) {
  let load: ((document: Document, text: string) => Playback) | undefined;
  let player: Playback;
  if (nativeRig(source.document)) {
    const url = '/runtime/egret-bones.mjs';
    const { createBonesRig } = await import(/* @vite-ignore */ url);
    load = createBonesRig;
    player = createBonesRig(source.document, source.atlasText);
  } else if (source.document.skeleton?.spine && !source.document.format) {
    const { legacyPreview } = await import('./retro-rig-legacy');
    player = await legacyPreview(source);
  } else throw new Error('无法识别骨骼文件格式。');
  signal.throwIfAborted();
  const images: HTMLImageElement[] = await Promise.all(
    player.pages.map(async (page: { name: string }) => {
      const uri = source.pages[page.name];
      if (!/^data:image\/png;base64,/.test(uri)) throw new Error('缺少图集页 ' + page.name);
      const image = new Image();
      image.src = uri;
      await image.decode();
      return image;
    })
  );
  signal.throwIfAborted();
  player.attach?.(images);
  let currentDoc = source.document;
  let current = source.document.animations;
  let surface: Surface | null = null;
  if (player.hasWeightedMeshes && player.renderPose) {
    const url = '/runtime/motionforge/skin-gl.mjs';
    const renderer = await import(/* @vite-ignore */ url).catch(() => null);
    signal.throwIfAborted();
    surface = renderer?.createBonesSurface(canvas, images, player.pages) ?? null;
  }
  const display = surface ? null : stage(canvas, images, player.pages);
  canvas.dataset.skinning = surface ? 'palette' : 'cpu';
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
    const setup = player.pose();
    for (const { positions } of setup.draws)
      for (let i = 0; i < positions.length; i += 2) include(positions[i], positions[i + 1]);
    for (const b of setup.bones) include(b.worldX, b.worldY);
    if (!Number.isFinite(x0 + x1 + y0 + y1)) throw new Error('无法确定骨架范围。');
  } catch (error) {
    dispose();
    throw error;
  }
  // Rehearsals can swing a wing far outside the setup pose. Hold a fixed
  // frame per clip so the camera never pumps while a character moves.
  const rest = { x0, y0, x1, y1 };
  const frames = new Map<string, typeof rest>();
  function fit(clip: string, duration: number) {
    const cached = frames.get(clip);
    if (cached) {
      ({ x0, y0, x1, y1 } = cached);
      return;
    }
    ({ x0, y0, x1, y1 } = rest);
    for (let sample = 0; sample <= 24; sample++) {
      for (const draw of player.pose({ animation: clip, time: (duration * sample) / 24 }).draws)
        for (let i = 0; i < draw.positions.length; i += 2) include(draw.positions[i], draw.positions[i + 1]);
    }
    frames.set(clip, { x0, y0, x1, y1 });
  }
  function dispose() {
    surface?.dispose();
    display?.dispose();
    delete canvas.dataset.skinning;
  }
  return {
    dispose,
    inspectStrike: () => inspectStrike(player),
    review(clip: string, skin: string, bone?: string) {
      if (!load) throw Error('仅白鹭龙骨支持动作检查。');
      return sampleMotion(player, clip, skin || undefined, current[clip], bone);
    },
    show(
      animations: Animations,
      clip: string,
      time: number,
      zoom: number,
      pan: Point,
      doc = source.document,
      ghost = 0,
      skin = '',
      mix?: Mix,
      expression?: string
    ): Frame {
      if (current !== animations || currentDoc !== doc) {
        if (!load || !nativeRig(doc)) throw new Error('旧版角色仅供预览。');
        player = load({ ...doc, animations }, source.atlasText);
        currentDoc = doc;
        current = animations;
      }
      const animation = player.animations.find(a => a.name === clip);
      if (!animation) throw new Error('没有可播放的动作。');
      const duration = animation.duration;
      if (fitAction) fit(clip, duration);
      const other = mix && player.animations.find(a => a.name === mix.animation);
      const width = Math.max(1, canvas.clientWidth),
        height = Math.max(1, canvas.clientHeight);
      const ratio = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
      if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
      const scale =
        Math.min(width / Math.max(1, x1 - x0), height / Math.max(1, y1 - y0)) * zoom * (fitAction ? 0.9 : 0.78);
      const ox = width / 2 - ((x0 + x1) * scale) / 2 + pan.x;
      const oy = height / 2 + ((y0 + y1) * scale) / 2 + pan.y;
      let clear = true;
      function paint(seconds: number, alpha: number) {
        // Keep the two actions at the same normalized phase, including the last frame.
        const sample = (surface && player.renderPose) || player.pose;
        const pose = sample({
          animation: clip,
          time: sampleTime(seconds),
          skin: skin || undefined,
          expression,
          mix:
            mix && other
              ? { ...mix, time: sampleTime(duration > 0 ? (seconds * other.duration) / duration : seconds) }
              : undefined
        });
        const view: [number, number, number, number, number, boolean] = [
          (2 * scale) / width,
          (2 * scale) / height,
          (2 * ox) / width - 1,
          1 - (2 * oy) / height,
          alpha,
          clear
        ];
        if (surface) {
          if (!surface.draw(pose, ...view)) throw Error('预览画布暂不可用，正在等待图形上下文恢复。');
        } else display!.draw(pose.draws, ...view);
        clear = false;
        return pose;
      }
      if (ghost > 0) {
        if (time >= ghost) paint(time - ghost, 0.23);
        if (time + ghost <= animation.duration) paint(time + ghost, 0.23);
      }
      const rendered = paint(time, 1);
      const joints: Joint[] = doc.bones.map((bone, i) => {
        const pose = rendered.bones[i];
        const { a, b, c, d, worldX, worldY } = pose;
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
      const meshes = rendered.draws.flatMap(d =>
        d.type === 'mesh' && d.slot && d.attachment
          ? [
              {
                slot: d.slot,
                attachment: d.attachment,
                get positions() {
                  return d.positions;
                },
                get triangles() {
                  return d.triangles;
                }
              }
            ]
          : []
      );
      return { joints, scale, origin: { x: ox, y: oy }, meshes, duration: Math.round(animation.duration * 1e6) / 1e6 };
    }
  };
}
