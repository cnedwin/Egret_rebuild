import { createImageData2D } from '@egret/contracts';
import type { CancellationSignal, ImageData2D } from '@egret/contracts';
import { EgretError } from '@egret/runtime';
import type {
  TextLineMetricsInput,
  TextMeasureContext,
  TextRasterContext,
  TextRasterPlan,
  TextRasterProvider,
  TextRasterRequest
} from '@egret/engine/text';

import type { CanvasWorkSchedule } from './browserTextWork.js';
import { cssFontFamilies, firstCssFontFamily } from './cssFontFamilies.js';

// This adapter owns transient surfaces only. The existing cache remains the
// authority for requests, plan issuance, generations, budgets and image delivery.
type TextContext = CanvasRenderingContext2D & { lang: string };
interface PlanState {
  used: boolean;
  busy: boolean;
  quarantined: boolean;
  cleanupCause: unknown;
  measureReadbackHint: boolean | undefined;
  rasterReadbackHint: boolean | undefined;
}

function cancelled(signal: CancellationSignal): void {
  if (signal.aborted) throw new EgretError('WEB_TEXT_CANCELLED', { cause: signal.reason });
}

function fontFor(request: TextRasterRequest, families = cssFontFamilies(request.fontFamily)): string {
  // T1 excludes control characters. The family is a CSS list: its names are quoted, its generic families are not.
  return `${request.fontStyle} ${request.fontWeight} ${request.fontSize}px ${families}`;
}
/** The font of the list's first family alone, for a canvas that takes no list; undefined for a list of one family. */
function firstFontFor(request: TextRasterRequest): string | undefined {
  const first = firstCssFontFamily(request.fontFamily);
  return first === undefined ? undefined : fontFor(request, first);
}

function ready(document: Document, font: string, request: TextRasterRequest): void {
  // Readiness cannot certify a face's identity or glyph coverage. Applications
  // own their fonts and explicitly invalidate every affected cache on change.
  if (!document.fonts.check(font, request.text)) throw new EgretError('WEB_TEXT_FONT_NOT_READY');
}

// Only contexts created here and branded by the canvas's own DOM realm may
// use intrinsic defaults that Safari does not expose as JavaScript properties.
const nativeSurfaces = new WeakSet<TextContext>();
const intrinsicDefaults: Partial<Record<keyof TextContext, unknown>> = {
  fontKerning: 'auto',
  fontStretch: 'normal',
  fontVariantCaps: 'normal',
  textRendering: 'auto',
  filter: 'none'
};

function identifyNativeSurface(context: TextContext, canvas: HTMLCanvasElement): void {
  const realm = canvas.ownerDocument?.defaultView;
  if (
    !realm ||
    typeof realm.HTMLCanvasElement !== 'function' ||
    typeof realm.CanvasRenderingContext2D !== 'function' ||
    !(canvas instanceof realm.HTMLCanvasElement) ||
    !(context instanceof realm.CanvasRenderingContext2D)
  )
    return;
  // Calling the platform getter also checks the underlying Web IDL brand.
  const getter = Object.getOwnPropertyDescriptor(realm.CanvasRenderingContext2D.prototype, 'canvas')?.get;
  if (getter && getter.call(context) === canvas) nativeSurfaces.add(context);
}

function setState<K extends keyof TextContext>(context: TextContext, key: K, value: TextContext[K]): void {
  if (!(key in context)) {
    if (nativeSurfaces.has(context)) {
      if (key === 'lang' && typeof value === 'string') {
        context.canvas.lang = value;
        if (context.canvas.lang === value) return;
      }
      if (Object.hasOwn(intrinsicDefaults, key) && intrinsicDefaults[key] === value) return;
    }
    throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
  }
  context[key] = value;
  if (context[key] !== value) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
}

