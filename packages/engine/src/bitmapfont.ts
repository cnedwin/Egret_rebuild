// SPDX-License-Identifier: Apache-2.0
/** Optional bitmap fonts: BMFont and Egret fonts read, text laid out in them, and drawn as one mesh for each page. */
export { parseBitmapFont } from './text/bitmapFontParse.js';
export { createBitmapText, layoutBitmapText } from './text/bitmapText.js';
export type {
  BitmapFont,
  BitmapGlyph,
  BitmapText,
  BitmapTextGlyph,
  BitmapTextLayout,
  BitmapTextLayoutOptions,
  BitmapTextLine,
  BitmapTextOptions
} from './text/bitmapFontTypes.js';
