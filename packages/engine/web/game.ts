// SPDX-License-Identifier: Apache-2.0
// Optional entry for a game in a page: one call that puts together what the Host, loop and input entries make, and a
// panel of what a frame takes.
export { createBrowserGame } from './BrowserGame.js';
export type { StaticGraphicsTextureOptions } from './staticGraphicsTexture.js';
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
} from './BrowserGame.js';
export type {
  BrowserGameParagraphLabel,
  BrowserGameParagraphLabelCreateOptions,
  BrowserGameParagraphLabelOptions
} from './browserGameParagraph.js';
export type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from './browserGameGlyphFont.js';
export { createBrowserStatsPanel } from './BrowserStatsPanel.js';
export type {
  BrowserStatsPanel,
  BrowserStatsPanelOptions,
  BrowserStatsSample,
  BrowserStatsSnapshot
} from './BrowserStatsPanel.js';
