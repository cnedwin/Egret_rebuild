// SPDX-License-Identifier: Apache-2.0
// The WebGL2 side of what an effect puts into the last pass of the chain. That backend draws no other effects.
import type { Program3D } from './gpuResources3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import type { PostViewState3D } from './postFrame3D.js';

/** What the chain hands a part: one object, changed from frame to frame. */
export interface PostPartContextWebGL23D {
  readonly gl: WebGL2RenderingContext;
  readonly settings: PostProcessSettings3D;
  readonly view: PostViewState3D;
  /** The frame's numbers, laid out as FRAME_EXT_OFFSETS_3D says. */
  readonly frame: Float32Array;
  /** The finished picture in linear light, at the output's size. */
  readonly color: WebGLTexture;
  readonly width: number;
  readonly height: number;
  /** The program of this name, whose fragment shader reads `vUv` and writes `outColor`. */
  program(name: string, fragment: string): Program3D;
  /** Draw it over all of `target`. Its textures and uniforms are set already. */
  draw(target: WebGLFramebuffer, width: number, height: number): void;
}
export interface PostPartWebGL23D {
  /** Declares what it reads and defines `float exposure()` or `vec3 gradeOf(vec3 c)`. */
  readonly glsl: string;
  /** Whether it draws into floats, which some contexts cannot. */
  readonly floats: boolean;
  /** Draw ahead of bloom. False leaves the part out of this frame. Texture units 0, 7, 8 and 9 are its own. */
  record(context: PostPartContextWebGL23D): boolean;
  /** Set what `glsl` reads for a program that is in use. */
  bind(gl: WebGL2RenderingContext, program: Program3D): void;
}
