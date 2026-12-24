import { createGestures } from '@egret/engine/input';
import type { Game, Wing } from './data.ts';
import type { Camera } from './state.ts';
import type { Content } from './content.ts';
import { orbit, zoom, pickPlot } from './camera.ts';
import { acrossWindow, coverWindow, type Layer } from './edges.ts';
import { interfaceTheme, ink, ivory } from './uiTheme.ts';
export { interfaceTheme, ink, ivory, muted, amber, blue } from './uiTheme.ts';

export function panel(g: Game, x: number, y: number, width: number, height: number, color = ink, opacity = .95, layer: Layer = g.ui) {
    const box = g.rect(x + width / 2, y + height / 2, width, height, color, layer);
    // Draw only the long plates. Short bars also use panel() for fills and selection.
    if (color === ink && width >= 300 && height >= 55) {
        const left = -width / 2, top = -height / 2, right = -left, bottom = -top;
        const p = box.graphics.clear();
        p.beginLinearGradientFill(left, top, right, bottom, [
            {offset: 0, color: 0x12415d}, {offset: .54, color: ink}, {offset: 1, color: 0x07192f}
        ]).moveTo(left, top).lineTo(right - 12, top).lineTo(right, top + 12)
            .lineTo(right, bottom).lineTo(left + 12, bottom).lineTo(left, bottom - 12).endFill();
        p.lineStyle(1, 0xffdc91, .84).moveTo(left + 3, top + 2)
            .lineTo(right - 13, top + 2).lineTo(right - 2, top + 13);
        p.lineStyle(1, 0x8cdae7, .65).moveTo(left + 2, bottom - 12)
            .lineTo(left + 13, bottom - 2).lineTo(left + 63, bottom - 2);
    }
    box.alpha = opacity;
    return box;
}

/** The dark that outlines words lying on the picture itself, and how far it reaches past the letters. */
export const outline = 0x04131f;
export interface LabelLook {
    readonly layer?: Layer;
    /** Stage units of outline around the letters: 0 on a plate, 4 or more on cloud, stone and fire. */
    readonly stroke?: number;
}

export function label(g: Game, words: string, x: number, y: number, size = 24, color = ivory, bold = false,
    align: 'left' | 'center' | 'right' = 'left', look: LabelLook = {}) {
    const font = interfaceTheme.font;
    const tier = size >= 40 ? font.display : size >= 26 ? font.title : size >= 20 ? font.body : font.caption;
    // No font is named here: the game's own list ends in the sans serif each system has. Words that change, as the
    // count to the next wave, keep their last picture until the new one is ready and never blink.
    return g.text(words, { x, y, size: tier, layer: look.layer ?? g.ui, color, bold, align, retainLastText: true,
        ...(look.stroke ? { stroke: look.stroke, strokeColor: outline } : {}) });
}

/** One piece of a line: the words around a figure, the figure that was, or the one that matters. */
export interface Piece {
    /** A space at either end keeps the piece apart from the next one; a unit such as "%" follows without. */
    readonly text: string;
    readonly color?: number;
    /** The figure to look at: larger, heavier and outlined. */
    readonly strong?: boolean;
    /** A size of its own, for a figure on a plate that needs no outline. */
    readonly size?: number;
}

type Words = ReturnType<Game['text']>;

/**
 * Runs `lay` again once the words that were just set are drawn. Words that keep their last picture keep its width as
 * well until the new one is ready, so what is laid out by their width is laid out twice: at once, and then.
 */
function settled(text: Words, lay: () => void) {
    text.ready.then(lay, lay);
}

/** Narrows words to the room they have, whatever they say now. With `squeeze` they stay as tall as they were. */
export function fit(text: Words, room: number, squeeze = false) {
    const lay = () => {
        if (text.isDisposed) return;
        // `width` counts the scale the words have already.
        text.scaleX = Math.min(1, room / Math.max(1, text.width / text.scaleX));
        if (!squeeze) text.scaleY = text.scaleX;
    };
    lay();
    settled(text, lay);
}

/**
 * One line set in several looks, as in "Power 18 → 27" with the 27 larger and lit. `game.text` draws a string in a
 * single look, so each piece is a text of its own, set one after the other by its width.
 */
