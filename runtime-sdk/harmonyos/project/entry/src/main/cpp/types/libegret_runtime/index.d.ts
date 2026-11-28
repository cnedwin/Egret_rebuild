// SPDX-License-Identifier: Apache-2.0
export interface TickResult {
  ready: boolean;
  width: number;
  height: number;
}
export const open: (script: Uint8Array) => void;
export const surface: (surfaceId: string) => void;
export const destroySurface: (surfaceId: string) => void;
export const active: (value: boolean) => void;
export const cancelPointers: () => void;
export const pointer: (phase: string, id: number, x: number, y: number) => void;
export const tick: () => TickResult;
export const close: () => void;
