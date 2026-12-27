// SPDX-License-Identifier: Apache-2.0
// Only the explicit snapshot factory connects the browser readers. The display API stays host-neutral.
import {
  createRenderTexture2D as createTarget,
  cacheAsBitmap as attach,
  type BitmapCache2D,
  type RenderTexture2D
} from '#egret-display';
import { EgretError } from '@egret/runtime';
import { createTargetReplay, targetReaders, targetReadbackBytes } from './shared/targetReaders.js';

export * from '#egret-display';

// Both backends sample an already blended target. Keep their target-only programs
// with the optional factories, including when display loads after the Host starts.
function installSamplers(): void {
  targetReaders.sampler ??= sampler;
  targetReaders.fragment ??= `
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var pictureSampler: sampler;
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
    return textureSample(picture, pictureSampler, input.uv) * input.opacity;
}
`;
}

/** Capture a display subtree as a texture. Only an explicit readPixels call loads the pixel readers. */
export function createRenderTexture2D(...args: Parameters<typeof createTarget>): RenderTexture2D {
  const target = createTarget(...args);
  installSamplers();
  targetReaders.read ??= readPicture;
  return target;
}

// Charge and pin before the first await. The same revision remains pinned through loading, copying and cleanup.
const readPicture: NonNullable<typeof targetReaders.read> = async (
  surface,
  width,
  height,
  layers,
  busy,
  limitBytes,
  pending,
  account,
  sample,
  sweep,
  unsafe
) => {
  const revision = layers.slots.get(surface)?.ready;
  if (!revision || surface.state !== 'ready' || busy) throw new EgretError('RENDER_TARGET_STALE');
  const bytes = targetReadbackBytes('native' in revision ? 'WEBGL2' : 'WEBGPU', width, height, limitBytes, pending());
  account(bytes);
  revision.pins++;
  try {
    sample();
    const { readTargetGL, readTargetGPU } = await import('./shared/targetReadback2D.js');
    if ('native' in revision)
      return await readTargetGL(surface, revision.native, revision.owner.value as WebGLTexture, width, height);
    return await readTargetGPU(surface, revision.owner, revision.resource.texture, width, height, unsafe!);
  } finally {
    account(-bytes);
    layers.unpin(revision);
    sweep();
  }
};

/** Cache eligible static subtrees, linking the sampler only on their first real draw. */
export function cacheAsBitmap(...args: Parameters<typeof attach>): BitmapCache2D {
  installSamplers();
  targetReaders.repeat ??= createTargetReplay();
  targetReaders.withQuad ??= (arena, alignment, reserve) => {
    // The host already qualified its alignment. Reserve one 128-byte DrawUniform at that alignment.
    const stride = Math.ceil(128 / alignment) * alignment;
    const bytes = 6 * 52;
    reserve('vertex', bytes);
    reserve('uniform', stride);
    return { ...arena, vertexBytes: arena.vertexBytes + bytes, uniformBytes: arena.uniformBytes + stride };
  };
  return attach(...args);
}

// A sample already in the working blend space. The generation owns both the pending link and the finished program.
const sampler: NonNullable<typeof targetReaders.sampler> = (native, vertex) => {
  const owners = native.recordOwners;
  native.recordOwners = undefined;
  try {
    const finish = native.beginProgram(
      vertex,
      `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 vertexUV;
flat in float drawOpacity;
layout(location = 0) out vec4 color;
void main() { color = texture(picture, vec2(vertexUV.x, 1.0 - vertexUV.y)) * drawOpacity; }
`
    );
    let program: WebGLProgram | undefined;
    // DrawUniform is this program's only block and uses the initial binding point 0.
    return () => (program ??= finish());
  } finally {
    native.recordOwners = owners;
  }
};