export function figures(g: Game, x: number, y: number, look: LabelLook & { readonly size?: number } = {}) {
    const size = look.size ?? interfaceTheme.font.body, large = Math.round(size * 1.34), space = size * .3;
    const row = g.sprite(undefined, look.layer ?? g.ui);
    row.x = x;
    row.y = y;
    const texts: Words[] = [];
    let shown = '', line: readonly Piece[] = [];
    const lay = () => {
        if (row.isDisposed || texts.some(text => text.isDisposed)) return;
        // From picture to picture: the outline of the large figure counts in its width, a space at an end does not.
        let at = -(texts[0]?.stroke ?? 0);
        line.forEach((piece, i) => {
            const text = texts[i];
            if (piece.text.startsWith(' ')) at += space;
            text.x = at + text.stroke;
            at += text.width + (piece.text.endsWith(' ') ? space : 0);
        });
    };
    return {
        row,
        set(pieces: readonly Piece[]) {
            const key = JSON.stringify(pieces);
            if (key === shown) return;
            shown = key;
            line = pieces;
            pieces.forEach((piece, i) => {
                const text = texts[i] ??= g.text('', { x: 0, y: 0, size, bold: true, layer: row, strokeColor: outline, baseline: 'middle', retainLastText: true });
                text.size = piece.size ?? (piece.strong ? large : size);
                text.stroke = piece.strong ? 5 : 0;
                text.color = piece.color ?? ivory;
                text.text = piece.text.trim();
            });
            texts.forEach((text, i) => { text.visible = i < pieces.length; });
            lay();
            for (const text of texts.slice(0, pieces.length)) settled(text, lay);
        }
    };
}

/** "18 → 27" in pieces: what it was in quiet ink, what it becomes in amber. */
export function change(words: string, from: string, to: string | undefined, color: number, after = ''): Piece[] {
    const [before = '', rest = ''] = words.split('{n}');
    if (to === undefined || to === from) return [{ text: before + from + rest + after }];
    return [{ text: before + from + ' ' }, { text: '→ ' }, { text: to, color, strong: true }, ...(rest + after ? [{ text: rest + after }] : [])];
}

// Wing's button names the 2D entry's sprite as its layer; a 3D game's interface is made of the same sprites.
type ButtonLayer = NonNullable<Parameters<Wing['ui']['button']>[1]['layer']>;

export function action(g: Game, w: Wing, words: string, x: number, y: number, width: number,
    tap: () => void, role: 'primary' | 'secondary' | 'text' | 'danger' = 'secondary', layer: Layer = g.ui) {
    return w.ui.button(words, { x, y, width, role, layer: layer as unknown as ButtonLayer,
        size: role === 'primary' ? interfaceTheme.font.body : interfaceTheme.font.caption }, () => {
        g.sfx.play('button');
        tap();
    });
}

/** A button of words alone, on a dark plate of its own: bare white words are lost on cloud and lamplight. */
export function quiet(g: Game, w: Wing, words: string, x: number, y: number, width: number, tap: () => void, layer: Layer = g.ui) {
    panel(g, x - width / 2, y - 38, width, 76, ink, .84, layer);
    return action(g, w, words, x, y, width, tap, 'text', layer);
}

/** A bar across the whole window, however wide, against its top or its foot. */
export function bar(g: Game, y: number, height: number, color: number, opacity: number, rim: 'top' | 'bottom') {
    const box = g.rect(480, y + height / 2, 960, height, color, g.ui);
    box.alpha = opacity;
    acrossWindow(g, box, y, height, rim);
    return box;
}

/** A picture of the design's shape that fills the window behind everything else. */
export async function backdrop(g: Game, url: string, opacity = 1) {
    const picture = await art(g, url, 480, 270, 960, 540);
    if (!picture) return null;
    picture.alpha = opacity;
    picture.parent?.setChildIndex(picture, 0);
    coverWindow(g, picture);
    return picture;
}

export function fitShellButton(button: ReturnType<Game['button']>, width: number) {
    const height = interfaceTheme.height.secondary;
    button.graphics.clear().beginFill(interfaceTheme.palette.secondary)
        .drawRoundRect(-width/2,-height/2,width,height,interfaceTheme.radius*2).endFill();
    button.hitArea = {x:-width/2,y:-height/2,width,height};
    button.label.color = interfaceTheme.palette.onSecondary;
    button.label.size = interfaceTheme.font.caption;
}

