// SPDX-License-Identifier: Apache-2.0
// Which names each file imports from another package entry, clause by clause: the M15 metadata port and its browser
// bridge, the M3.2 paragraph protocol, M3.3 native editing, and the entries built on them (WeChat text input, gestures,
// Play views).

// M15: exact named metadata port and one private browser bridge. No deep-path wildcard.
const m15DeepClauses = {
  'packages/engine/web/world3d/markers3D.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createActionControl', 'createControlKeys'],
      'target': '@egret/engine/ui'
    },
    { 'operation': 'import', 'kind': 'type', 'members': ['ActionControl', 'ControlKeys'], 'target': '@egret/engine/ui' }
  ],
  'packages/engine/dist/web/world3d/markers3D.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createActionControl', 'createControlKeys'],
      'target': '@egret/engine/ui'
    }
  ],
  'packages/engine/web/play/BrowserPlay.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['Bitmap', 'Sprite', 'animate', 'createSharedMaterial2D'],
      'target': '@egret/engine'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['DisplayObject', 'Engine', 'Graphics', 'Motion', 'Scope'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/play/BrowserPlay.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['Bitmap', 'Sprite', 'animate', 'createSharedMaterial2D'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/play/BrowserPlay.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['DisplayObject', 'Engine', 'Graphics', 'Motion', 'Scope'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/web/play/playWidgets.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playWidgets.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playWidgets.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/play/playText.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' },
    { 'operation': 'import', 'kind': 'type', 'members': ['DisplayObject', 'Scope'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playText.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playText.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' },
    { 'operation': 'import', 'kind': 'type', 'members': ['DisplayObject', 'Scope'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/play/playAudio.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['Scope'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playAudio.js': [],
  'packages/engine/dist/web/play/playAudio.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['Scope'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/play/playOverlap.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['DisplayObject', 'Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playOverlap.js': [],
  'packages/engine/dist/web/play/playOverlap.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['DisplayObject', 'Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/play/playTouch.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playTouch.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/play/playTouch.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/world3d/app3D.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['createEngine'], 'target': '@egret/engine' },
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/world3d/app3D.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['createEngine'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/world3d/app3D.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/game/BrowserGame.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createEngineForProfile', 'SHARED_FRAME_PROFILE_2D'],
      'target': '@egret/engine'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'AssetLease',
        'CompressedImageFormat2D',
        'DisplayObject',
        'DiagnosticHandler',
        'Engine',
        'Scope',
        'Stage',
        'SharedFrameOptions2D',
        'SharedRenderFrame2D',
        'Texture',
        'WritableTexture'
      ],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/BrowserGame.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createEngineForProfile', 'SHARED_FRAME_PROFILE_2D'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/BrowserGame.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'AssetLease',
        'CompressedImageFormat2D',
        'DisplayObject',
        'DiagnosticHandler',
        'Engine',
        'Scope',
        'Stage',
        'SharedFrameOptions2D',
        'SharedRenderFrame2D',
        'Texture',
        'WritableTexture'
      ],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/web/game/BrowserGameTextures.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'createAssetRef',
        'createAssetType',
        'createImageData2D',
        'createTexture',
        'createWritableTexture',
        'isTexture'
      ],
      'target': '@egret/engine'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AssetLease', 'DisplayObject', 'Engine', 'Scope', 'Texture', 'WritableTexture'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/BrowserGameTextures.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'createAssetRef',
        'createAssetType',
        'createImageData2D',
        'createTexture',
        'createWritableTexture',
        'isTexture'
      ],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/BrowserGameTextures.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AssetLease', 'DisplayObject', 'Engine', 'Scope', 'Texture', 'WritableTexture'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/web/game/browserGameFrameUsage.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['SharedRenderFrame2D'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/game/browserGameFrameUsage.js': [],
  'packages/engine/dist/web/game/browserGameFrameUsage.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['SharedRenderFrame2D'], 'target': '@egret/engine' }
  ],
  'packages/engine/web/game/browserGameLabels.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'Bitmap',
        'copyImageData2DPixels',
        'createAssetRef',
        'createAssetType',
        'createImageData2D',
        'createTexture',
        'isTexture',
        'Sprite'
      ],
      'target': '@egret/engine'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AssetLease', 'DisplayObject', 'Engine', 'Scope', 'Texture'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/browserGameLabels.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'Bitmap',
        'copyImageData2DPixels',
        'createAssetRef',
        'createAssetType',
        'createImageData2D',
        'createTexture',
        'isTexture',
        'Sprite'
      ],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/dist/web/game/browserGameLabels.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['Sprite'], 'target': '@egret/engine' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AssetLease', 'Engine', 'Scope', 'Texture'],
      'target': '@egret/engine'
    }
  ],
  'packages/engine/web/game/BrowserStatsPanel.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['SharedRenderFrame2D'], 'target': '@egret/engine' }
  ],
  'packages/engine/dist/web/game/BrowserStatsPanel.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['SharedRenderFrame2D'], 'target': '@egret/engine' }
  ],
  'packages/engine/src/content/fontContentLoader.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest', 'inspectFontArtifact'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/content/fontContentLoader.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest', 'inspectFontArtifact'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/content/fontContentLoader.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/web/resources/ManifestFontContentLoader.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' },
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createFontContentLoader'],
      'target': '@egret/engine/resources'
    },
    { 'operation': 'import', 'kind': 'type', 'members': ['FontContentLoader'], 'target': '@egret/engine/resources' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/web/resources/ManifestFontContentLoader.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createFontContentLoader'],
      'target': '@egret/engine/resources'
    }
  ],
  'packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' },
    { 'operation': 'import', 'kind': 'type', 'members': ['FontContentLoader'], 'target': '@egret/engine/resources' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/web/paragraph/CanvasKitFontSetProvider.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['FontContentLoader', 'FontContentGroup'],
      'target': '@egret/engine/resources'
    }
  ],
  'packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['FontContentLoader'], 'target': '@egret/engine/resources' }
  ],
  // M2.1: bounded content assembly and public, explicit browser composition only.
  'packages/engine/src/content/contentLoader.ts': [
    {
      operation: 'import',
      kind: 'value',
      members: ['isAdmittedResourceManifest'],
      target: '@egret/contracts/resources'
    },
    {
      operation: 'import',
      kind: 'type',
      members: ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      target: '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/content/contentLoader.js': [
    {
      operation: 'import',
      kind: 'value',
      members: ['isAdmittedResourceManifest'],
      target: '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/content/contentLoader.d.ts': [
    { operation: 'import', kind: 'type', members: ['AdmittedResourceManifest'], target: '@egret/contracts/resources' }
  ],
  'packages/engine/src/internal/contentFactoryState.ts': [
    { operation: 'import', kind: 'type', members: ['AdmittedResourceManifest'], target: '@egret/contracts/resources' }
  ],
  'packages/engine/dist/internal/contentFactoryState.d.ts': [
    { operation: 'import', kind: 'type', members: ['AdmittedResourceManifest'], target: '@egret/contracts/resources' }
  ],
  'packages/engine/web/resources.ts': [
    { operation: 'import', kind: 'type', members: ['Engine'], target: '@egret/engine' },
    { operation: 'import', kind: 'value', members: ['createContentLoader'], target: '@egret/engine/resources' },
    {
      operation: 'import',
      kind: 'type',
      members: ['ContentGroup', 'ContentLoader', 'ManifestGroupOptions'],
      target: '@egret/engine/resources'
    },
    { operation: 'import', kind: 'type', members: ['AdmittedResourceManifest'], target: '@egret/contracts/resources' }
  ],
  'packages/engine/dist/web/resources.js': [
    { operation: 'import', kind: 'value', members: ['createContentLoader'], target: '@egret/engine/resources' }
  ],
  'packages/engine/dist/web/resources.d.ts': [
    { operation: 'import', kind: 'type', members: ['Engine'], target: '@egret/engine' },
    { operation: 'import', kind: 'type', members: ['ContentLoader'], target: '@egret/engine/resources' },
    { operation: 'import', kind: 'type', members: ['AdmittedResourceManifest'], target: '@egret/contracts/resources' }
  ],
  // M3.2: ordinary UI content keeps exact numeric runtime imports.
  'packages/engine/src/ui/virtualList.ts': [
    { operation: 'import', kind: 'type', members: ['UiHeightView'], target: '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/virtualList.d.ts': [
    { operation: 'import', kind: 'type', members: ['UiHeightView'], target: '@egret/runtime/ui' }
  ],
  'packages/engine/src/ui/leafContent.ts': [
    { operation: 'import', kind: 'value', members: ['captureUiLayout'], target: '@egret/runtime/ui' },
    {
      operation: 'import',
      kind: 'type',
      members: ['UiLayoutNode', 'UiLayoutTree', 'UiMeasurement'],
      target: '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/leafContent.js': [
    { operation: 'import', kind: 'value', members: ['captureUiLayout'], target: '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/leafContent.d.ts': [
    { operation: 'import', kind: 'type', members: ['UiLayoutNode', 'UiLayoutTree'], target: '@egret/runtime/ui' }
  ],
  // M3.4: explicit pure theme numeric imports; no resource or host authority.
  'packages/engine/src/ui/theme.ts': [
    { operation: 'import', kind: 'value', members: ['captureUiLayout'], target: '@egret/runtime/ui' },
    { operation: 'import', kind: 'type', members: ['UiLayoutTree', 'UiLayoutNode'], target: '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/theme.js': [
    { operation: 'import', kind: 'value', members: ['captureUiLayout'], target: '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/theme.d.ts': [
    { operation: 'import', kind: 'type', members: ['UiLayoutTree'], target: '@egret/runtime/ui' }
  ],
  // M3.1: exact optional UI value and erased assembly clauses only.
  'packages/engine/src/internal/uiFactoryState.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['createUiDisplayOperations', 'UiDisplayOperations'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/internal/uiFactoryState.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['createUiDisplayOperations', 'UiDisplayOperations'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/types.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiLayoutNode', 'UiDirtyKind', 'UiLayoutBox'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/types.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiLayoutNode', 'UiDirtyKind', 'UiLayoutBox'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRoot.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['captureUiLayout', 'planUiLayout', 'createUiDisplayOperations'],
      'target': '@egret/runtime/ui'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiHeightIndex', 'UiLayoutTree', 'UiLayoutPlan'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/uiRoot.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['captureUiLayout', 'planUiLayout', 'createUiDisplayOperations'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRootModel.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['captureUiLayout'], 'target': '@egret/runtime/ui' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiHeightIndex', 'UiLayoutTree', 'UiLayoutNode', 'UiLayoutPlan', 'UiLayoutBox'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/uiRootModel.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['captureUiLayout'], 'target': '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/uiRootModel.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiHeightIndex', 'UiLayoutTree', 'UiLayoutNode', 'UiLayoutPlan', 'UiLayoutBox'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRootDisplay.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiDisplayUpdate', 'UiHeightIndex', 'UiLayoutTree'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/uiRootDisplay.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiDisplayUpdate', 'UiHeightIndex', 'UiLayoutTree'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRootBindings.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiHeightIndex'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/uiRootBindings.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiHeightIndex'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRootPreparation.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['UiHeightIndex'], 'target': '@egret/runtime/ui' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiLayoutNode', 'UiLayoutPlan', 'UiLayoutTree', 'planUiLayout'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/dist/ui/uiRootPreparation.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['UiHeightIndex'], 'target': '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/uiRootPreparation.d.ts': [
    { 'operation': 'import', 'kind': 'value', 'members': ['UiHeightIndex'], 'target': '@egret/runtime/ui' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiDisplayOperations', 'UiLayoutPlan', 'UiLayoutTree', 'planUiLayout'],
      'target': '@egret/runtime/ui'
    }
  ],
  'packages/engine/src/ui/uiRootCommit.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['UiDisplayOperations'], 'target': '@egret/runtime/ui' }
  ],
  'packages/engine/dist/ui/uiRootCommit.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['UiDisplayOperations'], 'target': '@egret/runtime/ui' }
  ],
  // M2.1: exact optional content adapter clauses; no general deep-import allowance.
  'packages/project/src/resources/content.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'AdmittedResourceManifest',
        'ResourceBuildPlanDescription',
        'ResourceBuildSourceEntry',
        'ResourceManifestResult'
      ],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['buildResourceManifest', 'evaluateResourceBuildKeys', 'validateResourceBuildPlanDescription'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/dist/resources/content.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['buildResourceManifest', 'evaluateResourceBuildKeys', 'validateResourceBuildPlanDescription'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/dist/resources/content.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceBuildPlanDescription'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/core/Engine.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/assets/manifestAssetGroup.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/assets/manifestResourceState.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/assets/manifestResourceState.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/dist/web/resources/ManifestByteSource.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    },
    { 'operation': 'import', 'kind': 'type', 'members': ['ManifestBinding'], 'target': '#egret-manifest-resources' }
  ],
  'packages/engine/dist/web/resources/ManifestByteSource.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['requireManifestBinding', 'requireManifestAssetRef'],
      'target': '#egret-manifest-resources'
    }
  ],
  'packages/engine/src/core/Engine.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/src/assets/manifestAssetGroup.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/src/assets/manifestResourceState.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/engine/web/resources/ManifestByteSource.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['isAdmittedResourceManifest'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceManifestEntry'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['requireManifestBinding', 'requireManifestAssetRef'],
      'target': '#egret-manifest-resources'
    },
    { 'operation': 'import', 'kind': 'type', 'members': ['ManifestBinding'], 'target': '#egret-manifest-resources' }
  ],
  'packages/project/dist/resources/index.d.ts': [
    {
      'operation': 'export',
      'kind': 'type',
      'members': ['ResourceBuildPlanDescription'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'export',
      'kind': 'type',
      'members': [
        'ResourceBuildDescription',
        'ResourceBuildEntry',
        'ResourceManifestEntry',
        'AdmittedResourceManifest'
      ],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/dist/resources/manifest.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['AdmittedResourceManifest', 'ResourceBuildDescription'],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/dist/resources/manifest.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'admitResourceManifest',
        'serializeResourceManifest as encodeManifest',
        'validateResourceBuildDescription'
      ],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/src/resources/index.ts': [
    {
      'operation': 'export',
      'kind': 'type',
      'members': ['ResourceBuildPlanDescription'],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'export',
      'kind': 'type',
      'members': [
        'ResourceBuildDescription',
        'ResourceBuildEntry',
        'ResourceManifestEntry',
        'AdmittedResourceManifest'
      ],
      'target': '@egret/contracts/resources'
    }
  ],
  'packages/project/src/resources/manifest.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'AdmittedResourceManifest',
        'ResourceBuildDescription',
        'ResourceBuildEntry',
        'ResourceManifestResult'
      ],
      'target': '@egret/contracts/resources'
    },
    {
      'operation': 'import',
      'kind': 'value',
      'members': [
        'admitResourceManifest',
        'serializeResourceManifest as encodeManifest',
        'validateResourceBuildDescription'
      ],
      'target': '@egret/contracts/resources'
    }
  ]
};
Object.assign(
  m15DeepClauses,
  Object.fromEntries(
    ['packages/engine/web/game/browserGameParagraph.ts', 'packages/engine/dist/web/game/browserGameParagraph.d.ts'].map(
      file => [file, [{ operation: 'import', kind: 'type', members: ['Engine'], target: '@egret/engine' }]]
    )
  )
);
const m15ClauseKey = row => JSON.stringify([row.operation, row.kind, row.target, [...row.members].sort()]);
// M3.2: exact optional protocol clauses; no same-package value/deep-import wildcard.
const m32ParagraphDeepClauses = {
  'packages/engine/web/paragraph/CanvasKitFontSetProvider.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphProvider', 'ParagraphRequest'],
      'target': '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['ParagraphProvider'], 'target': '@egret/engine/paragraph' }
  ],
  'packages/engine/web/paragraph/canvasKitParagraphGeometry.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'ParagraphMetrics',
        'ParagraphRequest',
        'ParagraphTextCluster',
        'ParagraphTextGeometryData',
        'ParagraphTextLine'
      ],
      'target': '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphMetrics', 'ParagraphRequest', 'ParagraphTextGeometryData'],
      'target': '@egret/engine/paragraph'
    }
  ],
  'packages/engine/src/paragraph.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['Paragraph', 'ParagraphCache'],
      'target': '@egret/runtime/paragraph'
    },
    {
      'operation': 'export',
      'kind': 'value',
      'members': ['createParagraphCache', 'TextEvent'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/dist/paragraph.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['Paragraph', 'ParagraphCache'],
      'target': '@egret/runtime/paragraph'
    },
    {
      'operation': 'export',
      'kind': 'value',
      'members': ['createParagraphCache', 'TextEvent'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/dist/paragraph.js': [
    {
      'operation': 'export',
      'kind': 'value',
      'members': ['createParagraphCache', 'TextEvent'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/web/paragraph/CanvasKitParagraphProvider.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphProvider', 'ParagraphRaster', 'ParagraphRequest'],
      'target': '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphProvider'],
      'target': '@egret/engine/paragraph'
    }
  ]
};
// M3.3: exact optional native-edit clauses; no new package or private wildcard.
const nativeEditingDeepClauses = {
  'packages/engine/src/ui/textEditor.ts': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createTextEditState'],
      'target': '@egret/runtime/ui/editing'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['TextEditState', 'TextEditSession', 'TextEditSample', 'TextEditSelection', 'TextEditResult'],
      'target': '@egret/runtime/ui/editing'
    }
  ],
  'packages/engine/dist/ui/textEditor.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['createTextEditState'],
      'target': '@egret/runtime/ui/editing'
    }
  ],
  'packages/engine/dist/ui/textEditor.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['TextEditState', 'TextEditSession', 'TextEditSample', 'TextEditResult'],
      'target': '@egret/runtime/ui/editing'
    }
  ],
  'packages/engine/src/ui/textEditorTypes.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['TextEditSelection', 'TextEditSnapshot'],
      'target': '@egret/runtime/ui/editing'
    },
    { 'operation': 'export', 'kind': 'type', 'members': ['TextEditSelection'], 'target': '@egret/runtime/ui/editing' }
  ],
  'packages/engine/dist/ui/textEditorTypes.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['TextEditSelection', 'TextEditSnapshot'],
      'target': '@egret/runtime/ui/editing'
    },
    { 'operation': 'export', 'kind': 'type', 'members': ['TextEditSelection'], 'target': '@egret/runtime/ui/editing' }
  ],
  'packages/engine/web/text/BrowserTextEditor.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['KeyboardInput'], 'target': '@egret/engine/web/keyboard' },
    { 'operation': 'import', 'kind': 'type', 'members': ['UiRoot'], 'target': '@egret/engine/ui' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiTextEditor', 'UiTextEditorTarget', 'TextEditSelection'],
      'target': '@egret/engine/ui/editing'
    },
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['bindTextEditorHost', 'requireEditorEngine'],
      'target': '#egret-text-editor'
    },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['TextEditorHostPort', 'EditorPresentation'],
      'target': '#egret-text-editor'
    }
  ],
  'packages/engine/dist/web/text/BrowserTextEditor.js': [
    {
      'operation': 'import',
      'kind': 'value',
      'members': ['bindTextEditorHost', 'requireEditorEngine'],
      'target': '#egret-text-editor'
    }
  ],
  'packages/engine/dist/web/text/BrowserTextEditor.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['KeyboardInput'], 'target': '@egret/engine/web/keyboard' },
    { 'operation': 'import', 'kind': 'type', 'members': ['UiRoot'], 'target': '@egret/engine/ui' },
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['UiTextEditor', 'UiTextEditorTarget'],
      'target': '@egret/engine/ui/editing'
    }
  ],
  'packages/engine/web/paragraph/editorFonts.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['FontContentLoader', 'FontContentGroup'],
      'target': '@egret/engine/resources'
    },
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' },
    { 'operation': 'import', 'kind': 'value', 'members': ['requireEditorEngine'], 'target': '#egret-text-editor' }
  ],
  'packages/engine/dist/web/paragraph/editorFonts.js': [
    { 'operation': 'import', 'kind': 'value', 'members': ['requireEditorEngine'], 'target': '#egret-text-editor' }
  ],
  'packages/engine/dist/web/paragraph/editorFonts.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['FontContentLoader'], 'target': '@egret/engine/resources' },
    { 'operation': 'import', 'kind': 'type', 'members': ['Engine'], 'target': '@egret/engine' }
  ]
};
for (const [file, clauses] of Object.entries(nativeEditingDeepClauses))
  m15DeepClauses[file] = [...(m15DeepClauses[file] ?? []), ...clauses];
