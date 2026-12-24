// SPDX-License-Identifier: Apache-2.0
import type { resourceManager } from '@kit.LocalizationKit';
export interface AssetRead {
  id: number;
  resource: string;
}
export interface TickResult {
  ready: boolean;
  width: number;
  height: number;
  reads?: AssetRead[];
  networkJobs?: string;
  editorJobs?: string;
  audioJobs?: string;
}
export const open: (script: Uint8Array, filesDirectory: string, resources: resourceManager.ResourceManager) => void;
export const surface: (surfaceId: string) => void;
export const destroySurface: (surfaceId: string) => void;
export const active: (value: boolean) => void;
export const cancelPointers: () => void;
export const pointer: (phase: string, id: number, x: number, y: number) => void;
export const tick: (assetCapacity: number) => TickResult;
export const readResult: (id: number, data: Uint8Array | null) => void;
export const networkResult: (id: number, ok: boolean, text: string) => void;
/** Where a player of the page is in its sound, in seconds, and whether it moves on from there. */
export const audioPlace: (id: number, seconds: number, playing: boolean) => void;
export const audioEnded: (id: number) => void;
export const editorResult: (id: number, confirmed: boolean, text: string) => void;
export const editorEvent: (id: number, type: 'focus' | 'change', text: string) => void;
export const close: () => void;
