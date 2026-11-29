// Opt-in WebGPU exports keep the default engine and Canvas entries GPU-free.
export type {
  WebGPUHostState,
  WebGPUHostErrorCode,
  WebGPUHostFailure,
  WebGPUHostDiagnostic,
  WebGPUHostOptions,
  WebGPUReadback,
  WebGPUHostStatus
} from './webgpu/WebGPUHost.js';
export { createSharedWebGPUHost } from './webgpu/WebGPUHost.js';
export type {
  SharedWebGPUHost,
  SharedWebGPUHostOptions,
  SharedWebGPUHostStatus,
  SharedWebGPUReadback,
  SharedWebGPULayer2D,
  SharedWebGPULayerEffect2D,
  SharedWebGPULayerPlacement2D,
  SharedWebGPULayerStatus
} from './webgpu/WebGPUHost.js';

export type {
  SharedDeviceSessionState,
  SharedDeviceSessionStatus,
  SharedHostResourceStatus
} from './shared/sharedDeviceSession.js';
export type {
  SharedFrameUploadOptions,
  SharedFrameUploadReady,
  SharedFrameSubmission,
  SharedFrameUpload
} from './shared/sharedFrameUpload.js';
