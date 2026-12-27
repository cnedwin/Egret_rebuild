import type { Game, Wing } from './data.ts';
import { glow, ink, jade, night, onStage, paper, placeArt, words, type action } from './interface.ts';
import { H, W } from './stage.ts';

type Sprite = ReturnType<Game['sprite']>;
type Control = ReturnType<typeof action>;
const silk = 0xf7f0e2;

/** The paper of the title picture. Words that may lie over its brushwork wear an outline of it, like uninked paper. */
const washPaper = 0xf2ebdf;

/** The title picture on a window of any shape. The heron keeps to the right edge. On a long phone the empty paper to
 * its left goes on as the same picture turned over, whose edge meets it without a seam; on a tablet the picture grows. */
function coverPainting(g: Game, w: Wing) {
  const holder = g.sprite(undefined, g.ui), painting = g.sprite(undefined, holder);
  const [width, height] = [972, 548];
  const turned = placeArt(g, w, 'front-wash', 0, H / 2, width, height, painting);
  turned.scaleX = -1;
  turned.x = W / 2 - width;
  placeArt(g, w, 'front-wash', W / 2, H / 2, width, height, painting);
  onStage(g, w, () => {
    const s = g.screen, scale = Math.max(1, s.height / H);
    turned.visible = s.width > W * scale;
    holder.scaleX = holder.scaleY = scale;
    holder.x = turned.visible ? s.x + s.width - W : s.x - (W * scale - s.width) * .25;
    holder.y = s.y;
  });
  return painting;
}

// Keep all the paths static. Even the seven glints travel with the painting
// through transforms, without invalidating a single piece of brush geometry.
export function frontispiece(g: Game, w: Wing, top: Sprite, foot: Sprite) {
  const painting = coverPainting(g, w);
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
  }, top);
  mist.touchEnabled = false;
  words(g, w.text('title'), 38, cn ? 111 : 126, cn ? 86 : 53, ink,
    { bold: true, serif: w.language, width: 392, layer: top });
  words(g, w.text('otherTitle'), 47, 211, 21, jade, { bold: true, serif: cn ? 'en' : 'zh', layer: top });
  words(g, w.text('titleLead'), 46, 258, cn ? 25 : 21, ink,
    { serif: w.language, bold: true, width: 394, layer: top, stroke: 4, strokeColor: washPaper });
  const goal = w.text('titleGoal');
  const lines = cn ? [goal] : goal.split(/(?<=\.)\s+/);
  lines.forEach((line, i) => words(g, line, 47, cn ? 296 : 286 + i * 23, 21, ink,
    { width: 395, layer: top, stroke: 4, strokeColor: washPaper }));

  const shore = g.sprite(undefined, foot);
  shore.graphics.smoothing = .5;
  shore.touchEnabled = false;
  onStage(g, w, () => {
    // The torn fill keeps the original title illustration visible up to the blade, and reaches both edges of the window.
    const s = g.screen, k = s.width / W, x = (at: number) => s.x - foot.x + at * k;
    const p = shore.graphics.clear();
    p.beginFill(night, .97).moveTo(x(0), 432).lineTo(x(205), 428).lineTo(x(379), 433)
      .lineTo(x(597), 426).lineTo(x(780), 430).lineTo(x(960), 423)
      .lineTo(x(960), s.y + s.height - foot.y).lineTo(x(0), s.y + s.height - foot.y).endFill();
    p.beginFill(night, .78).moveTo(x(0), 425).lineTo(x(274), 431).lineTo(x(0), 439).endFill()
      .beginFill(night, .62).moveTo(x(320), 433).lineTo(x(701), 420).lineTo(x(558), 430).endFill();
    p.beginFill(glow, .48).drawRect(34 + Math.min(0, g.safe.x), 453, 2, 57).endFill();
    for (const at of [302, 469, 640]) p.beginFill(paper, .17).drawRect(at, 463, 1, 38).endFill();
  });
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
  p.smoothing = .5;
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
  // Only the brush stroke takes the tap, including through its animated wash.
  button.touchChildren = false;
  button.hitArea = {x: -half, y: -height / 2, width, height};
  if (!('label' in button)) return;
  const label = button.label as ReturnType<Game['text']>;
  label.size = primary ? (language === 'zh' ? 32 : 25) : 23;
  label.color = primary ? ink : paper;
  label.x = primary ? -15 : 0;
  const available = width - (primary ? 90 : 22);
  if (label.width > available) label.scaleX = available / label.width;
}
