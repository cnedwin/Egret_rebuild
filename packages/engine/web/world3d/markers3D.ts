// SPDX-License-Identifier: Apache-2.0
// Page elements that follow points of a World3D scene: names over heads,
// damage numbers, objective markers that cling to the edge of the screen when
// their target is off it. The interface of a 3D game is usually ordinary page
// elements laid over the canvas; this places them each frame.
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { Object3D } from '../../rendering/world3d/Object3D.js';
import { DisplayObject, DisplayObjectContainer, EgretError } from '@egret/runtime';
import type { World3DOverlay } from './overlay3D.js';
import type { BrowserGame } from '../game.js';
import { boundsOf, hitTestStage } from '../internal/stageQueries.js';
import { createActionControl, createControlKeys } from '@egret/engine/ui';
import type { ActionControl, ControlKeys } from '@egret/engine/ui';
import type { UiSemantics, SemanticNode } from '@egret/engine/ui/semantics';
type KeyboardTargetRegistration = ReturnType<NonNullable<BrowserGame['keyboard']>['registerTarget']>;
import { projectToViewport3D } from '../../rendering/world3d/GeometryBuilder3D.js';
import type { ViewportPoint3D } from '../../rendering/world3d/GeometryBuilder3D.js';

/** A screen marker to add: what it points at, its offset, whether it sticks to the screen's edge, and how far it shows. */
export interface ScreenMarkerOptions3D {
  /** What the element follows: a node's world position, or a fixed world point. */
  readonly target: Object3D | readonly [number, number, number];
  /** Added to the target's position in world units, as for a label above a head. */
  readonly offset?: readonly [number, number, number];
  /** Keep the element at the edge of the screen when its target is off it, `margin` pixels in. */
  readonly clampToEdge?: boolean;
  readonly margin?: number;
  /** Hide the element beyond this distance from the camera. */
  readonly maxDistance?: number;
}
/** A marker over the screen that follows a point of the scene: its element and where it is. */
export interface ScreenMarker3D {
  readonly element: HTMLElement;
  /** Where the element was placed last; `onEdge` when it was clamped. */
  readonly point: Readonly<ViewportPoint3D>;
  readonly onEdge: boolean;
  /** The direction from the screen's centre to the target, in radians, for an arrow on a clamped marker. */
  readonly angle: number;
  /** Replaces what the marker follows. */
  retarget(target: Object3D | readonly [number, number, number]): void;
  /** Takes the marker off; the element is removed from its container when the layer added it. */
  dispose(): void;
}
/** Screen markers to make: the container they go in, and the camera they follow. */
export interface ScreenMarkersOptions3D {
  /** The element markers are placed in; it should cover the canvas and have `position: relative` or similar. */
  readonly container: HTMLElement;
  readonly camera: Camera3D;
}
/** Elements over the screen that follow points of the scene: add them, and update them each frame. */
export interface ScreenMarkers3D {
  readonly markers: readonly ScreenMarker3D[];
  /** The camera markers are projected through; may be replaced. */
  camera: Camera3D;
  /** Follows a target with `element`, which is appended to the container when it has no parent. */
  add(element: HTMLElement, options: ScreenMarkerOptions3D): ScreenMarker3D;
  /** Places every marker; call once a frame after the camera moved, before or after drawing. */
  update(): void;
  /** Takes every marker off. */
  dispose(): void;
}

/**
 * A layer of page elements that follow scene points. Each element is moved with a CSS transform, so give it
 * `position: absolute; left: 0; top: 0` and centre it with a negative margin or a translate of its own child.
 * A marker gets `data-on-edge` while clamped and `hidden` while its target is behind the camera without clamping.
 */
