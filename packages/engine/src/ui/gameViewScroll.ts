// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject, Sprite } from '@egret/runtime';
import { hitTestStage } from '../internal/stageQueries.js';
import { createScrollControl } from './scrollControl.js';
import { GLIDE_DEFAULTS, createReleaseSamples, glideTravel, runGlide } from './scrollMomentum.js';
import type { ReleaseSamples } from './scrollMomentum.js';
import type { GameViewHost as PlayGame } from './gameViewHost.js';
import type { ViewRect } from './gameView.js';

type PointerInput = NonNullable<PlayGame['surface']['pointer']>;
type PointerNotification = Parameters<Parameters<PointerInput['observe']>[0]>[0];
type PointerContact = PointerNotification['contact'];
type PointerSession = PointerContact['session'];

/** The scroll position of a named viewport, in its own logical units. */
export interface PlayViewScroll {
  readonly offset: number;
  readonly maximum: number;
  scrollTo(offset: number): boolean;
  scrollBy(delta: number): boolean;
  page(direction: -1 | 1): boolean;
}

export interface PlayScrollViewport extends PlayViewScroll {
  readonly content: Sprite;
  readonly viewport: Sprite;
  readonly captureTarget: Sprite;
  enabled(): boolean;
  layout(width: number, height: number, contentHeight: number): void;
  reveal(node: Sprite, bounds: ViewRect): void;
  dispose(): void;
}

interface Pan {
  readonly panel: PlayScrollViewport;
  readonly localX: number;
  readonly localY: number;
  readonly offset: number;
  dragging: boolean;
  /** Where the touch has been along the viewport's y axis, for the speed of its release. */
  readonly samples: ReleaseSamples;
}
/** A viewport gliding after a pan: the call that stops it, and its speed now in units per second of game time. */
interface Glide {
  readonly stop: () => void;
  speed: number;
}

const PAN_SLOP = 12;

/**
 * Owns one touch stream for the viewports in a game. Nested viewports claim the nearest eligible ancestor. A released
 * pan glides on the game's Engine clock as a scroll control's does, with its default momentum.
 */
