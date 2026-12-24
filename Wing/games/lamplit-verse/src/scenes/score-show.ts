import { sealArt } from './art-slots.ts';
import { Bitmap, createSharedMaterial2D, type AssetLease, type DisplayObject, type PlayGame, type Sprite, type Texture } from '@egret/2d';
import { createBitmapText, parseBitmapFont, type BitmapText } from '@egret/engine/bitmapfont';
import { createParticleEmitter, type ParticleEmitter } from '@egret/engine/particles';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import type { Bill, ScoreStep } from '../state.ts';
import { poemFrame, scoreRecital, type RecitalBeat } from '../recital.ts';
import { scoreTone, sfx } from '../sound.ts';
import { text as phrase } from '../words.ts';
import { writingCrane } from './river-crane.ts';
import { cardOf, lettering, measure, nightInk, squeeze, type Point } from './desk-art.ts';
import { lamplit } from './ink-words.ts';
import { lampLight, rim, sayPoints } from './lamp-light.ts';
import { soft } from './pen.ts';
import { paintScroll } from './poem-scroll.ts';
import { deskPlaces, type Stand } from './stand.ts';

export interface ScoreAnchor { id: string; x: number; y: number; node?: DisplayObject }
export interface ScoreShowOptions {
  bill: Bill;
  cardAnchors: ScoreAnchor[];
  sealAnchors: ScoreAnchor[];
  priorScore: number;
  target: number;
  bloomMultiplier: number;
  pattern: string;
  verse: string;
  verseId: string;
  /** Where the desk stands. The anchors are counted from the top of its page. */
  stand: Stand;
  /** The rim of the inkstone on the desk top, which the ink spreads from. */
  inkstone: Point;
  onVisibleTotal?: (total: number) => void;
  onDone: () => void;
}
export interface ScoreShow { update(seconds: number): void; dispose(): void }

/** The painted drop in one colour, 0x082020 as amounts of light: at this size the pale points along its rim would show. */
const wetInk = createSharedMaterial2D({ light: [.0024, .0144, .0144, 1], dark: [.0024, .0144, .0144], filter: 'linear' });
const colors = { ink: 0x142322, paper: 0xffe4ac, gold: 0xf9bd66, fire: 0xf07535, red: 0xac3327 };
const frames = Object.fromEntries(Array.from('0123456789+×=', (ch, i) =>
  [ch, { x: i * 48, y: 0, w: 48, h: 68, offX: 0, offY: 0, sourceW: 48, sourceH: 68 }]));
const scoreFont = parseBitmapFont({ file: 'score-glyphs.png', frames });
type Pages = { digits: AssetLease<Texture>; ink: AssetLease<Texture>; red: AssetLease<Texture>;
  gold: AssetLease<Texture>; ember: AssetLease<Texture> };
const loads = new WeakMap<PlayGame['scope'], Promise<Pages>>();

function resources(game: PlayGame, wing: WingContext): Promise<Pages> {
  const existing = loads.get(game.scope);
  if (existing) return existing;
  // BrowserGame 同一 URL 复用纹理；租约归当前 scope。每一手另建字形网格、粒子和遮罩。
  const load = (id: string) => game.browser.loadTexture(wing.asset(id) || 'assets/' + id + '.png');
  const ready = Promise.all([load('score-glyphs'), load('fx-ink'), load('fx-cinnabar'), load('fx-gold'), load('fx-ember')])
    .then(([digits, ink, red, gold, ember]) => ({ digits, ink, red, gold, ember }));
  loads.set(game.scope, ready);
  return ready;
}

/** The seat and the rolling ledger share one glyph page. A PlayText texture can
 * still be in flight when the next roll sample arrives, leaving a blank counter. */
