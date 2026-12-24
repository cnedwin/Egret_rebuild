// SPDX-License-Identifier: Apache-2.0
// Include this file in the game's tsconfig; the Android exporter resolves the module.
declare module '@egret/android-player-portable' {
  import type { EngineOptions, Engine, ImageData2D } from '@egret/engine';
  import type { Texture3D,CompressedPixels3D } from '@egret/engine/world3d';
  import type { SaveStorage } from '@egret/engine/kit';
  import type { PlayerAssets, PlayerRaster, PlayerServices } from '@egret/android-player-project';
  import type { PortableWorldView } from '@egret/native-world3d';

  /** A contact of a finger, or of the mouse of a computer, which tells its buttons as a page does. */
  export type NativeTouch = Readonly<{type:'down'|'move'|'up'|'cancel';id:number;x:number;y:number;dx:number;dy:number;
    pointerType?:'mouse';button?:number;buttons?:number}>&Partial<NativeModifiers>;
  export type NativeModifiers = Readonly<{shiftKey:boolean;ctrlKey:boolean;altKey:boolean;metaKey:boolean}>;
  /** Where the mouse of a computer is while it presses nothing on the stage, and when it has left it. */
  export type NativeHover = Readonly<{type:'move'|'leave';id:number;x:number;y:number;pointerType:'mouse';buttons:number}>&Partial<NativeModifiers>;
  /** The wheel of that mouse, or two fingers on a trackpad: where it is on the stage, and how far it turned in the pixels of a page. */
  export type NativeWheel = Readonly<{x:number;y:number;deltaX:number;deltaY:number}>&Partial<NativeModifiers>;
  export type NativeViewport=Readonly<{
    revision:number;width:number;height:number;pixelWidth:number;pixelHeight:number;pixelRatio:number;
    insets:Readonly<{left:number;top:number;right:number;bottom:number}>;
  }>;
  export type NativeEditorEvent = Readonly<{type:'editorFocus';id:number} |
    {type:'editorChange';id:number;text:string}>;
  export type NativeKeyboardSample=Readonly<{code:string;key:string;repeat:boolean;shiftKey:boolean;ctrlKey:boolean;altKey:boolean;metaKey:boolean}>;
  export type PortableHost = EngineOptions['host'] & {
    /** Aborted when the scene closes, including while openGame is still pending. */
    readonly signal: AbortSignal;
    /** Measured physical Android surface, admitted by an opt-in dynamicViewport project. */
    readonly viewport?: Readonly<{readonly current: NativeViewport}>;
    /** Negotiated native game services and renderer profile, not browser API compatibility. */
    readonly sharedGameCapabilities?: readonly string[];
    /** Present for negotiated GLES sampler v2. Only the Wing adapter requests device-limited anisotropy. */
    readonly worldAdaptiveAnisotropy?: true;
    readonly storage: SaveStorage;
    readonly assets: PlayerAssets;
    /** Activity provider access. Pending requests are canceled when the game closes. */
    readonly host: PlayerServices['host'];
    /** Low-level native raster; draw and measure with no independent texture cache. */
    readonly raster?: Omit<PlayerRaster,'acquireText'|'textPageUsage'>;
    /** System font coverage in row-major cells, with an advance for each Unicode scalar. */
    readonly text?: { rasterizeGlyphs(characters:string, cellSize:number, fontSize:number):{
      width:number; height:number; columns:number; alpha:Uint8Array; advances:Uint8Array
    } };
    /** Native PNG/JPEG decoding and immutable 2D pages. Return a new currentPages array to publish a revision. */
    readonly images?: Readonly<{
      /** Synchronously decode at most 16 MiB into top-left, straight sRGB pixels. Android also accepts WebP and applies JPEG orientation. */
      decode(bytes:Uint8Array,signal?:AbortSignal):ImageData2D;
      page(slot:number,source:ImageData2D):PortableImagePage;
      /** Copy a rectangular patch into a new source at the same slot. The game binds the new source. */
      updateRegion(page:PortableImagePage,x:number,y:number,patch:ImageData2D):PortableImagePage;
    }>;
    /** Optional native playback of manifest-declared, packaged audio. */
    readonly audio?: Readonly<{
      /** Portable scene transport observers, when provided by the current JS adapter. */
      readonly state?:'running'|'suspended'|'closed';
      subscribe?(listener:(state:'running'|'suspended'|'closed')=>void):()=>void;
      onTick?(listener:()=>void):()=>void;
      /** Pause the owned mixer independently of activity background/foreground. */
      pauseGame?(paused:boolean):boolean;
      /** Returns a voice handle or zero if refused. Android prepares asynchronously and supports exact frame ranges for PCM16 WAV. */
      play(path:string, options?:Readonly<{first?:number;count?:number;loop?:boolean;gain?:number;pan?:number}>):number;
      gain(voice:number,value:number):boolean;
      stop(voice:number):boolean;
      alive(voice:number):boolean;
      master(value:number):boolean;
      limiter?(options:Readonly<{threshold:number;knee:number;ratio:number;attack:number;release:number}>|null):boolean;
    }>;
  };
  export type PortableImagePage = Readonly<{slot:number;source:ImageData2D;width:number;height:number;pixels:()=>Uint8Array}>;
  export type PortableCompressedPage = Readonly<{slot:number;width:number;height:number;source:CompressedPixels3D;compression:'etc2-rgba8';pixels:()=>Uint8Array}> &
    (Readonly<{worldColor:true;worldData?:boolean}>|Readonly<{worldColor?:false;worldData:true}>);
  export type PortablePage = PortableCompressedPage | Readonly<{slot:number;width:number;height:number;pixels:()=>Uint8Array}> &
    (Readonly<{source:ImageData2D;worldColor?:false;worldData?:false}> |
     Readonly<{source:Texture3D['source'];worldColor:true;worldData?:boolean}> |
     Readonly<{source:Texture3D['source'];worldColor?:false;worldData:true}>);
  export interface PortableGame {
    readonly width:number;
    readonly height:number;
    readonly pages:readonly PortablePage[];
    /** Return the same immutable array and descriptors until the owned atlas pages change. */
    currentPages?():readonly PortablePage[];
    readonly world3D?:PortableWorldView;
    /** Optional native display-coded normal source-over profile, fixed on open. */
    readonly blendSpace?:'linear'|'srgb';
    capture(tick:number):ReturnType<Engine['captureSharedFrame']>;
    input?(event:NativeTouch|NativeEditorEvent):void;
    dispatchKey?(type:'down'|'up',sample:NativeKeyboardSample):boolean;
    /** On a computer: its mouse while it is no contact, and its wheel. The second returns true for a wheel that the game took. */
    hover?(event:NativeHover):void;
    wheel?(event:NativeWheel):boolean;
    pause?():void;
    resume?():void;
    /** Dynamic viewport games recompute their logical stage from the actual measured native surface. */
    resize?(viewport:NativeViewport):void;
    /** Called only for an actual accepted renderer frame, never for an interrupted epoch. */
    confirmFrame?(tick:number):void;
    /** Discard an unpresented capture without releasing next-frame game work as if drawn. */
    retireFrame?(tick:number):void;
    close():void|Promise<unknown>;
  }
  export type OpenPortableGame = (host:PortableHost)=>PortableGame|Promise<PortableGame>;
  /** Installs the runtime-owned session. Application code does not drive its lifecycle directly. */
  export function installAndroidPortableProject(definition:Readonly<{width:number;height:number;openGame:OpenPortableGame;dynamicViewport?:boolean}>):void;
  export function createAndroidNativeWindow(host:PortableHost):Promise<Readonly<{
    fullscreen():boolean;toggleFullscreen():Promise<boolean>;refresh():Promise<boolean>;
    onFullscreenChange(listener:(fullscreen:boolean)=>void):()=>void;
    focus():Promise<boolean>;reload():Promise<true>;
  }>>;
}

