// SPDX-License-Identifier: Apache-2.0
export type ExpressionDelta = Partial<Record<'x' | 'y' | 'rotate' | 'scaleX' | 'scaleY', number>>;
export type Expression = { attachments?: Record<string, string | null>; bones?: Record<string, ExpressionDelta> };
export type RigCommand =
  | { type: 'expression'; name: string; expression: Expression }
  | { type: 'removeExpression'; name: string }
  | { type: 'clip'; name: string; source?: string }
  | {
      type: 'retarget';
      sourceSlotId: string;
      sourceVersion: string;
      sourceClip: string;
      name: string;
      boneMap?: Record<string, string>;
    }
  | { type: 'vertex'; slot: string; attachment: string; vertex: number; offsets: { x: number; y: number }[] }
  | { type: 'add'; name: string; parent: string; x: number; y: number }
  | { type: 'rename'; bone: string; name: string }
  | { type: 'event'; clip: string; time: number; name: string }
  | { type: 'removeEvent'; clip: string; index: number }
  | { type: 'attachment'; slot: string; attachment: string }
  | { type: 'bind'; slot: string; attachment: string; child: string }
  | { type: 'weight'; slot: string; attachment: string; vertex: number; influence: number; weight: number };
export type Influence = { bone: number; weight: number; offset: number };
export function drivesArtwork(doc: unknown, bone: string, skin?: string): boolean;
export function weightedVertices(doc: unknown, slot: string, attachment: string): Influence[][];
export function editRig<T>(document: T, command: RigCommand): T;