// Text input through WeChat's keyboard gives the object of the browser text input: its types alone.
Object.assign(m15DeepClauses, {
  'packages/engine/web/text/WechatKeyboardTextInput.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'BrowserTextInput',
        'BrowserTextInputEnterHint',
        'BrowserTextInputRectangle',
        'BrowserTextInputRequest',
        'BrowserTextInputSnapshot'
      ],
      'target': '@egret/engine/web/text-input'
    }
  ],
  'packages/engine/dist/web/text/WechatKeyboardTextInput.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['BrowserTextInput'], 'target': '@egret/engine/web/text-input' }
  ]
});
// Gestures reuse the timer and the one shared drag/drop owner from the Engine root.
Object.assign(m15DeepClauses, {
  'packages/engine/web/gestures.ts': [
    { operation: 'import', kind: 'value', members: ['after', 'gameDragRuntime'], target: '@egret/engine' },
    { operation: 'import', kind: 'type', members: ['Delayed', 'Engine'], target: '@egret/engine' },
    {
      operation: 'export',
      kind: 'type',
      members: ['DropTarget', 'DragSource', 'DragAndDropOptions', 'DragAndDrop'],
      target: '@egret/engine'
    }
  ],
  'packages/engine/dist/web/gestures.js': [
    { operation: 'import', kind: 'value', members: ['after', 'gameDragRuntime'], target: '@egret/engine' }
  ],
  'packages/engine/dist/web/gestures.d.ts': [
    { operation: 'import', kind: 'value', members: ['gameDragRuntime'], target: '@egret/engine' },
    { operation: 'import', kind: 'type', members: ['Engine'], target: '@egret/engine' },
    {
      operation: 'export',
      kind: 'type',
      members: ['DropTarget', 'DragSource', 'DragAndDropOptions', 'DragAndDrop'],
      target: '@egret/engine'
    }
  ]
});
for (const [file, clauses] of Object.entries({
  'packages/engine/src/ui/textEditor.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['Paragraph', 'ParagraphTextGeometry'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/dist/ui/textEditor.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphTextGeometry'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/src/ui/textEditorTypes.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphCache', 'ParagraphTextGeometry'],
      'target': '@egret/runtime/paragraph'
    }
  ],
  'packages/engine/dist/ui/textEditorTypes.d.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': ['ParagraphCache', 'ParagraphTextGeometry'],
      'target': '@egret/runtime/paragraph'
    }
  ]
}))
  m32ParagraphDeepClauses[file] = [...(m32ParagraphDeepClauses[file] ?? []), ...clauses];
