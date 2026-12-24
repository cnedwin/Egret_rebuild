// SPDX-License-Identifier: Apache-2.0
// What the page tells a game of the surface that it fills. Pure arithmetic in pixels of the window: Index.ets measures.
import type resourceManager from '@ohos.resourceManager';
import type window from '@ohos.window';

/** Whether the exporter gave the game the whole window. A project of an earlier one says nothing, and its game keeps its shape. */
export function fillsWindow(resources: resourceManager.ResourceManager): boolean {
  try { return resources.getRawFileContentSync('viewport.txt')[0] === 0x31; } catch { return false; }
}

export interface MeasuredSurface {
  width: number;
  height: number;
  /** Pixels in one unit of the screen. */
  density: number;
  /** The place of the surface in its window. */
  x: number;
  y: number;
  windowWidth: number;
  windowHeight: number;
  /** What the system bars, the cutout and the navigation indicator cover at the edges of the window. */
  covered: window.AvoidArea[];
}
export interface SurfaceViewport {
  /** Grows by one with each change. */
  revision: number;
  width: number;
  height: number;
  density: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const within = (value: number, limit: number): number => Math.max(0, Math.min(Math.round(value), limit));
const size = (value: number): boolean => Number.isFinite(value) && value >= 1 && value <= 16384;
/**
 * How far a covered strip reaches into the window from the edge that it lies at. A cutout begins a little within. A strip
 * that lies far from the edge was measured in the shape that the window had, or will have: it is as deep in this one.
 */
const reach = (depth: number, across: number, far: number): number =>
  depth > 0 && across > 0 ? (far > depth && far <= 3 * depth ? far : depth) : 0;

/**
 * The surface as it is now, or `previous` where nothing has changed or nothing can be measured yet. The insets are what
 * the bars and the cutout cover of the surface itself, wherever it lies in the window.
 */
export function measureSurface(previous: SurfaceViewport | undefined, surface: MeasuredSurface): SurfaceViewport | undefined {
  const width = Math.round(surface.width), height = Math.round(surface.height), density = surface.density;
  if (!size(width) || !size(height) || !size(surface.windowWidth) || !size(surface.windowHeight) ||
    !Number.isFinite(density) || density <= 0 || density > 16) return previous;
  // A window that shrinks may do so before its page. A keyboard pushes the page up, and the game with it: its stage stays as it was.
  const windowWidth = Math.max(width, surface.windowWidth), windowHeight = Math.max(height, surface.windowHeight);
  const x = within(surface.x, windowWidth - width), y = within(surface.y, windowHeight - height);
  let left = 0, top = 0, right = 0, bottom = 0;
  for (const area of surface.covered) {
    const a = area.leftRect, b = area.topRect, c = area.rightRect, d = area.bottomRect;
    left = Math.max(left, reach(a.width, a.height, a.left + a.width));
    top = Math.max(top, reach(b.height, b.width, b.top + b.height));
    right = Math.max(right, reach(c.width, c.height, windowWidth - c.left));
    bottom = Math.max(bottom, reach(d.height, d.width, windowHeight - d.top));
  }
  left = within(left - x, width);
  top = within(top - y, height);
  right = within(x + width - windowWidth + right, width - left);
  bottom = within(y + height - windowHeight + bottom, height - top);
  // A game has to lie somewhere, also on a surface that is no larger than what covers it.
  if (left + right >= width) left = right = 0;
  if (top + bottom >= height) top = bottom = 0;
  if (previous !== undefined && previous.width === width && previous.height === height && previous.density === density &&
    previous.left === left && previous.top === top && previous.right === right && previous.bottom === bottom) return previous;
  const next: SurfaceViewport = {
    revision: previous === undefined ? 1 : previous.revision + 1,
    width: width, height: height, density: density, left: left, top: top, right: right, bottom: bottom
  };
  return next;
}
