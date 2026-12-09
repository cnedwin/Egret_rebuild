// SPDX-License-Identifier: Apache-2.0
import type { Rectangle2D } from '@egret/contracts';
import type { SequenceSample } from '@egret/runtime';

/** Immutable authored marker; its input index breaks equal-time ties. */
export interface SequenceMarker {
  readonly id: string;
  readonly timeSeconds: number;
}
/** How a sequence controller plays: how many times, how fast, which markers it reports and where. */
export interface SequenceControllerOptions {
  readonly profile: 'egret.sequence-control/1';
  readonly totalPlays?: number | 'infinite';
  readonly rate?: number;
  readonly markers?: readonly SequenceMarker[];
  readonly onEvent?: (event: SequenceControllerEvent) => undefined;
  /**
   * The part of the clip to play. `start` is a frame index, from the moment that frame begins, or the id of one of
   * `markers`; `end` is a frame index, taking in the whole of that frame, or a marker id. Each play runs from `start`
   * to `end`, plays loop inside the part, and only the markers inside it are told. Defaults to the whole clip.
   */
  readonly range?: { readonly start?: number | string; readonly end?: number | string };
  /**
   * Culling, off unless given: a view from `createSequenceCullView`, which many controllers may share. While the
   * bitmap cannot be seen in it, a clock tick moves the controller's time on, tells its markers and its completion as
   * ever, and leaves the bitmap's frame as it was. The frame of the place it has reached is shown at the first tick
   * that finds the bitmap in view again, at completion, and by a command such as a seek or a pause.
   */
  readonly cull?: SequenceCullView;
}
declare const cullViewBrand: unique symbol;
/**
 * The view sequence controllers judge whether their bitmap can be seen against: a rectangle of the stage in stage
 * units and a margin that widens it on every side. The bitmap cannot be seen when it or a container above it has
 * `visible` false, when it is not on a Stage, or when its bounds, carried to the stage, miss the widened view.
 */
export interface SequenceCullView {
  readonly [cullViewBrand]: true;
  /** The rectangle, or undefined while the view culls nothing. */
  readonly view: Rectangle2D | undefined;
  readonly margin: number;
  /** Sets the rectangle and margin, as after a resize, or culls nothing with undefined; from each controller's next tick. */
  set(view?: Rectangle2D, margin?: number): void;
}
/** Whether a sequence controller is idle, running, paused, completed, stopped or faulted. */
export type SequenceControllerState = 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'faulted';
/** What caused a controller event: starting, the clock, a seek or a control call. */
export type SequenceEventSource = 'start' | 'clock' | 'seek' | 'control';
/** An event a sequence controller reports: a marker it passed, or the end of its plays. */
export type SequenceControllerEvent =
  | Readonly<{
      kind: 'marker';
      id: string;
      markerIndex: number;
      playIndex: number;
      timelineSeconds: number;
      positionSeconds: number;
      clockTickId: number;
      sequence: number;
      source: SequenceEventSource;
    }>
  | Readonly<{
      kind: 'complete';
      totalPlays: number;
      timelineSeconds: number;
      clockTickId: number;
      sequence: number;
      source: SequenceEventSource;
    }>;
/** Where to seek to, and whether the events passed over are reported. */
export interface SequenceSeekRequest {
  readonly timeSeconds: number;
  readonly replayEvents?: boolean;
}
/** Where a sequence controller is: its state, its time and position, and its last sample and issue. */
export interface SequenceControllerStatus {
  readonly state: SequenceControllerState;
  readonly isDisposed: boolean;
  readonly elapsedSeconds: number;
  readonly positionSeconds: number;
  readonly playIndex: number;
  readonly rate: number;
  readonly totalPlays: number | 'infinite';
  /** The sample the bitmap shows: while culled, the last one applied. */
  readonly lastSample: SequenceSample | undefined;
  readonly pendingCommands: number;
  readonly committedEventCount: number;
  readonly lastIssue: Readonly<{ code: string; clockTickId: number }> | undefined;
  /** Whether the last clock tick left the bitmap's frame as it was because the bitmap could not be seen. */
  readonly culled: boolean;
}
declare const controllerBrand: unique symbol;
/** Receiver-checked owned handle; time is driven only by its genuine Engine. */
export interface SequenceController {
  readonly [controllerBrand]: true;
  readonly profile: 'egret.sequence-control/1';
  start(): void;
  pause(): void;
  resume(): void;
  setRate(rate: number): void;
  seek(request: SequenceSeekRequest): void;
  stop(): void;
  dispose(): void;
  getStatus(): SequenceControllerStatus;
}
