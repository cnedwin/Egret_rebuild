// SPDX-License-Identifier: Apache-2.0
// Explicit WebGL2 entry leaves the default engine and Canvas imports unchanged.
export { createSharedWebGL2Host } from './webgl2/WebGL2Host.js';
export type { SharedWebGL2HostOptions, SharedWebGL2PageBatching } from './webgl2/sharedWebGL2Options.js';
export type {
  SharedWebGL2Host,
  SharedLayerWebGL2Host,
  SharedWebGL2Layer2D,
  SharedWebGL2LayerEffect2D,
  SharedWebGL2LayerPlacement2D,
  SharedWebGL2LayerStatus,
  SharedWebGL2HostStatus,
  SharedWebGL2Readback,
  WebGL2HostState,
  WebGL2HostErrorCode,
  WebGL2HostFailure,
  WebGL2HostDiagnostic,
  WebGL2HostStatus
} from './webgl2/webgl2Types.js';
export type {
  SharedWebGL2FrameTiming,
  SharedWebGL2TimingPhase,
  SharedWebGL2TimingSample,
  SharedWebGL2StartupTiming
} from './webgl2/webgl2Types.js';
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
