// SPDX-License-Identifier: Apache-2.0
// Optional entry for a game in a page: one call that puts together what the Host, loop and input entries make, and a
// panel of what a frame takes.
export { createBrowserGame } from './game/BrowserGame.js';
export type { StaticGraphicsTextureOptions } from './shared/staticGraphicsTexture.js';
export type {
  BrowserGame,
  BrowserGameAtlasLabel,
  BrowserGameBackend,
  BrowserGameFit,
  BrowserGameFrameUsage,
  BrowserGameFrameTiming,
  BrowserGameLabel,
  BrowserGameLabelCreateOptions,
  BrowserGameLabelOptions,
  BrowserGameOptions,
  BrowserGameRenderMode,
  BrowserGameStartupTiming,
  BrowserGameWarning
} from './game/BrowserGame.js';
export type {
  BrowserGameParagraphLabel,
  BrowserGameParagraphLabelCreateOptions,
  BrowserGameParagraphLabelOptions
} from './game/browserGameParagraph.js';
export type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from './game/browserGameGlyphFont.js';
export { reportMemoryPressure } from './shared/memoryPressure.js';
export type { MemoryPressureLevel } from './shared/memoryPressure.js';
export type { SharedTextureStatus } from './shared/sharedDeviceSession.js';
export { createBrowserStatsPanel } from './game/BrowserStatsPanel.js';
export type {
  BrowserStatsPanel,
  BrowserStatsPanelOptions,
  BrowserStatsSample,
  BrowserStatsSnapshot
} from './game/BrowserStatsPanel.js';
