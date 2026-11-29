// SPDX-License-Identifier: Apache-2.0
// Optional browser frame loop entry keeps the display's frame callback out of the default Engine graph.
export { createBrowserFrameLoop } from './platform/BrowserFrameLoop.js';
export type {
  BrowserFrameLoop,
  BrowserFrameLoopOptions,
  BrowserFrameLoopSnapshot,
  BrowserFrameTiming,
  BrowserFrameLoopState,
  FrameLoopEngine,
  FrameLoopHost
} from './platform/BrowserFrameLoop.js';
