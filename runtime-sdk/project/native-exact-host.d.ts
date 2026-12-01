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
    /** Omitted preserves material inheritance. Opt-in supplies a neutral region-clamped material on label Sprites only. */
    sampling?:'nearest'|'linear';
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
  import type {Engine,Scope,AssetLease,Texture,ImageData2D,DisplayObject,Sprite,Graphics} from '@egret/engine';
  import type {KeyboardSample,KeyboardInput,PointerInput} from '@egret/engine/input';
  import type {createUiSemantics} from '@egret/engine/ui/semantics';
  import type {ViewDescription,ViewSkin} from '@egret/engine/ui/view';
  import type {PlayView,PlayViewOptions,GameViewEditor,GameViewText,GameViewTextOptions} from '@egret/engine/ui/view-session';
  import type {PortableHost,PortablePage} from '@egret/android-player-portable';
  import type {NativeAtlasLabel,NativeAtlasLimits,NativeLabelStyle} from '@egret/native-atlas-labels';
  export type NativeUiScreen=Readonly<{
    width:number;height:number;scale:number;safe:Readonly<{x:number;y:number;width:number;height:number}>;
  }>;
  export interface NativeConfirmOptions {
    readonly yes?:string;readonly no?:string;readonly title?:string;readonly skin?:Partial<ViewSkin>;readonly noColor?:number;
    /** Defaults to yes; destructive game actions can opt into no. */
    readonly initialFocus?:'yes'|'no';
  }
  export interface NativeViewDragAndDrop<T> {
    source(node:DisplayObject,options:{data:()=>T|undefined;ghost?:(data:T)=>DisplayObject}):()=>void;
    target(node:DisplayObject,options:{drop:(data:T)=>void;accepts?:(data:T)=>boolean;hover?:(data:T,over:boolean)=>void}):()=>void;
    readonly dragging:T|undefined;dispose():void;
  }
  export interface NativeUiContact {
    type:'down'|'move'|'up'|'cancel';id:number;x:number;y:number;
    pointerType?:'mouse'|'pen'|'touch';buttons?:number;timestamp?:number;
  }
  export function createNativeUiHost(options:Readonly<{
    engine:Engine;host:PortableHost;screen:NativeUiScreen;scope?:Scope;clock?:()=>number;
    firstImageSlot?:number;lastImageSlot?:number;labelOptions?:NativeAtlasLimits;allowConfirm?:boolean;allowDragAndDrop?:boolean;
    /** Explicit native semantic tree capacity; defaults to 256, maximum 1024. */
    maxSemanticNodes?:number;
    decodeImage?:(bytes:Uint8Array,signal:AbortSignal)=>ImageData2D|Promise<ImageData2D>;
    onViewError?:(cause:unknown)=>void;createViewEditor?:(width:number,height:number,onError:(cause:unknown)=>void)=>GameViewEditor;
  }>):Readonly<{
    game:Readonly<{
      engine:Engine;scope:Scope;stage:Engine['stage'];pointer:PointerInput;keyboard:KeyboardInput;
      semantics:ReturnType<typeof createUiSemantics>;
      diagnostics():Readonly<{closed:boolean;revision:number;interactive:boolean;contacts:number;imagePages:number;paragraphPages:number;labels:unknown}>;
      readonly frame:Readonly<{width:number;height:number}>;readonly screen:NativeUiScreen;
      onScreenChange(listener:(screen:NativeUiScreen)=>void):()=>void;
      createAtlasLabel(options?:NativeLabelStyle&{scope?:Scope}):Promise<NativeAtlasLabel>;
      loadTexture(path:string):Promise<AssetLease<Texture>>;
      show<S>(description:ViewDescription,options?:PlayViewOptions<S>):PlayView<S>;
      confirm(message:string,options?:NativeConfirmOptions):Promise<boolean>;
      dragAndDrop<T>():NativeViewDragAndDrop<T>;
      sprite(draw?:(graphics:Graphics)=>void,layer?:Sprite):Sprite;
      text(words:string|number,options?:GameViewTextOptions):GameViewText;
    }>;
    input(event:NativeUiContact):boolean;routeInput(event:NativeUiContact):boolean;resize(screen:NativeUiScreen):boolean;
    setInteractive(active:boolean):void;dispatchKey(type:'down'|'up',sample:KeyboardSample):boolean;
    currentPages():readonly PortablePage[];
    updateViews(seconds:number):void;syncCapturedFrame(frame:ReturnType<Engine["captureSharedFrame"]>):void;dispatchViewWheel(x:number,y:number,delta:number,mode?:number):boolean;
    dispatchViewPad(pressed:ReadonlySet<string>):ReadonlySet<string>;
    capture(clearColor?:number,transparent?:boolean):ReturnType<Engine['captureSharedFrame']>;
    snapshot():Readonly<{closed:boolean;revision:number;interactive:boolean;contacts:number;imagePages:number;paragraphPages:number;labels:unknown}>;
    dispose():void;
  }>;
}
