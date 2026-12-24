import { projectToViewport3D } from '@egret/3d';
import type { Game } from './scenes/paper.ts';
import { H, W } from './stage.ts';

/**
 * The street is drawn with `fit: 'expand'`: a phone or a wide monitor shows more of the fog on both sides of the
 * 960 × 540 design, and no bars. Whatever belongs to a corner hangs on a layer of that corner. The layer keeps clear of
 * the notch and the rounded corners, and the things on it are placed as on the design.
 */
export type Layer = ReturnType<Game['sprite']>;
export type Side = 'left' | 'middle' | 'right';
export type Rim = 'top' | 'middle' | 'bottom';

let placements: (() => void)[] = [];

/** A screen starts with nothing placed. */
export function clearEdges() { placements = []; }

/** `play3d` calls this through its `arrange` whenever the window changes. */
export function placeEdges() { for (const place of placements) place(); }

/** Runs `place` now and after each change of the window, for as long as this screen is shown. */
export function onWindow(place: () => void) {
  placements.push(place);
  place();
}

/** `safe` keeps clear of the notch and is meant for words and controls. `screen` is the whole window, for a picture that runs off its edge. */
export type Area = 'safe' | 'screen';

/** How far the window reaches past the design: below 0 on the left and above, over 0 on the right and below. */
export function spare(g: Game, area: Area = 'safe') {
  const { x, y, width, height } = g[area];
  return { left: x, right: x + width - W, top: y, bottom: y + height - H };
}

/** How far a layer of this corner is moved from the design. */
export function shift(g: Game, side: Side, rim: Rim, area?: Area) {
  const edge = spare(g, area);
  return { x: side === 'middle' ? 0 : edge[side], y: rim === 'middle' ? 0 : edge[rim] };
}

export function corner(g: Game, side: Side, rim: Rim, parent: Layer = g.ui, area?: Area): Layer {
  const layer = g.sprite(undefined, parent);
  onWindow(() => {
    if (layer.isDisposed) return;
    const { x, y } = shift(g, side, rim, area);
    layer.x = x;
    layer.y = y;
  });
  return layer;
}

type Placed = { x: number; y: number; scaleX: number; scaleY: number; readonly isDisposed: boolean };

/** Keeps a picture centred on (480, 270) and made for the 960 × 540 design over the whole window, never stretched. */
export function coverWindow(g: Game, node: Placed) {
  const width = node.scaleX, height = node.scaleY;
  onWindow(() => {
    if (node.isDisposed) return;
    const { screen } = g, size = Math.max(screen.width / W, screen.height / H);
    node.x = screen.x + screen.width / 2;
    node.y = screen.y + screen.height / 2;
    node.scaleX = width * size;
    node.scaleY = height * size;
  });
}

/** Paints again for each shape of the window: a shade, or a bar that runs from edge to edge. */
export function windowPaint(g: Game, parent: Layer, paint: (p: Layer['graphics'], screen: Game['screen']) => void) {
  const node = g.sprite(undefined, parent);
  node.touchEnabled = false;
  onWindow(() => {
    if (node.isDisposed) return;
    paint(node.graphics.clear(), g.screen);
  });
  return node;
}

const seen = { x: 0, y: 0, depth: 0, inFront: false, onScreen: false };
/** Where a point of the street stands in the interface, whatever the shape of the window. */
export function place(g: Game, point: readonly number[], out = seen) {
  const { x, y, width, height } = g.screen;
  projectToViewport3D(g.camera.node, point, width, height, out);
  out.x += x;
  out.y += y;
  return out;
}