export function createScreenMarkers3D(options: ScreenMarkersOptions3D): ScreenMarkers3D {
  if (!options?.container || typeof options.container.appendChild !== 'function' || !options.camera)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'screen markers');
  const container = options.container;
  const markers: (ScreenMarker3D & { update(width: number, height: number): void })[] = [];
  const world = new Float32Array(3);
  const layer: ScreenMarkers3D = {
    markers,
    camera: options.camera,
    add(element: HTMLElement, marker: ScreenMarkerOptions3D): ScreenMarker3D {
      if (!element || !marker?.target) throw new World3DError('WORLD3D_INPUT_INVALID', 'marker');
      let target = marker.target;
      const added = !element.parentNode;
      if (added) container.appendChild(element);
      const point: ViewportPoint3D = { x: 0, y: 0, depth: 0, inFront: false, onScreen: false };
      let onEdge = false,
        angle = 0,
        disposed = false;
      const margin = marker.margin ?? 24;
      const entry = {
        element,
        point,
        get onEdge() {
          return onEdge;
        },
        get angle() {
          return angle;
        },
        retarget(next: Object3D | readonly [number, number, number]): void {
          if (!next) throw new World3DError('WORLD3D_INPUT_INVALID', 'marker target');
          target = next;
        },
        dispose(): void {
          if (disposed) return;
          disposed = true;
          const at = markers.indexOf(entry);
          if (at >= 0) markers.splice(at, 1);
          if (added) element.remove();
        },
        update(width: number, height: number): void {
          if (Array.isArray(target)) world.set(target as readonly number[]);
          else {
            const node = target as Object3D;
            node.updateWorldMatrix();
            const m = node.matrixWorld;
            world[0] = m[12]!;
            world[1] = m[13]!;
            world[2] = m[14]!;
          }
          if (marker.offset) for (let i = 0; i < 3; i++) world[i]! += marker.offset[i]!;
          const camera = layer.camera;
          projectToViewport3D(camera, world, width, height, point);
          const eye = camera.matrixWorld;
          const far =
            marker.maxDistance !== undefined &&
            Math.hypot(world[0]! - eye[12]!, world[1]! - eye[13]!, world[2]! - eye[14]!) > marker.maxDistance;
          let x = point.x,
            y = point.y;
          angle = Math.atan2(y - height / 2, x - width / 2);
          onEdge = false;
          if (!point.onScreen && marker.clampToEdge) {
            // Push the point out from the centre to the screen's edge along its direction.
            // Behind the camera the projection already keeps the side the target lies on; one straight behind
            // goes to the bottom edge.
            let dx = x - width / 2,
              dy = y - height / 2;
            if (!point.inFront && Math.hypot(dx, dy) < 1) dy = 1;
            if (!point.inFront) {
              // Behind the camera a target is always off the screen, however close to the centre it projects.
              const length = Math.hypot(dx, dy);
              dx /= length;
              dy /= length;
            }
            angle = Math.atan2(dy, dx);
            const halfW = width / 2 - margin,
              halfH = height / 2 - margin;
            const scale = Math.min(halfW / Math.max(Math.abs(dx), 1e-9), halfH / Math.max(Math.abs(dy), 1e-9));
            x = width / 2 + dx * scale;
            y = height / 2 + dy * scale;
            x = Math.min(width - margin, Math.max(margin, x));
            y = Math.min(height - margin, Math.max(margin, y));
            onEdge = true;
          }
          const hidden = far || (!point.onScreen && !marker.clampToEdge);
          element.hidden = hidden;
          if (onEdge) element.dataset['onEdge'] = '';
          else delete element.dataset['onEdge'];
          if (!hidden) element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          point.x = x;
          point.y = y;
        }
      };
      markers.push(entry);
      return entry;
    },
    update(): void {
      const width = container.clientWidth,
        height = container.clientHeight;
      if (!(width > 0 && height > 0)) return;
      layer.camera.updateViewMatrices();
      for (const marker of [...markers]) marker.update(width, height);
    },
    dispose(): void {
      for (const marker of [...markers]) marker.dispose();
    }
  };
  return layer;
}

/** CSS-pixel margins for independent edges. Omitted edges have no extra inset. */
export interface ScreenMarkerInsets3D {
  readonly left?: number;
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
}

/** Options for a native display marker; its visible footprint is kept within the selected part of the overlay. */
/** Native targets also accept the World3D library's float-vector storage without a per-frame tuple allocation. */
export type NativeScreenMarkerTarget3D = Object3D | readonly [number, number, number] | Float32Array | Float64Array;
/** A world-space offset, including the native float-vector storage. */
export type NativeScreenMarkerOffset3D = readonly [number, number, number] | Float32Array | Float64Array;
export interface OverlayScreenMarkerOptions3D extends Omit<ScreenMarkerOptions3D, 'margin' | 'target' | 'offset'> {
  readonly target: NativeScreenMarkerTarget3D;
  readonly offset?: NativeScreenMarkerOffset3D;
  /** Default 'safe'. 'screen' uses the visible intersection of the scene and the overlay. */
  readonly area?: 'safe' | 'screen';
  /** CSS pixels, either one value for all four edges or independent sides. Defaults to zero. */
  readonly margin?: number | ScreenMarkerInsets3D;
  /** Where the target attaches to the measured display bounds, from 0 to 1. Defaults to the centre. */
  readonly anchor?: { readonly x: number; readonly y: number };
  /** Minimum reserved footprint, in overlay stage units, around the same anchor. Actual artwork may be larger. */
  readonly extent?: { readonly width: number; readonly height: number };
  /** Opt in to native pointer activation. Without it the marker and all its artwork are pointer-transparent. */
  readonly interaction?: NativeScreenMarkerInteraction3D;
}

/** One native action, independent of the caller's borrowed artwork. */
export interface NativeScreenMarkerInteraction3D {
  /** Unique semantic and keyboard id within their supplied host; use a stable pool-slot id when retargeting. */
  readonly id: string;
  /** A nonblank name (or a function reading the current entity's name). */
  readonly name: string | (() => string);
  readonly onActivate: () => void;
  /** Minimum hit width and height in CSS pixels (defaults to 44 in both axes); may exceed the drawing. */
  readonly minHitSize?: number | { readonly width: number; readonly height: number };
  /** On hosts without a native KeyboardInput, delegate a semantic focus request to an existing managed UI control. */
  readonly onFocus?: () => void;
}

/** Projection in native stage coordinates, including the world distance from the camera. */
export interface NativeProjectedPoint3D extends ViewportPoint3D {
  distance: number;
}

