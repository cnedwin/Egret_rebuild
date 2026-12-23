// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject, EventType, Scope } from '@egret/runtime';
import type { PointerCancelReason, PointerContact, PointerEventKind, PointerRouter } from '@egret/runtime/input';
import type { Engine } from '../core/Engine.js';
export type {
  PointerCancelReason,
  PointerContact,
  PointerEventKind,
  PointerSample,
  PointerSession,
  PointerType,
  PointerUpdate,
  PointerRouterState
} from '@egret/runtime/input';

/** A pointer contact and the target it went to, and why it was cancelled. */
export interface PointerNotification {
  readonly kind: PointerEventKind;
  readonly contact: PointerContact;
  readonly target: DisplayObject | undefined;
  readonly reason?: PointerCancelReason;
  /** Present on a terminal `end`: whether the event was actually dispatched to a target path. */
  readonly delivered?: boolean;
}
/** Pointer input to make: its engine and scope, the surface's size, its limits, and what is called. */
export interface PointerInputOptions {
  readonly engine: Engine;
  readonly scope: Scope;
  readonly width: number;
  readonly height: number;
  /**
   * For a stage whose size changes, as one fitted with `planScreen` does when the screen turns: its size now. A host
   * that maps the page to the stage reads it for each event; `width` and `height` unless given.
   */
  readonly size?: () => { readonly width: number; readonly height: number };
  readonly maxNodes?: number;
  readonly capacity?: number;
  readonly onContact?: (notification: PointerNotification) => void;
}
/** The event types pointer input dispatches: begin, move, end, cancel and tap. */
export interface PointerInputEvents {
  readonly begin: EventType<PointerContact>;
  readonly move: EventType<PointerContact>;
  readonly end: EventType<PointerContact>;
  readonly cancel: EventType<PointerContact & { readonly reason: PointerCancelReason }>;
  /** After an `end` on the target its contact began on, no more than 12 stage units from where it began. */
  readonly tap: EventType<PointerContact>;
}
/** Scope-owned input for an explicitly supplied logical host stream. */
export interface PointerInput extends PointerRouter<DisplayObject> {
  readonly events: PointerInputEvents;
  /**
   * Terminal and contact observations after creation, without adding a host input path. A listener that throws ends
   * nothing: the page is told with `reportError`, and the other listeners and the input go on.
   */
  observe(listener: (notification: PointerNotification) => void): () => void;
}
