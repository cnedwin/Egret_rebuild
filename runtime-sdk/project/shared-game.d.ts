// SPDX-License-Identifier: Apache-2.0
/// <reference path="./native-exact-host.d.ts" />
// Include with the existing player and portable declarations. The native
// exporter resolves this host-independent game entry during bundling.
declare module '@egret/native-game' {
  import type { PlayerGame, PlayerServices } from '@egret/android-player-project';
  import type { NativeViewport, PortableGame, PortableHost, PortablePage } from '@egret/android-player-portable';
  import type { createPlayerNetwork } from '@egret/native-player-network';
  import type { createNativeUiHost, NativeUiScreen } from '@egret/native-ui-host';
  import type { ImageData2D } from '@egret/engine';
  import type { createPortableWorld3D, PortableWorldView } from '@egret/native-world3d';

  export type SharedGameCapability =
    | 'assets' | 'input.touch' | 'storage' | 'audio' | 'audio.nativeDynamics' | 'ui' | 'ui.text' | 'ui.views' | 'ui.confirm' | 'ui.dragAndDrop' | 'ui.glyphs' | 'ui.alphaMask' | 'ui.affineClip' | 'ui.spineTintScreen' | 'ui.groupErase' | 'ui.staticLayers' | 'ui.staticLayersWorldHud' | 'ui.srgbBlend' | 'images' | 'network'
    | 'world3d' | 'world3d.skinning' | 'world3d.residentGeometry' | 'world3d.streamGeometry'
    | 'world3d.advanced' | 'world3d.transparent' | 'world3d.customFragment' | 'world3d.planarReflection' | 'world3d.instancing' | 'world3d.mixedMaterials' | 'world3d.composable' | 'world3d.composableLighting' | 'world3d.composableShadows' | 'world3d.composablePbrMaps' | 'world3d.composableParticles' | 'world3d.composableReflection' | 'world3d.composablePost' | 'world3d.composableSamplers' | 'world3d.composableAdvancedTransparency' | 'world3d.composableGlslHooks' | 'world3d.composableMetalHooks' | 'world3d.composableMetalPost' | 'world3d.composableTiledLights' | 'world3d.composableSsao' | 'world3d.composableCustomPost' | 'world3d.composableLargeInstances' | 'world3d.composableHdrInstances' | 'world3d.compressedEtc2' | 'world3d.composableSceneScale' | 'world3d.segmentedGeometry' | 'world3d.composableIbl' | 'world3d.composableAdvancedShadows' | 'world3d.composableUvTransform' | 'world3d.composableBillboards' | 'world3d.composableLinearFog' | 'world3d.composableSkyCube' | 'world3d.composableWater' | 'world3d.composableThinTransmission'
    | 'host.textEditor' | 'host.textEditorPassword' | 'host.textEditorValue' | 'host.gameCenter' | 'host.storeKit' | 'host.signInWithApple' | 'world3d.nativeProgramPrewarm' | 'host.windowControls' | 'input.keyboard'
    | 'host.vibrate' | 'host.motion' | 'host.location' | 'host.keepAwake';
  export const SHARED_GAME_CAPABILITIES: readonly SharedGameCapability[];

  export type SharedWorldView = ReturnType<Parameters<typeof createPortableWorld3D>[0]>;
  export type SharedGameHost = Partial<PortableHost> & {
    /** The owning browser or native adapter aborts when it leaves the view. */
    readonly signal: AbortSignal;
    /** Native hosts expose an admitted bridge/renderer profile here. */
    readonly sharedGameCapabilities?: readonly string[];
    readonly network?: ReturnType<typeof createPlayerNetwork>;
    readonly decodeViewImage?:(bytes:Uint8Array,signal:AbortSignal)=>ImageData2D|Promise<ImageData2D>;
  };