/** One live geometry/camera snapshot. Read/project synchronously before moving the camera again. */
export interface NativeScreenMarkerFrame3D {
  readonly screen: Readonly<NativeScreenMarkerRect3D>;
  readonly safe: Readonly<NativeScreenMarkerRect3D>;
  /** Stage units per CSS pixel on each axis, including non-uniform stretch. */
  readonly unitsPerCssPixel: { readonly x: number; readonly y: number };
  project(
    target: NativeScreenMarkerTarget3D,
    offset?: NativeScreenMarkerOffset3D,
    out?: NativeProjectedPoint3D
  ): NativeProjectedPoint3D;
}

/** A frame-local candidate: the default placement can be hidden, moved within its reserved area, or raised. */
export interface NativeScreenMarkerCandidate3D {
  readonly marker: OverlayScreenMarker3D;
  readonly rawPoint: Readonly<NativeProjectedPoint3D>;
  /** Reserved stage rectangle at the current anchor (includes the minimum hit footprint). */
  readonly rect: Readonly<NativeScreenMarkerRect3D>;
  /** Set a new stage anchor. Returns false, without moving it, if not a feasible placement within the selected area. */
  place(x: number, y: number): boolean;
  hide(): void;
  /** Draw and receive pointer hits above other markers of this layer, without raising the layer above unrelated UI. */
  toFront(): void;
}
/** Frame-local placement policy for application-specific priorities, HUD exclusion and overlap. */
export type NativeScreenMarkerResolver3D = (
  candidates: readonly NativeScreenMarkerCandidate3D[],
  frame: NativeScreenMarkerFrame3D
) => void;

/** A borrowed native display marker; the layer owns its holder, not its artwork. */
export interface OverlayScreenMarker3D {
  readonly display: DisplayObject;
  /** Stage coordinates of the anchor (clamped when applicable); the original 3D visibility/depth fields are retained. */
  readonly point: Readonly<ViewportPoint3D>;
  readonly visible: boolean;
  readonly onEdge: boolean;
  /** Direction in the scene canvas, in radians, independent of the overlay's fit. */
  readonly angle: number;
  retarget(target: NativeScreenMarkerTarget3D): void;
  /** Hide/re-enable a pooled marker without removing its display. Re-enabling places it on the next update. */
  setVisible(visible: boolean): void;
  /** Enable or disable an opted-in action without hiding the artwork. Cancels unfinished activation. */
  setInteractive(enabled: boolean): void;
  /** Detach the borrowed display without disposing it. */
  dispose(): void;
}

/** The native stage and the actual 3D canvas whose scene the camera projects. */
export interface OverlayScreenMarkersOptions3D {
  readonly overlay: World3DOverlay;
  readonly sceneCanvas: HTMLCanvasElement;
  readonly camera: Camera3D;
  /** The same semantic tree used by the rest of the interface, if interactive markers have names. */
  readonly semantics?: UiSemantics;
  /** Existing unscaled/unrotated native layer, for correct foreground HUD ordering. */
  readonly parent?: DisplayObjectContainer;
}

/** Native 2D host, including play3dAttached's play.browser and play.canvas, without constructing a second overlay. */
export interface NativeScreenMarkersOptions3D {
  readonly game: BrowserGame;
  readonly canvas: HTMLCanvasElement;
  readonly sceneCanvas: HTMLCanvasElement;
  readonly camera: Camera3D;
  readonly semantics?: UiSemantics;
  /** Place under an existing layer (e.g. Play.ui). It must be attached to the host stage and have a translation-only world transform. */
  readonly parent?: DisplayObjectContainer;
}

/** A layer of native display objects over the 3D picture; pointer-transparent unless a marker opts in. */
export interface OverlayScreenMarkers3D {
  readonly markers: readonly OverlayScreenMarker3D[];
  camera: Camera3D;
  /** The display must be live and unparented; its own transform and visibility remain caller-owned. */
  add(display: DisplayObject, options: OverlayScreenMarkerOptions3D): OverlayScreenMarker3D;
  /** Capture geometry and project even logical targets which have no display yet, useful before admitting a finite visual pool. */
  projectFrame(): NativeScreenMarkerFrame3D | undefined;
  /** The native marker actually hit at this stage point, or undefined when background/foreground UI receives the hit. */
  hitTest(stageX: number, stageY: number): OverlayScreenMarker3D | undefined;
  /** Place active markers and optionally resolve overlapping/reserved placements using this same frame's geometry.
   * Opt-in deferred placement commits only the final plan after a synchronous resolver returns. */
  update(resolve?: NativeScreenMarkerResolver3D, options?: { readonly deferredPlacement?: boolean }): void;
  /** Retire the layer and detach its displays; closing the overlay does this as well. */
  dispose(): void;
}

/** Rectangle in native stage units. */
export interface NativeScreenMarkerRect3D {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface MarkerProjection extends NativeScreenMarkerFrame3D {
  scene: DOMRect;
  canvas: DOMRect;
  unitsX: number;
  unitsY: number;
}
interface MarkerPlacementBatch {
  readonly plans: (() => (() => void) | undefined)[];
  readonly front: Map<DisplayObjectContainer, () => boolean>;
}
interface NativeMarkerRecord extends OverlayScreenMarker3D {
  update(
    projection: MarkerProjection | undefined,
    wantsCandidate: boolean,
    batch?: MarkerPlacementBatch
  ): (NativeScreenMarkerCandidate3D & { close(): void }) | undefined;
}
const EMPTY_RECT: Readonly<NativeScreenMarkerRect3D> = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });
const emptyPoint = (): NativeProjectedPoint3D => ({
  x: 0,
  y: 0,
  depth: 0,
  onScreen: false,
  inFront: false,
  distance: 0
});
const validName = (name: unknown): name is string =>
  typeof name === 'string' && name.trim() !== '' && name.length <= 1024;