function drawingState(context: TextContext, request: TextRasterRequest, font: string, compatible: boolean): void {
  // A fresh canvas already has the specified defaults. Older WebKit may not expose
  // their setters; use those native defaults only for the game-label convenience.
  // The strict WC1 provider still certifies every explicit state.
  const defaultState = <K extends keyof TextContext>(key: K, value: TextContext[K]): void => {
    if (compatible && !(key in context)) return;
    setState(context, key, value);
  };
  // A legal font setter serializes canonically, so string equality with the
  // input is not a support test. A distinct, below-T1-size sentinel detects an
  // ignored assignment without creating another Canvas or parsing CSS ourselves.
  if (!('font' in context)) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
  context.font = '0.5px serif';
  const sentinel = context.font;
  const refused = (): boolean =>
    typeof context.font !== 'string' || context.font.length === 0 || context.font === sentinel;
  context.font = font;
  // A game label on a canvas that takes no family list keeps the list's first family, the one family it always drew
  // with. Measure and raster make the same choice on the same canvas, so the plan and the pixels agree.
  const first = compatible && refused() ? firstFontFor(request) : undefined;
  if (first !== undefined) context.font = first;
  if (refused()) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
  defaultState('lang', request.locale);
  setState(context, 'direction', request.direction);
  setState(context, 'textAlign', 'left');
  setState(context, 'textBaseline', 'alphabetic');
  defaultState('fontKerning', 'auto');
  defaultState('fontStretch', 'normal');
  defaultState('fontVariantCaps', 'normal');
  defaultState('letterSpacing', '0px');
  defaultState('wordSpacing', '0px');
  defaultState('textRendering', 'auto');
  setState(context, 'globalAlpha', 1);
  setState(context, 'globalCompositeOperation', 'source-over');
  defaultState('filter', 'none');
  setState(context, 'shadowBlur', 0);
  setState(context, 'shadowOffsetX', 0);
  setState(context, 'shadowOffsetY', 0);
  setState(context, 'shadowColor', 'rgba(0, 0, 0, 0)');
  if (request.strokeWidth !== undefined) {
    setState(context, 'lineWidth', request.strokeWidth * 2);
    setState(context, 'lineJoin', 'round');
    setState(context, 'strokeStyle', `#${(request.strokeColor ?? 0).toString(16).padStart(6, '0')}`);
  }
  setState(context, 'fillStyle', `#${request.fillColor.toString(16).padStart(6, '0')}`);
}

function scalar(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1048576) {
    throw new RangeError('Canvas text metric must be finite and within T1 magnitude');
  }
  return value;
}

type Shadow = NonNullable<TextRasterRequest['shadow']>;
/** How far a shadow's blur reaches past its shape: three deviations of a Gaussian whose deviation is half the blur. */
const shadowSpread = (shadow: Shadow): number => (shadow.blur ?? 0) * 1.5;

function lineMetrics(metrics: TextMetrics, strokeWidth = 0, shadow?: Shadow): TextLineMetricsInput {
  const advance = scalar(metrics.width);
  const left = -scalar(metrics.actualBoundingBoxLeft);
  const top = -scalar(metrics.actualBoundingBoxAscent);
  const right = scalar(metrics.actualBoundingBoxRight);
  const bottom = scalar(metrics.actualBoundingBoxDescent);
  if (advance < 0 || left > right || top > bottom) throw new RangeError('Canvas text metric ordering invalid');
  const hasInk = left < right && top < bottom;
  // Native signed zero belongs to raw evidence. T1 requires four canonical
  // zero extents for inkless lines, even if the native empty edge is nonzero.
  if (!hasInk) return { advance, hasInk, inkLeft: 0, inkTop: 0, inkRight: 0, inkBottom: 0 };
  let inkLeft = left - strokeWidth,
    inkTop = top - strokeWidth,
    inkRight = right + strokeWidth,
    inkBottom = bottom + strokeWidth;
  if (shadow !== undefined) {
    // The shadow is the inked shape moved by its offset and spread by its blur; the ink holds both.
    const spread = shadowSpread(shadow),
      dx = shadow.offsetX ?? 0,
      dy = shadow.offsetY ?? 0;
    inkLeft = Math.min(inkLeft, inkLeft + dx - spread);
    inkTop = Math.min(inkTop, inkTop + dy - spread);
    inkRight = Math.max(inkRight, inkRight + dx + spread);
    inkBottom = Math.max(inkBottom, inkBottom + dy + spread);
  }
  return { advance, hasInk, inkLeft, inkTop, inkRight, inkBottom };
}

/**
 * Paints the shadow of every line, alone. A canvas shadow ignores the transform, so its offset and blur are scaled by
 * the raster's density here, and the shadow looks the same at every density. The glyphs themselves are drawn a whole
 * raster to the left, where none of them lands, and their shadow is thrown back by that distance. It is cast opaque, so
 * that the shadows of an outline and its fill do not darken where they overlap, and then made as transparent as it was
 * asked.
 */