  /** Native standalone 2D retained GPU layer. Updates resolve on actual owner acceptance. */
  export interface NativeStaticLayer {
    readonly state: 'empty' | 'ready' | 'stale' | 'disposed';
    update(frame: ReturnType<PortableGame['capture']>): Promise<void>;
    dispose(): Promise<void>;
  }
  export interface NativeStaticLayers {
    createLayer(): NativeStaticLayer;
    setPlacements(placements: readonly {layer: NativeStaticLayer; x: number; y: number; width: number; height: number;
      effect?: {bounds: {x: number; y: number; width: number; height: number}; multiply?: readonly [number,number,number]; add?: readonly [number,number,number]}}[]): void;
    getStatus(): Readonly<{residentBytes:number;readyLayers:number;pendingLayers:number;handles:number;recoveryBytes:number}>;
    readonly revision: number;
    whenReady(): Promise<void>;
  }
  /** Optional iOS service. Check sharedGameCapabilities for host.gameCenter before calling. */
  export type GameCenterAction =
    | { readonly operation: 'showLeaderboards' | 'showAchievements' }
    | { readonly operation: 'submitScore'; readonly leaderboardID: string; readonly score: number }
    | { readonly operation: 'reportAchievement'; readonly achievementID: string; readonly percentComplete: number };
  export interface StoreKitTransaction {
    readonly productID: string;
    readonly transactionID: string;
    /** Submit the signed data for server verification before delivery and finish. */
    readonly jws: string;
  }
  export interface StoreKitProduct {
    readonly productID: string;
    readonly displayName: string;
    readonly description: string;
    readonly displayPrice: string;
    readonly type: string;
  }
  interface AppleHost {
    call(action: 'egret.signInWithApple', request: { readonly operation: 'signIn'; readonly state: string; readonly nonce: string },
      signal?: AbortSignal): Promise<{ readonly state: string; readonly identityToken: string; readonly authorizationCode: string }>;
    call(action: 'egret.storeKit', request: { readonly operation: 'products' },
      signal?: AbortSignal): Promise<{ readonly products: readonly StoreKitProduct[] }>;
    call(action: 'egret.storeKit', request: { readonly operation: 'purchase'; readonly productID: string; readonly appAccountToken: string },
      signal?: AbortSignal): Promise<{ readonly status: 'purchased'; readonly transaction: StoreKitTransaction } |
        { readonly status: 'pending' | 'canceled' }>;
    call(action: 'egret.storeKit', request: { readonly operation: 'updates' },
      signal?: AbortSignal): Promise<{ readonly revision: string }>;
    call(action: 'egret.storeKit', request: { readonly operation: 'unfinished' | 'currentEntitlements'; readonly cursor?: string; readonly appAccountToken?: string },
      signal?: AbortSignal): Promise<{ readonly transactions: readonly StoreKitTransaction[]; readonly nextCursor?: string }>;
    call(action: 'egret.storeKit', request: { readonly operation: 'restore' } | { readonly operation: 'finish'; readonly transactionID: string },
      signal?: AbortSignal): Promise<{ readonly ok: true }>;
    call(action: 'egret.gameCenter', request: { readonly operation: 'status' | 'authenticate' },
      signal?: AbortSignal): Promise<{ readonly authenticated: boolean }>;
    call(action: 'egret.gameCenter', request: GameCenterAction, signal?: AbortSignal): Promise<{ readonly ok: true }>;
  }

  /** Use services only when declared, admitted and present; browser-only APIs are never added. */
  export type SharedGameServices = Omit<PlayerServices,'assets'|'storage'|'host'> & Partial<Pick<PlayerServices,'assets'|'storage'>> &
    Pick<PortableHost,'images'|'text'|'audio'> & {
      readonly sharedGameCapabilities: readonly SharedGameCapability[];
      readonly host: AppleHost & PlayerServices['host'];
      readonly views?:ReturnType<typeof createNativeUiHost>["game"];
      readonly staticLayers?: NativeStaticLayers;
      readonly network?: ReturnType<typeof createPlayerNetwork>;
      /** Gives the frames and the native views another stage, of up to 4096 units a side: before the game opens, or in its `resize`. */
      readonly resizeStage: (screen: NativeUiScreen) => void;
    };

  export interface SharedGameInstance extends PlayerGame {
    /** Told of a new measure of the surface, on a host that has `viewport`. The game lays out its stage for it with `resizeStage`. */
    resize?(viewport: NativeViewport): void;
    /** Required when the definition declares world3d; the current scene and camera remain game-owned. */
    world3D?(): SharedWorldView;
    /** Native texture sources from game-owned model assets. Keep the immutable snapshot stable until ownership changes. */
    worldPages?(): readonly PortablePage[];
  }

  export interface SharedGameDefinition {
    readonly width: number;
    readonly height: number;
    readonly clearColor?: number;
    readonly blendSpace?: 'linear'|'srgb';
    /** Explicit runtime/export capabilities; include world3d for every 3D feature. */
    readonly requires: readonly SharedGameCapability[];
    create(services: SharedGameServices): SharedGameInstance | Promise<SharedGameInstance>;
  }

  export function defineSharedGame(definition: Omit<SharedGameDefinition,'requires'> & {
    readonly requires?: readonly SharedGameCapability[];
  }): Readonly<SharedGameDefinition>;

  export interface SharedGameOptions {
    /** Required for a browser adapter; can narrow but never expand native host capabilities. */
    readonly capabilities?: readonly SharedGameCapability[] | ReadonlySet<SharedGameCapability>;
    /** An explicit prepared raster or host raster; a finite prepared catalog is not arbitrary ui.text support. */
    readonly raster?: PortableHost['raster'];
    readonly state?: (value: unknown) => void;
    readonly clock?: () => number;
    readonly subtreeEffects?: boolean;
    readonly world3D?: Readonly<{kind: 'browser'}> |
      Readonly<{kind: 'native'; compose(currentView: () => SharedWorldView): PortableWorldView}>;
    /**
     * Optional presentation on a browser's own renderer. The adapter owns that renderer's retirement. The frames of a
     * game with `blendSpace: 'srgb'` are captured for a renderer that mixes in that space.
     */
    readonly present?: (frame: ReturnType<PortableGame['capture']>,view: SharedWorldView | undefined,frameId: number) => unknown;
  }

  export interface SharedGameSession extends PortableGame {
    capture(frameId: number): ReturnType<PortableGame['capture']>;
    currentPages(): readonly PortablePage[];
    currentWorld3D(): SharedWorldView | undefined;
    present?(frameId: number): unknown;
    /** Coalesces retirement; a fresh open creates a fresh Engine and Scope. */
    close(): Promise<unknown>;
  }

  export function openSharedGame(definition: SharedGameDefinition, host: SharedGameHost,
    options?: SharedGameOptions): Promise<SharedGameSession>;
}