const markerInvalid = (detail: string): World3DError => new World3DError('WORLD3D_INPUT_INVALID', detail);
const finiteNonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const finiteMarkerPoint = (value: unknown): value is NativeScreenMarkerOffset3D =>
  (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) &&
  value.length === 3 &&
  value.every(Number.isFinite);
const validateNativeTarget = (value: unknown): void => {
  if (!(value instanceof Object3D) && !finiteMarkerPoint(value)) throw markerInvalid('marker target');
};
function markerMargins(value: OverlayScreenMarkerOptions3D['margin']): Required<ScreenMarkerInsets3D> {
  if (value === undefined) return { left: 0, top: 0, right: 0, bottom: 0 };
  if (finiteNonnegative(value)) return { left: value, top: value, right: value, bottom: value };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw markerInvalid('marker margin');
  const sides = { left: value.left ?? 0, top: value.top ?? 0, right: value.right ?? 0, bottom: value.bottom ?? 0 };
  if (!Object.values(sides).every(finiteNonnegative)) throw markerInvalid('marker margin');
  return sides;
}
function markerIntersection(a: NativeScreenMarkerRect3D, b: NativeScreenMarkerRect3D): NativeScreenMarkerRect3D {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  };
}
const markerClamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** The original overlay entry uses exactly the same native host and placement implementation. */
export function createOverlayScreenMarkers3D(options: OverlayScreenMarkersOptions3D): OverlayScreenMarkers3D {
  if (!options?.overlay) throw markerInvalid('overlay screen markers');
  return createNativeScreenMarkers3D({
    game: options.overlay.game,
    canvas: options.overlay.canvas,
    sceneCanvas: options.sceneCanvas,
    camera: options.camera,
    ...(options.semantics === undefined ? {} : { semantics: options.semantics }),
    ...(options.parent === undefined ? {} : { parent: options.parent })
  });
}

/**
 * A native marker layer on the existing BrowserGame stage (overlay or attached Play). All coordinates are native
 * stage units, not Play design units. No new clock, surface or input router is created.
 */
