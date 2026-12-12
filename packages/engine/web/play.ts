// SPDX-License-Identifier: Apache-2.0
// Optional entry for a whole small game from one call: the canvas, the loop, keys and a pointer to ask each frame,
// sound effects made in code, overlap tests, timers, text, tweens, the small effects of a hit, and bars, notices,
// boxes of words and menus.
export { play, PlayText } from './play/BrowserPlay.js';
export type { ScreenPin } from './screen.js';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from './play/playActivation.js';
export type {
  PlayBurstOptions,
  PlayButton,
  PlayButtonOptions,
  PlayGame,
  PlayImageOptions,
  PlayKeys,
  PlayMusic,
  PlayMotion,
  PlayOptions,
  PlayPin,
  PlayPinOptions,
  PlayUiScale,
  PlayPointer,
  PlayPointerLockOptions,
  PlayPointerLockResult,
  PlaySfx,
  PlayTextOptions,
  PlayTiles,
  PlayTilesOptions
} from './play/BrowserPlay.js';
export { PlayBar, verticalPlayWords, wrapPlayWords } from './play/playWidgets.js';
export type {
  PlayBarOptions,
  PlayMenuOptions,
  PlaySayOptions,
  PlayToastOptions,
  PlayToastPlacement,
  PlayToastHandle
} from './play/playWidgets.js';
export { SFX_PRESETS, isSfxRecipe, synthesizeSfx } from './play/playSfx.js';
export { MUSIC_MOODS, MUSIC_PARTS, composeMusic, musicMix } from './play/playMusic.js';
export type { MusicMood, MusicOptions, MusicPart, MusicPiece } from './play/playMusic.js';
export type { PlayFloatingStickOptions, PlayStickOptions, PlayTouchButtonOptions } from './play/playTouch.js';
export { createPlayTouchPad, replayPlayTouchTrace } from './play/playTouchPad.js';
export type {
  PlayTouchFrame,
  PlayTouchPad,
  PlayTouchPadOptions,
  PlayTouchRole,
  PlayTouchStep,
  PlayTouchTrace
} from './play/playTouchPad.js';
export type { SfxRecipe, SfxTone, SfxWave } from './play/playSfx.js';

export type { PlayViewEditOptions, PlaySelectChoice, PlaySelectOptions } from './play/playView.js';