export function createPlayViewScrolls(game: PlayGame) {
  const panels = new Map<DisplayObject, PlayScrollViewport>();
  const hands = new Map<PointerSession, Pan>();
  const glides = new Map<PlayScrollViewport, Glide>();
  const movers = new Map<PlayScrollViewport, (offset: number) => void>();
  const pointer = game.surface.pointer;
  let unsubscribe: (() => void) | undefined;

  const stopGlide = (panel: PlayScrollViewport): void => {
    const glide = glides.get(panel);
    if (glide === undefined) return;
    glides.delete(panel);
    glide.stop();
  };
  /** Glides `panel` on at `speed` units a second, until it lands, meets an end, or something else scrolls it. */
  const startGlide = (panel: PlayScrollViewport, speed: number, move: (offset: number) => void): void => {
    const velocity = Math.max(-GLIDE_DEFAULTS.maxSpeed, Math.min(GLIDE_DEFAULTS.maxSpeed, speed));
    if (velocity === 0 || Math.abs(velocity) < GLIDE_DEFAULTS.minSpeed) return;
    if (velocity > 0 ? panel.offset >= panel.maximum : panel.offset <= 0) return;
    const from = panel.offset;
    let glide: Glide | undefined;
    const stop = runGlide(game.engine, seconds => {
      if (glide === undefined || glides.get(panel) !== glide) return;
      const travel = glideTravel(velocity, GLIDE_DEFAULTS.timeConstant, seconds);
      const requested = from + travel.distance;
      const done = travel.settled || requested <= 0 || requested >= panel.maximum || !panel.enabled();
      glide.speed = done ? 0 : travel.speed;
      let moved = false;
      try {
        move(requested);
        moved = true;
      } finally {
        if (done || !moved) stopGlide(panel);
      }
    });
    if (stop === undefined) return;
    glide = { stop, speed: velocity };
    glides.set(panel, glide);
  };

  const closest = (target: DisplayObject | undefined): PlayScrollViewport | undefined => {
    for (let node = target; node !== undefined; node = node.parent) {
      const panel = panels.get(node);
      if (panel !== undefined && panel.enabled() && panel.maximum > 0) return panel;
    }
    return undefined;
  };
  const localPoint = (panel: PlayScrollViewport, contact: PointerContact) =>
    panel.viewport.globalToLocal(contact.globalX, contact.globalY);
  const observe = ({ kind, contact, target }: PointerNotification): void => {
    const { session } = contact;
    if (session.pointerType !== 'touch') return;
    if (kind === 'begin') {
      // A touch on a gliding viewport, or on anything inside one, catches it where it is. One that catches a glide
      // still moving visibly ends on an empty target, so it taps nothing under it.
      for (let node = target; node !== undefined && glides.size > 0; node = node.parent) {
        const caught = panels.get(node);
        const glide = caught === undefined ? undefined : glides.get(caught);
        if (glide === undefined) continue;
        stopGlide(caught!);
        if (Math.abs(glide.speed) >= GLIDE_DEFAULTS.minSpeed) pointer?.capture(session, caught!.captureTarget);
      }
      const panel = closest(target);
      if (panel !== undefined && ![...hands.values()].some(hand => hand.panel === panel)) {
        const local = localPoint(panel, contact);
        const samples = createReleaseSamples();
        samples.add(contact.timestamp, local.y);
        hands.set(session, { panel, localX: local.x, localY: local.y, offset: panel.offset, dragging: false, samples });
      }
      return;
    }
    const hand = hands.get(session);
    if (hand === undefined) return;
    const { panel } = hand;
    if (kind !== 'move' || !panel.enabled()) {
      hands.delete(session);
      // A lifted pan glides on; the content moves against the finger, so its speed is the finger's, turned round.
      if (kind === 'end' && hand.dragging && panel.enabled()) {
        const local = localPoint(panel, contact);
        hand.samples.add(contact.timestamp, local.y);
        const move = movers.get(panel);
        if (move !== undefined) startGlide(panel, -hand.samples.speed(), move);
      }
      return;
    }
    // The viewport's axes may differ from the stage axes after rotation or scaling.
    const local = localPoint(panel, contact);
    hand.samples.add(contact.timestamp, local.y);
    if (!hand.dragging) {
      const dx = local.x - hand.localX,
        dy = local.y - hand.localY;
      if (Math.abs(dy) <= PAN_SLOP || Math.abs(dx) > Math.abs(dy)) return;
      // Once a pan wins, end it on an empty target so a return to the starting point cannot press a button.
      if (!pointer?.capture(session, panel.captureTarget)) {
        hands.delete(session);
        return;
      }
      hand.dragging = true;
    }
    panel.scrollTo(hand.offset + hand.localY - local.y);
  };

  const create = (viewport: Sprite, offset: number, enabled: () => boolean): PlayScrollViewport => {
    const content = game.sprite(undefined, viewport);
    const captureTarget = game.sprite(undefined, viewport);
    viewport.touchEnabled = true;
    captureTarget.touchEnabled = true;
    const control = createScrollControl({
      viewportLength: 1,
      contentLength: offset + 1,
      offset,
      onScroll: value => {
        content.y = -value;
      }
    });
    content.y = -control.offset;
    const panel: PlayScrollViewport = {
      content,
      viewport,
      captureTarget,
      enabled,
      get offset() {
        return control.offset;
      },
      get maximum() {
        return control.maximum;
      },
      // A game that scrolls the viewport itself, by the wheel or by revealing a part, takes a glide over.
      scrollTo(value) {
        stopGlide(panel);
        return control.scrollTo(value);
      },
      scrollBy(delta) {
        stopGlide(panel);
        return control.scrollBy(delta);
      },
      page(direction) {
        stopGlide(panel);
        return control.page(direction);
      },
      layout(width, height, contentHeight) {
        const current = viewport.clipRect;
        if (
          current === undefined ||
          current.x !== 0 ||
          current.y !== 0 ||
          current.width !== width ||
          current.height !== height
        )
          viewport.clipRect = { x: 0, y: 0, width, height };
        control.setLengths(Math.max(height, Number.MIN_VALUE), height === 0 ? 0 : contentHeight);
      },
      reveal(node, bounds) {
        const clip = viewport.clipRect!;
        if (clip.height <= 0) return;
        const ys = [
          [bounds.x, bounds.y],
          [bounds.x + bounds.width, bounds.y],
          [bounds.x, bounds.y + bounds.height],
          [bounds.x + bounds.width, bounds.y + bounds.height]
        ].map(([x, y]) => {
          const global = node.localToGlobal(x, y);
          return viewport.globalToLocal(global.x, global.y).y;
        });
        const top = Math.min(...ys),
          bottom = Math.max(...ys);
        const delta = top < 0 || bottom - top > clip.height ? top : Math.max(0, bottom - clip.height);
        if (delta !== 0) {
          stopGlide(panel);
          control.scrollBy(delta);
        }
      },
      dispose() {
        panels.delete(viewport);
        movers.delete(panel);
        for (const [session, hand] of hands) if (hand.panel === panel) hands.delete(session);
        stopGlide(panel);
        control.dispose();
        if (panels.size === 0) {
          unsubscribe?.();
          unsubscribe = undefined;
        }
      }
    };
    panels.set(viewport, panel);
    // The glide moves the offset itself: the panel's own calls would stop it.
    movers.set(panel, value => {
      control.scrollTo(value);
    });
    unsubscribe ??= pointer?.observe(observe);
    return panel;
  };
  return {
    create,
    wheel(x: number, y: number, delta: number, mode: number) {
      if (panels.size === 0 || mode < 0 || mode > 2) return false;
      // Route the Play canvas's existing wheel input. A consumer's own hover adapter
      // remains independent, and an inner viewport at its edge leaves the wheel to its parent.
      for (let node = hitTestStage(game.engine.stage, x, y); node !== undefined; node = node.parent) {
        const panel = panels.get(node);
        if (!panel?.enabled()) continue;
        const units = mode === 0 ? 1 : mode === 1 ? 40 : panel.viewport.clipRect!.height;
        if (panel.scrollBy(delta * units)) return true;
      }
      return false;
    }
  };
}