export async function prepareScoreShow(game: PlayGame, wing: WingContext, layer: Sprite,
  fallback: Sprite, current: () => number, closed: () => boolean) {
  const pages = await resources(game, wing);
  if (closed() || layer.isDisposed || fallback.isDisposed) return;
  const seat = createBitmapText({font: scoreFont, pages: [pages.digits], text: String(current()), letterSpacing: -7});
  seat.display.sharedMaterial = soft;
  function update(n: number) {
    seat.text = String(n);
    const scale = Math.min(.5, 68 / Math.max(1, seat.width));
    seat.display.scaleX = seat.display.scaleY = scale;
    seat.display.x = fallback.x;
    seat.display.y = fallback.y - seat.height * scale / 2;
  }
  update(current());
  layer.addChild(seat.display);
  fallback.visible = false;
  return {update, dispose: () => seat.dispose()};
}

export function createScoreShow(game: PlayGame, wing: WingContext, opts: ScoreShowOptions): ScoreShow {
  const { bill, stand, inkstone } = opts;
  // A taller phone gives the ledger more height: larger numbers, and the scroll below them instead of over them.
  const { open } = deskPlaces(stand);
  const drop = 24 * open, scrollDrop = 128 * open;
  const recital = scoreRecital(bill, opts.priorScore, opts.target, opts.bloomMultiplier);
  const root = game.sprite(undefined, game.ui);
  root.y = stand.top;
  const sky = { x: stand.screen.x, y: stand.screen.y - stand.top, width: stand.screen.width, height: stand.screen.height };
  // 墨从砚边化开，压暗整张案面。直接画墨滴这张图，铺到满屏湿边也是匀的，也不占一帧里有限的特效数。
  const wash = game.sprite(undefined, root);
  wash.x = inkstone.x; wash.y = inkstone.y;
  // As far as the farthest corner, with room for the ragged edge of the drop.
  const reach = 1.35 * Math.hypot(Math.max(inkstone.x - sky.x, sky.x + sky.width - inkstone.x),
    Math.max(inkstone.y - sky.y, sky.y + sky.height - inkstone.y));
  wash.visible = false;
  // Drops of plain ink stand in until the picture is there. Both are 100 units from the middle to the rim.
  const plainInk = game.sprite(g => {
    g.beginFill(0x082020).drawCircle(0, 0, 81);
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4;
      g.drawCircle(Math.cos(a) * 67, Math.sin(a) * 58, 23 + 2.3 * (i % 5));
    }
    g.endFill();
  }, wash);
  let bigText: BitmapText | undefined;

  const ledger = game.sprite(g => {
    // 幅心保持透色；上下牙边用错落线段勾出装裱纸口。
    const foot = 256 + 66 * open;
    g.beginFill(0x152323, .97).moveTo(23, 112).lineTo(88, 110).lineTo(176, 113).lineTo(332, 110)
      .lineTo(428, 113).lineTo(423, foot + 1).lineTo(349, foot + 2).lineTo(197, foot).lineTo(22, foot + 4).endFill();
    g.lineStyle(1, 0xa68b66, .74).moveTo(30, 116).lineTo(420, 116)
      .moveTo(30, foot - 4).lineTo(419, foot - 4);
    g.lineStyle(2, colors.gold, .58).moveTo(35, 125).lineTo(35, 119).lineTo(52, 119)
      .moveTo(415, foot - 12).lineTo(415, foot - 7).lineTo(398, foot - 7);
  }, root);
  const text = (words: string, x: number, y: number, size: number, color: number, layer = ledger, align: 'left' | 'center' = 'center') =>
    game.text(words, { x, y, size, color, layer, align, bold: true, baseline: 'middle', fontFamily: lettering(words) });
  const nameSize = Math.round(22 + 5 * open);
  squeeze(text(opts.pattern, 40, 134 + 3 * open, nameSize, colors.paper, ledger, 'left'), opts.pattern, 222, nameSize, true);
  // The total and the target slip stand on one row, which moves down as a whole.
  const row = game.sprite(undefined, ledger);
  row.y = drop;
  const flare = lampLight(game, row, 0xffa23c, 92, .8);
  flare.x = 163; flare.y = 181; flare.alpha = 0;
  const digits = game.sprite(undefined, row);
  digits.x = 163; digits.y = 181;
  const motions: Array<{ stop(): void }> = [];
  const calm = () => wing.settings.values.calm || game.reducedMotion;
  const startValue = bill.initialBase * bill.initialMultiplier;
  const fallback = text(String(startValue), 0, 0, 44, colors.gold, digits);
  // The two factors of the hand. Each has its own colour, and the one that a beat has changed jumps.
  const factorSize = Math.round(25 + 11 * open);
  const factors = game.sprite(undefined, ledger);
  factors.x = 163; factors.y = 227 + 57 * open;
  const factor = (color: number, words = '') => game.text(words, { x: 0, y: 0, size: factorSize, color, layer: factors, align: 'center',
    baseline: 'middle', bold: true, fontFamily: lettering('0'), stroke: rim(factorSize), strokeColor: nightInk });
  const baseFactor = factor(lamplit.base), times = factor(lamplit.sign, '×'), multiplierFactor = factor(lamplit.multiplier);
  function writeFactors(base: number, multiplier: number): void {
    const jump = (node: typeof times, value: number) => {
      if (node.text === String(value)) return;
      const first = !node.text;
      node.text = String(value);
      if (first || calm()) return;
      node.scaleX = node.scaleY = 1.55;
      motions.push(game.tween(node).to({ scaleX: 1, scaleY: 1 }, .2, 'quadOut'));
    };
    jump(baseFactor, base); jump(multiplierFactor, multiplier);
    const left = measure(String(base), factorSize, true), right = measure(String(multiplier), factorSize, true), gap = factorSize * .95;
    const from = -(left + gap + right) / 2;
    baseFactor.x = from + left / 2; times.x = from + left + gap / 2; multiplierFactor.x = from + left + gap + right / 2;
  }
  // A separate target slip gives the fire a physical destination and keeps
  // four- or five-digit scores clear of the target in the English layout.
  const forTarget = game.sprite(g => {
    g.beginFill(0xe9d2ab).moveTo(292, 154).lineTo(396, 153).lineTo(394, 206)
      .lineTo(371, 205).lineTo(342, 207).lineTo(291, 205).endFill();
    g.lineStyle(1, 0x97633b, .8).moveTo(299, 159).lineTo(387, 159)
      .moveTo(298, 201).lineTo(388, 201);
  }, row);
  text(wing.text('target'), 343, 169, 15, 0x674528, forTarget);
  text(String(opts.target), 343, 189, 25, 0x412f24, forTarget);
  const status = text('', 343, 220 + 52 * open, 17 + Math.round(3 * open), 0xffc67c);
  const tally = game.sprite(undefined, ledger);
  // One mark for each beat, in the free half of the name's row.
  tally.y = -108 + 3 * open;
  const markGap = Math.min(15, 134 / Math.max(1, recital.beats.length - 1));
  const markX = (i: number) => 407 - (recital.beats.length - 1 - i) * markGap;
  for (const [i, beat] of recital.beats.entries()) {
    const x = markX(i), g = tally.graphics;
    if ('kind' in beat.entry && beat.entry.kind === 'seal')
      g.lineStyle(1, 0xb99175, .78).drawRect(x - 4, 238, 8, 8);
    else g.lineStyle(1, 0xbba27c, .72).moveTo(x - 2, 246).lineTo(x + 2, 239);
  }
  const particles = game.sprite(undefined, root);
  const emitters: Partial<Record<'red' | 'gold' | 'ember' | 'ink', ParticleEmitter>> = {};
  let disposed = false;
  let shown = startValue;
  let shownFrom = shown, shownTo = shown, roll = 1;
  let index = 0, elapsed = 0, delay = 0;
  let blooming = false, bloomTime = 0;
  let burnStarted: number | undefined, verseVisibleSince: number | undefined;
  const won = recital.burnAt !== null;
  let lit: { node: DisplayObject; previous: DisplayObject['renderEffect'] } | undefined;
  const stamps = new Map<number, Sprite>();
  const strokes: { node: Sprite; x: number; y: number; age: number; color: number }[] = [];
  // The fifth seal can start at x=301 with a rotated half-width of 40.
  // Mirror the perch below the target and keep even the longest branch clear.
  const branch = writingCrane(game,ledger,413,246+66*open,(opts.sealAnchors.length>=4 ? -.32 : -.4)-.16*open);
  const written: ReturnType<typeof cardOf>[] = [];
  // Prepare the borrowed slip art while the strings are sounding. No decode
  // or animation callback gates settlement, and a losing hand builds none of it.
  const sayings = game.sprite(undefined, ledger);
  const table = game.sprite(undefined, ledger);
  table.y = scrollDrop;
  const paper = won ? game.sprite(g => {
    g.beginFill(0x102122,.95).drawRect(0,253,450,201).endFill()
      .beginFill(0xeed8ac).drawRect(23,209,404,244).endFill();
  }, table) : undefined;
  if (paper) paper.visible = false;
  const scroll = paper && paintScroll(game,wing,paper,opts.verse,bill.cardIds,opts.verseId);
  let reveal: Sprite | undefined;
  let opened = false;
  let flame: Sprite | undefined;
  let charMask: Sprite | undefined;
  let leftEdge = 0;

  let displayedTotal = opts.priorScore + startValue;
  function setDigits(n: number, total = opts.priorScore + n): void {
    // The ledger only rolls the current hand. Publish that same sample, with
    // the prior hands included once, to both the seat counter and its meter.
    if (total !== displayedTotal) opts.onVisibleTotal?.(total);
    displayedTotal = total;
    shown = n;
    if (bigText) {
      bigText.text = String(n);
      const scale = Math.min(.85 + .24 * open, 218 / Math.max(1, bigText.width));
      bigText.display.scaleX = bigText.display.scaleY = scale;
      bigText.display.x = -bigText.width * scale / 2;
      bigText.display.y = -bigText.height * scale / 2;
    } else fallback.text = String(n);
  }
  void resources(game, wing).then(pages => {
    if (disposed || root.isDisposed) return;
    // 一个 BMFont 网格复用同页不同字形；数字更新只换字串，跳动补间挂在其父节点。
    bigText = createBitmapText({ font: scoreFont, pages: [pages.digits], text: String(shown), letterSpacing: -7 });
    bigText.display.sharedMaterial = soft;
    bigText.display.scaleX = bigText.display.scaleY = .86;
    digits.addChild(bigText.display);
    fallback.visible = false;
    setDigits(shown, displayedTotal);
    const drop = new Bitmap(pages.ink);
    drop.sharedMaterial = wetInk;
    drop.scaleX = drop.scaleY = 200 / drop.naturalWidth;
    drop.x = drop.y = -100;
    wash.addChild(drop);
    plainInk.visible = false;
    for (const kind of ['red', 'gold', 'ink', 'ember'] as const) {
      const falling = kind === 'red' || kind === 'ink';
      const emitter = createParticleEmitter({
        texture: pages[kind], maxParticles: 100, running: false, rate: 0, seed: 70 + kind.length,
        lifetime: falling ? [.24, .49] : [.28, .68], speed: falling ? [32, 133] : [25, 93],
        angle: [185, 355], gravity: { x: 0, y: falling ? 235 : -25 }, drag: 1,
        size: kind === 'ember' ? { width: 10, height: 22 } : kind === 'red' ? 10 : 6,
        startScale: [.55, 1.5], endScale: .18, rotation: [0, 360], spin: [-110, 110],
        blendMode: falling ? 'normal' : 'add',
      });
      particles.addChild(emitter.display);
      emitters[kind] = emitter;
    }
  }).catch(() => { /* 快速重开可在旧资源仍解码时关闭 scope；普通文字及轻粒子仍能完整读账。 */ });

  function burst(kind: keyof typeof emitters, x: number, y: number, count: number): void {
    if (calm()) return;
    const n = count;
    const emitter = emitters[kind];
    if (emitter) {
      emitter.x = x; emitter.y = y; emitter.burst(n);
    } else {
      game.burst(x, y, { color: { red: colors.red, gold: colors.gold, ember: colors.fire, ink: colors.ink }[kind],
        count: n, size: 2, speed: 66, life: .30, gravity: 82 });
    }
  }

  function anchor(step: ScoreStep): ScoreAnchor {
    return (step.kind === 'seal' ? opts.sealAnchors : opts.cardAnchors)
      .find(a => a.id === (step.sealId || step.cardId)) || { x: 225, y: 401 + 119 * open, id: '' };
  }

  function prepareStamp(beat: RecitalBeat | undefined, atIndex: number, travel: number): void {
    if (!beat || beat.note === null || !('kind' in beat.entry)) return;
    const step = beat.entry;
    if (step.kind !== 'seal' || stamps.has(atIndex)) return;
    const a = anchor(step);
    const stamp = sealArt(wing, data.seals.find(row=>row.id===step.sealId)!.slot, {
      x: a.x, y: a.y - (calm() ? 0 : 61), width: 54, height: 54, layer: root, fallbackDraw: () => {},
    });
    stamp.rotation = calm() ? 0 : -12;
    stamp.scaleX = stamp.scaleY = calm() ? 1 : 1.23;
    motions.push(game.tween(stamp).to({ y: a.y, rotation: 0, scaleX: 1, scaleY: 1 }, travel, 'quadIn'));
    stamps.set(atIndex, stamp);
  }

  function startBloom(): void {
    if (blooming) return;
    blooming = true;
    wash.visible = true;
    wash.alpha = calm() ? .2 : .5;
    status.text = phrase(wing, 'recital_ink');
    burst('ink', inkstone.x, inkstone.y, 13);
    sfx(game, 'bloom');
  }

  function releaseHighlight(): void {
    if (lit && !lit.node.isDisposed) lit.node.renderEffect = lit.previous;
    lit = undefined;
  }

  function strike(step: ScoreStep, beat: RecitalBeat): void {
    const a = anchor(step);
    const n = a.node;
    // 一拍仅亮一个对象。下一字接过灯光，可让五笺五印也遵守 WebGL2 每帧八组特效的上限。
    releaseHighlight();
    const x = markX(index), mark = tally.graphics;
    mark.lineStyle(0, colors.ink, 0);
    if (beat.note === null) {
      mark.lineStyle(1.5, 0xb5b6ac).moveTo(x-5, 247).lineTo(x+5, 237);
      status.text = phrase(wing, step.frozen ? 'desk_frozen' : 'recital_idle');
      const trace=game.sprite(g=>g.lineStyle(1,0xb5b6ac,.8).drawEllipse(-18,-5,36,10),root);
      trace.x=a.x; trace.y=a.y+9;
      motions.push(game.tween(trace).to({alpha:0,scaleX:1.28},.17,'quadOut'));
      return;
    }
    status.text = blooming ? phrase(wing, 'recital_ink') : '';
    if (n && !n.isDisposed) {
      lit = {node: n, previous: n.renderEffect};
      // 笺节点包住已有描边的纸面。此拍只给外层设置发光，避免多个滤镜争用同一效果槽。
      n.renderEffect = { glow: { color: colors.gold, blur: 5, strength: 2.6, alpha: .85 } };
    }
    const isSeal = step.kind === 'seal';
    if (isSeal) branch.rustle();
    else if (step.cardId) {
      written.push(cardOf(step.cardId));
      branch.set(written);
      branch.tick(0,calm());
    }
    if (!calm()) strokes.push({ node: game.sprite(undefined, root), x: a.x, y: a.y - 21,
      age: 0, color: isSeal ? 0xe77e53 : colors.gold });
    if (isSeal) {
      // A ledger retains each fresh red impression, including spaces where
      // the seal's carving excluded pigment.
      mark.beginFill(0xcc5840).drawRect(x-4,238,9,9).endFill();
      mark.lineStyle(1,0xffc79b).moveTo(x-2,240).lineTo(x+2,240)
        .lineTo(x+2,244).moveTo(x-2,242).lineTo(x,242).lineTo(x,245);
    } else {
      mark.beginFill(colors.gold).moveTo(x-3,247).lineTo(x-1,241).lineTo(x+3,238)
        .lineTo(x+2,243).endFill();
    }
    const stamp = stamps.get(index);
    if (stamp && calm()) motions.push(game.tween(stamp).to({alpha:0}, .17));
    else if (stamp) motions.push(game.tween(stamp).to({ scaleX: 1.08, scaleY: .92 }, .05, 'quadOut')
      .to({ scaleX: 1, scaleY: 1, alpha: 0 }, .17, 'quadOut'));
    if (isSeal) {
      burst('red', a.x, a.y - 4, 23);
      if (!calm()) { game.shake(2.3, .09); game.hitStop(.027); }
    } else {
      burst('gold', a.x, a.y - 19, 9);
      if (n && !n.isDisposed && !calm()) wing.juice.squash(n, 1.06, 1.1, .16);
    }
    const delta = step.subtotal - step.beforeBase * step.beforeMultiplier;
    // The points of a beat rise from the thing that made them, and the scroll covers what is still in the air. Their
    // outline keeps them readable on paper and on wood. Each row has its heading above it: the points of a slip stop
    // below theirs, and those of a seal begin over it.
    sayPoints(game, sayings, '+' + delta, a.x, a.y - (isSeal ? 50 + 8 * open : 14), {
      color: isSeal ? lamplit.multiplier : lamplit.points,
      size: Math.round((delta >= 100 ? 30 : 25) + 4 * open), rise: isSeal ? 5 + 9 * open : 13 });
    if (!calm()) {
      flare.alpha = isSeal ? 1 : .55;
      flare.scaleX = flare.scaleY = isSeal ? 1.25 : .9;
      motions.push(game.tween(flare).to({ alpha: 0, scaleX: 1.5, scaleY: 1.2 }, .3, 'quadOut'));
    }
    scoreTone(game, beat.note);
    sfx(game, isSeal ? 'seal' : 'glyph');
    shownFrom = shown; shownTo = step.subtotal; roll = 0;
    digits.scaleX = digits.scaleY = calm() ? 1 : 1.15;
    motions.push(game.tween(digits).to({ scaleX: 1, scaleY: 1 }, .15, 'quadOut'));
    writeFactors(step.base, step.multiplier);
    if (beat.bloom) startBloom();
  }

  function scorch(): void {
    releaseHighlight();
    // A crossing on a later hand burns the goal with the accumulated seat
    // score, even when the current hand alone is smaller than the goal.
    roll = 1;
    // Burning switches the central number from this hand to the entire seat.
    setDigits(recital.finalScore, recital.finalScore);
    if (!calm()) { game.shake(3, .14); game.hitStop(.045); }
    sfx(game, 'burn');
    if (!calm()) flame = game.sprite(undefined, row);
    burst('ember', 198, 197 + drop, 13);
    burst('gold', 343, 188 + drop, 14);
    if (calm()) forTarget.visible = false;
    else {
      // Remove the burned fibres from the actual target face and both labels.
      // The surviving edge is torn, never a fade of the complete rectangle.
      charMask = game.sprite(undefined, row);
      forTarget.mask = charMask;
    }
    // On the page as drawn the scroll is laid over these; a taller one has room for both.
    factors.visible = open > .8;
    status.visible = false;
    tally.visible = false;
    branch.root.visible = false;
    if (paper) {
      paper.visible = true;
      reveal = game.sprite(g=>{
        g.beginFill(0xac3d0c,.84).moveTo(0,210).lineTo(-5,224).lineTo(1,248)
          .lineTo(-3,269).lineTo(2,301).lineTo(-5,339).lineTo(1,358)
          .lineTo(-6,397).lineTo(0,432).lineTo(-1,452).lineTo(4,452).lineTo(3,210).endFill()
          .lineStyle(2,0xffd879,.93).moveTo(1,211).lineTo(0,247)
          .lineTo(2,310).lineTo(-2,390).lineTo(1,452);
      },table);
      // Clip the entire folio once. A moving polygon mask intersects every painted slip,
      // mountain and feather on each tick. A narrow, independent scorch keeps the rough edge.
      paper.clipRect={x:0,y:207,width:1,height:248};
    }
  }

  function revealPoem(ageMs: number, durationMs: number): void {
    if (!paper || !reveal || !scroll) return;
    const quiet=calm();
    if (opened) {
      scroll.fly(1,elapsed-(verseVisibleSince??elapsed),quiet);
      return;
    }
    const {fire:t, unfurled} = poemFrame(ageMs,durationMs,quiet);
    scroll.fly(unfurled,0,quiet);
    if (unfurled === 1) {
      opened = true;
      if (flame) flame.visible = false;
      forTarget.visible = false;
      reveal.visible = false;
      paper.clipRect = undefined;
      sfx(game, 'win');
      return;
    }
    // 火从分数字脚向目标分窜过去，再沿下一行的纸纤维行走。内外两层火舌共一条根线。
    if (flame) {
      const g = flame.graphics.clear();
      const travel = Math.min(1, t / .31);
      const head = 190 + travel * 186;
      const fade = Math.max(0, 1 - Math.max(0, t - .28) / .21);
      if (fade > 0) {
        for (let i = 0; i < 8; i++) {
          const x = head - 6 * i, y = 193 + Math.sin(t * 16 + i * .6) * 2;
          const h = (10 + 13 * Math.abs(Math.sin(t * 17 + i * 1.6))) * fade;
          g.beginFill(0xbc4825, .76 * fade).moveTo(x - 7, y).curveTo(x - 3, y - 2, x, y - h)
            .curveTo(x + 1, y - h * .45, x + 5, y - h * .64).curveTo(x + 9, y - 2, x + 2, y + 1).endFill();
          g.beginFill(0xffc76c, .94 * fade).moveTo(x - 4, y).curveTo(x, y - 2, x + 1, y - h * .6)
            .curveTo(x + 6, y - 1, x + 1, y + 1).endFill();
        }
      }
      if (charMask) {
        const p = Math.min(1, Math.max(0, (t-.145)/.29));
        const edge = 279 + p*134;
        const cut = charMask.graphics.clear();
        if (p < 1) {
          cut.beginFill(0xffffff).moveTo(edge,150).lineTo(402,150).lineTo(402,208)
            .lineTo(edge-2,208).lineTo(edge+4,201).lineTo(edge-3,196)
            .lineTo(edge+6,191).lineTo(edge-1,186).lineTo(edge+3,178)
            .lineTo(edge-4,172).lineTo(edge+2,161).endFill();
          if (p > 0) {
            g.lineStyle(2,0xcc6234,.9).moveTo(edge+2,158).lineTo(edge-4,172)
              .lineTo(edge+3,178).lineTo(edge-1,186).lineTo(edge+6,191)
              .lineTo(edge-3,196).lineTo(edge+4,201);
          }
        } else forTarget.visible = false;
      }
    }
    const x = 10 + 430 * unfurled;
    // The incoming crane must stay inside the left margin as it passes the frame.
    paper.clipRect={x:23,y:207,width:Math.max(1,x-23),height:248};
    reveal.x=x;
    reveal.visible=x>23 && x<427;
    if (x - leftEdge > 10 && x < 420) {
      burst('ember', x, 243 + scrollDrop, 3); burst('gold', x, 320 + scrollDrop, 3);
      leftEdge = x;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const m of motions) m.stop();
    releaseHighlight();
    for (const e of Object.values(emitters)) e.dispose();
    bigText?.dispose();
    if (paper && !paper.isDisposed) paper.clipRect = undefined;
    if (charMask && !forTarget.isDisposed) forTarget.mask = null;
    if (!root.isDisposed) game.remove(root);
  }

  writeFactors(bill.initialBase, bill.initialMultiplier);
  opts.onVisibleTotal?.(displayedTotal);
  if (recital.initialBloom) startBloom();
  prepareStamp(recital.beats[0], 0, (recital.beats[0]?.at ?? 0) / 1000);
  return { dispose, update(dt) {
    if (disposed || root.isDisposed || game.paused) return;
    for (const e of Object.values(emitters)) e.update(dt);
    elapsed += dt;
    if (branch.root.visible) branch.tick(dt,calm());
    for (let i = strokes.length - 1; i >= 0; i--) {
      const stroke = strokes[i];
      stroke.age += dt;
      const t = stroke.age / .23;
      if (t >= 1 || calm()) {
        game.remove(stroke.node);
        strokes.splice(i, 1);
        continue;
      }
      const g = stroke.node.graphics.clear();
      const point = (v: number) => {
        const k = 1-v;
        return { x: k*k*stroke.x + 2*v*k*(stroke.x-15) + v*v*163,
          y: k*k*stroke.y + 2*v*k*(216+drop) + v*v*(187+drop) };
      };
      const tail = Math.max(0, t - .26);
      const from = point(tail), mid = point((t+tail)/2), end = point(t);
      // A pressure stroke along the same path as the moving score, with a split dry tail.
      const dx=end.x-from.x, dy=end.y-from.y;
      const width=(1+2.1*Math.sin(Math.PI*t))/Math.max(1,Math.hypot(dx,dy));
      const nx=-dy*width, ny=dx*width;
      g.beginFill(stroke.color,.86).moveTo(from.x,from.y)
        .curveTo(mid.x+nx,mid.y+ny,end.x+nx,end.y+ny)
        .lineTo(end.x-nx*.35,end.y-ny*.35)
        .curveTo(mid.x-nx,mid.y-ny,from.x,from.y).endFill()
        .beginFill(colors.paper,.95).moveTo(from.x-nx,from.y-ny)
        .curveTo(mid.x,mid.y,end.x+nx*.65,end.y+ny*.65)
        .lineTo(end.x-nx*.5,end.y-ny*.5).endFill();
    }
    if (roll < 1) {
      roll = calm() ? 1 : Math.min(1, roll + dt / .11);
      setDigits(Math.round(shownFrom + (shownTo - shownFrom) * (1 - (1 - roll) ** 2)));
    }
    if (blooming) {
      const prev = bloomTime;
      bloomTime = calm() ? 1 : Math.min(1, bloomTime + dt / .68);
      if (prev !== bloomTime) {
        wash.scaleX = wash.scaleY = (24 + reach * (1 - (1 - bloomTime) ** 2)) / 100;
      }
    }
    // A beat owns at least one rendered frame. Rebase the next deadline
    // after a slow frame so highlights and stamp impacts stay in sequence.
    const beat = recital.beats[index];
    if (beat && elapsed >= beat.at / 1000 + delay) {
      delay = elapsed - beat.at / 1000;
      const entry = beat.entry;
      if ('kind' in entry) strike(entry, beat);
      else {
        releaseHighlight();
        shownFrom = shown; shownTo = entry.subtotal; roll = 0;
        writeFactors(entry.base, entry.multiplier);
        sayPoints(game, ledger, phrase(wing, 'desk_cap', {a: entry.beforeBase, b: entry.base}), 163, factors.y - 24,
          { color: lamplit.multiplier, size: 19, rise: 12, seconds: 1.1 });
      }
      const next = recital.beats[++index];
      if (next) prepareStamp(next, index, (next.at - beat.at) / 1000);
    }
    const finishTime = recital.settleAt / 1000 + delay;
    if (index !== recital.beats.length || elapsed < finishTime) return;
    if (won && recital.poemReadableAt !== null) {
      if (burnStarted === undefined) { burnStarted = elapsed; scorch(); }
      const fireAge = (elapsed - burnStarted) * 1000;
      const revealMs = recital.poemReadableAt - recital.settleAt;
      revealPoem(fireAge, revealMs);
      // Measure the reading pause from the first completely uncovered frame.
      // A slow compositor must not spend the hold time catching up on the fire.
      if (fireAge < revealMs) return;
      verseVisibleSince ??= elapsed;
      if (elapsed - verseVisibleSince < (recital.doneAt - recital.poemReadableAt) / 1000) return;
    } else if (elapsed < recital.doneAt / 1000 + delay) return;
    dispose();
    opts.onDone();
  } };
}
