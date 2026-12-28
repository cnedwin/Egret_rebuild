/**
 * The interface of the game: its pictures by the names of their slots, the borders of those that stretch, and its bitmap
 * fonts. It is made once and kept, so that a change of screen loads nothing again.
 */
import * as engine from '@egret/2d';
import type { PlayGame, SkinUi } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { FONTS } from '../data/fonts.ts';
import { SLICES } from '../data/pictures.ts';
import { loadPatiently } from '../kit/files.ts';
import { watchFrames } from '../kit/frames.ts';
import { moveWithScreen, throwLater } from '../kit/motion.ts';
import { THEME } from '../skins/theme.ts';
import { letWingEdit } from './editable.ts';

/** Egret 7.5.0 is the first engine with these interfaces. Wing shows its own engine until it has fetched that one. */
export const engineIsReady = 'createSkinUi' in engine;

let made: SkinUi | undefined;

export function openUi(game: PlayGame, wing: WingContext): SkinUi {
  if (made !== undefined) return made;
  made = engine.createSkinUi(game, {
    picture: name => wing.asset(name) ?? undefined,
    slices: SLICES,
    fonts: FONTS,
    skins: THEME,
    onView: (view, parts) => letWingEdit(wing, view, parts),
    // An error in what a button or a list calls does not stop the game, as with Egret 5.
    onError: throwLater
  });
  loadPatiently(made);
  moveWithScreen(made);
  watchFrames(game);
  return made;
}
/** The interface, wherever it is needed after the game has begun. */
export function theUi(): SkinUi {
  if (made === undefined) throw new Error('The interface is asked for before the game has begun.');
  return made;
}
