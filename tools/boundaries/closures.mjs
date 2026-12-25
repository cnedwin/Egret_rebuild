// SPDX-License-Identifier: Apache-2.0
// The reviewed import closures: for each file of the GPU Hosts, rendering, resources, UI, paragraphs, sequences, fonts
// and effects, the exact static and dynamic import edges of its source, emission and declaration.
import { glEdges, hasGLTiming, m14WebGL2LiteralClosure } from './webgl2.mjs';

const sceneLiteralClosure = {
  'packages/engine/rendering/ownedPreparationFailure2D.ts': [],
  'packages/engine/rendering/prepareRectangles2D.ts': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', '@egret/contracts'],
    ['static', 'robust-predicates']
  ],
  'packages/engine/rendering/texturedPreparationBudget2D.ts': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', './prepareRectangles2D.js'],
    ['static', './prepareRectangles2D.js'],
    ['static', './prepareRectangles2D.js']
  ],
  'packages/engine/web/shared/imageProjections2D.ts': [['static', '@egret/contracts']],
  'packages/engine/rendering/packedOrientation.ts': [
    ['static', './prepareRectangles2D.js'],
    ['static', 'robust-predicates']
  ],
  'packages/engine/dist/rendering/ownedPreparationFailure2D.js': [],
  'packages/engine/dist/rendering/ownedPreparationFailure2D.d.ts': [],
  'packages/engine/dist/rendering/prepareRectangles2D.js': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', 'robust-predicates']
  ],
  'packages/engine/dist/rendering/prepareRectangles2D.d.ts': [['static', '@egret/contracts']],
  'packages/engine/dist/rendering/texturedPreparationBudget2D.js': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', './prepareRectangles2D.js']
  ],
  'packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts': [
    ['static', './prepareRectangles2D.js'],
    ['static', './prepareRectangles2D.js']
  ],
  'packages/engine/dist/web/shared/imageProjections2D.js': [],
  'packages/engine/dist/web/shared/imageProjections2D.d.ts': [['static', '@egret/contracts']],
  'packages/engine/dist/rendering/packedOrientation.js': [['static', 'robust-predicates']],
  'packages/engine/dist/rendering/packedOrientation.d.ts': [['static', './prepareRectangles2D.js']],
  'packages/engine/web/webgpu/webgpuBindingCache.ts': [['static', './webgpuBufferPool.js']],
  'packages/engine/dist/web/webgpu/webgpuBindingCache.js': [],
  'packages/engine/dist/web/webgpu/webgpuBindingCache.d.ts': [['static', './webgpuBufferPool.js']],
  'packages/engine/rendering/preparedBatches2D.ts': [],
  'packages/engine/dist/rendering/preparedBatches2D.js': [],
  'packages/engine/dist/rendering/preparedBatches2D.d.ts': []
};

// M1.3 replaces only these exact edge rows; the complete historical table remains above.
const m13SharedRenderingLiteralClosure = {
  'packages/contracts/dist/SharedGeometry2D.d.ts': [],
  'packages/contracts/dist/SharedGeometry2D.js': [],
  'packages/contracts/dist/SharedMaterial2D.d.ts': [],
  'packages/contracts/dist/SharedMaterial2D.js': [],
  'packages/contracts/dist/SharedRenderFrame2D.d.ts': [
    ['static', './CompressedImageData2D.js'],
    ['static', './HostAdapter.js'],
    ['static', './ImageData2D.js'],
    ['static', './RenderFrame2D.js'],
    ['static', './SharedGeometry2D.js'],
    ['static', './SharedMaterial2D.js'],
    ['static', './TexturedGeometry2D.js'],
    ['static', './TextureViewRegion2D.js']
  ],
  'packages/contracts/dist/SharedRenderFrame2D.js': [],
  'packages/contracts/dist/TextureViewRegion2D.d.ts': [['static', './ImageData2D.js']],
  'packages/contracts/dist/TextureViewRegion2D.js': [],
  'packages/contracts/src/SharedGeometry2D.ts': [],
  'packages/contracts/src/SharedMaterial2D.ts': [],
  'packages/contracts/src/SharedRenderFrame2D.ts': [
    ['static', './CompressedImageData2D.js'],
    ['static', './HostAdapter.js'],
    ['static', './ImageData2D.js'],
    ['static', './RenderFrame2D.js'],
    ['static', './SharedGeometry2D.js'],
    ['static', './SharedMaterial2D.js'],
    ['static', './TexturedGeometry2D.js'],
    ['static', './TextureViewRegion2D.js']
  ],
  'packages/contracts/src/TextureViewRegion2D.ts': [['static', './ImageData2D.js']],
  'packages/engine/dist/rendering/packSharedDraws2D.d.ts': [['static', './prepareSharedDraws2D.js']],
  'packages/engine/dist/rendering/packSharedDraws2D.js': [
    ['static', './packedOrientation.js'],
    ['static', './prepareSharedDraws2D.js'],
    ['static', './sharedColor2D.js']
  ],
  'packages/engine/dist/rendering/preparedSharedBatches2D.d.ts': [
    ['static', './packSharedDraws2D.js'],
    ['static', './preparedBatches2D.js']
  ],
  'packages/engine/dist/rendering/preparedSharedBatches2D.js': [['static', './packSharedDraws2D.js']],
  'packages/engine/dist/web/webgpu/webgpuBufferPool.d.ts': [
    ['static', './webgpuLifetime.js'],
    ['static', './webgpuRetentionPool.js']
  ],
  'packages/engine/dist/web/webgpu/webgpuBufferPool.js': [['static', './webgpuRetentionPool.js']],
  'packages/engine/dist/web/webgpu/webgpuSharedPass.d.ts': [['static', '@egret/contracts']],
  'packages/engine/dist/web/webgpu/webgpuSharedPass.js': [],
  'packages/engine/dist/web/webgpu/webgpuSharedResolvePass.d.ts': [],
  'packages/engine/dist/web/webgpu/webgpuSharedResolvePass.js': [],
  'packages/engine/rendering/packSharedDraws2D.ts': [
    ['static', './packedOrientation.js'],
    ['static', './prepareSharedDraws2D.js'],
    ['static', './prepareSharedDraws2D.js'],
    ['static', './sharedColor2D.js']
  ],
  'packages/engine/rendering/preparedSharedBatches2D.ts': [
    ['static', './packSharedDraws2D.js'],
    ['static', './packSharedDraws2D.js'],
    ['static', './preparedBatches2D.js']
  ],
  'packages/engine/web/webgpu/webgpuBufferPool.ts': [
    ['static', './webgpuLifetime.js'],
    ['static', './webgpuRetentionPool.js'],
    ['static', './webgpuRetentionPool.js']
  ],
  'packages/engine/web/webgpu/webgpuSharedPass.ts': [['static', '@egret/contracts']],
  'packages/engine/web/webgpu/webgpuSharedResolvePass.ts': []
};