function paintShadow(
  canvas: TextContext,
  plan: TextRasterPlan,
  placement: NonNullable<TextRasterPlan['metrics']['raster']>,
  shadow: Shadow
): void {
  const { request } = plan;
  const density = placement.density,
    away = placement.width + 16;
  setState(canvas, 'shadowColor', `#${shadow.color.toString(16).padStart(6, '0')}`);
  setState(canvas, 'shadowBlur', (shadow.blur ?? 0) * density);
  setState(canvas, 'shadowOffsetX', (shadow.offsetX ?? 0) * density + away);
  setState(canvas, 'shadowOffsetY', (shadow.offsetY ?? 0) * density);
  canvas.setTransform(density, 0, 0, density, -placement.pixelLeft - away, -placement.pixelTop);
  for (const line of plan.metrics.lines) {
    const text = request.text.slice(line.source.start, line.source.end);
    if (request.strokeWidth !== undefined) canvas.strokeText(text, 0, line.baselineY);
    canvas.fillText(text, 0, line.baselineY);
  }
  setState(canvas, 'shadowBlur', 0);
  setState(canvas, 'shadowOffsetX', 0);
  setState(canvas, 'shadowOffsetY', 0);
  setState(canvas, 'shadowColor', 'rgba(0, 0, 0, 0)');
  const alpha = shadow.alpha ?? 1;
  if (alpha < 1) {
    // Only the shadow is on the surface yet: keeping what lies under an opaque rectangle at this alpha scales it.
    canvas.setTransform(1, 0, 0, 1, 0, 0);
    setState(canvas, 'globalCompositeOperation', 'destination-in');
    setState(canvas, 'globalAlpha', alpha);
    canvas.fillRect(0, 0, placement.width, placement.height);
    setState(canvas, 'globalAlpha', 1);
    setState(canvas, 'globalCompositeOperation', 'source-over');
  }
}

