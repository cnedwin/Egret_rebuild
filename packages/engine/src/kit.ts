// SPDX-License-Identifier: Apache-2.0
/** DOM-free parts a game builds on: named input actions, versioned saves, repeatable random numbers, sound cues, asset bundles and a table of words in each language. */
export { createInputActions, describeInputBinding } from './input/inputActions.js';
export type {
  InputActionDefinition,
  InputActionKind,
  InputActionMap,
  InputActions,
  InputBinding,
  InputBindingSlot,
  InputBindingsSave,
  InputVector
} from './input/inputActions.js';
export { createMemorySaveStorage, createSaveStore } from './kit/saveStore.js';
export type { SaveProblem, SaveProblemKind, SaveStorage, SaveStore, SaveStoreOptions } from './kit/saveStore.js';
export { shapeOf } from './kit/saveShape.js';
export type { SaveRule, SaveShape } from './kit/saveShape.js';
export { createRandom, hashSeed } from './kit/random.js';
export type { Random, RandomState } from './kit/random.js';
export { createAudioCues, encodeWav } from './audio/audioCues.js';
export type { AudioCueDefinition, AudioCuePlayOptions, AudioCues, AudioCuesOptions } from './audio/audioCues.js';
export {
  ASSET_BUNDLE_HEADER_BYTES,
  assetBundleCheck,
  planAssetBundleRanges,
  readAssetBundleHeader,
  readAssetBundleIndex,
  sliceAssetBundle,
  writeAssetBundle
} from './assets/assetBundle.js';
export type { AssetBundleEntry, AssetBundleIndex, AssetBundleInput } from './assets/assetBundle.js';
export { QUALITY_TIERS, pickQualityFiles, pickQualityVariant, runHeadless } from './kit/gameRun.js';
export type { HeadlessGame, HeadlessRunOptions, HeadlessRunResult, QualityTier } from './kit/gameRun.js';
export { createTextTable, pickLanguage } from './kit/textTable.js';
export type { TextTable, TextTableOptions, TextTableWords } from './kit/textTable.js';
export { createPreparationQueue } from './kit/preparationQueue.js';
export type {
  PreparationTask,
  PreparationQueue,
  PreparationOptions,
  PreparationResult,
  PreparationState,
  PreparationTicket,
  PreparationStatus
} from './kit/preparationQueue.js';
export { createFrameStallMonitor } from './kit/frameStalls.js';
export type {
  FrameStallOptions,
  FrameStallMonitor,
  FrameStallReport,
  FrameStallSample,
  FrameStallStage
} from './kit/frameStalls.js';
export { createPreparationWorkers } from './kit/preparationWorkers.js';
export type {
  PreparationWorkers,
  PreparationWorker,
  PreparationWorkersOptions,
  PreparationWorkerRunOptions
} from './kit/preparationWorkers.js';
export type { PreparationHint, PreparationBatch } from './kit/preparationQueue.js';
