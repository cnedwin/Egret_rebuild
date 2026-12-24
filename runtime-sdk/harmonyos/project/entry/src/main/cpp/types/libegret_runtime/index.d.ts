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
  /** How many pixels the game leaves free on each side of its page, when that has changed. The text of a `GamePlace`. */
  place?: string;
  networkJobs?: string;
  editorJobs?: string;
  senseJobs?: string;
  audioJobs?: string;
}
/**
 * `fillsWindow` promises a `viewport` for the game to open with. Without it the game keeps the shape of its design.
 * `senses` names what the page has of the phone for this game, with a space between two.
 * `languages` are those of the system, the preferred one first, with a comma between two.
 */
export const open: (script: Uint8Array, filesDirectory: string, resources: resourceManager.ResourceManager, fillsWindow: boolean,
  senses: string, languages: string) => void;
/** The surface in pixels, how many of them make one unit of the screen, and what bars and a cutout cover at its edges. */
export const viewport: (revision: number, width: number, height: number, density: number, left: number, top: number, right: number,
  bottom: number) => void;
export const surface: (surfaceId: string) => void;
export const destroySurface: (surfaceId: string) => void;
export const active: (value: boolean) => void;
/** The phone is short of memory: `moderate` for what can be made again, or `critical`. */
export const memoryPressure: (level: string) => void;
export const cancelPointers: () => void;
/** In units of the stage, or of the screen where the game fills the window. */
export const pointer: (phase: string, id: number, x: number, y: number) => void;
export const tick: (assetCapacity: number) => TickResult;
export const readResult: (id: number, data: Uint8Array | null) => void;
export const networkResult: (id: number, ok: boolean, text: string) => void;
export const senseResult: (id: number, ok: boolean, text: string) => void;
/** Where a player of the page is in its sound, in seconds, and whether it moves on from there. */
export const audioPlace: (id: number, seconds: number, playing: boolean) => void;
export const audioEnded: (id: number) => void;
export const editorResult: (id: number, confirmed: boolean, text: string) => void;
export const editorEvent: (id: number, type: 'focus' | 'change', text: string) => void;
export const close: () => void;
