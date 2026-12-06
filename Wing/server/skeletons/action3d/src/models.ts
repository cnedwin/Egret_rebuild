// The arena's models, built with Wing's modeling kit (src/kit/model3d.ts): stand-ins for the game's own hero and foes.
// Each kind is built once and shared by every thing of it; the core milestone replaces them with the game's own.
import { defineModel } from './kit/model3d.ts';

/** The hero: a figure about 1.4 high, facing +z, a sword in its right hand. */
export const heroModel = defineModel('hero', m => {
  const cloth = 0xe9c46a;
  const skin = 0xf2d3ad;
  const dark = 0x3d405b;
  const steel = 0xc6d1cf;
  const leg = m.limb([0.1, 0, 0], [0.1, 0.5, 0], 0.08, dark, { end: 0.07 }).name('leg');
  const legs = m.group(leg, m.mirror('x', leg));
  const body = m.taper(0.26, 0.2, 0.5, cloth).on(legs).sink(0.04).name('body');
  const head = m.ball(0.17, skin).on(body).sink().name('head');
  m.dome(0.18, dark).on(head).sink(0.12).name('hair');
  const arm = m.limb([0.2, 0.92, 0], [0.3, 0.6, 0.05], 0.06, cloth).name('arm');
  m.mirror('x', arm);
  m.box(0.05, 0.6, 0.02, steel).under(arm, { z: 0.04 }).sink(0.1).name('sword');
});

/** A foe: a horned creature, half again as large for the strong ones. */
export const foeModel = (big: boolean) =>
  defineModel(big ? 'foe-big' : 'foe', m => {
    const s = big ? 1.8 : 1;
    const hide = big ? 0x7b2cbf : 0x9d4edd;
    const body = m.ball(0.5 * s, hide).scale(1, 0.85, 1.1).ground().name('body');
    const horn = m.cone(0.1 * s, 0.3 * s, 0xf1e9da, 5).on(body, { x: 0.2 * s }).sink(0.1 * s).name('horn');
    m.mirror('x', horn);
    const eye = m.ball(0.08 * s, 0x111111, 0).beside(body, 'front', { x: 0.16 * s, y: 0.08 * s }).sink(0.08 * s).name('eye');
    m.mirror('x', eye);
  });
