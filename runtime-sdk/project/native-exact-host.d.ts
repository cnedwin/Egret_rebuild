// SPDX-License-Identifier: Apache-2.0
declare module '@egret/native-world-pages' {
  import type {Scene3D} from '@egret/engine/world3d';
  import type {PortablePage} from '@egret/android-player-portable';
  export function createNativeWorldPageRegistry(options?:Readonly<{
    firstSlot?:number;lastSlot?:number;maxBytes?:number;signal?:AbortSignal;
  }>):Readonly<{
    capture(scene:Scene3D):readonly PortablePage[];
    readonly pages:readonly PortablePage[];
    dispose():void;
    snapshot():Readonly<{pages:number;bytes:number;closed:boolean}>;
  }>;
}
declare module '@egret/native-atlas-labels' {
  import type {Engine,Scope,Sprite} from '@egret/engine';
  import type {TextRasterProvider} from '@egret/engine/text';
  import type {PortableHost,PortablePage} from '@egret/android-player-portable';
  export interface NativeLabelStyle {
    text?:string;fontFamily?:string;fontSize?:number;fontWeight?:number;italic?:boolean;lineHeight?:number;
    color?:number;strokeWidth?:number;strokeColor?:number;locale?:string;direction?:'ltr';
  }
  export interface NativeAtlasLabel {
    readonly display:Sprite; text:string; readonly ready:Promise<void>;
    readonly bounds:Readonly<{x:number;y:number;width:number;height:number}>;
    set(options:NativeLabelStyle):void;setRasterActive(active:boolean):void;dispose():void;
  }
  export interface NativeAtlasLimits {
    pixelRatio?:number;firstSlot?:number;lastSlot?:number;maxPages?:number;pageEdge?:number;
    maxLabels?:number;maxLabelBytes?:number;maxPageBytes?:number;
  }
  export function createNativeTextRasterProvider(raster:NonNullable<PortableHost['raster']>):TextRasterProvider;
  export function createNativeAtlasLabels(options:NativeAtlasLimits&{
    engine:Engine;scope:Scope;raster:NonNullable<PortableHost['raster']>;
  }):Readonly<{
    createAtlasLabel(options?:NativeLabelStyle&{scope?:Scope}):Promise<NativeAtlasLabel>;
    readonly pages:readonly PortablePage[];dispose():void;
    snapshot():Readonly<{labels:number;pages:number;pageBytes:number;compactions:number;refusals:number;queued:number;closed:boolean}>;
  }>;
}
declare module '@egret/native-ui-host' {
  import type {Engine,Scope,AssetLease,Texture} from '@egret/engine';
  import type {KeyboardSample,KeyboardInput,PointerInput} from '@egret/engine/input';
  import type {createUiSemantics} from '@egret/engine/ui/semantics';
  import type {PortableHost,PortablePage} from '@egret/android-player-portable';
  import type {NativeAtlasLabel,NativeAtlasLimits,NativeLabelStyle} from '@egret/native-atlas-labels';
  export type NativeUiScreen=Readonly<{
    width:number;height:number;scale:number;safe:Readonly<{x:number;y:number;width:number;height:number}>;
  }>;
  export interface NativeUiContact {
    type:'down'|'move'|'up'|'cancel';id:number;x:number;y:number;
    pointerType?:'mouse'|'pen'|'touch';buttons?:number;timestamp?:number;
  }
  export function createNativeUiHost(options:Readonly<{
    engine:Engine;host:PortableHost;screen:NativeUiScreen;scope?:Scope;clock?:()=>number;
    firstImageSlot?:number;lastImageSlot?:number;labelOptions?:NativeAtlasLimits;
  }>):Readonly<{
    game:Readonly<{
      engine:Engine;scope:Scope;stage:Engine['stage'];pointer:PointerInput;keyboard:KeyboardInput;
      semantics:ReturnType<typeof createUiSemantics>;
      readonly frame:Readonly<{width:number;height:number}>;readonly screen:NativeUiScreen;
      onScreenChange(listener:(screen:NativeUiScreen)=>void):()=>void;
      createAtlasLabel(options?:NativeLabelStyle&{scope?:Scope}):Promise<NativeAtlasLabel>;
      loadTexture(path:string):Promise<AssetLease<Texture>>;
    }>;
    input(event:NativeUiContact):boolean;resize(screen:NativeUiScreen):boolean;
    setInteractive(active:boolean):void;dispatchKey(type:'down'|'up',sample:KeyboardSample):boolean;
    currentPages():readonly PortablePage[];
    capture(clearColor?:number,transparent?:boolean):ReturnType<Engine['captureSharedFrame']>;
    snapshot():Readonly<{closed:boolean;revision:number;interactive:boolean;contacts:number;imagePages:number;labels:unknown}>;
    dispose():void;
  }>;
}
