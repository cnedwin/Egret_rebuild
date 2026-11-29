import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const expected = {
  contracts: [],
  runtime: ["@egret/contracts"],
  engine: ["@egret/contracts", "@egret/runtime"],
  project: ["@egret/contracts"],
};
// ENTRY_POINTS_BEGIN
// The one list of the public entries of the runtime and engine packages: each maps to ./dist/<file>.d.ts and
// ./dist/<file>.js. A new entry is one line here and its mapping in package.json; an entry in package.json that is
// not here is refused. The boundary tests build their synthetic packages from this list, so it is plain JSON.
const ENTRY_POINTS = {
  "runtime": {
    ".": "index",
    "./text": "text/index",
    "./input": "input/index",
    "./ui": "ui/index",
    "./paragraph": "paragraph/index",
    "./ui/editing": "ui/editing"
  },
  "engine": {
    ".": "index",
    "./webgpu": "web/webgpu",
    "./text": "text",
    "./layout": "layout",
    "./web/input": "web/input",
    "./web/image": "web/image",
    "./web/text": "web/text",
    "./webgl2": "web/webgl2",
    "./world3d": "rendering/world3d/index",
    "./webgl2/world3d": "web/world3d/index",
    "./webgpu/world3d": "web/world3d/webgpu",
    "./resources": "resources",
    "./web/resources": "web/resources",
    "./input": "input",
    "./web/gestures": "web/gestures",
    "./web/view": "web/view",
    "./web/pointer": "web/pointer",
    "./ui": "ui/index",
    "./animation": "animation/index",
    "./paragraph": "paragraph",
    "./web/paragraph": "web/paragraph",
    "./web/keyboard": "web/keyboard",
    "./web/text-input": "web/textInput",
    "./web/wechat-text-input": "web/wechatTextInput",
    "./ui/editing": "ui/editing",
    "./web/editing": "web/editing",
    "./input/hover": "hover",
    "./web/hover": "web/hover",
    "./input/gamepad": "gamepad",
    "./web/gamepad": "web/gamepad",
    "./camera": "camera",
    "./tilemap": "tilemap",
    "./particles": "particles",
    "./physics2d": "physics2d",
    "./bitmapfont": "bitmapfont",
    "./video": "video",
    "./web/video": "web/video",
    "./web/loop": "web/loop",
    "./web/screen": "web/screen",
    "./kit": "kit",
    "./web/kit": "web/kit",
    "./web/game": "web/game",
    "./play": "web/play",
    "./audio": "audio",
    "./web/audio": "web/audio",
    "./ui/semantics": "semantics",
    "./ui/testing": "ui/testing",
    "./web/semantics": "web/semantics"
  }
};
// ENTRY_POINTS_END
const entryMappings = name => Object.fromEntries(Object.entries(ENTRY_POINTS[name]).map(([entry, file]) => [entry, { types: `./dist/${file}.d.ts`, import: `./dist/${file}.js` }]));
// External root imports are audited separately from the internal workspace DAG/references.
const external = { engine: { 'robust-predicates': '3.0.3' }, project: { 'jsonc-parser': '3.3.1' } };
const projectValues = ['DEFAULT_PROJECT_LIMITS', 'createProjectStore', 'openProjectHistory', 'parseProjectSnapshot', 'parseProjectTransaction', 'serializeProjectSnapshot'];
const projectTypes = ['ProjectId', 'EntityId', 'FileId', 'TransactionId', 'ProjectRevision', 'Sha256', 'JsonValue', 'JsonObject', 'ProjectVersionPins', 'ProjectReference', 'ProjectEntity', 'ProjectFileRole', 'ProjectFile', 'ProjectSnapshot', 'ProjectTransactionSource', 'ProjectTransactionScope', 'ProjectOperation', 'ProjectEditTransaction', 'ProjectRestoreTransaction', 'ProjectTransaction', 'ProjectHistory', 'ProjectDiff', 'ProjectDiagnosticCode', 'ProjectDiagnostic', 'ProjectValueResult', 'ProjectTransactionReceipt', 'ProjectCommitResult', 'ProjectLimits', 'ProjectStore'];
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? files(file) : [file];
  });
}
// M15: exact named metadata port and one private browser bridge. No deep-path wildcard.
const m15DeepClauses = {
"packages/engine/web/world3d/markers3D.ts":[{"operation":"import","kind":"value","members":["createActionControl","createControlKeys"],"target":"@egret/engine/ui"},{"operation":"import","kind":"type","members":["ActionControl","ControlKeys"],"target":"@egret/engine/ui"}],
"packages/engine/dist/web/world3d/markers3D.js":[{"operation":"import","kind":"value","members":["createActionControl","createControlKeys"],"target":"@egret/engine/ui"}],
"packages/engine/web/BrowserPlay.ts":[{"operation":"import","kind":"value","members":["Bitmap","Sprite","animate","createSharedMaterial2D"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["DisplayObject","Engine","Graphics","Motion","Scope"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserPlay.js":[{"operation":"import","kind":"value","members":["Bitmap","Sprite","animate","createSharedMaterial2D"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserPlay.d.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["DisplayObject","Engine","Graphics","Motion","Scope"],"target":"@egret/engine"}],
"packages/engine/web/playWidgets.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playWidgets.js":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playWidgets.d.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/web/playText.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["DisplayObject","Scope"],"target":"@egret/engine"}],
"packages/engine/dist/web/playText.js":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playText.d.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["DisplayObject","Scope"],"target":"@egret/engine"}],
"packages/engine/web/playAudio.ts":[{"operation":"import","kind":"type","members":["Scope"],"target":"@egret/engine"}],
"packages/engine/dist/web/playAudio.js":[],
"packages/engine/dist/web/playAudio.d.ts":[{"operation":"import","kind":"type","members":["Scope"],"target":"@egret/engine"}],
"packages/engine/web/playOverlap.ts":[{"operation":"import","kind":"type","members":["DisplayObject","Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playOverlap.js":[],
"packages/engine/dist/web/playOverlap.d.ts":[{"operation":"import","kind":"type","members":["DisplayObject","Sprite"],"target":"@egret/engine"}],
"packages/engine/web/playTouch.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playTouch.js":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/playTouch.d.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"}],
"packages/engine/web/world3d/app3D.ts":[{"operation":"import","kind":"value","members":["createEngine"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"}],
"packages/engine/dist/web/world3d/app3D.js":[{"operation":"import","kind":"value","members":["createEngine"],"target":"@egret/engine"}],
"packages/engine/dist/web/world3d/app3D.d.ts":[{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"}],
"packages/engine/web/BrowserGame.ts":[{"operation":"import","kind":"value","members":["createEngineForProfile","SHARED_FRAME_PROFILE_2D"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["AssetLease","DisplayObject","DiagnosticHandler","Engine","Scope","Stage","SharedFrameOptions2D","SharedRenderFrame2D","Texture"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserGame.js":[{"operation":"import","kind":"value","members":["createEngineForProfile","SHARED_FRAME_PROFILE_2D"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserGame.d.ts":[{"operation":"import","kind":"type","members":["AssetLease","DisplayObject","DiagnosticHandler","Engine","Scope","Stage","SharedFrameOptions2D","SharedRenderFrame2D","Texture"],"target":"@egret/engine"}],
"packages/engine/web/BrowserGameTextures.ts":[{"operation":"import","kind":"value","members":["createAssetRef","createAssetType","createImageData2D","createTexture","isTexture"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["AssetLease","DisplayObject","Engine","Scope","Texture"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserGameTextures.js":[{"operation":"import","kind":"value","members":["createAssetRef","createAssetType","createImageData2D","createTexture","isTexture"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserGameTextures.d.ts":[{"operation":"import","kind":"type","members":["AssetLease","DisplayObject","Engine","Scope","Texture"],"target":"@egret/engine"}],
"packages/engine/web/browserGameFrameUsage.ts":[{"operation":"import","kind":"type","members":["SharedRenderFrame2D"],"target":"@egret/engine"}],
"packages/engine/dist/web/browserGameFrameUsage.js":[],
"packages/engine/dist/web/browserGameFrameUsage.d.ts":[{"operation":"import","kind":"type","members":["SharedRenderFrame2D"],"target":"@egret/engine"}],
"packages/engine/web/browserGameLabels.ts":[{"operation":"import","kind":"value","members":["Bitmap","copyImageData2DPixels","createAssetRef","createAssetType","createImageData2D","createTexture","isTexture","Sprite"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["AssetLease","DisplayObject","Engine","Scope","Texture"],"target":"@egret/engine"}],
"packages/engine/dist/web/browserGameLabels.js":[{"operation":"import","kind":"value","members":["Bitmap","copyImageData2DPixels","createAssetRef","createAssetType","createImageData2D","createTexture","isTexture","Sprite"],"target":"@egret/engine"}],
"packages/engine/dist/web/browserGameLabels.d.ts":[{"operation":"import","kind":"value","members":["Sprite"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["AssetLease","Engine","Scope","Texture"],"target":"@egret/engine"}],
"packages/engine/web/BrowserStatsPanel.ts":[{"operation":"import","kind":"type","members":["SharedRenderFrame2D"],"target":"@egret/engine"}],
"packages/engine/dist/web/BrowserStatsPanel.d.ts":[{"operation":"import","kind":"type","members":["SharedRenderFrame2D"],"target":"@egret/engine"}],
"packages/engine/src/fontContentLoader.ts":[{"operation":"import","kind":"value","members":["isAdmittedResourceManifest","inspectFontArtifact"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"}],
"packages/engine/dist/fontContentLoader.js":[{"operation":"import","kind":"value","members":["isAdmittedResourceManifest","inspectFontArtifact"],"target":"@egret/contracts/resources"}],
"packages/engine/dist/fontContentLoader.d.ts":[{"operation":"import","kind":"type","members":["AdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
"packages/engine/web/ManifestFontContentLoader.ts":[{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"},{"operation":"import","kind":"value","members":["createFontContentLoader"],"target":"@egret/engine/resources"},{"operation":"import","kind":"type","members":["FontContentLoader"],"target":"@egret/engine/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
"packages/engine/dist/web/ManifestFontContentLoader.js":[{"operation":"import","kind":"value","members":["createFontContentLoader"],"target":"@egret/engine/resources"}],
"packages/engine/dist/web/ManifestFontContentLoader.d.ts":[{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["FontContentLoader"],"target":"@egret/engine/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
"packages/engine/web/CanvasKitFontSetProvider.ts":[{"operation":"import","kind":"type","members":["FontContentLoader","FontContentGroup"],"target":"@egret/engine/resources"}],
"packages/engine/dist/web/CanvasKitFontSetProvider.d.ts":[{"operation":"import","kind":"type","members":["FontContentLoader"],"target":"@egret/engine/resources"}],
  // M2.1: bounded content assembly and public, explicit browser composition only.
  "packages/engine/src/contentLoader.ts": [{operation:'import',kind:'value',members:['isAdmittedResourceManifest'],target:'@egret/contracts/resources'},{operation:'import',kind:'type',members:['AdmittedResourceManifest','ResourceManifestEntry'],target:'@egret/contracts/resources'}],
  "packages/engine/dist/contentLoader.js": [{operation:'import',kind:'value',members:['isAdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  "packages/engine/dist/contentLoader.d.ts": [{operation:'import',kind:'type',members:['AdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  "packages/engine/src/internal/contentFactoryState.ts": [{operation:'import',kind:'type',members:['AdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  "packages/engine/dist/internal/contentFactoryState.d.ts": [{operation:'import',kind:'type',members:['AdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  "packages/engine/web/resources.ts": [{operation:'import',kind:'type',members:['Engine'],target:'@egret/engine'},{operation:'import',kind:'value',members:['createContentLoader'],target:'@egret/engine/resources'},{operation:'import',kind:'type',members:['ContentGroup','ContentLoader','ManifestGroupOptions'],target:'@egret/engine/resources'},{operation:'import',kind:'type',members:['AdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  "packages/engine/dist/web/resources.js": [{operation:'import',kind:'value',members:['createContentLoader'],target:'@egret/engine/resources'}],
  "packages/engine/dist/web/resources.d.ts": [{operation:'import',kind:'type',members:['Engine'],target:'@egret/engine'},{operation:'import',kind:'type',members:['ContentLoader'],target:'@egret/engine/resources'},{operation:'import',kind:'type',members:['AdmittedResourceManifest'],target:'@egret/contracts/resources'}],
  // M3.2: ordinary UI content keeps exact numeric runtime imports.
  "packages/engine/src/ui/virtualList.ts": [{operation:'import',kind:'type',members:['UiHeightView'],target:'@egret/runtime/ui'}],
  "packages/engine/dist/ui/virtualList.d.ts": [{operation:'import',kind:'type',members:['UiHeightView'],target:'@egret/runtime/ui'}],
  "packages/engine/src/ui/leafContent.ts": [{operation:'import',kind:'value',members:['captureUiLayout'],target:'@egret/runtime/ui'},{operation:'import',kind:'type',members:['UiLayoutNode','UiLayoutTree','UiMeasurement'],target:'@egret/runtime/ui'}],
  "packages/engine/dist/ui/leafContent.js": [{operation:'import',kind:'value',members:['captureUiLayout'],target:'@egret/runtime/ui'}],
  "packages/engine/dist/ui/leafContent.d.ts": [{operation:'import',kind:'type',members:['UiLayoutNode','UiLayoutTree'],target:'@egret/runtime/ui'}],
  // M3.4: explicit pure theme numeric imports; no resource or host authority.
  "packages/engine/src/ui/theme.ts": [{operation:'import',kind:'value',members:['captureUiLayout'],target:'@egret/runtime/ui'},{operation:'import',kind:'type',members:['UiLayoutTree','UiLayoutNode'],target:'@egret/runtime/ui'}],
  "packages/engine/dist/ui/theme.js": [{operation:'import',kind:'value',members:['captureUiLayout'],target:'@egret/runtime/ui'}],
  "packages/engine/dist/ui/theme.d.ts": [{operation:'import',kind:'type',members:['UiLayoutTree'],target:'@egret/runtime/ui'}],
  // M3.1: exact optional UI value and erased assembly clauses only.
  "packages/engine/src/internal/uiFactoryState.ts": [{"operation":"import","kind":"type","members":["createUiDisplayOperations","UiDisplayOperations"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/internal/uiFactoryState.d.ts": [{"operation":"import","kind":"type","members":["createUiDisplayOperations","UiDisplayOperations"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/types.ts": [{"operation":"import","kind":"type","members":["UiLayoutNode","UiDirtyKind","UiLayoutBox"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/types.d.ts": [{"operation":"import","kind":"type","members":["UiLayoutNode","UiDirtyKind","UiLayoutBox"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRoot.ts": [{"operation":"import","kind":"value","members":["captureUiLayout","planUiLayout","createUiDisplayOperations"],"target":"@egret/runtime/ui"},{"operation":"import","kind":"type","members":["UiHeightIndex","UiLayoutTree","UiLayoutPlan"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRoot.js": [{"operation":"import","kind":"value","members":["captureUiLayout","planUiLayout","createUiDisplayOperations"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRootModel.ts": [{"operation":"import","kind":"value","members":["captureUiLayout"],"target":"@egret/runtime/ui"},{"operation":"import","kind":"type","members":["UiHeightIndex","UiLayoutTree","UiLayoutNode","UiLayoutPlan","UiLayoutBox"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootModel.js": [{"operation":"import","kind":"value","members":["captureUiLayout"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootModel.d.ts": [{"operation":"import","kind":"type","members":["UiHeightIndex","UiLayoutTree","UiLayoutNode","UiLayoutPlan","UiLayoutBox"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRootDisplay.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations","UiDisplayUpdate","UiHeightIndex","UiLayoutTree"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootDisplay.d.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations","UiDisplayUpdate","UiHeightIndex","UiLayoutTree"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRootBindings.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations","UiHeightIndex"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootBindings.d.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations","UiHeightIndex"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRootPreparation.ts": [{"operation":"import","kind":"value","members":["UiHeightIndex"],"target":"@egret/runtime/ui"},{"operation":"import","kind":"type","members":["UiDisplayOperations","UiLayoutNode","UiLayoutPlan","UiLayoutTree","planUiLayout"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootPreparation.js": [{"operation":"import","kind":"value","members":["UiHeightIndex"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootPreparation.d.ts": [{"operation":"import","kind":"value","members":["UiHeightIndex"],"target":"@egret/runtime/ui"},{"operation":"import","kind":"type","members":["UiDisplayOperations","UiLayoutPlan","UiLayoutTree","planUiLayout"],"target":"@egret/runtime/ui"}],
  "packages/engine/src/ui/uiRootCommit.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations"],"target":"@egret/runtime/ui"}],
  "packages/engine/dist/ui/uiRootCommit.d.ts": [{"operation":"import","kind":"type","members":["UiDisplayOperations"],"target":"@egret/runtime/ui"}],
  // M2.1: exact optional content adapter clauses; no general deep-import allowance.
  "packages/project/src/resources/content.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceBuildPlanDescription","ResourceBuildSourceEntry","ResourceManifestResult"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"value","members":["buildResourceManifest","evaluateResourceBuildKeys","validateResourceBuildPlanDescription"],"target":"@egret/contracts/resources"}],
  "packages/project/dist/resources/content.js": [{"operation":"import","kind":"value","members":["buildResourceManifest","evaluateResourceBuildKeys","validateResourceBuildPlanDescription"],"target":"@egret/contracts/resources"}],
  "packages/project/dist/resources/content.d.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceBuildPlanDescription"],"target":"@egret/contracts/resources"}],
  "packages/engine/dist/Engine.d.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "AdmittedResourceManifest"
      ],
      "target": "@egret/contracts/resources"
    }
  ],
  "packages/engine/dist/manifestAssetGroup.js": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
  "packages/engine/dist/manifestResourceState.d.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"}],
  "packages/engine/dist/manifestResourceState.js": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
  "packages/engine/dist/web/ManifestByteSource.d.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"type","members":["ManifestBinding"],"target":"#egret-manifest-resources"}],
  "packages/engine/dist/web/ManifestByteSource.js": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"value","members":["requireManifestBinding","requireManifestAssetRef"],"target":"#egret-manifest-resources"}],
  "packages/engine/src/Engine.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "AdmittedResourceManifest"
      ],
      "target": "@egret/contracts/resources"
    }
  ],
  "packages/engine/src/manifestAssetGroup.ts": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"}],
  "packages/engine/src/manifestResourceState.ts": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"}],
  "packages/engine/web/ManifestByteSource.ts": [{"operation":"import","kind":"value","members":["isAdmittedResourceManifest"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceManifestEntry"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"value","members":["requireManifestBinding","requireManifestAssetRef"],"target":"#egret-manifest-resources"},{"operation":"import","kind":"type","members":["ManifestBinding"],"target":"#egret-manifest-resources"}],
  "packages/project/dist/resources/index.d.ts": [{"operation":"export","kind":"type","members":["ResourceBuildPlanDescription"],"target":"@egret/contracts/resources"},{"operation":"export","kind":"type","members":["ResourceBuildDescription","ResourceBuildEntry","ResourceManifestEntry","AdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
  "packages/project/dist/resources/manifest.d.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceBuildDescription"],"target":"@egret/contracts/resources"}],
  "packages/project/dist/resources/manifest.js": [{"operation":"import","kind":"value","members":["admitResourceManifest","serializeResourceManifest as encodeManifest","validateResourceBuildDescription"],"target":"@egret/contracts/resources"}],
  "packages/project/src/resources/index.ts": [{"operation":"export","kind":"type","members":["ResourceBuildPlanDescription"],"target":"@egret/contracts/resources"},{"operation":"export","kind":"type","members":["ResourceBuildDescription","ResourceBuildEntry","ResourceManifestEntry","AdmittedResourceManifest"],"target":"@egret/contracts/resources"}],
  "packages/project/src/resources/manifest.ts": [{"operation":"import","kind":"type","members":["AdmittedResourceManifest","ResourceBuildDescription","ResourceBuildEntry","ResourceManifestResult"],"target":"@egret/contracts/resources"},{"operation":"import","kind":"value","members":["admitResourceManifest","serializeResourceManifest as encodeManifest","validateResourceBuildDescription"],"target":"@egret/contracts/resources"}],
};
Object.assign(m15DeepClauses, Object.fromEntries(
  ["packages/engine/web/browserGameParagraph.ts", "packages/engine/dist/web/browserGameParagraph.d.ts"].map(file => [file, [
    {operation:"import",kind:"type",members:["Engine"],target:"@egret/engine"}
  ]])
));
const m15ClauseKey = row => JSON.stringify([row.operation,row.kind,row.target,[...row.members].sort()]);
// M3.2: exact optional protocol clauses; no same-package value/deep-import wildcard.
const m32ParagraphDeepClauses = {
"packages/engine/web/CanvasKitFontSetProvider.ts":[{"operation":"import","kind":"type","members":["ParagraphProvider","ParagraphRequest"],"target":"@egret/engine/paragraph"}],
"packages/engine/dist/web/CanvasKitFontSetProvider.d.ts":[{"operation":"import","kind":"type","members":["ParagraphProvider"],"target":"@egret/engine/paragraph"}],
  "packages/engine/web/canvasKitParagraphGeometry.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "ParagraphMetrics",
        "ParagraphRequest",
        "ParagraphTextCluster",
        "ParagraphTextGeometryData",
        "ParagraphTextLine"
      ],
      "target": "@egret/engine/paragraph"
    }
  ],
  "packages/engine/dist/web/canvasKitParagraphGeometry.d.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "ParagraphMetrics",
        "ParagraphRequest",
        "ParagraphTextGeometryData"
      ],
      "target": "@egret/engine/paragraph"
    }
  ],
  "packages/engine/src/paragraph.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "Paragraph",
        "ParagraphCache"
      ],
      "target": "@egret/runtime/paragraph"
    },
    {
      "operation": "export",
      "kind": "value",
      "members": [
        "createParagraphCache"
      ],
      "target": "@egret/runtime/paragraph"
    }
  ],
  "packages/engine/dist/paragraph.d.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "Paragraph",
        "ParagraphCache"
      ],
      "target": "@egret/runtime/paragraph"
    },
    {
      "operation": "export",
      "kind": "value",
      "members": [
        "createParagraphCache"
      ],
      "target": "@egret/runtime/paragraph"
    }
  ],
  "packages/engine/dist/paragraph.js": [
    {
      "operation": "export",
      "kind": "value",
      "members": [
        "createParagraphCache"
      ],
      "target": "@egret/runtime/paragraph"
    }
  ],
  "packages/engine/web/CanvasKitParagraphProvider.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "ParagraphProvider",
        "ParagraphRaster",
        "ParagraphRequest"
      ],
      "target": "@egret/engine/paragraph"
    }
  ],
  "packages/engine/dist/web/CanvasKitParagraphProvider.d.ts": [
    {
      "operation": "import",
      "kind": "type",
      "members": [
        "ParagraphProvider"
      ],
      "target": "@egret/engine/paragraph"
    }
  ]
};
// M3.3: exact optional native-edit clauses; no new package or private wildcard.
const nativeEditingDeepClauses = {"packages/engine/src/ui/textEditor.ts":[{"operation":"import","kind":"value","members":["createTextEditState"],"target":"@egret/runtime/ui/editing"},{"operation":"import","kind":"type","members":["TextEditState","TextEditSession","TextEditSample","TextEditSelection","TextEditResult"],"target":"@egret/runtime/ui/editing"}],"packages/engine/dist/ui/textEditor.js":[{"operation":"import","kind":"value","members":["createTextEditState"],"target":"@egret/runtime/ui/editing"}],"packages/engine/dist/ui/textEditor.d.ts":[{"operation":"import","kind":"type","members":["TextEditState","TextEditSession","TextEditSample","TextEditResult"],"target":"@egret/runtime/ui/editing"}],"packages/engine/src/ui/textEditorTypes.ts":[{"operation":"import","kind":"type","members":["TextEditSelection","TextEditSnapshot"],"target":"@egret/runtime/ui/editing"},{"operation":"export","kind":"type","members":["TextEditSelection"],"target":"@egret/runtime/ui/editing"}],"packages/engine/dist/ui/textEditorTypes.d.ts":[{"operation":"import","kind":"type","members":["TextEditSelection","TextEditSnapshot"],"target":"@egret/runtime/ui/editing"},{"operation":"export","kind":"type","members":["TextEditSelection"],"target":"@egret/runtime/ui/editing"}],"packages/engine/web/BrowserTextEditor.ts":[{"operation":"import","kind":"type","members":["KeyboardInput"],"target":"@egret/engine/web/keyboard"},{"operation":"import","kind":"type","members":["UiRoot"],"target":"@egret/engine/ui"},{"operation":"import","kind":"type","members":["UiTextEditor","UiTextEditorTarget","TextEditSelection"],"target":"@egret/engine/ui/editing"},{"operation":"import","kind":"value","members":["bindTextEditorHost","requireEditorEngine"],"target":"#egret-text-editor"},{"operation":"import","kind":"type","members":["TextEditorHostPort","EditorPresentation"],"target":"#egret-text-editor"}],"packages/engine/dist/web/BrowserTextEditor.js":[{"operation":"import","kind":"value","members":["bindTextEditorHost","requireEditorEngine"],"target":"#egret-text-editor"}],"packages/engine/dist/web/BrowserTextEditor.d.ts":[{"operation":"import","kind":"type","members":["KeyboardInput"],"target":"@egret/engine/web/keyboard"},{"operation":"import","kind":"type","members":["UiRoot"],"target":"@egret/engine/ui"},{"operation":"import","kind":"type","members":["UiTextEditor","UiTextEditorTarget"],"target":"@egret/engine/ui/editing"}],"packages/engine/web/editorFonts.ts":[{"operation":"import","kind":"type","members":["FontContentLoader","FontContentGroup"],"target":"@egret/engine/resources"},{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"},{"operation":"import","kind":"value","members":["requireEditorEngine"],"target":"#egret-text-editor"}],"packages/engine/dist/web/editorFonts.js":[{"operation":"import","kind":"value","members":["requireEditorEngine"],"target":"#egret-text-editor"}],"packages/engine/dist/web/editorFonts.d.ts":[{"operation":"import","kind":"type","members":["FontContentLoader"],"target":"@egret/engine/resources"},{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"}]};
for (const [file, clauses] of Object.entries(nativeEditingDeepClauses)) m15DeepClauses[file] = [...(m15DeepClauses[file] ?? []), ...clauses];
// Text input through WeChat's keyboard gives the object of the browser text input: its types alone.
Object.assign(m15DeepClauses, {
  "packages/engine/web/WechatKeyboardTextInput.ts": [{"operation":"import","kind":"type","members":["BrowserTextInput","BrowserTextInputEnterHint","BrowserTextInputRectangle","BrowserTextInputRequest","BrowserTextInputSnapshot"],"target":"@egret/engine/web/text-input"}],
  "packages/engine/dist/web/WechatKeyboardTextInput.d.ts": [{"operation":"import","kind":"type","members":["BrowserTextInput"],"target":"@egret/engine/web/text-input"}]
});
// Gestures are made of the engine's root entry: its timer and its types.
Object.assign(m15DeepClauses, {
  "packages/engine/web/gestures.ts": [{"operation":"import","kind":"value","members":["after"],"target":"@egret/engine"},{"operation":"import","kind":"type","members":["Delayed","Engine"],"target":"@egret/engine"}],
  "packages/engine/dist/web/gestures.js": [{"operation":"import","kind":"value","members":["after"],"target":"@egret/engine"}],
  "packages/engine/dist/web/gestures.d.ts": [{"operation":"import","kind":"type","members":["Engine"],"target":"@egret/engine"}]
});
// Views of play draw with the game's own sprites: the type of one is all they take from the root entry.
Object.assign(m15DeepClauses, {
  "packages/engine/web/playView.ts": [{"operation":"import","kind":"type","members":["Sprite"],"target":"@egret/engine"}],
  "packages/engine/dist/web/playView.d.ts": [{"operation":"import","kind":"type","members":["Sprite"],"target":"@egret/engine"}],
  "packages/engine/web/playViewParts.ts": [{"operation":"import","kind":"type","members":["Sprite"],"target":"@egret/engine"}],
  "packages/engine/dist/web/playViewParts.d.ts": [{"operation":"import","kind":"type","members":["Sprite"],"target":"@egret/engine"}],
  "packages/engine/web/playViewScroll.ts": [{"operation":"import","kind":"value","members":["createScrollControl"],"target":"@egret/engine/ui"}],
  "packages/engine/dist/web/playViewScroll.js": [{"operation":"import","kind":"value","members":["createScrollControl"],"target":"@egret/engine/ui"}]
});
for (const [file, clauses] of Object.entries({"packages/engine/src/ui/textEditor.ts":[{"operation":"import","kind":"type","members":["Paragraph","ParagraphTextGeometry"],"target":"@egret/runtime/paragraph"}],"packages/engine/dist/ui/textEditor.d.ts":[{"operation":"import","kind":"type","members":["ParagraphTextGeometry"],"target":"@egret/runtime/paragraph"}],"packages/engine/src/ui/textEditorTypes.ts":[{"operation":"import","kind":"type","members":["ParagraphCache","ParagraphTextGeometry"],"target":"@egret/runtime/paragraph"}],"packages/engine/dist/ui/textEditorTypes.d.ts":[{"operation":"import","kind":"type","members":["ParagraphCache","ParagraphTextGeometry"],"target":"@egret/runtime/paragraph"}]})) m32ParagraphDeepClauses[file] = [...(m32ParagraphDeepClauses[file] ?? []), ...clauses];
// Rich Play views opt into paragraph layout. The plain view remains a cold import.
// The canvas paragraph provider takes the provider protocol's types, as the CanvasKit provider does.
Object.assign(m32ParagraphDeepClauses, {
  "packages/engine/web/CanvasParagraphProvider.ts": [{"operation":"import","kind":"type","members":["ParagraphLine","ParagraphProvider","ParagraphRaster","ParagraphRequest","ParagraphTextCluster","ParagraphTextLine"],"target":"@egret/engine/paragraph"}],
  "packages/engine/dist/web/CanvasParagraphProvider.d.ts": [{"operation":"import","kind":"type","members":["ParagraphProvider"],"target":"@egret/engine/paragraph"}]
});
Object.assign(m32ParagraphDeepClauses, {
  "packages/engine/web/playView.ts": [{operation:"import",kind:"type",members:["ParagraphCache"],target:"@egret/engine/paragraph"}],
  "packages/engine/dist/web/playView.d.ts": [{operation:"import",kind:"type",members:["ParagraphCache"],target:"@egret/engine/paragraph"}],
  "packages/engine/web/playViewParts.ts": [{operation:"import",kind:"type",members:["Paragraph","ParagraphCache"],target:"@egret/engine/paragraph"}],
  "packages/engine/dist/web/playViewParts.d.ts": [{operation:"import",kind:"type",members:["Paragraph","ParagraphCache"],target:"@egret/engine/paragraph"}],
  ...Object.fromEntries(["web/playViewParagraph.ts","dist/web/playViewParagraph.js","dist/web/playViewParagraph.d.ts"].map(file => [
    "packages/engine/"+file, [{operation:"export",kind:"value",members:["createParagraph"],target:"@egret/engine/paragraph"}]
  ]))
});
Object.assign(m32ParagraphDeepClauses, {
  "packages/engine/web/browserGameParagraph.ts": [
    {operation:"import",kind:"value",members:["createParagraph","createParagraphCache"],target:"@egret/engine/paragraph"},
    {operation:"import",kind:"type",members:["Paragraph","ParagraphMetrics","ParagraphRequestInput","ParagraphTextAlign"],target:"@egret/engine/paragraph"}
  ],
  "packages/engine/dist/web/browserGameParagraph.js": [
    {operation:"import",kind:"value",members:["createParagraph","createParagraphCache"],target:"@egret/engine/paragraph"}
  ],
  "packages/engine/dist/web/browserGameParagraph.d.ts": [
    {operation:"import",kind:"type",members:["Paragraph","ParagraphMetrics","ParagraphTextAlign"],target:"@egret/engine/paragraph"}
  ]
});
let inspected = 0;
const forbidden = /\b(?:document|window|HTMLCanvasElement|GPUDevice|process|Buffer|require)\b|["']node:/;
for (const [name, allowed] of Object.entries(expected)) {
  const dir = path.join(root, "packages", name);
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  const dependencies = Object.keys(pkg.dependencies ?? {}).sort();
  const registryImports = { '#egret-textured-frame-state': { types: './dist/internal/texturedFrameState.d.ts', import: './dist/internal/texturedFrameState.js' }, '#egret-mouse-input': {types:'./dist/mouseInput.d.ts',import:'./dist/mouseInput.js'}, '#egret-manifest-resources': {types:'./dist/manifestResourceState.d.ts',import:'./dist/manifestResourceState.js'}, '#egret-pointer-input': {types:'./dist/pointerInput.d.ts',import:'./dist/pointerInput.js'}, '#egret-keyboard-input': {types:'./dist/keyboardInput.d.ts',import:'./dist/keyboardInput.js'}, '#egret-text-editor': {types:'./dist/ui/textEditor.d.ts',import:'./dist/ui/textEditor.js'} };
  if (name === 'engine') {
    if (JSON.stringify(pkg.imports) !== JSON.stringify(registryImports)) throw new Error('engine: private textured registry mapping mismatch');
  } else if (pkg.imports !== undefined) throw new Error(`${name}: unexpected private import mapping`);
  const externalAllowed = Object.hasOwn(external, name) ? external[name] : {};
  const internalDependencies = dependencies.filter(dependency => !Object.hasOwn(externalAllowed, dependency));
  if (JSON.stringify(internalDependencies) !== JSON.stringify(allowed)) throw new Error(`${name}: dependency DAG mismatch`);
  for (const [dependency, version] of Object.entries(externalAllowed)) if (pkg.dependencies[dependency] !== version) throw new Error(`${name}: external exact pin mismatch`);
  if (!pkg.private || pkg.version !== "0.0.0" || pkg.type !== "module") throw new Error(`${name}: private prototype metadata mismatch`);
  if (name === 'contracts' && JSON.stringify(pkg.exports) !== JSON.stringify({'.':{types:'./dist/index.d.ts',import:'./dist/index.js'},'./resources':{types:'./dist/resources/index.d.ts',import:'./dist/resources/index.js'}})) throw new Error('M15: contracts exact export mapping mismatch');
  if (name === 'project' && JSON.stringify(pkg.exports) !== JSON.stringify({'.': {types:'./dist/index.d.ts', import:'./dist/index.js'},'./spine':{types:'./dist/spine/index.d.ts',import:'./dist/spine/index.js'},'./atlas':{types:'./dist/atlas/index.d.ts',import:'./dist/atlas/index.js'},'./resources':{types:'./dist/resources/index.d.ts',import:'./dist/resources/index.js'}})) throw new Error('project: root export mapping mismatch');
  if (name === 'runtime' || name === 'engine') {
    const textExports = entryMappings(name);
    if (JSON.stringify(Object.keys(pkg.exports ?? {}).sort()) !== JSON.stringify(Object.keys(textExports).sort())
        || Object.entries(textExports).some(([entry, mapping]) => JSON.stringify(pkg.exports[entry]) !== JSON.stringify(mapping)))
      throw new Error(`${name}: text explicit export mapping mismatch`);
  }
  for (const dependency of dependencies) {
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `await import(${JSON.stringify(dependency)});`], { cwd: dir, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`${name}: ESM dependency resolution failed: ${result.stderr}`);
  }
  for (const file of [...files(path.join(dir, "src")), ...files(path.join(dir, "dist")), ...(name === 'engine' ? [...files(path.join(dir, 'web')), ...files(path.join(dir, 'rendering'))] : [])]) {
    if (!file.endsWith(".ts") && !file.endsWith(".js")) continue;
    const raw = readFileSync(file, "utf8");
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const web = name === 'engine' && (file.startsWith(path.join(dir, 'web') + path.sep) || file.startsWith(path.join(dir, 'dist', 'web') + path.sep));
    const rendering = name === 'engine' && (file.startsWith(path.join(dir, 'rendering') + path.sep) || file.startsWith(path.join(dir, 'dist', 'rendering') + path.sep));
    const projectFoundation = name === 'project' && ['json-foundation.ts', 'json-foundation.js', 'json-foundation.d.ts'].includes(path.basename(file));
    // Raw triple-slash references are compiler dependencies, even though ordinary
    // comments are removed below. Project declarations must stay DOM/Node-free.
    if (name === 'project' && (/\b(?:HTMLElement|HTMLCanvasElement|Document|Window|Navigator|NodeJS|GPUDevice)\b/.test(code) || /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))) throw new Error(`${path.relative(root, file)}: host ambient dependency`);
    // WebGL resource kinds use the quoted spelling Buffer; it is not the Node
    // global. Only these ten literals in five named files have this exception.
    const glKindLiterals = name === 'engine' ? {
      'web/webgl2Native.ts': 2, 'dist/web/webgl2Native.js': 1, 'dist/web/webgl2Native.d.ts': 1,
      'web/WebGL2Host.ts': 3, 'dist/web/WebGL2Host.js': 3,
    }[path.relative(dir,file).split(path.sep).join('/')] : undefined;
    let ambientCode = code;
    if (glKindLiterals !== undefined) {
      if ((code.match(/(['"])Buffer\1/g) ?? []).length !== glKindLiterals) throw new Error('M14: exact native Buffer kind literal count mismatch: '+path.relative(root,file));
      ambientCode = code.replace(/(['"])Buffer\1/g, '""');
    }
    if ((web ? /\b(?:process|Buffer|require)\b|["']node:/ : forbidden).test(ambientCode)) throw new Error(path.relative(root,file)+': host ambient dependency');
    // Consume complete ordinary quoted strings before recognizing import clauses.
    // This bounded lexical scan retains the existing import policies and reasons.
    for (const match of code.matchAll(/"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|\b(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+)["']/g)) {
      const imported = match[1];
      if (!imported) continue;
      if (imported.startsWith(".")) {
        if (!path.resolve(path.dirname(file), imported).startsWith(`${dir}${path.sep}`)) throw new Error(`${file}: crosses package by relative path`);
        if (name === 'engine') {
          const target=path.relative(dir,path.resolve(path.dirname(file),imported)).split(path.sep).join('/');
          const relative=path.relative(dir,file).split(path.sep).join('/');
          const providerTarget=['web/CanvasTextRasterProvider.js','dist/web/CanvasTextRasterProvider.js'].includes(target);
          const providerBarrel=['web/text.ts','dist/web/text.js','dist/web/text.d.ts'].includes(relative);
          // The browser game entry loads the barrel itself, and only when a label is first asked for.
          const gameLabel=['web/BrowserGame.ts','dist/web/BrowserGame.js'].includes(relative) && new RegExp("import\\(\\s*['\"]\\./text\\.js['\"]\\s*\\)").test(code) && !new RegExp("from\\s*['\"]\\./text\\.js['\"]").test(code);
          if ((providerTarget && !providerBarrel) || (['web/text.js','dist/web/text.js'].includes(target) && !gameLabel)) throw new Error(`${file}: Canvas text opt-in module imported outside its barrel`);
          const paragraphProviderTarget=['web/CanvasKitParagraphProvider.js','dist/web/CanvasKitParagraphProvider.js'].includes(target);
          // The provider choice creates either provider, and is itself forwarded by the barrel alone.
          if (paragraphProviderTarget && !['web/paragraph.ts','dist/web/paragraph.js','dist/web/paragraph.d.ts','web/CanvasKitFontSetProvider.ts','dist/web/CanvasKitFontSetProvider.js','dist/web/CanvasKitFontSetProvider.d.ts','web/ParagraphProviderChoice.ts','dist/web/ParagraphProviderChoice.js','dist/web/ParagraphProviderChoice.d.ts'].includes(relative)) throw new Error(`${file}: paragraph provider imported outside its optional barrel`);
        }
      } else if (['@egret/contracts/resources','#egret-manifest-resources','@egret/runtime/ui','@egret/engine/resources','@egret/engine','@egret/runtime/ui/editing','@egret/engine/ui/editing','@egret/engine/ui','@egret/engine/web/keyboard','@egret/engine/web/text-input'].includes(imported)) {
        const relative=path.relative(root,file).split(path.sep).join('/');
        const clause=code.slice(0,match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row=clause && {operation:clause[1],kind:clause[2]?'type':'value',members:clause[3].split(',').map(member=>member.trim().replace(/\s+/g,' ')).filter(Boolean),target:imported};
        if (!row || !(m15DeepClauses[relative]??[]).some(expected=>m15ClauseKey(expected)===m15ClauseKey(row)))
          throw new Error('M15: unapproved named resource dependency: '+relative+'/'+imported);
      } else if (imported === '@egret/runtime/input') {
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['src/pointerInput.ts','src/pointerInputTypes.ts','dist/pointerInput.js','dist/pointerInput.d.ts','dist/pointerInputTypes.d.ts'].includes(relative))
          throw new Error('M3: pointer runtime import outside the named core modules: '+relative);
      } else if (imported === '#egret-text-editor') {
        const relative=path.relative(root,file).split(path.sep).join('/');
        const clause=code.slice(0,match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row=clause && {operation:clause[1],kind:clause[2]?'type':'value',members:clause[3].split(',').map(member=>member.trim().replace(/\s+/g,' ')).filter(Boolean),target:imported};
        if(!row || !(nativeEditingDeepClauses[relative]??[]).some(expected=>m15ClauseKey(expected)===m15ClauseKey(row))) throw new Error('M3.3: unapproved editor assembly clause: '+relative);
      } else if (imported === '@egret/engine/input/hover') {
        // The browser adapter of hover and wheel is built on the public logical entry and on nothing private.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserHoverInput.ts','dist/web/BrowserHoverInput.js','dist/web/BrowserHoverInput.d.ts'].includes(relative))
          throw new Error('Hover: logical hover entry imported outside the named browser module: '+relative);
      } else if (imported === '@egret/engine/kit') {
        // The browser half of the game kit is built on the public DOM-free kit entry and on nothing private.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserInputActions.ts','dist/web/BrowserInputActions.js','dist/web/BrowserInputActions.d.ts','web/BrowserAssetBundle.ts','dist/web/BrowserAssetBundle.js','dist/web/BrowserAssetBundle.d.ts','web/BrowserStorage.ts','dist/web/BrowserStorage.js','dist/web/BrowserStorage.d.ts','web/BrowserPlay.ts','dist/web/BrowserPlay.js','dist/web/BrowserPlay.d.ts','web/playAudio.ts','dist/web/playAudio.js'].includes(relative))
          throw new Error('Game kit: DOM-free kit entry imported outside the named browser module: '+relative);
      } else if (imported === '@egret/engine/input/gamepad') {
        // The browser adapter of the pads is built on the public logical entry and on nothing private.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserGamepadInput.ts','dist/web/BrowserGamepadInput.js','dist/web/BrowserGamepadInput.d.ts'].includes(relative))
          throw new Error('Gamepad: logical entry imported outside the named browser module: '+relative);
      } else if (imported === '@egret/engine/video') {
        // The browser video is built on the public video entry and on nothing private.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserVideo.ts','dist/web/BrowserVideo.js','dist/web/BrowserVideo.d.ts'].includes(relative))
          throw new Error('Video: video entry imported outside the named browser module: '+relative);
      } else if (imported === '@egret/engine/audio') {
        // The Web Audio adapter is built on the public mixer entry and on nothing private.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserAudio.ts','dist/web/BrowserAudio.js','dist/web/BrowserAudio.d.ts'].includes(relative))
          throw new Error('Audio: mixer entry imported outside the named browser module: '+relative);
      } else if (imported === '@egret/engine/ui/semantics') {
        // The browser projection, and play with its views, read the public tree entry for its types only: a game
        // gives play its own tree, so no page of play needs the entry mapped.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/BrowserSemantics.ts','dist/web/BrowserSemantics.d.ts','web/BrowserPlay.ts','dist/web/BrowserPlay.d.ts','web/playView.ts','dist/web/playView.d.ts','web/playViewParts.ts','dist/web/playViewParts.d.ts','web/world3d/markers3D.ts','dist/web/world3d/markers3D.d.ts'].includes(relative))
          throw new Error('Semantics: tree entry imported outside the named browser module: '+relative);
      } else if (imported === '#egret-keyboard-input') {
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/keyboard.ts','web/BrowserKeyboardInput.ts','dist/web/keyboard.js','dist/web/keyboard.d.ts','dist/web/BrowserKeyboardInput.js','dist/web/BrowserKeyboardInput.d.ts'].includes(relative))
          throw new Error('M3.3: keyboard assembly import outside the named browser modules: '+relative);
      } else if (imported === '#egret-pointer-input') {
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/pointer.ts','web/BrowserPointerInput.ts','dist/web/pointer.js','dist/web/pointer.d.ts','dist/web/BrowserPointerInput.js','dist/web/BrowserPointerInput.d.ts','web/screenControlGeometry.ts','dist/web/screenControlGeometry.js'].includes(relative))
          throw new Error('M3: pointer assembly import outside the named browser modules: '+relative);
      } else if (imported === '#egret-mouse-input') {
        const relative=path.relative(dir,file).split(path.sep).join('/');
        if(name!=='engine'||!['web/input.ts','web/MouseInput.ts','dist/web/input.js','dist/web/input.d.ts','dist/web/MouseInput.js','dist/web/MouseInput.d.ts'].includes(relative))
          throw new Error('MI1: private mouse input alias imported outside exact browser ports: '+relative);
      } else if (imported === '#egret-textured-frame-state') {
        // Hosts retain their existing frame-reader authority; only the named texture owner receives detached capture.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        const staticOwner = ['web/BrowserGameTextures.ts','dist/web/BrowserGameTextures.js'].includes(relative);
        if (name !== 'engine' || (!staticOwner && !['web/WebGPUHost.ts', 'web/WebGL2Host.ts', 'dist/web/WebGPUHost.js', 'dist/web/WebGL2Host.js'].includes(relative))) throw new Error(`${file}: private textured registry import outside approved adapters`);
        const clause=code.slice(0,match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        if(staticOwner?(!clause||clause[1]!=='import'||clause[2]||clause[3].trim()!=='readDetachedGraphicsCapture'):/\b(?:registerDetachedGraphicsCapture|readDetachedGraphicsCapture)\b/.test(clause?.[3]??''))
          throw new Error(`${file}: private detached capture outside named reader`);
      } else if (imported === '@egret/runtime/paragraph' || imported === '@egret/engine/paragraph') {
        const relative=path.relative(root,file).split(path.sep).join('/');
        const clause=code.slice(0,match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row=clause && {operation:clause[1],kind:clause[2]?'type':'value',members:clause[3].split(',').map(member=>member.trim().replace(/\s+/g,' ')).filter(Boolean),target:imported};
        const retainedTypeForward=imported==='@egret/runtime/paragraph'
          && ['packages/engine/src/paragraph.ts','packages/engine/dist/paragraph.d.ts'].includes(relative)
          && /\bexport\s+type\s*\*\s*$/.test(code.slice(0,match.index));
        if (!retainedTypeForward && (!row || !(m32ParagraphDeepClauses[relative]??[]).some(expected=>m15ClauseKey(expected)===m15ClauseKey(row))))
          throw new Error('M3.2: unapproved paragraph protocol dependency: '+relative+'/'+imported);
      } else if (imported === '@egret/engine/bitmapfont') {
        // The opt-in browser fixed-glyph builder uses the public bitmap font parser, not another renderer.
        const relative=path.relative(dir,file).split(path.sep).join('/');
        const clause=code.slice(0,match.index).match(/\bimport(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const member=clause?.[2].trim();
        if(name!=='engine' || !(clause?.[1]
          ? ['web/browserGameGlyphFont.ts','dist/web/browserGameGlyphFont.d.ts'].includes(relative) && member==='BitmapFont'
          : ['web/browserGameGlyphFont.ts','dist/web/browserGameGlyphFont.js'].includes(relative) && member==='parseBitmapFont'))
          throw new Error('Bitmapfont: browser glyph builder dependency outside its exact entry: '+relative);
      } else if (imported === '@egret/runtime/text') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (name !== 'engine' || !['src/text.ts', 'dist/text.js', 'dist/text.d.ts'].includes(relative)) throw new Error(`${file}: unapproved/deep package import ${imported}`);
      } else if (imported === '@egret/engine/text') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        // The public provider protocol is one exact erased dependency, not a
        // same-package value-import exception or permission for other adapters.
        const clause = code.slice(0, match.index).match(/\bimport\s+type\s*\{([^{}]+)\}\s*$/);
        const types = ['TextLineMetricsInput','TextMeasureContext','TextRasterContext','TextRasterPlan','TextRasterProvider','TextRasterRequest'];
        const names = clause?.[1].split(',').map(value=>value.trim()).filter(Boolean);
        // The browser game entry makes labels with the text entry's two factories, and names two of its types: the game
        // opens the text cache, and its labels module makes the fields.
        const gameClause = code.slice(0, match.index).match(/\bimport(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const gameNames = gameClause?.[2].split(',').map(value=>value.trim()).filter(Boolean);
        const gameText = name === 'engine' && ['web/BrowserGame.ts','dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts','web/browserGameLabels.ts','dist/web/browserGameLabels.js','dist/web/browserGameLabels.d.ts'].includes(relative) && gameNames !== undefined && gameNames.length !== 0
          && gameNames.every(value=>(gameClause[1] ? ['TextField','TextRasterCache'] : ['createTextField','createTextRasterCache']).includes(value)) && new Set(gameNames).size===gameNames.length;
        if (!gameText && (name !== 'engine' || !['web/CanvasTextRasterProvider.ts','dist/web/CanvasTextRasterProvider.d.ts'].includes(relative)
            || !names?.length || names.some(value=>!types.includes(value)) || new Set(names).size!==names.length))
          throw new Error(`${file}: unapproved/deep package import ${imported}`);
      } else if (!allowed.includes(imported) && !((rendering || projectFoundation) && Object.hasOwn(external, name) && Object.hasOwn(externalAllowed, imported))) throw new Error(`${file}: unapproved/deep package import ${imported}`);
    }
    inspected++;
  }
  const tsconfig = JSON.parse(readFileSync(path.join(dir, "tsconfig.json"), "utf8"));
  if (tsconfig.extends !== "../../tsconfig.base.json") throw new Error(`${name}: shared strict baseline missing`);
  const references = (tsconfig.references ?? []).map((entry) => entry.path).sort();
  const expectedReferences = allowed.map((dependency) => `../${dependency.slice("@egret/".length)}`).sort();
  if (JSON.stringify(references) !== JSON.stringify(expectedReferences)) throw new Error(`${name}: project references mismatch`);
  if (name === 'project' && JSON.stringify(tsconfig.compilerOptions) !== JSON.stringify({rootDir:'src',outDir:'dist'})) throw new Error('project: strict compilation boundary mismatch');
  if (name === 'engine') {
    const webConfig = JSON.parse(readFileSync(path.join(dir, 'tsconfig.web.json'), 'utf8'));
    if (webConfig.extends !== '../../tsconfig.base.json' || webConfig.compilerOptions.rootDir !== 'web' || webConfig.compilerOptions.outDir !== 'dist/web' || JSON.stringify(webConfig.compilerOptions.lib) !== JSON.stringify(['ES2022', 'DOM']) || JSON.stringify(webConfig.include) !== JSON.stringify(['web/**/*.ts'])) throw new Error('engine: approved web compilation boundary mismatch');
    const webReferences = webConfig.references.map(entry => entry.path).sort();
    if (JSON.stringify(webReferences) !== JSON.stringify([...expectedReferences, './tsconfig.rendering.json', './tsconfig.json'].sort())) throw new Error('engine: web dependency references mismatch');
    const renderingConfig = JSON.parse(readFileSync(path.join(dir, 'tsconfig.rendering.json'), 'utf8'));
    const renderingOptions = { composite: true, types: [], lib: ['ES2022'], rootDir: 'rendering', outDir: 'dist/rendering', tsBuildInfoFile: 'tsconfig.rendering.tsbuildinfo' };
    if (renderingConfig.extends !== '../../tsconfig.base.json' || JSON.stringify(renderingConfig.compilerOptions) !== JSON.stringify(renderingOptions) || JSON.stringify(renderingConfig.include) !== JSON.stringify(['rendering/**/*.ts']) || JSON.stringify(renderingConfig.references) !== JSON.stringify([{path:'../contracts'}])) throw new Error('engine: DOM-free rendering compilation boundary mismatch');
    for (const file of files(path.join(dir, 'src'))) {
      if (/['"][^'"]*(?:\/(?:web|rendering)\/|\/(?:web|rendering)['"])/.test(readFileSync(file, 'utf8'))) throw new Error('engine: root imports adapter/preparation subtree');
    }
  }
}
const projectFacade = await import('@egret/project');
if (JSON.stringify(Object.keys(projectFacade)) !== JSON.stringify(projectValues)) throw new Error('project: runtime export surface mismatch');
const projectDeclaration = readFileSync(path.join(root, 'packages/project/dist/index.d.ts'), 'utf8').replace(/\/\/[^\n]*/g, '');
const typeExports = [...projectDeclaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match => match[1].split(',').map(name => name.trim())).sort();
const valueExports = [...projectDeclaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match => match[1].split(',').map(name => name.trim())).sort();
const declarationRemainder = projectDeclaration.replace(/export(?: type)?\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g, '').trim();
if (JSON.stringify(typeExports) !== JSON.stringify([...projectTypes].sort()) || JSON.stringify(valueExports) !== JSON.stringify(projectValues) || declarationRemainder) throw new Error('project: type-only export surface mismatch');
// SP1_A_BOUNDARY_BEGIN
// Optional planning is separate from the retained root and renderer/runtime DAG.
const spinePlanValues=["SPINE_IMPORT_LIMITS","createSpineImportPlan"];
const spinePlanTypes=["SpineImportInput","SpineTextSource","SpinePageBinding","SpineProvenance","SpineImportPlan","SpineImportResult","SpineImportDiagnostic","SpineImportDiagnosticCode","SpineSourceSpan","SpinePagePlan","SpineRegionPlan"];
const spinePlanFacade=await import('@egret/project/spine');
if(JSON.stringify(Object.keys(spinePlanFacade))!==JSON.stringify(spinePlanValues))throw new Error('SP1-A: exact optional runtime exports mismatch');
for(const relative of ['src/spine/index.ts','dist/spine/index.d.ts','dist/spine/index.js']){
  const raw=readFileSync(path.join(root,'packages/project',relative),'utf8');
  const code=raw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  const declarations=[...code.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g)];
  const actualValues=declarations.filter(m=>!m[1]).flatMap(m=>m[2].split(',').map(n=>n.trim())).sort();
  const actualTypes=declarations.filter(m=>m[1]).flatMap(m=>m[2].split(',').map(n=>n.trim())).sort();
  const remainder=code.replace(/export(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g,'').trim();
  if(JSON.stringify(actualValues)!==JSON.stringify(spinePlanValues)||JSON.stringify(actualTypes)!==JSON.stringify(relative.endsWith('.js')?[]:[...spinePlanTypes].sort())||remainder
    ||declarations.some(m=>m[3]!== (m[1]?'./types.js':'./preflight.js')))
    throw new Error('SP1-A: exact optional declaration forwarding mismatch: '+relative);
}
if(Object.keys(await import(new URL('../packages/project/dist/spine/types.js',import.meta.url))).length)throw new Error('SP1-A: types module emitted runtime values');
for(const file of [...files(path.join(root,'packages/project/src')),...files(path.join(root,'packages/project/dist'))]){
  if(!/\.(?:ts|js)$/.test(file))continue;
  const relative=path.relative(path.join(root,'packages/project'),file).split(path.sep).join('/');
  const code=readFileSync(file,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  if(!/^(?:src|dist)\/spine\//.test(relative)&&/['"][^'"]*(?:^|\/)spine\/[^'"]*['"]/.test(code))throw new Error('SP1-A: optional subtree imported outside its entry: '+relative);
  if(/^(?:src|dist)\/spine\//.test(relative)&&/\b(?:fetch|XMLHttpRequest|WebSocket|setTimeout|setInterval|setImmediate|queueMicrotask|requestAnimationFrame|TextEncoder|ImageBitmap)\b/.test(code))throw new Error('SP1-A: optional planning entry requests a host: '+relative);
}
// SP1_A_BOUNDARY_END
const facade = await import("@egret/engine");
const gpuFacade = await import('@egret/engine/webgpu');
const contractsFacade = await import(new URL('../packages/contracts/dist/index.js', import.meta.url));
const runtimeFacade = await import(new URL('../packages/runtime/dist/index.js', import.meta.url));
// Mesh is one runtime singleton. Its slot module and authority stay private on
// every entry, including type-only declarations and aliased module re-exports.
const meshPrivate = ['MeshCaptureState', 'hasMeshState', 'readMeshState', 'writeMeshState'];
const m15ResourceEntries = [
  ['contracts/resources',await import('@egret/contracts/resources'),'packages/contracts/dist/resources/index'],
  ['project/resources',await import('@egret/project/resources'),'packages/project/dist/resources/index'],
  ['engine/resources',await import('@egret/engine/resources'),'packages/engine/dist/resources'],
  ['engine/web/resources',await import('@egret/engine/web/resources'),'packages/engine/dist/web/resources'],
];
const meshEntries = [
  ...m15ResourceEntries,
  ['contracts', contractsFacade, 'packages/contracts/dist/index'],
  ['root', facade, 'packages/engine/dist/index'],
  ['webgpu', gpuFacade, 'packages/engine/dist/web/webgpu'],
  ['runtime', runtimeFacade, 'packages/runtime/dist/index'],
];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  for (const name of meshPrivate) if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted)) throw new Error(`${entry}: private Mesh authority leaked: ${name}`);
  if (/\bmeshDisplayState\b/.test(declaration + '\n' + emitted)) throw new Error(`${entry}: private Mesh state module leaked`);
}
if (typeof runtimeFacade.Mesh2D !== 'function') throw new Error('runtime: public Mesh2D singleton missing');
if (typeof facade.Mesh2D !== 'function') throw new Error('root: public Mesh2D singleton missing');
if (facade.Mesh2D !== runtimeFacade.Mesh2D) throw new Error('root: Mesh2D runtime identity mismatch');
for (const [entry, values] of [['contracts', contractsFacade], ['webgpu', gpuFacade]]) if ('Mesh2D' in values) throw new Error(`${entry}: public Mesh2D value belongs only to runtime/root`);
for (const [entry, declarationPath, target] of [
  ['root', 'packages/engine/dist/index.d.ts', '@egret/runtime'],
  ['runtime', 'packages/runtime/dist/index.d.ts', './Mesh2D.js'],
]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  const exports = [...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].flatMap(match => match[2].split(',').filter(name => name.trim() === 'Mesh2D').map(() => ({typeOnly:!!match[1], target:match[3]})));
  if (exports.length !== 1 || exports[0].typeOnly || exports[0].target !== target) throw new Error(`${entry}: exact Mesh2D value declaration re-export mismatch`);
}
// NLB1 forwards one canonical value and one erased options type on its owners.
if (typeof runtimeFacade.NineSliceBitmap !== 'function' || facade.NineSliceBitmap !== runtimeFacade.NineSliceBitmap) throw new Error('NLB1: root/runtime singleton identity mismatch');
for (const [entry, values, prefix, target] of [
  ['root', facade, 'packages/engine', '@egret/runtime'],
  ['runtime', runtimeFacade, 'packages/runtime', './NineSliceBitmap.js'],
]) {
  if ('NineSliceBitmapOptions' in values) throw new Error(entry + ': NLB1 options must be erased');
  for (const relative of [prefix + '/src/index.ts', prefix + '/dist/index.d.ts', prefix + '/dist/index.js']) {
    const code = readFileSync(path.join(root, relative), 'utf8');
    const ports = [...code.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)]
      .flatMap(match => match[2].split(',').map(member => ({ member: member.trim(), typeOnly: !!match[1], target: match[3] })));
    for (const [name, typeOnly] of [['NineSliceBitmap', false], ['NineSliceBitmapOptions', true]]) {
      const named = ports.filter(port => new RegExp('\\b' + name + '\\b').test(port.member));
      const expected = typeOnly && relative.endsWith('.js') ? 0 : 1;
      if (named.length !== expected || named.some(port => port.member !== name || port.typeOnly !== typeOnly || port.target !== target)) throw new Error(relative + ': NLB1 canonical barrel forwarding mismatch: ' + name);
    }
  }
}
// Other existing public routes keep their current surface and no panel authority.
for (const [entry, values, emittedEntry] of [
  ...m15ResourceEntries,
  ['contracts', contractsFacade, 'packages/contracts/dist/index'],
  ['webgpu', gpuFacade, 'packages/engine/dist/web/webgpu'],
  ['project', projectFacade, 'packages/project/dist/index'],
  ['project/spine', spinePlanFacade, 'packages/project/dist/spine/index'],
  ['runtime/text', await import('@egret/runtime/text'), 'packages/runtime/dist/text/index'],
  ['engine/text', await import('@egret/engine/text'), 'packages/engine/dist/text'],
  ['web/text', await import('@egret/engine/web/text'), 'packages/engine/dist/web/text'],
  ['web/input', await import('@egret/engine/web/input'), 'packages/engine/dist/web/input'],
  ['web/image', await import('@egret/engine/web/image'), 'packages/engine/dist/web/image'],
]) {
  const code = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8') + '\n' + readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  if (Object.values(values).includes(runtimeFacade.NineSliceBitmap) || /\b(?:NineSliceBitmap|NineSliceBitmapOptions)\b/.test(code)) throw new Error(entry + ': NLB1 panel surface belongs only to runtime/root');
}
const nineSliceBitmapDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/NineSliceBitmap.d.ts'), 'utf8');
const nineSliceBitmapDeclaredNames = [...nineSliceBitmapDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
if (JSON.stringify(nineSliceBitmapDeclaredNames) !== JSON.stringify(['NineSliceBitmap', 'NineSliceBitmapOptions'])) throw new Error('runtime: NLB1 exact leaf declaration surface mismatch');
// The content slot may publish only this exact private visual revision edge.
// Resource/display classes remain type-only; other imports keep their refusal.
const meshRevisionImport = 'import { recordVisualChange, VISUAL_CONTENT, VISUAL_BINDING } from "./displayVisualState.js";';
const meshSourceRaw = readFileSync(path.join(root, 'packages/runtime/src/meshDisplayState.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const meshEmittedRaw = readFileSync(path.join(root, 'packages/runtime/dist/meshDisplayState.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const revisionSourceCount = meshSourceRaw.split(meshRevisionImport).length - 1;
const revisionEmittedCount = meshEmittedRaw.split(meshRevisionImport).length - 1;
if (revisionSourceCount > 1 || revisionSourceCount !== revisionEmittedCount) throw new Error('runtime: Mesh revision import must match source and emission exactly once');
const meshStateSource = meshSourceRaw.replace(meshRevisionImport, '');
for (const match of meshStateSource.matchAll(/\bimport\b/g)) if (!/^import\s+type\b/.test(meshStateSource.slice(match.index))) throw new Error('runtime: Mesh state source imports must be type-only');
const meshStateEmitted = meshEmittedRaw.replace(meshRevisionImport, '');
if (/\bimport\b|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*["']/.test(meshStateEmitted)) throw new Error('runtime: Mesh state emitted value import/backedge');
const meshStateDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/meshDisplayState.d.ts'), 'utf8');
const meshStateNames = [...meshStateDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
if (JSON.stringify(meshStateNames) !== JSON.stringify([...meshPrivate].sort())) throw new Error('runtime: Mesh state private declaration surface mismatch');
// Task 5 entry controls; Mesh guards above retain their existing reasons.
const texturedPrivate = ['registerSharedFrame', 'readOwnedSharedFrame', 'registerDetachedGraphicsCapture', 'readDetachedGraphicsCapture', 'sharedRenderFrame2DBrand', 'CapturedEngineFramePorts', 'startEngine', 'referencedTuples', 'flattenClips', 'readMeshCaptureImage', 'observeRejectedRenderResult'];
const texturedPrivateModules = ['texturedFrameState', 'meshCaptureSnapshot'];
const texturedWorkspaceNames = ['collectSharedFrameContent', 'CapturedSharedContent2D'];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  for (const name of texturedPrivate) if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted)) throw new Error(`${entry}: private textured-frame authority leaked: ${name}`);
  for (const name of texturedPrivateModules) if (new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted)) throw new Error(`${entry}: private textured-frame module leaked: ${name}`);
  if (entry !== 'runtime') for (const name of texturedWorkspaceNames) if (name in values || new RegExp(`\\b${name}\\b`).test(declaration + '\n' + emitted)) throw new Error(`${entry}: textured-frame workspace port leaked: ${name}`);
}
const texturedRegistryEmitted = readFileSync(path.join(root, 'packages/engine/dist/internal/texturedFrameState.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
if (/\bimport\b|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*["']/.test(texturedRegistryEmitted)) throw new Error('engine: completed-frame registry emitted import/backedge');

// New typed GPU host ports stay on their explicit entry; private implementation
// names and module paths cannot be hidden by a public alias or type-only export.
const privateTexturedGPU = [
  'TexturedPreparationLimits2D', 'TexturedPreparationSnapshot2D', 'TexturedPreparationBudget2D',
  'MeshPoint2D', 'MeshClipPolicy2D', 'createMeshClipPolicy2D', 'MeshStageCounters2D',
  'PreparedMesh2D', 'attachTexturedMeshAttributes2D', 'prepareTexturedMesh2D',
  'PackedTexturedMesh2D', 'TexturedMeshPackingAllocationError', 'packTexturedMesh2D',
  'AdmittedTexturedCommand2D', 'TexturedFrameAdmission2D', 'PreparedTexturedDraw2D', 'prepareTexturedDraws2D',
  'TexturedFrameAdmissionOptions2D', 'TexturedFrameAdmissionError2D', 'admitTexturedFrame2D',
  'noteOwnedPreparationFailure', 'runOwnedPreparationScope',
  'TexturedSubmissionStorageOptions2D', 'TexturedSubmissionHardware2D', 'TexturedSubmissionOwnerSnapshot2D',
  'TexturedSubmissionRequest2D', 'TexturedDrawStorage2D', 'TexturedSubmissionStorage2D',
  'PackedTexturedDraw2D', 'TexturedPayloadOperations2D', 'TexturedSubmissionAdmissionError2D',
  'isTexturedSubmissionAdmissionError2D', 'planTexturedSubmissionStorage2D', 'FIRST_PARTY_OPERATIONS',
  'TexturedSubmissionPlan2D', 'prepareTexturedSubmission2D',
  'PackedTexturedPayload2D', 'packTexturedDrawPayloads2D', 'materializeTexturedSubmission2D',
  'createWebGPUBufferPool', 'SubmissionBufferRole', 'SubmissionBufferRequest', 'BufferHandle',
  'SubmissionBufferLease', 'BufferReusePlan', 'BufferReturnPlan', 'WebGPUBufferPool',
  'createWebGPUBindingCache', 'DrawBindingKey', 'DrawBindingCandidate', 'WebGPUBindingCache',
  'planTexturedImageProjections', 'createWebGPUTexturedPipeline', 'createWebGPUTexturedMeshPipeline', 'encodeWebGPUTexturedMesh',
  'TEXTURED_MODE', 'TEXTURED_OWNERS', 'TEXTURED_OPTIONS', 'TEXTURED_FUNCTIONS', 'TEXTURED_LIMITS',
  'SharedSubmissionPlan2D', 'TexturedConfiguration', 'TexturedWebGPUConfiguration', 'admitTexturedWebGPUOptions',
  'createTexturedWebGPUHostInternal',
  'TEXTURED_SCENE_MODE','TexturedB1WebGPUHost','createTexturedB1WebGPUHostInternal','createTexturedB1WebGPUHost',
  'renderSceneTexturedOwnedFrame','packTexturedSubmission2D','TexturedSceneReservation2D',
];
const privateTexturedGPUModules = [
  'texturedPreparationBudget2D', 'prepareTexturedMesh2D', 'packTexturedMesh2D',
  'prepareTexturedDraws2D', 'admitTexturedFrame2D', 'ownedPreparationFailure2D',
  'prepareTexturedSubmission2D', 'texturedWebGPUOptions', 'webgpuTexturedPass', 'webgpuTexturedMeshPass',
  'webgpuBufferPool', 'webgpuBindingCache',
];
const publicTexturedGPUTypes = ['TexturedWebGPUHost', 'TexturedWebGPUHostOptions', 'TexturedWebGPUHostStatus'];
const sharedGPUTypes = ['SharedWebGPUHost','SharedWebGPUHostOptions','SharedWebGPUHostStatus','SharedWebGPUReadback'];
const completeGPUValues = ['createSharedWebGPUHost'];
for (const [entry, values, emittedEntry] of meshEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  const text = declaration + '\n' + emitted;
  for (const name of privateTexturedGPU) if (name in values || new RegExp('\\b'+name+'\\b').test(text)) throw new Error(entry+': private textured GPU port leaked: '+name);
  for (const name of privateTexturedGPUModules) if (new RegExp('\\b'+name+'\\b').test(text)) throw new Error(entry+': private textured GPU module leaked: '+name);
  if (entry !== 'webgpu') for (const name of publicTexturedGPUTypes) if (name in values || new RegExp('\\b'+name+'\\b').test(text)) throw new Error(entry+': GPU-only textured host type leaked: '+name);
}
if (JSON.stringify(Object.keys(gpuFacade)) !== JSON.stringify(completeGPUValues)) throw new Error('webgpu facade leaks private helpers');
const gpuExport = JSON.parse(readFileSync(path.join(root, 'packages/engine/package.json'), 'utf8')).exports['./webgpu'];
if (JSON.stringify(gpuExport) !== JSON.stringify({types:'./dist/web/webgpu.d.ts',import:'./dist/web/webgpu.js'})) throw new Error('webgpu export mapping mismatch');
if (completeGPUValues.some(name => name in facade)) throw new Error('GPU factory leaks into the root entry');
const imageValues = ['IMAGE_LIMITS_2D', 'copyImageData2DPixels', 'createImageData2D', 'isImageData2D'];
const geometryValues = ['createTexturedGeometry2D', 'isTexturedGeometry2D'];
const geometryTypes = ['TexturedFloatArray2D', 'TexturedIndexArray2D', 'TexturedGeometry2DInput', 'TexturedGeometry2D'];
const contractValues = [...imageValues, ...geometryValues].sort();
const sharedContractValues = ['createSharedMaterial2D','createSharedGeometry2D','isSharedMaterial2D','isSharedGeometry2D','SHARED_FRAME_PROFILE_2D'];
// The one written sRGB byte table, shared by the runtime, the engine core and rendering. It is not an engine entry value.
const colorContractValues = ['decodeSRGBByte'];
const completeContractValues = [...contractValues,...sharedContractValues,...colorContractValues].sort();
if (JSON.stringify(Object.keys(contractsFacade)) !== JSON.stringify(completeContractValues)) throw new Error('contracts: executable image/geometry export surface mismatch');
for (const name of imageValues) if (facade[name] !== contractsFacade[name]) throw new Error(`engine: image contract identity mismatch: ${name}`);
for (const name of geometryValues) if (typeof contractsFacade[name] !== 'function' || facade[name] !== contractsFacade[name]) throw new Error(`engine: geometry contract identity mismatch: ${name}`);
for (const name of colorContractValues) if (typeof contractsFacade[name] !== 'function' || name in facade || name in gpuFacade) throw new Error(`contracts: sRGB byte table leaked or missing: ${name}`);
// Exact accepted Mesh root plus the opt-in factory and shared literal.
const texturedRootValues = ['Engine', 'createEngine', 'createEngineForProfile', 'animate', 'CancellationController', 'EgretError', 'describeErrorCode', 'setErrorLanguage', 'getErrorLanguage', 'Event', 'createEventType', 'EventDispatcher', 'DisplayObject', 'DisplayObjectContainer', 'Scope', 'Stage', 'AssetManager', 'AssetLease', 'createAssetType', 'createAssetRef', 'Sprite', 'Graphics', 'Shape', 'Point', 'Rectangle', 'Matrix', 'createTimer', 'after', ...imageValues, ...geometryValues, 'Texture', 'createTexture', 'isTexture', 'Bitmap', 'Mesh2D', 'NineSliceBitmap', 'createSequenceClip', 'SequencePlayer', 'ByteReader', 'BYTE_READER_LIMITS', 'ByteWriter', 'BYTE_WRITER_LIMITS', 'createNineSliceGeometry2D','createSpriteSheet'].sort();
const completeRootValues = [...texturedRootValues,'createSharedMaterial2D','createSharedGeometry2D','SHARED_FRAME_PROFILE_2D','createTextureView'].sort();
if (typeof facade.createEngineForProfile !== 'function' || JSON.stringify(Object.keys(facade)) !== JSON.stringify(completeRootValues)) throw new Error('root: executable textured-frame export surface mismatch');
// The legacy and textured frame records were removed; no entry may present their names again.
const removedFrameTypes = ['RenderFrame2D', 'RenderCommand2D', 'RectangleCommand2D', 'ImageCommand2D', 'RenderHostAdapter', 'TexturedFrameProfile2D', 'TexturedMeshCommand2D', 'TexturedRenderCommand2D', 'TexturedRenderFrame2D', 'TexturedRenderHostAdapter', 'TEXTURED_FRAME_PROFILE_2D'];
for (const [entry, values, declarationPath] of [['contracts', contractsFacade, 'packages/contracts/dist/index.d.ts'], ['root', facade, 'packages/engine/dist/index.d.ts'], ['runtime', runtimeFacade, 'packages/runtime/dist/index.d.ts']]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  // Exported names only: Matrix2D, Rectangle2D and ClipRectangle2D still come from the module RenderFrame2D.
  const names = [...declaration.matchAll(/export(?:\s+type)?\s*\{([^}]+)\}/g)].flatMap(match => match[1].split(',').map(name => name.trim().split(/\s+as\s+/).pop()));
  for (const name of removedFrameTypes) if (name in values || names.includes(name)) throw new Error(`${entry}: removed frame record presented again: ${name}`);
}

for (const [entry, values, declarationPath] of [
  ['contracts', contractsFacade, 'packages/contracts/dist/index.d.ts'],
  ['root', facade, 'packages/engine/dist/index.d.ts'],
]) {
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  const types = [...declaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match => match[1].split(',').map(name => name.trim()));
  for (const name of geometryTypes) if (name in values || types.filter(type => type === name).length !== 1) throw new Error(`${entry}: geometry type-only export mismatch: ${name}`);
}
// The owned value module exposes precisely the six specified names. Its private
// identity symbol/registry and capacity policy are not public declarations.
const geometryDeclaration = readFileSync(path.join(root, 'packages/contracts/dist/TexturedGeometry2D.d.ts'), 'utf8');
const geometryDeclaredNames = [...geometryDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
if (JSON.stringify(geometryDeclaredNames) !== JSON.stringify([...geometryTypes, ...geometryValues].sort())) throw new Error('contracts: geometry declaration surface mismatch');
// Private rectangle and future mixed/image preparation ports remain unavailable
// on every public entry, in runtime values and emitted declaration exports.
const privateRendering = ['RectangleFrame2D', 'copyFrame2D', 'copyCanvasFrame', 'prepareRectangles2D', 'FrameCopyOptions', 'RectanglePreparationOptions', 'PreparedRectangles2D', 'FrameCopyError', 'FrameInputReadError', 'GeometryPreparationError', 'copyMixedFrame2D', 'imageFrameBudget', 'prepareImages2D', 'packImageVertices2D', 'CapturedContent2D', 'collectFrameContent', 'Matrix4', 'Vector4', 'Math3DErrorCode', 'Math3DError', 'createMatrix4', 'createVector4', 'multiplyMatrix4', 'transformHomogeneous4', 'DepthRange3D', 'DepthDirection3D', 'DepthConvention3D', 'Projection3D', 'createPerspectiveProjection3D', 'createOrthographicProjection3D', 'MeshGeometry3D', 'MeshGeometry3DErrorCode', 'MeshGeometry3DError', 'MeshGeometry3DErrorOrigin', 'createMeshGeometry3D', 'isMeshGeometry3D', 'getMeshGeometry3DErrorOrigin', 'PackedMeshGeometry3D', 'MeshPacking3DErrorCode', 'MeshPacking3DErrorOrigin', 'MeshPacking3DError', 'packMeshGeometry3D', 'getMeshPacking3DErrorOrigin', 'SceneProjectionInput3D', 'SceneDrawInput3D', 'SceneInput3D', 'SceneDraw3D', 'SceneFrame3D', 'createSceneFrame3D', 'isSceneFrame3D', 'Scene3DErrorOrigin', 'Scene3DErrorCode', 'Scene3DError', 'getScene3DErrorOrigin', 'B1SceneStatus', 'B1WebGPUHost', 'createB1WebGPUHost', 'createB1WebGPUHostInternal', 'B1BuiltinProtocol', 'getBuiltinB1Protocol', 'isBuiltinB1Protocol', 'createWebGPUMeshPipeline', 'encodeWebGPUMesh'];
const privateCapture = ['isStageRoot', 'CaptureImageBudget', 'BitmapCaptureState', 'bitmapCaptureState', 'readBitmapImage', 'TextureSnapshot2D', 'readTextureSnapshot', 'isAssetLease', 'readAssetLeaseValue'];
const privateCoordinates = ['composeDisplayTransform', 'queryDisplayPoint', 'invertCoordinatePoint', 'decodeFiniteDyadic', 'sumDyadicProducts', 'roundDyadicRatio', 'Dyadic'];
const privateBounds = ['queryDisplayBounds', 'hasBitmapState', 'readBitmapState', 'writeBitmapState', 'childCountOf', 'childAtOf'];
for (const [entry, values] of [['contracts', contractsFacade], ['root', facade], ['webgpu', gpuFacade]]) {
  const declarationPath = entry === 'contracts' ? 'packages/contracts/dist/index.d.ts' : entry === 'root' ? 'packages/engine/dist/index.d.ts' : 'packages/engine/dist/web/webgpu.d.ts';
  const declaration = readFileSync(path.join(root, declarationPath), 'utf8');
  for (const name of [...privateRendering, ...privateCapture, ...privateCoordinates, ...privateBounds]) if (name in values || new RegExp(`\\b${name}\\b`).test(declaration)) throw new Error(`${entry}: private rendering port leaked: ${name}`);
}
const runtimeDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/index.d.ts'), 'utf8');
if (typeof runtimeFacade.collectSharedFrameContent !== 'function' || !/export type\s*\{\s*CapturedSharedContent2D\s*\}/.test(runtimeDeclaration)) throw new Error('runtime: low-level capture port missing');
for (const name of [...privateCapture, ...privateCoordinates, ...privateBounds]) if (name in runtimeFacade || new RegExp(`\\b${name}\\b`).test(runtimeDeclaration)) throw new Error(`runtime: private authority leaked: ${name}`);
for (const internal of ["collectFrameCommands", "createScope", "createStage", "constructEngine", "createAssetManager", "createAssetLease", "revokeAssetLease", "assertAssetRef", "assertAssetType", "reportDiagnostic", "bind", "engineOf", "ownerOf"]) {
  if (internal in facade) throw new Error(`Internal lifecycle port leaked: ${internal}`);
}
// Keep retained private-port reasons above this exact type-only facade check.
const m15SessionTypes = ['SharedDeviceSessionState','SharedDeviceSessionStatus','SharedHostResourceStatus'];
const m15UploadTypes = ['SharedFrameUploadOptions','SharedFrameUploadReady','SharedFrameSubmission','SharedFrameUpload'];
const m15SharedHostTypes = [...m15SessionTypes,...m15UploadTypes];
const m15SharedHostTypeClauses = "export type { SharedDeviceSessionState, SharedDeviceSessionStatus, SharedHostResourceStatus } from './sharedDeviceSession.js'; export type { SharedFrameUploadOptions, SharedFrameUploadReady, SharedFrameSubmission, SharedFrameUpload } from './sharedFrameUpload.js';";
// The kept layers of the shared WebGPU Host, as the WebGL2 entry has them.
const gpuLayerTypes = ['SharedWebGPULayer2D','SharedWebGPULayerEffect2D','SharedWebGPULayerPlacement2D','SharedWebGPULayerStatus'];
const expectedGPUTypeNames = [
  'WebGPUHostState', 'WebGPUHostErrorCode', 'WebGPUHostFailure',
  'WebGPUHostDiagnostic', 'WebGPUHostOptions', 'WebGPUReadback', 'WebGPUHostStatus',
  ...sharedGPUTypes, ...gpuLayerTypes, ...m15SharedHostTypes,
].sort();
const gpuDeclaration = readFileSync(path.join(root, 'packages/engine/dist/web/webgpu.d.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const actualGPUTypeNames = [...gpuDeclaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match => match[1].split(',').map(name => name.trim())).sort();
const actualGPUValueNames = [...gpuDeclaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)].flatMap(match => match[1].split(',').map(name => name.trim())).sort();
const gpuDeclarationRemainder = gpuDeclaration.replace(/export(?: type)?\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g, '').trim();
if (JSON.stringify(actualGPUTypeNames) !== JSON.stringify(expectedGPUTypeNames) || JSON.stringify(actualGPUValueNames) !== JSON.stringify(completeGPUValues) || gpuDeclarationRemainder) throw new Error('webgpu: exact type-only host export surface mismatch');


// M1.3 has one explicit shared profile; the retained checks above are unchanged.
// No contract guard, captured-frame authority or GPU helper is a root SDK port.
const sharedContractTypeModules = {
  SharedMaterial2D:['SharedMaterialInput2D','SharedMaterial2D'],
  SharedGeometry2D:['SharedFloatArray2D','SharedIndexArray2D','SharedGeometryInput2D','SharedGeometry2D'],
  TextureViewRegion2D:['TextureViewRegionInput2D','TextureViewRegion2D'],
  SharedRenderFrame2D:['SharedFrameProfile2D','SharedOutputAlpha2D','SharedBlendSpace2D','SharedFrameOptions2D','SharedPage2D','SharedRegion2D','SharedDrawState2D','SharedRectangleCommand2D','SharedImageCommand2D','SharedMeshCommand2D','SharedBarrierCommand2D','SharedEffect2D','SharedGlow2D','SharedRenderCommand2D','SharedRenderFrame2D','SharedRenderHostAdapter'],
};
function sharedForward(text,name,typeOnly,target,file) {
  const rows=[...text.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)]
    .flatMap(match=>match[2].split(',').map(member=>({member:member.trim(),typeOnly:!!match[1],target:match[3]})))
    .filter(row=>new RegExp('\\b'+name+'\\b').test(row.member));
  if(rows.length!==1||rows[0].member!==name||rows[0].typeOnly!==typeOnly||rows[0].target!==target)
    throw new Error('M13: canonical shared forwarding mismatch: '+file+'/'+name);
}
for(const [leaf,names]of Object.entries(sharedContractTypeModules)) {
  const declared=readFileSync(path.join(root,'packages/contracts/dist/'+leaf+'.d.ts'),'utf8');
  const values=leaf==='SharedMaterial2D'?['createSharedMaterial2D','isSharedMaterial2D']:leaf==='SharedGeometry2D'?['createSharedGeometry2D','isSharedGeometry2D']:leaf==='SharedRenderFrame2D'?['SHARED_FRAME_PROFILE_2D']:[];
  // A local alias is an export even without a new declaration. Only TypeScript's
  // empty module marker is permitted alongside the enumerated declarations.
  const exportText = declared.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  if (/\bexport\s+(?:type\s+)?\*/.test(exportText)
      || [...exportText.matchAll(/\bexport\s+(type\s+)?\{([^}]*)\}([^;\n]*)/g)].some(match => match[1] || match[2].trim() || match[3].trim()))
    throw new Error('M13: exact shared contract leaf mismatch: '+leaf);
  const exported=[...declared.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match=>match[1]).sort();
  if(JSON.stringify(exported)!==JSON.stringify([...names,...values].sort()))throw new Error('M13: exact shared contract leaf mismatch: '+leaf);
  for(const [owner,target]of [['contracts','./'+leaf+'.js'],['engine','@egret/contracts']])for(const relative of ['src/index.ts','dist/index.d.ts']) {
    const file='packages/'+owner+'/'+relative,text=readFileSync(path.join(root,file),'utf8');
    for(const name of names)sharedForward(text,name,true,target,file);
    for(const name of values.filter(name=>owner==='contracts'||!name.startsWith('isShared')))sharedForward(text,name,false,target,file);
  }
}
for(const name of ['createSharedMaterial2D','createSharedGeometry2D'])if(typeof contractsFacade[name]!=='function'||facade[name]!==contractsFacade[name])throw new Error('M13: shared contract factory identity mismatch: '+name);
if(contractsFacade.SHARED_FRAME_PROFILE_2D!=='egret.shared-frame2d/1'||facade.SHARED_FRAME_PROFILE_2D!==contractsFacade.SHARED_FRAME_PROFILE_2D)throw new Error('M13: shared profile literal mismatch');
for(const name of ['isSharedMaterial2D','isSharedGeometry2D']) {
  if(typeof contractsFacade[name]!=='function')throw new Error('M13: contracts shared brand guard missing: '+name);
  for(const [entry,values,stem]of meshEntries.filter(row=>row[0]!=='contracts')) {
    const text=readFileSync(path.join(root,stem+'.d.ts'),'utf8')+'\n'+readFileSync(path.join(root,stem+'.js'),'utf8');
    if(name in values||new RegExp('\\b'+name+'\\b').test(text))throw new Error('M13: shared brand guard leaked outside contracts: '+entry);
  }
}
if(typeof runtimeFacade.createTextureView!=='function'||facade.createTextureView!==runtimeFacade.createTextureView)throw new Error('M13: TextureView factory identity mismatch');
for(const [owner,target]of [['runtime','./Texture.js'],['engine','@egret/runtime']])for(const relative of ['src/index.ts','dist/index.d.ts','dist/index.js']) {
  const file='packages/'+owner+'/'+relative;sharedForward(readFileSync(path.join(root,file),'utf8'),'createTextureView',false,target,file);
}
for(const relative of ['src/index.ts','dist/index.d.ts','dist/index.js']) {
  const file='packages/runtime/'+relative,text=readFileSync(path.join(root,file),'utf8');
  sharedForward(text,'collectSharedFrameContent',false,'./sharedFrameCapture.js',file);
  if(!relative.endsWith('.js'))sharedForward(text,'CapturedSharedContent2D',true,'./sharedFrameCapture.js',file);
}
const sharedMeshDeclaration=readFileSync(path.join(root,'packages/runtime/dist/Mesh2D.d.ts'),'utf8').replace(/\s+/g,'');
for(const exact of ['exportdeclareclassMesh2D<GextendsTexturedGeometry2D|SharedGeometry2D=TexturedGeometry2D>extendsDisplayObject{','constructor(textureLease:AssetLease<Texture>,geometry:G);','getgeometry():G|undefined;','setContent(textureLease:AssetLease<Texture>,geometry:G):void;'])
  if(sharedMeshDeclaration.split(exact).length!==2)throw new Error('M13: Mesh2D canonical generic contract mismatch');
for(const [entry,values,stem]of meshEntries.filter(row=>row[0]!=='webgpu')) {
  const text=readFileSync(path.join(root,stem+'.d.ts'),'utf8')+'\n'+readFileSync(path.join(root,stem+'.js'),'utf8');
  for(const name of sharedGPUTypes)if(name in values||new RegExp('\\b'+name+'\\b').test(text))throw new Error('M13: shared GPU type leaked outside optional entry: '+entry);
}
for(const relative of ['web/webgpu.ts','dist/web/webgpu.d.ts','dist/web/webgpu.js']) {
  const file='packages/engine/'+relative,text=readFileSync(path.join(root,file),'utf8');
  sharedForward(text,'createSharedWebGPUHost',false,'./WebGPUHost.js',file);
  if(!relative.endsWith('.js'))for(const name of sharedGPUTypes)sharedForward(text,name,true,'./WebGPUHost.js',file);
}
const privateSharedGPU = ["SharedStorageLimits2D","SharedStorageFees2D","SharedReadbackLayout2D","SharedStoragePlan2D","planSharedStorageFees2D","withSharedReadbackLayout2D","createRetentionLedger","RetentionRequestBase","KeyedRetentionRequest","LedgerHandle","LedgerLease","LedgerPlan","LedgerReturnPlan","RetentionLedgerStatus","RetentionSettlement","RetentionLedger","MeshPacking3DError","MeshPacking3DErrorCode","MeshPacking3DErrorOrigin","PackedMeshGeometry3D","PackedSharedDraw2D","PackedSharedEntry2D","PreparedSharedBarrier2D","PreparedSharedBatchPlan2D","PreparedSharedDraw2D","PreparedSharedEntry2D","PreparedSharedFrame2D","RetentionBufferRequest","RetentionHandle","RetentionLease","RetentionPlan","RetentionRequest","RetentionReturnPlan","RetentionTargetRequest","SHARED_BLENDS","SharedB1BuiltinProtocol","SharedDrawCommand2D","SharedOwnerSnapshot2D","SharedPoint2D","SharedPreparationError","SharedPreparationOptions2D","SharedSceneStorage2D","SharedStorageError2D","SharedSubmissionStorage2D","SharedWebGPUConfiguration","WebGPURetentionPool","admitSharedWebGPUOptions","checkSharedCapacity2D","copySharedPagePixels","createSharedResolvePipeline","createSharedWebGPUMeshPipeline","createSharedWebGPUPipeline","createWebGPURetentionPool","decodeSharedSRGB","encodeSharedSRGB","encodeSharedWebGPUMesh","getBuiltinSharedB1Protocol","getSharedMeshPacking3DErrorOrigin","isBuiltinSharedB1Protocol","materializeSharedPages2D","packSharedDraws2D","packSharedMeshGeometry3D","packSharedSubmission2D","planSharedSubmission2D","prepareSharedBatches2D","prepareSharedDraws2D","qualifySharedUV","sharedFailure"];
privateSharedGPU.push("SharedResourcePending2D","SharedResourceImages2D","SharedResourceTotals2D","SharedResourceStatusInput2D","createPageCopyDiagnostics","createUnknownNativeDiagnostics","createReuseDiagnostics","createPendingHighWater","createImagesHighWater","createResourceTotals","raisePendingHighWater","raiseImagesHighWater","addResourceTotal","sharedResourceStatus");
privateSharedGPU.push("attachSharedSceneCardSources2D","attachSharedSceneSources2D","packSharedSceneCardUniform3D","createSharedWebGPUCardPipeline","createSharedWebGPUTexturedMeshPipeline","packSharedSceneLambertUniform3D","createSharedWebGPULambertMeshPipeline");
privateSharedGPU.push("sharedFrameProfileRefusal2D","sharedBackingExtent2D","sharedEffectSlots2D","walkSharedEffects2D","SharedEffectWalk2D");
privateSharedGPU.push("SharedLayerEffectInput2D","SharedLayerEffect2D","SharedLayerRead2D","readSharedLayerEffect2D","readSharedLayerPlacement2D","sharedLayerBakeRefusal2D","createSharedWebGPULayerPipeline","SHARED_LAYER_UNIFORM_BYTES");
privateSharedGPU.push("SharedLayerRevision2D","SharedLayerSlot2D","SharedLayerWrite2D","SharedLayerWritePort2D","SharedLayerLedger2D");
const privateSharedModules = ["sharedSubmissionStorage2D","sharedRetentionLedger","sharedResourceDiagnostics","sharedLayers2D","sharedLayerLedger2D","packSharedDraws2D","packSharedMeshGeometry3D","prepareSharedDraws2D","prepareSharedSubmission2D","preparedSharedBatches2D","sharedB1","sharedColor2D","sharedHostDeferred","sharedWebGPUOptions","webgpuRetentionPool","webgpuSharedMeshPass","webgpuSharedPass","webgpuSharedResolvePass"];
for(const [entry,values,stem]of meshEntries) {
  const text=readFileSync(path.join(root,stem+'.d.ts'),'utf8')+'\n'+readFileSync(path.join(root,stem+'.js'),'utf8');
  for(const name of [...privateSharedGPU,...privateSharedModules])if(name in values||new RegExp('\\b'+name+'\\b').test(text))throw new Error('M13: private shared helper leaked: '+entry+'/'+name);
}
// M13_SHARED_SURFACE_END

// T1 adds one exact explicit DOM-free entry. Every retained rule above remains.
const textPublicTypes = [
  'TextRasterRequestInput','TextSourceLine','TextRasterRequest','TextBounds2D','TextLineMetricsInput',
  'TextPlanInput','TextLineMetrics','TextRasterPlacement','TextRasterMetrics','TextRasterPlan','TextRasterLimits',
  'TextMeasureContext','TextRasterContext','TextRasterProvider','TextRasterCacheOptions','TextRasterAcquireOptions',
  'PreparedTextRaster','TextRasterCacheStatus','TextRasterCache',
];
const textPrivate = [
  'registerAssetManagerOwner','requireAssetManagerOwner','beginTextCacheCreation','commitTextCacheLifetime',
  'markAssetManagerOwnerClosed','closeOwnedTextCache','observeAssetLeaseRetirement',
  'TextValueInvocation','TextValueFailureCode','TextValueFailure','TextRasterRequestSnapshot','TextRasterRequestSummary',
  'createTextValueInvocation','closeTextValueInvocation','createTextValueFailure','takeTextValueFailure',
  'snapshotTextRasterRequest','summarizeTextRasterRequest','createOwnedTextRasterRequest',
  'isOwnedTextRasterRequest','requireOwnedTextRasterRequest','matchesTextRasterRequestSummary',
  'TextRasterPlanIssuer','createTextRasterPlanIssuer','closeTextRasterPlanIssuer','readIssuedTextRasterPlan','requireIssuedTextRasterPlan',
  'TextBudgetLimits','TextBudgetCounters','TextBudgetDelta','TextBudgetFailure','TextBudget','TEXT_BUDGET_DEFAULTS','TEXT_BUDGET_MINIMA',
  'requestBrand','planBrand','cacheBrand',
  'registerTextFieldEngine','requireTextFieldEngine','TextFieldEnginePort',
  'createTextFieldLeaf','TextFieldLeaf','TextFieldCachePort','createTextFieldRequestInput',
  'TextFieldCommittedDisplay','TextFieldDisplayState','hasTextFieldState','readTextFieldState','writeTextFieldState','assertTextFieldScope',
];
const runtimeText = await import('@egret/runtime/text');
const engineText = await import('@egret/engine/text');
const canvasText = await import('@egret/engine/web/text');
const textEntries = [...meshEntries,
  ['runtime/text',runtimeText,'packages/runtime/dist/text/index'],
  ['engine/text',engineText,'packages/engine/dist/text'],
  ['engine/web/text',canvasText,'packages/engine/dist/web/text'],
];
// Engine-owned clock extends only the root type surface. Preserve every retained
// reason above; admission and owner helpers remain same-package private details.
const clockPublicTypes = ['GameClockOptions','GameClockState','GameClockTick','GameClockHandler','GameClock','GameClockSubscription'];
const clockPrivate = ['admitGameClockOptions','createGameClockOwner','AdmittedGameClockOptions','GameClockContext','GameClockOwner','clockBrand','subscriptionBrand','createGameClock'];
for (const [entry, values, emittedEntry] of [...textEntries, ['project',projectFacade,'packages/project/dist/index']]) {
  const declaration = readFileSync(path.join(root,emittedEntry+'.d.ts'),'utf8');
  const emitted = readFileSync(path.join(root,emittedEntry+'.js'),'utf8');
  const source = declaration+'\n'+emitted;
  for (const name of clockPrivate) if (name in values || new RegExp('\\b'+name+'\\b').test(source)) throw new Error(`${entry}: private clock authority leaked: ${name}`);
  if (/["'][^"']*(?:^|\/)gameClock(?:\.js|["'])/.test(source)) throw new Error(`${entry}: private clock module leaked`);
  if (entry !== 'root') {
    for (const name of clockPublicTypes) if (name in values || new RegExp('\\b'+name+'\\b').test(source)) throw new Error(`${entry}: Engine-only clock type leaked: ${name}`);
    if (/["'][^"']*(?:^|\/)gameClockTypes(?:\.js|["'])/.test(source)) throw new Error(`${entry}: Engine-only clock types module leaked`);
  } else {
    const clockPorts = [...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(match => match[3] === './gameClockTypes.js');
    if (clockPorts.length !== 1 || !clockPorts[0][1] || JSON.stringify(clockPorts[0][2].split(',').map(name=>name.trim()).sort()) !== JSON.stringify([...clockPublicTypes].sort()) || clockPublicTypes.some(name=>name in values)) throw new Error('root: exact clock type-only export surface mismatch');
  }
}
for (const [entry,values,emittedEntry] of textEntries) {
  const declaration=readFileSync(path.join(root,emittedEntry+'.d.ts'),'utf8');
  const emitted=readFileSync(path.join(root,emittedEntry+'.js'),'utf8');
  const source=declaration+'\n'+emitted;
  for (const name of textPrivate) if (name in values || new RegExp('\\b'+name+'\\b').test(source)) throw new Error(`${entry}: private text authority leaked: ${name}`);
  if (/["'][^"']*(?:assetManagerOwnerState|\/(?:request|plan|budget)\.js)["']/.test(source)) throw new Error(`${entry}: private text module leaked`);
  if (/["'][^"']*(?:textFieldFactoryState|textDisplayState|\/text\/TextField)\.js["']/.test(source)) throw new Error(`${entry}: private text module leaked`);
  if (entry !== 'engine/text') {
    for (const name of ['createTextField','TextField','TextFieldStatus']) if (name in values || new RegExp('\\b'+name+'\\b').test(source)) throw new Error(`${entry}: explicit-only TextField port leaked: ${name}`);
    if (/["'][^"']*\/textField\.js["']/.test(source)) throw new Error(`${entry}: explicit-only TextField module leaked`);
  }
  if (Object.hasOwn(values,'textFieldBrand') || /\bexport\s+(?:declare\s+)?(?:const|let|var|class|function)\s+textFieldBrand\b/.test(declaration) || /\btextFieldBrand\b/.test(emitted)) throw new Error(`${entry}: private TextField brand value leaked`);
  if (!entry.endsWith('/text')) {
    for (const name of ['createTextRasterCache',...textPublicTypes]) if (name in values || new RegExp('\\b'+name+'\\b').test(source)) throw new Error(`${entry}: explicit-only text port leaked: ${name}`);
    if (/["'][^"']*(?:\/text(?:\/|\.js|["']))/.test(source)) throw new Error(`${entry}: explicit-only text module leaked`);
  }
}
const expectedRuntimeValues=['CancellationController','EgretError','describeErrorCode','setErrorLanguage','getErrorLanguage','Scope','createScope','Event','createEventType',
  'EventDispatcher','DisplayObject','DisplayObjectContainer','Stage','createStage','createDisplayInputOperations','reportDiagnostic','AssetManager',
  'createAssetManager','AssetLease','createAssetType','createAssetRef','Sprite','Graphics','Shape','Point','Rectangle','Matrix',
  'Texture','createTexture','isTexture','Bitmap','Mesh2D','NineSliceBitmap','createSequenceClip','SequencePlayer','ByteReader','BYTE_READER_LIMITS','ByteWriter','BYTE_WRITER_LIMITS','createNineSliceGeometry2D','createSpriteSheet'].sort();
const completeRuntimeValues = [...expectedRuntimeValues,'createTextureView','collectSharedFrameContent'].sort();
if (JSON.stringify(Object.keys(runtimeFacade)) !== JSON.stringify(completeRuntimeValues)) throw new Error('runtime: unchanged default-root export surface mismatch');
for (const [entry,values,emittedEntry,valueTarget,typeTarget] of [
  ['runtime/text',runtimeText,'packages/runtime/dist/text/index','./TextRasterCache.js','./types.js'],
  ['engine/text',engineText,'packages/engine/dist/text','@egret/runtime/text','@egret/runtime/text'],
]) {
  const expectedValues=entry==='engine/text'?['createTextField','createTextRasterCache']:['createTextRasterCache'];
  if (JSON.stringify(Object.keys(values)) !== JSON.stringify(expectedValues) || expectedValues.some(name=>typeof values[name]!=='function')) throw new Error(`${entry}: exact text runtime surface mismatch`);
  const declaration=readFileSync(path.join(root,emittedEntry+'.d.ts'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  const valuesDeclared=[...declaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)];
  const typeStars=[...declaration.matchAll(/export\s+type\s*\*\s*from\s*["']([^"']+)["'];?/g)];
  let remainder=declaration.replace(/export\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g,'').replace(/export\s+type\s*\*\s*from\s*["'][^"']+["'];?/g,'');
  const cachePorts=valuesDeclared.filter(match=>match[1].trim()==='createTextRasterCache'&&match[2]===valueTarget);
  if(entry==='engine/text') {
    const fieldPorts=valuesDeclared.filter(match=>match[1].trim()==='createTextField'&&match[2]==='./textField.js');
    const interfaces=[...remainder.matchAll(/export\s+interface\s+(\w+)(?:\s+extends\s+DisplayObject)?\s*\{[^{}]*\}/g)];
    if(fieldPorts.length!==1||JSON.stringify(interfaces.map(match=>match[1]).sort())!==JSON.stringify(['TextField','TextFieldStatus']))throw new Error(`${entry}: exact TextField type-only surface mismatch`);
    remainder=remainder.replace(/export\s+interface\s+(?:TextField|TextFieldStatus)(?:\s+extends\s+DisplayObject)?\s*\{[^{}]*\}/g,'')
      .replace(/import\s+type\s*\{\s*DisplayObject\s*\}\s*from\s*["']@egret\/runtime["'];?/g,'')
      .replace(/import\s+type\s*\{\s*TextRasterMetrics\s*,\s*TextRasterRequestInput\s*\}\s*from\s*["']@egret\/runtime\/text["'];?/g,'')
      .replace(/declare\s+const\s+textFieldBrand\s*:\s*unique\s+symbol\s*;/g,'')
      .replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm,'');
  }
  if (valuesDeclared.length!==expectedValues.length || cachePorts.length!==1 || typeStars.length!==1 || typeStars[0][1]!==typeTarget || remainder.trim()) throw new Error(`${entry}: exact text declaration surface mismatch`);
}
if (runtimeText.createTextRasterCache !== engineText.createTextRasterCache) throw new Error('engine/text: runtime factory identity mismatch');
const textTypesModule=await import(new URL('../packages/runtime/dist/text/types.js',import.meta.url));
if (Object.keys(textTypesModule).length!==0) throw new Error('runtime/text: canonical types emitted runtime values');
const textTypesDeclaration=readFileSync(path.join(root,'packages/runtime/dist/text/types.d.ts'),'utf8');
const textDeclaredNames=[...textTypesDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match=>match[1]).sort();
if (JSON.stringify(textDeclaredNames)!==JSON.stringify([...textPublicTypes].sort())) throw new Error('runtime/text: canonical public type inventory mismatch');
// Triple-slash ambient references are dependencies even when normal comments
// are removed by the retained source scan. The new text subtree is DOM-free.
for (const file of [...files(path.join(root,'packages/runtime/src/text')), ...files(path.join(root,'packages/runtime/dist/text')),
  path.join(root,'packages/engine/src/text.ts'),path.join(root,'packages/engine/dist/text.js'),path.join(root,'packages/engine/dist/text.d.ts')]) {
  if (!file.endsWith('.ts') && !file.endsWith('.js')) continue;
  const raw=readFileSync(file,'utf8');
  if (/\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw)) throw new Error(`${path.relative(root,file)}: host ambient dependency`);
}

const clockTypesModule = await import(new URL('../packages/engine/dist/gameClockTypes.js',import.meta.url));
if (Object.keys(clockTypesModule).length !== 0) throw new Error('engine: clock types emitted runtime values');
const clockTypesDeclaration = readFileSync(path.join(root,'packages/engine/dist/gameClockTypes.d.ts'),'utf8');
const clockDeclaredNames = [...clockTypesDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match=>match[1]).sort();
if (JSON.stringify(clockDeclaredNames) !== JSON.stringify([...clockPublicTypes].sort())) throw new Error('engine: canonical clock type inventory mismatch');
// Existing host timeout code remains outside this exact two-module clock scan.
for (const file of ['packages/engine/src/gameClock.ts','packages/engine/src/gameClockTypes.ts','packages/engine/dist/gameClock.js','packages/engine/dist/gameClockTypes.js','packages/engine/dist/gameClock.d.ts','packages/engine/dist/gameClockTypes.d.ts']) {
  const raw = readFileSync(path.join(root,file),'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  if (/\b(?:Date|performance|requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout)\b/.test(code)) throw new Error(`${file}: clock automatic timing dependency`);
  if (/\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw)) throw new Error(`${file}: host ambient dependency`);
}

// Scope-owned scalar Tween extends only Engine's root type surface/method.
// These names follow the adopted plan; they are not public owner ports.
const tweenPublicTypes = ['Tween','TweenState','TweenOptions','TweenEasing'];
const tweenPrivate = ['createTweenOwner','TweenContext','TweenOwner','tweenBrand','createTween'];
for(const [entry,values,emittedEntry] of [...textEntries,['project',projectFacade,'packages/project/dist/index']]) {
  const declaration=readFileSync(path.join(root,emittedEntry+'.d.ts'),'utf8');
  const emitted=readFileSync(path.join(root,emittedEntry+'.js'),'utf8');
  const source=declaration+'\n'+emitted;
  for(const name of tweenPrivate)if(name in values || new RegExp('\\b'+name+'\\b').test(source))throw new Error(`${entry}: private Tween authority leaked: ${name}`);
  if(/["'][^"']*(?:^|\/)tween(?:\.js|["'])/.test(source))throw new Error(`${entry}: private Tween module leaked`);
  if(entry!=='root') {
    for(const name of tweenPublicTypes)if(name in values || new RegExp('\\b'+name+'\\b').test(source))throw new Error(`${entry}: Engine-only Tween type leaked: ${name}`);
    if(/["'][^"']*(?:^|\/)tweenTypes(?:\.js|["'])/.test(source))throw new Error(`${entry}: Engine-only Tween types module leaked`);
  } else {
    const ports=[...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(match=>match[3]==='./tweenTypes.js');
    const references=[...declaration.matchAll(/["']\.\/tweenTypes\.js["']/g)];
    if(ports.length!==1 || !ports[0][1] || references.length!==1 || /["']\.\/tweenTypes\.js["']/.test(emitted) || JSON.stringify(ports[0][2].split(',').map(name=>name.trim()).sort())!==JSON.stringify([...tweenPublicTypes].sort()) || tweenPublicTypes.some(name=>name in values))throw new Error('root: exact Tween type-only export surface mismatch');
  }
}
const tweenTypesModule=await import(new URL('../packages/engine/dist/tweenTypes.js',import.meta.url));
if(Object.keys(tweenTypesModule).length!==0)throw new Error('engine: Tween types emitted runtime values');
const tweenTypesDeclaration=readFileSync(path.join(root,'packages/engine/dist/tweenTypes.d.ts'),'utf8');
const tweenDeclaredNames=[...tweenTypesDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match=>match[1]).sort();
// The four canonical declarations are the complete export surface, including
// erased local aliases/reexports that declaration-name scanning alone misses.
const tweenTypesCode=tweenTypesDeclaration.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
// Only standalone empty compiler module markers with a semicolon add no named export.
const tweenExportCount=(tweenTypesCode.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm,'').match(/\bexport\b/g)??[]).length;
if(JSON.stringify(tweenDeclaredNames)!==JSON.stringify([...tweenPublicTypes].sort()) || tweenExportCount!==tweenPublicTypes.length)throw new Error('engine: canonical Tween type inventory mismatch');
// Only the exact two Tween modules are scanned; existing host deadlines keep
// their lifecycle scope and every prior source scanner/reason remains intact.
for(const file of ['packages/engine/src/tween.ts','packages/engine/src/tweenTypes.ts','packages/engine/dist/tween.js','packages/engine/dist/tweenTypes.js','packages/engine/dist/tween.d.ts','packages/engine/dist/tweenTypes.d.ts']) {
  const raw=readFileSync(path.join(root,file),'utf8');
  const code=raw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
  if(/\b(?:Date|performance|requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout)\b/.test(code))throw new Error(`${file}: Tween automatic timing dependency`);
  if(/\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))throw new Error(`${file}: host ambient dependency`);
}

// BR1 extends only the two retained exact value inventories above. These new
// checks follow every old refusal, without adding an import/subpath exception.
const byteReaderValues = ['BYTE_READER_LIMITS', 'ByteReader'];
const byteReaderNames = [...byteReaderValues, 'ByteOrder'];
const byteReaderStrip = raw => raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const byteReaderModuleReference = /["'][^"']*(?:^|\/)ByteReader\.js["']/;
const byteReaderRuntimeWildcard = /export\s+(?:type\s+)?\*(?:\s+as\s+\w+)?\s*from\s*["']@egret\/runtime["']/;
// These public barrels admit named runtime dependencies, never a root-runtime
// namespace import or import-type query. The observed genuine baseline has
// neither form. Reject the form itself, without resolving local names/escapes.
// This bounded ordinary-barrel scan is not a general TypeScript parser.
const byteReaderRuntimeModuleAccess = raw => {
  const tokens = [...raw.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\$]|\$(?!\{))*`|[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*|[^\s]/gu)]
    .map(match => match[0]).filter(text => !text.startsWith('/*') && !text.startsWith('//'));
  const target = token => typeof token === 'string' && /^(["'])@egret\/runtime\1$/.test(token);
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index] !== 'import') continue;
    // typeof import(...) exposes value shapes even with no BR1 name in the
    // declaration; the same fixed policy also rejects qualified import types.
    if (tokens[index + 1] === '(' && target(tokens[index + 2])) return true;
    let from = index + 1;
    for (; from < tokens.length; from++) {
      if (tokens[from] === ';' || (from > index + 1 && ['import', 'export'].includes(tokens[from]))) break;
      if (tokens[from] === 'from' && /^["']/.test(tokens[from + 1] ?? '')) break;
    }
    if (tokens[from] === 'from' && target(tokens[from + 1]) && tokens.slice(index + 1, from).includes('*')) return true;
  }
  return false;
};
for (const [entry, values, emittedEntry] of [...textEntries, ['project', projectFacade, 'packages/project/dist/index']]) {
  const rawDeclaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const declaration = byteReaderStrip(rawDeclaration);
  const emitted = byteReaderStrip(readFileSync(path.join(root, emittedEntry + '.js'), 'utf8'));
  if (entry !== 'root' && entry !== 'runtime') {
    for (const name of byteReaderNames) if (name in values || new RegExp('\\b' + name + '\\b').test(declaration + '\n' + emitted)) throw new Error(`${entry}: root/runtime-only ByteReader port leaked: ${name}`);
    if (byteReaderModuleReference.test(declaration + '\n' + emitted) || byteReaderRuntimeWildcard.test(declaration + '\n' + emitted)
        || byteReaderRuntimeModuleAccess(rawDeclaration)) throw new Error(`${entry}: root/runtime-only ByteReader module leaked`);
    continue;
  }
  if ('ByteOrder' in values || /\bByteOrder\b/.test(emitted)) throw new Error(`${entry}: ByteOrder must be erased`);
  if (typeof values.ByteReader !== 'function' || typeof values.BYTE_READER_LIMITS !== 'object' || values.BYTE_READER_LIMITS === null) throw new Error(`${entry}: ByteReader value surface missing`);
  const target = entry === 'root' ? '@egret/runtime' : './ByteReader.js';
  const ports = [...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(match =>
    byteReaderNames.some(name => new RegExp('\\b' + name + '\\b').test(match[2])) || /(?:^|\/)ByteReader\.js$/.test(match[3]));
  const valuesDeclared = ports.filter(match => !match[1]);
  const typesDeclared = ports.filter(match => !!match[1]);
  const remainder = ports.reduce((text, match) => text.replace(match[0], ''), declaration);
  // Named clauses are exact: aliases, inline type modifiers, duplicate clauses
  // and runtime-wide type namespaces cannot silently enlarge this small API.
  if (ports.length !== 2 || valuesDeclared.length !== 1 || typesDeclared.length !== 1
      || ports.some(match => match[3] !== target)
      || JSON.stringify(valuesDeclared[0][2].split(',').map(name => name.trim()).sort()) !== JSON.stringify(byteReaderValues)
      || typesDeclared[0][2].trim() !== 'ByteOrder'
      || byteReaderNames.some(name => new RegExp('\\b' + name + '\\b').test(remainder))
      || byteReaderModuleReference.test(remainder) || byteReaderRuntimeWildcard.test(remainder)
      || byteReaderRuntimeModuleAccess(rawDeclaration)) throw new Error(`${entry}: exact ByteReader declaration re-export mismatch`);
}
const byteReaderModule = await import(new URL('../packages/runtime/dist/ByteReader.js', import.meta.url));
if (JSON.stringify(Object.keys(byteReaderModule)) !== JSON.stringify(byteReaderValues)) throw new Error('runtime: canonical ByteReader runtime export surface mismatch');
for (const name of byteReaderValues) {
  if (runtimeFacade[name] !== byteReaderModule[name]) throw new Error(`runtime: ByteReader module identity mismatch: ${name}`);
  if (facade[name] !== runtimeFacade[name]) throw new Error(`root: ByteReader runtime identity mismatch: ${name}`);
}
const byteReaderDeclaration = byteReaderStrip(readFileSync(path.join(root, 'packages/runtime/dist/ByteReader.d.ts'), 'utf8'));
const byteReaderDeclaredNames = [...byteReaderDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
const byteReaderExportCount = (byteReaderDeclaration.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '').match(/\bexport\b/g) ?? []).length;
if (JSON.stringify(byteReaderDeclaredNames) !== JSON.stringify([...byteReaderNames].sort()) || byteReaderExportCount !== 3) throw new Error('runtime: canonical ByteReader declaration export surface mismatch');
// Triple-slash references remain dependencies even though the retained generic
// scan removes ordinary comments. This exact utility stays DOM/Node-free.
for (const file of ['packages/runtime/src/ByteReader.ts', 'packages/runtime/dist/ByteReader.js', 'packages/runtime/dist/ByteReader.d.ts']) {
  const raw = readFileSync(path.join(root, file), 'utf8'), code = byteReaderStrip(raw);
  if (forbidden.test(code) || /\b(?:HTMLElement|Document|Window|Navigator|NodeJS)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw)) throw new Error(`${file}: host ambient dependency`);
}

// WC1 adds one explicit value and no named type surface. Keep old entry guards
// and their refusal precedence; this leaf is never a default or Canvas-host port.
if (JSON.stringify(Object.keys(canvasText))!==JSON.stringify(['createCanvasTextRasterProvider'])
    || typeof canvasText.createCanvasTextRasterProvider!=='function') throw new Error('web/text: exact Canvas text runtime surface mismatch');
const canvasTextStrip=raw=>raw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'').trim();
const canvasTextDeclaration=canvasTextStrip(readFileSync(path.join(root,'packages/engine/dist/web/text.d.ts'),'utf8'));
if (!/^export\s*\{\s*createCanvasTextRasterProvider\s*\}\s*from\s*['"]\.\/CanvasTextRasterProvider\.js['"];?$/.test(canvasTextDeclaration)) throw new Error('web/text: exact Canvas text declaration surface mismatch');
const canvasProviderDeclaration=canvasTextStrip(readFileSync(path.join(root,'packages/engine/dist/web/CanvasTextRasterProvider.d.ts'),'utf8'));
if (!/^import\s+type\s*\{\s*TextRasterProvider\s*\}\s*from\s*['"]@egret\/engine\/text['"];\s*import\s+type\s*\{\s*CanvasWorkSchedule\s*\}\s*from\s*['"]\.\/browserTextWork\.js['"];\s*export\s+interface\s+CanvasTextRasterProviderOptions\s*\{\s*readonly\s+schedule\?\s*:\s*CanvasWorkSchedule\s*;\s*readonly\s+compatibility\?\s*:\s*['"]game-labels['"]\s*;\s*\}\s*export\s+declare\s+function\s+createCanvasTextRasterProvider\s*\(\s*options\?\s*:\s*CanvasTextRasterProviderOptions\s*\)\s*:\s*TextRasterProvider\s*;$/.test(canvasProviderDeclaration)) throw new Error('web/text: exact Canvas text factory declaration mismatch');
for(const [entry,values,emittedEntry] of [...textEntries,['project',projectFacade,'packages/project/dist/index']]) {
  if(entry==='engine/web/text')continue;
  const code=readFileSync(path.join(root,emittedEntry+'.d.ts'),'utf8')+'\n'+readFileSync(path.join(root,emittedEntry+'.js'),'utf8');
  if('createCanvasTextRasterProvider' in values || /\b(?:createCanvasTextRasterProvider|CanvasTextRasterProvider)\b/.test(code)
      || /['"][^'"]*\/web\/text\.js['"]/.test(code)) throw new Error(`${entry}: explicit-only Canvas text port leaked`);
}
// Source, runtime emission and declarations share the exact opt-in boundary.
for(const suffix of ['web/CanvasTextRasterProvider.ts','web/text.ts','dist/web/CanvasTextRasterProvider.js','dist/web/text.js','dist/web/CanvasTextRasterProvider.d.ts','dist/web/text.d.ts']) {
  const file='packages/engine/'+suffix,code=canvasTextStrip(readFileSync(path.join(root,file),'utf8'));
  if(/\b(?:FontFace|OffscreenCanvas|fetch|setTimeout|clearTimeout|setInterval|clearInterval|requestAnimationFrame|cancelAnimationFrame)\b|\.fonts\s*\.\s*(?:load|ready|add|delete|clear)\b|\baddEventListener\b/.test(code)) throw new Error(`${file}: Canvas text hidden work or font ownership`);
  if(/['"][^'"]*(?:runtime\/text|\/text\/(?:TextRasterCache|request|plan|budget|types)|\.\.\/text|textField)\.js['"]/.test(code)) throw new Error(`${file}: Canvas text private/value text dependency`);
}
// Import itself is inert in the ordinary Node checker; only the explicit factory
// reports environment unavailability. This is not native Canvas verification.
let canvasTextUnavailable;
try { canvasText.createCanvasTextRasterProvider(); } catch(error) { canvasTextUnavailable=error; }
if(canvasTextUnavailable?.code!=='WEB_TEXT_UNAVAILABLE')throw new Error('web/text: nonbrowser factory must be unavailable');

// HT1 adds only an erased options port and members on existing display classes.
// The retained value inventories and every older refusal above stay unchanged.
const hitTestStrip = raw => raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
const hitTestPrivateNames = ['DisplayHitState', 'registerDisplayHitNode', 'registerDisplayHitContainer',
  'readDisplayHitState', 'readDisplayTouchChildren', 'writeDisplayTouchEnabled', 'writeDisplayTouchChildren', 'writeDisplayHitArea', 'queryDisplayHit'];
for (const [entry, values, emittedEntry] of [...textEntries, ['project', projectFacade, 'packages/project/dist/index']]) {
  const declaration = hitTestStrip(readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8'));
  const emitted = hitTestStrip(readFileSync(path.join(root, emittedEntry + '.js'), 'utf8'));
  let remainder = declaration;
  if (entry === 'root' || entry === 'runtime') {
    const target = entry === 'root' ? '@egret/runtime' : './displayHitTest.js';
    const clauses = [...declaration.matchAll(/export(?:\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?/g)]
      .filter(match => /\bHitTestOptions\b/.test(match[1]) || /\bdisplayHitTest\b/.test(match[2]));
    if (clauses.length !== 1 || !/^export\s+type\s*\{\s*HitTestOptions\s*\}\s*from\s*['"][^'"]+['"];?$/.test(clauses[0][0])
        || clauses[0][2] !== target || 'HitTestOptions' in values || /\bHitTestOptions\b/.test(emitted)) {
      throw new Error(`${entry}: exact hit-test type-only facade mismatch`);
    }
    remainder = declaration.replace(clauses[0][0], '');
    if (/\bHitTestOptions\b/.test(remainder)) throw new Error(`${entry}: duplicate hit-test options declaration`);
  } else if ('HitTestOptions' in values || /\bHitTestOptions\b/.test(declaration + '\n' + emitted)) {
    throw new Error(`${entry}: root/runtime-only hit-test options leaked`);
  }
  for (const name of hitTestPrivateNames) if (name in values || new RegExp('\\b' + name + '\\b').test(remainder + '\n' + emitted)) {
    throw new Error(`${entry}: private hit-test authority leaked: ${name}`);
  }
  if (/\b(?:displayHitState|displayHitTest)\b/.test(remainder + '\n' + emitted)) throw new Error(`${entry}: private hit-test module leaked`);
}
const hitTestOptionsDeclaration = hitTestStrip(readFileSync(path.join(root, 'packages/runtime/dist/displayHitTest.d.ts'), 'utf8'));
const hitTestOptionBodies = [...hitTestOptionsDeclaration.matchAll(/export\s+interface\s+HitTestOptions\s*\{([^}]*)\}/g)];
if (hitTestOptionBodies.length !== 1 || !/^\s*readonly\s+maxNodes\?\s*:\s*number\s*;\s*$/.test(hitTestOptionBodies[0][1])) {
  throw new Error('runtime: exact hit-test options shape mismatch');
}
const hitTestClassMembers = [
  ['DisplayObject', 'touchEnabled', 'get touchEnabled(): boolean;', 'set touchEnabled(value: boolean);'],
  ['DisplayObject', 'hitArea', 'get hitArea(): Rectangle2D | undefined;', 'set hitArea(value: Rectangle2D | undefined);'],
  ['DisplayObjectContainer', 'touchChildren', 'get touchChildren(): boolean;', 'set touchChildren(value: boolean);'],
];
for (const name of ['DisplayObject', 'DisplayObjectContainer', 'Stage']) if (facade[name] !== runtimeFacade[name]) {
  throw new Error(`root: hit-test class identity mismatch: ${name}`);
}
const hitTestDeclarationText = name => hitTestStrip(readFileSync(path.join(root, 'packages/runtime/dist/' + name + '.d.ts'), 'utf8')).replace(/\s+/g, ' ');
for (const [name, member, getter, setter] of hitTestClassMembers) {
  const declaration = hitTestDeclarationText(name);
  if (!declaration.includes(getter) || !declaration.includes(setter)
      || [...declaration.matchAll(new RegExp('\\b(?:get|set)\\s+' + member + '\\s*\\(', 'g'))].length !== 2) throw new Error(`runtime: hit-test ${name}.${member} declaration mismatch`);
  for (const [entry, values] of [['runtime', runtimeFacade], ['root', facade]]) {
    const descriptor = Object.getOwnPropertyDescriptor(values[name].prototype, member);
    if (!descriptor || typeof descriptor.get !== 'function' || typeof descriptor.set !== 'function'
        || descriptor.enumerable !== false || descriptor.configurable !== true) throw new Error(`${entry}: hit-test ${name}.${member} accessor mismatch`);
  }
}
const hitTestStageSignature = 'hitTest(globalX: number, globalY: number, options?: HitTestOptions): DisplayObject | undefined;';
if (!hitTestDeclarationText('Stage').includes(hitTestStageSignature)
    || [...hitTestDeclarationText('Stage').matchAll(/\bhitTest\s*\(/g)].length !== 1
    || /\bhitTest\s*\(|\btouchChildren\b/.test(hitTestDeclarationText('DisplayObject'))
    || /\bhitTest\s*\(/.test(hitTestDeclarationText('DisplayObjectContainer'))) throw new Error('runtime: Stage.hitTest declaration mismatch');
for (const [entry, values] of [['runtime', runtimeFacade], ['root', facade]]) {
  const descriptor = Object.getOwnPropertyDescriptor(values.Stage.prototype, 'hitTest');
  if (!descriptor || typeof descriptor.value !== 'function' || descriptor.enumerable !== false || descriptor.configurable !== true
      || Object.hasOwn(values.DisplayObject.prototype, 'hitTest') || Object.hasOwn(values.DisplayObjectContainer.prototype, 'hitTest')) {
    throw new Error(`${entry}: Stage-only hit-test method mismatch`);
  }
}
for (const name of ['displayHitState', 'displayHitTest']) for (const [directory, suffix] of [['src', '.ts'], ['dist', '.js'], ['dist', '.d.ts']]) {
  const file = `packages/runtime/${directory}/${name}${suffix}`, raw = readFileSync(path.join(root, file), 'utf8'), code = hitTestStrip(raw);
  if (forbidden.test(code) || /\b(?:HTMLElement|Document|Window|Navigator|NodeJS)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*['"]dom(?:\.iterable)?['"]|types\s*=\s*['"]node['"])/i.test(raw)) throw new Error(`${file}: hit-test host ambient dependency`);
  const runtimeImports = directory === 'src' ? code.replace(/\bimport\s+type\s*\{[^}]+\}\s*from\s*['"][^'"]+['"];?/g, '') : code;
  if (suffix !== '.d.ts' && /\bimport\b[^;]*['"]\.\/(?:DisplayObject|DisplayObjectContainer|Stage)\.js['"]/.test(runtimeImports)) {
    throw new Error(`${file}: hit-test display class value backedge`);
  }
}

// RG1_BOUNDARY_BEGIN
// Scope-owned resource groups add three erased Engine types and one instance
// method. The runtime port below is exact assembly typing, not owner authority.
// Every retained policy runs before this finite successor, with no exemption.
const assetGroupStrip = raw => raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
const assetGroupPublicTypes = ['AssetGroup', 'AssetGroupState', 'AssetGroupOptions'];
const assetGroupPrivateNames = ['createAssetGroup', 'createAssetGroupOwner', 'AssetGroupOwner', 'AssetGroupContext', 'assetGroupBrand', 'registerAssetGroupOperations', 'requireAssetManagerOwner', 'registerAssetManagerOwner'];
const assetGroupSourceEntries = {
  contracts: 'packages/contracts/src/index.ts', root: 'packages/engine/src/index.ts',
  runtime: 'packages/runtime/src/index.ts',
  webgpu: 'packages/engine/web/webgpu.ts', 'runtime/text': 'packages/runtime/src/text/index.ts',
  'engine/text': 'packages/engine/src/text.ts', 'engine/web/text': 'packages/engine/web/text.ts',
  project: 'packages/project/src/index.ts',
  'contracts/resources': 'packages/contracts/src/resources/index.ts',
  'project/resources': 'packages/project/src/resources/index.ts',
  'engine/resources': 'packages/engine/src/resources.ts',
  'engine/web/resources': 'packages/engine/web/resources.ts',
};
for (const [entry, values, emittedEntry] of [...textEntries, ['project', projectFacade, 'packages/project/dist/index']]) {
  const declaration = assetGroupStrip(readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8'));
  const emitted = assetGroupStrip(readFileSync(path.join(root, emittedEntry + '.js'), 'utf8'));
  const original = assetGroupStrip(readFileSync(path.join(root, assetGroupSourceEntries[entry]), 'utf8'));
  for (const [label, text] of [[entry, declaration], [entry + ' source', original]]) {
    let remainder = text;
    if (entry === 'root') {
      const ports = [...text.matchAll(/export(?:\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?/g)]
        .filter(match => match[2] === './assetGroupTypes.js' || /\b(?:AssetGroup|AssetGroupState|AssetGroupOptions)\b/.test(match[1]));
      const references = [...text.matchAll(/['"]\.\/assetGroupTypes\.js['"]/g)];
      if (ports.length !== 1 || !/^export\s+type\s*\{[^}]+\}\s*from\s*['"]\.\/assetGroupTypes\.js['"];?$/.test(ports[0][0])
          || references.length !== 1 || JSON.stringify(ports[0][1].split(',').map(name => name.trim()).sort()) !== JSON.stringify([...assetGroupPublicTypes].sort())
          || assetGroupPublicTypes.some(name => name in values)) throw new Error(`${label}: exact AssetGroup type-only export surface mismatch`);
      remainder = text.replace(ports[0][0], '');
      if (/\b(?:AssetGroup|AssetGroupState|AssetGroupOptions)\b/.test(remainder)) throw new Error(`${label}: exact AssetGroup type-only export surface mismatch`);
    } else {
      for (const name of assetGroupPublicTypes) if (name in values || new RegExp('\\b' + name + '\\b').test(text)) throw new Error(`${label}: Engine-only AssetGroup type leaked: ${name}`);
      if (/\bassetGroupTypes\b/.test(text)) throw new Error(`${label}: Engine-only AssetGroup types module leaked`);
    }
    if (entry === 'runtime') {
      const ports = [...text.matchAll(/export(?:\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?/g)]
        .filter(match => match[2] === './assetManagerOwnerState.js' || /\bAssetGroupOperations\b/.test(match[1]));
      if (ports.length !== 1 || !/^export\s+type\s*\{\s*AssetGroupOperations\s*\}\s*from\s*['"]\.\/assetManagerOwnerState\.js['"];?$/.test(ports[0][0])
          || [...text.matchAll(/['"]\.\/assetManagerOwnerState\.js['"]/g)].length !== 1 || 'AssetGroupOperations' in values)
        throw new Error(`${label}: exact AssetGroupOperations type-only assembly mismatch`);
      remainder = remainder.replace(ports[0][0], '');
      if (/\b(?:AssetGroupOperations|assetManagerOwnerState)\b/.test(remainder)) throw new Error(`${label}: exact AssetGroupOperations type-only assembly mismatch`);
    } else if ('AssetGroupOperations' in values || /\bAssetGroupOperations\b/.test(text)) {
      throw new Error(`${label}: runtime-only AssetGroup assembly type leaked`);
    }
    for (const name of assetGroupPrivateNames) if (name in values || new RegExp('\\b' + name + '\\b').test(remainder)) throw new Error(`${label}: private AssetGroup authority leaked: ${name}`);
    if (/['"][^'"]*(?:^|\/)assetGroup(?:\.js|['"])/.test(remainder)) throw new Error(`${label}: private AssetGroup module leaked`);
  }
  for (const name of [...assetGroupPublicTypes, 'AssetGroupOperations', ...assetGroupPrivateNames])
    if (name in values || new RegExp('\\b' + name + '\\b').test(emitted)) throw new Error(`${entry}: AssetGroup erased or private value leaked: ${name}`);
  if (/\b(?:assetGroupTypes|assetGroup|assetManagerOwnerState)\b/.test(emitted)) throw new Error(`${entry}: private AssetGroup module leaked`);
}
const assetGroupTypesModule = await import(new URL('../packages/engine/dist/assetGroupTypes.js', import.meta.url));
if (Object.keys(assetGroupTypesModule).length !== 0) throw new Error('engine: AssetGroup types emitted runtime values');
// RG1_ERASURE_BEGIN
// An empty namespace does not prove local allocations were erased. The exact
// declaration-only module may retain only its empty compiler module marker.
const assetGroupTypesEmitted = assetGroupStrip(readFileSync(path.join(root, 'packages/engine/dist/assetGroupTypes.js'), 'utf8'));
if (!/^export\s*\{\s*\}\s*;$/.test(assetGroupTypesEmitted)) throw new Error('engine: AssetGroup types emitted non-erased module code');
// RG1_ERASURE_END
for (const [label, file] of [['engine source', 'packages/engine/src/assetGroupTypes.ts'], ['engine', 'packages/engine/dist/assetGroupTypes.d.ts']]) {
  const code = assetGroupStrip(readFileSync(path.join(root, file), 'utf8'));
  const names = [...code.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
  const exportCount = (code.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '').match(/\bexport\b/g) ?? []).length;
  if (JSON.stringify(names) !== JSON.stringify([...assetGroupPublicTypes].sort()) || exportCount !== 3)
    throw new Error(`${label}: canonical AssetGroup type inventory mismatch`);
  const states = [...code.matchAll(/export\s+type\s+AssetGroupState\s*=\s*([^;]+);/g)];
  const options = [...code.matchAll(/export\s+interface\s+AssetGroupOptions\s*\{([^}]*)\}/g)];
  const groups = [...code.matchAll(/export\s+interface\s+AssetGroup\s*<\s*T\s*>\s*\{([^}]*)\}/g)];
  const compact = value => value.replace(/\s+/g, '');
  if ([...code.matchAll(/\bdeclare\s+const\s+assetGroupBrand\s*:\s*unique\s+symbol\s*;/g)].length !== 1
      || /\bexport\s+(?:declare\s+)?const\s+assetGroupBrand\b/.test(code)
      || states.length !== 1 || compact(states[0][1]) !== "'pending'|'ready'|'failed'|'disposed'"
      || options.length !== 1 || compact(options[0][1]) !== 'readonlyconcurrency?:number;'
      || groups.length !== 1 || compact(groups[0][1]) !== 'readonly[assetGroupBrand]:true;readonlystate:AssetGroupState;readonlyready:Promise<readonlyAssetLease<T>[]>;dispose():void;')
    throw new Error(`${label}: canonical AssetGroup contract mismatch`);
}
const assetGroupMethod = 'createAssetGroup<T>(scope: Scope, refs: readonly AssetRef<T>[], options?: AssetGroupOptions): AssetGroup<T>';
for (const [label, file, ending] of [['engine source', 'packages/engine/src/Engine.ts', ' {'], ['engine', 'packages/engine/dist/Engine.d.ts', ';']]) {
  const code = assetGroupStrip(readFileSync(path.join(root, file), 'utf8')).replace(/\s+/g, ' ');
  if (!code.includes(assetGroupMethod + ending) || [...code.matchAll(/\bcreateAssetGroup\s*(?:<[^>]*>)?\s*\(/g)].length !== 1)
    throw new Error(`${label}: exact createAssetGroup signature mismatch`);
}
const assetGroupMethodDescriptor = Object.getOwnPropertyDescriptor(facade.Engine.prototype, 'createAssetGroup');
if (!assetGroupMethodDescriptor || typeof assetGroupMethodDescriptor.value !== 'function'
    || assetGroupMethodDescriptor.enumerable !== false || assetGroupMethodDescriptor.configurable !== true
    || Object.hasOwn(facade.Engine, 'createAssetGroup')) throw new Error('engine: createAssetGroup instance method mismatch');
// Optional context assembly keeps ordinary runtime construction valid. Pin the
// four captured operations, not a public factory or runtime ownership lookup.
for (const [label, directory, suffix] of [['runtime source', 'src', '.ts'], ['runtime', 'dist', '.d.ts']]) {
  const operations = assetGroupStrip(readFileSync(path.join(root, `packages/runtime/${directory}/assetManagerOwnerState${suffix}`), 'utf8'));
  const ports = [...operations.matchAll(/export\s+interface\s+AssetGroupOperations\s*\{([^}]*)\}/g)];
  const expectedBody = 'readonlyadmitGroupRefs:(refs:readonlyunknown[])=>void;readonlyacquire:<T>(ref:AssetRef<T>,options?:AssetAcquireOptions)=>Promise<AssetLease<T>>;readonlyclaimGroupLease:(lease:unknown,group:object)=>void;readonlyreleaseGroupLease:(lease:unknown)=>void;';
  if (ports.length !== 1 || ports[0][1].replace(/\s+/g, '') !== expectedBody) throw new Error(`${label}: AssetGroupOperations assembly contract mismatch`);
  const context = assetGroupStrip(readFileSync(path.join(root, `packages/runtime/${directory}/ownership${suffix}`), 'utf8'));
  if ([...context.matchAll(/readonly\s+registerAssetGroupOperations\?\s*:\s*\(operations\s*:\s*AssetGroupOperations\)\s*=>\s*void\s*;/g)].length !== 1
      || [...context.matchAll(/\bregisterAssetGroupOperations\b/g)].length !== 1) throw new Error(`${label}: optional AssetGroupOperations context assembly mismatch`);
}
// Only new group modules gain this no-automatic-timing check. Retained Engine
// shutdown deadlines and all earlier source-scanner exceptions remain intact.
for (const name of ['assetGroup', 'assetGroupTypes']) for (const [directory, suffix] of [['src', '.ts'], ['dist', '.js'], ['dist', '.d.ts']]) {
  const file = `packages/engine/${directory}/${name}${suffix}`;
  const raw = readFileSync(path.join(root, file), 'utf8'), code = assetGroupStrip(raw);
  if (/\b(?:Date|performance|requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout)\b/.test(code)) throw new Error(`${file}: AssetGroup automatic timing dependency`);
  if (forbidden.test(code) || /\b(?:HTMLElement|Document|Window|Navigator|NodeJS|GPUDevice)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*['"]dom(?:\.iterable)?['"]|types\s*=\s*['"]node['"])/i.test(raw)) throw new Error(`${file}: host ambient dependency`);
}
// RG1_BOUNDARY_END
// Separate explicit entries do not exempt any earlier private authority guard.
const sceneRead = file => assetGroupStrip(readFileSync(path.join(root,file),'utf8'));
const sceneEqual = (a,b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function sceneExports(code, label) {
  const value = [], type = [];
  if (/\bexport\s*(?:type\s*)?\*/.test(code) || /\bexport\s+default\b/.test(code)) throw new Error(label + ': exact type-only export surface mismatch');
  for (const match of code.matchAll(/\bexport(\s+type)?\s*\{([^}]+)\}(?:\s*from\s*['"]([^'"]+)['"])?\s*;?/g)) {
    for (const name of match[2].split(',').map(name=>name.trim()).filter(Boolean)) {
      if (!/^\w+$/.test(name)) throw new Error(label + ': exact type-only export surface mismatch');
      (match[1] ? type : value).push(name);
    }
  }
  for (const match of code.matchAll(/\bexport\s+(?:declare\s+)?(type|interface|function|const|class|enum)\s+(\w+)/g))
    (['type','interface'].includes(match[1]) ? type : value).push(match[2]);
  return {value,type};
}
function sceneSurface(code, label, expectedValues, expectedTypes) {
  const names=sceneExports(code,label);
  if (!sceneEqual(names.value,expectedValues)) throw new Error(label + ': exact runtime export surface mismatch');
  if (!sceneEqual(names.type,expectedTypes)) throw new Error(label + ': exact type-only export surface mismatch');
}
function sceneClauses(code, label, allowed) {
  // Direct quoted static clauses only. A computed/dynamic edge has no permission
  // on either facade, even when it would resolve into the same private subtree.
  if (/\bimport\s*\(/.test(code)) throw new Error('S3D1: scene entry imported outside approved closure: '+label);
  for (const match of code.matchAll(/\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g)) {
    const kind=match[2]?'type':'value',rule=allowed[match[4]]?.[kind];
    const names=match[3].split(',').map(name=>name.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    if (!rule || names.some(name=>!rule.includes(name)) || new Set(names).size!==names.length)
      throw new Error('S3D1: scene entry imported outside approved closure: '+label);
  }
  const stripped=code.replace(/\b(?:import|export)(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g,'');
  if (/\bimport\b|\bfrom\s*['"]/.test(stripped)) throw new Error('S3D1: scene entry imported outside approved closure: '+label);
}
// Names no optional facade may publish.
const sceneForbiddenNames=[...privateSharedGPU,...meshPrivate,...texturedPrivate,...privateTexturedGPU,...privateCapture,...privateCoordinates,...privateBounds,...assetGroupPublicTypes,'AssetGroupOperations',...assetGroupPrivateNames,'packMeshGeometry3D','PackedMeshGeometry3D','MeshPacking3DError','getMeshPacking3DErrorOrigin','B1BuiltinProtocol','getBuiltinB1Protocol','isBuiltinB1Protocol','createB1WebGPUHostInternal'];
// M14_WEBGL2_BOUNDARY_BEGIN
const glValues = ['createSharedWebGL2Host'];
const glTypes = ['SharedWebGL2HostOptions','SharedWebGL2PageBatching','SharedWebGL2Host','SharedWebGL2HostStatus','SharedWebGL2Readback','WebGL2HostState','WebGL2HostErrorCode','WebGL2HostFailure','WebGL2HostDiagnostic','WebGL2HostStatus'];
const glLayerTypes = ['SharedLayerWebGL2Host','SharedWebGL2Layer2D','SharedWebGL2LayerEffect2D','SharedWebGL2LayerPlacement2D','SharedWebGL2LayerStatus'];
const glTimingTypes = ['SharedWebGL2FrameTiming','SharedWebGL2TimingPhase','SharedWebGL2TimingSample','SharedWebGL2StartupTiming'];
const glTimingClause = "export type { "+glTimingTypes.join(', ')+" } from './webgl2Types.js';";
const hasGLTiming = /\bmeasureSharedFrames\?\s*:\s*boolean\s*;/.test(sceneRead('packages/engine/web/sharedWebGL2Options.ts'));
const glFacade = await import('@egret/engine/webgl2');
const glHostModule = await import(new URL('../packages/engine/dist/web/WebGL2Host.js',import.meta.url));
if (!sceneEqual(Object.keys(glFacade),glValues) || !sceneEqual(Object.keys(glHostModule),glValues)
    || glFacade.createSharedWebGL2Host !== glHostModule.createSharedWebGL2Host)
  throw new Error('M14: exact WebGL2 runtime facade mismatch');
const glFacadeRules = [
  ['webgl2', "export { createSharedWebGL2Host } from './WebGL2Host.js';", "export type { SharedWebGL2HostOptions, SharedWebGL2PageBatching } from './sharedWebGL2Options.js'; export type { SharedWebGL2Host, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from './webgl2Types.js';"],
];
for (const [stem,valueClause,typeClauses] of glFacadeRules) {
  for (const [directory,suffix] of [['web','.ts'],['dist/web','.js'],['dist/web','.d.ts']]) {
    const file='packages/engine/'+directory+'/'+stem+suffix;
    const currentTypes=stem==='webgl2'?typeClauses.replace('SharedWebGL2Host,','SharedWebGL2Host,'+glLayerTypes.join(',')+','):typeClauses;
    const timingTypes = stem==='webgl2' && hasGLTiming ? glTimingClause : '';
    const expected=(valueClause+(suffix==='.js'?'':currentTypes+timingTypes+m15SharedHostTypeClauses)).replace(/\s+/g,'');
    if (sceneRead(file).replace(/\s+/g,'')!==expected) throw new Error('M14: exact WebGL2 forwarding/type erasure mismatch: '+file);
  }
}
const glModuleNames = ['webgl2','WebGL2Host','webgl2Types','webgl2Native','sharedWebGL2Options','sharedWebGL2Arena','sharedWebGL2Shaders','webgl2LayerState'];
const glPrivateNames = ['SharedGLHost','GLNativeKind','GLNativeOwner','GLNativeSession','glFailure','isGLFailure',
  'SharedWebGL2Configuration','admitSharedWebGL2Options','SharedWebGL2ArenaStrides','SharedWebGL2ArenaPlan','SharedWebGL2ArenaOwner','qualifySharedWebGL2Alignment','planSharedWebGL2Arenas','checkSharedWebGL2ArenaCapacity',
  'sharedWebGL2VertexSource','sharedWebGL2FragmentSource','sharedWebGL2ResolveVertexSource','sharedWebGL2ResolveFragmentSource','sharedWebGL2BlendFactors','sharedWebGL2LayerVertexSource','sharedWebGL2LayerFragmentSource','sharedWebGL2LayerEffectFragmentSource',
  'createWebGL2LayerProgram','readWebGL2LayerEffect','readWebGL2LayerPlacement'];
const glOtherEntryFiles = [
  ...Object.entries(assetGroupSourceEntries).map(([name,source])=>[name,source]),
  ['engine/layout','packages/engine/src/layout.ts'],['engine/web/input','packages/engine/web/input.ts'],['engine/web/image','packages/engine/web/image.ts'],
  ['project/spine','packages/project/src/spine/index.ts'],['project/atlas','packages/project/src/atlas/index.ts'],
];
for (const [entry,source] of glOtherEntryFiles) {
  const emitted=source.replace('/src/','/dist/').replace('/web/','/dist/web/').replace('/rendering/','/dist/rendering/').replace(/\.ts$/,'');
  const text=[sceneRead(source),sceneRead(emitted+'.js'),sceneRead(emitted+'.d.ts')].join('\n');
  for (const name of [...glValues,...glTypes,...glLayerTypes,...glTimingTypes,...glPrivateNames,...glModuleNames])
    if (new RegExp('\\b'+name+'\\b').test(text)) throw new Error('M14: explicit-only WebGL2 name leaked: '+entry+'/'+name);
}
for (const [entry,values,stem] of [['webgl2',glFacade,'packages/engine/dist/web/webgl2']]) {
  const text=sceneRead(stem+'.d.ts')+'\n'+sceneRead(stem+'.js');
  for (const name of [...sceneForbiddenNames,...privateSharedModules])
    if (name in values || new RegExp('\\b'+name+'\\b').test(text)) throw new Error('M14: retained private authority leaked: '+entry+'/'+name);
}
// Literal lists are reviewed policy, not a graph learned from product files.
// Keep duplicate clauses: source type edges and runtime edges have separate counts.
const glEdges = (statics,dynamics=[]) => [...statics.map(target=>['static',target]),...dynamics.map(target=>['dynamic',target])]
  .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const m14WebGL2LiteralClosure = {
  'packages/engine/web/sharedWebGL2Arena.ts': glEdges(['../rendering/ownedPreparationFailure2D.js','../rendering/packSharedDraws2D.js','./sharedSubmissionStorage2D.js']),
  'packages/engine/dist/web/sharedWebGL2Arena.js': glEdges(['../rendering/ownedPreparationFailure2D.js','./sharedSubmissionStorage2D.js']),
  'packages/engine/dist/web/sharedWebGL2Arena.d.ts': glEdges(['../rendering/packSharedDraws2D.js']),
  'packages/engine/web/sharedWebGL2Shaders.ts': glEdges(['@egret/contracts']),
  'packages/engine/dist/web/sharedWebGL2Shaders.js': glEdges([]),
  'packages/engine/dist/web/sharedWebGL2Shaders.d.ts': glEdges(['@egret/contracts']),
  'packages/engine/web/webgl2LayerState.ts': glEdges(['./sharedWebGL2Options.js','./sharedWebGL2Shaders.js','./webgl2Native.js','./webgl2Native.js','./webgl2Types.js']),
  'packages/engine/dist/web/webgl2LayerState.js': glEdges(['./sharedWebGL2Shaders.js','./webgl2Native.js']),
  'packages/engine/dist/web/webgl2LayerState.d.ts': glEdges(['./sharedWebGL2Options.js','./webgl2Native.js','./webgl2Types.js']),
};
const glTargets = new Set(glModuleNames.flatMap(name=>['web/'+name+'.js','dist/web/'+name+'.js']));
const glClosureFiles = new Set(glModuleNames.flatMap(name=>['packages/engine/web/'+name+'.ts','packages/engine/dist/web/'+name+'.js','packages/engine/dist/web/'+name+'.d.ts']));
for (const directory of ['src','rendering','web','dist']) for (const file of files(path.join(root,'packages/engine',directory))) {
  if (!/\.(?:ts|js)$/.test(file)) continue;
  const relative=path.relative(root,file).split(path.sep).join('/'),code=sceneRead(relative);
  for (const [kind,imported] of sceneGraphEdges(code)) {
    if (!imported.startsWith('.')) continue;
    const target=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),imported)).split(path.sep).join('/');
    // BrowserGame alone may load the optional backend at runtime, only when chosen.
    if (['web/webgl2.js','dist/web/webgl2.js'].includes(target)) {
      if (kind==='dynamic' && ['packages/engine/web/BrowserGame.ts','packages/engine/dist/web/BrowserGame.js'].includes(relative)) continue;
      // Exactly these public option/result types are erased. Neither declaration grants runtime backend admission.
      const typeContracts={
        'packages/engine/web/BrowserGame.ts':["./webgl2.js","SharedWebGL2StartupTiming, SharedWebGL2PageBatching"],
        'packages/engine/dist/web/BrowserGame.d.ts':["./webgl2.js","SharedWebGL2StartupTiming, SharedWebGL2PageBatching"],
        'packages/engine/web/world3d/overlay3D.ts':["../webgl2.js","SharedWebGL2PageBatching"],
        'packages/engine/dist/web/world3d/overlay3D.d.ts':["../webgl2.js","SharedWebGL2PageBatching"]
      };
      const contract=typeContracts[relative];
      if(kind==='static'&&contract&&imported===contract[0]&&
         sceneGraphEdges(code).filter(([edgeKind,edgeTarget])=>edgeKind==='static'&&edgeTarget===imported).length===1&&
         code.replace(/\s+/g,'').includes(("import type { "+contract[1]+" } from '"+imported+"';").replace(/\s+/g,'')))continue;
    }
    if (glTargets.has(target) && !glClosureFiles.has(relative))
      throw new Error('M14: WebGL2 module imported outside exact optional closure: '+relative);
  }
}
const glNativeMethods = [
  'getContextAttributes','getError','isContextLost','getParameter','getShaderPrecisionFormat',
  'getFramebufferAttachmentParameter','checkFramebufferStatus','bindFramebuffer','bindBuffer',
  'bufferData','bufferSubData','getBufferSubData','readPixels','shaderSource','attachShader',
  'getShaderParameter','getProgramParameter','getShaderInfoLog','getProgramInfoLog',
  'getUniformBlockIndex','getActiveUniformBlockParameter','getUniformIndices','getActiveUniforms',
  'getUniformLocation','useProgram','clientWaitSync','activeTexture','bindTexture','bindRenderbuffer',
  'bindVertexArray','bindSampler','bindBufferRange','enable','disable','colorMask','depthMask','depthFunc','frontFace',
  'clearDepth','clearColor','clear','viewport','scissor','depthRange','blendEquationSeparate','blendFuncSeparate',
  'pixelStorei','texParameteri','texStorage2D','texSubImage2D','renderbufferStorage','framebufferTexture2D',
  'framebufferRenderbuffer','drawBuffers','readBuffer','compileShader','linkProgram','detachShader',
  'uniformBlockBinding','uniform1i','uniform1f','uniform2f','enableVertexAttribArray',
  'disableVertexAttribArray','vertexAttribPointer','vertexAttribDivisor','drawArrays','drawElements','flush',
];
const glNativeKinds = ['Buffer','Texture','Renderbuffer','Framebuffer','Shader','Program','VertexArray','Sync'];
for (const file of ['packages/engine/web/webgl2Native.ts','packages/engine/dist/web/webgl2Native.js']) {
  const code=sceneRead(file),typed=file.endsWith('.ts');
  for (const [name,expected] of [['METHODS',glNativeMethods],['KINDS',glNativeKinds]]) {
    const rows=[...code.matchAll(new RegExp('\\bconst\\s+'+name+'(?:\\s*:\\s*readonly\\s+GLNativeKind\\[\\])?\\s*=\\s*\\[([^\\]]*)\\](?:\\s+as\\s+const)?\\s*;','g'))];
    const literal=rows[0]?.[1],actual=literal===undefined?[]:[...literal.matchAll(/'([^']+)'/g)].map(match=>match[1]);
    if (rows.length!==1 || literal.replace(/'[^']*'|\s|,/g,'') || JSON.stringify(actual)!==JSON.stringify(expected)
        || (code.match(new RegExp('\\b'+name+'\\b','g'))??[]).length!==2)
      throw new Error('M14: finite native method/kind list mismatch: '+file+'/'+name);
  }
  // The existing post-call gate follows one fixed scalar observation of the
  // original texSubImage2D return. No new native lookup or invocation is allowed.
  const pageWriteObservation = "if(name==='texSubImage2D'&&this.diagnostics){const state=this.diagnostics,bytes="+
    (typed?"(args[4] as number)*(args[5] as number)*4;":"args[4]*args[5]*4;")+
    "if(state.totals.pageWriteCalls===Number.MAX_SAFE_INTEGER||bytes>Number.MAX_SAFE_INTEGER-state.totals.pageWriteBytes)state.saturated=true;"+
    "state.totals.pageWriteCalls=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteCalls+1);"+
    "state.totals.pageWriteBytes=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteBytes+bytes);}";
  const capturePrefix = "for(const name of [...METHODS,...KINDS.flatMap(kind=>[kind==='Sync'?'fenceSync':'create'+kind,'delete'+kind])]){"+
    (typed?"const candidate=(context as unknown as Record<string,unknown>)[name];":"const candidate=context[name];")+
    "gate();if(typeof candidate!=='function')throw new TypeError(name);";
  const signature=typed?" as (...args:unknown[])=>unknown;":";";
  const timingCapture = "const raw=candidate.bind(context)"+signature+"this.calls.set(name,raw);"+
    "const call=timing&&name==='texSubImage2D'?"+
    (typed?"(...args:unknown[]):unknown=>":"(...args)=>")+
    "{const start=this.recordOwners?this.startTiming():undefined;"+
    "try{return raw(...args);}finally{this.finishTiming('texture-upload',start);}}:raw;";
  const ordinaryCapture = "const call=candidate.bind(context)"+signature+"this.calls.set(name,call);";
  const capture = capturePrefix+(hasGLTiming?timingCapture:ordinaryCapture)+"Object.defineProperty(captured,name,{value:"+
    (typed?"(...args:unknown[]):unknown=>":"(...args)=>")+
    "{gate();const value=call(...args);"+pageWriteObservation+"gate();return value;}});}";
  if (code.replace(/\s+/g,'').split(capture.replace(/\s+/g,'')).length!==2
      || /\bReflect\b|\bObject\s*\.\s*(?:keys|values|entries|getOwnPropertyNames|getOwnPropertyDescriptors|getPrototypeOf)\s*\(|\bfor\s*\([^)]*\bin\b|\b(?:eval|Function)\s*\(/.test(code))
    throw new Error('M14: finite native capture block mismatch: '+file);
}
// M14_WEBGL2_BOUNDARY_END


const sceneLiteralClosure = {
  "packages/engine/rendering/ownedPreparationFailure2D.ts": [],
  "packages/engine/rendering/prepareRectangles2D.ts": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "robust-predicates"
    ]
  ],
  "packages/engine/rendering/texturedPreparationBudget2D.ts": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ]
  ],
  "packages/engine/web/imageProjections2D.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/rendering/packedOrientation.ts": [
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "robust-predicates"
    ]
  ],
  "packages/engine/dist/rendering/ownedPreparationFailure2D.js": [],
  "packages/engine/dist/rendering/ownedPreparationFailure2D.d.ts": [],
  "packages/engine/dist/rendering/prepareRectangles2D.js": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "robust-predicates"
    ]
  ],
  "packages/engine/dist/rendering/prepareRectangles2D.d.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/rendering/texturedPreparationBudget2D.js": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ]
  ],
  "packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts": [
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ]
  ],
  "packages/engine/dist/web/imageProjections2D.js": [],
  "packages/engine/dist/web/imageProjections2D.d.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/rendering/packedOrientation.js": [
    [
      "static",
      "robust-predicates"
    ]
  ],
  "packages/engine/dist/rendering/packedOrientation.d.ts": [
    [
      "static",
      "./prepareRectangles2D.js"
    ]
  ],
  "packages/engine/web/webgpuBindingCache.ts": [
    [
      "static",
      "./webgpuBufferPool.js"
    ]
  ],
  "packages/engine/dist/web/webgpuBindingCache.js": [],
  "packages/engine/dist/web/webgpuBindingCache.d.ts": [
    [
      "static",
      "./webgpuBufferPool.js"
    ]
  ],
  "packages/engine/rendering/preparedBatches2D.ts": [],
  "packages/engine/dist/rendering/preparedBatches2D.js": [],
  "packages/engine/dist/rendering/preparedBatches2D.d.ts": []
};

// M1.3 replaces only these exact edge rows; the complete historical table remains above.
const m13SharedRenderingLiteralClosure = {
  "packages/contracts/dist/SharedGeometry2D.d.ts": [],
  "packages/contracts/dist/SharedGeometry2D.js": [],
  "packages/contracts/dist/SharedMaterial2D.d.ts": [],
  "packages/contracts/dist/SharedMaterial2D.js": [],
  "packages/contracts/dist/SharedRenderFrame2D.d.ts": [
    [
      "static",
      "./HostAdapter.js"
    ],
    [
      "static",
      "./ImageData2D.js"
    ],
    [
      "static",
      "./RenderFrame2D.js"
    ],
    [
      "static",
      "./SharedGeometry2D.js"
    ],
    [
      "static",
      "./SharedMaterial2D.js"
    ],
    [
      "static",
      "./TexturedGeometry2D.js"
    ],
    [
      "static",
      "./TextureViewRegion2D.js"
    ]
  ],
  "packages/contracts/dist/SharedRenderFrame2D.js": [],
  "packages/contracts/dist/TextureViewRegion2D.d.ts": [
    [
      "static",
      "./ImageData2D.js"
    ]
  ],
  "packages/contracts/dist/TextureViewRegion2D.js": [],
  "packages/contracts/src/SharedGeometry2D.ts": [],
  "packages/contracts/src/SharedMaterial2D.ts": [],
  "packages/contracts/src/SharedRenderFrame2D.ts": [
    [
      "static",
      "./HostAdapter.js"
    ],
    [
      "static",
      "./ImageData2D.js"
    ],
    [
      "static",
      "./RenderFrame2D.js"
    ],
    [
      "static",
      "./SharedGeometry2D.js"
    ],
    [
      "static",
      "./SharedMaterial2D.js"
    ],
    [
      "static",
      "./TexturedGeometry2D.js"
    ],
    [
      "static",
      "./TextureViewRegion2D.js"
    ]
  ],
  "packages/contracts/src/TextureViewRegion2D.ts": [
    [
      "static",
      "./ImageData2D.js"
    ]
  ],
  "packages/engine/dist/rendering/packSharedDraws2D.d.ts": [
    [
      "static",
      "./prepareSharedDraws2D.js"
    ]
  ],
  "packages/engine/dist/rendering/packSharedDraws2D.js": [
    [
      "static",
      "./packedOrientation.js"
    ],
    [
      "static",
      "./prepareSharedDraws2D.js"
    ],
    [
      "static",
      "./sharedColor2D.js"
    ]
  ],
  "packages/engine/dist/rendering/preparedSharedBatches2D.d.ts": [
    [
      "static",
      "./packSharedDraws2D.js"
    ],
    [
      "static",
      "./preparedBatches2D.js"
    ]
  ],
  "packages/engine/dist/rendering/preparedSharedBatches2D.js": [
    [
      "static",
      "./packSharedDraws2D.js"
    ]
  ],
  "packages/engine/dist/web/webgpuBufferPool.d.ts": [
    [
      "static",
      "./webgpuLifetime.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ]
  ],
  "packages/engine/dist/web/webgpuBufferPool.js": [
    [
      "static",
      "./webgpuRetentionPool.js"
    ]
  ],
  "packages/engine/dist/web/webgpuSharedPass.d.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/web/webgpuSharedPass.js": [],
  "packages/engine/dist/web/webgpuSharedResolvePass.d.ts": [],
  "packages/engine/dist/web/webgpuSharedResolvePass.js": [],
  "packages/engine/rendering/packSharedDraws2D.ts": [
    [
      "static",
      "./packedOrientation.js"
    ],
    [
      "static",
      "./prepareSharedDraws2D.js"
    ],
    [
      "static",
      "./prepareSharedDraws2D.js"
    ],
    [
      "static",
      "./sharedColor2D.js"
    ]
  ],
  "packages/engine/rendering/preparedSharedBatches2D.ts": [
    [
      "static",
      "./packSharedDraws2D.js"
    ],
    [
      "static",
      "./packSharedDraws2D.js"
    ],
    [
      "static",
      "./preparedBatches2D.js"
    ]
  ],
  "packages/engine/web/webgpuBufferPool.ts": [
    [
      "static",
      "./webgpuLifetime.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ]
  ],
  "packages/engine/web/webgpuSharedPass.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/web/webgpuSharedResolvePass.ts": []
};

// M15 semantic successor: named source/emission/declaration import multisets only.
// Historical S3D1/M13/M14 tables above remain byte-identical; no raw whole-graph pin is renewed.
const m15ResourceRecoveryLiteralClosure = {
  "packages/engine/src/contentTypes.ts": [["static","./manifestResourceTypes.js"],["static","@egret/runtime"]],
  "packages/engine/dist/contentTypes.js": [],
  "packages/engine/dist/contentTypes.d.ts": [["static","./manifestResourceTypes.js"],["static","@egret/runtime"]],
  "packages/engine/src/contentAtlasPages.ts": [["static","./contentArtifacts.js"],["static","@egret/runtime"]],
  "packages/engine/dist/contentAtlasPages.js": [["static","./contentArtifacts.js"]],
  "packages/engine/dist/contentAtlasPages.d.ts": [["static","@egret/runtime"]],
  "packages/engine/src/contentArtifacts.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/contentArtifacts.js": [["static","@egret/runtime"]],
  "packages/engine/dist/contentArtifacts.d.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/contracts/src/ResourceManifest.ts": [["static","./ProjectFormat.generated.js"]],
  "packages/contracts/dist/ResourceManifest.js": [],
  "packages/contracts/dist/ResourceManifest.d.ts": [["static","./ProjectFormat.generated.js"]],
  "packages/contracts/src/resources/manifestAdmission.ts": [["static","../ProjectFormat.generated.js"],["static","../ResourceManifest.js"],["static","./sha256.js"]],
  "packages/contracts/dist/resources/manifestAdmission.js": [["static","./sha256.js"]],
  "packages/contracts/dist/resources/manifestAdmission.d.ts": [["static","../ResourceManifest.js"]],
  "packages/contracts/src/resources/sha256.ts": [],
  "packages/contracts/dist/resources/sha256.js": [],
  "packages/contracts/dist/resources/sha256.d.ts": [],
  "packages/project/src/resources/index.ts": [["static","./content.js"],["static","./content.js"],["static","./manifest.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
  "packages/project/dist/resources/index.js": [["static","./content.js"],["static","./manifest.js"]],
  "packages/project/dist/resources/index.d.ts": [["static","./content.js"],["static","./content.js"],["static","./manifest.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
  "packages/project/src/resources/content.ts": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../live-input.js"],["static","../paths.js"],["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
  "packages/project/dist/resources/content.js": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../live-input.js"],["static","../paths.js"],["static","@egret/contracts/resources"]],
  "packages/project/dist/resources/content.d.ts": [["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"]],
  "packages/project/src/resources/manifest.ts": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../public.js"],["static","../text-input.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"]],
  "packages/project/dist/resources/manifest.js": [["static","../api.js"],["static","../diagnostics.js"],["static","../limits.js"],["static","../text-input.js"],["static","@egret/contracts/resources"]],
  "packages/project/dist/resources/manifest.d.ts": [["static","../public.js"],["static","@egret/contracts"],["static","@egret/contracts/resources"]],
  "packages/engine/src/manifestResourceTypes.ts": [["static","@egret/runtime"]],
  "packages/engine/dist/manifestResourceTypes.js": [],
  "packages/engine/dist/manifestResourceTypes.d.ts": [["static","@egret/runtime"]],
  "packages/engine/src/manifestResourceState.ts": [["static","./manifestResourceTypes.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/manifestResourceState.js": [["static","@egret/contracts/resources"],["static","@egret/runtime"]],
  "packages/engine/dist/manifestResourceState.d.ts": [["static","./manifestResourceTypes.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/runtime"]],
  "packages/engine/src/manifestAssetGroup.ts": [["static","./assetGroup.js"],["static","./manifestResourceState.js"],["static","./manifestResourceState.js"],["static","./manifestResourceTypes.js"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/manifestAssetGroup.js": [["static","./manifestResourceState.js"],["static","@egret/contracts/resources"],["static","@egret/runtime"]],
  "packages/engine/dist/manifestAssetGroup.d.ts": [["static","./assetGroup.js"],["static","./manifestResourceTypes.js"],["static","@egret/runtime"]],
  "packages/engine/src/bitmapBindingTicket.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/bitmapBindingTicket.js": [["static","@egret/runtime"]],
  "packages/engine/dist/bitmapBindingTicket.d.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/web/ManifestByteSource.ts": [["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","#egret-manifest-resources"],["static","#egret-manifest-resources"]],
  "packages/engine/dist/web/ManifestByteSource.js": [["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","#egret-manifest-resources"]],
  "packages/engine/dist/web/ManifestByteSource.d.ts": [["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","#egret-manifest-resources"]],
  "packages/engine/web/BrowserTextureProvider.ts": [["static","./ManifestByteSource.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/web/BrowserTextureProvider.js": [["static","@egret/contracts"],["static","@egret/runtime"]],
  "packages/engine/dist/web/BrowserTextureProvider.d.ts": [["static","./ManifestByteSource.js"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/web/sharedDeviceSession.ts": [],
  "packages/engine/dist/web/sharedDeviceSession.js": [],
  "packages/engine/dist/web/sharedDeviceSession.d.ts": [],
  "packages/engine/web/sharedFrameUpload.ts": [["static","@egret/contracts"]],
  "packages/engine/dist/web/sharedFrameUpload.js": [],
  "packages/engine/dist/web/sharedFrameUpload.d.ts": [["static","@egret/contracts"]],
  "packages/engine/web/webgpu.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","./WebGPUHost.js"],["static","./WebGPUHost.js"],["static","./WebGPUHost.js"]],
  "packages/engine/dist/web/webgpu.js": [["static","./WebGPUHost.js"]],
  "packages/engine/dist/web/webgpu.d.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","./WebGPUHost.js"],["static","./WebGPUHost.js"],["static","./WebGPUHost.js"]],
  "packages/engine/web/webgpuLifetime.ts": [["static","./sharedHostDeferred.js"]],
  "packages/engine/dist/web/webgpuLifetime.js": [["static","./sharedHostDeferred.js"]],
  "packages/engine/dist/web/webgpuLifetime.d.ts": [["static","./sharedHostDeferred.js"]],
  "packages/engine/web/sharedHostDeferred.ts": [],
  "packages/engine/dist/web/sharedHostDeferred.js": [],
  "packages/engine/dist/web/sharedHostDeferred.d.ts": [],
  "packages/engine/web/webgpuRetentionPool.ts": [["static","./sharedRetentionLedger.js"],["static","./sharedRetentionLedger.js"],["static","./webgpuLifetime.js"]],
  "packages/engine/dist/web/webgpuRetentionPool.js": [["static","./sharedRetentionLedger.js"]],
  "packages/engine/dist/web/webgpuRetentionPool.d.ts": [["static","./sharedRetentionLedger.js"],["static","./webgpuLifetime.js"]],
  "packages/engine/web/webgl2Types.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","@egret/contracts"]],
  "packages/engine/dist/web/webgl2Types.js": [],
  "packages/engine/dist/web/webgl2Types.d.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","@egret/contracts"]],
  "packages/engine/web/webgl2.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","./sharedWebGL2Options.js"],["static","./WebGL2Host.js"],["static","./webgl2Types.js"]],
  "packages/engine/dist/web/webgl2.js": [["static","./WebGL2Host.js"]],
  "packages/engine/dist/web/webgl2.d.ts": [["static","./sharedDeviceSession.js"],["static","./sharedFrameUpload.js"],["static","./sharedWebGL2Options.js"],["static","./WebGL2Host.js"],["static","./webgl2Types.js"]],
  "packages/runtime/src/Bitmap.ts": [["static","./AssetLease.js"],["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./sequenceClip.js"],["static","./sharedFrameCapture.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/Bitmap.js": [["static","./AssetLease.js"],["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./sharedFrameCapture.js"],["static","./Texture.js"]],
  "packages/runtime/dist/Bitmap.d.ts": [["static","./AssetLease.js"],["static","./bitmapDisplayState.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./sequenceClip.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  "packages/runtime/src/bitmapDisplayState.ts": [["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./DisplayObject.js"],["static","./displayVisualState.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/bitmapDisplayState.js": [["static","./displayVisualState.js"]],
  "packages/runtime/dist/bitmapDisplayState.d.ts": [["static","./AssetLease.js"],["static","./atlasFrameLayout.js"],["static","./DisplayObject.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  "packages/runtime/src/ownership.ts": [["static","./AssetLease.js"],["static","./assetManagerOwnerState.js"],["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/ownership.js": [["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"]],
  "packages/runtime/dist/ownership.d.ts": [["static","./AssetLease.js"],["static","./assetManagerOwnerState.js"],["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./Texture.js"],["static","@egret/contracts"]],
  // Diagnostics: exact existing owner and erased CPU-observation edges.

  "packages/engine/web/sharedRetentionLedger.ts": [],
  "packages/engine/dist/web/sharedRetentionLedger.js": [],
  "packages/engine/dist/web/sharedRetentionLedger.d.ts": [],
  "packages/engine/rendering/sharedColor2D.ts": [["static","./srgbBytes.js"],["static","@egret/contracts"],["static","@egret/contracts"]],
  "packages/engine/dist/rendering/sharedColor2D.js": [["static","./srgbBytes.js"],["static","@egret/contracts"]],
  "packages/engine/dist/rendering/sharedColor2D.d.ts": [["static","@egret/contracts"]],
  "packages/engine/web/prepareSharedSubmission2D.ts": [["static","../rendering/ownedPreparationFailure2D.js"],["static","../rendering/packSharedDraws2D.js"],["static","../rendering/prepareSharedDraws2D.js"],["static","../rendering/sharedColor2D.js"],["static","../rendering/sharedColor2D.js"],["static","./imageProjections2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedWebGPUOptions.js"]],
  "packages/engine/dist/web/prepareSharedSubmission2D.js": [["static","../rendering/ownedPreparationFailure2D.js"],["static","../rendering/packSharedDraws2D.js"],["static","../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"]],
  "packages/engine/dist/web/prepareSharedSubmission2D.d.ts": [["static","../rendering/packSharedDraws2D.js"],["static","../rendering/prepareSharedDraws2D.js"],["static","../rendering/sharedColor2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedSubmissionStorage2D.js"],["static","./sharedWebGPUOptions.js"]]
};

// M1.2 keeps the four retained tables above unchanged. The existing stock-ledger
// check makes this one previously erased dependency a runtime static edge.
const m12IncrementalRenderingLiteralClosure = {
};

// M3.1 finite named source/emission/declaration successor; retained tables stay intact.
const m31UiLiteralClosure = {
  "packages/runtime/src/DisplayObjectContainer.ts": [["static","./displayHitState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/DisplayObjectContainer.js": [["static","./displayHitState.js"],["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/DisplayObjectContainer.d.ts": [["static","./DisplayObject.js"],["static","./ownership.js"]],
  "packages/runtime/src/Scope.ts": [["static","./CancellationController.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/Scope.js": [["static","./CancellationController.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/Scope.d.ts": [["static","./ownership.js"],["static","@egret/contracts"]],
  "packages/runtime/src/displayHitState.ts": [["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/displayHitState.js": [["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/displayHitState.d.ts": [["static","./DisplayObject.js"],["static","@egret/contracts"]],
  "packages/runtime/src/displayTreeState.ts": [["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./Stage.js"]],
  "packages/runtime/dist/displayTreeState.js": [["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./ownership.js"]],
  "packages/runtime/dist/displayTreeState.d.ts": [["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./Stage.js"]],
  "packages/engine/src/pointerInput.ts": [["static","./internal/mouseInputFactoryState.js"],["static","./internal/uiFactoryState.js"],["static","./mouseInput.js"],["static","./pointerInputTypes.js"],["static","./pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/input"],["static","@egret/runtime/input"]],
  "packages/engine/dist/pointerInput.js": [["static","./internal/mouseInputFactoryState.js"],["static","./internal/uiFactoryState.js"],["static","@egret/runtime"],["static","@egret/runtime/input"]],
  "packages/engine/dist/pointerInput.d.ts": [["static","./pointerInputTypes.js"],["static","./pointerInputTypes.js"]],
  "packages/runtime/src/ui/index.ts": [["static","./displayCommit.js"],["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"],["static","./types.js"]],
  "packages/runtime/dist/ui/index.js": [["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"]],
  "packages/runtime/dist/ui/index.d.ts": [["static","./displayCommit.js"],["static","./displayCommit.js"],["static","./heightIndex.js"],["static","./layout.js"],["static","./types.js"]],
  "packages/runtime/src/ui/managedState.ts": [["static","../DisplayObject.js"],["static","../displayTreeState.js"],["static","../EgretError.js"]],
  "packages/runtime/dist/ui/managedState.js": [["static","../displayTreeState.js"],["static","../EgretError.js"]],
  "packages/runtime/dist/ui/managedState.d.ts": [["static","../DisplayObject.js"]],
  "packages/runtime/src/ui/layout.ts": [["static","../EgretError.js"],["static","./types.js"]],
  "packages/runtime/dist/ui/layout.js": [["static","../EgretError.js"]],
  "packages/runtime/dist/ui/layout.d.ts": [["static","./types.js"]],
  "packages/runtime/src/ui/heightIndex.ts": [["static","../EgretError.js"],["static","./types.js"]],
  "packages/runtime/dist/ui/heightIndex.js": [["static","../EgretError.js"]],
  "packages/runtime/dist/ui/heightIndex.d.ts": [["static","./types.js"]],
  "packages/runtime/src/ui/types.ts": [],
  "packages/runtime/dist/ui/types.js": [],
  "packages/runtime/dist/ui/types.d.ts": [],
  "packages/engine/src/ui/virtualList.ts": [["static","./types.js"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],
  "packages/engine/dist/ui/virtualList.js": [["static","@egret/runtime"]],
  "packages/engine/dist/ui/virtualList.d.ts": [["static","./types.js"],["static","@egret/runtime/ui"]]
};

// Exact reviewed sequence edges override only their current cooperating owners.
const m22SequenceLiteralClosure = {
  "packages/engine/src/sequencePlayback.ts": [
    [
      "static",
      "./gameClockTypes.js"
    ],
    [
      "static",
      "./sequencePlaybackTypes.js"
    ],
    [
      "static",
      "./sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequencePlayback.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequencePlayback.d.ts": [
    [
      "static",
      "./gameClockTypes.js"
    ],
    [
      "static",
      "./sequencePlaybackTypes.js"
    ],
    [
      "static",
      "./sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/sequenceTargetClaims.ts": [
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequenceTargetClaims.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/sequenceTargetClaims.d.ts": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/internal/sequenceControllerFactoryState.ts": [
    [
      "static",
      "../gameClockTypes.js"
    ],
    [
      "static",
      "../sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/sequenceControllerFactoryState.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/sequenceControllerFactoryState.d.ts": [
    [
      "static",
      "../gameClockTypes.js"
    ],
    [
      "static",
      "../sequenceTargetClaims.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/animation/sequenceCoordinator.ts": [
    [
      "static",
      "../gameClockTypes.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceCoordinator.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceCoordinator.d.ts": [
    [
      "static",
      "../gameClockTypes.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ]
  ],
  "packages/engine/src/animation/sequenceMath.ts": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceMath.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceMath.d.ts": [],
  "packages/engine/src/animation/types.ts": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/types.js": [],
  "packages/engine/dist/animation/types.d.ts": [
    [
      "static",
      "@egret/runtime"
    ]
  ]
};

// M3.2: reviewed optional paragraph/UI owners; predecessor maps remain unchanged.
const m32ParagraphLiteralClosure = {
  "packages/engine/dist/paragraph.d.ts": [
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ]
  ],
  "packages/engine/dist/paragraph.js": [
    [
      "static",
      "./internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ]
  ],
  "packages/engine/dist/web/CanvasKitParagraphProvider.d.ts": [
    [
      "static",
      "./canvasKitParagraphGeometry.js"
    ],
    [
      "static",
      "@egret/engine/paragraph"
    ]
  ],
  "packages/engine/dist/web/CanvasKitParagraphProvider.js": [
    [
      "static",
      "./canvasKitParagraphGeometry.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/paragraph.ts": [
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "./internal/textFieldFactoryState.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ],
    [
      "static",
      "@egret/runtime/paragraph"
    ]
  ],
  "packages/engine/web/CanvasKitParagraphProvider.ts": [
    [
      "static",
      "./canvasKitParagraphGeometry.js"
    ],
    [
      "static",
      "./canvasKitParagraphGeometry.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/engine/paragraph"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/runtime/dist/paragraph/Paragraph.d.ts": [
    [
      "static",
      "../DisplayObjectContainer.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../Scope.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/paragraph/Paragraph.js": [
    [
      "static",
      "../Bitmap.js"
    ],
    [
      "static",
      "../CancellationController.js"
    ],
    [
      "static",
      "../DisplayObjectContainer.js"
    ],
    [
      "static",
      "../displayTreeState.js"
    ],
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../Scope.js"
    ],
    [
      "static",
      "../textDisplayState.js"
    ],
    [
      "static",
      "../ui/managedState.js"
    ],
    [
      "static",
      "./request.js"
    ]
  ],
  "packages/runtime/dist/paragraph/ParagraphCache.d.ts": [
    [
      "static",
      "../AssetManager.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/runtime/dist/paragraph/ParagraphCache.js": [
    [
      "static",
      "../AssetLease.js"
    ],
    [
      "static",
      "../assetManagerOwnerState.js"
    ],
    [
      "static",
      "../AssetRef.js"
    ],
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../Texture.js"
    ],
    [
      "static",
      "./geometry.js"
    ],
    [
      "static",
      "./Paragraph.js"
    ],
    [
      "static",
      "./request.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/paragraph/index.d.ts": [
    [
      "static",
      "./ParagraphCache.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/runtime/dist/paragraph/index.js": [
    [
      "static",
      "./ParagraphCache.js"
    ]
  ],
  "packages/runtime/dist/paragraph/request.d.ts": [
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/runtime/dist/paragraph/request.js": [
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/paragraph/types.d.ts": [
    [
      "static",
      "../AssetLease.js"
    ],
    [
      "static",
      "../DisplayObjectContainer.js"
    ],
    [
      "static",
      "../Texture.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/paragraph/types.js": [],
  "packages/runtime/src/paragraph/Paragraph.ts": [
    [
      "static",
      "../Bitmap.js"
    ],
    [
      "static",
      "../CancellationController.js"
    ],
    [
      "static",
      "../DisplayObjectContainer.js"
    ],
    [
      "static",
      "../displayTreeState.js"
    ],
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../Scope.js"
    ],
    [
      "static",
      "../textDisplayState.js"
    ],
    [
      "static",
      "../ui/managedState.js"
    ],
    [
      "static",
      "./request.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/src/paragraph/ParagraphCache.ts": [
    [
      "static",
      "../AssetLease.js"
    ],
    [
      "static",
      "../AssetLease.js"
    ],
    [
      "static",
      "../AssetManager.js"
    ],
    [
      "static",
      "../assetManagerOwnerState.js"
    ],
    [
      "static",
      "../AssetRef.js"
    ],
    [
      "static",
      "../AssetRef.js"
    ],
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "../ownership.js"
    ],
    [
      "static",
      "../Texture.js"
    ],
    [
      "static",
      "../Texture.js"
    ],
    [
      "static",
      "./geometry.js"
    ],
    [
      "static",
      "./Paragraph.js"
    ],
    [
      "static",
      "./request.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/src/paragraph/index.ts": [
    [
      "static",
      "./ParagraphCache.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/runtime/src/paragraph/request.ts": [
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/src/paragraph/types.ts": [
    [
      "static",
      "../AssetLease.js"
    ],
    [
      "static",
      "../DisplayObjectContainer.js"
    ],
    [
      "static",
      "../Texture.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/web/canvasKitParagraphGeometry.ts": [
    [
      "static",
      "@egret/engine/paragraph"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/canvasKitParagraphGeometry.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/canvasKitParagraphGeometry.d.ts": [
    [
      "static",
      "@egret/engine/paragraph"
    ]
  ],
  "packages/runtime/src/paragraph/geometry.ts": [
    [
      "static",
      "../EgretError.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/runtime/dist/paragraph/geometry.js": [
    [
      "static",
      "../EgretError.js"
    ]
  ],
  "packages/runtime/dist/paragraph/geometry.d.ts": [
    [
      "static",
      "./types.js"
    ]
  ]
};

// Prepared subtree assembly adds exact literal edges, without public private-module access.
const preparedSubtreeLiteralClosure = {
  "packages/engine/src/Engine.ts": [["static","./assetGroup.js"],["static","./assetGroup.js"],["static","./assetGroupTypes.js"],["static","./bitmapBindingTicket.js"],["static","./bitmapBindingTicket.js"],["static","./bitmapResourceSlot.js"],["static","./bitmapResourceSlot.js"],["static","./closeHost.js"],["static","./displaySubtreeTicket.js"],["static","./displaySubtreeTicket.js"],["static","./gameClock.js"],["static","./gameClock.js"],["static","./gameClockTypes.js"],["static","./internal/contentFactoryState.js"],["static","./internal/sequenceControllerFactoryState.js"],["static","./internal/sequenceControllerFactoryState.js"],["static","./internal/textFieldFactoryState.js"],["static","./internal/texturedFrameState.js"],["static","./internal/uiFactoryState.js"],["static","./internal/uiFactoryState.js"],["static","./manifestAssetGroup.js"],["static","./manifestAssetGroup.js"],["static","./manifestResourceTypes.js"],["static","./mouseInput.js"],["static","./mouseInput.js"],["static","./sequencePlayback.js"],["static","./sequencePlayback.js"],["static","./sequencePlaybackTypes.js"],["static","./sequenceTargetClaims.js"],["static","./tween.js"],["static","./tween.js"],["static","./tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/Engine.js": [["static","./assetGroup.js"],["static","./bitmapBindingTicket.js"],["static","./bitmapResourceSlot.js"],["static","./closeHost.js"],["static","./displaySubtreeTicket.js"],["static","./gameClock.js"],["static","./internal/contentFactoryState.js"],["static","./internal/sequenceControllerFactoryState.js"],["static","./internal/textFieldFactoryState.js"],["static","./internal/texturedFrameState.js"],["static","./internal/uiFactoryState.js"],["static","./manifestAssetGroup.js"],["static","./mouseInput.js"],["static","./sequencePlayback.js"],["static","./sequenceTargetClaims.js"],["static","./tween.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/Engine.d.ts": [["static","./assetGroupTypes.js"],["static","./bitmapBindingTicket.js"],["static","./bitmapResourceSlot.js"],["static","./displaySubtreeTicket.js"],["static","./gameClock.js"],["static","./gameClockTypes.js"],["static","./manifestResourceTypes.js"],["static","./sequencePlaybackTypes.js"],["static","./tweenTypes.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/contracts/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/src/displaySubtreeTicket.ts": [["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/engine/dist/displaySubtreeTicket.js": [["static","@egret/runtime"]],
  "packages/engine/dist/displaySubtreeTicket.d.ts": [["dynamic","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime"]],
  "packages/runtime/src/preparedDisplaySubtree.ts": [["static","./Bitmap.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./Stage.js"],["static","./textDisplayState.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/preparedDisplaySubtree.js": [["static","./Bitmap.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./Scope.js"],["static","./sharedFrameCapture.js"],["static","./textDisplayState.js"],["static","./ui/managedState.js"]],
  "packages/runtime/dist/preparedDisplaySubtree.d.ts": [["static","./ownership.js"],["static","./Stage.js"]],
  "packages/runtime/src/Stage.ts": [["static","./displayHitTest.js"],["static","./displayHitTest.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./preparedDisplaySubtree.js"]],
  "packages/runtime/dist/Stage.js": [["static","./displayHitTest.js"],["static","./DisplayObjectContainer.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./ownership.js"],["static","./preparedDisplaySubtree.js"]],
  "packages/runtime/dist/Stage.d.ts": [["static","./displayHitTest.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./ownership.js"],["static","./ownership.js"]]
};

// Exact source, emission and declaration edges for the bounded shared effects.
const m34EffectLiteralClosure = {
  "packages/runtime/src/renderEffect.ts": [
    [
      "static",
      "./Bitmap.js"
    ],
    [
      "static",
      "./bitmapDisplayState.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/renderEffect.js": [
    [
      "static",
      "./bitmapDisplayState.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./ownership.js"
    ]
  ],
  "packages/runtime/dist/renderEffect.d.ts": [
    [
      "static",
      "./Bitmap.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/src/DisplayObject.ts": [
    [
      "static",
      "./displayBounds.js"
    ],
    [
      "static",
      "./displayBounds.js"
    ],
    [
      "static",
      "./displayCoordinates.js"
    ],
    [
      "static",
      "./displayCoordinates.js"
    ],
    [
      "static",
      "./displayHitState.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./EventDispatcher.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./renderEffect.js"
    ],
    [
      "static",
      "./renderEffect.js"
    ],
    [
      "static",
      "./ui/managedState.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/DisplayObject.js": [
    [
      "static",
      "./displayBounds.js"
    ],
    [
      "static",
      "./displayCoordinates.js"
    ],
    [
      "static",
      "./displayHitState.js"
    ],
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./displayVisualState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./EventDispatcher.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./renderEffect.js"
    ],
    [
      "static",
      "./ui/managedState.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/dist/DisplayObject.d.ts": [
    [
      "static",
      "./displayBounds.js"
    ],
    [
      "static",
      "./displayCoordinates.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./EventDispatcher.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./renderEffect.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/runtime/src/displayVisualState.ts": [["static","./DisplayObject.js"],["static","./displayTreeState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./ownership.js"],["static","./renderEffect.js"],["static","./ui/managedState.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/displayVisualState.js": [
    [
      "static",
      "./displayTreeState.js"
    ],
    [
      "static",
      "./EgretError.js"
    ],
    [
      "static",
      "./ownership.js"
    ],
    [
      "static",
      "./ui/managedState.js"
    ]
  ],
  "packages/runtime/dist/displayVisualState.d.ts": [["static","./DisplayObject.js"],["static","./graphicsShape.js"],["static","./renderEffect.js"],["static","@egret/contracts"]],
  "packages/runtime/src/sharedFrameCapture.ts": [["static","./Bitmap.js"],["static","./bitmapDisplayState.js"],["static","./DisplayObject.js"],["static","./DisplayObjectContainer.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./ownership.js"],["static","./Stage.js"],["static","./textDisplayState.js"],["static","./textDisplayState.js"],["static","@egret/contracts"],["static","@egret/contracts"]],
  "packages/runtime/dist/sharedFrameCapture.js": [["static","./Bitmap.js"],["static","./displayTransform.js"],["static","./displayTreeState.js"],["static","./displayVisualState.js"],["static","./EgretError.js"],["static","./graphicsShape.js"],["static","./meshCaptureSnapshot.js"],["static","./meshDisplayState.js"],["static","./ownership.js"],["static","./textDisplayState.js"],["static","@egret/contracts"]],
  "packages/runtime/dist/sharedFrameCapture.d.ts": [
    [
      "static",
      "./bitmapDisplayState.js"
    ],
    [
      "static",
      "./DisplayObject.js"
    ],
    [
      "static",
      "./DisplayObjectContainer.js"
    ],
    [
      "static",
      "./Stage.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/web/webgpuImageResidency.ts": [["static","./imageProjections2D.js"],["static","./webgpuLifetime.js"],["static","@egret/contracts"]],
  "packages/engine/dist/web/webgpuImageResidency.js": [],
  "packages/engine/dist/web/webgpuImageResidency.d.ts": [["static","./imageProjections2D.js"],["static","./webgpuLifetime.js"],["static","@egret/contracts"]],
  "packages/engine/web/WebGPUHost.ts": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/packSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/packSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/preparedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/prepareRectangles2D.js"
    ],
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedEffects2D.js"
    ],
    [
      "static",
      "../rendering/sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./imageProjections2D.js"
    ],
    [
      "static",
      "./prepareSharedSubmission2D.js"
    ],
    [
      "static",
      "./prepareSharedSubmission2D.js"
    ],
    [
      "static",
      "./sharedDeviceSession.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedFrameUpload.js"
    ],
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "./webgpuBindingCache.js"
    ],
    [
      "static",
      "./webgpuBindingCache.js"
    ],
    [
      "static",
      "./webgpuBufferPool.js"
    ],
    [
      "static",
      "./webgpuImageResidency.js"
    ],
    [
      "static",
      "./webgpuLifetime.js"
    ],
    [
      "static",
      "./webgpuLifetime.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ],
    [
      "static",
      "./webgpuSharedPass.js"
    ],
    [
      "static",
      "./webgpuSharedResolvePass.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "#egret-textured-frame-state"
    ]
  ],
  "packages/engine/dist/web/WebGPUHost.js": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/packSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/preparedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/prepareRectangles2D.js"
    ],
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./prepareSharedSubmission2D.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "./webgpuBindingCache.js"
    ],
    [
      "static",
      "./webgpuImageResidency.js"
    ],
    [
      "static",
      "./webgpuLifetime.js"
    ],
    [
      "static",
      "./webgpuRetentionPool.js"
    ],
    [
      "static",
      "./webgpuSharedPass.js"
    ],
    [
      "static",
      "./webgpuSharedResolvePass.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "#egret-textured-frame-state"
    ]
  ],
  "packages/engine/dist/web/WebGPUHost.d.ts": [
    [
      "static",
      "./sharedDeviceSession.js"
    ],
    [
      "static",
      "./sharedFrameUpload.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "./sharedWebGPUOptions.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/web/WebGL2Host.ts": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/packSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/preparedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/prepareRectangles2D.js"
    ],
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedEffects2D.js"
    ],
    [
      "static",
      "../rendering/sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./sharedDeviceSession.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedFrameUpload.js"
    ],
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./sharedSubmissionStorage2D.js"
    ],
    [
      "static",
      "./sharedSubmissionStorage2D.js"
    ],
    [
      "static",
      "./sharedWebGL2Arena.js"
    ],
    [
      "static",
      "./sharedWebGL2Arena.js"
    ],
    [
      "static",
      "./sharedWebGL2Options.js"
    ],
    [
      "static",
      "./sharedWebGL2Options.js"
    ],
    [
      "static",
      "./sharedWebGL2Shaders.js"
    ],
    [
      "static",
      "./webgl2LayerState.js"
    ],
    [
      "static",
      "./webgl2LayerState.js"
    ],
    [
      "static",
      "./webgl2Native.js"
    ],
    [
      "static",
      "./webgl2Native.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "#egret-textured-frame-state"
    ]
  ],
  "packages/engine/dist/web/WebGL2Host.js": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/packSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/preparedBatches2D.js"
    ],
    [
      "static",
      "../rendering/preparedSharedBatches2D.js"
    ],
    [
      "static",
      "../rendering/prepareRectangles2D.js"
    ],
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./sharedEffectShaders.js"
    ],
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./sharedSubmissionStorage2D.js"
    ],
    [
      "static",
      "./sharedWebGL2Arena.js"
    ],
    [
      "static",
      "./sharedWebGL2Options.js"
    ],
    [
      "static",
      "./sharedWebGL2Shaders.js"
    ],
    [
      "static",
      "./webgl2LayerState.js"
    ],
    [
      "static",
      "./webgl2Native.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "#egret-textured-frame-state"
    ]
  ],
  "packages/engine/dist/web/WebGL2Host.d.ts": [
    [
      "static",
      "./sharedWebGL2Options.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ]
  ],
  "packages/engine/web/sharedEffectShaders.ts": [],
  "packages/engine/dist/web/sharedEffectShaders.js": [],
  "packages/engine/dist/web/sharedEffectShaders.d.ts": [],
  "packages/engine/web/sharedWebGPUOptions.ts": [
    [
      "static",
      "./WebGPUHost.js"
    ]
  ],
  "packages/engine/dist/web/sharedWebGPUOptions.js": [],
  "packages/engine/dist/web/sharedWebGPUOptions.d.ts": [
    [
      "static",
      "./WebGPUHost.js"
    ]
  ],
  "packages/engine/web/sharedWebGL2Options.ts": [
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "./sharedSubmissionStorage2D.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ]
  ],
  "packages/engine/dist/web/sharedWebGL2Options.js": [],
  "packages/engine/dist/web/sharedWebGL2Options.d.ts": [
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "./sharedSubmissionStorage2D.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ]
  ],
  "packages/engine/web/sharedSubmissionStorage2D.ts": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "./imageProjections2D.js"
    ]
  ],
  "packages/engine/dist/web/sharedSubmissionStorage2D.js": [
    [
      "static",
      "../rendering/ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ]
  ],
  "packages/engine/dist/web/sharedSubmissionStorage2D.d.ts": [
    [
      "static",
      "../rendering/prepareSharedDraws2D.js"
    ],
    [
      "static",
      "../rendering/sharedColor2D.js"
    ],
    [
      "static",
      "./imageProjections2D.js"
    ]
  ],
  "packages/engine/web/webgl2Native.ts": [
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/webgl2Native.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/webgl2Native.d.ts": [
    [
      "static",
      "./sharedRetentionLedger.js"
    ],
    [
      "static",
      "./webgl2Types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/rendering/sharedEffects2D.ts": [
    [
      "static",
      "./srgbBytes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/rendering/sharedEffects2D.js": [["static","./srgbBytes.js"]],
  "packages/engine/dist/rendering/sharedEffects2D.d.ts": [
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/rendering/prepareSharedDraws2D.ts": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./sharedColor2D.js"
    ],
    [
      "static",
      "./sharedEffects2D.js"
    ],
    [
      "static",
      "./sharedEffects2D.js"
    ],
    [
      "static",
      "./sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./texturedPreparationBudget2D.js"
    ],
    [
      "static",
      "./texturedPreparationBudget2D.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/rendering/prepareSharedDraws2D.js": [
    [
      "static",
      "./ownedPreparationFailure2D.js"
    ],
    [
      "static",
      "./prepareRectangles2D.js"
    ],
    [
      "static",
      "./sharedColor2D.js"
    ],
    [
      "static",
      "./sharedEffects2D.js"
    ],
    [
      "static",
      "./texturedPreparationBudget2D.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ],
  "packages/engine/dist/rendering/prepareSharedDraws2D.d.ts": [
    [
      "static",
      "./sharedEffects2D.js"
    ],
    [
      "static",
      "./sharedPreparationRetention2D.js"
    ],
    [
      "static",
      "./texturedPreparationBudget2D.js"
    ],
    [
      "static",
      "./texturedPreparationBudget2D.js"
    ],
    [
      "static",
      "@egret/contracts"
    ]
  ]
};

const fontResourceLiteralClosure = {
  "packages/engine/src/fontContentLoader.ts": [
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "./fontContentTypes.js"
    ],
    [
      "static",
      "./internal/contentFactoryState.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "./manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/fontContentLoader.js": [
    [
      "static",
      "./internal/contentFactoryState.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/fontContentLoader.d.ts": [
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "./fontContentTypes.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ]
  ],
  "packages/engine/web/ManifestFontContentLoader.ts": [
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/engine"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/engine/resources"
    ]
  ],
  "packages/engine/dist/web/ManifestFontContentLoader.js": [
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "@egret/engine/resources"
    ]
  ],
  "packages/engine/dist/web/ManifestFontContentLoader.d.ts": [
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/engine"
    ],
    [
      "static",
      "@egret/engine/resources"
    ]
  ],
  "packages/engine/web/CanvasKitFontSetProvider.ts": [
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/engine/paragraph"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/CanvasKitFontSetProvider.js": [
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/CanvasKitFontSetProvider.d.ts": [
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "@egret/engine/paragraph"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/resources.ts": [
    [
      "static",
      "./contentLoader.js"
    ],
    [
      "static",
      "./contentTypes.js"
    ],
    [
      "static",
      "./fontContentLoader.js"
    ],
    [
      "static",
      "./fontContentTypes.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "./manifestResourceTypes.js"
    ]
  ],
  "packages/engine/dist/resources.js": [
    [
      "static",
      "./contentLoader.js"
    ],
    [
      "static",
      "./fontContentLoader.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ]
  ],
  "packages/engine/dist/resources.d.ts": [
    [
      "static",
      "./contentLoader.js"
    ],
    [
      "static",
      "./contentTypes.js"
    ],
    [
      "static",
      "./fontContentLoader.js"
    ],
    [
      "static",
      "./fontContentTypes.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "./manifestResourceTypes.js"
    ]
  ],
  "packages/engine/web/resources.ts": [
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestFontContentLoader.js"
    ],
    [
      "static",
      "./ManifestFontContentLoader.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/engine"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/resources.js": [
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestFontContentLoader.js"
    ],
    [
      "static",
      "@egret/engine/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/web/resources.d.ts": [
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./BrowserTextureProvider.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestByteSource.js"
    ],
    [
      "static",
      "./ManifestFontContentLoader.js"
    ],
    [
      "static",
      "./ManifestFontContentLoader.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/engine"
    ],
    [
      "static",
      "@egret/engine/resources"
    ]
  ],
  "packages/engine/src/fontContentTypes.ts": [
    [
      "static",
      "./manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/fontContentTypes.js": [],
  "packages/engine/dist/fontContentTypes.d.ts": [
    [
      "static",
      "./manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/web/paragraph.ts": [
    [
      "static",
      "./CanvasKitFontSetProvider.js"
    ],
    [
      "static",
      "./CanvasKitFontSetProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ]
  ],
  "packages/engine/dist/web/paragraph.js": [
    [
      "static",
      "./CanvasKitFontSetProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ]
  ],
  "packages/engine/dist/web/paragraph.d.ts": [
    [
      "static",
      "./CanvasKitFontSetProvider.js"
    ],
    [
      "static",
      "./CanvasKitFontSetProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ],
    [
      "static",
      "./CanvasKitParagraphProvider.js"
    ]
  ],
  "packages/contracts/src/resources/index.ts": [
    [
      "static",
      "../ResourceManifest.js"
    ],
    [
      "static",
      "./fontArtifact.js"
    ],
    [
      "static",
      "./manifestAdmission.js"
    ]
  ],
  "packages/contracts/dist/resources/index.js": [
    [
      "static",
      "./fontArtifact.js"
    ],
    [
      "static",
      "./manifestAdmission.js"
    ]
  ],
  "packages/contracts/dist/resources/index.d.ts": [
    [
      "static",
      "../ResourceManifest.js"
    ],
    [
      "static",
      "./fontArtifact.js"
    ],
    [
      "static",
      "./manifestAdmission.js"
    ]
  ],
  "packages/contracts/src/resources/fontArtifact.ts": [],
  "packages/contracts/dist/resources/fontArtifact.js": [],
  "packages/contracts/dist/resources/fontArtifact.d.ts": []
};
// One reviewed M2.4 optional RESET composition; prior closures remain unchanged.
const sequenceResetLiteralClosure = {
  "packages/engine/src/animation/index.ts": [
    [
      "static",
      "./sequenceController.js"
    ],
    [
      "static",
      "./sequenceResetSlot.js"
    ],
    [
      "static",
      "./sequenceResetTypes.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/engine/dist/animation/index.js": [
    [
      "static",
      "./sequenceController.js"
    ],
    [
      "static",
      "./sequenceResetSlot.js"
    ]
  ],
  "packages/engine/dist/animation/index.d.ts": [
    [
      "static",
      "./sequenceController.js"
    ],
    [
      "static",
      "./sequenceResetSlot.js"
    ],
    [
      "static",
      "./sequenceResetTypes.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/engine/src/animation/sequenceController.ts": [
    [
      "static",
      "../Engine.js"
    ],
    [
      "static",
      "../gameClockTypes.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "./sequenceCoordinator.js"
    ],
    [
      "static",
      "./sequenceCoordinator.js"
    ],
    [
      "static",
      "./sequenceInput.js"
    ],
    [
      "static",
      "./sequenceInput.js"
    ],
    [
      "static",
      "./sequenceMath.js"
    ],
    [
      "static",
      "./sequenceMath.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceController.js": [
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "./sequenceCoordinator.js"
    ],
    [
      "static",
      "./sequenceInput.js"
    ],
    [
      "static",
      "./sequenceMath.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceController.d.ts": [
    [
      "static",
      "../Engine.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/animation/sequenceInput.ts": [
    [
      "static",
      "./sequenceMath.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceInput.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceInput.d.ts": [
    [
      "static",
      "./sequenceMath.js"
    ],
    [
      "static",
      "./types.js"
    ]
  ],
  "packages/engine/src/contentLoader.ts": [
    [
      "static",
      "./contentArtifacts.js"
    ],
    [
      "static",
      "./contentArtifacts.js"
    ],
    [
      "static",
      "./contentAtlasPages.js"
    ],
    [
      "static",
      "./contentTypes.js"
    ],
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "./internal/contentFactoryState.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "./manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/contentLoader.js": [
    [
      "static",
      "./contentArtifacts.js"
    ],
    [
      "static",
      "./contentAtlasPages.js"
    ],
    [
      "static",
      "./internal/contentFactoryState.js"
    ],
    [
      "static",
      "./manifestResourceState.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/contentLoader.d.ts": [
    [
      "static",
      "./contentTypes.js"
    ],
    [
      "static",
      "./Engine.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ]
  ],
  "packages/engine/src/internal/contentFactoryState.ts": [
    [
      "static",
      "../manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/contentFactoryState.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/internal/contentFactoryState.d.ts": [
    [
      "static",
      "../manifestResourceTypes.js"
    ],
    [
      "static",
      "@egret/contracts/resources"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/animation/sequenceResetSlot.ts": [
    [
      "static",
      "../contentTypes.js"
    ],
    [
      "static",
      "../displaySubtreeTicket.js"
    ],
    [
      "static",
      "../Engine.js"
    ],
    [
      "static",
      "../internal/contentFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "./sequenceController.js"
    ],
    [
      "static",
      "./sequenceCoordinator.js"
    ],
    [
      "static",
      "./sequenceInput.js"
    ],
    [
      "static",
      "./sequenceResetTypes.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceResetSlot.js": [
    [
      "static",
      "../Engine.js"
    ],
    [
      "static",
      "../internal/contentFactoryState.js"
    ],
    [
      "static",
      "../internal/sequenceControllerFactoryState.js"
    ],
    [
      "static",
      "./sequenceController.js"
    ],
    [
      "static",
      "./sequenceCoordinator.js"
    ],
    [
      "static",
      "./sequenceInput.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceResetSlot.d.ts": [
    [
      "static",
      "../Engine.js"
    ],
    [
      "static",
      "./sequenceResetTypes.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/src/animation/sequenceResetTypes.ts": [
    [
      "static",
      "../contentTypes.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/animation/sequenceResetTypes.js": [],
  "packages/engine/dist/animation/sequenceResetTypes.d.ts": [
    [
      "static",
      "../contentTypes.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/contracts"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ]
};
function sceneGraphEdges(code) {
  return [...code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)]
    .map(match=>[/^import\s*\(/.test(match[0])?'dynamic':'static',match[1]])
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// M3.4 reviewed successor edges retain all predecessor closure records.
const m34ThemeLiteralClosure = {
  "packages/engine/src/ui/leafContent.ts": [
    [
      "static",
      "./theme.js"
    ],
    [
      "static",
      "./theme.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ]
  ],
  "packages/engine/dist/ui/leafContent.js": [
    [
      "static",
      "./theme.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ]
  ],
  "packages/engine/dist/ui/leafContent.d.ts": [
    [
      "static",
      "./theme.js"
    ],
    [
      "static",
      "./types.js"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ]
  ],
  "packages/engine/src/ui/theme.ts": [
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ]
  ],
  "packages/engine/dist/ui/theme.js": [
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime/ui"
    ]
  ],
  "packages/engine/dist/ui/theme.d.ts": [
    [
      "static",
      "@egret/runtime/ui"
    ]
  ]
};
// Current controls edges overlay the retained UI and theme closure records.
const uiControlsLiteralClosure = {
  "packages/engine/src/ui/controls.ts": [
    [
      "static",
      "../pointerInputTypes.js"
    ],
    [
      "static",
      "@egret/runtime"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/ui/controls.js": [
    [
      "static",
      "@egret/runtime"
    ]
  ],
  "packages/engine/dist/ui/controls.d.ts": [
    [
      "static",
      "../pointerInputTypes.js"
    ],
    [
      "static",
      "@egret/runtime"
    ]
  ]
};

const nativeEditingLiteralClosure = {"packages/engine/src/ui/editing.ts":[["static","./textEditor.js"],["static","./textEditorTypes.js"]],"packages/engine/dist/ui/editing.js":[["static","./textEditor.js"]],"packages/engine/dist/ui/editing.d.ts":[["static","./textEditor.js"],["static","./textEditorTypes.js"]],"packages/engine/src/ui/textEditor.ts":[["static","../internal/uiFactoryState.js"],["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","../internal/uiRootState.js"],["static","../paragraph.js"],["static","./textEditorTypes.js"],["static","./types.js"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/paragraph"],["static","@egret/runtime/ui/editing"],["static","@egret/runtime/ui/editing"]],"packages/engine/dist/ui/textEditor.js":[["static","../internal/uiFactoryState.js"],["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","../paragraph.js"],["static","@egret/runtime"],["static","@egret/runtime/ui/editing"]],"packages/engine/dist/ui/textEditor.d.ts":[["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","./textEditorTypes.js"],["static","./types.js"],["static","@egret/runtime/paragraph"],["static","@egret/runtime/ui/editing"]],"packages/engine/src/ui/textEditorTypes.ts":[["static","../Engine.js"],["static","./types.js"],["static","@egret/runtime"],["static","@egret/runtime/paragraph"],["static","@egret/runtime/ui/editing"],["static","@egret/runtime/ui/editing"]],"packages/engine/dist/ui/textEditorTypes.js":[],"packages/engine/dist/ui/textEditorTypes.d.ts":[["static","../Engine.js"],["static","./types.js"],["static","@egret/runtime"],["static","@egret/runtime/paragraph"],["static","@egret/runtime/ui/editing"],["static","@egret/runtime/ui/editing"]],"packages/engine/web/editing.ts":[["static","./BrowserTextEditor.js"],["static","./BrowserTextEditor.js"],["static","./editorFonts.js"],["static","./editorFonts.js"]],"packages/engine/dist/web/editing.js":[["static","./BrowserTextEditor.js"],["static","./editorFonts.js"]],"packages/engine/dist/web/editing.d.ts":[["static","./BrowserTextEditor.js"],["static","./BrowserTextEditor.js"],["static","./editorFonts.js"],["static","./editorFonts.js"]],"packages/engine/web/editorFonts.ts":[["static","./CanvasKitFontSetProvider.js"],["static","@egret/engine"],["static","@egret/engine/resources"],["static","@egret/runtime"],["static","@egret/runtime"],["static","#egret-text-editor"]],"packages/engine/dist/web/editorFonts.js":[["static","@egret/runtime"],["static","#egret-text-editor"]],"packages/engine/dist/web/editorFonts.d.ts":[["static","./CanvasKitFontSetProvider.js"],["static","@egret/engine"],["static","@egret/engine/resources"],["static","@egret/runtime"]],"packages/runtime/src/ui/editing.ts":[["static","./textEditState.js"],["static","./textEditTypes.js"]],"packages/runtime/dist/ui/editing.js":[["static","./textEditState.js"]],"packages/runtime/dist/ui/editing.d.ts":[["static","./textEditState.js"],["static","./textEditTypes.js"]],"packages/runtime/src/ui/textEditState.ts":[["static","../EgretError.js"],["static","./textEditTypes.js"]],"packages/runtime/dist/ui/textEditState.js":[["static","../EgretError.js"]],"packages/runtime/dist/ui/textEditState.d.ts":[["static","./textEditTypes.js"]],"packages/runtime/src/ui/textEditTypes.ts":[],"packages/runtime/dist/ui/textEditTypes.js":[],"packages/runtime/dist/ui/textEditTypes.d.ts":[]};
const uiLayerLiteralClosure = {"packages/runtime/src/ui/displayCommit.ts":[["static","../displayHitState.js"],["static","../DisplayObject.js"],["static","../DisplayObjectContainer.js"],["static","../displayTreeState.js"],["static","../displayTreeState.js"],["static","../displayVisualState.js"],["static","../EgretError.js"],["static","../ownership.js"],["static","../Scope.js"],["static","../Stage.js"],["static","./managedState.js"],["static","@egret/contracts"]],"packages/runtime/dist/ui/displayCommit.js":[["static","../displayHitState.js"],["static","../DisplayObjectContainer.js"],["static","../displayTreeState.js"],["static","../displayVisualState.js"],["static","../EgretError.js"],["static","../ownership.js"],["static","../Scope.js"],["static","./managedState.js"]],"packages/runtime/dist/ui/displayCommit.d.ts":[["static","../DisplayObject.js"],["static","../DisplayObjectContainer.js"],["static","../Scope.js"],["static","../Stage.js"],["static","@egret/contracts"]],"packages/engine/src/internal/uiFactoryState.ts":[["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],"packages/engine/dist/internal/uiFactoryState.js":[["static","@egret/runtime"]],"packages/engine/dist/internal/uiFactoryState.d.ts":[["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],"packages/engine/src/keyboardInput.ts":[["static","./internal/mouseInputFactoryState.js"],["static","./internal/uiFactoryState.js"],["static","./keyboardInputTypes.js"],["static","./keyboardInputTypes.js"],["static","./mouseInput.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/keyboardInput.js":[["static","./internal/mouseInputFactoryState.js"],["static","./internal/uiFactoryState.js"],["static","@egret/runtime"]],"packages/engine/dist/keyboardInput.d.ts":[["static","./keyboardInputTypes.js"],["static","./keyboardInputTypes.js"]],"packages/engine/src/internal/uiRootState.ts":[["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","../ui/types.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/internal/uiRootState.js":[["static","@egret/runtime"]],"packages/engine/dist/internal/uiRootState.d.ts":[["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","../ui/types.js"],["static","@egret/runtime"]],"packages/engine/src/ui/uiRoot.ts":[["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","../internal/uiRootState.js"],["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","./keyboardFocus.js"],["static","./keyboardFocus.js"],["static","./leafContent.js"],["static","./leafContent.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./virtualList.js"],["static","./virtualList.js"],["static","@egret/runtime"],["static","@egret/runtime"],["static","@egret/runtime/ui"],["static","@egret/runtime/ui"]],"packages/engine/dist/ui/uiRoot.js":[["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","./keyboardFocus.js"],["static","./leafContent.js"],["static","./theme.js"],["static","./virtualList.js"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],"packages/engine/dist/ui/uiRoot.d.ts":[["static","./types.js"]],"packages/engine/web/BrowserTextEditor.ts":[["static","./editorFonts.js"],["static","./editorFonts.js"],["static","@egret/engine/ui"],["static","@egret/engine/ui/editing"],["static","@egret/engine/web/keyboard"],["static","@egret/runtime"],["static","#egret-text-editor"],["static","#egret-text-editor"]],"packages/engine/dist/web/BrowserTextEditor.js":[["static","./editorFonts.js"],["static","@egret/runtime"],["static","#egret-text-editor"]],"packages/engine/dist/web/BrowserTextEditor.d.ts":[["static","./editorFonts.js"],["static","@egret/engine/ui"],["static","@egret/engine/ui/editing"],["static","@egret/engine/web/keyboard"]],"packages/engine/src/ui/types.ts":[["static","../Engine.js"],["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","./theme.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],"packages/engine/dist/ui/types.js":[],"packages/engine/dist/ui/types.d.ts":[["static","../Engine.js"],["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","./theme.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime/ui"]],"packages/engine/src/ui/layerTypes.ts":[["static","../Engine.js"],["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","./types.js"],["static","@egret/contracts"],["static","@egret/runtime"]],"packages/engine/dist/ui/layerTypes.js":[],"packages/engine/dist/ui/layerTypes.d.ts":[["static","../Engine.js"],["static","../keyboardInputTypes.js"],["static","../pointerInputTypes.js"],["static","./types.js"],["static","@egret/contracts"],["static","@egret/runtime"]],"packages/engine/src/ui/layers.ts":[["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","../internal/uiRootState.js"],["static","../keyboardInputTypes.js"],["static","./layerTypes.js"],["static","@egret/contracts"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/layers.js":[["static","../internal/uiFactoryState.js"],["static","../internal/uiRootState.js"],["static","@egret/runtime"]],"packages/engine/dist/ui/layers.d.ts":[["static","./layerTypes.js"]],"packages/engine/src/ui/index.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controls.js"],["static","./layers.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]]};
// Hover, toggle and selection state: the UI entry gains one module, built on the action control.
const uiStateControlsLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controls.js"],["static","./layers.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/stateControls.ts":[["static","../hoverInputTypes.js"],["static","../pointerInputTypes.js"],["static","./controls.js"],["static","./controls.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/stateControls.js":[["static","./controls.js"],["static","@egret/runtime"]],"packages/engine/dist/ui/stateControls.d.ts":[["static","../hoverInputTypes.js"],["static","../pointerInputTypes.js"],["static","@egret/runtime"]]};
// Scroll position: one more module of the UI entry, on the hover and contact inputs alone.
const uiScrollControlLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controls.js"],["static","./layers.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/scrollControl.ts":[["static","../hoverInputTypes.js"],["static","../pointerInputTypes.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/scrollControl.js":[["static","@egret/runtime"]],"packages/engine/dist/ui/scrollControl.d.ts":[["static","../hoverInputTypes.js"],["static","../pointerInputTypes.js"],["static","@egret/runtime"]]};
// Text field: one more module of the UI entry, on the action control and an editor the application supplies.
const uiTextFieldLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controls.js"],["static","./layers.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/textFieldControl.ts":[["static","../pointerInputTypes.js"],["static","./controls.js"],["static","./controls.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/textFieldControl.js":[["static","./controls.js"],["static","@egret/runtime"]],"packages/engine/dist/ui/textFieldControl.d.ts":[["static","../pointerInputTypes.js"],["static","@egret/runtime"]]};
const uiControlKeysLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controlKeys.js"],["static","./controls.js"],["static","./layers.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/controlKeys.ts":[["static","../keyboardInputTypes.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/controlKeys.js":[["static","@egret/runtime"]],"packages/engine/dist/ui/controlKeys.d.ts":[["static","../keyboardInputTypes.js"],["static","@egret/runtime"]]};
const uiRangeControlLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./rangeControl.js"],["static","./rangeControl.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controlKeys.js"],["static","./controls.js"],["static","./layers.js"],["static","./rangeControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./rangeControl.js"],["static","./rangeControl.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/rangeControl.ts":[["static","../pointerInputTypes.js"],["static","@egret/runtime"],["static","@egret/runtime"]],"packages/engine/dist/ui/rangeControl.js":[["static","@egret/runtime"]],"packages/engine/dist/ui/rangeControl.d.ts":[["static","../pointerInputTypes.js"],["static","@egret/runtime"]]};
// The screen stack: one more module of the UI entry, importing the runtime and the contracts' cancellation type.
const uiScreenStackLiteralClosure = {"packages/engine/src/ui/index.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./rangeControl.js"],["static","./rangeControl.js"],["static","./screenStack.js"],["static","./screenStack.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.js":[["static","./controlKeys.js"],["static","./controls.js"],["static","./layers.js"],["static","./rangeControl.js"],["static","./screenStack.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./uiRoot.js"]],"packages/engine/dist/ui/index.d.ts":[["static","./controlKeys.js"],["static","./controlKeys.js"],["static","./controls.js"],["static","./controls.js"],["static","./layers.js"],["static","./layerTypes.js"],["static","./rangeControl.js"],["static","./rangeControl.js"],["static","./screenStack.js"],["static","./screenStack.js"],["static","./scrollControl.js"],["static","./scrollControl.js"],["static","./stateControls.js"],["static","./stateControls.js"],["static","./textFieldControl.js"],["static","./textFieldControl.js"],["static","./theme.js"],["static","./theme.js"],["static","./types.js"],["static","./uiRoot.js"]],"packages/engine/src/ui/screenStack.ts":[["static","@egret/contracts"],["static","@egret/runtime"]],"packages/engine/dist/ui/screenStack.js":[["static","@egret/runtime"]],"packages/engine/dist/ui/screenStack.d.ts":[["static","@egret/contracts"]]};
// The paragraph barrel forwards the canvas provider and the provider choice; the choice imports both providers.
const paragraphCanvasLiteralClosure = {"packages/engine/web/paragraph.ts":[["static","./CanvasKitFontSetProvider.js"],["static","./CanvasKitFontSetProvider.js"],["static","./CanvasKitParagraphProvider.js"],["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","./ParagraphProviderChoice.js"],["static","./ParagraphProviderChoice.js"]],"packages/engine/dist/web/paragraph.js":[["static","./CanvasKitFontSetProvider.js"],["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","./ParagraphProviderChoice.js"]],"packages/engine/dist/web/paragraph.d.ts":[["static","./CanvasKitFontSetProvider.js"],["static","./CanvasKitFontSetProvider.js"],["static","./CanvasKitParagraphProvider.js"],["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","./ParagraphProviderChoice.js"],["static","./ParagraphProviderChoice.js"]],"packages/engine/web/CanvasParagraphProvider.ts":[["static","./browserTextWork.js"],["static","@egret/contracts"],["static","@egret/contracts"],["static","@egret/engine/paragraph"],["static","@egret/runtime"]],"packages/engine/dist/web/CanvasParagraphProvider.js":[["static","@egret/contracts"],["static","@egret/runtime"]],"packages/engine/dist/web/CanvasParagraphProvider.d.ts":[["static","./browserTextWork.js"],["static","@egret/engine/paragraph"]],"packages/engine/web/ParagraphProviderChoice.ts":[["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","@egret/runtime"]],"packages/engine/dist/web/ParagraphProviderChoice.js":[["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"],["static","@egret/runtime"]],"packages/engine/dist/web/ParagraphProviderChoice.d.ts":[["static","./CanvasKitParagraphProvider.js"],["static","./CanvasParagraphProvider.js"]]};
const currentSceneLiteralClosure = {...sceneLiteralClosure,...m13SharedRenderingLiteralClosure,...m14WebGL2LiteralClosure,...m15ResourceRecoveryLiteralClosure,...m12IncrementalRenderingLiteralClosure,...m31UiLiteralClosure,...m22SequenceLiteralClosure,...m32ParagraphLiteralClosure,...preparedSubtreeLiteralClosure,...m34EffectLiteralClosure,...fontResourceLiteralClosure,...m34ThemeLiteralClosure,...sequenceResetLiteralClosure,...uiControlsLiteralClosure,...nativeEditingLiteralClosure,...uiLayerLiteralClosure,...uiStateControlsLiteralClosure,...uiScrollControlLiteralClosure,...uiTextFieldLiteralClosure,...uiControlKeysLiteralClosure,...uiRangeControlLiteralClosure,...uiScreenStackLiteralClosure,...paragraphCanvasLiteralClosure};
if (hasGLTiming) for (const file of ['packages/engine/web/webgl2.ts','packages/engine/dist/web/webgl2.d.ts']) {
  currentSceneLiteralClosure[file] = [...currentSceneLiteralClosure[file],['static','./webgl2Types.js']]
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
for (const file of ['packages/engine/web/WebGL2Host.ts','packages/engine/dist/web/WebGL2Host.js']) {
  currentSceneLiteralClosure[file] = [...currentSceneLiteralClosure[file],['static','./sharedHostDeferred.js']]
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Both shared Hosts keep their logical resource observations through one private module of types and counters.
function reviseClosureEdges(file, add, remove = []) {
  const edges = [...currentSceneLiteralClosure[file]];
  for (const target of remove) {
    const index = edges.findIndex(edge => edge[1] === target);
    if (index < 0) throw new Error('S3D1: revised closure edge missing: ' + file + ' ' + target);
    edges.splice(index, 1);
  }
  currentSceneLiteralClosure[file] = [...edges, ...add.map(target => ['static', target])]
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
reviseClosureEdges('packages/engine/web/WebGL2Host.ts', ['./sharedResourceDiagnostics.js','./sharedResourceDiagnostics.js'], ['../rendering/sharedColor2D.js']);
reviseClosureEdges('packages/engine/web/WebGPUHost.ts', ['./sharedResourceDiagnostics.js','./sharedResourceDiagnostics.js'], ['../rendering/sharedColor2D.js','./sharedRetentionLedger.js']);
for (const file of ['packages/engine/dist/web/WebGL2Host.js','packages/engine/dist/web/WebGPUHost.js'])
  reviseClosureEdges(file, ['./sharedResourceDiagnostics.js']);
for (const [file, targets] of Object.entries({
  'web/sharedResourceDiagnostics.ts':['../rendering/sharedColor2D.js','./sharedDeviceSession.js','./sharedRetentionLedger.js'],
  'dist/web/sharedResourceDiagnostics.js':[],
  'dist/web/sharedResourceDiagnostics.d.ts':['../rendering/sharedColor2D.js','./sharedDeviceSession.js','./sharedRetentionLedger.js']
}))
  currentSceneLiteralClosure['packages/engine/' + file] = targets.map(target => ['static', target]);
// Both Hosts read kept layers' placements and limits from one module; WebGL2 reaches it through its layer state.
reviseClosureEdges('packages/engine/web/WebGPUHost.ts', ['./sharedLayers2D.js','./sharedLayers2D.js']);
reviseClosureEdges('packages/engine/dist/web/WebGPUHost.js', ['./sharedLayers2D.js']);
reviseClosureEdges('packages/engine/web/webgl2LayerState.ts', ['./sharedLayers2D.js','./sharedLayers2D.js','./sharedLayers2D.js']);
for (const file of ['packages/engine/dist/web/webgl2LayerState.js','packages/engine/dist/web/webgl2LayerState.d.ts'])
  reviseClosureEdges(file, ['./sharedLayers2D.js','./sharedLayers2D.js']);
for (const [file, targets] of Object.entries({
  'web/sharedLayers2D.ts':['@egret/contracts'],
  'dist/web/sharedLayers2D.js':[],
  'dist/web/sharedLayers2D.d.ts':['@egret/contracts']
}))
  currentSceneLiteralClosure['packages/engine/' + file] = targets.map(target => ['static', target]);
// Both Hosts keep the slots, pins and garbage of their kept layers in one ledger.
for (const file of ['packages/engine/web/WebGPUHost.ts','packages/engine/web/WebGL2Host.ts'])
  reviseClosureEdges(file, ['./sharedLayerLedger2D.js','./sharedLayerLedger2D.js']);
for (const file of ['packages/engine/dist/web/WebGPUHost.js','packages/engine/dist/web/WebGL2Host.js'])
  reviseClosureEdges(file, ['./sharedLayerLedger2D.js']);
for (const file of ['web/sharedLayerLedger2D.ts','dist/web/sharedLayerLedger2D.js','dist/web/sharedLayerLedger2D.d.ts'])
  currentSceneLiteralClosure['packages/engine/' + file] = [['static', './sharedHostDeferred.js']];
// A Host-owned fully visible quad is encoded by one shared renderer helper. Its return type edge erases in JS.
for (const name of ['rendering/prepareSharedDraws2D.ts','dist/rendering/prepareSharedDraws2D.js','dist/rendering/prepareSharedDraws2D.d.ts']) {
  const file='packages/engine/'+name;
  currentSceneLiteralClosure[file]=[...currentSceneLiteralClosure[file],['static','./sharedContainedQuad2D.js']]
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
for (const [name,targets] of Object.entries({
  'rendering/sharedContainedQuad2D.ts':['./prepareSharedDraws2D.js'],
  'dist/rendering/sharedContainedQuad2D.js':[],
  'dist/rendering/sharedContainedQuad2D.d.ts':['./prepareSharedDraws2D.js'],
  'rendering/sharedPreparationRetention2D.ts':['@egret/contracts','./prepareRectangles2D.js','./prepareSharedDraws2D.js','./prepareSharedDraws2D.js','./packSharedDraws2D.js'],
  'dist/rendering/sharedPreparationRetention2D.js':['./prepareSharedDraws2D.js'],
  'dist/rendering/sharedPreparationRetention2D.d.ts':['@egret/contracts','./prepareRectangles2D.js','./prepareSharedDraws2D.js','./packSharedDraws2D.js']
})) currentSceneLiteralClosure['packages/engine/'+name]=glEdges(targets);
// Shared colour and effects read the one written sRGB byte table from the contracts, not a copy of their own.
for (const name of ['rendering/sharedColor2D.ts','dist/rendering/sharedColor2D.js','rendering/sharedEffects2D.ts','dist/rendering/sharedEffects2D.js']) {
  const file = 'packages/engine/' + name, edges = [...currentSceneLiteralClosure[file]];
  const index = edges.findIndex(edge => edge[1] === './srgbBytes.js');
  if (index < 0) throw new Error('S3D1: revised closure edge missing: ' + file + ' ./srgbBytes.js');
  edges[index] = ['static', '@egret/contracts'];
  currentSceneLiteralClosure[file] = edges.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Both geometry factories admit their arrays through one private contracts module, which imports nothing.
for (const file of ['packages/contracts/src/SharedGeometry2D.ts','packages/contracts/dist/SharedGeometry2D.js'])
  currentSceneLiteralClosure[file] = [...currentSceneLiteralClosure[file],['static','./geometryAdmission2D.js']]
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
for (const file of ['src/geometryAdmission2D.ts','dist/geometryAdmission2D.js','dist/geometryAdmission2D.d.ts'])
  currentSceneLiteralClosure['packages/contracts/'+file] = [];
// Runtime imports, and engine imports outside the GPU Host and rendering closures, are held by layer
// rules rather than a row per file. The per-file rows above stay as history and as file lists for
// other checks, but only the retained closures are compared. The package scan above still limits bare
// specifiers to declared dependencies and keeps the cores DOM- and Node-free.
// Import specifiers of a module, read after its comments are removed. Complete quoted strings are
// consumed first, so text that only looks like an import inside a string is not one.
function layerImports(code) {
  const found = [];
  for (const match of code.matchAll(/"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|\b(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+)["']/g))
    if (match[1]) found.push({ dynamic: /^import\s*\(/.test(match[0]), target: match[1] });
  return found;
}
// Refuses a cycle in a graph of emitted value imports, naming the whole cycle.
function assertAcyclic(graph, label) {
  const state = new Map(), trail = [];
  const visit = file => {
    state.set(file, 'open');
    trail.push(file);
    for (const target of graph.get(file) ?? []) {
      if (!graph.has(target)) continue;
      if (state.get(target) === 'open') throw new Error(label + ': value import cycle: ' + [...trail.slice(trail.indexOf(target)), target].join(' -> '));
      if (!state.has(target)) visit(target);
    }
    trail.pop();
    state.set(file, 'done');
  };
  for (const file of [...graph.keys()].sort()) if (!state.has(file)) visit(file);
}
const repositoryPath = file => path.relative(root, file).split(path.sep).join('/');
// Runtime: every file imports only within its own layer (src from src, dist from dist), through
// literal static specifiers, and the emitted value imports form no cycle.
for (const file of Object.keys(currentSceneLiteralClosure))
  if (file.startsWith('packages/runtime/')) delete currentSceneLiteralClosure[file];
const runtimeRoot = path.join(root, 'packages/runtime');
const runtimeValueGraph = new Map();
for (const layer of ['src', 'dist']) {
  const layerRoot = path.join(runtimeRoot, layer);
  for (const file of files(layerRoot)) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = repositoryPath(file), code = sceneRead(relative);
    if (/\bimport\s*\(/.test(code)) throw new Error('Runtime layers: dynamic import: ' + relative);
    const targets = [];
    for (const { target } of layerImports(code)) {
      if (!target.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), target);
      if (!resolved.startsWith(layerRoot + path.sep)) throw new Error('Runtime layers: import leaves its layer: ' + relative + ' ' + target);
      targets.push(repositoryPath(resolved));
    }
    if (layer === 'dist' && file.endsWith('.js')) runtimeValueGraph.set(relative, targets);
  }
}
assertAcyclic(runtimeValueGraph, 'Runtime layers');
// Engine: the GPU Host and rendering closures keep their exact rows, as AGENTS.md states for the
// shared WebGL2 and WebGPU Hosts. Every other engine file follows the layer rules checked below.
const retainedEngineClosure = /^packages\/engine\/(?:dist\/)?(?:rendering\/|web\/(?:WebGL2Host|WebGPUHost|imageProjections2D|prepareSharedSubmission2D|shared[A-Z]\w*|webgl2\w*|webgpu\w*)\.)/;
for (const file of Object.keys(currentSceneLiteralClosure))
  if (file.startsWith('packages/engine/') && !retainedEngineClosure.test(file)) delete currentSceneLiteralClosure[file];
for (const [file,edges] of Object.entries(currentSceneLiteralClosure)) {
  const code=sceneRead(file);
  if (JSON.stringify(sceneGraphEdges(code))!==JSON.stringify(edges)) throw new Error('S3D1: scene entry imported outside approved closure: '+file);
  // Non-literal dynamic imports cannot hide an additional dependency edge.
  if ((code.match(/\bimport\s*\(/g)??[]).length!==edges.filter(edge=>edge[0]==='dynamic').length) throw new Error('S3D1: scene entry imported outside approved closure: '+file);
}


// MI1_BOUNDARY_BEGIN
// This finite opt-in policy adds no wildcard package/private-import permission.
const mousePublicTypes=['MouseInputOptions','MouseInput','MouseInputState','MouseInputEvents','MouseInputPayload','MouseInputCancelReason'];
const buttonPublicTypes=['BitmapButton','BitmapButtonOptions','BitmapButtonState'];
const inputPublicValues=['createBitmapButton','createMouseInput'];
const buttonPrivateNames=['BitmapButtonAssociation','BitmapButtonInputPort','assertBitmapButtonScopeOrigin','registerMouseInputScope','registerMouseInputInstance','requireBitmapButtonInput','bitmapButtonOperations'];
const mousePrivateNames=['createMouseInputOwner','createMouseInputWithNative','MouseInputOwner','MouseInputAssembly','MouseInputEnginePort','MouseInputNativeFactory','MouseInputNativePorts','MouseInputNativePair','MouseInputNativeKind','MouseInputNativeListener','MouseInputPoint','registerMouseInputEngine','requireMouseInputEngine','markMouseInputEngineStarted'];
const mouseRead=file=>assetGroupStrip(readFileSync(path.join(root,file),'utf8'));
const mouseSame=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
function mouseExports(code,label) {
  if(/\bexport\s*(?:type\s*)?\*|\bexport\s+default\b/.test(code))throw new Error('MI1: exact optional export surface mismatch: '+label);
  const values=[],types=[];
  for(const match of code.matchAll(/\bexport(\s+type)?\s*\{([^}]+)\}(?:\s*from\s*['"]([^'"]+)['"])?\s*;?/g))
    for(const name of match[2].split(',').map(value=>value.trim()).filter(Boolean)){if(!/^\w+$/.test(name))throw new Error('MI1: exact optional export surface mismatch: '+label);(match[1]?types:values).push(name);}
  for(const match of code.matchAll(/\bexport\s+(?:declare\s+)?(type|interface|function|const|class|enum)\s+(\w+)/g))(['type','interface'].includes(match[1])?types:values).push(match[2]);
  return {values,types};
}
function mouseEdges(code,label) {
  if(/\bimport\s*\(/.test(code))throw new Error('MI1: exact input module import closure mismatch: '+label);
  const clauses=[...code.matchAll(/\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g)];
  const rest=code.replace(/\b(?:import|export)(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g,'');
  if(/\bimport\b|\bfrom\s*['"]/.test(rest))throw new Error('MI1: exact input module import closure mismatch: '+label);
  return clauses.map(match=>({kind:match[2]?'type':'value',target:match[4],names:match[3].split(',').map(value=>value.trim().split(/\s+as\s+/)[0]).filter(Boolean)}));
}
const mouseFacade=await import('@egret/engine/web/input');
if(!mouseSame(Object.keys(mouseFacade),inputPublicValues)||inputPublicValues.some(name=>typeof mouseFacade[name]!=='function'))throw new Error('MI1: exact optional runtime export surface mismatch');
for(const [file,hasTypes]of [['packages/engine/web/input.ts',true],['packages/engine/dist/web/input.js',false],['packages/engine/dist/web/input.d.ts',true]]) {
  const code=mouseRead(file),surface=mouseExports(code,file);
  if(!mouseSame(surface.values,inputPublicValues)||!mouseSame(surface.types,hasTypes?[...mousePublicTypes,...buttonPublicTypes]:[]))throw new Error('MI1: exact optional export surface mismatch: '+file);
  const clauses=mouseEdges(code,file);
  const expectedClauses=[
    {kind:'value',target:'./MouseInput.js',names:['createMouseInput']},
    ...(hasTypes?[{kind:'type',target:'#egret-mouse-input',names:mousePublicTypes}]:[]),
    {kind:'value',target:'#egret-mouse-input',names:['createBitmapButton']},
    ...(hasTypes?[{kind:'type',target:'#egret-mouse-input',names:buttonPublicTypes}]:[]),
  ];
  if(clauses.length!==expectedClauses.length||expectedClauses.some(expected=>clauses.filter(clause=>clause.kind===expected.kind&&clause.target===expected.target&&mouseSame(clause.names,expected.names)).length!==1))
    throw new Error('MI1: exact optional forwarding mismatch: '+file);
  if(code.replace(/\bexport(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g,'').trim())throw new Error('MI1: input barrel performs module work: '+file);
}
const mouseEntryFiles=[['root',facade,'packages/engine/dist/index'],['webgpu',gpuFacade,'packages/engine/dist/web/webgpu'],['runtime',runtimeFacade,'packages/runtime/dist/index'],['text',engineText,'packages/engine/dist/text']];
for(const [label,values,entry]of mouseEntryFiles) {
  const declared=mouseRead(entry+'.d.ts');
  const prohibited=[...mousePublicTypes,...buttonPublicTypes,...inputPublicValues,...mousePrivateNames,...buttonPrivateNames,...(label==='runtime'?[]:['createDisplayInputOperations','DisplayInputOperations'])];
  for(const name of prohibited)if(name in values||new RegExp('\\b'+name+'\\b').test(declared))throw new Error('MI1: input leaks outside optional entry: '+label+'/'+name);
  if(/(?:mouseInput|MouseInput|bitmapButton|BitmapButton|web\/input|#egret-mouse-input)/.test(declared))throw new Error('MI1: private input declaration edge leaks outside optional entry: '+label);
}
for(const file of ['packages/engine/src/mouseInputTypes.ts','packages/engine/dist/mouseInputTypes.d.ts']) {
  const surface=mouseExports(mouseRead(file),file);if(surface.values.length||!mouseSame(surface.types,mousePublicTypes))throw new Error('MI1: canonical six erased input types mismatch: '+file);
}
for(const file of ['packages/engine/src/bitmapButtonTypes.ts','packages/engine/dist/bitmapButtonTypes.d.ts']) {
  const surface=mouseExports(mouseRead(file),file);
  if(surface.values.length||!mouseSame(surface.types,buttonPublicTypes))throw new Error('BITMAP_BUTTON: canonical three erased types mismatch: '+file);
}
if(Object.keys(await import(new URL('../packages/engine/dist/bitmapButtonTypes.js',import.meta.url))).length)throw new Error('BITMAP_BUTTON: types emitted runtime values');
if(Object.keys(await import(new URL('../packages/engine/dist/mouseInputTypes.js',import.meta.url))).length)throw new Error('MI1: input types emitted runtime values');
for(const file of ['packages/engine/src/bitmapButton.ts','packages/engine/src/bitmapButtonTypes.ts','packages/engine/dist/bitmapButton.js','packages/engine/dist/bitmapButtonTypes.js','packages/engine/src/mouseInput.ts','packages/engine/src/mouseInputTypes.ts','packages/engine/src/internal/mouseInputFactoryState.ts','packages/engine/dist/mouseInput.js','packages/engine/dist/mouseInputTypes.js','packages/engine/dist/internal/mouseInputFactoryState.js','packages/runtime/src/displayInputOperations.ts','packages/runtime/dist/displayInputOperations.js']) {
  const raw=readFileSync(path.join(root,file),'utf8'),code=mouseRead(file);
  if(/\b(?:document|window|HTMLCanvasElement|HTMLElement|Document|Window|PointerEvent|MouseEvent|EventTarget|CSSStyleDeclaration|DOMRect|GPUDevice|NodeJS|process|Buffer|require)\b|['"]node:/.test(code)
    ||/\/\/\/\s*<reference\s+(?:lib\s*=\s*['"]dom(?:\.iterable)?['"]|types\s*=\s*['"]node['"])/i.test(raw))throw new Error('MI1: input core host ambient dependency: '+file);
  if(/\b(?:requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout|performance|Date)\b/.test(code))throw new Error('MI1: input automatic timing dependency: '+file);
}
const mouseBrowserRules={
  '@egret/runtime':{value:['EgretError']},
  '#egret-mouse-input':{value:['createMouseInputWithNative'],type:['MouseInput','MouseInputOptions','MouseInputNativeFactory','MouseInputNativeKind','MouseInputNativeListener','MouseInputNativePair','MouseInputPoint']},
};
for(const file of ['packages/engine/web/MouseInput.ts','packages/engine/dist/web/MouseInput.js','packages/engine/dist/web/MouseInput.d.ts']) {
  for(const clause of mouseEdges(mouseRead(file),file)){const allowed=mouseBrowserRules[clause.target]?.[clause.kind];if(!allowed||clause.names.some(name=>!allowed.includes(name))||new Set(clause.names).size!==clause.names.length)throw new Error('MI1: exact input module import closure mismatch: '+file);}
  if(/\.\.[/]src[/]|\b(?:preventDefault|stopPropagation|setPointerCapture|releasePointerCapture|requestAnimationFrame|setTimeout)\s*\(/.test(mouseRead(file)))throw new Error('MI1: browser input forbidden native behavior: '+file);
}
// The Engine's input assembly, its early input gate on close, per-assembly signal capture and the
// private display port are held by behavior: tests/mouse-input.test.mjs (own-shadow poison),
// tests/mouse-input-lifecycle.test.mjs (signal observation) and tests/pointer-input.test.mjs (close
// order). Startup readiness has no public observer, because no caller holds an Engine before its
// Host has started, so it stays a source check.
const mouseStart=mouseRead('packages/engine/src/startEngine.ts'),mouseOwner=mouseRead('packages/engine/src/mouseInput.ts');
if(!/await\s+host\.start\?\.\(\)\s*;\s*markMouseInputEngineStarted\(engine\)\s*;\s*return\s+engine/.test(mouseStart)
  ||!/if\s*\(!started\)\s*throw\s+new\s+EgretError\(['"]MOUSE_INPUT_INVALID['"]\)/.test(mouseOwner))throw new Error('MI1: successful startup readiness guard missing');
// Exact new target ownership; unrelated files never acquire input authority by
// importing a dormant value, an erased type, or a dynamic relative edge.
const mouseApprovedTargets={
  'src/mouseInput.js':['src/Engine.ts','src/internal/mouseInputFactoryState.ts','src/bitmapButton.ts','src/pointerInput.ts','src/keyboardInput.ts','src/hoverInput.ts'],
  'dist/mouseInput.js':['dist/Engine.js','dist/Engine.d.ts','dist/internal/mouseInputFactoryState.js','dist/internal/mouseInputFactoryState.d.ts','dist/bitmapButton.js','dist/bitmapButton.d.ts'],
  'src/mouseInputTypes.js':['src/mouseInput.ts','src/bitmapButton.ts','src/bitmapButtonTypes.ts','src/internal/mouseInputFactoryState.ts'],
  'dist/mouseInputTypes.js':['dist/mouseInput.js','dist/mouseInput.d.ts','dist/bitmapButton.js','dist/bitmapButton.d.ts','dist/bitmapButtonTypes.d.ts','dist/internal/mouseInputFactoryState.d.ts'],
  'src/bitmapButton.js':['src/mouseInput.ts'],
  'dist/bitmapButton.js':['dist/mouseInput.js','dist/mouseInput.d.ts'],
  'src/bitmapButtonTypes.js':['src/mouseInput.ts','src/bitmapButton.ts'],
  'dist/bitmapButtonTypes.js':['dist/mouseInput.d.ts','dist/bitmapButton.d.ts'],
  'src/internal/mouseInputFactoryState.js':['src/mouseInput.ts','src/startEngine.ts','src/bitmapButton.ts','src/pointerInput.ts','src/keyboardInput.ts','src/hoverInput.ts'],
  'dist/internal/mouseInputFactoryState.js':['dist/mouseInput.js','dist/mouseInput.d.ts','dist/startEngine.js','dist/bitmapButton.js','dist/pointerInput.js','dist/keyboardInput.js','dist/hoverInput.js'],
};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/dist'))]) {
  if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/'),code=assetGroupStrip(readFileSync(file,'utf8'));
  for(const match of code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
    const target=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),match[1])).split(path.sep).join('/');
    if(Object.hasOwn(mouseApprovedTargets,target)&&!mouseApprovedTargets[target].includes(relative))throw new Error('MI1: private input target imported outside named paths: '+relative);
  }
}
// MI1_BOUNDARY_END
// BW1_BOUNDARY_BEGIN
// BW1 runs after all retained policies. The original BR1 clauses and refusal
// precedence stay intact; only the two root value inventories grow above.
const byteWriterValues = ['BYTE_WRITER_LIMITS', 'ByteWriter'];
const byteWriterModuleReference = /["'][^"']*(?:^|\/)ByteWriter\.js["']/;
const byteWriterEntries = [...textEntries,
  ['project', projectFacade, 'packages/project/dist/index'],
  ['web/input', mouseFacade, 'packages/engine/dist/web/input'],
];
const byteWriterSourceEntries = {...assetGroupSourceEntries,
  'web/input': 'packages/engine/web/input.ts',
};
const byteWriterModule = await import(new URL('../packages/runtime/dist/ByteWriter.js', import.meta.url));
if (JSON.stringify(Object.keys(byteWriterModule)) !== JSON.stringify(byteWriterValues))
  throw new Error('runtime: canonical ByteWriter runtime export surface mismatch');
for (const name of byteWriterValues) {
  if (runtimeFacade[name] !== byteWriterModule[name]) throw new Error('runtime: ByteWriter module identity mismatch: ' + name);
  if (facade[name] !== runtimeFacade[name]) throw new Error('root: ByteWriter runtime identity mismatch: ' + name);
}
if (typeof byteWriterModule.ByteWriter !== 'function' || typeof byteWriterModule.BYTE_WRITER_LIMITS !== 'object'
    || byteWriterModule.BYTE_WRITER_LIMITS === null || !Object.isFrozen(byteWriterModule.BYTE_WRITER_LIMITS)
    || JSON.stringify(Object.keys(byteWriterModule.BYTE_WRITER_LIMITS)) !== JSON.stringify(['maxBytes'])
    || byteWriterModule.BYTE_WRITER_LIMITS.maxBytes !== 16777216)
  throw new Error('runtime: canonical ByteWriter limits/value surface mismatch');
for (const [entry, values, stem] of byteWriterEntries) {
  const sourceFile = byteWriterSourceEntries[entry];
  const checkedFiles = [sourceFile, stem + '.js', stem + '.d.ts'];
  if (entry !== 'root' && entry !== 'runtime') {
    const code = checkedFiles.map(file => byteReaderStrip(readFileSync(path.join(root, file), 'utf8'))).join('\n');
    for (const name of byteWriterValues) if (name in values || new RegExp('\\b' + name + '\\b').test(code))
      throw new Error(entry + ': root/runtime-only ByteWriter port leaked: ' + name);
    if (byteWriterModuleReference.test(code)) throw new Error(entry + ': root/runtime-only ByteWriter module leaked');
    continue;
  }
  if (typeof values.ByteWriter !== 'function' || typeof values.BYTE_WRITER_LIMITS !== 'object' || values.BYTE_WRITER_LIMITS === null)
    throw new Error(entry + ': ByteWriter value surface missing');
  const target = entry === 'root' ? '@egret/runtime' : './ByteWriter.js';
  for (const file of checkedFiles) {
    const code = byteReaderStrip(readFileSync(path.join(root, file), 'utf8'));
    const ports = [...code.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(match =>
      byteWriterValues.some(name => new RegExp('\\b' + name + '\\b').test(match[2])) || /(?:^|\/)ByteWriter\.js$/.test(match[3]));
    const remainder = ports.reduce((text, match) => text.replace(match[0], ''), code);
    // Each root has one original named value forward, in source and emissions.
    // An erased alias, split clause or unrelated target is not that forward.
    if (ports.length !== 1 || ports[0][1] || ports[0][3] !== target
        || JSON.stringify(ports[0][2].split(',').map(name => name.trim()).sort()) !== JSON.stringify(byteWriterValues)
        || byteWriterValues.some(name => new RegExp('\\b' + name + '\\b').test(remainder))
        || byteWriterModuleReference.test(remainder))
      throw new Error(entry + ': exact ByteWriter value re-export mismatch: ' + file);
  }
}
// ByteOrder remains the original BR1 erased type. This leaf imports it once
// from ByteReader; it neither declares nor forwards a second public order type.
for (const file of ['packages/runtime/src/ByteWriter.ts', 'packages/runtime/dist/ByteWriter.d.ts']) {
  const code = byteReaderStrip(readFileSync(path.join(root, file), 'utf8'));
  const names = [...code.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)].map(match => match[1]).sort();
  const exportCount = (code.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '').match(/\bexport\b/g) ?? []).length;
  if (JSON.stringify(names) !== JSON.stringify(byteWriterValues) || exportCount !== 2)
    throw new Error('runtime: canonical ByteWriter declaration/source export surface mismatch: ' + file);
  const orderPorts = [...code.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(match =>
    /\bByteOrder\b/.test(match[2]) || /(?:^|\/)ByteReader\.js$/.test(match[3]));
  const remainder = orderPorts.reduce((text, match) => text.replace(match[0], ''), code);
  if (orderPorts.length !== 1 || !orderPorts[0][1] || orderPorts[0][2].trim() !== 'ByteOrder'
      || orderPorts[0][3] !== './ByteReader.js' || byteReaderModuleReference.test(remainder)
      || /\b(?:type|interface|class|enum|const|function)\s+ByteOrder\b/.test(remainder))
    throw new Error('runtime: canonical ByteWriter original ByteOrder type import mismatch: ' + file);
}
const byteWriterEmitted = byteReaderStrip(readFileSync(path.join(root, 'packages/runtime/dist/ByteWriter.js'), 'utf8'));
if (/\bByteOrder\b/.test(byteWriterEmitted) || byteReaderModuleReference.test(byteWriterEmitted))
  throw new Error('runtime: ByteWriter ByteOrder import must be erased');
// A declaration or triple-slash dependency must not acquire a host ambient.
// Keep the earlier generic/BR1 refusals authoritative when they already apply.
for (const file of ['packages/runtime/src/ByteWriter.ts', 'packages/runtime/dist/ByteWriter.js', 'packages/runtime/dist/ByteWriter.d.ts']) {
  const raw = readFileSync(path.join(root, file), 'utf8'), code = byteReaderStrip(raw);
  if (forbidden.test(code) || /\b(?:HTMLElement|Document|Window|Navigator|NodeJS)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    throw new Error(file + ': host ambient dependency');
}
// BW1_BOUNDARY_END
// NS1_BEGIN
// First-party NS1 structure policy. Numeric geometry and rendered pixels require
// separate actual tests; this block does not prove the factory algorithm.
// Own lexical helpers and optional imports keep retained predecessor removal safe.
const ns1Strip = raw => raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const ns1Read = file => ns1Strip(readFileSync(path.join(root, file), 'utf8'));
const ns1Same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const ns1Value = 'createNineSliceGeometry2D';
const ns1Types = ['NineSliceInsets2D', 'NineSliceGeometry2DOptions'];
const ns1Names = [ns1Value, ...ns1Types];
const ns1Mentions = code => ns1Names.some(name => new RegExp('\\b' + name + '\\b').test(code));
const ns1ModuleReference = /["'][^"']*\bNineSliceGeometry2D\.(?:js|ts)["']/;
function ns1Members(raw) {
  const names = raw.split(',').map(name => name.trim());
  return names.every(name => /^[A-Za-z_$][\w$]*$/.test(name)) && new Set(names).size === names.length ? names : null;
}
const ns1Module = await import(new URL('../packages/runtime/dist/NineSliceGeometry2D.js', import.meta.url));
const ns1Runtime = await import('@egret/runtime');
const ns1Root = await import('@egret/engine');
if (!ns1Same(Object.keys(ns1Module), [ns1Value]) || typeof ns1Module[ns1Value] !== 'function')
  throw new Error('NS1: canonical leaf executable surface mismatch');
if (runtimeFacade[ns1Value] !== ns1Module[ns1Value] || ns1Runtime[ns1Value] !== ns1Module[ns1Value])
  throw new Error('NS1: runtime canonical factory identity mismatch');
if (facade[ns1Value] !== ns1Module[ns1Value] || ns1Root[ns1Value] !== ns1Module[ns1Value])
  throw new Error('NS1: root canonical factory identity mismatch');
for (const [label, values, source, stem, target] of [
  ['runtime', ns1Runtime, 'packages/runtime/src/index.ts', 'packages/runtime/dist/index', './NineSliceGeometry2D.js'],
  ['root', ns1Root, 'packages/engine/src/index.ts', 'packages/engine/dist/index', '@egret/runtime'],
]) {
  for (const name of ns1Types) if (name in values) throw new Error('NS1: ' + label + ' type must be erased: ' + name);
  for (const file of [source, stem + '.js', stem + '.d.ts']) {
    const code = ns1Read(file), typed = !file.endsWith('.js');
    const ports = [...code.matchAll(/\bexport(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)]
      .filter(match => ns1Mentions(match[2]) || ns1ModuleReference.test('"' + match[3] + '"'));
    const valuePorts = ports.filter(match => !match[1]), typePorts = ports.filter(match => match[1]);
    const remainder = ports.reduce((text, match) => text.replace(match[0], ''), code);
    if (valuePorts.length !== 1 || typePorts.length !== (typed ? 1 : 0)
        || valuePorts[0][3] !== target || !ns1Members(valuePorts[0][2]) || !ns1Same(ns1Members(valuePorts[0][2]), [ns1Value])
        || (typed && (typePorts[0][3] !== target || !ns1Members(typePorts[0][2]) || !ns1Same(ns1Members(typePorts[0][2]), ns1Types)))
        || ns1Mentions(remainder) || ns1ModuleReference.test(remainder))
      throw new Error('NS1: ' + label + ' exact factory/type forwarding mismatch: ' + file);
  }
}
// Only source and declaration own the two interfaces. Emitted JS owns one value.
for (const file of ['packages/runtime/src/NineSliceGeometry2D.ts', 'packages/runtime/dist/NineSliceGeometry2D.d.ts', 'packages/runtime/dist/NineSliceGeometry2D.js']) {
  const raw = readFileSync(path.join(root, file), 'utf8'), code = ns1Strip(raw), emitted = file.endsWith('.js');
  const declared = [...code.matchAll(/\bexport\s+(?:declare\s+)?(function|interface|type|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/g)];
  const exportCount = (code.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '').match(/\bexport\b/g) ?? []).length;
  const expectedNames = emitted ? [ns1Value] : ns1Names;
  if (!ns1Same(declared.map(match => match[2]), expectedNames) || exportCount !== expectedNames.length
      || declared.some(match => match[2] === ns1Value ? match[1] !== 'function' : match[1] !== 'interface'))
    throw new Error('NS1: canonical leaf export surface mismatch: ' + file);
  const imports = [...code.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)];
  const declarationsOnly = file.endsWith('.d.ts');
  const expectedImports = declarationsOnly ? [{type:true, name:'TexturedGeometry2D'}]
    : emitted ? [{type:false, name:'createTexturedGeometry2D'}]
      : [{type:false, name:'createTexturedGeometry2D'}, {type:true, name:'TexturedGeometry2D'}];
  const importRemainder = imports.reduce((text, match) => text.replace(match[0], ''), code);
  if (imports.length !== expectedImports.length || expectedImports.some(expected =>
      imports.filter(match => Boolean(match[1]) === expected.type && match[3] === '@egret/contracts'
        && ns1Members(match[2]) && ns1Same(ns1Members(match[2]), [expected.name])).length !== 1)
      || /\bimport\b|\bfrom\s*["']/.test(importRemainder))
    throw new Error('NS1: canonical leaf contracts import mismatch: ' + file);
  // Retained generic ambient/dependency checks run first and stay authoritative.
  if (forbidden.test(code) || /\b(?:HTMLElement|Document|Window|Navigator|NodeJS)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    throw new Error(file + ': host ambient dependency');
}
// This exact map is local to NS1; it uses no S3D1/MI1/BR1/BW1 namespaces.
const ns1OptionalEntries = [
  ['contracts/resources','@egret/contracts/resources','packages/contracts/src/resources/index.ts','packages/contracts/dist/resources/index'],
  ['project/resources','@egret/project/resources','packages/project/src/resources/index.ts','packages/project/dist/resources/index'],
  ['engine/resources','@egret/engine/resources','packages/engine/src/resources.ts','packages/engine/dist/resources'],
  ['engine/web/resources','@egret/engine/web/resources','packages/engine/web/resources.ts','packages/engine/dist/web/resources'],
  ['contracts', '@egret/contracts', 'packages/contracts/src/index.ts', 'packages/contracts/dist/index'],
  ['project', '@egret/project', 'packages/project/src/index.ts', 'packages/project/dist/index'],
  ['project/spine', '@egret/project/spine', 'packages/project/src/spine/index.ts', 'packages/project/dist/spine/index'],
  ['runtime/text', '@egret/runtime/text', 'packages/runtime/src/text/index.ts', 'packages/runtime/dist/text/index'],
  ['webgpu', '@egret/engine/webgpu', 'packages/engine/web/webgpu.ts', 'packages/engine/dist/web/webgpu'],
  ['text', '@egret/engine/text', 'packages/engine/src/text.ts', 'packages/engine/dist/text'],
  ['web/text', '@egret/engine/web/text', 'packages/engine/web/text.ts', 'packages/engine/dist/web/text'],
  ['web/input', '@egret/engine/web/input', 'packages/engine/web/input.ts', 'packages/engine/dist/web/input'],
];
for (const [label, specifier, source, stem] of ns1OptionalEntries) {
  const values = await import(specifier);
  const code = [source, stem + '.js', stem + '.d.ts'].map(ns1Read).join('\n');
  for (const name of ns1Names) if (name in values || new RegExp('\\b' + name + '\\b').test(code))
    throw new Error('NS1: ' + label + ' root/runtime-only port leaked: ' + name);
  if (ns1ModuleReference.test(code)) throw new Error('NS1: ' + label + ' root/runtime-only leaf module leaked');
}
// NS1_END

// M15_RESOURCE_RECOVERY_BOUNDARY_BEGIN
// Additive semantic maintenance for the already selected optional assembly.
// Values continue through public entries; private product units are read as text.
const m15ResourceSurfaces = [
  ['contracts/resources','packages/contracts/src/resources/index.ts','packages/contracts/dist/resources/index',
    ['validateResourceBuildPlanDescription','evaluateResourceBuildKeys','validateResourceBuildDescription','admitResourceManifest','buildResourceManifest','serializeResourceManifest','isAdmittedResourceManifest','getResourceManifestIdentityInputs','inspectFontArtifact'],
    ['ResourceBuildSourceEntry','ResourceBuildPlanDescription','ResourceBuildKeyEntry','ResourceBuildKeyPlan','ResourceBuildEntry','ResourceBuildDescription','ResourceManifestEntry','AdmittedResourceManifest','ResourceManifestDiagnosticCode','ResourceManifestDiagnostic','ResourceManifestResult','ResourceManifestIdentityInputs'],
    {'./fontArtifact.js':{value:['inspectFontArtifact']},'./manifestAdmission.js':{value:['validateResourceBuildPlanDescription','evaluateResourceBuildKeys','validateResourceBuildDescription','admitResourceManifest','buildResourceManifest','serializeResourceManifest','isAdmittedResourceManifest','getResourceManifestIdentityInputs']},
      '../ResourceManifest.js':{type:['ResourceBuildSourceEntry','ResourceBuildPlanDescription','ResourceBuildKeyEntry','ResourceBuildKeyPlan','ResourceBuildEntry','ResourceBuildDescription','ResourceManifestEntry','AdmittedResourceManifest','ResourceManifestDiagnosticCode','ResourceManifestDiagnostic','ResourceManifestResult','ResourceManifestIdentityInputs']}}],
  ['project/resources','packages/project/src/resources/index.ts','packages/project/dist/resources/index',
    ['describeResourceBuild','parseResourceManifest','serializeResourceManifest','describeContentRecipes','bindContentArtifacts','createContentAdoption'],
    ['ResourceBuildPlanDescription','ResourceBuildDescription','ResourceBuildEntry','ResourceManifestEntry','AdmittedResourceManifest','ContentProducer','ContentOutputFile','ContentOutput','ContentBoundOutput','ContentArtifactBinding','ContentAdoptionOptions'],
    {'./manifest.js':{value:['describeResourceBuild','parseResourceManifest','serializeResourceManifest']},
      './content.js':{value:['describeContentRecipes','bindContentArtifacts','createContentAdoption'],type:['ContentProducer','ContentOutputFile','ContentOutput','ContentBoundOutput','ContentArtifactBinding','ContentAdoptionOptions']},
      '@egret/contracts/resources':{type:['ResourceBuildPlanDescription','ResourceBuildDescription','ResourceBuildEntry','ResourceManifestEntry','AdmittedResourceManifest']}}],
  ['engine/resources','packages/engine/src/resources.ts','packages/engine/dist/resources',
    ['createManifestAssetBinding','createContentLoader','createFontContentLoader'],['FontContentBinding','FontContentAsset','FontContentGroup','FontContentLoader','FontContentProviderFactory','ManifestBinding','ManifestAssetBinding','ManifestAssetGroup','ManifestGroupOptions','ContentBinding','ContentProviders','ContentProviderFactory','ContentGroup','ContentLoader'],
    {'./fontContentLoader.js':{value:['createFontContentLoader']},'./fontContentTypes.js':{type:['FontContentBinding','FontContentAsset','FontContentGroup','FontContentLoader','FontContentProviderFactory']},'./manifestResourceState.js':{value:['createManifestAssetBinding']},
      './contentLoader.js':{value:['createContentLoader']},
      './contentTypes.js':{type:['ContentBinding','ContentProviders','ContentProviderFactory','ContentGroup','ContentLoader']},
      './manifestResourceTypes.js':{type:['ManifestBinding','ManifestAssetBinding','ManifestAssetGroup','ManifestGroupOptions']}}],
  ['engine/web/resources','packages/engine/web/resources.ts','packages/engine/dist/web/resources',
    ['createManifestByteSource','createManifestTextureProvider','createManifestContentLoader','createManifestFontContentLoader'],['ManifestFontContentLoader','ManifestByteSource','ManifestByteSourceOptions','ManifestByteSourceStatus','ManifestTextureProvider','ManifestTextureProviderStatus','ManifestTextureProviderOptions','ManifestContentLoader'],
    {'./ManifestFontContentLoader.js':{value:['createManifestFontContentLoader'],type:['ManifestFontContentLoader']},'./ManifestByteSource.js':{value:['requireManifestByteSource','createManifestByteSource'],type:['ManifestByteSource','ManifestByteSourceOptions','ManifestByteSourceStatus']},
      './BrowserTextureProvider.js':{value:['createManifestPngTextureProvider'],type:['BrowserPngPorts','ManifestTextureProvider','ManifestTextureProviderStatus']},
      '@egret/runtime':{value:['EgretError'],type:['Scope']},
      '@egret/engine':{type:['Engine']},
      '@egret/engine/resources':{value:['createContentLoader'],type:['ContentGroup','ContentLoader','ManifestGroupOptions']},
      '@egret/contracts/resources':{type:['AdmittedResourceManifest']}}],
];
for (const [entry,source,stem,values,types,rules] of m15ResourceSurfaces) {
  const namespace=m15ResourceEntries.find(row=>row[0]===entry)[1];
  if (!sceneEqual(Object.keys(namespace),values)) throw new Error('M15: exact resource runtime surface mismatch: '+entry);
  for (const file of [source,stem+'.d.ts',stem+'.js']) {
    const code=sceneRead(file),emitted=file.endsWith('.js');
    sceneSurface(code,file,values,emitted?[]:types);
    sceneClauses(code,file,rules);
    if (entry!=='engine/web/resources') {
      // These three facades are canonical re-exports, with no local substitute.
      for (const [target,ports] of Object.entries(rules)) {
        for (const name of ports.value??[]) sharedForward(code,name,false,target,file);
        if (!emitted) for (const name of ports.type??[]) sharedForward(code,name,true,target,file);
      }
      if (code.replace(/\bexport(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g,'').trim())
        throw new Error('M15: resource barrel contains a local implementation: '+file);
    } else {
      sharedForward(code,'createManifestByteSource',false,'./ManifestByteSource.js',file);
      if (!emitted) {
        for (const name of ['ManifestByteSource','ManifestByteSourceOptions','ManifestByteSourceStatus']) sharedForward(code,name,true,'./ManifestByteSource.js',file);
        for (const name of ['ManifestTextureProvider','ManifestTextureProviderStatus']) sharedForward(code,name,true,'./BrowserTextureProvider.js',file);
      }
    }
    if (emitted && types.some(name=>new RegExp('\\b'+name+'\\b').test(code.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g,''))))
      throw new Error('M15: resource type runtime erasure mismatch: '+file);
  }
}
// Whole-clause multiplicity is independent of the generic per-edge admission.
for (const [file,expectedClauses] of Object.entries(m15DeepClauses)) {
  const code=sceneRead(file);
  const actual=[...code.matchAll(/\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"](@egret\/contracts\/resources|#egret-manifest-resources|#egret-text-editor|@egret\/runtime\/ui|@egret\/runtime\/ui\/editing|@egret\/engine\/resources|@egret\/engine\/ui\/editing|@egret\/engine\/ui|@egret\/engine\/web\/keyboard|@egret\/engine\/web\/text-input|@egret\/engine)['"]/g)]
    .map(match=>({operation:match[1],kind:match[2]?'type':'value',members:match[3].split(',').map(member=>member.trim().replace(/\s+/g,' ')).filter(Boolean),target:match[4]}));
  if (!sceneEqual(actual.map(m15ClauseKey),expectedClauses.map(m15ClauseKey)))
    throw new Error('M15: exact named resource clause mismatch: '+file);
}
// Pure metadata and the selected pure SHA unit cannot acquire browser/Node ports.
for (const file of Object.keys(m15ResourceRecoveryLiteralClosure).filter(file=>
    file.startsWith('packages/contracts/') || file.startsWith('packages/project/'))) {
  const raw=readFileSync(path.join(root,file),'utf8'),code=assetGroupStrip(raw);
  if (/\b(?:fetch|crypto|TextEncoder|TextDecoder|HTMLElement|Document|Window|Navigator|NodeJS|GPUDevice)\b/.test(code)
      || /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    throw new Error('M15: resource metadata acquired a host dependency: '+file);
}
const m15ErasedLeaves = [
  ['packages/contracts/src/ResourceManifest.ts','packages/contracts/dist/ResourceManifest',m15ResourceSurfaces[0][4]],
  ['packages/engine/src/manifestResourceTypes.ts','packages/engine/dist/manifestResourceTypes',['ManifestBinding','ManifestAssetBinding','ManifestAssetGroup','ManifestGroupOptions']],
  ['packages/engine/src/contentTypes.ts','packages/engine/dist/contentTypes',['ContentBinding','ContentProviders','ContentProviderFactory','ContentGroup','ContentLoader']],
  ['packages/engine/web/sharedDeviceSession.ts','packages/engine/dist/web/sharedDeviceSession',m15SessionTypes],
  ['packages/engine/web/sharedFrameUpload.ts','packages/engine/dist/web/sharedFrameUpload',m15UploadTypes],
];
for (const [source,stem,types] of m15ErasedLeaves) {
  for (const file of [source,stem+'.d.ts']) sceneSurface(sceneRead(file),file,[],types);
  if (sceneRead(stem+'.js').replace(/\s+/g,'')!=='export{};')
    throw new Error('M15: metadata type module contains runtime behavior: '+stem);
}
const m15HostFacades=['webgpu','webgl2'];
for (const stem of m15HostFacades) for (const [directory,suffix] of [['web','.ts'],['dist/web','.d.ts'],['dist/web','.js']]) {
  const file='packages/engine/'+directory+'/'+stem+suffix,code=sceneRead(file);
  if (suffix==='.js') {
    if (m15SharedHostTypes.some(name=>new RegExp('\\b'+name+'\\b').test(code))
        || /['"]\.\/(?:sharedDeviceSession|sharedFrameUpload)\.js['"]/.test(code))
      throw new Error('M15: shared Host types acquired a runtime edge: '+file);
  } else {
    for (const name of m15SessionTypes) sharedForward(code,name,true,'./sharedDeviceSession.js',file);
    for (const name of m15UploadTypes) sharedForward(code,name,true,'./sharedFrameUpload.js',file);
  }
}
const m15PublicSourceFiles=[...new Set([
  ...Object.values(assetGroupSourceEntries),
  'packages/engine/src/layout.ts','packages/engine/web/text.ts','packages/engine/web/input.ts','packages/engine/web/image.ts',
  'packages/engine/web/webgl2.ts',
  'packages/project/src/spine/index.ts','packages/project/src/atlas/index.ts',
])];
const m15PrivateNames=[
  'createManifestGroupOwner','ManifestGroupOwner','ManifestGroupContext','ManifestBindingState',
  'requireManifestBinding','requireManifestAssetRef','manifestBindingBrand','manifestBindingValue','manifestGroupBrand',
  'requireManifestByteSource','ManifestPngOwner','ManifestPngJob','ManifestPngProviderOptions','createManifestPngTextureProvider',
  'collectPreparedSharedFrameContent','collectDetachedSharedFrameContent','BitmapCaptureView','sharedFrameUploadBrand',
  'SharedHostResourceCurrent','SharedPageCopyDiagnostics2D','RetentionResourceGauges','RetentionLedgerDiagnostics','NativeUnknownDiagnostics','GLNativeResourceDiagnostics',
  'ManifestByteSourceCounters','ManifestTextureProviderCounters',
];
// Preserve only the four established erased text forwards; later M15 ports stay named.
const m15RetainedTextTypeStars = {
  'packages/runtime/src/text/index.ts':'./types.js',
  'packages/runtime/dist/text/index.d.ts':'./types.js',
  'packages/engine/src/text.ts':'@egret/runtime/text',
  'packages/engine/dist/text.d.ts':'@egret/runtime/text',
};
for (const source of m15PublicSourceFiles) {
  const stem=source.replace('/src/','/dist/').replace('/web/','/dist/web/').replace('/rendering/','/dist/rendering/').replace(/\.ts$/,'');
  for (const file of [source,stem+'.js',stem+'.d.ts']) {
    const code=sceneRead(file);
    let wildcardRemainder=code;
    if (Object.hasOwn(m15RetainedTextTypeStars,file)) {
      const retained=[...code.matchAll(/\bexport\s+type\s*\*\s+from\s*['"]([^'"]+)['"]\s*;?/g)];
      if (retained.length!==1 || retained[0][1]!==m15RetainedTextTypeStars[file])
        throw new Error('M15: retained text type wildcard mismatch: '+file);
      wildcardRemainder=code.replace(retained[0][0],'');
    }
    if (/\bexport\s*(?:type\s*)?\*/.test(wildcardRemainder)) throw new Error('M15: public wildcard export forbidden: '+file);
    const exported=[...code.matchAll(/\bexport(?:\s+type)?\s*\{([^}]+)\}/g)].map(match=>match[1]).join('\n')
      + '\n' + [...code.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|let|var|class|enum)\s+(\w+)/g)].map(match=>match[1]).join('\n');
    for (const name of m15PrivateNames) if (new RegExp('\\b'+name+'\\b').test(exported))
      throw new Error('M15: private resource/candidate authority exported: '+file+'/'+name);
    if (source!=='packages/engine/web/resources.ts' && ['ManifestByteSourceStatus','ManifestTextureProvider','ManifestTextureProviderStatus'].some(name=>new RegExp('\\b'+name+'\\b').test(exported)))
      throw new Error('M15: manifest diagnostics leaked outside the selected resource entry: '+file);
    if (!m15HostFacades.some(name=>source==='packages/engine/web/'+name+'.ts')
        && (m15SharedHostTypes.some(name=>new RegExp('\\b'+name+'\\b').test(code))
          || /['"][^'"]*\/(?:sharedDeviceSession|sharedFrameUpload)\.js['"]/.test(code)))
      throw new Error('M15: shared Host metadata leaked outside exact optional entries: '+file);
  }
}
// Ordinary PNG assembly has only an erased edge to manifest ownership.
for (const [file,names] of [
  ['packages/engine/web/BrowserTextureProvider.ts',['ManifestPngOwner','ManifestPngJob']],
  ['packages/engine/dist/web/BrowserTextureProvider.d.ts',['ManifestPngOwner']],
]) {
  const code=sceneRead(file),clauses=[...code.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]\.\/ManifestByteSource\.js['"]/g)];
  if (clauses.length!==1 || !clauses[0][1] || !sceneEqual(clauses[0][2].split(',').map(name=>name.trim()),names))
    throw new Error('M15: ordinary PNG manifest dependency must remain erased: '+file);
}
if (/\bManifestByteSource\b|['"]\.\/ManifestByteSource\.js['"]/.test(sceneRead('packages/engine/dist/web/BrowserTextureProvider.js')))
  throw new Error('M15: ordinary PNG runtime acquired manifest source dependency');
const m15EngineDeclaration=sceneRead('packages/engine/dist/Engine.d.ts').replace(/\s+/g,'');
for (const signature of [
  'capturePreparedSharedFrame(ticket:BitmapBindingTicket,options:SharedFrameOptions2D):SharedRenderFrame2D;',
  'createManifestGroup(scope:Scope,manifest:AdmittedResourceManifest,roots:readonlystring[],bindings:readonlyManifestBinding[],options?:ManifestGroupOptions):ManifestAssetGroup;',
]) if (m15EngineDeclaration.split(signature).length!==2)
  throw new Error('M15: exact Engine optional resource/candidate method mismatch');
for (const file of ['packages/runtime/src/sharedFrameCapture.ts','packages/runtime/dist/sharedFrameCapture.d.ts']) {
  const code=sceneRead(file);
  if (!/export\s+(?:declare\s+)?function\s+collectSharedFrameContent\s*\(\s*stage\s*:\s*Stage\s*\)\s*:\s*CapturedSharedContent2D\b/.test(code))
    throw new Error('M15: public shared traversal acquired candidate authority: '+file);
}
// M15_RESOURCE_RECOVERY_BOUNDARY_END


// M3.1 optional UI uses the existing exact surface and literal-edge mechanisms.
// Retained predecessor fixtures remove their own helpers. UI uses permanent imports only.
const uiRead=file=>readFileSync(path.join(root,file),'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'').trim();
const uiSame=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const uiGraphEdges=code=>[...code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match=>['literal',match[1]]);
const uiValues=['createUiRoot','createUiTheme','selectUiSkin','createMovementControl','createActionControl','createHoverControl','createToggleControl','createSelectionGroup','createScrollControl','createTextFieldControl','createRangeControl','createControlKeys','createUiLayerManager','createUiScreenStack','registerScreenOccluder'];
const uiOccluderTypes=['ScreenOccluderRect','ScreenOccluderOptions','ScreenOccluder'];
const uiScreenStackTypes=['UiScreenContext','UiScreenDefinition','UiScreenHandle','UiScreenLayer','UiScreenStack','UiScreenStackOptions','UiScreenStackSnapshot'];
const uiScrollControlTypes=['ScrollAxis','ScrollControl','ScrollControlOptions','ScrollThumb','ScrollThumbOptions','ScrollWheelOptions'];
const uiTextFieldTypes=['TextFieldChange','TextFieldControl','TextFieldControlOptions','TextFieldEditor','TextFieldRectangle','TextFieldSession'];
const uiRangeTypes=['RangeAxis','RangeControl','RangeControlOptions'];
const uiControlKeysTypes=['ActionKeysOptions','ControlKeys','ControlKeysOptions','ControlKeysSource','MovementKeysOptions','RangeKeysOptions','ScrollKeysOptions','SelectionKeysOptions','TextFieldKeysOptions','ToggleKeysOptions'];
const uiStateControlTypes=['HoverControl','HoverControlOptions','ToggleControl','ToggleControlOptions','SelectionItem','SelectionGroup','SelectionGroupOptions'];
const uiLayerTypes=['UiLayerTarget','UiLayerAnchor','UiLayerManagerOptions','UiLayerOptions','UiLayerRegistration','UiLayerCommitResult','UiLayerSnapshot','UiLayerManager'];
const uiThemeTypes=['UiTheme','UiThemeDescriptor','UiThemeTypography','UiThemeSkin','UiThemeNode','UiSkinState','UiSkinStateName'];
const uiControlTypes=['MovementValue','MovementControl','MovementControlOptions','ActionControl','ActionControlOptions'];
const uiTypes=['LayoutNode','UiInvalidationKind','UiLimits','VirtualRecord','VirtualDataSource','RowBindContext','UiLeafPrepareContext','UiLeafContent','RowBinding','RowUnbindInfo','RowRetention','UiRowPointerNotification','UiRootOptions','UiKeyboardOptions','UiPreparation','UiCommitResult','UiRowSnapshot','UiCounters','VirtualListSnapshot','UiSnapshot','VirtualListHandle','VirtualListRevealOptions','UiRoot'];
const runtimeUiValues=['UiHeightIndex','captureUiLayout','createUiDisplayOperations','planUiLayout'];
for(const [entry,values]of [['engine',await import('@egret/engine/ui')],['runtime',await import('@egret/runtime/ui')]])
  if(!uiSame(Object.keys(values),entry==='engine'?uiValues:runtimeUiValues))throw new Error('M3.1: exact optional UI values mismatch: '+entry);
for(const [file,typed]of [['packages/engine/src/ui/index.ts',true],['packages/engine/dist/ui/index.js',false],['packages/engine/dist/ui/index.d.ts',true]]){
  const expected="export{createUiRoot}from'./uiRoot.js';export{registerScreenOccluder}from'../internal/uiControlReportState.js';"+(typed?"exporttype{"+uiOccluderTypes.join(',')+"}from'../internal/uiControlReportState.js';":'')+(typed?"exporttype{"+uiTypes.join(',')+"}from'./types.js';":'')+"export{createUiTheme,selectUiSkin}from'./theme.js';"+(typed?"exporttype{"+uiThemeTypes.join(',')+"}from'./theme.js';":'')+"export{createMovementControl,createActionControl}from'./controls.js';"+(typed?"exporttype{"+uiControlTypes.join(',')+"}from'./controls.js';":'')+"export{createHoverControl,createToggleControl,createSelectionGroup}from'./stateControls.js';"+(typed?"exporttype{"+uiStateControlTypes.join(',')+"}from'./stateControls.js';":'')+"export{createScrollControl}from'./scrollControl.js';"+(typed?"exporttype{"+uiScrollControlTypes.join(',')+"}from'./scrollControl.js';":'')+"export{createTextFieldControl}from'./textFieldControl.js';"+(typed?"exporttype{"+uiTextFieldTypes.join(',')+"}from'./textFieldControl.js';":'')+"export{createRangeControl}from'./rangeControl.js';"+(typed?"exporttype{"+uiRangeTypes.join(',')+"}from'./rangeControl.js';":'')+"export{createControlKeys}from'./controlKeys.js';"+(typed?"exporttype{"+uiControlKeysTypes.join(',')+"}from'./controlKeys.js';":'')+"export{createUiLayerManager}from'./layers.js';"+(typed?"exporttype{"+uiLayerTypes.join(',')+"}from'./layerTypes.js';":'')+"export{createUiScreenStack}from'./screenStack.js';"+(typed?"exporttype{"+uiScreenStackTypes.join(',')+"}from'./screenStack.js';":'');
  if(uiRead(file).replace(/\s+/g,'').replaceAll('"',"'")!==expected)throw new Error('M3.1: exact optional UI facade mismatch: '+file);
}
for(const [label,values,stem]of textEntries){
  const declaration=uiRead(stem+'.d.ts');
  for(const name of [...uiValues,...uiTypes,...uiThemeTypes,...uiScreenStackTypes,...uiOccluderTypes,...runtimeUiValues])
    if(name in values||new RegExp('\\b'+name+'\\b').test(declaration))throw new Error('M3.1: optional UI leaked outside its entry: '+label+'/'+name);
}
const uiFactoryAllowed={
  'src/Engine.ts':1,'src/pointerInput.ts':1,'src/keyboardInput.ts':1,'src/hoverInput.ts':1,'src/ui/uiRoot.ts':1,'src/ui/textEditor.ts':2,'src/ui/layers.ts':1,
  'dist/Engine.js':1,'dist/pointerInput.js':1,'dist/keyboardInput.js':1,'dist/hoverInput.js':1,'dist/ui/uiRoot.js':1,'dist/ui/textEditor.js':2,'dist/ui/layers.js':1,'dist/ui/textEditor.d.ts':1,
};
const uiRootFactoryTypes = {
  'src/ui/uiRootModel.ts': 'UiScopePort',
  'dist/ui/uiRootModel.d.ts': 'UiScopePort',
  'src/ui/uiRootDisplay.ts': 'UiEnginePort',
  'dist/ui/uiRootDisplay.d.ts': 'UiEnginePort',
  'src/ui/uiRootBindings.ts': 'UiEnginePort',
  'dist/ui/uiRootBindings.d.ts': 'UiEnginePort',
  'src/ui/uiRootPreparation.ts': 'UiEnginePort',
  'dist/ui/uiRootPreparation.d.ts': 'UiEnginePort',
  'src/ui/uiRootCommit.ts': 'UiEnginePort',
  'dist/ui/uiRootCommit.d.ts': 'UiEnginePort',
};
const managedStateAllowed=['DisplayObject','DisplayObjectContainer','Scope','displayHitState','displayVisualState','preparedDisplaySubtree','paragraph/Paragraph'];
for(const pkg of ['runtime','engine'])for(const file of [...files(path.join(root,'packages',pkg,'src')),...files(path.join(root,'packages',pkg,'dist'))]){
  if(!/\.(?:ts|js)$/.test(file))continue;
  const relative=path.relative(path.join(root,'packages',pkg),file).split(path.sep).join('/'),body=uiRead('packages/'+pkg+'/'+relative);
  for(const [,target]of uiGraphEdges(body))if(target.startsWith('.')){
    const resolved=path.relative(path.join(root,'packages',pkg),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
    if(pkg==='engine'&&/^(?:src|dist)\/internal\/uiFactoryState\.js$/.test(resolved)&&!Object.hasOwn(uiFactoryAllowed,relative)){
      const type=Object.hasOwn(uiRootFactoryTypes,relative)?uiRootFactoryTypes[relative]:undefined;
      const exactType=/\bimport\s+type\s*\{\s*(\w+)\s*\}\s*from\s*['"]\.\.\/internal\/uiFactoryState\.js['"]\s*;/.exec(body);
      if(type===undefined||exactType?.[1]!==type)throw new Error('M3.1: private UI authority imported outside named modules: '+relative);
    }
    if(pkg==='runtime'&&/^(?:src|dist)\/ui\//.test(resolved)&&!relative.includes('/ui/')){
      const layer=relative.startsWith('src/')?'src':'dist';
      if(resolved!==layer+'/ui/managedState.js'||!managedStateAllowed.some(name=>relative===layer+'/'+name+(layer==='src'?'.ts':'.js')))
        throw new Error('M3.1: root runtime acquired optional UI logic: '+relative);
    }
    if(pkg==='engine'&&/^(?:src|dist)\/ui\//.test(resolved)&&!relative.includes('/ui/')&&!['src/internal/uiRootState.ts','dist/internal/uiRootState.d.ts'].includes(relative))
      throw new Error('M3.1: root engine acquired optional UI logic: '+relative);
  }
}
for(const file of ['packages/runtime/src/ui/managedState.ts','packages/runtime/dist/ui/managedState.js','packages/engine/src/internal/uiFactoryState.ts','packages/engine/dist/internal/uiFactoryState.js']){
  const body=uiRead(file);
  if(/\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(body)||/\bimport\s*\(/.test(body))
    throw new Error('M3.1: eager UI authority acquired automatic host work: '+file);
}


// Optional sequence controls preserve the default entries and eager private bridge.
const sequenceValues=['createSequenceController','createSequenceResetSlot'];
const sequenceResetTypes=['SequenceResetInitial','SequenceResetActive','SequenceResetRequest','SequenceResetState','SequenceResetTicket','SequenceResetSlot'];
const sequenceTypes=["SequenceMarker","SequenceControllerOptions","SequenceControllerState","SequenceEventSource","SequenceControllerEvent","SequenceSeekRequest","SequenceControllerStatus","SequenceController"];
const sequenceFacade=await import('@egret/engine/animation');
if(!uiSame(Object.keys(sequenceFacade),sequenceValues))throw new Error('M2.2: exact optional sequence values mismatch');
for(const [file,typed]of [['packages/engine/src/animation/index.ts',true],['packages/engine/dist/animation/index.js',false],['packages/engine/dist/animation/index.d.ts',true]]){
 const expected="export{createSequenceController}from'./sequenceController.js';"+(typed?"exporttype{"+sequenceTypes.join(',')+"}from'./types.js';":'')+"export{createSequenceResetSlot}from'./sequenceResetSlot.js';"+(typed?"exporttype{"+sequenceResetTypes.join(',')+"}from'./sequenceResetTypes.js';":'');
 if(uiRead(file).replace(/\s+/g,'').replaceAll('"',"'")!==expected)throw new Error('M2.2: exact optional sequence facade mismatch: '+file);
}
if(Object.keys(await import('./../packages/engine/dist/animation/sequenceResetTypes.js')).length!==0)throw new Error('M2.4: RESET types acquired runtime values');
if(Object.keys(await import('./../packages/engine/dist/animation/types.js')).length!==0)throw new Error('M2.2: sequence types acquired runtime values');
const sequencePrivate=['requireResetController','authenticateContentLoader','registerContentLoader','SequenceTargetClaims','createSequenceTargetClaims','SequenceScopePort','SequenceControllerEnginePort','SequenceControllerEngineOwner','registerSequenceControllerEngine','requireSequenceControllerEngine','SequenceCoordinator','getSequenceCoordinator'];
for(const [label,values,stem]of [...textEntries,['engine/ui',await import('@egret/engine/ui'),'packages/engine/dist/ui/index']]){
 const declaration=uiRead(stem+'.d.ts');
 for(const name of [...sequenceValues,...sequenceTypes,...sequenceResetTypes,...sequencePrivate])if(name in values||new RegExp('\\b'+name+'\\b').test(declaration))throw new Error('M2.2: sequence authority leaked outside optional entry: '+label+'/'+name);
}
for(const name of sequencePrivate)if(name in sequenceFacade||new RegExp('\\b'+name+'\\b').test(uiRead('packages/engine/dist/animation/index.d.ts')))throw new Error('M2.2: private sequence authority leaked: '+name);
const sequenceFactoryImporters=new Set(['src/Engine.ts','dist/Engine.js','src/animation/sequenceController.ts','dist/animation/sequenceController.js','src/animation/sequenceCoordinator.ts','dist/animation/sequenceCoordinator.js','dist/animation/sequenceCoordinator.d.ts','dist/animation/sequenceController.d.ts','src/animation/sequenceResetSlot.ts','dist/animation/sequenceResetSlot.js']);
const sequenceClaimImporters=new Set(['src/Engine.ts','dist/Engine.js','src/sequencePlayback.ts','dist/sequencePlayback.d.ts','src/internal/sequenceControllerFactoryState.ts','dist/internal/sequenceControllerFactoryState.d.ts']);
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;
 const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target]of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(/^(?:src|dist)\/animation\//.test(resolved)&&!relative.includes('/animation/'))throw new Error('M2.2: default engine acquired optional sequence logic: '+relative);
  if(/^(?:src|dist)\/internal\/sequenceControllerFactoryState\.js$/.test(resolved)&&!sequenceFactoryImporters.has(relative))throw new Error('M2.2: private sequence factory imported outside named modules: '+relative);
  if(/^(?:src|dist)\/sequenceTargetClaims\.js$/.test(resolved)&&!sequenceClaimImporters.has(relative))throw new Error('M2.2: private sequence claims imported outside named modules: '+relative);
 }
}
for(const file of ['packages/engine/src/sequenceTargetClaims.ts','packages/engine/dist/sequenceTargetClaims.js','packages/engine/src/internal/sequenceControllerFactoryState.ts','packages/engine/dist/internal/sequenceControllerFactoryState.js',...Object.keys({...m22SequenceLiteralClosure,...sequenceResetLiteralClosure}).filter(file=>file.includes('/animation/'))]){
 if(/\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(uiRead(file))||/\bimport\s*\(/.test(uiRead(file)))throw new Error('M2.2: sequence controller acquired automatic host work: '+file);
}

// M3.3 keyboard is an exact opt-in graph sharing the eagerly authenticated
// Engine/Scope and UI delivery authorities; default entries never load it.
const keyboardGraph={
 'src/keyboardInput.ts':['./internal/mouseInputFactoryState.js','./internal/uiFactoryState.js','./keyboardInputTypes.js','./keyboardInputTypes.js','./mouseInput.js','@egret/runtime','@egret/runtime'],
 'src/keyboardInputTypes.ts':['./Engine.js','@egret/runtime'],
 'src/input.ts':['./keyboardInput.js','./keyboardInputTypes.js','./pointerInput.js','./pointerInputTypes.js'],
 'web/BrowserKeyboardInput.ts':['#egret-keyboard-input','#egret-keyboard-input','@egret/runtime'],
 'web/keyboard.ts':['#egret-keyboard-input','./BrowserKeyboardInput.js'],
 'dist/keyboardInput.js':['./internal/mouseInputFactoryState.js','./internal/uiFactoryState.js','@egret/runtime'],
 'dist/keyboardInput.d.ts':['./keyboardInputTypes.js','./keyboardInputTypes.js'],
 'dist/keyboardInputTypes.d.ts':['./Engine.js','@egret/runtime'],
 'dist/input.js':['./keyboardInput.js','./pointerInput.js'],
 'dist/input.d.ts':['./keyboardInput.js','./keyboardInputTypes.js','./pointerInput.js','./pointerInputTypes.js'],
 'dist/web/BrowserKeyboardInput.js':['#egret-keyboard-input','@egret/runtime'],
 'dist/web/BrowserKeyboardInput.d.ts':['#egret-keyboard-input'],
 'dist/web/keyboard.js':['./BrowserKeyboardInput.js'],
 'dist/web/keyboard.d.ts':['#egret-keyboard-input','./BrowserKeyboardInput.js'],
};
for(const [file,expected] of Object.entries(keyboardGraph)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target).sort();
 if(JSON.stringify(observed)!==JSON.stringify(expected)||/\bimport\s*\(/.test(body))throw new Error('M3.3: exact keyboard graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(body))throw new Error('M3.3: keyboard acquired automatic host work: '+file);
}
const keyboardTypes=['KeyboardSample','KeyboardCancelReason','KeyboardKeyPayload','KeyboardCancelPayload','KeyboardFocusPayload','KeyboardFocusChange','KeyboardInputOptions','KeyboardTargetOptions','KeyboardTargetRegistration','KeyboardInputSnapshot','KeyboardInputEvents','KeyboardFocusOptions','KeyboardInput'];
for(const [file,typed] of [['packages/engine/web/keyboard.ts',true],['packages/engine/dist/web/keyboard.js',false],['packages/engine/dist/web/keyboard.d.ts',true]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,['createBrowserKeyboardInput'])||!mouseSame(surface.types,typed?keyboardTypes:[]))throw new Error('M3.3: exact browser keyboard exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/input')),['createPointerInput','createKeyboardInput'])||!mouseSame(Object.keys(await import('@egret/engine/web/keyboard')),['createBrowserKeyboardInput']))throw new Error('M3.3: optional keyboard runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...keyboardTypes,'createKeyboardInput','createBrowserKeyboardInput','bindKeyboardSurface','captureMouseInputRuntimePrimitives'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('M3.3: keyboard leaked to default/other entry: '+label+'/'+name);
}
const keyboardAllowed={
 'src/keyboardInput.js':['src/input.ts'],'dist/keyboardInput.js':['dist/input.js','dist/input.d.ts'],
 'src/keyboardInputTypes.js':['src/keyboardInput.ts','src/input.ts','src/internal/uiFactoryState.ts','src/ui/types.ts','src/ui/uiRootList.ts','src/ui/keyboardFocus.ts','src/internal/uiRootState.ts','src/ui/layerTypes.ts','src/ui/layers.ts','src/ui/controlKeys.ts'],'dist/keyboardInputTypes.js':['dist/keyboardInput.d.ts','dist/input.d.ts','dist/internal/uiFactoryState.d.ts','dist/ui/types.d.ts','dist/ui/keyboardFocus.d.ts','dist/internal/uiRootState.d.ts','dist/ui/layerTypes.d.ts','dist/ui/controlKeys.d.ts'],
 'web/BrowserKeyboardInput.js':['web/keyboard.ts'],'dist/web/BrowserKeyboardInput.js':['dist/web/keyboard.js','dist/web/keyboard.d.ts'],
};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(keyboardAllowed,resolved)&&!keyboardAllowed[resolved].includes(relative))throw new Error('M3.3: keyboard private target escaped its exact optional owners: '+relative);
 }
}
// Platform text entry: a browser-only implementation, also used by the opt-in Play view editor.
// Its implementation depends on nothing of the engine but the error type; no other entry may use it.
const textInputTypes=['BrowserTextInput','BrowserTextInputOptions','BrowserTextInputRequest','BrowserTextInputRectangle','BrowserTextInputChange','BrowserTextInputSnapshot','BrowserTextInputMode','BrowserTextInputEnterHint'];
for(const [file,typed] of [['packages/engine/web/textInput.ts',true],['packages/engine/dist/web/textInput.js',false],['packages/engine/dist/web/textInput.d.ts',true]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,['createBrowserTextInput'])||!mouseSame(surface.types,typed?textInputTypes:[]))throw new Error('Text input: exact browser text input exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/web/text-input')),['createBrowserTextInput']))throw new Error('Text input: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...textInputTypes,'createBrowserTextInput'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Text input: leaked to default/other entry: '+label+'/'+name);
}
const textInputImports={
 'web/BrowserTextInput.ts':['@egret/runtime'],'dist/web/BrowserTextInput.js':['@egret/runtime'],'dist/web/BrowserTextInput.d.ts':[],
 'web/textInput.ts':['./BrowserTextInput.js','./BrowserTextInput.js'],'dist/web/textInput.js':['./BrowserTextInput.js'],'dist/web/textInput.d.ts':['./BrowserTextInput.js','./BrowserTextInput.js'],
};
for(const [file,expected] of Object.entries(textInputImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Text input: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Text input: acquired automatic host work: '+file);
}
const textInputAllowed={'web/BrowserTextInput.js':['web/textInput.ts','web/playView.ts'],'dist/web/BrowserTextInput.js':['dist/web/textInput.js','dist/web/textInput.d.ts','dist/web/playView.js','dist/web/playView.d.ts']};
const playTextInputClauses={
 'web/playView.ts':[{kind:'value',members:['createBrowserTextInput']},{kind:'type',members:['BrowserTextInput','BrowserTextInputRequest']}],
 'dist/web/playView.js':[{kind:'value',members:['createBrowserTextInput']}],
 'dist/web/playView.d.ts':[{kind:'type',members:['BrowserTextInputRequest']}],
};
for(const [file,expected] of Object.entries(playTextInputClauses)){
 const body=uiRead('packages/engine/'+file),target='./BrowserTextInput.js';
 const observed=[...body.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]\.\/BrowserTextInput\.js['"]/g)]
  .map(match=>({kind:match[1]?'type':'value',members:match[2].split(',').map(name=>name.trim()).filter(Boolean)}));
 const key=row=>m15ClauseKey({operation:'import',target,...row});
 const references=uiGraphEdges(body).filter(([,specifier])=>specifier===target).length;
 if(references!==observed.length||!mouseSame(observed.map(key),expected.map(key)))
  throw new Error('Text input: Play editor exact input clauses mismatch: '+file);
}
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(textInputAllowed,resolved)&&!textInputAllowed[resolved].includes(relative))throw new Error('Text input: implementation module imported outside its entry: '+relative);
 }
}
// Hover and wheel: a DOM-free entry and a browser entry, each with one implementation module. The
// browser module is built on the logical entry alone, and no other entry has either.
const hoverTypes=['HoverInput','HoverInputEvents','HoverInputOptions','HoverInputState','HoverLeaveReason','HoverNotification','HoverPoint','HoverPointerType','HoverSample','HoverState','HoverTransition','WheelNotification','WheelPoint','WheelSample','WheelUnit'];
const hoverBrowserTypes=['BrowserHoverInputOptions','WheelPagePolicy'];
for(const [file,value,types] of [['packages/engine/src/hover.ts','createHoverInput',hoverTypes],['packages/engine/dist/hover.js','createHoverInput',[]],['packages/engine/dist/hover.d.ts','createHoverInput',hoverTypes],
 ['packages/engine/web/hover.ts','createBrowserHoverInput',hoverBrowserTypes],['packages/engine/dist/web/hover.js','createBrowserHoverInput',[]],['packages/engine/dist/web/hover.d.ts','createBrowserHoverInput',hoverBrowserTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,[value])||!mouseSame(surface.types,types))throw new Error('Hover: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/input/hover')),['createHoverInput'])||!mouseSame(Object.keys(await import('@egret/engine/web/hover')),['createBrowserHoverInput']))throw new Error('Hover: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...hoverTypes,...hoverBrowserTypes,'createHoverInput','createBrowserHoverInput'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Hover: leaked to default/other entry: '+label+'/'+name);
}
const hoverImports={
 'src/hover.ts':['./hoverInput.js','./hoverInputTypes.js'],
 'dist/hover.js':['./hoverInput.js'],
 'dist/hover.d.ts':['./hoverInput.js','./hoverInputTypes.js'],
 'src/hoverInput.ts':['@egret/runtime','./mouseInput.js','./internal/mouseInputFactoryState.js','./internal/uiFactoryState.js','./internal/routedInput.js','./hoverInputTypes.js','./hoverInputTypes.js'],
 'dist/hoverInput.js':['@egret/runtime','./internal/mouseInputFactoryState.js','./internal/uiFactoryState.js','./internal/routedInput.js'],
 'dist/hoverInput.d.ts':['./hoverInputTypes.js','./hoverInputTypes.js'],
 'src/hoverInputTypes.ts':['@egret/runtime','./Engine.js'],
 'dist/hoverInputTypes.js':[],
 'dist/hoverInputTypes.d.ts':['@egret/runtime','./Engine.js'],
 'web/hover.ts':['./BrowserHoverInput.js','./BrowserHoverInput.js'],
 'dist/web/hover.js':['./BrowserHoverInput.js'],
 'dist/web/hover.d.ts':['./BrowserHoverInput.js','./BrowserHoverInput.js'],
 'web/BrowserHoverInput.ts':['@egret/runtime','@egret/engine/input/hover','@egret/engine/input/hover'],
 'dist/web/BrowserHoverInput.js':['@egret/runtime','@egret/engine/input/hover'],
 'dist/web/BrowserHoverInput.d.ts':['@egret/engine/input/hover'],
};
for(const [file,expected] of Object.entries(hoverImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Hover: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Hover: acquired automatic host work: '+file);
}
const hoverAllowed={'src/hoverInput.js':['src/hover.ts'],'dist/hoverInput.js':['dist/hover.js','dist/hover.d.ts'],'web/BrowserHoverInput.js':['web/hover.ts'],'dist/web/BrowserHoverInput.js':['dist/web/hover.js','dist/web/hover.d.ts']};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(hoverAllowed,resolved)&&!hoverAllowed[resolved].includes(relative))throw new Error('Hover: implementation module imported outside its entry: '+relative);
 }
}
// Camera: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const cameraTypes=["Camera2D", "Camera2DOptions", "CameraFollowOptions", "CameraLayerOptions", "CameraPoint", "CameraRect", "CameraShakeOptions", "CameraSnapshot", "CameraTarget"];
const cameraValues=["createCamera2D"];
for(const [file,values,types] of [['packages/engine/src/camera.ts',cameraValues,cameraTypes],['packages/engine/dist/camera.js',cameraValues,[]],['packages/engine/dist/camera.d.ts',cameraValues,cameraTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Camera: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/camera')),cameraValues))throw new Error('Camera: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...cameraTypes,...cameraValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Camera: leaked to default/other entry: '+label+'/'+name);
}
const cameraImports={"src/camera.ts": ["./camera2d.js", "./cameraTypes.js"], "dist/camera.js": ["./camera2d.js"], "dist/camera.d.ts": ["./camera2d.js", "./cameraTypes.js"], "src/camera2d.ts": ["@egret/runtime", "./cameraTypes.js"], "dist/camera2d.js": ["@egret/runtime"], "dist/camera2d.d.ts": ["./cameraTypes.js"], "src/cameraTypes.ts": ["@egret/runtime"], "dist/cameraTypes.js": [], "dist/cameraTypes.d.ts": ["@egret/runtime"]};
for(const [file,expected] of Object.entries(cameraImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Camera: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Camera: acquired automatic host work: '+file);
}
const cameraAllowed={"src/camera2d.js": ["src/camera.ts"], "dist/camera2d.js": ["dist/camera.js", "dist/camera.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(cameraAllowed,resolved)&&!cameraAllowed[resolved].includes(relative))throw new Error('Camera: implementation module imported outside its entry: '+relative);
 }
}
// Tilemap: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const tilemapTypes=["ObjectLayerData", "TileAnimationFrame", "TiledImportOptions", "TileInfo", "TileLayerData", "TileMap", "TileMapChunk", "TileMapData", "TileMapLayer", "TileMapLayerData", "TileMapObject", "TileMapOptions", "TileMapProperties", "TileMapPropertyValue", "TileSetData"];
const tilemapValues=["importTiledMap", "TILE_FLIP_MASK", "createTileMap"];
for(const [file,values,types] of [['packages/engine/src/tilemap.ts',tilemapValues,tilemapTypes],['packages/engine/dist/tilemap.js',tilemapValues,[]],['packages/engine/dist/tilemap.d.ts',tilemapValues,tilemapTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Tilemap: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/tilemap')),tilemapValues))throw new Error('Tilemap: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...tilemapTypes,...tilemapValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Tilemap: leaked to default/other entry: '+label+'/'+name);
}
const tilemapImports={"src/tilemap.ts": ["./tiledImport.js", "./tileMapDraw.js", "./tilemapTypes.js"], "dist/tilemap.js": ["./tiledImport.js", "./tileMapDraw.js"], "dist/tilemap.d.ts": ["./tiledImport.js", "./tileMapDraw.js", "./tilemapTypes.js"], "src/tiledImport.ts": ["@egret/runtime", "./tilemapTypes.js"], "dist/tiledImport.js": ["@egret/runtime"], "dist/tiledImport.d.ts": ["./tilemapTypes.js"], "src/tileMapDraw.ts": ["@egret/runtime", "@egret/runtime", "@egret/contracts", "@egret/contracts", "./tiledImport.js", "./tilemapTypes.js"], "dist/tileMapDraw.js": ["@egret/runtime", "@egret/contracts", "./tiledImport.js"], "dist/tileMapDraw.d.ts": ["./tilemapTypes.js"], "src/tilemapTypes.ts": ["@egret/runtime", "@egret/contracts"], "dist/tilemapTypes.js": [], "dist/tilemapTypes.d.ts": ["@egret/runtime", "@egret/contracts"]};
for(const [file,expected] of Object.entries(tilemapImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Tilemap: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Tilemap: acquired automatic host work: '+file);
}
const tilemapAllowed={"src/tiledImport.js": ["src/tilemap.ts", "src/tileMapDraw.ts"], "dist/tiledImport.js": ["dist/tilemap.js", "dist/tilemap.d.ts", "dist/tileMapDraw.js"], "src/tileMapDraw.js": ["src/tilemap.ts"], "dist/tileMapDraw.js": ["dist/tilemap.js", "dist/tilemap.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(tilemapAllowed,resolved)&&!tilemapAllowed[resolved].includes(relative))throw new Error('Tilemap: implementation module imported outside its entry: '+relative);
 }
}
// Particles: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const particlesTypes=["ParticleBurstSite", "ParticleEmitter", "ParticleEmitterOptions", "ParticleRange", "ParticleShape", "ParticleSnapshot", "ParticleView"];
const particlesValues=["createParticleEmitter"];
for(const [file,values,types] of [['packages/engine/src/particles.ts',particlesValues,particlesTypes],['packages/engine/dist/particles.js',particlesValues,[]],['packages/engine/dist/particles.d.ts',particlesValues,particlesTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Particles: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/particles')),particlesValues))throw new Error('Particles: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...particlesTypes,...particlesValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Particles: leaked to default/other entry: '+label+'/'+name);
}
const particlesImports={"src/particles.ts": ["./particleEmitter.js", "./particleTypes.js"], "dist/particles.js": ["./particleEmitter.js"], "dist/particles.d.ts": ["./particleEmitter.js", "./particleTypes.js"], "src/particleEmitter.ts": ["@egret/contracts", "@egret/runtime", "@egret/contracts", "./particleTypes.js"], "dist/particleEmitter.js": ["@egret/contracts", "@egret/runtime", "@egret/contracts"], "dist/particleEmitter.d.ts": ["./particleTypes.js"], "src/particleTypes.ts": ["@egret/runtime"], "dist/particleTypes.js": [], "dist/particleTypes.d.ts": ["@egret/runtime"]};
for(const [file,expected] of Object.entries(particlesImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Particles: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Particles: acquired automatic host work: '+file);
}
const particlesAllowed={"src/particleEmitter.js": ["src/particles.ts"], "dist/particleEmitter.js": ["dist/particles.js", "dist/particles.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(particlesAllowed,resolved)&&!particlesAllowed[resolved].includes(relative))throw new Error('Particles: implementation module imported outside its entry: '+relative);
 }
}
// Frame loop: one optional browser entry built on the runtime's error alone. No other entry has it.
const loopTypes=['BrowserFrameLoop','BrowserFrameLoopOptions','BrowserFrameLoopSnapshot','BrowserFrameTiming','BrowserFrameLoopState','FrameLoopEngine','FrameLoopHost'];
for(const [file,types] of [['packages/engine/web/loop.ts',loopTypes],['packages/engine/dist/web/loop.js',[]],['packages/engine/dist/web/loop.d.ts',loopTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,['createBrowserFrameLoop'])||!mouseSame(surface.types,types))throw new Error('Frame loop: exact browser entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/web/loop')),['createBrowserFrameLoop']))throw new Error('Frame loop: optional browser values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...loopTypes,'createBrowserFrameLoop'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Frame loop: leaked to default/other entry: '+label+'/'+name);
}
const loopImports={'web/loop.ts':['./BrowserFrameLoop.js','./BrowserFrameLoop.js'],'dist/web/loop.js':['./BrowserFrameLoop.js'],'dist/web/loop.d.ts':['./BrowserFrameLoop.js','./BrowserFrameLoop.js'],
 'web/BrowserFrameLoop.ts':['@egret/runtime'],'dist/web/BrowserFrameLoop.js':['@egret/runtime'],'dist/web/BrowserFrameLoop.d.ts':[]};
for(const [file,expected] of Object.entries(loopImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Frame loop: exact graph mismatch: '+file);
 // The display's frame callback is the loop's one source of time: it starts no timer and makes no request.
 if(/\b(?:setTimeout|setInterval|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Frame loop: acquired automatic host work: '+file);
}
const loopAllowed={'web/BrowserFrameLoop.js':['web/loop.ts'],'dist/web/BrowserFrameLoop.js':['dist/web/loop.js','dist/web/loop.d.ts']};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(loopAllowed,resolved)&&!loopAllowed[resolved].includes(relative))throw new Error('Frame loop: implementation module imported outside its entry: '+relative);
 }
}
// Browser game: one optional browser entry. It uses the shared browser image decoder and loads a Host's entry
// only when that backend is chosen. No other entry has it.
const gameTypes=['BrowserGame','BrowserGameAtlasLabel','BrowserGameBackend','BrowserGameFit','BrowserGameFrameUsage','BrowserGameFrameTiming','BrowserGameGlyphFont','BrowserGameGlyphFontOptions','BrowserGameLabel','BrowserGameLabelCreateOptions','BrowserGameLabelOptions','BrowserGameOptions','BrowserGameParagraphLabel','BrowserGameParagraphLabelCreateOptions','BrowserGameParagraphLabelOptions','BrowserGameRenderMode','BrowserGameStartupTiming','BrowserGameWarning','BrowserStatsPanel','BrowserStatsPanelOptions','BrowserStatsSample','BrowserStatsSnapshot','StaticGraphicsTextureOptions'],gameValues=['createBrowserGame','createBrowserStatsPanel'];
for(const [file,types] of [['packages/engine/web/game.ts',gameTypes],['packages/engine/dist/web/game.js',[]],['packages/engine/dist/web/game.d.ts',gameTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,gameValues)||!mouseSame(surface.types,types))throw new Error('Browser game: exact browser entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/web/game')),gameValues))throw new Error('Browser game: optional browser values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...gameTypes,...gameValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Browser game: leaked to default/other entry: '+label+'/'+name);
}
const gameEntries=['./browserTextWork.js','./browserGameLabels.js','./browserGameParagraph.js','./browserGameGlyphFont.js','./browserStaticLayers.js','./loop.js','./pointer.js','./keyboard.js','./hover.js','./BrowserGameTextures.js','./browserGameScreen.js','./browserGameFrameUsage.js','./text.js','./BrowserStatsPanel.js','./screen.js','./webgpu.js','./webgl2.js','@egret/runtime','@egret/engine','@egret/engine/text'];
const gameImports={'web/game.ts':['./BrowserGame.js','./BrowserStatsPanel.js','./browserGameParagraph.js','./browserGameGlyphFont.js','./staticGraphicsTexture.js'],'dist/web/game.js':['./BrowserGame.js','./BrowserStatsPanel.js'],'dist/web/game.d.ts':['./BrowserGame.js','./BrowserStatsPanel.js','./browserGameParagraph.js','./browserGameGlyphFont.js','./staticGraphicsTexture.js'],
 'web/BrowserGame.ts':[...gameEntries,'./staticGraphicsTexture.js'],'dist/web/BrowserGame.js':gameEntries,'dist/web/BrowserGame.d.ts':['./staticGraphicsTexture.js','./browserTextWork.js','./browserGameLabels.js','./browserGameFrameUsage.js','./browserGameParagraph.js','./browserGameGlyphFont.js','./browserStaticLayers.js','./loop.js','./pointer.js','./keyboard.js','./hover.js','./BrowserStatsPanel.js','./screen.js','./webgl2.js','@egret/engine','@egret/engine/text'],
 // The labels of a game: the text entry's fields, and the types of the two optional text paths the game loads.
 'web/browserGameLabels.ts':['@egret/runtime','@egret/engine','@egret/engine/text','./browserTextWork.js','./browserGameParagraph.js','./browserGameGlyphFont.js'],
 'dist/web/browserGameLabels.js':['@egret/runtime','@egret/engine','@egret/engine/text'],
 'dist/web/browserGameLabels.d.ts':['@egret/engine','@egret/engine/text','./browserTextWork.js','./browserGameParagraph.js','./browserGameGlyphFont.js'],
 'web/browserGameParagraph.ts':['./browserTextWork.js','@egret/engine/paragraph','@egret/engine','@egret/runtime','./CanvasParagraphProvider.js','./browserGameFamilies.js'],
 'dist/web/browserGameParagraph.js':['@egret/engine/paragraph','@egret/runtime','./CanvasParagraphProvider.js','./browserGameFamilies.js'],
 'dist/web/browserGameParagraph.d.ts':['./browserTextWork.js','@egret/engine/paragraph','@egret/engine','@egret/runtime'],
 'web/browserGameGlyphFont.ts':['@egret/engine/bitmapfont','@egret/runtime','./browserGameFamilies.js'],
 'dist/web/browserGameGlyphFont.js':['@egret/engine/bitmapfont','@egret/runtime','./browserGameFamilies.js'],
 'dist/web/browserGameGlyphFont.d.ts':['@egret/engine/bitmapfont','@egret/runtime'],
 'web/browserGameFamilies.ts':['@egret/runtime'],'dist/web/browserGameFamilies.js':['@egret/runtime'],'dist/web/browserGameFamilies.d.ts':[],
 // The game's textures: images it loads, decoded by their bytes, and pixels painted in code.
 'web/BrowserGameTextures.ts':['@egret/runtime','@egret/engine','./image.js','./BrowserImageTextures.js','./GameImageAdmission.js','./staticGraphicsTexture.js','#egret-textured-frame-state'],
 'dist/web/BrowserGameTextures.js':['@egret/runtime','@egret/engine','./image.js','./BrowserImageTextures.js','./GameImageAdmission.js','./staticGraphicsTexture.js','#egret-textured-frame-state'],
 'dist/web/BrowserGameTextures.d.ts':['@egret/engine','./staticGraphicsTexture.js'],
 // How the game's canvas fills its element; it reads only the screen plan's types.
 'web/browserGameScreen.ts':['./screen.js'],'dist/web/browserGameScreen.js':[],'dist/web/browserGameScreen.d.ts':['./screen.js'],
 // What the game's frames hold of a frame's images, and its two frame warnings; it reads only a frame's type.
 'web/browserGameFrameUsage.ts':['@egret/engine'],'dist/web/browserGameFrameUsage.js':[],'dist/web/browserGameFrameUsage.d.ts':['@egret/engine'],
 'web/GameImageAdmission.ts':['@egret/contracts','@egret/runtime'],'dist/web/GameImageAdmission.js':['@egret/runtime'],'dist/web/GameImageAdmission.d.ts':['@egret/contracts'],
 'web/browserStaticLayers.ts':['@egret/runtime','@egret/contracts'],'dist/web/browserStaticLayers.js':['@egret/runtime'],'dist/web/browserStaticLayers.d.ts':['@egret/contracts'],
 'web/BrowserStatsPanel.ts':['@egret/runtime','@egret/engine'],'dist/web/BrowserStatsPanel.js':['@egret/runtime'],'dist/web/BrowserStatsPanel.d.ts':['@egret/engine']};
for(const [file,expected] of Object.entries(gameImports)){
 const body=uiRead('packages/engine/'+file),observed=[...new Set(uiGraphEdges(body).map(([,target])=>target))];
 if(!mouseSame(observed,expected))throw new Error('Browser game: exact graph mismatch: '+file);
 // The panel and the game start no timer, worker or stored state of their own. The game asks the page for an image only
 // when `loadTexture` is called; the panel makes no request at all.
 let automatic=body;
 // This private adapter delegates the Host's already-owned cancellation timer.
 // The exact forwarding body is the only timer spelling admitted here.
 if(file==='web/browserStaticLayers.ts'||file==='dist/web/browserStaticLayers.js'){
  const forwarding=file.endsWith('.ts')?/setTimeout\(callback: \(\) => void, delayMs: number\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g:/setTimeout\(callback, delayMs\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g;
  if([...body.matchAll(forwarding)].length!==1)throw new Error('Browser game: layer adapter timer delegation changed: '+file);
  automatic=body.replace(forwarding,'');
 }
 if(new RegExp('\\b(?:setTimeout|setInterval|Worker|XMLHttpRequest|localStorage'+(file.includes('BrowserGame')?'':'|fetch')+')\\b').test(automatic))throw new Error('Browser game: acquired automatic host work: '+file);
}
// The opt-in text budget owns only its browser frame/task scheduling and cancellation.
const textWorkImports={
 'web/browserTextWork.ts':['@egret/contracts','@egret/runtime'],
 'dist/web/browserTextWork.js':['@egret/runtime'],
 'dist/web/browserTextWork.d.ts':['@egret/contracts']
};
for(const [file,expected] of Object.entries(textWorkImports)){
 const body=uiRead('packages/engine/'+file);
 if(!mouseSame([...new Set(uiGraphEdges(body).map(([,target])=>target))],expected))throw new Error('Browser game: text work graph mismatch: '+file);
 if(/\b(?:Worker|XMLHttpRequest|localStorage|fetch|setInterval)\b/.test(body))throw new Error('Browser game: text work acquired unrelated host I/O: '+file);
}
// The explicit Graphics bake is called by the game's texture owner. One cooperative bounded yield is not a second frame loop.
const staticGraphicsEdges=['@egret/contracts','@egret/runtime','../rendering/prepareSharedDraws2D.js','../rendering/sharedColor2D.js'];
for(const [file,expected] of [['web/staticGraphicsTexture.ts',staticGraphicsEdges],['dist/web/staticGraphicsTexture.js',staticGraphicsEdges],['dist/web/staticGraphicsTexture.d.ts',['@egret/contracts']]]){
 const code=uiRead('packages/engine/'+file);
 if(!mouseSame([...new Set(uiGraphEdges(code).map(([,target])=>target))],expected))throw new Error('Browser game: static Graphics graph mismatch: '+file);
 const yields=[...code.matchAll(/\bsetTimeout\s*\(\s*resolve\s*,\s*0\s*\)/g)];
 if(yields.length!==(file.endsWith('.d.ts')?0:1)||/\b(?:setTimeout|setInterval|Worker|XMLHttpRequest|localStorage|fetch|requestAnimationFrame)\b/.test(code.replace(/\bsetTimeout\s*\(\s*resolve\s*,\s*0\s*\)/g,'')))throw new Error('Browser game: static Graphics acquired unrelated host work: '+file);
}
const gameAllowed={
 'web/browserTextWork.js':['web/BrowserGame.ts','web/browserGameLabels.ts','web/CanvasTextRasterProvider.ts','web/CanvasParagraphProvider.ts','web/browserGameParagraph.ts'],
 'dist/web/browserTextWork.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts','dist/web/browserGameLabels.d.ts','dist/web/CanvasTextRasterProvider.d.ts','dist/web/CanvasParagraphProvider.d.ts','dist/web/browserGameParagraph.d.ts'],
 'web/browserGameParagraph.js':['web/BrowserGame.ts','web/browserGameLabels.ts','web/game.ts'],
 'dist/web/browserGameParagraph.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts','dist/web/browserGameLabels.d.ts','dist/web/game.d.ts'],
 'web/browserGameGlyphFont.js':['web/BrowserGame.ts','web/browserGameLabels.ts','web/game.ts'],
 'dist/web/browserGameGlyphFont.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts','dist/web/browserGameLabels.d.ts','dist/web/game.d.ts'],
 'web/browserGameLabels.js':['web/BrowserGame.ts'],'dist/web/browserGameLabels.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts'],
 'web/browserGameFamilies.js':['web/browserGameParagraph.ts','web/browserGameGlyphFont.ts'],
 'dist/web/browserGameFamilies.js':['dist/web/browserGameParagraph.js','dist/web/browserGameGlyphFont.js'],
 'web/GameImageAdmission.js':['web/BrowserGameTextures.ts'],'dist/web/GameImageAdmission.js':['dist/web/BrowserGameTextures.js'],
 'web/BrowserGameTextures.js':['web/BrowserGame.ts'],'dist/web/BrowserGameTextures.js':['dist/web/BrowserGame.js'],
 'web/staticGraphicsTexture.js':['web/game.ts','web/BrowserGame.ts','web/BrowserGameTextures.ts'],'dist/web/staticGraphicsTexture.js':['dist/web/game.d.ts','dist/web/BrowserGame.d.ts','dist/web/BrowserGameTextures.js','dist/web/BrowserGameTextures.d.ts'],
 'web/browserGameScreen.js':['web/BrowserGame.ts'],'dist/web/browserGameScreen.js':['dist/web/BrowserGame.js'],
 'web/browserGameFrameUsage.js':['web/BrowserGame.ts'],'dist/web/browserGameFrameUsage.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts'],
 'web/browserStaticLayers.js':['web/BrowserGame.ts'],'dist/web/browserStaticLayers.js':['dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts'],
 'web/BrowserGame.js':['web/game.ts'],'dist/web/BrowserGame.js':['dist/web/game.js','dist/web/game.d.ts'],
 'web/BrowserStatsPanel.js':['web/game.ts','web/BrowserGame.ts'],'dist/web/BrowserStatsPanel.js':['dist/web/game.js','dist/web/game.d.ts','dist/web/BrowserGame.js','dist/web/BrowserGame.d.ts']};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(gameAllowed,resolved)&&!gameAllowed[resolved].includes(relative))throw new Error('Browser game: implementation module imported outside its entry: '+relative);
 }
}
// Physics2d: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const physics2dTypes=["PhysicsBody", "PhysicsBodyKind", "PhysicsBodyOptions", "PhysicsContact", "PhysicsJoint", "PhysicsJointOptions", "PhysicsMoveResult", "PhysicsRayHit", "PhysicsShape", "PhysicsSnapshot", "PhysicsTileColliders", "PhysicsVector", "PhysicsWorld", "PhysicsWorldOptions"];
const physics2dValues=["createPhysicsWorld"];
for(const [file,values,types] of [['packages/engine/src/physics2d.ts',physics2dValues,physics2dTypes],['packages/engine/dist/physics2d.js',physics2dValues,[]],['packages/engine/dist/physics2d.d.ts',physics2dValues,physics2dTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Physics2d: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/physics2d')),physics2dValues))throw new Error('Physics2d: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...physics2dTypes,...physics2dValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Physics2d: leaked to default/other entry: '+label+'/'+name);
}
const physics2dImports={"src/physics2d.ts": ["./physics2dWorld.js", "./physics2dTypes.js"], "dist/physics2d.js": ["./physics2dWorld.js"], "dist/physics2d.d.ts": ["./physics2dWorld.js", "./physics2dTypes.js"], "src/physics2dWorld.ts": ["@egret/runtime", "./physics2dGeometry.js", "./physics2dGeometry.js", "./physics2dTypes.js"], "dist/physics2dWorld.js": ["@egret/runtime", "./physics2dGeometry.js"], "dist/physics2dWorld.d.ts": ["./physics2dTypes.js"], "src/physics2dGeometry.ts": ["./physics2dTypes.js"], "dist/physics2dGeometry.js": [], "dist/physics2dGeometry.d.ts": ["./physics2dTypes.js"], "src/physics2dTypes.ts": ["@egret/runtime"], "dist/physics2dTypes.js": [], "dist/physics2dTypes.d.ts": ["@egret/runtime"]};
for(const [file,expected] of Object.entries(physics2dImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Physics2d: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Physics2d: acquired automatic host work: '+file);
}
const physics2dAllowed={"src/physics2dWorld.js": ["src/physics2d.ts"], "dist/physics2dWorld.js": ["dist/physics2d.js", "dist/physics2d.d.ts"], "src/physics2dGeometry.js": ["src/physics2dWorld.ts"], "dist/physics2dGeometry.js": ["dist/physics2dWorld.js", "dist/physics2dWorld.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(physics2dAllowed,resolved)&&!physics2dAllowed[resolved].includes(relative))throw new Error('Physics2d: implementation module imported outside its entry: '+relative);
 }
}
// Bitmapfont: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const bitmapfontTypes=["BitmapFont", "BitmapGlyph", "BitmapText", "BitmapTextGlyph", "BitmapTextLayout", "BitmapTextLayoutOptions", "BitmapTextLine", "BitmapTextOptions"];
const bitmapfontValues=["parseBitmapFont", "createBitmapText", "layoutBitmapText"];
for(const [file,values,types] of [['packages/engine/src/bitmapfont.ts',bitmapfontValues,bitmapfontTypes],['packages/engine/dist/bitmapfont.js',bitmapfontValues,[]],['packages/engine/dist/bitmapfont.d.ts',bitmapfontValues,bitmapfontTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Bitmapfont: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/bitmapfont')),bitmapfontValues))throw new Error('Bitmapfont: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...bitmapfontTypes,...bitmapfontValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Bitmapfont: leaked to default/other entry: '+label+'/'+name);
}
const bitmapfontImports={"src/bitmapfont.ts": ["./bitmapFontParse.js", "./bitmapText.js", "./bitmapFontTypes.js"], "dist/bitmapfont.js": ["./bitmapFontParse.js", "./bitmapText.js"], "dist/bitmapfont.d.ts": ["./bitmapFontParse.js", "./bitmapText.js", "./bitmapFontTypes.js"], "src/bitmapFontParse.ts": ["@egret/runtime", "./bitmapFontTypes.js"], "dist/bitmapFontParse.js": ["@egret/runtime"], "dist/bitmapFontParse.d.ts": ["./bitmapFontTypes.js"], "src/bitmapText.ts": ["@egret/contracts", "@egret/runtime", "@egret/runtime", "@egret/contracts", "./bitmapFontParse.js", "./bitmapFontTypes.js"], "dist/bitmapText.js": ["@egret/contracts", "@egret/runtime", "@egret/contracts", "./bitmapFontParse.js"], "dist/bitmapText.d.ts": ["./bitmapFontTypes.js"], "src/bitmapFontTypes.ts": ["@egret/runtime"], "dist/bitmapFontTypes.js": [], "dist/bitmapFontTypes.d.ts": ["@egret/runtime"]};
for(const [file,expected] of Object.entries(bitmapfontImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Bitmapfont: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Bitmapfont: acquired automatic host work: '+file);
}
const bitmapfontAllowed={"src/bitmapFontParse.js": ["src/bitmapfont.ts", "src/bitmapText.ts"], "dist/bitmapFontParse.js": ["dist/bitmapfont.js", "dist/bitmapfont.d.ts", "dist/bitmapText.js"], "src/bitmapText.js": ["src/bitmapfont.ts"], "dist/bitmapText.js": ["dist/bitmapfont.js", "dist/bitmapfont.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(bitmapfontAllowed,resolved)&&!bitmapfontAllowed[resolved].includes(relative))throw new Error('Bitmapfont: implementation module imported outside its entry: '+relative);
 }
}
// Video: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const videoTypes=["Video", "VideoFrame", "VideoOptions", "VideoSnapshot", "VideoSource", "VideoSourceState", "VideoState"];
const videoValues=["createVideo"];
for(const [file,values,types] of [['packages/engine/src/video.ts',videoValues,videoTypes],['packages/engine/dist/video.js',videoValues,[]],['packages/engine/dist/video.d.ts',videoValues,videoTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Video: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/video')),videoValues))throw new Error('Video: optional runtime values mismatch');
for(const [file,types] of [['packages/engine/web/video.ts',['BrowserVideo','BrowserVideoOptions','BrowserVideoSource']],['packages/engine/dist/web/video.js',[]],['packages/engine/dist/web/video.d.ts',['BrowserVideo','BrowserVideoOptions','BrowserVideoSource']]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,['createBrowserVideo'])||!mouseSame(surface.types,types))throw new Error('Video: exact browser entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/web/video')),['createBrowserVideo']))throw new Error('Video: optional browser values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...videoTypes,...videoValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Video: leaked to default/other entry: '+label+'/'+name);
}
const videoImports={"src/video.ts": ["./videoPlayer.js", "./videoTypes.js"], "dist/video.js": ["./videoPlayer.js"], "dist/video.d.ts": ["./videoPlayer.js", "./videoTypes.js"], "src/videoPlayer.ts": ["@egret/runtime", "@egret/runtime", "./videoTypes.js"], "dist/videoPlayer.js": ["@egret/runtime"], "dist/videoPlayer.d.ts": ["./videoTypes.js"], "src/videoTypes.ts": ["@egret/runtime", "@egret/contracts"], "dist/videoTypes.js": [], "dist/videoTypes.d.ts": ["@egret/runtime", "@egret/contracts"], "web/video.ts": ["./BrowserVideo.js", "./BrowserVideo.js"], "dist/web/video.js": ["./BrowserVideo.js"], "dist/web/video.d.ts": ["./BrowserVideo.js", "./BrowserVideo.js"], "web/BrowserVideo.ts": ["@egret/runtime", "@egret/contracts", "@egret/engine/video", "@egret/engine/video", "@egret/runtime"], "dist/web/BrowserVideo.js": ["@egret/runtime", "@egret/contracts", "@egret/engine/video"], "dist/web/BrowserVideo.d.ts": ["@egret/engine/video", "@egret/runtime"]};
for(const [file,expected] of Object.entries(videoImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Video: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Video: acquired automatic host work: '+file);
}
const videoAllowed={"src/videoPlayer.js": ["src/video.ts"], "dist/videoPlayer.js": ["dist/video.js", "dist/video.d.ts"], "web/BrowserVideo.js": ["web/video.ts"], "dist/web/BrowserVideo.js": ["dist/web/video.js", "dist/web/video.d.ts"]};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(videoAllowed,resolved)&&!videoAllowed[resolved].includes(relative))throw new Error('Video: implementation module imported outside its entry: '+relative);
 }
}
// Gamepad: a DOM-free entry with the input and the keys it drives, and a browser entry with one
// implementation module. The logical modules are built on the runtime alone, the browser module on
// the logical entry alone, none starts a timer or a request, and no other entry has any of them.
const gamepadTypes=['GamepadButtonChange','GamepadButtonName','GamepadButtonSample','GamepadConnectionChange','GamepadInput','GamepadInputOptions','GamepadKeyAction','GamepadKeys','GamepadKeysOptions','GamepadKeyTarget','GamepadPad','GamepadSample','GamepadStick','GamepadStickName'];
const gamepadBrowserTypes=['BrowserGamepadInput','BrowserGamepadInputOptions','GamepadRumble'];
const gamepadValues=['createGamepadInput','bindGamepadKeys'];
for(const [file,values,types] of [['packages/engine/src/gamepad.ts',gamepadValues,gamepadTypes],['packages/engine/dist/gamepad.js',gamepadValues,[]],['packages/engine/dist/gamepad.d.ts',gamepadValues,gamepadTypes],
 ['packages/engine/web/gamepad.ts',['createBrowserGamepadInput'],gamepadBrowserTypes],['packages/engine/dist/web/gamepad.js',['createBrowserGamepadInput'],[]],['packages/engine/dist/web/gamepad.d.ts',['createBrowserGamepadInput'],gamepadBrowserTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Gamepad: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/input/gamepad')),gamepadValues)||!mouseSame(Object.keys(await import('@egret/engine/web/gamepad')),['createBrowserGamepadInput']))throw new Error('Gamepad: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...gamepadTypes,...gamepadBrowserTypes,...gamepadValues,'createBrowserGamepadInput'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Gamepad: leaked to default/other entry: '+label+'/'+name);
}
const gamepadImports={
 'src/gamepad.ts':['./gamepadInput.js','./gamepadKeys.js','./gamepadTypes.js'],
 'dist/gamepad.js':['./gamepadInput.js','./gamepadKeys.js'],
 'dist/gamepad.d.ts':['./gamepadInput.js','./gamepadKeys.js','./gamepadTypes.js'],
 'src/gamepadInput.ts':['@egret/runtime','./gamepadTypes.js'],
 'dist/gamepadInput.js':['@egret/runtime'],
 'dist/gamepadInput.d.ts':['./gamepadTypes.js'],
 'src/gamepadKeys.ts':['@egret/runtime','./gamepadTypes.js'],
 'dist/gamepadKeys.js':['@egret/runtime'],
 'dist/gamepadKeys.d.ts':['./gamepadTypes.js'],
 'src/gamepadTypes.ts':[],
 'dist/gamepadTypes.js':[],
 'dist/gamepadTypes.d.ts':[],
 'web/gamepad.ts':['./BrowserGamepadInput.js','./BrowserGamepadInput.js'],
 'dist/web/gamepad.js':['./BrowserGamepadInput.js'],
 'dist/web/gamepad.d.ts':['./BrowserGamepadInput.js','./BrowserGamepadInput.js'],
 'web/BrowserGamepadInput.ts':['@egret/runtime','@egret/engine/input/gamepad','@egret/engine/input/gamepad'],
 'dist/web/BrowserGamepadInput.js':['@egret/runtime','@egret/engine/input/gamepad'],
 'dist/web/BrowserGamepadInput.d.ts':['@egret/engine/input/gamepad'],
};
for(const [file,expected] of Object.entries(gamepadImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Gamepad: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Gamepad: acquired automatic host work: '+file);
}
const gamepadAllowed={'src/gamepadInput.js':['src/gamepad.ts'],'dist/gamepadInput.js':['dist/gamepad.js','dist/gamepad.d.ts'],'src/gamepadKeys.js':['src/gamepad.ts'],'dist/gamepadKeys.js':['dist/gamepad.js','dist/gamepad.d.ts'],
 'web/BrowserGamepadInput.js':['web/gamepad.ts'],'dist/web/BrowserGamepadInput.js':['dist/web/gamepad.js','dist/web/gamepad.d.ts']};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(gamepadAllowed,resolved)&&!gamepadAllowed[resolved].includes(relative))throw new Error('Gamepad: implementation module imported outside its entry: '+relative);
 }
}
// Sound: a DOM-free mixer entry and a Web Audio entry, each with one implementation module. The
// mixer is built on the runtime alone, the browser module on the mixer entry alone, neither starts
// a timer or a request, and no other entry has either.
const audioTypes=['AudioBackend','AudioBackendBus','AudioBackendSound','AudioBackendStart','AudioBackendVoice','AudioBus','AudioBusOptions','AudioBusSnapshot','AudioEndReason','AudioFade','AudioMixer','AudioMixerOptions','AudioMixerSnapshot','AudioMixerState','AudioMusicOptions','AudioPlayOptions','AudioSound','AudioVoice','AudioVoiceState'];
const audioBrowserTypes=['BrowserAudio','BrowserAudioOptions','BrowserAudioInput','BrowserAudioInputOptions','BrowserAudioGlide','WebAudioBackend','WebAudioBackendOptions'],audioBrowserValues=['createBrowserAudio','createWebAudioBackend'];
for(const [file,value,types] of [['packages/engine/src/audio.ts','createAudioMixer',audioTypes],['packages/engine/dist/audio.js','createAudioMixer',[]],['packages/engine/dist/audio.d.ts','createAudioMixer',audioTypes],
 ['packages/engine/web/audio.ts',audioBrowserValues,audioBrowserTypes],['packages/engine/dist/web/audio.js',audioBrowserValues,[]],['packages/engine/dist/web/audio.d.ts',audioBrowserValues,audioBrowserTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,Array.isArray(value)?value:[value])||!mouseSame(surface.types,types))throw new Error('Audio: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/audio')),['createAudioMixer'])||!mouseSame(Object.keys(await import('@egret/engine/web/audio')),audioBrowserValues))throw new Error('Audio: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...audioTypes,...audioBrowserTypes,'createAudioMixer',...audioBrowserValues])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Audio: leaked to default/other entry: '+label+'/'+name);
}
const audioImports={
 'src/audio.ts':['./audioMixer.js','./audioTypes.js'],
 'dist/audio.js':['./audioMixer.js'],
 'dist/audio.d.ts':['./audioMixer.js','./audioTypes.js'],
 'src/audioMixer.ts':['@egret/runtime','./audioTypes.js'],
 'dist/audioMixer.js':['@egret/runtime'],
 'dist/audioMixer.d.ts':['./audioTypes.js'],
 'src/audioTypes.ts':[],
 'dist/audioTypes.js':[],
 'dist/audioTypes.d.ts':[],
 'web/audio.ts':['./BrowserAudio.js','./BrowserAudio.js'],
 'dist/web/audio.js':['./BrowserAudio.js'],
 'dist/web/audio.d.ts':['./BrowserAudio.js','./BrowserAudio.js'],
 'web/BrowserAudio.ts':['@egret/runtime','@egret/engine/audio','@egret/engine/audio'],
 'dist/web/BrowserAudio.js':['@egret/runtime','@egret/engine/audio'],
 'dist/web/BrowserAudio.d.ts':['@egret/engine/audio'],
};
for(const [file,expected] of Object.entries(audioImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Audio: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Audio: acquired automatic host work: '+file);
}
const audioAllowed={'src/audioMixer.js':['src/audio.ts'],'dist/audioMixer.js':['dist/audio.js','dist/audio.d.ts'],'web/BrowserAudio.js':['web/audio.ts'],'dist/web/BrowserAudio.js':['dist/web/audio.js','dist/web/audio.d.ts']};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(audioAllowed,resolved)&&!audioAllowed[resolved].includes(relative))throw new Error('Audio: implementation module imported outside its entry: '+relative);
 }
}
// Semantics: a DOM-free tree entry and a browser projection entry, each with its named implementation.
// The browser projection shares a structural, read-only surface association with the World3D screen
// reporter; only named adapters import the public tree's types, and no other entry has either.
const semanticTypes=['SemanticAction','SemanticBounds','SemanticChecked','SemanticDescription','SemanticExtent','SemanticNode','SemanticNodeOptions','SemanticOrientation','SemanticPosition','SemanticRange','SemanticRole','SemanticSnapshot','SemanticSnapshotNode','SemanticSort','SemanticsState','UiSemantics','UiSemanticsOptions','SemanticListRow','SemanticListSource','UiListSemantics','UiListSemanticsOptions'];
const semanticBrowserTypes=['BrowserSemantics','BrowserSemanticsOptions'];
const semanticValues=['createUiSemantics','semanticBoundsOf','createUiListSemantics','semanticBoxOf'];
for(const [file,values,types] of [['packages/engine/src/semantics.ts',semanticValues,semanticTypes],['packages/engine/dist/semantics.js',semanticValues,[]],['packages/engine/dist/semantics.d.ts',semanticValues,semanticTypes],
 ['packages/engine/web/semantics.ts',['createBrowserSemantics'],semanticBrowserTypes],['packages/engine/dist/web/semantics.js',['createBrowserSemantics'],[]],['packages/engine/dist/web/semantics.d.ts',['createBrowserSemantics'],semanticBrowserTypes]]){
 const surface=mouseExports(uiRead(file),file);
 if(!mouseSame(surface.values,values)||!mouseSame(surface.types,types))throw new Error('Semantics: exact entry exports mismatch: '+file);
}
if(!mouseSame(Object.keys(await import('@egret/engine/ui/semantics')),semanticValues)||!mouseSame(Object.keys(await import('@egret/engine/web/semantics')),['createBrowserSemantics']))throw new Error('Semantics: optional runtime values mismatch');
for(const [label,values,stem] of textEntries){
 const body=uiRead(stem+'.d.ts');
 for(const name of [...semanticTypes,...semanticBrowserTypes,...semanticValues,'createBrowserSemantics'])if(name in values||new RegExp('\\b'+name+'\\b').test(body))throw new Error('Semantics: leaked to default/other entry: '+label+'/'+name);
}
const semanticImports={
 'src/semantics.ts':['./semanticTree.js','./semanticList.js','./semanticList.js','./semanticTypes.js'],
 'dist/semantics.js':['./semanticTree.js','./semanticList.js'],
 'dist/semantics.d.ts':['./semanticTree.js','./semanticList.js','./semanticList.js','./semanticTypes.js'],
 'src/semanticList.ts':['@egret/runtime','./semanticTypes.js'],
 'dist/semanticList.js':['@egret/runtime'],
 'dist/semanticList.d.ts':['./semanticTypes.js'],
 'src/semanticTree.ts':['@egret/runtime','@egret/runtime','./semanticTypes.js'],
 'dist/semanticTree.js':['@egret/runtime'],
 'dist/semanticTree.d.ts':['@egret/runtime','./semanticTypes.js'],
 'src/semanticTypes.ts':[],
 'dist/semanticTypes.js':[],
 'dist/semanticTypes.d.ts':[],
 'web/semantics.ts':['./BrowserSemantics.js','./BrowserSemantics.js'],
 'dist/web/semantics.js':['./BrowserSemantics.js'],
 'dist/web/semantics.d.ts':['./BrowserSemantics.js','./BrowserSemantics.js'],
 'web/BrowserSemantics.ts':['@egret/runtime','./screenControlReportState.js','@egret/engine/ui/semantics'],
 'dist/web/BrowserSemantics.js':['@egret/runtime','./screenControlReportState.js'],
 'dist/web/BrowserSemantics.d.ts':['@egret/engine/ui/semantics'],
 'web/screenControlReportState.ts':[],
 'dist/web/screenControlReportState.js':[],
 'dist/web/screenControlReportState.d.ts':[],
};
for(const [file,expected] of Object.entries(semanticImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Semantics: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Semantics: acquired automatic host work: '+file);
}
 // World3D's screen report observes only native geometry and the browser projection's private read-only registry.
 // It owns a tool-only receipt interval; the ordinary game and semantics runtime keep their no-timer rule above.
const overlayReporterImports={
 'web/world3d/overlayScreenReport.ts':['../game.js','../screen.js','../screenControlReportState.js','../screenControlGeometry.js','../screenControlGeometry.js'],
 'dist/web/world3d/overlayScreenReport.js':['../screenControlReportState.js','../screenControlGeometry.js'],
 'dist/web/world3d/overlayScreenReport.d.ts':['../game.js'],
 'web/screenControlGeometry.ts':['@egret/runtime','#egret-pointer-input','@egret/runtime','./game.js','./screen.js','./screenControlReportState.js','./screenClipGeometry.js','./screenClipGeometry.js'],
 'dist/web/screenControlGeometry.js':['@egret/runtime','#egret-pointer-input','./screenClipGeometry.js'],
 'dist/web/screenControlGeometry.d.ts':['@egret/runtime','./game.js','./screen.js','./screenControlReportState.js'],
 'web/screenClipGeometry.ts':['@egret/runtime','./screen.js'],
 'dist/web/screenClipGeometry.js':[],
 'dist/web/screenClipGeometry.d.ts':['@egret/runtime','./screen.js']
};
for(const [file,expected] of Object.entries(overlayReporterImports)){
 const body=uiRead('packages/engine/'+file),observed=uiGraphEdges(body).map(([,target])=>target);
 if(!mouseSame(observed,expected)||/\bimport\s*\(/.test(body))throw new Error('Overlay screen reporter: exact graph mismatch: '+file);
 if(/\b(?:setTimeout|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))throw new Error('Overlay screen reporter: acquired automatic host work: '+file);
}
const semanticAllowed={
 'src/internal/uiControlReportState.js':['src/pointerInput.ts','src/ui/controls.ts','src/ui/rangeControl.ts','src/ui/scrollControl.ts','src/ui/index.ts'],
 'dist/internal/uiControlReportState.js':['dist/pointerInput.js','dist/pointerInput.d.ts','dist/ui/controls.js','dist/ui/rangeControl.js','dist/ui/scrollControl.js','dist/ui/index.js','dist/ui/index.d.ts'],
 'web/world3d/overlayScreenReport.js':['web/world3d/overlay3D.ts'],
 'dist/web/world3d/overlayScreenReport.js':['dist/web/world3d/overlay3D.js'],
 'src/semanticTree.js':['src/semantics.ts'],'dist/semanticTree.js':['dist/semantics.js','dist/semantics.d.ts'],
 'src/semanticList.js':['src/semantics.ts'],'dist/semanticList.js':['dist/semantics.js','dist/semantics.d.ts'],
 'web/BrowserSemantics.js':['web/semantics.ts'],'dist/web/BrowserSemantics.js':['dist/web/semantics.js','dist/web/semantics.d.ts'],
 'web/screenControlReportState.js':['web/BrowserSemantics.ts','web/world3d/overlayScreenReport.ts','web/screenControlGeometry.ts','web/BrowserPlay.ts'],
 'dist/web/screenControlReportState.js':['dist/web/BrowserSemantics.js','dist/web/world3d/overlayScreenReport.js','dist/web/screenControlGeometry.d.ts','dist/web/BrowserPlay.js'],
 'web/screenControlGeometry.js':['web/BrowserPlay.ts','web/world3d/overlayScreenReport.ts'],
 'dist/web/screenControlGeometry.js':['dist/web/BrowserPlay.js','dist/web/world3d/overlayScreenReport.js'],
 'web/screenClipGeometry.js':['web/screenControlGeometry.ts','web/playView.ts'],
 'dist/web/screenClipGeometry.js':['dist/web/screenControlGeometry.js','dist/web/playView.js']
};
for(const file of [...files(path.join(root,'packages/engine/src')),...files(path.join(root,'packages/engine/web')),...files(path.join(root,'packages/engine/rendering')),...files(path.join(root,'packages/engine/dist'))]){
 if(!/\.(?:ts|js)$/.test(file))continue;const relative=path.relative(path.join(root,'packages/engine'),file).split(path.sep).join('/');
 for(const [,target] of uiGraphEdges(uiRead('packages/engine/'+relative)))if(target.startsWith('.')){
  const resolved=path.relative(path.join(root,'packages/engine'),path.resolve(path.dirname(file),target)).split(path.sep).join('/');
  if(Object.hasOwn(semanticAllowed,resolved)&&!semanticAllowed[resolved].includes(relative))throw new Error('Semantics: implementation module imported outside its entry: '+relative);
 }
}
// Keyboard admission reads the display tree through getters captured at load; tests/keyboard-input.test.mjs
// replaces the public accessors after loading and checks that admission neither reads nor needs them.
// Exact public values remain separate from default UI, Canvas and Engine entries.
for(const [entry,names] of [['@egret/runtime/ui/editing',['createTextEditState']],['@egret/engine/ui/editing',['createUiTextEditor']],['@egret/engine/web/editing',['createBrowserEditorFontProvider','createBrowserTextEditor']]])
 if(!uiSame(Object.keys(await import(entry)),names))throw new Error('M3.3: native editing public values differ: '+entry);
for(const [label,values,stem]of [...textEntries,['engine/ui',await import('@egret/engine/ui'),'packages/engine/dist/ui/index']])
 for(const name of ['createTextEditState','createUiTextEditor','createBrowserEditorFontProvider','createBrowserTextEditor','bindTextEditorHost','requireEditorEngine','registerUiRoot','requireUiRoot'])
  if(name in values||new RegExp('\\b'+name+'\\b').test(uiRead(stem+'.d.ts')))throw new Error('M3.3: editing leaked outside optional entry: '+label+'/'+name);
// Engine layers, checked last so that every named rule above refuses first. By relative path, the
// DOM-free core (src) imports only the core, the DOM-free rendering composite only itself, and the
// browser layer (web) itself and rendering; web reaches the core only through package entries. The
// emitted dist tree keeps the same layers. Modules load each other lazily only where listed, and the
// emitted static value imports form no cycle.
const engineRoot = path.join(root, 'packages/engine');
const engineLayerOf = relative => {
  const [top, next] = relative.split('/');
  if (top === 'dist') return next === 'web' ? 'dist/web' : next === 'rendering' ? 'dist/rendering' : 'dist/core';
  return { src: 'core', web: 'web', rendering: 'rendering' }[top];
};
const engineLayerTargets = {
  core: ['core'], web: ['web', 'rendering'], rendering: ['rendering'],
  'dist/core': ['dist/core'], 'dist/web': ['dist/web', 'dist/rendering'], 'dist/rendering': ['dist/rendering']
};
// Each lazily loaded module, by the file that loads it. Type-position import() in sources and
// declarations is listed too, because it names a module the same way.
const engineLazyImports = new Set([
  ...['web/BrowserGame.ts', 'dist/web/BrowserGame.js'].flatMap(file =>
    ['./webgpu.js', './webgl2.js', './hover.js', './text.js', './browserGameParagraph.js', './browserGameGlyphFont.js'].map(target => file + ' -> ' + target)),
  'web/playView.ts -> ./playViewParagraph.js', 'dist/web/playView.js -> ./playViewParagraph.js',
  // Static baking is optional: importing the game or Play alone must not load geometric preparation.
  'web/staticGraphicsTexture.ts -> ../rendering/prepareSharedDraws2D.js',
  'dist/web/staticGraphicsTexture.js -> ../rendering/prepareSharedDraws2D.js',
  ...['web/world3d/app3D.ts', 'dist/web/world3d/app3D.js'].flatMap(file =>
    ['./WebGPURenderer3D.js', './WebGL2Renderer3D.js'].map(target => file + ' -> ' + target)),
  ...['rendering/world3d/Mesh3D.ts', 'dist/rendering/world3d/Mesh3D.d.ts'].map(file => file + ' -> ./Camera3D.js'),
  ...['rendering/world3d/Object3D.ts', 'dist/rendering/world3d/Object3D.d.ts'].flatMap(file =>
    ['./Texture3D.js', './Material3D.js'].map(target => file + ' -> ' + target)),
  'dist/displaySubtreeTicket.d.ts -> @egret/runtime'
]);
// The save store has a method named import; it is not a module load.
const engineImportMethods = new Set(['src/saveStore.ts', 'dist/saveStore.js', 'dist/saveStore.d.ts']);
const engineValueGraph = new Map();
for (const area of ['src', 'web', 'rendering', 'dist']) {
  for (const file of files(path.join(engineRoot, area))) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = path.relative(engineRoot, file).split(path.sep).join('/'), repository = repositoryPath(file);
    const layer = engineLayerOf(relative), code = sceneRead(repository), imports = layerImports(code);
    const calls = (code.match(/(?<![.\w$])import\s*\(/g) ?? []).length;
    if (calls !== imports.filter(entry => entry.dynamic).length && !engineImportMethods.has(relative))
      throw new Error('Engine layers: non-literal dynamic import: ' + repository);
    const targets = [];
    for (const { dynamic, target } of imports) {
      if (dynamic && !engineLazyImports.has(relative + ' -> ' + target))
        throw new Error('Engine layers: lazy import outside the reviewed list: ' + repository + ' -> ' + target);
      // Bare specifiers are the package scan's: it admits each package entry and alias only in named files.
      if (!target.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), target);
      const reached = engineLayerOf(path.relative(engineRoot, resolved).split(path.sep).join('/'));
      if (!resolved.startsWith(engineRoot + path.sep) || !engineLayerTargets[layer].includes(reached))
        throw new Error('Engine layers: import leaves its layer: ' + repository + ' ' + target);
      if (!dynamic) targets.push(repositoryPath(resolved));
    }
    if (relative.startsWith('dist/') && relative.endsWith('.js')) engineValueGraph.set(repository, targets);
  }
}
assertAcyclic(engineValueGraph, 'Engine layers');
console.log(`Boundary check PASS: four private workspace packages, actual exports resolution, ${inspected} source/build/declaration files, DOM-free core and exact DOM-only web subtree without Node imports/globals.`);
