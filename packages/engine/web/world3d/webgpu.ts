// SPDX-License-Identifier: Apache-2.0
// Explicit WebGPU entry for the world3d scene graph. It shares the orbit
// controls, browser loaders and Engine clock binding with the WebGL2 entry
// and loads no WebGL2 module.
export { WebGPURenderer3D, createWebGPURenderer3D } from './WebGPURenderer3D.js';
export type { WebGPURenderer3DOptions } from './WebGPURenderer3D.js';
export type { WebGPUFrameMetrics3D, WebGPUFramePass3D, WebGPUTiming3D, WebGPUStage3D } from './webGPUFrameMetrics3D.js';
export type { WebGPUMemory3D, WebGPUMemoryCategory3D } from './webgpuMemory3D.js';
export * from './shared3D.js';

export { play3dAttached } from './BrowserPlay3D.js';
export type { Play3DAttachedOptions, Play3DAttachedSession } from './BrowserPlay3D.js';
