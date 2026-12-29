// SPDX-License-Identifier: Apache-2.0
/**
 * How the tool looks at a game while it runs: what goes into the page of each engine, and what is asked there. Whoever
 * opens a game, finds something in it or compares it knows no engine but goes by one of these.
 *
 * `before` runs ahead of the scripts of the page. `describe` gives the tree of what is shown, `covers` who keeps a press
 * from an object of it, `pressable` what hears a finger, `state` whether anything is drawn, `targets` and `center` serve
 * whoever wanders about, `ages` keeps how long each text has been there, `settings` tells the size of the stage and
 * `drawn` the pictures that are painted while the game runs. `place` says where a finger goes so that both games hear of
 * the same place, `isFine` asks for a clock with fractions, and `isTouched` for a finger in place of the mouse, under which
 * a button would look otherwise. A game that `isTurned` as a phone is, and not in a window made for that, draws as finely
 * whichever way round it is opened.
 */
import { centerOf, findTargets, stageState } from '../compare-page.mjs';
import { drawnPictures } from '../rewrite/drawn.mjs';
import { findPressable } from '../rewrite/explore-page.mjs';
import { describeGame, whatCovers, wholeUnits } from '../rewrite/game-page.mjs';
import { keepAges } from '../rewrite/moments.mjs';
import { describeStage, pageSettings } from '../rewrite/scene-page.mjs';
import {
  centerInCocos,
  cocosSettings,
  coversInCocos,
  describeCocos,
  findPressableInCocos,
  keepCocosAges,
  stateOfCocos,
  versionOfCocos,
  watchCocos
} from './cocos3/page.mjs';

/** A game of Egret 5. */
export const EGRET5 = {
  ...{ describe: describeStage, covers: whatCovers, state: stageState, pressable: findPressable, ages: keepAges },
  ...{ targets: findTargets, center: centerOf, settings: pageSettings, drawn: drawnPictures, names: [] }
};

/** A game that was written anew. */
export const EGRET7 = {
  ...{ describe: describeGame, covers: whatCovers, state: stageState, pressable: findPressable, ages: keepAges },
  ...{ targets: findTargets, center: centerOf, settings: pageSettings, drawn: drawnPictures, names: {} },
  place: wholeUnits
};

/** A game made with Cocos Creator 3.8. What the tour may press there comes of what its scene shows. */
export const COCOS3 = {
  ...{ describe: describeCocos, covers: coversInCocos, state: stateOfCocos, pressable: findPressableInCocos },
  ...{ ages: keepCocosAges, center: centerInCocos, version: versionOfCocos, names: {} },
  ...{ settings: cocosSettings, drawn: () => [], before: [watchCocos], isFine: true, isTouched: true }
};

/** A game that was written anew after one of Cocos, which hears of places with their fractions. */
export const AFTER_COCOS3 = { ...EGRET7, place: undefined, isFine: true, isTouched: true, isTurned: true };

/** How both games of a migration are looked at, by the kind of its original: `old`, and the `next` that is written after it. */
export const LOOKS = { egret5: { old: EGRET5, next: EGRET7 }, cocos3: { old: COCOS3, next: AFTER_COCOS3 } };
