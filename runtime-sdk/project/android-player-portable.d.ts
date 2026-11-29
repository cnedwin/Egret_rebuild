// SPDX-License-Identifier: Apache-2.0
// Include this file in the game's tsconfig; the Android exporter resolves the module.
declare module '@egret/android-player-portable' {
  import type { EngineOptions, Engine, ImageData2D } from '@egret/engine';
  import type { SaveStorage } from '@egret/engine/kit';
  import type { PlayerAssets } from '@egret/android-player-project';

  export type NativeTouch = Readonly<{type:'down'|'move'|'up'|'cancel';id:number;x:number;y:number;dx:number;dy:number}>;
  export type PortableHost = EngineOptions['host'] & {
    readonly storage: SaveStorage;
    readonly assets: PlayerAssets;
  };
  export interface PortableGame {
    readonly width:number;
    readonly height:number;
    readonly pages:readonly Readonly<{slot:number;source:ImageData2D;width:number;height:number;pixels:()=>Uint8Array}>[];
    capture(tick:number):ReturnType<Engine['captureSharedFrame']>;
    input?(event:NativeTouch):void;
    pause?():void;
    resume?():void;
    close():void|Promise<unknown>;
  }
  export type OpenPortableGame = (host:PortableHost)=>PortableGame|Promise<PortableGame>;
  /** Installs the runtime-owned session. Application code does not drive its lifecycle directly. */
  export function installAndroidPortableProject(definition:Readonly<{width:number;height:number;openGame:OpenPortableGame}>):void;
}