function surface<T>(
  document: Document,
  width: number,
  height: number,
  work: (context: TextContext, readbackHint: boolean | undefined) => T,
  cleanupFailure: (errors: readonly unknown[], failed: boolean, cause: unknown) => unknown,
  reportSuccessfulCleanupAtRelease = false,
  gameLocale?: string
): T {
  let canvas: HTMLCanvasElement | undefined;
  let context: TextContext | undefined;
  let value: T | undefined;
  let failed = false;
  let cause: unknown;
  const cleanupErrors: unknown[] = [];
  try {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    if (gameLocale !== undefined) canvas.lang = gameLocale;
    if (canvas.width !== width || canvas.height !== height) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
    // The hint must precede the surface's very first context acquisition.
    context =
      (canvas.getContext('2d', { alpha: true, colorSpace: 'srgb', willReadFrequently: true }) as TextContext | null) ??
      undefined;
    if (context === undefined) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
    const attributes = typeof context.getContextAttributes === 'function' ? context.getContextAttributes() : undefined;
    identifyNativeSurface(context, canvas);
    if (gameLocale === undefined) {
      // Retain the native-surface checks for the strict provider.
      if (attributes?.colorSpace !== 'srgb') throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
      if (
        attributes.alpha !== true &&
        !(
          attributes.alpha === undefined &&
          nativeSurfaces.has(context) &&
          context.getImageData(0, 0, 1, 1).data[3] === 0
        )
      ) {
        throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
      }
    } else if (
      (attributes?.alpha !== undefined && attributes.alpha !== true) ||
      (attributes?.colorSpace !== undefined && attributes.colorSpace !== 'srgb')
    ) {
      // Game labels also accept omitted default reports; explicit incompatible values are never admitted.
      throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
    }
    const readbackHint =
      typeof attributes?.willReadFrequently === 'boolean' ? attributes.willReadFrequently : undefined;
    value = work(context, readbackHint);
  } catch (error) {
    failed = true;
    cause = error;
  } finally {
    // Both resets are attempted even when the first throws. Retire local
    // references regardless; successful logical cleanup is not a GC claim.
    if (canvas !== undefined) {
      try {
        canvas.width = 0;
        if (canvas.width !== 0) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
      } catch (error) {
        cleanupErrors.push(error);
      }
      try {
        canvas.height = 0;
        if (canvas.height !== 0) throw new EgretError('WEB_TEXT_STATE_UNSUPPORTED');
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    context = undefined;
    canvas = undefined;
  }
  if (cleanupErrors.length !== 0) {
    const failure = cleanupFailure(cleanupErrors, failed, cause);
    // Only a completed raster can return its internal copy to T1. Its
    // quarantined plan then fails release before any public delivery.
    // An operation throw, including undefined, always remains primary.
    if (failed || !reportSuccessfulCleanupAtRelease) throw failure;
  }
  if (failed) throw cause;
  return value as T;
}

export interface CanvasTextRasterProviderOptions {
  /** Optional shared browser budget for actual Canvas measurements and readbacks. */
  readonly schedule?: CanvasWorkSchedule;
  /** Game labels may use native defaults omitted by older Canvas implementations; strict WC1 is the default. */
  readonly compatibility?: 'game-labels';
}

/** Caller-owned fonts and explicit cache invalidation; no font loading. */
export function createCanvasTextRasterProvider(options: CanvasTextRasterProviderOptions = {}): TextRasterProvider {
  if (
    options === null ||
    typeof options !== 'object' ||
    (options.schedule !== undefined && typeof options.schedule !== 'function') ||
    (options.compatibility !== undefined && options.compatibility !== 'game-labels')
  )
    throw new EgretError('WEB_TEXT_PROVIDER_INVALID');
  const schedule = options.schedule;
  const compatible = options.compatibility === 'game-labels';
  let owner: Document | undefined;
  try {
    if (
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      window.document === document &&
      typeof document.createElement === 'function' &&
      typeof document.fonts?.check === 'function' &&
      typeof HTMLCanvasElement === 'function' &&
      // No CanvasRenderingContext2D is asked for: a WeChat mini game gives 2D contexts from wx.createCanvas() with no
      // such name on its global. The context each surface gets is checked where it is made, and the factory makes none.
      typeof HTMLCanvasElement.prototype.getContext === 'function'
    )
      owner = document;
  } catch (cause) {
    throw new EgretError('WEB_TEXT_UNAVAILABLE', { cause });
  }
  if (owner === undefined) throw new EgretError('WEB_TEXT_UNAVAILABLE');
  const capturedDocument = owner;

  // One provider can serve several caches. Quarantined slots are never refunded.
  let occupied = 0;
  const plans = new WeakMap<TextRasterPlan, PlanState>();
  const released = new WeakSet<TextRasterPlan>();
  const provider: TextRasterProvider = Object.freeze({
    identity: compatible ? 'egret.canvas-text.game-labels' : 'egret.canvas-text.wc1',
    supportsStroke: true,
    supportsShadow: true,
    profile: 'canvas-explicit-lines-v1',
    async measure(
      this: TextRasterProvider,
      request: TextRasterRequest,
      context: TextMeasureContext
    ): Promise<TextRasterPlan> {
      if (this !== provider) throw new EgretError('WEB_TEXT_PROVIDER_INVALID');
      if (occupied >= 4) throw new EgretError('WEB_TEXT_PLAN_LIMIT');
      occupied++;
      let issued: TextRasterPlan | undefined;
      let quarantined = false;
      try {
        cancelled(context.signal);
        if (
          request.providerIdentity !== provider.identity ||
          request.profile !== provider.profile ||
          request.fontGeneration !== context.fontGeneration
        )
          throw new EgretError('WEB_TEXT_PLAN_INVALID');
        const work = () => {
          cancelled(context.signal);
          const font = fontFor(request);
          ready(capturedDocument, font, request);
          cancelled(context.signal);
          return surface(
            capturedDocument,
            1,
            1,
            (canvas, readbackHint) => {
              drawingState(canvas, request, font, compatible);
              canvas.setTransform(1, 0, 0, 1, 0, 0);
              const lines = request.sourceLines.map(line =>
                lineMetrics(
                  canvas.measureText(request.text.slice(line.start, line.end)),
                  request.strokeWidth,
                  request.shadow
                )
              );
              cancelled(context.signal);
              // Exactly one authentic invocation issuer owns all plan geometry.
              issued = context.createPlan({ baselineOffset: request.fontSize, lines });
              plans.set(issued, {
                used: false,
                busy: true,
                quarantined: false,
                cleanupCause: undefined,
                measureReadbackHint: readbackHint,
                rasterReadbackHint: undefined
              });
              cancelled(context.signal);
              return issued;
            },
            (errors, failed, cause) => {
              quarantined = true;
              if (issued === undefined)
                return new EgretError('WEB_TEXT_CLEANUP_FAILED', {
                  cause: failed ? cause : errors[0],
                  cleanupErrors: errors
                });
              const state = plans.get(issued)!;
              state.quarantined = true;
              state.cleanupCause = errors[0];
              return failed ? cause : errors[0];
            },
            false,
            compatible ? request.locale : undefined
          );
        };
        const plan = schedule === undefined ? work() : await schedule(work, context.signal);
        cancelled(context.signal);
        return plan;
      } finally {
        if (issued !== undefined) plans.get(issued)!.busy = false;
        if (issued === undefined && !quarantined) occupied--;
      }
    },
    async rasterize(
      this: TextRasterProvider,
      plan: TextRasterPlan,
      context: TextRasterContext
    ): Promise<ImageData2D | undefined> {
      if (this !== provider) throw new EgretError('WEB_TEXT_PROVIDER_INVALID');
      const state = plans.get(plan);
      if (state === undefined || state.used || state.busy || state.quarantined)
        throw new EgretError('WEB_TEXT_PLAN_INVALID');
      // Consume before reading caller-visible context state: a failed raster
      // attempt is not a retry port, and reentry cannot overlap this plan.
      state.used = true;
      state.busy = true;
      try {
        const request = plan.request;
        const placement = plan.metrics.raster;
        const bytes = placement?.byteLength ?? 0;
        if (
          context.fontGeneration !== request.fontGeneration ||
          context.reservedImageBytes !== bytes ||
          context.reservedScratchBytes !== 2 * bytes
        )
          throw new EgretError('WEB_TEXT_PLAN_INVALID');
        cancelled(context.signal);
        const work = () => {
          cancelled(context.signal);
          const font = fontFor(request);
          ready(capturedDocument, font, request);
          cancelled(context.signal);
          if (placement === undefined) return undefined;
          return surface(
            capturedDocument,
            placement.width,
            placement.height,
            (canvas, readbackHint) => {
              state.rasterReadbackHint = readbackHint;
              drawingState(canvas, request, font, compatible);
              if (request.shadow !== undefined) paintShadow(canvas, plan, placement, request.shadow);
              // The plan's density: the request's, or a lower one when the text would not fit a raster at it.
              const density = placement.density;
              canvas.setTransform(density, 0, 0, density, -placement.pixelLeft, -placement.pixelTop);
              for (const line of plan.metrics.lines) {
                const text = request.text.slice(line.source.start, line.source.end);
                if (request.strokeWidth !== undefined) canvas.strokeText(text, 0, line.baselineY);
                canvas.fillText(text, 0, line.baselineY);
              }
              cancelled(context.signal);
              const pixels = canvas.getImageData(0, 0, placement.width, placement.height);
              if (
                pixels.width !== placement.width ||
                pixels.height !== placement.height ||
                !(pixels.data instanceof Uint8ClampedArray) ||
                !(pixels.data.buffer instanceof ArrayBuffer) ||
                pixels.data.byteLength !== bytes ||
                (pixels.colorSpace !== 'srgb' && !(compatible && pixels.colorSpace === undefined))
              ) {
                throw new TypeError('Canvas text readback must be exact tight sRGB rgba8 bytes');
              }
              cancelled(context.signal);
              // A view allocates no second pixel buffer. The existing public
              // image constructor makes the one owned immutable pixel copy.
              const view = new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength);
              const result = createImageData2D({ width: placement.width, height: placement.height, pixels: view });
              cancelled(context.signal);
              return result;
            },
            (errors, failed, cause) => {
              state.quarantined = true;
              state.cleanupCause = errors[0];
              return failed ? cause : errors[0];
            },
            true,
            compatible ? request.locale : undefined
          );
        };
        const image = schedule === undefined ? work() : await schedule(work, context.signal);
        cancelled(context.signal);
        return image;
      } finally {
        state.busy = false;
      }
    },
    release(this: TextRasterProvider, plan: TextRasterPlan): void {
      if (this !== provider) throw new EgretError('WEB_TEXT_PROVIDER_INVALID');
      const state = plans.get(plan);
      if (state === undefined) {
        if (released.has(plan)) return;
        throw new EgretError('WEB_TEXT_PLAN_INVALID');
      }
      if (state.busy) throw new EgretError('WEB_TEXT_PLAN_INVALID');
      // Close identity before reporting failure. A release reentry/repeat
      // cannot refund quarantine or expose this plan to another raster.
      plans.delete(plan);
      released.add(plan);
      if (state.quarantined) throw state.cleanupCause;
      occupied--;
    }
  });
  return provider;
}
