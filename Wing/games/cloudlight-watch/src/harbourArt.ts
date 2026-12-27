import type { WingUiButton } from '@egret/wing/runtime';
import type { Game, Wing } from './data.ts';
import { corner, onWindow, spare } from './edges.ts';
import { amber, ivory } from './uiTheme.ts';

type Pen = WingUiButton['sprite']['graphics'];
const indigo = 0x0a2441;
const gold = 0xffdb85;

/** The harbour is a live level. Keep the right side open for picking and orbiting. */
export function paintHarbour(g: Game, w: Wing) {
    // Two gradients shade the cover: one up from the foot, one out from behind the words. A gradient may be any size,
    // so they are painted for the window as it is, to its very edges.
    const shade = g.sprite(undefined, g.ui);
    shade.touchEnabled = false;
    onWindow(() => {
        const { screen } = g, left = screen.x, foot = screen.y + screen.height, rise = foot - 540;
        const inset = spare(g).left - left;
        shade.graphics.clear().beginLinearGradientFill(0, 114 + rise, 0, foot, [
            {offset: 0, color: indigo, alpha: 0},
            {offset: .48, color: indigo, alpha: .12},
            {offset: .78, color: indigo, alpha: .84},
            {offset: 1, color: 0x041428, alpha: 1},
        ]).drawRect(left, 114 + rise, screen.width, 426).endFill()
            .beginRadialGradientFill(left + inset + 60, 375 + rise, 385 + inset, [
                {offset: 0, color: 0x071d37, alpha: 1},
                {offset: .49, color: indigo, alpha: .96},
                {offset: .67, color: indigo, alpha: .8},
                {offset: 1, color: indigo, alpha: 0},
            ], 385).drawRect(left, screen.y, 446 + 2 * inset, screen.height).endFill();
    });
    // The name of the game and the ways in lie over the shade, at the left foot of the window.
    const larboard = corner(g, 'left', 'bottom');
    const chart = g.sprite(p => {
        // Lay out the stars along one navigation arc, leaving the text and island touchable.
        p.lineStyle(1, gold, .78).moveTo(29, 206).lineTo(183, 206)
            .lineTo(303, 202).lineTo(342, 171).lineTo(371, 116);
        for (const [x,y,r] of [[29,206,2],[183,206,2],[303,202,3],[342,171,2],[371,116,3]]) {
            p.beginFill(gold).drawCircle(x,y,r).endFill();
        }
    }, larboard);
    chart.touchEnabled = false;
    const crest = corner(g, 'left', 'top');
    crest.touchEnabled = false;
    g.sprite(p => {
        p.beginFill(indigo, .95).moveTo(-400, 16).lineTo(218, 16)
            .lineTo(204, 33).lineTo(218, 50).lineTo(-400, 50).endFill();
        p.lineStyle(1, gold, .85).moveTo(-400, 47).lineTo(207, 47);
        p.lineStyle(1,gold).drawCircle(33,32,10);
    }, crest);
    g.text(w.language === 'en' ? 'EGRET ENGINE 7' : '白鹭引擎 7', {
        x: 55, y: 32, size: w.language === 'en' ? 14 : 16, baseline: 'middle', layer: crest, bold: true, color: ivory
    });
    const needle = g.sprite(p => {
        p.beginFill(gold).moveTo(0,-14).lineTo(4,2).lineTo(-4,2).endFill()
            .beginFill(0x98cddd).moveTo(0,14).lineTo(4,2).lineTo(-4,2).endFill();
    }, crest);
    needle.x = 33;
    needle.y = 32;
    needle.touchEnabled = false;
    return { compass: needle, larboard };
}

/** A brass compass on the voyage key and cool enamel on the two side keys. */
export function voyageKey(key: WingUiButton, width: number) {
    const main = key.role === 'primary';
    const s = key.sprite, p = s.graphics.clear();
    const w = width / 2, h = main ? 40 : 33;
    p.beginLinearGradientFill(0, -h, 0, h, main ? [
        {offset: 0, color: 0xffefab}, {offset: .55, color: amber}, {offset: 1, color: 0xec9235}
    ] : [{offset: 0, color: 0x19587a}, {offset: 1, color: 0x0c2f50}])
        .drawRoundRect(-w, -h, width, 2*h, h*2).endFill();
    p.lineStyle(2, main ? ivory : 0x8ccfcf).drawRoundRect(-w+2,-h+2,width-4,2*h-4,h*2-4);
    if (main) {
        p.lineStyle(1, 0x975421, .8).drawRoundRect(-w+7,-h+7,width-14,2*h-14,h*2-14);
        const caption = 'label' in s ? s.label as ReturnType<Game['text']> : null;
        if (caption && caption.width > width - 110) {
            caption.scaleX = caption.scaleY = Math.min(caption.scaleX, (width - 110) / caption.width);
        }
        for (const sign of [1, -1]) {
            const x = sign * (w - 34);
            p.lineStyle(1, 0x92591e).moveTo(x, -11).lineTo(x + 6, 0)
                .lineTo(x, 11).lineTo(x - 6, 0).lineTo(x,-11);
            p.beginFill(indigo).drawCircle(x,0,2.5).endFill();
        }
        for (let i = 0; i < s.numChildren; i++) {
            const node = s.getChildAt(i);
            if ('graphics' in node && !('text' in node))
                (node.graphics as Pen).clear().beginFill(ivory,.55)
                    .moveTo(-w+38,-h+8).lineTo(w-38,-h+8).lineTo(0,-h+13).endFill();
        }
    }
    // A compass, caption or halo on the key must never take a drag from the harbour.
    s.touchChildren = false;
    s.hitArea = {x:-w,y:-h,width,height:h*2};
}
