// SPDX-License-Identifier: Apache-2.0
// What the WebGL2 and WebGPU world3d entries both export: everything but the renderer. It loads no WebGL2 or
// WebGPU renderer module, so each entry still loads only its own backend.
export type { TexturePreparationOptions3D } from './texturePreparation3D.js';
export type { Renderer3D, Renderer3DInfo, ToneMapping3D } from './frame3D.js';
export { OrbitControls3D, createOrbitControls3D } from './OrbitControls3D.js';
export type { OrbitControlsOptions3D } from './OrbitControls3D.js';
export { loadTexture3D, loadCubeTexture3D, loadGltfFromUrl3D } from './loaders3D.js';
export type { LoadOptions3D, TextureLoadOptions3D, GltfUrlLoadOptions3D } from './loaders3D.js';
export {
  GLTF_ASSET_3D,
  TEXTURE_ASSET_3D,
  CUBE_TEXTURE_ASSET_3D,
  SCENE_ASSET_3D,
  registerWorld3DAssets
} from './assets3D.js';
export type { World3DAssetOptions } from './assets3D.js';
export { World3DView, createWorld3DView } from './World3DView.js';
export type { World3DClockSource, World3DViewOptions, World3DViewTiming } from './World3DView.js';
export { createWorld3DHost, startWorld3DLoop, yieldPreparationFrame3D } from './host3D.js';
export type { World3DLoopSource, World3DLoopOptions, World3DLoopTiming } from './host3D.js';
export { POST3D_LIMITS, createPostProcessSettings3D, createCustomPost3D } from './post3D.js';
export type { PostProcessSettings3D, CustomPost3D } from './post3D.js';
export { FlyControls3D, createFlyControls3D } from './FlyControls3D.js';
export type { FlyControlsOptions3D, FlyControlsKeys3D } from './FlyControls3D.js';
export { AudioListener3D, PositionalAudio3D, createAudioListener3D, createPositionalAudio3D } from './Audio3D.js';
export type { AudioListenerOptions3D, PositionalAudioOptions3D } from './Audio3D.js';
export { captureCubeTexture3D } from './probe3D.js';
export type { CubeCaptureOptions3D } from './probe3D.js';
export { TransformControls3D, createTransformControls3D } from './TransformControls3D.js';
export { FollowControls3D, createFollowControls3D } from './FollowControls3D.js';
export type { FollowControlsOptions3D } from './FollowControls3D.js';
export { Atmosphere3D, createAtmosphere3D } from './atmosphere3D.js';
export type { AtmosphereOptions3D } from './atmosphere3D.js';
export { createCanvasFont3D } from './canvasFont3D.js';
export type { CanvasFontOptions3D } from './canvasFont3D.js';
export {
  WORLD3D_QUALITY_PRESETS,
  createDynamicResolution3D,
  createWorld3DApp,
  prepareFirstFrame3D,
  pickWorld3DBackend,
  pickWorld3DQuality,
  isSoftwareRendered3D
} from './app3D.js';
export type {
  DynamicResolution3D,
  DynamicResolutionOptions3D,
  World3DApp,
  World3DAppOptions,
  World3DBackend,
  World3DDeviceHints,
  World3DQuality,
  World3DQualityPreset,
  World3DShowOptions
} from './app3D.js';
export { createScreenMarkers3D, createOverlayScreenMarkers3D, createNativeScreenMarkers3D } from './markers3D.js';
export type {
  ScreenMarker3D,
  ScreenMarkerOptions3D,
  ScreenMarkers3D,
  ScreenMarkersOptions3D,
  ScreenMarkerInsets3D,
  OverlayScreenMarkerOptions3D,
  OverlayScreenMarker3D,
  OverlayScreenMarkersOptions3D,
  OverlayScreenMarkers3D,
  NativeScreenMarkersOptions3D,
  NativeScreenMarkerTarget3D,
  NativeScreenMarkerOffset3D,
  NativeScreenMarkerInteraction3D,
  NativeScreenMarkerRect3D,
  NativeProjectedPoint3D,
  NativeScreenMarkerFrame3D,
  NativeScreenMarkerCandidate3D,
  NativeScreenMarkerResolver3D
} from './markers3D.js';
export { createWorld3DStats } from './stats3D.js';
export type { World3DStats, World3DStatsOptions } from './stats3D.js';
export { createWorld3DOverlay } from './overlay3D.js';
export type { World3DOverlay, World3DOverlayOptions, World3DOverlayStartupTiming } from './overlay3D.js';
export { createRegionHandoff3D } from './regionHandoff3D.js';
export type { RegionHandoff3D, RegionHandoffBudget3D, RegionHandoffOptions3D } from './regionHandoff3D.js';
export { createRegionStream3D } from './regionStream3D.js';
export type {
  StreamRegion3D,
  StreamFocus3D,
  RegionStage3D,
  RegionStatus3D,
  RegionLoad3D,
  RegionStreamOptions3D,
  RegionStream3D
} from './regionStream3D.js';
export { createFrameTrace3D } from './frameTrace3D.js';
export type {
  FrameSample3D,
  FrameTraceOptions3D,
  FrameBudget3D,
  FrameRecord3D,
  FrameReport3D,
  FrameTrace3D
} from './frameTrace3D.js';

export { bakeImpostor3D } from './impostorBake3D.js';
export type { BakedImpostor3D, ImpostorBakeOptions3D } from './impostorBake3D.js';
export { loadStreamedTexture3D } from './loaders3D.js';
export type { TextureStreamingInfo3D, TextureStreamingSettings3D } from './textureStreaming3D.js';
export { POST_PASS_LIMITS_3D, createPostPass3D, postPassFromCustom3D } from './postPass3D.js';
export type { PostPass3D, PostPassInput3D, PostPassOptions3D, PostPassStage3D } from './postPass3D.js';
export type { FeatureStatus3D } from './featureReport3D.js';

export { bakeInBackground3D, pictureAlbedo3D, type BackgroundBakeOptions3D } from './probeBake3D.js';
export { ScreenReflections3D, createScreenReflections3D } from './postReflections3D.js';
export type { ScreenReflectionsOptions3D } from './postReflections3D.js';
export { AutoExposure3D, createAutoExposure3D } from './postExposure3D.js';
export type { AutoExposureOptions3D } from './postExposure3D.js';
export { MotionBlur3D, createMotionBlur3D } from './postMotionBlur3D.js';
export type { MotionBlurOptions3D } from './postMotionBlur3D.js';
export {
  COLOR_LUT_LIMITS_3D,
  ColorGrade3D,
  ColorLut3D,
  bakeColorLut3D,
  createColorGrade3D,
  createColorLut3D,
  parseCubeLut3D
} from './postLut3D.js';
export type { ColorGradeOptions3D, ColorLutOptions3D } from './postLut3D.js';
export { createTemporalAA3D } from './temporal3D.js';
export type { TemporalAA3D, TemporalAAOptions3D } from './temporal3D.js';
