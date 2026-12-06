// The road's car, built with Wing's modeling kit (src/kit/model3d.ts): a stand-in for the game's own car, until its
// slot holds a model. The road drives it towards −z at a heading of 0, so it is built facing +z and turned round.
import { defineModel } from './kit/model3d.ts';

/** A car about 1.8 wide and 3.2 long: a body, a cabin with a roof, four wheels and two lamps that glow. */
export const carModel = defineModel('car', m => {
  const paint = 0xd62828;
  const chassis = m.box(1.6, 0.45, 3.0, paint, { bevel: 0.08 }).ground(0.2).name('body');
  const cabin = m.box(1.3, 0.42, 1.5, 0x8ecae6, { bevel: 0.1 }).on(chassis, { z: -0.25 }).sink(0.02).name('cabin');
  m.box(1.34, 0.07, 1.2, paint).on(cabin).sink(0.02).name('roof');
  const wheels = m.row(2, [0, 0, 1.9], () =>
    m.prism(0.34, 0.26, 0x222222, 10).turn(0, 0, 90).beside(chassis, 'right').sink(0.08).ground().name('wheel')
  );
  m.mirror('x', wheels);
  const lamp = m.box(0.3, 0.12, 0.04, 0xfff3b0).beside(chassis, 'front', { x: 0.5, y: 0.04 }).sink(0.02).glow().name('lamp');
  m.mirror('x', lamp);
  m.all().turn(0, 180, 0);
});