export function createNativeScreenMarkers3D(options: NativeScreenMarkersOptions3D): OverlayScreenMarkers3D {
  if (
    !options?.game ||
    !(options.game.stage instanceof DisplayObjectContainer) ||
    options.game.scope.state !== 'open' ||
    options.game.scope.signal.aborted ||
    typeof options.canvas?.getBoundingClientRect !== 'function' ||
    typeof options.sceneCanvas?.getBoundingClientRect !== 'function' ||
    typeof options.camera?.updateViewMatrices !== 'function' ||
    (options.semantics !== undefined && typeof options.semantics?.add !== 'function')
  )
    throw markerInvalid('native screen markers');
  const { game, canvas: surface, sceneCanvas, semantics } = options,
    { stage, scope } = game;
  const parent = options.parent ?? stage;
  function parentOrigin(): { x: number; y: number } | undefined {
    if (!(parent instanceof DisplayObjectContainer) || parent.isDisposed) return undefined;
    let attached = false;
    for (let at: DisplayObject | undefined = parent; at; at = at.parent)
      if (at === stage) {
        attached = true;
        break;
      }
    if (!attached) return undefined;
    const base = parent.localToGlobal(0, 0),
      x = parent.localToGlobal(1, 0),
      y = parent.localToGlobal(0, 1);
    const epsilon = 1e-6;
    if (
      Math.abs(x.x - base.x - 1) > epsilon ||
      Math.abs(x.y - base.y) > epsilon ||
      Math.abs(y.x - base.x) > epsilon ||
      Math.abs(y.y - base.y - 1) > epsilon
    )
      return undefined;
    return base;
  }
  const origin = parentOrigin();
  if (!origin) throw markerInvalid('native marker parent must be attached with a translation-only transform');
  const root = new DisplayObjectContainer();
  root.touchEnabled = false;
  root.touchChildren = true;
  root.x = -origin.x;
  root.y = -origin.y;
  parent.addChild(root);
  const records: NativeMarkerRecord[] = [],
    world = new Float32Array(3);
  const ids = new Set<string>();
  const hitRecords = new Map<DisplayObject, OverlayScreenMarker3D>();
  let closed = false,
    stageRetires = false,
    updateDepth = 0,
    deferredUpdate = false;

  function projectionFrame(): MarkerProjection | undefined {
    if (closed) return undefined;
    const scene = sceneCanvas.getBoundingClientRect(),
      canvas = surface.getBoundingClientRect(),
      plan = game.screen;
    if (
      !(
        scene.width > 0 &&
        scene.height > 0 &&
        canvas.width > 0 &&
        canvas.height > 0 &&
        plan.width > 0 &&
        plan.height > 0
      )
    )
      return undefined;
    const camera = layer.camera;
    camera.updateViewMatrices();
    const unitsX = plan.width / canvas.width,
      unitsY = plan.height / canvas.height;
    const screen = Object.freeze(
      markerIntersection(
        {
          x: (scene.left - canvas.left) * unitsX,
          y: (scene.top - canvas.top) * unitsY,
          width: scene.width * unitsX,
          height: scene.height * unitsY
        },
        { x: 0, y: 0, width: plan.width, height: plan.height }
      )
    );
    const safe = Object.freeze(markerIntersection(screen, plan.safe));
    return {
      scene,
      canvas,
      unitsX,
      unitsY,
      screen,
      safe,
      unitsPerCssPixel: Object.freeze({ x: unitsX, y: unitsY }),
      project(target, offset = [0, 0, 0], out = emptyPoint()) {
        validateNativeTarget(target);
        if (!finiteMarkerPoint(offset)) throw markerInvalid('marker offset');
        if (finiteMarkerPoint(target)) world.set(target);
        else {
          const node = target as Object3D;
          node.updateWorldMatrix();
          world.set(node.matrixWorld.subarray(12, 15));
        }
        for (let i = 0; i < 3; i++) world[i]! += offset[i]!;
        projectToViewport3D(camera, world, scene.width, scene.height, out);
        out.x = (scene.left - canvas.left + out.x) * unitsX;
        out.y = (scene.top - canvas.top + out.y) * unitsY;
        const eye = camera.matrixWorld;
        out.distance = Math.hypot(world[0]! - eye[12]!, world[1]! - eye[13]!, world[2]! - eye[14]!);
        return out;
      }
    };
  }

  const layer: OverlayScreenMarkers3D = {
    get markers() {
      return records.slice();
    },
    camera: options.camera,
    projectFrame: projectionFrame,
    hitTest(stageX, stageY) {
      if (closed || !Number.isFinite(stageX) || !Number.isFinite(stageY)) return undefined;
      const target = hitTestStage(stage, stageX, stageY);
      return target === undefined ? undefined : hitRecords.get(target);
    },
    add(display, marker) {
      if (
        closed ||
        !(display instanceof DisplayObject) ||
        display.isDisposed ||
        display.parent !== undefined ||
        !marker ||
        typeof marker !== 'object'
      )
        throw markerInvalid('native marker display or options');
      validateNativeTarget(marker.target);
      const offset = marker.offset ?? [0, 0, 0];
      if (!finiteMarkerPoint(offset)) throw markerInvalid('marker offset');
      const area = marker.area ?? 'safe',
        margin = markerMargins(marker.margin),
        anchor = marker.anchor ?? { x: 0.5, y: 0.5 },
        extent = marker.extent ?? { width: 0, height: 0 },
        clamp = marker.clampToEdge ?? false,
        maxDistance = marker.maxDistance ?? Infinity;
      if (
        (area !== 'safe' && area !== 'screen') ||
        !finiteNonnegative(anchor.x) ||
        !finiteNonnegative(anchor.y) ||
        anchor.x > 1 ||
        anchor.y > 1 ||
        !finiteNonnegative(extent.width) ||
        !finiteNonnegative(extent.height) ||
        typeof clamp !== 'boolean' ||
        (maxDistance !== Infinity && !finiteNonnegative(maxDistance))
      )
        throw markerInvalid('overlay marker placement');
      const interaction = marker.interaction;
      const min = interaction?.minHitSize ?? 44;
      const hitSize = typeof min === 'number' ? { width: min, height: min } : min;
      if (
        interaction !== undefined &&
        (!interaction ||
          typeof interaction !== 'object' ||
          typeof interaction.id !== 'string' ||
          !interaction.id.trim() ||
          interaction.id.length > 128 ||
          ids.has(interaction.id) ||
          (typeof interaction.name !== 'function' && !validName(interaction.name)) ||
          typeof interaction.onActivate !== 'function' ||
          (interaction.onFocus !== undefined && typeof interaction.onFocus !== 'function') ||
          !hitSize ||
          !finiteNonnegative(hitSize.width) ||
          !finiteNonnegative(hitSize.height) ||
          game.pointer === undefined)
      )
        throw markerInvalid('native marker interaction');
      const holder = new DisplayObjectContainer();
      holder.visible = false;
      holder.touchEnabled = false;
      holder.touchChildren = false;
      root.addChild(holder);
      try {
        holder.addChild(display);
      } catch (cause) {
        holder.dispose();
        throw cause;
      }
      let target = marker.target,
        enabled = true,
        wantsAction = interaction !== undefined,
        onEdge = false,
        angle = 0,
        disposed = false,
        placementRevision = 0;
      const point: ViewportPoint3D = { x: 0, y: 0, depth: 0, onScreen: false, inFront: false },
        rawPoint = emptyPoint();
      const anchorX = anchor.x,
        anchorY = anchor.y,
        extentW = extent.width,
        extentH = extent.height;
      let hitRect: NativeScreenMarkerRect3D = { ...EMPTY_RECT },
        action: ActionControl | undefined,
        registration: KeyboardTargetRegistration | undefined,
        keys: ControlKeys | undefined,
        semantic: SemanticNode | undefined,
        releaseGuard: (() => void) | undefined;
      let pointerReleaseOwns = false,
        fromScriptedRelease = false;
      const shown = (): boolean => {
        if (disposed || holder.isDisposed || !display.visible || display.alpha <= 0 || display.parent !== holder)
          return false;
        for (let at: DisplayObject | undefined = holder; at; at = at.parent) {
          if (at.isDisposed || !at.visible || at.alpha <= 0) return false;
          if (at === stage) return true;
        }
        return false;
      };
      let awaitingPlacement = true;
      const available = (): boolean => shown() && wantsAction && !awaitingPlacement;
      function admit(): void {
        if (!action || holder.isDisposed) return;
        const active = available();
        if (action.enabled !== active) {
          action.setEnabled(active);
          registration?.update({ disabled: !active });
        }
        if (holder.touchEnabled !== active) holder.touchEnabled = active;
      }
      function hide(): void {
        holder.visible = false;
        admit();
      }
      function retireAction(): void {
        semantic?.remove();
        releaseGuard?.();
        keys?.dispose();
        registration?.dispose();
        action?.dispose();
        if (interaction) ids.delete(interaction.id);
        semantic = undefined;
        releaseGuard = undefined;
        keys = undefined;
        registration = undefined;
        action = undefined;
      }
      // Clear a held physical press before a slot is hidden or rebound. Re-enabling a control never revives its old candidate.
      function cancelAction(): void {
        pointerReleaseOwns = false;
        if (action?.enabled) {
          action.setEnabled(false);
          registration?.update({ disabled: true });
        }
        if (!holder.isDisposed && holder.touchEnabled) holder.touchEnabled = false;
      }
      function currentName(): string {
        const name = typeof interaction?.name === 'function' ? interaction.name() : interaction?.name;
        if (!validName(name)) throw markerInvalid('native marker name');
        return name;
      }
      if (interaction) {
        try {
          holder.name = currentName();
          const inert = (): boolean =>
            semantics?.snapshot.nodes.some(node => node.id === interaction.id && node.inert) === true;
          // The router correctly delivers the original captured end. Before ActionControl hears it, additionally
          // admit only a release which is still owned by this holder in the *current* display order. A newly
          // opened foreground panel must not activate an action beneath it. Keyboard/semantic releases use the
          // same control but do not need a pointer coordinate.
          releaseGuard = holder.on(game.pointer!.events.end, event => {
            pointerReleaseOwns = hitTestStage(stage, event.payload.globalX, event.payload.globalY) === holder;
          });
          action = createActionControl({
            input: game.pointer!,
            target: holder,
            activation: 'tap',
            onActivate: () => {
              const admitted = fromScriptedRelease || pointerReleaseOwns;
              pointerReleaseOwns = false;
              if (admitted && available() && !inert()) interaction.onActivate();
            }
          });
          action.setEnabled(false);
          const control = {
            get enabled() {
              return available() && action?.enabled === true && !inert();
            },
            press() {
              if (this.enabled) action?.press();
            },
            release() {
              if (!this.enabled) return;
              fromScriptedRelease = true;
              try {
                action?.release();
              } finally {
                fromScriptedRelease = false;
              }
            }
          };
          if (game.keyboard) {
            registration = game.keyboard.registerTarget({ id: interaction.id, target: holder, disabled: true });
            keys = createControlKeys({ keyboard: game.keyboard, target: holder, kind: 'action', control });
          }
          const requestFocus = game.keyboard
            ? () => {
                if (available()) game.keyboard!.focus(interaction.id);
              }
            : interaction.onFocus;
          if (semantics)
            semantic = semantics.add({
              id: interaction.id,
              role: 'button',
              describe: () => ({
                name: currentName(),
                bounds: {
                  x: holder.x + hitRect.x,
                  y: holder.y + hitRect.y,
                  width: hitRect.width,
                  height: hitRect.height
                },
                hidden: !shown(),
                disabled: !available(),
                focused: available() && game.keyboard?.getSnapshot().focusedId === interaction.id
              }),
              onActivate: () => {
                if (control.enabled) {
                  control.press();
                  control.release();
                }
              },
              ...(requestFocus
                ? {
                    onFocus: () => {
                      if (available()) requestFocus();
                    }
                  }
                : {})
            });
          ids.add(interaction.id);
        } catch (cause) {
          retireAction();
          holder.removeChild(display);
          holder.dispose();
          throw cause;
        }
      }
      const entry: NativeMarkerRecord = {
        display,
        point,
        get visible() {
          return !disposed && holder.visible;
        },
        get onEdge() {
          return onEdge;
        },
        get angle() {
          return angle;
        },
        retarget(next) {
          if (disposed) throw markerInvalid('disposed overlay marker');
          validateNativeTarget(next);
          placementRevision++;
          awaitingPlacement = true;
          cancelAction();
          target = next;
        },
        setVisible(next) {
          if (disposed || typeof next !== 'boolean') throw markerInvalid('overlay marker visibility');
          if (enabled !== next) placementRevision++;
          enabled = next;
          if (!enabled) hide();
        },
        setInteractive(next) {
          if (disposed || typeof next !== 'boolean' || (next && !interaction))
            throw markerInvalid('native marker interaction');
          wantsAction = next;
          admit();
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          const at = records.indexOf(entry);
          if (at >= 0) records.splice(at, 1);
          hitRecords.delete(holder);
          retireAction();
          if (!holder.isDisposed && !stageRetires) {
            if (!display.isDisposed && display.parent === holder) {
              try {
                holder.removeChild(display);
              } catch (cause) {
                if (cause instanceof EgretError && cause.code === 'ENGINE_CLOSED') {
                  stageRetires = true;
                  return;
                }
                throw cause;
              }
            }
            holder.dispose();
          }
        },
        update(projection, wantsCandidate, batch) {
          if (disposed) return undefined;
          if (holder.isDisposed || display.isDisposed || display.parent !== holder) {
            entry.dispose();
            return undefined;
          }
          // A deferred resolver sees this frame's projected geometry but does not
          // transiently change the actual display tree, input target or committed point.
          const revision = placementRevision,
            framePoint = batch ? { ...point } : point,
            projected = batch ? emptyPoint() : rawPoint;
          let plannedVisible = false,
            plannedOnEdge = false,
            plannedAngle = angle,
            applyFinal: ((name: string | undefined) => void) | undefined;
          const stillCurrent = (): boolean =>
            !disposed &&
            placementRevision === revision &&
            !holder.isDisposed &&
            !display.isDisposed &&
            display.parent === holder &&
            holder.parent === root;
          const hideFrame = (): void => {
            if (batch) plannedVisible = false;
            else hide();
          };
          if (batch)
            batch.plans.push(() => {
              if (disposed) return undefined;
              if (holder.isDisposed || display.isDisposed || display.parent !== holder) {
                entry.dispose();
                return undefined;
              }
              if (!stillCurrent()) return undefined;
              // Resolve dynamic action names before any final transforms are written.
              const name = plannedVisible && interaction ? currentName() : undefined;
              return () => {
                if (!stillCurrent()) return;
                onEdge = plannedOnEdge;
                angle = plannedAngle;
                Object.assign(point, framePoint);
                if (plannedVisible) applyFinal?.(name);
                else hide();
              };
            });
          else onEdge = false;
          if (!enabled || !projection) {
            hideFrame();
            return undefined;
          }
          projection.project(target, offset, projected);
          framePoint.x = projected.x;
          framePoint.y = projected.y;
          framePoint.depth = projected.depth;
          framePoint.inFront = projected.inFront;
          framePoint.onScreen = projected.onScreen;
          const { scene, canvas, unitsX, unitsY } = projection;
          const rawX = projected.x,
            rawY = projected.y;
          if (!Number.isFinite(rawX) || !Number.isFinite(rawY) || projected.distance > maxDistance) {
            hideFrame();
            return undefined;
          }
          const part = area === 'safe' ? projection.safe : projection.screen;
          const drawn = boundsOf(holder);
          const width = Math.max(drawn.width, extentW, interaction ? hitSize.width * unitsX : 0),
            height = Math.max(drawn.height, extentH, interaction ? hitSize.height * unitsY : 0);
          const drawnX = drawn.x + drawn.width * anchorX,
            drawnY = drawn.y + drawn.height * anchorY;
          const left = part.x + margin.left * unitsX + width * anchorX,
            right = part.x + part.width - margin.right * unitsX - width * (1 - anchorX),
            top = part.y + margin.top * unitsY + height * anchorY,
            bottom = part.y + part.height - margin.bottom * unitsY - height * (1 - anchorY);
          if (!(part.width > 0 && part.height > 0 && right >= left && bottom >= top)) {
            hideFrame();
            return undefined;
          }
          // The scene centre is not the centre of a cropped intersection. Convert the original scene projection instead.
          const sceneCenterX = (scene.left + scene.width / 2 - canvas.left) * unitsX,
            sceneCenterY = (scene.top + scene.height / 2 - canvas.top) * unitsY;
          let dx = (rawX - sceneCenterX) / unitsX,
            dy = (rawY - sceneCenterY) / unitsY;
          if (Math.hypot(dx, dy) < 1e-6) dy = 1;
          if (batch) plannedAngle = Math.atan2(dy, dx);
          else angle = Math.atan2(dy, dx);
          let frameOpen = true;
          const feasible = (x: number, y: number): boolean =>
            frameOpen &&
            !disposed &&
            enabled &&
            (!batch || stillCurrent()) &&
            Number.isFinite(x) &&
            Number.isFinite(y) &&
            x >= left &&
            x <= right &&
            y >= top &&
            y <= bottom &&
            (projected.onScreen || clamp);
          // Apply a single admitted final placement to the native holder.
          function applyPlacement(x: number, y: number, preparedName?: string): void {
            holder.x = x - drawnX;
            holder.y = y - drawnY;
            holder.visible = true;
            awaitingPlacement = false;
            point.x = x;
            point.y = y;
            if (interaction) {
              const hit = { x: drawnX - width * anchorX, y: drawnY - height * anchorY, width, height };
              if (
                hit.x !== hitRect.x ||
                hit.y !== hitRect.y ||
                hit.width !== hitRect.width ||
                hit.height !== hitRect.height
              ) {
                hitRect = hit;
                holder.hitArea = hit;
              }
              const name = preparedName ?? currentName();
              if (holder.name !== name) holder.name = name;
            }
            admit();
          }
          // Frame-local overrides keep the exact original geometry constraints.
          function place(x: number, y: number): boolean {
            if (!feasible(x, y)) return false;
            if (batch) {
              framePoint.x = x;
              framePoint.y = y;
              plannedVisible = true;
              applyFinal = name => applyPlacement(x, y, name);
            } else applyPlacement(x, y);
            return true;
          }
          const inside = projected.onScreen && feasible(rawX, rawY);
          if (inside) place(rawX, rawY);
          else if (!clamp) hideFrame();
          else {
            const cx = markerClamp(sceneCenterX, left, right),
              cy = markerClamp(sceneCenterY, top, bottom);
            dx *= unitsX;
            dy *= unitsY;
            const sx = dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity,
              sy = dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity,
              k = Math.min(sx, sy);
            if (batch) plannedOnEdge = true;
            else onEdge = true;
            place(markerClamp(cx + dx * k, left, right), markerClamp(cy + dy * k, top, bottom));
          }
          if (!wantsCandidate) return undefined;
          const candidate = {
            marker: entry,
            rawPoint: projected,
            get rect() {
              return { x: framePoint.x - width * anchorX, y: framePoint.y - height * anchorY, width, height };
            },
            place,
            hide: () => {
              if (frameOpen && !disposed && (!batch || stillCurrent())) hideFrame();
            },
            toFront: () => {
              if (!frameOpen || disposed || holder.parent !== root) return;
              if (batch) {
                if (!stillCurrent()) return;
                batch.front.delete(holder);
                batch.front.set(holder, stillCurrent);
              } else root.setChildIndex(holder, root.numChildren - 1);
            },
            close: () => {
              frameOpen = false;
            }
          };
          return candidate;
        }
      };
      records.push(entry);
      if (interaction) hitRecords.set(holder, entry);
      return entry;
    },
    update(resolve, updateOptions) {
      if (closed) return;
      if (resolve !== undefined && typeof resolve !== 'function') throw markerInvalid('native marker resolver');
      if (
        updateOptions !== undefined &&
        (!updateOptions ||
          typeof updateOptions !== 'object' ||
          Array.isArray(updateOptions) ||
          (updateOptions.deferredPlacement !== undefined && typeof updateOptions.deferredPlacement !== 'boolean'))
      )
        throw markerInvalid('native marker update options');
      const deferred = updateOptions?.deferredPlacement === true;
      if (deferredUpdate || (deferred && updateDepth > 0)) throw markerInvalid('nested deferred marker update');
      updateDepth++;
      if (deferred) deferredUpdate = true;
      const batch: MarkerPlacementBatch | undefined = deferred ? { plans: [], front: new Map() } : undefined,
        candidates: (NativeScreenMarkerCandidate3D & { close?(): void })[] = [];
      try {
        const origin = parentOrigin();
        if (origin && !root.isDisposed && !batch) {
          root.x = -origin.x;
          root.y = -origin.y;
        }
        const frame = origin && !root.isDisposed ? projectionFrame() : undefined;
        for (const record of [...records]) {
          const candidate = record.update(frame, resolve !== undefined, batch);
          if (candidate) candidates.push(candidate);
        }
        if (frame && resolve) resolve(candidates, frame);
        if (batch && !closed && !root.isDisposed) {
          // The resolver is finished, even while we validate dynamic names.
          for (const candidate of candidates) candidate.close?.();
          // User-defined dynamic names must all be valid before committing placement.
          const commits = parentOrigin() ? batch.plans.map(prepare => prepare()) : [];
          if (closed || root.isDisposed) return;
          const latestOrigin = parentOrigin();
          if (!latestOrigin) {
            // An externally detached or no longer translation-only parent has no
            // valid native hit geometry, even if a resolver admitted a location.
            for (const record of [...records]) record.update(undefined, false);
          } else {
            root.x = -latestOrigin.x;
            root.y = -latestOrigin.y;
            for (const commit of commits) commit?.();
            // Applying the requested raises in sequence can transiently reorder
            // an otherwise unchanged layer. Compute and write its final order only.
            if (!root.isDisposed && batch.front.size > 0) {
              const raised = [...batch.front]
                .filter(([holder, current]) => current() && holder.parent === root)
                .map(([holder]) => holder);
              const front = new Set<DisplayObject>(raised),
                order: DisplayObject[] = [];
              for (let i = 0; i < root.numChildren; i++) {
                const child = root.getChildAt(i);
                if (child && !front.has(child)) order.push(child);
              }
              order.push(...raised);
              for (let i = 0; i < order.length; i++)
                if (root.getChildAt(i) !== order[i]) root.setChildIndex(order[i]!, i);
            }
          }
        }
      } finally {
        for (const candidate of candidates) candidate.close?.();
        updateDepth--;
        if (deferred) deferredUpdate = false;
      }
    },
    dispose() {
      if (closed) return;
      closed = true;
      scope.signal.removeEventListener('abort', retire);
      let failed = false,
        error: unknown;
      for (const entry of [...records]) {
        try {
          entry.dispose();
        } catch (cause) {
          if (!failed) {
            failed = true;
            error = cause;
          }
        }
      }
      if (!stageRetires) {
        try {
          root.dispose();
        } catch (cause) {
          if (!failed) {
            failed = true;
            error = cause;
          }
        }
      }
      if (failed) throw error;
    }
  };
  const retire = () => layer.dispose();
  scope.signal.addEventListener('abort', retire, { once: true });
  return layer;
}