// Rich Play views opt into paragraph layout. The plain view remains a cold import.
// The canvas paragraph provider takes the provider protocol's types, as the CanvasKit provider does.
Object.assign(m32ParagraphDeepClauses, {
  'packages/engine/web/paragraph/CanvasParagraphProvider.ts': [
    {
      'operation': 'import',
      'kind': 'type',
      'members': [
        'ParagraphLine',
        'ParagraphProvider',
        'ParagraphRaster',
        'ParagraphRequest',
        'ParagraphTextCluster',
        'ParagraphTextLine'
      ],
      'target': '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts': [
    { 'operation': 'import', 'kind': 'type', 'members': ['ParagraphProvider'], 'target': '@egret/engine/paragraph' }
  ]
});
Object.assign(m32ParagraphDeepClauses, {
  ...Object.fromEntries(
    ['web/play/playViewParagraph.ts', 'dist/web/play/playViewParagraph.js', 'dist/web/play/playViewParagraph.d.ts'].map(
      file => [
        'packages/engine/' + file,
        [{ operation: 'export', kind: 'value', members: ['createParagraph'], target: '@egret/engine/paragraph' }]
      ]
    )
  )
});
Object.assign(m32ParagraphDeepClauses, {
  'packages/engine/web/game/browserGameParagraph.ts': [
    {
      operation: 'import',
      kind: 'value',
      members: ['createParagraph', 'createParagraphCache'],
      target: '@egret/engine/paragraph'
    },
    {
      operation: 'import',
      kind: 'type',
      members: ['Paragraph', 'ParagraphMetrics', 'ParagraphRequestInput', 'ParagraphTextAlign', 'TextShadow'],
      target: '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/game/browserGameParagraph.js': [
    {
      operation: 'import',
      kind: 'value',
      members: ['createParagraph', 'createParagraphCache'],
      target: '@egret/engine/paragraph'
    }
  ],
  'packages/engine/dist/web/game/browserGameParagraph.d.ts': [
    {
      operation: 'import',
      kind: 'type',
      members: ['Paragraph', 'ParagraphMetrics', 'ParagraphTextAlign', 'TextShadow'],
      target: '@egret/engine/paragraph'
    }
  ]
});

// Existing raw browser import maps know this single UI entry. The portable
// view adapters may import only its grouped compatibility seam.
for (const stem of [
  'view',
  'play/playView',
  'play/playConfirm',
  'play/playActivation',
  'play/playViewScroll',
  'play/viewParts',
  'screen/screenClipGeometry'
]) {
  for (const relative of ['web/' + stem + '.ts', 'dist/web/' + stem + '.js'])
    m15DeepClauses['packages/engine/' + relative] = [
      { operation: 'import', kind: 'value', members: ['gameViewRuntime'], target: '@egret/engine/ui' }
    ];
}
// The old browser confirmation submodule preserves exact inferred function types through the same existing UI alias.
m15DeepClauses['packages/engine/dist/web/play/playConfirm.d.ts'] = [
  { operation: 'import', kind: 'value', members: ['gameViewRuntime'], target: '@egret/engine/ui' }
];
// The public entries that the modules of web/skin/ are built on; ./skin.mjs checks what else they use.
const skinEntries = [
  '@egret/runtime',
  '@egret/engine',
  '@egret/engine/ui',
  '@egret/engine/input',
  '@egret/engine/input/hover',
  '@egret/engine/bitmapfont'
];
export { m15ClauseKey, m15DeepClauses, m32ParagraphDeepClauses, nativeEditingDeepClauses, skinEntries };
