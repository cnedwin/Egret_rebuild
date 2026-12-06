// The mission's foes, built with Wing's modeling kit (src/kit/model3d.ts): stand-ins for the game's own, until the slot
// `foe` holds a model. Each kind of foe wears its colour and is a kind of model of its own, built once.
import { defineModel } from './kit/model3d.ts';

/** A foe about 1.8 high in the colour of its kind, facing +z, a rifle held across it. */
export const foeModel = (color: number) =>
  defineModel('foe-' + color.toString(16), m => {
    const dark = 0x263238;
    const leg = m.limb([0.12, 0, 0], [0.12, 0.8, 0], 0.1, dark, { end: 0.09 }).name('leg');
    const legs = m.group(leg, m.mirror('x', leg));
    const body = m.box(0.5, 0.6, 0.3, color, { bevel: 0.05 }).on(legs).sink(0.05).name('body');
    const head = m.ball(0.17, 0xd7b899).on(body).sink().name('head');
    m.dome(0.2, color).on(head).sink(0.16).name('helmet');
    const arm = m.limb([0.27, 1.3, 0], [0.22, 1.0, 0.25], 0.07, color).name('arm');
    m.mirror('x', arm);
    m.box(0.08, 0.1, 0.7, dark).beside(body, 'front', { y: 0.05 }).sink(0.05).name('rifle');
  });
