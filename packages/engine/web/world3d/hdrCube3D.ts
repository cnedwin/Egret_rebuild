// SPDX-License-Identifier: Apache-2.0
// Puts a high dynamic range environment on the graphics card: half-float texels, and every blurred level as it was
// made. The renderers' own cube path keeps 8 bits a channel and halves level by level, and stays as it was.
import type { HdrCubeTexture3D } from '../../rendering/world3d/EnvironmentMap3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/** A cube texture for WebGPU, with a level for each step of roughness. */
export function createHdrCubeWebGPU3D(
  device: GPUDevice,
  memory: WebGPUMemoryTracker3D,
  texture: HdrCubeTexture3D
): GPUTexture {
  const { size, levels } = texture;
  const gpu = memory.texture(device, 'textures', {
    size: [size, size, 6],
    format: 'rgba16float',
    mipLevelCount: levels.length,
    usage: 4 /* TEXTURE_BINDING */ | 2 /* COPY_DST */
  });
  levels.forEach((level, mipLevel) => {
    level.faces.forEach((face, layer) => {
      device.queue.writeTexture(
        { texture: gpu, mipLevel, origin: [0, 0, layer] },
        face as Uint16Array<ArrayBuffer>,
        { bytesPerRow: level.size * 8 },
        [level.size, level.size]
      );
    });
  });
  return gpu;
}

/** Fills the cube texture bound to the active unit for WebGL2 and returns its last level. */
export function uploadHdrCubeWebGL23D(gl: WebGL2RenderingContext, texture: HdrCubeTexture3D): number {
  const { levels } = texture;
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  levels.forEach((level, index) => {
    level.faces.forEach((face, side) => {
      gl.texImage2D(
        gl.TEXTURE_CUBE_MAP_POSITIVE_X + side,
        index,
        gl.RGBA16F,
        level.size,
        level.size,
        0,
        gl.RGBA,
        gl.HALF_FLOAT,
        face
      );
    });
  });
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, levels.length - 1);
  return levels.length - 1;
}
