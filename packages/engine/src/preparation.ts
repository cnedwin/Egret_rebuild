// SPDX-License-Identifier: Apache-2.0
/** Opt in to preparation and frame diagnostics without loading them in ordinary Play games. */
export { createPreparationQueue } from './kit/preparationQueue.js';
export type {
  PreparationTask,
  PreparationQueue,
  PreparationOptions,
  PreparationResult,
  PreparationState,
  PreparationTicket,
  PreparationStatus,
  PreparationHint,
  PreparationBatch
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
