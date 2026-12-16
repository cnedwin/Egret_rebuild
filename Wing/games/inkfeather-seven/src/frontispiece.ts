import type { Game, Wing } from './data.ts';
import { glow, ink, jade, night, paper, words, type action } from './interface.ts';

type Sprite = ReturnType<Game['sprite']>;
type Control = ReturnType<typeof action>;
const silk = 0xf7f0e2;

// Keep all the paths static. Even the seven glints travel with the painting
// through transforms, without invalidating a single piece of brush geometry.
export function frontispiece(g: Game, w: Wing, painting: Sprite) {
  const cn = w.language === 'zh';
  let moving = false;
  const flecks: Sprite[] = [];
  function createFlecks() {
    for (let i = 0; i < 7; i++) {
      const feather = g.sprite(p => {
        p.beginFill(i % 3 ? 0xdafcf5 : glow, .92)
          .moveTo(-13, 2).lineTo(-3, -2).lineTo(8, -1).lineTo(15, -4)
          .lineTo(7, 1).lineTo(-2, 2).lineTo(-1, 0).endFill();
      }, painting);
      feather.touchEnabled = false;
      feather.scaleX = feather.scaleY = .24 + (i * 3 % 7) * .09;
      flecks.push(feather);
    }
  }
  const mist = g.sprite(p => {
    // Fade the shoulder behind the instructions without obscuring the egret's eye.
    p.beginRadialGradientFill(380, 295, 158, [
      { offset: 0, color: silk, alpha: .95 },
      { offset: .43, color: silk, alpha: .87 },
      { offset: 1, color: silk, alpha: 0 }
    ]).drawRect(222, 137, 316, 316).endFill();
    // A single long, split brush line under the inscription.
    p.beginFill(jade).moveTo(45, 240).lineTo(231, 238).lineTo(382, 239)
      .lineTo(210, 240).lineTo(110, 243).lineTo(46, 242).endFill();
    p.beginFill(jade, .52).moveTo(39, 245).lineTo(96, 242).lineTo(156, 243).endFill();
  }, g.ui);
  mist.touchEnabled = false;
  words(g, w.text('title'), 38, cn ? 111 : 126, cn ? 86 : 53, ink,
    { bold: true, serif: w.language, width: 392 });
  words(g, w.text('otherTitle'), 47, 211, 21, jade, { bold: true, serif: cn ? 'en' : 'zh' });
  words(g, w.text('titleLead'), 46, 258, cn ? 25 : 21, ink,
    { serif: w.language, bold: true, width: 394 });
  const goal = w.text('titleGoal');
  const lines = cn ? [goal] : goal.split(/(?<=\.)\s+/);
  lines.forEach((line, i) => words(g, line, 47, cn ? 296 : 286 + i * 23, 21, ink, { width: 395 }));

  const shore = g.sprite(p => {
    // The torn fill keeps the original title illustration visible up to the blade.
    p.beginFill(night, .97).moveTo(0, 432).lineTo(205, 428).lineTo(379, 433)
      .lineTo(597, 426).lineTo(780, 430).lineTo(960, 423)
      .lineTo(960, 540).lineTo(0, 540).endFill();
    p.beginFill(night, .78).moveTo(0, 425).lineTo(274, 431).lineTo(0, 439).endFill()
      .beginFill(night, .62).moveTo(320, 433).lineTo(701, 420).lineTo(558, 430).endFill();
    p.beginFill(glow, .48).drawRect(34, 453, 2, 57).endFill();
    for (const x of [302, 469, 640]) p.beginFill(paper, .17).drawRect(x, 463, 1, 38).endFill();
  }, g.ui);
  shore.touchEnabled = false;
  return (time: number) => {
    if (g.reducedMotion || w.settings.values.calm) {
      if (moving) {
        painting.x = painting.y = 0;
        for (const node of flecks) node.visible = false;
        moving = false;
      }
      return;
    }
    if (!moving) {
      if (!flecks.length) createFlecks();
      for (const node of flecks) node.visible = true;
      moving = true;
    }
    painting.x = Math.sin(time * .29) * 3;
    painting.y = Math.sin(time * .24) * 1.5;
    flecks.forEach((node, i) => {
      const u = (time * (.11 + i * .004) + i * .618) % 1;
      node.alpha = Math.sin(u * Math.PI) ** 2 * .9;
      node.x = 940 - u * 420 + Math.sin(u * 7 + i) * 24;
      node.y = 15 + u * 380 + Math.sin(u * 8 + i * 4) * 70;
      node.rotation = -32 + Math.cos(u * 14 + i) * 37;
    });
  };
}

/** Repaint the original Wing controls, retaining tap, accessibility and press feedback. */
export function brushAction(control: Control, width: number, language: string, primary = false) {
  const button = control.sprite;
  const half = width * .5, y = primary ? 41 : 31;
  const p = button.graphics.clear();
  const color = primary ? glow : night;
  p.beginFill(color, .97).moveTo(-half + 6, -y + 1).lineTo(half - 5, -y)
    .lineTo(half, -y + 6).lineTo(half - 4, y - 8).lineTo(half - 1, y)
    .lineTo(-half, y - 2).lineTo(-half + 4, y - 10).endFill();
  for (let i = 0; i < 5; i++) {
    const x = half - (i * 5 % 9);
    p.beginFill(color, .74).moveTo(x - 20, -y + 10 * i + 4)
      .lineTo(x, -y + 10 * i - 2).lineTo(x - 4, -y + 10 * i + 4).endFill();
  }
  p.beginFill(primary ? jade : glow, .82).moveTo(-half + 9, y - 6)
    .lineTo(half - 7, y - 9).lineTo(-half + 20, y - 4).endFill();
  if (primary) {
    // Keep the toolkit's pulse but let the edge, not a round rectangle, breathe.
    for (let i = 0; i < button.numChildren; i++) {
      const halo = button.getChildAt(i);
      if (!('graphics' in halo) || 'text' in halo) continue;
      (halo.graphics as Sprite['graphics']).clear().beginFill(0xd1fff3, .65)
        .moveTo(-half + 8, -y + 7).lineTo(half - 12, -y + 4).lineTo(0, -y + 9).endFill();
    }
    for (let i = 0; i < 3; i++) {
      const x = half - 43 + i * 8;
      p.beginFill(ink, 1 - i * .24).moveTo(x, 10 - i * 2)
        .lineTo(x + 12, -12 + i * 2).lineTo(x + 6, 5).endFill();
    }
  }
  const height = primary ? 88 : 76;
  button.hitArea = {x: -half, y: -height / 2, width, height};
  if (!('label' in button)) return;
  const label = button.label as ReturnType<Game['text']>;
  label.size = primary ? (language === 'zh' ? 32 : 25) : 23;
  label.color = primary ? ink : paper;
  label.x = primary ? -15 : 0;
  const available = width - (primary ? 90 : 22);
  if (label.width > available) label.scaleX = available / label.width;
}