// M15 semantic successor: named source/emission/declaration import multisets only.
// Historical S3D1/M13/M14 tables above remain byte-identical; no raw whole-graph pin is renewed.
const m15ResourceRecoveryLiteralClosure = {
  'packages/engine/src/content/contentTypes.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/contentTypes.js': [],
  'packages/engine/dist/content/contentTypes.d.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/content/contentAtlasPages.ts': [
    ['static', './contentArtifacts.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/contentAtlasPages.js': [['static', './contentArtifacts.js']],
  'packages/engine/dist/content/contentAtlasPages.d.ts': [['static', '@egret/runtime']],
  'packages/engine/src/content/contentArtifacts.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/contentArtifacts.js': [['static', '@egret/runtime']],
  'packages/engine/dist/content/contentArtifacts.d.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/contracts/src/ResourceManifest.ts': [['static', './ProjectFormat.generated.js']],
  'packages/contracts/dist/ResourceManifest.js': [],
  'packages/contracts/dist/ResourceManifest.d.ts': [['static', './ProjectFormat.generated.js']],
  'packages/contracts/src/resources/manifestAdmission.ts': [
    ['static', '../ProjectFormat.generated.js'],
    ['static', '../ResourceManifest.js'],
    ['static', './sha256.js']
  ],
  'packages/contracts/dist/resources/manifestAdmission.js': [['static', './sha256.js']],
  'packages/contracts/dist/resources/manifestAdmission.d.ts': [['static', '../ResourceManifest.js']],
  'packages/contracts/src/resources/sha256.ts': [],
  'packages/contracts/dist/resources/sha256.js': [],
  'packages/contracts/dist/resources/sha256.d.ts': [],
  'packages/project/src/resources/index.ts': [
    ['static', './content.js'],
    ['static', './content.js'],
    ['static', './manifest.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/dist/resources/index.js': [
    ['static', './content.js'],
    ['static', './manifest.js']
  ],
  'packages/project/dist/resources/index.d.ts': [
    ['static', './content.js'],
    ['static', './content.js'],
    ['static', './manifest.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/src/resources/content.ts': [
    ['static', '../api.js'],
    ['static', '../diagnostics.js'],
    ['static', '../limits.js'],
    ['static', '../live-input.js'],
    ['static', '../paths.js'],
    ['static', '../public.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/dist/resources/content.js': [
    ['static', '../api.js'],
    ['static', '../diagnostics.js'],
    ['static', '../limits.js'],
    ['static', '../live-input.js'],
    ['static', '../paths.js'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/dist/resources/content.d.ts': [
    ['static', '../public.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/src/resources/manifest.ts': [
    ['static', '../api.js'],
    ['static', '../diagnostics.js'],
    ['static', '../limits.js'],
    ['static', '../public.js'],
    ['static', '../text-input.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/dist/resources/manifest.js': [
    ['static', '../api.js'],
    ['static', '../diagnostics.js'],
    ['static', '../limits.js'],
    ['static', '../text-input.js'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/project/dist/resources/manifest.d.ts': [
    ['static', '../public.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/engine/src/assets/manifestResourceTypes.ts': [['static', '@egret/runtime']],
  'packages/engine/dist/assets/manifestResourceTypes.js': [],
  'packages/engine/dist/assets/manifestResourceTypes.d.ts': [['static', '@egret/runtime']],
  'packages/engine/src/assets/manifestResourceState.ts': [
    ['static', './manifestResourceTypes.js'],
    ['static', './manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/assets/manifestResourceState.js': [
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/assets/manifestResourceState.d.ts': [
    ['static', './manifestResourceTypes.js'],
    ['static', './manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/assets/manifestAssetGroup.ts': [
    ['static', './assetGroup.js'],
    ['static', './manifestResourceState.js'],
    ['static', './manifestResourceState.js'],
    ['static', './manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/assets/manifestAssetGroup.js': [
    ['static', './manifestResourceState.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/assets/manifestAssetGroup.d.ts': [
    ['static', './assetGroup.js'],
    ['static', './manifestResourceTypes.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/assets/bitmapBindingTicket.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/assets/bitmapBindingTicket.js': [['static', '@egret/runtime']],
  'packages/engine/dist/assets/bitmapBindingTicket.d.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/web/resources/ManifestByteSource.ts': [
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '#egret-manifest-resources'],
    ['static', '#egret-manifest-resources']
  ],
  'packages/engine/dist/web/resources/ManifestByteSource.js': [
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '#egret-manifest-resources']
  ],
  'packages/engine/dist/web/resources/ManifestByteSource.d.ts': [
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '#egret-manifest-resources']
  ],
  'packages/engine/web/resources/BrowserTextureProvider.ts': [
    ['static', './ManifestByteSource.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/resources/BrowserTextureProvider.js': [
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/resources/BrowserTextureProvider.d.ts': [
    ['static', './ManifestByteSource.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/web/shared/sharedDeviceSession.ts': [],
  'packages/engine/dist/web/shared/sharedDeviceSession.js': [],
  'packages/engine/dist/web/shared/sharedDeviceSession.d.ts': [],
  'packages/engine/web/shared/sharedFrameUpload.ts': [['static', '@egret/contracts']],
  'packages/engine/dist/web/shared/sharedFrameUpload.js': [],
  'packages/engine/dist/web/shared/sharedFrameUpload.d.ts': [['static', '@egret/contracts']],
  'packages/engine/web/webgpu.ts': [
    ['static', './shared/sharedDeviceSession.js'],
    ['static', './shared/sharedFrameUpload.js'],
    ['static', './webgpu/WebGPUHost.js'],
    ['static', './webgpu/WebGPUHost.js'],
    ['static', './webgpu/WebGPUHost.js']
  ],
  'packages/engine/dist/web/webgpu.js': [['static', './webgpu/WebGPUHost.js']],
  'packages/engine/dist/web/webgpu.d.ts': [
    ['static', './shared/sharedDeviceSession.js'],
    ['static', './shared/sharedFrameUpload.js'],
    ['static', './webgpu/WebGPUHost.js'],
    ['static', './webgpu/WebGPUHost.js'],
    ['static', './webgpu/WebGPUHost.js']
  ],
  'packages/engine/web/webgpu/webgpuLifetime.ts': [['static', '../shared/sharedHostDeferred.js']],
  'packages/engine/dist/web/webgpu/webgpuLifetime.js': [['static', '../shared/sharedHostDeferred.js']],
  'packages/engine/dist/web/webgpu/webgpuLifetime.d.ts': [['static', '../shared/sharedHostDeferred.js']],
  'packages/engine/web/shared/sharedHostDeferred.ts': [],
  'packages/engine/dist/web/shared/sharedHostDeferred.js': [],
  'packages/engine/dist/web/shared/sharedHostDeferred.d.ts': [],
  'packages/engine/web/webgpu/webgpuRetentionPool.ts': [
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', './webgpuLifetime.js']
  ],
  'packages/engine/dist/web/webgpu/webgpuRetentionPool.js': [['static', '../shared/sharedRetentionLedger.js']],
  'packages/engine/dist/web/webgpu/webgpuRetentionPool.d.ts': [
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', './webgpuLifetime.js']
  ],
  'packages/engine/web/webgl2/webgl2Types.ts': [
    ['static', '../shared/sharedDeviceSession.js'],
    ['static', '../shared/sharedFrameUpload.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/web/webgl2/webgl2Types.js': [],
  'packages/engine/dist/web/webgl2/webgl2Types.d.ts': [
    ['static', '../shared/sharedDeviceSession.js'],
    ['static', '../shared/sharedFrameUpload.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/web/webgl2.ts': [
    ['static', './shared/sharedDeviceSession.js'],
    ['static', './shared/sharedFrameUpload.js'],
    ['static', './webgl2/sharedWebGL2Options.js'],
    ['static', './webgl2/WebGL2Host.js'],
    ['static', './webgl2/webgl2Types.js']
  ],
  'packages/engine/dist/web/webgl2.js': [['static', './webgl2/WebGL2Host.js']],
  'packages/engine/dist/web/webgl2.d.ts': [
    ['static', './shared/sharedDeviceSession.js'],
    ['static', './shared/sharedFrameUpload.js'],
    ['static', './webgl2/sharedWebGL2Options.js'],
    ['static', './webgl2/WebGL2Host.js'],
    ['static', './webgl2/webgl2Types.js']
  ],
  'packages/runtime/src/Bitmap.ts': [
    ['static', './AssetLease.js'],
    ['static', './AssetLease.js'],
    ['static', './atlasFrameLayout.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js'],
    ['static', './sequenceClip.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './Stage.js'],
    ['static', './Texture.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/Bitmap.js': [
    ['static', './AssetLease.js'],
    ['static', './AssetLease.js'],
    ['static', './atlasFrameLayout.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './Texture.js']
  ],
  'packages/runtime/dist/Bitmap.d.ts': [
    ['static', './AssetLease.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './sequenceClip.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/bitmapDisplayState.ts': [
    ['static', './AssetLease.js'],
    ['static', './atlasFrameLayout.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayVisualState.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/bitmapDisplayState.js': [['static', './displayVisualState.js']],
  'packages/runtime/dist/bitmapDisplayState.d.ts': [
    ['static', './AssetLease.js'],
    ['static', './atlasFrameLayout.js'],
    ['static', './DisplayObject.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/ownership.ts': [
    ['static', './AssetLease.js'],
    ['static', './assetManagerOwnerState.js'],
    ['static', './Bitmap.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './Scope.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './Stage.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/ownership.js': [
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js']
  ],
  'packages/runtime/dist/ownership.d.ts': [
    ['static', './AssetLease.js'],
    ['static', './assetManagerOwnerState.js'],
    ['static', './Bitmap.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './Scope.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './Stage.js'],
    ['static', './Texture.js'],
    ['static', '@egret/contracts']
  ],
  // Diagnostics: exact existing owner and erased CPU-observation edges.

  'packages/engine/web/shared/sharedRetentionLedger.ts': [],
  'packages/engine/dist/web/shared/sharedRetentionLedger.js': [],
  'packages/engine/dist/web/shared/sharedRetentionLedger.d.ts': [],
  'packages/engine/rendering/sharedColor2D.ts': [
    ['static', './srgbBytes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/rendering/sharedColor2D.js': [
    ['static', './srgbBytes.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/rendering/sharedColor2D.d.ts': [['static', '@egret/contracts']],
  'packages/engine/web/shared/prepareSharedSubmission2D.ts': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', './imageProjections2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', '../webgpu/sharedWebGPUOptions.js']
  ],
  'packages/engine/dist/web/shared/prepareSharedSubmission2D.js': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js']
  ],
  'packages/engine/dist/web/shared/prepareSharedSubmission2D.d.ts': [
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', './sharedSubmissionStorage2D.js'],
    ['static', '../webgpu/sharedWebGPUOptions.js']
  ]
};

// M1.2 keeps the four retained tables above unchanged. The existing stock-ledger
// check makes this one previously erased dependency a runtime static edge.
const m12IncrementalRenderingLiteralClosure = {};

// M3.1 finite named source/emission/declaration successor; retained tables stay intact.
const m31UiLiteralClosure = {
  'packages/runtime/src/DisplayObjectContainer.ts': [
    ['static', './displayHitState.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/DisplayObjectContainer.js': [
    ['static', './displayHitState.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/DisplayObjectContainer.d.ts': [
    ['static', './DisplayObject.js'],
    ['static', './ownership.js']
  ],
  'packages/runtime/src/Scope.ts': [
    ['static', './CancellationController.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/Scope.js': [
    ['static', './CancellationController.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/Scope.d.ts': [
    ['static', './ownership.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/displayHitState.ts': [
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/displayHitState.js': [
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/displayHitState.d.ts': [
    ['static', './DisplayObject.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/displayTreeState.ts': [
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './Stage.js']
  ],
  'packages/runtime/dist/displayTreeState.js': [
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js']
  ],
  'packages/runtime/dist/displayTreeState.d.ts': [
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './Stage.js']
  ],
  'packages/engine/src/input/pointerInput.ts': [
    ['static', '../internal/mouseInputFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', './mouseInput.js'],
    ['static', './pointerInputTypes.js'],
    ['static', './pointerInputTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/input'],
    ['static', '@egret/runtime/input']
  ],
  'packages/engine/dist/input/pointerInput.js': [
    ['static', '../internal/mouseInputFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/input']
  ],
  'packages/engine/dist/input/pointerInput.d.ts': [
    ['static', './pointerInputTypes.js'],
    ['static', './pointerInputTypes.js']
  ],
  'packages/runtime/src/ui/index.ts': [
    ['static', './displayCommit.js'],
    ['static', './displayCommit.js'],
    ['static', './heightIndex.js'],
    ['static', './layout.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/ui/index.js': [
    ['static', './displayCommit.js'],
    ['static', './heightIndex.js'],
    ['static', './layout.js']
  ],
  'packages/runtime/dist/ui/index.d.ts': [
    ['static', './displayCommit.js'],
    ['static', './displayCommit.js'],
    ['static', './heightIndex.js'],
    ['static', './layout.js'],
    ['static', './types.js']
  ],
  'packages/runtime/src/ui/managedState.ts': [
    ['static', '../DisplayObject.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../EgretError.js']
  ],
  'packages/runtime/dist/ui/managedState.js': [
    ['static', '../displayTreeState.js'],
    ['static', '../EgretError.js']
  ],
  'packages/runtime/dist/ui/managedState.d.ts': [['static', '../DisplayObject.js']],
  'packages/runtime/src/ui/layout.ts': [
    ['static', '../EgretError.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/ui/layout.js': [['static', '../EgretError.js']],
  'packages/runtime/dist/ui/layout.d.ts': [['static', './types.js']],
  'packages/runtime/src/ui/heightIndex.ts': [
    ['static', '../EgretError.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/ui/heightIndex.js': [['static', '../EgretError.js']],
  'packages/runtime/dist/ui/heightIndex.d.ts': [['static', './types.js']],
  'packages/runtime/src/ui/types.ts': [],
  'packages/runtime/dist/ui/types.js': [],
  'packages/runtime/dist/ui/types.d.ts': [],
  'packages/engine/src/ui/virtualList.ts': [
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/virtualList.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/virtualList.d.ts': [
    ['static', './types.js'],
    ['static', '@egret/runtime/ui']
  ]
};

// Exact reviewed sequence edges override only their current cooperating owners.
const m22SequenceLiteralClosure = {
  'packages/engine/src/sequence/sequencePlayback.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', './sequencePlaybackTypes.js'],
    ['static', './sequenceTargetClaims.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/sequence/sequencePlayback.js': [['static', '@egret/runtime']],
  'packages/engine/dist/sequence/sequencePlayback.d.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', './sequencePlaybackTypes.js'],
    ['static', './sequenceTargetClaims.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/sequence/sequenceTargetClaims.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/sequence/sequenceTargetClaims.js': [['static', '@egret/runtime']],
  'packages/engine/dist/sequence/sequenceTargetClaims.d.ts': [['static', '@egret/runtime']],
  'packages/engine/src/internal/sequenceControllerFactoryState.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', '../sequence/sequenceTargetClaims.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/internal/sequenceControllerFactoryState.js': [['static', '@egret/runtime']],
  'packages/engine/dist/internal/sequenceControllerFactoryState.d.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', '../sequence/sequenceTargetClaims.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/animation/sequenceCoordinator.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceCoordinator.js': [['static', '@egret/runtime']],
  'packages/engine/dist/animation/sequenceCoordinator.d.ts': [
    ['static', '../time/gameClockTypes.js'],
    ['static', '../internal/sequenceControllerFactoryState.js']
  ],
  'packages/engine/src/animation/sequenceMath.ts': [['static', '@egret/runtime']],
  'packages/engine/dist/animation/sequenceMath.js': [['static', '@egret/runtime']],
  'packages/engine/dist/animation/sequenceMath.d.ts': [],
  'packages/engine/src/animation/types.ts': [['static', '@egret/runtime']],
  'packages/engine/dist/animation/types.js': [],
  'packages/engine/dist/animation/types.d.ts': [['static', '@egret/runtime']]
};

// M3.2: reviewed optional paragraph/UI owners; predecessor maps remain unchanged.
const m32ParagraphLiteralClosure = {
  'packages/engine/dist/paragraph.d.ts': [
    ['static', './core/Engine.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/paragraph']
  ],
  'packages/engine/dist/paragraph.js': [
    ['static', './internal/textFieldFactoryState.js'],
    ['static', '@egret/runtime/paragraph']
  ],
  'packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts': [
    ['static', './canvasKitParagraphGeometry.js'],
    ['static', '@egret/engine/paragraph']
  ],
  'packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.js': [
    ['static', './canvasKitParagraphGeometry.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/paragraph.ts': [
    ['static', './core/Engine.js'],
    ['static', './internal/textFieldFactoryState.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/paragraph']
  ],
  'packages/engine/web/paragraph/CanvasKitParagraphProvider.ts': [
    ['static', './canvasKitParagraphGeometry.js'],
    ['static', './canvasKitParagraphGeometry.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/engine/paragraph'],
    ['static', '@egret/runtime']
  ],
  'packages/runtime/dist/paragraph/Paragraph.d.ts': [
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../ownership.js'],
    ['static', '../Scope.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/paragraph/Paragraph.js': [
    ['static', '../Bitmap.js'],
    ['static', '../CancellationController.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../Scope.js'],
    ['static', '../textDisplayState.js'],
    ['static', '../ui/managedState.js'],
    ['static', './request.js']
  ],
  'packages/runtime/dist/paragraph/ParagraphCache.d.ts': [
    ['static', '../AssetManager.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/paragraph/ParagraphCache.js': [
    ['static', '../AssetLease.js'],
    ['static', '../assetManagerOwnerState.js'],
    ['static', '../AssetRef.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../Texture.js'],
    ['static', './geometry.js'],
    ['static', './Paragraph.js'],
    ['static', './request.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/paragraph/index.d.ts': [
    ['static', './ParagraphCache.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/paragraph/index.js': [['static', './ParagraphCache.js']],
  'packages/runtime/dist/paragraph/request.d.ts': [['static', './types.js']],
  'packages/runtime/dist/paragraph/request.js': [
    ['static', '../EgretError.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/paragraph/types.d.ts': [
    ['static', '../AssetLease.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/paragraph/types.js': [],
  'packages/runtime/src/paragraph/Paragraph.ts': [
    ['static', '../Bitmap.js'],
    ['static', '../CancellationController.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../ownership.js'],
    ['static', '../Scope.js'],
    ['static', '../textDisplayState.js'],
    ['static', '../ui/managedState.js'],
    ['static', './request.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/paragraph/ParagraphCache.ts': [
    ['static', '../AssetLease.js'],
    ['static', '../AssetLease.js'],
    ['static', '../AssetManager.js'],
    ['static', '../assetManagerOwnerState.js'],
    ['static', '../AssetRef.js'],
    ['static', '../AssetRef.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../Texture.js'],
    ['static', '../Texture.js'],
    ['static', './geometry.js'],
    ['static', './Paragraph.js'],
    ['static', './request.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/paragraph/index.ts': [
    ['static', './ParagraphCache.js'],
    ['static', './types.js']
  ],
  'packages/runtime/src/paragraph/request.ts': [
    ['static', '../EgretError.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/paragraph/types.ts': [
    ['static', '../AssetLease.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../Texture.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/web/paragraph/canvasKitParagraphGeometry.ts': [
    ['static', '@egret/engine/paragraph'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.js': [['static', '@egret/runtime']],
  'packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.d.ts': [['static', '@egret/engine/paragraph']],
  'packages/runtime/src/paragraph/geometry.ts': [
    ['static', '../EgretError.js'],
    ['static', './types.js']
  ],
  'packages/runtime/dist/paragraph/geometry.js': [['static', '../EgretError.js']],
  'packages/runtime/dist/paragraph/geometry.d.ts': [['static', './types.js']]
};

// Prepared subtree assembly adds exact literal edges, without public private-module access.
const preparedSubtreeLiteralClosure = {
  'packages/engine/src/core/Engine.ts': [
    ['static', '../assets/assetGroup.js'],
    ['static', '../assets/assetGroup.js'],
    ['static', '../assets/assetGroupTypes.js'],
    ['static', '../assets/bitmapBindingTicket.js'],
    ['static', '../assets/bitmapBindingTicket.js'],
    ['static', '../assets/bitmapResourceSlot.js'],
    ['static', '../assets/bitmapResourceSlot.js'],
    ['static', './closeHost.js'],
    ['static', './displaySubtreeTicket.js'],
    ['static', './displaySubtreeTicket.js'],
    ['static', '../time/gameClock.js'],
    ['static', '../time/gameClock.js'],
    ['static', '../time/gameClockTypes.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '../internal/textFieldFactoryState.js'],
    ['static', '../internal/texturedFrameState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../assets/manifestAssetGroup.js'],
    ['static', '../assets/manifestAssetGroup.js'],
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '../input/mouseInput.js'],
    ['static', '../input/mouseInput.js'],
    ['static', '../sequence/sequencePlayback.js'],
    ['static', '../sequence/sequencePlayback.js'],
    ['static', '../sequence/sequencePlaybackTypes.js'],
    ['static', '../sequence/sequenceTargetClaims.js'],
    ['static', '../time/tween.js'],
    ['static', '../time/tween.js'],
    ['static', '../time/tweenTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/core/Engine.js': [
    ['static', '../assets/assetGroup.js'],
    ['static', '../assets/bitmapBindingTicket.js'],
    ['static', '../assets/bitmapResourceSlot.js'],
    ['static', './closeHost.js'],
    ['static', './displaySubtreeTicket.js'],
    ['static', '../time/gameClock.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '../internal/textFieldFactoryState.js'],
    ['static', '../internal/texturedFrameState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../assets/manifestAssetGroup.js'],
    ['static', '../input/mouseInput.js'],
    ['static', '../sequence/sequencePlayback.js'],
    ['static', '../sequence/sequenceTargetClaims.js'],
    ['static', '../time/tween.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/core/Engine.d.ts': [
    ['static', '../assets/assetGroupTypes.js'],
    ['static', '../assets/bitmapBindingTicket.js'],
    ['static', '../assets/bitmapResourceSlot.js'],
    ['static', './displaySubtreeTicket.js'],
    ['static', '../time/gameClock.js'],
    ['static', '../time/gameClockTypes.js'],
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '../sequence/sequencePlaybackTypes.js'],
    ['static', '../time/tweenTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/core/displaySubtreeTicket.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/core/displaySubtreeTicket.js': [['static', '@egret/runtime']],
  'packages/engine/dist/core/displaySubtreeTicket.d.ts': [
    ['dynamic', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/runtime/src/preparedDisplaySubtree.ts': [
    ['static', './Bitmap.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './meshCaptureSnapshot.js'],
    ['static', './meshDisplayState.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js'],
    ['static', './Scope.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './Stage.js'],
    ['static', './textDisplayState.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/preparedDisplaySubtree.js': [
    ['static', './Bitmap.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './meshCaptureSnapshot.js'],
    ['static', './meshDisplayState.js'],
    ['static', './ownership.js'],
    ['static', './Scope.js'],
    ['static', './sharedFrameCapture.js'],
    ['static', './textDisplayState.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/preparedDisplaySubtree.d.ts': [
    ['static', './ownership.js'],
    ['static', './Stage.js']
  ],
  'packages/runtime/src/Stage.ts': [
    ['static', './displayHitTest.js'],
    ['static', './displayHitTest.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js'],
    ['static', './preparedDisplaySubtree.js']
  ],
  'packages/runtime/dist/Stage.js': [
    ['static', './displayHitTest.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './preparedDisplaySubtree.js']
  ],
  'packages/runtime/dist/Stage.d.ts': [
    ['static', './displayHitTest.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js']
  ]
};

// Exact source, emission and declaration edges for the bounded shared effects.
const m34EffectLiteralClosure = {
  'packages/runtime/src/renderEffect.ts': [
    ['static', './Bitmap.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/renderEffect.js': [
    ['static', './bitmapDisplayState.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js']
  ],
  'packages/runtime/dist/renderEffect.d.ts': [
    ['static', './Bitmap.js'],
    ['static', './DisplayObject.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/DisplayObject.ts': [
    ['static', './displayBounds.js'],
    ['static', './displayBounds.js'],
    ['static', './displayCoordinates.js'],
    ['static', './displayCoordinates.js'],
    ['static', './displayHitState.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './EventDispatcher.js'],
    ['static', './ownership.js'],
    ['static', './renderEffect.js'],
    ['static', './renderEffect.js'],
    ['static', './ui/managedState.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/DisplayObject.js': [
    ['static', './displayBounds.js'],
    ['static', './displayCoordinates.js'],
    ['static', './displayHitState.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './EventDispatcher.js'],
    ['static', './ownership.js'],
    ['static', './renderEffect.js'],
    ['static', './ui/managedState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/DisplayObject.d.ts': [
    ['static', './displayBounds.js'],
    ['static', './displayCoordinates.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './EventDispatcher.js'],
    ['static', './ownership.js'],
    ['static', './renderEffect.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/displayVisualState.ts': [
    ['static', './DisplayObject.js'],
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './graphicsShape.js'],
    ['static', './ownership.js'],
    ['static', './renderEffect.js'],
    ['static', './ui/managedState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/displayVisualState.js': [
    ['static', './displayTreeState.js'],
    ['static', './EgretError.js'],
    ['static', './ownership.js'],
    ['static', './ui/managedState.js']
  ],
  'packages/runtime/dist/displayVisualState.d.ts': [
    ['static', './DisplayObject.js'],
    ['static', './graphicsShape.js'],
    ['static', './renderEffect.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/src/sharedFrameCapture.ts': [
    ['static', './Bitmap.js'],
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './displayTransform.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './graphicsShape.js'],
    ['static', './graphicsShape.js'],
    ['static', './meshCaptureSnapshot.js'],
    ['static', './meshDisplayState.js'],
    ['static', './meshDisplayState.js'],
    ['static', './ownership.js'],
    ['static', './ownership.js'],
    ['static', './Stage.js'],
    ['static', './textDisplayState.js'],
    ['static', './textDisplayState.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/sharedFrameCapture.js': [
    ['static', './Bitmap.js'],
    ['static', './displayTransform.js'],
    ['static', './displayTreeState.js'],
    ['static', './displayVisualState.js'],
    ['static', './EgretError.js'],
    ['static', './graphicsShape.js'],
    ['static', './meshCaptureSnapshot.js'],
    ['static', './meshDisplayState.js'],
    ['static', './ownership.js'],
    ['static', './textDisplayState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/sharedFrameCapture.d.ts': [
    ['static', './bitmapDisplayState.js'],
    ['static', './DisplayObject.js'],
    ['static', './DisplayObjectContainer.js'],
    ['static', './Stage.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/web/webgpu/webgpuImageResidency.ts': [
    ['static', '../shared/imageProjections2D.js'],
    ['static', './webgpuLifetime.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/web/webgpu/webgpuImageResidency.js': [],
  'packages/engine/dist/web/webgpu/webgpuImageResidency.d.ts': [
    ['static', '../shared/imageProjections2D.js'],
    ['static', './webgpuLifetime.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/web/webgpu/WebGPUHost.ts': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/preparedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/prepareRectangles2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedEffects2D.js'],
    ['static', '../../rendering/sharedPreparationRetention2D.js'],
    ['static', '../shared/imageProjections2D.js'],
    ['static', '../shared/prepareSharedSubmission2D.js'],
    ['static', '../shared/prepareSharedSubmission2D.js'],
    ['static', '../shared/sharedDeviceSession.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', '../shared/sharedFrameUpload.js'],
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', './webgpuBindingCache.js'],
    ['static', './webgpuBindingCache.js'],
    ['static', './webgpuBufferPool.js'],
    ['static', './webgpuImageResidency.js'],
    ['static', './webgpuLifetime.js'],
    ['static', './webgpuLifetime.js'],
    ['static', './webgpuRetentionPool.js'],
    ['static', './webgpuRetentionPool.js'],
    ['static', './webgpuSharedPass.js'],
    ['static', './webgpuSharedResolvePass.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '#egret-textured-frame-state']
  ],
  'packages/engine/dist/web/webgpu/WebGPUHost.js': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/preparedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/prepareRectangles2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedPreparationRetention2D.js'],
    ['static', '../shared/prepareSharedSubmission2D.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', './webgpuBindingCache.js'],
    ['static', './webgpuImageResidency.js'],
    ['static', './webgpuLifetime.js'],
    ['static', './webgpuRetentionPool.js'],
    ['static', './webgpuSharedPass.js'],
    ['static', './webgpuSharedResolvePass.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '#egret-textured-frame-state']
  ],
  'packages/engine/dist/web/webgpu/WebGPUHost.d.ts': [
    ['static', '../shared/sharedDeviceSession.js'],
    ['static', '../shared/sharedFrameUpload.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', './sharedWebGPUOptions.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/web/webgl2/WebGL2Host.ts': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/preparedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/prepareRectangles2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedEffects2D.js'],
    ['static', '../../rendering/sharedPreparationRetention2D.js'],
    ['static', '../shared/sharedDeviceSession.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', '../shared/sharedFrameUpload.js'],
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', '../shared/sharedSubmissionStorage2D.js'],
    ['static', '../shared/sharedSubmissionStorage2D.js'],
    ['static', './sharedWebGL2Arena.js'],
    ['static', './sharedWebGL2Arena.js'],
    ['static', './sharedWebGL2Options.js'],
    ['static', './sharedWebGL2Options.js'],
    ['static', './sharedWebGL2Shaders.js'],
    ['static', './webgl2LayerState.js'],
    ['static', './webgl2LayerState.js'],
    ['static', './webgl2Native.js'],
    ['static', './webgl2Native.js'],
    ['static', './webgl2Types.js'],
    ['static', './webgl2Types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '#egret-textured-frame-state']
  ],
  'packages/engine/dist/web/webgl2/WebGL2Host.js': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/packSharedDraws2D.js'],
    ['static', '../../rendering/preparedBatches2D.js'],
    ['static', '../../rendering/preparedSharedBatches2D.js'],
    ['static', '../../rendering/prepareRectangles2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedPreparationRetention2D.js'],
    ['static', '../shared/sharedEffectShaders.js'],
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', '../shared/sharedSubmissionStorage2D.js'],
    ['static', './sharedWebGL2Arena.js'],
    ['static', './sharedWebGL2Options.js'],
    ['static', './sharedWebGL2Shaders.js'],
    ['static', './webgl2LayerState.js'],
    ['static', './webgl2Native.js'],
    ['static', '@egret/contracts'],
    ['static', '#egret-textured-frame-state']
  ],
  'packages/engine/dist/web/webgl2/WebGL2Host.d.ts': [
    ['static', './sharedWebGL2Options.js'],
    ['static', './webgl2Types.js']
  ],
  'packages/engine/web/shared/sharedEffectShaders.ts': [],
  'packages/engine/dist/web/shared/sharedEffectShaders.js': [],
  'packages/engine/dist/web/shared/sharedEffectShaders.d.ts': [],
  'packages/engine/web/webgpu/sharedWebGPUOptions.ts': [['static', './WebGPUHost.js']],
  'packages/engine/dist/web/webgpu/sharedWebGPUOptions.js': [],
  'packages/engine/dist/web/webgpu/sharedWebGPUOptions.d.ts': [['static', './WebGPUHost.js']],
  'packages/engine/web/webgl2/sharedWebGL2Options.ts': [
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../shared/sharedSubmissionStorage2D.js'],
    ['static', './webgl2Types.js']
  ],
  'packages/engine/dist/web/webgl2/sharedWebGL2Options.js': [],
  'packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts': [
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../shared/sharedSubmissionStorage2D.js'],
    ['static', './webgl2Types.js']
  ],
  'packages/engine/web/shared/sharedSubmissionStorage2D.ts': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', './imageProjections2D.js']
  ],
  'packages/engine/dist/web/shared/sharedSubmissionStorage2D.js': [
    ['static', '../../rendering/ownedPreparationFailure2D.js'],
    ['static', '../../rendering/sharedColor2D.js']
  ],
  'packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts': [
    ['static', '../../rendering/prepareSharedDraws2D.js'],
    ['static', '../../rendering/sharedColor2D.js'],
    ['static', './imageProjections2D.js']
  ],
  'packages/engine/web/webgl2/webgl2Native.ts': [
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', './webgl2Types.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/webgl2/webgl2Native.js': [['static', '@egret/runtime']],
  'packages/engine/dist/web/webgl2/webgl2Native.d.ts': [
    ['static', '../shared/sharedRetentionLedger.js'],
    ['static', './webgl2Types.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/rendering/sharedEffects2D.ts': [
    ['static', './srgbBytes.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/rendering/sharedEffects2D.js': [['static', './srgbBytes.js']],
  'packages/engine/dist/rendering/sharedEffects2D.d.ts': [['static', '@egret/contracts']],
  'packages/engine/rendering/prepareSharedDraws2D.ts': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', './prepareRectangles2D.js'],
    ['static', './prepareRectangles2D.js'],
    ['static', './sharedColor2D.js'],
    ['static', './sharedEffects2D.js'],
    ['static', './sharedEffects2D.js'],
    ['static', './sharedPreparationRetention2D.js'],
    ['static', './texturedPreparationBudget2D.js'],
    ['static', './texturedPreparationBudget2D.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/rendering/prepareSharedDraws2D.js': [
    ['static', './ownedPreparationFailure2D.js'],
    ['static', './prepareRectangles2D.js'],
    ['static', './sharedColor2D.js'],
    ['static', './sharedEffects2D.js'],
    ['static', './texturedPreparationBudget2D.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/dist/rendering/prepareSharedDraws2D.d.ts': [
    ['static', './sharedEffects2D.js'],
    ['static', './sharedPreparationRetention2D.js'],
    ['static', './texturedPreparationBudget2D.js'],
    ['static', './texturedPreparationBudget2D.js'],
    ['static', '@egret/contracts']
  ]
};

const fontResourceLiteralClosure = {
  'packages/engine/src/content/fontContentLoader.ts': [
    ['static', '../core/Engine.js'],
    ['static', './fontContentTypes.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../assets/manifestResourceState.js'],
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/fontContentLoader.js': [
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../assets/manifestResourceState.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/fontContentLoader.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', './fontContentTypes.js'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/engine/web/resources/ManifestFontContentLoader.ts': [
    ['static', './ManifestByteSource.js'],
    ['static', './ManifestByteSource.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/engine/resources']
  ],
  'packages/engine/dist/web/resources/ManifestFontContentLoader.js': [
    ['static', './ManifestByteSource.js'],
    ['static', '@egret/engine/resources']
  ],
  'packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts': [
    ['static', './ManifestByteSource.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources']
  ],
  'packages/engine/web/paragraph/CanvasKitFontSetProvider.ts': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/engine/paragraph'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.js': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', '@egret/engine/paragraph'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/resources.ts': [
    ['static', './content/contentLoader.js'],
    ['static', './content/contentTypes.js'],
    ['static', './content/fontContentLoader.js'],
    ['static', './content/fontContentTypes.js'],
    ['static', './assets/manifestResourceState.js'],
    ['static', './assets/manifestResourceTypes.js']
  ],
  'packages/engine/dist/resources.js': [
    ['static', './content/contentLoader.js'],
    ['static', './content/fontContentLoader.js'],
    ['static', './assets/manifestResourceState.js']
  ],
  'packages/engine/dist/resources.d.ts': [
    ['static', './content/contentLoader.js'],
    ['static', './content/contentTypes.js'],
    ['static', './content/fontContentLoader.js'],
    ['static', './content/fontContentTypes.js'],
    ['static', './assets/manifestResourceState.js'],
    ['static', './assets/manifestResourceTypes.js']
  ],
  'packages/engine/web/resources.ts': [
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestFontContentLoader.js'],
    ['static', './resources/ManifestFontContentLoader.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/resources.js': [
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestFontContentLoader.js'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/resources.d.ts': [
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/BrowserTextureProvider.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestByteSource.js'],
    ['static', './resources/ManifestFontContentLoader.js'],
    ['static', './resources/ManifestFontContentLoader.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources']
  ],
  'packages/engine/src/content/fontContentTypes.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/fontContentTypes.js': [],
  'packages/engine/dist/content/fontContentTypes.d.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/web/paragraph.ts': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js']
  ],
  'packages/engine/dist/web/paragraph.js': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js']
  ],
  'packages/engine/dist/web/paragraph.d.ts': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js']
  ],
  'packages/contracts/src/resources/index.ts': [
    ['static', '../ResourceManifest.js'],
    ['static', './fontArtifact.js'],
    ['static', './manifestAdmission.js']
  ],
  'packages/contracts/dist/resources/index.js': [
    ['static', './fontArtifact.js'],
    ['static', './manifestAdmission.js']
  ],
  'packages/contracts/dist/resources/index.d.ts': [
    ['static', '../ResourceManifest.js'],
    ['static', './fontArtifact.js'],
    ['static', './manifestAdmission.js']
  ],
  'packages/contracts/src/resources/fontArtifact.ts': [],
  'packages/contracts/dist/resources/fontArtifact.js': [],
  'packages/contracts/dist/resources/fontArtifact.d.ts': []
};
// One reviewed M2.4 optional RESET composition; prior closures remain unchanged.
const sequenceResetLiteralClosure = {
  'packages/engine/src/animation/index.ts': [
    ['static', './sequenceController.js'],
    ['static', './sequenceResetSlot.js'],
    ['static', './sequenceResetTypes.js'],
    ['static', './types.js']
  ],
  'packages/engine/dist/animation/index.js': [
    ['static', './sequenceController.js'],
    ['static', './sequenceResetSlot.js']
  ],
  'packages/engine/dist/animation/index.d.ts': [
    ['static', './sequenceController.js'],
    ['static', './sequenceResetSlot.js'],
    ['static', './sequenceResetTypes.js'],
    ['static', './types.js']
  ],
  'packages/engine/src/animation/sequenceController.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../time/gameClockTypes.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', './sequenceCoordinator.js'],
    ['static', './sequenceCoordinator.js'],
    ['static', './sequenceInput.js'],
    ['static', './sequenceInput.js'],
    ['static', './sequenceMath.js'],
    ['static', './sequenceMath.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceController.js': [
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', './sequenceCoordinator.js'],
    ['static', './sequenceInput.js'],
    ['static', './sequenceMath.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceController.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/animation/sequenceInput.ts': [
    ['static', './sequenceMath.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceInput.js': [['static', '@egret/runtime']],
  'packages/engine/dist/animation/sequenceInput.d.ts': [
    ['static', './sequenceMath.js'],
    ['static', './types.js']
  ],
  'packages/engine/src/content/contentLoader.ts': [
    ['static', './contentArtifacts.js'],
    ['static', './contentArtifacts.js'],
    ['static', './contentAtlasPages.js'],
    ['static', './contentTypes.js'],
    ['static', '../core/Engine.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../assets/manifestResourceState.js'],
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/contentLoader.js': [
    ['static', './contentArtifacts.js'],
    ['static', './contentAtlasPages.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../assets/manifestResourceState.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/content/contentLoader.d.ts': [
    ['static', './contentTypes.js'],
    ['static', '../core/Engine.js'],
    ['static', '@egret/contracts/resources']
  ],
  'packages/engine/src/internal/contentFactoryState.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/internal/contentFactoryState.js': [['static', '@egret/runtime']],
  'packages/engine/dist/internal/contentFactoryState.d.ts': [
    ['static', '../assets/manifestResourceTypes.js'],
    ['static', '@egret/contracts/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/animation/sequenceResetSlot.ts': [
    ['static', '../content/contentTypes.js'],
    ['static', '../core/displaySubtreeTicket.js'],
    ['static', '../core/Engine.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', './sequenceController.js'],
    ['static', './sequenceCoordinator.js'],
    ['static', './sequenceInput.js'],
    ['static', './sequenceResetTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceResetSlot.js': [
    ['static', '../core/Engine.js'],
    ['static', '../internal/contentFactoryState.js'],
    ['static', '../internal/sequenceControllerFactoryState.js'],
    ['static', './sequenceController.js'],
    ['static', './sequenceCoordinator.js'],
    ['static', './sequenceInput.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceResetSlot.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', './sequenceResetTypes.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/animation/sequenceResetTypes.ts': [
    ['static', '../content/contentTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/animation/sequenceResetTypes.js': [],
  'packages/engine/dist/animation/sequenceResetTypes.d.ts': [
    ['static', '../content/contentTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ]
};

// M3.4 reviewed successor edges retain all predecessor closure records.
const m34ThemeLiteralClosure = {
  'packages/engine/src/ui/leafContent.ts': [
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/leafContent.js': [
    ['static', './theme.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/leafContent.d.ts': [
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/src/ui/theme.ts': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/theme.js': [
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/theme.d.ts': [['static', '@egret/runtime/ui']]
};
// Current controls edges overlay the retained UI and theme closure records.
const uiControlsLiteralClosure = {
  'packages/engine/src/ui/controls.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/controls.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/controls.d.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};

const nativeEditingLiteralClosure = {
  'packages/engine/src/ui/editing.ts': [
    ['static', './textEditor.js'],
    ['static', './textEditorTypes.js']
  ],
  'packages/engine/dist/ui/editing.js': [['static', './textEditor.js']],
  'packages/engine/dist/ui/editing.d.ts': [
    ['static', './textEditor.js'],
    ['static', './textEditorTypes.js']
  ],
  'packages/engine/src/ui/textEditor.ts': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../paragraph.js'],
    ['static', './textEditorTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/ui/editing'],
    ['static', '@egret/runtime/ui/editing']
  ],
  'packages/engine/dist/ui/textEditor.js': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../paragraph.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui/editing']
  ],
  'packages/engine/dist/ui/textEditor.d.ts': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', './textEditorTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/ui/editing']
  ],
  'packages/engine/src/ui/textEditorTypes.ts': [
    ['static', '../core/Engine.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/ui/editing'],
    ['static', '@egret/runtime/ui/editing']
  ],
  'packages/engine/dist/ui/textEditorTypes.js': [],
  'packages/engine/dist/ui/textEditorTypes.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', './types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/paragraph'],
    ['static', '@egret/runtime/ui/editing'],
    ['static', '@egret/runtime/ui/editing']
  ],
  'packages/engine/web/editing.ts': [
    ['static', './text/BrowserTextEditor.js'],
    ['static', './text/BrowserTextEditor.js'],
    ['static', './paragraph/editorFonts.js'],
    ['static', './paragraph/editorFonts.js']
  ],
  'packages/engine/dist/web/editing.js': [
    ['static', './text/BrowserTextEditor.js'],
    ['static', './paragraph/editorFonts.js']
  ],
  'packages/engine/dist/web/editing.d.ts': [
    ['static', './text/BrowserTextEditor.js'],
    ['static', './text/BrowserTextEditor.js'],
    ['static', './paragraph/editorFonts.js'],
    ['static', './paragraph/editorFonts.js']
  ],
  'packages/engine/web/paragraph/editorFonts.ts': [
    ['static', './CanvasKitFontSetProvider.js'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '#egret-text-editor']
  ],
  'packages/engine/dist/web/paragraph/editorFonts.js': [
    ['static', '@egret/runtime'],
    ['static', '#egret-text-editor']
  ],
  'packages/engine/dist/web/paragraph/editorFonts.d.ts': [
    ['static', './CanvasKitFontSetProvider.js'],
    ['static', '@egret/engine'],
    ['static', '@egret/engine/resources'],
    ['static', '@egret/runtime']
  ],
  'packages/runtime/src/ui/editing.ts': [
    ['static', './textEditState.js'],
    ['static', './textEditTypes.js']
  ],
  'packages/runtime/dist/ui/editing.js': [['static', './textEditState.js']],
  'packages/runtime/dist/ui/editing.d.ts': [
    ['static', './textEditState.js'],
    ['static', './textEditTypes.js']
  ],
  'packages/runtime/src/ui/textEditState.ts': [
    ['static', '../EgretError.js'],
    ['static', './textEditTypes.js']
  ],
  'packages/runtime/dist/ui/textEditState.js': [['static', '../EgretError.js']],
  'packages/runtime/dist/ui/textEditState.d.ts': [['static', './textEditTypes.js']],
  'packages/runtime/src/ui/textEditTypes.ts': [],
  'packages/runtime/dist/ui/textEditTypes.js': [],
  'packages/runtime/dist/ui/textEditTypes.d.ts': []
};
const uiLayerLiteralClosure = {
  'packages/runtime/src/ui/displayCommit.ts': [
    ['static', '../displayHitState.js'],
    ['static', '../DisplayObject.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../displayVisualState.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../Scope.js'],
    ['static', '../Stage.js'],
    ['static', './managedState.js'],
    ['static', '@egret/contracts']
  ],
  'packages/runtime/dist/ui/displayCommit.js': [
    ['static', '../displayHitState.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../displayTreeState.js'],
    ['static', '../displayVisualState.js'],
    ['static', '../EgretError.js'],
    ['static', '../ownership.js'],
    ['static', '../Scope.js'],
    ['static', './managedState.js']
  ],
  'packages/runtime/dist/ui/displayCommit.d.ts': [
    ['static', '../DisplayObject.js'],
    ['static', '../DisplayObjectContainer.js'],
    ['static', '../Scope.js'],
    ['static', '../Stage.js'],
    ['static', '@egret/contracts']
  ],
  'packages/engine/src/internal/uiFactoryState.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/internal/uiFactoryState.js': [['static', '@egret/runtime']],
  'packages/engine/dist/internal/uiFactoryState.d.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/src/input/keyboardInput.ts': [
    ['static', '../internal/mouseInputFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', './keyboardInputTypes.js'],
    ['static', './keyboardInputTypes.js'],
    ['static', './mouseInput.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/input/keyboardInput.js': [
    ['static', '../internal/mouseInputFactoryState.js'],
    ['static', '../internal/uiFactoryState.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/input/keyboardInput.d.ts': [
    ['static', './keyboardInputTypes.js'],
    ['static', './keyboardInputTypes.js']
  ],
  'packages/engine/src/internal/uiRootState.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '../ui/types.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/internal/uiRootState.js': [['static', '@egret/runtime']],
  'packages/engine/dist/internal/uiRootState.d.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '../ui/types.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/ui/uiRoot.ts': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './keyboardFocus.js'],
    ['static', './keyboardFocus.js'],
    ['static', './leafContent.js'],
    ['static', './leafContent.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './virtualList.js'],
    ['static', './virtualList.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/uiRoot.js': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', './keyboardFocus.js'],
    ['static', './leafContent.js'],
    ['static', './theme.js'],
    ['static', './virtualList.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/uiRoot.d.ts': [['static', './types.js']],
  'packages/engine/web/text/BrowserTextEditor.ts': [
    ['static', '../paragraph/editorFonts.js'],
    ['static', '../paragraph/editorFonts.js'],
    ['static', '../shared/canvasTurn.js'],
    ['static', '@egret/engine/ui'],
    ['static', '@egret/engine/ui/editing'],
    ['static', '@egret/engine/web/keyboard'],
    ['static', '@egret/runtime'],
    ['static', '#egret-text-editor'],
    ['static', '#egret-text-editor']
  ],
  'packages/engine/dist/web/text/BrowserTextEditor.js': [
    ['static', '../paragraph/editorFonts.js'],
    ['static', '../shared/canvasTurn.js'],
    ['static', '@egret/runtime'],
    ['static', '#egret-text-editor']
  ],
  'packages/engine/dist/web/text/BrowserTextEditor.d.ts': [
    ['static', '../paragraph/editorFonts.js'],
    ['static', '@egret/engine/ui'],
    ['static', '@egret/engine/ui/editing'],
    ['static', '@egret/engine/web/keyboard']
  ],
  'packages/engine/src/ui/types.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './theme.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/dist/ui/types.js': [],
  'packages/engine/dist/ui/types.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './theme.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime/ui']
  ],
  'packages/engine/src/ui/layerTypes.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/layerTypes.js': [],
  'packages/engine/dist/ui/layerTypes.d.ts': [
    ['static', '../core/Engine.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './types.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/src/ui/layers.ts': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '../input/keyboardInputTypes.js'],
    ['static', './layerTypes.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/layers.js': [
    ['static', '../internal/uiFactoryState.js'],
    ['static', '../internal/uiRootState.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/layers.d.ts': [['static', './layerTypes.js']],
  'packages/engine/src/ui/index.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ]
};
// Hover, toggle and selection state: the UI entry gains one module, built on the action control.
const uiStateControlsLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/stateControls.ts': [
    ['static', '../input/hoverInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/stateControls.js': [
    ['static', './controls.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/stateControls.d.ts': [
    ['static', '../input/hoverInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};
// Scroll position: one more module of the UI entry, on the hover and contact inputs alone.
const uiScrollControlLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/scrollControl.ts': [
    ['static', '../input/hoverInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/scrollControl.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/scrollControl.d.ts': [
    ['static', '../input/hoverInputTypes.js'],
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};
// Text field: one more module of the UI entry, on the action control and an editor the application supplies.
const uiTextFieldLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/textFieldControl.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/textFieldControl.js': [
    ['static', './controls.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/textFieldControl.d.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};
const uiControlKeysLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/controlKeys.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/controlKeys.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/controlKeys.d.ts': [
    ['static', '../input/keyboardInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};
const uiRangeControlLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './rangeControl.js'],
    ['static', './rangeControl.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './rangeControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './rangeControl.js'],
    ['static', './rangeControl.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/rangeControl.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/rangeControl.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/rangeControl.d.ts': [
    ['static', '../input/pointerInputTypes.js'],
    ['static', '@egret/runtime']
  ]
};
// The screen stack: one more module of the UI entry, importing the runtime and the contracts' cancellation type.
const uiScreenStackLiteralClosure = {
  'packages/engine/src/ui/index.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './rangeControl.js'],
    ['static', './rangeControl.js'],
    ['static', './screenStack.js'],
    ['static', './screenStack.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.js': [
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './rangeControl.js'],
    ['static', './screenStack.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/dist/ui/index.d.ts': [
    ['static', './controlKeys.js'],
    ['static', './controlKeys.js'],
    ['static', './controls.js'],
    ['static', './controls.js'],
    ['static', './layers.js'],
    ['static', './layerTypes.js'],
    ['static', './rangeControl.js'],
    ['static', './rangeControl.js'],
    ['static', './screenStack.js'],
    ['static', './screenStack.js'],
    ['static', './scrollControl.js'],
    ['static', './scrollControl.js'],
    ['static', './stateControls.js'],
    ['static', './stateControls.js'],
    ['static', './textFieldControl.js'],
    ['static', './textFieldControl.js'],
    ['static', './theme.js'],
    ['static', './theme.js'],
    ['static', './types.js'],
    ['static', './uiRoot.js']
  ],
  'packages/engine/src/ui/screenStack.ts': [
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/ui/screenStack.js': [['static', '@egret/runtime']],
  'packages/engine/dist/ui/screenStack.d.ts': [['static', '@egret/contracts']]
};
// The paragraph barrel forwards the canvas provider and the provider choice; the choice imports both providers.
const paragraphCanvasLiteralClosure = {
  'packages/engine/web/paragraph.ts': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasParagraphProvider.js'],
    ['static', './paragraph/CanvasParagraphProvider.js'],
    ['static', './paragraph/ParagraphProviderChoice.js'],
    ['static', './paragraph/ParagraphProviderChoice.js']
  ],
  'packages/engine/dist/web/paragraph.js': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasParagraphProvider.js'],
    ['static', './paragraph/ParagraphProviderChoice.js']
  ],
  'packages/engine/dist/web/paragraph.d.ts': [
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitFontSetProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasKitParagraphProvider.js'],
    ['static', './paragraph/CanvasParagraphProvider.js'],
    ['static', './paragraph/CanvasParagraphProvider.js'],
    ['static', './paragraph/ParagraphProviderChoice.js'],
    ['static', './paragraph/ParagraphProviderChoice.js']
  ],
  'packages/engine/web/paragraph/CanvasParagraphProvider.ts': [
    ['static', '../text/browserTextWork.js'],
    ['static', '@egret/contracts'],
    ['static', '@egret/contracts'],
    ['static', '@egret/engine/paragraph'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/CanvasParagraphProvider.js': [
    ['static', '@egret/contracts'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts': [
    ['static', '../text/browserTextWork.js'],
    ['static', '@egret/engine/paragraph']
  ],
  'packages/engine/web/paragraph/ParagraphProviderChoice.ts': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', './CanvasParagraphProvider.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/ParagraphProviderChoice.js': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', './CanvasParagraphProvider.js'],
    ['static', '@egret/runtime']
  ],
  'packages/engine/dist/web/paragraph/ParagraphProviderChoice.d.ts': [
    ['static', './CanvasKitParagraphProvider.js'],
    ['static', './CanvasParagraphProvider.js']
  ]
};
const currentSceneLiteralClosure = {
  ...sceneLiteralClosure,
  ...m13SharedRenderingLiteralClosure,
  ...m14WebGL2LiteralClosure,
  ...m15ResourceRecoveryLiteralClosure,
  ...m12IncrementalRenderingLiteralClosure,
  ...m31UiLiteralClosure,
  ...m22SequenceLiteralClosure,
  ...m32ParagraphLiteralClosure,
  ...preparedSubtreeLiteralClosure,
  ...m34EffectLiteralClosure,
  ...fontResourceLiteralClosure,
  ...m34ThemeLiteralClosure,
  ...sequenceResetLiteralClosure,
  ...uiControlsLiteralClosure,
  ...nativeEditingLiteralClosure,
  ...uiLayerLiteralClosure,
  ...uiStateControlsLiteralClosure,
  ...uiScrollControlLiteralClosure,
  ...uiTextFieldLiteralClosure,
  ...uiControlKeysLiteralClosure,
  ...uiRangeControlLiteralClosure,
  ...uiScreenStackLiteralClosure,
  ...paragraphCanvasLiteralClosure
};
if (hasGLTiming)
  for (const file of ['packages/engine/web/webgl2.ts', 'packages/engine/dist/web/webgl2.d.ts']) {
    currentSceneLiteralClosure[file] = [
      ...currentSceneLiteralClosure[file],
      ['static', './webgl2/webgl2Types.js']
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
for (const file of ['packages/engine/web/webgl2/WebGL2Host.ts', 'packages/engine/dist/web/webgl2/WebGL2Host.js']) {
  currentSceneLiteralClosure[file] = [
    ...currentSceneLiteralClosure[file],
    ['static', './shared/sharedHostDeferred.js']
  ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Both shared Hosts keep their logical resource observations through one private module of types and counters.
function reviseClosureEdges(file, add, remove = []) {
  const edges = [...currentSceneLiteralClosure[file]];
  for (const target of remove) {
    const index = edges.findIndex(edge => edge[1] === target);
    if (index < 0) throw new Error('S3D1: revised closure edge missing: ' + file + ' ' + target);
    edges.splice(index, 1);
  }
  currentSceneLiteralClosure[file] = [...edges, ...add.map(target => ['static', target])].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b))
  );
}
// Keep historical UI closure snapshots intact; only the current facade gets this exact extra edge.
for (const file of [
  'packages/engine/src/ui/index.ts',
  'packages/engine/dist/ui/index.js',
  'packages/engine/dist/ui/index.d.ts'
])
  reviseClosureEdges(file, ['./gameViewRuntime.js']);
reviseClosureEdges(
  'packages/engine/web/webgl2/WebGL2Host.ts',
  ['../shared/sharedResourceDiagnostics.js', '../shared/sharedResourceDiagnostics.js'],
  ['../../rendering/sharedColor2D.js']
);
reviseClosureEdges(
  'packages/engine/web/webgpu/WebGPUHost.ts',
  ['../shared/sharedResourceDiagnostics.js', '../shared/sharedResourceDiagnostics.js'],
  ['../../rendering/sharedColor2D.js', '../shared/sharedRetentionLedger.js']
);
for (const file of ['packages/engine/dist/web/webgl2/WebGL2Host.js', 'packages/engine/dist/web/webgpu/WebGPUHost.js'])
  reviseClosureEdges(file, ['./shared/sharedResourceDiagnostics.js']);
for (const [file, targets] of Object.entries({
  'web/shared/sharedResourceDiagnostics.ts': [
    '../../rendering/sharedColor2D.js',
    './sharedDeviceSession.js',
    './sharedRetentionLedger.js'
  ],
  'dist/web/shared/sharedResourceDiagnostics.js': [],
  'dist/web/shared/sharedResourceDiagnostics.d.ts': [
    '../../rendering/sharedColor2D.js',
    './sharedDeviceSession.js',
    './sharedRetentionLedger.js'
  ]
}))
  currentSceneLiteralClosure['packages/engine/' + file] = targets.map(target => ['static', target]);
// Both Hosts read kept layers' placements and limits from one module; WebGL2 reaches it through its layer state.
reviseClosureEdges('packages/engine/web/webgpu/WebGPUHost.ts', [
  '../shared/sharedLayers2D.js',
  '../shared/sharedLayers2D.js'
]);
reviseClosureEdges('packages/engine/dist/web/webgpu/WebGPUHost.js', ['../shared/sharedLayers2D.js']);
reviseClosureEdges('packages/engine/web/webgl2/webgl2LayerState.ts', [
  '../shared/sharedLayers2D.js',
  '../shared/sharedLayers2D.js',
  '../shared/sharedLayers2D.js'
]);
for (const file of [
  'packages/engine/dist/web/webgl2/webgl2LayerState.js',
  'packages/engine/dist/web/webgl2/webgl2LayerState.d.ts'
])
  reviseClosureEdges(file, ['./shared/sharedLayers2D.js', './shared/sharedLayers2D.js']);
for (const [file, targets] of Object.entries({
  'web/shared/sharedLayers2D.ts': ['@egret/contracts'],
  'dist/web/shared/sharedLayers2D.js': [],
  'dist/web/shared/sharedLayers2D.d.ts': ['@egret/contracts']
}))
  currentSceneLiteralClosure['packages/engine/' + file] = targets.map(target => ['static', target]);
// Both Hosts keep the slots, pins and garbage of their kept layers in one ledger.
for (const file of ['packages/engine/web/webgpu/WebGPUHost.ts', 'packages/engine/web/webgl2/WebGL2Host.ts'])
  reviseClosureEdges(file, ['./shared/sharedLayerLedger2D.js', './shared/sharedLayerLedger2D.js']);
for (const file of ['packages/engine/dist/web/webgpu/WebGPUHost.js', 'packages/engine/dist/web/webgl2/WebGL2Host.js'])
  reviseClosureEdges(file, ['./shared/sharedLayerLedger2D.js']);
for (const file of [
  'web/shared/sharedLayerLedger2D.ts',
  'dist/web/shared/sharedLayerLedger2D.js',
  'dist/web/shared/sharedLayerLedger2D.d.ts'
])
  currentSceneLiteralClosure['packages/engine/' + file] = [['static', './shared/sharedHostDeferred.js']];
// Custom 2D shaders: the Host loads their templates and programs with the first frame that has one, and names the
// types of that module. Which copies of the screen a frame makes is planned by a module without native calls.
const screenReads = '../shared/sharedScreenReads2D.js',
  customShading = '../../rendering/sharedShading2D.js';
reviseClosureEdges('packages/engine/web/webgpu/WebGPUHost.ts', [
  './webgpuShader2D.js',
  screenReads,
  customShading,
  customShading
]);
reviseClosureEdges('packages/engine/dist/web/webgpu/WebGPUHost.js', [screenReads, customShading]);
// Both Hosts keep their page textures by one private module of rules and accounts, which imports nothing. Its rules
// take the place of the demand and the victims the WebGPU Host chose for itself.
const pageResidency = '../shared/sharedPageResidency2D.js';
for (const [file, add, remove] of [
  ['web/webgl2/WebGL2Host.ts', [pageResidency, pageResidency]],
  ['dist/web/webgl2/WebGL2Host.js', [pageResidency]],
  [
    'web/webgpu/WebGPUHost.ts',
    [pageResidency, pageResidency, '../shared/sharedSubmissionStorage2D.js', './webgpuImageResidency.js']
  ],
  ['dist/web/webgpu/WebGPUHost.js', [pageResidency, '../shared/sharedSubmissionStorage2D.js']],
  ['web/webgl2/sharedWebGL2Options.ts', [pageResidency]],
  ['dist/web/webgl2/sharedWebGL2Options.js', [pageResidency]],
  ['web/webgpu/sharedWebGPUOptions.ts', [pageResidency]],
  ['dist/web/webgpu/sharedWebGPUOptions.js', [pageResidency]],
  ['web/webgpu/webgpuImageResidency.ts', [], ['../shared/imageProjections2D.js']],
  ['dist/web/webgpu/webgpuImageResidency.d.ts', [], ['../shared/imageProjections2D.js']],
  ['web/shared/sharedSubmissionStorage2D.ts', ['./sharedPageResidency2D.js']],
  ['dist/web/shared/sharedSubmissionStorage2D.d.ts', ['./sharedPageResidency2D.js']],
  ['dist/web/shared/prepareSharedSubmission2D.d.ts', ['./sharedSubmissionStorage2D.js']]
])
  reviseClosureEdges('packages/engine/' + file, add, remove);
for (const file of ['web', 'dist/web'].flatMap(root =>
  (root === 'web' ? ['.ts'] : ['.js', '.d.ts']).map(end => root + '/shared/sharedPageResidency2D' + end)
))
  currentSceneLiteralClosure['packages/engine/' + file] = [];
// Both Hosts hear of memory pressure through one private module, which imports nothing.
const memoryPressure = '../shared/memoryPressure.js';
for (const [file, count] of [
  ['web/webgl2/WebGL2Host.ts', 2],
  ['dist/web/webgl2/WebGL2Host.js', 1],
  ['web/webgpu/WebGPUHost.ts', 2],
  ['dist/web/webgpu/WebGPUHost.js', 1]
])
  reviseClosureEdges('packages/engine/' + file, Array(count).fill(memoryPressure));
for (const file of [
  'web/shared/memoryPressure.ts',
  'dist/web/shared/memoryPressure.js',
  'dist/web/shared/memoryPressure.d.ts'
])
  currentSceneLiteralClosure['packages/engine/' + file] = [];
// Custom 2D shaders on WebGL2: the Host loads their programs and templates with the first frame that has one, and names
// the types of that module.
const customShading2D = '../../rendering/sharedShading2D.js',
  preparedFrame2D = '../../rendering/prepareSharedDraws2D.js';
reviseClosureEdges('packages/engine/web/webgl2/WebGL2Host.ts', [
  './webgl2Shading.js',
  preparedFrame2D,
  customShading2D,
  customShading2D
]);
reviseClosureEdges('packages/engine/dist/web/webgl2/WebGL2Host.js', [customShading2D]);
// Browser selection and the Host check the same 2D device limits before starting a pipeline.
for (const name of ['web/webgpu/WebGPUHost.ts', 'dist/web/webgpu/WebGPUHost.js'])
  reviseClosureEdges('packages/engine/' + name, ['../shared/webgpuLimits.js']);
currentSceneLiteralClosure['packages/engine/web/shared/webgpuLimits.ts'] = [
  ['static', '../../rendering/packSharedDraws2D.js']
];
currentSceneLiteralClosure['packages/engine/dist/web/shared/webgpuLimits.js'] = [];
currentSceneLiteralClosure['packages/engine/dist/web/shared/webgpuLimits.d.ts'] = [];
// Both Hosts keep the sizes of their effect targets between frames, and the preparation carries them.
for (const file of [
  'web/webgl2/WebGL2Host.ts',
  'dist/web/webgl2/WebGL2Host.js',
  'web/webgpu/WebGPUHost.ts',
  'dist/web/webgpu/WebGPUHost.js'
])
  reviseClosureEdges('packages/engine/' + file, ['../../rendering/sharedEffects2D.js']);
// Both Hosts upload images between frames through one private module, which converts them as a frame would.
const pagePreparation = '../shared/pagePreparation2D.js';
for (const [file, count] of [
  ['web/webgl2/WebGL2Host.ts', 2],
  ['dist/web/webgl2/WebGL2Host.js', 1],
  ['web/webgl2/webgl2Types.ts', 1],
  ['dist/web/webgl2/webgl2Types.d.ts', 1],
  ['web/webgpu/WebGPUHost.ts', 2],
  ['dist/web/webgpu/WebGPUHost.js', 1],
  ['dist/web/webgpu/WebGPUHost.d.ts', 1]
])
  reviseClosureEdges('packages/engine/' + file, Array(count).fill(pagePreparation));
for (const [file, count] of [
  ['web/shared/pagePreparation2D.ts', 2],
  ['dist/web/shared/pagePreparation2D.js', 1],
  ['dist/web/shared/pagePreparation2D.d.ts', 1]
])
  currentSceneLiteralClosure['packages/engine/' + file] = [
    ...Array(count).fill(['static', '@egret/contracts']),
    ...(file.endsWith('.d.ts') ? [] : [['static', '../../rendering/sharedColor2D.js']]),
    ...(file.endsWith('.js') ? [] : [['static', './sharedPageResidency2D.js']])
  ];
// A Host-owned fully visible quad is encoded by one shared renderer helper. Its return type edge erases in JS.
for (const name of [
  'rendering/prepareSharedDraws2D.ts',
  'dist/rendering/prepareSharedDraws2D.js',
  'dist/rendering/prepareSharedDraws2D.d.ts'
]) {
  const file = 'packages/engine/' + name;
  currentSceneLiteralClosure[file] = [
    ...currentSceneLiteralClosure[file],
    ['static', './sharedContainedQuad2D.js']
  ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
for (const [name, targets] of Object.entries({
  'rendering/sharedContainedQuad2D.ts': ['./prepareSharedDraws2D.js'],
  'dist/rendering/sharedContainedQuad2D.js': [],
  'dist/rendering/sharedContainedQuad2D.d.ts': ['./prepareSharedDraws2D.js'],
  'rendering/sharedPreparationRetention2D.ts': [
    '@egret/contracts',
    './prepareRectangles2D.js',
    './prepareSharedDraws2D.js',
    './prepareSharedDraws2D.js',
    './packSharedDraws2D.js'
  ],
  'dist/rendering/sharedPreparationRetention2D.js': ['./prepareSharedDraws2D.js'],
  'dist/rendering/sharedPreparationRetention2D.d.ts': [
    '@egret/contracts',
    './prepareRectangles2D.js',
    './prepareSharedDraws2D.js',
    './packSharedDraws2D.js'
  ]
}))
  currentSceneLiteralClosure['packages/engine/' + name] = glEdges(targets);
// Shared colour and effects read the one written sRGB byte table from the contracts, not a copy of their own.
for (const name of [
  'rendering/sharedColor2D.ts',
  'dist/rendering/sharedColor2D.js',
  'rendering/sharedEffects2D.ts',
  'dist/rendering/sharedEffects2D.js'
]) {
  const file = 'packages/engine/' + name,
    edges = [...currentSceneLiteralClosure[file]];
  const index = edges.findIndex(edge => edge[1] === './srgbBytes.js');
  if (index < 0) throw new Error('S3D1: revised closure edge missing: ' + file + ' ./srgbBytes.js');
  edges[index] = ['static', '@egret/contracts'];
  currentSceneLiteralClosure[file] = edges.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Both geometry factories admit their arrays through one private contracts module, which imports nothing.
for (const file of ['packages/contracts/src/SharedGeometry2D.ts', 'packages/contracts/dist/SharedGeometry2D.js'])
  currentSceneLiteralClosure[file] = [...currentSceneLiteralClosure[file], ['static', './geometryAdmission2D.js']].sort(
    (a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))
  );
for (const file of ['src/geometryAdmission2D.ts', 'dist/geometryAdmission2D.js', 'dist/geometryAdmission2D.d.ts'])
  currentSceneLiteralClosure['packages/contracts/' + file] = [];
// The part custom shaders take of preparing and packing a frame. It reads the contracts alone.
for (const [name, count] of Object.entries({
  'rendering/prepareSharedDraws2D.ts': 2,
  'dist/rendering/prepareSharedDraws2D.js': 1,
  'dist/rendering/prepareSharedDraws2D.d.ts': 2,
  'rendering/packSharedDraws2D.ts': 1,
  'dist/rendering/packSharedDraws2D.d.ts': 1,
  'rendering/sharedEffects2D.ts': 1,
  'dist/rendering/sharedEffects2D.d.ts': 1
})) {
  const file = 'packages/engine/' + name;
  currentSceneLiteralClosure[file] = [
    ...currentSceneLiteralClosure[file],
    ...Array.from({ length: count }, () => ['static', './sharedShading2D.js'])
  ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
for (const [name, targets] of Object.entries({
  'rendering/sharedShading2D.ts': ['@egret/contracts'],
  'dist/rendering/sharedShading2D.js': [],
  'dist/rendering/sharedShading2D.d.ts': ['@egret/contracts']
}))
  currentSceneLiteralClosure['packages/engine/' + name] = glEdges(targets);

export {
  currentSceneLiteralClosure,
  m15ResourceRecoveryLiteralClosure,
  m22SequenceLiteralClosure,
  sequenceResetLiteralClosure
};
