// SPDX-License-Identifier: Apache-2.0
// Browser adapts the shared view owner to existing text fields and dialog helpers.
import type { PlayGame } from './BrowserPlay.js';
import type { UiSemantics } from '@egret/engine/ui/semantics';
import { gameViewRuntime } from '@egret/engine/ui';
import type { GameViewHost } from '@egret/engine/ui/view-session';
import { createBrowserTextInput } from '../text/BrowserTextInput.js';
import { createPlayDialogs } from './playDialogs.js';
export type { PlayView, PlayViewBinding, PlayViewEditOptions, PlayViewOptions } from '@egret/engine/ui/view-session';
export type {
  PlayConfirmOptions,
  PlayHint,
  PlayHints,
  PlayLoadingOptions,
  PlaySelectChoice,
  PlaySelectOptions
} from './playDialogs.js';

export function createPlayViews(
  game: PlayGame,
  hooks: {
    readonly failed: (cause: unknown) => void;
    readonly semantics: () => UiSemantics | undefined;
    readonly uiScale?: () => number;
  }
) {
  const host: GameViewHost = {
    get engine() {
      return game.engine;
    },
    get ui() {
      return game.ui;
    },
    get screen() {
      return game.screen;
    },
    get safe() {
      return game.safe;
    },
    get orientation() {
      return game.orientation;
    },
    get paused() {
      return game.paused;
    },
    get surface() {
      return game.browser;
    },
    sprite: (draw, layer) => game.sprite(draw, layer),
    remove: node => game.remove(node),
    text: (text, options) => game.text(text, options),
    image: (url, options) => game.image(url, options),
    onTap: (node, callback, options) => game.onTap(node, callback, options)
  };
  let dialogs!: ReturnType<typeof createPlayDialogs>;
  const session = gameViewRuntime.createPlayViewSession(host, {
    ...hooks,
    createEditor: (width, height, onError) =>
      createBrowserTextInput({ canvas: game.canvas, logicalWidth: width, logicalHeight: height, zIndex: 30, onError }),
    paragraphModule: () => import('./playViewParagraph.js'),
    createDialogs: context => (dialogs = createPlayDialogs({ game, ...context }))
  });
  return {
    view: session.view,
    confirm: dialogs.confirm,
    select: dialogs.select,
    hints: dialogs.hints,
    loading: dialogs.loading,
    get editing() {
      return session.editing;
    },
    get asking() {
      return session.asking;
    },
    get modalActive() {
      return session.modalActive;
    },
    keyDown: session.keyDown,
    padButtons: session.padButtons,
    wheel: session.wheel,
    tick: session.tick,
    arrange: session.arrange,
    reset: session.reset
  };
}