export function availability(button: ReturnType<typeof action>, why = '') {
    if (why && (!button.disabled || button.why !== why)) button.disable(why);
    if (!why && button.disabled) button.enable();
}
// Wing binds replacement art in the published kit. The initial editor preview can have empty bindings.

export function bundled(id: string) { return new URL('../assets/' + id + '.png', import.meta.url).href; }
export async function art(g: Game, url: string | null, x: number, y: number, width: number, height = width, layer: Layer = g.ui) {
    if (!url)
        return null;
    return g.image(url, { x, y, width, height, layer });
}

/** Decode before asking Play to attach a sprite. Its game scope outlives individual screens. */
export async function arenaArt(g: Game, owner: ReturnType<typeof panel>, url: string, x: number, y: number, width: number, height = width) {
    const layer = owner.parent;
    const active = () => layer && !owner.isDisposed && owner.parent === layer && !g.scope.signal.aborted;
    if (!active()) return null;
    let lease: Awaited<ReturnType<Game['browser']['loadTexture']>> | undefined;
    try {
        lease = await g.browser.loadTexture(url);
        if (!active()) return null;
        const sprite = await g.image(url, {x, y, width, height, layer:g.ui});
        if (active()) {
            if (sprite.parent !== layer) layer!.addChild(sprite);
            sprite.touchEnabled = false;
            return sprite;
        }
        if (!sprite.isDisposed) g.remove(sprite);
    } catch {
        // Essential controls and their labels are rendered before optional artwork.
    } finally {
        lease?.release();
    }
    return null;
}

export function controls(g: Game, w: Wing, c: Content, cam: Camera, title: boolean, allowed: (x: number, y: number) => boolean, tap: (plot: string | null) => void, interceptDrag?: () => boolean, locked?: () => boolean, pick?: (x:number,y:number)=>string|null) {
    const area = g.rect(480, 270, 960, 540, 0x182b35, g.ui);
    area.alpha = .001;
    area.touchEnabled = true;
    // The whole window orbits the island, past the design's edges too.
    coverWindow(g, area, false);
    // The title makes its buttons first. The area has to lie under them, or it takes every press meant for them.
    if (title) g.ui.setChildIndex(area, 0);
    let dragAllowed = false, startDistance = cam.distance;
    const pointer = g.browser.pointer;
    if (pointer)
        createGestures({ engine: g.engine, scope: g.scope, input: pointer, target: area, slop: c.rules.tapSlop,
            onTap: point => {
                // Gestures are told in stage units, which start at the window's corner, not at the design's.
                const p = g.fromStage(point.x, point.y);
                if (w.pause.paused || locked?.() || !allowed(p.x, p.y))
                    return;
                tap(pick ? pick(p.x,p.y) : pickPlot(cam, c.plots, p.x, p.y, title, c.level.lens));
            },
            onDrag: d => {
                if (d.phase === 'start') {
                    const from = g.fromStage(d.x - d.totalX, d.y - d.totalY);
                    dragAllowed = allowed(from.x, from.y);
                    if (!w.pause.paused && dragAllowed && interceptDrag?.()) dragAllowed = false;
                }
                if (w.pause.paused || locked?.() || !dragAllowed)
                    return;
                if (d.phase === 'move' || d.phase === 'start')
                    orbit(cam, c.rules, d.dx, d.dy, w.tune('orbitSensitivity', c.tuning.orbitSensitivity));
            },
            onPinch: p => {
                if (w.pause.paused || locked?.())
                    return;
                if (p.phase === 'start')
                    startDistance = cam.distance;
                if (p.phase === 'move')
                    zoom(cam, c.rules, startDistance / Math.pow(Math.max(.01, p.scale), .86));
            }
        });
    return (dt: number) => {
        if (locked?.()) return;
        const p = g.pointer, k = g.keys, sense = w.tune('orbitSensitivity', c.tuning.orbitSensitivity);
        if (p.wheel && allowed(p.x, p.y))
            zoom(cam, c.rules, cam.distance * (p.wheel > 0 ? 1.10 : 1 / 1.10));
        if (k.down('q') || k.down('e'))
            orbit(cam, c.rules, (k.down('q') ? -1 : 1) * dt * 160, 0, sense);
        if (k.pressed('equal', 'numpadadd', '+'))
            zoom(cam, c.rules, cam.distance / 1.1);
        if (k.pressed('minus', 'numpadsubtract', '-'))
            zoom(cam, c.rules, cam.distance * 1.1);
    };
}
