import type { Game } from './data.ts';
import { W, H } from './stage.ts';

/**
 * `play3d` draws with `fit: 'expand'`, so a phone or a wide monitor shows more than the 960 × 540 design: more sea
 * and sky, no bars. Whatever belongs to a corner of the screen hangs on a layer of that corner, which keeps clear of
 * the notch and the rounded corners, and is placed there as on the design.
 */
export type Layer = ReturnType<Game['sprite']>;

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

/** How far the usable part of the window reaches past the design: below 0 on the left and above, over 0 on the right and below. */
export function spare(g: Game) {
    const { x, y, width, height } = g.safe;
    return { left: x, right: x + width - W, top: y, bottom: y + height - H };
}

export function corner(g: Game, side: 'left' | 'middle' | 'right', rim: 'top' | 'bottom'): Layer {
    const layer = g.sprite(undefined, g.ui);
    onWindow(() => {
        const edge = spare(g);
        layer.x = side === 'middle' ? 0 : edge[side];
        layer.y = edge[rim];
    });
    return layer;
}

/**
 * A layer for what stands between a bar at the top and the buttons at the foot, from row `from` to row `to` of the
 * design. Where the home bar of a phone leaves less room than that, the layer shrinks to it.
 */
export function between(g: Game, from: number, to: number): Layer {
    const layer = g.sprite(undefined, g.ui);
    onWindow(() => {
        const edge = spare(g), size = Math.min(1, (to + edge.bottom - from - edge.top) / (to - from));
        layer.scaleX = layer.scaleY = size;
        layer.x = W / 2 * (1 - size);
        layer.y = from + Math.max(edge.top, (edge.top + edge.bottom) / 2) - from * size;
    });
    return layer;
}

type Placed = { x: number; y: number; scaleX: number; scaleY: number; readonly isDisposed: boolean };

/** Lays a plate of the design, `height` high from `y`, across the whole window and on past the edge it lies against. */
export function acrossWindow(g: Game, node: Placed, y: number, height: number, rim: 'top' | 'bottom') {
    onWindow(() => {
        if (node.isDisposed) return;
        const { screen } = g, edge = spare(g);
        const from = rim === 'top' ? screen.y : y + edge.bottom, to = rim === 'top' ? y + height + edge.top : screen.y + screen.height;
        node.x = screen.x + screen.width / 2;
        node.y = (from + to) / 2;
        node.scaleX = screen.width / W;
        node.scaleY = (to - from) / height;
    });
}

/** Keeps a picture or a plate made for the 960 × 540 design over the whole window; `even` does it without stretching. */
export function coverWindow(g: Game, node: Placed, even = true) {
    const width = node.scaleX, height = node.scaleY;
    onWindow(() => {
        if (node.isDisposed) return;
        const { screen } = g, across = screen.width / W, down = screen.height / H, both = Math.max(across, down);
        node.x = screen.x + screen.width / 2;
        node.y = screen.y + screen.height / 2;
        node.scaleX = width * (even ? both : across);
        node.scaleY = height * (even ? both : down);
    });
}
