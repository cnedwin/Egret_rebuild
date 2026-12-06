// The map's and the battle's models, built with Wing's modeling kit (src/kit/model3d.ts): stand-ins for the game's own
// cities and soldiers. Each kind is built once and shared by every thing of it. A banner that changes with its owner
// is a thing of its own beside the city, not a part of the city's model.
import { defineModel } from './kit/model3d.ts';

/** A walled city about 1.6 across: walls with a tower at each corner, a keep under a pyramid roof, a gate. */
export const cityModel = defineModel('city', m => {
  const stone = 0xc8b89a;
  const walls = m.box(1.6, 0.6, 1.6, stone, { bevel: 0.03 }).ground().name('walls');
  m.ring(4, 1.06, () => m.prism(0.18, 0.85, stone, 6).ground().name('corner-tower'), { start: 45 });
  const keep = m.box(0.7, 0.7, 0.7, 0xb29d7c, { bevel: 0.03 }).on(walls).sink(0.02).name('keep');
  m.cone(0.58, 0.5, 0x7a3b2e, 4).turn(0, 45, 0).on(keep).sink(0.02).name('roof');
  m.box(0.34, 0.4, 0.06, 0x3b2f2f).beside(walls, 'front').alignTo(walls, 'y', 'min').sink(0.03).name('gate');
});

/** A soldier in the colour of a side, about 1.3 high, a spear in its right hand. */
export const soldierModel = (color: number) =>
  defineModel('soldier-' + color.toString(16), m => {
    const dark = 0x3d405b;
    const steel = 0xc6d1cf;
    const leg = m.limb([0.09, 0, 0], [0.09, 0.45, 0], 0.07, dark).name('leg');
    const legs = m.group(leg, m.mirror('x', leg));
    const body = m.taper(0.22, 0.18, 0.45, color).on(legs).sink(0.04).name('body');
    const head = m.ball(0.15, 0xf2d3ad).on(body).sink().name('head');
    m.cone(0.17, 0.16, steel, 8).on(head).sink(0.05).name('helmet');
    const arm = m.limb([0.18, 0.84, 0], [0.26, 0.55, 0.06], 0.055, color).name('arm');
    m.mirror('x', arm);
    m.limb([0.27, 0.1, 0.1], [0.27, 1.4, 0.1], 0.025, 0x8a6a45).name('spear');
  });