declare module '@egret/native-world3d' {
  export {planScreen} from '@egret/engine/web/screen';
  export {createDynamicResolution3D,createPostProcessSettings3D,createCustomPost3D} from '@egret/engine/webgl2/world3d';
  export function createComposableGlslRegistry(declarations:ReadonlyArray<{shader:CustomShader3D;variants?:readonly number[]}>):Readonly<{catalog():Uint8Array}>;
  export function createComposableMetalRegistry(declarations:ReadonlyArray<{shader:CustomShader3D;variants?:readonly number[]}>):Readonly<{catalog():Uint8Array}>;
  import type { Scene3D, Camera3D, GltfAsset3D, CustomShader3D, PlanarReflection3D, Object3D,CompressedPixels3D,TextureColorSpace3D } from '@egret/engine/world3d';
  import type { PlayerAssets } from '@egret/android-player-project';
  import type { PortablePage,PortableCompressedPage,PortableHost } from '@egret/android-player-portable';
  /** Explicit world-only ETC2 RGBA8 full-mip page. Requires negotiated world3d.compressedEtc2. */
  export function createPortableCompressedPage(slot:number,source:CompressedPixels3D,roles:Readonly<{worldColor:true;worldData?:boolean}>|Readonly<{worldColor?:false;worldData:true}>):PortableCompressedPage;
  /** Direct ETC2 KTX2 only, no transcoder or implicit RGBA fallback. */
  export function loadPortableKtx2Page(assets:PlayerAssets,path:string,options:Readonly<{slot:number;signal?:AbortSignal}> & (Readonly<{worldColor:true;worldData?:boolean}>|Readonly<{worldColor?:false;worldData:true}>)):Promise<Readonly<{page:PortableCompressedPage;source:CompressedPixels3D;colorSpace:TextureColorSpace3D}>>;
  export function prepareNativeWorldPrograms(host:PortableHost,declarations?:ReadonlyArray<{shader:CustomShader3D,variants?:readonly number[]}>,options?:Readonly<{signal?:AbortSignal}>):Promise<Readonly<{preparedPrograms:number}>>;
  /** Native scene-linear post parameters; the transparent 2D HUD is composed afterwards. */
  export interface NativeWorldPostOptions {
    readonly exposure?: number;
    readonly bloom?: Readonly<{threshold?:number;knee?:number;intensity?:number;levels?:number}>;
    readonly fxaa?: boolean;
    readonly vignette?: number;
    readonly brightness?: number;
    readonly contrast?: number;
    readonly saturation?: number;
    readonly ssao?: Readonly<{radius?:number;intensity?:number;bias?:number}>;
    /** Trusted packaged GLES GLSL hook only. Metal refuses this capability. */
    readonly custom?: Readonly<{key:string;glsl:string;wgsl?:string;uniforms:Float32Array}>;
  }
  export interface PortableWorldView {
    readonly skinning?: true;
    /** Opaque instance groups (E3D9, or the independently admitted E3DA mixed profile). */
    readonly instancing?: true;
    /** E3DA independently negotiated mixed rigid groups and ordinary Standard transparency. */
    readonly mixedMaterials?: true;
    /** E3DB resident draw, instances, material modes, palettes and advanced HUD lanes. */
    readonly composableWorld3D?: true;
    readonly composableLayeredHud?: true;
    readonly composableSrgbHud?: true;
    /** E3DB v2 optional bounded direct lighting and fog lane; no shadows or FX. */
    readonly composableLighting?: true;
    /** Composable light lane also admits a bounded directional shadow tile (v3). */
    readonly composableShadows?: true;
    /** Independent UV0 emissive-color and linear occlusion maps (v4). */
    readonly composablePbrMaps?: true;
    /** Independent additive particle instance alpha (v5). */
    readonly composableParticles?: true;
    readonly composableReflection?: true;
    /** Independently admitted scene-linear post pipeline (v7). */
    readonly composablePost?: true;
    /** Independent per-use texture samplers (v8). */
    readonly composableSamplers?: true;
    /** Independent normal/additive instance blending, bounded HDR RGB and per-draw depth writes (v9). */
    readonly composableAdvancedTransparency?: true;
    readonly composableGlslHooks?: true;
    readonly composableMetalHooks?: true;
    /** Independent bounded overflow point light lists (v10, requires composableLighting). */
    readonly composableTiledLights?: true;
    /** Opt-in bounded E3DB v12 rows: 16,384 per group, 24,576 total. */
    readonly composableLargeInstances?: true;
    /** Independent v12 finite opaque HDR instance RGB range; alpha remains one. */
    readonly composableHdrInstances?: true;
    readonly segmentedGeometry?: true;
    readonly composableSsao?: true;
    readonly composableCustomPost?: true;
    readonly composableMetalPost?: true;
    readonly composableSceneScale?:true;
    /** Native cubemap environment illumination, composable renderer v13. */
    readonly composableIbl?:true;
    /** Native four-tile shadow atlas, compositor v14, requires lighting and shadows. */
    readonly composableAdvancedShadows?:true;
    readonly composableUvTransform?:true;
    readonly composableBillboards?:true;
    readonly composableLinearFog?:true;
    readonly composableSkyCube?:true;
    readonly composableWater?:true;
    readonly composableThinTransmission?:true;
    readonly advancedWorld3D?: true;
    readonly customFragmentPrograms?: true;
    readonly planarReflection?: true;
    readonly transparentMaterials?: true;
    readonly requiredPortableWorldVersion?: number;
    encode(hud:Uint8Array,pages:ReadonlyMap<object,number>,epoch?:number,previousFrameId?:number,dataPages?:ReadonlyMap<object,number>):Uint8Array;
    /** Reconstruct the current delta at the original tick after the host loses its geometry. */
    recover?(epoch:number,frameId:number):Uint8Array;
    /** Retrieve an immutable batch for this captured draw. Ordinals start at zero. */
    geometryBatch?(epoch:number,frameId:number,ordinal:number):Uint8Array;
    /** Drop offscreen resident definitions at the next streamed draw. */
    trimResidentGeometry?():void;
  }
  /** Composite a native World3D view with the game's transparent HUD. Older hosts require EGR2. */
  export interface NativeWorldSceneScale {readonly width:number;readonly height:number;readonly pixelWidth:number;readonly pixelHeight:number;}
  export function nativeWorldSceneScale(viewport:Readonly<{width:number;height:number;pixelWidth:number;pixelHeight:number;pixelRatio:number}>,ratio:number):Readonly<NativeWorldSceneScale>;
  export function createPortableWorld3D(currentView:()=>{scene:Scene3D;camera:Camera3D;shadows?:{mapSize?:number};
    reflection?:Readonly<{mirror:PlanarReflection3D;plane:ArrayLike<number>;hidden?:readonly Object3D[];refreshToken?:number}>;post?:NativeWorldPostOptions;sceneScale?:NativeWorldSceneScale},
    options?:Readonly<{
      skinning?:boolean;
      /** E3DB is independently negotiated; requires residentGeometry and streamGeometry. */
      composableWorld3D?:boolean;
      /** Requires native ui.staticLayersWorldHud and composableWorld3D. */
      composableLayeredHud?:boolean;
      composableSrgbHud?:boolean;
      /** Requires composableWorld3D and runtime version 2. Admits fill, points and exponential fog. */
      composableLighting?:boolean;
      /** Requires composableLighting and runtime version 3. One directional shadow tile. */
      composableShadows?:boolean;
      /** Requires composableWorld3D and runtime version 4. */
      composablePbrMaps?:boolean;
      /** Requires composableWorld3D and runtime version 5. */
      composableParticles?:boolean;
      composableReflection?:boolean;
      /** Requires composableWorld3D and runtime version 7. */
      composablePost?:boolean;
      /** Requires composableWorld3D and runtime version 8. */
      composableSamplers?:boolean;
      /** Requires composableWorld3D and runtime version 9. */
      composableAdvancedTransparency?:boolean;
      composableGlslHooks?:ReadonlyArray<{shader:CustomShader3D,variants?:readonly number[]}>;
      composableMetalHooks?:ReadonlyArray<{shader:CustomShader3D,variants?:readonly number[]}>;
      /** Requires composableLighting and runtime version 10. */
      composableTiledLights?:boolean;
      composableLargeInstances?:boolean;
      composableHdrInstances?:boolean;
      /** Expand resident geometry to 64 MiB while retaining the 2 MiB packet cap. */
      segmentedGeometry?:boolean;
      composableSsao?:boolean;
      composableCustomPost?:boolean;
      composableMetalPost?:boolean;
      composableSceneScale?:boolean;
      composableIbl?:boolean;
      composableAdvancedShadows?:boolean;
      composableUvTransform?:boolean;
      composableBillboards?:boolean;
      /** Linear smoothstep fog uses composable lighting and the existing LIT1 participation. */
      composableLinearFog?:boolean;
      /** Visible cube background must share the exact admitted IBL cube. */
      composableSkyCube?:boolean;
      composableWater?:boolean;
      composableThinTransmission?:boolean;
      /** Bounded rigid InstancedMesh3D groups with separate acknowledged matrix/color updates. Requires residentGeometry and streamGeometry. */
      instancing?:boolean;
      /** Share unchanged geometry across draws accepted by the same native device generation. */
      residentGeometry?:boolean;
      /** Stage large geometry and rich materials through bounded batches. Requires residentGeometry and an explicit world profile. */
      streamGeometry?:boolean;
      /** Opt into advanced lighting and transparent EGR3–6 HUDs on compatible native renderers. */
      advancedWorld3D?:boolean;
      /** Ordinary normal alpha-blended Standard materials with depth writes disabled and no cast shadows.
       * Alone this is the Android v8+ advanced streamed profile; combined with instancing it selects the
       * independently negotiated E3DA simple rigid profile (no advanced lighting, effects or skinning). */
      transparentMaterials?:boolean;
      /** Android v9: immutable Standard GLSL fragment hooks with native skin/lit variant flags. */
      customFragmentPrograms?:readonly Readonly<{shader:CustomShader3D;variants:readonly (0|1|2|3)[]}>[];
      /** Android v10: one opaque planar target with explicit update/reuse and borrowed main shadows. */
      planarReflection?:boolean;
    }>):PortableWorldView;
  /** Keep this owner alive while its fixed pages are in use; dispose it when the view closes. */
  export function loadPortableGlb(assets:PlayerAssets,path:string,options?:Readonly<{
    firstPage?:number;signal?:AbortSignal;onProgress?:(bytesRead:number,totalBytes:number)=>void;
    /** Admit linear normal and metallic-roughness views for the streamed material profile. */
    streamGeometry?:boolean;
    /** Admit non-default bounded UV0 wrap/filter samplers; renderer must also opt into v8. */
    composableSamplers?:boolean;
    /** Admit base-color UV0 KHR_texture_transform under the v15 profile. */
    composableUvTransform?:boolean;
  }>):Promise<GltfAsset3D & {readonly pages:readonly PortablePage[]}>;
}

// A common source adapter, not a separate package. The portable host owns native lifetime.
declare module '@egret/native-engine-project' {
  import type { PlayerDefinition, PlayerGame, PlayerServices } from '@egret/android-player-project';
  import type { PortableGame, PortableHost } from '@egret/android-player-portable';

  export type PortablePlayerServices = PlayerServices & Pick<PortableHost,'images'|'text'|'audio'>;
  export type PortablePlayerDefinition = Omit<PlayerDefinition,'create'> & {
    create(services:PortablePlayerServices):PlayerGame|Promise<PlayerGame>;
  };
  export function openEngineProject(
    definition:PortablePlayerDefinition,
    host:PortableHost,
    options?:Readonly<{
      raster?:PortableHost['raster'];
      state?:(value:unknown)=>void;
      clock?:()=>number;
      subtreeEffects?:boolean;
      /** Independent native alpha mask capability, inferred from the host by default. */
      alphaMask?:boolean;
      affineClip?:boolean;
      /** Render a premultiplied HUD over a separately composed World3D view. */
      transparentStage?:boolean;
    }>
  ):Promise<PortableGame>;
}
