import { createGestures } from '@egret/engine/input';
import type { Game, Wing } from './data.ts';
import type { Camera } from './state.ts';
import type { Content } from './content.ts';
import { orbit, zoom, pickPlot } from './camera.ts';
import { interfaceTheme, ink, ivory } from './uiTheme.ts';
export { interfaceTheme, ink, ivory, muted, amber, blue } from './uiTheme.ts';

export function panel(g: Game, x: number, y: number, width: number, height: number, color = ink, opacity = .95) {
    const box = g.rect(x + width / 2, y + height / 2, width, height, color, g.ui);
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

export function label(g: Game, words: string, x: number, y: number, size = 24, color = ivory, bold = false, align: 'left' | 'center' | 'right' = 'left') {
    const font = interfaceTheme.font;
    const tier = size >= 40 ? font.display : size >= 26 ? font.title : size >= 20 ? font.body : font.caption;
    return g.text(words, { x, y, size: tier, layer: g.ui, color, bold, align, fontFamily: 'Microsoft YaHei UI' });
}

export function action(g: Game, w: Wing, words: string, x: number, y: number, width: number,
    tap: () => void, role: 'primary' | 'secondary' | 'text' | 'danger' = 'secondary') {
    return w.ui.button(words, { x, y, width, role, size: role === 'primary' ? interfaceTheme.font.body : interfaceTheme.font.caption }, () => {
        g.sfx.play('button');
        tap();
    });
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
export async function art(g: Game, url: string | null, x: number, y: number, width: number, height = width) {
    if (!url)
        return null;
    return g.image(url, { x, y, width, height, layer:g.ui });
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
    // The title makes its buttons first. The area has to lie under them, or it takes every press meant for them.
    if (title) g.ui.setChildIndex(area, 0);
    let dragAllowed = false, startDistance = cam.distance;
    const pointer = g.browser.pointer;
    if (pointer)
        createGestures({ engine: g.engine, scope: g.scope, input: pointer, target: area, slop: c.rules.tapSlop,
            onTap: p => {
                if (w.pause.paused || locked?.() || !allowed(p.x, p.y))
                    return;
                tap(pick ? pick(p.x,p.y) : pickPlot(cam, c.plots, p.x, p.y, title, c.level.lens));
            },
            onDrag: d => {
                if (d.phase === 'start') {
                    dragAllowed = allowed(d.x - d.totalX, d.y - d.totalY);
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
