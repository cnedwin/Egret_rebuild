// SPDX-License-Identifier: Apache-2.0
// What a scene may ask for that WebGPU alone draws. The WebGL2 renderer leaves it out and says so in `info.features`.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { usesIndirectLight3D } from '../../rendering/world3d/IndirectLight3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';

export interface WebGPUOnly3D {
  /** Its name in `info.features`, the same as the one the WebGPU renderer reports it by. */
  readonly key: string;
  /** Whether the scene asks for it. Read once for each picture. */
  asked(scene: Scene3D, camera: Camera3D): boolean;
}

/** One line for each capability. Materials with an extension need none: the renderer sees them as it draws them. */
export const WEBGPU_ONLY_3D: WebGPUOnly3D[] = [{ key: 'indirectLight', asked: usesIndirectLight3D }];
